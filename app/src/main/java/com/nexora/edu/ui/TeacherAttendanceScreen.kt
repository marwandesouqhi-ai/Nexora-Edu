package com.nexora.edu.ui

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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.TableChart
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import kotlinx.coroutines.delay
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.R
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceRow
import com.nexora.edu.data.AttendanceSlots
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.SessionChange
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentGroups
import com.nexora.edu.data.StudentStatus
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.util.DayClass
import com.nexora.edu.util.DayClasses
import com.nexora.edu.ui.theme.LocalIsDarkTheme
import com.nexora.edu.ui.theme.NexoraCyanGlow
import com.nexora.edu.ui.theme.NexoraEmerald
import com.nexora.edu.ui.theme.NexoraEmeraldDeep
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

@Composable
fun TeacherAttendanceTab(
    students: List<Student>,
    subscriptions: List<Subscription> = emptyList(),
    serverSearchResults: List<Student> = emptyList(),
    attendance: List<AttendanceRecord>,
    selectedDateKey: String,
    selectedMonthKey: String,
    isBusy: Boolean,
    teacherName: String = "",
    canScanQr: Boolean = true,
    /** False while the rest of the students are still being loaded. */
    allLoaded: Boolean = true,
    /** An assistant who only takes attendance: no fees, payments or phones. */
    namesOnly: Boolean = false,
    canAddStudent: Boolean = true,
    schedules: List<ClassSchedule> = emptyList(),
    sessionChanges: List<SessionChange> = emptyList(),
    onDebouncedSearch: (String) -> Unit = {},
    onOpenQrScanner: (group: String?) -> Unit = {},
    onOpenDigest: (group: String?) -> Unit = {},
    onShiftDate: (Int) -> Unit,
    onResetToday: () -> Unit,
    onShiftMonth: (Int) -> Unit,
    onSetStatus: (AttendanceRow, AttendanceStatus, AttendanceRecord?) -> Unit,
    onRecordCheckOut: (AttendanceRow, AttendanceRecord?) -> Unit,
    onMarkAllPresent: (List<AttendanceRow>) -> Unit,
    onExportMonthlyPdf: (String, List<Student>, List<AttendanceRecord>) -> Unit = { _, _, _ -> },
    onExportMonthlyExcel: (String, List<Student>, List<AttendanceRecord>) -> Unit = { _, _, _ -> },
    onAddStudent: () -> Unit
) {
    var subTab by rememberSaveable { mutableIntStateOf(0) }
    var selectedGroup by remember { mutableStateOf<String?>(null) }
    val groups = remember(students) { AttendanceSlots.groupNames(students) }
    // the month counts each student once: under the chosen group, or under all their groups together
    val monthStudents = remember(students, selectedGroup) {
        if (selectedGroup != null) AttendanceSlots.rows(students, selectedGroup).map { it.student }
        else students.map { s -> s.copy(groupName = StudentGroups.of(s).joinToString("، ") { it.name }.ifEmpty { s.groupName }) }
    }
    val monthAttendance = remember(attendance, selectedGroup) {
        if (selectedGroup == null) attendance else attendance.filter { it.groupName == selectedGroup }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Segmented Toggle: Daily Check-in/out vs Monthly Statistics
        SingleChoiceSegmentedButtonRow(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp)
        ) {
            SegmentedButton(
                selected = subTab == 0,
                onClick = { subTab = 0 },
                shape = SegmentedButtonDefaults.itemShape(index = 0, count = 2),
                icon = { Icon(Icons.Filled.HowToReg, contentDescription = null, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.testTag("attendance_mode_daily")
            ) {
                Text(stringResource(R.string.attendance_tab_daily))
            }
            SegmentedButton(
                selected = subTab == 1,
                onClick = { subTab = 1 },
                shape = SegmentedButtonDefaults.itemShape(index = 1, count = 2),
                icon = { Icon(Icons.Filled.BarChart, contentDescription = null, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.testTag("attendance_mode_monthly")
            ) {
                Text(stringResource(R.string.attendance_tab_monthly_stats))
            }
        }

        if (subTab == 0) {
            DailyAttendanceContent(
                groups = groups,
                selectedGroup = selectedGroup,
                onSelectGroup = { selectedGroup = it },
                students = students,
                allLoaded = allLoaded,
                namesOnly = namesOnly,
                canAddStudent = canAddStudent,
                schedules = schedules,
                sessionChanges = sessionChanges,
                subscriptions = subscriptions,
                serverSearchResults = serverSearchResults,
                attendance = attendance,
                selectedDateKey = selectedDateKey,
                isBusy = isBusy,
                teacherName = teacherName,
                canScanQr = canScanQr,
                onDebouncedSearch = onDebouncedSearch,
                onOpenQrScanner = { onOpenQrScanner(selectedGroup) },
                onOpenDigest = { onOpenDigest(selectedGroup) },
                onShiftDate = onShiftDate,
                onResetToday = onResetToday,
                onSetStatus = onSetStatus,
                onRecordCheckOut = onRecordCheckOut,
                onMarkAllPresent = onMarkAllPresent,
                onAddStudent = onAddStudent
            )
        } else {
            MonthlyAttendanceStatsContent(
                groups = groups,
                selectedGroup = selectedGroup,
                onSelectGroup = { selectedGroup = it },
                filteredStudents = monthStudents,
                attendance = monthAttendance,
                selectedMonthKey = selectedMonthKey,
                onShiftMonth = onShiftMonth,
                onExportMonthlyPdf = onExportMonthlyPdf,
                onExportMonthlyExcel = onExportMonthlyExcel,
                onAddStudent = onAddStudent
            )
        }
    }
}

@Composable
private fun DailyAttendanceContent(
    groups: List<String>,
    selectedGroup: String?,
    onSelectGroup: (String?) -> Unit,
    students: List<Student>,
    allLoaded: Boolean,
    namesOnly: Boolean,
    canAddStudent: Boolean,
    schedules: List<ClassSchedule>,
    sessionChanges: List<SessionChange>,
    subscriptions: List<Subscription> = emptyList(),
    serverSearchResults: List<Student>,
    attendance: List<AttendanceRecord>,
    selectedDateKey: String,
    isBusy: Boolean,
    teacherName: String,
    canScanQr: Boolean,
    onDebouncedSearch: (String) -> Unit,
    onOpenQrScanner: () -> Unit,
    onOpenDigest: () -> Unit,
    onShiftDate: (Int) -> Unit,
    onResetToday: () -> Unit,
    onSetStatus: (AttendanceRow, AttendanceStatus, AttendanceRecord?) -> Unit,
    onRecordCheckOut: (AttendanceRow, AttendanceRecord?) -> Unit,
    onMarkAllPresent: (List<AttendanceRow>) -> Unit,
    onAddStudent: () -> Unit
) {
    var searchQuery by remember { mutableStateOf("") }
    var debouncedQuery by remember { mutableStateOf("") }
    val isDark = LocalIsDarkTheme.current
    val (successBg, successFg) = adaptiveSuccessColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()
    val (infoBg, infoFg) = adaptiveInfoColors()

    // 450ms debounce requiring >= 2 characters before firing Firestore prefix search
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

    val dayRecords = remember(attendance, selectedDateKey) {
        attendance.filter { it.dateKey == selectedDateKey }.associateBy { it.id }
    }
    val found = remember(students, serverSearchResults, debouncedQuery) {
        val q = debouncedQuery
        if (q.isEmpty()) {
            students
        } else {
            (serverSearchResults + students).associateBy { it.id }.values.filter { s ->
                s.fullName.contains(q, ignoreCase = true) ||
                    s.joinCode.contains(q, ignoreCase = true) ||
                    AttendanceSlots.groupNames(listOf(s)).any { it.contains(q, ignoreCase = true) }
            }.sortedBy { it.fullName }
        }
    }
    // one row per student and group; a stopped student stays on the sheets of the days they came
    val sheet = remember(found, selectedGroup, dayRecords) {
        AttendanceSlots.rows(found, selectedGroup)
            .map { it to AttendanceSlots.find(dayRecords, it, selectedDateKey) }
            .filter { (row, record) -> record != null || row.student.statusEnum != StudentStatus.INACTIVE }
    }
    val presentCount = remember(sheet) {
        sheet.count { (_, r) -> r?.statusEnum == AttendanceStatus.PRESENT || r?.statusEnum == AttendanceStatus.LATE }
    }
    val absentCount = remember(sheet) { sheet.count { (_, r) -> r?.statusEnum == AttendanceStatus.ABSENT } }
    val checkedOutCount = remember(sheet) { sheet.count { (_, r) -> !r?.checkOutTime.isNullOrBlank() } }
    val studentCount = remember(sheet) { sheet.distinctBy { (row, _) -> row.student.id }.size }

    val dayClasses = remember(selectedDateKey, schedules, sessionChanges, dayRecords) {
        DayClasses.of(selectedDateKey, ArabicDateHelper.todayDateKey(), schedules, sessionChanges, dayRecords.values)
    }

    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }
    val currentMonthSubByStudent = remember(subscriptions, currentMonthKey) {
        subscriptions.filter { it.monthKey == currentMonthKey }.associateBy { it.studentId }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Group Filter Chips at top (matching NexoraEDU Attendance Sheet)
        GroupFilterRow(
            groups = groups,
            selectedGroup = selectedGroup,
            onSelectGroup = onSelectGroup
        )

        DayClassesStrip(classes = dayClasses, selectedGroup = selectedGroup, onSelectGroup = onSelectGroup)

        // Search Input (NexoraEDU Attendance Sheet style)
        OutlinedTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            placeholder = { Text("ابحث باسم الطالب أو الكود...") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            shape = MaterialTheme.shapes.medium,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp)
                .testTag("attendance_search_input")
        )

        // Date Selector & Mint Summary Strip
        Card(
            shape = MaterialTheme.shapes.large,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp)
        ) {
            Column(modifier = Modifier.padding(12.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    IconButton(
                        onClick = { onShiftDate(-1) },
                        modifier = Modifier.testTag("attendance_prev_day")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                            contentDescription = stringResource(R.string.cd_previous_day)
                        )
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = ArabicDateHelper.formatDateArabic(selectedDateKey),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        if (selectedDateKey != ArabicDateHelper.todayDateKey()) {
                            TextButton(
                                onClick = onResetToday,
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp)
                            ) {
                                Text(
                                    text = stringResource(R.string.btn_today),
                                    style = MaterialTheme.typography.labelMedium
                                )
                            }
                        }
                    }
                    IconButton(
                        onClick = { onShiftDate(1) },
                        modifier = Modifier.testTag("attendance_next_day")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                            contentDescription = stringResource(R.string.cd_next_day)
                        )
                    }
                }

                Spacer(modifier = Modifier.height(6.dp))

                // NexoraEDU Mint-Tinted Attendance Counters Bar
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = if (isDark) Color(0xFF0E2C2E) else MaterialTheme.colorScheme.primaryContainer,
                    border = BorderStroke(
                        1.dp,
                        if (isDark) NexoraCyanGlow.copy(alpha = 0.35f) else MaterialTheme.colorScheme.primary.copy(alpha = 0.2f)
                    ),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 10.dp, vertical = 8.dp)
                    ) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            StatusBadge("حاضر: $presentCount", successBg, successFg)
                            StatusBadge("غائب: $absentCount", dangerBg, dangerFg)
                            StatusBadge("إجمالي: $studentCount", infoBg, infoFg)
                        }
                        if (sheet.isNotEmpty() && canScanQr) {
                            FilledTonalButton(
                                enabled = !isBusy && allLoaded,
                                onClick = {
                                    onMarkAllPresent(sheet.filter { (_, r) -> r == null }.map { (row, _) -> row })
                                },
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 4.dp),
                                shape = MaterialTheme.shapes.small,
                                modifier = Modifier.testTag("mark_all_present_button")
                            ) {
                                Icon(Icons.Filled.DoneAll, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = stringResource(R.string.btn_mark_all_present),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                        }
                    }
                }

                if (!allLoaded) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "تقدر تبدأ التسجيل. باقي الطلاب بيتحملوا...",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                if (sheet.size > studentCount) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "في طلاب في أكتر من مجموعة، وكل مجموعة ليها حضورها (${sheet.size} تسجيل)",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                if (checkedOutCount > 0) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = "تم تسجيل انصراف $checkedOutCount طالب اليوم",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                if (canScanQr) {
                    Spacer(modifier = Modifier.height(10.dp))
                    Button(
                        onClick = onOpenQrScanner,
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(48.dp)
                            .testTag("attendance_open_qr_scanner_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.QrCodeScanner,
                            contentDescription = null,
                            modifier = Modifier.size(20.dp)
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "مسح QR الطالب لتسجيل الحضور والانصراف",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }

                if (!namesOnly) {
                    Spacer(modifier = Modifier.height(6.dp))
                    OutlinedButton(
                        onClick = onOpenDigest,
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("attendance_open_digest_button")
                    ) {
                        Text("ملخص اليوم لولي الأمر", fontWeight = FontWeight.Bold)
                    }
                }
            }
        }

        Spacer(modifier = Modifier.height(6.dp))

        if (sheet.isEmpty()) {
            Box(modifier = Modifier.padding(16.dp)) {
                EmptyStateCard(
                    icon = Icons.Filled.HowToReg,
                    title = stringResource(R.string.empty_students_title),
                    subtitle = stringResource(R.string.empty_students_desc),
                    actionLabel = if (canAddStudent) stringResource(R.string.action_add_student) else null,
                    onAction = if (canAddStudent) onAddStudent else null
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(sheet, key = { (row, _) -> row.key }) { (row, record) ->
                    val student = row.student
                    val subStatus = currentMonthSubByStudent[student.id]?.statusEnum ?: SubscriptionStatus.UNPAID
                    AttendanceStudentCard(
                        student = student,
                        record = record,
                        subscriptionStatus = subStatus,
                        namesOnly = namesOnly,
                        selectedDateKey = selectedDateKey,
                        teacherName = teacherName,
                        onSetStatus = { status -> onSetStatus(row, status, record) },
                        onCheckOut = { onRecordCheckOut(row, record) }
                    )
                }
            }
        }
    }
}

@Composable
private fun MonthlyAttendanceStatsContent(
    groups: List<String>,
    selectedGroup: String?,
    onSelectGroup: (String?) -> Unit,
    filteredStudents: List<Student>,
    attendance: List<AttendanceRecord>,
    selectedMonthKey: String,
    onShiftMonth: (Int) -> Unit,
    onExportMonthlyPdf: (String, List<Student>, List<AttendanceRecord>) -> Unit,
    onExportMonthlyExcel: (String, List<Student>, List<AttendanceRecord>) -> Unit,
    onAddStudent: () -> Unit
) {
    val studentIds = remember(filteredStudents) { filteredStudents.map { it.id }.toSet() }
    val monthRecords = remember(attendance, selectedMonthKey, studentIds) {
        attendance.filter { it.dateKey.startsWith(selectedMonthKey) && it.studentId in studentIds }
    }
    val totalPresent = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.PRESENT } }
    val totalLate = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.LATE } }
    val totalAbsent = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.ABSENT } }
    val totalExcused = remember(monthRecords) { monthRecords.count { it.statusEnum == AttendanceStatus.EXCUSED } }
    val totalSessions = monthRecords.size
    val overallRate = if (totalSessions > 0) ((totalPresent + totalLate) * 100) / totalSessions else 0

    val recordsByStudent = remember(monthRecords) { monthRecords.groupBy { it.studentId } }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        // Month Switcher + Summary Banner
        item(key = "monthly_att_summary_banner") {
            Card(
                shape = MaterialTheme.shapes.extraLarge,
                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Brush.linearGradient(listOf(NexoraEmerald, NexoraEmeraldDeep)))
                        .padding(16.dp)
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            IconButton(
                                onClick = { onShiftMonth(-1) },
                                modifier = Modifier.testTag("att_stats_prev_month")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                                    contentDescription = stringResource(R.string.cd_previous_month),
                                    tint = Color.White
                                )
                            }
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = ArabicDateHelper.formatMonthArabic(selectedMonthKey),
                                    style = MaterialTheme.typography.titleLarge,
                                    color = Color.White
                                )
                                Text(
                                    text = stringResource(R.string.monthly_recorded_sessions, totalSessions),
                                    style = MaterialTheme.typography.labelSmall,
                                    color = Color(0xFFB8E2DE)
                                )
                            }
                            IconButton(
                                onClick = { onShiftMonth(1) },
                                modifier = Modifier.testTag("att_stats_next_month")
                            ) {
                                Icon(
                                    imageVector = Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                                    contentDescription = stringResource(R.string.cd_next_month),
                                    tint = Color.White
                                )
                            }
                        }

                        Row(
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                text = stringResource(R.string.monthly_attendance_rate),
                                style = MaterialTheme.typography.bodyMedium,
                                color = Color.White.copy(alpha = 0.9f)
                            )
                            Text(
                                text = "$overallRate%",
                                style = MaterialTheme.typography.headlineSmall,
                                fontWeight = FontWeight.Bold,
                                color = Color(0xFFFDE68A)
                            )
                        }

                        LinearProgressIndicator(
                            progress = { (overallRate / 100f).coerceIn(0f, 1f) },
                            color = Color(0xFFFBBF24),
                            trackColor = Color.White.copy(alpha = 0.2f),
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(8.dp)
                                .clip(RoundedCornerShape(999.dp))
                        )

                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            MonthlyStatMiniPill("حاضر", totalPresent, Color(0xFF86EFAC), Modifier.weight(1f))
                            MonthlyStatMiniPill("متأخر", totalLate, Color(0xFFFDE68A), Modifier.weight(1f))
                            MonthlyStatMiniPill("غائب", totalAbsent, Color(0xFFFCA5A5), Modifier.weight(1f))
                            MonthlyStatMiniPill("مستأذن", totalExcused, Color(0xFF93C5FD), Modifier.weight(1f))
                        }

                        if (filteredStudents.isNotEmpty()) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                OutlinedButton(
                                    onClick = { onExportMonthlyPdf(selectedMonthKey, filteredStudents, attendance) },
                                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.5f)),
                                    shape = MaterialTheme.shapes.medium,
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("export_monthly_attendance_pdf_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.PictureAsPdf,
                                        contentDescription = null,
                                        tint = Color(0xFFFDE68A),
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "تصدير PDF",
                                        color = Color.White,
                                        style = MaterialTheme.typography.labelLarge
                                    )
                                }
                                OutlinedButton(
                                    onClick = { onExportMonthlyExcel(selectedMonthKey, filteredStudents, attendance) },
                                    border = BorderStroke(1.dp, Color.White.copy(alpha = 0.5f)),
                                    shape = MaterialTheme.shapes.medium,
                                    modifier = Modifier
                                        .weight(1f)
                                        .testTag("export_monthly_attendance_excel_button")
                                ) {
                                    Icon(
                                        imageVector = Icons.Filled.TableChart,
                                        contentDescription = null,
                                        tint = Color(0xFF86EFAC),
                                        modifier = Modifier.size(18.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "تصدير Excel",
                                        color = Color.White,
                                        style = MaterialTheme.typography.labelLarge
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        if (groups.isNotEmpty()) {
            item(key = "monthly_att_group_filter") {
                GroupFilterRow(
                    groups = groups,
                    selectedGroup = selectedGroup,
                    onSelectGroup = onSelectGroup
                )
            }
        }

        // Interactive Monthly Attendance & Absence Charts
        item(key = "monthly_att_charts") {
            MonthlyAttendanceChartsCard(
                students = filteredStudents,
                monthRecords = monthRecords,
                selectedMonthKey = selectedMonthKey
            )
        }

        if (filteredStudents.isEmpty()) {
            item(key = "monthly_att_empty") {
                EmptyStateCard(
                    icon = Icons.Filled.BarChart,
                    title = stringResource(R.string.empty_students_title),
                    subtitle = stringResource(R.string.empty_students_desc),
                    actionLabel = stringResource(R.string.action_add_student),
                    onAction = onAddStudent
                )
            }
        } else {
            item(key = "monthly_att_students_header") {
                Text(
                    text = "تفاصيل حضور الطلاب (${filteredStudents.size})",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
            }
            items(filteredStudents, key = { "stat_${it.id}" }) { student ->
                    val recs = recordsByStudent[student.id].orEmpty()
                    val present = recs.count { it.statusEnum == AttendanceStatus.PRESENT }
                    val late = recs.count { it.statusEnum == AttendanceStatus.LATE }
                    val absent = recs.count { it.statusEnum == AttendanceStatus.ABSENT }
                    val excused = recs.count { it.statusEnum == AttendanceStatus.EXCUSED }
                    val checkOuts = recs.count { !it.checkOutTime.isNullOrBlank() }
                    val studentRate = if (recs.isNotEmpty()) ((present + late) * 100) / recs.size else 0
                    val rateColor = when {
                        recs.isEmpty() -> MaterialTheme.colorScheme.onSurfaceVariant
                        studentRate >= 80 -> StatusSuccessFg
                        studentRate >= 60 -> StatusWarningFg
                        else -> StatusDangerFg
                    }

                    Card(
                        shape = MaterialTheme.shapes.large,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("monthly_stat_card_${student.id}")
                    ) {
                        Column(
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.padding(14.dp)
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                StudentAvatar(name = student.fullName)
                                Spacer(modifier = Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = student.fullName,
                                        style = MaterialTheme.typography.titleMedium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${student.groupName} • ${recs.size} حصة مسجلة",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(
                                    text = if (recs.isEmpty()) "—" else "$studentRate%",
                                    style = MaterialTheme.typography.titleLarge,
                                    fontWeight = FontWeight.Bold,
                                    color = rateColor
                                )
                            }

                            if (recs.isNotEmpty()) {
                                LinearProgressIndicator(
                                    progress = { (studentRate / 100f).coerceIn(0f, 1f) },
                                    color = rateColor,
                                    trackColor = MaterialTheme.colorScheme.surfaceContainer,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(6.dp)
                                        .clip(RoundedCornerShape(999.dp))
                                )

                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    StatusBadge("حاضر: $present", StatusSuccessBg, StatusSuccessFg)
                                    if (late > 0) StatusBadge("متأخر: $late", StatusWarningBg, StatusWarningFg)
                                    StatusBadge("غائب: $absent", StatusDangerBg, StatusDangerFg)
                                    if (excused > 0) StatusBadge("مستأذن: $excused", StatusInfoBg, StatusInfoFg)
                                }
                                if (checkOuts > 0) {
                                    Text(
                                        text = "تم تسجيل الانصراف في $checkOuts حصة",
                                        style = MaterialTheme.typography.labelSmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            } else {
                                Text(
                                    text = stringResource(R.string.monthly_no_records_hint),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                    }
                }
            }
        }
    }
}

@Composable
private fun MonthlyStatMiniPill(
    label: String,
    count: Int,
    accent: Color,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = MaterialTheme.shapes.small,
        color = Color.White.copy(alpha = 0.12f),
        modifier = modifier
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier.padding(vertical = 8.dp, horizontal = 4.dp)
        ) {
            Text(
                text = "$count",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = accent
            )
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = Color.White.copy(alpha = 0.85f),
                maxLines = 1
            )
        }
    }
}

@Composable
private fun AttendanceStudentCard(
    student: Student,
    record: AttendanceRecord?,
    subscriptionStatus: SubscriptionStatus = SubscriptionStatus.UNPAID,
    namesOnly: Boolean,
    selectedDateKey: String,
    teacherName: String,
    onSetStatus: (AttendanceStatus) -> Unit,
    onCheckOut: () -> Unit
) {
    val context = LocalContext.current
    val currentStatus = record?.statusEnum
    val isPresentOrLate = currentStatus == AttendanceStatus.PRESENT || currentStatus == AttendanceStatus.LATE

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier
            .fillMaxWidth()
            .testTag("attendance_card_${student.id}")
    ) {
        Column(modifier = Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                StudentAvatar(name = student.fullName)
                Spacer(modifier = Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = student.fullName,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = if (namesOnly) student.groupName
                        else "${student.groupName} • ${ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                Column(
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    AttendanceStatusBadge(status = currentStatus)
                    if (record?.hasPendingWrites == true) {
                        val (wBg, wFg) = com.nexora.edu.ui.theme.adaptiveWarningColors()
                        Surface(shape = androidx.compose.foundation.shape.RoundedCornerShape(999.dp), color = wBg) {
                            Text(
                                text = androidx.compose.ui.res.stringResource(com.nexora.edu.R.string.attendance_pending_sync),
                                style = MaterialTheme.typography.labelSmall,
                                color = wFg,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                            )
                        }
                    }
                    if (!namesOnly) SubscriptionStatusBadge(status = subscriptionStatus)
                }
            }

            if (!record?.checkInTime.isNullOrBlank() || !record?.checkOutTime.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(10.dp))
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (!record?.checkInTime.isNullOrBlank()) {
                        Surface(
                            color = StatusSuccessBg.copy(alpha = 0.7f),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Schedule,
                                    contentDescription = null,
                                    tint = StatusSuccessFg,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = stringResource(R.string.label_check_in_time, record.checkInTime),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = StatusSuccessFg
                                )
                            }
                        }
                    }
                    if (!record?.checkOutTime.isNullOrBlank()) {
                        Surface(
                            color = StatusInfoBg.copy(alpha = 0.8f),
                            shape = RoundedCornerShape(8.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Logout,
                                    contentDescription = null,
                                    tint = StatusInfoFg,
                                    modifier = Modifier.size(14.dp)
                                )
                                Spacer(modifier = Modifier.width(4.dp))
                                Text(
                                    text = stringResource(R.string.label_check_out_time, record.checkOutTime),
                                    style = MaterialTheme.typography.labelSmall,
                                    fontWeight = FontWeight.Bold,
                                    color = StatusInfoFg
                                )
                            }
                        }
                    } else if (isPresentOrLate) {
                        Text(
                            text = stringResource(R.string.label_still_present),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.secondary,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
            Spacer(modifier = Modifier.height(10.dp))

            Row(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                AttendanceQuickToggle(
                    label = stringResource(R.string.status_present),
                    selected = currentStatus == AttendanceStatus.PRESENT,
                    activeBg = StatusSuccessFg,
                    onClick = { onSetStatus(AttendanceStatus.PRESENT) },
                    modifier = Modifier.weight(1f)
                )
                AttendanceQuickToggle(
                    label = stringResource(R.string.status_late),
                    selected = currentStatus == AttendanceStatus.LATE,
                    activeBg = StatusWarningFg,
                    onClick = { onSetStatus(AttendanceStatus.LATE) },
                    modifier = Modifier.weight(1f)
                )
                AttendanceQuickToggle(
                    label = stringResource(R.string.status_absent),
                    selected = currentStatus == AttendanceStatus.ABSENT,
                    activeBg = StatusDangerFg,
                    onClick = { onSetStatus(AttendanceStatus.ABSENT) },
                    modifier = Modifier.weight(1f)
                )
                AttendanceQuickToggle(
                    label = stringResource(R.string.status_excused),
                    selected = currentStatus == AttendanceStatus.EXCUSED,
                    activeBg = StatusInfoFg,
                    onClick = { onSetStatus(AttendanceStatus.EXCUSED) },
                    modifier = Modifier.weight(1f)
                )
            }

            if (isPresentOrLate) {
                Spacer(modifier = Modifier.height(8.dp))
                OutlinedButton(
                    onClick = onCheckOut,
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("checkout_button_${student.id}")
                ) {
                    Icon(Icons.Filled.Logout, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = if (record?.checkOutTime.isNullOrBlank()) {
                            stringResource(R.string.btn_check_out)
                        } else {
                            "تحديث وقت الانصراف"
                        },
                        style = MaterialTheme.typography.labelLarge
                    )
                }
            } else if (currentStatus == AttendanceStatus.ABSENT && !namesOnly) {
                Spacer(modifier = Modifier.height(8.dp))
                FilledTonalButton(
                    onClick = {
                        WhatsAppShareHelper.sendViaWhatsApp(
                            context = context,
                            phone = student.guardianPhone ?: student.phone,
                            message = WhatsAppShareHelper.buildAbsenceAlertMessage(
                                student = student,
                                dateKey = selectedDateKey,
                                teacherName = teacherName
                            )
                        )
                    },
                    colors = ButtonDefaults.filledTonalButtonColors(
                        containerColor = StatusDangerBg,
                        contentColor = StatusDangerFg
                    ),
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("absence_whatsapp_alert_${student.id}")
                ) {
                    Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "إرسال تنبيه غياب لولي الأمر (واتساب)",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}

/** The classes of the chosen day. Pressing one shows its group's sheet. */
@Composable
private fun DayClassesStrip(classes: List<DayClass>, selectedGroup: String?, onSelectGroup: (String?) -> Unit) {
    if (classes.isEmpty()) return
    LazyRow(
        contentPadding = PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 4.dp)
            .testTag("attendance_day_classes")
    ) {
        items(classes, key = { it.key }) { c ->
            val selected = selectedGroup == c.groupName
            Surface(
                onClick = { onSelectGroup(if (selected) null else c.groupName) },
                enabled = !c.cancelled,
                shape = MaterialTheme.shapes.medium,
                color = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainerLowest,
                contentColor = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Column(modifier = Modifier.padding(horizontal = 14.dp, vertical = 8.dp)) {
                    Text(
                        text = if (c.time.isBlank()) c.groupName else "${c.groupName} • ${c.time}",
                        style = MaterialTheme.typography.labelLarge,
                        fontWeight = FontWeight.Bold,
                        textDecoration = if (c.cancelled) TextDecoration.LineThrough else null
                    )
                    val state = when {
                        c.cancelled -> "اتلغت"
                        c.recorded > 0 -> "اتسجل ${c.recorded}"
                        else -> "لسه ما اتسجلتش"
                    }
                    Text(text = if (c.extra) "$state • تعويضية" else state, style = MaterialTheme.typography.labelSmall)
                }
            }
        }
    }
}

@Composable
private fun AttendanceQuickToggle(
    label: String,
    selected: Boolean,
    activeBg: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Surface(
        onClick = onClick,
        shape = RoundedCornerShape(999.dp),
        color = if (selected) activeBg else MaterialTheme.colorScheme.surfaceContainerLow,
        contentColor = if (selected) Color.White else MaterialTheme.colorScheme.onSurfaceVariant,
        border = if (selected) null else BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.height(38.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier.padding(horizontal = 6.dp)
        ) {
            if (selected) {
                Box(
                    modifier = Modifier
                        .size(8.dp)
                        .clip(CircleShape)
                        .background(Color.White)
                )
                Spacer(Modifier.width(4.dp))
            }
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1
            )
        }
    }
}
