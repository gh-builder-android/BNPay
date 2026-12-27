package com.example.sms

import android.graphics.Bitmap
import android.graphics.Color
import com.example.data.remote.PairingPayload
import com.example.security.UrlValidator
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.MultiFormatReader
import com.google.zxing.PlanarYUVLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject

object QrCodeUtils {

    fun parsePairingQr(raw: String): PairingPayload? {
        return try {
            val json = JSONObject(raw.trim())
            val url = UrlValidator.normalizeHttpsBaseUrl(json.optString("url")) ?: return null
            val deviceId = json.optString("device_id").trim()
            val deviceKey = json.optString("device_key").trim()
            val deviceName = json.optString("device_name").trim().ifBlank { deviceId }
            if (deviceId.isBlank() || deviceKey.isBlank()) return null
            PairingPayload(
                serverUrl = url,
                deviceId = deviceId,
                deviceName = deviceName,
                deviceKey = deviceKey
            )
        } catch (_: Exception) {
            null
        }
    }

    fun generateQrBitmap(content: String, sizePx: Int = 512): Bitmap? {
        return try {
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx)
            val bitmap = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
            for (x in 0 until sizePx) {
                for (y in 0 until sizePx) {
                    bitmap.setPixel(x, y, if (matrix[x, y]) Color.BLACK else Color.WHITE)
                }
            }
            bitmap
        } catch (_: Exception) {
            null
        }
    }

    fun decodeYuvFrame(
        yData: ByteArray,
        width: Int,
        height: Int
    ): String? {
        return try {
            val source = PlanarYUVLuminanceSource(
                yData, width, height, 0, 0, width, height, false
            )
            val bitmap = BinaryBitmap(HybridBinarizer(source))
            MultiFormatReader().decode(bitmap).text
        } catch (_: Exception) {
            null
        }
    }
}
