package com.example.ui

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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.BarChart
import androidx.compose.material.icons.filled.DoneAll
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.QrCodeScanner
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.ArabicDateHelper
import com.example.data.AttendanceRecord
import com.example.data.AttendanceStatus
import com.example.data.Student
import com.example.ui.theme.DeepTeal
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerFg
import com.example.ui.theme.StatusInfoBg
import com.example.ui.theme.StatusInfoFg
import com.example.ui.theme.StatusSuccessBg
import com.example.ui.theme.StatusSuccessFg
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningFg

@Composable
fun TeacherAttendanceTab(
    students: List<Student>,
    attendance: List<AttendanceRecord>,
    selectedDateKey: String,
    selectedMonthKey: String,
    isBusy: Boolean,
    canScanQr: Boolean = true,
    onOpenQrScanner: () -> Unit = {},
    onShiftDate: (Int) -> Unit,
    onResetToday: () -> Unit,
    onShiftMonth: (Int) -> Unit,
    onSetStatus: (Student, AttendanceStatus, AttendanceRecord?) -> Unit,
    onRecordCheckOut: (Student, AttendanceRecord?) -> Unit,
    onMarkAllPresent: (List<Student>, Map<String, AttendanceRecord>) -> Unit,
    onAddStudent: () -> Unit
) {
    var subTab by rememberSaveable { mutableIntStateOf(0) }
    var selectedGroup by remember { mutableStateOf<String?>(null) }
    val groups = remember(students) { students.map { it.groupName }.distinct().sorted() }
    val filteredStudents = remember(students, selectedGroup) {
        if (selectedGroup == null) students else students.filter { it.groupName == selectedGroup }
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
                filteredStudents = filteredStudents,
                attendance = attendance,
                selectedDateKey = selectedDateKey,
                isBusy = isBusy,
                canScanQr = canScanQr,
                onOpenQrScanner = onOpenQrScanner,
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
                filteredStudents = filteredStudents,
                attendance = attendance,
                selectedMonthKey = selectedMonthKey,
                onShiftMonth = onShiftMonth,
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
    filteredStudents: List<Student>,
    attendance: List<AttendanceRecord>,
    selectedDateKey: String,
    isBusy: Boolean,
    canScanQr: Boolean,
    onOpenQrScanner: () -> Unit,
    onShiftDate: (Int) -> Unit,
    onResetToday: () -> Unit,
    onSetStatus: (Student, AttendanceStatus, AttendanceRecord?) -> Unit,
    onRecordCheckOut: (Student, AttendanceRecord?) -> Unit,
    onMarkAllPresent: (List<Student>, Map<String, AttendanceRecord>) -> Unit,
    onAddStudent: () -> Unit
) {
    val dateMap = remember(attendance, selectedDateKey) {
        attendance.filter { it.dateKey == selectedDateKey }.associateBy { it.studentId }
    }
    val presentCount = remember(filteredStudents, dateMap) {
        filteredStudents.count {
            val s = dateMap[it.id]?.statusEnum
            s == AttendanceStatus.PRESENT || s == AttendanceStatus.LATE
        }
    }
    val absentCount = remember(filteredStudents, dateMap) {
        filteredStudents.count { dateMap[it.id]?.statusEnum == AttendanceStatus.ABSENT }
    }
    val checkedOutCount = remember(filteredStudents, dateMap) {
        filteredStudents.count { !dateMap[it.id]?.checkOutTime.isNullOrBlank() }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Date Selector Strip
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

                Spacer(modifier = Modifier.height(8.dp))

                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        StatusBadge("حاضر: $presentCount", StatusSuccessBg, StatusSuccessFg)
                        StatusBadge("انصرف: $checkedOutCount", StatusInfoBg, StatusInfoFg)
                        StatusBadge("غائب: $absentCount", StatusDangerBg, StatusDangerFg)
                    }
                    if (filteredStudents.isNotEmpty() && canScanQr) {
                        FilledTonalButton(
                            enabled = !isBusy,
                            onClick = { onMarkAllPresent(filteredStudents, dateMap) },
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.testTag("mark_all_present_button")
                        ) {
                            Icon(Icons.Filled.DoneAll, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text(
                                text = stringResource(R.string.btn_mark_all_present),
                                style = MaterialTheme.typography.labelMedium
                            )
                        }
                    }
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
                            style = MaterialTheme.typography.titleSmall
                        )
                    }
                }
            }
        }

        GroupFilterRow(
            groups = groups,
            selectedGroup = selectedGroup,
            onSelectGroup = onSelectGroup
        )

        Spacer(modifier = Modifier.height(8.dp))

        if (filteredStudents.isEmpty()) {
            Box(modifier = Modifier.padding(16.dp)) {
                EmptyStateCard(
                    icon = Icons.Filled.HowToReg,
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
                    val record = dateMap[student.id]
                    AttendanceStudentCard(
                        student = student,
                        record = record,
                        onSetStatus = { status -> onSetStatus(student, status, record) },
                        onCheckOut = { onRecordCheckOut(student, record) }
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

    Column(modifier = Modifier.fillMaxSize()) {
        // Month Switcher + Summary Banner
        Card(
            shape = MaterialTheme.shapes.extraLarge,
            elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Brush.linearGradient(listOf(DeepTeal, Color(0xFF1A5B5D))))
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
                }
            }
        }

        GroupFilterRow(
            groups = groups,
            selectedGroup = selectedGroup,
            onSelectGroup = onSelectGroup
        )

        Spacer(modifier = Modifier.height(8.dp))

        if (filteredStudents.isEmpty()) {
            Box(modifier = Modifier.padding(16.dp)) {
                EmptyStateCard(
                    icon = Icons.Filled.BarChart,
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
    onSetStatus: (AttendanceStatus) -> Unit,
    onCheckOut: () -> Unit
) {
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
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = student.groupName,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                AttendanceStatusBadge(status = currentStatus)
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
        shape = MaterialTheme.shapes.small,
        color = if (selected) activeBg else MaterialTheme.colorScheme.surfaceContainerLow,
        contentColor = if (selected) Color.White else MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = modifier.height(38.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                maxLines = 1
            )
        }
    }
}
