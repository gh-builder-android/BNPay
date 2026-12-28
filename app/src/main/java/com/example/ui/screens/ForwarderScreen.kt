package com.example.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.DeleteSweep
import androidx.compose.material.icons.filled.LinkOff
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Sms
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Security
import androidx.compose.material.icons.outlined.Sync
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.data.local.NonSecretConfig
import com.example.data.local.QueueStatus
import com.example.data.local.SmsQueueEntity
import com.example.sms.QrCodeUtils
import com.example.ui.components.EmptyStatePanel
import com.example.ui.components.MethodBadge
import com.example.ui.components.MetricCard
import com.example.ui.components.QrScannerDialog
import com.example.ui.components.StatusPill
import com.example.ui.theme.AmberWarning
import com.example.ui.theme.BkashAccent
import com.example.ui.theme.EmeraldPrimary
import com.example.ui.theme.EmeraldSoft
import com.example.ui.theme.NagadAccent
import com.example.ui.theme.RoseDanger
import com.example.ui.theme.TextMuted
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun ForwarderScreen(
    config: NonSecretConfig,
    deviceId: String,
    isPaired: Boolean,
    isPinging: Boolean,
    recentMessages: List<SmsQueueEntity>,
    pendingCount: Int,
    sentCount: Int,
    onToggleForwarder: (Boolean) -> Unit,
    onPingNow: () -> Unit,
    onRetryPending: () -> Unit,
    onClearCompleted: () -> Unit,
    onPairManual: (serverUrl: String, deviceId: String, deviceKey: String, deviceName: String) -> Unit,
    onPairQrRaw: (String) -> Boolean,
    onDisconnect: () -> Unit,
    onMessage: (String) -> Unit
) {
    var showQrScanner by remember { mutableStateOf(false) }
    var showManualForm by remember { mutableStateOf(!isPaired) }
    var serverUrlInput by remember(config.serverUrl) { mutableStateOf(config.serverUrl) }
    var deviceIdInput by remember { mutableStateOf("") }
    var deviceKeyInput by remember { mutableStateOf("") }
    var deviceNameInput by remember { mutableStateOf("") }

    if (showQrScanner) {
        QrScannerDialog(
            onQrScanned = { raw ->
                showQrScanner = false
                if (!onPairQrRaw(raw)) {
                    onMessage("অবৈধ BNPay পেয়ারিং QR কোড (HTTPS আবশ্যক)")
                } else {
                    showManualForm = false
                }
            },
            onDismiss = { showQrScanner = false }
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        // Hero connection status card
        item {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.large,
                border = BorderStroke(
                    1.dp,
                    if (isPaired && config.lastPingOk) EmeraldPrimary.copy(alpha = 0.5f)
                    else MaterialTheme.colorScheme.outline
                )
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.linearGradient(
                                listOf(
                                    EmeraldSoft.copy(alpha = if (isPaired && config.lastPingOk) 0.55f else 0.18f),
                                    MaterialTheme.colorScheme.surface
                                )
                            )
                        )
                        .padding(18.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(40.dp)
                                        .clip(CircleShape)
                                        .background(
                                            (if (isPaired && config.lastPingOk) EmeraldPrimary else TextMuted)
                                                .copy(alpha = 0.18f)
                                        ),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(
                                        imageVector = if (isPaired && config.lastPingOk) Icons.Filled.CloudDone else Icons.Filled.CloudOff,
                                        contentDescription = null,
                                        tint = if (isPaired && config.lastPingOk) EmeraldPrimary else TextMuted
                                    )
                                }
                                Column {
                                    Text(
                                        text = "BNPay ফরোয়ার্ডার",
                                        style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                                    )
                                    Text(
                                        text = when {
                                            !isPaired -> "সার্ভার যুক্ত করা হয়নি"
                                            config.lastPingOk -> config.lastPingMessage.ifBlank { "সংযুক্ত ও প্রস্তুত" }
                                            else -> config.lastPingMessage.ifBlank { "সংযোগ পরীক্ষা করুন" }
                                        },
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                            Switch(
                                checked = config.forwarderEnabled,
                                onCheckedChange = onToggleForwarder,
                                modifier = Modifier.testTag("forwarder_toggle")
                            )
                        }

                        // Dual-SIM active filter chips + 24/7 reliability badge
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            StatusPill("bKash ফিল্টার", BkashAccent)
                            StatusPill("NAGAD ফিল্টার", NagadAccent)
                            if (isPaired && config.forwarderEnabled) {
                                StatusPill("২৪/৭ সচল", EmeraldPrimary)
                            }
                        }

                        if (isPaired) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(
                                    text = config.serverUrl,
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                Text(
                                    text = "Device: ${config.deviceName.ifBlank { deviceId }} ($deviceId)",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Button(
                                    onClick = onPingNow,
                                    enabled = !isPinging,
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("ping_button")
                                ) {
                                    if (isPinging) {
                                        CircularProgressIndicator(
                                            modifier = Modifier.size(16.dp),
                                            strokeWidth = 2.dp,
                                            color = MaterialTheme.colorScheme.onPrimary
                                        )
                                    } else {
                                        Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(18.dp))
                                    }
                                    Spacer(Modifier.width(6.dp))
                                    Text("সংযোগ পরীক্ষা")
                                }
                                OutlinedButton(
                                    onClick = onDisconnect,
                                    modifier = Modifier.testTag("disconnect_button")
                                ) {
                                    Icon(Icons.Filled.LinkOff, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("বিচ্ছিন্ন")
                                }
                            }
                        } else {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Button(
                                    onClick = { showQrScanner = true },
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("scan_qr_button")
                                ) {
                                    Icon(Icons.Filled.QrCodeScanner, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("QR স্ক্যান")
                                }
                                OutlinedButton(
                                    onClick = { showManualForm = !showManualForm },
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("manual_pair_toggle")
                                ) {
                                    Icon(Icons.Outlined.Key, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("ম্যানুয়াল কী")
                                }
                            }
                        }
                    }
                }
            }
        }

        // Manual pairing form
        item {
            AnimatedVisibility(visible = showManualForm && !isPaired) {
                Surface(
                    modifier = Modifier.fillMaxWidth(),
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Column(
                        modifier = Modifier.padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text("সার্ভার ও ডিভাইস কী যুক্ত করুন", style = MaterialTheme.typography.titleMedium)
                        Text(
                            "শুধু HTTPS সার্ভার URL ব্যবহার করুন। কী Android Keystore দিয়ে এনক্রিপ্ট করে রাখা হবে।",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        OutlinedTextField(
                            value = serverUrlInput,
                            onValueChange = { serverUrlInput = it },
                            label = { Text("Server URL (HTTPS)") },
                            placeholder = { Text("https://your-gateway.workers.dev") },
                            singleLine = true,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("server_url_input")
                        )
                        OutlinedTextField(
                            value = deviceIdInput,
                            onValueChange = { deviceIdInput = it },
                            label = { Text("Device ID") },
                            placeholder = { Text("dev_xxxxxxxx") },
                            singleLine = true,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("device_id_input")
                        )
                        OutlinedTextField(
                            value = deviceKeyInput,
                            onValueChange = { deviceKeyInput = it },
                            label = { Text("Device Key (Secret)") },
                            placeholder = { Text("bnd_...") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("device_key_input")
                        )
                        OutlinedTextField(
                            value = deviceNameInput,
                            onValueChange = { deviceNameInput = it },
                            label = { Text("ফোনের নাম (ঐচ্ছিক)") },
                            placeholder = { Text("Merchant Phone") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = {
                                onPairManual(serverUrlInput, deviceIdInput, deviceKeyInput, deviceNameInput)
                                showManualForm = false
                            },
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("save_pairing_button")
                        ) {
                            Icon(Icons.Outlined.Security, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("এনক্রিপ্ট করে যুক্ত করুন")
                        }
                    }
                }
            }
        }

        // Counters row
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                MetricCard(
                    title = "সফলভাবে পাঠানো",
                    value = sentCount.toString(),
                    subtitle = "সার্ভারে গৃহীত SMS",
                    accent = EmeraldPrimary,
                    modifier = Modifier.weight(1f)
                )
                MetricCard(
                    title = "অপেক্ষমাণ Queue",
                    value = pendingCount.toString(),
                    subtitle = if (pendingCount > 0) "ইন্টারনেট পেলেই যাবে" else "সব সিঙ্ক করা আছে",
                    accent = if (pendingCount > 0) AmberWarning else MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.weight(1f)
                )
            }
        }

        // SMS log header
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text("পাঠানো SMS-এর তালিকা", style = MaterialTheme.typography.titleMedium)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (pendingCount > 0) {
                        TextButton(onClick = onRetryPending, modifier = Modifier.testTag("retry_queue_button")) {
                            Icon(Icons.Outlined.Sync, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("আবার পাঠান")
                        }
                    }
                    if (recentMessages.isNotEmpty()) {
                        IconButton(onClick = onClearCompleted) {
                            Icon(
                                Icons.Filled.DeleteSweep,
                                contentDescription = "সম্পন্ন লগ মুছুন",
                                tint = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }

        if (recentMessages.isEmpty()) {
            item {
                EmptyStatePanel(
                    icon = Icons.Filled.Sms,
                    title = "এখনো কোনো পেমেন্ট SMS আসেনি",
                    description = "একই ফোনে bKash এবং NAGAD (SIM 1 বা SIM 2)—দুটো থেকেই SMS এলে স্বয়ংক্রিয়ভাবে এখানে তালিকাভুক্ত হয়ে সার্ভারে যাবে।"
                )
            }
        } else {
            items(recentMessages, key = { it.id }) { item ->
                SmsQueueRow(item)
            }
        }

        item { Spacer(Modifier.height(12.dp)) }
    }
}

@Composable
private fun SmsQueueRow(item: SmsQueueEntity) {
    val statusColor = when (item.status) {
        QueueStatus.SENT -> EmeraldPrimary
        QueueStatus.IGNORED -> TextMuted
        QueueStatus.FAILED -> RoseDanger
        else -> AmberWarning
    }
    val statusText = when (item.status) {
        QueueStatus.SENT -> item.matchOutcome ?: "পাঠানো হয়েছে"
        QueueStatus.IGNORED -> "উপেক্ষিত"
        QueueStatus.FAILED -> "ব্যর্থ (আবার চেষ্টা)"
        else -> "অপেক্ষমাণ"
    }
    val timeText = remember(item.createdAtMs) {
        SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault()).format(Date(item.createdAtMs))
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                MethodBadge(item.sender)
                StatusPill(statusText, statusColor)
            }
            Text(
                text = item.body,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis
            )
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(timeText, style = MaterialTheme.typography.labelMedium, color = TextMuted)
                if (!item.lastError.isNullOrBlank()) {
                    Text(
                        item.lastError,
                        style = MaterialTheme.typography.labelMedium,
                        color = RoseDanger,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}
