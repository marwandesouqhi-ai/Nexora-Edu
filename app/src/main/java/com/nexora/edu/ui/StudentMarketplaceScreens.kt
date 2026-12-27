package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Verified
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.EnrollmentRequest
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PublicOffering
import com.nexora.edu.data.PublicTeacherProfile
import com.nexora.edu.data.StudentCloudRepository
import com.nexora.edu.data.TeacherReview
import kotlinx.coroutines.launch

@Composable
fun StudentExploreTab(
    uid: String,
    defaultStudentName: String,
    defaultPhone: String,
    defaultGrade: String,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var teachers by remember { mutableStateOf<List<PublicTeacherProfile>>(emptyList()) }
    var requests by remember { mutableStateOf<List<EnrollmentRequest>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var query by remember { mutableStateOf("") }
    var modeFilter by remember { mutableStateOf("ALL") }
    var selectedGov by remember { mutableStateOf("الكل") }
    var activeTeacher by remember { mutableStateOf<PublicTeacherProfile?>(null) }

    fun reload() {
        scope.launch {
            loading = true
            teachers = repo.fetchPublicTeachers()
            requests = repo.fetchMyEnrollmentRequests(uid)
            loading = false
        }
    }
    LaunchedEffect(uid) { reload() }

    if (activeTeacher != null) {
        TeacherPublicProfileScreen(
            teacher = activeTeacher!!,
            defaultStudentName = defaultStudentName,
            defaultPhone = defaultPhone,
            defaultGrade = defaultGrade,
            onBack = { activeTeacher = null; reload() },
            onToast = onToast
        )
        return
    }

    val filtered = remember(teachers, query, modeFilter, selectedGov) {
        val normQ = ParityUtils.normalizeArabicName(query)
        teachers.filter { t ->
            val matchQ = normQ.isBlank() ||
                ParityUtils.normalizeArabicName(t.displayName).contains(normQ) ||
                t.subjects.any { ParityUtils.normalizeArabicName(it).contains(normQ) } ||
                ParityUtils.normalizeArabicName(t.city).contains(normQ)
            val matchMode = modeFilter == "ALL" || t.serviceModes.contains(modeFilter)
            val matchGov = selectedGov == "الكل" || t.governorate == selectedGov ||
                (modeFilter != "OFFLINE" && t.serviceModes.contains("ONLINE"))
            matchQ && matchMode && matchGov
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item {
            Text("استكشف المعلمين", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                label = { Text("ابحث بالاسم أو المادة أو المدينة") },
                leadingIcon = { Icon(Icons.Filled.Search, null) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items(listOf("ALL" to "الكل", "ONLINE" to "أونلاين", "OFFLINE" to "حضوري")) { (k, label) ->
                    FilterChip(selected = modeFilter == k, onClick = { modeFilter = k }, label = { Text(label) })
                }
                items(listOf("الكل", "القاهرة", "الجيزة", "الإسكندرية", "الدقهلية", "الشرقية")) { g ->
                    FilterChip(selected = selectedGov == g, onClick = { selectedGov = g }, label = { Text(g) })
                }
            }
        }

        if (requests.isNotEmpty()) {
            item {
                Text("طلباتي الحالية (${requests.size})", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            }
            items(requests.take(3), key = { it.requestId }) { r ->
                Card(
                    shape = MaterialTheme.shapes.small,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)
                ) {
                    Row(Modifier.fillMaxWidth().padding(10.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${r.teacherName} • ${r.offeringTitle}", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodySmall)
                            Text("الحالة: ${r.status}", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary)
                        }
                        if (r.status == "PENDING" || r.status == "AWAITING_PAYMENT") {
                            TextButton(onClick = {
                                scope.launch {
                                    runCatching { repo.cancelEnrollmentRequest(r.requestId) }
                                        .onSuccess { onToast("تم إلغاء الطلب"); reload() }
                                }
                            }) { Text("إلغاء") }
                        }
                    }
                }
            }
        }

        if (loading) {
            item { Box(Modifier.fillMaxWidth().padding(24.dp), Alignment.Center) { CircularProgressIndicator() } }
        } else if (filtered.isEmpty()) {
            item { Text("لا يوجد معلمون مطابقون لبحثك حالياً", style = MaterialTheme.typography.bodyMedium) }
        } else {
            items(filtered, key = { it.teacherId }) { t ->
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth().clickable { activeTeacher = t }
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(t.displayName, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                if (t.verified) {
                                    Spacer(Modifier.width(4.dp))
                                    Icon(Icons.Filled.Verified, null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(16.dp))
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Filled.Star, null, tint = Color(0xFFF59E0B), modifier = Modifier.size(16.dp))
                                Text("${t.averageRating} (${t.ratingsCount})", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                        Text(t.subjects.joinToString("، "), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                        if (t.governorate.isNotBlank() || t.city.isNotBlank()) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Icon(Icons.Filled.LocationOn, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("${t.governorate} ${t.city}".trim(), style = MaterialTheme.typography.labelSmall)
                            }
                        }
                        if (t.minMonthlyFee > 0) {
                            Text("يبدأ من ${t.minMonthlyFee.toInt()} ج.م / شهر", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeacherPublicProfileScreen(
    teacher: PublicTeacherProfile,
    defaultStudentName: String,
    defaultPhone: String,
    defaultGrade: String,
    onBack: () -> Unit,
    onToast: (String) -> Unit
) {
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var offerings by remember { mutableStateOf<List<PublicOffering>>(emptyList()) }
    var reviews by remember { mutableStateOf<List<TeacherReview>>(emptyList()) }
    var selectedOffering by remember { mutableStateOf<PublicOffering?>(null) }
    var showReviewDialog by remember { mutableStateOf(false) }

    LaunchedEffect(teacher.teacherId) {
        offerings = repo.fetchTeacherOfferings(teacher.teacherId)
        reviews = repo.fetchTeacherReviews(teacher.teacherId)
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(teacher.displayName) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, null) } }
            )
        }
    ) { pad ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(pad).padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Card(shape = MaterialTheme.shapes.large, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                    Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(teacher.subjects.joinToString("، "), fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                        if (teacher.bio.isNotBlank()) Text(teacher.bio, style = MaterialTheme.typography.bodyMedium)
                        Text("التقييم: ${teacher.averageRating} ★ (${teacher.ratingsCount})", style = MaterialTheme.typography.labelMedium)
                    }
                }
            }
            item { Text("العروض والمجموعات المتاحة", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold) }
            items(offerings, key = { it.id }) { o ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(o.title, fontWeight = FontWeight.Bold)
                        Text("${o.gradeLevel} • ${o.deliveryMode} • ${o.price.toInt()} ج.م", style = MaterialTheme.typography.bodySmall)
                        if (o.scheduleSummary.isNotBlank()) Text(o.scheduleSummary, style = MaterialTheme.typography.labelSmall)
                        Button(onClick = { selectedOffering = o }, modifier = Modifier.fillMaxWidth()) { Text("طلب الاشتراك") }
                    }
                }
            }
            item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("التقييمات (${reviews.size})", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    OutlinedButton(onClick = { showReviewDialog = true }) { Text("أضف تقييمك") }
                }
            }
            items(reviews, key = { it.id }) { rv ->
                Card(shape = MaterialTheme.shapes.small, colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
                    Column(Modifier.fillMaxWidth().padding(12.dp)) {
                        Text("${rv.studentName} • ${"★".repeat(rv.rating)}", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.bodySmall)
                        if (rv.comment.isNotBlank()) Text(rv.comment, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }
        }
    }

    if (selectedOffering != null) {
        val off = selectedOffering!!
        var name by remember { mutableStateOf(defaultStudentName) }
        var phone by remember { mutableStateOf(defaultPhone) }
        var grade by remember { mutableStateOf(defaultGrade.ifBlank { off.gradeLevel }) }
        var note by remember { mutableStateOf("") }
        var mode by remember { mutableStateOf(if (off.deliveryMode == "HYBRID") "ONLINE" else off.deliveryMode) }
        AlertDialog(
            onDismissRequest = { selectedOffering = null },
            title = { Text("طلب اشتراك: ${off.title}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(name, { name = it }, label = { Text("اسم الطالب") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(phone, { phone = it }, label = { Text("رقم الهاتف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    OutlinedTextField(grade, { grade = it }, label = { Text("الصف") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                    if (off.deliveryMode == "HYBRID") {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilterChip(mode == "ONLINE", { mode = "ONLINE" }, label = { Text("أونلاين") })
                            FilterChip(mode == "OFFLINE", { mode = "OFFLINE" }, label = { Text("حضوري") })
                        }
                    }
                    OutlinedTextField(note, { note = it }, label = { Text("ملاحظة للمعلم (اختياري)") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(enabled = name.isNotBlank() && phone.isNotBlank(), onClick = {
                    scope.launch {
                        runCatching {
                            repo.submitEnrollmentRequest(off.id, name, phone, "", grade, mode, "CASH_AT_CENTER", "", note)
                        }.onSuccess {
                            selectedOffering = null
                            onToast("تم إرسال طلب الاشتراك للمعلم بنجاح")
                        }.onFailure {
                            onToast(it.localizedMessage ?: "تعذر إرسال الطلب")
                        }
                    }
                }) { Text("إرسال الطلب") }
            },
            dismissButton = { TextButton(onClick = { selectedOffering = null }) { Text("إلغاء") } }
        )
    }

    if (showReviewDialog) {
        var rating by remember { mutableIntStateOf(5) }
        var comment by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showReviewDialog = false },
            title = { Text("تقييم ${teacher.displayName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        (1..5).forEach { r ->
                            FilterChip(rating == r, { rating = r }, label = { Text("$r ★") })
                        }
                    }
                    OutlinedTextField(comment, { comment = it }, label = { Text("تعليقك (اختياري)") }, modifier = Modifier.fillMaxWidth())
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        runCatching { repo.submitTeacherReview(teacher.teacherId, rating, comment) }
                            .onSuccess {
                                showReviewDialog = false
                                onToast("تم حفظ تقييمك")
                                reviews = repo.fetchTeacherReviews(teacher.teacherId)
                            }
                            .onFailure { onToast(it.localizedMessage ?: "تعذر حفظ التقييم") }
                    }
                }) { Text("إرسال") }
            },
            dismissButton = { TextButton(onClick = { showReviewDialog = false }) { Text("إلغاء") } }
        )
    }
}
