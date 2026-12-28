package com.nexora.edu

import com.nexora.edu.data.StaffAccess
import com.nexora.edu.data.StaffPermission
import com.nexora.edu.data.StaffPermission.EXAMS
import com.nexora.edu.data.StaffPermission.GROUP_MESSAGES
import com.nexora.edu.data.StaffPermission.LESSONS
import com.nexora.edu.data.StaffPermission.REQUESTS
import com.nexora.edu.data.StaffPermission.REVIEW_PAYMENTS
import com.nexora.edu.data.StaffPermission.SCAN_QR
import com.nexora.edu.data.StaffPermission.STUDENTS
import com.nexora.edu.data.StaffPermissions
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class StaffPermissionsTest {
    private val none = StaffAccess(assistantUid = "a", teacherId = "t", canScanQr = false)

    @Test
    fun `accounts without the two newer switches follow the older permissions`() {
        assertEquals(setOf(STUDENTS, LESSONS, REQUESTS), StaffPermissions.granted(none.copy(canManageStudents = true)))
        assertEquals(setOf(GROUP_MESSAGES, LESSONS), StaffPermissions.granted(none.copy(canSendGroupMessages = true)))
        assertEquals(emptySet<StaffPermission>(), StaffPermissions.granted(none))
    }

    @Test
    fun `a switch the teacher turned off wins over the older permissions`() {
        val staff = none.copy(canManageStudents = true, canManageLessons = false, canManageRequests = false)
        assertEquals(setOf(STUDENTS), StaffPermissions.granted(staff))
    }

    @Test
    fun `each switch moves only its own permission`() {
        val start = none.copy(canManageLessons = false, canManageRequests = false)
        StaffPermission.entries.forEach { p ->
            val on = StaffPermissions.with(start, p, true)
            assertEquals(setOf(p), StaffPermissions.granted(on))
            assertEquals(start, StaffPermissions.with(on, p, false))
        }
    }

    @Test
    fun `field names are the ones the rules read`() {
        assertEquals(
            listOf("canScanQr", "canManageStudents", "canManageSubscriptions", "canSendGroupMessages", "canManageExams", "canManageLessons", "canManageRequests", "canReviewPayments"),
            StaffPermission.entries.map { it.field }
        )
    }

    @Test
    fun `student records open only for work that needs them`() {
        listOf(SCAN_QR, LESSONS, REVIEW_PAYMENTS).forEach { assertFalse(StaffPermissions.worksWithStudents(setOf(it))) }
        listOf(STUDENTS, EXAMS, REQUESTS, GROUP_MESSAGES).forEach { assertTrue(StaffPermissions.worksWithStudents(setOf(it))) }
    }
}
