package com.nexora.edu.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Payment
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.filled.Upload
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.nexora.edu.R
import com.nexora.edu.data.EasyKashPaymentResult
import com.nexora.edu.data.MarketplaceSettings
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PaymentReceiptDoc
import com.nexora.edu.data.StudentChargeItem
import com.nexora.edu.data.StudentCloudRepository
import com.nexora.edu.data.StudentDashboardDoc
import com.nexora.edu.data.TeacherPaymentSettings
import com.nexora.edu.ui.theme.adaptiveDangerColors
import com.nexora.edu.ui.theme.adaptiveSuccessColors
import com.nexora.edu.ui.theme.adaptiveWarningColors
import kotlinx.coroutines.launch

@Composable
fun StudentPaymentsTab(
    uid: String,
    studentName: String,
    studentEmail: String,
    studentPhone: String,
    dashboard: StudentDashboardDoc?,
    isOnline: Boolean = true,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    var receipts by remember { mutableStateOf<List<PaymentReceiptDoc>>(emptyList()) }
    var settings by remember { mutableStateOf(MarketplaceSettings()) }
    var loading by remember { mutableStateOf(true) }
    var payTarget by remember { mutableStateOf<StudentChargeItem?>(null) }
    var showEasyKash by remember { mutableStateOf(false) }

    val (successBg, successFg) = adaptiveSuccessColors()
    val (warnBg, warnFg) = adaptiveWarningColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()

    LaunchedEffect(uid) {
        receipts = repo.fetchMyReceipts(uid)
        settings = repo.fetchMarketplaceSettings()
        loading = false
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Text("المدفوعات والإيصالات", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        }
        if (!isOnline) {
            item {
                Surface(color = warnBg, shape = RoundedCornerShape(10.dp), modifier = Modifier.fillMaxWidth()) {
                    Text(
                        stringResource(R.string.offline_cf_disabled),
                        color = warnFg,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }
        if (dashboard != null) {
            // Only show the online gateway button if enabled on platform_settings/marketplace
            if (settings.gatewayEnabled) {
                item {
                    Button(
                        enabled = isOnline,
                        onClick = { showEasyKash = true },
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Icon(Icons.Filled.Payment, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("دفع إلكتروني (بطاقة / فوري / محفظة)")
                    }
                }
            }
            item { Text("اشتراكات ${dashboard.teacherName}", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
            items(dashboard.charges, key = { it.id }) { c ->
                val isPaid = c.status == "PAID"
                val revStatus = c.reviewStatus
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(c.monthLabel.ifBlank { c.monthKey }, fontWeight = FontWeight.Bold)
                                Text("${c.amount.toInt()} ${dashboard.currency}", style = MaterialTheme.typography.bodySmall)
                            }
                            when {
                                isPaid -> Surface(color = successBg, shape = RoundedCornerShape(8.dp)) {
                                    Text(
                                        stringResource(R.string.payment_status_paid),
                                        color = successFg,
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                                revStatus == "pending_review" || revStatus == "waiting" -> Surface(color = warnBg, shape = RoundedCornerShape(8.dp)) {
                                    Text(
                                        stringResource(R.string.payment_status_pending),
                                        color = warnFg,
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                                revStatus == "confirmed" || revStatus == "auto_confirmed" -> Surface(color = successBg, shape = RoundedCornerShape(8.dp)) {
                                    Text(
                                        stringResource(R.string.payment_status_approved),
                                        color = successFg,
                                        style = MaterialTheme.typography.labelSmall,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                                revStatus == "rejected" -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Surface(color = dangerBg, shape = RoundedCornerShape(8.dp)) {
                                        Text(
                                            stringResource(R.string.payment_status_rejected),
                                            color = dangerFg,
                                            style = MaterialTheme.typography.labelSmall,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                    Button(enabled = isOnline, onClick = { payTarget = c }) { Text("إرسال") }
                                }
                                else -> Button(enabled = isOnline, onClick = { payTarget = c }) { Text("إرسال إيصال") }
                            }
                        }
                        if (revStatus == "rejected" && !c.reviewReason.isNullOrBlank()) {
                            Text(
                                text = "سبب الرفض: ${c.reviewReason}",
                                style = MaterialTheme.typography.labelSmall,
                                color = dangerFg
                            )
                        }
                    }
                }
            }
        }
        item {
            Spacer(Modifier.height(6.dp))
            Text("إيصالات الدفع الإلكتروني (${receipts.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        }
        if (loading) item { Box(Modifier.fillMaxWidth().padding(16.dp), Alignment.Center) { CircularProgressIndicator() } }
        else if (receipts.isEmpty()) item { Text("لا توجد إيصالات إلكترونية بعد", style = MaterialTheme.typography.bodySmall) }
        else items(receipts, key = { it.receiptNumber }) { r ->
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Filled.ReceiptLong, null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.width(8.dp))
                        Column {
                            Text(r.teacherName, fontWeight = FontWeight.Bold)
                            Text("#${r.receiptNumber} • ${r.gateway}", style = MaterialTheme.typography.labelSmall)
                        }
                    }
                    Text("${r.totalAmount.toInt()} ${r.currency}", fontWeight = FontWeight.Bold, color = successFg)
                }
            }
        }
    }

    if (payTarget != null && dashboard != null) {
        PayTeacherDialog(
            uid = uid,
            dashboard = dashboard,
            charge = payTarget!!,
            isOnline = isOnline,
            onDismiss = { payTarget = null },
            onToast = onToast
        )
    }

    if (showEasyKash && dashboard != null) {
        EasyKashCheckoutSheet(
            teacherId = dashboard.teacherId,
            groupId = dashboard.groupNames.firstOrNull()?.let { ParityUtils.groupIdFor(dashboard.teacherId, it) }.orEmpty(),
            studentName = studentName,
            studentEmail = studentEmail,
            studentPhone = studentPhone,
            onDismiss = { showEasyKash = false },
            onToast = onToast
        )
    }
}

@Composable
fun PayTeacherDialog(
    uid: String,
    dashboard: StudentDashboardDoc,
    charge: StudentChargeItem,
    isOnline: Boolean = true,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var settings by remember { mutableStateOf<TeacherPaymentSettings?>(null) }
    var method by remember { mutableStateOf("INSTAPAY") }
    var reference by remember { mutableStateOf("") }
    var receiptUri by remember { mutableStateOf<Uri?>(null) }
    var busy by remember { mutableStateOf(false) }
    var uploadError by remember { mutableStateOf<String?>(null) }
    val copiedText = stringResource(R.string.payment_copied)

    fun copyValue(label: String, value: String) {
        val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, value))
        onToast("$copiedText: $value")
    }

    fun submitReceipt() {
        val uri = receiptUri ?: return
        if (busy || !isOnline) return
        busy = true
        uploadError = null
        scope.launch {
            runCatching {
                repo.submitManualPaymentWithReceipt(
                    context = context,
                    receiptUri = uri,
                    teacherId = dashboard.teacherId,
                    uid = uid,
                    studentId = dashboard.studentId,
                    monthKey = charge.monthKey,
                    method = method,
                    amount = charge.amount,
                    reference = reference
                )
            }.onSuccess {
                onToast("تم رفع الإيصال وإرساله للمراجعة بنجاح")
                onDismiss()
            }.onFailure {
                uploadError = it.localizedMessage ?: "تعذر رفع الإيصال، حاول مرة أخرى"
            }
            busy = false
        }
    }

    LaunchedEffect(dashboard.teacherId) {
        settings = repo.fetchTeacherPaymentSettings(dashboard.teacherId)
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) {
            receiptUri = uri
            uploadError = null
        }
    }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("دفع ${charge.monthLabel.ifBlank { charge.monthKey }}") },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Text(stringResource(R.string.payment_step_1), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf("INSTAPAY" to "InstaPay", "VODAFONE_CASH" to "فودافون", "ORANGE_CASH" to "أورنج").forEach { (k, label) ->
                        FilterChip(method == k, { method = k }, label = { Text(label) })
                    }
                }

                Text(stringResource(R.string.payment_step_2), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                if (!settings?.instapay.isNullOrBlank()) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text("InstaPay: ${settings!!.instapay}", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        IconButton(onClick = { copyValue("InstaPay", settings!!.instapay!!) }) {
                            Icon(Icons.Filled.ContentCopy, stringResource(R.string.payment_copy_label), Modifier.size(18.dp))
                        }
                    }
                }
                settings?.wallets?.forEach { w ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                        Text("${ParityUtils.formatArabicPayMethod(w.provider)}: ${w.number}", style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f))
                        IconButton(onClick = { copyValue(w.provider, w.number) }) {
                            Icon(Icons.Filled.ContentCopy, stringResource(R.string.payment_copy_label), Modifier.size(18.dp))
                        }
                    }
                }

                Text(
                    stringResource(R.string.payment_step_3, "${charge.amount.toInt()} ${dashboard.currency}"),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold
                )

                Text(stringResource(R.string.payment_step_4), style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                OutlinedTextField(
                    value = reference,
                    onValueChange = { reference = it },
                    label = { Text("رقم العملية / المرجع") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedButton(onClick = { picker.launch("image/*") }, enabled = !busy, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Filled.Upload, null, Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text(if (receiptUri != null) "تغيير صورة الإيصال" else "اختر صورة الإيصال")
                }

                if (receiptUri != null) {
                    AsyncImage(
                        model = receiptUri,
                        contentDescription = "معاينة الإيصال",
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxWidth().height(160.dp).clip(RoundedCornerShape(10.dp))
                    )
                }

                if (busy) {
                    LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
                    Text(stringResource(R.string.payment_uploading), style = MaterialTheme.typography.labelSmall)
                }

                if (uploadError != null) {
                    Text(uploadError!!, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    OutlinedButton(onClick = { submitReceipt() }, enabled = !busy && isOnline, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Filled.Refresh, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text(stringResource(R.string.payment_retry))
                    }
                }

                Text(stringResource(R.string.payment_step_5), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            Button(
                enabled = !busy && isOnline && receiptUri != null && reference.isNotBlank(),
                onClick = { submitReceipt() }
            ) { Text(if (busy) "جارٍ الرفع..." else "إرسال للمراجعة") }
        },
        dismissButton = { TextButton(enabled = !busy, onClick = onDismiss) { Text("إلغاء") } }
    )
}

@Composable
fun EasyKashCheckoutSheet(
    teacherId: String,
    groupId: String,
    studentName: String,
    studentEmail: String,
    studentPhone: String,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var method by remember { mutableStateOf("card") }
    var phone by remember { mutableStateOf(studentPhone) }
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<EasyKashPaymentResult?>(null) }
    val (successBg, successFg) = adaptiveSuccessColors()

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("الدفع الإلكتروني") },
        text = {
            if (result != null) {
                val r = result!!
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("الإجمالي: ${r.totalAmount} ${r.currency}", fontWeight = FontWeight.Bold)
                    if (!r.referenceCode.isNullOrBlank()) {
                        Surface(color = successBg, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                            Text("كود فوري: ${r.referenceCode}", color = successFg, fontWeight = FontWeight.Bold, modifier = Modifier.padding(12.dp))
                        }
                    }
                    if (!r.redirectUrl.isNullOrBlank()) {
                        Button(onClick = {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(r.redirectUrl))) }
                        }, modifier = Modifier.fillMaxWidth()) { Text("إكمال الدفع الآمن") }
                    }
                }
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("card" to "بطاقة", "fawry" to "فوري", "wallet" to "محفظة").forEach { (k, label) ->
                            FilterChip(method == k, { method = k }, label = { Text(label) })
                        }
                    }
                    OutlinedTextField(
                        value = phone,
                        onValueChange = { phone = it },
                        label = { Text("رقم الهاتف") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        },
        confirmButton = {
            if (result == null) {
                Button(enabled = !busy && phone.isNotBlank(), onClick = {
                    busy = true
                    scope.launch {
                        runCatching {
                            repo.createEasyKashPayment(teacherId, groupId, method, studentName, studentEmail, phone)
                        }.onSuccess { result = it }
                            .onFailure { onToast("بوابة الدفع الإلكتروني غير متاحة حالياً") }
                        busy = false
                    }
                }) { Text(if (busy) "جارٍ التجهيز..." else "متابعة للدفع") }
            } else {
                TextButton(onClick = onDismiss) { Text("إغلاق") }
            }
        },
        dismissButton = { if (result == null) TextButton(onClick = onDismiss) { Text("إلغاء") } }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun StudentSupportAndContactSheet(
    uid: String,
    name: String,
    email: String,
    phone: String,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var subject by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الدعم الفني والتواصل") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.back_action_cd)) } }
            )
        }
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.SupportAgent, null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("إرسال تذكرة دعم أو شكوى", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
            OutlinedTextField(subject, { subject = it }, label = { Text("عنوان المشكلة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(description, { description = it }, label = { Text("التفاصيل") }, modifier = Modifier.fillMaxWidth(), minLines = 4)
            Button(
                enabled = !busy && subject.isNotBlank() && description.length >= 10,
                onClick = {
                    busy = true
                    scope.launch {
                        runCatching {
                            repo.createStudentSupportTicket(uid, name, email, "STUDENT", "TECHNICAL", subject, description)
                        }.onSuccess {
                            onToast("تم إرسال تذكرة الدعم بنجاح")
                            onClose()
                        }.onFailure {
                            onToast("تعذر إرسال التذكرة، حاول مرة أخرى")
                        }
                        busy = false
                    }
                },
                modifier = Modifier.fillMaxWidth().height(50.dp)
            ) {
                Text(if (busy) "جارٍ الإرسال..." else "إرسال التذكرة", fontWeight = FontWeight.Bold)
            }
            OutlinedButton(
                onClick = {
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/201006836041")))
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) { Text("تواصل سريع عبر واتساب") }
        }
    }
}
