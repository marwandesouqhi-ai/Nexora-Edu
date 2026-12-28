package com.nexora.edu

import com.nexora.edu.push.PushRules
import com.nexora.edu.push.PushScreen
import com.nexora.edu.push.PushTarget
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PushRulesTest {
    @Test
    fun whatTheServerSendsIsReadInFull() {
        // the data of functions/groupMessages.js
        val m = PushRules.contentOf(mapOf("title" to "أ. منى: ميعاد", "body" to "الحصة 5", "url" to "/account", "messageId" to "group_m1", "teacherId" to "t1"))!!
        assertEquals(listOf("أ. منى: ميعاد", "الحصة 5", "/account", "group_m1", "t1", ""), listOf(m.title, m.body, m.url, m.tag, m.teacherId, m.lessonId))
        // and of functions/lessons.js
        val l = PushRules.contentOf(mapOf("title" to "بث مباشر الآن", "body" to "x", "tag" to "lesson_t1_l1", "url" to "/account", "teacherId" to "t1", "lessonId" to "l1"))!!
        assertEquals("lesson_t1_l1", l.tag)
        assertEquals(PushScreen.STUDENT_LESSONS, PushRules.accountScreen(l.lessonId))
        assertEquals(PushScreen.HOME, PushRules.accountScreen(m.lessonId))
        assertNull(PushRules.contentOf(emptyMap()))
    }

    @Test
    fun staffAlertsOpenTheirScreen() {
        assertEquals(PushScreen.PAYMENT_REVIEW, PushRules.staffScreen("/payment-review"))
        assertEquals(PushScreen.PLATFORM_BILL, PushRules.staffScreen("/money/platform-bill"))
        assertEquals(PushScreen.STUDENTS, PushRules.staffScreen("https://teachers.nexoraedu.app/students/?a=1"))
        assertEquals(PushScreen.NOTIFICATIONS, PushRules.staffScreen("/"))
        assertEquals(PushScreen.NOTIFICATIONS, PushRules.staffScreen(""))
        assertEquals(PushScreen.NOTIFICATIONS, PushRules.staffScreen("/not-a-page"))
    }

    @Test
    fun onlyOutsideHttpsAddressesLeaveTheApp() {
        assertEquals("https://example.com/a", PushRules.externalUrl("https://example.com/a"))
        assertEquals("https://nexoraedu.app@example.com/", PushRules.externalUrl("https://nexoraedu.app@example.com/"))
        listOf("https://teachers.nexoraedu.app/x", "https://NEXORAEDU.app", "/students", "http://example.com", "javascript:alert(1)", "intent://x", "https://", "").forEach {
            assertNull(it, PushRules.externalUrl(it))
        }
    }

    @Test
    fun theServerIsToldOnlyWhenSomethingChanged() {
        val a = PushRules.stateOf("u", PushTarget.Account(listOf("s2", "s1")), "tok")
        assertEquals(a, PushRules.stateOf("u", PushTarget.Account(listOf("s1", "s2", "s1")), "tok"))
        assertNotEquals(a, PushRules.stateOf("u", PushTarget.Account(listOf("s1")), "tok"))
        assertNotEquals(a, PushRules.stateOf("u", PushTarget.Account(listOf("s1", "s2")), "tok2"))
        assertNotEquals(PushRules.stateOf("u", PushTarget.Staff("ASSISTANT", "t1"), "tok"), PushRules.stateOf("u", PushTarget.Staff("ASSISTANT", "t2"), "tok"))
    }
}
