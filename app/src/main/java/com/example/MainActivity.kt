package com.example

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.Sms
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.testTag
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.sms.QrCodeUtils
import com.example.ui.MainViewModel
import com.example.ui.screens.AdminScreen
import com.example.ui.screens.ForwarderScreen
import com.example.ui.screens.SetupGuideScreen
import com.example.ui.theme.BNPayTheme
import com.example.ui.theme.ObsidianBg

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.Transparent.toArgb()),
            navigationBarStyle = SystemBarStyle.dark(ObsidianBg.toArgb())
        )
        setContent {
            BNPayTheme {
                BNPayRootApp()
            }
        }
    }
}

@Composable
fun BNPayRootApp(vm: MainViewModel = viewModel()) {
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
    val snackbarHostState = remember { SnackbarHostState() }

    val config by vm.config.collectAsStateWithLifecycle()
    val deviceId by vm.deviceId.collectAsStateWithLifecycle()
    val isPaired by vm.isPaired.collectAsStateWithLifecycle()
    val isPinging by vm.isPinging.collectAsStateWithLifecycle()
    val recentMessages by vm.recentMessages.collectAsStateWithLifecycle()
    val pendingCount by vm.pendingCount.collectAsStateWithLifecycle()
    val sentCount by vm.sentCount.collectAsStateWithLifecycle()
    val adminState by vm.adminState.collectAsStateWithLifecycle()
    val snackbar by vm.snackbar.collectAsStateWithLifecycle()

    LaunchedEffect(snackbar) {
        if (!snackbar.isNullOrBlank()) {
            snackbarHostState.showSnackbar(snackbar!!)
            vm.clearSnackbar()
        }
    }

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets.safeDrawing,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        bottomBar = {
            NavigationBar(
                containerColor = MaterialTheme.colorScheme.surface
            ) {
                NavigationBarItem(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    icon = {
                        Icon(
                            if (selectedTab == 0) Icons.Filled.Sms else Icons.Outlined.Sms,
                            contentDescription = "ফরোয়ার্ডার"
                        )
                    },
                    label = { Text("ফরোয়ার্ডার") },
                    modifier = Modifier.testTag("nav_forwarder")
                )
                NavigationBarItem(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    icon = {
                        Icon(
                            if (selectedTab == 1) Icons.Filled.AdminPanelSettings else Icons.Outlined.AdminPanelSettings,
                            contentDescription = "অ্যাডমিন"
                        )
                    },
                    label = { Text("অ্যাডমিন") },
                    modifier = Modifier.testTag("nav_admin")
                )
                NavigationBarItem(
                    selected = selectedTab == 2,
                    onClick = { selectedTab = 2 },
                    icon = {
                        Icon(
                            if (selectedTab == 2) Icons.Filled.Tune else Icons.Outlined.Tune,
                            contentDescription = "সেটআপ"
                        )
                    },
                    label = { Text("সেটআপ") },
                    modifier = Modifier.testTag("nav_guide")
                )
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            when (selectedTab) {
                0 -> ForwarderScreen(
                    config = config,
                    deviceId = deviceId,
                    isPaired = isPaired,
                    isPinging = isPinging,
                    recentMessages = recentMessages,
                    pendingCount = pendingCount,
                    sentCount = sentCount,
                    onToggleForwarder = vm::setForwarderEnabled,
                    onPingNow = vm::pingNow,
                    onRetryPending = vm::retryPendingNow,
                    onClearCompleted = vm::clearCompletedQueue,
                    onPairManual = vm::pairManual,
                    onPairQrRaw = { raw ->
                        val parsed = QrCodeUtils.parsePairingQr(raw)
                        if (parsed != null) {
                            vm.pairDevice(parsed)
                            true
                        } else {
                            false
                        }
                    },
                    onDisconnect = vm::disconnectDevice,
                    onMessage = vm::showMessage
                )
                1 -> AdminScreen(
                    serverUrl = config.serverUrl,
                    state = adminState,
                    onLogin = vm::adminLogin,
                    onVerify2fa = vm::verifyAdmin2fa,
                    onCancel2fa = vm::cancel2faChallenge,
                    onStart2faSetup = vm::start2faSetup,
                    onEnable2fa = vm::enable2fa,
                    onDisable2fa = vm::disable2fa,
                    onClear2faSetup = vm::clear2faSetup,
                    onLogout = vm::adminLogout,
                    onRefresh = vm::refreshAdminAll,
                    onSelectSubTab = vm::setAdminSubTab,
                    onFilterOrders = vm::filterOrders,
                    onApproveOrder = vm::approveOrder,
                    onRejectOrder = vm::rejectOrder,
                    onCreateProject = vm::createProject,
                    onToggleProject = vm::toggleProject,
                    onUpdateProjectMethods = vm::updateProjectMethods,
                    onUpdateProject = vm::updateProject,
                    onDeleteProject = vm::deleteProject,
                    onRotateProjectKey = vm::rotateProjectKey,
                    onSaveProjectSecretsOffline = vm::saveProjectSecretsOffline,
                    onClearCreatedProject = vm::clearCreatedProject,
                    onCreateDevice = vm::createDevice,
                    onPairOnThisPhone = vm::pairCreatedDeviceOnThisPhone,
                    onRevokeDevice = vm::revokeDevice,
                    onClearCreatedDevice = vm::clearCreatedDevice,
                    onSaveSettings = vm::saveSettings,
                    onTestParserSms = vm::testParserSms,
                    onUpdateParserRule = vm::updateParserRule,
                    onMessage = vm::showMessage
                )
                else -> SetupGuideScreen()
            }
        }
    }
}
