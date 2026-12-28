package com.nexora.edu

import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.SessionChange
import com.nexora.edu.util.DayClasses
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DayClassesTest {
    private val monday = "2026-12-28"
    private val schedules = listOf(
        ClassSchedule(id = "c1", groupName = "أ", dayOfWeek = "MON", startTime = "06:00 م"),
        ClassSchedule(id = "c2", groupName = "ب", dayOfWeek = "MON", startTime = "٠٤:٣٠ م"),
        ClassSchedule(id = "c3", groupName = "ج", dayOfWeek = "TUE", startTime = "01:00 م")
    )
    private fun record(id: String, group: String) = AttendanceRecord(id = id, studentId = id, groupName = group, dateKey = monday, status = "PRESENT")

    @Test
    fun `today shows its classes by time with the cancelled and extra ones`() {
        val changes = listOf(
            SessionChange(id = "c1_$monday", kind = "CANCELLED", scheduleId = "c1", dateKey = monday),
            SessionChange(id = "e1", kind = "EXTRA", dateKey = monday, groupName = "د", startTime = "10:00 ص"),
            SessionChange(id = "c2_2027-01-04", kind = "CANCELLED", scheduleId = "c2", dateKey = "2027-01-04")
        )
        val classes = DayClasses.of(monday, monday, schedules, changes, listOf(record("s1", "ب"), record("s2", "ب"), record("s3", "هـ")))
        assertEquals(listOf("د", "ب", "أ", "هـ"), classes.map { it.groupName })
        assertEquals(listOf(0, 2, 0, 1), classes.map { it.recorded })
        assertTrue(classes[0].extra)
        assertEquals(listOf(false, false, true, false), classes.map { it.cancelled })
    }

    @Test
    fun `a past day shows only what was recorded`() {
        val classes = DayClasses.of(monday, "2026-12-29", schedules, emptyList(), listOf(record("s1", "ب")))
        assertEquals(listOf("ب" to ""), classes.map { it.groupName to it.time })
    }

    @Test
    fun `times are read in every form the timetable holds`() {
        assertEquals(listOf(990, 990, 0, 720), listOf("04:30 م", "16:30", "12:00 ص", "12:00 م").map { DayClasses.minutesOf(it) })
    }
}
