package com.example.data.local

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.bnpayDataStore by preferencesDataStore(name = "bnpay_prefs")

data class NonSecretConfig(
    val serverUrl: String = "",
    val deviceName: String = "",
    val forwarderEnabled: Boolean = true,
    val lastPingAtMs: Long = 0L,
    val lastPingOk: Boolean = false,
    val lastPingMessage: String = ""
)

class AppPreferences(private val context: Context) {

    val configFlow: Flow<NonSecretConfig> = context.bnpayDataStore.data.map { prefs ->
        NonSecretConfig(
            serverUrl = prefs[KEY_SERVER_URL].orEmpty(),
            deviceName = prefs[KEY_DEVICE_NAME].orEmpty(),
            forwarderEnabled = prefs[KEY_FORWARDER_ENABLED] ?: true,
            lastPingAtMs = prefs[KEY_LAST_PING_AT] ?: 0L,
            lastPingOk = prefs[KEY_LAST_PING_OK] ?: false,
            lastPingMessage = prefs[KEY_LAST_PING_MSG].orEmpty()
        )
    }

    suspend fun getConfig(): NonSecretConfig = configFlow.first()

    suspend fun saveServerUrl(url: String) {
        context.bnpayDataStore.edit { it[KEY_SERVER_URL] = url.trim().trimEnd('/') }
    }

    suspend fun savePairingMeta(serverUrl: String, deviceName: String) {
        context.bnpayDataStore.edit {
            it[KEY_SERVER_URL] = serverUrl.trim().trimEnd('/')
            it[KEY_DEVICE_NAME] = deviceName.trim()
        }
    }

    suspend fun setForwarderEnabled(enabled: Boolean) {
        context.bnpayDataStore.edit { it[KEY_FORWARDER_ENABLED] = enabled }
    }

    suspend fun savePingStatus(ok: Boolean, message: String) {
        context.bnpayDataStore.edit {
            it[KEY_LAST_PING_AT] = System.currentTimeMillis()
            it[KEY_LAST_PING_OK] = ok
            it[KEY_LAST_PING_MSG] = message
        }
    }

    suspend fun clearPairingMeta() {
        context.bnpayDataStore.edit {
            it[KEY_DEVICE_NAME] = ""
            it[KEY_LAST_PING_AT] = 0L
            it[KEY_LAST_PING_OK] = false
            it[KEY_LAST_PING_MSG] = ""
        }
    }

    companion object {
        private val KEY_SERVER_URL = stringPreferencesKey("server_url")
        private val KEY_DEVICE_NAME = stringPreferencesKey("device_name")
        private val KEY_FORWARDER_ENABLED = booleanPreferencesKey("forwarder_enabled")
        private val KEY_LAST_PING_AT = longPreferencesKey("last_ping_at")
        private val KEY_LAST_PING_OK = booleanPreferencesKey("last_ping_ok")
        private val KEY_LAST_PING_MSG = stringPreferencesKey("last_ping_msg")
    }
}
