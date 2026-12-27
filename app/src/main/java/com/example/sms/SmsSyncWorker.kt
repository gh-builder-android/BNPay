package com.example.sms

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.example.BNPayApp
import com.example.data.local.QueueStatus
import java.util.concurrent.TimeUnit

class SmsSyncWorker(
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

        val pending = container.queueRepository.getPendingBatch()
        if (pending.isEmpty()) return Result.success()

        var shouldRetry = false
        for (item in pending) {
            val upload = container.apiClient.uploadSms(
                baseUrl = config.serverUrl,
                deviceId = deviceId,
                deviceKey = deviceKey,
                sender = item.sender,
                smsBody = item.body,
                timestampSec = item.smsTimestampSec
            )

            when {
                upload.ok && upload.accepted -> {
                    container.queueRepository.markResult(
                        item = item,
                        status = QueueStatus.SENT,
                        matchOutcome = upload.matchOutcome ?: "accepted"
                    )
                }
                upload.ok && !upload.accepted -> {
                    container.queueRepository.markResult(
                        item = item,
                        status = QueueStatus.IGNORED,
                        matchOutcome = upload.reason ?: "ignored"
                    )
                }
                upload.retryable -> {
                    container.queueRepository.markResult(
                        item = item,
                        status = QueueStatus.FAILED,
                        error = upload.error
                    )
                    shouldRetry = true
                }
                else -> {
                    container.queueRepository.markResult(
                        item = item,
                        status = QueueStatus.FAILED,
                        error = upload.error
                    )
                }
            }
        }

        return if (shouldRetry) Result.retry() else Result.success()
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "bnpay_sms_sync_work"

        fun enqueueNow(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = OneTimeWorkRequestBuilder<SmsSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
                .build()
            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(UNIQUE_WORK_NAME, ExistingWorkPolicy.REPLACE, req)
        }
    }
}
