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
        nowMs: Long
    ): QrScanAction {
        if (existing == null ||
            existing.statusEnum == AttendanceStatus.ABSENT ||
            existing.statusEnum == AttendanceStatus.EXCUSED
        ) {
            return QrScanAction.CheckIn
        }
        if (!existing.checkOutTime.isNullOrBlank()) {
            return QrScanAction.AlreadyCheckedOut
        }
        val checkInMs = existing.updatedAt?.toDate()?.time
            ?: existing.createdAt?.toDate()?.time
            ?: existing.checkInEpochMs
        if (checkInMs != null && (nowMs - checkInMs) < MIN_CHECKOUT_AFTER_CHECKIN_MS) {
            return QrScanAction.DuplicateRecentlyCheckedIn
        }
        return QrScanAction.CheckOut
    }
}
