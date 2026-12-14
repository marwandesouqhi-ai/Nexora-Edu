package com.example.ui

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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.EnhancedEncryption
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.ArabicDateHelper
import com.example.data.AttendanceRecord
import com.example.data.AttendanceStatus
import com.example.data.Student
import com.example.data.Subscription
import com.example.data.SubscriptionStatus
import com.example.data.UserProfile
import com.example.ui.theme.DeepTeal
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerFg
import com.example.ui.theme.StatusInfoBg
import com.example.ui.theme.StatusInfoFg
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusSuccessFg
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningFg
import com.example.util.WhatsAppShareHelper

private val WhatsAppActionGreen = Color(0xFF16A34A)

@Composable
fun TeacherDashboardTab(
    profile: UserProfile,
    students: List<Student>,
    subscriptions: List<Subscription>,
    attendance: List<AttendanceRecord>,
    workspaceHeaderName: String = profile.displayName,
    canScanQr: Boolean = true,
    canManageStudents: Boolean = true,
    canManageSubscriptions: Boolean = true,
    canSendGroupMessages: Boolean = true,
    canManageAssistants: Boolean = true,
    onQuickAddStudent: () -> Unit,
    onGoToAttendance: () -> Unit,
    onGoToSubscriptions: () -> Unit,
    onOpenQrScanner: () -> Unit = {},
    onOpenGroups: () -> Unit = {},
    onOpenAssistants: () -> Unit = {},
    onCheckOutNow: (Student, AttendanceRecord) -> Unit,
    onSelectStudent: (Student) -> Unit
) {
    val todayKey = remember { ArabicDateHelper.todayDateKey() }
    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }
    val todayRecords = remember(attendance, todayKey) {
        attendance.filter { it.dateKey == todayKey }
    }
    val presentTodayCount = remember(todayRecords) {
        todayRecords.count {
            it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE
        }
    }
    val awaitingCheckout = remember(todayRecords, students) {
        val studentMap = students.associateBy { it.id }
        todayRecords
            .filter {
                (it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE) &&
                    it.checkOutTime.isNullOrBlank()
            }
            .mapNotNull { rec -> studentMap[rec.studentId]?.let { it to rec } }
    }
    val monthSubsMap = remember(subscriptions, currentMonthKey) {
        subscriptions.filter { it.monthKey == currentMonthKey }.associateBy { it.studentId }
    }
    val monthCollected = remember(monthSubsMap) {
        monthSubsMap.values.sumOf { it.paidAmount }
    }
    val unpaidStudents = remember(students, monthSubsMap) {
        students.filter { stu ->
            val sub = monthSubsMap[stu.id]
            sub == null || sub.statusEnum != SubscriptionStatus.PAID
        }
    }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        // Editorial Hero Summary Card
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
                                listOf(DeepTeal, Color(0xFF17595B))
                            )
                        )
                        .padding(20.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        Column {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = ArabicDateHelper.formatDateArabic(todayKey),
                                    style = MaterialTheme.typography.labelMedium,
                                    color = Color(0xFFB8E2DE)
                                )
                                Surface(
                                    shape = RoundedCornerShape(999.dp),
                                    color = Color.White.copy(alpha = 0.14f)
                                ) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                    ) {
                                        Icon(
                                            imageVector = Icons.Filled.EnhancedEncryption,
                                            contentDescription = null,
                                            tint = Color(0xFFFDE68A),
                                            modifier = Modifier.size(13.dp)
                                        )
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text(
                                            text = if (!profile.workspaceCode.isNullOrBlank()) {
                                                "${profile.workspaceCode} • AES-256"
                                            } else {
                                                stringResource(R.string.badge_aes_encrypted)
                                            },
                                            style = MaterialTheme.typography.labelSmall,
                                            color = Color.White
                                        )
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = stringResource(R.string.dashboard_greeting, workspaceHeaderName),
                                style = MaterialTheme.typography.headlineMedium,
                                color = Color.White
                            )
                            if (!profile.subject.isNullOrBlank()) {
                                Text(
                                    text = profile.subject,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = Color(0xFFFDE68A)
                                )
                            }
                        }

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            HeroMetricTile(
                                label = stringResource(R.string.dashboard_total_students),
                                value = "${students.size}",
                                modifier = Modifier.weight(1f)
                            )
                            HeroMetricTile(
                                label = stringResource(R.string.dashboard_today_attendance),
                                value = "$presentTodayCount/${students.size}",
                                modifier = Modifier.weight(1f)
                            )
                            HeroMetricTile(
                                label = stringResource(R.string.dashboard_month_revenue),
                                value = ArabicDateHelper.formatCurrency(monthCollected),
                                modifier = Modifier.weight(1.25f)
                            )
                        }
                    }
                }
            }
        }

        // Quick Actions Grid (2 clean rows respecting RBAC)
        item {
            Text(
                text = stringResource(R.string.dashboard_quick_actions),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onBackground
            )
            Spacer(modifier = Modifier.height(10.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                if (canScanQr) {
                    QuickActionCard(
                        icon = Icons.Filled.QrCodeScanner,
                        label = "مسح QR للحضور",
                        tint = MaterialTheme.colorScheme.primary,
                        onClick = onOpenQrScanner,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_qr_scanner_card")
                    )
                }
                if (canManageStudents) {
                    QuickActionCard(
                        icon = Icons.Filled.PersonAdd,
                        label = stringResource(R.string.action_add_student),
                        tint = StatusSuccessFg,
                        onClick = onQuickAddStudent,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_add_student_card")
                    )
                }
                if (canManageSubscriptions) {
                    QuickActionCard(
                        icon = Icons.Filled.Payments,
                        label = stringResource(R.string.action_record_payment),
                        tint = MaterialTheme.colorScheme.secondary,
                        onClick = onGoToSubscriptions,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_subscriptions_card")
                    )
                }
            }
            Spacer(modifier = Modifier.height(10.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                QuickActionCard(
                    icon = Icons.Filled.HowToReg,
                    label = stringResource(R.string.action_take_attendance),
                    tint = StatusSuccessFg,
                    onClick = onGoToAttendance,
                    modifier = Modifier
                        .weight(1f)
                        .testTag("quick_attendance_card")
                )
                if (canSendGroupMessages) {
                    QuickActionCard(
                        icon = Icons.Filled.Campaign,
                        label = "رسائل المجموعات",
                        tint = StatusInfoFg,
                        onClick = onOpenGroups,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_group_messages_card")
                    )
                }
                if (canManageAssistants) {
                    QuickActionCard(
                        icon = Icons.Filled.ManageAccounts,
                        label = "المساعدون",
                        tint = MaterialTheme.colorScheme.primary,
                        onClick = onOpenAssistants,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_assistants_card")
                    )
                }
            }
        }

        if (students.isEmpty()) {
            item {
                EmptyStateCard(
                    icon = Icons.Filled.Groups,
                    title = stringResource(R.string.empty_students_title),
                    subtitle = stringResource(R.string.empty_dashboard_hint),
                    actionLabel = if (canManageStudents) stringResource(R.string.action_add_student) else null,
                    onAction = if (canManageStudents) onQuickAddStudent else null
                )
            }
        }

        // Currently Checked-in Students Awaiting Departure
        if (awaitingCheckout.isNotEmpty()) {
            item {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = stringResource(R.string.dashboard_pending_checkout),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    StatusBadge(
                        text = "${awaitingCheckout.size}",
                        backgroundColor = StatusSuccessBg,
                        contentColor = StatusSuccessFg
                    )
                }
            }
            items(awaitingCheckout.take(5), key = { it.second.id }) { (student, record) ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(14.dp)
                    ) {
                        StudentAvatar(name = student.fullName)
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = student.fullName,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${student.groupName} • ${stringResource(R.string.label_check_in_time, record.checkInTime ?: "-")}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        FilledTonalButton(
                            onClick = { onCheckOutNow(student, record) },
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp),
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.testTag("dashboard_checkout_${student.id}")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.Logout,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = stringResource(R.string.btn_check_out),
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                    }
                }
            }
        }

        // Unpaid / Partial Subscriptions Alert
        if (unpaidStudents.isNotEmpty()) {
            item {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = stringResource(R.string.dashboard_overdue_subscriptions),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    TextButton(onClick = onGoToSubscriptions) {
                        Text(stringResource(R.string.nav_subscriptions))
                    }
                }
            }
            items(unpaidStudents.take(4), key = { "unpaid_${it.id}" }) { student ->
                val sub = monthSubsMap[student.id]
                val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(MaterialTheme.shapes.medium)
                        .clickable { onSelectStudent(student) }
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(14.dp)
                    ) {
                        StudentAvatar(
                            name = student.fullName,
                            containerColor = StatusWarningBg,
                            contentColor = StatusWarningFg
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = student.fullName,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "${student.groupName} • ${ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        SubscriptionStatusBadge(status = status)
                    }
                }
            }
        }
    }
}

@Composable
private fun HeroMetricTile(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = Color.White.copy(alpha = 0.13f),
        modifier = modifier
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp)
        ) {
            Text(
                text = value,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(modifier = Modifier.height(2.dp))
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
private fun QuickActionCard(
    icon: ImageVector,
    label: String,
    tint: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier
            .clip(MaterialTheme.shapes.medium)
            .clickable(onClick = onClick)
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 14.dp, horizontal = 8.dp)
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(tint.copy(alpha = 0.12f))
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = tint,
                    modifier = Modifier.size(22.dp)
                )
            }
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
        }
    }
}

@Composable
fun TeacherStudentsTab(
    students: List<Student>,
    onAddStudent: () -> Unit,
    onSelectStudent: (Student) -> Unit,
    onCodeCopied: (String) -> Unit
) {
    val clipboard = LocalClipboardManager.current
    var searchQuery by remember { mutableStateOf("") }
    var selectedGroup by remember { mutableStateOf<String?>(null) }

    val groups = remember(students) {
        students.map { it.groupName }.distinct().sorted()
    }
    val filteredStudents = remember(students, searchQuery, selectedGroup) {
        students.filter { stu ->
            val matchGroup = selectedGroup == null || stu.groupName == selectedGroup
            val q = searchQuery.trim()
            val matchQuery = q.isEmpty() ||
                stu.fullName.contains(q, ignoreCase = true) ||
                stu.groupName.contains(q, ignoreCase = true) ||
                stu.gradeLevel.contains(q, ignoreCase = true) ||
                stu.joinCode.contains(q, ignoreCase = true) ||
                (stu.guardianCode?.contains(q, ignoreCase = true) == true)
            matchGroup && matchQuery
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            placeholder = { Text(stringResource(R.string.search_students_hint)) },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = MaterialTheme.shapes.medium,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp)
                .testTag("students_search_input")
        )

        GroupFilterRow(
            groups = groups,
            selectedGroup = selectedGroup,
            onSelectGroup = { selectedGroup = it }
        )

        Spacer(modifier = Modifier.height(8.dp))

        if (filteredStudents.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp, vertical = 20.dp)
            ) {
                EmptyStateCard(
                    icon = Icons.Filled.Groups,
                    title = stringResource(R.string.empty_students_title),
                    subtitle = stringResource(R.string.empty_students_desc),
                    actionLabel = stringResource(R.string.action_add_student),
                    onAction = onAddStudent
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(filteredStudents, key = { it.id }) { student ->
                    StudentListCard(
                        student = student,
                        onClick = { onSelectStudent(student) },
                        onCopyCode = {
                            clipboard.setText(AnnotatedString(student.joinCode))
                            onCodeCopied(student.joinCode)
                        }
                    )
                }
            }
        }
    }
}

@Composable
private fun StudentListCard(
    student: Student,
    onClick: () -> Unit,
    onCopyCode: () -> Unit
) {
    val context = LocalContext.current
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.large)
            .clickable(onClick = onClick)
            .testTag("student_card_${student.id}")
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StudentAvatar(name = student.fullName)
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = student.fullName,
                            style = MaterialTheme.typography.titleMedium,
                            color = MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f, fill = false)
                        )
                        if (student.encrypted) {
                            Spacer(modifier = Modifier.width(6.dp))
                            Icon(
                                imageVector = Icons.Filled.EnhancedEncryption,
                                contentDescription = stringResource(R.string.badge_aes_encrypted),
                                tint = StatusSuccessFg,
                                modifier = Modifier.size(15.dp)
                            )
                        }
                    }
                    Text(
                        text = "${student.gradeLevel} • ${student.groupName}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Text(
                    text = ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.primary
                )
            }

            Spacer(modifier = Modifier.height(10.dp))
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f))
            Spacer(modifier = Modifier.height(8.dp))

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .clickable(onClick = onCopyCode)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.ContentCopy,
                                contentDescription = stringResource(R.string.cd_copy_code),
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(14.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = student.joinCode,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                    }

                    if (!student.guardianCode.isNullOrBlank()) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = StatusInfoBg
                        ) {
                            Text(
                                text = student.guardianCode,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                color = StatusInfoFg,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp)
                            )
                        }
                    }
                }

                StatusBadge(
                    text = when {
                        student.linked && student.guardianLinked -> "مرتبطان"
                        student.linked -> stringResource(R.string.student_linked_badge)
                        student.guardianLinked -> stringResource(R.string.guardian_linked_badge)
                        else -> stringResource(R.string.student_unlinked_badge)
                    },
                    backgroundColor = if (student.linked || student.guardianLinked) StatusSuccessBg else MaterialTheme.colorScheme.surfaceContainer,
                    contentColor = if (student.linked || student.guardianLinked) StatusSuccessFg else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Spacer(modifier = Modifier.height(8.dp))

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                FilledTonalButton(
                    onClick = {
                        WhatsAppShareHelper.sendViaWhatsApp(
                            context = context,
                            phone = student.phone,
                            message = WhatsAppShareHelper.buildStudentInviteMessage(student)
                        )
                    },
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = StatusSuccessBg,
                        contentColor = WhatsAppActionGreen
                    ),
                    shape = MaterialTheme.shapes.small,
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                    modifier = Modifier
                        .weight(1f)
                        .testTag("whatsapp_student_${student.id}")
                ) {
                    Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(15.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = stringResource(R.string.btn_whatsapp_student),
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }

                if (!student.guardianCode.isNullOrBlank()) {
                    FilledTonalButton(
                        onClick = {
                            WhatsAppShareHelper.sendViaWhatsApp(
                                context = context,
                                phone = student.guardianPhone,
                                message = WhatsAppShareHelper.buildGuardianInviteMessage(student)
                            )
                        },
                        colors = ButtonDefaults.filledTonalButtonColors(
                            containerColor = StatusInfoBg,
                            contentColor = StatusInfoFg
                        ),
                        shape = MaterialTheme.shapes.small,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("whatsapp_guardian_${student.id}")
                    ) {
                        Icon(Icons.Filled.FamilyRestroom, contentDescription = null, modifier = Modifier.size(15.dp))
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = stringResource(R.string.btn_whatsapp_guardian),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StudentDetailSheet(
    student: Student,
    subscriptions: List<Subscription>,
    attendance: List<AttendanceRecord>,
    canEdit: Boolean = true,
    canDelete: Boolean = true,
    onCopyCode: (String) -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showFullQr by remember { mutableStateOf(false) }

    val studentSubs = remember(subscriptions, student.id) {
        subscriptions.filter { it.studentId == student.id }.sortedByDescending { it.monthKey }
    }
    val studentAttendance = remember(attendance, student.id) {
        attendance.filter { it.studentId == student.id }.sortedByDescending { it.dateKey }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 20.dp, end = 20.dp, bottom = 32.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StudentAvatar(name = student.fullName, modifier = Modifier.size(54.dp))
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = student.fullName,
                        style = MaterialTheme.typography.headlineSmall
                    )
                    Text(
                        text = "${student.gradeLevel} • ${student.groupName}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (student.encrypted) {
                        Spacer(modifier = Modifier.height(4.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Filled.EnhancedEncryption,
                                contentDescription = null,
                                tint = StatusSuccessFg,
                                modifier = Modifier.size(14.dp)
                            )
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = "بيانات الاتصال والملاحظات مشفرة بـ AES-256-GCM",
                                style = MaterialTheme.typography.labelSmall,
                                color = StatusSuccessFg
                            )
                        }
                    }
                }
                if (canEdit) {
                    IconButton(onClick = onEdit, modifier = Modifier.testTag("edit_student_button")) {
                        Icon(Icons.Filled.Edit, contentDescription = stringResource(R.string.action_edit))
                    }
                }
                if (canDelete) {
                    IconButton(
                        onClick = { showDeleteConfirm = true },
                        modifier = Modifier.testTag("delete_student_button")
                    ) {
                        Icon(
                            Icons.Filled.Delete,
                            contentDescription = stringResource(R.string.action_delete),
                            tint = MaterialTheme.colorScheme.error
                        )
                    }
                }
            }

            // Student Smart QR Badge Card
            StudentQrBadgeCard(
                student = student,
                onExpand = { showFullQr = true }
            )

            // Student Access Code + WhatsApp Share Banner
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.padding(14.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Filled.Link,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Column {
                                Text(
                                    text = stringResource(R.string.student_code_label),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onPrimaryContainer
                                )
                                Text(
                                    text = student.joinCode,
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                        }
                        StatusBadge(
                            text = if (student.linked) {
                                stringResource(R.string.student_linked_badge)
                            } else {
                                stringResource(R.string.student_unlinked_badge)
                            },
                            backgroundColor = if (student.linked) StatusSuccessBg else Color.White.copy(alpha = 0.7f),
                            contentColor = if (student.linked) StatusSuccessFg else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                WhatsAppShareHelper.sendViaWhatsApp(
                                    context = context,
                                    phone = student.phone,
                                    message = WhatsAppShareHelper.buildStudentInviteMessage(student)
                                )
                            },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = WhatsAppActionGreen,
                                contentColor = Color.White
                            ),
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("sheet_whatsapp_student_button")
                        ) {
                            Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(stringResource(R.string.btn_whatsapp_student))
                        }
                        FilledTonalButton(
                            onClick = {
                                clipboard.setText(AnnotatedString(student.joinCode))
                                onCopyCode(student.joinCode)
                            },
                            shape = MaterialTheme.shapes.small
                        ) {
                            Icon(Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(stringResource(R.string.action_copy))
                        }
                    }
                }
            }

            // Guardian Access Code + WhatsApp Share Banner
            if (!student.guardianCode.isNullOrBlank()) {
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = StatusInfoBg.copy(alpha = 0.7f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.padding(14.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(
                                    imageVector = Icons.Filled.FamilyRestroom,
                                    contentDescription = null,
                                    tint = StatusInfoFg
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Column {
                                    Text(
                                        text = stringResource(R.string.guardian_code_label),
                                        style = MaterialTheme.typography.labelSmall,
                                        color = StatusInfoFg
                                    )
                                    Text(
                                        text = student.guardianCode,
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.Bold,
                                        color = StatusInfoFg
                                    )
                                }
                            }
                            StatusBadge(
                                text = if (student.guardianLinked) {
                                    stringResource(R.string.guardian_linked_badge)
                                } else {
                                    stringResource(R.string.guardian_unlinked_badge)
                                },
                                backgroundColor = if (student.guardianLinked) StatusSuccessBg else Color.White.copy(alpha = 0.75f),
                                contentColor = if (student.guardianLinked) StatusSuccessFg else MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    WhatsAppShareHelper.sendViaWhatsApp(
                                        context = context,
                                        phone = student.guardianPhone,
                                        message = WhatsAppShareHelper.buildGuardianInviteMessage(student)
                                    )
                                },
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = WhatsAppActionGreen,
                                    contentColor = Color.White
                                ),
                                shape = MaterialTheme.shapes.small,
                                modifier = Modifier
                                    .weight(1f)
                                    .testTag("sheet_whatsapp_guardian_button")
                            ) {
                                Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(stringResource(R.string.btn_whatsapp_guardian))
                            }
                            FilledTonalButton(
                                onClick = {
                                    clipboard.setText(AnnotatedString(student.guardianCode))
                                    onCopyCode(student.guardianCode)
                                },
                                shape = MaterialTheme.shapes.small
                            ) {
                                Icon(Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(stringResource(R.string.action_copy))
                            }
                        }
                    }
                }
            }

            // Contact & Fee details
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
                    DetailInfoRow(
                        label = stringResource(R.string.field_monthly_fee),
                        value = ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)
                    )
                    if (!student.phone.isNullOrBlank()) {
                        DetailInfoRow(label = "هاتف الطالب", value = student.phone)
                    }
                    if (!student.guardianPhone.isNullOrBlank()) {
                        DetailInfoRow(label = "هاتف ولي الأمر", value = student.guardianPhone)
                    }
                    if (!student.notes.isNullOrBlank()) {
                        DetailInfoRow(label = "ملاحظات", value = student.notes)
                    }
                }
            }

            // Recent Attendance
            Text(
                text = "آخر سجلات الحضور والانصراف (${studentAttendance.size})",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold
            )
            if (studentAttendance.isEmpty()) {
                Text(
                    text = "لا توجد سجلات حضور لهذا الطالب بعد.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                studentAttendance.take(5).forEach { rec ->
                    Surface(
                        shape = MaterialTheme.shapes.small,
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        ) {
                            Column {
                                Text(
                                    text = ArabicDateHelper.formatDateArabic(rec.dateKey),
                                    style = MaterialTheme.typography.labelLarge
                                )
                                val times = buildString {
                                    if (!rec.checkInTime.isNullOrBlank()) append("حضور: ${rec.checkInTime}")
                                    if (!rec.checkOutTime.isNullOrBlank()) {
                                        if (isNotEmpty()) append(" • ")
                                        append("انصراف: ${rec.checkOutTime}")
                                    }
                                }
                                if (times.isNotEmpty()) {
                                    Text(
                                        text = times,
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            AttendanceStatusBadge(status = rec.statusEnum)
                        }
                    }
                }
            }

            // Recent Subscriptions
            Text(
                text = "سجل الاشتراكات (${studentSubs.size})",
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold
            )
            if (studentSubs.isEmpty()) {
                Text(
                    text = "لم يتم تسجيل اشتراكات لهذا الطالب بعد.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                studentSubs.take(4).forEach { sub ->
                    Surface(
                        shape = MaterialTheme.shapes.small,
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp)
                        ) {
                            Column {
                                Text(text = sub.monthLabel, style = MaterialTheme.typography.labelLarge)
                                Text(
                                    text = "المدفوع: ${ArabicDateHelper.formatCurrency(sub.paidAmount, sub.currency)} من ${ArabicDateHelper.formatCurrency(sub.amount, sub.currency)}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            SubscriptionStatusBadge(status = sub.statusEnum)
                        }
                    }
                }
            }
        }
    }

    if (showFullQr) {
        StudentQrFullscreenDialog(
            student = student,
            onDismiss = { showFullQr = false }
        )
    }

    if (showDeleteConfirm) {
        AlertDialog(
            onDismissRequest = { showDeleteConfirm = false },
            title = { Text(stringResource(R.string.confirm_delete_student_title)) },
            text = { Text(stringResource(R.string.confirm_delete_student_msg, student.fullName)) },
            confirmButton = {
                Button(
                    onClick = {
                        showDeleteConfirm = false
                        onDelete()
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error,
                        contentColor = MaterialTheme.colorScheme.onError
                    )
                ) {
                    Text(stringResource(R.string.action_delete))
                }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteConfirm = false }) {
                    Text(stringResource(R.string.action_cancel))
                }
            }
        )
    }
}

@Composable
private fun DetailInfoRow(label: String, value: String) {
    Row(
        horizontalArrangement = Arrangement.SpaceBetween,
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            fontWeight = FontWeight.Bold,
            color = MaterialTheme.colorScheme.onSurface
        )
    }
}

@Composable
fun StudentFormDialog(
    initialStudent: Student?,
    isBusy: Boolean,
    onSave: (
        fullName: String,
        gradeLevel: String,
        groupName: String,
        phone: String?,
        guardianPhone: String?,
        monthlyFee: Double,
        notes: String?
    ) -> Unit,
    onDismiss: () -> Unit
) {
    var fullName by remember(initialStudent) { mutableStateOf(initialStudent?.fullName ?: "") }
    var gradeLevel by remember(initialStudent) { mutableStateOf(initialStudent?.gradeLevel ?: "") }
    var groupName by remember(initialStudent) { mutableStateOf(initialStudent?.groupName ?: "") }
    var phone by remember(initialStudent) { mutableStateOf(initialStudent?.phone ?: "") }
    var guardianPhone by remember(initialStudent) { mutableStateOf(initialStudent?.guardianPhone ?: "") }
    var monthlyFeeText by remember(initialStudent) {
        mutableStateOf(
            initialStudent?.monthlyFee?.let {
                if (it % 1.0 == 0.0) it.toLong().toString() else it.toString()
            } ?: "300"
        )
    }
    var notes by remember(initialStudent) { mutableStateOf(initialStudent?.notes ?: "") }
    var validationError by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Text(
                text = if (initialStudent == null) {
                    stringResource(R.string.add_student_title)
                } else {
                    stringResource(R.string.edit_student_title)
                },
                style = MaterialTheme.typography.headlineSmall
            )
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                OutlinedTextField(
                    value = fullName,
                    onValueChange = { fullName = it; validationError = null },
                    label = { Text(stringResource(R.string.field_student_name)) },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_name_input")
                )
                OutlinedTextField(
                    value = gradeLevel,
                    onValueChange = { gradeLevel = it; validationError = null },
                    label = { Text(stringResource(R.string.field_grade_level)) },
                    placeholder = { Text("مثال: الصف الثالث الثانوي") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_grade_input")
                )
                OutlinedTextField(
                    value = groupName,
                    onValueChange = { groupName = it; validationError = null },
                    label = { Text(stringResource(R.string.field_group_name)) },
                    placeholder = { Text("مثال: مجموعة السبت والثلاثاء 4م") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_group_input")
                )
                OutlinedTextField(
                    value = monthlyFeeText,
                    onValueChange = { monthlyFeeText = it; validationError = null },
                    label = { Text("${stringResource(R.string.field_monthly_fee)} (${stringResource(R.string.currency_egp)})") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_fee_input")
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text(stringResource(R.string.field_student_phone)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = guardianPhone,
                    onValueChange = { guardianPhone = it },
                    label = { Text(stringResource(R.string.field_guardian_phone)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text(stringResource(R.string.field_notes)) },
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
                if (validationError != null) {
                    Text(
                        text = validationError!!,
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
                    val fee = monthlyFeeText.trim().toDoubleOrNull()
                    when {
                        fullName.trim().isEmpty() -> validationError = "يرجى إدخال اسم الطالب"
                        gradeLevel.trim().isEmpty() -> validationError = "يرجى إدخال الصف الدراسي"
                        groupName.trim().isEmpty() -> validationError = "يرجى إدخال اسم المجموعة"
                        fee == null || fee < 0 -> validationError = "يرجى إدخال قيمة اشتراك صحيحة"
                        else -> onSave(
                            fullName.trim(),
                            gradeLevel.trim(),
                            groupName.trim(),
                            phone.trim().takeIf { it.isNotEmpty() },
                            guardianPhone.trim().takeIf { it.isNotEmpty() },
                            fee,
                            notes.trim().takeIf { it.isNotEmpty() }
                        )
                    }
                },
                modifier = Modifier.testTag("save_student_button")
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
