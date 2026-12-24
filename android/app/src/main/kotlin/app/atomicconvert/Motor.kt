package app.atomicconvert

import android.content.ContentResolver
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import android.webkit.MimeTypeMap
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/** Un fallo que se le cuenta tal cual a quien usa la app. */
class Aviso(texto: String) : Exception(texto)

/** Los archivos y ffmpeg. La interfaz solo maneja números: las rutas no salen de aquí. */
class Motor(private val ctx: Context) {
    class Archivo(val uri: Uri, val nombre: String, val bytes: Long)

    private val archivos = ConcurrentHashMap<String, Archivo>()
    private val temporal = File(ctx.cacheDir, "medio")
    @Volatile private var proceso: Process? = null
    @Volatile private var cancelado: Process? = null
    private val listo = lazy {
        YoutubeDL.getInstance().init(ctx)   // solo por las librerías que extrae
        FFmpeg.getInstance().init(ctx)
    }

    init {
        temporal.deleteRecursively()
        temporal.mkdirs()
    }

    fun archivo(id: String) = archivos[id] ?: throw Aviso("Ese archivo ya no está.")
    fun abrir(id: String): InputStream = ctx.contentResolver.openInputStream(archivo(id).uri) ?: throw Aviso("No puedo leer el archivo.")

    /** Apunta un archivo que llega de otra app y devuelve cómo se llama y lo que pesa. */
    fun registrar(uri: Uri): JSONObject {
        // que nadie cuele con «Compartir» un archivo de dentro de esta app
        if (uri.scheme != ContentResolver.SCHEME_CONTENT) throw Aviso("No puedo leer ese archivo.")
        var nombre: String? = null
        var bytes = -1L
        ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                nombre = c.getString(0)
                if (!c.isNull(1)) bytes = c.getLong(1)
            }
        }
        if (bytes < 0) bytes = ctx.contentResolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: 0
        val ext = MimeTypeMap.getSingleton().getExtensionFromMimeType(ctx.contentResolver.getType(uri))
        var final = nombre ?: "archivo"
        if (!Regex("\\.[A-Za-z0-9]{1,5}$").containsMatchIn(final) && ext != null) final += ".$ext"   // hay apps que comparten sin extensión
        return apuntar(uri, final, maxOf(0, bytes))
    }

    private fun apuntar(uri: Uri, nombre: String, bytes: Long): JSONObject {
        val id = UUID.randomUUID().toString()
        archivos[id] = Archivo(uri, nombre, bytes)
        return JSONObject().put("id", id).put("nombre", nombre).put("bytes", bytes)
    }

    // ---- lo que convierte la interfaz llega a trozos y se publica al final ----
    fun crear(): String = UUID.randomUUID().toString().also { File(temporal, it).createNewFile() }

    private fun medio(salida: String): File {
        UUID.fromString(salida)   // solo nombres nuestros
        return File(temporal, salida)
    }

    fun trozo(salida: String, base64: String): Boolean = try {
        FileOutputStream(medio(salida), true).use { it.write(Base64.decode(base64, Base64.NO_WRAP)) }
        true
    } catch (e: Exception) {
        Log.e(TAG, "trozo", e)
        medio(salida).delete()
        false
    }

    fun publicar(salida: String, subcarpeta: String, nombre: String) = publicar(medio(salida), subcarpeta, nombre)

    private fun publicar(f: File, subcarpeta: String, nombre: String): JSONObject {
        val cr = ctx.contentResolver
        fun limpio(s: String) = s.replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1f]"), "_").trimStart('.').takeLast(150).ifEmpty { "archivo" }
        val valores = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, limpio(nombre))
            // sin tipo conocido va como binario: así Android no le añade otra extensión detrás
            put(MediaStore.MediaColumns.MIME_TYPE, tipo(nombre))
            put(MediaStore.MediaColumns.RELATIVE_PATH, CARPETA + if (subcarpeta.isEmpty()) "" else "/" + limpio(subcarpeta))
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        try {
            val uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, valores) ?: throw Aviso("No puedo escribir en Descargas.")
            try {
                cr.openOutputStream(uri)!!.use { s -> f.inputStream().use { it.copyTo(s, 1 shl 20) } }
                cr.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            } catch (e: Exception) {
                cr.delete(uri, null, null)
                throw e
            }
            // si el nombre estaba cogido, Android le pone un número
            val puesto = cr.query(uri, arrayOf(MediaStore.MediaColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null }
            return apuntar(uri, puesto ?: nombre, f.length())
        } finally {
            f.delete()
        }
    }

    fun tipo(nombre: String): String {
        val ext = nombre.substringAfterLast('.', "").lowercase()
        return PROPIOS[ext] ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext) ?: "application/octet-stream"
    }

    // ---- ffmpeg ----
    private fun correr(args: List<String>, linea: (String) -> Unit): Int {
        try {
            listo.value
        } catch (e: Exception) {
            Log.e(TAG, "no arranca", e)
            throw Aviso("No he podido preparar ffmpeg. ¿Queda sitio en el móvil?")
        }
        val libs = File(ctx.noBackupFilesDir, "youtubedl-android/packages")
        val p = ProcessBuilder(listOf(File(ctx.applicationInfo.nativeLibraryDir, "libffmpeg.so").path, "-hide_banner", "-nostdin", "-y") + args)
            .redirectErrorStream(true)
            .apply {
                environment()["LD_LIBRARY_PATH"] = "$libs/python/usr/lib:$libs/ffmpeg/usr/lib"
                environment()["TMPDIR"] = temporal.path
            }.start()
        proceso = p
        p.inputStream.bufferedReader().forEachLine(linea)
        val codigo = p.waitFor()
        if (proceso === p) proceso = null
        if (cancelado === p) throw Aviso("Cancelado")
        return codigo
    }

    /** ffmpeg necesita un archivo de verdad. La copia que hace «mirar» la aprovecha la conversión, y ahí se borra. */
    private var copia: Pair<String, File>? = null

    @Synchronized
    private fun copiar(id: String): File {
        copia?.let { (de, f) -> if (de == id && f.exists()) return f else f.delete() }
        val f = File(temporal, UUID.randomUUID().toString() + "." + archivo(id).nombre.substringAfterLast('.', "bin").filter { it.isLetterOrDigit() })
        try {
            abrir(id).use { e -> f.outputStream().use { e.copyTo(it, 1 shl 20) } }
        } catch (e: Exception) {
            f.delete()
            throw e
        }
        copia = id to f
        return f
    }

    fun mirar(id: String): String =
        StringBuilder().also { s -> correr(listOf("-i", copiar(id).path)) { s.append(it).append('\n') } }.toString()

    /** Una o dos pasadas (la primera solo mide). Si pasa de `tope` no lo publica y dice cuánto ha ocupado. */
    fun ffmpeg(id: String, pasadas: JSONArray, nombre: String, tope: Long, desde: Double, dura: Double, avance: (Double, Int) -> Unit): JSONObject {
        val entrada = copiar(id)
        val clave = UUID.randomUUID().toString()
        val salida = File(temporal, clave + "." + nombre.substringAfterLast('.'))
        try {
            for (i in 0 until pasadas.length()) {
                val args = pasadas.getJSONArray(i)
                val pasada = if (pasadas.length() > 1) listOf("-pass", "${i + 1}", "-passlogfile", File(temporal, clave).path) else emptyList()
                val destino = if (i < pasadas.length() - 1) listOf("-f", "null", "-") else listOf(salida.path)
                val dicho = ArrayDeque<String>()
                val codigo = correr((if (dura > 0) listOf("-ss", "$desde", "-t", "$dura") else emptyList()) + listOf("-i", entrada.path) + (0 until args.length()).map { args.getString(it) } + pasada +
                    listOf("-progress", "pipe:1", "-nostats") + destino) { l ->
                    if (l.startsWith("out_time_us=")) l.substring(12).toLongOrNull()?.let { avance(it / 1e6, i) }
                    dicho.addLast(l)
                    if (dicho.size > 60) dicho.removeFirst()
                }
                if (codigo != 0) {
                    Log.e(TAG, dicho.joinToString("\n"))
                    throw Aviso(if (dicho.any { "No space left" in it }) "No queda sitio en el móvil." else "ffmpeg no ha podido con este archivo. Puede que esté dañado.")
                }
            }
            if (tope > 0 && salida.length() > tope) return JSONObject().put("sobra", salida.length())
            return publicar(salida, "", nombre)
        } finally {
            entrada.delete()
            temporal.listFiles { f -> f.name.startsWith(clave) }?.forEach { it.delete() }
        }
    }

    fun cancelar() {
        val p = proceso ?: return
        cancelado = p
        p.destroyForcibly()
    }

    companion object {
        const val TAG = "Atomic Convert"
        val CARPETA = "${Environment.DIRECTORY_DOWNLOADS}/Atomic Convert"
        private val PROPIOS = mapOf("md" to "text/markdown", "avif" to "image/avif", "jxl" to "image/jxl", "7z" to "application/x-7z-compressed", "epub" to "application/epub+zip",
            "opus" to "audio/ogg", "mkv" to "video/x-matroska", "yaml" to "application/octet-stream", "srt" to "application/octet-stream", "vtt" to "application/octet-stream",
            "ass" to "application/octet-stream", "mov" to "video/quicktime", "gz" to "application/octet-stream")
    }
}
