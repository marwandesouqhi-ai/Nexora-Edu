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
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.CreditCard
import androidx.compose.material.icons.filled.EditNote
import androidx.compose.material.icons.filled.FactCheck
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Quiz
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Storefront
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material.icons.filled.VideoCall
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Call
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.EnhancedEncryption
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.Grading
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Summarize
import com.nexora.edu.util.TelegramBotShareHelper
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
import com.nexora.edu.R
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceSlots
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentStatus
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay
import com.nexora.edu.data.UserProfile
import com.nexora.edu.data.WorkspaceAggregates
import com.nexora.edu.data.WorkspaceSummary
import com.nexora.edu.ui.theme.LocalIsDarkTheme
import com.nexora.edu.ui.theme.NexoraCyanGlow
import com.nexora.edu.ui.theme.NexoraEmerald
import com.nexora.edu.ui.theme.NexoraEmeraldDeep
import com.nexora.edu.ui.theme.NexoraWhatsAppGreen
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg
import com.nexora.edu.ui.theme.adaptiveDangerColors
import com.nexora.edu.ui.theme.adaptiveInfoColors
import com.nexora.edu.ui.theme.adaptiveSuccessColors
import com.nexora.edu.ui.theme.adaptiveWarningColors
import com.nexora.edu.util.WhatsAppShareHelper

private val WhatsAppActionGreen = NexoraWhatsAppGreen

@Composable
fun TeacherDashboardTab(
    profile: UserProfile,
    students: List<Student>,
    subscriptions: List<Subscription>,
    attendance: List<AttendanceRecord>,
    workspaceSummary: WorkspaceSummary? = null,
    workspaceAggregates: WorkspaceAggregates? = null,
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
    onOpenExams: () -> Unit = {},
    onOpenSchedule: () -> Unit = {},
    onOpenMaterials: () -> Unit = {},
    onOpenSmartAlerts: () -> Unit = {},
    onOpenLeaderboard: () -> Unit = {},
    onOpenFinance: () -> Unit = {},
    onOpenSessionsBoard: () -> Unit = {},
    onOpenOnlineLessons: () -> Unit = {},
    onOpenOnlineExams: () -> Unit = {},
    onOpenBulkGrading: () -> Unit = {},
    onOpenPaymentReview: () -> Unit = {},
    onOpenPaymentMethods: () -> Unit = {},
    onOpenOnlinePayments: () -> Unit = {},
    onOpenWallet: () -> Unit = {},
    onOpenPlatformBill: () -> Unit = {},
    onOpenMarketplace: () -> Unit = {},
    onOpenActivityLog: () -> Unit = {},
    onOpenStudentImport: () -> Unit = {},
    canReviewPayments: Boolean = false,
    canOpenAttendance: Boolean = true,
    /** An assistant who only takes attendance: no fees, payments or follow-up alerts. */
    namesOnly: Boolean = false,
    canManageExams: Boolean = true,
    canManageLessons: Boolean = true,
    canManageRequests: Boolean = true,
    onCheckOutNow: (Student, AttendanceRecord) -> Unit,
    onSelectStudent: (Student) -> Unit
) {
    val isDark = LocalIsDarkTheme.current
    val (successBg, successFg) = adaptiveSuccessColors()
    val (warnBg, warnFg) = adaptiveWarningColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()
    val (infoBg, infoFg) = adaptiveInfoColors()

    val todayKey = remember { ArabicDateHelper.todayDateKey() }
    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }
    val todayRecords = remember(attendance, todayKey) {
        attendance.filter { it.dateKey == todayKey }
    }
    val todayById = remember(todayRecords) { todayRecords.associateBy { it.id } }
    // students, not entries: one who came to two groups counts once
    val presentTodayCount = remember(todayRecords) {
        todayRecords.filter {
            it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE
        }.distinctBy { it.studentId }.size
    }
    val resolvedTotalStudents = remember(students.size, workspaceSummary, workspaceAggregates) {
        maxOf(
            students.size,
            (workspaceAggregates?.totalStudentsCount ?: 0L).toInt(),
            (workspaceSummary?.totalStudents ?: 0L).toInt()
        )
    }
    val todayAttendanceRate = remember(presentTodayCount, resolvedTotalStudents) {
        if (resolvedTotalStudents > 0) ((presentTodayCount * 100) / resolvedTotalStudents).coerceIn(0, 100) else 0
    }
    val awaitingCheckout = remember(todayRecords, students) {
        val studentMap = students.associateBy { it.id }
        todayRecords
            .filter {
                (it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE) &&
                    it.checkOutTime.isNullOrBlank()
            }
            .mapNotNull { rec -> studentMap[rec.studentId]?.let { it.copy(groupName = rec.groupName.ifBlank { it.groupName }) to rec } }
    }
    val monthSubsMap = remember(subscriptions, currentMonthKey) {
        subscriptions.filter { it.monthKey == currentMonthKey }.associateBy { it.studentId }
    }
    val monthExpected = remember(students, workspaceSummary) {
        val localExpected = students.sumOf { it.monthlyFee }
        if (students.isNotEmpty()) localExpected else (workspaceSummary?.totalExpectedMonthlyFee ?: 0.0)
    }
    val monthCollected = remember(monthSubsMap, workspaceAggregates, workspaceSummary, currentMonthKey) {
        val localSum = monthSubsMap.values.sumOf { it.paidAmount }
        if (monthSubsMap.isNotEmpty() || students.isNotEmpty()) {
            localSum
        } else {
            val serverAggSum = workspaceAggregates?.monthlyCollectedSum ?: 0.0
            val summarySum = if (workspaceSummary?.currentMonthKey == currentMonthKey) {
                workspaceSummary.monthlyCollectedRevenue
            } else 0.0
            maxOf(serverAggSum, summarySum)
        }
    }
    val collectionRate = remember(monthCollected, monthExpected) {
        if (monthExpected > 0.0) ((monthCollected / monthExpected) * 100.0).toInt().coerceIn(0, 100) else 0
    }
    val unpaidStudents = remember(students, monthSubsMap, namesOnly) {
        if (namesOnly) emptyList() else students.filter { stu ->
            val sub = monthSubsMap[stu.id]
            sub == null || sub.statusEnum != SubscriptionStatus.PAID
        }
    }
    val repeatedAbsenceCount = remember(students, attendance, currentMonthKey) {
        val absencesByStu = attendance
            .filter { it.dateKey.startsWith(currentMonthKey) && it.statusEnum == AttendanceStatus.ABSENT }
            .groupBy { it.studentId }
        students.count { (absencesByStu[it.id]?.size ?: 0) >= 2 }
    }
    val totalAlertsCount = if (namesOnly) 0 else repeatedAbsenceCount + unpaidStudents.size

    val todayGroups = remember(students) {
        AttendanceSlots.rows(students.filter { it.statusEnum != StudentStatus.INACTIVE })
            .groupBy { it.student.groupName.ifBlank { "المجموعة العامة" } }
            .entries
            .sortedBy { it.key }
    }

    LazyColumn(
        contentPadding = PaddingValues(bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        // NexoraEDU Curved Emerald Hero + Overlapping 3-Card KPI Strip
        item {
            Box(modifier = Modifier.fillMaxWidth()) {
                // Hero Background Block (Emerald gradient in Light, Midnight card in Dark)
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(if (isDark) 136.dp else 172.dp)
                        .clip(RoundedCornerShape(bottomStart = 28.dp, bottomEnd = 28.dp))
                        .background(
                            if (isDark) {
                                Brush.linearGradient(
                                    listOf(
                                        MaterialTheme.colorScheme.surfaceContainerLowest,
                                        Color(0xFF0E252C)
                                    )
                                )
                            } else {
                                Brush.linearGradient(listOf(NexoraEmerald, NexoraEmeraldDeep))
                            }
                        )
                        .padding(horizontal = 16.dp, vertical = 14.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Surface(
                                    shape = CircleShape,
                                    color = if (isDark) NexoraCyanGlow.copy(alpha = 0.2f) else Color.White.copy(alpha = 0.22f),
                                    border = BorderStroke(1.5.dp, if (isDark) NexoraCyanGlow else Color.White.copy(alpha = 0.7f)),
                                    modifier = Modifier.size(46.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(
                                            text = workspaceHeaderName.trim().firstOrNull()?.toString() ?: "أ",
                                            style = MaterialTheme.typography.titleLarge,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = if (isDark) NexoraCyanGlow else Color.White
                                        )
                                    }
                                }
                                Column {
                                    Text(
                                        text = "أهلاً يا أستاذ",
                                        style = MaterialTheme.typography.labelMedium,
                                        color = if (isDark) MaterialTheme.colorScheme.onSurfaceVariant else Color.White.copy(alpha = 0.85f)
                                    )
                                    Text(
                                        text = workspaceHeaderName,
                                        style = MaterialTheme.typography.titleLarge,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = if (isDark) MaterialTheme.colorScheme.onSurface else Color.White,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    if (!profile.subject.isNullOrBlank()) {
                                        Text(
                                            text = "${profile.subject} • ${ArabicDateHelper.formatDateArabic(todayKey)}",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = if (isDark) NexoraCyanGlow else Color(0xFFD1FAE5),
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }
                            }

                            // Notification Bell for Smart Alerts
                            if (!namesOnly) Surface(
                                onClick = onOpenSmartAlerts,
                                shape = CircleShape,
                                color = if (isDark) MaterialTheme.colorScheme.surfaceContainerLow else Color.White.copy(alpha = 0.16f),
                                border = if (isDark) BorderStroke(1.dp, MaterialTheme.colorScheme.outline) else null,
                                modifier = Modifier
                                    .size(44.dp)
                                    .testTag("dashboard_alerts_bell")
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Icon(
                                        imageVector = Icons.Filled.NotificationsActive,
                                        contentDescription = "التنبيهات",
                                        tint = if (totalAlertsCount > 0) Color(0xFFFBBF24) else if (isDark) MaterialTheme.colorScheme.onSurface else Color.White,
                                        modifier = Modifier.size(22.dp)
                                    )
                                }
                            }
                        }
                    }
                }

                // Floating 3-Card KPI Strip (overlapping the hero bottom in Light, glowing cyan borders in Dark)
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(androidx.compose.foundation.layout.IntrinsicSize.Max)
                        .padding(
                            start = 16.dp,
                            end = 16.dp,
                            top = if (isDark) 114.dp else 128.dp
                        )
                ) {
                    NexoraKpiCard(
                        icon = Icons.Filled.Groups,
                        iconTint = MaterialTheme.colorScheme.primary,
                        label = "إجمالي الطلاب",
                        value = "$resolvedTotalStudents طالب",
                        isDark = isDark,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                    NexoraKpiCard(
                        icon = Icons.Filled.CheckCircle,
                        iconTint = successFg,
                        label = "نسبة حضور اليوم",
                        value = "$todayAttendanceRate%",
                        isDark = isDark,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                    if (!namesOnly) NexoraKpiCard(
                        icon = Icons.Filled.Payments,
                        iconTint = warnFg,
                        label = "الاشتراكات المحصلة",
                        value = "$collectionRate%",
                        subtitle = ArabicDateHelper.formatCurrency(monthCollected),
                        isDark = isDark,
                        modifier = Modifier.weight(1f).fillMaxHeight()
                    )
                }
            }
        }

        // Today's Groups Section ("مجموعات اليوم" — signature NexoraEDU cards with inline CTAs)
        if (todayGroups.isNotEmpty()) {
            item {
                Column(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.padding(horizontal = 16.dp)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "مجموعات اليوم",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.ExtraBold,
                            color = MaterialTheme.colorScheme.onBackground
                        )
                        StatusBadge(
                            text = "${todayGroups.size} مجموعات",
                            backgroundColor = MaterialTheme.colorScheme.primaryContainer,
                            contentColor = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                    }

                    todayGroups.take(4).forEach { (groupName, groupStudents) ->
                        val groupPresent = groupStudents.count { row ->
                            val st = AttendanceSlots.find(todayById, row, todayKey)?.statusEnum
                            st == AttendanceStatus.PRESENT || st == AttendanceStatus.LATE
                        }
                        val groupRate = if (groupStudents.isNotEmpty()) (groupPresent * 100) / groupStudents.size else 0
                        val gradeLabel = groupStudents.firstOrNull()?.student?.gradeLevel.orEmpty()

                        Card(
                            shape = MaterialTheme.shapes.large,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier
                                .fillMaxWidth()
                                .testTag("dashboard_group_card_$groupName")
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
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = groupName,
                                            style = MaterialTheme.typography.titleMedium,
                                            fontWeight = FontWeight.Bold,
                                            color = MaterialTheme.colorScheme.onSurface,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        if (gradeLabel.isNotBlank()) {
                                            Text(
                                                text = gradeLabel,
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                    StatusBadge(
                                        text = "حضور $groupRate%",
                                        backgroundColor = if (groupRate >= 75) successBg else warnBg,
                                        contentColor = if (groupRate >= 75) successFg else warnFg
                                    )
                                }

                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(
                                            imageVector = Icons.Filled.Groups,
                                            contentDescription = null,
                                            tint = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Spacer(Modifier.width(4.dp))
                                        Text(
                                            text = "${groupStudents.size} طالب",
                                            style = MaterialTheme.typography.labelMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Icon(
                                            imageVector = Icons.Filled.HowToReg,
                                            contentDescription = null,
                                            tint = successFg,
                                            modifier = Modifier.size(16.dp)
                                        )
                                        Spacer(Modifier.width(4.dp))
                                        Text(
                                            text = "حاضر اليوم: $groupPresent",
                                            style = MaterialTheme.typography.labelMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }

                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Button(
                                        onClick = onGoToAttendance,
                                        shape = MaterialTheme.shapes.small,
                                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                                        modifier = Modifier.weight(1.1f)
                                    ) {
                                        Text(
                                            text = "تسجيل الحضور",
                                            style = MaterialTheme.typography.labelSmall,
                                            fontWeight = FontWeight.Bold,
                                            maxLines = 1
                                        )
                                    }
                                    if (canManageStudents) {
                                        OutlinedButton(
                                            onClick = onQuickAddStudent,
                                            shape = MaterialTheme.shapes.small,
                                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text(
                                                text = "إضافة طالب",
                                                style = MaterialTheme.typography.labelSmall,
                                                maxLines = 1
                                            )
                                        }
                                    }
                                    if (canManageSubscriptions) {
                                        OutlinedButton(
                                            onClick = onGoToSubscriptions,
                                            shape = MaterialTheme.shapes.small,
                                            contentPadding = PaddingValues(horizontal = 6.dp, vertical = 6.dp),
                                            modifier = Modifier.weight(1f)
                                        ) {
                                            Text(
                                                text = "تحصيل اشتراك",
                                                style = MaterialTheme.typography.labelSmall,
                                                maxLines = 1
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Quick Actions Grid (respecting RBAC)
        item {
            Column(modifier = Modifier.padding(horizontal = 16.dp)) {
                var showAllTools by remember { mutableStateOf(false) }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        text = stringResource(R.string.dashboard_quick_actions),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    androidx.compose.material3.TextButton(
                        onClick = { showAllTools = !showAllTools }
                    ) {
                        Text(if (showAllTools) "عرض أقل" else "كل الأدوات")
                    }
                }
                Spacer(modifier = Modifier.height(6.dp))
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
                            tint = successFg,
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
                            tint = warnFg,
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
                    if (canOpenAttendance) {
                        QuickActionCard(
                            icon = Icons.Filled.HowToReg,
                            label = stringResource(R.string.action_take_attendance),
                            tint = successFg,
                            onClick = onGoToAttendance,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("quick_attendance_card")
                        )
                    }
                    if (canSendGroupMessages) {
                        QuickActionCard(
                            icon = Icons.Filled.Campaign,
                            label = "رسائل المجموعات",
                            tint = infoFg,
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
                Spacer(modifier = Modifier.height(10.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (canManageExams) {
                        QuickActionCard(
                            icon = Icons.Filled.Grading,
                            label = "الامتحانات",
                            tint = warnFg,
                            onClick = onOpenExams,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("quick_exams_card")
                        )
                    }
                    QuickActionCard(
                        icon = Icons.Filled.CalendarMonth,
                        label = "جدول الحصص",
                        tint = MaterialTheme.colorScheme.primary,
                        onClick = onOpenSchedule,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_schedule_card")
                    )
                    if (canManageStudents || canSendGroupMessages || canManageExams) {
                        QuickActionCard(
                            icon = Icons.AutoMirrored.Filled.MenuBook,
                            label = "المذكرات",
                            tint = infoFg,
                            onClick = onOpenMaterials,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("quick_materials_card")
                        )
                    }
                }
                Spacer(modifier = Modifier.height(10.dp))
                androidx.compose.animation.AnimatedVisibility(visible = showAllTools) {
                    Column {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            if (!namesOnly) QuickActionCard(
                                icon = Icons.Filled.NotificationsActive,
                        label = if (totalAlertsCount > 0) "التنبيهات ($totalAlertsCount)" else "التنبيهات",
                        tint = if (totalAlertsCount > 0) dangerFg else warnFg,
                        onClick = onOpenSmartAlerts,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("quick_smart_alerts_card")
                    )
                    if (canManageStudents || canManageExams) {
                        QuickActionCard(
                            icon = Icons.Filled.EmojiEvents,
                            label = "لوحة الشرف",
                            tint = warnFg,
                            onClick = onOpenLeaderboard,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("quick_leaderboard_card")
                        )
                    }
                    if (canManageAssistants) {
                        QuickActionCard(
                            icon = Icons.Filled.AccountBalanceWallet,
                            label = "الأرباح والمصروفات",
                            tint = successFg,
                            onClick = onOpenFinance,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("quick_finance_card")
                        )
                    }
                }
                Spacer(modifier = Modifier.height(10.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (canManageExams) {
                        QuickActionCard(
                            icon = Icons.Filled.CalendarMonth,
                            label = "الحصص والجدول",
                            tint = infoFg,
                            onClick = onOpenSessionsBoard,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (canManageLessons) {
                        QuickActionCard(
                            icon = Icons.Filled.VideoCall,
                            label = "حصص أونلاين",
                            tint = MaterialTheme.colorScheme.primary,
                            onClick = onOpenOnlineLessons,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (canManageExams) {
                        QuickActionCard(
                            icon = Icons.Filled.Quiz,
                            label = "امتحانات أونلاين",
                            tint = warnFg,
                            onClick = onOpenOnlineExams,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                Spacer(modifier = Modifier.height(10.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (canManageExams) {
                        QuickActionCard(
                            icon = Icons.Filled.EditNote,
                            label = "رصد جماعي",
                            tint = MaterialTheme.colorScheme.secondary,
                            onClick = onOpenBulkGrading,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (canReviewPayments) {
                        QuickActionCard(
                            icon = Icons.Filled.FactCheck,
                            label = "مراجعة الإيصالات",
                            tint = warnFg,
                            onClick = onOpenPaymentReview,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    // the teacher has the requests inside "صفحة المتجر" below
                    if (canManageRequests && !canManageAssistants) {
                        QuickActionCard(
                            icon = Icons.Filled.Storefront,
                            label = "طلبات الاشتراك",
                            tint = MaterialTheme.colorScheme.primary,
                            onClick = onOpenMarketplace,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    if (canManageAssistants) {
                        QuickActionCard(
                            icon = Icons.Filled.History,
                            label = "سجل النشاط",
                            tint = infoFg,
                            onClick = onOpenActivityLog,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
                if (canManageAssistants) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        QuickActionCard(
                            icon = Icons.Filled.CreditCard,
                            label = "طرق الدفع",
                            tint = successFg,
                            onClick = onOpenPaymentMethods,
                            modifier = Modifier.weight(1f)
                        )
                        QuickActionCard(
                            icon = Icons.Filled.AccountBalanceWallet,
                            label = "المحفظة والسحب",
                            tint = MaterialTheme.colorScheme.primary,
                            onClick = onOpenWallet,
                            modifier = Modifier.weight(1f)
                        )
                        QuickActionCard(
                            icon = Icons.Filled.ReceiptLong,
                            label = "فاتورة المنصة",
                            tint = dangerFg,
                            onClick = onOpenPlatformBill,
                            modifier = Modifier.weight(1f)
                        )
                    }
                    Spacer(modifier = Modifier.height(10.dp))
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        QuickActionCard(
                            icon = Icons.Filled.Storefront,
                            label = "صفحة المتجر",
                            tint = MaterialTheme.colorScheme.primary,
                            onClick = onOpenMarketplace,
                            modifier = Modifier.weight(1f)
                        )
                        QuickActionCard(
                            icon = Icons.Filled.Payments,
                            label = "دفع أونلاين",
                            tint = successFg,
                            onClick = onOpenOnlinePayments,
                            modifier = Modifier.weight(1f)
                        )
                        if (canManageStudents) {
                            QuickActionCard(
                                icon = Icons.Filled.UploadFile,
                                label = "استيراد طلاب",
                                tint = infoFg,
                                onClick = onOpenStudentImport,
                                modifier = Modifier.weight(1f)
                            )
                        }
                    }
                }
                    }
                }
            }
        }

        if (totalAlertsCount > 0) {
            item {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = warnBg),
                    border = BorderStroke(1.dp, warnFg.copy(alpha = 0.35f)),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .clip(MaterialTheme.shapes.large)
                        .clickable(onClick = onOpenSmartAlerts)
                        .testTag("dashboard_smart_alerts_banner")
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.padding(14.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                            Icon(
                                imageVector = Icons.Filled.NotificationsActive,
                                contentDescription = null,
                                tint = warnFg,
                                modifier = Modifier.size(22.dp)
                            )
                            Spacer(Modifier.width(10.dp))
                            Column {
                                Text(
                                    text = "لديك $totalAlertsCount تنبيه متابعة هذا الشهر",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = warnFg
                                )
                                Text(
                                    text = "غياب متكرر ($repeatedAbsenceCount) • متأخرو اشتراك (${unpaidStudents.size}) — اضغط للتذكير بواتساب",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = warnFg.copy(alpha = 0.9f)
                                )
                            }
                        }
                    }
                }
            }
        }

        if (students.isEmpty()) {
            item {
                Box(modifier = Modifier.padding(horizontal = 16.dp)) {
                    EmptyStateCard(
                        icon = Icons.Filled.Groups,
                        title = stringResource(R.string.empty_students_title),
                        subtitle = stringResource(R.string.empty_dashboard_hint),
                        actionLabel = if (canManageStudents) stringResource(R.string.action_add_student) else null,
                        onAction = if (canManageStudents) onQuickAddStudent else null
                    )
                }
            }
        }

        // Currently Checked-in Students Awaiting Departure
        if (awaitingCheckout.isNotEmpty()) {
            item {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                ) {
                    Text(
                        text = stringResource(R.string.dashboard_pending_checkout),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    StatusBadge(
                        text = "${awaitingCheckout.size}",
                        backgroundColor = successBg,
                        contentColor = successFg
                    )
                }
            }
            items(awaitingCheckout.take(5), key = { it.second.id }) { (student, record) ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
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
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                ) {
                    Text(
                        text = stringResource(R.string.dashboard_overdue_subscriptions),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = MaterialTheme.colorScheme.onBackground
                    )
                    TextButton(onClick = onGoToSubscriptions) {
                        Text(stringResource(R.string.nav_subscriptions))
                    }
                }
            }
            items(unpaidStudents.take(4), key = { "unpaid_${it.id}" }) { student ->
                val context = LocalContext.current
                val sub = monthSubsMap[student.id]
                val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
                val remainingAmt = com.nexora.edu.data.PaymentRules.owed(student.monthlyFee, sub)
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                        .clip(MaterialTheme.shapes.medium)
                        .clickable { onSelectStudent(student) }
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(14.dp)
                    ) {
                        StudentAvatar(
                            name = student.fullName,
                            containerColor = dangerBg,
                            contentColor = dangerFg
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = student.fullName,
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = "${student.groupName} • ${ArabicDateHelper.formatCurrency(remainingAmt, student.currency)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Surface(
                            onClick = {
                                WhatsAppShareHelper.sendViaWhatsApp(
                                    context = context,
                                    phone = student.guardianPhone ?: student.phone,
                                    message = WhatsAppShareHelper.buildSubscriptionReminderMessage(
                                        student = student,
                                        monthKey = currentMonthKey,
                                        remainingAmount = remainingAmt,
                                        teacherName = workspaceHeaderName
                                    )
                                )
                            },
                            shape = RoundedCornerShape(10.dp),
                            color = NexoraWhatsAppGreen,
                            modifier = Modifier
                                .size(38.dp)
                                .testTag("dashboard_whatsapp_remind_${student.id}")
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Filled.Share,
                                    contentDescription = "إرسال تذكير واتساب للاشتراك",
                                    tint = Color.White,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                        SubscriptionStatusBadge(status = status)
                    }
                }
            }
        }
    }
}

@Composable
private fun NexoraKpiCard(
    icon: ImageVector,
    iconTint: Color,
    label: String,
    value: String,
    isDark: Boolean,
    subtitle: String? = null,
    modifier: Modifier = Modifier
) {
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        elevation = CardDefaults.cardElevation(defaultElevation = if (isDark) 0.dp else 4.dp),
        border = BorderStroke(
            width = if (isDark) 1.2.dp else 1.dp,
            color = if (isDark) NexoraCyanGlow.copy(alpha = 0.65f) else MaterialTheme.colorScheme.outlineVariant
        ),
        modifier = modifier
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(4.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 12.dp)
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(34.dp)
                    .clip(RoundedCornerShape(10.dp))
                    .background(iconTint.copy(alpha = if (isDark) 0.16f else 0.12f))
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = iconTint,
                    modifier = Modifier.size(19.dp)
                )
            }
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Text(
                text = value,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.ExtraBold,
                color = if (isDark) NexoraCyanGlow else MaterialTheme.colorScheme.onSurface,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            if (!subtitle.isNullOrBlank()) {
                Text(
                    text = subtitle,
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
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
    teacherName: String = "",
    teacherSubject: String? = null,
    serverSearchResults: List<Student> = emptyList(),
    isSearchingServer: Boolean = false,
    hasMoreStudents: Boolean = false,
    isLoadingMore: Boolean = false,
    onLoadMore: () -> Unit = {},
    onDebouncedSearch: (String) -> Unit = {},
    onAddStudent: () -> Unit,
    onSelectStudent: (Student) -> Unit,
    onCodeCopied: (String) -> Unit,
    onStatusMessage: (String) -> Unit = {}
) {
    val clipboard = LocalClipboardManager.current
    var searchQuery by remember { mutableStateOf("") }
    var debouncedQuery by remember { mutableStateOf("") }
    var selectedGroup by remember { mutableStateOf<String?>(null) }

    // 450ms debounce before firing any server-side Firestore prefix query (requires >= 2 chars)
    LaunchedEffect(searchQuery) {
        val trimmed = searchQuery.trim()
        if (trimmed.isEmpty()) {
            debouncedQuery = ""
            onDebouncedSearch("")
            return@LaunchedEffect
        }
        delay(450L)
        debouncedQuery = trimmed
        if (trimmed.length >= 2) {
            onDebouncedSearch(trimmed)
        } else {
            onDebouncedSearch("")
        }
    }

    val mergedPool = remember(students, serverSearchResults, debouncedQuery) {
        if (debouncedQuery.length < 2 || serverSearchResults.isEmpty()) {
            students
        } else {
            val map = LinkedHashMap<String, Student>(students.size + serverSearchResults.size)
            students.forEach { map[it.id] = it }
            serverSearchResults.forEach { map[it.id] = it }
            map.values.sortedBy { it.fullName }
        }
    }

    val groups = remember(mergedPool) {
        mergedPool.map { it.groupName }.distinct().sorted()
    }
    val filteredStudents = remember(mergedPool, debouncedQuery, selectedGroup) {
        mergedPool.filter { stu ->
            val matchGroup = selectedGroup == null || stu.groupName == selectedGroup
            val q = debouncedQuery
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
            trailingIcon = {
                if (isSearchingServer) {
                    CircularProgressIndicator(
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(18.dp)
                    )
                }
            },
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
                        teacherName = teacherName,
                        teacherSubject = teacherSubject,
                        onClick = { onSelectStudent(student) },
                        onCopyCode = {
                            clipboard.setText(AnnotatedString(student.joinCode))
                            onCodeCopied(student.joinCode)
                        },
                        onStatusMessage = onStatusMessage
                    )
                }
                if (hasMoreStudents && debouncedQuery.isEmpty()) {
                    item(key = "load_more_students_footer") {
                        OutlinedButton(
                            onClick = onLoadMore,
                            enabled = !isLoadingMore,
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(top = 6.dp)
                                .testTag("load_more_students_button")
                        ) {
                            if (isLoadingMore) {
                                CircularProgressIndicator(
                                    strokeWidth = 2.dp,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Text("جاري تحميل المزيد...")
                            } else {
                                Text("تحميل المزيد من الطلاب")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StudentListCard(
    student: Student,
    teacherName: String,
    teacherSubject: String?,
    onClick: () -> Unit,
    onCopyCode: () -> Unit,
    onStatusMessage: (String) -> Unit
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

            Spacer(modifier = Modifier.height(6.dp))

            OutlinedButton(
                onClick = {
                    val botUsername = TelegramBotShareHelper.getSavedBotUsername(context)
                    TelegramBotShareHelper.shareQrCardImage(
                        context = context,
                        student = student,
                        teacherName = teacherName.ifBlank { student.teacherName },
                        subject = teacherSubject ?: student.subject,
                        botUsername = botUsername,
                        targetPackage = null
                    ).onFailure {
                        onStatusMessage("تعذر مشاركة صورة بطاقة QR")
                    }
                },
                shape = MaterialTheme.shapes.small,
                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("quick_share_qr_${student.id}")
            ) {
                Icon(
                    imageVector = Icons.Filled.QrCode2,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(16.dp)
                )
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "إرسال بطاقة QR كصورة (واتساب / تليجرام)",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.Bold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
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
    exams: List<ExamResult> = emptyList(),
    teacherName: String = student.teacherName,
    teacherSubject: String? = student.subject,
    canEdit: Boolean = true,
    canDelete: Boolean = true,
    onCopyCode: (String) -> Unit,
    onStatusMessage: (String) -> Unit = {},
    onManageGroups: (() -> Unit)? = null,
    onEditFee: (() -> Unit)? = null,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var showDeleteConfirm by remember { mutableStateOf(false) }
    var showFullQr by remember { mutableStateOf(false) }
    val botUsername = remember { TelegramBotShareHelper.getSavedBotUsername(context) }

    val studentSubs = remember(subscriptions, student.id) {
        subscriptions.filter { it.studentId == student.id }.sortedByDescending { it.monthKey }
    }
    val studentAttendance = remember(attendance, student.id) {
        attendance.filter { it.studentId == student.id }.sortedByDescending { it.dateKey }
    }
    val studentExams = remember(exams, student.id) {
        exams.filter { it.studentId == student.id }
    }
    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }
    val currentMonthSub = remember(studentSubs, currentMonthKey) {
        studentSubs.firstOrNull { it.monthKey == currentMonthKey }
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
                        text = "${student.gradeLevel} • ${student.groupNames.joinToString("، ").ifBlank { student.groupName }}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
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

            // Direct QR Card PNG Share & Telegram Bot Panel (for iOS / no-phone students)
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.35f)),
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
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.QrCode2,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.size(22.dp)
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                            Column {
                                Text(
                                    text = "إرسال QR وبوت تليجرام (لأيفون وبدون هاتف)",
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = "يظهر للطالب QR منفصل لكل مدرس مع الاشتراكات والدرجات والمواعيد",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MaterialTheme.colorScheme.primaryContainer
                        ) {
                            Text(
                                text = "@$botUsername",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.onPrimaryContainer,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Button(
                            onClick = {
                                TelegramBotShareHelper.shareQrCardImage(
                                    context = context,
                                    student = student,
                                    teacherName = teacherName,
                                    subject = teacherSubject ?: student.subject,
                                    botUsername = botUsername,
                                    targetPackage = TelegramBotShareHelper.PACKAGE_WHATSAPP
                                ).onFailure {
                                    onStatusMessage("تعذر إرسال صورة QR عبر واتساب")
                                }
                            },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = WhatsAppActionGreen,
                                contentColor = Color.White
                            ),
                            shape = MaterialTheme.shapes.small,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("sheet_share_qr_whatsapp_button")
                        ) {
                            Icon(Icons.Filled.QrCode2, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "صورة QR واتساب",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        Button(
                            onClick = {
                                TelegramBotShareHelper.shareQrCardImage(
                                    context = context,
                                    student = student,
                                    teacherName = teacherName,
                                    subject = teacherSubject ?: student.subject,
                                    botUsername = botUsername,
                                    targetPackage = TelegramBotShareHelper.PACKAGE_TELEGRAM
                                ).onFailure {
                                    onStatusMessage("تعذر إرسال صورة QR عبر تليجرام")
                                }
                            },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Color(0xFF0088CC),
                                contentColor = Color.White
                            ),
                            shape = MaterialTheme.shapes.small,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("sheet_share_qr_telegram_button")
                        ) {
                            Icon(Icons.AutoMirrored.Filled.Send, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "صورة QR تليجرام",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }

                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        FilledTonalButton(
                            onClick = {
                                TelegramBotShareHelper.sendBotInviteViaTelegram(
                                    context = context,
                                    student = student,
                                    teacherName = teacherName,
                                    subject = teacherSubject ?: student.subject,
                                    botUsername = botUsername
                                )
                            },
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier
                                .weight(1f)
                                .testTag("sheet_share_telegram_bot_link_button")
                        ) {
                            Icon(Icons.Filled.Link, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "إرسال رابط بوت تليجرام",
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }

                        OutlinedButton(
                            onClick = {
                                val deepLink = TelegramBotShareHelper.buildBotDeepLink(botUsername, student.joinCode)
                                clipboard.setText(AnnotatedString(deepLink))
                                onStatusMessage("تم نسخ رابط تفعيل بوت تليجرام للطالب")
                            },
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.testTag("sheet_copy_telegram_link_button")
                        ) {
                            Icon(Icons.Filled.ContentCopy, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("نسخ الرابط", style = MaterialTheme.typography.labelSmall)
                        }
                    }
                }
            }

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

            if (onManageGroups != null || onEditFee != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    if (onManageGroups != null) {
                        OutlinedButton(onClick = onManageGroups, modifier = Modifier.weight(1f).testTag("sheet_manage_groups_button")) {
                            Icon(Icons.Filled.Groups, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("المجموعات")
                        }
                    }
                    if (onEditFee != null) {
                        OutlinedButton(onClick = onEditFee, modifier = Modifier.weight(1f).testTag("sheet_edit_fee_button")) {
                            Icon(Icons.Filled.Payments, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("تعديل المصروفات")
                        }
                    }
                }
            }

            // One-tap Comprehensive Monthly Parent Report via WhatsApp
            Button(
                onClick = {
                    WhatsAppShareHelper.sendViaWhatsApp(
                        context = context,
                        phone = student.guardianPhone ?: student.phone,
                        message = WhatsAppShareHelper.buildMonthlyParentReportMessage(
                            teacherName = teacherName,
                            student = student,
                            monthKey = currentMonthKey,
                            attendanceRecords = studentAttendance,
                            subscription = currentMonthSub,
                            exams = studentExams
                        )
                    )
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = WhatsAppActionGreen,
                    contentColor = Color.White
                ),
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("sheet_monthly_parent_report_button")
            ) {
                Icon(Icons.Filled.Summarize, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = "إرسال التقرير الشهري الشامل لولي الأمر (واتساب)",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold
                )
            }

            // Student Exam Grades Summary
            if (studentExams.isNotEmpty()) {
                PortalExamsSection(exams = studentExams)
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
                                    text = ArabicDateHelper.formatDateArabic(rec.dateKey) + if (rec.groupName.isBlank()) "" else " • ${rec.groupName}",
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
        containerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
        shape = MaterialTheme.shapes.extraLarge,
        title = {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Surface(
                    shape = CircleShape,
                    color = MaterialTheme.colorScheme.primaryContainer,
                    modifier = Modifier.size(38.dp)
                ) {
                    Box(contentAlignment = Alignment.Center) {
                        Icon(
                            imageVector = if (initialStudent == null) Icons.Filled.PersonAdd else Icons.Filled.Edit,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(20.dp)
                        )
                    }
                }
                Column {
                    Text(
                        text = if (initialStudent == null) {
                            stringResource(R.string.add_student_title)
                        } else {
                            stringResource(R.string.edit_student_title)
                        },
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.ExtraBold
                    )
                    if (initialStudent != null) {
                        Text(
                            text = "كود الطالب: ${initialStudent.joinCode}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                    } else {
                        Text(
                            text = "توليد تلقائي لكود الطالب وولي الأمر + QR",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                }
            }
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
                    placeholder = { Text("مثال: أحمد خالد عبد الرحمن") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_name_input")
                )
                OutlinedTextField(
                    value = phone,
                    onValueChange = { phone = it },
                    label = { Text(stringResource(R.string.field_student_phone)) },
                    placeholder = { Text("010XXXXXXXX") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = guardianPhone,
                    onValueChange = { guardianPhone = it },
                    label = { Text(stringResource(R.string.field_guardian_phone)) },
                    placeholder = { Text("011XXXXXXXX") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = gradeLevel,
                    onValueChange = { gradeLevel = it; validationError = null },
                    label = { Text(stringResource(R.string.field_grade_level)) },
                    placeholder = { Text("مثال: الصف الثالث الثانوي") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_grade_input")
                )
                OutlinedTextField(
                    value = groupName,
                    onValueChange = { groupName = it; validationError = null },
                    label = { Text(stringResource(R.string.field_group_name)) },
                    placeholder = { Text("مثال: الصف الثالث الثانوي - مجموعة أ") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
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
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("student_fee_input")
                )
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text(stringResource(R.string.field_notes)) },
                    maxLines = 3,
                    shape = MaterialTheme.shapes.medium,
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
                shape = MaterialTheme.shapes.medium,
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
                Icon(
                    imageVector = Icons.Filled.CheckCircle,
                    contentDescription = null,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = if (initialStudent == null) "حفظ وإضافة الطالب" else stringResource(R.string.action_save),
                    fontWeight = FontWeight.Bold
                )
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.action_cancel))
            }
        }
    )
}
