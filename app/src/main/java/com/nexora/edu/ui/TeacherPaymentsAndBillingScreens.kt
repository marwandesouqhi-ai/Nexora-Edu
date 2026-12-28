package com.nexora.edu.ui

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AccountBalanceWallet
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.nexora.edu.data.CloudFunctionsClient
import kotlinx.coroutines.tasks.await
import com.nexora.edu.data.ActiveStudentBillingItem
import com.nexora.edu.data.ManualPayment
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PaymentReceiptDoc
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.PlatformBillingInvoice
import com.nexora.edu.data.ReferralSummary
import com.nexora.edu.data.StorageHelper
import com.nexora.edu.data.Student
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.data.TeacherPaymentSettings
import com.nexora.edu.data.TeacherWallet
import com.nexora.edu.data.WalletAccount
import com.nexora.edu.data.WalletTransaction
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import kotlinx.coroutines.launch

@Composable
fun FeeSetupDialog(
    student: Student,
    onDismiss: () -> Unit,
    onToast: (String) -> Unit,
    onUpdated: (Student) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var feeText by remember { mutableStateOf(PaymentRules.formatAmount(student.monthlyFee)) }
    var error by remember { mutableStateOf<String?>(null) }
    val fee = feeText.trim().toDoubleOrNull()?.takeIf { it in 0.0..1000000.0 }?.let(PaymentRules::round2)
    var busy by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text("تعديل المصروفات: ${student.fullName}") },
        text = {
            OutlinedTextField(
                value = feeText,
                onValueChange = { feeText = it; error = null },
                label = { Text("المصروفات الشهرية (ج.م)") },
                isError = fee == null || error != null,
                supportingText = (if (fee == null) "اكتب مبلغ صحيح" else error)?.let { msg -> { Text(msg) } },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
        },
        confirmButton = {
            Button(enabled = !busy && fee != null, onClick = {
                val newFee = fee ?: return@Button
                busy = true
                scope.launch {
                    runCatching { repo.setMonthlyFee(student.id, newFee) }
                        .onSuccess { res ->
                            onUpdated(student.copy(monthlyFee = newFee))
                            onToast(
                                if (res["monthPaid"] == true) "تم تحديث المصروفات. الشهر ده مدفوع، فالمبلغ الجديد من الشهر الجاي"
                                else "تم تحديث المصروفات"
                            )
                            onDismiss()
                        }
                        .onFailure { error = it.localizedMessage ?: "تعذر التحديث" }
                    busy = false
                }
            }) { Text("حفظ") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("إلغاء") } }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaymentMethodsSheet(
    teacherId: String,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var instapay by remember { mutableStateOf("") }
    var walletNum by remember { mutableStateOf("") }
    var walletHolder by remember { mutableStateOf("") }
    var walletProvider by remember { mutableStateOf("VODAFONE_CASH") }
    var reviewHours by remember { mutableStateOf("48") }
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }

    LaunchedEffect(teacherId) {
        val s = repo.fetchPaymentSettings(teacherId)
        if (s != null) {
            instapay = s.instapay.orEmpty()
            reviewHours = s.reviewWindowHours.toString()
            s.wallets.firstOrNull()?.let {
                walletProvider = it.provider
                walletNum = it.number
                walletHolder = it.holder
            }
        }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("طرق استقبال الدفع من الطلاب") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { CircularProgressIndicator() }
        } else {
            Column(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(instapay, { instapay = it }, label = { Text("عنوان InstaPay (مثال: name@instapay)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Text("المحفظة الإلكترونية", fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf("VODAFONE_CASH" to "فودافون", "ORANGE_CASH" to "أورنج", "ETISALAT_CASH" to "اتصالات", "WE_PAY" to "WE").forEach { (k, label) ->
                        FilterChip(selected = walletProvider == k, onClick = { walletProvider = k }, label = { Text(label) })
                    }
                }
                OutlinedTextField(walletNum, { walletNum = it }, label = { Text("رقم المحفظة") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(walletHolder, { walletHolder = it }, label = { Text("اسم صاحب المحفظة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(reviewHours, { reviewHours = it }, label = { Text("مهلة مراجعة الإيصال (12-72 ساعة)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                Button(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            val wallets = if (walletNum.isNotBlank()) listOf(WalletAccount(walletProvider, walletNum, walletHolder)) else emptyList()
                            runCatching {
                                repo.savePaymentSettings(
                                    TeacherPaymentSettings(
                                        instapay = instapay.takeIf { it.isNotBlank() },
                                        wallets = wallets,
                                        reviewWindowHours = reviewHours.toIntOrNull() ?: 48
                                    )
                                )
                            }.onSuccess { onToast("تم حفظ طرق الدفع بنجاح") }
                                .onFailure { onToast(it.localizedMessage ?: "تعذر الحفظ") }
                            busy = false
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    Text(if (busy) "جارٍ الحفظ..." else "حفظ الإعدادات", fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PaymentReviewSheet(
    teacherId: String,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var filter by remember { mutableStateOf("TODO") }
    var list by remember { mutableStateOf<List<ManualPayment>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var rejectTarget by remember { mutableStateOf<ManualPayment?>(null) }
    var previewUrl by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch {
            loading = true
            list = repo.fetchManualPayments(teacherId, filter)
            loading = false
        }
    }
    LaunchedEffect(teacherId, filter) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("مراجعة إيصالات الدفع") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("TODO" to "بانتظار المراجعة", "ALL" to "الكل", "confirmed" to "مؤكد", "rejected" to "مرفوض").forEach { (k, label) ->
                    FilterChip(selected = filter == k, onClick = { filter = k }, label = { Text(label) })
                }
            }
            if (loading) {
                Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
            } else if (list.isEmpty()) {
                Box(Modifier.fillMaxSize(), Alignment.Center) { Text("لا توجد إيصالات في هذه القائمة") }
            } else {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(list, key = { it.id }) { p ->
                        Card(
                            shape = MaterialTheme.shapes.medium,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(p.studentName, fontWeight = FontWeight.Bold)
                                    Text("${p.amount.toInt()} ج.م", fontWeight = FontWeight.Bold, color = StatusSuccessFg)
                                }
                                Text("${p.monthKey} • ${ParityUtils.formatArabicPayMethod(p.method)} • مرجع: ${p.reference}", style = MaterialTheme.typography.bodySmall)
                                if (p.imageReused) {
                                    Surface(color = StatusDangerBg, shape = RoundedCornerShape(6.dp)) {
                                        Text("تنبيه: صورة إيصال مكررة!", style = MaterialTheme.typography.labelSmall, color = StatusDangerFg, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                    }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    if (!p.receiptPath.isNullOrBlank()) {
                                        OutlinedButton(onClick = {
                                            scope.launch {
                                                previewUrl = StorageHelper.getDownloadUrl(p.receiptPath)
                                                if (previewUrl == null && Firebase.auth.currentUser?.uid != teacherId) {
                                                    // the permission to open receipts travels in the sign-in token: one given a moment ago is not in it yet
                                                    runCatching { StorageHelper.refreshStaffFileAccess() }
                                                    previewUrl = StorageHelper.getDownloadUrl(p.receiptPath)
                                                }
                                                if (previewUrl == null) onToast("تعذر تحميل صورة الإيصال")
                                            }
                                        }) { Text("الإيصال") }
                                    }
                                    if (p.needsReview || p.status == "pending_review") {
                                        Button(onClick = {
                                            scope.launch {
                                                runCatching { repo.reviewManualPayment(p.id, "CONFIRM") }
                                                    .onSuccess { onToast("تم تأكيد الدفع"); reload() }
                                                    .onFailure { onToast(it.localizedMessage ?: "تعذر التأكيد") }
                                            }
                                        }) {
                                            Icon(Icons.Filled.CheckCircle, null, Modifier.size(16.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("تأكيد")
                                        }
                                        OutlinedButton(
                                            onClick = { rejectTarget = p },
                                            colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusDangerFg)
                                        ) {
                                            Icon(Icons.Filled.Close, null, Modifier.size(16.dp))
                                            Spacer(Modifier.width(4.dp))
                                            Text("رفض")
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (previewUrl != null) {
        AlertDialog(
            onDismissRequest = { previewUrl = null },
            title = { Text("صورة الإيصال") },
            text = {
                AsyncImage(
                    model = previewUrl,
                    contentDescription = "Receipt",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier.fillMaxWidth().height(340.dp)
                )
            },
            confirmButton = { TextButton(onClick = { previewUrl = null }) { Text("إغلاق") } }
        )
    }

    if (rejectTarget != null) {
        var reasonCode by remember { mutableStateOf("NOT_RECEIVED") }
        var note by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { rejectTarget = null },
            title = { Text("رفض الإيصال") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    ParityUtils.REJECT_REASONS.forEach { (code, label) ->
                        FilterChip(selected = reasonCode == code, onClick = { reasonCode = code }, label = { Text(label) })
                    }
                    OutlinedTextField(note, { note = it }, label = { Text("ملاحظة للطالب") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(onClick = {
                    val target = rejectTarget ?: return@Button
                    scope.launch {
                        runCatching { repo.reviewManualPayment(target.id, "REJECT", reasonCode, note) }
                            .onSuccess { rejectTarget = null; onToast("تم رفض الإيصال"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر الرفض") }
                    }
                }) { Text("تأكيد الرفض") }
            },
            dismissButton = { TextButton(onClick = { rejectTarget = null }) { Text("إلغاء") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeacherOnlinePaymentsSheet(
    teacherId: String,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    var list by remember { mutableStateOf<List<PaymentReceiptDoc>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(teacherId) {
        list = repo.fetchPaidEnrollments(teacherId)
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("المدفوعات الإلكترونية") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        if (loading) Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { CircularProgressIndicator() }
        else if (list.isEmpty()) Box(Modifier.fillMaxSize().padding(pad), Alignment.Center) { Text("لا توجد مدفوعات إلكترونية بعد") }
        else LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(list, key = { it.paymentId }) { p ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column {
                            Text(p.teacherName, fontWeight = FontWeight.Bold)
                            Text("${p.groupName} • ${p.gateway}", style = MaterialTheme.typography.bodySmall)
                        }
                        Text("${p.amount.toInt()} ج.م", fontWeight = FontWeight.Bold, color = StatusSuccessFg)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeacherWalletSheet(
    teacherId: String,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var wallet by remember { mutableStateOf(TeacherWallet()) }
    var txns by remember { mutableStateOf<List<WalletTransaction>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var showPayout by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            loading = true
            wallet = repo.fetchTeacherWallet(teacherId)
            txns = repo.fetchWalletTransactions(teacherId)
            loading = false
        }
    }
    LaunchedEffect(teacherId) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("محفظة المعلم والسحب") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)
                ) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Filled.AccountBalanceWallet, null, tint = MaterialTheme.colorScheme.primary)
                            Spacer(Modifier.width(8.dp))
                            Text("الرصيد المتاح للسحب", style = MaterialTheme.typography.titleSmall)
                        }
                        Text("${wallet.walletBalance.toInt()} ج.م", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                        Text("الإجمالي: ${wallet.grossRevenue.toInt()} | عمولة المنصة: ${wallet.totalPlatformFee.toInt()} | المسحوب: ${wallet.totalPaidOut.toInt()}", style = MaterialTheme.typography.labelSmall)
                        Button(enabled = wallet.walletBalance > 0, onClick = { showPayout = true }, modifier = Modifier.fillMaxWidth()) {
                            Text("طلب سحب الرصيد")
                        }
                    }
                }
            }
            item { Text("آخر العمليات", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
            if (loading) item { Box(Modifier.fillMaxWidth().padding(20.dp), Alignment.Center) { CircularProgressIndicator() } }
            else if (txns.isEmpty()) item {
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        "لا توجد عمليات مدفوعات إلكترونية مسجلة بعد.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(16.dp)
                    )
                }
            }
            items(txns, key = { it.id }) { t ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column {
                            Text(t.studentName, fontWeight = FontWeight.Bold)
                            Text("الحالة: ${t.payoutStatus}", style = MaterialTheme.typography.labelSmall)
                        }
                        Text("+${t.teacherNetAmount.toInt()} ج.م", fontWeight = FontWeight.Bold, color = StatusSuccessFg)
                    }
                }
            }
        }
    }

    if (showPayout) {
        var method by remember { mutableStateOf("INSTAPAY") }
        var dest by remember { mutableStateOf("") }
        var note by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showPayout = false },
            title = { Text("طلب سحب الرصيد") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("INSTAPAY" to "InstaPay", "WALLET" to "محفظة", "BANK_TRANSFER" to "بنكي").forEach { (k, label) ->
                            FilterChip(selected = method == k, onClick = { method = k }, label = { Text(label) })
                        }
                    }
                    OutlinedTextField(dest, { dest = it }, label = { Text("رقم المحفظة / عنوان InstaPay / الحساب") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(note, { note = it }, label = { Text("ملاحظة (اختياري)") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(enabled = dest.isNotBlank(), onClick = {
                    scope.launch {
                        runCatching { repo.requestWalletPayout(method, dest, note) }
                            .onSuccess { showPayout = false; onToast("تم إرسال طلب السحب بنجاح"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر إرسال الطلب") }
                    }
                }) { Text("إرسال الطلب") }
            },
            dismissButton = { TextButton(onClick = { showPayout = false }) { Text("إلغاء") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PlatformBillSheet(
    teacherId: String,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    val monthKey = remember { ParityUtils.cairoCurrentMonthKey() }
    var activeCount by remember { mutableStateOf(0) }
    var students by remember { mutableStateOf<List<ActiveStudentBillingItem>>(emptyList()) }
    var invoices by remember { mutableStateOf<List<PlatformBillingInvoice>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var disputeStudent by remember { mutableStateOf<ActiveStudentBillingItem?>(null) }

    LaunchedEffect(teacherId, monthKey) {
        val (cnt, stus, invs) = repo.fetchPlatformBilling(teacherId, monthKey)
        activeCount = cnt
        students = stus
        invoices = invs
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("فاتورة المنصة ($monthKey)") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        LazyColumn(Modifier.fillMaxSize().padding(pad).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item {
                Card(shape = MaterialTheme.shapes.large, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("التعرفة: 10 ج.م عن كل طالب نشط شهرياً (أول 30 يوماً مجاناً)", style = MaterialTheme.typography.labelMedium)
                        Text("الطلاب النشطون هذا الشهر: $activeCount", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                        Text("التقدير الحالي: ${activeCount * 10} ج.م", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
            item { TeacherReferralCard(onToast = onToast) }
            if (loading) item { CircularProgressIndicator() }
            if (invoices.isNotEmpty()) {
                item { Text("الفواتير السابقة", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
                items(invoices, key = { it.id }) { inv ->
                    Card(
                        shape = MaterialTheme.shapes.medium,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                    ) {
                        Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Column {
                                Text("${inv.monthLabel.ifBlank { inv.monthKey }} • #${inv.invoiceNo}", fontWeight = FontWeight.Bold)
                                Text("${inv.billedCount} طالب × ${inv.pricePerStudent.toInt()} ج.م", style = MaterialTheme.typography.labelSmall)
                            }
                            Surface(color = if (inv.status == "PAID" || inv.status == "FREE") StatusSuccessBg else StatusDangerBg, shape = RoundedCornerShape(8.dp)) {
                                Text(inv.status, color = if (inv.status == "PAID" || inv.status == "FREE") StatusSuccessFg else StatusDangerFg, modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp), style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }
                }
            }
            item { Text("الطلاب المحسوبون هذا الشهر", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
            items(students, key = { it.studentId }) { st ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(st.studentName, fontWeight = FontWeight.Bold)
                            Text("الأسباب: ${st.reasons.joinToString("، ")}", style = MaterialTheme.typography.labelSmall)
                        }
                        TextButton(onClick = { disputeStudent = st }) { Text("اعتراض") }
                    }
                }
            }
        }
    }

    if (disputeStudent != null) {
        var reason by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { disputeStudent = null },
            title = { Text("فتح اعتراض: ${disputeStudent!!.studentName}") },
            text = {
                OutlinedTextField(reason, { reason = it }, label = { Text("سبب الاعتراض (5 أحرف على الأقل)") }, modifier = Modifier.fillMaxWidth())
            },
            confirmButton = {
                Button(enabled = reason.trim().length >= 5, onClick = {
                    scope.launch {
                        runCatching { repo.openBillingDispute(monthKey, disputeStudent!!.studentId, reason) }
                            .onSuccess { disputeStudent = null; onToast("تم إرسال الاعتراض بنجاح") }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر الإرسال") }
                    }
                }) { Text("إرسال") }
            },
            dismissButton = { TextButton(onClick = { disputeStudent = null }) { Text("إلغاء") } }
        )
    }
}

@Composable
fun TeacherReferralCard(onToast: (String) -> Unit) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    var summary by remember { mutableStateOf<ReferralSummary?>(null) }

    LaunchedEffect(Unit) {
        summary = runCatching { repo.getMyReferralSummary() }.getOrNull()
    }

    val s = summary ?: return
    if (s.referralCode.isBlank()) return

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.ReceiptLong, null, tint = MaterialTheme.colorScheme.primary)
                Spacer(Modifier.width(8.dp))
                Text("كود الدعوة والإحالات", fontWeight = FontWeight.Bold)
            }
            Text("كودك: ${s.referralCode} • عدد الدعوات: ${s.referredCount} • رصيد طلاب مجاني: ${s.freeStudentCredits}", style = MaterialTheme.typography.bodySmall)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = {
                    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                    cm.setPrimaryClip(ClipData.newPlainText("referral", s.referralCode))
                    onToast("تم نسخ كود الإحالة: ${s.referralCode}")
                }, modifier = Modifier.weight(1f)) {
                    Icon(Icons.Filled.ContentCopy, null, Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("نسخ الكود")
                }
                Button(onClick = {
                    val send = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(android.content.Intent.EXTRA_TEXT, "انضم لمنصة Nexora Edu بكود الدعوة: ${s.referralCode}\n${s.shareUrl}")
                    }
                    context.startActivity(android.content.Intent.createChooser(send, "مشاركة رابط الدعوة"))
                }, modifier = Modifier.weight(1f)) {
                    Icon(Icons.Filled.Share, null, Modifier.size(16.dp))
                    Spacer(Modifier.width(4.dp))
                    Text("مشاركة")
                }
            }
        }
    }
}
