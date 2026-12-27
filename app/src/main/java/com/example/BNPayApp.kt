package com.example

import android.app.Application
import com.example.data.local.AppPreferences
import com.example.data.local.BNPayDatabase
import com.example.data.local.SmsQueueRepository
import com.example.data.remote.BNPayApiClient
import com.example.security.SecureVault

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
    }
}
