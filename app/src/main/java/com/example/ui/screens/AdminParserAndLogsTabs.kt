package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.BugReport
import androidx.compose.material.icons.outlined.History
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.remote.ParserRule
import com.example.data.remote.formatPoishaToBdt
import com.example.ui.AdminUiState
import com.example.ui.components.EmptyStatePanel
import com.example.ui.components.MethodBadge
import com.example.ui.components.StatusPill
import com.example.ui.theme.EmeraldPrimary
import com.example.ui.theme.RoseDanger
import com.example.ui.theme.TextMuted
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

internal fun LazyListScope.adminParserItems(
    state: AdminUiState,
    onTestSms: (sender: String, body: String) -> Unit,
    onUpdateRule: (ParserRule) -> Unit
) {
    item {
        var sender by remember { mutableStateOf("NAGAD") }
        var smsBody by remember { mutableStateOf("") }

        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = MaterialTheme.shapes.medium,
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
        ) {
            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "SMS পার্সার টেস্টার (নগদ/বিকাশ)",
                    style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                )
                Text(
                    "আসল SMS টেক্সট পেস্ট করে যাচাই করুন সার্ভার সঠিকভাবে Amount ও TrxID পড়ছে কিনা।",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                OutlinedTextField(
                    value = sender,
                    onValueChange = { sender = it },
                    label = { Text("Sender (bKash বা NAGAD)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = smsBody,
                    onValueChange = { smsBody = it },
                    label = { Text("নমুনা SMS টেক্সট") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    onClick = { if (sender.isNotBlank() && smsBody.isNotBlank()) onTestSms(sender, smsBody) },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("পার্সার টেস্ট করুন")
                }

                state.parserTestResult?.let { res ->
                    val ok = res.accepted
                    Surface(
                        color = (if (ok) EmeraldPrimary else RoseDanger).copy(alpha = 0.12f),
                        shape = MaterialTheme.shapes.small,
                        border = BorderStroke(1.dp, (if (ok) EmeraldPrimary else RoseDanger).copy(alpha = 0.4f)),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = if (ok) {
                                "ম্যাচ হয়েছে ✓\nমাধ্যম: ${res.method}\nপরিমাণ: ${formatPoishaToBdt(res.amountPoisha ?: 0L)}\nTrxID: ${res.trxId}"
                            } else {
                                "ম্যাচ হয়নি ✕ · কারণ: ${res.reason ?: "unknown"}"
                            },
                            modifier = Modifier.padding(12.dp),
                            color = if (ok) EmeraldPrimary else RoseDanger,
                            style = MaterialTheme.typography.bodyMedium
                        )
                    }
                }
            }
        }
    }

    if (state.parserRules.isEmpty()) {
        item {
            EmptyStatePanel(
                icon = Icons.Outlined.BugReport,
                title = "কোনো পার্সার রুল নেই",
                description = "সার্ভার রিফ্রেশ করে পুনরায় চেষ্টা করুন।"
            )
        }
    } else {
        items(state.parserRules, key = { it.id }) { rule ->
            var expanded by remember { mutableStateOf(false) }
            var senderPat by remember(rule) { mutableStateOf(rule.senderPattern) }
            var bodyRx by remember(rule) { mutableStateOf(rule.bodyRegex) }
            var rejectKw by remember(rule) { mutableStateOf(rule.rejectKeywords) }
            var enabled by remember(rule) { mutableStateOf(rule.enabled) }

            Surface(
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            MethodBadge(rule.method)
                            Text(rule.name, style = MaterialTheme.typography.titleMedium)
                        }
                        TextButton(onClick = { expanded = !expanded }) {
                            Text(if (expanded) "বন্ধ" else "এডিট")
                        }
                    }

                    if (expanded) {
                        OutlinedTextField(
                            value = senderPat,
                            onValueChange = { senderPat = it },
                            label = { Text("Sender Regex") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = bodyRx,
                            onValueChange = { bodyRx = it },
                            label = { Text("Body Regex") },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = rejectKw,
                            onValueChange = { rejectKw = it },
                            label = { Text("Reject Keywords (কমা দিয়ে)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("রুল চালু রাখুন")
                            Switch(checked = enabled, onCheckedChange = { enabled = it })
                        }
                        OutlinedButton(
                            onClick = {
                                onUpdateRule(
                                    rule.copy(
                                        senderPattern = senderPat,
                                        bodyRegex = bodyRx,
                                        rejectKeywords = rejectKw,
                                        enabled = enabled
                                    )
                                )
                                expanded = false
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("রুল সংরক্ষণ করুন")
                        }
                    } else {
                        Text(
                            "Sender: ${rule.senderPattern}",
                            style = MaterialTheme.typography.labelSmall,
                            color = TextMuted
                        )
                    }
                }
            }
        }
    }
}

internal fun LazyListScope.adminLogsItems(state: AdminUiState) {
    item {
        // Show webhook logs first, then audit logs with clear headers
        Text(
            "ওয়েবহুক লগ (${state.webhookLogs.size})",
            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
        )
    }

    if (state.webhookLogs.isEmpty()) {
        item {
            EmptyStatePanel(
                icon = Icons.Outlined.History,
                title = "কোনো ওয়েবহুক লগ নেই",
                description = "অর্ডার পরিশোধিত হলে মার্চেন্ট সাইটে পাঠানো ওয়েবহুকের তথ্য এখানে থাকবে।"
            )
        }
    } else {
        items(state.webhookLogs.take(30), key = { "wh_${it.id}" }) { log ->
            LogRowCard(log.title, log.subtitle, log.status, log.createdAtSec)
        }
    }

    item {
        Text(
            "অডিট লগ (${state.auditLogs.size})",
            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold),
            modifier = Modifier.padding(top = 8.dp)
        )
    }

    if (state.auditLogs.isEmpty()) {
        item {
            Text("কোনো অডিট লগ নেই।", style = MaterialTheme.typography.bodyMedium, color = TextMuted)
        }
    } else {
        items(state.auditLogs.take(30), key = { "au_${it.id}" }) { log ->
            LogRowCard(log.title, log.subtitle, log.status, log.createdAtSec)
        }
    }
}

@androidx.compose.runtime.Composable
private fun LogRowCard(title: String, subtitle: String, status: String, createdAtSec: Long) {
    val timeText = remember(createdAtSec) {
        SimpleDateFormat("dd MMM, hh:mm a", Locale.getDefault()).format(Date(createdAtSec * 1000L))
    }
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(title, style = MaterialTheme.typography.labelLarge, maxLines = 1)
                StatusPill(status.take(18), if (status.contains("fail", true)) RoseDanger else EmeraldPrimary)
            }
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = TextMuted, maxLines = 2)
            Text(timeText, style = MaterialTheme.typography.labelSmall, color = TextMuted)
        }
    }
}
