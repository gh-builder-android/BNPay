package com.example.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.data.remote.TwoFaSetupResult
import com.example.data.remote.TwoFaStatus
import com.example.sms.QrCodeUtils
import com.example.ui.components.CopyableMonoBox
import com.example.ui.theme.AmberWarning
import com.example.ui.theme.EmeraldPrimary
import com.example.ui.theme.RoseDanger

@Composable
internal fun AdminTwoFaChallengeView(
    isLoading: Boolean,
    error: String?,
    onVerify: (code: String, isRecovery: Boolean) -> Unit,
    onCancel: () -> Unit
) {
    var code by remember { mutableStateOf("") }
    var useRecovery by remember { mutableStateOf(false) }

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
                        Icons.Filled.VerifiedUser,
                        contentDescription = null,
                        tint = EmeraldPrimary,
                        modifier = Modifier.size(30.dp)
                    )
                    Column {
                        Text(
                            "অ্যাডমিন 2FA যাচাই",
                            style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
                        )
                        Text(
                            if (useRecovery) "একটি ৮ অক্ষরের রিকভারি কোড দিন"
                            else "Authenticator অ্যাপের ৬ ডিজিটের কোড দিন",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                OutlinedTextField(
                    value = code,
                    onValueChange = { code = it },
                    label = { Text(if (useRecovery) "রিকভারি কোড" else "৬ ডিজিট OTP কোড") },
                    placeholder = { Text(if (useRecovery) "XXXX-XXXX" else "123456") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("admin_2fa_code_input")
                )

                if (!error.isNullOrBlank()) {
                    Text(error, color = RoseDanger, style = MaterialTheme.typography.bodyMedium)
                }

                Button(
                    onClick = { onVerify(code, useRecovery) },
                    enabled = !isLoading && code.trim().length >= 6,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("admin_2fa_verify_button")
                ) {
                    if (isLoading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = MaterialTheme.colorScheme.onPrimary
                        )
                        Spacer(Modifier.width(8.dp))
                    }
                    Text("যাচাই করে প্রবেশ করুন")
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    TextButton(onClick = {
                        useRecovery = !useRecovery
                        code = ""
                    }) {
                        Text(if (useRecovery) "OTP কোড ব্যবহার" else "রিকভারি কোড")
                    }
                    TextButton(onClick = onCancel) { Text("বাতিল") }
                }
            }
        }
    }
}

@Composable
internal fun AdminTwoFaSecurityDialog(
    status: TwoFaStatus,
    setup: TwoFaSetupResult?,
    recoveryCodes: List<String>,
    onStartSetup: () -> Unit,
    onEnable: (String) -> Unit,
    onDisable: (password: String, code: String) -> Unit,
    onMessage: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var otpInput by remember { mutableStateOf("") }
    var disableMode by remember { mutableStateOf(false) }
    var passInput by remember { mutableStateOf("") }
    var disableCode by remember { mutableStateOf("") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                "অ্যাডমিন 2FA নিরাপত্তা",
                style = MaterialTheme.typography.titleMedium.copy(fontWeight = FontWeight.Bold)
            )
        },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text(
                    "শুধুমাত্র অ্যাডমিন প্যানেলে লগইনের জন্য 2FA প্রযোজ্য। SMS ফরোয়ার্ডার ট্যাবে এটি কখনো লাগবে না।",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                when {
                    recoveryCodes.isNotEmpty() -> {
                        Text(
                            "এই ৮টি রিকভারি কোড নিরাপদ স্থানে সংরক্ষণ করুন। প্রতিটি একবারই ব্যবহারযোগ্য।",
                            style = MaterialTheme.typography.bodyMedium,
                            color = AmberWarning
                        )
                        CopyableMonoBox("রিকভারি কোডসমূহ", recoveryCodes.joinToString("\n"), onMessage)
                    }
                    setup != null -> {
                        val qr = remember(setup.otpAuthUri) {
                            QrCodeUtils.generateQrBitmap(setup.otpAuthUri, 420)
                        }
                        Text(
                            "Google Authenticator বা Authy অ্যাপে QR স্ক্যান করুন অথবা নিচের কী কপি করে বসান।",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        qr?.let {
                            Surface(
                                color = Color.White,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.align(Alignment.CenterHorizontally)
                            ) {
                                Image(
                                    bitmap = it.asImageBitmap(),
                                    contentDescription = "2FA QR Code",
                                    modifier = Modifier
                                        .size(180.dp)
                                        .padding(8.dp)
                                )
                            }
                        }
                        CopyableMonoBox("Secret Key", setup.secret, onMessage)
                        OutlinedTextField(
                            value = otpInput,
                            onValueChange = { otpInput = it.filter(Char::isDigit).take(6) },
                            label = { Text("৬ ডিজিটের কোড") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = { onEnable(otpInput) },
                            enabled = otpInput.length == 6,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("confirm_enable_2fa_button")
                        ) {
                            Text("নিশ্চিত করে 2FA চালু করুন")
                        }
                    }
                    disableMode -> {
                        OutlinedTextField(
                            value = passInput,
                            onValueChange = { passInput = it },
                            label = { Text("ADMIN_PASSWORD") },
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = disableCode,
                            onValueChange = { disableCode = it },
                            label = { Text("OTP বা রিকভারি কোড") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            onClick = {
                                onDisable(passInput, disableCode)
                                disableMode = false
                                onDismiss()
                            },
                            enabled = passInput.isNotBlank() && disableCode.isNotBlank(),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("2FA বন্ধ করুন")
                        }
                    }
                    status.totpEnabled -> {
                        Surface(
                            color = EmeraldPrimary.copy(alpha = 0.12f),
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, EmeraldPrimary.copy(alpha = 0.4f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                "2FA চালু আছে ✓\nঅবশিষ্ট রিকভারি কোড: ${status.recoveryCodesRemaining}",
                                modifier = Modifier.padding(12.dp),
                                color = EmeraldPrimary
                            )
                        }
                        OutlinedButton(
                            onClick = { disableMode = true },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text("2FA নিষ্ক্রিয় করুন", color = RoseDanger)
                        }
                    }
                    else -> {
                        Surface(
                            color = AmberWarning.copy(alpha = 0.12f),
                            shape = MaterialTheme.shapes.small,
                            border = BorderStroke(1.dp, AmberWarning.copy(alpha = 0.4f)),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                "নিরাপত্তার জন্য Authenticator 2FA চালু করার পরামর্শ দেওয়া হচ্ছে।",
                                modifier = Modifier.padding(12.dp),
                                color = AmberWarning
                            )
                        }
                        Button(
                            onClick = onStartSetup,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("start_2fa_setup_button")
                        ) {
                            Text("2FA সেটআপ শুরু করুন")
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
