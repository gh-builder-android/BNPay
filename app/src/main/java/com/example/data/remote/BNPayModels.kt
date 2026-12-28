package com.example.data.remote

data class PairingPayload(
    val serverUrl: String,
    val deviceId: String,
    val deviceName: String,
    val deviceKey: String
)

data class SmsUploadResult(
    val ok: Boolean,
    val accepted: Boolean,
    val matchOutcome: String? = null,
    val reason: String? = null,
    val retryable: Boolean = false,
    val error: String? = null
)

data class PingResult(
    val ok: Boolean,
    val deviceName: String? = null,
    val error: String? = null
)

data class AdminLoginResult(
    val token: String? = null,
    val requires2fa: Boolean = false,
    val tempToken: String? = null,
    val totpEnabled: Boolean = false,
    val recommend2fa: Boolean = false
)

data class TwoFaStatus(
    val totpEnabled: Boolean = false,
    val recoveryCodesRemaining: Int = 0
)

data class TwoFaSetupResult(
    val secret: String,
    val otpAuthUri: String
)

data class AdminDashboard(
    val todayPoisha: Long,
    val todayOrders: Int,
    val monthPoisha: Long,
    val monthOrders: Int,
    val pendingCount: Int,
    val reviewCount: Int,
    val paidCount: Int,
    val devicesOnline: Int,
    val devicesTotal: Int
)

data class AdminOrder(
    val id: String,
    val projectName: String,
    val externalRef: String?,
    val amountPoisha: Long,
    val method: String?,
    val status: String,
    val trxId: String?,
    val reviewReason: String?,
    val createdAtSec: Long
)

data class AdminPayment(
    val id: String,
    val method: String,
    val trxId: String,
    val amountPoisha: Long,
    val sender: String,
    val status: String,
    val orderId: String?,
    val receivedAtSec: Long
)

data class AdminProject(
    val id: String,
    val name: String,
    val brandName: String?,
    val logoUrl: String?,
    val apiKeyPrefix: String,
    val webhookUrl: String?,
    val allowedRedirectDomains: String,
    val defaultRedirectUrl: String?,
    val bkashEnabled: Boolean,
    val nagadEnabled: Boolean,
    val enabled: Boolean
)

data class CreatedProjectResult(
    val id: String,
    val name: String,
    val apiKey: String,
    val webhookSecret: String
)

data class ProjectUpdateResult(
    val id: String,
    val keyRotated: Boolean,
    val apiKey: String? = null,
    val apiKeyPrefix: String? = null
)

data class AdminDevice(
    val id: String,
    val name: String,
    val keyPrefix: String,
    val online: Boolean,
    val revoked: Boolean,
    val lastSeenAtSec: Long?
)

data class CreatedDeviceResult(
    val id: String,
    val name: String,
    val deviceKey: String,
    val qrPayload: String
)

data class AdminSettings(
    val businessName: String,
    val logoUrl: String?,
    val bkashNumber: String,
    val bkashType: String,
    val nagadNumber: String,
    val nagadType: String,
    val orderExpiryMinutes: Int,
    val smsWindowBeforeMinutes: Int
)

data class ParserRule(
    val id: String,
    val method: String,
    val name: String,
    val senderPattern: String,
    val bodyRegex: String,
    val amountGroup: Int,
    val trxIdGroup: Int,
    val rejectKeywords: String,
    val enabled: Boolean,
    val notes: String?
)

data class ParserTestResult(
    val accepted: Boolean,
    val method: String? = null,
    val amountPoisha: Long? = null,
    val trxId: String? = null,
    val reason: String? = null
)

data class AdminLogItem(
    val id: String,
    val title: String,
    val subtitle: String,
    val status: String,
    val createdAtSec: Long
)

sealed class ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>()
    data class Failure(val message: String, val code: Int = 0, val unauthorized: Boolean = false) : ApiResult<Nothing>()
}

fun formatPoishaToBdt(poisha: Long): String {
    val whole = poisha / 100
    val frac = kotlin.math.abs(poisha % 100)
    return if (frac == 0L) "৳$whole" else String.format("৳%d.%02d", whole, frac)
}
