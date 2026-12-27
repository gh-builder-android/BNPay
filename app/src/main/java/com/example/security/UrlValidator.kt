package com.example.security

import java.net.URI

object UrlValidator {
    /**
     * Strictly allows HTTPS URLs only (Blueprint Section 9).
     * Strips trailing slashes and rejects paths with credentials or non-HTTPS schemes.
     */
    fun normalizeHttpsBaseUrl(raw: String): String? {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return null
        return try {
            val uri = URI(trimmed)
            if (!"https".equals(uri.scheme, ignoreCase = true)) return null
            val host = uri.host ?: return null
            if (host.isBlank() || uri.userInfo != null) return null
            val portPart = if (uri.port != -1 && uri.port != 443) ":${uri.port}" else ""
            "https://$host$portPart"
        } catch (_: Exception) {
            null
        }
    }

    fun isAllowedSmsSender(sender: String): Boolean {
        val normalized = sender.trim().lowercase()
        return normalized == "bkash" || normalized == "nagad"
    }
}
