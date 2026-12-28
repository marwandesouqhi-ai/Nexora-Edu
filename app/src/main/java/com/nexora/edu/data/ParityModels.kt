package com.nexora.edu.data

import com.google.firebase.Timestamp
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/**
 * Shared parity helpers & data models matching web-teacher/src and web-student/src exactly.
 */
object ParityUtils {
    private val CAIRO_TZ: TimeZone = TimeZone.getTimeZone("Africa/Cairo")
    private const val CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
    private const val WORKSPACE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    private val TASHKEEL_REGEX = Regex("[\\u064B-\\u065F\\u0670]")
    private val ALEF_REGEX = Regex("[أإآ]")
    private val MULTI_SPACE_REGEX = Regex("\\s+")
    private val REFERRAL_REGEX = Regex("^REF-[A-Z0-9]{4,12}$")

    fun normalizeArabicName(input: String): String =
        input.trim()
            .replace(TASHKEEL_REGEX, "")
            .replace(ALEF_REGEX, "ا")
            .replace("ة", "ه")
            .replace("ى", "ي")
            .replace(MULTI_SPACE_REGEX, " ")

    fun normalizeEgyptPhone(input: String): String {
        val digits = input.filter { it.isDigit() }
        return when {
            digits.startsWith("20") && digits.length == 12 -> "0${digits.drop(2)}"
            digits.startsWith("0020") && digits.length == 14 -> "0${digits.drop(4)}"
            else -> digits
        }
    }

    fun isValidEgyptPhone(input: String): Boolean {
        val p = normalizeEgyptPhone(input)
        return p.matches(Regex("^01[0125]\\d{8}$"))
    }

    fun isValidReferralCode(code: String): Boolean =
        code.isBlank() || code.trim().uppercase(Locale.ROOT).matches(REFERRAL_REGEX)

    /**
     * Deterministic CR80 permanent card ID matching web-teacher/src/lib/studentCard.ts
     * and web-student/src/lib/studentCard.ts:
     *   SHA-256("nexora-card:" + studentId) -> first 10 bytes mod 32 in Crockford Base32 -> NX-XXXXX-XXXXX
     */
    fun cardIdFor(studentId: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("nexora-card:$studentId".toByteArray(Charsets.UTF_8))
        val chars = CharArray(10) { idx ->
            CROCKFORD[(digest[idx].toInt() and 0xFF) and 31]
        }
        val raw = String(chars)
        return "NX-${raw.substring(0, 5)}-${raw.substring(5, 10)}"
    }

    fun groupIdFor(teacherId: String, groupName: String): String {
        val clean = groupName.trim().replace(MULTI_SPACE_REGEX, " ")
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$teacherId:$clean".toByteArray(Charsets.UTF_8))
        val hex = digest.joinToString("") { "%02x".format(it) }
        return "g${hex.take(20)}"
    }

    fun generateWorkspaceCode(): String {
        val rng = java.security.SecureRandom()
        val sb = StringBuilder("TCH-")
        repeat(10) {
            sb.append(WORKSPACE_ALPHABET[rng.nextInt(WORKSPACE_ALPHABET.length)])
        }
        return sb.toString()
    }

    fun validateNewPassword(password: String): String? {
        if (password.length < 8) return "كلمة المرور يجب أن تكون 8 أحرف على الأقل"
        if (!password.any { it.isUpperCase() }) return "أضف حرفاً كبيراً واحداً على الأقل (A-Z)"
        if (!password.any { it.isLowerCase() }) return "أضف حرفاً صغيراً واحداً على الأقل (a-z)"
        if (!password.any { it.isDigit() }) return "أضف رقماً واحداً على الأقل (0-9)"
        return null
    }

    fun cairoTodayDateKey(): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = CAIRO_TZ }
        return sdf.format(Date())
    }

    fun cairoCurrentMonthKey(): String {
        val sdf = SimpleDateFormat("yyyy-MM", Locale.US).apply { timeZone = CAIRO_TZ }
        return sdf.format(Date())
    }

    fun cairoAddDays(dateKey: String, days: Int): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd", Locale.US).apply { timeZone = CAIRO_TZ }
        val cal = Calendar.getInstance(CAIRO_TZ)
        cal.time = sdf.parse(dateKey) ?: Date()
        cal.add(Calendar.DAY_OF_YEAR, days)
        return sdf.format(cal.time)
    }

    fun isSafeHttpsUrl(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = android.net.Uri.parse(url.trim())
            uri.scheme.equals("https", ignoreCase = true) && !uri.host.isNullOrBlank()
        } catch (_: Exception) {
            false
        }
    }

    fun isSafeEasyKashRedirect(url: String?): Boolean {
        if (url.isNullOrBlank()) return false
        return try {
            val uri = android.net.Uri.parse(url.trim())
            val host = uri.host?.lowercase(Locale.ROOT).orEmpty()
            uri.scheme.equals("https", ignoreCase = true) &&
                (host == "easykash.net" || host.endsWith(".easykash.net"))
        } catch (_: Exception) {
            false
        }
    }

    val EGYPT_GOVERNORATES = listOf(
        "القاهرة", "الجيزة", "الإسكندرية", "الدقهلية", "الشرقية", "القليوبية",
        "الغربية", "المنوفية", "البحيرة", "كفر الشيخ", "دمياط", "بورسعيد",
        "الإسماعيلية", "السويس", "الفيوم", "بني سويف", "المنيا", "أسيوط",
        "سوهاج", "قنا", "الأقصر", "أسوان", "البحر الأحمر", "مطروح",
        "الوادي الجديد", "شمال سيناء", "جنوب سيناء"
    )

    val GRADE_LEVELS = listOf(
        "الصف الأول الابتدائي", "الصف الثاني الابتدائي", "الصف الثالث الابتدائي",
        "الصف الرابع الابتدائي", "الصف الخامس الابتدائي", "الصف السادس الابتدائي",
        "الصف الأول الإعدادي", "الصف الثاني الإعدادي", "الصف الثالث الإعدادي",
        "الصف الأول الثانوي", "الصف الثاني الثانوي", "الصف الثالث الثانوي",
        "جامعي", "لغات / كورسات عامة"
    )

    val SUBJECTS = listOf(
        "الرياضيات", "اللغة العربية", "اللغة الإنجليزية", "الفيزياء", "الكيمياء",
        "الأحياء", "العلوم", "الدراسات الاجتماعية", "التاريخ", "الجغرافيا",
        "الفلسفة والمنطق", "علم النفس", "اللغة الفرنسية", "اللغة الألمانية",
        "الحاسب الآلي والبرمجة", "الإحصاء"
    )

    val MANUAL_PAY_METHODS = listOf(
        "INSTAPAY" to "InstaPay (إنستاباي)",
        "VODAFONE_CASH" to "فودافون كاش",
        "ORANGE_CASH" to "أورنج كاش",
        "ETISALAT_CASH" to "إي آند كاش (اتصالات)",
        "WE_PAY" to "WE Pay"
    )

    val REJECT_REASONS = listOf(
        "NOT_RECEIVED" to "لم يصل التحويل",
        "WRONG_AMOUNT" to "المبلغ غير مطابق",
        "UNCLEAR" to "صورة الإيصال غير واضحة",
        "WRONG_REFERENCE" to "رقم العملية غير صحيح",
        "OLD_RECEIPT" to "إيصال قديم أو مكرر",
        "OTHER" to "سبب آخر"
    )

    fun formatArabicPayMethod(code: String): String =
        MANUAL_PAY_METHODS.firstOrNull { it.first == code }?.second ?: when (code) {
            "CASH" -> "نقداً (كاش)"
            "WALLET" -> "محفظة إلكترونية"
            "TRANSFER" -> "تحويل بنكي / إنستاباي"
            "CASH_AT_CENTER" -> "دفع في السنتر"
            "WALLET_TRANSFER" -> "محفظة إلكترونية"
            "ONLINE_GATEWAY" -> "دفع إلكتروني"
            else -> code
        }

    fun formatActivityType(type: String): String = when (type) {
        "STUDENT_ADDED" -> "إضافة طالب"
        "STUDENT_REMOVED" -> "حذف طالب"
        "STUDENT_STOPPED" -> "إيقاف طالب"
        "STUDENT_RESUMED" -> "استئناف طالب"
        "GROUP_ADDED" -> "إضافة لمجموعة"
        "GROUP_LEFT" -> "إزالة من مجموعة"
        "GROUP_MOVED" -> "نقل بين مجموعات"
        "FEE_CHANGED" -> "تعديل المصروفات"
        "PAYMENT" -> "تحصيل دفعة"
        "PAYMENT_CANCELLED" -> "إلغاء دفعة"
        "ATTENDANCE" -> "تسجيل حضور"
        "ATTENDANCE_CORRECTED" -> "تعديل حضور"
        "RESULT_PUBLISHED" -> "نشر نتيجة امتحان"
        "PAYMENT_SETTINGS" -> "تحديث طرق الدفع"
        "RECEIPT_REJECTED" -> "رفض إيصال"
        "LESSON_ATTENDANCE_SET" -> "تعديل حضور حصة أونلاين"
        "SESSION_CANCELLED" -> "إلغاء حصة"
        "SESSION_RESTORED" -> "استرجاع حصة"
        "SESSION_ADDED" -> "حصة إضافية"
        "SESSION_REMOVED" -> "حذف حصة إضافية"
        else -> type
    }
}

// =========================================================
// TEACHER PARITY MODELS
// =========================================================

data class TuitionPayment(
    val id: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupName: String = "",
    val monthKey: String = "",
    val amount: Double = 0.0,
    val method: String = "CASH",
    val paidDate: String = "",
    val receiptNumber: String = "",
    val status: String = "ACTIVE",
    val cancelReason: String = ""
)

data class SessionChange(
    val id: String = "",
    val kind: String = "CANCELLED", // CANCELLED | EXTRA
    val scheduleId: String? = null,
    val dateKey: String = "",
    val groupName: String = "",
    val startTime: String = "",
    val endTime: String? = null,
    val location: String = "",
    val note: String = ""
)

data class ActivityLogItem(
    val id: String = "",
    val type: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val details: String = "",
    val actorRole: String = "",
    val createdAtMs: Long = 0L
)

data class TeacherNotification(
    val id: String = "",
    val title: String = "",
    val body: String = "",
    val source: String = "BROADCAST", // BROADCAST | STAFF
    val createdAtMs: Long = 0L
)

data class OnlineLesson(
    val id: String = "",
    val teacherId: String = "",
    val title: String = "",
    val groupId: String = "ALL",
    val type: String = "LIVE", // LIVE | RECORDED
    val provider: String = "YOUTUBE", // YOUTUBE | JITSI | ZOOM | GOOGLE_MEET | EXTERNAL
    val url: String = "",
    val startsAtMs: Long? = null,
    val durationMinutes: Int = 60,
    val notes: String = "",
    val requiresActiveSubscription: Boolean = false,
    val isPublished: Boolean = true,
    val attendanceCount: Int = 0
)

data class LessonAttendanceLog(
    val id: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupId: String = "",
    val presence: String = "PARTIAL", // PARTIAL | PRESENT | ABSENT
    val minutes: Int = 0,
    val codeOk: Boolean = false,
    val overriddenBy: String? = null
)

data class QuestionBankItem(
    val id: String = "",
    val teacherId: String = "",
    val subject: String = "",
    val topic: String = "",
    val group: String? = null,
    val type: String = "mcq", // mcq | tf | short_answer | essay
    val difficulty: String = "medium", // easy | medium | hard
    val prompt: String = "",
    val options: List<String> = emptyList(),
    val correctAnswer: String = "",
    val explanation: String = "",
    val points: Double = 1.0,
    val imageUrl: String? = null,
    val acceptedAnswers: List<String> = emptyList()
)

data class GeneratedExam(
    val id: String = "",
    val teacherId: String = "",
    val title: String = "",
    val subject: String = "",
    val group: String? = null,
    val questionIds: List<String> = emptyList(),
    val totalPoints: Double = 0.0,
    val durationMinutes: Int? = 30,
    val mode: String = "bank", // bank | sheet
    val published: Boolean = false,
    val startsAtMs: Long? = null,
    val endsAtMs: Long? = null,
    val maxViolations: Int = 3,
    val antiCheatEnabled: Boolean = true,
    val showResultsMode: String = "immediate", // immediate | after_close | hidden
    val showCorrectAnswers: Boolean = false,
    val sheetFiles: List<SheetFile> = emptyList(),
    val sheetItemCount: Int = 0
) {
    val questionCount: Int get() = if (mode == "sheet") sheetItemCount else questionIds.size
}

data class ExamAttempt(
    val id: String = "",
    val examId: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupName: String = "",
    val status: String = "in_progress", // in_progress | submitted
    val submitReason: String? = null,
    val flagged: Boolean = false,
    val violationsCount: Int = 0,
    val score: Double = 0.0,
    val maxScore: Double = 0.0,
    val essayMax: Double = 0.0,
    val pendingManualGrading: Boolean = false,
    val essayScore: Double = 0.0,
    val essays: List<ExamEssayAnswer> = emptyList()
)

data class WalletAccount(
    val provider: String = "VODAFONE_CASH",
    val number: String = "",
    val holder: String = ""
)

data class TeacherPaymentSettings(
    val instapay: String? = null,
    val wallets: List<WalletAccount> = emptyList(),
    val monthlyPrice: Double = 0.0,
    val reviewWindowHours: Int = 48
)

data class ManualPayment(
    val id: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupName: String = "",
    val monthKey: String = "",
    val method: String = "",
    val amount: Double = 0.0,
    val reference: String = "",
    val status: String = "pending_review", // pending_review | confirmed | auto_confirmed | rejected
    val needsReview: Boolean = false,
    val imageReused: Boolean = false,
    val receiptPath: String? = null,
    val rejectReason: String = "",
    val createdAtMs: Long = 0L
)

data class TeacherWallet(
    val grossRevenue: Double = 0.0,
    val totalPlatformFee: Double = 0.0,
    val walletBalance: Double = 0.0,
    val totalPaidOut: Double = 0.0,
    val paidStudentsCount: Int = 0
)

data class WalletTransaction(
    val id: String = "",
    val studentName: String = "",
    val subscriptionAmount: Double = 0.0,
    val platformFee: Double = 0.0,
    val teacherNetAmount: Double = 0.0,
    val payoutStatus: String = "unpaid", // unpaid | requested | settled
    val paidAtMs: Long = 0L
)

data class ActiveStudentBillingItem(
    val studentId: String = "",
    val studentName: String = "",
    val reasons: List<String> = emptyList()
)

data class PlatformBillingInvoice(
    val id: String = "",
    val monthKey: String = "",
    val monthLabel: String = "",
    val invoiceNo: String = "",
    val activeCount: Int = 0,
    val billedCount: Int = 0,
    val pricePerStudent: Double = 10.0,
    val amount: Double = 0.0,
    val currency: String = "EGP",
    val status: String = "OPEN", // FREE | OPEN | PAID
    val openDisputes: Int = 0
)

data class BillingDispute(
    val id: String = "",
    val studentId: String = "",
    val monthKey: String = "",
    val reason: String = "",
    val status: String = "OPEN",
    val resolutionNote: String = ""
)

data class ReferralSummary(
    val referralCode: String = "",
    val shareUrl: String = "",
    val referredCount: Int = 0,
    val freeStudentCredits: Int = 0,
    val creditsPerReferral: Int = 5
)

data class PublicTeacherProfile(
    val teacherId: String = "",
    val displayName: String = "",
    val avatarUrl: String? = null,
    val bio: String = "",
    val phone: String = "",
    val subjects: List<String> = emptyList(),
    val gradeLevels: List<String> = emptyList(),
    val serviceModes: List<String> = emptyList(), // ONLINE | OFFLINE
    val governorate: String = "",
    val city: String = "",
    val area: String = "",
    val centerName: String = "",
    val addressHint: String = "",
    val onlinePlatform: String = "",
    val sampleVideoUrl: String = "",
    val minMonthlyFee: Double = 0.0,
    val onlineMonthlyFee: Double = 0.0,
    val offlineMonthlyFee: Double = 0.0,
    val currency: String = "EGP",
    val verified: Boolean = false,
    val featured: Boolean = false,
    val averageRating: Double = 0.0,
    val ratingsCount: Int = 0,
    val listingStatus: String = "DRAFT", // DRAFT | PENDING_REVIEW | PUBLISHED | HIDDEN | REJECTED
    val approvalStatus: String = "draft", // draft | pending | approved | rejected
    val isPubliclyVisible: Boolean = false
)

data class PublicOffering(
    val id: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val teacherPublished: Boolean = false,
    val subject: String = "",
    val gradeLevel: String = "",
    val title: String = "",
    val description: String = "",
    val deliveryMode: String = "ONLINE", // ONLINE | OFFLINE | HYBRID
    val billingCycle: String = "MONTHLY", // MONTHLY | TERM | PER_SESSION | COURSE
    val price: Double = 0.0,
    val onlinePrice: Double = 0.0,
    val offlinePrice: Double = 0.0,
    val currency: String = "EGP",
    val seatsTotal: Int? = null,
    val seatsTaken: Int = 0,
    val isOpenForEnrollment: Boolean = true,
    val scheduleSummary: String = "",
    val locationLabel: String = "",
    val linkedGroupName: String = "",
    val requiresPaymentProof: Boolean = false
)

data class EnrollmentRequest(
    val requestId: String = "",
    val studentUid: String = "",
    val studentName: String = "",
    val studentPhone: String = "",
    val guardianPhone: String = "",
    val gradeLevel: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val offeringId: String = "",
    val offeringTitle: String = "",
    val subject: String = "",
    val linkedGroupName: String = "",
    val deliveryMode: String = "ONLINE",
    val billingCycle: String = "MONTHLY",
    val teacherPrice: Double = 0.0,
    val platformFee: Double = 0.0,
    val totalAmount: Double = 0.0,
    val currency: String = "EGP",
    val paymentMethod: String = "NONE",
    val paymentRef: String = "",
    val paymentStatus: String = "",
    val status: String = "PENDING", // PENDING | AWAITING_PAYMENT | APPROVED | REJECTED | CANCELLED
    val studentNote: String = "",
    val teacherReply: String = "",
    val createdJoinCode: String? = null,
    val createdAtMs: Long = 0L
)

// =========================================================
// STUDENT PARITY MODELS
// =========================================================

data class StudentChargeItem(
    val id: String = "",
    val monthKey: String = "",
    val monthLabel: String = "",
    val groupName: String = "",
    val originalAmount: Double = 0.0,
    val discount: Double = 0.0,
    val amount: Double = 0.0,
    val status: String = "UNPAID", // PAID | UNPAID
    val method: String = "",
    val paidDate: String = "",
    val receiptNumber: String = "",
    val reviewStatus: String? = null,
    val reviewReason: String? = null
)

data class StudentAttendanceItem(
    val id: String = "",
    val dateKey: String = "",
    val groupName: String = "",
    val status: String = "PRESENT",
    val checkIn: String = "",
    val checkOut: String = ""
)

data class StudentExamGradeItem(
    val id: String = "",
    val title: String = "",
    val score: Double = 0.0,
    val max: Double = 100.0,
    val date: String = "",
    val groupName: String = "",
    val notes: String = ""
)

data class StudentDashboardDoc(
    val docId: String = "",
    val studentId: String = "",
    val teacherId: String = "",
    val studentUid: String = "",
    val studentName: String = "",
    val studentCode: String = "",
    val cardId: String = "",
    val active: Boolean = true,
    val teacherName: String = "",
    val subject: String = "",
    val gradeLevel: String = "",
    val groupNames: List<String> = emptyList(),
    val monthlyFee: Double = 0.0,
    val currency: String = "EGP",
    val charges: List<StudentChargeItem> = emptyList(),
    val attendance: List<StudentAttendanceItem> = emptyList(),
    val exams: List<StudentExamGradeItem> = emptyList(),
    val submitted: Map<String, String> = emptyMap()
) {
    val effectiveCardId: String
        get() = cardId.ifBlank { ParityUtils.cardIdFor(studentId) }
}

data class AgendaScheduleSlot(
    val id: String = "",
    val groupName: String = "",
    val dayOfWeek: String = "",
    val startTime: String = "",
    val endTime: String = "",
    val location: String = "",
    val notes: String = ""
)

data class AgendaMaterial(
    val id: String = "",
    val groupName: String = "",
    val type: String = "NOTE",
    val title: String = "",
    val description: String = "",
    val url: String = "",
    val dueDate: String = ""
)

data class TeacherMessageItem(
    val id: String = "",
    val title: String = "",
    val body: String = "",
    val groupName: String = "",
    val sender: String = "",
    val atMs: Long = 0L
)

data class StudentAgenda(
    val schedule: List<AgendaScheduleSlot> = emptyList(),
    val materials: List<AgendaMaterial> = emptyList(),
    val changes: List<SessionChange> = emptyList(),
    val messages: List<TeacherMessageItem> = emptyList()
)

data class StudentLessonItem(
    val id: String = "",
    val title: String = "",
    val groupId: String = "",
    val type: String = "LIVE",
    val provider: String = "YOUTUBE",
    val startsAtMs: Long? = null,
    val durationMinutes: Int = 60,
    val notes: String = "",
    val requiresActiveSubscription: Boolean = false,
    val status: String = "AVAILABLE", // UPCOMING | LIVE_NOW | AVAILABLE | ENDED | LOCKED
    val alreadyJoined: Boolean = false,
    val presence: String? = null
)

data class LessonAccess(
    val lessonId: String = "",
    val title: String = "",
    val type: String = "LIVE",
    val provider: String = "YOUTUBE",
    val url: String = "",
    val youtubeVideoId: String? = null,
    val jitsiEmbedUrl: String? = null,
    val watermarkText: String = "",
    val studentId: String = "",
    val ticket: String = "",
    val presence: String = "PARTIAL",
    val minutes: Int = 0,
    val beatEveryMs: Long = 30_000L
)

data class ExamResultView(
    val status: String = "",
    val submitReason: String? = null,
    val flagged: Boolean = false,
    val pendingManualGrading: Boolean = false,
    val score: Double = 0.0,
    val maxScore: Double = 0.0,
    val resultHidden: Boolean = false
)

data class StudentExamItem(
    val examId: String = "",
    val title: String = "",
    val subject: String = "",
    val durationMinutes: Int = 30,
    val questionCount: Int = 0,
    val mode: String = "bank",
    val startsAtMs: Long? = null,
    val endsAtMs: Long? = null,
    val window: String = "open", // not_started | open | ended
    val antiCheatEnabled: Boolean = true,
    val maxViolations: Int = 3,
    val status: String = "not_started", // not_started | in_progress | submitted
    val expiresAtMs: Long? = null,
    val result: ExamResultView? = null
)

data class ExamQuestion(
    val id: String = "",
    val type: String = "mcq", // mcq | tf | short_answer | essay
    val points: Double = 1.0,
    val prompt: String = "",
    val options: List<String> = emptyList(),
    val number: Int? = null,
    val imageUrl: String? = null
)

data class StartedExam(
    val serverNowMs: Long = 0L,
    val examId: String = "",
    val studentId: String = "",
    val title: String = "",
    val mode: String = "bank",
    val sheetFiles: List<SheetFile> = emptyList(),
    val expiresAtMs: Long = 0L,
    val startedAtMs: Long = 0L,
    val antiCheatEnabled: Boolean = true,
    val maxViolations: Int = 3,
    val violationsCount: Int = 0,
    val answers: Map<String, String> = emptyMap(),
    val studentName: String = "",
    val questions: List<ExamQuestion> = emptyList()
)

data class TeacherReview(
    val id: String = "",
    val studentName: String = "",
    val rating: Int = 5,
    val comment: String = "",
    val updatedAtMs: Long = 0L
)

data class EasyKashPaymentResult(
    val paymentId: String = "",
    val redirectUrl: String? = null,
    val referenceCode: String? = null,
    val maskedPhone: String = "",
    val amount: Double = 0.0,
    val fees: Double = 0.0,
    val totalAmount: Double = 0.0,
    val currency: String = "EGP",
    val expiresAt: String = ""
)

data class PaymentReceiptDoc(
    val receiptNumber: String = "",
    val paymentId: String = "",
    val teacherName: String = "",
    val groupName: String = "",
    val amount: Double = 0.0,
    val fees: Double = 0.0,
    val totalAmount: Double = 0.0,
    val currency: String = "EGP",
    val paymentMethod: String = "",
    val gateway: String = "",
    val paidAtMs: Long = 0L,
    val status: String = "paid"
)

data class PortalCardDoc(
    val teacherId: String = "",
    val studentId: String = "",
    val studentCode: String = "",
    val studentName: String = "",
    val teacherName: String = "",
    val subject: String = "",
    val groupNames: List<String> = emptyList(),
    val gradeLevel: String = "",
    val cardId: String = "",
    val monthlyFee: Double = 0.0,
    val currency: String = "EGP",
    val active: Boolean = true,
    val role: String = "STUDENT",
    val readOnly: Boolean = false,
    val attendance: List<StudentAttendanceItem> = emptyList(),
    val subs: List<StudentChargeItem> = emptyList(),
    val exams: List<StudentExamGradeItem> = emptyList(),
    val messages: List<TeacherMessageItem> = emptyList()
)

data class MarketplaceSettings(
    val platformFeePerStudent: Double = 0.0,
    val platformFeePercent: Double = 0.0,
    val feeType: String = "FIXED",
    val feeMode: String = "ADD_TO_PRICE",
    val currency: String = "EGP",
    val gatewayEnabled: Boolean = false,
    val gatewayProvider: String = "EasyKash",
    val offlineCommissionLimit: Double = 300.0
)

fun Timestamp?.toEpochMs(): Long = this?.toDate()?.time ?: 0L
