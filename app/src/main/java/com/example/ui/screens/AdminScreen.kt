package com.example.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.data.remote.AdminSettings
import com.example.ui.AdminUiState
import com.example.ui.theme.RoseDanger

@Composable
fun AdminScreen(
    serverUrl: String,
    state: AdminUiState,
    onLogin: (url: String, password: String) -> Unit,
    onLogout: () -> Unit,
    onRefresh: () -> Unit,
    onSelectSubTab: (Int) -> Unit,
    onFilterOrders: (status: String, query: String) -> Unit,
    onApproveOrder: (String) -> Unit,
    onRejectOrder: (String) -> Unit,
    onCreateProject: (name: String, brandName: String, logoUrl: String, webhookUrl: String, allowedDomains: String) -> Unit,
    onToggleProject: (String, Boolean) -> Unit,
    onClearCreatedProject: () -> Unit,
    onCreateDevice: (String) -> Unit,
    onRevokeDevice: (String) -> Unit,
    onClearCreatedDevice: () -> Unit,
    onSaveSettings: (AdminSettings) -> Unit,
    onMessage: (String) -> Unit
) {
    if (state.isAuthenticated && state.activeSubTab != 0) {
        BackHandler { onSelectSubTab(0) }
    }

    if (!state.isAuthenticated) {
        AdminLoginView(
            defaultUrl = serverUrl,
            isLoading = state.isLoading,
            error = state.error,
            onLogin = onLogin
        )
        return
    }

    val tabs = listOf("ড্যাশবোর্ড", "অর্ডার", "পেমেন্ট", "প্রজেক্ট", "ডিভাইস", "সেটিংস ও API")

    Column(modifier = Modifier.fillMaxSize()) {
        // Header bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column {
                Text(
                    "BNPay অ্যাডমিন প্যানেল",
                    style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold)
                )
                Text(
                    serverUrl.ifBlank { "সার্ভার সংযুক্ত" },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }
            Row {
                IconButton(onClick = onRefresh, modifier = Modifier.testTag("admin_refresh_button")) {
                    Icon(Icons.Filled.Refresh, contentDescription = "রিফ্রেশ")
                }
                IconButton(onClick = onLogout, modifier = Modifier.testTag("admin_logout_button")) {
                    Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = "লগআউট", tint = RoseDanger)
                }
            }
        }

        // Scrollable sub-tabs
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            tabs.forEachIndexed { index, title ->
                FilterChip(
                    selected = state.activeSubTab == index,
                    onClick = { onSelectSubTab(index) },
                    label = { Text(title, maxLines = 1) },
                    modifier = Modifier.testTag("admin_tab_$index")
                )
            }
        }

        if (!state.error.isNullOrBlank()) {
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 6.dp),
                shape = MaterialTheme.shapes.small,
                color = RoseDanger.copy(alpha = 0.14f),
                border = BorderStroke(1.dp, RoseDanger.copy(alpha = 0.4f))
            ) {
                Text(
                    text = state.error,
                    style = MaterialTheme.typography.bodyMedium,
                    color = RoseDanger,
                    modifier = Modifier.padding(12.dp)
                )
            }
        }

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            when (state.activeSubTab) {
                0 -> adminDashboardItems(state)
                1 -> adminOrdersItems(state, onFilterOrders, onApproveOrder, onRejectOrder)
                2 -> adminPaymentsItems(state)
                3 -> adminProjectsItems(state, onCreateProject, onToggleProject, onClearCreatedProject, onMessage)
                4 -> adminDevicesItems(state, onCreateDevice, onRevokeDevice, onClearCreatedDevice, onMessage)
                5 -> adminSettingsItems(serverUrl, state.settings, onSaveSettings, onMessage)
            }
            item { Spacer(Modifier.height(16.dp)) }
        }
    }
}

@Composable
private fun AdminLoginView(
    defaultUrl: String,
    isLoading: Boolean,
    error: String?,
    onLogin: (String, String) -> Unit
) {
    var urlInput by remember(defaultUrl) { mutableStateOf(defaultUrl) }
    var passwordInput by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(20.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Column(
                modifier = Modifier.padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Icon(
                        Icons.Filled.AdminPanelSettings,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(32.dp)
                    )
                    Column {
                        Text("অ্যাপের ভেতরেই অ্যাডমিন প্যানেল", style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold))
                        Text(
                            "Cloudflare সার্ভার ডিপ্লয়ের পর এখানে একবার লগইন করলেই সব অর্ডার, প্রজেক্ট ও QR ডিভাইস ম্যানেজ করা যাবে।",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                OutlinedTextField(
                    value = urlInput,
                    onValueChange = { urlInput = it },
                    label = { Text("Cloudflare Worker URL (HTTPS)") },
                    placeholder = { Text("https://bnpay-gateway.workers.dev") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("admin_url_input")
                )
                OutlinedTextField(
                    value = passwordInput,
                    onValueChange = { passwordInput = it },
                    label = { Text("ADMIN_PASSWORD") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("admin_password_input")
                )

                if (!error.isNullOrBlank()) {
                    Text(error, color = RoseDanger, style = MaterialTheme.typography.bodyMedium)
                }

                Button(
                    onClick = { onLogin(urlInput, passwordInput) },
                    enabled = !isLoading,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("admin_login_button")
                ) {
                    if (isLoading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Text("অ্যাডমিন প্যানেলে প্রবেশ করুন")
                }
            }
        }
    }
}
