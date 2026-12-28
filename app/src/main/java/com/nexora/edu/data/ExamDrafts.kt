package com.nexora.edu.data

/** A page (or the PDF) of a paper exam, as it is stored in the exam and sent to the student. */
data class SheetFile(val url: String, val path: String = "", val name: String = "", val mime: String = "") {
    val isPdf: Boolean get() = mime == "application/pdf"

    companion object {
        fun of(raw: Any?): SheetFile? {
            val m = raw as? Map<*, *> ?: return null
            val url = m["url"]?.toString()?.takeIf { it.startsWith("https://") } ?: return null
            return SheetFile(url, m["path"]?.toString().orEmpty(), m["name"]?.toString().orEmpty(), m["mime"]?.toString().orEmpty())
        }
    }
}

/** A page the teacher has picked and not sent yet. */
class SheetPage(val name: String, val bytes: ByteArray, val mime: String) {
    val extension: String get() = if (mime == "application/pdf") "pdf" else "webp"
}

data class ExamInfo(val title: String, val group: String?, val durationMinutes: Int?)

data class ImportInfo(val subject: String, val topic: String, val group: String?, val difficulty: String)

object ExamNumbers {
    const val MAX_MINUTES = 600

    fun latinDigits(text: String): String = text.map {
        when (it) {
            in '٠'..'٩' -> '0' + (it - '٠')
            in '۰'..'۹' -> '0' + (it - '۰')
            '٫' -> '.'
            else -> it
        }
    }.joinToString("").trim()

    /** Above zero, at most 1000. */
    fun points(text: String): Double? =
        latinDigits(text).toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 && it <= 1000 }

    /** Why the duration cannot be used, or null. Empty is allowed: the server then uses its own default. */
    fun durationProblem(text: String): String? =
        if (text.isBlank() || minutes(text) != null) null else "المدة لازم تكون من 1 إلى $MAX_MINUTES دقيقة"

    fun minutes(text: String): Int? = latinDigits(text).toIntOrNull()?.takeIf { it in 1..MAX_MINUTES }
}

/** The bubble sheet of a paper exam, stored as the website stores it (BubbleSheetExamModal.tsx). */
object SheetExam {
    val LETTERS = listOf("أ", "ب", "ج", "د", "هـ", "و")
    val TRUE_FALSE = listOf("صح", "خطأ")
    const val MAX_PAGES = 20
    const val MAX_ITEMS = 200
    const val MAX_PDF_BYTES = 15 * 1024 * 1024

    data class Row(val type: String = "mcq", val correct: String = "", val points: String = "1")

    fun count(text: String): Int? = ExamNumbers.latinDigits(text).toIntOrNull()?.takeIf { it in 1..MAX_ITEMS }

    /** [count] rows, keeping what was already filled in. */
    fun resize(rows: List<Row>, count: Int, points: String): List<Row> =
        List(count) { rows.getOrNull(it) ?: Row(points = points) }

    fun choices(row: Row, optionCount: Int): List<String> =
        if (row.type == "tf") TRUE_FALSE else LETTERS.take(optionCount)

    /** Fewer choices: an answer that is no longer among them must be chosen again. */
    fun fitOptions(rows: List<Row>, optionCount: Int): List<Row> =
        rows.map { if (it.correct.isEmpty() || it.correct in choices(it, optionCount)) it else it.copy(correct = "") }

    fun total(rows: List<Row>): Double = rows.sumOf { ExamNumbers.points(it.points) ?: 0.0 }

    /** Why the answer key cannot be saved, or null. */
    fun problem(rows: List<Row>): String? {
        val missing = rows.count { it.correct.isEmpty() }
        val badPoints = rows.indexOfFirst { ExamNumbers.points(it.points) == null }
        return when {
            rows.isEmpty() || rows.size > MAX_ITEMS -> "عدد الأسئلة من 1 إلى $MAX_ITEMS"
            missing > 0 -> "حدد الإجابة الصحيحة لكل الأسئلة (ناقص $missing)"
            badPoints >= 0 -> "درجة السؤال ${badPoints + 1} غير صحيحة"
            else -> null
        }
    }

    fun filePath(teacherId: String, examId: String, index: Int, random: String, extension: String): String =
        "exam_files/$teacherId/$examId/p${(index + 1).toString().padStart(2, '0')}_$random.$extension"

    fun toDoc(teacherId: String, info: ExamInfo, subject: String, files: List<SheetFile>, rows: List<Row>, optionCount: Int): Map<String, Any?> =
        mapOf(
            "teacherId" to teacherId,
            "title" to info.title.trim().take(120),
            "subject" to subject.trim().take(80),
            "group" to info.group?.takeIf { it.isNotBlank() },
            "questionIds" to emptyList<String>(),
            "totalPoints" to total(rows),
            "durationMinutes" to info.durationMinutes,
            "mode" to "sheet",
            "sheetFiles" to files.map { mapOf("url" to it.url, "path" to it.path, "name" to it.name, "mime" to it.mime) },
            "sheetItems" to rows.mapIndexed { i, r ->
                mapOf(
                    "id" to "s${i + 1}",
                    "number" to i + 1,
                    "type" to r.type,
                    "options" to if (r.type == "tf") emptyList() else choices(r, optionCount),
                    "correctAnswer" to r.correct,
                    "points" to (ExamNumbers.points(r.points) ?: 1.0)
                )
            },
            // the numbering must match the printed pages
            "shuffleQuestions" to false,
            "shuffleOptions" to false
        )
}

/** A question read from Excel or Google Forms and not saved yet. */
data class ImportedQuestion(
    val rowNumber: Int,
    val type: String?, // mcq | tf | short_answer | essay, null when the file names an unknown type
    val prompt: String,
    val options: List<String> = emptyList(),
    val correctAnswer: String = "",
    val acceptedAnswers: List<String> = emptyList(),
    val points: Double = 1.0,
    val explanation: String = "",
    val errors: List<String> = emptyList(),
    val warnings: List<String> = emptyList()
) {
    fun toDoc(teacherId: String, info: ImportInfo): Map<String, Any?> = mapOf(
        "teacherId" to teacherId,
        "subject" to info.subject.trim().take(80),
        "topic" to info.topic.trim().take(80),
        "group" to info.group?.takeIf { it.isNotBlank() },
        "type" to type,
        "difficulty" to info.difficulty,
        "prompt" to prompt.trim(),
        "options" to options.takeIf { type == "mcq" },
        "correctAnswer" to correctAnswer.trim(),
        "acceptedAnswers" to acceptedAnswers.takeIf { type == "short_answer" && it.isNotEmpty() },
        "explanation" to explanation.trim().ifEmpty { null },
        "points" to points
    )

    companion object {
        val TYPE_LABELS = mapOf("mcq" to "اختيار من متعدد", "tf" to "صح / خطأ", "short_answer" to "أكمل", "essay" to "مقالي")
    }
}

/** What the server read from a Google form (functions/googleForms.js). */
class GoogleFormDraft(val title: String, val questions: List<ImportedQuestion>, val skipped: Int, val notices: List<String>) {
    companion object {
        fun of(res: Map<String, Any?>): GoogleFormDraft = GoogleFormDraft(
            title = res["title"]?.toString().orEmpty(),
            questions = (res["questions"] as? List<*>).orEmpty().mapIndexedNotNull { i, raw ->
                val m = raw as? Map<*, *> ?: return@mapIndexedNotNull null
                ImportedQuestion(
                    rowNumber = i + 1,
                    type = m["type"]?.toString(),
                    prompt = m["prompt"]?.toString().orEmpty(),
                    options = strings(m["options"]),
                    correctAnswer = m["correctAnswer"]?.toString().orEmpty(),
                    acceptedAnswers = strings(m["acceptedAnswers"]).map { it.trim().take(200) }.filter { it.isNotEmpty() }.distinct().take(20),
                    points = (m["points"] as? Number)?.toDouble() ?: 1.0,
                    explanation = m["explanation"]?.toString().orEmpty(),
                    warnings = strings(m["warnings"])
                )
            },
            skipped = (res["skipped"] as? Number)?.toInt() ?: 0,
            notices = strings(res["notices"])
        )

        private fun strings(raw: Any?): List<String> = (raw as? List<*>).orEmpty().mapNotNull { it?.toString() }

        /** What the teacher still has to settle in a question from a form, or null. */
        fun problem(q: ImportedQuestion): String? = when (q.type) {
            "mcq" -> if (q.correctAnswer.isNotEmpty() && q.correctAnswer in q.options) null else "اختر الإجابة الصحيحة"
            "tf" -> if (q.correctAnswer in SheetExam.TRUE_FALSE) null else "اختر صح أو خطأ"
            "short_answer" -> when {
                q.correctAnswer.isBlank() -> "اكتب الإجابة الصحيحة أو احذف السؤال"
                q.correctAnswer.trim().length > 200 -> "الإجابة أطول من 200 حرف"
                else -> null
            }
            "essay" -> null
            else -> "نوع السؤال غير معروف"
        }
    }
}
