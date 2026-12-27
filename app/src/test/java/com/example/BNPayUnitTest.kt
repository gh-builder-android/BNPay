package com.example

import com.example.data.remote.formatPoishaToBdt
import com.example.security.HmacSigner
import com.example.security.UrlValidator
import com.example.sms.QrCodeUtils
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class BNPayUnitTest {

    @Test
    fun urlValidator_enforcesHttpsOnly() {
        assertEquals("https://bnpay.workers.dev", UrlValidator.normalizeHttpsBaseUrl("https://bnpay.workers.dev/"))
        assertNull(UrlValidator.normalizeHttpsBaseUrl("http://bnpay.workers.dev"))
        assertNull(UrlValidator.normalizeHttpsBaseUrl("not-a-url"))
        assertNull(UrlValidator.normalizeHttpsBaseUrl("https://user:pass@bnpay.workers.dev"))
    }

    @Test
    fun senderFilter_acceptsOnlyExactBkashAndNagad() {
        assertTrue(UrlValidator.isAllowedSmsSender("bKash"))
        assertTrue(UrlValidator.isAllowedSmsSender("NAGAD"))
        assertTrue(UrlValidator.isAllowedSmsSender(" nagad "))
        assertFalse(UrlValidator.isAllowedSmsSender("bKash-Promo"))
        assertFalse(UrlValidator.isAllowedSmsSender("01700000000"))
        assertFalse(UrlValidator.isAllowedSmsSender("GP"))
    }

    @Test
    fun hmacSigner_isDeterministicAndLowercaseHex() {
        val sig1 = HmacSigner.sign("secret", 1700000000L, "{\"a\":1}")
        val sig2 = HmacSigner.sign("secret", 1700000000L, "{\"a\":1}")
        assertEquals(64, sig1.length)
        assertEquals(sig1, sig2)
        assertTrue(sig1.matches(Regex("[0-9a-f]{64}")))
    }

    @Test
    fun qrParser_acceptsValidHttpsPayloadAndRejectsHttp() {
        val valid = """{"v":1,"url":"https://bnpay.workers.dev","device_id":"dev_123","device_name":"Phone 1","device_key":"bnd_abc"}"""
        val parsed = QrCodeUtils.parsePairingQr(valid)
        assertNotNull(parsed)
        assertEquals("https://bnpay.workers.dev", parsed?.serverUrl)
        assertEquals("dev_123", parsed?.deviceId)

        val insecure = """{"v":1,"url":"http://bnpay.workers.dev","device_id":"dev_123","device_key":"bnd_abc"}"""
        assertNull(QrCodeUtils.parsePairingQr(insecure))
    }

    @Test
    fun formatPoisha_rendersCleanBdt() {
        assertEquals("৳500", formatPoishaToBdt(50000L))
        assertEquals("৳125.50", formatPoishaToBdt(12550L))
    }
}
