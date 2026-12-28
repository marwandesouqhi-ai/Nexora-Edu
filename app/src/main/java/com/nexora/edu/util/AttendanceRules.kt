package com.nexora.edu.util

import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus

/**
 * Single source of truth for QR check-in / duplicate / check-out rules (online and offline).
 */
object AttendanceRules {
    /** Minimum time after check-in before a second QR scan records check-out (10 minutes). */
    const val MIN_CHECKOUT_AFTER_CHECKIN_MS = 10L * 60L * 1000L

    sealed interface QrScanAction {
        data object CheckIn : QrScanAction
        data object DuplicateRecentlyCheckedIn : QrScanAction
        data object CheckOut : QrScanAction
        data object AlreadyCheckedOut : QrScanAction
    }

    fun decideQrAction(
        existing: AttendanceRecord?,
        nowMs: Long,
        /** False when an earlier day's sheet is being filled in: nobody arrives or leaves then. */
        isToday: Boolean = true
    ): QrScanAction {
        if (existing == null ||
            existing.statusEnum == AttendanceStatus.ABSENT ||
            existing.statusEnum == AttendanceStatus.EXCUSED
        ) {
            return QrScanAction.CheckIn
        }
        if (!isToday) return QrScanAction.DuplicateRecentlyCheckedIn
        if (!existing.checkOutTime.isNullOrBlank()) {
            return QrScanAction.AlreadyCheckedOut
        }
        // the other two belong to the whole day sheet and move with every student recorded after this one
        val checkInMs = existing.checkInEpochMs
            ?: existing.updatedAt?.toDate()?.time
            ?: existing.createdAt?.toDate()?.time
        if (checkInMs != null && (nowMs - checkInMs) < MIN_CHECKOUT_AFTER_CHECKIN_MS) {
            return QrScanAction.DuplicateRecentlyCheckedIn
        }
        return QrScanAction.CheckOut
    }
}
