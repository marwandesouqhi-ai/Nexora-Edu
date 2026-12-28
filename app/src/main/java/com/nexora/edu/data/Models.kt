package com.nexora.edu.data

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.PropertyName
import com.google.firebase.firestore.ServerTimestamp
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

const val PLATFORM_OWNER_EMAIL = "marwandesouqhi@gmail.com"

enum class AccountMode {
    PLATFORM_OWNER,
    TEACHER,
    ASSISTANT,
    STUDENT,
    GUARDIAN;

    val webPortalAllowed: Boolean
        get() = this == PLATFORM_OWNER || this == TEACHER || this == ASSISTANT

    companion object {
        fun fromRaw(raw: String?): AccountMode =
            entries.firstOrNull { it.name == raw } ?: TEACHER
    }
}

enum class WorkspaceStatus {
    ACTIVE,
    SUSPENDED;

    companion object {
        fun fromRaw(raw: String?): WorkspaceStatus =
            entries.firstOrNull { it.name == raw } ?: ACTIVE
    }
}

enum class StudentStatus {
    ACTIVE,
    INACTIVE;

    companion object {
        fun fromRaw(raw: String?): StudentStatus =
            entries.firstOrNull { it.name == raw } ?: ACTIVE
    }
}

enum class SubscriptionStatus {
    PAID,
    PARTIAL,
    UNPAID;

    companion object {
        fun fromRaw(raw: String?): SubscriptionStatus =
            entries.firstOrNull { it.name == raw } ?: UNPAID
    }
}

enum class PaymentMethod {
    CASH,
    WALLET,
    TRANSFER;

    companion object {
        fun fromRaw(raw: String?): PaymentMethod =
            entries.firstOrNull { it.name == raw } ?: CASH
    }
}

enum class AttendanceStatus {
    PRESENT,
    LATE,
    ABSENT,
    EXCUSED;

    companion object {
        fun fromRaw(raw: String?): AttendanceStatus =
            entries.firstOrNull { it.name == raw } ?: PRESENT
    }
}

enum class RecordedBy {
    TEACHER,
    ASSISTANT,
    STUDENT;

    companion object {
        fun fromRaw(raw: String?): RecordedBy =
            entries.firstOrNull { it.name == raw } ?: TEACHER
    }
}

enum class SupportCategory {
    TECHNICAL,
    ACCOUNT,
    ATTENDANCE_QR,
    SUBSCRIPTION,
    OTHER;

    companion object {
        fun fromRaw(raw: String?): SupportCategory =
            entries.firstOrNull { it.name == raw } ?: TECHNICAL
    }
}

enum class SupportStatus {
    OPEN,
    IN_PROGRESS,
    RESOLVED;

    companion object {
        fun fromRaw(raw: String?): SupportStatus =
            entries.firstOrNull { it.name == raw } ?: OPEN
    }
}

@Keep
@IgnoreExtraProperties
data class UserProfile(
    @DocumentId val id: String = "",
    val userId: String = "",
    val displayName: String = "",
    val email: String? = null,
    val accountMode: String = AccountMode.TEACHER.name,
    val webPortalAllowed: Boolean = true,
    val subject: String? = null,
    val educationalStage: String? = null,
    val gradeLevel: String? = null,
    val phone: String? = null,
    val guardianPhone: String? = null,
    val governorate: String? = null,
    val city: String? = null,
    val workspaceCode: String? = null,
    val assignedTeacherId: String? = null,
    val assignedTeacherName: String? = null,
    val assistantCode: String? = null,
    val username: String? = null,
    val mustChangePassword: Boolean = false,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val modeEnum: AccountMode
        get() = AccountMode.fromRaw(accountMode)
}

@Keep
@IgnoreExtraProperties
data class TeacherWorkspace(
    @DocumentId val id: String = "",
    val createdByUid: String = "",
    val teacherName: String = "",
    val subject: String = "",
    val teacherPhone: String? = null,
    val workspaceCode: String = "",
    val status: String = WorkspaceStatus.ACTIVE.name,
    val ownerUid: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val statusEnum: WorkspaceStatus
        get() = WorkspaceStatus.fromRaw(status)

    val activated: Boolean
        get() = !ownerUid.isNullOrBlank()
}

@Keep
@IgnoreExtraProperties
data class WorkspaceKey(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val keyMaterial: String = "",
    val algorithm: String = "AES-256-GCM",
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class AssistantInvite(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val assistantName: String = "",
    val assistantPhone: String? = null,
    val assistantCode: String = "",
    val canScanQr: Boolean = true,
    val canManageStudents: Boolean = false,
    val canManageSubscriptions: Boolean = false,
    val canSendGroupMessages: Boolean = false,
    val canManageExams: Boolean = false,
    val canManageLessons: Boolean = false,
    val canManageRequests: Boolean = false,
    val canReviewPayments: Boolean = false,
    val claimedByUid: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val claimed: Boolean
        get() = !claimedByUid.isNullOrBlank()
}

@Keep
@IgnoreExtraProperties
data class StaffAccess(
    @DocumentId val id: String = "",
    val assistantUid: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val assistantName: String = "",
    val assistantEmail: String? = null,
    val assistantPhone: String? = null,
    val assistantCode: String = "",
    val active: Boolean = true,
    val canScanQr: Boolean = true,
    val canManageStudents: Boolean = false,
    val canManageSubscriptions: Boolean = false,
    val canSendGroupMessages: Boolean = false,
    val canManageExams: Boolean = false,
    /** Null on accounts made before this switch existed: read it through [StaffPermissions]. */
    val canManageLessons: Boolean? = null,
    val canManageRequests: Boolean? = null,
    val canReviewPayments: Boolean = false,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

object ArabicTextNormalizer {
    private val diacriticsRegex = Regex("[\\u0610-\\u061A\\u064B-\\u065F\\u0670\\u06D6-\\u06ED\\u0640]")
    private val whitespaceRegex = Regex("\\s+")

    fun normalizeFullName(raw: String?): String {
        if (raw.isNullOrBlank()) return ""
        return raw.trim()
            .replace(diacriticsRegex, "")
            .replace('أ', 'ا')
            .replace('إ', 'ا')
            .replace('آ', 'ا')
            .replace('ٱ', 'ا')
            .replace('ة', 'ه')
            .replace('ى', 'ي')
            .replace('ؤ', 'و')
            .replace('ئ', 'ي')
            .replace(whitespaceRegex, " ")
            .lowercase(Locale.ROOT)
            .take(120)
    }
}

@Keep
@IgnoreExtraProperties
data class Student(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val subject: String? = null,
    val fullName: String = "",
    val normalizedFullName: String? = null,
    val gradeLevel: String = "",
    val groupName: String = "",
    // Written by the server. Parallel lists; the first group is the main one and equals groupName.
    val groupIds: List<String> = emptyList(),
    val groupNames: List<String> = emptyList(),
    val phone: String? = null,
    val guardianPhone: String? = null,
    val monthlyFee: Double = 0.0,
    val currency: String = "ج.م",
    val joinCode: String = "",
    val guardianCode: String? = null,
    val status: String = StudentStatus.ACTIVE.name,
    val notes: String? = null,
    val encrypted: Boolean = false,
    val studentUid: String? = null,
    val guardianUid: String? = null,
    // Written by the server: the current card, and every card that opens this record.
    val cardId: String? = null,
    val cardIds: List<String> = emptyList(),
    // Soft delete, shared with the web apps. The annotations keep the "is" prefix in the field name.
    @field:PropertyName("isDeleted") @get:PropertyName("isDeleted") val isDeleted: Boolean = false,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val statusEnum: StudentStatus
        get() = StudentStatus.fromRaw(status)

    val linked: Boolean
        get() = !studentUid.isNullOrBlank()

    val guardianLinked: Boolean
        get() = !guardianUid.isNullOrBlank()
}

@Keep
@IgnoreExtraProperties
data class StudentCode(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val subject: String? = null,
    val studentId: String = "",
    val gradeLevel: String = "",
    val groupName: String = "",
    val claimedByUid: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class Subscription(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupName: String = "",
    val studentUid: String? = null,
    val guardianUid: String? = null,
    val monthKey: String = "",
    val monthLabel: String = "",
    val amount: Double = 0.0,
    val originalAmount: Double? = null,
    val discount: Double = 0.0,
    val discountReason: String? = null,
    val priorPaid: Double = 0.0,
    val paidAmount: Double = 0.0,
    val currency: String = "ج.م",
    val status: String = SubscriptionStatus.UNPAID.name,
    val paymentMethod: String? = null,
    val paidDateLabel: String? = null,
    /** The payment that closed the month, needed to cancel it. Null on unpaid months and on very old payments. */
    val paymentId: String? = null,
    val receiptNumber: String? = null,
    val notes: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val statusEnum: SubscriptionStatus
        get() = SubscriptionStatus.fromRaw(status)

    val paymentMethodEnum: PaymentMethod
        get() = PaymentMethod.fromRaw(paymentMethod)
}

@Keep
@IgnoreExtraProperties
data class AttendanceRecord(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val studentId: String = "",
    val studentName: String = "",
    /** Null on days recorded before each group had its own entry. */
    val groupId: String? = null,
    val groupName: String = "",
    val studentUid: String? = null,
    val guardianUid: String? = null,
    val dateKey: String = "",
    val status: String = AttendanceStatus.PRESENT.name,
    val checkInTime: String? = null,
    val checkOutTime: String? = null,
    val recordedBy: String = RecordedBy.TEACHER.name,
    val notes: String? = null,
    @get:com.google.firebase.firestore.Exclude val hasPendingWrites: Boolean = false,
    @get:com.google.firebase.firestore.Exclude val checkInEpochMs: Long? = null,
    /** False when only the day sheet is known to hold this entry: older versions of the app saved no record of their own. */
    @get:com.google.firebase.firestore.Exclude val hasOwnRecord: Boolean = true,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val statusEnum: AttendanceStatus
        get() = AttendanceStatus.fromRaw(status)

    val recordedByEnum: RecordedBy
        get() = RecordedBy.fromRaw(recordedBy)
}

@Keep
@IgnoreExtraProperties
data class GroupAnnouncement(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val senderUid: String = "",
    val senderName: String = "",
    val senderRole: String = "TEACHER",
    val groupName: String = "",
    val gradeLevel: String? = null,
    val title: String = "",
    val body: String = "",
    val recipientUids: List<String> = emptyList(),
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

@Keep
@IgnoreExtraProperties
data class SupportTicket(
    @DocumentId val id: String = "",
    val reporterUid: String = "",
    val reporterName: String = "",
    val reporterEmail: String = "",
    val reporterRole: String = AccountMode.STUDENT.name,
    val affiliatedTeacherId: String? = null,
    val affiliatedTeacherName: String? = null,
    val affiliatedStudentName: String? = null,
    val affiliatedGroupName: String? = null,
    val category: String = SupportCategory.TECHNICAL.name,
    val subject: String = "",
    val description: String = "",
    val status: String = SupportStatus.OPEN.name,
    val ownerReply: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val roleEnum: AccountMode
        get() = AccountMode.fromRaw(reporterRole)

    val categoryEnum: SupportCategory
        get() = SupportCategory.fromRaw(category)

    val statusEnum: SupportStatus
        get() = SupportStatus.fromRaw(status)
}

/**
 * Lightweight denormalized summary document at /workspace_summaries/{teacherId}
 * maintained atomically via FieldValue.increment(...) to load Dashboard KPIs in 1 single read.
 */
@Keep
@IgnoreExtraProperties
data class WorkspaceSummary(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val totalStudents: Long = 0L,
    val activeStudents: Long = 0L,
    val totalExpectedMonthlyFee: Double = 0.0,
    val currentMonthKey: String? = null,
    val monthlyCollectedRevenue: Double = 0.0,
    val lastAttendanceDateKey: String? = null,
    val todayPresentCount: Long = 0L,
    val todayAbsentCount: Long = 0L,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
)

/**
 * Grouped daily attendance document at /attendance_sessions/{teacherId}_{dateKey}
 * storing all students' statuses for that day in a single map (entries: studentId_groupId -> fields),
 * reducing N daily reads to 1 single read for the teacher/assistant live attendance sheet.
 */
@Keep
@IgnoreExtraProperties
data class AttendanceSessionDoc(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val dateKey: String = "",
    val presentCount: Long = 0L,
    val lateCount: Long = 0L,
    val absentCount: Long = 0L,
    val excusedCount: Long = 0L,
    val entries: Map<String, Map<String, Any?>> = emptyMap(),
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    fun toAttendanceRecords(): List<AttendanceRecord> {
        return entries.map { (key, raw) ->
            val (studentId, groupId) = AttendanceSlots.splitEntryKey(key)
            AttendanceRecord(
                id = AttendanceSlots.recordId(studentId, dateKey, groupId),
                teacherId = teacherId,
                studentId = studentId,
                studentName = (raw["studentName"] as? String).orEmpty(),
                groupId = groupId,
                groupName = (raw["groupName"] as? String).orEmpty(),
                studentUid = raw["studentUid"] as? String,
                guardianUid = raw["guardianUid"] as? String,
                dateKey = dateKey,
                status = (raw["status"] as? String) ?: AttendanceStatus.PRESENT.name,
                checkInTime = raw["checkInTime"] as? String,
                checkOutTime = raw["checkOutTime"] as? String,
                recordedBy = (raw["recordedBy"] as? String) ?: RecordedBy.TEACHER.name,
                notes = raw["notes"] as? String,
                checkInEpochMs = (raw["checkInMillis"] as? Number)?.toLong(),
                hasOwnRecord = raw["recordedByUid"] != null,
                createdAt = createdAt,
                updatedAt = updatedAt
            )
        }
    }
}

/**
 * Server-side aggregate results (getCountFromServer + sum()) for Dashboard KPIs
 * without downloading full student/subscription collections.
 */
data class WorkspaceAggregates(
    val totalStudentsCount: Long = 0L,
    val activeStudentsCount: Long = 0L,
    val monthlyCollectedSum: Double = 0.0,
    val monthlyPaidCount: Long = 0L
)

/**
 * Cursor-based pagination wrapper using Firestore DocumentSnapshot cursor.
 */
data class PagedResult<T>(
    val items: List<T>,
    val lastSnapshot: com.google.firebase.firestore.DocumentSnapshot?,
    val hasMore: Boolean
)

object ArabicDateHelper {
    private val arabicMonths = listOf(
        "يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
        "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"
    )

    private val arabicDays = mapOf(
        Calendar.SATURDAY to "السبت",
        Calendar.SUNDAY to "الأحد",
        Calendar.MONDAY to "الإثنين",
        Calendar.TUESDAY to "الثلاثاء",
        Calendar.WEDNESDAY to "الأربعاء",
        Calendar.THURSDAY to "الخميس",
        Calendar.FRIDAY to "الجمعة"
    )

    fun todayDateKey(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        return fmt.format(Date())
    }

    fun currentMonthKey(): String {
        val fmt = SimpleDateFormat("yyyy-MM", Locale.US)
        return fmt.format(Date())
    }

    fun currentTimeLabel(): String {
        val cal = Calendar.getInstance()
        val hour12 = cal.get(Calendar.HOUR).let { if (it == 0) 12 else it }
        val minute = cal.get(Calendar.MINUTE)
        val amPm = if (cal.get(Calendar.AM_PM) == Calendar.AM) "ص" else "م"
        return String.format(Locale.US, "%02d:%02d %s", hour12, minute, amPm)
    }

    fun todayShortDate(): String {
        val fmt = SimpleDateFormat("dd/MM/yyyy", Locale.US)
        return fmt.format(Date())
    }

    fun yesterdayShortDate(): String {
        val cal = Calendar.getInstance()
        cal.add(Calendar.DAY_OF_MONTH, -1)
        val fmt = SimpleDateFormat("dd/MM/yyyy", Locale.US)
        return fmt.format(cal.time)
    }

    fun shiftDateKey(dateKey: String, deltaDays: Int): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val cal = Calendar.getInstance()
        cal.time = fmt.parse(dateKey) ?: Date()
        cal.add(Calendar.DAY_OF_MONTH, deltaDays)
        return fmt.format(cal.time)
    }

    fun shiftMonthKey(monthKey: String, deltaMonths: Int): String {
        val fmt = SimpleDateFormat("yyyy-MM", Locale.US)
        val cal = Calendar.getInstance()
        cal.time = fmt.parse(monthKey) ?: Date()
        cal.add(Calendar.MONTH, deltaMonths)
        return fmt.format(cal.time)
    }

    fun formatDateArabic(dateKey: String): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd", Locale.US)
        val cal = Calendar.getInstance()
        cal.time = runCatching { fmt.parse(dateKey) }.getOrNull() ?: Date()
        val dayName = arabicDays[cal.get(Calendar.DAY_OF_WEEK)] ?: ""
        val day = cal.get(Calendar.DAY_OF_MONTH)
        val month = arabicMonths.getOrElse(cal.get(Calendar.MONTH)) { "" }
        val year = cal.get(Calendar.YEAR)
        return "$dayName، $day $month $year"
    }

    fun formatMonthArabic(monthKey: String): String {
        val parts = monthKey.split("-")
        if (parts.size != 2) return monthKey
        val year = parts[0]
        val monthIdx = (parts[1].toIntOrNull() ?: 1) - 1
        val monthName = arabicMonths.getOrElse(monthIdx) { parts[1] }
        return "$monthName $year"
    }

    fun formatTimestampShort(timestamp: Timestamp?): String {
        if (timestamp == null) return "الآن"
        val fmt = SimpleDateFormat("dd/MM/yyyy • hh:mm a", Locale.US)
        return fmt.format(timestamp.toDate())
    }

    fun formatCurrency(amount: Double, currency: String = "ج.م"): String {
        val formatted = if (amount % 1.0 == 0.0) {
            amount.toLong().toString()
        } else {
            String.format(Locale.US, "%.1f", amount)
        }
        return "$formatted $currency"
    }
}
