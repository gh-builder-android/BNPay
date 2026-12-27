package com.example.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import com.example.BNPayApp
import com.example.security.UrlValidator
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Listens for incoming SMS across all SIM slots (SIM 1 & SIM 2).
 * Strictly filters for exact sender "bKash" or "NAGAD" ONLY — never reads or forwards other SMS.
 * Writes matching SMS to the local Room queue immediately and schedules WorkManager upload.
 */
class SmsBroadcastReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        if (messages.isNullOrEmpty()) return

        // Group multipart SMS segments by originating sender
        val grouped = linkedMapOf<String, StringBuilder>()
        var latestTimestampMs = System.currentTimeMillis()
        for (msg in messages) {
            val sender = msg.originatingAddress?.trim().orEmpty()
            if (!UrlValidator.isAllowedSmsSender(sender)) continue
            val bodyPart = msg.messageBody.orEmpty()
            grouped.getOrPut(sender) { StringBuilder() }.append(bodyPart)
            if (msg.timestampMillis > 0) latestTimestampMs = msg.timestampMillis
        }

        if (grouped.isEmpty()) return

        val pendingResult = goAsync()
        val app = context.applicationContext as BNPayApp
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

        scope.launch {
            try {
                val config = app.container.preferences.getConfig()
                if (!config.forwarderEnabled) return@launch
                val tsSec = latestTimestampMs / 1000
                for ((sender, builder) in grouped) {
                    app.container.queueRepository.enqueue(
                        sender = sender,
                        body = builder.toString(),
                        smsTimestampSec = tsSec
                    )
                }
                SmsSyncWorker.enqueueNow(context)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
