package com.nexora.edu.util

import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceSlots
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentStatus
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import java.net.URLEncoder
import java.util.Locale

/** What is known about one day. [exams] and [charges] are null when this account may not read them: the message leaves them out. */
data class DigestDay(
    val dateKey: String,
    val attendance: List<AttendanceRecord>,
    val exams: List<ExamResult>?,
    val charges: List<Subscription>?,
    val sentStudentIds: Set<String>,
    val centerName: String?
) {
    val monthKey: String get() = dateKey.take(7)
}

data class DigestRow(
    val student: Student,
    val attendance: AttendanceStatus?,
    val exams: List<ExamResult>,
    val fee: SubscriptionStatus?,
    val message: String,
    val sent: Boolean
)

/** The parent's daily WhatsApp summary, in the words of the teacher site (web-teacher/src/lib/whatsappTemplates.ts). */
object DailyDigest {
    private val HAS_TITLE = Regex("^(?:[أا]\\s*[./]|[دم]\\s*[./]|مستر|مس\\s|ميس\\s|الأستاذ|الاستاذ|سنتر|مركز|(?:mr|mrs|ms|dr)\\b)", RegexOption.IGNORE_CASE)

    fun students(all: List<Student>): List<Student> = all.filter { !it.isDeleted && it.statusEnum != StudentStatus.INACTIVE }

    fun rows(students: List<Student>, group: String?, day: DigestDay, teacherName: String): List<DigestRow> {
        val byId = day.attendance.associateBy { it.id }
        val exams = day.exams.orEmpty().groupBy { it.studentId }
        val charges = day.charges.orEmpty().groupBy { it.studentId }
        return students(students).mapNotNull { s ->
            val rows = AttendanceSlots.rows(listOf(s), group).ifEmpty { return@mapNotNull null }
            val marks = rows.mapNotNull { AttendanceSlots.find(byId, it, day.dateKey)?.statusEnum }
            // of two classes in one day the parent is told about the missed one
            val attendance = listOf(AttendanceStatus.ABSENT, AttendanceStatus.LATE, AttendanceStatus.PRESENT, AttendanceStatus.EXCUSED)
                .firstOrNull { it in marks }
            // one unpaid charge is enough to say the month is not settled
            val fee = charges[s.id]?.let { list ->
                if (list.all { it.statusEnum == SubscriptionStatus.PAID }) SubscriptionStatus.PAID else SubscriptionStatus.UNPAID
            }
            val mine = exams[s.id].orEmpty()
            DigestRow(s, attendance, mine, fee, message(s, attendance, mine, fee, day, teacherName), s.id in day.sentStudentIds)
        }
    }

    fun attendanceLabel(status: AttendanceStatus?): String = when (status) {
        AttendanceStatus.PRESENT -> "حاضر ✅"
        AttendanceStatus.LATE -> "حاضر متأخر ⏰"
        AttendanceStatus.ABSENT -> "غائب ❌"
        AttendanceStatus.EXCUSED -> "غياب بعذر"
        null -> "لم يُسجَّل بعد"
    }

    fun score(exam: ExamResult): String = "${number(exam.score)}/${number(exam.maxScore)}"

    fun withTitle(name: String): String = name.trim().let { if (HAS_TITLE.containsMatchIn(it)) it else "أ. $it" }

    private fun number(n: Double) = if (n % 1.0 == 0.0) n.toLong().toString() else String.format(Locale.US, "%.1f", n)

    private fun message(s: Student, attendance: AttendanceStatus?, exams: List<ExamResult>, fee: SubscriptionStatus?, day: DigestDay, teacherName: String) =
        buildList {
            add("السلام عليكم ولي أمر الطالب ${s.fullName}")
            val date = ArabicDateHelper.formatDateArabic(day.dateKey).substringAfter("، ")
            add("ملخص يوم $date — ${day.centerName?.trim()?.ifEmpty { null } ?: withTitle(teacherName)}")
            add("• الحضور: ${attendanceLabel(attendance)}")
            if (day.exams != null) {
                if (exams.isEmpty()) add("• الامتحانات: لا توجد درجات اليوم") else exams.forEach { add("• ${it.examTitle}: ${score(it)}") }
            }
            if (day.charges != null) {
                val label = when (fee) {
                    SubscriptionStatus.PAID -> "مسدّد ✅"
                    null -> "غير مسجَّل"
                    else -> "غير مسدّد"
                }
                add("• اشتراك ${ArabicDateHelper.formatMonthArabic(day.monthKey)}: $label")
            }
            if (s.joinCode.isNotBlank()) add("التفاصيل الكاملة: https://nexoraedu.app/portal?c=${URLEncoder.encode(s.joinCode, "UTF-8")}")
        }.joinToString("\n")
}
