package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.CalendarToday
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.EventBusy
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PictureAsPdf
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.TableChart
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.nexora.edu.R
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PaymentMethod
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.Student
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.ui.theme.LocalIsDarkTheme
import com.nexora.edu.ui.theme.NexoraCyanGlow
import com.nexora.edu.ui.theme.NexoraEmerald
import com.nexora.edu.ui.theme.NexoraWhatsAppGreen
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg
import com.nexora.edu.ui.theme.adaptiveDangerColors
import com.nexora.edu.ui.theme.adaptiveSuccessColors
import com.nexora.edu.ui.theme.adaptiveWarningColors
import com.nexora.edu.util.WhatsAppShareHelper

@Composable
fun TeacherSubscriptionsTab(
    students: List<Student>,
    subscriptions: List<Subscription>,
    selectedMonthKey: String,
    isBusy: Boolean,
    teacherName: String = "",
    onShiftMonth: (Int) -> Unit,
    onSavePayment: (
        student: Student,
        monthKey: String,
        deal: PaymentRules.Deal,
        method: PaymentMethod,
        paidDateLabel: String?,
        notes: String?,
        existing: Subscription?
    ) -> Unit,
    onSaveDiscount: (Student, String, PaymentRules.Deal, Subscription?) -> Unit,
    onCancelPayment: (Subscription, String) -> Unit,
    onExportReceiptPdf: (Student, Subscription) -> Unit = { _, _ -> },
    onExportMonthlyPdf: (String, List<Student>, List<Subscription>) -> Unit = { _, _, _ -> },
    onExportMonthlyExcel: (String, List<Student>, List<Subscription>) -> Unit = { _, _, _ -> },
    onAddStudent: () -> Unit
) {
    var subTab by rememberSaveable { mutableIntStateOf(0) }
    var statusFilter by remember { mutableStateOf<SubscriptionStatus?>(null) }
    var paymentTarget by remember { mutableStateOf<Triple<Student, Subscription?, String>?>(null) }

    val currentMonthKey = remember { ArabicDateHelper.currentMonthKey() }
    val currentMonthSubsMap = remember(subscriptions, currentMonthKey) {
        subscriptions.filter { it.monthKey == currentMonthKey }.associateBy { it.studentId }
    }
    val unpaidCurrentRows = remember(students, currentMonthSubsMap) {
        students.map { stu -> stu to currentMonthSubsMap[stu.id] }
            .filter { (_, sub) -> sub == null || sub.statusEnum != SubscriptionStatus.PAID }
    }

    val selectedMonthSubsMap = remember(subscriptions, selectedMonthKey) {
        subscriptions.filter { it.monthKey == selectedMonthKey }.associateBy { it.studentId }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Segmented Toggle: Unpaid Current Month vs Full Monthly Ledger
        SingleChoiceSegmentedButtonRow(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp)
        ) {
            SegmentedButton(
                selected = subTab == 0,
                onClick = { subTab = 0 },
                shape = SegmentedButtonDefaults.itemShape(index = 0, count = 2),
                icon = { Icon(Icons.Filled.WarningAmber, contentDescription = null, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.testTag("subs_mode_unpaid_current")
            ) {
                Text(stringResource(R.string.subs_tab_unpaid_current, unpaidCurrentRows.size))
            }
            SegmentedButton(
                selected = subTab == 1,
                onClick = { subTab = 1 },
                shape = SegmentedButtonDefaults.itemShape(index = 1, count = 2),
                icon = { Icon(Icons.Filled.Payments, contentDescription = null, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.testTag("subs_mode_all_months")
            ) {
                Text(stringResource(R.string.subs_tab_all_months))
            }
        }

        if (students.isEmpty()) {
            Box(modifier = Modifier.padding(16.dp)) {
                EmptyStateCard(
                    icon = Icons.Filled.Payments,
                    title = stringResource(R.string.empty_students_title),
                    subtitle = stringResource(R.string.empty_students_desc),
                    actionLabel = stringResource(R.string.action_add_student),
                    onAction = onAddStudent
                )
            }
        } else if (subTab == 0) {
            UnpaidCurrentMonthContent(
                currentMonthKey = currentMonthKey,
                teacherName = teacherName,
                allStudents = students,
                currentMonthSubs = currentMonthSubsMap.values.toList(),
                unpaidRows = unpaidCurrentRows,
                onExportReceiptPdf = onExportReceiptPdf,
                onExportMonthlyPdf = onExportMonthlyPdf,
                onExportMonthlyExcel = onExportMonthlyExcel,
                onOpenPayment = { stu, sub -> paymentTarget = Triple(stu, sub, currentMonthKey) }
            )
        } else {
            AllMonthsSubscriptionsContent(
                students = students,
                monthSubsMap = selectedMonthSubsMap,
                selectedMonthKey = selectedMonthKey,
                teacherName = teacherName,
                statusFilter = statusFilter,
                onSelectStatusFilter = { statusFilter = it },
                onShiftMonth = onShiftMonth,
                onExportReceiptPdf = onExportReceiptPdf,
                onExportMonthlyPdf = onExportMonthlyPdf,
                onExportMonthlyExcel = onExportMonthlyExcel,
                onOpenPayment = { stu, sub -> paymentTarget = Triple(stu, sub, selectedMonthKey) }
            )
        }
    }

    paymentTarget?.let { (student, existingSub, targetMonthKey) ->
        if (existingSub?.statusEnum == SubscriptionStatus.PAID) {
            PaidMonthDialog(
                student = student,
                charge = existingSub,
                isBusy = isBusy,
                onCancelPayment = { reason ->
                    onCancelPayment(existingSub, reason)
                    paymentTarget = null
                },
                onDismiss = { paymentTarget = null }
            )
        } else RecordPaymentDialog(
            student = student,
            monthLabel = ArabicDateHelper.formatMonthArabic(targetMonthKey),
            existingSubscription = existingSub,
            isBusy = isBusy,
            onSave = { deal, method, paidDate, notes ->
                onSavePayment(student, targetMonthKey, deal, method, paidDate, notes, existingSub)
                paymentTarget = null
            },
            onSaveDiscount = { deal ->
                onSaveDiscount(student, targetMonthKey, deal, existingSub)
                paymentTarget = null
            },
            onDismiss = { paymentTarget = null }
        )
    }
}

@Composable
private fun UnpaidCurrentMonthContent(
    currentMonthKey: String,
    teacherName: String,
    allStudents: List<Student>,
    currentMonthSubs: List<Subscription>,
    unpaidRows: List<Pair<Student, Subscription?>>,
    onExportReceiptPdf: (Student, Subscription) -> Unit,
    onExportMonthlyPdf: (String, List<Student>, List<Subscription>) -> Unit,
    onExportMonthlyExcel: (String, List<Student>, List<Subscription>) -> Unit,
    onOpenPayment: (Student, Subscription?) -> Unit
) {
    val context = LocalContext.current
    val (successBg, successFg) = adaptiveSuccessColors()
    val (warnBg, warnFg) = adaptiveWarningColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()
    val totalCollected = remember(allStudents, currentMonthSubs) {
        val subsMap = currentMonthSubs.associateBy { it.studentId }
        allStudents.sumOf { subsMap[it.id]?.paidAmount ?: 0.0 }
    }
    val totalDueRemaining = remember(unpaidRows) {
        unpaidRows.sumOf { (stu, sub) -> PaymentRules.owed(stu.monthlyFee, sub) }
    }
    val totalExpected = totalCollected + totalDueRemaining

    if (unpaidRows.isEmpty()) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            NexoraSubscriptionDonutSummary(
                totalCollected = totalCollected,
                remaining = totalDueRemaining,
                totalExpected = totalExpected
            )
            EmptyStateCard(
                icon = Icons.Filled.CheckCircle,
                title = stringResource(R.string.subs_all_paid_title),
                subtitle = stringResource(R.string.subs_all_paid_desc)
            )
        }
        return
    }

    LazyColumn(
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 96.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.fillMaxSize()
    ) {
        item {
            NexoraSubscriptionDonutSummary(
                totalCollected = totalCollected,
                remaining = totalDueRemaining,
                totalExpected = totalExpected,
                modifier = Modifier.padding(bottom = 4.dp)
            )
        }
        item {
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = dangerBg),
                border = BorderStroke(1.dp, dangerFg.copy(alpha = 0.28f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp)
                ) {
                    Row(
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = stringResource(
                                    R.string.subs_unpaid_banner_title,
                                    ArabicDateHelper.formatMonthArabic(currentMonthKey)
                                ),
                                style = MaterialTheme.typography.titleSmall,
                                fontWeight = FontWeight.Bold,
                                color = dangerFg
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            Text(
                                text = "عدد الطلاب: ${unpaidRows.size} • المتبقي تحصيله: ${ArabicDateHelper.formatCurrency(totalDueRemaining)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = dangerFg.copy(alpha = 0.92f)
                            )
                        }
                        Icon(
                            imageVector = Icons.Filled.WarningAmber,
                            contentDescription = null,
                            tint = dangerFg,
                            modifier = Modifier.size(30.dp)
                        )
                    }
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        OutlinedButton(
                            onClick = { onExportMonthlyPdf(currentMonthKey, allStudents, currentMonthSubs) },
                            shape = MaterialTheme.shapes.small,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("unpaid_export_pdf_button")
                        ) {
                            Icon(Icons.Filled.PictureAsPdf, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("تصدير PDF", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                        }
                        OutlinedButton(
                            onClick = { onExportMonthlyExcel(currentMonthKey, allStudents, currentMonthSubs) },
                            shape = MaterialTheme.shapes.small,
                            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                            modifier = Modifier
                                .weight(1f)
                                .testTag("unpaid_export_excel_button")
                        ) {
                            Icon(Icons.Filled.TableChart, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("تصدير Excel", style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }

        items(unpaidRows, key = { "unpaid_cur_${it.first.id}" }) { (student, sub) ->
            val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
            val paid = sub?.paidAmount ?: 0.0
            val due = PaymentRules.owed(student.monthlyFee, sub)

            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("unpaid_student_card_${student.id}")
            ) {
                Column(modifier = Modifier.padding(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StudentAvatar(
                            name = student.fullName,
                            containerColor = if (status == SubscriptionStatus.PARTIAL) warnBg else dangerBg,
                            contentColor = if (status == SubscriptionStatus.PARTIAL) warnFg else dangerFg
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = student.fullName,
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = "${student.gradeLevel} • ${student.groupName}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Surface(
                            onClick = {
                                WhatsAppShareHelper.sendViaWhatsApp(
                                    context = context,
                                    phone = student.guardianPhone ?: student.phone,
                                    message = WhatsAppShareHelper.buildSubscriptionReminderMessage(
                                        student = student,
                                        monthKey = currentMonthKey,
                                        remainingAmount = due,
                                        teacherName = teacherName
                                    )
                                )
                            },
                            shape = RoundedCornerShape(10.dp),
                            color = NexoraWhatsAppGreen,
                            modifier = Modifier
                                .size(38.dp)
                                .testTag("whatsapp_remind_icon_${student.id}")
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Filled.Share,
                                    contentDescription = "إرسال تذكير واتساب للاشتراك",
                                    tint = Color.White,
                                    modifier = Modifier.size(18.dp)
                                )
                            }
                        }
                        Spacer(Modifier.width(8.dp))
                        SubscriptionStatusBadge(status = status)
                    }

                    Spacer(modifier = Modifier.height(10.dp))

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = "المتبقي: ${ArabicDateHelper.formatCurrency(due, student.currency)}",
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold,
                                color = StatusDangerFg
                            )
                            if (paid > 0.0) {
                                Text(
                                    text = "تم دفع ${ArabicDateHelper.formatCurrency(paid, student.currency)} (${sub?.paidDateLabel ?: "-"})",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }

                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilledTonalButton(
                                onClick = {
                                    WhatsAppShareHelper.sendViaWhatsApp(
                                        context = context,
                                        phone = student.guardianPhone ?: student.phone,
                                        message = WhatsAppShareHelper.buildSubscriptionReminderMessage(
                                            student = student,
                                            monthKey = currentMonthKey,
                                            remainingAmount = due,
                                            teacherName = teacherName
                                        )
                                    )
                                },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = StatusSuccessBg,
                                    contentColor = StatusSuccessFg
                                ),
                                shape = MaterialTheme.shapes.small,
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                modifier = Modifier.testTag("whatsapp_remind_unpaid_${student.id}")
                            ) {
                                Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("تذكير واتساب", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                            }
                            Button(
                                onClick = { onOpenPayment(student, sub) },
                                shape = MaterialTheme.shapes.small,
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                modifier = Modifier.testTag("pay_unpaid_button_${student.id}")
                            ) {
                                Icon(Icons.Filled.Payments, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("تسجيل الدفع", style = MaterialTheme.typography.labelSmall)
                            }
                        }
                    }

                    if (sub != null && paid > 0.0) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            FilledTonalButton(
                                onClick = {
                                    WhatsAppShareHelper.sendViaWhatsApp(
                                        context = context,
                                        phone = student.guardianPhone ?: student.phone,
                                        message = WhatsAppShareHelper.buildPaymentReceiptWhatsAppMessage(teacherName, sub)
                                    )
                                },
                                colors = ButtonDefaults.filledTonalButtonColors(
                                    containerColor = StatusSuccessBg,
                                    contentColor = StatusSuccessFg
                                ),
                                shape = MaterialTheme.shapes.small,
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Filled.ReceiptLong, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("إيصال واتساب", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                            }
                            OutlinedButton(
                                onClick = { onExportReceiptPdf(student, sub) },
                                shape = MaterialTheme.shapes.small,
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                modifier = Modifier.weight(1f)
                            ) {
                                Icon(Icons.Filled.PictureAsPdf, contentDescription = null, modifier = Modifier.size(15.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("إيصال PDF", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AllMonthsSubscriptionsContent(
    students: List<Student>,
    monthSubsMap: Map<String, Subscription>,
    selectedMonthKey: String,
    teacherName: String,
    statusFilter: SubscriptionStatus?,
    onSelectStatusFilter: (SubscriptionStatus?) -> Unit,
    onShiftMonth: (Int) -> Unit,
    onExportReceiptPdf: (Student, Subscription) -> Unit,
    onExportMonthlyPdf: (String, List<Student>, List<Subscription>) -> Unit,
    onExportMonthlyExcel: (String, List<Student>, List<Subscription>) -> Unit,
    onOpenPayment: (Student, Subscription?) -> Unit
) {
    val context = LocalContext.current
    val isDark = LocalIsDarkTheme.current
    val (successBg, successFg) = adaptiveSuccessColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()
    val totalCollected = remember(students, monthSubsMap) {
        students.sumOf { monthSubsMap[it.id]?.paidAmount ?: 0.0 }
    }
    // agreed discounts are not money still to come
    val remaining = remember(students, monthSubsMap) {
        students.sumOf { PaymentRules.owed(it.monthlyFee, monthSubsMap[it.id]) }
    }
    val totalExpected = totalCollected + remaining

    val rows = remember(students, monthSubsMap, statusFilter) {
        students.map { stu -> stu to monthSubsMap[stu.id] }
            .filter { (_, sub) ->
                val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
                statusFilter == null || status == statusFilter
            }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        NexoraSubscriptionDonutSummary(
            totalCollected = totalCollected,
            remaining = remaining,
            totalExpected = totalExpected,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp)
        )

        // Month Switcher + PDF/Excel Export Bar
        Card(
            shape = MaterialTheme.shapes.medium,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 4.dp)
        ) {
            Column(modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    IconButton(
                        onClick = { onShiftMonth(-1) },
                        modifier = Modifier.testTag("subs_prev_month")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowRight,
                            contentDescription = stringResource(R.string.cd_previous_month)
                        )
                    }
                    Text(
                        text = ArabicDateHelper.formatMonthArabic(selectedMonthKey),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold
                    )
                    IconButton(
                        onClick = { onShiftMonth(1) },
                        modifier = Modifier.testTag("subs_next_month")
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.KeyboardArrowLeft,
                            contentDescription = stringResource(R.string.cd_next_month)
                        )
                    }
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    OutlinedButton(
                        onClick = { onExportMonthlyPdf(selectedMonthKey, students, monthSubsMap.values.toList()) },
                        shape = MaterialTheme.shapes.small,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("export_monthly_subscriptions_pdf_button")
                    ) {
                        Icon(Icons.Filled.PictureAsPdf, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "تصدير PDF",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                    FilledTonalButton(
                        onClick = { onExportMonthlyExcel(selectedMonthKey, students, monthSubsMap.values.toList()) },
                        shape = MaterialTheme.shapes.small,
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                        modifier = Modifier
                            .weight(1f)
                            .testTag("export_monthly_subscriptions_excel_button")
                    ) {
                        Icon(Icons.Filled.TableChart, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(
                            text = "تصدير Excel",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
        }

        // Filter Chips
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            item {
                FilterChip(
                    selected = statusFilter == null,
                    onClick = { onSelectStatusFilter(null) },
                    label = { Text(stringResource(R.string.all_groups)) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = MaterialTheme.colorScheme.primary,
                        selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                    )
                )
            }
            item {
                FilterChip(
                    selected = statusFilter == SubscriptionStatus.UNPAID,
                    onClick = { onSelectStatusFilter(SubscriptionStatus.UNPAID) },
                    label = { Text(stringResource(R.string.status_unpaid)) }
                )
            }
            item {
                FilterChip(
                    selected = statusFilter == SubscriptionStatus.PARTIAL,
                    onClick = { onSelectStatusFilter(SubscriptionStatus.PARTIAL) },
                    label = { Text(stringResource(R.string.status_partial)) }
                )
            }
            item {
                FilterChip(
                    selected = statusFilter == SubscriptionStatus.PAID,
                    onClick = { onSelectStatusFilter(SubscriptionStatus.PAID) },
                    label = { Text(stringResource(R.string.status_paid)) }
                )
            }
        }

        Spacer(modifier = Modifier.height(8.dp))

        if (rows.isEmpty()) {
            Box(modifier = Modifier.padding(16.dp)) {
                EmptyStateCard(
                    icon = Icons.Filled.EventBusy,
                    title = "لا توجد نتائج مطابقة",
                    subtitle = "جرب تغيير فلتر حالة الاشتراك لعرض بقية الطلاب."
                )
            }
        } else {
            LazyColumn(
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 4.dp, bottom = 96.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxSize()
            ) {
                items(rows, key = { it.first.id }) { (student, sub) ->
                    val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
                    val paid = sub?.paidAmount ?: 0.0
                    Card(
                        shape = MaterialTheme.shapes.large,
                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        modifier = Modifier
                            .fillMaxWidth()
                            .testTag("subscription_card_${student.id}")
                    ) {
                        Column(modifier = Modifier.padding(14.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                StudentAvatar(name = student.fullName)
                                Spacer(modifier = Modifier.width(12.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(
                                        text = student.fullName,
                                        style = MaterialTheme.typography.titleMedium,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        text = "${student.groupName} • المطلوب: ${ArabicDateHelper.formatCurrency(sub?.amount ?: student.monthlyFee, student.currency)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                SubscriptionStatusBadge(status = status)
                            }

                            Spacer(modifier = Modifier.height(10.dp))

                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Column {
                                    Text(
                                        text = "المدفوع: ${ArabicDateHelper.formatCurrency(paid, student.currency)}",
                                        style = MaterialTheme.typography.labelLarge,
                                        color = if (paid > 0) StatusSuccessFg else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    if (!sub?.paidDateLabel.isNullOrBlank()) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Icon(
                                                imageVector = Icons.Filled.CalendarToday,
                                                contentDescription = null,
                                                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                                modifier = Modifier.size(12.dp)
                                            )
                                            Spacer(modifier = Modifier.width(4.dp))
                                            Text(
                                                text = "${sub.paidDateLabel} • ${paymentMethodLabel(sub.paymentMethodEnum)}",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                }

                                Button(
                                    // a paid month opens its receipt details, where a wrong payment can be cancelled
                                    onClick = { onOpenPayment(student, sub) },
                                    shape = MaterialTheme.shapes.small,
                                    colors = if (status == SubscriptionStatus.PAID) {
                                        ButtonDefaults.filledTonalButtonColors()
                                    } else {
                                        ButtonDefaults.buttonColors()
                                    },
                                    modifier = Modifier.testTag("record_payment_button_${student.id}")
                                ) {
                                    Icon(
                                        imageVector = if (status == SubscriptionStatus.PAID) Icons.Filled.Check else Icons.Filled.Payments,
                                        contentDescription = null,
                                        modifier = Modifier.size(16.dp)
                                    )
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = if (status == SubscriptionStatus.PAID) "تفاصيل الدفع" else "تسجيل الدفع",
                                        style = MaterialTheme.typography.labelMedium
                                    )
                                }
                            }

                            if (status != SubscriptionStatus.PAID) {
                                val dueAmt = PaymentRules.owed(student.monthlyFee, sub)
                                Spacer(modifier = Modifier.height(8.dp))
                                FilledTonalButton(
                                    onClick = {
                                        WhatsAppShareHelper.sendViaWhatsApp(
                                            context = context,
                                            phone = student.guardianPhone ?: student.phone,
                                            message = WhatsAppShareHelper.buildSubscriptionReminderMessage(
                                                student = student,
                                                monthKey = selectedMonthKey,
                                                remainingAmount = dueAmt,
                                                teacherName = teacherName
                                            )
                                        )
                                    },
                                    colors = ButtonDefaults.filledTonalButtonColors(
                                        containerColor = StatusSuccessBg,
                                        contentColor = StatusSuccessFg
                                    ),
                                    shape = MaterialTheme.shapes.small,
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .testTag("whatsapp_remind_all_${student.id}")
                                ) {
                                    Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(15.dp))
                                    Spacer(modifier = Modifier.width(6.dp))
                                    Text(
                                        text = "إرسال تذكير سداد الاشتراك عبر واتساب",
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = FontWeight.Bold
                                    )
                                }
                            }

                            if (sub != null && paid > 0.0) {
                                Spacer(modifier = Modifier.height(8.dp))
                                Row(
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    FilledTonalButton(
                                        onClick = {
                                            WhatsAppShareHelper.sendViaWhatsApp(
                                                context = context,
                                                phone = student.guardianPhone ?: student.phone,
                                                message = WhatsAppShareHelper.buildPaymentReceiptWhatsAppMessage(teacherName, sub)
                                            )
                                        },
                                        colors = ButtonDefaults.filledTonalButtonColors(
                                            containerColor = StatusSuccessBg,
                                            contentColor = StatusSuccessFg
                                        ),
                                        shape = MaterialTheme.shapes.small,
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                        modifier = Modifier
                                            .weight(1f)
                                            .testTag("whatsapp_receipt_${student.id}")
                                    ) {
                                        Icon(Icons.Filled.ReceiptLong, contentDescription = null, modifier = Modifier.size(15.dp))
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("إيصال واتساب", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
                                    }
                                    OutlinedButton(
                                        onClick = { onExportReceiptPdf(student, sub) },
                                        shape = MaterialTheme.shapes.small,
                                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
                                        modifier = Modifier
                                            .weight(1f)
                                            .testTag("pdf_receipt_${student.id}")
                                    ) {
                                        Icon(Icons.Filled.PictureAsPdf, contentDescription = null, modifier = Modifier.size(15.dp))
                                        Spacer(modifier = Modifier.width(4.dp))
                                        Text("إيصال PDF", style = MaterialTheme.typography.labelSmall, fontWeight = FontWeight.Bold)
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
private fun PaymentLine(label: String, value: String) {
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Bold, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

/** A paid month: its receipt details, and cancelling the payment when it was recorded by mistake. */
@Composable
private fun PaidMonthDialog(
    student: Student,
    charge: Subscription,
    isBusy: Boolean,
    onCancelPayment: (String) -> Unit,
    onDismiss: () -> Unit
) {
    var cancelling by remember { mutableStateOf(false) }
    var reason by remember { mutableStateOf("") }
    fun money(value: Double) = "${PaymentRules.formatAmount(value)} ${charge.currency}"

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text("تفاصيل الدفع", style = MaterialTheme.typography.headlineSmall)
                Text(
                    text = "${student.fullName} • ${charge.monthLabel.ifBlank { ArabicDateHelper.formatMonthArabic(charge.monthKey) }}",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                charge.receiptNumber?.takeIf { it.isNotBlank() }?.let { PaymentLine("رقم الإيصال", it) }
                PaymentLine("اشتراك الشهر", money(charge.originalAmount ?: charge.amount))
                if (charge.discount > 0.0) {
                    PaymentLine("الخصم", money(charge.discount))
                    charge.discountReason?.takeIf { it.isNotBlank() }?.let { PaymentLine("سبب الخصم", it) }
                }
                PaymentLine("المدفوع", money(charge.amount))
                PaymentLine("طريقة الدفع", paymentMethodLabel(charge.paymentMethodEnum))
                charge.paidDateLabel?.takeIf { it.isNotBlank() }?.let { PaymentLine("تاريخ الدفع", PaymentRules.toShortDate(it)) }
                charge.notes?.takeIf { it.isNotBlank() }?.let { PaymentLine("ملاحظات", it) }

                if (!charge.paymentId.isNullOrBlank()) {
                    HorizontalDivider()
                    if (!cancelling) {
                        TextButton(onClick = { cancelling = true }, modifier = Modifier.testTag("cancel_payment_open")) {
                            Text("الدفعة اتسجلت بالغلط؟ إلغاء الدفعة", color = MaterialTheme.colorScheme.error)
                        }
                    } else {
                        OutlinedTextField(
                            value = reason,
                            onValueChange = { reason = it.take(200) },
                            label = { Text("سبب إلغاء الدفعة") },
                            supportingText = { Text("الاشتراك هيرجع غير مدفوع، والإيصال هيفضل محفوظ ومكتوب عليه ملغي.") },
                            modifier = Modifier.fillMaxWidth().testTag("cancel_payment_reason")
                        )
                        Button(
                            enabled = !isBusy && reason.trim().length >= 3,
                            onClick = { onCancelPayment(reason.trim()) },
                            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                            modifier = Modifier.fillMaxWidth().testTag("cancel_payment_confirm")
                        ) { Text("تأكيد إلغاء الدفعة") }
                    }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text("إغلاق") } }
    )
}

@Composable
private fun RecordPaymentDialog(
    student: Student,
    monthLabel: String,
    existingSubscription: Subscription?,
    isBusy: Boolean,
    onSave: (deal: PaymentRules.Deal, method: PaymentMethod, paidDateLabel: String?, notes: String?) -> Unit,
    onSaveDiscount: (PaymentRules.Deal) -> Unit,
    onDismiss: () -> Unit
) {
    val terms = remember(student.monthlyFee, existingSubscription) {
        PaymentRules.termsFor(student.monthlyFee, existingSubscription)
    }
    var discountText by remember(terms) {
        mutableStateOf(if (terms.discount > 0.0) PaymentRules.formatAmount(terms.discount) else "")
    }
    var reason by remember(terms) { mutableStateOf(terms.reason) }
    val discount = PaymentRules.parseDiscount(discountText)
    val deal = PaymentRules.dealFor(terms, discount, reason)
    val todayKey = remember { ParityUtils.cairoTodayDateKey() }
    var paymentDateText by remember(existingSubscription) { mutableStateOf(PaymentRules.toShortDate(todayKey)) }
    var selectedMethod by remember(existingSubscription) {
        mutableStateOf(existingSubscription?.paymentMethodEnum ?: PaymentMethod.CASH)
    }
    var notes by remember(existingSubscription) { mutableStateOf(existingSubscription?.notes ?: "") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    /** The agreed terms, or null after saying what is wrong with the discount. */
    fun checkedDeal(): PaymentRules.Deal? {
        errorMsg = when {
            deal == null -> "الخصم لازم يكون بين صفر والمبلغ المطلوب."
            (discount ?: 0.0) > 0.0 && reason.isBlank() -> "اكتب سبب الخصم."
            else -> null
        }
        return deal.takeIf { errorMsg == null }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = {
            Column {
                Text(stringResource(R.string.dialog_payment_title), style = MaterialTheme.typography.headlineSmall)
                Text(
                    text = "${student.fullName} • $monthLabel",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.primary
                )
            }
        },
        text = {
            Column(
                verticalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.verticalScroll(rememberScrollState())
            ) {
                PaymentLine("اشتراك الشهر", "${PaymentRules.formatAmount(terms.original)} ${student.currency}")
                OutlinedTextField(
                    value = discountText,
                    onValueChange = { discountText = it.take(10); errorMsg = null },
                    label = { Text("الخصم (اختياري)") },
                    isError = deal == null,
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth().testTag("payment_discount_input")
                )
                if (discountText.isNotBlank()) {
                    OutlinedTextField(
                        value = reason,
                        onValueChange = { reason = it.take(200); errorMsg = null },
                        label = { Text("سبب الخصم") },
                        placeholder = { Text("مثلًا: أخوات، ظروف خاصة") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().testTag("payment_discount_reason")
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(text = "المبلغ المطلوب", style = MaterialTheme.typography.labelLarge)
                    Text(
                        text = "${PaymentRules.formatAmount(deal?.amount ?: terms.askable)} ${student.currency}",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.testTag("payment_amount_due")
                    )
                }
                Text(
                    text = if (terms.priorPaid > 0.0) {
                        "بعد خصم ${PaymentRules.formatAmount(terms.priorPaid)} ${student.currency} مدفوعة قبل كده. الباقي بيتدفع كله مرة واحدة."
                    } else {
                        "اشتراك الشهر بيتدفع كله مرة واحدة، ومفيش دفع جزئي."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                OutlinedTextField(
                    value = paymentDateText,
                    onValueChange = { paymentDateText = it; errorMsg = null },
                    label = { Text(stringResource(R.string.field_payment_date)) },
                    placeholder = { Text("14/12/2026") },
                    leadingIcon = { Icon(Icons.Filled.CalendarToday, contentDescription = null, modifier = Modifier.size(18.dp)) },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("payment_date_input")
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    AssistChip(
                        onClick = { paymentDateText = PaymentRules.toShortDate(todayKey); errorMsg = null },
                        label = { Text(stringResource(R.string.btn_today)) }
                    )
                    AssistChip(
                        onClick = {
                            paymentDateText = PaymentRules.toShortDate(ParityUtils.cairoAddDays(todayKey, -1))
                            errorMsg = null
                        },
                        label = { Text(stringResource(R.string.btn_yesterday)) }
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    PaymentMethod.entries.forEach { method ->
                        FilterChip(
                            selected = selectedMethod == method,
                            onClick = { selectedMethod = method },
                            label = {
                                Text(
                                    text = paymentMethodLabel(method),
                                    style = MaterialTheme.typography.labelSmall
                                )
                            }
                        )
                    }
                }

                OutlinedTextField(
                    value = notes,
                    onValueChange = { notes = it },
                    label = { Text(stringResource(R.string.field_notes)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )

                if (deal?.changed == true) {
                    OutlinedButton(
                        enabled = !isBusy,
                        onClick = { checkedDeal()?.let(onSaveDiscount) },
                        modifier = Modifier.fillMaxWidth().testTag("save_discount_only_button")
                    ) { Text("حفظ الخصم بس، والدفع بعدين") }
                }

                if (errorMsg != null) {
                    Text(
                        text = errorMsg!!,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy,
                onClick = {
                    val agreed = checkedDeal() ?: return@Button
                    val paidDate = PaymentRules.toPaidDateKey(paymentDateText)
                    if (paidDate == null) {
                        errorMsg = "اكتب تاريخ صحيح زي 14/12/2026، ومينفعش يكون بعد النهارده"
                    } else {
                        onSave(
                            agreed,
                            selectedMethod,
                            paidDate,
                            notes.trim().takeIf { it.isNotEmpty() }
                        )
                    }
                },
                modifier = Modifier.testTag("confirm_payment_button")
            ) {
                Text(stringResource(R.string.action_save))
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) {
                Text(stringResource(R.string.action_cancel))
            }
        }
    )
}

@Composable
private fun NexoraSubscriptionDonutSummary(
    totalCollected: Double,
    remaining: Double,
    totalExpected: Double,
    modifier: Modifier = Modifier
) {
    val isDark = LocalIsDarkTheme.current
    val (_, successFg) = adaptiveSuccessColors()
    val (_, dangerFg) = adaptiveDangerColors()
    val progress = if (totalExpected > 0.0) (totalCollected / totalExpected).toFloat().coerceIn(0f, 1f) else 0f
    val collectedPct = (progress * 100f).toInt().coerceIn(0, 100)

    Row(
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier = modifier.fillMaxWidth()
    ) {
        // Stacked Collected & Overdue Card
        Card(
            shape = MaterialTheme.shapes.large,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.weight(1.05f)
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(14.dp)
            ) {
                Column {
                    Text(
                        text = "إجمالي المحصل",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = ArabicDateHelper.formatCurrency(totalCollected),
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.ExtraBold,
                        color = if (isDark) NexoraCyanGlow else MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Column {
                    Text(
                        text = "المتأخرات",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Text(
                        text = ArabicDateHelper.formatCurrency(remaining),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.ExtraBold,
                        color = if (remaining > 0.0) dangerFg else successFg,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }

        // Donut Progress Ring Card (signature NexoraEDU design)
        Card(
            shape = MaterialTheme.shapes.large,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(
                width = if (isDark) 1.2.dp else 1.dp,
                color = if (isDark) NexoraCyanGlow.copy(alpha = 0.5f) else MaterialTheme.colorScheme.outlineVariant
            ),
            modifier = Modifier.weight(0.95f)
        ) {
            val trackColor = MaterialTheme.colorScheme.surfaceContainerHigh
            val ringColor = if (isDark) NexoraCyanGlow else NexoraEmerald
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(12.dp)
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier.size(72.dp)
                ) {
                    Canvas(modifier = Modifier.size(72.dp)) {
                        val strokeW = size.minDimension * 0.16f
                        val inset = strokeW / 2f
                        val arcSize = Size(size.width - strokeW, size.height - strokeW)
                        drawArc(
                            color = trackColor,
                            startAngle = 0f,
                            sweepAngle = 360f,
                            useCenter = false,
                            topLeft = Offset(inset, inset),
                            size = arcSize,
                            style = Stroke(width = strokeW)
                        )
                        drawArc(
                            color = ringColor,
                            startAngle = -90f,
                            sweepAngle = 360f * progress,
                            useCenter = false,
                            topLeft = Offset(inset, inset),
                            size = arcSize,
                            style = Stroke(width = strokeW, cap = StrokeCap.Round)
                        )
                    }
                    Text(
                        text = "$collectedPct%",
                        style = MaterialTheme.typography.titleSmall,
                        fontWeight = FontWeight.ExtraBold,
                        color = ringColor
                    )
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    text = "نسبة المحصل",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Text(
                    text = ArabicDateHelper.formatCurrency(totalExpected),
                    style = MaterialTheme.typography.labelMedium,
                    fontWeight = FontWeight.Bold,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}
