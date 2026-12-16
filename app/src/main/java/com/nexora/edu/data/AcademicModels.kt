package com.nexora.edu.data

import androidx.annotation.Keep
import com.google.firebase.Timestamp
import com.google.firebase.firestore.DocumentId
import com.google.firebase.firestore.IgnoreExtraProperties
import com.google.firebase.firestore.ServerTimestamp
import kotlin.math.roundToInt

enum class DayOfWeekKey(val arabicLabel: String, val sortOrder: Int) {
    SAT("السبت", 0),
    SUN("الأحد", 1),
    MON("الإثنين", 2),
    TUE("الثلاثاء", 3),
    WED("الأربعاء", 4),
    THU("الخميس", 5),
    FRI("الجمعة", 6);

    companion object {
        fun fromRaw(raw: String?): DayOfWeekKey =
            entries.firstOrNull { it.name == raw } ?: SAT
    }
}

enum class MaterialType(val arabicLabel: String) {
    NOTES_PDF("مذكرة PDF"),
    HOMEWORK("واجب منزلي"),
    VIDEO("شرح فيديو"),
    SUMMARY("ملخص مراجعة"),
    EXAM_MODEL("نموذج امتحان");

    companion object {
        fun fromRaw(raw: String?): MaterialType =
            entries.firstOrNull { it.name == raw } ?: NOTES_PDF
    }
}

@Keep
@IgnoreExtraProperties
data class ExamResult(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupName: String = "",
    val studentUid: String? = null,
    val guardianUid: String? = null,
    val examTitle: String = "",
    val score: Double = 0.0,
    val maxScore: Double = 20.0,
    val examDateLabel: String = "",
    val notes: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val percentage: Int
        get() = if (maxScore > 0.0) ((score / maxScore) * 100.0).roundToInt().coerceIn(0, 100) else 0

    val gradeLabelArabic: String
        get() = when {
            percentage >= 90 -> "امتياز"
            percentage >= 80 -> "جيد جداً"
            percentage >= 65 -> "جيد"
            percentage >= 50 -> "مقبول"
            else -> "يحتاج متابعة"
        }

    fun formattedScore(): String {
        val s = if (score % 1.0 == 0.0) score.toLong().toString() else score.toString()
        val m = if (maxScore % 1.0 == 0.0) maxScore.toLong().toString() else maxScore.toString()
        return "$s / $m"
    }
}

@Keep
@IgnoreExtraProperties
data class ClassSchedule(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val groupName: String = "",
    val dayOfWeek: String = DayOfWeekKey.SAT.name,
    val startTime: String = "",
    val endTime: String? = null,
    val location: String? = null,
    val notes: String? = null,
    val recipientUids: List<String> = emptyList(),
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val dayEnum: DayOfWeekKey
        get() = DayOfWeekKey.fromRaw(dayOfWeek)
}

@Keep
@IgnoreExtraProperties
data class StudyMaterial(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val teacherName: String = "",
    val groupName: String = "",
    val materialType: String = MaterialType.NOTES_PDF.name,
    val title: String = "",
    val description: String? = null,
    val resourceUrl: String? = null,
    val dueDateLabel: String? = null,
    val recipientUids: List<String> = emptyList(),
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val typeEnum: MaterialType
        get() = MaterialType.fromRaw(materialType)

    val safeHttpUrl: String?
        get() = resourceUrl?.trim()?.takeIf {
            it.startsWith("https://", ignoreCase = true) ||
                it.startsWith("http://", ignoreCase = true)
        }
}

enum class HomeworkStatus(val arabicLabel: String) {
    SUBMITTED("تم التسليم"),
    COMPLETED("مكتمل"),
    NEEDS_REVISION("يحتاج مراجعة");

    companion object {
        fun fromRaw(raw: String?): HomeworkStatus =
            entries.firstOrNull { it.name == raw } ?: SUBMITTED
    }
}

@Keep
@IgnoreExtraProperties
data class HomeworkSubmission(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val materialId: String = "",
    val materialTitle: String = "",
    val studentId: String = "",
    val studentName: String = "",
    val groupName: String = "",
    val studentUid: String = "",
    val guardianUid: String? = null,
    val status: String = HomeworkStatus.SUBMITTED.name,
    val submissionNote: String? = null,
    val submissionUrl: String? = null,
    val teacherFeedback: String? = null,
    val score: Double? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val statusEnum: HomeworkStatus
        get() = HomeworkStatus.fromRaw(status)

    val safeHttpUrl: String?
        get() = submissionUrl?.trim()?.takeIf {
            it.startsWith("https://", ignoreCase = true) ||
                it.startsWith("http://", ignoreCase = true)
        }

    fun formattedScore(): String? {
        val sc = score ?: return null
        val str = if (sc % 1.0 == 0.0) sc.toLong().toString() else sc.toString()
        return "$str / 100"
    }
}

enum class ExpenseCategory(val arabicLabel: String) {
    HALL_RENT("إيجار سنتر / قاعة"),
    PRINTING("طباعة وملازم"),
    ASSISTANT_SALARY("رواتب المساعدين"),
    EQUIPMENT("أدوات ومستلزمات"),
    OTHER("مصروفات أخرى");

    companion object {
        fun fromRaw(raw: String?): ExpenseCategory =
            entries.firstOrNull { it.name == raw } ?: OTHER
    }
}

@Keep
@IgnoreExtraProperties
data class TeacherExpense(
    @DocumentId val id: String = "",
    val teacherId: String = "",
    val monthKey: String = "",
    val category: String = ExpenseCategory.OTHER.name,
    val title: String = "",
    val amount: Double = 0.0,
    val currency: String = "ج.م",
    val expenseDateLabel: String = "",
    val notes: String? = null,
    @ServerTimestamp val createdAt: Timestamp? = null,
    @ServerTimestamp val updatedAt: Timestamp? = null
) {
    val categoryEnum: ExpenseCategory
        get() = ExpenseCategory.fromRaw(category)
}

data class StudentPointsSummary(
    val totalPoints: Int,
    val attendancePoints: Int,
    val examPoints: Int,
    val homeworkPoints: Int,
    val presentCount: Int,
    val completedHomeworkCount: Int,
    val examCount: Int,
    val tierLabel: String
)

object StudentPointsCalculator {
    fun compute(
        attendance: List<AttendanceRecord>,
        exams: List<ExamResult>,
        submissions: List<HomeworkSubmission>
    ): StudentPointsSummary {
        val present = attendance.count { it.statusEnum == AttendanceStatus.PRESENT }
        val late = attendance.count { it.statusEnum == AttendanceStatus.LATE }
        val attendancePts = (present * 10) + (late * 5)
        val examPts = exams.sumOf { (it.percentage / 2.0).roundToInt() }
        val completedHw = submissions.count { it.statusEnum == HomeworkStatus.COMPLETED }
        val hwPts = completedHw * 15
        val total = attendancePts + examPts + hwPts

        val tier = when {
            total >= 250 -> "نجم المجموعة"
            total >= 150 -> "متفوق"
            total >= 60 -> "ملتزم"
            else -> "بداية موفقة"
        }

        return StudentPointsSummary(
            totalPoints = total,
            attendancePoints = attendancePts,
            examPoints = examPts,
            homeworkPoints = hwPts,
            presentCount = present,
            completedHomeworkCount = completedHw,
            examCount = exams.size,
            tierLabel = tier
        )
    }
}

