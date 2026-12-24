package app.atomicconvert

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.DownloadManager
import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var motor: Motor
    private lateinit var novedad: Novedad
    private val hilos = Executors.newCachedThreadPool()
    private val llegados = ArrayList<Uri>()   // con «Compartir», a la espera de que la interfaz los pida
    private var eligiendo = 0   // la petición que espera a que elijas archivos
    private var delante = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(estado: Bundle?) {
        super.onCreate(estado)
        motor = Motor(applicationContext)
        novedad = Novedad(applicationContext)
        if (estado == null) recoger(intent)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)   // para test/android.mjs
        web = WebView(this).apply {
            setBackgroundColor(0xFF000000.toInt())
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true   // aquí se apunta qué novedades ya has visto
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.blockNetworkLoads = true
            settings.textZoom = 100
            // que Android no lo mate por ir en segundo plano: es quien convierte
            setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
            webViewClient = Cliente()
            addJavascriptInterface(Puente(), "Nativo")
            loadUrl("$ORIGEN/")
        }
        setContentView(web)
        if (estado == null && Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
    }

    override fun onStart() {
        super.onStart()
        delante = true
        getSystemService(NotificationManager::class.java).cancel(2)
    }

    override fun onStop() {
        delante = false
        super.onStop()
    }

    override fun onNewIntent(i: Intent) {
        super.onNewIntent(i)
        recoger(i)
        web.evaluateJavascript("window.mirarCompartidos && mirarCompartidos()", null)
    }

    private fun recoger(i: Intent?) {
        @Suppress("DEPRECATION")
        val uris = when (i?.action) {
            Intent.ACTION_SEND -> listOfNotNull(i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
            Intent.ACTION_SEND_MULTIPLE -> i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
            else -> return
        }
        synchronized(llegados) { llegados += uris }
        if (uris.isEmpty()) Toast.makeText(this, "Eso no es un archivo", Toast.LENGTH_LONG).show()
    }

    @Deprecated("Basta con mandar la app al fondo; las conversiones siguen")
    override fun onBackPressed() {
        moveTaskToBack(true)
    }

    override fun onDestroy() {
        motor.cancelar()
        stopService(Intent(this, Servicio::class.java))
        hilos.shutdown()
        web.destroy()
        super.onDestroy()
    }

    /** Sirve la interfaz desde el APK, y los archivos elegidos por su número. No deja navegar a ningún otro sitio. */
    private inner class Cliente : WebViewClient() {
        override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest) = true

        override fun shouldInterceptRequest(v: WebView, r: WebResourceRequest): WebResourceResponse? {
            val nada = WebResourceResponse("text/plain", "utf-8", 404, "No existe", emptyMap(), ByteArrayInputStream(ByteArray(0)))
            if (r.url.scheme != "https" || r.url.host != ORIGEN.substringAfter("//")) return nada
            val ruta = r.url.path.orEmpty()
            return try {
                if (ruta.startsWith("/entrada/")) return entrada(ruta.substringAfterLast('/'), r.requestHeaders.entries.firstOrNull { it.key.equals("range", true) }?.value)
                val archivo = if (ruta == "/") "index.html" else ruta.removePrefix("/")
                val tipo = when (archivo.substringAfterLast('.')) {
                    "html" -> "text/html"
                    "css" -> "text/css"
                    "js" -> "text/javascript"
                    "svg" -> "image/svg+xml"
                    "ttf" -> "font/ttf"
                    "wasm" -> "application/wasm"
                    else -> "application/octet-stream"
                }
                WebResourceResponse(tipo, if (tipo.startsWith("text")) "utf-8" else null, assets.open(archivo))
            } catch (e: IOException) { nada } catch (e: Aviso) { nada } catch (e: SecurityException) { nada }
        }

        /** Entero, o desde donde pida el reproductor de «Recortar» al moverte por él. */
        private fun entrada(id: String, rango: String?): WebResourceResponse {
            val total = motor.archivo(id).bytes
            val desde = rango?.let { Regex("bytes=(\\d+)-").find(it)?.groupValues?.get(1)?.toLong() }?.takeIf { it < total }
            val s = motor.abrir(id)
            if (desde == null) return WebResourceResponse("application/octet-stream", null, s)
            var quedan: Long = desde
            while (quedan > 0) {
                val n = s.skip(quedan)
                if (n <= 0) break
                quedan -= n
            }
            return WebResourceResponse("application/octet-stream", null, 206, "Partial Content",
                mapOf("Accept-Ranges" to "bytes", "Content-Range" to "bytes $desde-${total - 1}/$total", "Content-Length" to "${total - desde}"), s)
        }

        /** Un archivo enorme puede agotar la memoria de la página: se vuelve a abrir en vez de cerrarse la app. */
        override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean {
            Toast.makeText(this@MainActivity, "Ese archivo no cabe en la memoria del móvil", Toast.LENGTH_LONG).show()
            recreate()
            return true
        }
    }

    private fun responder(n: Int, hacer: () -> Any?) = hilos.execute {
        val r = JSONObject()
        try {
            r.put("datos", hacer() ?: JSONObject.NULL)
        } catch (e: Throwable) {
            if (e !is Aviso) Log.e(Motor.TAG, "petición $n", e)
            r.put("error", when {
                e is Aviso -> e.message
                e is SecurityException -> "Ya no tengo permiso para leerlo. Elígelo otra vez."
                "ENOSPC" in e.toString() -> "No queda sitio en el móvil."
                else -> "Algo ha fallado."
            })
        }
        aLaInterfaz("responder($n, $r)")
    }
    private fun aLaInterfaz(js: String) = runOnUiThread { if (!isDestroyed) web.evaluateJavascript(js, null) }

    private fun lista(uris: List<Uri>) = JSONArray().apply { uris.forEach { put(motor.registrar(it)) } }

    private inner class Puente {
        @JavascriptInterface
        fun pedir(n: Int, que: String, datos: String) {
            val d = JSONObject(datos)
            if (que == "elegir") return runOnUiThread { elegir(n) }
            responder(n) {
                when (que) {
                    "estado" -> JSONObject().put("carpeta", "Descargas/Atomic Convert").put("oficina", false).put("version", BuildConfig.VERSION_NAME).put("player", packageManager.getLaunchIntentForPackage(PLAYER) != null)
                        .put("usada", packageManager.getPackageInfo(packageName, 0).run { firstInstallTime != lastUpdateTime })
                    "novedad" -> novedad.buscar()
                    "bajar" -> { novedad.bajar { aLaInterfaz("avance($n, $it, 0)") }; null }
                    "actualizar" -> { novedad.instalar(); null }
                    "compartidos" -> lista(synchronized(llegados) { llegados.toList().also { llegados.clear() } })
                    "crear" -> motor.crear()
                    "publicar" -> motor.publicar(d.getString("salida"), d.getString("subcarpeta"), d.getString("nombre"))
                    "mirar" -> motor.mirar(d.getString("id"))
                    "ffmpeg" -> motor.ffmpeg(d.getString("id"), d.getJSONArray("pasadas"), d.getString("nombre"), d.getLong("tope"), d.getDouble("desde"), d.getDouble("dura")) { s, i -> aLaInterfaz("avance($n, $s, $i)") }
                    "abrir" -> { ver(d.getString("id")); null }
                    "enPlayer" -> { ver(d.getString("id"), PLAYER); null }
                    "ensenar" -> { carpeta(); null }
                    else -> throw Aviso("No permitido")
                }
            }
        }

        @JavascriptInterface
        fun trozo(salida: String, base64: String) = motor.trozo(salida, base64)

        @JavascriptInterface
        fun cancelar() = motor.cancelar()

        @JavascriptInterface
        fun compartir(ids: String) = runOnUiThread {
            val j = JSONArray(ids)
            val a = (0 until j.length()).map { motor.archivo(j.getString(it)) }
            if (a.isEmpty()) return@runOnUiThread
            val i = if (a.size == 1) Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, a[0].uri)
                else Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(a.map { it.uri }))
            i.setType(a.map { motor.tipo(it.nombre) }.distinct().singleOrNull() ?: "*/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            startActivity(Intent.createChooser(i, null))
        }

        /** Mientras queda algo por convertir, un servicio mantiene viva la app. */
        @JavascriptInterface
        fun trabajando(quedan: Int) = runOnUiThread {
            val s = Intent(this@MainActivity, Servicio::class.java)
            if (quedan > 0) try { startForegroundService(s) } catch (e: IllegalStateException) { Log.w(Motor.TAG, e) }
            else if (stopService(s) && !delante)
                getSystemService(NotificationManager::class.java).notify(2, Servicio.aviso(this@MainActivity, "Conversión terminada", false))
        }
    }

    private fun elegir(n: Int) {
        if (eligiendo != 0) aLaInterfaz("responder($eligiendo, {\"datos\": []})")
        eligiendo = n
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), ELEGIR)
        } catch (e: ActivityNotFoundException) {
            eligiendo = 0
            responder(n) { throw Aviso("Este móvil no tiene selector de archivos.") }
        }
    }

    @Deprecated("Suficiente para una sola pantalla")
    override fun onActivityResult(peticion: Int, resultado: Int, datos: Intent?) {
        if (peticion != ELEGIR || eligiendo == 0) return
        val n = eligiendo
        eligiendo = 0
        val varios = datos?.clipData
        val uris = if (resultado != RESULT_OK) emptyList() else if (varios != null) (0 until varios.itemCount).map { varios.getItemAt(it).uri } else listOfNotNull(datos?.data)
        responder(n) { lista(uris) }
    }

    private fun ver(id: String, con: String? = null) {
        val a = motor.archivo(id)
        try {
            startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(a.uri, motor.tipo(a.nombre)).setPackage(con).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
        } catch (e: ActivityNotFoundException) {
            throw Aviso("No tienes ninguna app que abra esto.")
        }
    }

    /** La carpeta en la app de archivos; si el móvil no deja, Descargas. */
    private fun carpeta() {
        val uri = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:${Motor.CARPETA}")
        val abierta = listOf(Intent(Intent.ACTION_VIEW).setDataAndType(uri, DocumentsContract.Document.MIME_TYPE_DIR), Intent(DownloadManager.ACTION_VIEW_DOWNLOADS)).any {
            try { startActivity(it); true } catch (e: ActivityNotFoundException) { false } catch (e: SecurityException) { false }
        }
        if (!abierta) throw Aviso("Está en Descargas/Atomic Convert.")
    }

    companion object {
        private const val PLAYER = "app.atomicplayer"
        private const val ELEGIR = 2
        private const val ORIGEN = "https://atomicconvert.invalid"
    }
}
