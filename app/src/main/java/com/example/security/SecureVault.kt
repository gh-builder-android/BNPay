package com.example.security

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Encrypts sensitive BNPay credentials (device HMAC key, device ID, admin session token)
 * using a hardware-backed AES-256-GCM key in Android Keystore.
 */
class SecureVault(context: Context) {

    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE_PROVIDER).apply { load(null) }
        val existing = keyStore.getKey(KEY_ALIAS, null)
        if (existing is SecretKey) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE_PROVIDER)
        val spec = KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    private fun encrypt(plainText: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val cipherBytes = cipher.doFinal(plainText.toByteArray(Charsets.UTF_8))
        val combined = ByteArray(iv.size + cipherBytes.size)
        System.arraycopy(iv, 0, combined, 0, iv.size)
        System.arraycopy(cipherBytes, 0, combined, iv.size, cipherBytes.size)
        return Base64.encodeToString(combined, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String? {
        return try {
            val combined = Base64.decode(encoded, Base64.NO_WRAP)
            if (combined.size <= IV_SIZE_BYTES) return null
            val iv = combined.copyOfRange(0, IV_SIZE_BYTES)
            val cipherBytes = combined.copyOfRange(IV_SIZE_BYTES, combined.size)
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(TAG_BITS, iv))
            String(cipher.doFinal(cipherBytes), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    fun putSecret(key: String, value: String?) {
        val editor = prefs.edit()
        if (value.isNullOrEmpty()) {
            editor.remove(key)
        } else {
            editor.putString(key, encrypt(value))
        }
        editor.apply()
    }

    fun getSecret(key: String): String? {
        val encoded = prefs.getString(key, null) ?: return null
        return decrypt(encoded)
    }

    fun getDeviceId(): String? = getSecret(KEY_DEVICE_ID)
    fun getDeviceKey(): String? = getSecret(KEY_DEVICE_SECRET)
    fun getAdminToken(): String? = getSecret(KEY_ADMIN_TOKEN)

    fun saveDeviceCredentials(deviceId: String, deviceKey: String) {
        putSecret(KEY_DEVICE_ID, deviceId.trim())
        putSecret(KEY_DEVICE_SECRET, deviceKey.trim())
    }

    fun clearDeviceCredentials() {
        putSecret(KEY_DEVICE_ID, null)
        putSecret(KEY_DEVICE_SECRET, null)
    }

    fun saveAdminToken(token: String?) {
        putSecret(KEY_ADMIN_TOKEN, token)
    }

    /**
     * Saves project API key and/or webhook secret encrypted offline in Android Keystore.
     * Passing null/blank for one field preserves the previously saved value for that field
     * (so rotating/regenerating only the API key keeps the saved webhook secret intact).
     */
    fun saveProjectCredentials(projectId: String, apiKey: String?, webhookSecret: String?) {
        val cleanId = projectId.trim()
        if (cleanId.isEmpty()) return
        if (!apiKey.isNullOrBlank()) {
            putSecret(KEY_PRJ_API_PREFIX + cleanId, apiKey.trim())
        }
        if (!webhookSecret.isNullOrBlank()) {
            putSecret(KEY_PRJ_WH_PREFIX + cleanId, webhookSecret.trim())
        }
    }

    fun getProjectCredentials(projectId: String): StoredProjectSecrets {
        val cleanId = projectId.trim()
        if (cleanId.isEmpty()) return StoredProjectSecrets()
        return StoredProjectSecrets(
            apiKey = getSecret(KEY_PRJ_API_PREFIX + cleanId),
            webhookSecret = getSecret(KEY_PRJ_WH_PREFIX + cleanId)
        )
    }

    fun getAllProjectCredentials(): Map<String, StoredProjectSecrets> {
        val ids = mutableSetOf<String>()
        prefs.all.keys.forEach { key ->
            when {
                key.startsWith(KEY_PRJ_API_PREFIX) -> ids.add(key.removePrefix(KEY_PRJ_API_PREFIX))
                key.startsWith(KEY_PRJ_WH_PREFIX) -> ids.add(key.removePrefix(KEY_PRJ_WH_PREFIX))
            }
        }
        return ids.associateWith { getProjectCredentials(it) }
            .filterValues { !it.apiKey.isNullOrBlank() || !it.webhookSecret.isNullOrBlank() }
    }

    fun clearProjectCredentials(projectId: String) {
        val cleanId = projectId.trim()
        if (cleanId.isEmpty()) return
        putSecret(KEY_PRJ_API_PREFIX + cleanId, null)
        putSecret(KEY_PRJ_WH_PREFIX + cleanId, null)
    }

    companion object {
        private const val KEYSTORE_PROVIDER = "AndroidKeyStore"
        private const val KEY_ALIAS = "bnpay_master_aes_key"
        private const val PREFS_NAME = "bnpay_secure_vault"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val IV_SIZE_BYTES = 12
        private const val TAG_BITS = 128

        private const val KEY_DEVICE_ID = "enc_device_id"
        private const val KEY_DEVICE_SECRET = "enc_device_secret"
        private const val KEY_ADMIN_TOKEN = "enc_admin_token"
        private const val KEY_PRJ_API_PREFIX = "enc_prj_api_key_"
        private const val KEY_PRJ_WH_PREFIX = "enc_prj_whsec_"
    }
}

data class StoredProjectSecrets(
    val apiKey: String? = null,
    val webhookSecret: String? = null
)
