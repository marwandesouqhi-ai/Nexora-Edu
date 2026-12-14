package com.example.ui

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.material.icons.filled.WarningAmber
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.example.R
import com.example.data.ArabicDateHelper
import com.example.data.PaymentMethod
import com.example.data.Student
import com.example.data.Subscription
import com.example.data.SubscriptionStatus
import com.example.ui.theme.StatusDangerBg
import com.example.ui.theme.StatusDangerFg
import com.example.ui.theme.StatusSuccessFg
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningFg

@Composable
fun TeacherSubscriptionsTab(
    students: List<Student>,
    subscriptions: List<Subscription>,
    selectedMonthKey: String,
    isBusy: Boolean,
    onShiftMonth: (Int) -> Unit,
    onSavePayment: (
        student: Student,
        monthKey: String,
        paidAmount: Double,
        method: PaymentMethod,
        paidDateLabel: String?,
        notes: String?,
        existing: Subscription?
    ) -> Unit,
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
                unpaidRows = unpaidCurrentRows,
                onOpenPayment = { stu, sub -> paymentTarget = Triple(stu, sub, currentMonthKey) }
            )
        } else {
            AllMonthsSubscriptionsContent(
                students = students,
                monthSubsMap = selectedMonthSubsMap,
                selectedMonthKey = selectedMonthKey,
                statusFilter = statusFilter,
                onSelectStatusFilter = { statusFilter = it },
                onShiftMonth = onShiftMonth,
                onOpenPayment = { stu, sub -> paymentTarget = Triple(stu, sub, selectedMonthKey) }
            )
        }
    }

    paymentTarget?.let { (student, existingSub, targetMonthKey) ->
        RecordPaymentDialog(
            student = student,
            monthLabel = ArabicDateHelper.formatMonthArabic(targetMonthKey),
            existingSubscription = existingSub,
            isBusy = isBusy,
            onSave = { amount, method, paidDate, notes ->
                onSavePayment(student, targetMonthKey, amount, method, paidDate, notes, existingSub)
                paymentTarget = null
            },
            onDismiss = { paymentTarget = null }
        )
    }
}

@Composable
private fun UnpaidCurrentMonthContent(
    currentMonthKey: String,
    unpaidRows: List<Pair<Student, Subscription?>>,
    onOpenPayment: (Student, Subscription?) -> Unit
) {
    val totalDueRemaining = remember(unpaidRows) {
        unpaidRows.sumOf { (stu, sub) -> (stu.monthlyFee - (sub?.paidAmount ?: 0.0)).coerceAtLeast(0.0) }
    }

    if (unpaidRows.isEmpty()) {
        Box(modifier = Modifier.padding(16.dp)) {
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
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = StatusDangerBg),
                border = BorderStroke(1.dp, StatusDangerFg.copy(alpha = 0.25f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(16.dp)
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = stringResource(
                                R.string.subs_unpaid_banner_title,
                                ArabicDateHelper.formatMonthArabic(currentMonthKey)
                            ),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold,
                            color = StatusDangerFg
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = "عدد الطلاب: ${unpaidRows.size} • المتبقي تحصيله: ${ArabicDateHelper.formatCurrency(totalDueRemaining)}",
                            style = MaterialTheme.typography.bodySmall,
                            color = StatusDangerFg.copy(alpha = 0.9f)
                        )
                    }
                    Icon(
                        imageVector = Icons.Filled.WarningAmber,
                        contentDescription = null,
                        tint = StatusDangerFg,
                        modifier = Modifier.size(30.dp)
                    )
                }
            }
        }

        items(unpaidRows, key = { "unpaid_cur_${it.first.id}" }) { (student, sub) ->
            val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
            val paid = sub?.paidAmount ?: 0.0
            val due = (student.monthlyFee - paid).coerceAtLeast(0.0)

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
                            containerColor = if (status == SubscriptionStatus.PARTIAL) StatusWarningBg else StatusDangerBg,
                            contentColor = if (status == SubscriptionStatus.PARTIAL) StatusWarningFg else StatusDangerFg
                        )
                        Spacer(modifier = Modifier.width(12.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = student.fullName,
                                style = MaterialTheme.typography.titleMedium,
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

                        Button(
                            onClick = { onOpenPayment(student, sub) },
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.testTag("pay_unpaid_button_${student.id}")
                        ) {
                            Icon(Icons.Filled.Payments, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("تسجيل الدفع", style = MaterialTheme.typography.labelMedium)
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
    statusFilter: SubscriptionStatus?,
    onSelectStatusFilter: (SubscriptionStatus?) -> Unit,
    onShiftMonth: (Int) -> Unit,
    onOpenPayment: (Student, Subscription?) -> Unit
) {
    val totalExpected = remember(students) { students.sumOf { it.monthlyFee } }
    val totalCollected = remember(students, monthSubsMap) {
        students.sumOf { monthSubsMap[it.id]?.paidAmount ?: 0.0 }
    }
    val remaining = (totalExpected - totalCollected).coerceAtLeast(0.0)
    val progress = if (totalExpected > 0.0) (totalCollected / totalExpected).toFloat().coerceIn(0f, 1f) else 0f

    val rows = remember(students, monthSubsMap, statusFilter) {
        students.map { stu -> stu to monthSubsMap[stu.id] }
            .filter { (_, sub) ->
                val status = sub?.statusEnum ?: SubscriptionStatus.UNPAID
                statusFilter == null || status == statusFilter
            }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        // Month Switcher & Revenue Card
        Card(
            shape = MaterialTheme.shapes.large,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp)
        ) {
            Column(modifier = Modifier.padding(14.dp)) {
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
                        style = MaterialTheme.typography.titleLarge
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

                Spacer(modifier = Modifier.height(8.dp))

                LinearProgressIndicator(
                    progress = { progress },
                    color = StatusSuccessFg,
                    trackColor = MaterialTheme.colorScheme.surfaceContainer,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(9.dp)
                        .clip(RoundedCornerShape(999.dp))
                )

                Spacer(modifier = Modifier.height(10.dp))

                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column {
                        Text(
                            text = stringResource(R.string.label_collected),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            text = ArabicDateHelper.formatCurrency(totalCollected),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = StatusSuccessFg
                        )
                    }
                    Column(horizontalAlignment = Alignment.End) {
                        Text(
                            text = stringResource(R.string.label_remaining),
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        Text(
                            text = ArabicDateHelper.formatCurrency(remaining),
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                            color = if (remaining > 0.0) StatusDangerFg else MaterialTheme.colorScheme.primary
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
                                        text = "${student.groupName} • المطلوب: ${ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)}",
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
                                        text = if (status == SubscriptionStatus.PAID) "تعديل الدفع" else "تسجيل الدفع",
                                        style = MaterialTheme.typography.labelMedium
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
private fun RecordPaymentDialog(
    student: Student,
    monthLabel: String,
    existingSubscription: Subscription?,
    isBusy: Boolean,
    onSave: (paidAmount: Double, method: PaymentMethod, paidDateLabel: String?, notes: String?) -> Unit,
    onDismiss: () -> Unit
) {
    val defaultAmount = existingSubscription?.paidAmount?.takeIf { it > 0.0 } ?: student.monthlyFee
    var paidText by remember(student, existingSubscription) {
        mutableStateOf(
            if (defaultAmount % 1.0 == 0.0) defaultAmount.toLong().toString() else defaultAmount.toString()
        )
    }
    var paymentDateText by remember(existingSubscription) {
        mutableStateOf(
            existingSubscription?.paidDateLabel?.takeIf { it.isNotBlank() }
                ?: ArabicDateHelper.todayShortDate()
        )
    }
    var selectedMethod by remember(existingSubscription) {
        mutableStateOf(existingSubscription?.paymentMethodEnum ?: PaymentMethod.CASH)
    }
    var notes by remember(existingSubscription) { mutableStateOf(existingSubscription?.notes ?: "") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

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
                Row(
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = "المطلوب: ${ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)}",
                        style = MaterialTheme.typography.labelLarge
                    )
                    AssistChip(
                        onClick = {
                            paidText = if (student.monthlyFee % 1.0 == 0.0) {
                                student.monthlyFee.toLong().toString()
                            } else {
                                student.monthlyFee.toString()
                            }
                        },
                        label = { Text(stringResource(R.string.btn_full_amount)) }
                    )
                }

                OutlinedTextField(
                    value = paidText,
                    onValueChange = { paidText = it; errorMsg = null },
                    label = { Text("${stringResource(R.string.field_paid_amount)} (${student.currency})") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("payment_amount_input")
                )

                OutlinedTextField(
                    value = paymentDateText,
                    onValueChange = { paymentDateText = it },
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
                        onClick = { paymentDateText = ArabicDateHelper.todayShortDate() },
                        label = { Text(stringResource(R.string.btn_today)) }
                    )
                    AssistChip(
                        onClick = { paymentDateText = ArabicDateHelper.yesterdayShortDate() },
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
                    val parsed = paidText.trim().toDoubleOrNull()
                    if (parsed == null || parsed < 0.0) {
                        errorMsg = "يرجى إدخال مبلغ صحيح"
                    } else {
                        onSave(
                            parsed,
                            selectedMethod,
                            paymentDateText.trim().takeIf { it.isNotEmpty() },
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
