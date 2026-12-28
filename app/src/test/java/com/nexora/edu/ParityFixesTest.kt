package com.nexora.edu

import com.nexora.edu.data.AgendaMaterial
import com.nexora.edu.data.EssayGrading
import com.nexora.edu.data.GuardianPortalMapper
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentAgenda
import com.nexora.edu.data.StudentAttendanceItem
import com.nexora.edu.data.StudentChargeItem
import com.nexora.edu.data.StudentDashboardDoc
import com.nexora.edu.data.StudentGroups
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import com.nexora.edu.data.TeacherMessageItem
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ParityFixesTest {
    private val today = "2026-12-28"

    /** The check payCharge makes in functions/enrollment.js. */
    private val serverDate = Regex("^20\\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$")

    @Test
    fun paymentDateIsSentTheWayTheServerTakesIt() {
        listOf("28/12/2026", "2026-12-28", "٢٨/١٢/٢٠٢٦", " 28-12-2026 ").forEach {
            val key = PaymentRules.toPaidDateKey(it, today)
            assertEquals(it, "2026-12-28", key)
            assertTrue(serverDate.matches(key!!))
        }
        assertEquals("2026-12-05", PaymentRules.toPaidDateKey("5/12/2026", today))
        assertEquals("28/12/2026", PaymentRules.toShortDate("2026-12-28"))
    }

    @Test
    fun wrongOrFuturePaymentDateIsRefused() {
        listOf("", "أمس", "29/12/2026", "31/02/2026", "12/28/2026", "28/12/26", "2026-12-28x").forEach {
            assertNull(it, PaymentRules.toPaidDateKey(it, today))
        }
    }

    @Test
    fun amountDueFollowsTheChargeNotTheFee() {
        assertEquals(PaymentRules.Due(300.0, 0.0), PaymentRules.dueFor(300.0, null))
        val discounted = Subscription(amount = 250.0, originalAmount = 300.0, discount = 50.0)
        assertEquals(PaymentRules.Due(250.0, 0.0), PaymentRules.dueFor(300.0, discounted))
        // part-paid before the rule: same numbers as settlePartPaid
        val old = Subscription(amount = 300.0, discount = 50.0, paidAmount = 100.0, status = SubscriptionStatus.PARTIAL.name)
        assertEquals(PaymentRules.Due(150.0, 100.0), PaymentRules.dueFor(300.0, old))
    }

    @Test
    fun newFeeChangesOnlyAnUnpaidMonth() {
        val unpaid = PaymentRules.withNewFee(Subscription(amount = 250.0, originalAmount = 300.0, discount = 50.0), 400.0)
        assertEquals(350.0, unpaid.amount, 0.0)
        val paid = Subscription(amount = 300.0, paidAmount = 300.0, status = SubscriptionStatus.PAID.name)
        assertEquals(paid, PaymentRules.withNewFee(paid, 400.0))
    }

    @Test
    fun essayAnswersAreReadAndTheMarkIsChecked() {
        val questions = listOf(
            mapOf("id" to "q1", "type" to "mcq", "prompt" to "x"),
            mapOf("id" to "q2", "type" to "essay", "prompt" to "اشرح", "points" to 5L, "correctAnswer" to " نموذج ")
        )
        val essays = EssayGrading.essaysOf(questions, mapOf("q1" to "a", "q2" to " إجابتي "))
        assertEquals(1, essays.size)
        assertEquals("إجابتي", essays[0].answer)
        assertEquals("نموذج", essays[0].modelAnswer)
        assertEquals(5.0, essays[0].points, 0.0)
        assertTrue(EssayGrading.essaysOf(null, null).isEmpty())

        assertEquals(0.0, EssayGrading.parseScore("0", 5.0)!!, 0.0)
        assertEquals(3.5, EssayGrading.parseScore("٣٫٥", 5.0)!!, 0.0)
        listOf("", "6", "-1", "abc", "NaN").forEach { assertNull(it, EssayGrading.parseScore(it, 5.0)) }
    }

    private fun child(id: String, name: String) = StudentDashboardDoc(
        studentId = id, teacherId = "t1", studentName = name, teacherName = "أحمد", groupNames = listOf("السبت"),
        charges = listOf(
            StudentChargeItem(id = "2026-12", monthKey = "2026-12", groupName = "السبت", amount = 300.0, status = "PAID"),
            StudentChargeItem(id = "2026-11", monthKey = "2026-11", groupName = "السبت", amount = 300.0)
        ),
        attendance = listOf(StudentAttendanceItem(id = "2026-12-27", dateKey = "2026-12-27", groupName = "السبت", status = "LATE"))
    )

    @Test
    fun parentSeesChildrenFromTheirDashboards() {
        val one = GuardianPortalMapper.fromDashboards(listOf(child("s1", "منى")))
        assertEquals("منى", one.children.single().fullName)
        assertEquals("السبت", one.attendance.single().groupName)
        assertEquals(listOf(300.0, 0.0), one.subscriptions.map { it.paidAmount })

        val two = GuardianPortalMapper.fromDashboards(listOf(child("s1", "منى"), child("s2", "علي")))
        assertEquals(4, two.subscriptions.map { it.id }.distinct().size)
        assertEquals(setOf("منى • السبت", "علي • السبت"), two.attendance.map { it.groupName }.toSet())
    }

    @Test
    fun sharedLessonsAndMessagesAreShownOnce() {
        val agenda = StudentAgenda(
            materials = listOf(AgendaMaterial(id = "m1", title = "واجب", type = "HOMEWORK")),
            messages = listOf(TeacherMessageItem(id = "a1", title = "تنبيه", atMs = 1_700_000_000_000L))
        )
        val merged = GuardianPortalMapper.fromAgendas(listOf(Student(id = "s1") to agenda, Student(id = "s2") to agenda))
        assertEquals(1, merged.materials.size)
        assertEquals(1, merged.announcements.size)
    }

    @Test
    fun allGroupsOfAStudentAreListed() {
        val many = Student(teacherId = "t1", groupName = "أ", groupNames = listOf("أ", "ب"), groupIds = listOf("g1", "g2"))
        assertEquals(listOf("g1", "g2"), StudentGroups.of(many).map { it.id })
        val old = Student(teacherId = "t1", groupName = "أ")
        assertEquals(ParityUtils.groupIdFor("t1", "أ"), StudentGroups.of(old).single().id)
        assertTrue(StudentGroups.of(Student(groupName = StudentGroups.NO_GROUP)).isEmpty())

        val moved = StudentGroups.applied(many, mapOf("groupName" to "ب", "groupNames" to listOf("ب"), "groupIds" to listOf("g2")))
        assertEquals("ب", moved.groupName)
        assertEquals(listOf("ب"), moved.groupNames)
    }
}
