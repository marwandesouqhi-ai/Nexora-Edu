package com.nexora.edu.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceSlots
import com.nexora.edu.data.DailyDigestRepository
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.Student
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.ui.theme.adaptiveDangerColors
import com.nexora.edu.ui.theme.adaptiveInfoColors
import com.nexora.edu.ui.theme.adaptiveSuccessColors
import com.nexora.edu.ui.theme.adaptiveWarningColors
import com.nexora.edu.util.DailyDigest
import com.nexora.edu.util.DigestDay
import com.nexora.edu.util.DigestRow
import com.nexora.edu.util.WhatsAppShareHelper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** One WhatsApp summary a day for each parent: attendance, the day's grades and the month's fee. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DailyDigestSheet(
    teacherId: String,
    teacherName: String,
    students: List<Student>,
    allLoaded: Boolean,
    initialDateKey: String,
    initialGroup: String?,
    /** The month's fees when the app already holds all of them, so they are not read again. */
    knownCharges: (monthKey: String) -> List<Subscription>?,
    /** False for an assistant who may not message parents. */
    canSend: Boolean,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    BackHandler(onBack = onClose)
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val scope = rememberCoroutineScope()
    val repo = remember(context, teacherId) { DailyDigestRepository(FirestoreProvider.getInstance(context)) }
    val today = remember { ArabicDateHelper.todayDateKey() }
    var dateKey by remember { mutableStateOf(minOf(initialDateKey, today)) }
    var group by remember { mutableStateOf(initialGroup) }
    var sentFilter by remember { mutableStateOf<Boolean?>(null) }
    var preview by remember { mutableStateOf<String?>(null) }
    var day by remember { mutableStateOf<DigestDay?>(null) }
    var failed by remember { mutableStateOf(false) }
    var attempt by remember { mutableIntStateOf(0) }

    LaunchedEffect(repo, dateKey, attempt) {
        day = null
        failed = false
        try {
            day = repo.load(teacherId, dateKey, knownCharges(dateKey.take(7)))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            failed = true
        }
    }

    val working = remember(students) { DailyDigest.students(students) }
    val rows = remember(students, group, day, teacherName) {
        day?.let { DailyDigest.rows(students, group, it, teacherName) }.orEmpty()
    }
    val shown = remember(rows, sentFilter) { rows.filter { sentFilter == null || it.sent == sentFilter } }

    fun send(row: DigestRow) {
        val sentDay = dateKey
        WhatsAppShareHelper.sendViaWhatsApp(context, row.student.guardianPhone, row.message)
        day = day?.let { it.copy(sentStudentIds = it.sentStudentIds + row.student.id) }
        scope.launch {
            try {
                repo.markSent(teacherId, sentDay, row.student.id)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (!row.sent) day = day?.let { if (it.dateKey == sentDay) it.copy(sentStudentIds = it.sentStudentIds - row.student.id) else it }
                onToast("تم فتح واتساب لكن تعذر تسجيل الإرسال")
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("ملخص اليوم لولي الأمر") },
                navigationIcon = {
                    IconButton(onClick = onClose, modifier = Modifier.testTag("digest_back_button")) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                }
            )
        }
    ) { inner ->
        Column(modifier = Modifier.fillMaxSize().padding(inner)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp)
            ) {
                IconButton(onClick = { dateKey = ArabicDateHelper.shiftDateKey(dateKey, -1) }) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = "اليوم السابق")
                }
                Text(ArabicDateHelper.formatDateArabic(dateKey), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                IconButton(enabled = dateKey < today, onClick = { dateKey = ArabicDateHelper.shiftDateKey(dateKey, 1) }) {
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, contentDescription = "اليوم التالي")
                }
            }
            GroupFilterRow(groups = remember(working) { AttendanceSlots.groupNames(working) }, selectedGroup = group, onSelectGroup = { group = it })
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(horizontal = 16.dp)) {
                listOf(null to "الكل", false to "لم يُرسل", true to "تم الإرسال").forEach { (value, label) ->
                    FilterChip(selected = sentFilter == value, onClick = { sentFilter = value }, label = { Text(label) })
                }
            }

            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 32.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                item {
                    val withPhone = working.count { !it.guardianPhone.isNullOrBlank() }
                    val sent = day?.let { d -> working.count { it.id in d.sentStudentIds } } ?: 0
                    Text(
                        "إجمالي الطلاب: ${working.size} • لديه رقم ولي أمر: $withPhone • اتبعت: $sent",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                if (!allLoaded) item { Text("باقي الطلاب بيتحملوا...", style = MaterialTheme.typography.labelMedium) }
                if (!canSend) item { Text("محتاج صلاحية رسائل المجموعات عشان تبعت.", style = MaterialTheme.typography.labelMedium) }
                val loaded = day
                when {
                    failed -> item {
                        Column {
                            Text("تعذر تحميل بيانات اليوم. اتأكد من الإنترنت ومن صلاحية الحضور.", style = MaterialTheme.typography.bodyMedium)
                            TextButton(onClick = { attempt++ }) { Text("حاول تاني") }
                        }
                    }
                    loaded == null -> item { LinearProgressIndicator(modifier = Modifier.fillMaxWidth()) }
                    shown.isEmpty() -> item { Text("لا يوجد طلاب مطابقون.", style = MaterialTheme.typography.bodyMedium) }
                    else -> items(shown, key = { it.student.id }) { row ->
                        DigestCard(
                            row = row,
                            showFee = loaded.charges != null,
                            canSend = canSend,
                            previewOpen = preview == row.student.id,
                            onPreview = { preview = if (preview == row.student.id) null else row.student.id },
                            onCopy = {
                                clipboard.setText(AnnotatedString(row.message))
                                onToast("تم نسخ الرسالة")
                            },
                            onSend = { send(row) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DigestCard(
    row: DigestRow,
    showFee: Boolean,
    canSend: Boolean,
    previewOpen: Boolean,
    onPreview: () -> Unit,
    onCopy: () -> Unit,
    onSend: () -> Unit
) {
    val (infoBg, infoFg) = adaptiveInfoColors()
    val (okBg, okFg) = adaptiveSuccessColors()
    val (warnBg, warnFg) = adaptiveWarningColors()
    val (_, dangerFg) = adaptiveDangerColors()
    val phone = row.student.guardianPhone
    val phoneProblem = when {
        phone.isNullOrBlank() -> "لا يوجد رقم ولي أمر"
        (WhatsAppShareHelper.whatsAppNumber(phone)?.length ?: 0) < 11 -> "رقم ولي الأمر غير صالح"
        else -> null
    }
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth().testTag("digest_card_${row.student.id}")
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text(row.student.fullName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                if (row.sent) StatusBadge("تم الإرسال ✓", okBg, okFg)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                StatusBadge(DailyDigest.attendanceLabel(row.attendance), infoBg, infoFg)
                if (showFee) {
                    when (row.fee) {
                        SubscriptionStatus.PAID -> StatusBadge("اشتراك: مسدّد", okBg, okFg)
                        null -> StatusBadge("اشتراك: غير مسجّل", infoBg, infoFg)
                        else -> StatusBadge("اشتراك: غير مسدّد", warnBg, warnFg)
                    }
                }
            }
            row.exams.forEach { Text("${it.examTitle}: ${DailyDigest.score(it)}", style = MaterialTheme.typography.bodySmall) }
            if (previewOpen) {
                Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.surfaceContainerLow, modifier = Modifier.fillMaxWidth()) {
                    Text(row.message, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(12.dp))
                }
            }
            if (phoneProblem != null) Text(phoneProblem, style = MaterialTheme.typography.labelMedium, color = dangerFg)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                Button(
                    enabled = canSend && phoneProblem == null,
                    onClick = onSend,
                    modifier = Modifier.testTag("digest_send_${row.student.id}")
                ) { Text(if (row.sent) "إعادة الإرسال" else "إرسال واتساب") }
                TextButton(onClick = onPreview) { Text(if (previewOpen) "إخفاء" else "معاينة") }
                TextButton(onClick = onCopy) { Text("نسخ") }
            }
        }
    }
}
