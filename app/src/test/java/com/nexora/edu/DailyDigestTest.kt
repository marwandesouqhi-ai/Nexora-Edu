package com.nexora.edu

import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.Student
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.util.DailyDigest
import com.nexora.edu.util.DigestDay
import com.nexora.edu.util.WhatsAppShareHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class DailyDigestTest {
    private val g1 = "g" + "a".repeat(20)
    private val g2 = "g" + "b".repeat(20)
    private val date = "2026-12-28"
    private val ahmed = Student(id = "s1", teacherId = "t1", fullName = "أحمد", joinCode = "STU-1", groupName = "أ", groupIds = listOf(g1, g2), groupNames = listOf("أ", "ب"))
    private fun mark(group: String, name: String, status: String) =
        AttendanceRecord(id = "s1_${date}_$group", studentId = "s1", groupId = group, groupName = name, dateKey = date, status = status)
    private val day = DigestDay(
        dateKey = date,
        attendance = listOf(mark(g1, "أ", "PRESENT"), mark(g2, "ب", "ABSENT")),
        exams = listOf(ExamResult(studentId = "s1", examTitle = "الوحدة الأولى", score = 17.5, maxScore = 20.0)),
        charges = listOf(Subscription(studentId = "s1", status = "PAID")),
        sentStudentIds = setOf("s1"),
        centerName = null
    )

    @Test
    fun `the message is the one the teacher site sends`() {
        val row = DailyDigest.rows(listOf(ahmed), null, day, "محمد علي").single()
        assertEquals(
            """
            السلام عليكم ولي أمر الطالب أحمد
            ملخص يوم 28 ديسمبر 2026 — أ. محمد علي
            • الحضور: غائب ❌
            • الوحدة الأولى: 17.5/20
            • اشتراك ديسمبر 2026: مسدّد ✅
            التفاصيل الكاملة: https://nexoraedu.app/portal?c=STU-1
            """.trimIndent(),
            row.message
        )
        assertEquals(true, row.sent)
    }

    @Test
    fun `with a group chosen the parent hears about that group only`() {
        assertEquals(AttendanceStatus.PRESENT, DailyDigest.rows(listOf(ahmed), "أ", day, "م").single().attendance)
        assertEquals(0, DailyDigest.rows(listOf(ahmed), "ج", day, "م").size)
        assertEquals(0, DailyDigest.rows(listOf(ahmed.copy(status = "INACTIVE")), null, day, "م").size)
    }

    @Test
    fun `what this account cannot read is left out and never guessed`() {
        val message = DailyDigest.rows(listOf(ahmed), null, day.copy(exams = null, charges = null), "م").single().message
        assertFalse(message.contains("الامتحانات") || message.contains("اشتراك"))
    }

    @Test
    fun `one unpaid charge means the month is not settled`() {
        val charges = day.charges!! + Subscription(studentId = "s1", status = "UNPAID")
        assertEquals(SubscriptionStatus.UNPAID, DailyDigest.rows(listOf(ahmed), null, day.copy(charges = charges), "م").single().fee)
        assertEquals(null, DailyDigest.rows(listOf(ahmed), null, day.copy(charges = emptyList()), "م").single().fee)
    }

    @Test
    fun `names keep their own title and the centre comes first`() {
        assertEquals(listOf("أ. محمد", "أ/ محمد", "مستر علي", "Dr Ali"), listOf("محمد", "أ/ محمد", "مستر علي", "Dr Ali").map(DailyDigest::withTitle))
        val message = DailyDigest.rows(listOf(ahmed), null, day.copy(centerName = "سنتر النور"), "محمد").single().message
        assertEquals("ملخص يوم 28 ديسمبر 2026 — سنتر النور", message.lines()[1])
    }

    @Test
    fun `phone numbers reach WhatsApp in every way they are written`() {
        assertEquals(
            listOf("201012345678", "201012345678", "201012345678", "201012345678", null),
            listOf("010 1234 5678", "٠١٠١٢٣٤٥٦٧٨", "+20 1012345678", "1012345678", "•••••• (مشفر)").map(WhatsAppShareHelper::whatsAppNumber)
        )
    }
}
