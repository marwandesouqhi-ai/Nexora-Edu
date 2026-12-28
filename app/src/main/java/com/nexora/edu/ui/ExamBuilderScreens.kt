package com.nexora.edu.ui

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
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
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.nexora.edu.data.CloudFunctionCallException
import com.nexora.edu.data.CloudFunctionsClient
import com.nexora.edu.data.ExamInfo
import com.nexora.edu.data.ExamNumbers
import com.nexora.edu.data.GoogleFormDraft
import com.nexora.edu.data.ImportInfo
import com.nexora.edu.data.ImportedQuestion
import com.nexora.edu.data.MaterialFiles
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.SheetExam
import com.nexora.edu.data.SheetPage
import com.nexora.edu.data.StorageHelper
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.util.ExamExcel
import com.nexora.edu.util.ExcelExportHelper
import com.nexora.edu.util.GoogleFormPicker
import com.nexora.edu.util.XlsxException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer

private const val ALL_GROUPS = "كل المجموعات"
private const val XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

/** Our own messages are written for the teacher; anything else gets [fallback]. */
private fun teacherMessage(e: Throwable, fallback: String): String = when (e) {
    is XlsxException, is IllegalArgumentException, is IllegalStateException, is CloudFunctionCallException ->
        e.message?.takeIf { m -> m.any { it in '\u0600'..'\u06FF' } } ?: fallback
    else -> fallback
}

/** The save is on the phone and not on the server yet. Said clearly, so the teacher does not save it twice. */
internal const val WAITING_FOR_INTERNET = "النت ضعيف. الحفظ متسجل على الموبايل وهيتبعت لوحده لما النت يرجع، ما تعيدش الحفظ"

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun GroupPicker(groups: List<String>, value: String?, onPick: (String?) -> Unit, modifier: Modifier = Modifier) {
    var open by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(expanded = open, onExpandedChange = { open = it }, modifier = modifier) {
        OutlinedTextField(
            value = value ?: ALL_GROUPS,
            onValueChange = {},
            readOnly = true,
            singleLine = true,
            label = { Text("المجموعة") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = open) },
            modifier = Modifier.menuAnchor(MenuAnchorType.PrimaryNotEditable).fillMaxWidth()
        )
        ExposedDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            (listOf<String?>(null) + groups).forEach { g ->
                DropdownMenuItem(text = { Text(g ?: ALL_GROUPS) }, onClick = { onPick(g); open = false })
            }
        }
    }
}

@Composable
private fun NumberField(value: String, onChange: (String) -> Unit, label: String, modifier: Modifier, isError: Boolean = false) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        label = { Text(label) },
        isError = isError,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        modifier = modifier
    )
}

/** Teacher side of the paper exam: the pages first, then the answer key. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BubbleSheetExamScreen(
    teacherId: String,
    subject: String,
    groups: List<String>,
    onClose: () -> Unit,
    onSaved: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var step by remember { mutableIntStateOf(1) }
    var title by remember { mutableStateOf("") }
    var group by remember { mutableStateOf<String?>(null) }
    var duration by remember { mutableStateOf("60") }
    var usePdf by remember { mutableStateOf(false) }
    var pages by remember { mutableStateOf<List<SheetPage>>(emptyList()) }
    var pdf by remember { mutableStateOf<SheetPage?>(null) }
    var countText by remember { mutableStateOf("20") }
    var optionCount by remember { mutableIntStateOf(4) }
    var defaultPoints by remember { mutableStateOf("1") }
    var rows by remember { mutableStateOf(SheetExam.resize(emptyList(), 20, "1")) }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    val pickImages = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
        if (uris.isEmpty()) return@rememberLauncherForActivityResult
        working = true
        error = null
        scope.launch {
            try {
                for (uri in uris) {
                    require(pages.size < SheetExam.MAX_PAGES) { "الحد الأقصى ${SheetExam.MAX_PAGES} صفحة" }
                    val bytes = StorageHelper.compressToWebp(context, uri, maxBytes = 300 * 1024)
                    pages = pages + SheetPage(MaterialFiles.displayName(context, uri), bytes, "image/webp")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = teacherMessage(e, "تعذر معالجة الصور")
            }
            working = false
        }
    }
    val pickPdf = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        working = true
        error = null
        scope.launch {
            try {
                pdf = SheetPage(MaterialFiles.displayName(context, uri), MaterialFiles.readPdf(context, uri, SheetExam.MAX_PDF_BYTES), "application/pdf")
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = teacherMessage(e, "تعذر قراءة ملف PDF")
            }
            working = false
        }
    }

    fun back() {
        if (working) return
        error = null
        if (step == 2) step = 1 else onClose()
    }

    fun next() {
        error = when {
            title.isBlank() -> "اكتب عنوان الامتحان"
            ExamNumbers.durationProblem(duration) != null -> ExamNumbers.durationProblem(duration)
            usePdf && pdf == null -> "ارفع ملف PDF"
            !usePdf && pages.isEmpty() -> "ارفع صور الأسئلة"
            else -> null
        }
        if (error == null) step = 2
    }

    fun save() {
        error = if (SheetExam.count(countText) == null) "عدد الأسئلة من 1 إلى ${SheetExam.MAX_ITEMS}" else SheetExam.problem(rows)
        if (error != null || working) return
        working = true
        scope.launch {
            try {
                val sent = repo.createSheetExam(
                    teacherId = teacherId,
                    info = ExamInfo(title, group, ExamNumbers.minutes(duration)),
                    subject = subject,
                    pages = if (usePdf) listOfNotNull(pdf) else pages,
                    rows = rows,
                    optionCount = optionCount
                )
                onToast(if (sent) "تم حفظ الامتحان. شغّل مفتاح النشر علشان يظهر للطلاب" else WAITING_FOR_INTERNET)
                onSaved()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                error = teacherMessage(e, "تعذر حفظ الامتحان، راجع الإنترنت وأعد المحاولة")
            }
            working = false
        }
    }

    BackHandler { back() }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (step == 1) "امتحان PDF أو صور: الملفات" else "مفتاح الإجابة") },
                navigationIcon = { IconButton(onClick = ::back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "رجوع") } }
            )
        },
        bottomBar = {
            Surface(tonalElevation = 3.dp) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (working) LinearProgressIndicator(Modifier.fillMaxWidth())
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold) }
                    if (step == 2) {
                        Text(
                            "المجموع: ${PaymentRules.formatAmount(SheetExam.total(rows))} درجة • بلا إجابة: ${rows.count { it.correct.isEmpty() }}",
                            style = MaterialTheme.typography.labelMedium
                        )
                    }
                    Button(enabled = !working, onClick = { if (step == 1) next() else save() }, modifier = Modifier.fillMaxWidth()) {
                        Text(if (step == 1) "التالي" else if (working) "جارٍ الرفع والحفظ..." else "حفظ الامتحان")
                    }
                }
            }
        }
    ) { pad ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(pad).imePadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (step == 1) {
                item {
                    OutlinedTextField(title, { title = it.take(120) }, label = { Text("عنوان الامتحان") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        GroupPicker(groups, group, { group = it }, Modifier.weight(1.4f))
                        NumberField(duration, { duration = it }, "المدة (دقيقة)", Modifier.weight(1f), ExamNumbers.durationProblem(duration) != null)
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = !usePdf, enabled = !working, onClick = { usePdf = false }, label = { Text("صور الأسئلة (موصى به)") })
                        FilterChip(selected = usePdf, enabled = !working, onClick = { usePdf = true }, label = { Text("ملف PDF") })
                    }
                }
                if (usePdf) {
                    item {
                        OutlinedButton(enabled = !working, onClick = { pickPdf.launch("application/pdf") }, modifier = Modifier.fillMaxWidth()) {
                            Text(pdf?.name ?: "اختيار ملف PDF (حتى 15 ميجابايت)")
                        }
                        Text(
                            "بعض متصفحات الموبايل بتعرض أول صفحة بس من ملف PDF. لو طلابك بيمتحنوا من الموقع على الموبايل، الصور أضمن.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                } else {
                    item {
                        OutlinedButton(
                            enabled = !working && pages.size < SheetExam.MAX_PAGES,
                            onClick = { pickImages.launch("image/*") },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("إضافة صور (${pages.size} من ${SheetExam.MAX_PAGES})") }
                        Text(
                            "الصور بتتصغّر تلقائياً. رتّبها بالأسهم بالترتيب اللي هيشوفه الطالب.",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    itemsIndexed(pages) { i, page ->
                        fun swap(j: Int) {
                            pages = pages.toMutableList().also { it[i] = pages[j]; it[j] = page }
                        }
                        Card(
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(Modifier.fillMaxWidth().padding(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                AsyncImage(model = remember(page) { ByteBuffer.wrap(page.bytes) }, contentDescription = "صفحة ${i + 1}", modifier = Modifier.size(72.dp))
                                Text("صفحة ${i + 1}", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f).padding(horizontal = 10.dp))
                                IconButton(enabled = !working && i > 0, onClick = { swap(i - 1) }) { Icon(Icons.Filled.KeyboardArrowUp, "تقديم الصفحة") }
                                IconButton(enabled = !working && i < pages.lastIndex, onClick = { swap(i + 1) }) { Icon(Icons.Filled.KeyboardArrowDown, "تأخير الصفحة") }
                                IconButton(enabled = !working, onClick = { pages = pages - page }) {
                                    Icon(Icons.Filled.Delete, "حذف الصفحة", tint = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
            } else {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        NumberField(countText, { text ->
                            countText = text
                            SheetExam.count(text)?.let { rows = SheetExam.resize(rows, it, defaultPoints) }
                        }, "عدد الأسئلة", Modifier.weight(1f), SheetExam.count(countText) == null)
                        NumberField(defaultPoints, { text ->
                            defaultPoints = text
                            rows = rows.map { it.copy(points = text) }
                        }, "درجة كل سؤال", Modifier.weight(1f), ExamNumbers.points(defaultPoints) == null)
                    }
                }
                item {
                    Text("عدد الاختيارات", style = MaterialTheme.typography.labelMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        (2..6).forEach { n ->
                            FilterChip(selected = optionCount == n, onClick = {
                                optionCount = n
                                rows = SheetExam.fitOptions(rows, n)
                            }, label = { Text("$n") })
                        }
                    }
                }
                itemsIndexed(rows) { i, row ->
                    fun set(changed: SheetExam.Row) {
                        rows = rows.toMutableList().also { it[i] = changed }
                    }
                    Card(
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text("السؤال ${i + 1}", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                                TextButton(onClick = { set(row.copy(type = if (row.type == "tf") "mcq" else "tf", correct = "")) }) {
                                    Text(if (row.type == "tf") "خليه اختيارات" else "خليه صح أو غلط")
                                }
                                NumberField(row.points, { set(row.copy(points = it)) }, "الدرجة", Modifier.width(88.dp), ExamNumbers.points(row.points) == null)
                            }
                            WrapRow {
                                SheetExam.choices(row, optionCount).forEach { v ->
                                    FilterChip(selected = row.correct == v, onClick = { set(row.copy(correct = v)) }, label = { Text(v) })
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

enum class ImportSource { EXCEL, GOOGLE_FORM }

/** Questions from an Excel file or a Google form: read, review, then save to the bank with or without an exam. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QuestionImportScreen(
    source: ImportSource,
    teacherId: String,
    subject: String,
    groups: List<String>,
    onClose: () -> Unit,
    onSaved: (madeExam: Boolean) -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    val fromForm = source == ImportSource.GOOGLE_FORM
    var rows by remember { mutableStateOf<List<ImportedQuestion>?>(null) }
    var notices by remember { mutableStateOf<List<String>>(emptyList()) }
    var link by remember { mutableStateOf("") }
    var topic by remember { mutableStateOf("") }
    var difficulty by remember { mutableStateOf("medium") }
    var group by remember { mutableStateOf<String?>(null) }
    var makeExam by remember { mutableStateOf(fromForm) }
    var examTitle by remember { mutableStateOf("") }
    var duration by remember { mutableStateOf("60") }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun problems(q: ImportedQuestion): List<String> = if (fromForm) listOfNotNull(GoogleFormDraft.problem(q)) else q.errors

    /** Runs one step with the progress bar on, and shows what went wrong. */
    fun work(fallback: String, block: suspend () -> Unit) {
        working = true
        error = null
        scope.launch {
            try {
                block()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.statusCode != CommonStatusCodes.CANCELED) error = "تعذر فتح نافذة Google. راجع الإنترنت وحدّث خدمات Google Play ثم حاول مرة أخرى."
            } catch (e: Exception) {
                error = teacherMessage(e, fallback)
            }
            working = false
        }
    }

    val pickExcel = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        work("تعذر قراءة الملف") {
            val name = MaterialFiles.displayName(context, uri)
            val parsed = withContext(Dispatchers.IO) {
                ExamExcel.parse(name, StorageHelper.readBytes(context, uri, ExamExcel.MAX_BYTES, ExamExcel.TOO_BIG))
            }
            rows = parsed.rows
            notices = if (parsed.skippedExamples > 0) listOf("أمثلة القالب اللي اتجاهلناها: ${parsed.skippedExamples}") else emptyList()
            if (examTitle.isBlank()) examTitle = name.substringBeforeLast('.').take(120)
        }
    }

    suspend fun readForm(result: AuthorizationResult) {
        val picked = GoogleFormPicker.picked(result)
        val draft = GoogleFormDraft.of(
            CloudFunctionsClient.call("importGoogleFormQuestions", mapOf("formUrlOrId" to picked.formId, "accessToken" to picked.token))
        )
        require(draft.questions.isNotEmpty()) { "لم يتم العثور على أسئلة مدعومة في هذا النموذج." }
        rows = draft.questions
        notices = draft.notices + if (draft.skipped > 0) listOf("تم تخطي ${draft.skipped} عنصر غير مدعوم") else emptyList()
        examTitle = draft.title.take(120)
        topic = draft.title.take(80)
    }

    val googleClient = remember(context) { Identity.getAuthorizationClient(context) }
    val googleWindow = rememberLauncherForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { res ->
        // no answer at all: the teacher closed Google's window. A refusal comes with its reason and is shown.
        if (res.data == null) return@rememberLauncherForActivityResult
        work("تعذر قراءة النموذج") { readForm(googleClient.getAuthorizationResultFromIntent(res.data)) }
    }

    fun chooseForm(fromLink: Boolean) = work("تعذر فتح نافذة Google. تحقق من الإنترنت وحاول مرة أخرى.") {
        val id = if (fromLink) GoogleFormPicker.formIdFromLink(link) else null
        val result = googleClient.authorize(GoogleFormPicker.request(id)).await()
        val window = result.pendingIntent
        if (result.hasResolution() && window != null) {
            googleWindow.launch(IntentSenderRequest.Builder(window.intentSender).build())
        } else {
            readForm(result)
        }
    }

    val list = rows.orEmpty()
    val bad = list.count { problems(it).isNotEmpty() }

    fun save() {
        error = when {
            list.isEmpty() -> "مفيش أسئلة للحفظ"
            bad > 0 && fromForm -> "فيه $bad سؤال محتاج إجابة صحيحة، حددها أو احذف السؤال"
            bad > 0 -> "صحّح الملف وارفعه تاني، أو احذف الأسئلة اللي فيها أخطاء ($bad)"
            topic.isBlank() -> "اكتب الموضوع أو الدرس"
            makeExam && examTitle.isBlank() -> "اكتب عنوان الامتحان"
            makeExam && list.size > SheetExam.MAX_ITEMS -> "الامتحان الواحد حده الأقصى ${SheetExam.MAX_ITEMS} سؤال"
            makeExam -> ExamNumbers.durationProblem(duration)
            else -> null
        }
        if (error != null) return
        work("تعذر حفظ الأسئلة، راجع الإنترنت وأعد المحاولة") {
            val sent = repo.importQuestions(
                teacherId, list, ImportInfo(subject, topic, group, difficulty),
                if (makeExam) ExamInfo(examTitle, group, ExamNumbers.minutes(duration)) else null
            )
            onToast(
                when {
                    !sent -> WAITING_FOR_INTERNET
                    makeExam -> "تم استيراد ${list.size} سؤال وإنشاء الامتحان. شغّل مفتاح النشر علشان يظهر للطلاب"
                    else -> "تم استيراد ${list.size} سؤال إلى البنك"
                }
            )
            onSaved(makeExam)
        }
    }

    fun back() {
        if (!working) onClose()
    }

    BackHandler { back() }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (fromForm) "أسئلة من Google Forms" else "أسئلة من Excel") },
                navigationIcon = { IconButton(onClick = ::back) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "رجوع") } }
            )
        },
        bottomBar = {
            if (working || error != null || rows != null) {
                Surface(tonalElevation = 3.dp) {
                    Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (working) LinearProgressIndicator(Modifier.fillMaxWidth())
                        error?.let { Text(it, color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Bold) }
                        if (rows != null) {
                            Button(enabled = !working, onClick = ::save, modifier = Modifier.fillMaxWidth()) {
                                Text(if (makeExam) "حفظ ${list.size} سؤال وإنشاء الامتحان" else "حفظ ${list.size} سؤال في البنك")
                            }
                        }
                    }
                }
            }
        }
    ) { pad ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(pad).imePadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (fromForm) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("اختار نموذج من حسابك على Google، وراجع أسئلته، واحفظها. التطبيق بيقرأ النموذج اللي تختاره بس.")
                        Button(enabled = !working, onClick = { chooseForm(false) }, modifier = Modifier.fillMaxWidth()) {
                            Text(if (rows == null) "اختيار نموذج من Google" else "اختيار نموذج آخر")
                        }
                        if (rows == null) {
                            OutlinedTextField(
                                link, { link = it },
                                label = { Text("أو الصق رابط التعديل") },
                                placeholder = { Text("https://docs.google.com/forms/d/.../edit") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            OutlinedButton(enabled = !working && link.isNotBlank(), onClick = { chooseForm(true) }, modifier = Modifier.fillMaxWidth()) {
                                Text("فتح النموذج")
                            }
                        }
                    }
                }
            } else {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("نزّل القالب، واكتب فيه الأسئلة، وبعدين ارفعه هنا.")
                        OutlinedButton(
                            enabled = !working,
                            onClick = { work("تعذر تجهيز القالب") { ExcelExportHelper.shareExamTemplate(context) } },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("تنزيل القالب") }
                        Button(
                            enabled = !working,
                            // some file apps give an Excel file a general type; its name is checked when it is read
                            onClick = { pickExcel.launch(arrayOf(XLSX, "application/octet-stream")) },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(if (rows == null) "اختيار ملف Excel" else "اختيار ملف آخر") }
                    }
                }
            }
            if (rows == null) return@LazyColumn

            item {
                Text("إجمالي: ${list.size} • سليم: ${list.size - bad} • محتاج مراجعة: $bad", fontWeight = FontWeight.Bold)
                notices.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(topic, { topic = it.take(80) }, label = { Text("الموضوع أو الدرس") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    GroupPicker(groups, group, { group = it }, Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("easy" to "سهل", "medium" to "متوسط", "hard" to "صعب").forEach { (id, label) ->
                            FilterChip(selected = difficulty == id, onClick = { difficulty = id }, label = { Text(label) })
                        }
                    }
                    WrapRow {
                        FilterChip(selected = !makeExam, onClick = { makeExam = false }, label = { Text("حفظ في بنك الأسئلة بس") })
                        FilterChip(selected = makeExam, onClick = { makeExam = true }, label = { Text("حفظ وإنشاء امتحان") })
                    }
                    if (makeExam) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(examTitle, { examTitle = it.take(120) }, label = { Text("عنوان الامتحان") }, singleLine = true, modifier = Modifier.weight(1.6f))
                            NumberField(duration, { duration = it }, "المدة (دقيقة)", Modifier.weight(1f), ExamNumbers.durationProblem(duration) != null)
                        }
                    }
                }
            }
            itemsIndexed(list, key = { _, q -> q.rowNumber }) { _, q ->
                ImportedQuestionCard(
                    question = q,
                    problems = problems(q),
                    editable = fromForm,
                    onChange = { changed -> rows = list.map { if (it.rowNumber == q.rowNumber) changed else it } },
                    onDelete = { rows = list.filter { it.rowNumber != q.rowNumber } }
                )
            }
        }
    }
}

@Composable
private fun ImportedQuestionCard(
    question: ImportedQuestion,
    problems: List<String>,
    editable: Boolean,
    onChange: (ImportedQuestion) -> Unit,
    onDelete: () -> Unit
) {
    var pointsText by remember(question.rowNumber) { mutableStateOf(PaymentRules.formatAmount(question.points)) }
    Card(
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, if (problems.isEmpty()) MaterialTheme.colorScheme.outlineVariant else MaterialTheme.colorScheme.error)
    ) {
        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Column(Modifier.weight(1f)) {
                    Text(
                        (if (editable) "سؤال " else "صف ") + question.rowNumber + " • " + (ImportedQuestion.TYPE_LABELS[question.type] ?: "نوع غير معروف"),
                        style = MaterialTheme.typography.labelSmall
                    )
                    Text(question.prompt.ifBlank { "بدون نص" }, fontWeight = FontWeight.Bold)
                }
                IconButton(onClick = onDelete) { Icon(Icons.Filled.Delete, "حذف السؤال", tint = MaterialTheme.colorScheme.error) }
            }
            problems.forEach { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.Bold) }
            question.warnings.forEach { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
            if (!editable) {
                if (question.correctAnswer.isNotBlank()) Text("الإجابة: ${question.correctAnswer}", style = MaterialTheme.typography.bodySmall)
                Text("الدرجة: ${PaymentRules.formatAmount(question.points)}", style = MaterialTheme.typography.bodySmall)
                return@Column
            }
            when (question.type) {
                "mcq", "tf" -> WrapRow {
                    (if (question.type == "tf") SheetExam.TRUE_FALSE else question.options).forEach { v ->
                        FilterChip(selected = question.correctAnswer == v, onClick = { onChange(question.copy(correctAnswer = v)) }, label = { Text(v) })
                    }
                }
                "short_answer" -> OutlinedTextField(
                    question.correctAnswer,
                    { onChange(question.copy(correctAnswer = it)) },
                    label = { Text("الإجابة الصحيحة") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                else -> Text("سؤال مقالي، بيتصحح يدوي", style = MaterialTheme.typography.bodySmall)
            }
            Box {
                NumberField(pointsText, { text ->
                    pointsText = text
                    ExamNumbers.points(text)?.let { onChange(question.copy(points = it)) }
                }, "الدرجة", Modifier.width(110.dp), ExamNumbers.points(pointsText) == null)
            }
        }
    }
}
