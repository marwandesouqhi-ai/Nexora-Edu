package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.EnhancedEncryption
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.School
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import com.google.firebase.auth.auth
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.R
import com.nexora.edu.data.AccountMode
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.util.TelegramBotShareHelper
import com.nexora.edu.data.PaymentMethod
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.data.UserProfile
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg

@Composable
fun StatusBadge(
    text: String,
    backgroundColor: Color,
    contentColor: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        color = backgroundColor,
        contentColor = contentColor,
        shape = RoundedCornerShape(999.dp),
        modifier = modifier
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
        )
    }
}

@Composable
fun AttendanceStatusBadge(status: AttendanceStatus?) {
    val (successBg, successFg) = com.nexora.edu.ui.theme.adaptiveSuccessColors()
    val (warnBg, warnFg) = com.nexora.edu.ui.theme.adaptiveWarningColors()
    val (dangerBg, dangerFg) = com.nexora.edu.ui.theme.adaptiveDangerColors()
    val (infoBg, infoFg) = com.nexora.edu.ui.theme.adaptiveInfoColors()

    when (status) {
        AttendanceStatus.PRESENT -> StatusBadge(
            text = stringResource(R.string.status_present),
            backgroundColor = successBg,
            contentColor = successFg
        )
        AttendanceStatus.LATE -> StatusBadge(
            text = stringResource(R.string.status_late),
            backgroundColor = warnBg,
            contentColor = warnFg
        )
        AttendanceStatus.ABSENT -> StatusBadge(
            text = stringResource(R.string.status_absent),
            backgroundColor = dangerBg,
            contentColor = dangerFg
        )
        AttendanceStatus.EXCUSED -> StatusBadge(
            text = stringResource(R.string.status_excused),
            backgroundColor = infoBg,
            contentColor = infoFg
        )
        null -> StatusBadge(
            text = stringResource(R.string.status_not_marked),
            backgroundColor = MaterialTheme.colorScheme.surfaceContainer,
            contentColor = MaterialTheme.colorScheme.onSurfaceVariant
        )
    }
}

@Composable
fun SubscriptionStatusBadge(status: SubscriptionStatus) {
    val (successBg, successFg) = com.nexora.edu.ui.theme.adaptiveSuccessColors()
    val (warnBg, warnFg) = com.nexora.edu.ui.theme.adaptiveWarningColors()
    val (dangerBg, dangerFg) = com.nexora.edu.ui.theme.adaptiveDangerColors()

    when (status) {
        SubscriptionStatus.PAID -> StatusBadge(
            text = stringResource(R.string.status_paid),
            backgroundColor = successBg,
            contentColor = successFg
        )
        SubscriptionStatus.PARTIAL -> StatusBadge(
            text = stringResource(R.string.status_partial),
            backgroundColor = warnBg,
            contentColor = warnFg
        )
        SubscriptionStatus.UNPAID -> StatusBadge(
            text = stringResource(R.string.status_unpaid),
            backgroundColor = dangerBg,
            contentColor = dangerFg
        )
    }
}

@Composable
fun paymentMethodLabel(method: PaymentMethod): String = when (method) {
    PaymentMethod.CASH -> stringResource(R.string.payment_method_cash)
    PaymentMethod.WALLET -> stringResource(R.string.payment_method_wallet)
    PaymentMethod.TRANSFER -> stringResource(R.string.payment_method_transfer)
}

@Composable
fun StudentAvatar(
    name: String,
    modifier: Modifier = Modifier,
    containerColor: Color = MaterialTheme.colorScheme.primaryContainer,
    contentColor: Color = MaterialTheme.colorScheme.onPrimaryContainer
) {
    val initial = name.trim().firstOrNull()?.toString() ?: "ط"
    Box(
        contentAlignment = Alignment.Center,
        modifier = modifier
            .size(46.dp)
            .clip(CircleShape)
            .background(containerColor)
    ) {
        Text(
            text = initial,
            style = MaterialTheme.typography.titleMedium,
            fontWeight = FontWeight.Bold,
            color = contentColor
        )
    }
}

@Composable
fun GroupFilterRow(
    groups: List<String>,
    selectedGroup: String?,
    onSelectGroup: (String?) -> Unit,
    modifier: Modifier = Modifier
) {
    if (groups.isEmpty()) return
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        item {
            FilterChip(
                selected = selectedGroup == null,
                onClick = { onSelectGroup(null) },
                label = { Text(stringResource(R.string.all_groups)) },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = MaterialTheme.colorScheme.primary,
                    selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                ),
                modifier = Modifier.testTag("filter_group_all")
            )
        }
        items(groups) { group ->
            FilterChip(
                selected = selectedGroup == group,
                onClick = { onSelectGroup(if (selectedGroup == group) null else group) },
                label = { Text(group, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                colors = FilterChipDefaults.filterChipColors(
                    selectedContainerColor = MaterialTheme.colorScheme.primary,
                    selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                )
            )
        }
    }
}

@Composable
fun EmptyStateCard(
    icon: ImageVector,
    title: String,
    subtitle: String,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 24.dp, vertical = 32.dp)
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(64.dp)
                    .clip(CircleShape)
                    .background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.7f))
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(32.dp)
                )
            }
            Spacer(modifier = Modifier.height(16.dp))
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurface
            )
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodyMedium,
                textAlign = TextAlign.Center,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            if (actionLabel != null && onAction != null) {
                Spacer(modifier = Modifier.height(18.dp))
                Button(
                    onClick = onAction,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier.testTag("empty_state_action_button")
                ) {
                    Text(actionLabel)
                }
            }
        }
    }
}

@Composable
fun AccountSettingsDialog(
    profile: UserProfile,
    email: String,
    isPlatformOwner: Boolean,
    isBusy: Boolean,
    onSwitchMode: (AccountMode) -> Unit,
    onActivateWorkspaceCode: (String) -> Unit,
    onStatusMessage: (String) -> Unit = {},
    onSignOut: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    var workspaceCodeInput by remember { mutableStateOf("") }
    var botUsernameInput by remember { mutableStateOf(TelegramBotShareHelper.getSavedBotUsername(context)) }
    val availableModes = buildList {
        if (isPlatformOwner) add(AccountMode.PLATFORM_OWNER)
        add(AccountMode.TEACHER)
        add(AccountMode.ASSISTANT)
        add(AccountMode.STUDENT)
        add(AccountMode.GUARDIAN)
    }.filter { it != profile.modeEnum }
    val webAllowed = profile.modeEnum.webPortalAllowed

    AlertDialog(
        onDismissRequest = onDismiss,
        icon = {
            Icon(
                imageVector = Icons.Filled.School,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary
            )
        },
        title = {
            Text(
                text = stringResource(R.string.account_settings_title),
                style = MaterialTheme.typography.headlineSmall
            )
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(4.dp),
                        modifier = Modifier.padding(14.dp)
                    ) {
                        Text(
                            text = profile.displayName,
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface
                        )
                        if (!profile.subject.isNullOrBlank()) {
                            Text(
                                text = profile.subject,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                        if (!profile.workspaceCode.isNullOrBlank()) {
                            Text(
                                text = "كود المساحة: ${profile.workspaceCode}",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.secondary
                            )
                        }
                        if (email.isNotBlank()) {
                            Text(
                                text = email,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Text(
                            text = "UID: ${profile.userId.ifBlank { profile.id }}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        // Web Portal Access Policy Badge
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = if (webAllowed) StatusInfoBg else StatusDangerBg
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Icon(
                                    imageVector = if (webAllowed) Icons.Filled.Public else Icons.Filled.PhoneAndroid,
                                    contentDescription = null,
                                    tint = if (webAllowed) StatusInfoFg else StatusDangerFg,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = if (webAllowed) {
                                        "صلاحية المنصة: تطبيق + ويب (مسموح)"
                                    } else {
                                        "صلاحية المنصة: تطبيق فقط — الويب محظور"
                                    },
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = if (webAllowed) StatusInfoFg else StatusDangerFg
                                )
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = StatusSuccessBg
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.EnhancedEncryption,
                                    contentDescription = null,
                                    tint = StatusSuccessFg,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = stringResource(R.string.badge_workspace_isolated),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = StatusSuccessFg
                                )
                            }
                        }
                    }
                }

                if (profile.modeEnum == AccountMode.TEACHER && profile.workspaceCode.isNullOrBlank()) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    OutlinedTextField(
                        value = workspaceCodeInput,
                        onValueChange = { workspaceCodeInput = it.uppercase() },
                        label = { Text("تفعيل كود مساحة معلم (TCH-...)") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("settings_workspace_code_input")
                    )
                    Button(
                        enabled = !isBusy && workspaceCodeInput.trim().length >= 4,
                        onClick = {
                            onActivateWorkspaceCode(workspaceCodeInput.trim())
                            onDismiss()
                        },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("settings_activate_workspace_button")
                    ) {
                        Text("تفعيل مساحة المعلم")
                    }
                }

                if (profile.modeEnum == AccountMode.PLATFORM_OWNER ||
                    profile.modeEnum == AccountMode.TEACHER ||
                    profile.modeEnum == AccountMode.ASSISTANT
                ) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    Text(
                        text = "بوت تليجرام للطلاب (iOS وبدون هاتف)",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    OutlinedTextField(
                        value = botUsernameInput,
                        onValueChange = { botUsernameInput = it.trim().take(36) },
                        label = { Text("اسم مستخدم البوت (مثال: NexoraEduBot)") },
                        prefix = { Text("@") },
                        singleLine = true,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("settings_telegram_bot_input")
                    )
                    OutlinedButton(
                        onClick = {
                            val saved = TelegramBotShareHelper.saveBotUsername(context, botUsernameInput)
                            botUsernameInput = saved
                            onStatusMessage("تم حفظ اسم بوت تليجرام: @$saved")
                        },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("settings_save_telegram_bot_button")
                    ) {
                        Text("حفظ اسم بوت تليجرام")
                    }
                }

                var showChangePasswordDialog by remember { mutableStateOf(false) }
                val isPasswordAccount = remember {
                    com.nexora.edu.auth.EmailAuthHelper.isPasswordProvider(
                        com.google.firebase.Firebase.auth.currentUser
                    )
                }
                if (isPasswordAccount) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    OutlinedButton(
                        onClick = { showChangePasswordDialog = true },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("تغيير كلمة المرور")
                    }
                }
                if (showChangePasswordDialog) {
                    ChangePasswordDialog(
                        onDismiss = { showChangePasswordDialog = false },
                        onSuccess = onStatusMessage
                    )
                }

                // firestore.rules:719: only Platform Owner may switch accountMode on existing docs.
                if (isPlatformOwner && availableModes.isNotEmpty()) {
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

                    Text(
                        text = "التبديل بين البوابات (مالك المنصة)",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )

                    availableModes.forEach { targetMode ->
                        val (labelRes, icon) = when (targetMode) {
                            AccountMode.PLATFORM_OWNER -> R.string.switch_to_owner_mode to Icons.Filled.AdminPanelSettings
                            AccountMode.TEACHER -> R.string.switch_to_teacher_mode to Icons.Filled.School
                            AccountMode.ASSISTANT -> R.string.switch_to_assistant_mode to Icons.Filled.ManageAccounts
                            AccountMode.STUDENT -> R.string.switch_to_student_mode to Icons.Filled.Person
                            AccountMode.GUARDIAN -> R.string.switch_to_guardian_mode to Icons.Filled.FamilyRestroom
                        }
                        OutlinedButton(
                            onClick = {
                                onSwitchMode(targetMode)
                                onDismiss()
                            },
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("switch_mode_${targetMode.name.lowercase()}")
                        ) {
                            Icon(
                                imageVector = icon,
                                contentDescription = null,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(text = stringResource(labelRes))
                        }
                    }
                }

                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

                Button(
                    onClick = {
                        onDismiss()
                        onSignOut()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.errorContainer,
                        contentColor = MaterialTheme.colorScheme.onErrorContainer
                    ),
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("sign_out_button")
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.Logout,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.action_sign_out))
                }
            }
        },
        confirmButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.action_close))
            }
        }
    )
}
