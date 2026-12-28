package com.nexora.edu

import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceRoster
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.StaffAccess
import com.nexora.edu.data.StaffPermissions
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentGroups
import com.nexora.edu.util.AttendanceRules
import com.nexora.edu.util.ParsedStudentQr
import com.nexora.edu.util.QrCodeHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AttendanceRosterTest {
    private fun namesOnly(staff: StaffAccess) = StaffPermissions.namesOnly(StaffPermissions.granted(staff))

    @Test
    fun `only an assistant whose whole job is attendance gets the names list`() {
        val off = StaffAccess(canScanQr = false, canManageStudents = false, canManageSubscriptions = false, canSendGroupMessages = false, canManageExams = false)
        assertTrue(namesOnly(off.copy(canScanQr = true)))
        assertFalse(namesOnly(off))
        assertFalse(namesOnly(off.copy(canScanQr = true, canManageExams = true)))
    }

    @Test
    fun `the server's list becomes students with their groups and cards`() {
        val list = AttendanceRoster.parse(
            mapOf(
                "students" to listOf(
                    mapOf(
                        "id" to "s1", "teacherId" to "t1", "fullName" to "أحمد", "gradeLevel" to "", "groupName" to "أ",
                        "groupIds" to listOf("g1", "g2"), "groupNames" to listOf("أ", "ب"), "status" to "INACTIVE",
                        "cardId" to null, "cardIds" to listOf("NX-AAAAA-BBBBB"), "studentUid" to "u1", "guardianUid" to null
                    ),
                    mapOf("fullName" to "بدون رقم")
                )
            )
        )
        assertEquals(1, list.size)
        assertEquals(listOf("أ", "ب"), StudentGroups.of(list[0]).map { it.name })
        assertEquals("INACTIVE", list[0].status)
        assertEquals(list, QrCodeHelper.studentsOf(ParsedStudentQr(cardId = "NX-AAAAA-BBBBB"), "t1", list))
        assertTrue(QrCodeHelper.studentsOf(ParsedStudentQr(cardId = "NX-AAAAA-BBBBB"), "t2", list).isEmpty())
    }

    @Test
    fun `an old card asks for its record, and the account only when nothing else is on it`() {
        assertEquals(
            mapOf("cardId" to ParityUtils.cardIdFor("s1"), "studentId" to "s1"),
            AttendanceRoster.query(ParsedStudentQr(studentId = "s1", studentUid = "u1"))
        )
        assertEquals(mapOf("studentUid" to "u1"), AttendanceRoster.query(ParsedStudentQr(studentUid = "u1")))
    }

    @Test
    fun `a stopped copy of a record does not block the working one`() {
        val old = Student(id = "s1", teacherId = "t1", studentUid = "u1", status = "INACTIVE")
        val live = Student(id = "s2", teacherId = "t1", studentUid = "u1")
        assertEquals(listOf(live), QrCodeHelper.studentsOf(ParsedStudentQr(studentUid = "u1"), "t1", listOf(old, live)))
    }

    @Test
    fun `a card scanned into an earlier day never records a departure`() {
        val now = 1_766_000_000_000L
        val came = AttendanceRecord(status = "PRESENT", checkInTime = "10:00", checkInEpochMs = now - 86_400_000L)
        assertEquals(AttendanceRules.QrScanAction.CheckOut, AttendanceRules.decideQrAction(came, now))
        assertEquals(AttendanceRules.QrScanAction.DuplicateRecentlyCheckedIn, AttendanceRules.decideQrAction(came, now, isToday = false))
        assertEquals(AttendanceRules.QrScanAction.CheckIn, AttendanceRules.decideQrAction(came.copy(status = "ABSENT"), now, isToday = false))
        assertEquals(AttendanceRules.QrScanAction.CheckIn, AttendanceRules.decideQrAction(null, now, isToday = false))
    }
}
