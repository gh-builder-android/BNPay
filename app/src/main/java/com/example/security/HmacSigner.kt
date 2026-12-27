package com.example.security

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * Matches Cloudflare Worker canonical HMAC format byte-for-byte:
 * HMAC-SHA256(secret, "${timestamp}\n${rawBody}") rendered as lowercase hex.
 */
object HmacSigner {
    private const val ALGORITHM = "HmacSHA256"

    fun sign(secret: String, timestampSec: Long, rawBody: String): String {
        val canonical = "$timestampSec\n$rawBody"
        val mac = Mac.getInstance(ALGORITHM)
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), ALGORITHM))
        val bytes = mac.doFinal(canonical.toByteArray(Charsets.UTF_8))
        return buildString(bytes.size * 2) {
            for (b in bytes) {
                append(String.format("%02x", b))
            }
        }
    }
}
