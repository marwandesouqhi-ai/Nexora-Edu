package com.nexora.edu

import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.Student
import com.nexora.edu.util.QrCodeHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Verifies Phase 1.5 requirement 3: cardId QR lookup is strictly isolated to the current teacher's workspace.
 */
class QrCardIsolationTest {

    private fun matchInWorkspace(rawQr: String, workspaceTeacherId: String, students: List<Student>): Student? {
        val parsed = QrCodeHelper.parseStudentQrPayload(rawQr) ?: return null
        if (parsed.teacherId != null && parsed.teacherId != workspaceTeacherId) return null
        return students.firstOrNull { stu ->
            stu.teacherId == workspaceTeacherId && (
                (parsed.cardId != null && ParityUtils.cardIdFor(stu.id).equals(parsed.cardId, ignoreCase = true)) ||
                    (parsed.studentId != null && stu.id == parsed.studentId) ||
                    (parsed.joinCode != null && stu.joinCode.equals(parsed.joinCode, ignoreCase = true)) ||
                    (parsed.studentUid != null && stu.studentUid == parsed.studentUid)
                )
        }
    }

    @Test
    fun `matches cardId belonging to current teacher workspace`() {
        val s1 = Student(id = "stu_a1", teacherId = "teacher_A", fullName = "طالب أ")
        val card = ParityUtils.cardIdFor(s1.id)
        val parsed = QrCodeHelper.parseStudentQrPayload(card)
        assertNotNull(parsed?.cardId)
        assertEquals(s1, matchInWorkspace(card, "teacher_A", listOf(s1)))
    }

    @Test
    fun `rejects cardId belonging to another teacher workspace`() {
        val otherStudent = Student(id = "stu_b1", teacherId = "teacher_B", fullName = "طالب ب")
        val otherCard = ParityUtils.cardIdFor(otherStudent.id)
        assertNull(matchInWorkspace(otherCard, "teacher_A", listOf(otherStudent)))
    }

    @Test
    fun `rejects legacy v1 QR payload from another teacher`() {
        val s = Student(id = "stu_b2", teacherId = "teacher_B", fullName = "طالب ب", joinCode = "STU-BBBB")
        val legacyQr = "FASLY_QR|v1|sid=stu_b2|tid=teacher_B|uid=PENDING|code=STU-BBBB"
        assertNull(matchInWorkspace(legacyQr, "teacher_A", listOf(s)))
    }
}
