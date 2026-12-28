package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Storefront
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.data.remote.AdminProject
import com.example.data.remote.AdminSettings
import com.example.data.remote.formatPoishaToBdt
import com.example.sms.QrCodeUtils
import com.example.ui.AdminUiState
import com.example.ui.components.CopyableMonoBox
import com.example.ui.components.EmptyStatePanel
import com.example.ui.components.MethodBadge
import com.example.ui.components.MetricCard
import com.example.ui.components.StatusPill
import com.example.ui.theme.AmberWarning
import com.example.ui.theme.EmeraldPrimary
import com.example.ui.theme.RoseDanger
import com.example.ui.theme.TextMuted

internal fun LazyListScope.adminDashboardItems(state: AdminUiState) {
    val dash = state.dashboard
    item {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            MetricCard(
                title = "আজকের আয়",
                value = formatPoishaToBdt(dash?.todayPoisha ?: 0L),
                subtitle = "${dash?.todayOrders ?: 0} টি অর্ডার",
                accent = EmeraldPrimary,
                modifier = Modifier.weight(1f)
            )
            MetricCard(
                title = "এই মাসের আয়",
                value = formatPoishaToBdt(dash?.monthPoisha ?: 0L),
                subtitle = "${dash?.monthOrders ?: 0} টি অর্ডার",
                modifier = Modifier.weight(1f)
            )
        }
    }
    item {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            MetricCard(
                title = "অপেক্ষমাণ / রিভিউ",
                value = "${dash?.pendingCount ?: 0} / ${dash?.reviewCount ?: 0}",
                subtitle = "মোট পরিশোধিত: ${dash?.paidCount ?: 0}",
                accent = if ((dash?.reviewCount ?: 0) > 0) AmberWarning else MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f)
            )
            MetricCard(
                title = "ডিভাইস অনলাইন",
                value = "${dash?.devicesOnline ?: 0} / ${dash?.devicesTotal ?: 0}",
                subtitle = "SMS ফরোয়ার্ডার ফোন",
                accent = if ((dash?.devicesOnline ?: 0) > 0) EmeraldPrimary else TextMuted,
                modifier = Modifier.weight(1f)
            )
        }
    }
}

internal fun LazyListScope.adminOrdersItems(
    state: AdminUiState,
    onFilter: (String, String) -> Unit,
    onApprove: (String) -> Unit,
    onReject: (String) -> Unit
) {
    item {
        var search by remember { mutableStateOf(state.orderQuery) }
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = search,
                onValueChange = {
                    search = it
                    onFilter(state.orderFilter, it)
                },
                label = { Text("TrxID, Order ID বা প্রজেক্ট খুঁজুন") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("" to "সব", "review" to "রিভিউ", "submitted" to "জমা", "paid" to "সফল").forEach { (key, label) ->
                    FilterChip(
                        selected = state.orderFilter == key,
                        onClick = { onFilter(key, search) },
                        label = { Text(label) }
                    )
                }
            }
        }
    }

    if (state.orders.isEmpty()) {
        item {
            EmptyStatePanel(
                icon = Icons.Outlined.ReceiptLong,
                title = "কোনো অর্ডার পাওয়া যায়নি",
                description = "প্রজেক্ট API থেকে অর্ডার তৈরি হলে এখানে দেখাবে।"
            )
        }
    } else {
        items(state.orders, key = { it.id }) { order ->
            val statusColor = when (order.status) {
                "paid" -> EmeraldPrimary
                "review" -> AmberWarning
                "expired", "cancelled" -> RoseDanger
                else -> TextMuted
            }
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(order.projectName, style = MaterialTheme.typography.titleMedium)
                        StatusPill(order.status.uppercase(), statusColor)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            formatPoishaToBdt(order.amountPoisha),
                            style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold),
                            color = EmeraldPrimary
                        )
                        MethodBadge(order.method)
                    }
                    Text("TrxID: ${order.trxId ?: "—"} · ${order.id}", style = MaterialTheme.typography.labelSmall, color = TextMuted)
                    if (!order.reviewReason.isNullOrBlank()) {
                        Text("কারণ: ${order.reviewReason}", style = MaterialTheme.typography.labelMedium, color = AmberWarning)
                    }
                    if (order.status == "review" || order.status == "submitted" || order.status == "pending") {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = { onApprove(order.id) }, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Filled.Check, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("অনুমোদন")
                            }
                            OutlinedButton(onClick = { onReject(order.id) }, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Filled.Close, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("বাতিল")
                            }
                        }
                    }
                }
            }
        }
    }
}

internal fun LazyListScope.adminPaymentsItems(state: AdminUiState) {
    if (state.payments.isEmpty()) {
        item {
            EmptyStatePanel(
                icon = Icons.Outlined.ReceiptLong,
                title = "কোনো SMS পেমেন্ট নেই",
                description = "bKash বা NAGAD থেকে টাকা পাওয়ার SMS সার্ভারে পৌঁছালে এখানে দেখা যাবে।"
            )
        }
    } else {
        items(state.payments, key = { it.id }) { pay ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        MethodBadge(pay.method)
                        Text(formatPoishaToBdt(pay.amountPoisha), style = MaterialTheme.typography.titleMedium, color = EmeraldPrimary)
                    }
                    Text("TrxID: ${pay.trxId}", style = MaterialTheme.typography.labelSmall)
                    Text("অবস্থা: ${pay.status} · অর্ডার: ${pay.orderId ?: "অমিলিত"}", style = MaterialTheme.typography.labelMedium, color = TextMuted)
                }
            }
        }
    }
}

internal fun LazyListScope.adminProjectsItems(
    state: AdminUiState,
    onCreate: (
        name: String,
        brandName: String,
        logoUrl: String,
        webhookUrl: String,
        allowedDomains: String,
        defaultRedirectUrl: String,
        bkashEnabled: Boolean,
        nagadEnabled: Boolean
    ) -> Unit,
    onToggle: (String, Boolean) -> Unit,
    onUpdateMethods: (projectId: String, bkashEnabled: Boolean, nagadEnabled: Boolean) -> Unit,
    onRotateKey: (projectId: String, projectName: String) -> Unit,
    onManageProject: (AdminProject) -> Unit,
    onClearCreated: () -> Unit,
    onMessage: (String) -> Unit
) {
    item {
        var name by remember { mutableStateOf("") }
        var brand by remember { mutableStateOf("") }
        var logo by remember { mutableStateOf("") }
        var webhook by remember { mutableStateOf("") }
        var domains by remember { mutableStateOf("") }
        var defaultRedirect by remember { mutableStateOf("") }
        var bkashOn by remember { mutableStateOf(true) }
        var nagadOn by remember { mutableStateOf(true) }

        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("নতুন প্রজেক্ট তৈরি (আলাদা নাম ও লোগোসহ)", style = MaterialTheme.typography.titleMedium)
                OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("প্রজেক্টের নাম") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = brand, onValueChange = { brand = it }, label = { Text("পেমেন্ট পেজের ব্র্যান্ড নাম (ঐচ্ছিক)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = logo, onValueChange = { logo = it }, label = { Text("লোগো HTTPS URL (ঐচ্ছিক)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = webhook, onValueChange = { webhook = it }, label = { Text("Webhook HTTPS URL (ঐচ্ছিক)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = defaultRedirect, onValueChange = { defaultRedirect = it }, label = { Text("ডিফল্ট Redirect HTTPS URL (ঐচ্ছিক)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = domains, onValueChange = { domains = it }, label = { Text("Redirect ডোমেইন (কমা দিয়ে)") }, placeholder = { Text("example.com") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = bkashOn, onClick = { bkashOn = !bkashOn }, label = { Text("বিকাশ চালু") })
                    FilterChip(selected = nagadOn, onClick = { nagadOn = !nagadOn }, label = { Text("নগদ চালু") })
                }
                Button(
                    onClick = {
                        if (name.isNotBlank()) {
                            onCreate(name, brand, logo, webhook, domains, defaultRedirect, bkashOn, nagadOn)
                            name = ""; brand = ""; logo = ""; webhook = ""; domains = ""; defaultRedirect = ""
                        }
                    },
                    modifier = Modifier.fillMaxWidth().testTag("create_project_button")
                ) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("প্রজেক্ট তৈরি করুন")
                }
            }
        }
    }

    state.createdProject?.let { created ->
        item {
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = EmeraldPrimary.copy(alpha = 0.1f),
                border = BorderStroke(1.dp, EmeraldPrimary.copy(alpha = 0.5f))
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val bannerTitle = if (created.webhookSecret.isNotBlank()) {
                        "API Key ও Webhook Secret (অ্যাপে অফলাইনে সেভ হয়েছে ✓)"
                    } else {
                        "\"${created.name}\" এর নতুন API Key (অফলাইনে আপডেট হয়েছে ✓)"
                    }
                    Text(bannerTitle, style = MaterialTheme.typography.titleMedium, color = EmeraldPrimary)
                    CopyableMonoBox("API Key", created.apiKey, onMessage)
                    if (created.webhookSecret.isNotBlank()) {
                        CopyableMonoBox("Webhook Secret", created.webhookSecret, onMessage)
                    }
                    TextButton(onClick = onClearCreated) { Text("বুঝেছি, বন্ধ করুন") }
                }
            }
        }
    }

    if (state.projects.isEmpty()) {
        item {
            EmptyStatePanel(
                icon = Icons.Outlined.Storefront,
                title = "কোনো প্রজেক্ট নেই",
                description = "প্রতিটি ওয়েবসাইট বা অ্যাপের জন্য আলাদা API Key, ব্র্যান্ড নাম, পেমেন্ট মাধ্যম ও লোগো তৈরি করতে পারেন।"
            )
        }
    } else {
        items(state.projects, key = { it.id }) { project ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        if (!project.logoUrl.isNullOrBlank()) {
                            AsyncImage(
                                model = project.logoUrl,
                                contentDescription = project.brandName ?: project.name,
                                modifier = Modifier.size(40.dp).clip(RoundedCornerShape(10.dp))
                            )
                        } else {
                            Box(
                                modifier = Modifier.size(40.dp).clip(RoundedCornerShape(10.dp)).background(EmeraldPrimary.copy(alpha = 0.16f)),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    (project.brandName ?: project.name).take(1).uppercase(),
                                    color = EmeraldPrimary,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(project.name, style = MaterialTheme.typography.titleMedium)
                                StatusPill(
                                    label = if (project.enabled) "চালু" else "বন্ধ",
                                    color = if (project.enabled) EmeraldPrimary else TextMuted
                                )
                            }
                            Text(
                                "ব্র্যান্ড: ${project.brandName ?: "মূল সেটিংস"} · ${project.apiKeyPrefix}…",
                                style = MaterialTheme.typography.labelMedium,
                                color = TextMuted
                            )
                            if (!project.defaultRedirectUrl.isNullOrBlank()) {
                                Text(
                                    "Redirect: ${project.defaultRedirectUrl}",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = TextMuted,
                                    maxLines = 1
                                )
                            }
                        }
                        Switch(
                            checked = project.enabled,
                            onCheckedChange = { onToggle(project.id, it) }
                        )
                    }
                    val saved = state.savedProjectSecrets[project.id]
                    if (!saved?.apiKey.isNullOrBlank() || !saved?.webhookSecret.isNullOrBlank()) {
                        val clipboard = LocalClipboardManager.current
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            if (!saved?.apiKey.isNullOrBlank()) {
                                OutlinedButton(
                                    onClick = {
                                        clipboard.setText(AnnotatedString(saved.apiKey!!))
                                        onMessage("${project.name} এর API Key কপি হয়েছে")
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(15.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("API Key কপি", maxLines = 1)
                                }
                            }
                            if (!saved?.webhookSecret.isNullOrBlank()) {
                                OutlinedButton(
                                    onClick = {
                                        clipboard.setText(AnnotatedString(saved.webhookSecret!!))
                                        onMessage("${project.name} এর Webhook Secret কপি হয়েছে")
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Outlined.ContentCopy, contentDescription = null, modifier = Modifier.size(15.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Webhook কপি", maxLines = 1)
                                }
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        FilterChip(
                            selected = project.bkashEnabled,
                            onClick = { onUpdateMethods(project.id, !project.bkashEnabled, project.nagadEnabled) },
                            label = { Text("bKash ${if (project.bkashEnabled) "চালু" else "বন্ধ"}") }
                        )
                        FilterChip(
                            selected = project.nagadEnabled,
                            onClick = { onUpdateMethods(project.id, project.bkashEnabled, !project.nagadEnabled) },
                            label = { Text("Nagad ${if (project.nagadEnabled) "চালু" else "বন্ধ"}") }
                        )
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { onManageProject(project) },
                            modifier = Modifier
                                .weight(1f)
                                .testTag("manage_project_${project.id}")
                        ) {
                            Icon(Icons.Filled.Settings, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("ম্যানেজ")
                        }
                        OutlinedButton(
                            onClick = { onRotateKey(project.id, project.name) },
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Filled.Key, contentDescription = "API Key বদল", modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Key বদল")
                        }
                    }
                }
            }
        }
    }
}

internal fun LazyListScope.adminDevicesItems(
    state: AdminUiState,
    onCreate: (String) -> Unit,
    onPairOnThisPhone: (com.example.data.remote.CreatedDeviceResult) -> Unit,
    onRevoke: (String) -> Unit,
    onClearCreated: () -> Unit,
    onMessage: (String) -> Unit
) {
    item {
        var devName by remember { mutableStateOf("") }
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("নতুন SMS ফরোয়ার্ডার ফোন যুক্ত করুন", style = MaterialTheme.typography.titleMedium)
                OutlinedTextField(
                    value = devName,
                    onValueChange = { devName = it },
                    label = { Text("ফোনের নাম (যেমন: Merchant SIM Phone)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = {
                        if (devName.isNotBlank()) {
                            onCreate(devName)
                            devName = ""
                        }
                    },
                    modifier = Modifier.fillMaxWidth().testTag("create_device_button")
                ) {
                    Text("QR কোড ও ডিভাইস কী তৈরি করুন")
                }
            }
        }
    }

    state.createdDevice?.let { created ->
        item {
            val bitmap = remember(created.qrPayload) { QrCodeUtils.generateQrBitmap(created.qrPayload, 512) }
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, EmeraldPrimary.copy(alpha = 0.6f))
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    Text("এই QR কোডটি শুধু একবার দেখাবে", style = MaterialTheme.typography.titleMedium, color = EmeraldPrimary)
                    Button(
                        onClick = { onPairOnThisPhone(created) },
                        modifier = Modifier.fillMaxWidth().testTag("pair_this_phone_button")
                    ) {
                        Icon(Icons.Filled.PhoneAndroid, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("এই ফোনেই যুক্ত করুন (১-ট্যাপ)")
                    }
                    bitmap?.let {
                        Surface(color = Color.White, shape = RoundedCornerShape(12.dp)) {
                            Image(
                                bitmap = it.asImageBitmap(),
                                contentDescription = "Device Pairing QR",
                                modifier = Modifier.size(200.dp).padding(10.dp)
                            )
                        }
                    }
                    CopyableMonoBox("Device ID", created.id, onMessage)
                    CopyableMonoBox("Device Key", created.deviceKey, onMessage)
                    TextButton(onClick = onClearCreated) { Text("বন্ধ করুন") }
                }
            }
        }
    }

    if (state.devices.isEmpty()) {
        item {
            EmptyStatePanel(
                icon = Icons.Outlined.Devices,
                title = "কোনো ডিভাইস নেই",
                description = "QR তৈরি করে আপনার ফরোয়ার্ডার ফোনে স্ক্যান করে যুক্ত করুন।"
            )
        }
    } else {
        items(state.devices, key = { it.id }) { dev ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Row(
                    modifier = Modifier.padding(14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(dev.name, style = MaterialTheme.typography.titleMedium)
                        Text("${dev.id} · ${dev.keyPrefix}…", style = MaterialTheme.typography.labelSmall, color = TextMuted)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        StatusPill(
                            label = if (dev.revoked) "বাতিল" else if (dev.online) "অনলাইন" else "অফলাইন",
                            color = if (dev.revoked) RoseDanger else if (dev.online) EmeraldPrimary else TextMuted
                        )
                        if (!dev.revoked) {
                            OutlinedButton(onClick = { onRevoke(dev.id) }) {
                                Icon(Icons.Filled.Block, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("বাতিল")
                            }
                        }
                    }
                }
            }
        }
    }
}

internal fun LazyListScope.adminSettingsItems(
    serverUrl: String,
    settings: AdminSettings?,
    onSave: (AdminSettings) -> Unit,
    onMessage: (String) -> Unit
) {
    item {
        val current = settings ?: AdminSettings("BNPay Merchant", null, "", "Personal", "", "Personal", 30, 15)
        var bizName by remember(current) { mutableStateOf(current.businessName) }
        var logoUrl by remember(current) { mutableStateOf(current.logoUrl.orEmpty()) }
        var bkash by remember(current) { mutableStateOf(current.bkashNumber) }
        var bkashType by remember(current) { mutableStateOf(current.bkashType.ifBlank { "Personal" }) }
        var nagad by remember(current) { mutableStateOf(current.nagadNumber) }
        var nagadType by remember(current) { mutableStateOf(current.nagadType.ifBlank { "Personal" }) }
        var expiry by remember(current) { mutableStateOf(current.orderExpiryMinutes.toString()) }
        val walletTypes = listOf("Personal", "Merchant", "Agent")

        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("মূল সেটিংস (প্রজেক্টে আলাদা নাম/লোগো না থাকলে এটি দেখাবে)", style = MaterialTheme.typography.titleMedium)
                OutlinedTextField(value = bizName, onValueChange = { bizName = it }, label = { Text("ব্যবসার নাম") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = logoUrl, onValueChange = { logoUrl = it }, label = { Text("লোগো HTTPS URL") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = bkash, onValueChange = { bkash = it }, label = { Text("বিকাশ নম্বর") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    walletTypes.forEach { t ->
                        FilterChip(selected = bkashType.equals(t, true), onClick = { bkashType = t }, label = { Text(t) })
                    }
                }
                OutlinedTextField(value = nagad, onValueChange = { nagad = it }, label = { Text("নগদ নম্বর") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    walletTypes.forEach { t ->
                        FilterChip(selected = nagadType.equals(t, true), onClick = { nagadType = t }, label = { Text(t) })
                    }
                }
                OutlinedTextField(value = expiry, onValueChange = { expiry = it }, label = { Text("অর্ডারের মেয়াদ (মিনিট)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        onSave(
                            current.copy(
                                businessName = bizName,
                                logoUrl = logoUrl.takeIf { it.isNotBlank() },
                                bkashNumber = bkash,
                                bkashType = bkashType,
                                nagadNumber = nagad,
                                nagadType = nagadType,
                                orderExpiryMinutes = expiry.toIntOrNull()?.coerceIn(5, 1440) ?: 30
                            )
                        )
                    },
                    modifier = Modifier.fillMaxWidth().testTag("save_settings_button")
                ) {
                    Text("সেটিংস সংরক্ষণ করুন")
                }
            }
        }
    }

    item {
        val base = serverUrl.ifBlank { "https://your-gateway.workers.dev" }
        val snippet = """
            curl -X POST $base/api/v1/orders \
              -H "Authorization: Bearer YOUR_PROJECT_API_KEY" \
              -H "Content-Type: application/json" \
              -d '{"amount":"500.00","external_ref":"INV-101"}'
        """.trimIndent()
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("API ডকুমেন্টেশন (অর্ডার তৈরি)", style = MaterialTheme.typography.titleMedium)
                CopyableMonoBox("cURL উদাহরণ", snippet, onMessage)
            }
        }
    }
}
