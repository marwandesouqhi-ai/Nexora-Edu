package com.nexora.edu.data

import com.nexora.edu.util.ParsedStudentQr

/**
 * The student list for an assistant whose only job is attendance. The rules keep student records closed to them, so the
 * server sends names, groups and card numbers only (functions/attendanceRoster.js): no phones, fees, notes or codes.
 */
object AttendanceRoster {
    /** The whole list, or with a [card] only the students it can belong to. */
    suspend fun fetch(card: ParsedStudentQr? = null): List<Student> =
        parse(CloudFunctionsClient.call("attendanceRoster", if (card == null) emptyMap() else mapOf("card" to query(card))))

    fun query(card: ParsedStudentQr): Map<String, String> = buildMap {
        val cardId = card.cardId ?: card.studentId?.let { ParityUtils.cardIdFor(it) }
        cardId?.let { put("cardId", it) }
        card.studentId?.let { put("studentId", it) }
        // the server looks at the account first and stops there, so it is sent only when nothing else names the student
        if (cardId == null) card.studentUid?.let { put("studentUid", it) }
    }

    fun parse(response: Map<String, Any?>): List<Student> = (response["students"] as? List<*>).orEmpty().mapNotNull { item ->
        val s = item as? Map<*, *> ?: return@mapNotNull null
        fun text(name: String) = s[name] as? String
        fun list(name: String) = (s[name] as? List<*>).orEmpty().mapNotNull { it as? String }
        Student(
            id = text("id") ?: return@mapNotNull null,
            teacherId = text("teacherId").orEmpty(),
            fullName = text("fullName").orEmpty(),
            gradeLevel = text("gradeLevel").orEmpty(),
            groupName = text("groupName").orEmpty(),
            groupIds = list("groupIds"),
            groupNames = list("groupNames"),
            status = text("status") ?: StudentStatus.ACTIVE.name,
            cardId = text("cardId"),
            cardIds = list("cardIds"),
            studentUid = text("studentUid"),
            guardianUid = text("guardianUid")
        )
    }
}
