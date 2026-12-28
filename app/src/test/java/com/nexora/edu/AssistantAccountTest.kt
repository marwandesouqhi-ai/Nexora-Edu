package com.nexora.edu

import com.nexora.edu.data.AssistantAccountRules
import com.nexora.edu.data.CreatedAssistant
import com.nexora.edu.data.NewAssistant
import com.nexora.edu.data.StaffPermission
import com.nexora.edu.util.WhatsAppShareHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AssistantAccountTest {
    private val good = NewAssistant("أحمد", "a@example.com", "Abcdefgh12", null, setOf(StaffPermission.SCAN_QR, StaffPermission.EXAMS))

    @Test
    fun `generated passwords pass the rule and differ`() {
        val made = List(300) { AssistantAccountRules.temporaryPassword() }
        made.forEach { assertNull(it, AssistantAccountRules.problem(good.copy(password = it))) }
        assertEquals(300, made.toSet().size)
    }

    @Test
    fun `what cannot be created is refused before anything is written`() {
        assertNull(AssistantAccountRules.problem(good))
        listOf(
            good.copy(name = "  "), good.copy(email = "a@example"), good.copy(email = "a b@example.com"),
            good.copy(password = "Abcdef12"), good.copy(password = "abcdefgh12"), good.copy(password = "ABCDEFGH12"), good.copy(password = "Abcdefghij")
        ).forEach { assertNotNull(it.toString(), AssistantAccountRules.problem(it)) }
    }

    @Test
    fun `details are cleaned to what the rules accept`() {
        val c = good.copy(name = " ${"x".repeat(90)}", email = " A@Example.com ", phone = "  ").cleaned()
        assertEquals(60, c.name.length)
        assertEquals("a@example.com", c.email)
        assertNull(c.phone)
    }

    @Test
    fun `the message carries the sign-in details and only the granted permissions`() {
        val text = WhatsAppShareHelper.buildAssistantAccountMessage(CreatedAssistant(good, "منى"))
        listOf("a@example.com", "Abcdefgh12", "منى", "https://teachers.nexoraedu.app", StaffPermission.EXAMS.label).forEach { assertTrue(it, it in text) }
        assertFalse(StaffPermission.LESSONS.label in text)
    }
}
