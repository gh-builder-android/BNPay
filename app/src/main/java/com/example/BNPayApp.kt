package com.example

import android.app.Application
import com.example.data.local.AppPreferences
import com.example.data.local.BNPayDatabase
import com.example.data.local.SmsQueueRepository
import com.example.data.remote.BNPayApiClient
import com.example.security.SecureVault

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import com.example.sms.HeartbeatWorker

class AppContainer(context: Application) {
    val vault = SecureVault(context)
    val preferences = AppPreferences(context)
    val database = BNPayDatabase.getInstance(context)
    val queueRepository = SmsQueueRepository(database.smsQueueDao())
    val apiClient = BNPayApiClient()
}

class BNPayApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
        CoroutineScope(SupervisorJob() + Dispatchers.IO).launch {
            val cfg = container.preferences.getConfig()
            val paired = !container.vault.getDeviceId().isNullOrBlank() &&
                !container.vault.getDeviceKey().isNullOrBlank()
            if (cfg.forwarderEnabled && paired) {
                HeartbeatWorker.schedulePeriodic(this@BNPayApp)
            }
        }
    }
}
