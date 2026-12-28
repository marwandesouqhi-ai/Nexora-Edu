package com.nexora.edu.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AssignmentTurnedIn
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Grading
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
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
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.DayOfWeekKey
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.HomeworkStatus
import com.nexora.edu.data.HomeworkSubmission
import com.nexora.edu.data.MaterialFiles
import com.nexora.edu.data.MaterialType
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudyMaterial
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg

private fun openSafeExternalUrl(context: Context, rawUrl: String?) {
    val clean = rawUrl?.trim().orEmpty()
    val isSafeHttp = clean.startsWith("https://", ignoreCase = true) ||
        clean.startsWith("http://", ignoreCase = true)
    if (!isSafeHttp) {
        Toast.makeText(context, "الرابط غير آمن أو غير صالح.", Toast.LENGTH_SHORT).show()
        return
    }
    val uri = runCatching { Uri.parse(clean) }.getOrNull()
    val scheme = uri?.scheme?.lowercase()
    if (uri == null || (scheme != "https" && scheme != "http")) {
        Toast.makeText(context, "يُسمح بفتح روابط https:// أو http:// فقط.", Toast.LENGTH_SHORT).show()
        return
    }
    val intent = Intent(Intent.ACTION_VIEW, uri).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    runCatching { context.startActivity(intent) }.onFailure {
        Toast.makeText(context, "تعذر فتح الرابط على هذا الجهاز.", Toast.LENGTH_SHORT).show()
    }
}

private fun examPerformanceColors(percentage: Int): Pair<Color, Color> = when {
    percentage >= 80 -> StatusSuccessBg to StatusSuccessFg
    percentage >= 50 -> StatusWarningBg to StatusWarningFg
    else -> StatusDangerBg to StatusDangerFg
}

// =========================================================================
// 1. TEACHER / ASSISTANT: EXAMS & GRADES SHEET
// =========================================================================

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ExamsAndGradesSheet(
    students: List<Student>,
    exams: List<ExamResult>,
    canAdd: Boolean,
    canDelete: Boolean,
    isBusy: Boolean,
    onAddExam: (
        student: Student,
        examTitle: String,
        score: Double,
        maxScore: Double,
        examDateLabel: String,
        notes: String?
    ) -> Unit,
    onDeleteExam: (String) -> Unit,
    onBack: () -> Unit
) {
    BackHandler(onBack = onBack)

    var selectedGroup by remember { mutableStateOf<String?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }

    val groups = remember(students, exams) {
        (students.map { it.groupName } + exams.map { it.groupName })
            .filter { it.isNotBlank() }
            .distinct()
            .sorted()
    }
    val filteredExams = remember(exams, selectedGroup) {
        if (selectedGroup == null) exams else exams.filter { it.groupName == selectedGroup }
    }
    val avgPercentage = remember(filteredExams) {
        if (filteredExams.isEmpty()) 0 else filteredExams.map { it.percentage }.average().toInt()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الامتحانات والدرجات") },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("exams_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        floatingActionButton = {
            if (canAdd && students.isNotEmpty()) {
                FloatingActionButton(
                    onClick = { showAddDialog = true },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.testTag("add_exam_fab")
                ) {
                    Icon(Icons.Filled.Add, contentDescription = "تسجيل درجة امتحان")
                }
            }
        }
    ) { innerPadding ->
        LazyColumn(
            contentPadding = PaddingValues(
                top = innerPadding.calculateTopPadding() + 8.dp,
                bottom = innerPadding.calculateBottomPadding() + 88.dp
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            item {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primary),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(18.dp)
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(
                                text = "متوسط الدرجات",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.85f)
                            )
                            Text(
                                text = if (filteredExams.isEmpty()) "—" else "$avgPercentage%",
                                style = MaterialTheme.typography.headlineMedium,
                                fontWeight = FontWeight.ExtraBold,
                                color = MaterialTheme.colorScheme.onPrimary
                            )
                            Text(
                                text = "${filteredExams.size} درجة مسجلة",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.85f)
                            )
                        }
                        if (canAdd && students.isNotEmpty()) {
                            OutlinedButton(
                                onClick = { showAddDialog = true },
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.6f)),
                                modifier = Modifier.testTag("exams_header_add_btn")
                            ) {
                                Icon(
                                    Icons.Filled.Add,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onPrimary,
                                    modifier = Modifier.size(18.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text("تسجيل درجة", color = MaterialTheme.colorScheme.onPrimary)
                            }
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

            if (filteredExams.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Filled.Grading,
                        title = "لا توجد درجات مسجلة بعد",
                        subtitle = "سجّل درجات الامتحانات الشهرية أو الاختبارات القصيرة لتظهر تلقائياً للطالب وولي الأمر.",
                        actionLabel = if (canAdd && students.isNotEmpty()) "تسجيل أول درجة" else null,
                        onAction = if (canAdd && students.isNotEmpty()) ({ showAddDialog = true }) else null,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            } else {
                items(filteredExams, key = { it.id }) { exam ->
                    ExamResultCard(
                        exam = exam,
                        showStudentName = true,
                        onDelete = if (canDelete) ({ onDeleteExam(exam.id) }) else null,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            }
        }
    }

    if (showAddDialog) {
        AddExamResultDialog(
            students = students,
            isBusy = isBusy,
            onDismiss = { showAddDialog = false },
            onSave = { stu, title, score, maxScore, dateLabel, notes ->
                onAddExam(stu, title, score, maxScore, dateLabel, notes)
                showAddDialog = false
            }
        )
    }
}

@Composable
private fun AddExamResultDialog(
    students: List<Student>,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onSave: (Student, String, Double, Double, String, String?) -> Unit
) {
    var selectedStudent by remember { mutableStateOf(students.firstOrNull()) }
    var examTitle by remember { mutableStateOf("") }
    var scoreText by remember { mutableStateOf("") }
    var maxScoreText by remember { mutableStateOf("20") }
    var examDateLabel by remember { mutableStateOf(ArabicDateHelper.todayShortDate()) }
    var notes by remember { mutableStateOf("") }

    val parsedScore = scoreText.toDoubleOrNull()
    val parsedMax = maxScoreText.toDoubleOrNull()
    val scoreValid = parsedScore != null && parsedMax != null && parsedMax > 0.0 && parsedScore in 0.0..parsedMax

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تسجيل درجة امتحان") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text(
                    text = "اختر الطالب:",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(students, key = { it.id }) { stu ->
                        FilterChip(
                            selected = selectedStudent?.id == stu.id,
                            onClick = { selectedStudent = stu },
                            label = { Text(stu.fullName, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                            )
                        )
                    }
                }
                OutlinedTextField(
                    value = examTitle,
                    onValueChange = { examTitle = it },
                    label = { Text("اسم الامتحان (مثال: اختبار الوحدة الأولى)") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("exam_title_input")
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = scoreText,
                        onValueChange = { scoreText = it },
                        label = { Text("درجة الطالب") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("exam_score_input")
                    )
                    OutlinedTextField(
                        value = maxScoreText,
                        onValueChange = { maxScoreText = it },
                        label = { Text("النهاية العظمى") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                        singleLine = true,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("exam_max_score_input")
                    )
                }
                if (scoreText.isNotBlank() && !scoreValid) {
                    Text(
                        text = "يجب أن تكون الدرجة بين 0 والنهاية العظمى.",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
                OutlinedTextField(
                    value = examDateLabel,
                    onValueChange = { examDateLabel = it },
                    label = { Text("تاريخ الامتحان") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text("ملاحظات المعلم (اختياري)") },
                    maxLines = 2,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && selectedStudent != null && examTitle.trim().isNotEmpty() && scoreValid,
                onClick = {
                    val stu = selectedStudent ?: return@Button
                    onSave(
                        stu,
                        examTitle.trim(),
                        parsedScore!!,
                        parsedMax!!,
                        examDateLabel.trim(),
                        notes.trim().takeIf { it.isNotEmpty() }
                    )
                },
                modifier = Modifier.testTag("save_exam_button")
            ) {
                Text("حفظ الدرجة")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
fun ExamResultCard(
    exam: ExamResult,
    showStudentName: Boolean,
    onDelete: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val (bgColor, fgColor) = examPerformanceColors(exam.percentage)
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(16.dp)
        ) {
            Row(
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = exam.examTitle,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    val sub = if (showStudentName) {
                        "${exam.studentName} • ${exam.groupName} • ${exam.examDateLabel}"
                    } else {
                        "${exam.groupName} • ${exam.examDateLabel}"
                    }
                    Text(
                        text = sub,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                StatusBadge(
                    text = "${exam.formattedScore()} (${exam.percentage}%)",
                    backgroundColor = bgColor,
                    contentColor = fgColor
                )
                if (onDelete != null) {
                    IconButton(onClick = onDelete) {
                        Icon(
                            Icons.Filled.DeleteOutline,
                            contentDescription = "حذف الدرجة",
                            tint = MaterialTheme.colorScheme.error
                        )
                    }
                }
            }
            LinearProgressIndicator(
                progress = { (exam.percentage / 100f).coerceIn(0f, 1f) },
                color = fgColor,
                trackColor = bgColor,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(7.dp)
                    .clip(RoundedCornerShape(999.dp))
            )
            Row(
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "التقدير: ${exam.gradeLabelArabic}",
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = fgColor
                )
                exam.notes?.takeIf { it.isNotBlank() }?.let { note ->
                    Text(
                        text = note,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

// =========================================================================
// 2. TEACHER / ASSISTANT: WEEKLY CLASS SCHEDULE SHEET
// =========================================================================

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WeeklyScheduleSheet(
    students: List<Student>,
    schedules: List<ClassSchedule>,
    canAdd: Boolean,
    canDelete: Boolean,
    isBusy: Boolean,
    onAddSchedule: (
        groupName: String,
        dayOfWeek: DayOfWeekKey,
        startTime: String,
        endTime: String?,
        location: String?,
        notes: String?
    ) -> Unit,
    onDeleteSchedule: (String) -> Unit,
    onBack: () -> Unit
) {
    BackHandler(onBack = onBack)

    var selectedGroup by remember { mutableStateOf<String?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }

    val groups = remember(students, schedules) {
        (students.map { it.groupName } + schedules.map { it.groupName })
            .filter { it.isNotBlank() && it != "الكل" }
            .distinct()
            .sorted()
    }
    val filtered = remember(schedules, selectedGroup) {
        if (selectedGroup == null) schedules
        else schedules.filter { it.groupName == selectedGroup || it.groupName == "الكل" }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("جدول الحصص الأسبوعي") },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("schedule_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        floatingActionButton = {
            if (canAdd) {
                FloatingActionButton(
                    onClick = { showAddDialog = true },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.testTag("add_schedule_fab")
                ) {
                    Icon(Icons.Filled.Add, contentDescription = "إضافة موعد حصة")
                }
            }
        }
    ) { innerPadding ->
        LazyColumn(
            contentPadding = PaddingValues(
                top = innerPadding.calculateTopPadding() + 8.dp,
                bottom = innerPadding.calculateBottomPadding() + 88.dp
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            if (groups.isNotEmpty()) {
                item {
                    GroupFilterRow(
                        groups = groups,
                        selectedGroup = selectedGroup,
                        onSelectGroup = { selectedGroup = it }
                    )
                }
            }

            if (filtered.isEmpty()) {
                item {
                    EmptyStateCard(
                        icon = Icons.Filled.CalendarMonth,
                        title = "لا توجد مواعيد حصص مضافة بعد",
                        subtitle = "أضف أيام ومواعيد كل مجموعة لتظهر فوراً في بوابة الطلاب وأولياء الأمور.",
                        actionLabel = if (canAdd) "إضافة موعد حصة" else null,
                        onAction = if (canAdd) ({ showAddDialog = true }) else null,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            } else {
                items(filtered, key = { it.id }) { schedule ->
                    ClassScheduleCard(
                        schedule = schedule,
                        onDelete = if (canDelete) ({ onDeleteSchedule(schedule.id) }) else null,
                        modifier = Modifier.padding(horizontal = 16.dp)
                    )
                }
            }
        }
    }

    if (showAddDialog) {
        AddClassScheduleDialog(
            groups = groups,
            isBusy = isBusy,
            onDismiss = { showAddDialog = false },
            onSave = { group, day, start, end, loc, notes ->
                onAddSchedule(group, day, start, end, loc, notes)
                showAddDialog = false
            }
        )
    }
}

@Composable
private fun AddClassScheduleDialog(
    groups: List<String>,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onSave: (String, DayOfWeekKey, String, String?, String?, String?) -> Unit
) {
    val groupChoices = remember(groups) { (groups + "الكل").distinct() }
    var selectedGroup by remember { mutableStateOf(groupChoices.firstOrNull() ?: "") }
    var customGroup by remember { mutableStateOf("") }
    var selectedDay by remember { mutableStateOf(DayOfWeekKey.SAT) }
    var startTime by remember { mutableStateOf("04:00 م") }
    var endTime by remember { mutableStateOf("06:00 م") }
    var location by remember { mutableStateOf("") }
    var notes by remember { mutableStateOf("") }

    val effectiveGroup = if (selectedGroup.isNotBlank()) selectedGroup else customGroup.trim()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("إضافة موعد حصة أسبوعي") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text("المجموعة:", style = MaterialTheme.typography.labelLarge)
                if (groupChoices.isNotEmpty()) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(groupChoices) { grp ->
                            FilterChip(
                                selected = selectedGroup == grp,
                                onClick = { selectedGroup = grp },
                                label = { Text(grp) }
                            )
                        }
                    }
                } else {
                    OutlinedTextField(
                        value = customGroup,
                        onValueChange = { customGroup = it },
                        label = { Text("اسم المجموعة (مثال: جروب 1 أولى ثانوي)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }

                Text("اليوم:", style = MaterialTheme.typography.labelLarge)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(DayOfWeekKey.entries) { day ->
                        FilterChip(
                            selected = selectedDay == day,
                            onClick = { selectedDay = day },
                            label = { Text(day.arabicLabel) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                            )
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = startTime,
                        onValueChange = { startTime = it },
                        label = { Text("من الساعة") },
                        singleLine = true,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("schedule_start_input")
                    )
                    OutlinedTextField(
                        value = endTime,
                        onValueChange = { endTime = it },
                        label = { Text("إلى (اختياري)") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedTextField(
                    value = location,
                    onValueChange = { location = it },
                    label = { Text("المكان / القاعة (اختياري)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text("ملاحظات (اختياري)") },
                    maxLines = 2,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && effectiveGroup.isNotBlank() && startTime.trim().isNotEmpty(),
                onClick = {
                    onSave(
                        effectiveGroup,
                        selectedDay,
                        startTime.trim(),
                        endTime.trim().takeIf { it.isNotEmpty() },
                        location.trim().takeIf { it.isNotEmpty() },
                        notes.trim().takeIf { it.isNotEmpty() }
                    )
                },
                modifier = Modifier.testTag("save_schedule_button")
            ) {
                Text("إضافة للجدول")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
fun ClassScheduleCard(
    schedule: ClassSchedule,
    onDelete: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.padding(14.dp)
        ) {
            Surface(
                color = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier.width(68.dp)
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    modifier = Modifier.padding(vertical = 10.dp, horizontal = 6.dp)
                ) {
                    Text(
                        text = schedule.dayEnum.arabicLabel,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.ExtraBold
                    )
                }
            }

            Column(
                verticalArrangement = Arrangement.spacedBy(4.dp),
                modifier = Modifier.weight(1f)
            ) {
                Text(
                    text = schedule.groupName,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        Icons.Filled.Schedule,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(15.dp)
                    )
                    Spacer(Modifier.width(4.dp))
                    val timeLabel = if (!schedule.endTime.isNullOrBlank()) {
                        "${schedule.startTime} - ${schedule.endTime}"
                    } else {
                        schedule.startTime
                    }
                    Text(
                        text = timeLabel,
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
                schedule.location?.takeIf { it.isNotBlank() }?.let { loc ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(
                            Icons.Filled.LocationOn,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(15.dp)
                        )
                        Spacer(Modifier.width(4.dp))
                        Text(
                            text = loc,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                schedule.notes?.takeIf { it.isNotBlank() }?.let { note ->
                    Text(
                        text = note,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            if (onDelete != null) {
                IconButton(onClick = onDelete) {
                    Icon(
                        Icons.Filled.DeleteOutline,
                        contentDescription = "حذف الموعد",
                        tint = MaterialTheme.colorScheme.error
                    )
                }
            }
        }
    }
}

// =========================================================================
// 3. TEACHER / ASSISTANT: GROUP STUDY MATERIALS & HOMEWORK SHEET
// =========================================================================

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StudyMaterialsSheet(
    students: List<Student>,
    materials: List<StudyMaterial>,
    submissions: List<HomeworkSubmission> = emptyList(),
    canAdd: Boolean,
    canDelete: Boolean,
    isBusy: Boolean,
    onAddMaterial: (
        groupName: String,
        materialType: MaterialType,
        title: String,
        description: String?,
        resourceUrl: String?,
        file: Uri?,
        dueDateLabel: String?,
        onDone: (error: String?) -> Unit
    ) -> Unit,
    onDeleteMaterial: (String) -> Unit,
    onGradeSubmission: (submissionId: String, status: HomeworkStatus, score: Double?, feedback: String?) -> Unit = { _, _, _, _ -> },
    onDeleteSubmission: (String) -> Unit = {},
    onBack: () -> Unit
) {
    BackHandler(onBack = onBack)

    var activeTab by remember { mutableIntStateOf(0) } // 0 = Materials, 1 = Submissions
    var selectedGroup by remember { mutableStateOf<String?>(null) }
    var showAddDialog by remember { mutableStateOf(false) }
    var gradingTarget by remember { mutableStateOf<HomeworkSubmission?>(null) }

    val groups = remember(students, materials, submissions) {
        (students.map { it.groupName } + materials.map { it.groupName } + submissions.map { it.groupName })
            .filter { it.isNotBlank() && it != "الكل" }
            .distinct()
            .sorted()
    }
    val filteredMaterials = remember(materials, selectedGroup) {
        if (selectedGroup == null) materials
        else materials.filter { it.groupName == selectedGroup || it.groupName == "الكل" }
    }
    val filteredSubmissions = remember(submissions, selectedGroup) {
        if (selectedGroup == null) submissions
        else submissions.filter { it.groupName == selectedGroup }
    }
    val pendingReviewCount = remember(submissions) {
        submissions.count { it.statusEnum == HomeworkStatus.SUBMITTED }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("المذكرات والواجبات") },
                navigationIcon = {
                    IconButton(onClick = onBack, modifier = Modifier.testTag("materials_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        floatingActionButton = {
            if (canAdd && activeTab == 0) {
                FloatingActionButton(
                    onClick = { showAddDialog = true },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.testTag("add_material_fab")
                ) {
                    Icon(Icons.Filled.Add, contentDescription = "نشر مذكرة أو واجب")
                }
            }
        }
    ) { innerPadding ->
        LazyColumn(
            contentPadding = PaddingValues(
                top = innerPadding.calculateTopPadding() + 8.dp,
                bottom = innerPadding.calculateBottomPadding() + 88.dp
            ),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            item {
                SingleChoiceSegmentedButtonRow(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp)
                ) {
                    SegmentedButton(
                        selected = activeTab == 0,
                        onClick = { activeTab = 0 },
                        shape = SegmentedButtonDefaults.itemShape(index = 0, count = 2),
                        modifier = Modifier.testTag("materials_tab_list")
                    ) {
                        Text("المحتوى (${materials.size})")
                    }
                    SegmentedButton(
                        selected = activeTab == 1,
                        onClick = { activeTab = 1 },
                        shape = SegmentedButtonDefaults.itemShape(index = 1, count = 2),
                        modifier = Modifier.testTag("materials_tab_submissions")
                    ) {
                        val badge = if (pendingReviewCount > 0) " • $pendingReviewCount بانتظار التقييم" else ""
                        Text("تسليمات الواجبات (${submissions.size})$badge", maxLines = 1, overflow = TextOverflow.Ellipsis)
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

            if (activeTab == 0) {
                if (filteredMaterials.isEmpty()) {
                    item {
                        EmptyStateCard(
                            icon = Icons.AutoMirrored.Filled.MenuBook,
                            title = "لا توجد مذكرات أو واجبات منشورة",
                            subtitle = "شارك المذكرات وروابط الشرح والواجبات لكل مجموعة بشكل معزول وآمن.",
                            actionLabel = if (canAdd) "نشر أول محتوى" else null,
                            onAction = if (canAdd) ({ showAddDialog = true }) else null,
                            modifier = Modifier.padding(horizontal = 16.dp)
                        )
                    }
                } else {
                    items(filteredMaterials, key = { it.id }) { mat ->
                        StudyMaterialCard(
                            material = mat,
                            onDelete = if (canDelete) ({ onDeleteMaterial(mat.id) }) else null,
                            modifier = Modifier.padding(horizontal = 16.dp)
                        )
                    }
                }
            } else {
                if (filteredSubmissions.isEmpty()) {
                    item {
                        EmptyStateCard(
                            icon = Icons.Filled.AssignmentTurnedIn,
                            title = "لا توجد تسليمات واجبات بعد",
                            subtitle = "عندما يسلّم الطلاب حلول الواجبات المنزلية من بوابة الطالب ستظهر هنا لتقييمها وإضافة الملاحظات.",
                            modifier = Modifier.padding(horizontal = 16.dp)
                        )
                    }
                } else {
                    items(filteredSubmissions, key = { it.id }) { sub ->
                        HomeworkSubmissionReviewCard(
                            submission = sub,
                            canGrade = canAdd,
                            canDelete = canDelete,
                            onGradeClick = { gradingTarget = sub },
                            onDelete = { onDeleteSubmission(sub.id) },
                            modifier = Modifier.padding(horizontal = 16.dp)
                        )
                    }
                }
            }
        }
    }

    if (showAddDialog) {
        AddStudyMaterialDialog(
            groups = groups,
            isBusy = isBusy,
            onDismiss = { showAddDialog = false },
            onSave = { grp, type, title, desc, url, file, due, onError ->
                onAddMaterial(grp, type, title, desc, url, file, due) { error ->
                    if (error == null) showAddDialog = false else onError(error)
                }
            }
        )
    }

    gradingTarget?.let { target ->
        GradeHomeworkDialog(
            submission = target,
            isBusy = isBusy,
            onDismiss = { gradingTarget = null },
            onSave = { status, score, feedback ->
                onGradeSubmission(target.id, status, score, feedback)
                gradingTarget = null
            }
        )
    }
}

private fun homeworkStatusColors(status: HomeworkStatus): Pair<Color, Color> = when (status) {
    HomeworkStatus.COMPLETED -> StatusSuccessBg to StatusSuccessFg
    HomeworkStatus.NEEDS_REVISION -> StatusDangerBg to StatusDangerFg
    HomeworkStatus.SUBMITTED -> StatusInfoBg to StatusInfoFg
}

@Composable
private fun HomeworkSubmissionReviewCard(
    submission: HomeworkSubmission,
    canGrade: Boolean,
    canDelete: Boolean,
    onGradeClick: () -> Unit,
    onDelete: () -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val (bgColor, fgColor) = homeworkStatusColors(submission.statusEnum)
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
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
                    Text(
                        text = submission.studentName,
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "${submission.materialTitle} • ${submission.groupName}",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                StatusBadge(
                    text = submission.formattedScore()?.let { "${submission.statusEnum.arabicLabel} ($it)" }
                        ?: submission.statusEnum.arabicLabel,
                    backgroundColor = bgColor,
                    contentColor = fgColor
                )
            }

            submission.submissionNote?.takeIf { it.isNotBlank() }?.let { note ->
                Text(
                    text = "ملاحظة الطالب: $note",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurface
                )
            }

            submission.teacherFeedback?.takeIf { it.isNotBlank() }?.let { fb ->
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "تعليق المعلم: $fb",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }

            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                submission.safeHttpUrl?.let { safeUrl ->
                    OutlinedButton(
                        onClick = { openSafeExternalUrl(context, safeUrl) },
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("عرض الحل", style = MaterialTheme.typography.labelMedium)
                    }
                }
                if (canGrade) {
                    FilledTonalButton(
                        onClick = onGradeClick,
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier
                            .weight(1f)
                            .testTag("grade_submission_${submission.id}")
                    ) {
                        Icon(Icons.Filled.AssignmentTurnedIn, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("تقييم الواجب", style = MaterialTheme.typography.labelMedium)
                    }
                }
                if (canDelete) {
                    IconButton(onClick = onDelete) {
                        Icon(Icons.Filled.DeleteOutline, contentDescription = "حذف التسليم", tint = MaterialTheme.colorScheme.error)
                    }
                }
            }
        }
    }
}

@Composable
private fun GradeHomeworkDialog(
    submission: HomeworkSubmission,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onSave: (HomeworkStatus, Double?, String?) -> Unit
) {
    var selectedStatus by remember {
        mutableStateOf(
            if (submission.statusEnum == HomeworkStatus.NEEDS_REVISION) HomeworkStatus.NEEDS_REVISION
            else HomeworkStatus.COMPLETED
        )
    }
    var scoreText by remember { mutableStateOf(submission.score?.let { if (it % 1.0 == 0.0) it.toLong().toString() else it.toString() } ?: "") }
    var feedback by remember { mutableStateOf(submission.teacherFeedback.orEmpty()) }

    val parsedScore = scoreText.trim().takeIf { it.isNotEmpty() }?.toDoubleOrNull()
    val scoreValid = scoreText.trim().isEmpty() || (parsedScore != null && parsedScore in 0.0..100.0)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تقييم واجب: ${submission.studentName}") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text(
                    text = submission.materialTitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text("حالة التقييم:", style = MaterialTheme.typography.labelLarge)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(HomeworkStatus.COMPLETED, HomeworkStatus.NEEDS_REVISION).forEach { st ->
                        FilterChip(
                            selected = selectedStatus == st,
                            onClick = { selectedStatus = st },
                            label = { Text(st.arabicLabel) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = MaterialTheme.colorScheme.primary,
                                selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                            )
                        )
                    }
                }
                OutlinedTextField(
                    value = scoreText,
                    onValueChange = { scoreText = it },
                    label = { Text("الدرجة من 100 (اختياري)") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    isError = !scoreValid,
                    supportingText = if (!scoreValid) ({ Text("أدخل رقمًا بين 0 و 100") }) else null,
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("grade_homework_score_input")
                )
                OutlinedTextField(
                    value = feedback,
                    onValueChange = { feedback = it },
                    label = { Text("ملاحظة المعلم للطالب وولي الأمر (اختياري)") },
                    maxLines = 3,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("grade_homework_feedback_input")
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && scoreValid,
                onClick = {
                    onSave(
                        selectedStatus,
                        parsedScore,
                        feedback.trim().takeIf { it.isNotEmpty() }
                    )
                },
                modifier = Modifier.testTag("save_homework_grade_button")
            ) {
                Text("حفظ التقييم")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
private fun AddStudyMaterialDialog(
    groups: List<String>,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onSave: (String, MaterialType, String, String?, String?, Uri?, String?, onError: (String) -> Unit) -> Unit
) {
    val groupChoices = remember(groups) { (groups + "الكل").distinct() }
    var selectedGroup by remember { mutableStateOf(groupChoices.firstOrNull() ?: "الكل") }
    var selectedType by remember { mutableStateOf(MaterialType.NOTES_PDF) }
    var title by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var resourceUrl by remember { mutableStateOf("") }
    var dueDateLabel by remember { mutableStateOf("") }

    var file by remember { mutableStateOf<Uri?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { picked ->
        if (picked != null) {
            file = picked
            errorMsg = null
        }
    }

    val cleanUrl = if (file == null) resourceUrl.trim() else ""
    val urlValid = cleanUrl.isEmpty() ||
        cleanUrl.startsWith("https://", ignoreCase = true) ||
        cleanUrl.startsWith("http://", ignoreCase = true)

    AlertDialog(
        onDismissRequest = { if (!isBusy) onDismiss() },
        title = { Text("نشر مذكرة أو واجب للمجموعة") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text("المجموعة المستهدفة:", style = MaterialTheme.typography.labelLarge)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(groupChoices) { grp ->
                        FilterChip(
                            selected = selectedGroup == grp,
                            onClick = { selectedGroup = grp },
                            label = { Text(grp) }
                        )
                    }
                }

                Text("نوع المحتوى:", style = MaterialTheme.typography.labelLarge)
                LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(MaterialType.entries) { type ->
                        FilterChip(
                            selected = selectedType == type,
                            onClick = { selectedType = type },
                            label = { Text(type.arabicLabel) },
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
                    label = { Text("العنوان (مثال: مذكرة الباب الثاني PDF)") },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("material_title_input")
                )
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it },
                    label = { Text("التفاصيل أو المطلوب حله (اختياري)") },
                    maxLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedButton(
                    enabled = !isBusy,
                    onClick = { filePicker.launch(arrayOf("application/pdf", "image/jpeg", "image/png", "image/webp")) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("pick_material_file_button")
                ) {
                    Icon(Icons.Filled.UploadFile, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (file == null) "اختيار ملف PDF أو صورة من الموبايل" else "تغيير الملف")
                }
                file?.let { picked ->
                    val name = remember(picked) { MaterialFiles.displayName(context, picked) }
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Text(
                            text = name,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(enabled = !isBusy, onClick = { file = null; errorMsg = null }) { Text("إزالة") }
                    }
                }
                Text(
                    "PDF لحد 10 ميجابايت، أو صورة (بتتصغّر تلقائي).",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (file == null) OutlinedTextField(
                    value = resourceUrl,
                    onValueChange = { resourceUrl = it },
                    label = { Text("أو رابط الملف أو الفيديو https:// (اختياري)") },
                    singleLine = true,
                    isError = !urlValid,
                    supportingText = if (!urlValid) {
                        { Text("يجب أن يبدأ الرابط بـ https:// أو http:// فقط") }
                    } else null,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("material_url_input")
                )
                OutlinedTextField(
                    value = dueDateLabel,
                    onValueChange = { dueDateLabel = it },
                    label = { Text("موعد التسليم (للواجبات - اختياري)") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                if (isBusy && file != null) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Text("جارٍ رفع الملف...", style = MaterialTheme.typography.bodySmall)
                }
                errorMsg?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && selectedGroup.isNotBlank() && title.trim().isNotEmpty() && urlValid,
                onClick = {
                    errorMsg = null
                    onSave(
                        selectedGroup,
                        selectedType,
                        title.trim(),
                        description.trim().takeIf { it.isNotEmpty() },
                        cleanUrl.takeIf { it.isNotEmpty() },
                        file,
                        dueDateLabel.trim().takeIf { it.isNotEmpty() }
                    ) { errorMsg = it }
                },
                modifier = Modifier.testTag("save_material_button")
            ) {
                Text("نشر للمجموعة")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
fun StudyMaterialCard(
    material: StudyMaterial,
    onDelete: (() -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val (badgeBg, badgeFg) = when (material.typeEnum) {
        MaterialType.NOTES_PDF -> StatusInfoBg to StatusInfoFg
        MaterialType.HOMEWORK -> StatusWarningBg to StatusWarningFg
        MaterialType.VIDEO -> StatusDangerBg to StatusDangerFg
        MaterialType.SUMMARY -> StatusSuccessBg to StatusSuccessFg
        MaterialType.EXAM_MODEL -> MaterialTheme.colorScheme.secondaryContainer to MaterialTheme.colorScheme.onSecondaryContainer
    }

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(16.dp)
        ) {
            Row(
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    StatusBadge(
                        text = material.typeEnum.arabicLabel,
                        backgroundColor = badgeBg,
                        contentColor = badgeFg
                    )
                    Text(
                        text = material.groupName,
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (onDelete != null) {
                    IconButton(onClick = onDelete) {
                        Icon(
                            Icons.Filled.DeleteOutline,
                            contentDescription = "حذف المحتوى",
                            tint = MaterialTheme.colorScheme.error
                        )
                    }
                }
            }

            Text(
                text = material.title,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.onSurface
            )

            material.description?.takeIf { it.isNotBlank() }?.let { desc ->
                Text(
                    text = desc,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }

            Row(
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.fillMaxWidth()
            ) {
                if (!material.dueDateLabel.isNullOrBlank()) {
                    StatusBadge(
                        text = "التسليم: ${material.dueDateLabel}",
                        backgroundColor = StatusWarningBg,
                        contentColor = StatusWarningFg
                    )
                } else {
                    Text(
                        text = "أستاذ ${material.teacherName}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                material.safeHttpUrl?.let { safeUrl ->
                    OutlinedButton(
                        onClick = { openSafeExternalUrl(context, safeUrl) },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier.testTag("open_material_link_${material.id}")
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.OpenInNew,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(Modifier.width(6.dp))
                        Text(if ("firebasestorage." in safeUrl) "فتح الملف" else "فتح الرابط")
                    }
                }
            }
        }
    }
}

// =========================================================================
// 4. REUSABLE STUDENT & GUARDIAN PORTAL SECTIONS
// =========================================================================

@Composable
fun PortalExamsSection(
    exams: List<ExamResult>,
    modifier: Modifier = Modifier
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(
                    Icons.Filled.Grading,
                    contentDescription = null,
                    tint = MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(20.dp)
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    text = "نتائج الامتحانات والدرجات",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.Bold
                )
            }
            if (exams.isNotEmpty()) {
                val avg = exams.map { it.percentage }.average().toInt()
                val (bg, fg) = examPerformanceColors(avg)
                StatusBadge(text = "المتوسط $avg%", backgroundColor = bg, contentColor = fg)
            }
        }

        if (exams.isEmpty()) {
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "لا توجد درجات امتحانات مسجلة حتى الآن.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(14.dp)
                )
            }
        } else {
            exams.take(5).forEach { exam ->
                ExamResultCard(exam = exam, showStudentName = false)
            }
        }
    }
}

@Composable
fun PortalScheduleSection(
    schedules: List<ClassSchedule>,
    modifier: Modifier = Modifier
) {
    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                Icons.Filled.CalendarMonth,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = "جدول الحصص الأسبوعي",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
        }

        if (schedules.isEmpty()) {
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "لم يقم المعلم بإضافة مواعيد حصص لمجموعتك بعد.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(14.dp)
                )
            }
        } else {
            schedules.forEach { schedule ->
                ClassScheduleCard(schedule = schedule)
            }
        }
    }
}

@Composable
fun PortalMaterialsSection(
    materials: List<StudyMaterial>,
    submissions: List<HomeworkSubmission> = emptyList(),
    canSubmit: Boolean = false,
    isBusy: Boolean = false,
    onSubmitHomework: ((StudyMaterial, String?, String?) -> Unit)? = null,
    modifier: Modifier = Modifier
) {
    var submitTarget by remember { mutableStateOf<Pair<StudyMaterial, HomeworkSubmission?>?>(null) }
    val submissionByMaterial = remember(submissions) {
        submissions.associateBy { it.materialId }
    }

    Column(
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                Icons.AutoMirrored.Filled.MenuBook,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
                modifier = Modifier.size(20.dp)
            )
            Spacer(Modifier.width(6.dp))
            Text(
                text = "المذكرات والواجبات",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
        }

        if (materials.isEmpty()) {
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.surfaceContainerLow,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(
                    text = "لا توجد مذكرات أو واجبات منشورة لمجموعتك حالياً.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(14.dp)
                )
            }
        } else {
            materials.take(8).forEach { mat ->
                val existingSub = submissionByMaterial[mat.id]
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    StudyMaterialCard(material = mat)
                    if (mat.typeEnum == MaterialType.HOMEWORK) {
                        Surface(
                            shape = MaterialTheme.shapes.medium,
                            color = MaterialTheme.colorScheme.surfaceContainerLow,
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.padding(12.dp)
                            ) {
                                Row(
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        text = "حالة تسليم الواجب:",
                                        style = MaterialTheme.typography.labelLarge,
                                        fontWeight = FontWeight.Bold
                                    )
                                    if (existingSub != null) {
                                        val (bg, fg) = homeworkStatusColors(existingSub.statusEnum)
                                        StatusBadge(
                                            text = existingSub.formattedScore()?.let { "${existingSub.statusEnum.arabicLabel} ($it)" }
                                                ?: existingSub.statusEnum.arabicLabel,
                                            backgroundColor = bg,
                                            contentColor = fg
                                        )
                                    } else {
                                        StatusBadge(
                                            text = "لم يُسلّم بعد",
                                            backgroundColor = StatusWarningBg,
                                            contentColor = StatusWarningFg
                                        )
                                    }
                                }

                                existingSub?.teacherFeedback?.takeIf { it.isNotBlank() }?.let { fb ->
                                    Text(
                                        text = "ملاحظة المعلم: $fb",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                }

                                if (canSubmit && onSubmitHomework != null) {
                                    FilledTonalButton(
                                        enabled = !isBusy,
                                        onClick = { submitTarget = mat to existingSub },
                                        shape = MaterialTheme.shapes.small,
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .testTag("submit_homework_btn_${mat.id}")
                                    ) {
                                        Icon(Icons.Filled.UploadFile, contentDescription = null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text(
                                            text = if (existingSub == null) "تسليم الواجب" else "تحديث تسليم الواجب",
                                            style = MaterialTheme.typography.labelLarge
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

    submitTarget?.let { (mat, existingSub) ->
        SubmitHomeworkDialog(
            material = mat,
            existingSubmission = existingSub,
            isBusy = isBusy,
            onDismiss = { submitTarget = null },
            onSubmit = { note, url ->
                onSubmitHomework?.invoke(mat, note, url)
                submitTarget = null
            }
        )
    }
}

@Composable
private fun SubmitHomeworkDialog(
    material: StudyMaterial,
    existingSubmission: HomeworkSubmission?,
    isBusy: Boolean,
    onDismiss: () -> Unit,
    onSubmit: (String?, String?) -> Unit
) {
    var note by remember { mutableStateOf(existingSubmission?.submissionNote.orEmpty()) }
    var url by remember { mutableStateOf(existingSubmission?.submissionUrl.orEmpty()) }

    val cleanUrl = url.trim()
    val urlValid = cleanUrl.isEmpty() ||
        cleanUrl.startsWith("https://", ignoreCase = true) ||
        cleanUrl.startsWith("http://", ignoreCase = true)
    val hasContent = note.trim().isNotEmpty() || cleanUrl.isNotEmpty()

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تسليم واجب: ${material.title}") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                OutlinedTextField(
                    value = note,
                    onValueChange = { note = it },
                    label = { Text("ملخص الحل أو ملاحظة للمعلم") },
                    maxLines = 4,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("homework_note_input")
                )
                OutlinedTextField(
                    value = url,
                    onValueChange = { url = it },
                    label = { Text("رابط الحل / Google Drive https:// (اختياري)") },
                    singleLine = true,
                    isError = !urlValid,
                    supportingText = if (!urlValid) ({ Text("يجب أن يبدأ الرابط بـ https:// أو http:// فقط") }) else null,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("homework_url_input")
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && hasContent && urlValid,
                onClick = {
                    onSubmit(
                        note.trim().takeIf { it.isNotEmpty() },
                        cleanUrl.takeIf { it.isNotEmpty() }
                    )
                },
                modifier = Modifier.testTag("confirm_submit_homework_button")
            ) {
                Text("إرسال للمعلم")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

