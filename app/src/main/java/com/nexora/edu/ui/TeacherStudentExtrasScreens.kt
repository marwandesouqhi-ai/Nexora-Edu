package com.nexora.edu.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.BrandingRepository
import com.nexora.edu.data.CenterBranding
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentGroups
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.ui.theme.RoyalBlue
import com.nexora.edu.ui.theme.RoyalBlueDeep
import com.nexora.edu.util.QrCodeHelper
import com.nexora.edu.util.TelegramBotShareHelper
import com.nexora.edu.util.WhatsAppShareHelper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Chooser dialog mirroring web-teacher/src/components/AddStudentChooser.tsx.
 */
@Composable
fun AddStudentChooserDialog(
    onDismiss: () -> Unit,
    onAddNew: () -> Unit,
    onOpenImport: () -> Unit,
    onManageExistingGroups: () -> Unit
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("إضافة طالب") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(
                    onClick = { onDismiss(); onAddNew() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.PersonAdd, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("طالب جديد (إدخال يدوي)")
                }
                OutlinedButton(
                    onClick = { onDismiss(); onManageExistingGroups() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.Groups, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("إضافة طالب مسجل لمجموعة جديدة")
                }
                OutlinedButton(
                    onClick = { onDismiss(); onOpenImport() },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.UploadFile, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("استيراد طلاب من ملف (CSV)")
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("إلغاء") } }
    )
}

/**
 * Multi-group management & transfer dialog calling Cloud Functions:
 * addStudentToGroup / removeStudentFromGroup / transferStudentGroup.
 */
@Composable
fun StudentGroupsModal(
    student: Student,
    availableGroups: List<String>,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit,
    onChanged: (Student) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var newGroup by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    val currentGroups = remember(student) { StudentGroups.of(student) }
    var error by remember { mutableStateOf<String?>(null) }
    var fromId by remember(currentGroups) { mutableStateOf(currentGroups.firstOrNull()?.id) }
    val suggestions = remember(availableGroups, currentGroups) {
        availableGroups.filter { g -> g != StudentGroups.NO_GROUP && currentGroups.none { it.name == g } }
    }

    fun run(done: String, failed: String, call: suspend () -> Map<String, Any?>) {
        busy = true
        error = null
        scope.launch {
            runCatching { call() }
                .onSuccess {
                    onChanged(StudentGroups.applied(student, it))
                    onToast(done)
                    newGroup = ""
                }
                .onFailure { error = it.localizedMessage ?: failed }
            busy = false
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("مجموعات الطالب: ${student.fullName}") },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                Text("المجموعات الحالية:", style = MaterialTheme.typography.labelMedium)
                if (currentGroups.isEmpty()) Text(StudentGroups.NO_GROUP, style = MaterialTheme.typography.bodyMedium)
                if (currentGroups.size > 1) {
                    Text("اختار المجموعة اللي هتنقل الطالب منها.", style = MaterialTheme.typography.bodySmall)
                }
                currentGroups.forEach { g ->
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        ) {
                            if (currentGroups.size > 1) {
                                RadioButton(selected = fromId == g.id, enabled = !busy, onClick = { fromId = g.id })
                            }
                            Text(g.name, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            if (currentGroups.size > 1) {
                                IconButton(
                                    enabled = !busy,
                                    onClick = {
                                        run("تمت إزالة الطالب من ${g.name}", "تعذرت الإزالة") { repo.removeStudentFromGroup(student.id, g.id) }
                                    }
                                ) {
                                    Icon(Icons.Filled.Delete, "إزالة من ${g.name}", tint = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                }
                error?.let { Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error) }
                HorizontalDivider()
                OutlinedTextField(
                    value = newGroup,
                    onValueChange = { newGroup = it },
                    label = { Text("إضافة أو نقل لمجموعة") },
                    placeholder = { Text("مجموعة السبت 4 م") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                if (suggestions.isNotEmpty()) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        items(suggestions) { g ->
                            FilterChip(selected = newGroup == g, onClick = { newGroup = g }, label = { Text(g) })
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        enabled = !busy && newGroup.isNotBlank(),
                        onClick = { run("تمت الإضافة للمجموعة", "تعذرت الإضافة") { repo.addStudentToGroup(student.id, newGroup) } },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Filled.Add, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("إضافة")
                    }
                    OutlinedButton(
                        enabled = !busy && newGroup.isNotBlank() && fromId != null,
                        onClick = {
                            val from = fromId ?: return@OutlinedButton
                            run("تم نقل الطالب بنجاح", "تعذر النقل") { repo.transferStudentGroup(student.id, from, newGroup) }
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Filled.SwapHoriz, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("نقل")
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("إغلاق") } }
    )
}

/**
 * CR80 Digital Student ID Card Preview & Share Dialog mirroring StudentCardModal.tsx.
 */
@Composable
fun StudentCardModal(
    student: Student,
    teacherName: String,
    subject: String?,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val cardId = remember(student) { QrCodeHelper.buildStudentQrPayload(student) }
    val branding = remember(student.teacherId) { BrandingRepository.cached(student.teacherId)?.shown ?: CenterBranding() }
    val qrBitmap = remember(cardId) { QrCodeHelper.generateQrBitmap(cardId, 480) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.Badge, null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("بطاقة الطالب (CR80)")
            }
        },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Card(
                    shape = RoundedCornerShape(16.dp),
                    elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
                    modifier = Modifier.fillMaxWidth().aspectRatio(85.6f / 54f)
                ) {
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(Brush.linearGradient(listOf(Color(0xFF0A0F1C), RoyalBlueDeep, RoyalBlue)))
                            .padding(14.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                            modifier = Modifier.fillMaxSize()
                        ) {
                            Column(
                                verticalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.weight(1f).padding(end = 10.dp)
                            ) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    if (branding.logoDataUrl != null) {
                                        Surface(color = Color.White, shape = RoundedCornerShape(6.dp), modifier = Modifier.size(28.dp)) {
                                            CenterLogoImage(branding.logoDataUrl, Modifier.padding(2.dp))
                                        }
                                        Spacer(Modifier.width(6.dp))
                                    }
                                    Text(
                                        branding.centerName.ifEmpty { "Nexora Edu" },
                                        style = MaterialTheme.typography.labelSmall,
                                        color = Color(0xFF93C5FD),
                                        fontWeight = FontWeight.Bold,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                Column {
                                    Text(student.fullName, style = MaterialTheme.typography.titleMedium, color = Color.White, fontWeight = FontWeight.Bold, maxLines = 2)
                                    Text("${student.gradeLevel} • ${student.groupName}", style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.85f), maxLines = 1)
                                    Text(teacherName + if (!subject.isNullOrBlank()) " — $subject" else "", style = MaterialTheme.typography.labelSmall, color = Color(0xFFBFDBFE), maxLines = 1)
                                }
                                Text(cardId, style = MaterialTheme.typography.labelSmall, color = Color.White, fontWeight = FontWeight.Bold)
                            }
                            if (qrBitmap != null) {
                                Surface(color = Color.White, shape = RoundedCornerShape(10.dp)) {
                                    Image(
                                        bitmap = qrBitmap.asImageBitmap(),
                                        contentDescription = cardId,
                                        modifier = Modifier.size(92.dp).padding(6.dp)
                                    )
                                }
                            }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(
                        onClick = {
                            TelegramBotShareHelper.shareQrCardImage(
                                context = context,
                                student = student,
                                teacherName = teacherName,
                                subject = subject,
                                botUsername = TelegramBotShareHelper.getSavedBotUsername(context)
                            ).onSuccess {
                                onToast("تم فتح مشاركة البطاقة")
                            }.onFailure {
                                onToast(it.localizedMessage ?: "تعذر مشاركة البطاقة")
                            }
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Filled.Share, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("مشاركة")
                    }
                    OutlinedButton(
                        onClick = {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cm.setPrimaryClip(ClipData.newPlainText("cardId", cardId))
                            onToast("تم نسخ رقم البطاقة: $cardId")
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Icon(Icons.Filled.ContentCopy, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("نسخ")
                    }
                }
            }
        },
        confirmButton = {},
        dismissButton = { TextButton(onClick = onDismiss) { Text("إغلاق") } }
    )
}

/**
 * Post-creation ready sheet with joinCode, guardianCode, WhatsApp send, invite links, and card preview.
 */
@Composable
fun StudentReadySheet(
    student: Student,
    teacherName: String,
    subject: String?,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var inviteUrl by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var showCard by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("تم تسجيل ${student.fullName} بنجاح 🎉") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Surface(shape = RoundedCornerShape(10.dp), color = MaterialTheme.colorScheme.surfaceContainerLow, modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("كود الطالب: ${student.joinCode}", fontWeight = FontWeight.Bold)
                        if (!student.guardianCode.isNullOrBlank()) {
                            Text("كود ولي الأمر: ${student.guardianCode}", fontWeight = FontWeight.Bold)
                        }
                        Text("رقم البطاقة: ${QrCodeHelper.buildStudentQrPayload(student)}", style = MaterialTheme.typography.bodySmall)
                    }
                }
                Button(
                    onClick = { showCard = true },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.Badge, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("عرض ومشاركة بطاقة QR")
                }
                OutlinedButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            runCatching { repo.createStudentInviteLink(student.id) }
                                .onSuccess { url ->
                                    inviteUrl = url
                                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                    cm.setPrimaryClip(ClipData.newPlainText("invite", url))
                                    onToast("تم إنشاء رابط الدعوة ونسخه")
                                }
                                .onFailure { onToast(it.localizedMessage ?: "تعذر إنشاء الرابط") }
                            busy = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.Link, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("إنشاء رابط دعوة للطالب")
                }
                if (!student.phone.isNullOrBlank()) {
                    OutlinedButton(
                        onClick = {
                            WhatsAppShareHelper.sendViaWhatsApp(
                                context = context,
                                phone = student.phone,
                                message = WhatsAppShareHelper.buildStudentInviteMessage(student)
                            )
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text("إرسال الكود عبر واتساب")
                    }
                }
                if (inviteUrl != null) {
                    Text(inviteUrl!!, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("تم") } }
    )

    if (showCard) {
        StudentCardModal(student, teacherName, subject, onDismiss = { showCard = false }, onToast = onToast)
    }
}

private data class ImportPreviewRow(
    val fullName: String,
    val gradeLevel: String,
    val groupName: String,
    val phone: String,
    val guardianPhone: String,
    val monthlyFee: Double,
    val notes: String,
    val classification: String // NEW | EXISTS
)

/**
 * Bulk CSV student importer with Arabic name normalization and duplicate detection.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StudentImportSheet(
    existingStudents: List<Student>,
    onImportBatch: suspend (List<Triple<String, String, String>>, List<Double>) -> Unit,
    onImportRows: suspend (List<Map<String, Any>>) -> Unit,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf<List<ImportPreviewRow>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }

    val existingNorms = remember(existingStudents) {
        existingStudents.map { ParityUtils.normalizeArabicName(it.fullName) }.toSet()
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            val parsed = withContext(Dispatchers.IO) {
                runCatching {
                    context.contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.useLines { lines ->
                        lines.drop(1).mapNotNull { line ->
                            val cols = line.split(',', ';', '\t').map { it.trim().trim('"') }
                            val name = cols.getOrNull(0).orEmpty()
                            if (name.length < 2) return@mapNotNull null
                            val norm = ParityUtils.normalizeArabicName(name)
                            ImportPreviewRow(
                                fullName = name,
                                gradeLevel = cols.getOrNull(1).orEmpty().ifBlank { "غير محدد" },
                                groupName = cols.getOrNull(2).orEmpty().ifBlank { "عام" },
                                phone = ParityUtils.normalizeEgyptPhone(cols.getOrNull(3).orEmpty()),
                                guardianPhone = ParityUtils.normalizeEgyptPhone(cols.getOrNull(4).orEmpty()),
                                monthlyFee = cols.getOrNull(5)?.toDoubleOrNull() ?: 0.0,
                                notes = cols.getOrNull(6).orEmpty(),
                                classification = if (norm in existingNorms) "EXISTS" else "NEW"
                            )
                        }.take(300).toList()
                    } ?: emptyList()
                }.getOrDefault(emptyList())
            }
            rows = parsed
            onToast("تمت قراءة ${parsed.size} صف من الملف")
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("استيراد طلاب (CSV)") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        Column(
            modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                "ترتيب الأعمدة: اسم الطالب، الصف، المجموعة، هاتف الطالب، هاتف ولي الأمر، المصروفات، ملاحظات",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            OutlinedButton(
                onClick = { picker.launch(arrayOf("text/*", "application/csv", "application/vnd.ms-excel")) },
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Filled.UploadFile, null)
                Spacer(Modifier.width(8.dp))
                Text("اختيار ملف CSV من الجهاز")
            }
            if (rows.isNotEmpty()) {
                val newRows = rows.filter { it.classification == "NEW" }
                Text("طلاب جدد: ${newRows.size} | مكرر بالاسم: ${rows.size - newRows.size}", fontWeight = FontWeight.Bold)
                Button(
                    enabled = !busy && newRows.isNotEmpty(),
                    onClick = {
                        busy = true
                        scope.launch {
                            runCatching {
                                val mapped = newRows.map { r ->
                                    mapOf(
                                        "fullName" to r.fullName,
                                        "gradeLevel" to r.gradeLevel,
                                        "groupName" to r.groupName,
                                        "phone" to r.phone,
                                        "guardianPhone" to r.guardianPhone,
                                        "monthlyFee" to r.monthlyFee,
                                        "notes" to r.notes
                                    )
                                }
                                onImportRows(mapped)
                            }.onSuccess {
                                onToast("تم استيراد ${newRows.size} طالب")
                                onClose()
                            }.onFailure {
                                onToast(it.localizedMessage ?: "حدث خطأ أثناء الاستيراد")
                            }
                            busy = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    else Text("تأكيد استيراد ${newRows.size} طالب جديد")
                }
                LazyColumn(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(rows) { r ->
                        Card(
                            shape = MaterialTheme.shapes.small,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(Modifier.fillMaxWidth().padding(10.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                                Column {
                                    Text(r.fullName, fontWeight = FontWeight.Bold)
                                    Text("${r.gradeLevel} • ${r.groupName} • ${r.monthlyFee.toInt()} ج.م", style = MaterialTheme.typography.labelSmall)
                                }
                                Text(
                                    if (r.classification == "NEW") "جديد" else "موجود",
                                    color = if (r.classification == "NEW") MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                                    style = MaterialTheme.typography.labelSmall,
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
