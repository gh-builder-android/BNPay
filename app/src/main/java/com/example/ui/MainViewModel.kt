package com.example.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.BNPayApp
import com.example.data.local.NonSecretConfig
import com.example.data.local.SmsQueueEntity
import com.example.data.remote.AdminDashboard
import com.example.data.remote.AdminDevice
import com.example.data.remote.AdminOrder
import com.example.data.remote.AdminPayment
import com.example.data.remote.AdminProject
import com.example.data.remote.AdminSettings
import com.example.data.remote.ApiResult
import com.example.data.remote.CreatedDeviceResult
import com.example.data.remote.CreatedProjectResult
import com.example.data.remote.PairingPayload
import com.example.security.UrlValidator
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
    val isLoading: Boolean = false,
    val error: String? = null,
    val activeSubTab: Int = 0, // 0=Dashboard, 1=Orders, 2=Payments, 3=Projects, 4=Devices, 5=Settings
    val dashboard: AdminDashboard? = null,
    val orders: List<AdminOrder> = emptyList(),
    val orderFilter: String = "",
    val orderQuery: String = "",
    val payments: List<AdminPayment> = emptyList(),
    val projects: List<AdminProject> = emptyList(),
    val devices: List<AdminDevice> = emptyList(),
    val settings: AdminSettings? = null,
    val createdProject: CreatedProjectResult? = null,
    val createdDevice: CreatedDeviceResult? = null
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
        AdminUiState(isAuthenticated = !vault.getAdminToken().isNullOrBlank())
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
            if (enabled) SmsSyncWorker.enqueueNow(getApplication())
            showMessage(if (enabled) "SMS ফরোয়ার্ডার চালু হয়েছে" else "SMS ফরোয়ার্ডার বন্ধ করা হয়েছে")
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
            pingNow()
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
            showMessage("ডিভাইস বিচ্ছিন্ন করা হয়েছে")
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
                showMessage(result.error ?: "সার্ভারে যুক্ত হওয়া যায়নি")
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
            showMessage("সম্পন্ন তালিকা পরিষ্কার হয়েছে")
        }
    }

    // --- Built-in Admin Panel ---

    fun setAdminSubTab(index: Int) {
        _adminState.update { it.copy(activeSubTab = index, error = null) }
    }

    fun clearCreatedProject() = _adminState.update { it.copy(createdProject = null) }
    fun clearCreatedDevice() = _adminState.update { it.copy(createdDevice = null) }

    fun adminLogin(serverUrl: String, password: String) {
        viewModelScope.launch {
            val normalized = UrlValidator.normalizeHttpsBaseUrl(serverUrl)
            if (normalized == null) {
                _adminState.update { it.copy(error = "সঠিক HTTPS সার্ভার URL দিন") }
                return@launch
            }
            if (password.isBlank()) {
                _adminState.update { it.copy(error = "অ্যাডমিন পাসওয়ার্ড দিন") }
                return@launch
            }
            _adminState.update { it.copy(isLoading = true, error = null) }
            when (val res = api.adminLogin(normalized, password)) {
                is ApiResult.Success -> {
                    prefs.saveServerUrl(normalized)
                    vault.saveAdminToken(res.data)
                    _adminState.update { it.copy(isAuthenticated = true, isLoading = false, error = null) }
                    refreshAdminAll()
                }
                is ApiResult.Failure -> {
                    _adminState.update { it.copy(isLoading = false, error = res.message) }
                }
            }
        }
    }

    fun adminLogout() {
        vault.saveAdminToken(null)
        _adminState.value = AdminUiState(isAuthenticated = false)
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

            _adminState.update { state ->
                state.copy(
                    isLoading = false,
                    dashboard = (dash as? ApiResult.Success)?.data ?: state.dashboard,
                    orders = (orders as? ApiResult.Success)?.data ?: state.orders,
                    payments = (payments as? ApiResult.Success)?.data ?: state.payments,
                    projects = (projects as? ApiResult.Success)?.data ?: state.projects,
                    devices = (devices as? ApiResult.Success)?.data ?: state.devices,
                    settings = (settings as? ApiResult.Success)?.data ?: state.settings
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
                    showMessage("অর্ডার অনুমোদন হয়েছে ✓")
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
                    showMessage("অর্ডার বাতিল করা হয়েছে")
                    refreshAdminAll()
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }

    fun createProject(name: String, brandName: String, logoUrl: String, webhookUrl: String, allowedDomains: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.createProject(base, token, name, brandName, logoUrl, webhookUrl, allowedDomains)) {
                is ApiResult.Success -> {
                    _adminState.update { it.copy(createdProject = res.data) }
                    showMessage("প্রজেক্ট তৈরি হয়েছে — API Key কপি করে নিন")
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

    fun createDevice(name: String) {
        viewModelScope.launch {
            val base = prefs.getConfig().serverUrl
            val token = vault.getAdminToken() ?: return@launch
            when (val res = api.createDevice(base, token, name)) {
                is ApiResult.Success -> {
                    _adminState.update { it.copy(createdDevice = res.data) }
                    showMessage("ডিভাইস তৈরি হয়েছে — QR স্ক্যান করুন")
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
                    showMessage("ডিভাইসের কী বাতিল করা হয়েছে")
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
                    showMessage("সেটিংস সংরক্ষণ হয়েছে ✓")
                }
                is ApiResult.Failure -> handleAuthFailure(res)
            }
        }
    }
}
