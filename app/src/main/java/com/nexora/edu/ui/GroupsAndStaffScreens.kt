package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.VerifiedUser
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AssistantAccountRules
import com.nexora.edu.data.AssistantInvite
import com.nexora.edu.data.CreatedAssistant
import com.nexora.edu.data.NewAssistant
import com.nexora.edu.data.GroupAnnouncement
import com.nexora.edu.data.StaffAccess
import com.nexora.edu.data.StaffPermission
import com.nexora.edu.data.StaffPermissions
import com.nexora.edu.data.Student
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg
import com.nexora.edu.util.WhatsAppShareHelper

private val WhatsAppBtnGreen = Color(0xFF16A34A)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupAnnouncementsSheet(
    students: List<Student>,
    announcements: List<GroupAnnouncement>,
    canSend: Boolean,
    canDelete: Boolean,
    isBusy: Boolean,
    onSendAnnouncement: (groupName: String, gradeLevel: String?, title: String, body: String) -> Unit,
    onDeleteAnnouncement: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val groups = remember(students) {
        listOf("الكل") + students.map { it.groupName }.distinct().sorted()
    }
    var showComposer by remember { mutableStateOf(false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 32.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Campaign, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                    Spacer(modifier = Modifier.width(8.dp))
                    Column {
                        Text(
                            text = "رسائل وإعلانات المجموعات",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = "أرسل تنبيهات فورية لأي مجموعة (مثل جروب 1 أولى ثانوي)",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            // Summary of Groups
            if (groups.size > 1) {
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    items(groups.drop(1)) { grp ->
                        val count = students.count { it.groupName == grp }
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.6f)
                        ) {
                            Text(
                                text = "$grp ($count طالب)",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                            )
                        }
                    }
                }
            }

            if (canSend) {
                Button(
                    onClick = { showComposer = true },
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("open_send_group_message_button")
                ) {
                    Icon(Icons.Filled.Add, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("إرسال رسالة جديدة لمجموعة")
                }
            }

            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

            if (announcements.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Filled.Campaign,
                    title = "لا توجد رسائل مرسلة بعد",
                    subtitle = "اختر أي مجموعة وأرسل تنبيهات المواعيد أو الامتحانات لتصل مباشرة لحسابات الطلاب وأولياء الأمور."
                )
            } else {
                announcements.forEach { ann ->
                    AnnouncementCard(
                        announcement = ann,
                        canDelete = canDelete,
                        onDelete = { onDeleteAnnouncement(ann.id) }
                    )
                }
            }
        }
    }

    if (showComposer) {
        SendGroupAnnouncementDialog(
            availableGroups = groups,
            students = students,
            isBusy = isBusy,
            onSend = { grp, grade, title, body ->
                onSendAnnouncement(grp, grade, title, body)
                showComposer = false
            },
            onDismiss = { showComposer = false }
        )
    }
}

@Composable
private fun SendGroupAnnouncementDialog(
    availableGroups: List<String>,
    students: List<Student>,
    isBusy: Boolean,
    onSend: (groupName: String, gradeLevel: String?, title: String, body: String) -> Unit,
    onDismiss: () -> Unit
) {
    var selectedGroup by remember { mutableStateOf(availableGroups.getOrElse(1) { "الكل" }) }
    var customGroup by remember { mutableStateOf("") }
    var title by remember { mutableStateOf("") }
    var body by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("إرسال رسالة للمجموعة", style = MaterialTheme.typography.headlineSmall) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text(
                    text = "اختر المجموعة المستهدفة:",
                    style = MaterialTheme.typography.labelLarge
                )
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(availableGroups) { grp ->
                        FilterChip(
                            selected = selectedGroup == grp,
                            onClick = { selectedGroup = grp; customGroup = "" },
                            label = { Text(grp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                            )
                        )
                    }
                }
                if (availableGroups.size <= 1) {
                    OutlinedTextField(
                        value = customGroup,
                        onValueChange = { customGroup = it },
                        label = { Text("اسم المجموعة (مثال: جروب 1 أولى ثانوي)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it; errorMsg = null },
                    label = { Text("عنوان التنبيه / الرسالة") },
                    placeholder = { Text("مثال: تذكير بموعد مراجعة الغد") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("group_message_title_input")
                )
                OutlinedTextField(
                    value = body,
                    onValueChange = { body = it; errorMsg = null },
                    label = { Text("نص الرسالة") },
                    minLines = 3,
                    maxLines = 5,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("group_message_body_input")
                )
                if (errorMsg != null) {
                    Text(errorMsg!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy,
                onClick = {
                    val finalGroup = customGroup.trim().ifEmpty { selectedGroup }
                    val grade = students.firstOrNull { it.groupName == finalGroup }?.gradeLevel
                    when {
                        title.trim().isEmpty() -> errorMsg = "يرجى كتابة عنوان الرسالة"
                        body.trim().isEmpty() -> errorMsg = "يرجى كتابة نص الرسالة"
                        else -> onSend(finalGroup, grade, title.trim(), body.trim())
                    }
                },
                modifier = Modifier.testTag("confirm_send_group_message_button")
            ) {
                Text("إرسال")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
fun AnnouncementCard(
    announcement: GroupAnnouncement,
    canDelete: Boolean = false,
    onDelete: (() -> Unit)? = null
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.padding(14.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                StatusBadge(
                    text = announcement.groupName,
                    backgroundColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.primary
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        text = ArabicDateHelper.formatTimestampShort(announcement.createdAt),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (canDelete && onDelete != null) {
                        IconButton(onClick = onDelete, modifier = Modifier.size(32.dp)) {
                            Icon(
                                Icons.Filled.Delete,
                                contentDescription = "حذف الرسالة",
                                tint = MaterialTheme.colorScheme.error,
                                modifier = Modifier.size(18.dp)
                            )
                        }
                    }
                }
            }
            Text(
                text = announcement.title,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = announcement.body,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Text(
                text = "المرسل: ${announcement.senderName}",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.primary
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeacherAssistantsSheet(
    staffList: List<StaffAccess>,
    invites: List<AssistantInvite>,
    isBusy: Boolean,
    createdAssistant: CreatedAssistant?,
    onCreateAssistant: (NewAssistant, onError: (String) -> Unit) -> Unit,
    onCreatedSeen: () -> Unit,
    onSetActive: (StaffAccess, Boolean) -> Unit,
    onSetPermission: (StaffAccess, StaffPermission, Boolean) -> Unit,
    onDeleteInvite: (AssistantInvite) -> Unit,
    onDetailsCopied: () -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var showAddDialog by remember { mutableStateOf(false) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 32.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.ManageAccounts, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text(
                        text = "المساعدون وصلاحيات الفريق",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "أنشئ حسابات مساعدين بصلاحيات محددة (تطبيق + ويب)",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            Button(
                onClick = { showAddDialog = true },
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("add_assistant_button")
            ) {
                Icon(Icons.Filled.PersonAdd, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("إنشاء حساب مساعد جديد")
            }

            if (staffList.isNotEmpty()) {
                Text(
                    text = "المساعدون المفعّلون (${staffList.size})",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
                staffList.forEach { staff ->
                    StaffPermissionCard(staff = staff, enabled = !isBusy, onSetActive = onSetActive, onSetPermission = onSetPermission)
                }
            }

            val pendingInvites = invites.filter { !it.claimed }
            if (pendingInvites.isNotEmpty()) {
                Text(
                    text = "دعوات قديمة لم تكتمل (${pendingInvites.size})",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
                pendingInvites.forEach { inv ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.padding(14.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(inv.assistantName, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                                    Text(
                                        text = "احذفها وأنشئ حساباً جديداً للمساعد.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                IconButton(onClick = { onDeleteInvite(inv) }) {
                                    Icon(Icons.Filled.Delete, contentDescription = "حذف", tint = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
            }

            if (staffList.isEmpty() && pendingInvites.isEmpty()) {
                EmptyStateCard(
                    icon = Icons.Filled.ManageAccounts,
                    title = "لا يوجد مساعدون مسجلون",
                    subtitle = "يمكنك إضافة مساعدين لمسح أكواد QR للطلاب أو إدارة البيانات والاشتراكات بصلاحيات تحددها بنفسك."
                )
            }
        }
    }

    if (createdAssistant != null) {
        LaunchedEffect(createdAssistant) { showAddDialog = false }
        CreatedAssistantDialog(createdAssistant, onDetailsCopied, onCreatedSeen)
    } else if (showAddDialog) {
        CreateAssistantDialog(isBusy = isBusy, onCreate = onCreateAssistant, onDismiss = { showAddDialog = false })
    }
}

/** The password is shown this once: it is not stored anywhere. */
@Composable
private fun CreatedAssistantDialog(created: CreatedAssistant, onCopied: () -> Unit, onClose: () -> Unit) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val message = remember(created) { WhatsAppShareHelper.buildAssistantAccountMessage(created) }
    AlertDialog(
        onDismissRequest = {},
        title = { Text("تم إنشاء حساب المساعد", style = MaterialTheme.typography.headlineSmall) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text(created.account.name, fontWeight = FontWeight.Bold)
                Text("البريد: ${created.account.email}")
                Text(
                    "كلمة المرور المؤقتة: ${created.account.password}",
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.testTag("created_assistant_password")
                )
                Text(
                    "ابعت البيانات للمساعد دلوقتي، كلمة المرور مش هتظهر تاني. أول ما يدخل هيُطلب منه كلمة مرور جديدة.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Button(
                    onClick = { WhatsAppShareHelper.sendViaWhatsApp(context = context, phone = created.account.phone, message = message) },
                    colors = ButtonDefaults.buttonColors(containerColor = WhatsAppBtnGreen, contentColor = Color.White),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("إرسال عبر واتساب")
                }
                FilledTonalButton(
                    onClick = {
                        clipboard.setText(AnnotatedString(message))
                        onCopied()
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("نسخ البيانات")
                }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text("تم") } }
    )
}

@Composable
private fun StaffPermissionCard(
    staff: StaffAccess,
    enabled: Boolean,
    onSetActive: (StaffAccess, Boolean) -> Unit,
    onSetPermission: (StaffAccess, StaffPermission, Boolean) -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(6.dp),
            modifier = Modifier.padding(14.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(staff.assistantName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(
                        text = staff.assistantEmail ?: staff.assistantCode,
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                Switch(
                    checked = staff.active,
                    enabled = enabled,
                    onCheckedChange = { onSetActive(staff, it) }
                )
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            StaffPermission.entries.forEach { permission ->
                PermissionSwitchRow(permission.label, StaffPermissions.isOn(staff, permission), enabled, "staff_${permission.field}") {
                    onSetPermission(staff, permission, it)
                }
            }
        }
    }
}

@Composable
private fun PermissionSwitchRow(label: String, checked: Boolean, enabled: Boolean, testTag: String, onChange: (Boolean) -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(label, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
        Switch(checked = checked, enabled = enabled, onCheckedChange = onChange, modifier = Modifier.testTag(testTag))
    }
}

@Composable
private fun CreateAssistantDialog(
    isBusy: Boolean,
    onCreate: (NewAssistant, onError: (String) -> Unit) -> Unit,
    onDismiss: () -> Unit
) {
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var permissions by remember { mutableStateOf(setOf(StaffPermission.SCAN_QR, StaffPermission.STUDENTS)) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = { if (!isBusy) onDismiss() },
        title = { Text("إنشاء حساب مساعد", style = MaterialTheme.typography.headlineSmall) },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it; errorMsg = null },
                    label = { Text("اسم المساعد") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("assistant_name_input")
                )
                OutlinedTextField(
                    value = email,
                    onValueChange = { email = it; errorMsg = null },
                    label = { Text("البريد الإلكتروني للمساعد") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("assistant_email_input")
                )
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it; errorMsg = null },
                    label = { Text("كلمة المرور المؤقتة") },
                    supportingText = { Text("هيُطلب من المساعد يغيّرها أول ما يدخل") },
                    trailingIcon = {
                        TextButton(onClick = { password = AssistantAccountRules.temporaryPassword(); errorMsg = null }) { Text("توليد") }
                    },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("assistant_password_input")
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text("رقم واتساب المساعد (اختياري)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Text("حدد صلاحيات المساعد:", style = MaterialTheme.typography.labelLarge)
                StaffPermission.entries.forEach { permission ->
                    PermCheckboxRow(permission.label, permission in permissions) { on ->
                        permissions = if (on) permissions + permission else permissions - permission
                    }
                }
                if (errorMsg != null) {
                    Text(errorMsg!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy,
                onClick = {
                    val input = NewAssistant(name, email, password, phone, permissions)
                    errorMsg = AssistantAccountRules.problem(input)
                    if (errorMsg == null) onCreate(input) { errorMsg = it }
                },
                modifier = Modifier.testTag("confirm_create_assistant_button")
            ) {
                Text(if (isBusy) "جارٍ إنشاء الحساب..." else "إنشاء الحساب")
            }
        },
        dismissButton = {
            TextButton(enabled = !isBusy, onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
private fun PermCheckboxRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onCheckedChange(!checked) }
    ) {
        Checkbox(checked = checked, onCheckedChange = onCheckedChange)
        Text(label, style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
fun AssistantActivationScreen(
    staffAccess: StaffAccess?,
    isBusy: Boolean
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(14.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp)
    ) {
        if (staffAccess != null && !staffAccess.active) {
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = StatusDangerBg,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "تم إيقاف صلاحياتك مؤقتاً من قبل الأستاذ ${staffAccess.teacherName}. يمكنك التواصل معه أو فتح تذكرة دعم فني.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = StatusDangerFg,
                    modifier = Modifier.padding(14.dp)
                )
            }
        } else {
            Text(
                text = "حساب المساعد غير مفعّل. يرجى التواصل مع المعلم لتفعيل صلاحيتك.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}
