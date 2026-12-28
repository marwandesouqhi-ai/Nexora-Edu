package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddLink
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.EnhancedEncryption
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.ManageSearch
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.R
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.GroupAnnouncement
import com.nexora.edu.data.HomeworkSubmission
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudyMaterial
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.data.SupportStatus
import com.nexora.edu.data.SupportTicket
import com.nexora.edu.data.TeacherWorkspace
import com.nexora.edu.data.WorkspaceStatus
import com.nexora.edu.ui.theme.DeepTeal
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg
import com.nexora.edu.util.WhatsAppShareHelper

private val WhatsAppGreen = Color(0xFF16A34A)
private val WhatsAppGreenBg = Color(0xFFE7F8EE)

@Composable
fun PlatformOwnerConsoleScreen(
    workspaces: List<TeacherWorkspace>,
    supportTickets: List<SupportTicket> = emptyList(),
    isBusy: Boolean = false,
    onCreateWorkspace: () -> Unit,
    onToggleStatus: (TeacherWorkspace) -> Unit,
    onInspectWorkspace: (TeacherWorkspace) -> Unit = {},
    onReplyTicket: (SupportTicket, SupportStatus, String) -> Unit = { _, _, _ -> },
    onCodeCopied: (String) -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    var ownerSubTab by rememberSaveable { mutableIntStateOf(0) }

    val activatedCount = remember(workspaces) { workspaces.count { it.activated } }
    val activeCount = remember(workspaces) {
        workspaces.count { it.statusEnum == WorkspaceStatus.ACTIVE }
    }
    val openTicketCount = remember(supportTickets) {
        supportTickets.count { it.statusEnum != SupportStatus.RESOLVED }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        SingleChoiceSegmentedButtonRow(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp)
        ) {
            SegmentedButton(
                selected = ownerSubTab == 0,
                onClick = { ownerSubTab = 0 },
                shape = SegmentedButtonDefaults.itemShape(index = 0, count = 2),
                icon = { Icon(Icons.Filled.School, contentDescription = null, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.testTag("owner_tab_workspaces")
            ) {
                Text("مساحات المدرسين (${workspaces.size})")
            }
            SegmentedButton(
                selected = ownerSubTab == 1,
                onClick = { ownerSubTab = 1 },
                shape = SegmentedButtonDefaults.itemShape(index = 1, count = 2),
                icon = { Icon(Icons.Filled.SupportAgent, contentDescription = null, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.testTag("owner_tab_support")
            ) {
                Text(
                    if (openTicketCount > 0) "الدعم الفني ($openTicketCount)" else "الدعم الفني"
                )
            }
        }

        if (ownerSubTab == 1) {
            OwnerSupportInboxList(
                tickets = supportTickets,
                isBusy = isBusy,
                onReply = onReplyTicket
            )
            return
        }

        LazyColumn(
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.fillMaxSize()
        ) {
        // Editorial Platform Owner Hero Card
        item {
            Card(
                shape = MaterialTheme.shapes.extraLarge,
                elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.linearGradient(
                                listOf(Color(0xFF0F172A), Color(0xFF0E3A3B), DeepTeal)
                            )
                        )
                        .padding(20.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = Color.White.copy(alpha = 0.16f)
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.AdminPanelSettings,
                                        contentDescription = null,
                                        tint = Color(0xFFFDE68A),
                                        modifier = Modifier
                                            .padding(8.dp)
                                            .size(22.dp)
                                    )
                                }
                                Spacer(modifier = Modifier.width(10.dp))
                                Column {
                                    Text(
                                        text = stringResource(R.string.nav_owner_console),
                                        style = MaterialTheme.typography.titleLarge,
                                        color = Color.White
                                    )
                                    Text(
                                        text = stringResource(R.string.owner_console_subtitle),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = Color(0xFFB8E2DE)
                                    )
                                }
                            }
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            OwnerMetricTile(
                                label = stringResource(R.string.owner_total_workspaces),
                                value = "${workspaces.size}",
                                modifier = Modifier.weight(1f)
                            )
                            OwnerMetricTile(
                                label = stringResource(R.string.owner_activated_workspaces),
                                value = "$activatedCount",
                                modifier = Modifier.weight(1f)
                            )
                            OwnerMetricTile(
                                label = stringResource(R.string.owner_active_workspaces),
                                value = "$activeCount",
                                modifier = Modifier.weight(1f)
                            )
                        }

                        // Zero-Knowledge Isolation & AES-256 Banner
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = Color.White.copy(alpha = 0.12f),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                verticalAlignment = Alignment.Top,
                                modifier = Modifier.padding(12.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.EnhancedEncryption,
                                    contentDescription = null,
                                    tint = Color(0xFFFDE68A),
                                    modifier = Modifier
                                        .padding(top = 2.dp)
                                        .size(18.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(
                                    text = stringResource(R.string.owner_isolation_banner),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = Color.White.copy(alpha = 0.92f)
                                )
                            }
                        }
                    }
                }
            }
        }

        if (workspaces.isEmpty()) {
            item {
                EmptyStateCard(
                    icon = Icons.Filled.School,
                    title = stringResource(R.string.owner_empty_title),
                    subtitle = stringResource(R.string.owner_empty_desc),
                    actionLabel = stringResource(R.string.owner_create_workspace),
                    onAction = onCreateWorkspace
                )
            }
        } else {
            items(workspaces, key = { it.id }) { workspace ->
                TeacherWorkspaceCard(
                    workspace = workspace,
                    onCopyCode = {
                        clipboard.setText(AnnotatedString(workspace.workspaceCode))
                        onCodeCopied(workspace.workspaceCode)
                    },
                    onShareWhatsApp = {
                        WhatsAppShareHelper.sendViaWhatsApp(
                            context = context,
                            phone = workspace.teacherPhone,
                            message = WhatsAppShareHelper.buildTeacherInviteMessage(workspace)
                        )
                    },
                    onInspectWorkspace = { onInspectWorkspace(workspace) },
                    onToggleStatus = { onToggleStatus(workspace) }
                )
            }
        }
    }
    }
}

@Composable
private fun OwnerMetricTile(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = Color.White.copy(alpha = 0.14f),
        modifier = modifier
    ) {
        Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)) {
            Text(
                text = value,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.Bold,
                color = Color.White
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = Color.White.copy(alpha = 0.85f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
private fun TeacherWorkspaceCard(
    workspace: TeacherWorkspace,
    onCopyCode: () -> Unit,
    onShareWhatsApp: () -> Unit,
    onInspectWorkspace: () -> Unit,
    onToggleStatus: () -> Unit
) {
    val isActive = workspace.statusEnum == WorkspaceStatus.ACTIVE
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("workspace_card_${workspace.workspaceCode}")
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.padding(14.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StudentAvatar(
                    name = workspace.teacherName,
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.primary
                )
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "أ. ${workspace.teacherName}",
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = buildString {
                            append(workspace.subject)
                            if (!workspace.teacherPhone.isNullOrBlank()) {
                                append(" • ")
                                append(workspace.teacherPhone)
                            }
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                StatusBadge(
                    text = if (isActive) {
                        stringResource(R.string.workspace_status_active)
                    } else {
                        stringResource(R.string.workspace_status_suspended)
                    },
                    backgroundColor = if (isActive) StatusSuccessBg else StatusDangerBg,
                    contentColor = if (isActive) StatusSuccessFg else StatusDangerFg
                )
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier
                        .clip(RoundedCornerShape(10.dp))
                        .clickable(onClick = onCopyCode)
                        .testTag("copy_workspace_code_${workspace.workspaceCode}")
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.ContentCopy,
                            contentDescription = stringResource(R.string.cd_copy_code),
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = workspace.workspaceCode,
                            style = MaterialTheme.typography.labelLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                }

                StatusBadge(
                    text = if (workspace.activated) {
                        stringResource(R.string.workspace_activated)
                    } else {
                        stringResource(R.string.workspace_pending)
                    },
                    backgroundColor = if (workspace.activated) StatusInfoBg else StatusWarningBg,
                    contentColor = if (workspace.activated) StatusInfoFg else StatusWarningFg
                )
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f))

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Button(
                    onClick = onShareWhatsApp,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WhatsAppGreen,
                        contentColor = Color.White
                    ),
                    shape = MaterialTheme.shapes.small,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    modifier = Modifier
                        .weight(1f)
                        .testTag("whatsapp_teacher_${workspace.workspaceCode}")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Share,
                        contentDescription = null,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = stringResource(R.string.btn_whatsapp_teacher),
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                OutlinedButton(
                    onClick = onToggleStatus,
                    shape = MaterialTheme.shapes.small,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                    modifier = Modifier.testTag("toggle_workspace_${workspace.workspaceCode}")
                ) {
                    Icon(
                        imageVector = if (isActive) Icons.Filled.Block else Icons.Filled.CheckCircle,
                        contentDescription = null,
                        tint = if (isActive) StatusDangerFg else StatusSuccessFg,
                        modifier = Modifier.size(16.dp)
                    )
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = if (isActive) {
                            stringResource(R.string.action_suspend_workspace)
                        } else {
                            stringResource(R.string.action_activate_workspace)
                        },
                        style = MaterialTheme.typography.labelMedium
                    )
                }
            }

            if (workspace.activated && !workspace.ownerUid.isNullOrBlank()) {
                FilledTonalButton(
                    onClick = onInspectWorkspace,
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("inspect_workspace_${workspace.workspaceCode}")
                ) {
                    Icon(
                        imageVector = Icons.Filled.ManageSearch,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp)
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "فتح مساحة المعلم للدعم والتحكم الكامل",
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            }
        }
    }
}

@Composable
fun CreateTeacherWorkspaceDialog(
    isBusy: Boolean,
    onCreate: (teacherName: String, subject: String, teacherPhone: String?) -> Unit,
    onDismiss: () -> Unit
) {
    var teacherName by remember { mutableStateOf("") }
    var subject by remember { mutableStateOf("") }
    var teacherPhone by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = stringResource(R.string.owner_dialog_title),
                style = MaterialTheme.typography.headlineSmall
            )
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                OutlinedTextField(
                    value = teacherName,
                    onValueChange = { teacherName = it; errorMsg = null },
                    label = { Text(stringResource(R.string.field_teacher_name)) },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("owner_teacher_name_input")
                )
                OutlinedTextField(
                    value = subject,
                    onValueChange = { subject = it; errorMsg = null },
                    label = { Text(stringResource(R.string.field_teacher_subject)) },
                    placeholder = { Text("مثال: الرياضيات / الفيزياء") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("owner_teacher_subject_input")
                )
                OutlinedTextField(
                    value = teacherPhone,
                    onValueChange = { teacherPhone = it },
                    label = { Text(stringResource(R.string.field_teacher_phone)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("owner_teacher_phone_input")
                )
                if (errorMsg != null) {
                    Text(
                        text = errorMsg!!,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy,
                onClick = {
                    when {
                        teacherName.trim().isEmpty() -> errorMsg = "يرجى إدخال اسم المعلم"
                        subject.trim().isEmpty() -> errorMsg = "يرجى إدخال المادة الدراسية"
                        else -> onCreate(
                            teacherName.trim(),
                            subject.trim(),
                            teacherPhone.trim().takeIf { it.isNotEmpty() }
                        )
                    }
                },
                modifier = Modifier.testTag("confirm_create_workspace_button")
            ) {
                Text(stringResource(R.string.action_save))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.action_cancel))
            }
        }
    )
}

@Composable
fun WorkspaceCreatedShareDialog(
    workspace: TeacherWorkspace,
    onCodeCopied: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current

    AlertDialog(
        onDismissRequest = onDismiss,
        icon = {
            Icon(
                imageVector = Icons.Filled.VerifiedUser,
                contentDescription = null,
                tint = StatusSuccessFg
            )
        },
        title = {
            Text(
                text = "تم إنشاء مساحة المعلم بنجاح",
                style = MaterialTheme.typography.headlineSmall
            )
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    text = "تم إنشاء مساحة معزولة ومشفرة للأستاذ ${workspace.teacherName} (${workspace.subject}). أرسل كود التفعيل للمعلم عبر واتساب ليبدأ فوراً:",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.6f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.padding(14.dp)
                    ) {
                        Text(
                            text = workspace.workspaceCode,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                        FilledTonalButton(
                            onClick = {
                                clipboard.setText(AnnotatedString(workspace.workspaceCode))
                                onCodeCopied(workspace.workspaceCode)
                            }
                        ) {
                            Icon(Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(stringResource(R.string.action_copy))
                        }
                    }
                }
                Button(
                    onClick = {
                        WhatsAppShareHelper.sendViaWhatsApp(
                            context = context,
                            phone = workspace.teacherPhone,
                            message = WhatsAppShareHelper.buildTeacherInviteMessage(workspace)
                        )
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = WhatsAppGreen,
                        contentColor = Color.White
                    ),
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(50.dp)
                        .testTag("dialog_whatsapp_teacher_button")
                ) {
                    Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text(stringResource(R.string.btn_whatsapp_teacher))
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

@Composable
fun GuardianPortalOverviewTab(
    linkedChildren: List<Student>,
    attendance: List<AttendanceRecord>,
    subscriptions: List<Subscription>,
    announcements: List<GroupAnnouncement> = emptyList(),
    exams: List<ExamResult> = emptyList(),
    schedules: List<ClassSchedule> = emptyList(),
    materials: List<StudyMaterial> = emptyList(),
    homeworkSubmissions: List<HomeworkSubmission> = emptyList(),
    isBusy: Boolean,
    onLinkGuardianCode: (String) -> Unit,
    onOpenInviteLink: () -> Unit
) {
    var showAddAnotherChild by remember { mutableStateOf(false) }
    val todayKey = remember { ArabicDateHelper.todayDateKey() }
    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        if (linkedChildren.isEmpty()) {
            item {
                LinkGuardianCodeCard(
                    isBusy = isBusy,
                    onLinkCode = onLinkGuardianCode,
                    onOpenInviteLink = onOpenInviteLink
                )
            }
        } else {
            items(linkedChildren, key = { it.id }) { child ->
                val todayRecord = attendance.firstOrNull {
                    it.studentId == child.id && it.dateKey == todayKey
                }
                val currentMonthSub = subscriptions.firstOrNull {
                    it.studentId == child.id && it.monthKey == currentMonthKey
                }
                GuardianChildMonitorCard(
                    child = child,
                    todayRecord = todayRecord,
                    currentMonthSub = currentMonthSub
                )
            }

            item {
                PortalMotivationPointsCard(
                    attendance = attendance,
                    exams = exams,
                    submissions = homeworkSubmissions
                )
            }

            if (announcements.isNotEmpty()) {
                item {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Campaign,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "رسائل وإعلانات المجموعات (${announcements.size})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                items(announcements.take(10), key = { "par_ann_${it.id}" }) { ann ->
                    AnnouncementCard(announcement = ann)
                }
            }

            item {
                PortalExamsSection(exams = exams)
            }

            item {
                PortalScheduleSection(schedules = schedules)
            }

            item {
                PortalMaterialsSection(
                    materials = materials,
                    submissions = homeworkSubmissions,
                    canSubmit = false
                )
            }

            item {
                if (showAddAnotherChild) {
                    LinkGuardianCodeCard(
                        isBusy = isBusy,
                        onLinkCode = { code ->
                            onLinkGuardianCode(code)
                            showAddAnotherChild = false
                        },
                        onOpenInviteLink = onOpenInviteLink
                    )
                } else {
                    OutlinedButton(
                        onClick = { showAddAnotherChild = true },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("guardian_link_another_child_button")
                    ) {
                        Icon(Icons.Filled.AddLink, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("ربط كود ولي أمر لطالب آخر")
                    }
                }
            }
        }
    }
}

@Composable
private fun LinkGuardianCodeCard(
    isBusy: Boolean,
    onLinkCode: (String) -> Unit,
    onOpenInviteLink: () -> Unit
) {
    var codeInput by remember { mutableStateOf("") }

    Card(
        shape = MaterialTheme.shapes.extraLarge,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.padding(20.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.primaryContainer
                ) {
                    Icon(
                        imageVector = Icons.Filled.FamilyRestroom,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier
                            .padding(10.dp)
                            .size(26.dp)
                    )
                }
                Spacer(modifier = Modifier.width(12.dp))
                Text(
                    text = stringResource(R.string.guardian_link_title),
                    style = MaterialTheme.typography.headlineSmall
                )
            }

            Text(
                text = stringResource(R.string.guardian_link_desc),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            OutlinedTextField(
                value = codeInput,
                onValueChange = { codeInput = it.uppercase() },
                label = { Text(stringResource(R.string.field_guardian_code)) },
                placeholder = { Text("PAR-9M4X2") },
                singleLine = true,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("guardian_join_code_input")
            )

            Button(
                enabled = !isBusy && codeInput.trim().length >= 4,
                onClick = { onLinkCode(codeInput.trim()) },
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
                    .testTag("link_guardian_code_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(
                        color = MaterialTheme.colorScheme.onPrimary,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(20.dp)
                    )
                } else {
                    Text(
                        text = stringResource(R.string.btn_link_account),
                        style = MaterialTheme.typography.titleSmall
                    )
                }
            }

            OutlinedButton(
                enabled = !isBusy,
                onClick = onOpenInviteLink,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier.fillMaxWidth().testTag("guardian_open_invite_link_button")
            ) {
                Text("معايا رابط دعوة من المعلم")
            }
        }
    }
}

@Composable
private fun GuardianChildMonitorCard(
    child: Student,
    todayRecord: AttendanceRecord?,
    currentMonthSub: Subscription?
) {
    Card(
        shape = MaterialTheme.shapes.extraLarge,
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Brush.linearGradient(listOf(DeepTeal, Color(0xFF00796B))))
                    .padding(18.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Filled.School,
                                contentDescription = null,
                                tint = Color(0xFFFDE68A),
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "أ. ${child.teacherName}",
                                style = MaterialTheme.typography.titleSmall,
                                color = Color(0xFFFDE68A)
                            )
                        }
                        SubscriptionStatusBadge(
                            status = currentMonthSub?.statusEnum ?: SubscriptionStatus.UNPAID
                        )
                    }

                    Text(
                        text = child.fullName,
                        style = MaterialTheme.typography.headlineMedium,
                        color = Color.White
                    )
                    Text(
                        text = "${child.gradeLevel} • ${child.groupName}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color.White.copy(alpha = 0.88f)
                    )

                    Surface(
                        shape = RoundedCornerShape(999.dp),
                        color = Color.White.copy(alpha = 0.14f)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Lock,
                                contentDescription = null,
                                tint = Color(0xFFB8E2DE),
                                modifier = Modifier.size(13.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = stringResource(R.string.guardian_readonly_badge),
                                style = MaterialTheme.typography.labelSmall,
                                color = Color(0xFFB8E2DE)
                            )
                        }
                    }
                }
            }

            Surface(
                color = MaterialTheme.colorScheme.surfaceContainerLowest,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.padding(16.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "حالة حضور اليوم (${ArabicDateHelper.formatDateArabic(ArabicDateHelper.todayDateKey())})",
                            style = MaterialTheme.typography.labelLarge
                        )
                        AttendanceStatusBadge(status = todayRecord?.statusEnum)
                    }

                    if (todayRecord != null && (!todayRecord.checkInTime.isNullOrBlank() || !todayRecord.checkOutTime.isNullOrBlank())) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            if (!todayRecord.checkInTime.isNullOrBlank()) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Filled.Schedule,
                                        contentDescription = null,
                                        tint = StatusSuccessFg,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = stringResource(R.string.label_check_in_time, todayRecord.checkInTime),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = StatusSuccessFg
                                    )
                                }
                            }
                            if (!todayRecord.checkOutTime.isNullOrBlank()) {
                                Text(
                                    text = stringResource(R.string.label_check_out_time, todayRecord.checkOutTime),
                                    style = MaterialTheme.typography.labelMedium,
                                    color = StatusInfoFg
                                )
                            }
                        }
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))

                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "اشتراك الشهر الحالي",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            text = if (currentMonthSub != null) {
                                "${ArabicDateHelper.formatCurrency(currentMonthSub.paidAmount, currentMonthSub.currency)} / ${ArabicDateHelper.formatCurrency(currentMonthSub.amount, currentMonthSub.currency)}"
                            } else {
                                "0 / ${ArabicDateHelper.formatCurrency(child.monthlyFee, child.currency)}"
                            },
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                }
            }
        }
    }
}
