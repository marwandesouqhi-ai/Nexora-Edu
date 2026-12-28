package com.nexora.edu.ui

import android.content.Context
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.Cancel
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Restore
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.ActivityLogItem
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.SessionChange
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.data.TeacherNotification
import com.nexora.edu.data.TuitionPayment
import com.nexora.edu.ui.theme.LocalIsDarkTheme
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerBgDark
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun DailyCollectionCard(
    teacherId: String,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val today = remember { ParityUtils.cairoTodayDateKey() }
    var payments by remember { mutableStateOf<List<TuitionPayment>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(teacherId, today) {
        loading = true
        payments = repo.fetchDailyCollection(teacherId, today)
        loading = false
    }

    val total = payments.sumOf { it.amount }
    val cashSum = payments.filter { it.method == "CASH" }.sumOf { it.amount }
    val walletSum = payments.filter { it.method == "WALLET" }.sumOf { it.amount }
    val transferSum = payments.filter { it.method == "TRANSFER" }.sumOf { it.amount }

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Filled.Payments, null, tint = StatusSuccessFg, modifier = Modifier.size(20.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("تحصيل اليوم ($today)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                }
                if (loading) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp)
                else Text("${total.toInt()} ج.م", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = StatusSuccessFg)
            }
            if (!loading) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    MiniStatChip("كاش: ${cashSum.toInt()}", Modifier.weight(1f))
                    MiniStatChip("محفظة: ${walletSum.toInt()}", Modifier.weight(1f))
                    MiniStatChip("تحويل: ${transferSum.toInt()}", Modifier.weight(1f))
                }
                Text(
                    "عدد الإيصالات اليوم: ${payments.size}",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

@Composable
private fun MiniStatChip(text: String, modifier: Modifier = Modifier) {
    Surface(
        shape = RoundedCornerShape(8.dp),
        color = MaterialTheme.colorScheme.surfaceContainerLow,
        modifier = modifier
    ) {
        Text(
            text = text,
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 6.dp)
        )
    }
}

/**
 * Collection breakdown donut chart mirroring web-teacher/src/components/CollectionPie.tsx.
 */
@Composable
fun CollectionPieCard(
    totalCollected: Double,
    totalExpected: Double,
    modifier: Modifier = Modifier
) {
    val isDark = LocalIsDarkTheme.current
    val remaining = (totalExpected - totalCollected).coerceAtLeast(0.0)
    val sum = (totalCollected + remaining).coerceAtLeast(1.0)
    val sweepCollected = ((totalCollected / sum) * 360.0).toFloat()
    val pct = if (totalExpected > 0) ((totalCollected / totalExpected) * 100.0).toInt().coerceIn(0, 100) else 0
    val remainingTrack = if (isDark) StatusDangerBgDark else StatusDangerBg

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = modifier.fillMaxWidth()
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(16.dp)
        ) {
            Box(contentAlignment = Alignment.Center, modifier = Modifier.size(84.dp)) {
                Canvas(modifier = Modifier.size(84.dp)) {
                    drawArc(
                        color = remainingTrack,
                        startAngle = 0f,
                        sweepAngle = 360f,
                        useCenter = false,
                        style = Stroke(width = 14.dp.toPx(), cap = StrokeCap.Butt)
                    )
                    drawArc(
                        color = Color(0xFF10B981),
                        startAngle = -90f,
                        sweepAngle = sweepCollected,
                        useCenter = false,
                        style = Stroke(width = 14.dp.toPx(), cap = StrokeCap.Round)
                    )
                }
                Text("$pct%", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.width(16.dp))
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("نسبة التحصيل الشهري", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                Text("المحصل: ${totalCollected.toInt()} ج.م", style = MaterialTheme.typography.bodySmall, color = StatusSuccessFg)
                Text("المتبقي: ${remaining.toInt()} ج.م", style = MaterialTheme.typography.bodySmall, color = StatusDangerFg)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SessionsBoardSheet(
    teacherId: String,
    schedules: List<ClassSchedule>,
    availableGroups: List<String>,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var changes by remember { mutableStateOf<List<SessionChange>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var showAddExtra by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            loading = true
            changes = repo.fetchSessionChanges(teacherId)
            loading = false
        }
    }

    LaunchedEffect(teacherId) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("لوحة الحصص والجدول") },
                navigationIcon = {
                    IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) }
                },
                actions = {
                    IconButton(onClick = { showAddExtra = true }) { Icon(Icons.Filled.Add, "حصة إضافية") }
                }
            )
        }
    ) { pad ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (loading) {
                item { Box(Modifier.fillMaxWidth(), Alignment.Center) { CircularProgressIndicator() } }
            }
            item {
                Text("التعديلات الحالية (إلغاء / إضافية)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            if (changes.isEmpty() && !loading) {
                item {
                    Text("لا توجد حصص ملغاة أو إضافية مسجلة حالياً.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            items(changes, key = { it.id }) { ch ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(
                        containerColor = if (ch.kind == "CANCELLED") StatusDangerBg.copy(alpha = 0.35f) else StatusSuccessBg.copy(alpha = 0.35f)
                    )
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth().padding(12.dp)
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                "${if (ch.kind == "CANCELLED") "حصة ملغاة" else "حصة إضافية"} • ${ch.groupName}",
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                "${ch.dateKey} • ${ch.startTime} ${ch.note}",
                                style = MaterialTheme.typography.bodySmall
                            )
                        }
                        IconButton(onClick = {
                            scope.launch {
                                runCatching { repo.undoSessionChange(ch.id) }
                                    .onSuccess { onToast("تم التراجع بنجاح"); reload() }
                                    .onFailure { onToast(it.localizedMessage ?: "تعذر التراجع") }
                            }
                        }) {
                            Icon(Icons.Filled.Restore, "تراجع")
                        }
                    }
                }
            }

            item {
                Spacer(Modifier.height(6.dp))
                Text("الحصص الأسبوعية الثابتة", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            items(schedules, key = { it.id }) { sch ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth().padding(12.dp)
                    ) {
                        Icon(Icons.Filled.Schedule, null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Text(sch.groupName, fontWeight = FontWeight.Bold)
                            Text("${sch.dayOfWeek} • ${sch.startTime} ${sch.location.orEmpty()}", style = MaterialTheme.typography.bodySmall)
                        }
                        OutlinedButton(onClick = {
                            val today = ParityUtils.cairoTodayDateKey()
                            scope.launch {
                                runCatching { repo.cancelSession(teacherId, sch.id, today, "إلغاء سريع") }
                                    .onSuccess { onToast("تم إلغاء حصة اليوم"); reload() }
                                    .onFailure { onToast(it.localizedMessage ?: "تعذر الإلغاء") }
                            }
                        }) {
                            Icon(Icons.Filled.Cancel, null, Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("إلغاء اليوم")
                        }
                    }
                }
            }
        }
    }

    if (showAddExtra) {
        var groupName by remember { mutableStateOf(availableGroups.firstOrNull().orEmpty()) }
        var dateKey by remember { mutableStateOf(ParityUtils.cairoTodayDateKey()) }
        var startTime by remember { mutableStateOf("04:00 م") }
        var location by remember { mutableStateOf("") }
        var note by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddExtra = false },
            title = { Text("إضافة حصة إضافية") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(groupName, { groupName = it }, label = { Text("المجموعة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(dateKey, { dateKey = it }, label = { Text("التاريخ (YYYY-MM-DD)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(startTime, { startTime = it }, label = { Text("الوقت (مثال: 04:00 م)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(location, { location = it }, label = { Text("المكان") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(note, { note = it }, label = { Text("ملاحظة") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        runCatching {
                            repo.addExtraSession(teacherId, groupName, dateKey, startTime, null, location, note)
                        }.onSuccess {
                            showAddExtra = false
                            onToast("تمت إضافة الحصة الإضافية")
                            reload()
                        }.onFailure { onToast(it.localizedMessage ?: "تعذرت الإضافة") }
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(onClick = { showAddExtra = false }) { Text("إلغاء") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ActivityLogSheet(
    teacherId: String,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    var itemsList by remember { mutableStateOf<List<ActivityLogItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    val fmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    LaunchedEffect(teacherId) {
        loading = true
        itemsList = repo.fetchActivityLog(teacherId)
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("سجل النشاط والعمليات") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { CircularProgressIndicator() }
        } else if (itemsList.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { Text("لا توجد عمليات مسجلة بعد") }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(itemsList, key = { it.id }) { item ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.fillMaxWidth().padding(12.dp)
                        ) {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier.size(36.dp).clip(CircleShape).background(MaterialTheme.colorScheme.primaryContainer)
                            ) {
                                Icon(Icons.Filled.History, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
                            }
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f)) {
                                Text(ParityUtils.formatActivityType(item.type), fontWeight = FontWeight.Bold)
                                if (item.studentName.isNotBlank()) Text(item.studentName, style = MaterialTheme.typography.bodySmall)
                                if (item.details.isNotBlank()) Text(item.details, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                if (item.createdAtMs > 0L) {
                                    Text(fmt.format(Date(item.createdAtMs)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsInboxSheet(
    ownerUid: String,
    isAssistant: Boolean,
    canReviewPayments: Boolean,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val prefs = remember(context) { context.getSharedPreferences("nexora_notifications", Context.MODE_PRIVATE) }
    var list by remember { mutableStateOf<List<TeacherNotification>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    val fmt = remember { SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US) }

    LaunchedEffect(ownerUid) {
        loading = true
        list = repo.fetchNotifications(ownerUid, isAssistant, canReviewPayments)
        prefs.edit().putLong("last_read_$ownerUid", System.currentTimeMillis()).apply()
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الإشعارات والرسائل") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { CircularProgressIndicator() }
        } else if (list.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { Text("لا توجد إشعارات حالياً") }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(list, key = { it.id }) { n ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.Top) {
                            Icon(
                                if (n.source == "BROADCAST") Icons.Filled.Campaign else Icons.Filled.Notifications,
                                null,
                                tint = MaterialTheme.colorScheme.primary
                            )
                            Spacer(Modifier.width(10.dp))
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(n.title, fontWeight = FontWeight.Bold)
                                Text(n.body, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                if (n.createdAtMs > 0L) {
                                    Text(fmt.format(Date(n.createdAtMs)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
