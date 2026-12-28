package com.example.sms

import android.app.ForegroundServiceStartNotAllowedException
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.example.MainActivity
import com.example.R

/**
 * Low-priority persistent foreground service keeping the BNPay SMS listener reliable 24/7.
 * Does NOT read non-bKash/NAGAD SMS and does NOT touch Admin 2FA state.
 */
class BNPayForegroundService : Service() {

    override fun onCreate() {
        super.onCreate()
        ensureChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        val notification = buildNotification()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                e is ForegroundServiceStartNotAllowedException
            ) {
                stopSelf()
                return START_NOT_STICKY
            }
            stopSelf()
            return START_NOT_STICKY
        }

        HeartbeatWorker.schedulePeriodic(applicationContext)
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java) ?: return
            if (nm.getNotificationChannel(CHANNEL_ID) != null) return
            val channel = NotificationChannel(
                CHANNEL_ID,
                "BNPay ২৪/৭ SMS ফরোয়ার্ডার",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "বিকাশ ও নগদের পেমেন্ট SMS নিরবচ্ছিন্নভাবে শনাক্ত করার সার্ভিস"
                setShowBadge(false)
            }
            nm.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        val pendingIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags)

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("BNPay ফরোয়ার্ডার সচল")
            .setContentText("bKash ও NAGAD পেমেন্ট SMS ২৪/৭ পর্যবেক্ষণ চলছে")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingIntent)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "bnpay_forwarder_channel"
        private const val NOTIFICATION_ID = 4107
        const val ACTION_START = "com.bnpay.gateway.ACTION_START_FORWARDER"
        const val ACTION_STOP = "com.bnpay.gateway.ACTION_STOP_FORWARDER"

        fun start(context: Context) {
            val intent = Intent(context.applicationContext, BNPayForegroundService::class.java).apply {
                action = ACTION_START
            }
            try {
                ContextCompat.startForegroundService(context.applicationContext, intent)
            } catch (_: Exception) {
                // Gracefully rely on BroadcastReceiver + WorkManager if OS blocks FGS start
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context.applicationContext, BNPayForegroundService::class.java).apply {
                action = ACTION_STOP
            }
            try {
                context.applicationContext.stopService(intent)
            } catch (_: Exception) {
            }
        }
    }
}
