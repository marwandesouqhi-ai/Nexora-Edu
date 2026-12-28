package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Publish
import androidx.compose.material.icons.filled.VideoCall
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.nexora.edu.data.AcademicRepository
import com.nexora.edu.data.EssayGrading
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.ExamAttempt
import com.nexora.edu.data.ExamNumbers
import com.nexora.edu.data.ImportedQuestion
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.GeneratedExam
import com.nexora.edu.data.LessonAttendanceLog
import com.nexora.edu.data.OnlineLesson
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.QuestionBankItem
import com.nexora.edu.data.Student
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.util.ExamExcel
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OnlineLessonsSheet(
    teacherId: String,
    availableGroups: List<String>,
    canDelete: Boolean,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var lessons by remember { mutableStateOf<List<OnlineLesson>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var showCreate by remember { mutableStateOf(false) }
    var activeLogsLesson by remember { mutableStateOf<OnlineLesson?>(null) }
    var logs by remember { mutableStateOf<List<LessonAttendanceLog>>(emptyList()) }

    fun reload() {
        scope.launch {
            loading = true
            lessons = repo.fetchOnlineLessons(teacherId)
            loading = false
        }
    }
    LaunchedEffect(teacherId) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الحصص الأونلاين") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
                actions = { IconButton(onClick = { showCreate = true }) { Icon(Icons.Filled.Add, "إضافة حصة") } }
            )
        }
    ) { pad ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { CircularProgressIndicator() }
        } else if (lessons.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Icon(Icons.Filled.VideoCall, null, Modifier.size(48.dp), tint = MaterialTheme.colorScheme.primary)
                    Text("لا توجد حصص أونلاين بعد")
                    Button(onClick = { showCreate = true }) { Text("إضافة أول حصة أونلاين") }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(lessons, key = { it.id }) { l ->
                    Card(
                        shape = MaterialTheme.shapes.large,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(l.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                    Text("${l.provider} • ${if (l.type == "LIVE") "مباشر" else "مسجل"} • ${l.groupId}", style = MaterialTheme.typography.bodySmall)
                                    if (l.requiresActiveSubscription) {
                                        Text("محمي باشتراك فعال", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                    }
                                }
                                if (canDelete) IconButton(onClick = {
                                    scope.launch {
                                        runCatching { repo.deleteOnlineLesson(l.id) }
                                            .onSuccess { onToast("تم حذف الحصة"); reload() }
                                            .onFailure { onToast(it.localizedMessage ?: "تعذر الحذف") }
                                    }
                                }) { Icon(Icons.Filled.Delete, "حذف", tint = MaterialTheme.colorScheme.error) }
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { repo.notifyLessonLive(l.id) }
                                                .onSuccess { onToast("تم إرسال إشعار البث المباشر") }
                                                .onFailure { onToast(it.localizedMessage ?: "تعذر الإرسال") }
                                        }
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Filled.NotificationsActive, null, Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("إشعار")
                                }
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            runCatching { repo.generateLessonCode(l.id) }
                                                .onSuccess { (code, _) -> onToast("كود الحضور: $code") }
                                                .onFailure { onToast(it.localizedMessage ?: "تعذر التوليد") }
                                        }
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Icon(Icons.Filled.Key, null, Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("كود حضور")
                                }
                                OutlinedButton(
                                    onClick = {
                                        activeLogsLesson = l
                                        scope.launch { logs = repo.fetchLessonAttendanceLogs(teacherId, l.id) }
                                    },
                                    modifier = Modifier.weight(1f)
                                ) { Text("الحضور (${l.attendanceCount})") }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreate) {
        var title by remember { mutableStateOf("") }
        var groupId by remember { mutableStateOf("ALL") }
        var type by remember { mutableStateOf("LIVE") }
        var provider by remember { mutableStateOf("JITSI") }
        var url by remember { mutableStateOf("https://meet.jit.si/Nexora${teacherId.take(6)}${System.currentTimeMillis().toString(36)}") }
        var requireSub by remember { mutableStateOf(false) }
        var notes by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showCreate = false },
            title = { Text("إضافة حصة أونلاين") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it }, label = { Text("عنوان الحصة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("LIVE" to "مباشر", "RECORDED" to "مسجل").forEach { (k, label) ->
                            FilterChip(selected = type == k, onClick = { type = k }, label = { Text(label) })
                        }
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        listOf("YOUTUBE", "JITSI", "ZOOM", "GOOGLE_MEET").forEach { p ->
                            FilterChip(selected = provider == p, onClick = {
                                provider = p
                                if (p == "JITSI") {
                                    url = "https://meet.jit.si/Nexora${teacherId.take(6)}${System.currentTimeMillis().toString(36)}"
                                }
                            }, label = { Text(p.take(6)) })
                        }
                    }
                    OutlinedTextField(url, { url = it }, label = { Text("الرابط (https://...)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(groupId, { groupId = it }, label = { Text("المجموعة (أو ALL للجميع)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text("يتطلب اشتراكاً فعالاً", style = MaterialTheme.typography.bodySmall)
                        Switch(checked = requireSub, onCheckedChange = { requireSub = it })
                    }
                    OutlinedTextField(notes, { notes = it }, label = { Text("ملاحظات") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(enabled = title.isNotBlank() && url.startsWith("https://"), onClick = {
                    scope.launch {
                        runCatching {
                            repo.saveOnlineLesson(
                                OnlineLesson(
                                    teacherId = teacherId,
                                    title = title,
                                    groupId = groupId.ifBlank { availableGroups.firstOrNull() ?: "ALL" },
                                    type = type,
                                    provider = provider,
                                    url = url,
                                    requiresActiveSubscription = requireSub,
                                    notes = notes
                                )
                            )
                        }.onSuccess { showCreate = false; onToast("تم حفظ الحصة"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر الحفظ") }
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(onClick = { showCreate = false }) { Text("إلغاء") } }
        )
    }

    if (activeLogsLesson != null) {
        AlertDialog(
            onDismissRequest = { activeLogsLesson = null },
            title = { Text("حضور: ${activeLogsLesson!!.title}") },
            text = {
                if (logs.isEmpty()) Text("لا يوجد طلاب سجلوا الدخول بعد")
                else Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    logs.take(30).forEach { log ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column {
                                Text(log.studentName, fontWeight = FontWeight.Bold)
                                Text("${log.minutes} د • ${log.presence}", style = MaterialTheme.typography.labelSmall)
                            }
                            TextButton(onClick = {
                                val next = if (log.presence == "PRESENT") "ABSENT" else "PRESENT"
                                scope.launch {
                                    runCatching { repo.overrideLessonAttendance(activeLogsLesson!!.id, log.studentId, next) }
                                        .onSuccess {
                                            logs = repo.fetchLessonAttendanceLogs(teacherId, activeLogsLesson!!.id)
                                            onToast("تم تحديث الحالة")
                                        }
                                }
                            }) { Text(if (log.presence == "PRESENT") "تعيين غياب" else "تعيين حاضر") }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { activeLogsLesson = null }) { Text("إغلاق") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OnlineExamsAndBankSheet(
    teacherId: String,
    defaultSubject: String,
    availableGroups: List<String>,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var tab by remember { mutableIntStateOf(0) }
    var questions by remember { mutableStateOf<List<QuestionBankItem>>(emptyList()) }
    var exams by remember { mutableStateOf<List<GeneratedExam>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var showAddQuestion by remember { mutableStateOf(false) }
    var showCreateExam by remember { mutableStateOf(false) }
    var attemptsExam by remember { mutableStateOf<GeneratedExam?>(null) }
    var attempts by remember { mutableStateOf<List<ExamAttempt>>(emptyList()) }

    fun reload() {
        scope.launch {
            loading = true
            runCatching {
                questions = repo.fetchQuestionBank(teacherId)
                exams = repo.fetchGeneratedExams(teacherId)
            }.onFailure { onToast("تعذر تحميل الأسئلة والامتحانات، راجع الإنترنت وافتح الشاشة تاني") }
            loading = false
        }
    }
    LaunchedEffect(teacherId) { reload() }

    var addMenu by remember { mutableStateOf(false) }
    var paperExam by remember { mutableStateOf(false) }
    var importFrom by remember { mutableStateOf<ImportSource?>(null) }
    var deleteExam by remember { mutableStateOf<GeneratedExam?>(null) }

    if (paperExam) {
        BubbleSheetExamScreen(
            teacherId = teacherId,
            subject = defaultSubject,
            groups = availableGroups,
            onClose = { paperExam = false },
            onSaved = { paperExam = false; tab = 1; reload() },
            onToast = onToast
        )
        return
    }
    importFrom?.let { source ->
        QuestionImportScreen(
            source = source,
            teacherId = teacherId,
            subject = defaultSubject,
            groups = availableGroups,
            onClose = { importFrom = null },
            onSaved = { madeExam -> importFrom = null; tab = if (madeExam) 1 else 0; reload() },
            onToast = onToast
        )
        return
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("بنك الأسئلة والامتحانات الأونلاين") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
                actions = {
                    IconButton(onClick = { addMenu = true }) { Icon(Icons.Filled.Add, "إضافة") }
                    DropdownMenu(expanded = addMenu, onDismissRequest = { addMenu = false }) {
                        val choices = listOf<Pair<String, () -> Unit>>(
                            "سؤال جديد" to { showAddQuestion = true },
                            "امتحان من بنك الأسئلة" to { showCreateExam = true },
                            "امتحان PDF أو صور" to { paperExam = true },
                            "أسئلة من ملف Excel" to { importFrom = ImportSource.EXCEL },
                            "أسئلة من Google Forms" to { importFrom = ImportSource.GOOGLE_FORM }
                        )
                        choices.forEach { (label, open) ->
                            DropdownMenuItem(text = { Text(label) }, onClick = { addMenu = false; open() })
                        }
                    }
                }
            )
        }
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            TabRow(selectedTabIndex = tab) {
                Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("بنك الأسئلة (${questions.size})") })
                Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("الامتحانات (${exams.size})") })
            }
            if (loading) {
                Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
            } else if (tab == 0) {
                LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(questions, key = { it.id }) { q ->
                        Card(
                            shape = MaterialTheme.shapes.medium,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(q.prompt, fontWeight = FontWeight.Bold)
                                    Text("${ImportedQuestion.TYPE_LABELS[q.type] ?: q.type} • ${mapOf("easy" to "سهل", "hard" to "صعب")[q.difficulty] ?: "متوسط"} • ${PaymentRules.formatAmount(q.points)} درجة", style = MaterialTheme.typography.labelSmall)
                                }
                                IconButton(onClick = {
                                    scope.launch {
                                        runCatching { repo.deleteQuestion(q.id) }
                                            .onSuccess { onToast("تم حذف السؤال"); reload() }
                                            .onFailure { onToast("تعذر حذف السؤال، حاول تاني") }
                                    }
                                }) { Icon(Icons.Filled.Delete, null, tint = MaterialTheme.colorScheme.error) }
                            }
                        }
                    }
                }
            } else {
                LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(exams, key = { it.id }) { ex ->
                        Card(
                            shape = MaterialTheme.shapes.medium,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Column(Modifier.weight(1f)) {
                                        Text(ex.title, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                                        Text("${ex.questionCount} سؤال • ${ex.durationMinutes?.let { "$it د" } ?: "المدة الافتراضية"} • ${if (ex.published) "منشور" else "مسودة"}", style = MaterialTheme.typography.bodySmall)
                                    }
                                    Switch(checked = ex.published, onCheckedChange = { pub ->
                                        scope.launch {
                                            runCatching {
                                                repo.updateGeneratedExamPublish(ex.id, pub, ex.showResultsMode, ex.showCorrectAnswers, ex.antiCheatEnabled, ex.maxViolations)
                                            }.onSuccess { onToast(if (pub) "تم نشر الامتحان" else "تم إخفاء الامتحان"); reload() }
                                                .onFailure { onToast("تعذر تغيير حالة النشر، حاول تاني") }
                                        }
                                    })
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedButton(onClick = {
                                        attemptsExam = ex
                                        scope.launch { attempts = repo.fetchExamAttempts(teacherId, ex.id) }
                                    }, modifier = Modifier.weight(1f)) { Text("المحاولات") }
                                    Button(onClick = {
                                        scope.launch {
                                            runCatching { repo.publishExamResults(ex.id) }
                                                .onSuccess { n -> onToast("تم نشر $n نتيجة") }
                                                .onFailure { onToast(it.localizedMessage ?: "تعذر النشر") }
                                        }
                                    }, modifier = Modifier.weight(1f)) {
                                        Icon(Icons.Filled.Publish, null, Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("نشر النتائج")
                                    }
                                    IconButton(onClick = { deleteExam = ex }) {
                                        Icon(Icons.Filled.Delete, "حذف الامتحان", tint = MaterialTheme.colorScheme.error)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    deleteExam?.let { exam ->
        AlertDialog(
            onDismissRequest = { deleteExam = null },
            title = { Text("حذف الامتحان؟") },
            text = { Text("هيتحذف «${exam.title}» ومش هيظهر للطلاب، ومش هينفع ترجعه.") },
            confirmButton = {
                TextButton(onClick = {
                    deleteExam = null
                    scope.launch {
                        runCatching { repo.deleteGeneratedExam(exam) }
                            .onSuccess { onToast("تم حذف الامتحان"); reload() }
                            .onFailure { onToast("تعذر حذف الامتحان، حاول تاني") }
                    }
                }) { Text("حذف", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = { TextButton(onClick = { deleteExam = null }) { Text("إلغاء") } }
        )
    }

    if (showAddQuestion) {
        var prompt by remember { mutableStateOf("") }
        var type by remember { mutableStateOf("mcq") }
        var optA by remember { mutableStateOf("") }
        var optB by remember { mutableStateOf("") }
        var optC by remember { mutableStateOf("") }
        var optD by remember { mutableStateOf("") }
        var correct by remember { mutableStateOf("") }
        var pointsText by remember { mutableStateOf("1") }
        var problem by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { showAddQuestion = false },
            title = { Text("سؤال جديد لبنك الأسئلة") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        listOf("mcq" to "اختيار", "tf" to "صح/خطأ", "short_answer" to "أكمل", "essay" to "مقالي").forEach { (k, label) ->
                            FilterChip(selected = type == k, onClick = { type = k }, label = { Text(label) })
                        }
                    }
                    OutlinedTextField(prompt, { prompt = it }, label = { Text("نص السؤال") }, modifier = Modifier.fillMaxWidth())
                    if (type == "mcq") {
                        OutlinedTextField(optA, { optA = it }, label = { Text("اختيار أ") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(optB, { optB = it }, label = { Text("اختيار ب") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(optC, { optC = it }, label = { Text("اختيار ج") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(optD, { optD = it }, label = { Text("اختيار د") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    }
                    OutlinedTextField(correct, { correct = it }, label = { Text(when (type) { "tf" -> "صح أو خطأ"; "mcq" -> "الإجابة الصحيحة: أ أو ب أو ج أو د"; "essay" -> "إجابة نموذجية (اختياري)"; else -> "الإجابة الصحيحة" }) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(pointsText, { pointsText = it }, label = { Text("الدرجة") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal), singleLine = true, modifier = Modifier.fillMaxWidth())
                    problem?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                }
            },
            confirmButton = {
                Button(enabled = prompt.isNotBlank(), onClick = {
                    val checked = ExamExcel.question(0, type, prompt, listOf(optA, optB, optC, optD), correct, pointsText = pointsText)
                    problem = checked.errors.firstOrNull()
                    if (problem == null) scope.launch {
                        runCatching {
                            repo.saveQuestion(
                                QuestionBankItem(
                                    teacherId = teacherId,
                                    subject = defaultSubject,
                                    topic = "عام",
                                    type = type,
                                    prompt = checked.prompt,
                                    options = checked.options,
                                    correctAnswer = checked.correctAnswer,
                                    points = checked.points
                                )
                            )
                        }.onSuccess { showAddQuestion = false; onToast("تم حفظ السؤال"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر الحفظ") }
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(onClick = { showAddQuestion = false }) { Text("إلغاء") } }
        )
    }

    if (showCreateExam) {
        var title by remember { mutableStateOf("") }
        var duration by remember { mutableStateOf("30") }
        var group by remember { mutableStateOf(availableGroups.firstOrNull().orEmpty()) }
        val selected = remember { mutableStateMapOf<String, Boolean>() }
        AlertDialog(
            onDismissRequest = { showCreateExam = false },
            title = { Text("إنشاء امتحان أونلاين") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it }, label = { Text("عنوان الامتحان") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(duration, { duration = it }, label = { Text("المدة بالدقائق") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(group, { group = it }, label = { Text("المجموعة (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Text("اختر الأسئلة من البنك (${selected.count { it.value }}):", style = MaterialTheme.typography.labelMedium)
                    LazyColumn(Modifier.heightIn(max = 260.dp)) {
                        items(questions, key = { it.id }) { q ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = selected[q.id] == true, onCheckedChange = { selected[q.id] = it })
                                Text(q.prompt.take(60), style = MaterialTheme.typography.bodySmall)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                val chosen = questions.filter { selected[it.id] == true }
                var creating by remember { mutableStateOf(false) }
                Button(enabled = !creating && title.isNotBlank() && chosen.size in 1..200 && ExamNumbers.durationProblem(duration) == null, onClick = {
                    creating = true
                    scope.launch {
                        runCatching {
                            repo.createGeneratedExam(
                                GeneratedExam(
                                    teacherId = teacherId,
                                    title = title,
                                    subject = defaultSubject,
                                    group = group.takeIf { it.isNotBlank() },
                                    questionIds = chosen.map { it.id },
                                    totalPoints = chosen.sumOf { it.points },
                                    durationMinutes = ExamNumbers.minutes(duration)
                                )
                            )
                        }.onSuccess { sent ->
                            showCreateExam = false
                            onToast(if (sent) "تم إنشاء الامتحان" else WAITING_FOR_INTERNET)
                            reload()
                        }.onFailure { onToast(it.localizedMessage ?: "تعذر الإنشاء") }
                        creating = false
                    }
                }) { Text("إنشاء") }
            },
            dismissButton = { TextButton(onClick = { showCreateExam = false }) { Text("إلغاء") } }
        )
    }

    if (attemptsExam != null) {
        AlertDialog(
            onDismissRequest = { attemptsExam = null },
            title = { Text("محاولات: ${attemptsExam!!.title}") },
            text = {
                if (attempts.isEmpty()) Text("لا توجد محاولات بعد")
                else LazyColumn(
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.heightIn(max = 480.dp)
                ) {
                    // the ones waiting for a mark come first
                    items(attempts.sortedByDescending { it.pendingManualGrading }, key = { it.id }) { a ->
                        ExamAttemptRow(a) { essayScore ->
                            runCatching { repo.approveExamAttempt(a.id, essayScore) }
                                .onSuccess {
                                    onToast("تم اعتماد درجة المقالي")
                                    attemptsExam?.let { exam -> attempts = repo.fetchExamAttempts(teacherId, exam.id) }
                                }
                                .onFailure { onToast(it.localizedMessage ?: "تعذر اعتماد الدرجة") }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { attemptsExam = null }) { Text("إغلاق") } }
        )
    }
}

/** One student's attempt: the essay answers to read, and the mark the teacher gives for them. */
@Composable
private fun ExamAttemptRow(attempt: ExamAttempt, onApprove: suspend (Double) -> Unit) {
    val scope = rememberCoroutineScope()
    var scoreText by remember(attempt.id) { mutableStateOf("") }
    var busy by remember(attempt.id) { mutableStateOf(false) }
    val score = EssayGrading.parseScore(scoreText, attempt.essayMax)
    val maxLabel = PaymentRules.formatAmount(attempt.essayMax)

    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
        Text(attempt.studentName, fontWeight = FontWeight.Bold)
        Text(
            "${PaymentRules.formatAmount(attempt.score)}/${PaymentRules.formatAmount(attempt.maxScore)} • مخالفات: ${attempt.violationsCount}",
            style = MaterialTheme.typography.labelSmall
        )
        if (attempt.status != "submitted") return@Column
        attempt.essays.forEach { q ->
            Text("${q.prompt} (${PaymentRules.formatAmount(q.points)} درجة)", style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold)
            if (ParityUtils.isSafeHttpsUrl(q.imageUrl)) {
                AsyncImage(model = q.imageUrl, contentDescription = "صورة السؤال", modifier = Modifier.fillMaxWidth().heightIn(max = 160.dp))
            }
            Text(q.answer.ifBlank { "الطالب لم يكتب إجابة." }, style = MaterialTheme.typography.bodyMedium)
            if (q.modelAnswer.isNotBlank()) {
                Text("الإجابة النموذجية: ${q.modelAnswer}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        if (attempt.pendingManualGrading) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    value = scoreText,
                    onValueChange = { scoreText = it },
                    label = { Text("المقالي من $maxLabel") },
                    isError = scoreText.isNotBlank() && score == null,
                    supportingText = if (scoreText.isNotBlank() && score == null) {
                        { Text("اكتب درجة من 0 إلى $maxLabel") }
                    } else null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier.weight(1f)
                )
                TextButton(
                    enabled = !busy && score != null,
                    onClick = {
                        val mark = score ?: return@TextButton
                        busy = true
                        scope.launch {
                            onApprove(mark)
                            busy = false
                        }
                    }
                ) { Text("اعتماد") }
            }
        }
        HorizontalDivider()
    }
}

/**
 * Bulk paper-exam grading modal mirroring web-teacher/src/components/addons/BulkGradingModal.tsx.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BulkGradingModal(
    teacherId: String,
    students: List<Student>,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val academicRepo = remember(context) { AcademicRepository(FirestoreProvider.getInstance(context)) }
    val scope = rememberCoroutineScope()
    var examTitle by remember { mutableStateOf("") }
    var maxScoreText by remember { mutableStateOf("20") }
    val scores = remember { mutableStateMapOf<String, String>() }
    var busy by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الرصد الجماعي للدرجات") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
                actions = {
                    Button(
                        enabled = !busy && examTitle.isNotBlank() && scores.values.any { it.toDoubleOrNull() != null },
                        onClick = {
                            val maxS = maxScoreText.toDoubleOrNull() ?: 20.0
                            val today = ParityUtils.cairoTodayDateKey()
                            busy = true
                            scope.launch {
                                var count = 0
                                students.forEach { s ->
                                    val sc = scores[s.id]?.toDoubleOrNull() ?: return@forEach
                                    academicRepo.addExamResult(
                                        teacherId = teacherId,
                                        student = s,
                                        examTitle = examTitle.trim(),
                                        score = sc.coerceIn(0.0, maxS),
                                        maxScore = maxS,
                                        examDateLabel = today,
                                        notes = null
                                    ).onSuccess { count++ }
                                }
                                busy = false
                                onToast("تم رصد $count درجة بنجاح")
                                onClose()
                            }
                        }
                    ) {
                        Icon(Icons.Filled.Check, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("حفظ الكل")
                    }
                }
            )
        }
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(examTitle, { examTitle = it }, label = { Text("اسم الامتحان") }, singleLine = true, modifier = Modifier.weight(2f))
                OutlinedTextField(maxScoreText, { maxScoreText = it }, label = { Text("النهاية") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
            }
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(students, key = { it.id }) { s ->
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
                        Column(Modifier.weight(1f)) {
                            Text(s.fullName, fontWeight = FontWeight.Bold)
                            Text(s.groupName, style = MaterialTheme.typography.labelSmall)
                        }
                        OutlinedTextField(
                            value = scores[s.id].orEmpty(),
                            onValueChange = { scores[s.id] = it },
                            label = { Text("الدرجة") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                            singleLine = true,
                            modifier = Modifier.width(100.dp)
                        )
                    }
                }
            }
        }
    }
}
