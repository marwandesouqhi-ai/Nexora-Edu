package com.nexora.edu.data

data class ExamEssayAnswer(
    val id: String = "",
    val prompt: String = "",
    val points: Double = 0.0,
    val answer: String = "",
    val modelAnswer: String = "",
    val imageUrl: String? = null
)

/** Essay answers of one attempt, read as web-teacher/src/lib/addonsApi.ts does. */
object EssayGrading {

    fun essaysOf(questions: Any?, answers: Any?): List<ExamEssayAnswer> {
        val given = answers as? Map<*, *> ?: emptyMap<Any, Any>()
        return (questions as? List<*>).orEmpty().mapNotNull { item ->
            val q = item as? Map<*, *> ?: return@mapNotNull null
            if (q["type"] != "essay") return@mapNotNull null
            val id = q["id"]?.toString().orEmpty()
            ExamEssayAnswer(
                id = id,
                prompt = q["prompt"]?.toString().orEmpty(),
                points = (q["points"] as? Number)?.toDouble() ?: 0.0,
                answer = given[id]?.toString()?.trim().orEmpty(),
                modelAnswer = q["correctAnswer"]?.toString()?.trim().orEmpty(),
                imageUrl = (q["imageUrl"] as? String)?.takeIf { it.isNotBlank() }
            )
        }
    }

    /** The mark the teacher typed, or null when it is empty, not a number, or outside 0..[max]. */
    fun parseScore(text: String, max: Double): Double? {
        val clean = text.trim().map { c ->
            when (c) {
                ',', '٫' -> '.'
                else -> c.digitToIntOrNull()?.digitToChar() ?: c
            }
        }.joinToString("")
        return clean.toDoubleOrNull()?.takeIf { it.isFinite() && it in 0.0..max }
    }
}
