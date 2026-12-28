package com.nexora.edu.ui

import android.content.Intent
import android.net.Uri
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Link
import androidx.compose.material.icons.filled.MenuBook
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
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
import androidx.compose.runtime.LaunchedEffect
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
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PortalCardDoc
import com.nexora.edu.data.StudentAgenda
import com.nexora.edu.data.StudentCloudRepository
import com.nexora.edu.data.StudentDashboardDoc
import com.nexora.edu.ui.theme.RoyalBlue
import com.nexora.edu.ui.theme.RoyalBlueDeep
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.util.QrCodeHelper
import kotlinx.coroutines.launch

/**
 * Multi-teacher Student Account Dashboard backed by student_dashboards (server-maintained projection).
 */
@Composable
fun StudentParityHomeTab(
    dashboards: List<StudentDashboardDoc>,
    selectedDashboard: StudentDashboardDoc?,
    onSelectDashboard: (StudentDashboardDoc) -> Unit,
    loading: Boolean,
    onOpenInviteDialog: () -> Unit,
    onOpenPortalLookup: () -> Unit,
    onRefresh: () -> Unit,
    reloadKey: Int = 0
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    var agenda by remember { mutableStateOf<StudentAgenda?>(null) }

    LaunchedEffect(selectedDashboard?.studentId, reloadKey) {
        val sid = selectedDashboard?.studentId ?: return@LaunchedEffect
        agenda = repo.getStudentAgenda(sid)
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("مدرّسيني", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    OutlinedButton(onClick = onOpenInviteDialog) {
                        Icon(Icons.Filled.Link, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("دعوة")
                    }
                    TextButton(onClick = onRefresh) { Text("تحديث") }
                }
            }
        }

        if (loading) {
            item { Box(Modifier.fillMaxWidth().padding(32.dp), Alignment.Center) { CircularProgressIndicator() } }
        } else if (dashboards.isEmpty()) {
            item {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Icon(Icons.Filled.QrCode2, null, Modifier.size(44.dp), tint = MaterialTheme.colorScheme.primary)
                        Text("لم تنضم لأي معلم بعد", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        Text("استخدم رابط الدعوة من معلمك، أو ابحث عن معلم من تبويب «استكشف»، أو ادخل بالكود والهاتف.", style = MaterialTheme.typography.bodySmall)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(onClick = onOpenInviteDialog) { Text("استخدام رابط دعوة") }
                            OutlinedButton(onClick = onOpenPortalLookup) { Text("الكود والهاتف") }
                        }
                    }
                }
            }
        } else {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(dashboards, key = { it.studentId }) { d ->
                        FilterChip(
                            selected = selectedDashboard?.studentId == d.studentId,
                            onClick = { onSelectDashboard(d) },
                            label = { Text("${d.teacherName.ifBlank { "معلم" }} • ${d.subject}") }
                        )
                    }
                }
            }

            val cur = selectedDashboard ?: dashboards.first()
            item {
                StudentDigitalIdCard(cur)
            }

            // Messages from teacher
            val msgs = agenda?.messages.orEmpty()
            if (msgs.isNotEmpty()) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Campaign, null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(6.dp))
                        Text("رسائل وإعلانات المعلم", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                }
                items(msgs.take(10), key = { it.id }) { m ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(m.title, fontWeight = FontWeight.Bold)
                            Text(m.body, style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }

            // Schedule
            val sch = agenda?.schedule.orEmpty()
            if (sch.isNotEmpty()) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.Schedule, null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(6.dp))
                        Text("مواعيد الحصص", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                }
                items(sch, key = { it.id }) { s ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${s.dayOfWeek} • ${s.groupName}", fontWeight = FontWeight.Bold)
                            Text("${s.startTime} ${s.location}", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }

            // Materials & Homework
            val mats = agenda?.materials.orEmpty()
            if (mats.isNotEmpty()) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.MenuBook, null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(6.dp))
                        Text("المذكرات والواجبات", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    }
                }
                items(mats.take(15), key = { it.id }) { m ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(Modifier.fillMaxWidth().padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                            Column(Modifier.weight(1f)) {
                                Text(m.title, fontWeight = FontWeight.Bold)
                                if (m.description.isNotBlank()) Text(m.description, style = MaterialTheme.typography.bodySmall)
                            }
                            if (ParityUtils.isSafeHttpsUrl(m.url)) {
                                TextButton(onClick = {
                                    runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(m.url))) }
                                }) { Text("فتح") }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun StudentDigitalIdCard(doc: StudentDashboardDoc) {
    val cardId = remember(doc.studentId, doc.cardId) { doc.effectiveCardId }
    val qrBitmap = remember(cardId) { QrCodeHelper.generateQrBitmap(cardId, 480) }

    Card(
        shape = RoundedCornerShape(18.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 4.dp),
        modifier = Modifier.fillMaxWidth().aspectRatio(85.6f / 54f)
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Brush.linearGradient(listOf(Color(0xFF0A0F1C), RoyalBlueDeep, RoyalBlue)))
                .padding(16.dp)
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
                    Text("Nexora Edu • بطاقة الطالب", style = MaterialTheme.typography.labelSmall, color = Color(0xFF93C5FD), fontWeight = FontWeight.Bold)
                    Column {
                        Text(doc.studentName, style = MaterialTheme.typography.titleLarge, color = Color.White, fontWeight = FontWeight.Bold, maxLines = 2)
                        Text("${doc.teacherName} • ${doc.subject}", style = MaterialTheme.typography.bodySmall, color = Color(0xFFBFDBFE))
                        Text(doc.groupNames.joinToString("، "), style = MaterialTheme.typography.labelSmall, color = Color.White.copy(alpha = 0.85f))
                    }
                    Text(cardId, style = MaterialTheme.typography.labelMedium, color = Color.White, fontWeight = FontWeight.Bold)
                }
                if (qrBitmap != null) {
                    Surface(color = Color.White, shape = RoundedCornerShape(12.dp)) {
                        Image(
                            bitmap = qrBitmap.asImageBitmap(),
                            contentDescription = cardId,
                            modifier = Modifier.size(100.dp).padding(6.dp)
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun StudentAttendanceHistorySection(doc: StudentDashboardDoc) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("سجل الحضور (${doc.attendance.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        if (doc.attendance.isEmpty()) {
            Text("لا توجد سجلات حضور مسجلة بعد", style = MaterialTheme.typography.bodySmall)
        } else {
            doc.attendance.take(40).forEach { a ->
                val isPresent = a.status == "PRESENT" || a.status == "LATE"
                Card(
                    shape = MaterialTheme.shapes.small,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text(a.dateKey, fontWeight = FontWeight.Bold)
                            Text(a.groupName, style = MaterialTheme.typography.labelSmall)
                        }
                        Surface(color = if (isPresent) StatusSuccessBg else StatusDangerBg, shape = RoundedCornerShape(8.dp)) {
                            Text(
                                text = when (a.status) {
                                    "PRESENT" -> "حاضر"
                                    "LATE" -> "متأخر"
                                    "EXCUSED" -> "بعذر"
                                    else -> "غائب"
                                },
                                color = if (isPresent) StatusSuccessFg else StatusDangerFg,
                                style = MaterialTheme.typography.labelSmall,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun InviteOnboardingDialog(
    isGuardian: Boolean = false,
    initialToken: String = "",
    onDismiss: () -> Unit,
    onRedeemed: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var rawToken by remember(initialToken) { mutableStateOf(initialToken) }
    var previewText by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    fun extractToken(input: String): String {
        val t = input.trim()
        return if (t.contains("token=")) t.substringAfter("token=").substringBefore("&") else t
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(if (isGuardian) "ربط حساب ابنك برابط الدعوة" else "الانضمام لمعلم برابط الدعوة") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = rawToken,
                    onValueChange = { rawToken = it },
                    label = { Text("الصق رابط أو كود الدعوة") },
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedButton(
                    enabled = !busy && rawToken.isNotBlank(),
                    onClick = {
                        busy = true
                        scope.launch {
                            runCatching { repo.previewInvite(extractToken(rawToken)) }
                                .onSuccess { res ->
                                    previewText = "الطالب: ${res["studentName"]}\nالمعلم: ${res["teacherName"]} (${res["subject"]})"
                                }
                                .onFailure { previewText = it.localizedMessage ?: "رابط غير صالح" }
                            busy = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) { Text("معاينة الدعوة") }
                if (previewText != null) {
                    Text(previewText!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && rawToken.isNotBlank(),
                onClick = {
                    busy = true
                    scope.launch {
                        runCatching {
                            val tk = extractToken(rawToken)
                            if (isGuardian) repo.redeemGuardianInviteLink(tk) else repo.redeemStudentInviteLink(tk)
                        }.onSuccess {
                            onToast("تم الربط بنجاح!")
                            onRedeemed()
                            onDismiss()
                        }.onFailure {
                            onToast(it.localizedMessage ?: "تعذر قبول الدعوة")
                        }
                        busy = false
                    }
                }
            ) {
                Icon(Icons.Filled.CheckCircle, null, Modifier.size(16.dp))
                Spacer(Modifier.width(4.dp))
                Text("تأكيد الانضمام")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("إلغاء") } }
    )
}

/**
 * Quick Code + Phone student/parent lookup sheet (works even before signing in!).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QuickPortalLookupSheet(
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var card by remember { mutableStateOf<PortalCardDoc?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("دخول سريع بالكود والهاتف") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                OutlinedTextField(code, { code = it.uppercase() }, label = { Text("كود الطالب أو ولي الأمر") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(8.dp))
                OutlinedTextField(phone, { phone = it }, label = { Text("رقم الهاتف المسجل") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Spacer(Modifier.height(10.dp))
                if (error != null) Text(error!!, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                Button(
                    enabled = !busy && code.isNotBlank() && phone.isNotBlank(),
                    onClick = {
                        busy = true
                        error = null
                        scope.launch {
                            runCatching { repo.lookupStudentPortal(code, phone) }
                                .onSuccess { card = it }
                                .onFailure { error = it.localizedMessage ?: "بيانات غير مطابقة" }
                            busy = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    else Text("عرض بيانات الطالب", fontWeight = FontWeight.Bold)
                }
            }
            card?.let { c ->
                item {
                    Card(shape = MaterialTheme.shapes.large, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                        Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text(c.studentName, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                            Text("${c.teacherName} • ${c.subject}")
                            Text("المجموعة: ${c.groupNames.joinToString("، ")}")
                            Text("رقم البطاقة: ${c.cardId.ifBlank { ParityUtils.cardIdFor(c.studentId) }}")
                        }
                    }
                }
                item { Text("الحضور (${c.attendance.size})", fontWeight = FontWeight.Bold) }
                items(c.attendance.take(20)) { a ->
                    Text("• ${a.dateKey}: ${a.status}", style = MaterialTheme.typography.bodySmall)
                }
                item { Text("الاشتراكات (${c.subs.size})", fontWeight = FontWeight.Bold) }
                items(c.subs.take(12)) { s ->
                    Text("• ${s.monthLabel.ifBlank { s.monthKey }}: ${s.status} (${s.amount.toInt()} ج.م)", style = MaterialTheme.typography.bodySmall)
                }
                if (c.messages.isNotEmpty()) {
                    item { Text("رسائل المعلم", fontWeight = FontWeight.Bold) }
                    items(c.messages.take(10)) { m ->
                        Text("• ${m.title}: ${m.body}", style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }
}
