package app.atomicconvert

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager

/** Mantiene viva la app mientras convierte, aunque cambies a otra. */
class Servicio : Service() {
    private var despierto: PowerManager.WakeLock? = null

    override fun onBind(i: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        despierto = getSystemService(PowerManager::class.java)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "AtomicConvert:convertir").apply { acquire(3 * 3600_000L) }
    }

    override fun onStartCommand(i: Intent?, f: Int, id: Int): Int {
        startForeground(1, aviso(this, "Convirtiendo…", true), ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        despierto?.takeIf { it.isHeld }?.release()
        super.onDestroy()
    }

    companion object {
        fun aviso(ctx: Context, texto: String, fijo: Boolean): Notification {
            ctx.getSystemService(NotificationManager::class.java)
                .createNotificationChannel(NotificationChannel("estado", "Conversiones", NotificationManager.IMPORTANCE_LOW))
            val abrir = PendingIntent.getActivity(ctx, 0,
                Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_MAIN), PendingIntent.FLAG_IMMUTABLE)
            return Notification.Builder(ctx, "estado").setSmallIcon(R.drawable.aviso).setContentTitle(texto)
                .setContentIntent(abrir).setOngoing(fijo).setAutoCancel(!fijo).build()
        }
    }
}
