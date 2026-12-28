package com.nexora.edu.data

/** What a teacher can let an assistant do. [field] is the name in staff_access and assistant_codes. Same words as the teacher site. */
enum class StaffPermission(val field: String, val label: String) {
    SCAN_QR("canScanQr", "مسح QR والحضور"),
    STUDENTS("canManageStudents", "إدارة الطلاب"),
    SUBSCRIPTIONS("canManageSubscriptions", "تحصيل الاشتراكات"),
    GROUP_MESSAGES("canSendGroupMessages", "رسائل المجموعات"),
    EXAMS("canManageExams", "الامتحانات والجدول والدرجات"),
    LESSONS("canManageLessons", "الحصص الأونلاين"),
    REQUESTS("canManageRequests", "طلبات الاشتراك"),
    REVIEW_PAYMENTS("canReviewPayments", "مراجعة المدفوعات")
}

/** The same answers firestore.rules gives, so a screen is offered only when its data will open. */
object StaffPermissions {
    fun isOn(staff: StaffAccess, permission: StaffPermission): Boolean = when (permission) {
        StaffPermission.SCAN_QR -> staff.canScanQr
        StaffPermission.STUDENTS -> staff.canManageStudents
        StaffPermission.SUBSCRIPTIONS -> staff.canManageSubscriptions
        StaffPermission.GROUP_MESSAGES -> staff.canSendGroupMessages
        StaffPermission.EXAMS -> staff.canManageExams
        // accounts older than these two switches follow the permissions that covered them before
        StaffPermission.LESSONS -> staff.canManageLessons ?: (staff.canManageStudents || staff.canSendGroupMessages)
        StaffPermission.REQUESTS -> staff.canManageRequests ?: staff.canManageStudents
        StaffPermission.REVIEW_PAYMENTS -> staff.canReviewPayments
    }

    fun granted(staff: StaffAccess): Set<StaffPermission> = StaffPermission.entries.filter { isOn(staff, it) }.toSet()

    fun with(staff: StaffAccess, permission: StaffPermission, on: Boolean): StaffAccess = when (permission) {
        StaffPermission.SCAN_QR -> staff.copy(canScanQr = on)
        StaffPermission.STUDENTS -> staff.copy(canManageStudents = on)
        StaffPermission.SUBSCRIPTIONS -> staff.copy(canManageSubscriptions = on)
        StaffPermission.GROUP_MESSAGES -> staff.copy(canSendGroupMessages = on)
        StaffPermission.EXAMS -> staff.copy(canManageExams = on)
        StaffPermission.LESSONS -> staff.copy(canManageLessons = on)
        StaffPermission.REQUESTS -> staff.copy(canManageRequests = on)
        StaffPermission.REVIEW_PAYMENTS -> staff.copy(canReviewPayments = on)
    }

    /** Student records open only to an assistant whose work needs them (_staffWorksWithStudents in firestore.rules). */
    fun worksWithStudents(granted: Set<StaffPermission>): Boolean = granted.any {
        it == StaffPermission.STUDENTS || it == StaffPermission.SUBSCRIPTIONS || it == StaffPermission.GROUP_MESSAGES ||
            it == StaffPermission.EXAMS || it == StaffPermission.REQUESTS
    }

    /** Takes attendance and nothing else about students: the list comes from [AttendanceRoster]. */
    fun namesOnly(granted: Set<StaffPermission>): Boolean = StaffPermission.SCAN_QR in granted && !worksWithStudents(granted)
}
