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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.EnrollmentRequest
import com.nexora.edu.data.PublicOffering
import com.nexora.edu.data.PublicTeacherProfile
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.ui.theme.StatusDangerFg
import kotlinx.coroutines.launch

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MarketplaceTeacherSheet(
    teacherId: String,
    teacherName: String,
    defaultSubject: String,
    requestsOnly: Boolean,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { TeacherCloudRepository(context) }
    val scope = rememberCoroutineScope()
    // an assistant answers requests; the public page and its offers stay with the teacher
    var tab by remember { mutableIntStateOf(if (requestsOnly) 2 else 0) }
    var profile by remember { mutableStateOf<PublicTeacherProfile?>(null) }
    var offerings by remember { mutableStateOf<List<PublicOffering>>(emptyList()) }
    var requests by remember { mutableStateOf<List<EnrollmentRequest>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var showAddOffering by remember { mutableStateOf(false) }
    var approveReq by remember { mutableStateOf<EnrollmentRequest?>(null) }
    var rejectReq by remember { mutableStateOf<EnrollmentRequest?>(null) }

    fun reload() {
        scope.launch {
            loading = true
            if (!requestsOnly) {
                profile = repo.fetchPublicTeacherProfile(teacherId)
                offerings = repo.fetchPublicOfferings(teacherId)
            }
            requests = repo.fetchEnrollmentRequests(teacherId)
            loading = false
        }
    }
    LaunchedEffect(teacherId) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (requestsOnly) "طلبات الاشتراك" else "صفحة المتجر وطلبات الطلاب") },
                navigationIcon = { IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } },
                actions = {
                    if (tab == 1) {
                        IconButton(onClick = { showAddOffering = true }) { Icon(Icons.Filled.Add, "إضافة عرض") }
                    }
                }
            )
        }
    ) { pad ->
        Column(Modifier.fillMaxSize().padding(pad)) {
            if (!requestsOnly) TabRow(selectedTabIndex = tab) {
                Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("الملف العام") })
                Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("العروض (${offerings.size})") })
                Tab(selected = tab == 2, onClick = { tab = 2 }, text = { Text("الطلبات (${requests.count { it.status == "PENDING" }})") })
            }
            if (loading) {
                Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
            } else when (tab) {
                0 -> {
                    var name by remember(profile) { mutableStateOf(profile?.displayName?.ifBlank { teacherName } ?: teacherName) }
                    var bio by remember(profile) { mutableStateOf(profile?.bio.orEmpty()) }
                    var phone by remember(profile) { mutableStateOf(profile?.phone.orEmpty()) }
                    var gov by remember(profile) { mutableStateOf(profile?.governorate.orEmpty()) }
                    var city by remember(profile) { mutableStateOf(profile?.city.orEmpty()) }
                    var center by remember(profile) { mutableStateOf(profile?.centerName.orEmpty()) }
                    var fee by remember(profile) { mutableStateOf((profile?.minMonthlyFee ?: 0.0).toInt().toString()) }
                    var busy by remember { mutableStateOf(false) }
                    // edits of a published page show at once, there is nothing to send for review
                    val published = profile?.listingStatus == "PUBLISHED"

                    Column(
                        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Text("الحالة: ${profile?.listingStatus ?: "DRAFT"} • التقييم: ${profile?.averageRating ?: 0.0}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.primary)
                        OutlinedTextField(name, { name = it }, label = { Text("الاسم المعروض للطلاب") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(bio, { bio = it }, label = { Text("نبذة عن المعلم") }, modifier = Modifier.fillMaxWidth(), minLines = 3)
                        OutlinedTextField(phone, { phone = it }, label = { Text("رقم التواصل") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone), singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(gov, { gov = it }, label = { Text("المحافظة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(city, { city = it }, label = { Text("المدينة / المنطقة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(center, { center = it }, label = { Text("اسم السنتر (اختياري)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(fee, { fee = it }, label = { Text("أقل سعر شهري (ج.م)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(enabled = !busy, onClick = {
                                busy = true
                                scope.launch {
                                    runCatching {
                                        repo.savePublicTeacherProfile(
                                            PublicTeacherProfile(
                                                teacherId = teacherId,
                                                displayName = name,
                                                bio = bio,
                                                phone = phone,
                                                subjects = listOf(defaultSubject),
                                                governorate = gov,
                                                city = city,
                                                centerName = center,
                                                minMonthlyFee = fee.toDoubleOrNull() ?: 0.0
                                            ),
                                            submitForReview = false,
                                            formLoaded = profile != null
                                        )
                                    }.onSuccess { onToast(if (published) "تم حفظ التعديلات" else "تم حفظ المسودة"); reload() }
                                        .onFailure { onToast(it.localizedMessage ?: "تعذر الحفظ") }
                                    busy = false
                                }
                            }, modifier = Modifier.weight(1f)) { Text(if (published) "حفظ التعديلات" else "حفظ مسودة") }
                            if (!published) Button(enabled = !busy, onClick = {
                                busy = true
                                scope.launch {
                                    runCatching {
                                        repo.savePublicTeacherProfile(
                                            PublicTeacherProfile(
                                                teacherId = teacherId,
                                                displayName = name,
                                                bio = bio,
                                                phone = phone,
                                                subjects = listOf(defaultSubject),
                                                governorate = gov,
                                                city = city,
                                                centerName = center,
                                                minMonthlyFee = fee.toDoubleOrNull() ?: 0.0
                                            ),
                                            submitForReview = true,
                                            formLoaded = profile != null
                                        )
                                    }.onSuccess { onToast("تم إرسال الملف للمراجعة"); reload() }
                                        .onFailure { onToast(it.localizedMessage ?: "تعذر الإرسال") }
                                    busy = false
                                }
                            }, modifier = Modifier.weight(1f)) { Text("إرسال للمراجعة") }
                        }
                    }
                }
                1 -> {
                    LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(offerings, key = { it.id }) { o ->
                            Card(
                                shape = MaterialTheme.shapes.medium,
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                            ) {
                                Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(o.title, fontWeight = FontWeight.Bold)
                                        Text("${o.gradeLevel} • ${o.deliveryMode} • ${o.price.toInt()} ج.م", style = MaterialTheme.typography.bodySmall)
                                    }
                                    IconButton(onClick = {
                                        scope.launch {
                                            runCatching { repo.deletePublicOffering(o.id) }
                                                .onSuccess { onToast("تم حذف العرض"); reload() }
                                        }
                                    }) { Icon(Icons.Filled.Delete, null, tint = StatusDangerFg) }
                                }
                            }
                        }
                    }
                }
                2 -> {
                    LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(requests, key = { it.requestId }) { r ->
                            Card(
                                shape = MaterialTheme.shapes.medium,
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                            ) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(r.studentName, fontWeight = FontWeight.Bold)
                                        Text(r.status, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                                    }
                                    Text("${r.offeringTitle} • ${r.studentPhone} • ${r.totalAmount.toInt()} ج.م", style = MaterialTheme.typography.bodySmall)
                                    if (r.studentNote.isNotBlank()) Text("ملاحظة: ${r.studentNote}", style = MaterialTheme.typography.labelSmall)
                                    if (r.status == "PENDING" || r.status == "AWAITING_PAYMENT") {
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Button(onClick = { approveReq = r }, modifier = Modifier.weight(1f)) {
                                                Icon(Icons.Filled.Check, null, Modifier.size(16.dp))
                                                Spacer(Modifier.width(4.dp))
                                                Text("قبول")
                                            }
                                            OutlinedButton(
                                                onClick = { rejectReq = r },
                                                colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusDangerFg),
                                                modifier = Modifier.weight(1f)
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
    }

    if (showAddOffering) {
        var title by remember { mutableStateOf("") }
        var grade by remember { mutableStateOf("الصف الثالث الثانوي") }
        var mode by remember { mutableStateOf("ONLINE") }
        var price by remember { mutableStateOf("300") }
        var group by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddOffering = false },
            title = { Text("عرض اشتراك جديد") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it }, label = { Text("عنوان المجموعة / الكورس") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(grade, { grade = it }, label = { Text("الصف الدراسي") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("ONLINE" to "أونلاين", "OFFLINE" to "حضوري", "HYBRID" to "هجين").forEach { (k, label) ->
                            FilterChip(selected = mode == k, onClick = { mode = k }, label = { Text(label) })
                        }
                    }
                    OutlinedTextField(price, { price = it }, label = { Text("السعر الشهري (ج.م)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(group, { group = it }, label = { Text("اسم المجموعة المرتبطة") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(enabled = title.isNotBlank(), onClick = {
                    val p = price.toDoubleOrNull() ?: 0.0
                    scope.launch {
                        runCatching {
                            repo.savePublicOffering(
                                PublicOffering(
                                    teacherId = teacherId,
                                    teacherName = teacherName,
                                    subject = defaultSubject,
                                    gradeLevel = grade,
                                    title = title,
                                    deliveryMode = mode,
                                    price = p,
                                    onlinePrice = p,
                                    offlinePrice = p,
                                    linkedGroupName = group.ifBlank { title }
                                )
                            )
                        }.onSuccess { showAddOffering = false; onToast("تمت إضافة العرض"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذرت الإضافة") }
                    }
                }) { Text("حفظ") }
            },
            dismissButton = { TextButton(onClick = { showAddOffering = false }) { Text("إلغاء") } }
        )
    }

    if (approveReq != null) {
        var reply by remember { mutableStateOf("") }
        var markPaid by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { approveReq = null },
            title = { Text("قبول طلب: ${approveReq!!.studentName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(reply, { reply = it }, label = { Text("رسالة ترحيب للطالب (اختياري)") }, modifier = Modifier.fillMaxWidth())
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = markPaid, onCheckedChange = { markPaid = it })
                        Text("تسجيل هذا الشهر كمدفوع الآن")
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val req = approveReq ?: return@Button
                    scope.launch {
                        runCatching { repo.approveEnrollmentRequest(req.requestId, reply, markPaid) }
                            .onSuccess { approveReq = null; onToast("تم قبول الطالب وإضافته بنجاح"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر القبول") }
                    }
                }) { Text("تأكيد القبول") }
            },
            dismissButton = { TextButton(onClick = { approveReq = null }) { Text("إلغاء") } }
        )
    }

    if (rejectReq != null) {
        var reason by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { rejectReq = null },
            title = { Text("رفض طلب: ${rejectReq!!.studentName}") },
            text = { OutlinedTextField(reason, { reason = it }, label = { Text("السبب (اختياري)") }, modifier = Modifier.fillMaxWidth()) },
            confirmButton = {
                Button(onClick = {
                    val req = rejectReq ?: return@Button
                    scope.launch {
                        runCatching { repo.rejectEnrollmentRequest(req.requestId, reason) }
                            .onSuccess { rejectReq = null; onToast("تم رفض الطلب"); reload() }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر الرفض") }
                    }
                }) { Text("تأكيد الرفض") }
            },
            dismissButton = { TextButton(onClick = { rejectReq = null }) { Text("إلغاء") } }
        )
    }
}
