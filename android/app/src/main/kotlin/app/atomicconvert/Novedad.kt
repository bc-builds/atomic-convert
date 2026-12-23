package app.atomicconvert

import android.os.Build
import org.json.JSONException
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Mira en GitHub si hay una versión más nueva. Es lo único para lo que la app usa internet. */
object Novedad {
    const val WEB = "https://github.com/"

    fun buscar(): JSONObject? {
        if (BuildConfig.REPOSITORIO.isEmpty()) return null
        val c = URL("${BuildConfig.API}/repos/${BuildConfig.REPOSITORIO}/releases/latest").openConnection() as HttpURLConnection
        return try {
            c.connectTimeout = 10_000
            c.readTimeout = 10_000
            c.setRequestProperty("Accept", "application/vnd.github+json")
            if (c.responseCode != 200) null else elegir(JSONObject(c.inputStream.bufferedReader().readText()))
        } catch (e: IOException) {
            null  // sin red: otra vez será
        } catch (e: JSONException) {
            null  // la wifi de un hotel contesta con su propia página
        } finally {
            c.disconnect()
        }
    }

    private fun elegir(ultima: JSONObject): JSONObject? {
        val version = ultima.getString("tag_name").removePrefix("v")
        if (!esMasNueva(version, BuildConfig.VERSION_NAME)) return null
        val adjuntos = ultima.getJSONArray("assets")
        val apk = (0 until adjuntos.length()).map { adjuntos.getJSONObject(it) }
            .firstOrNull { it.getString("name").endsWith("${Build.SUPPORTED_ABIS[0]}.apk") } ?: return null
        return JSONObject().put("version", version).put("url", apk.getString("browser_download_url"))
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
}
