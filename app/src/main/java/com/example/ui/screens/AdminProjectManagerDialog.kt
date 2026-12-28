package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.data.remote.AdminProject
import com.example.security.StoredProjectSecrets
import com.example.ui.theme.AmberWarning
import com.example.ui.theme.EmeraldPrimary
import com.example.ui.theme.RoseDanger
import com.example.ui.theme.TextMuted

@Composable
internal fun AdminProjectManagerDialog(
    project: AdminProject,
    savedSecrets: StoredProjectSecrets?,
    onSaveSecretsOffline: (projectId: String, apiKey: String?, webhookSecret: String?) -> Unit,
    onSave: (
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
    ) -> Unit,
    onRotateKey: (projectId: String, projectName: String) -> Unit,
    onDeletePermanent: (projectId: String, confirmName: String) -> Unit,
    onMessage: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember(project) { mutableStateOf(project.name) }
    var brandName by remember(project) { mutableStateOf(project.brandName.orEmpty()) }
    var logoUrl by remember(project) { mutableStateOf(project.logoUrl.orEmpty()) }
    var webhookUrl by remember(project) { mutableStateOf(project.webhookUrl.orEmpty()) }
    var defaultRedirect by remember(project) { mutableStateOf(project.defaultRedirectUrl.orEmpty()) }
    var allowedDomains by remember(project) { mutableStateOf(project.allowedRedirectDomains) }
    var bkashOn by remember(project) { mutableStateOf(project.bkashEnabled) }
    var nagadOn by remember(project) { mutableStateOf(project.nagadEnabled) }
    var enabled by remember(project) { mutableStateOf(project.enabled) }

    // 0 = normal, 1 = first delete warning, 2 = final typed-name confirmation
    var deleteStep by remember { mutableIntStateOf(0) }
    var confirmName by remember { mutableStateOf("") }
    var showManualSecretsForm by remember { mutableStateOf(false) }
    var manualApiKey by remember(project.id) { mutableStateOf("") }
    var manualWebhookSecret by remember(project.id) { mutableStateOf("") }

    val identityChanged =
        name.trim() != project.name ||
            (brandName.trim().ifBlank { null }) != (project.brandName?.ifBlank { null }) ||
            (logoUrl.trim().ifBlank { null }) != (project.logoUrl?.ifBlank { null }) ||
            (webhookUrl.trim().ifBlank { null }) != (project.webhookUrl?.ifBlank { null }) ||
            allowedDomains.trim() != project.allowedRedirectDomains.trim() ||
            (defaultRedirect.trim().ifBlank { null }) != (project.defaultRedirectUrl?.ifBlank { null })

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text(
                    "প্রজেক্ট ম্যানেজার",
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
                    color = EmeraldPrimary
                )
                Text(
                    "${project.name} · ${project.apiKeyPrefix}…",
                    style = MaterialTheme.typography.labelSmall,
                    color = TextMuted
                )
            }
        },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = EmeraldPrimary.copy(alpha = 0.08f),
                    border = BorderStroke(1.dp, EmeraldPrimary.copy(alpha = 0.35f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            "সংরক্ষিত API Key ও Webhook Secret (অফলাইন)",
                            style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold),
                            color = EmeraldPrimary
                        )
                        val savedApi = savedSecrets?.apiKey
                        val savedWh = savedSecrets?.webhookSecret
                        if (!savedApi.isNullOrBlank()) {
                            OfflineSecretCopyBox("API Key", savedApi, onMessage)
                        }
                        if (!savedWh.isNullOrBlank()) {
                            OfflineSecretCopyBox("Webhook Secret", savedWh, onMessage)
                        }
                        if (savedApi.isNullOrBlank() || savedWh.isNullOrBlank()) {
                            Text(
                                "নতুন প্রজেক্ট তৈরি বা নতুন API Key তৈরি করলে সেটি এখানে অটোমেটিক এনক্রিপ্টেড অবস্থায় সেভ থাকবে এবং পুরোনোটি বদলে নতুনটি বসে যাবে।",
                                style = MaterialTheme.typography.bodySmall,
                                color = TextMuted
                            )
                            TextButton(onClick = { showManualSecretsForm = !showManualSecretsForm }) {
                                Text(
                                    if (showManualSecretsForm) "ফর্ম বন্ধ করুন"
                                    else "আগের Key / Secret হাতে সেভ করুন"
                                )
                            }
                            if (showManualSecretsForm) {
                                OutlinedTextField(
                                    value = manualApiKey,
                                    onValueChange = { manualApiKey = it },
                                    label = { Text("API Key (ঐচ্ছিক)") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                OutlinedTextField(
                                    value = manualWebhookSecret,
                                    onValueChange = { manualWebhookSecret = it },
                                    label = { Text("Webhook Secret (ঐচ্ছিক)") },
                                    singleLine = true,
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Button(
                                    onClick = {
                                        onSaveSecretsOffline(
                                            project.id,
                                            manualApiKey.takeIf { it.isNotBlank() },
                                            manualWebhookSecret.takeIf { it.isNotBlank() }
                                        )
                                        manualApiKey = ""
                                        manualWebhookSecret = ""
                                        showManualSecretsForm = false
                                    },
                                    enabled = manualApiKey.isNotBlank() || manualWebhookSecret.isNotBlank(),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("অফলাইনে সেভ করুন")
                                }
                            }
                        }
                    }
                }

                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.background,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        modifier = Modifier.padding(12.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Text(
                            "দ্রুত চালু/বন্ধ (এগুলোতে নতুন API Key তৈরি হবে না — দুটিই চালু বা দুটিই বন্ধ রাখতে পারবেন):",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextMuted
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("প্রজেক্ট চালু", style = MaterialTheme.typography.bodyMedium)
                            Switch(checked = enabled, onCheckedChange = { enabled = it })
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            FilterChip(
                                selected = bkashOn,
                                onClick = { bkashOn = !bkashOn },
                                label = { Text("bKash ${if (bkashOn) "চালু" else "বন্ধ"}") }
                            )
                            FilterChip(
                                selected = nagadOn,
                                onClick = { nagadOn = !nagadOn },
                                label = { Text("Nagad ${if (nagadOn) "চালু" else "বন্ধ"}") }
                            )
                        }
                    }
                }

                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    label = { Text("প্রজেক্টের নাম") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = brandName,
                    onValueChange = { brandName = it },
                    label = { Text("ব্র্যান্ড নাম (ঐচ্ছিক)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = logoUrl,
                    onValueChange = { logoUrl = it },
                    label = { Text("লোগো HTTPS URL (ঐচ্ছিক)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = webhookUrl,
                    onValueChange = { webhookUrl = it },
                    label = { Text("Webhook HTTPS URL (ঐচ্ছিক)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = defaultRedirect,
                    onValueChange = { defaultRedirect = it },
                    label = { Text("ডিফল্ট Redirect HTTPS URL (ঐচ্ছিক)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = allowedDomains,
                    onValueChange = { allowedDomains = it },
                    label = { Text("অনুমোদিত ডোমেইন (কমা দিয়ে)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (identityChanged) {
                    Surface(
                        color = AmberWarning.copy(alpha = 0.12f),
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, AmberWarning.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            "নাম/লোগো/URL পরিবর্তন করেছেন — সংরক্ষণ করলে স্বয়ংক্রিয়ভাবে একটি নতুন API Key তৈরি হবে এবং পুরোনোটি বন্ধ হয়ে যাবে।",
                            style = MaterialTheme.typography.bodySmall,
                            color = AmberWarning,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                } else {
                    Text(
                        "শুধু bKash/Nagad বা প্রজেক্ট চালু/বন্ধ করলে আগের API Key-ই কাজ করবে।",
                        style = MaterialTheme.typography.bodySmall,
                        color = TextMuted
                    )
                }

                Button(
                    onClick = {
                        onSave(
                            project.id,
                            name,
                            brandName,
                            logoUrl,
                            webhookUrl,
                            allowedDomains,
                            defaultRedirect,
                            bkashOn,
                            nagadOn,
                            enabled
                        )
                        onDismiss()
                    },
                    enabled = name.isNotBlank(),
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("save_managed_project_button")
                ) {
                    Text(if (identityChanged) "সংরক্ষণ ও নতুন API Key তৈরি" else "সংরক্ষণ করুন")
                }

                OutlinedButton(
                    onClick = {
                        onRotateKey(project.id, project.name)
                        onDismiss()
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("ম্যানুয়ালি নতুন API Key তৈরি (Rotate)")
                }

                HorizontalDivider(color = RoseDanger.copy(alpha = 0.35f))
                Text(
                    "বিপজ্জনক জোন (স্থায়ীভাবে ডিলিট)",
                    style = MaterialTheme.typography.labelLarge,
                    color = RoseDanger
                )

                when (deleteStep) {
                    0 -> OutlinedButton(
                        onClick = { deleteStep = 1 },
                        border = BorderStroke(1.dp, RoseDanger.copy(alpha = 0.5f)),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("project_delete_step1_button")
                    ) {
                        Text("প্রজেক্ট ডিলিট করুন", color = RoseDanger)
                    }

                    1 -> Surface(
                        color = RoseDanger.copy(alpha = 0.1f),
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, RoseDanger.copy(alpha = 0.45f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                "আপনি কি আসলেই \"${project.name}\" ডিলিট করতে চান? এর সব অর্ডার ও ওয়েবহুক লগ স্থায়ীভাবে মুছে যাবে এবং আর ফেরত আনা যাবে না। (আসল SMS রেকর্ড নিরাপদ থাকবে।)",
                                style = MaterialTheme.typography.bodySmall,
                                color = RoseDanger
                            )
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = { deleteStep = 2 },
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = RoseDanger,
                                        contentColor = Color.White
                                    ),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text("হ্যাঁ, এগিয়ে যান")
                                }
                                OutlinedButton(
                                    onClick = { deleteStep = 0 },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text("বাতিল")
                                }
                            }
                        }
                    }

                    else -> Surface(
                        color = RoseDanger.copy(alpha = 0.16f),
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, RoseDanger),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            modifier = Modifier.padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Text(
                                "চূড়ান্ত নিশ্চিতকরণ! ফেরত আনা যাবে না। নিচে প্রজেক্টের নাম হুবহু লিখুন: ${project.name}",
                                style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Bold),
                                color = RoseDanger
                            )
                            OutlinedTextField(
                                value = confirmName,
                                onValueChange = { confirmName = it },
                                placeholder = { Text(project.name) },
                                singleLine = true,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("project_delete_confirm_input")
                            )
                            Spacer(Modifier.height(2.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(
                                    onClick = {
                                        onDeletePermanent(project.id, confirmName.trim())
                                        onDismiss()
                                    },
                                    enabled = confirmName.trim() == project.name,
                                    colors = ButtonDefaults.buttonColors(
                                        containerColor = RoseDanger,
                                        contentColor = Color.White
                                    ),
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("project_delete_final_button")
                                ) {
                                    Text("স্থায়ীভাবে ডিলিট")
                                }
                                Spacer(Modifier.width(4.dp))
                                OutlinedButton(
                                    onClick = {
                                        deleteStep = 0
                                        confirmName = ""
                                    }
                                ) {
                                    Text("বাতিল")
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) { Text("বন্ধ করুন") }
        }
    )
}

@Composable
private fun OfflineSecretCopyBox(
    label: String,
    value: String,
    onMessage: (String) -> Unit
) {
    val clipboard = LocalClipboardManager.current
    var revealed by remember(value) { mutableStateOf(false) }
    val maskedPreview = if (value.length > 12) {
        "${value.take(10)}••••••••${value.takeLast(4)}"
    } else {
        "••••••••••••"
    }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.background,
        shape = MaterialTheme.shapes.small,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 10.dp, top = 4.dp, bottom = 4.dp, end = 2.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(label, style = MaterialTheme.typography.labelSmall, color = TextMuted)
                Text(
                    text = if (revealed) value else maskedPreview,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis
                )
            }
            IconButton(onClick = { revealed = !revealed }) {
                Icon(
                    imageVector = if (revealed) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                    contentDescription = if (revealed) "লুকান" else "দেখুন",
                    tint = TextMuted
                )
            }
            IconButton(
                onClick = {
                    clipboard.setText(AnnotatedString(value))
                    onMessage("$label কপি হয়েছে")
                }
            ) {
                Icon(
                    imageVector = Icons.Outlined.ContentCopy,
                    contentDescription = "$label কপি করুন",
                    tint = EmeraldPrimary
                )
            }
        }
    }
}
