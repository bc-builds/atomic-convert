package app.atomicconvert

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.net.ConnectivityManager
import android.os.Build
import android.util.Log
import android.widget.Toast
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Mira en GitHub si hay una versión más nueva, la baja y la instala. Es lo único para lo que la app usa internet. */
class Novedad(private val ctx: Context) {
    private class Apk(val version: String, val url: String, val bytes: Long, val huella: String)
    private val carpeta = File(ctx.cacheDir, "version")
    private var ultima: Apk? = null
    private fun archivo(a: Apk) = File(carpeta, "${a.version}.apk")

    fun buscar(): JSONObject? {
        if (BuildConfig.REPOSITORIO.isEmpty()) return null
        val j = try {
            val c = conectar("${BuildConfig.API}/repos/${BuildConfig.REPOSITORIO}/releases/latest")
            try { JSONObject(c.inputStream.bufferedReader().readText()) } finally { c.disconnect() }
        } catch (e: IOException) {
            throw Aviso(SIN_RED)
        } catch (e: JSONException) {
            throw Aviso(SIN_RED)  // la wifi de un hotel contesta con su propia página
        }
        val version = j.getString("tag_name").removePrefix("v")
        if (!esMasNueva(version, BuildConfig.VERSION_NAME)) {
            carpeta.deleteRecursively()   // la que se bajó ya está puesta
            return null
        }
        val adjuntos = j.getJSONArray("assets")
        val apk = (0 until adjuntos.length()).map { adjuntos.getJSONObject(it) }
            .firstOrNull { it.getString("name").endsWith("${Build.SUPPORTED_ABIS[0]}.apk") } ?: return null
        val a = Apk(version, apk.getString("browser_download_url"), apk.getLong("size"), apk.optString("digest").removePrefix("sha256:"))
        if (!a.url.startsWith(BuildConfig.WEB)) return null
        ultima = a
        return JSONObject().put("version", version).put("bytes", a.bytes).put("lista", archivo(a).exists())
            .put("conDatos", ctx.getSystemService(ConnectivityManager::class.java).isActiveNetworkMetered)
            .put("notas", Regex("<!--novedades (.*)-->").find(j.optString("body"))?.groupValues?.get(1))
    }

    @Synchronized
    fun bajar(avance: (Int) -> Unit) {
        val a = ultima ?: throw Aviso(SIN_RED)
        if (archivo(a).exists()) return
        carpeta.deleteRecursively()
        carpeta.mkdirs()
        val medio = File(carpeta, "medio")   // con su nombre solo cuando está entera
        try {
            val suma = MessageDigest.getInstance("SHA-256")
            val c = conectar(a.url)
            try {
                c.inputStream.use { de ->
                    medio.outputStream().use { en ->
                        val trozo = ByteArray(1 shl 16)
                        var van = 0L
                        var pct = -1
                        while (true) {
                            val n = de.read(trozo)
                            if (n < 0) break
                            en.write(trozo, 0, n)
                            suma.update(trozo, 0, n)
                            van += n
                            val p = (van * 100 / a.bytes).toInt()
                            if (p != pct) { pct = p; avance(p) }
                        }
                    }
                }
            } finally { c.disconnect() }
            val huella = suma.digest().joinToString("") { "%02x".format(it) }
            if (medio.length() != a.bytes || (a.huella.isNotEmpty() && huella != a.huella) || !medio.renameTo(archivo(a))) throw IOException("ha llegado mal")
        } catch (e: IOException) {
            Log.w(Motor.TAG, "versión nueva", e)
            throw Aviso(if ("ENOSPC" in e.toString()) "No queda sitio en el móvil." else "No se ha podido bajar la versión nueva. Prueba otra vez.")
        } finally { medio.delete() }
    }

    /** Android comprueba que lleva la misma firma. Si hay que confirmarlo, lo pregunta él: desde Android 12, solo la primera vez. */
    fun instalar() {
        val apk = ultima?.let(::archivo)?.takeIf { it.exists() } ?: throw Aviso("La versión nueva ya no está bajada. Dale a «Buscar ahora».")
        val i = ctx.packageManager.packageInstaller
        i.mySessions.forEach { try { i.abandonSession(it.sessionId) } catch (e: SecurityException) { Log.w(Motor.TAG, e) } }
        val id = i.createSession(PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(ctx.packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        })
        i.openSession(id).use { s ->
            s.openWrite("app", 0, apk.length()).use { en ->
                apk.inputStream().use { it.copyTo(en) }
                s.fsync(en)
            }
            // mutable: Android apunta dentro cómo ha ido
            s.commit(PendingIntent.getBroadcast(ctx, id, Intent(ctx, Instalada::class.java),
                PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0).intentSender)
        }
    }

    private fun conectar(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 10_000
        readTimeout = 20_000
        setRequestProperty("Accept", if (url.startsWith(BuildConfig.API)) "application/vnd.github+json" else "*/*")
        if (responseCode != 200) { disconnect(); throw IOException("HTTP $responseCode") }
    }

    private fun esMasNueva(a: String, b: String): Boolean {
        fun n(v: String) = v.split('.').map { it.toIntOrNull() ?: 0 }
        val x = n(a)
        val y = n(b)
        for (i in 0 until maxOf(x.size, y.size)) {
            val d = x.getOrElse(i) { 0 } - y.getOrElse(i) { 0 }
            if (d != 0) return d > 0
        }
        return false
    }

    private companion object {
        const val SIN_RED = "No he podido mirar si hay versión nueva. Revisa tu conexión y prueba otra vez."
    }
}

/** Lo que Android cuenta de la instalación. Al cambiar de versión cierra la app, así que queda un aviso para volver. */
class Instalada : BroadcastReceiver() {
    override fun onReceive(ctx: Context, i: Intent) {
        if (i.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            ctx.getSystemService(NotificationManager::class.java)
                .notify(2, Servicio.aviso(ctx, "Actualizada a la ${BuildConfig.VERSION_NAME}. Toca para abrirla", false))
            return
        }
        when (val estado = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION")
                i.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)?.let { ctx.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> {}   // hecho, o has dicho que no
            else -> {
                Log.e(Motor.TAG, "instalar: $estado ${i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
                Toast.makeText(ctx, if (estado == PackageInstaller.STATUS_FAILURE_STORAGE) "No queda sitio en el móvil" else "Android no ha dejado instalar la versión nueva", Toast.LENGTH_LONG).show()
            }
        }
    }
}
