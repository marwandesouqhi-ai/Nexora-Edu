package com.nexora.edu.ui

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.ExpenseCategory
import com.nexora.edu.data.HomeworkSubmission
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentPointsCalculator
import com.nexora.edu.data.StudentPointsSummary
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.data.TeacherExpense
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

private val WhatsAppTint = Color(0xFF16A34A)
private val MedalGold = Color(0xFFD97706)
private val MedalSilver = Color(0xFF64748B)
private val MedalBronze = Color(0xFFB45309)

// =========================================================================
// 1. SMART ALERTS SHEET (REPEATED ABSENCES + OVERDUE SUBSCRIPTIONS)
// =========================================================================

private enum class AlertKind { ABSENCE, SUBSCRIPTION }

private data class SmartAlertItem(
    val id: String,
    val kind: AlertKind,
    val student: Student,
    val badgeText: String,
    val detailText: String,
    val absenceCount: Int = 0,
    val remainingAmount: Double = 0.0
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SmartAlertsSheet(
    students: List<Student>,
    attendance: List<AttendanceRecord>,
    subscriptions: List<Subscription>,
    teacherName: String,
    onBack: () -> Unit
) {
    BackHandler(onBack = onBack)

    val context = LocalContext.current
    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }
    val monthLabel = remember(currentMonthKey) { ArabicDateHelper.formatMonthArabic(currentMonthKey) }
    var filterIndex by remember { mutableIntStateOf(0) } // 0 = All, 1 = Absences, 2 = Subscriptions

    val absenceAlerts = remember(students, attendance, currentMonthKey) {
        val monthAbsencesByStudent = attendance
            .filter { it.dateKey.startsWith(currentMonthKey) && it.statusEnum == AttendanceStatus.ABSENT }
            .groupBy { it.studentId }
        students.mapNotNull { stu ->
            val count = monthAbsencesByStudent[stu.id]?.size ?: 0
            if (count >= 2) {
                SmartAlertItem(
                    id = "abs_${stu.id}",
                    kind = AlertKind.ABSENCE,
                    student = stu,
                    badgeText = "غياب $count مرات",
                    detailText = "تكرر غياب الطالب $count مرات خلال $monthLabel • ${stu.groupName}",
                    absenceCount = count
                )
            } else null
        }.sortedByDescending { it.absenceCount }
    }

    val subAlerts = remember(students, subscriptions, currentMonthKey) {
        val monthSubsByStudent = subscriptions
            .filter { it.monthKey == currentMonthKey }
            .associateBy { it.studentId }
        students.mapNotNull { stu ->
            val sub = monthSubsByStudent[stu.id]
            val isPaid = sub != null && sub.statusEnum == SubscriptionStatus.PAID
            if (!isPaid) {
                val due = sub?.amount ?: stu.monthlyFee
                val paid = sub?.paidAmount ?: 0.0
                val remaining = (due - paid).coerceAtLeast(0.0)
                if (remaining > 0.0) {
                    SmartAlertItem(
                        id = "sub_${stu.id}",
                        kind = AlertKind.SUBSCRIPTION,
                        student = stu,
                        badgeText = if (sub?.statusEnum == SubscriptionStatus.PARTIAL) "دفع جزئي" else "لم يسدد",
                        detailText = "المتبقي لشهر $monthLabel: ${ArabicDateHelper.formatCurrency(remaining, stu.currency)} • ${stu.groupName}",
                        remainingAmount = remaining
                    )
                } else null
            } else null
        }.sortedByDescending { it.remainingAmount }
    }

    val displayedAlerts = remember(filterIndex, absenceAlerts, subAlerts) {
        when (filterIndex) {
            1 -> absenceAlerts
            2 -> subAlerts
            else -> absenceAlerts + subAlerts
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("التنبيهات الذكية للمتابعة") },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("smart_alerts_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        }
    ) { innerPadding ->
        LazyColumn(
            contentPadding = PaddingValues(
                top = innerPadding.calculateTopPadding() + 8.dp,
                bottom = innerPadding.calculateBottomPadding() + 32.dp,
                start = 16.dp,
                end = 16.dp
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            item {
                Card(
                    shape = MaterialTheme.shapes.extraLarge,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primary),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(10.dp),
                        modifier = Modifier.padding(18.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                Icons.Filled.NotificationsActive,
                                contentDescription = null,
                                tint = Color(0xFFFDE68A),
                                modifier = Modifier.size(22.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text(
                                text = "رادار المتابعة السريع • $monthLabel",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                color = Color.White
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                            Surface(
                                shape = MaterialTheme.shapes.medium,
                                color = Color.White.copy(alpha = 0.14f),
                                modifier = Modifier.weight(1f)
                            ) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text("${absenceAlerts.size}", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Color.White)
                                    Text("غياب متكرر (2+)", style = MaterialTheme.typography.labelSmall, color = Color(0xFFFDE68A))
                                }
                            }
                            Surface(
                                shape = MaterialTheme.shapes.medium,
                                color = Color.White.copy(alpha = 0.14f),
                                modifier = Modifier.weight(1f)
                            ) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text("${subAlerts.size}", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Color.White)
                                    Text("متأخرو الاشتراك", style = MaterialTheme.typography.labelSmall, color = Color(0xFFFDE68A))
                                }
                            }
                        }
                    }
                }
            }

            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val chips = listOf(
                        0 to "الكل (${absenceAlerts.size + subAlerts.size})",
                        1 to "غياب متكرر (${absenceAlerts.size})",
                        2 to "متأخرو الاشتراك (${subAlerts.size})"
                    )
                    items(chips) { (idx, label) ->
                        FilterChip(
                            selected = filterIndex == idx,
                            onClick = { filterIndex = idx },
                            label = { Text(label) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                            ),
                            modifier = Modifier.testTag("smart_alert_filter_$idx")
                        )
                    }
                }
            }

            if (displayedAlerts.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Filled.NotificationsActive,
                        title = "لا توجد تنبيهات حالياً",
                        subtitle = "جميع الطلاب منتظمون في الحضور وسداد اشتراك شهر $monthLabel."
                    )
                }
            } else {
                items(displayedAlerts, key = { it.id }) { item ->
                    val isAbsence = item.kind == AlertKind.ABSENCE
                    Card(
                        shape = MaterialTheme.shapes.large,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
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
                                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                    StudentAvatar(
                                        name = item.student.fullName,
                                        containerColor = if (isAbsence) StatusDangerBg else StatusWarningBg,
                                        contentColor = if (isAbsence) StatusDangerFg else StatusWarningFg
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Column {
                                        Text(
                                            text = item.student.fullName,
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.Bold
                                        )
                                        Text(
                                            text = item.detailText,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                                StatusBadge(
                                    text = item.badgeText,
                                    backgroundColor = if (isAbsence) StatusDangerBg else StatusWarningBg,
                                    contentColor = if (isAbsence) StatusDangerFg else StatusWarningFg
                                )
                            }

                            FilledTonalButton(
                                onClick = {
                                    val msg = if (isAbsence) {
                                        WhatsAppShareHelper.buildRepeatedAbsenceWarningMessage(
                                            student = item.student,
                                            monthKey = currentMonthKey,
                                            absenceCount = item.absenceCount,
                                            teacherName = teacherName
                                        )
                                    } else {
                                        WhatsAppShareHelper.buildSubscriptionReminderMessage(
                                            student = item.student,
                                            monthKey = currentMonthKey,
                                            remainingAmount = item.remainingAmount,
                                            teacherName = teacherName
                                        )
                                    }
                                    WhatsAppShareHelper.sendViaWhatsApp(
                                        context = context,
                                        phone = item.student.guardianPhone ?: item.student.phone,
                                        message = msg
                                    )
                                },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = StatusSuccessBg,
                                    contentColor = WhatsAppTint
                                ),
                                shape = MaterialTheme.shapes.small,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("alert_whatsapp_${item.id}")
                            ) {
                                Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text(
                                    text = if (isAbsence) "إرسال تنبيه الغياب لولي الأمر (واتساب)" else "إرسال تذكير الاشتراك لولي الأمر (واتساب)",
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

// =========================================================================
// 2. GROUP LEADERBOARD & MOTIVATION POINTS SHEET + PORTAL CARD
// =========================================================================

private data class RankedStudentEntry(
    val student: Student,
    val summary: StudentPointsSummary
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LeaderboardSheet(
    students: List<Student>,
    attendance: List<AttendanceRecord>,
    exams: List<ExamResult>,
    submissions: List<HomeworkSubmission>,
    teacherName: String,
    onBack: () -> Unit
) {
    BackHandler(onBack = onBack)

    val context = LocalContext.current
    var selectedGroup by remember { mutableStateOf<String?>(null) }

    val groups = remember(students) {
        students.map { it.groupName }.filter { it.isNotBlank() }.distinct().sorted()
    }

    val ranked = remember(students, attendance, exams, submissions, selectedGroup) {
        val attByStudent = attendance.groupBy { it.studentId }
        val examByStudent = exams.groupBy { it.studentId }
        val hwByStudent = submissions.groupBy { it.studentId }
        students
            .filter { selectedGroup == null || it.groupName == selectedGroup }
            .map { stu ->
                RankedStudentEntry(
                    student = stu,
                    summary = StudentPointsCalculator.compute(
                        attendance = attByStudent[stu.id].orEmpty(),
                        exams = examByStudent[stu.id].orEmpty(),
                        submissions = hwByStudent[stu.id].orEmpty()
                    )
                )
            }
            .sortedWith(compareByDescending<RankedStudentEntry> { it.summary.totalPoints }.thenBy { it.student.fullName })
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("لوحة الشرف ونقاط التحفيز") },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("leaderboard_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        }
    ) { innerPadding ->
        LazyColumn(
            contentPadding = PaddingValues(
                top = innerPadding.calculateTopPadding() + 8.dp,
                bottom = innerPadding.calculateBottomPadding() + 32.dp
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            item {
                Card(
                    shape = MaterialTheme.shapes.extraLarge,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Brush.linearGradient(listOf(DeepTeal, Color(0xFF00796B))))
                            .padding(18.dp)
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Filled.EmojiEvents, contentDescription = null, tint = Color(0xFFFDE68A), modifier = Modifier.size(22.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    text = "نظام النقاط التلقائي للطلاب",
                                    style = MaterialTheme.typography.titleMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = Color.White
                                )
                            }
                            Text(
                                text = "+10 لكل حصة حضور • +5 للتأخير • +15 لكل واجب مكتمل • نصف نسبة درجة الامتحان",
                                style = MaterialTheme.typography.bodySmall,
                                color = Color(0xFFE6F4F1)
                            )
                        }
                    }
                }
            }

            if (groups.isNotEmpty()) {
                item {
                    GroupFilterRow(
                        groups = groups,
                        selectedGroup = selectedGroup,
                        onSelectGroup = { selectedGroup = it }
                    )
                }
            }

            if (ranked.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Filled.EmojiEvents,
                        title = "لا يوجد طلاب في لوحة الشرف بعد",
                        subtitle = "بمجرد تسجيل الحضور والامتحانات والواجبات سيظهر ترتيب المتفوقين هنا تلقائياً.",
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            } else {
                // Top-3 Podium Cards
                val top3 = ranked.take(3)
                item {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp)
                    ) {
                        top3.forEachIndexed { idx, entry ->
                            val accent = when (idx) {
                                0 -> MedalGold
                                1 -> MedalSilver
                                else -> MedalBronze
                            }
                            Card(
                                shape = MaterialTheme.shapes.large,
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                                border = BorderStroke(1.5.dp, accent.copy(alpha = 0.65f)),
                                modifier = Modifier.weight(1f)
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(10.dp)
                                ) {
                                    Surface(
                                        shape = CircleShape,
                                        color = accent.copy(alpha = 0.16f),
                                        modifier = Modifier.size(34.dp)
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Text(
                                                text = "#${idx + 1}",
                                                style = MaterialTheme.typography.labelLarge,
                                                fontWeight = FontWeight.ExtraBold,
                                                color = accent
                                            )
                                        }
                                    }
                                    Text(
                                        text = entry.student.fullName,
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${entry.summary.totalPoints} نقطة",
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = accent
                                    )
                                    Text(
                                        text = entry.summary.tierLabel,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        maxLines = 1
                                    )
                                }
                            }
                        }
                    }
                }

                itemsIndexed(ranked, key = { _, e -> e.student.id }) { index, entry ->
                    val rank = index + 1
                    val rankColor = when (rank) {
                        1 -> MedalGold
                        2 -> MedalSilver
                        3 -> MedalBronze
                        else -> MaterialTheme.colorScheme.primary
                    }
                    Card(
                        shape = MaterialTheme.shapes.large,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp)
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.padding(14.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Surface(
                                    shape = CircleShape,
                                    color = rankColor.copy(alpha = 0.14f),
                                    modifier = Modifier.size(38.dp)
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Text(
                                            text = "$rank",
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = rankColor
                                        )
                                    }
                                }
                                Spacer(Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = entry.student.fullName,
                                        style = MaterialTheme.typography.titleSmall,
                                        fontWeight = FontWeight.Bold
                                    )
                                    Text(
                                        text = "${entry.student.groupName} • ${entry.summary.tierLabel}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                StatusBadge(
                                    text = "${entry.summary.totalPoints} نقطة",
                                    backgroundColor = StatusWarningBg,
                                    contentColor = StatusWarningFg
                                )
                            }

                            Text(
                                text = "حضور: ${entry.summary.attendancePoints}  •  امتحانات: ${entry.summary.examPoints}  •  واجبات: ${entry.summary.homeworkPoints}",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )

                            if (entry.summary.totalPoints > 0) {
                                OutlinedButton(
                                    onClick = {
                                        WhatsAppShareHelper.sendViaWhatsApp(
                                            context = context,
                                            phone = entry.student.guardianPhone ?: entry.student.phone,
                                            message = WhatsAppShareHelper.buildTopStudentCongratsMessage(
                                                student = entry.student,
                                                rank = rank,
                                                points = entry.summary.totalPoints,
                                                tierLabel = entry.summary.tierLabel,
                                                teacherName = teacherName
                                            )
                                        )
                                    },
                                    shape = MaterialTheme.shapes.small,
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("leaderboard_congrats_${entry.student.id}")
                                ) {
                                    Icon(Icons.Filled.Share, contentDescription = null, tint = WhatsAppTint, modifier = Modifier.size(15.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("إرسال تهنئة تفوق لولي الأمر (واتساب)", color = WhatsAppTint, style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun PortalMotivationPointsCard(
    attendance: List<AttendanceRecord>,
    exams: List<ExamResult>,
    submissions: List<HomeworkSubmission>,
    modifier: Modifier = Modifier
) {
    val summary = remember(attendance, exams, submissions) {
        StudentPointsCalculator.compute(attendance, exams, submissions)
    }

    Card(
        shape = MaterialTheme.shapes.extraLarge,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MedalGold.copy(alpha = 0.45f)),
        modifier = modifier
            .fillMaxWidth()
            .testTag("portal_motivation_points_card")
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.padding(16.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        shape = CircleShape,
                        color = StatusWarningBg,
                        modifier = Modifier.size(38.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            Icon(
                                Icons.Filled.Star,
                                contentDescription = null,
                                tint = MedalGold,
                                modifier = Modifier.size(22.dp)
                            )
                        }
                    }
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(
                            text = "نقاط التحفيز والالتزام",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                        Text(
                            text = "الوسام الحالي: ${summary.tierLabel}",
                            style = MaterialTheme.typography.labelMedium,
                            color = MedalGold,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                StatusBadge(
                    text = "${summary.totalPoints} نقطة",
                    backgroundColor = StatusWarningBg,
                    contentColor = StatusWarningFg
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                PointsBreakdownTile("الحضور", "+${summary.attendancePoints}", Modifier.weight(1f))
                PointsBreakdownTile("الامتحانات", "+${summary.examPoints}", Modifier.weight(1f))
                PointsBreakdownTile("الواجبات", "+${summary.homeworkPoints}", Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun PointsBreakdownTile(label: String, value: String, modifier: Modifier = Modifier) {
    Surface(
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        modifier = modifier
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(vertical = 8.dp, horizontal = 6.dp)
        ) {
            Text(
                text = value,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }
    }
}

// =========================================================================
// 3. TEACHER PRIVATE EXPENSES & MONTHLY NET PROFIT LEDGER
// =========================================================================

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FinanceLedgerSheet(
    subscriptions: List<Subscription>,
    expenses: List<TeacherExpense>,
    selectedMonthKey: String,
    isBusy: Boolean,
    onShiftMonth: (Int) -> Unit,
    onAddExpense: (
        monthKey: String,
        category: ExpenseCategory,
        title: String,
        amount: Double,
        currency: String,
        expenseDateLabel: String,
        notes: String?
    ) -> Unit,
    onDeleteExpense: (String) -> Unit,
    onExportFinancePdf: (monthKey: String, collected: Double, monthExpenses: List<TeacherExpense>, currency: String) -> Unit,
    onBack: () -> Unit
) {
    BackHandler(onBack = onBack)

    var showAddDialog by remember { mutableStateOf(false) }
    var expenseToDelete by remember { mutableStateOf<TeacherExpense?>(null) }

    val monthLabel = remember(selectedMonthKey) { ArabicDateHelper.formatMonthArabic(selectedMonthKey) }
    val monthSubs = remember(subscriptions, selectedMonthKey) {
        subscriptions.filter { it.monthKey == selectedMonthKey }
    }
    val monthExpenses = remember(expenses, selectedMonthKey) {
        expenses.filter { it.monthKey == selectedMonthKey }
    }
    val currency = remember(monthSubs, monthExpenses) {
        monthSubs.firstOrNull()?.currency ?: monthExpenses.firstOrNull()?.currency ?: "ج.م"
    }
    val totalCollected = remember(monthSubs) { monthSubs.sumOf { it.paidAmount } }
    val totalExpenses = remember(monthExpenses) { monthExpenses.sumOf { it.amount } }
    val netProfit = totalCollected - totalExpenses

    val categoryTotals = remember(monthExpenses) {
        ExpenseCategory.entries.mapNotNull { cat ->
            val sum = monthExpenses.filter { it.categoryEnum == cat }.sumOf { it.amount }
            if (sum > 0.0) cat to sum else null
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("المصروفات وصافي الأرباح") },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("finance_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        floatingActionButton = {
            FloatingActionButton(
                onClick = { showAddDialog = true },
                containerColor = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
                modifier = Modifier.testTag("add_expense_fab")
            ) {
                Icon(Icons.Filled.Add, contentDescription = "إضافة مصروف")
            }
        }
    ) { innerPadding ->
        LazyColumn(
            contentPadding = PaddingValues(
                top = innerPadding.calculateTopPadding() + 8.dp,
                bottom = innerPadding.calculateBottomPadding() + 88.dp,
                start = 16.dp,
                end = 16.dp
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            // Month Navigator
            item {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 8.dp, vertical = 6.dp)
                    ) {
                        IconButton(onClick = { onShiftMonth(-1) }) {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "الشهر السابق")
                        }
                        Text(
                            text = monthLabel,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                        IconButton(onClick = { onShiftMonth(1) }) {
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "الشهر التالي")
                        }
                    }
                }
            }

            // Executive P&L Hero Card
            item {
                Card(
                    shape = MaterialTheme.shapes.extraLarge,
                    elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(Brush.linearGradient(listOf(DeepTeal, Color(0xFF00796B))))
                            .padding(18.dp)
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(Icons.Filled.AccountBalanceWallet, contentDescription = null, tint = Color(0xFFFDE68A), modifier = Modifier.size(20.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("ملخص الأرباح والمصروفات", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = Color.White)
                                }
                                Surface(shape = RoundedCornerShape(999.dp), color = Color.White.copy(alpha = 0.14f)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)) {
                                        Icon(Icons.Filled.Lock, contentDescription = null, tint = Color(0xFFFDE68A), modifier = Modifier.size(12.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("للمعلم فقط", style = MaterialTheme.typography.labelSmall, color = Color.White)
                                    }
                                }
                            }

                            Surface(
                                shape = MaterialTheme.shapes.medium,
                                color = Color.White.copy(alpha = 0.14f),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column(modifier = Modifier.padding(14.dp)) {
                                    Text("صافي الربح الشهري ($monthLabel)", style = MaterialTheme.typography.labelMedium, color = Color(0xFFB8E2DE))
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = ArabicDateHelper.formatCurrency(netProfit, currency),
                                        style = MaterialTheme.typography.headlineMedium,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = if (netProfit >= 0.0) Color(0xFFA7F3D0) else Color(0xFFFECACA)
                                    )
                                }
                            }

                            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                                Surface(
                                    shape = MaterialTheme.shapes.medium,
                                    color = Color.White.copy(alpha = 0.12f),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Column(modifier = Modifier.padding(10.dp)) {
                                        Text("تحصيل الاشتراكات", style = MaterialTheme.typography.labelSmall, color = Color(0xFFB8E2DE))
                                        Text(
                                            text = ArabicDateHelper.formatCurrency(totalCollected, currency),
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.Bold,
                                            color = Color.White
                                        )
                                    }
                                }
                                Surface(
                                    shape = MaterialTheme.shapes.medium,
                                    color = Color.White.copy(alpha = 0.12f),
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Column(modifier = Modifier.padding(10.dp)) {
                                        Text("إجمالي المصروفات", style = MaterialTheme.typography.labelSmall, color = Color(0xFFFDE68A))
                                        Text(
                                            text = ArabicDateHelper.formatCurrency(totalExpenses, currency),
                                            style = MaterialTheme.typography.titleSmall,
                                            fontWeight = FontWeight.Bold,
                                            color = Color(0xFFFECACA)
                                        )
                                    }
                                }
                            }

                            OutlinedButton(
                                onClick = { onExportFinancePdf(selectedMonthKey, totalCollected, monthExpenses, currency) },
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.55f)),
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .testTag("export_finance_pdf_button")
                            ) {
                                Icon(Icons.Filled.PictureAsPdf, contentDescription = null, tint = Color(0xFFFDE68A), modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("تصدير التقرير المالي الشهري PDF", color = Color.White, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }

            if (categoryTotals.isNotEmpty()) {
                item {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(categoryTotals) { (cat, sum) ->
                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                color = StatusInfoBg
                            ) {
                                Text(
                                    text = "${cat.arabicLabel}: ${ArabicDateHelper.formatCurrency(sum, currency)}",
                                    style = MaterialTheme.typography.labelMedium,
                                    fontWeight = FontWeight.Bold,
                                    color = StatusInfoFg,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                                )
                            }
                        }
                    }
                }
            }

            if (monthExpenses.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Filled.AccountBalanceWallet,
                        title = "لا توجد مصروفات مسجلة لشهر $monthLabel",
                        subtitle = "سجّل إيجار القاعة وطباعة الملازم ورواتب المساعدين لحساب صافي الربح الفعلي بدقة. هذه السجلات مخفية تماماً عن المساعدين.",
                        actionLabel = "إضافة أول مصروف",
                        onAction = { showAddDialog = true }
                    )
                }
            } else {
                items(monthExpenses, key = { it.id }) { exp ->
                    Card(
                        shape = MaterialTheme.shapes.large,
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
                            Column(
                                verticalArrangement = Arrangement.spacedBy(4.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Text(
                                    text = exp.title,
                                    style = MaterialTheme.typography.titleSmall,
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    text = "${exp.categoryEnum.arabicLabel} • ${exp.expenseDateLabel}",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                exp.notes?.takeIf { it.isNotBlank() }?.let { note ->
                                    Text(
                                        text = note,
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                            Text(
                                text = "- ${ArabicDateHelper.formatCurrency(exp.amount, exp.currency)}",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.ExtraBold,
                                color = StatusDangerFg
                            )
                            IconButton(
                                onClick = { expenseToDelete = exp },
                                modifier = Modifier.testTag("delete_expense_${exp.id}")
                            ) {
                                Icon(Icons.Filled.DeleteOutline, contentDescription = "حذف المصروف", tint = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            }
        }
    }

    if (expenseToDelete != null) {
        val target = expenseToDelete!!
        androidx.compose.material3.AlertDialog(
            onDismissRequest = { expenseToDelete = null },
            title = { Text("تأكيد حذف المصروف") },
            text = { Text("هل أنت متأكد من حذف «${target.title}» بقيمة ${ArabicDateHelper.formatCurrency(target.amount, target.currency)}؟ لا يمكن التراجع عن هذا الإجراء.") },
            confirmButton = {
                androidx.compose.material3.Button(
                    onClick = {
                        onDeleteExpense(target.id)
                        expenseToDelete = null
                    },
                    colors = androidx.compose.material3.ButtonDefaults.buttonColors(
                        containerColor = MaterialTheme.colorScheme.error
                    )
                ) { Text("حذف") }
            },
            dismissButton = {
                TextButton(onClick = { expenseToDelete = null }) { Text("إلغاء") }
            }
        )
    }

    if (showAddDialog) {
        AddExpenseDialog(
            monthKey = selectedMonthKey,
            defaultCurrency = currency,
            isBusy = isBusy,
            onDismiss = { showAddDialog = false },
            onSave = { cat, title, amount, dateLabel, notes ->
                onAddExpense(selectedMonthKey, cat, title, amount, currency, dateLabel, notes)
                showAddDialog = false
            }
        )
    }
}

@Composable
private fun AddExpenseDialog(
    monthKey: String,
    defaultCurrency: String,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onSave: (ExpenseCategory, String, Double, String, String?) -> Unit
) {
    var selectedCategory by remember { mutableStateOf(ExpenseCategory.HALL_RENT) }
    var title by remember { mutableStateOf("") }
    var amountText by remember { mutableStateOf("") }
    var dateLabel by remember { mutableStateOf(ArabicDateHelper.todayShortDate()) }
    var notes by remember { mutableStateOf("") }

    val parsedAmount = amountText.toDoubleOrNull()
    val validAmount = parsedAmount != null && parsedAmount > 0.0

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تسجيل مصروف تشغيلي (${ArabicDateHelper.formatMonthArabic(monthKey)})") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text("تصنيف المصروف:", style = MaterialTheme.typography.labelLarge)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(ExpenseCategory.entries) { cat ->
                        FilterChip(
                            selected = selectedCategory == cat,
                            onClick = { selectedCategory = cat },
                            label = { Text(cat.arabicLabel) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                            )
                        )
                    }
                }
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("بيان المصروف (مثال: إيجار قاعة السنتر)") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("expense_title_input")
                )
                OutlinedTextField(
                    value = amountText,
                    onValueChange = { amountText = it },
                    label = { Text("المبلغ ($defaultCurrency)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("expense_amount_input")
                )
                OutlinedTextField(
                    value = dateLabel,
                    onValueChange = { dateLabel = it },
                    label = { Text("تاريخ الصرف") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text("ملاحظات إضافية (اختياري)") },
                    maxLines = 2,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && title.trim().isNotEmpty() && validAmount,
                onClick = {
                    onSave(
                        selectedCategory,
                        title.trim(),
                        parsedAmount!!,
                        dateLabel.trim(),
                        notes.trim().takeIf { it.isNotEmpty() }
                    )
                },
                modifier = Modifier.testTag("save_expense_button")
            ) {
                Text("حفظ المصروف")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}
