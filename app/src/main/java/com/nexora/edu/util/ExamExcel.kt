package com.nexora.edu.util

import com.nexora.edu.data.ExamNumbers
import com.nexora.edu.data.ImportedQuestion

/** The question file: the same columns, rules and messages as the website (web-teacher/src/lib/examExcel.ts). */
object ExamExcel {
    const val MAX_ROWS = 500
    const val MAX_BYTES = 5L * 1024 * 1024
    const val TOO_BIG = "الملف كبير جداً (الحد الأقصى 5 ميجابايت)."
    private const val SHEET = "الأسئلة"
    private const val EXAMPLE_MARK = "مثال"

    private const val NUMBER = "رقم السؤال"
    private const val TYPE = "نوع السؤال"
    private const val PROMPT = "نص السؤال"
    private val OPTIONS = listOf("اختيار أ", "اختيار ب", "اختيار ج", "اختيار د")
    private const val CORRECT = "الإجابة الصحيحة"
    private const val ALTERNATIVES = "إجابات بديلة مقبولة (لأكمل)"
    private const val POINTS = "الدرجة"
    private const val EXPLANATION = "شرح الإجابة (اختياري)"
    private val HEADERS = listOf(NUMBER, TYPE, PROMPT) + OPTIONS + listOf(CORRECT, ALTERNATIVES, POINTS, EXPLANATION)

    private val TYPE_NAMES = listOf("اختيار من متعدد", "صح أو غلط", "أكمل", "مقالي")
    private val TYPE_BY_NAME = mapOf(
        "اختيار من متعدد" to "mcq", "صح أو غلط" to "tf", "صح / خطأ" to "tf", "أكمل" to "short_answer", "مقالي" to "essay",
        "mcq" to "mcq", "tf" to "tf", "short_answer" to "short_answer", "essay" to "essay"
    ).mapKeys { fold(it.key) }
    private val LETTER_INDEX = mapOf("ا" to 0, "ب" to 1, "ج" to 2, "د" to 3, "a" to 0, "b" to 1, "c" to 2, "d" to 3)
    private val TRUE_WORDS = listOf("صح", "صواب", "صحيح", "true", "نعم", "t").map(::fold)
    private val FALSE_WORDS = listOf("غلط", "خطا", "خاطئ", "خاطىء", "false", "لا", "f").map(::fold)

    class Parsed(val rows: List<ImportedQuestion>, val skippedExamples: Int)

    /** Light Arabic folding for matching typed labels. */
    private fun fold(s: String): String = s
        .replace(Regex("[\\u064B-\\u065F\\u0670\\u0640]"), "")
        .replace(Regex("[أإآٱ]"), "ا")
        .replace('ة', 'ه')
        .replace('ى', 'ي')
        .replace(Regex("\\s+"), " ")
        .trim()
        .lowercase()

    fun parse(fileName: String, bytes: ByteArray): Parsed {
        if (!fileName.endsWith(".xlsx", ignoreCase = true)) throw XlsxException("اختر ملف Excel بصيغة .xlsx (لا يُقبل CSV أو صيغ أخرى).")
        if (bytes.size > MAX_BYTES) throw XlsxException(TOO_BIG)
        val sheet = XlsxReader.read(bytes, SHEET)

        // columns are found by their title, so moving them around does not break the import
        val columns = HashMap<String, Int>()
        sheet[1].orEmpty().toSortedMap().forEach { (c, text) ->
            HEADERS.firstOrNull { fold(it) == fold(text) }?.let { columns.putIfAbsent(it, c) }
        }
        val missing = listOf(TYPE, PROMPT, CORRECT).filter { it !in columns }
        if (missing.isNotEmpty()) {
            throw XlsxException("هذا ليس قالب الأسئلة: الأعمدة الناقصة: ${missing.joinToString("، ")}. نزّل القالب واستخدمه كما هو.")
        }

        val rows = mutableListOf<ImportedQuestion>()
        var examples = 0
        sheet.forEach { (r, cells) ->
            if (r == 1) return@forEach
            fun get(header: String) = columns[header]?.let(cells::get).orEmpty()
            val content = HEADERS.filter { it != NUMBER && it != POINTS }
            if (content.all { get(it).isEmpty() }) return@forEach
            if (fold(get(NUMBER)).startsWith(fold(EXAMPLE_MARK))) {
                examples++
                return@forEach
            }
            if (rows.size >= MAX_ROWS) throw XlsxException("الحد الأقصى $MAX_ROWS سؤال في الملف.")
            rows += question(r, get(TYPE), get(PROMPT), OPTIONS.map(::get), get(CORRECT), get(ALTERNATIVES), get(POINTS), get(EXPLANATION))
        }
        if (rows.isEmpty()) {
            throw XlsxException(if (examples > 0) "الملف فيه أمثلة القالب بس. اكتب أسئلتك تحتها واحفظ الملف." else "لا توجد أسئلة في الملف.")
        }
        return Parsed(rows, examples)
    }

    /** One question as typed, with everything that is wrong with it. */
    fun question(
        rowNumber: Int,
        typeText: String,
        prompt: String,
        optionCells: List<String>,
        correct: String,
        alternatives: String = "",
        pointsText: String = "",
        explanation: String = ""
    ): ImportedQuestion {
        val errors = mutableListOf<String>()
        val type = TYPE_BY_NAME[fold(typeText)]
        if (typeText.isBlank()) errors += "نوع السؤال فارغ" else if (type == null) errors += "نوع السؤال غير معروف: \"$typeText\""
        if (prompt.isBlank()) errors += "نص السؤال فارغ" else if (prompt.length > 2000) errors += "نص السؤال أطول من 2000 حرف"

        val points = if (pointsText.isBlank()) 1.0 else ExamNumbers.points(pointsText)
        if (points == null) errors += "الدرجة غير صحيحة: \"$pointsText\""

        var options = emptyList<String>()
        var answer = correct.trim()
        var accepted = emptyList<String>()
        when (type) {
            "mcq" -> {
                val cells = optionCells.map { it.trim() }
                options = cells.filter { it.isNotEmpty() }
                if (options.size < 2) errors += "اختيار من متعدد يحتاج اختيارين على الأقل"
                if (options.map(::fold).toSet().size != options.size) errors += "يوجد اختياران متشابهان"
                val letter = LETTER_INDEX[fold(answer)]
                val typed = answer
                answer = when {
                    typed.isEmpty() -> "".also { errors += "الإجابة الصحيحة فارغة" }
                    letter != null -> cells.getOrElse(letter) { "" }
                        .also { if (it.isEmpty()) errors += "الإجابة \"$typed\" تشير إلى اختيار فارغ" }
                    else -> options.firstOrNull { fold(it) == fold(typed) }.orEmpty()
                        .also { if (it.isEmpty()) errors += "الإجابة الصحيحة لا تطابق أي اختيار (اكتب أ/ب/ج/د)" }
                }
            }
            "tf" -> {
                val word = fold(answer)
                val typed = answer
                answer = if (word in TRUE_WORDS) "صح" else if (word in FALSE_WORDS) "خطأ" else ""
                if (answer.isEmpty()) errors += if (typed.isEmpty()) "الإجابة الصحيحة فارغة" else "الإجابة \"$typed\" ليست صح أو غلط"
            }
            "short_answer" -> {
                if (answer.isEmpty()) errors += "الإجابة الصحيحة فارغة"
                if (answer.length > 200) errors += "الإجابة أطول من 200 حرف"
                accepted = alternatives.split(',', '|', '،').map { it.trim() }.filter { it.isNotEmpty() }.distinct()
                if (accepted.any { it.length > 200 }) errors += "إحدى الإجابات البديلة أطول من 200 حرف"
                if (accepted.size > 20) errors += "الحد الأقصى 20 إجابة بديلة"
            }
            "essay" -> if (answer.length > 2000) errors += "الإجابة النموذجية أطول من 2000 حرف"
        }
        if (explanation.length > 2000) errors += "الشرح أطول من 2000 حرف"
        return ImportedQuestion(rowNumber, type, prompt.trim(), options, answer, accepted, points ?: 1.0, explanation.trim(), errors)
    }

    internal fun templateSheets(): List<SimpleXlsx.Sheet> = listOf(
        SimpleXlsx.Sheet(
            SHEET,
            listOf(
                HEADERS,
                listOf("$EXAMPLE_MARK 1", "اختيار من متعدد", "ما عاصمة مصر؟", "القاهرة", "الإسكندرية", "أسوان", "الأقصر", "أ", "", "1", "القاهرة هي العاصمة"),
                listOf("$EXAMPLE_MARK 2", "صح أو غلط", "الشمس تدور حول الأرض", "", "", "", "", "غلط", "", "1", "الأرض هي التي تدور حول الشمس"),
                listOf("$EXAMPLE_MARK 3", "أكمل", "عاصمة فرنسا هي ......", "", "", "", "", "باريس", "Paris|باريس", "2", "")
            ),
            widths = listOf(12, 18, 46, 20, 20, 20, 20, 22, 30, 10, 36),
            choices = 1 to TYPE_NAMES
        ),
        SimpleXlsx.Sheet(
            "التعليمات",
            listOf(
                "تعليمات ملء ملف الأسئلة",
                "الصفوف التي يبدأ رقمها بكلمة \"$EXAMPLE_MARK\" أمثلة فقط ويتجاهلها النظام، احذفها أو اتركها.",
                "اختيار من متعدد: اكتب نص السؤال والاختيارات في الأعمدة أ/ب/ج/د (اختيارين على الأقل)، وفي \"الإجابة الصحيحة\" اكتب الحرف أ أو ب أو ج أو د (أو نص الاختيار نفسه).",
                "صح أو غلط: في \"الإجابة الصحيحة\" اكتب صح أو غلط (يُقبل أيضاً صواب / خطأ).",
                "أكمل: اكتب الإجابة الصحيحة في \"الإجابة الصحيحة\"، وأي صيغ أخرى مقبولة في \"إجابات بديلة مقبولة\" مفصولة بـ , أو | أو ، مثل: مصر|جمهورية مصر العربية",
                "التصحيح في \"أكمل\" يتجاهل التشكيل والهمزات (أ إ آ = ا) والتاء المربوطة (ة = ه) والألف المقصورة (ى = ي) وحالة الحروف الإنجليزية.",
                "مقالي: \"الإجابة الصحيحة\" اختيارية وتُستخدم كإجابة نموذجية للمدرس، ويصحح المدرس هذا النوع يدوياً.",
                "الدرجة: رقم أكبر من صفر. إن تُركت فارغة تُعتبر 1.",
                "الحد الأقصى $MAX_ROWS سؤال في الملف الواحد، وملف بصيغة .xlsx فقط."
            ).map { listOf(it) },
            widths = listOf(110)
        )
    )
}
