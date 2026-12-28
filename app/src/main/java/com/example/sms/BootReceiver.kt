package com.example.sms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.example.BNPayApp
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

/**
 * Restarts the 24/7 SMS forwarder service and periodic heartbeat after phone reboot
 * when the device is already paired and the forwarder toggle is ON.
 */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED &&
            intent.action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }
        val pendingResult = goAsync()
        val app = context.applicationContext as BNPayApp
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            try {
                val cfg = app.container.preferences.getConfig()
                val paired = !app.container.vault.getDeviceId().isNullOrBlank() &&
                    !app.container.vault.getDeviceKey().isNullOrBlank()
                if (cfg.forwarderEnabled && paired) {
                    HeartbeatWorker.schedulePeriodic(context)
                    SmsSyncWorker.enqueueNow(context)
                    BNPayForegroundService.start(context)
                }
            } finally {
                pendingResult.finish()
            }
        }
    }
}
