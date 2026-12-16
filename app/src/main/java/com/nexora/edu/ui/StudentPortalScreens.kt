package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddLink
import androidx.compose.material.icons.filled.Campaign
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.Logout
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.School
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.nexora.edu.R
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.GroupAnnouncement
import com.nexora.edu.data.HomeworkSubmission
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudyMaterial
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.ui.theme.DeepTeal
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg

@Composable
fun StudentOverviewTab(
    linkedStudents: List<Student>,
    attendance: List<AttendanceRecord>,
    subscriptions: List<Subscription>,
    announcements: List<GroupAnnouncement> = emptyList(),
    exams: List<ExamResult> = emptyList(),
    schedules: List<ClassSchedule> = emptyList(),
    materials: List<StudyMaterial> = emptyList(),
    homeworkSubmissions: List<HomeworkSubmission> = emptyList(),
    isBusy: Boolean,
    onLinkCode: (String) -> Unit,
    onSelfCheckIn: (Student) -> Unit,
    onSelfCheckOut: (AttendanceRecord) -> Unit,
    onSubmitHomework: (Student, StudyMaterial, String?, String?) -> Unit = { _, _, _, _ -> }
) {
    var showAddAnotherCode by remember { mutableStateOf(false) }
    var qrModalStudent by remember { mutableStateOf<Student?>(null) }
    val todayKey = remember { ArabicDateHelper.todayDateKey() }
    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        if (linkedStudents.isEmpty()) {
            item {
                LinkStudentCodeCard(
                    isBusy = isBusy,
                    onLinkCode = onLinkCode
                )
            }
        } else {
            items(linkedStudents, key = { it.id }) { enrollment ->
                val todayRecord = attendance.firstOrNull {
                    it.studentId == enrollment.id && it.dateKey == todayKey
                }
                val currentMonthSub = subscriptions.firstOrNull {
                    it.studentId == enrollment.id && it.monthKey == currentMonthKey
                }

                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    // Prominent in-app Digital QR Pass first so assistant scans immediately upon classroom entry
                    StudentQrBadgeCard(
                        student = enrollment,
                        onExpand = { qrModalStudent = enrollment }
                    )
                    StudentEnrollmentCard(
                        student = enrollment,
                        todayRecord = todayRecord,
                        currentMonthSub = currentMonthSub,
                        isBusy = isBusy,
                        onSelfCheckIn = { onSelfCheckIn(enrollment) },
                        onSelfCheckOut = { rec -> onSelfCheckOut(rec) }
                    )
                }
            }

            item {
                PortalMotivationPointsCard(
                    attendance = attendance,
                    exams = exams,
                    submissions = homeworkSubmissions
                )
            }

            if (announcements.isNotEmpty()) {
                item {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Campaign,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(20.dp)
                        )
                        Text(
                            text = "رسائل وإعلانات المجموعات (${announcements.size})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
                items(announcements.take(10), key = { "stu_ann_${it.id}" }) { ann ->
                    AnnouncementCard(announcement = ann)
                }
            }

            item {
                PortalExamsSection(exams = exams)
            }

            item {
                PortalScheduleSection(schedules = schedules)
            }

            item {
                PortalMaterialsSection(
                    materials = materials,
                    submissions = homeworkSubmissions,
                    canSubmit = true,
                    isBusy = isBusy,
                    onSubmitHomework = { mat, note, url ->
                        val matchedStudent = linkedStudents.firstOrNull {
                            it.teacherId == mat.teacherId && (mat.groupName == "الكل" || it.groupName == mat.groupName)
                        } ?: linkedStudents.firstOrNull { it.teacherId == mat.teacherId } ?: linkedStudents.firstOrNull()
                        if (matchedStudent != null) {
                            onSubmitHomework(matchedStudent, mat, note, url)
                        }
                    }
                )
            }

            item {
                if (showAddAnotherCode) {
                    LinkStudentCodeCard(
                        isBusy = isBusy,
                        onLinkCode = { code ->
                            onLinkCode(code)
                            showAddAnotherCode = false
                        }
                    )
                } else {
                    OutlinedButton(
                        onClick = { showAddAnotherCode = true },
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("link_another_teacher_button")
                    ) {
                        Icon(Icons.Filled.AddLink, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("ربط كود معلم آخر")
                    }
                }
            }
        }
    }

    qrModalStudent?.let { stu ->
        StudentQrFullscreenDialog(
            student = stu,
            onDismiss = { qrModalStudent = null }
        )
    }
}

@Composable
private fun LinkStudentCodeCard(
    isBusy: Boolean,
    onLinkCode: (String) -> Unit
) {
    var codeInput by remember { mutableStateOf("") }

    Card(
        shape = MaterialTheme.shapes.extraLarge,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.padding(20.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = MaterialTheme.colorScheme.primaryContainer
                ) {
                    Icon(
                        imageVector = Icons.Filled.AddLink,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier
                            .padding(10.dp)
                            .size(26.dp)
                    )
                }
                Spacer(modifier = Modifier.width(12.dp))
                Text(
                    text = stringResource(R.string.student_link_title),
                    style = MaterialTheme.typography.headlineSmall
                )
            }

            Text(
                text = stringResource(R.string.student_link_desc),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            OutlinedTextField(
                value = codeInput,
                onValueChange = { codeInput = it.uppercase() },
                label = { Text(stringResource(R.string.field_join_code)) },
                placeholder = { Text("FSL-7K2M") },
                singleLine = true,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("student_join_code_input")
            )

            Button(
                enabled = !isBusy && codeInput.trim().length >= 4,
                onClick = { onLinkCode(codeInput.trim()) },
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(50.dp)
                    .testTag("link_student_code_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(
                        color = MaterialTheme.colorScheme.onPrimary,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(20.dp)
                    )
                } else {
                    Text(
                        text = stringResource(R.string.btn_link_account),
                        style = MaterialTheme.typography.titleSmall
                    )
                }
            }
        }
    }
}

@Composable
private fun StudentEnrollmentCard(
    student: Student,
    todayRecord: AttendanceRecord?,
    currentMonthSub: Subscription?,
    isBusy: Boolean,
    onSelfCheckIn: () -> Unit,
    onSelfCheckOut: (AttendanceRecord) -> Unit
) {
    Card(
        shape = MaterialTheme.shapes.extraLarge,
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column {
            // Top dark teal student ID card banner
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(Brush.linearGradient(listOf(DeepTeal, Color(0xFF00796B))))
                    .padding(18.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = Icons.Filled.School,
                                contentDescription = null,
                                tint = Color(0xFFFDE68A),
                                modifier = Modifier.size(20.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "أ. ${student.teacherName}",
                                style = MaterialTheme.typography.titleSmall,
                                color = Color(0xFFFDE68A)
                            )
                        }
                        SubscriptionStatusBadge(
                            status = currentMonthSub?.statusEnum ?: SubscriptionStatus.UNPAID
                        )
                    }

                    Text(
                        text = student.fullName,
                        style = MaterialTheme.typography.headlineMedium,
                        color = Color.White
                    )
                    Text(
                        text = "${student.gradeLevel} • ${student.groupName}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color.White.copy(alpha = 0.88f)
                    )
                    Text(
                        text = "الاشتراك الشهري: ${ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = Color(0xFFB8E2DE)
                    )
                }
            }

            // Self Check-In / Check-Out Action Section
            Surface(
                color = MaterialTheme.colorScheme.surfaceContainerLowest,
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                    modifier = Modifier.padding(16.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = "حضور اليوم (${ArabicDateHelper.formatDateArabic(ArabicDateHelper.todayDateKey())})",
                            style = MaterialTheme.typography.labelLarge
                        )
                        AttendanceStatusBadge(status = todayRecord?.statusEnum)
                    }

                    if (todayRecord == null) {
                        Button(
                            enabled = !isBusy,
                            onClick = onSelfCheckIn,
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("student_self_checkin_button")
                        ) {
                            Icon(Icons.Filled.HowToReg, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(stringResource(R.string.student_self_checkin))
                        }
                    } else if (
                        (todayRecord.statusEnum == AttendanceStatus.PRESENT || todayRecord.statusEnum == AttendanceStatus.LATE) &&
                        todayRecord.checkOutTime.isNullOrBlank()
                    ) {
                        if (!todayRecord.checkInTime.isNullOrBlank()) {
                            Text(
                                text = stringResource(R.string.label_check_in_time, todayRecord.checkInTime),
                                style = MaterialTheme.typography.bodySmall,
                                color = StatusSuccessFg,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        Button(
                            enabled = !isBusy,
                            onClick = { onSelfCheckOut(todayRecord) },
                            colors = ButtonDefaults.buttonColors(
                                containerColor = MaterialTheme.colorScheme.secondary,
                                contentColor = Color.White
                            ),
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(48.dp)
                                .testTag("student_self_checkout_button")
                        ) {
                            Icon(Icons.Filled.Logout, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(modifier = Modifier.width(8.dp))
                            Text(stringResource(R.string.student_self_checkout))
                        }
                    } else {
                        Surface(
                            color = StatusSuccessBg.copy(alpha = 0.7f),
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.padding(12.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.CheckCircle,
                                    contentDescription = null,
                                    tint = StatusSuccessFg,
                                    modifier = Modifier.size(20.dp)
                                )
                                Spacer(modifier = Modifier.width(8.dp))
                                Column {
                                    Text(
                                        text = stringResource(R.string.student_checked_out_done),
                                        style = MaterialTheme.typography.labelLarge,
                                        color = StatusSuccessFg
                                    )
                                    val summary = buildString {
                                        if (!todayRecord.checkInTime.isNullOrBlank()) append("الحضور: ${todayRecord.checkInTime}")
                                        if (!todayRecord.checkOutTime.isNullOrBlank()) {
                                            if (isNotEmpty()) append(" • ")
                                            append("الانصراف: ${todayRecord.checkOutTime}")
                                        }
                                    }
                                    if (summary.isNotEmpty()) {
                                        Text(
                                            text = summary,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = StatusSuccessFg
                                        )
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

@Composable
fun StudentAttendanceTab(
    attendance: List<AttendanceRecord>
) {
    val presentTotal = remember(attendance) {
        attendance.count {
            it.statusEnum == AttendanceStatus.PRESENT || it.statusEnum == AttendanceStatus.LATE
        }
    }
    val rate = if (attendance.isNotEmpty()) (presentTotal * 100) / attendance.size else 0

    if (attendance.isEmpty()) {
        Box(modifier = Modifier.padding(16.dp)) {
            EmptyStateCard(
                icon = Icons.Filled.HowToReg,
                title = stringResource(R.string.nav_student_attendance),
                subtitle = stringResource(R.string.student_no_attendance)
            )
        }
        return
    }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.padding(16.dp)
                ) {
                    Column {
                        Text(
                            text = "نسبة الالتزام والحضور",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                        Text(
                            text = "$presentTotal حصة من إجمالي ${attendance.size}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onPrimaryContainer
                        )
                    }
                    Text(
                        text = "$rate%",
                        style = MaterialTheme.typography.headlineMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            }
        }

        items(attendance, key = { it.id }) { rec ->
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column {
                            Text(
                                text = ArabicDateHelper.formatDateArabic(rec.dateKey),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold
                            )
                            Text(
                                text = rec.groupName,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        AttendanceStatusBadge(status = rec.statusEnum)
                    }

                    if (!rec.checkInTime.isNullOrBlank() || !rec.checkOutTime.isNullOrBlank()) {
                        Spacer(modifier = Modifier.height(8.dp))
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f))
                        Spacer(modifier = Modifier.height(8.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            if (!rec.checkInTime.isNullOrBlank()) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Filled.Schedule,
                                        contentDescription = null,
                                        tint = StatusSuccessFg,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = stringResource(R.string.label_check_in_time, rec.checkInTime),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = StatusSuccessFg
                                    )
                                }
                            }
                            if (!rec.checkOutTime.isNullOrBlank()) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Icon(
                                        Icons.Filled.Logout,
                                        contentDescription = null,
                                        tint = StatusInfoFg,
                                        modifier = Modifier.size(15.dp)
                                    )
                                    Spacer(modifier = Modifier.width(4.dp))
                                    Text(
                                        text = stringResource(R.string.label_check_out_time, rec.checkOutTime),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = StatusInfoFg
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun StudentSubscriptionsTab(
    subscriptions: List<Subscription>
) {
    if (subscriptions.isEmpty()) {
        Box(modifier = Modifier.padding(16.dp)) {
            EmptyStateCard(
                icon = Icons.Filled.Payments,
                title = stringResource(R.string.nav_student_subscriptions),
                subtitle = stringResource(R.string.student_no_subscriptions)
            )
        }
        return
    }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        items(subscriptions, key = { it.id }) { sub ->
            Card(
                shape = MaterialTheme.shapes.medium,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    modifier = Modifier.padding(14.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = sub.monthLabel,
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold
                        )
                        SubscriptionStatusBadge(status = sub.statusEnum)
                    }
                    Text(
                        text = sub.groupName,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = "المدفوع: ${ArabicDateHelper.formatCurrency(sub.paidAmount, sub.currency)} من ${ArabicDateHelper.formatCurrency(sub.amount, sub.currency)}",
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary
                    )
                    if (!sub.paidDateLabel.isNullOrBlank()) {
                        Text(
                            text = "${paymentMethodLabel(sub.paymentMethodEnum)} • ${sub.paidDateLabel}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (!sub.notes.isNullOrBlank()) {
                        Text(
                            text = sub.notes,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}
