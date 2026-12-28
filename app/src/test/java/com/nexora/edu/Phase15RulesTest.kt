package com.nexora.edu

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.google.firebase.Timestamp
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.util.QrCodeHelper
import com.nexora.edu.data.Student
import com.nexora.edu.ui.ExamDraftStore
import com.nexora.edu.util.AttendanceRules
import com.nexora.edu.util.PendingAttendanceItem
import com.nexora.edu.util.PendingAttendanceLog
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.util.Date

@RunWith(RobolectricTestRunner::class)
class Phase15RulesTest {

    private lateinit var context: Context

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        PendingAttendanceLog.clearAll(context)
        ExamDraftStore.clearAll(context)
    }

    @Test
    fun duplicateQrScanWithinTenMinutesDoesNotCheckOut() {
        val baseMs = 1_700_000_000_000L
        val record = AttendanceRecord(
            id = "s1_2026-12-27",
            teacherId = "t1",
            studentId = "s1",
            studentName = "أحمد علي",
            dateKey = "2026-12-27",
            status = AttendanceStatus.PRESENT.name,
            checkInTime = "10:00",
            hasPendingWrites = true,
            checkInEpochMs = baseMs
        )

        val action = AttendanceRules.decideQrAction(record, baseMs + 3 * 60_000L)
        assertEquals(AttendanceRules.QrScanAction.DuplicateRecentlyCheckedIn, action)
    }

    @Test
    fun realOfflineCheckOutAllowedAfterTenMinutesEvenWhenPending() {
        val baseMs = 1_700_000_000_000L
        val record = AttendanceRecord(
            id = "s1_2026-12-27",
            teacherId = "t1",
            studentId = "s1",
            studentName = "أحمد علي",
            dateKey = "2026-12-27",
            status = AttendanceStatus.PRESENT.name,
            checkInTime = "10:00",
            hasPendingWrites = true,
            checkInEpochMs = baseMs
        )

        val action = AttendanceRules.decideQrAction(
            record,
            baseMs + AttendanceRules.MIN_CHECKOUT_AFTER_CHECKIN_MS
        )
        assertEquals(AttendanceRules.QrScanAction.CheckOut, action)
    }

    @Test
    fun checkOutAllowedAfterSyncWhenTenMinutesElapsed() {
        val baseMs = 1_700_000_000_000L
        val record = AttendanceRecord(
            id = "s1_2026-12-27",
            teacherId = "t1",
            studentId = "s1",
            studentName = "سارة محمد",
            dateKey = "2026-12-27",
            status = AttendanceStatus.PRESENT.name,
            checkInTime = "10:00",
            hasPendingWrites = false,
            updatedAt = Timestamp(Date(baseMs))
        )

        val tooSoon = AttendanceRules.decideQrAction(record, baseMs + 9 * 60_000L)
        val ready = AttendanceRules.decideQrAction(record, baseMs + 11 * 60_000L)

        assertEquals(AttendanceRules.QrScanAction.DuplicateRecentlyCheckedIn, tooSoon)
        assertEquals(AttendanceRules.QrScanAction.CheckOut, ready)
    }

    @Test
    fun pendingAttendanceLogRetainsBothAttendanceAndCheckout() {
        val recordId = "stu_1_2026-12-27"
        PendingAttendanceLog.add(
            context,
            PendingAttendanceItem(
                userId = "teacher_1",
                teacherId = "teacher_1",
                recordId = recordId,
                studentId = "stu_1",
                studentName = "يوسف حسن",
                dateKey = "2026-12-27",
                status = "PRESENT",
                type = "ATTENDANCE",
                createdAtMs = 1000L
            )
        )
        PendingAttendanceLog.add(
            context,
            PendingAttendanceItem(
                userId = "teacher_1",
                teacherId = "teacher_1",
                recordId = recordId,
                studentId = "stu_1",
                studentName = "يوسف حسن",
                dateKey = "2026-12-27",
                status = "PRESENT",
                type = "CHECKOUT",
                createdAtMs = 700_000L
            )
        )

        val items = PendingAttendanceLog.list(context)
        assertEquals(2, items.size)
        assertTrue(items.any { it.type == "ATTENDANCE" })
        assertTrue(items.any { it.type == "CHECKOUT" })

        // Removing only ATTENDANCE must keep CHECKOUT
        PendingAttendanceLog.remove(context, recordId, "ATTENDANCE")
        val remaining = PendingAttendanceLog.list(context)
        assertEquals(1, remaining.size)
        assertEquals("CHECKOUT", remaining.first().type)
    }

    @Test
    fun assistantUsesOwnerWorkspaceTeacherIdForCardScan() {
        val ownerTeacherId = "teacher_owner_99"
        val student = Student(
            id = "stu_42",
            teacherId = ownerTeacherId,
            fullName = "عمر خالد"
        )
        val otherTeacherStudent = Student(
            id = "stu_77",
            teacherId = "other_teacher",
            fullName = "طالب آخر"
        )
        val ownerCard = ParityUtils.cardIdFor(student.id)
        val otherCard = ParityUtils.cardIdFor(otherTeacherStudent.id)

        val parsedOwner = QrCodeHelper.parseStudentQrPayload(ownerCard)
        val parsedOther = QrCodeHelper.parseStudentQrPayload(otherCard)

        val matchedOwner = listOf(student).firstOrNull { stu ->
            stu.teacherId == ownerTeacherId &&
                parsedOwner?.cardId != null &&
                ParityUtils.cardIdFor(stu.id).equals(parsedOwner.cardId, ignoreCase = true)
        }
        val matchedOther = listOf(student).firstOrNull { stu ->
            stu.teacherId == ownerTeacherId &&
                parsedOther?.cardId != null &&
                ParityUtils.cardIdFor(stu.id).equals(parsedOther.cardId, ignoreCase = true)
        }

        assertEquals(student.id, matchedOwner?.id)
        assertEquals(null, matchedOther)
    }

    @Test
    fun examDraftConflictUsesServerMonotonicClockNotWrongDeviceClock() {
        val serverBaseMs = 1_766_000_000_000L
        val syncElapsedMs = 50_000L

        // Device wall clock is wrong by -1 hour, but elapsedRealtime moved forward 30s
        val estimatedNow = ExamDraftStore.estimateServerNowMs(
            serverBaseMs = serverBaseMs,
            syncElapsedMs = syncElapsedMs,
            currentElapsedMs = syncElapsedMs + 30_000L
        )
        assertEquals(serverBaseMs + 30_000L, estimatedNow)

        // Newer local draft saved using server monotonic clock wins over older server snapshot
        assertTrue(
            ExamDraftStore.shouldPreferLocalDraft(
                localUpdatedAtMs = estimatedNow,
                serverNowMs = serverBaseMs,
                hasLocalAnswers = true
            )
        )

        // Older local draft loses to newer server state
        assertFalse(
            ExamDraftStore.shouldPreferLocalDraft(
                localUpdatedAtMs = serverBaseMs - 5_000L,
                serverNowMs = serverBaseMs,
                hasLocalAnswers = true
            )
        )

        // After device reboot (currentElapsedMs < syncElapsedMs), safely falls back to serverBaseMs
        val afterReboot = ExamDraftStore.estimateServerNowMs(
            serverBaseMs = serverBaseMs,
            syncElapsedMs = syncElapsedMs,
            currentElapsedMs = 10_000L
        )
        assertEquals(serverBaseMs, afterReboot)
    }
}
