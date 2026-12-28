package com.example.sms

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.example.BNPayApp
import java.util.concurrent.TimeUnit

/**
 * Periodic 15-minute heartbeat worker that pings /device/ping and triggers pending SMS retries
 * so the server knows the forwarder phone is healthy and online 24/7.
 */
class HeartbeatWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val container = (applicationContext as BNPayApp).container
        val config = container.preferences.getConfig()
        val deviceId = container.vault.getDeviceId()
        val deviceKey = container.vault.getDeviceKey()

        if (!config.forwarderEnabled) return Result.success()
        if (config.serverUrl.isBlank() || deviceId.isNullOrBlank() || deviceKey.isNullOrBlank()) {
            return Result.success()
        }

        val ping = container.apiClient.pingDevice(config.serverUrl, deviceId, deviceKey)
        if (ping.ok) {
            container.preferences.savePingStatus(true, "২৪/৭ সচল (${ping.deviceName?.ifBlank { deviceId }})")
        } else {
            container.preferences.savePingStatus(false, ping.error ?: "সংযোগ বিলম্ব")
        }

        // Flush any queued SMS that failed during temporary offline windows
        SmsSyncWorker.enqueueNow(applicationContext)
        return Result.success()
    }

    companion object {
        private const val UNIQUE_PERIODIC_NAME = "bnpay_heartbeat_periodic"

        fun schedulePeriodic(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<HeartbeatWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniquePeriodicWork(
                    UNIQUE_PERIODIC_NAME,
                    ExistingPeriodicWorkPolicy.KEEP,
                    req
                )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context.applicationContext)
                .cancelUniqueWork(UNIQUE_PERIODIC_NAME)
        }
    }
}
