package com.nexora.edu

import com.google.firebase.Timestamp
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceSessionDoc
import com.nexora.edu.data.AttendanceSlots
import com.nexora.edu.data.Student
import com.nexora.edu.util.AttendanceRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Date

class AttendanceSlotsTest {
    private val g1 = "g" + "a".repeat(20)
    private val g2 = "g" + "b".repeat(20)
    private val day = "2026-12-28"
    private val two = Student(id = "s1", teacherId = "t1", fullName = "أحمد", groupName = "السبت", groupIds = listOf(g1, g2), groupNames = listOf("السبت", "الأحد"))
    private val none = Student(id = "s2", teacherId = "t1", fullName = "سارة", groupName = "بدون مجموعة")

    private fun records(vararg entries: Pair<String, Map<String, Any?>>) =
        AttendanceSessionDoc(teacherId = "t1", dateKey = day, entries = mapOf(*entries)).toAttendanceRecords().associateBy { it.id }

    @Test
    fun `a student has one row in each of their groups`() {
        assertEquals(listOf("s1_$g1" to "السبت", "s1_$g2" to "الأحد", "s2" to "بدون مجموعة"), AttendanceSlots.rows(listOf(two, none)).map { it.key to it.student.groupName })
        assertEquals(listOf("s1_$g2"), AttendanceSlots.rows(listOf(two, none), "الأحد").map { it.key })
        assertEquals(listOf("الأحد", "السبت"), AttendanceSlots.groupNames(listOf(two, none)))
    }

    @Test
    fun `each group keeps its own entry of the same day`() {
        val byId = records(
            "s1_$g1" to mapOf("status" to "PRESENT", "groupName" to "السبت", "recordedByUid" to "t1"),
            "s1_$g2" to mapOf("status" to "ABSENT", "groupName" to "الأحد", "recordedByUid" to "t1")
        )
        assertEquals(setOf("s1_${day}_$g1", "s1_${day}_$g2"), byId.keys)
        val (first, second) = AttendanceSlots.rows(listOf(two))
        assertEquals("PRESENT", AttendanceSlots.find(byId, first, day)?.status)
        assertEquals("ABSENT", AttendanceSlots.find(byId, second, day)?.status)
        assertEquals("s1", AttendanceSlots.find(byId, second, day)?.studentId)
    }

    @Test
    fun `an old day belongs to the group it was recorded in only`() {
        val byId = records("s1" to mapOf("status" to "LATE", "groupName" to "السبت"))
        val (first, second) = AttendanceSlots.rows(listOf(two))
        val old = AttendanceSlots.find(byId, first, day)
        assertEquals("LATE", old?.status)
        assertNull(old?.groupId)
        assertFalse(old!!.hasOwnRecord)
        assertNull(AttendanceSlots.find(byId, second, day))
    }

    @Test
    fun `the waiting list finds the entry of the right group`() {
        assertEquals("s1_$g2", AttendanceSlots.entryKeyOf(AttendanceSlots.recordId("s1", day, g2), "s1", day))
        assertEquals("s1", AttendanceSlots.entryKeyOf("s1_$day", "s1", day))
    }

    @Test
    fun `another student recorded just now does not stop a check-out`() {
        val now = 1_766_000_000_000L
        val sheetMovedNow = AttendanceRecord(status = "PRESENT", checkInTime = "10:00", checkInEpochMs = now - 3_600_000L, updatedAt = Timestamp(Date(now)))
        assertTrue(AttendanceRules.decideQrAction(sheetMovedNow, now) is AttendanceRules.QrScanAction.CheckOut)
    }
}
