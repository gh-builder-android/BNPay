package com.example.data.remote

import com.example.security.HmacSigner
import com.example.security.UrlValidator
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

class BNPayApiClient {

    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    private fun safeBase(raw: String): String? = UrlValidator.normalizeHttpsBaseUrl(raw)

    // --- Device HMAC endpoints ---

    suspend fun pingDevice(baseUrl: String, deviceId: String, deviceKey: String): PingResult =
        withContext(Dispatchers.IO) {
            val base = safeBase(baseUrl) ?: return@withContext PingResult(false, error = "শুধু HTTPS সার্ভার URL দিন")
            val body = JSONObject().put("client", "bnpay-android").toString()
            val ts = System.currentTimeMillis() / 1000
            val sig = HmacSigner.sign(deviceKey, ts, body)

            val request = Request.Builder()
                .url("$base/device/ping")
                .addHeader("X-BNPay-Device-Id", deviceId)
                .addHeader("X-BNPay-Timestamp", ts.toString())
                .addHeader("X-BNPay-Signature", "sha256=$sig")
                .post(body.toRequestBody(jsonMedia))
                .build()

            try {
                client.newCall(request).execute().use { res ->
                    val raw = res.body?.string().orEmpty()
                    if (!res.isSuccessful) {
                        return@withContext PingResult(false, error = "HTTP ${res.code}: ${extractError(raw)}")
                    }
                    val json = JSONObject(raw)
                    PingResult(true, deviceName = json.optString("device_name", ""))
                }
            } catch (e: Exception) {
                PingResult(false, error = e.message ?: "নেটওয়ার্ক সমস্যা")
            }
        }

    suspend fun uploadSms(
        baseUrl: String,
        deviceId: String,
        deviceKey: String,
        sender: String,
        smsBody: String,
        timestampSec: Long
    ): SmsUploadResult = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl)
            ?: return@withContext SmsUploadResult(false, false, retryable = false, error = "Invalid HTTPS URL")
        val payload = JSONObject()
            .put("sender", sender)
            .put("body", smsBody)
            .put("timestamp", timestampSec)
            .toString()
        val ts = System.currentTimeMillis() / 1000
        val sig = HmacSigner.sign(deviceKey, ts, payload)

        val request = Request.Builder()
            .url("$base/device/sms")
            .addHeader("X-BNPay-Device-Id", deviceId)
            .addHeader("X-BNPay-Timestamp", ts.toString())
            .addHeader("X-BNPay-Signature", "sha256=$sig")
            .post(payload.toRequestBody(jsonMedia))
            .build()

        try {
            client.newCall(request).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    val retryable = res.code >= 500 || res.code == 429
                    return@withContext SmsUploadResult(
                        ok = false,
                        accepted = false,
                        retryable = retryable,
                        error = "HTTP ${res.code}: ${extractError(raw)}"
                    )
                }
                val json = JSONObject(raw)
                SmsUploadResult(
                    ok = json.optBoolean("ok", true),
                    accepted = json.optBoolean("accepted", false),
                    matchOutcome = json.optString("match_outcome").takeIf { it.isNotBlank() },
                    reason = json.optString("reason").takeIf { it.isNotBlank() }
                )
            }
        } catch (e: Exception) {
            SmsUploadResult(false, false, retryable = true, error = e.message ?: "নেটওয়ার্ক ত্রুটি")
        }
    }

    // --- Built-in Admin Panel endpoints ---

    suspend fun adminLogin(baseUrl: String, password: String): ApiResult<AdminLoginResult> =
        withContext(Dispatchers.IO) {
            val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL ব্যবহার করুন")
            val body = JSONObject().put("password", password).toString()
            val req = Request.Builder()
                .url("$base/admin/login")
                .post(body.toRequestBody(jsonMedia))
                .build()
            executeJson(req) { json ->
                AdminLoginResult(
                    token = json.optString("token").takeIf { it.isNotBlank() && it != "null" },
                    requires2fa = json.optBoolean("requires_2fa", false),
                    tempToken = json.optString("temp_token").takeIf { it.isNotBlank() && it != "null" },
                    totpEnabled = json.optBoolean("totp_enabled", false),
                    recommend2fa = json.optBoolean("recommend_2fa", false)
                )
            }
        }

    suspend fun verifyAdmin2fa(
        baseUrl: String,
        tempToken: String,
        code: String,
        isRecoveryCode: Boolean
    ): ApiResult<String> = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL ব্যবহার করুন")
        val payload = JSONObject().put("temp_token", tempToken).apply {
            if (isRecoveryCode) put("recovery_code", code.trim()) else put("code", code.trim())
        }
        val req = Request.Builder()
            .url("$base/admin/login/verify-2fa")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()
        executeJson(req) { json -> json.getString("token") }
    }

    suspend fun fetch2faStatus(baseUrl: String, token: String): ApiResult<TwoFaStatus> =
        adminGet(baseUrl, token, "/admin/2fa/status") { json ->
            TwoFaStatus(
                totpEnabled = json.optBoolean("totp_enabled", false),
                recoveryCodesRemaining = json.optInt("recovery_codes_remaining", 0)
            )
        }

    suspend fun setup2fa(baseUrl: String, token: String): ApiResult<TwoFaSetupResult> =
        adminPost(baseUrl, token, "/admin/2fa/setup", JSONObject()) { json ->
            TwoFaSetupResult(
                secret = json.getString("secret"),
                otpAuthUri = json.getString("otpauth_uri")
            )
        }

    suspend fun enable2fa(baseUrl: String, token: String, otpCode: String): ApiResult<List<String>> =
        adminPost(baseUrl, token, "/admin/2fa/enable", JSONObject().put("code", otpCode.trim())) { json ->
            val arr = json.optJSONArray("recovery_codes") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) add(arr.getString(i))
            }
        }

    suspend fun disable2fa(
        baseUrl: String,
        token: String,
        password: String,
        code: String
    ): ApiResult<Unit> = adminPost(
        baseUrl,
        token,
        "/admin/2fa/disable",
        JSONObject().put("password", password).put("code", code.trim())
    ) {}

    suspend fun fetchDashboard(baseUrl: String, token: String): ApiResult<AdminDashboard> =
        adminGet(baseUrl, token, "/admin/dashboard") { json ->
            AdminDashboard(
                todayPoisha = json.optLong("today_poisha", 0),
                todayOrders = json.optInt("today_orders", 0),
                monthPoisha = json.optLong("month_poisha", 0),
                monthOrders = json.optInt("month_orders", 0),
                pendingCount = json.optInt("pending_count", 0),
                reviewCount = json.optInt("review_count", 0),
                paidCount = json.optInt("paid_count", 0),
                devicesOnline = json.optInt("devices_online", 0),
                devicesTotal = json.optInt("devices_total", 0)
            )
        }

    suspend fun fetchOrders(
        baseUrl: String,
        token: String,
        statusFilter: String = "",
        query: String = ""
    ): ApiResult<List<AdminOrder>> {
        val params = buildList {
            if (statusFilter.isNotBlank()) add("status=${URLEncoder.encode(statusFilter, "UTF-8")}")
            if (query.isNotBlank()) add("q=${URLEncoder.encode(query, "UTF-8")}")
        }
        val path = if (params.isEmpty()) "/admin/orders" else "/admin/orders?${params.joinToString("&")}"
        return adminGet(baseUrl, token, path) { json ->
            val arr = json.optJSONArray("orders") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.getJSONObject(i)
                    add(
                        AdminOrder(
                            id = o.getString("id"),
                            projectName = o.optString("project_name", "—"),
                            externalRef = o.optString("external_ref").takeIf { it.isNotBlank() && it != "null" },
                            amountPoisha = o.optLong("amount_poisha", 0),
                            method = o.optString("method").takeIf { it.isNotBlank() && it != "null" },
                            status = o.optString("status", "pending"),
                            trxId = o.optString("trx_id").takeIf { it.isNotBlank() && it != "null" },
                            reviewReason = o.optString("review_reason").takeIf { it.isNotBlank() && it != "null" },
                            createdAtSec = o.optLong("created_at", 0)
                        )
                    )
                }
            }
        }
    }

    suspend fun approveOrder(baseUrl: String, token: String, orderId: String, note: String): ApiResult<Unit> =
        adminPost(baseUrl, token, "/admin/orders/$orderId/approve", JSONObject().put("note", note)) {}

    suspend fun rejectOrder(baseUrl: String, token: String, orderId: String, note: String): ApiResult<Unit> =
        adminPost(baseUrl, token, "/admin/orders/$orderId/reject", JSONObject().put("note", note)) {}

    suspend fun fetchPayments(baseUrl: String, token: String): ApiResult<List<AdminPayment>> =
        adminGet(baseUrl, token, "/admin/payments") { json ->
            val arr = json.optJSONArray("payments") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val p = arr.getJSONObject(i)
                    add(
                        AdminPayment(
                            id = p.getString("id"),
                            method = p.optString("method"),
                            trxId = p.optString("trx_id"),
                            amountPoisha = p.optLong("amount_poisha", 0),
                            sender = p.optString("sender"),
                            status = p.optString("status"),
                            orderId = p.optString("order_id").takeIf { it.isNotBlank() && it != "null" },
                            receivedAtSec = p.optLong("received_at", 0)
                        )
                    )
                }
            }
        }

    suspend fun fetchProjects(baseUrl: String, token: String): ApiResult<List<AdminProject>> =
        adminGet(baseUrl, token, "/admin/projects") { json ->
            val arr = json.optJSONArray("projects") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val p = arr.getJSONObject(i)
                    add(
                        AdminProject(
                            id = p.getString("id"),
                            name = p.optString("name"),
                            brandName = p.optString("brand_name").takeIf { it.isNotBlank() && it != "null" },
                            logoUrl = p.optString("logo_url").takeIf { it.isNotBlank() && it != "null" },
                            apiKeyPrefix = p.optString("api_key_prefix"),
                            webhookUrl = p.optString("webhook_url").takeIf { it.isNotBlank() && it != "null" },
                            allowedRedirectDomains = p.optString("allowed_redirect_domains"),
                            defaultRedirectUrl = p.optString("default_redirect_url").takeIf { it.isNotBlank() && it != "null" },
                            bkashEnabled = p.optInt("bkash_enabled", 1) == 1,
                            nagadEnabled = p.optInt("nagad_enabled", 1) == 1,
                            enabled = p.optInt("enabled", 1) == 1
                        )
                    )
                }
            }
        }

    suspend fun createProject(
        baseUrl: String,
        token: String,
        name: String,
        brandName: String?,
        logoUrl: String?,
        webhookUrl: String?,
        allowedDomains: String,
        defaultRedirectUrl: String?,
        bkashEnabled: Boolean,
        nagadEnabled: Boolean
    ): ApiResult<CreatedProjectResult> {
        val payload = JSONObject()
            .put("name", name.trim())
            .put("brand_name", brandName?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("logo_url", logoUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("webhook_url", webhookUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("allowed_redirect_domains", allowedDomains.trim())
            .put("default_redirect_url", defaultRedirectUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("bkash_enabled", bkashEnabled)
            .put("nagad_enabled", nagadEnabled)
        return adminPost(baseUrl, token, "/admin/projects", payload) { json ->
            CreatedProjectResult(
                id = json.getString("id"),
                name = json.getString("name"),
                apiKey = json.getString("api_key"),
                webhookSecret = json.optString("webhook_secret")
            )
        }
    }

    suspend fun toggleProject(baseUrl: String, token: String, projectId: String, enabled: Boolean): ApiResult<Unit> =
        adminPatch(baseUrl, token, "/admin/projects/$projectId", JSONObject().put("enabled", enabled)) {}

    suspend fun updateProjectMethods(
        baseUrl: String,
        token: String,
        projectId: String,
        bkashEnabled: Boolean,
        nagadEnabled: Boolean
    ): ApiResult<Unit> = adminPatch(
        baseUrl,
        token,
        "/admin/projects/$projectId",
        JSONObject().put("bkash_enabled", bkashEnabled).put("nagad_enabled", nagadEnabled)
    ) {}

    suspend fun rotateProjectKey(
        baseUrl: String,
        token: String,
        projectId: String,
        projectName: String
    ): ApiResult<CreatedProjectResult> =
        adminPost(baseUrl, token, "/admin/projects/$projectId/rotate-key", JSONObject()) { json ->
            CreatedProjectResult(
                id = projectId,
                name = projectName,
                apiKey = json.getString("api_key"),
                webhookSecret = ""
            )
        }

    suspend fun updateProject(
        baseUrl: String,
        token: String,
        projectId: String,
        name: String,
        brandName: String?,
        logoUrl: String?,
        webhookUrl: String?,
        allowedDomains: String,
        defaultRedirectUrl: String?,
        bkashEnabled: Boolean,
        nagadEnabled: Boolean,
        enabled: Boolean
    ): ApiResult<ProjectUpdateResult> {
        val payload = JSONObject()
            .put("name", name.trim())
            .put("brand_name", brandName?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("logo_url", logoUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("webhook_url", webhookUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("allowed_redirect_domains", allowedDomains.trim())
            .put("default_redirect_url", defaultRedirectUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("bkash_enabled", bkashEnabled)
            .put("nagad_enabled", nagadEnabled)
            .put("enabled", enabled)
        return adminPatch(baseUrl, token, "/admin/projects/$projectId", payload) { json ->
            ProjectUpdateResult(
                id = json.optString("id", projectId),
                keyRotated = json.optBoolean("key_rotated", false),
                apiKey = json.optString("api_key").takeIf { it.isNotBlank() && it != "null" },
                apiKeyPrefix = json.optString("api_key_prefix").takeIf { it.isNotBlank() && it != "null" }
            )
        }
    }

    suspend fun deleteProject(
        baseUrl: String,
        token: String,
        projectId: String,
        confirmName: String
    ): ApiResult<Unit> = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL দিন")
        val payload = JSONObject().put("confirm_name", confirmName.trim()).toString()
        val req = Request.Builder()
            .url("$base/admin/projects/$projectId")
            .addHeader("Authorization", "Bearer $token")
            .delete(payload.toRequestBody(jsonMedia))
            .build()
        executeJson(req) {}
    }

    suspend fun fetchDevices(baseUrl: String, token: String): ApiResult<List<AdminDevice>> =
        adminGet(baseUrl, token, "/admin/devices") { json ->
            val arr = json.optJSONArray("devices") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val d = arr.getJSONObject(i)
                    add(
                        AdminDevice(
                            id = d.getString("id"),
                            name = d.optString("name"),
                            keyPrefix = d.optString("key_prefix"),
                            online = d.optBoolean("online", false),
                            revoked = d.optInt("revoked", 0) == 1,
                            lastSeenAtSec = if (d.isNull("last_seen_at")) null else d.optLong("last_seen_at")
                        )
                    )
                }
            }
        }

    suspend fun createDevice(baseUrl: String, token: String, name: String): ApiResult<CreatedDeviceResult> =
        adminPost(baseUrl, token, "/admin/devices", JSONObject().put("name", name.trim())) { json ->
            CreatedDeviceResult(
                id = json.getString("id"),
                name = json.getString("name"),
                deviceKey = json.getString("device_key"),
                qrPayload = json.getString("qr_payload")
            )
        }

    suspend fun revokeDevice(baseUrl: String, token: String, deviceId: String): ApiResult<Unit> =
        adminPost(baseUrl, token, "/admin/devices/$deviceId/revoke", JSONObject()) {}

    suspend fun fetchSettings(baseUrl: String, token: String): ApiResult<AdminSettings> =
        adminGet(baseUrl, token, "/admin/settings") { json ->
            val s = json.getJSONObject("settings")
            AdminSettings(
                businessName = s.optString("business_name", "BNPay Merchant"),
                logoUrl = s.optString("logo_url").takeIf { it.isNotBlank() && it != "null" },
                bkashNumber = s.optString("bkash_number"),
                bkashType = s.optString("bkash_type", "Personal"),
                nagadNumber = s.optString("nagad_number"),
                nagadType = s.optString("nagad_type", "Personal"),
                orderExpiryMinutes = s.optInt("order_expiry_minutes", 30),
                smsWindowBeforeMinutes = s.optInt("sms_window_before_minutes", 15)
            )
        }

    suspend fun saveSettings(baseUrl: String, token: String, settings: AdminSettings): ApiResult<Unit> {
        val payload = JSONObject()
            .put("business_name", settings.businessName.trim())
            .put("logo_url", settings.logoUrl?.trim()?.takeIf { it.isNotEmpty() } ?: JSONObject.NULL)
            .put("bkash_number", settings.bkashNumber.trim())
            .put("bkash_type", settings.bkashType.trim())
            .put("nagad_number", settings.nagadNumber.trim())
            .put("nagad_type", settings.nagadType.trim())
            .put("order_expiry_minutes", settings.orderExpiryMinutes)
            .put("sms_window_before_minutes", settings.smsWindowBeforeMinutes)
        return adminPut(baseUrl, token, "/admin/settings", payload) {}
    }

    suspend fun fetchParserRules(baseUrl: String, token: String): ApiResult<List<ParserRule>> =
        adminGet(baseUrl, token, "/admin/parser-rules") { json ->
            val arr = json.optJSONArray("rules") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val r = arr.getJSONObject(i)
                    add(
                        ParserRule(
                            id = r.getString("id"),
                            method = r.optString("method"),
                            name = r.optString("name"),
                            senderPattern = r.optString("sender_pattern"),
                            bodyRegex = r.optString("body_regex"),
                            amountGroup = r.optInt("amount_group", 1),
                            trxIdGroup = r.optInt("trx_id_group", 2),
                            rejectKeywords = r.optString("reject_keywords"),
                            enabled = r.optInt("enabled", 1) == 1,
                            notes = r.optString("notes").takeIf { it.isNotBlank() && it != "null" }
                        )
                    )
                }
            }
        }

    suspend fun updateParserRule(baseUrl: String, token: String, rule: ParserRule): ApiResult<Unit> {
        val payload = JSONObject()
            .put("sender_pattern", rule.senderPattern.trim())
            .put("body_regex", rule.bodyRegex.trim())
            .put("amount_group", rule.amountGroup)
            .put("trx_id_group", rule.trxIdGroup)
            .put("reject_keywords", rule.rejectKeywords.trim())
            .put("enabled", rule.enabled)
        return adminPut(baseUrl, token, "/admin/parser-rules/${rule.id}", payload) {}
    }

    suspend fun testParserRule(
        baseUrl: String,
        token: String,
        sender: String,
        smsBody: String
    ): ApiResult<ParserTestResult> = adminPost(
        baseUrl,
        token,
        "/admin/parser-rules/test",
        JSONObject().put("sender", sender.trim()).put("body", smsBody)
    ) { json ->
        val r = json.getJSONObject("result")
        ParserTestResult(
            accepted = r.optBoolean("accepted", false),
            method = r.optString("method").takeIf { it.isNotBlank() && it != "null" },
            amountPoisha = if (r.has("amountPoisha") && !r.isNull("amountPoisha")) r.optLong("amountPoisha") else null,
            trxId = r.optString("trxId").takeIf { it.isNotBlank() && it != "null" },
            reason = r.optString("reason").takeIf { it.isNotBlank() && it != "null" }
        )
    }

    suspend fun fetchWebhookLogs(baseUrl: String, token: String): ApiResult<List<AdminLogItem>> =
        adminGet(baseUrl, token, "/admin/webhook-logs") { json ->
            val arr = json.optJSONArray("logs") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val l = arr.getJSONObject(i)
                    val httpCode = if (l.has("status_code") && !l.isNull("status_code")) "HTTP ${l.optInt("status_code")}" else ""
                    val deliveredLabel = if (l.optInt("delivered", 0) == 1) "পাঠানো হয়েছে" else "অপেক্ষমাণ"
                    add(
                        AdminLogItem(
                            id = l.optString("id"),
                            title = l.optString("event", "webhook"),
                            subtitle = l.optString("url", "—"),
                            status = listOf(deliveredLabel, httpCode).filter { it.isNotBlank() }.joinToString(" · "),
                            createdAtSec = l.optLong("created_at", 0)
                        )
                    )
                }
            }
        }

    suspend fun fetchAuditLogs(baseUrl: String, token: String): ApiResult<List<AdminLogItem>> =
        adminGet(baseUrl, token, "/admin/audit-logs") { json ->
            val arr = json.optJSONArray("logs") ?: JSONArray()
            buildList {
                for (i in 0 until arr.length()) {
                    val l = arr.getJSONObject(i)
                    add(
                        AdminLogItem(
                            id = l.optString("id"),
                            title = l.optString("action", "audit"),
                            subtitle = "${l.optString("actor", "admin")} · ${l.optString("target_type")}",
                            status = l.optString("target_id", "OK"),
                            createdAtSec = l.optLong("created_at", 0)
                        )
                    )
                }
            }
        }

    private suspend fun <T> adminGet(
        baseUrl: String,
        token: String,
        path: String,
        mapper: (JSONObject) -> T
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL দিন")
        val req = Request.Builder()
            .url("$base$path")
            .addHeader("Authorization", "Bearer $token")
            .get()
            .build()
        executeJson(req, mapper)
    }

    private suspend fun <T> adminPost(
        baseUrl: String,
        token: String,
        path: String,
        body: JSONObject,
        mapper: (JSONObject) -> T
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL দিন")
        val req = Request.Builder()
            .url("$base$path")
            .addHeader("Authorization", "Bearer $token")
            .post(body.toString().toRequestBody(jsonMedia))
            .build()
        executeJson(req, mapper)
    }

    private suspend fun <T> adminPut(
        baseUrl: String,
        token: String,
        path: String,
        body: JSONObject,
        mapper: (JSONObject) -> T
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL দিন")
        val req = Request.Builder()
            .url("$base$path")
            .addHeader("Authorization", "Bearer $token")
            .put(body.toString().toRequestBody(jsonMedia))
            .build()
        executeJson(req, mapper)
    }

    private suspend fun <T> adminPatch(
        baseUrl: String,
        token: String,
        path: String,
        body: JSONObject,
        mapper: (JSONObject) -> T
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        val base = safeBase(baseUrl) ?: return@withContext ApiResult.Failure("শুধু HTTPS URL দিন")
        val req = Request.Builder()
            .url("$base$path")
            .addHeader("Authorization", "Bearer $token")
            .patch(body.toString().toRequestBody(jsonMedia))
            .build()
        executeJson(req, mapper)
    }

    private fun <T> executeJson(req: Request, mapper: (JSONObject) -> T): ApiResult<T> {
        return try {
            client.newCall(req).execute().use { res ->
                val raw = res.body?.string().orEmpty()
                if (res.code == 401) {
                    return ApiResult.Failure("সেশন শেষ হয়েছে বা পাসওয়ার্ড ভুল", 401, unauthorized = true)
                }
                if (!res.isSuccessful) {
                    return ApiResult.Failure(extractError(raw).ifBlank { "HTTP ${res.code}" }, res.code)
                }
                val json = if (raw.isBlank()) JSONObject() else JSONObject(raw)
                ApiResult.Success(mapper(json))
            }
        } catch (e: Exception) {
            ApiResult.Failure(e.message ?: "সার্ভারে যুক্ত হওয়া যায়নি")
        }
    }

    private fun extractError(raw: String): String {
        return try {
            JSONObject(raw).optString("error", raw.take(120))
        } catch (_: Exception) {
            raw.take(120)
        }
    }
}
