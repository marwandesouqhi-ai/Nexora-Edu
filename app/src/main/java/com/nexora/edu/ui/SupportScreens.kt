package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Reply
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.nexora.edu.data.AccountMode
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.SupportCategory
import com.nexora.edu.data.SupportStatus
import com.nexora.edu.data.SupportTicket
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusInfoBg
import com.nexora.edu.ui.theme.StatusInfoFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg

fun arabicRoleLabel(mode: AccountMode): String = when (mode) {
    AccountMode.PLATFORM_OWNER -> "مالك المنصة"
    AccountMode.TEACHER -> "معلم"
    AccountMode.ASSISTANT -> "مساعد معلم"
    AccountMode.STUDENT -> "طالب"
    AccountMode.GUARDIAN -> "ولي أمر"
}

fun arabicSupportCategory(category: SupportCategory): String = when (category) {
    SupportCategory.TECHNICAL -> "مشكلة تقنية"
    SupportCategory.ACCOUNT -> "الحساب والصلاحيات"
    SupportCategory.ATTENDANCE_QR -> "الحضور والـ QR"
    SupportCategory.SUBSCRIPTION -> "الاشتراكات"
    SupportCategory.OTHER -> "أخرى"
}

@Composable
fun SupportStatusBadge(status: SupportStatus) {
    when (status) {
        SupportStatus.OPEN -> StatusBadge("مفتوحة", StatusDangerBg, StatusDangerFg)
        SupportStatus.IN_PROGRESS -> StatusBadge("قيد المتابعة", StatusWarningBg, StatusWarningFg)
        SupportStatus.RESOLVED -> StatusBadge("تم الحل", StatusSuccessBg, StatusSuccessFg)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupportCenterSheet(
    reporterName: String,
    reporterEmail: String,
    reporterUid: String,
    reporterRole: AccountMode,
    affiliatedTeacherName: String?,
    affiliatedStudentName: String?,
    affiliatedGroupName: String?,
    myTickets: List<SupportTicket>,
    isBusy: Boolean,
    onSubmitTicket: (category: SupportCategory, subject: String, description: String) -> Unit,
    onDismiss: () -> Unit
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var category by remember { mutableStateOf(SupportCategory.TECHNICAL) }
    var subject by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(start = 18.dp, end = 18.dp, bottom = 32.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Filled.SupportAgent, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                Spacer(modifier = Modifier.width(8.dp))
                Column {
                    Text(
                        text = "الدعم الفني المباشر لمالك المنصة",
                        style = MaterialTheme.typography.titleLarge,
                        fontWeight = FontWeight.Bold
                    )
                    Text(
                        text = "تُرسل تفاصيل حسابك والمعلم التابع له تلقائياً لحل مشكلتك بسرعة",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            // Automatic Affiliation Preview Card
            Surface(
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.55f),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(4.dp),
                    modifier = Modifier.padding(12.dp)
                ) {
                    Text(
                        text = "البيانات المرفقة تلقائياً مع التذكرة:",
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary
                    )
                    Text(
                        text = "الصفة: ${arabicRoleLabel(reporterRole)} • الاسم: $reporterName",
                        style = MaterialTheme.typography.bodySmall
                    )
                    if (!affiliatedTeacherName.isNullOrBlank()) {
                        Text(
                            text = "تابع للأستاذ: $affiliatedTeacherName",
                            style = MaterialTheme.typography.bodySmall,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                    if (!affiliatedStudentName.isNullOrBlank() || !affiliatedGroupName.isNullOrBlank()) {
                        Text(
                            text = listOfNotNull(
                                affiliatedStudentName?.let { "الطالب: $it" },
                                affiliatedGroupName?.let { "المجموعة: $it" }
                            ).joinToString(" • "),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                    Text(
                        text = "UID: ${reporterUid.take(14)}... • $reporterEmail",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }

            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(SupportCategory.entries) { cat ->
                    FilterChip(
                        selected = category == cat,
                        onClick = { category = cat },
                        label = { Text(arabicSupportCategory(cat)) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = MaterialTheme.colorScheme.primary,
                            selectedLabelColor = MaterialTheme.colorScheme.onPrimary
                        )
                    )
                }
            }

            OutlinedTextField(
                value = subject,
                onValueChange = { subject = it; errorMsg = null },
                label = { Text("عنوان المشكلة") },
                singleLine = true,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("support_subject_input")
            )

            OutlinedTextField(
                value = description,
                onValueChange = { description = it; errorMsg = null },
                label = { Text("تفاصيل المشكلة") },
                minLines = 3,
                maxLines = 5,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("support_description_input")
            )

            if (errorMsg != null) {
                Text(errorMsg!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
            }

            Button(
                enabled = !isBusy,
                onClick = {
                    when {
                        subject.trim().isEmpty() -> errorMsg = "يرجى إدخال عنوان المشكلة"
                        description.trim().isEmpty() -> errorMsg = "يرجى شرح المشكلة"
                        else -> {
                            onSubmitTicket(category, subject.trim(), description.trim())
                            subject = ""
                            description = ""
                        }
                    }
                },
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(48.dp)
                    .testTag("submit_support_ticket_button")
            ) {
                Text("إرسال لمالك المنصة")
            }

            if (myTickets.isNotEmpty()) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                Text(
                    text = "تذاكر الدعم السابقة (${myTickets.size})",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold
                )
                myTickets.forEach { tkt ->
                    SupportTicketCard(ticket = tkt, isOwnerView = false, onReplyClick = null)
                }
            }
        }
    }
}

@Composable
fun OwnerSupportInboxList(
    tickets: List<SupportTicket>,
    isBusy: Boolean,
    onReply: (ticket: SupportTicket, newStatus: SupportStatus, replyText: String) -> Unit
) {
    var replyingTicket by remember { mutableStateOf<SupportTicket?>(null) }

    if (tickets.isEmpty()) {
        LazyColumn(
            contentPadding = PaddingValues(16.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            item {
                EmptyStateCard(
                    icon = Icons.Filled.SupportAgent,
                    title = "لا توجد تذاكر دعم فني حالياً",
                    subtitle = "عندما يرسل أي معلم أو مساعد أو طالب أو ولي أمر مشكلة، ستظهر هنا فوراً بكامل التفاصيل والمعلم التابع له."
                )
            }
        }
    } else {
        LazyColumn(
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
            modifier = Modifier.fillMaxSize()
        ) {
            items(tickets, key = { it.id }) { ticket ->
                SupportTicketCard(
                    ticket = ticket,
                    isOwnerView = true,
                    onReplyClick = { replyingTicket = ticket }
                )
            }
        }
    }

    replyingTicket?.let { tkt ->
        OwnerReplyTicketDialog(
            ticket = tkt,
            isBusy = isBusy,
            onSave = { status, reply ->
                onReply(tkt, status, reply)
                replyingTicket = null
            },
            onDismiss = { replyingTicket = null }
        )
    }
}

@Composable
private fun SupportTicketCard(
    ticket: SupportTicket,
    isOwnerView: Boolean,
    onReplyClick: (() -> Unit)?
) {
    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.padding(14.dp)
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    StatusBadge(
                        text = arabicRoleLabel(ticket.roleEnum),
                        backgroundColor = StatusInfoBg,
                        contentColor = StatusInfoFg
                    )
                    StatusBadge(
                        text = arabicSupportCategory(ticket.categoryEnum),
                        backgroundColor = MaterialTheme.colorScheme.surfaceContainer,
                        contentColor = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                SupportStatusBadge(status = ticket.statusEnum)
            }

            Text(
                text = ticket.subject,
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.Bold
            )
            Text(
                text = ticket.description,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (isOwnerView) {
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(
                        verticalArrangement = Arrangement.spacedBy(2.dp),
                        modifier = Modifier.padding(10.dp)
                    ) {
                        Text(
                            text = "المرسل: ${ticket.reporterName} (${ticket.reporterEmail})",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold
                        )
                        if (!ticket.affiliatedTeacherName.isNullOrBlank()) {
                            Text(
                                text = "يتبع المعلم: أ. ${ticket.affiliatedTeacherName} (${ticket.affiliatedTeacherId?.take(8) ?: "-"})",
                                style = MaterialTheme.typography.labelMedium,
                                fontWeight = FontWeight.Bold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                        if (!ticket.affiliatedStudentName.isNullOrBlank() || !ticket.affiliatedGroupName.isNullOrBlank()) {
                            Text(
                                text = listOfNotNull(
                                    ticket.affiliatedStudentName?.let { "الطالب: $it" },
                                    ticket.affiliatedGroupName?.let { "المجموعة: $it" }
                                ).joinToString(" • "),
                                style = MaterialTheme.typography.labelSmall
                            )
                        }
                        Text(
                            text = "UID: ${ticket.reporterUid} • ${ArabicDateHelper.formatTimestampShort(ticket.createdAt)}",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            if (!ticket.ownerReply.isNullOrBlank()) {
                Surface(
                    shape = MaterialTheme.shapes.small,
                    color = StatusSuccessBg.copy(alpha = 0.7f),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(modifier = Modifier.padding(10.dp)) {
                        Text(
                            text = "رد مالك المنصة:",
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = FontWeight.Bold,
                            color = StatusSuccessFg
                        )
                        Text(
                            text = ticket.ownerReply,
                            style = MaterialTheme.typography.bodySmall,
                            color = StatusSuccessFg
                        )
                    }
                }
            }

            if (isOwnerView && onReplyClick != null) {
                FilledTonalButton(
                    onClick = onReplyClick,
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("reply_ticket_${ticket.id}")
                ) {
                    Icon(Icons.Filled.Reply, contentDescription = null, modifier = Modifier.size(16.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("الرد وتحديث حالة التذكرة")
                }
            }
        }
    }
}

@Composable
private fun OwnerReplyTicketDialog(
    ticket: SupportTicket,
    isBusy: Boolean,
    onSave: (SupportStatus, String) -> Unit,
    onDismiss: () -> Unit
) {
    var status by remember { mutableStateOf(if (ticket.statusEnum == SupportStatus.OPEN) SupportStatus.RESOLVED else ticket.statusEnum) }
    var replyText by remember { mutableStateOf(ticket.ownerReply ?: "") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("الرد على تذكرة الدعم", style = MaterialTheme.typography.headlineSmall) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(
                    text = "${ticket.reporterName} (${arabicRoleLabel(ticket.roleEnum)})",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary
                )
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(SupportStatus.entries) { st ->
                        FilterChip(
                            selected = status == st,
                            onClick = { status = st },
                            label = {
                                Text(
                                    when (st) {
                                        SupportStatus.OPEN -> "مفتوحة"
                                        SupportStatus.IN_PROGRESS -> "قيد المتابعة"
                                        SupportStatus.RESOLVED -> "تم الحل"
                                    }
                                )
                            }
                        )
                    }
                }
                OutlinedTextField(
                    value = replyText,
                    onValueChange = { replyText = it },
                    label = { Text("الرد الرسمي للمستخدم") },
                    minLines = 3,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy,
                onClick = { onSave(status, replyText.trim()) }
            ) {
                Text("حفظ الرد")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}
