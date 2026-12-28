package com.example.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.BNPayApp
import com.example.data.local.NonSecretConfig
import com.example.data.local.SmsQueueEntity
import com.example.data.remote.AdminDashboard
import com.example.data.remote.AdminDevice
import com.example.data.remote.AdminLogItem
import com.example.data.remote.AdminOrder
import com.example.data.remote.AdminPayment
import com.example.data.remote.AdminProject
import com.example.data.remote.AdminSettings
import com.example.data.remote.ApiResult
import com.example.data.remote.CreatedDeviceResult
import com.example.data.remote.CreatedProjectResult
import com.example.data.remote.PairingPayload
import com.example.data.remote.ParserRule
import com.example.data.remote.ParserTestResult
import com.example.data.remote.TwoFaSetupResult
import com.example.data.remote.TwoFaStatus
import com.example.security.StoredProjectSecrets
import com.example.security.UrlValidator
import com.example.sms.BNPayForegroundService
import com.example.sms.HeartbeatWorker
import com.example.sms.QrCodeUtils
import com.example.sms.SmsSyncWorker
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AdminUiState(
    val isAuthenticated: Boolean = false,
    val pending2faToken: String? = null,
    val pending2faServerUrl: String = "",
    val twoFaStatus: TwoFaStatus = TwoFaStatus(),
    val twoFaSetup: TwoFaSetupResult? = null,
    val newRecoveryCodes: List<String> = emptyList(),
    val isLoading: Boolean = false,
    val error: String? = null,
    val activeSubTab: Int = 0, // 0=Dash,1=Orders,2=Payments,3=Projects,4=Devices,5=Parser,6=Settings,7=Logs
    val dashboard: AdminDashboard? = null,
    val orders: List<AdminOrder> = emptyList(),
    val orderFilter: String = "",
    val orderQuery: String = "",
    val payments: List<AdminPayment> = emptyList(),
    val projects: List<AdminProject> = emptyList(),
    val devices: List<AdminDevice> = emptyList(),
    val settings: AdminSettings? = null,
    val parserRules: List<ParserRule> = emptyList(),
    val parserTestResult: ParserTestResult? = null,
    val webhookLogs: List<AdminLogItem> = emptyList(),
    val auditLogs: List<AdminLogItem> = emptyList(),
    val createdProject: CreatedProjectResult? = null,
    val createdDevice: CreatedDeviceResult? = null,
    val savedProjectSecrets: Map<String, StoredProjectSecrets> = emptyMap()
)

class MainViewModel(application: Application) : AndroidViewModel(application) {
    private val container = (application as BNPayApp).container
    private val prefs = container.preferences
    private val vault = container.vault
    private val api = container.apiClient
    private val queueRepo = container.queueRepository

    val config: StateFlow<NonSecretConfig> = prefs.configFlow.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000),
        initialValue = NonSecretConfig()
    )

    val recentMessages: StateFlow<List<SmsQueueEntity>> = queueRepo.recentMessages.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000),
        initialValue = emptyList()
    )

    val pendingCount: StateFlow<Int> = queueRepo.pendingCount.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000),
        initialValue = 0
    )

    val sentCount: StateFlow<Int> = queueRepo.sentCount.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000),
        initialValue = 0
    )

    private val _deviceId = MutableStateFlow(vault.getDeviceId().orEmpty())
    val deviceId: StateFlow<String> = _deviceId.asStateFlow()

    private val _isPaired = MutableStateFlow(!vault.getDeviceId().isNullOrBlank() && !vault.getDeviceKey().isNullOrBlank())
    val isPaired: StateFlow<Boolean> = _isPaired.asStateFlow()

    private val _isPinging = MutableStateFlow(false)
    val isPinging: StateFlow<Boolean> = _isPinging.asStateFlow()

    private val _snackbar = MutableStateFlow<String?>(null)
    val snackbar: StateFlow<String?> = _snackbar.asStateFlow()

    private val _adminState = MutableStateFlow(
        AdminUiState(
            isAuthenticated = !vault.getAdminToken().isNullOrBlank(),
            savedProjectSecrets = vault.getAllProjectCredentials()
        )
    )
    val adminState: StateFlow<AdminUiState> = _adminState.asStateFlow()

    init {
        if (_adminState.value.isAuthenticated) {
            refreshAdminAll()
        }
    }

    fun clearSnackbar() {
        _snackbar.value = null
    }

    fun showMessage(msg: String) {
        _snackbar.value = msg
    }

    fun setForwarderEnabled(enabled: Boolean) {
        viewModelScope.launch {
            prefs.setForwarderEnabled(enabled)
            val app = getApplication<Application>()
            if (enabled) {
                SmsSyncWorker.enqueueNow(app)
                if (_isPaired.value) {
                    HeartbeatWorker.schedulePeriodic(app)
                    BNPayForegroundService.start(app)
                }
            } else {
                HeartbeatWorker.cancel(app)
                BNPayForegroundService.stop(app)
            }
            showMessage(if (enabled) "২৪/৭ SMS ফরোয়ার্ডার চালু হয়েছে" else "SMS ফরোয়ার্ডার বন্ধ করা হয়েছে")
        }
    }

    fun pairDevice(payload: PairingPayload) {
        viewModelScope.launch {
            val normalized = UrlValidator.normalizeHttpsBaseUrl(payload.serverUrl)
            if (normalized == null) {
                showMessage("শুধু HTTPS সার্ভার URL গ্রহণযোগ্য")
                return@launch
            }
            vault.saveDeviceCredentials(payload.deviceId, payload.deviceKey)
            prefs.savePairingMeta(normalized, payload.deviceName)
            _deviceId.value = payload.deviceId
            _isPaired.value = true
            val app = getApplication<Application>()
            if (prefs.getConfig().forwarderEnabled) {
                HeartbeatWorker.schedulePeriodic(app)
                BNPayForegroundService.start(app)
            }
            pingNow()
        }
    }

    fun pairCreatedDeviceOnThisPhone(created: CreatedDeviceResult) {
        val parsed = QrCodeUtils.parsePairingQr(created.qrPayload)
        if (parsed != null) {
            pairDevice(parsed)
            showMessage("এই ফোনটি ফরোয়ার্ডার হিসেবে যুক্ত হয়েছে ✓")
            clearCreatedDevice()
        } else {
            showMessage("পেয়ারিং ডেটা পড়া যায়নি")
        }
    }

    fun pairManual(serverUrl: String, deviceId: String, deviceKey: String, deviceName: String) {
        val normalized = UrlValidator.normalizeHttpsBaseUrl(serverUrl)
        if (normalized == null) {
            showMessage("সঠিক HTTPS সার্ভার URL দিন (যেমন https://bnpay.workers.dev)")
            return
        }
        if (deviceId.isBlank() || deviceKey.isBlank()) {
            showMessage("Device ID এবং Device Key দুটিই দিন")
            return
        }
        pairDevice(
            PairingPayload(
                serverUrl = normalized,
                deviceId = deviceId.trim(),
                deviceName = deviceName.trim().ifBlank { deviceId.trim() },
                deviceKey = deviceKey.trim()
            )
        )
    }

    fun disconnectDevice() {
        viewModelScope.launch {
            vault.clearDeviceCredentials()
            prefs.clearPairingMeta()
            _deviceId.value = ""
            _isPaired.value = false
            val app = getApplication<Application>()
            HeartbeatWorker.cancel(app)
            BNPayForegroundService.stop(app)
            showMessage("ডিভাইস বিচ্ছিন্ন করা হয়েছে")
        }
    }

    fun pingNow() {
        viewModelScope.launch {
            val cfg = prefs.getConfig()
            val devId = vault.getDeviceId()
            val devKey = vault.getDeviceKey()
            if (cfg.serverUrl.isBlank() || devId.isNullOrBlank() || devKey.isNullOrBlank()) {
                showMessage("আগে সার্ভার ও ডিভাইস কী যুক্ত করুন")
                return@launch
            }
            _isPinging.value = true
            val result = api.pingDevice(cfg.serverUrl, devId, devKey)
            _isPinging.value = false
            if (result.ok) {
                prefs.savePingStatus(true, "সংযুক্ত (${result.deviceName?.ifBlank { devId }})")
                showMessage("সার্ভার সংযোগ সফল ✓")
                SmsSyncWorker.enqueueNow(getApplication())
            } else {
                prefs.savePingStatus(false, result.error ?: "সংযোগ ব্যর্থ")
                showMessage(result.error ?: "সার্ভারে যুক্ত হওয়া যায়নি")
            }
        }
    }

    fun retryPendingNow() {
        SmsSyncWorker.enqueueNow(getApplication())
        showMessage("অপেক্ষমাণ SMS আবার পাঠানো হচ্ছে...")
    }

    fun clearCompletedQueue() {
        viewModelScope.launch {
            queueRepo.clearCompleted()
            showMessage("সম্পন্ন তালিকা পরিষ্কার হয়েছে")
        }
    }

    // --- Built-in Admin Panel (2FA applies here ONLY, never to SMS Forwarder) ---

    fun setAdminSubTab(index: Int) {
        _adminState.update { it.copy(activeSubTab = index, error = null) }
    }

    fun clearCreatedProject() = _adminState.update { it.copy(createdProject = null) }
    fun clearCreatedDevice() = _adminState.update { it.copy(createdDevice = null) }
    fun clear2faSetup() = _adminState.update { it.copy(twoFaSetup = null, newRecoveryCodes = emptyList()) }
    fun cancel2faChallenge() = _adminState.update { it.copy(pending2faToken = null, error = null) }

    fun adminLogin(serverUrl: String, password: String) {
        viewModelScope.launch {
            val normalized = UrlValidator.normalizeHttpsBaseUrl(serverUrl)
            if (normalized == null) {
                _adminState.update { it.copy(error = "সঠিক HTTPS সার্ভার URL দিন") }
                return@launch
            }
            if (password.isBlank()) {
                _adminState.update { it.copy(error = "অ্যাডমিন পাসওয়ার্ড দিন") }
                return@launch
            }
            _adminState.update { it.copy(isLoading = true, error = null) }
            when (val res = api.adminLogin(normalized, password)) {
                is ApiResult.Success -> {
                    val data = res.data
                    prefs.saveServerUrl(normalized)
                    if (data.requires2fa && !data.tempToken.isNullOrBlank()) {
                        _adminState.update {
                            it.copy(
                                isLoading = false,
                                pending2faToken = data.tempToken,
                                pending2faServerUrl = normalized,
                                error = null
                            )
                        }
                    } else if (!data.token.isNullOrBlank()) {
                        vault.saveAdminToken(data.token)
                        _adminState.update {
                            it.copy(
                                isAuthenticated = true,
                                pending2faToken = null,
                                isLoading = false,
                                error = null,
                                twoFaStatus = TwoFaStatus(totpEnabled = data.totpEnabled)
                            )
                        }
                        refreshAdminAll()
                    } else {
                        _adminState.update { it.copy(isLoading = false, error = "লগইন রেসপন্স অসম্পূর্ণ") }
                    }
                }
                is ApiResult.Failure -> {
                    _adminState.update { it.copy(isLoading = false, error = res.message) }
                }
            }
        }
    }

    fun verifyAdmin2fa(code: String, isRecoveryCode: Boolean) {
        viewModelScope.launch {
            val state = _adminState.value
            val tempToken = state.pending2faToken ?: return@launch
            val base = state.pending2faServerUrl.ifBlank { prefs.getConfig().serverUrl }
            _adminState.update { it.copy(isLoading = true, error = null) }
            when (val res = api.verifyAdmin2fa(base, tempToken, code, isRecoveryCode)) {
                is ApiResult.Success -> {
                    vault.saveAdminToken(res.data)
                    _adminState.update {
                        it.copy(
                            isAuthenticated = true,
                            pending2faToken = null,
                            isLoading = false,
                            error = null
                        )
                    }
                    refreshAdminAll()
                }
                is ApiResult.Failure -> {
                    _adminState.update { it.copy(isLoading = false, error = "কোডটি সঠিক নয় বা মেয়াদ শেষ") }
                }
            }
        }
    }

    fun start2faSetup() {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.setup2fa(base, token)) {
                is ApiResult.Success -> _adminState.update { it.copy(twoFaSetup = res.data, newRecoveryCodes = emptyList()) }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun enable2fa(otpCode: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.enable2fa(base, token, otpCode)) {
                is ApiResult.Success -> {
                    _adminState.update {
                        it.copy(
                            twoFaSetup = null,
                            newRecoveryCodes = res.data,
                            twoFaStatus = TwoFaStatus(totpEnabled = true, recoveryCodesRemaining = res.data.size)
                        )
                    }
                    showMessage("2FA সফলভাবে চালু হয়েছে ✓")
                }
                is ApiResult.Failure -> showMessage("কোডটি সঠিক নয় — নতুন ৬ ডিজিট কোড দিন")
            }
        }
    }

    fun disable2fa(password: String, code: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.disable2fa(base, token, password, code)) {
                is ApiResult.Success -> {
                    _adminState.update { it.copy(twoFaStatus = TwoFaStatus(totpEnabled = false, recoveryCodesRemaining = 0)) }
                    showMessage("2FA নিষ্ক্রিয় করা হয়েছে")
                }
                is ApiResult.Failure -> showMessage("পাসওয়ার্ড বা 2FA কোড ভুল")
            }
        }
    }

    fun adminLogout() {
        vault.saveAdminToken(null)
        _adminState.value = AdminUiState(
            isAuthenticated = false,
            savedProjectSecrets = vault.getAllProjectCredentials()
        )
    }

    private fun handleAuthFailure(res: ApiResult.Failure) {
        if (res.unauthorized) {
            vault.saveAdminToken(null)
            _adminState.update { it.copy(isAuthenticated = false, isLoading = false, error = res.message) }
        } else {
            _adminState.update { it.copy(isLoading = false, error = res.message) }
        }
    }

    fun refreshAdminAll() {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            if (base.isBlank()) return@launch
            _adminState.update { it.copy(isLoading = true, error = null) }

            val dash = api.fetchDashboard(base, token)
            if (dash is ApiResult.Failure) {
                handleAuthFailure(dash)
                return@launch
            }
            val orders = api.fetchOrders(base, token, _adminState.value.orderFilter, _adminState.value.orderQuery)
            val payments = api.fetchPayments(base, token)
            val projects = api.fetchProjects(base, token)
            val devices = api.fetchDevices(base, token)
            val settings = api.fetchSettings(base, token)
            val rules = api.fetchParserRules(base, token)
            val webhookLogs = api.fetchWebhookLogs(base, token)
            val auditLogs = api.fetchAuditLogs(base, token)
            val twoFa = api.fetch2faStatus(base, token)

            _adminState.update { state ->
                state.copy(
                    isLoading = false,
                    dashboard = (dash as? ApiResult.Success)?.data ?: state.dashboard,
                    orders = (orders as? ApiResult.Success)?.data ?: state.orders,
                    payments = (payments as? ApiResult.Success)?.data ?: state.payments,
                    projects = (projects as? ApiResult.Success)?.data ?: state.projects,
                    devices = (devices as? ApiResult.Success)?.data ?: state.devices,
                    settings = (settings as? ApiResult.Success)?.data ?: state.settings,
                    parserRules = (rules as? ApiResult.Success)?.data ?: state.parserRules,
                    webhookLogs = (webhookLogs as? ApiResult.Success)?.data ?: state.webhookLogs,
                    auditLogs = (auditLogs as? ApiResult.Success)?.data ?: state.auditLogs,
                    twoFaStatus = (twoFa as? ApiResult.Success)?.data ?: state.twoFaStatus,
                    savedProjectSecrets = vault.getAllProjectCredentials()
                )
            }
        }
    }

    fun filterOrders(status: String, query: String) {
        _adminState.update { it.copy(orderFilter = status, orderQuery = query) }
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.fetchOrders(base, token, status, query)) {
                is ApiResult.Success -> _adminState.update { it.copy(orders = res.data) }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun approveOrder(orderId: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.approveOrder(base, token, orderId, "Approved from BNPay Android Admin")) {
                is ApiResult.Success -> {
                    showMessage("অর্ডার অনুমোদন হয়েছে ✓")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun rejectOrder(orderId: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.rejectOrder(base, token, orderId, "Rejected from BNPay Android Admin")) {
                is ApiResult.Success -> {
                    showMessage("অর্ডার বাতিল করা হয়েছে")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun createProject(
        name: String,
        brandName: String,
        logoUrl: String,
        webhookUrl: String,
        allowedDomains: String,
        defaultRedirectUrl: String,
        bkashEnabled: Boolean,
        nagadEnabled: Boolean
    ) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (
                val res = api.createProject(
                    base, token, name, brandName, logoUrl, webhookUrl,
                    allowedDomains, defaultRedirectUrl, bkashEnabled, nagadEnabled
                )
            ) {
                is ApiResult.Success -> {
                    vault.saveProjectCredentials(res.data.id, res.data.apiKey, res.data.webhookSecret)
                    _adminState.update {
                        it.copy(
                            createdProject = res.data,
                            savedProjectSecrets = vault.getAllProjectCredentials()
                        )
                    }
                    showMessage("প্রজেক্ট তৈরি হয়েছে — API Key ও Webhook Secret অ্যাপে অফলাইনে সেভ করা হয়েছে ✓")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun toggleProject(projectId: String, enabled: Boolean) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.toggleProject(base, token, projectId, enabled)) {
                is ApiResult.Success -> refreshAdminAll()
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun updateProjectMethods(projectId: String, bkashEnabled: Boolean, nagadEnabled: Boolean) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.updateProjectMethods(base, token, projectId, bkashEnabled, nagadEnabled)) {
                is ApiResult.Success -> refreshAdminAll()
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun updateProject(
        projectId: String,
        name: String,
        brandName: String,
        logoUrl: String,
        webhookUrl: String,
        allowedDomains: String,
        defaultRedirectUrl: String,
        bkashEnabled: Boolean,
        nagadEnabled: Boolean,
        enabled: Boolean
    ) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (
                val res = api.updateProject(
                    base, token, projectId, name, brandName, logoUrl, webhookUrl,
                    allowedDomains, defaultRedirectUrl, bkashEnabled, nagadEnabled, enabled
                )
            ) {
                is ApiResult.Success -> {
                    val data = res.data
                    if (data.keyRotated && !data.apiKey.isNullOrBlank()) {
                        vault.saveProjectCredentials(projectId, data.apiKey, webhookSecret = null)
                        _adminState.update {
                            it.copy(
                                createdProject = CreatedProjectResult(
                                    id = projectId,
                                    name = name,
                                    apiKey = data.apiKey,
                                    webhookSecret = ""
                                ),
                                savedProjectSecrets = vault.getAllProjectCredentials()
                            )
                        }
                        showMessage("প্রজেক্ট আপডেট হয়েছে — নতুন API Key তৈরি ও অফলাইনে সেভ হয়েছে ✓")
                    } else {
                        showMessage("প্রজেক্ট আপডেট হয়েছে (আগের API Key বহাল আছে) ✓")
                    }
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun deleteProject(projectId: String, confirmName: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.deleteProject(base, token, projectId, confirmName)) {
                is ApiResult.Success -> {
                    vault.clearProjectCredentials(projectId)
                    _adminState.update {
                        it.copy(
                            createdProject = if (it.createdProject?.id == projectId) null else it.createdProject,
                            savedProjectSecrets = vault.getAllProjectCredentials()
                        )
                    }
                    showMessage("প্রজেক্ট ও এর সংরক্ষিত কী স্থায়ীভাবে ডিলিট করা হয়েছে")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun rotateProjectKey(projectId: String, projectName: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.rotateProjectKey(base, token, projectId, projectName)) {
                is ApiResult.Success -> {
                    vault.saveProjectCredentials(projectId, res.data.apiKey, webhookSecret = null)
                    _adminState.update {
                        it.copy(
                            createdProject = res.data,
                            savedProjectSecrets = vault.getAllProjectCredentials()
                        )
                    }
                    showMessage("নতুন API Key তৈরি ও অফলাইনে সেভ হয়েছে ✓")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun saveProjectSecretsOffline(projectId: String, apiKey: String?, webhookSecret: String?) {
        vault.saveProjectCredentials(projectId, apiKey, webhookSecret)
        _adminState.update { it.copy(savedProjectSecrets = vault.getAllProjectCredentials()) }
        showMessage("API Key / Webhook Secret অ্যাপে অফলাইনে সেভ হয়েছে ✓")
    }

    fun createDevice(name: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.createDevice(base, token, name)) {
                is ApiResult.Success -> {
                    _adminState.update { it.copy(createdDevice = res.data) }
                    showMessage("ডিভাইস তৈরি হয়েছে — QR স্ক্যান করুন বা এই ফোনে যুক্ত করুন")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun revokeDevice(deviceId: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.revokeDevice(base, token, deviceId)) {
                is ApiResult.Success -> {
                    showMessage("ডিভাইসের কী বাতিল করা হয়েছে")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun saveSettings(settings: AdminSettings) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.saveSettings(base, token, settings)) {
                is ApiResult.Success -> {
                    _adminState.update { it.copy(settings = settings) }
                    showMessage("সেটিংস সংরক্ষণ হয়েছে ✓")
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun testParserSms(sender: String, smsBody: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.testParserRule(base, token, sender, smsBody)) {
                is ApiResult.Success -> _adminState.update { it.copy(parserTestResult = res.data) }
                is ApiResult.Failure -> showMessage("টেস্ট ব্যর্থ: ${res.message}")
            }
        }
    }

    fun updateParserRule(rule: ParserRule) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.updateParserRule(base, token, rule)) {
                is ApiResult.Success -> {
                    showMessage("পার্সার রুল আপডেট হয়েছে ✓")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> showMessage("Regex সঠিক কিনা যাচাই করুন")
            }
        }
    }
}
