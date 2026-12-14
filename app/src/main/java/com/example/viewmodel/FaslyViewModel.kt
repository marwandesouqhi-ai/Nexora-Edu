package com.example.viewmodel

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.example.data.AccountMode
import com.example.data.ArabicDateHelper
import com.example.data.AssistantInvite
import com.example.data.AttendanceRecord
import com.example.data.AttendanceStatus
import com.example.data.FaslyRepository
import com.example.data.GroupAnnouncement
import com.example.data.PLATFORM_OWNER_EMAIL
import com.example.data.PaymentMethod
import com.example.data.RecordedBy
import com.example.data.StaffAccess
import com.example.data.Student
import com.example.data.Subscription
import com.example.data.SupportCategory
import com.example.data.SupportStatus
import com.example.data.SupportTicket
import com.example.data.TeacherWorkspace
import com.example.data.UserProfile
import com.example.data.WorkspaceExtensionRepository
import com.example.util.QrCodeHelper
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

sealed interface UiState<out T> {
    data object Loading : UiState<Nothing>
    data class Success<T>(val data: T) : UiState<T>
    data class Error(val message: String) : UiState<Nothing>
}

@OptIn(ExperimentalCoroutinesApi::class)
class FaslyViewModel(
    private val repository: FaslyRepository,
    private val extRepository: WorkspaceExtensionRepository,
    val currentUserId: String,
    val defaultDisplayName: String,
    val userEmail: String
) : ViewModel() {

    val isPlatformOwnerAccount: Boolean =
        userEmail.equals(PLATFORM_OWNER_EMAIL, ignoreCase = true)

    private fun <T> Flow<T>.asUiState(tag: String, fallbackMsg: String): StateFlow<UiState<T>> =
        map<T, UiState<T>> { UiState.Success(it) }
            .catch { error ->
                val firestoreError = generateSequence(error) { it.cause }
                    .filterIsInstance<FirebaseFirestoreException>()
                    .firstOrNull()
                if (firestoreError == null && error is CancellationException) throw error
                val rootError = firestoreError ?: error
                Log.w(TAG, "$tag error", rootError)
                emit(UiState.Error(rootError.message ?: fallbackMsg))
            }
            .stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
                initialValue = UiState.Loading
            )

    val profileState: StateFlow<UiState<UserProfile?>> =
        repository.observeUserProfile(currentUserId)
            .asUiState("profile", "تعذر تحميل بيانات الحساب")

    val myStaffAccessState: StateFlow<UiState<StaffAccess?>> =
        extRepository.observeMyStaffAccess(currentUserId)
            .asUiState("myStaffAccess", "تعذر تحميل صلاحيات المساعد")

    // Platform Owner can inspect any activated teacher workspace for live support
    private val _inspectedWorkspace = MutableStateFlow<TeacherWorkspace?>(null)
    val inspectedWorkspace: StateFlow<TeacherWorkspace?> = _inspectedWorkspace.asStateFlow()

    fun startInspectingWorkspace(workspace: TeacherWorkspace) {
        if (!isPlatformOwnerAccount) return
        if (workspace.ownerUid.isNullOrBlank()) {
            _snackbarMessage.value = "لم يقم المعلم بتفعيل هذه المساحة بعد."
            return
        }
        _inspectedWorkspace.value = workspace
    }

    fun stopInspectingWorkspace() {
        _inspectedWorkspace.value = null
    }

    // Active workspace teacherId dynamically routes for Teacher, Assistant, or Owner Support Inspection
    private val activeWorkspaceTeacherId: Flow<String?> = combine(
        profileState,
        myStaffAccessState,
        _inspectedWorkspace
    ) { profileUi, staffUi, inspected ->
        if (inspected != null && isPlatformOwnerAccount) {
            return@combine inspected.ownerUid
        }
        val mode = (profileUi as? UiState.Success)?.data?.modeEnum
        when (mode) {
            AccountMode.TEACHER -> currentUserId
            AccountMode.ASSISTANT -> {
                val staff = (staffUi as? UiState.Success)?.data
                if (staff != null && staff.active) staff.teacherId else null
            }
            else -> null
        }
    }

    val ownerWorkspacesState: StateFlow<UiState<List<TeacherWorkspace>>> =
        if (isPlatformOwnerAccount) {
            repository.observeAllWorkspaces()
                .asUiState("ownerWorkspaces", "تعذر تحميل مساحات المدرسين")
        } else {
            flowOf<UiState<List<TeacherWorkspace>>>(UiState.Success(emptyList()))
                .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS), UiState.Success(emptyList()))
        }

    val allSupportTicketsState: StateFlow<UiState<List<SupportTicket>>> =
        if (isPlatformOwnerAccount) {
            extRepository.observeAllSupportTickets()
                .asUiState("allSupportTickets", "تعذر تحميل تذاكر الدعم الفني")
        } else {
            flowOf<UiState<List<SupportTicket>>>(UiState.Success(emptyList()))
                .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS), UiState.Success(emptyList()))
        }

    val mySupportTicketsState: StateFlow<UiState<List<SupportTicket>>> =
        extRepository.observeMySupportTickets(currentUserId)
            .asUiState("mySupportTickets", "تعذر تحميل تذاكر الدعم الخاصة بك")

    val teacherStudentsState: StateFlow<UiState<List<Student>>> =
        activeWorkspaceTeacherId.flatMapLatest { tId ->
            if (tId.isNullOrBlank()) flowOf(emptyList())
            else repository.observeTeacherStudents(tId)
        }.asUiState("teacherStudents", "تعذر تحميل قائمة الطلاب")

    val teacherSubscriptionsState: StateFlow<UiState<List<Subscription>>> =
        activeWorkspaceTeacherId.flatMapLatest { tId ->
            if (tId.isNullOrBlank()) flowOf(emptyList())
            else repository.observeTeacherSubscriptions(tId)
        }.asUiState("teacherSubscriptions", "تعذر تحميل الاشتراكات")

    val teacherAttendanceState: StateFlow<UiState<List<AttendanceRecord>>> =
        activeWorkspaceTeacherId.flatMapLatest { tId ->
            if (tId.isNullOrBlank()) flowOf(emptyList())
            else repository.observeTeacherAttendance(tId)
        }.asUiState("teacherAttendance", "تعذر تحميل سجل الحضور")

    val workspaceAnnouncementsState: StateFlow<UiState<List<GroupAnnouncement>>> =
        activeWorkspaceTeacherId.flatMapLatest { tId ->
            if (tId.isNullOrBlank()) flowOf(emptyList())
            else extRepository.observeTeacherAnnouncements(tId)
        }.asUiState("workspaceAnnouncements", "تعذر تحميل رسائل المجموعات")

    val teacherStaffState: StateFlow<UiState<List<StaffAccess>>> =
        activeWorkspaceTeacherId.flatMapLatest { tId ->
            val profileMode = (profileState.value as? UiState.Success)?.data?.modeEnum
            if (tId.isNullOrBlank() || profileMode == AccountMode.ASSISTANT) flowOf(emptyList())
            else extRepository.observeTeacherStaff(tId)
        }.asUiState("teacherStaff", "تعذر تحميل قائمة المساعدين")

    val teacherAssistantInvitesState: StateFlow<UiState<List<AssistantInvite>>> =
        activeWorkspaceTeacherId.flatMapLatest { tId ->
            val profileMode = (profileState.value as? UiState.Success)?.data?.modeEnum
            if (tId.isNullOrBlank() || profileMode == AccountMode.ASSISTANT) flowOf(emptyList())
            else extRepository.observeTeacherAssistantInvites(tId)
        }.asUiState("assistantInvites", "تعذر تحميل أكواد المساعدين")

    val linkedStudentsState: StateFlow<UiState<List<Student>>> =
        repository.observeLinkedStudents(currentUserId)
            .asUiState("linkedStudents", "تعذر تحميل بيانات الطالب المرتبط")

    val studentSubscriptionsState: StateFlow<UiState<List<Subscription>>> =
        repository.observeStudentSubscriptions(currentUserId)
            .asUiState("studentSubscriptions", "تعذر تحميل اشتراكاتك")

    val studentAttendanceState: StateFlow<UiState<List<AttendanceRecord>>> =
        repository.observeStudentAttendance(currentUserId)
            .asUiState("studentAttendance", "تعذر تحميل سجل حضورك")

    val guardianStudentsState: StateFlow<UiState<List<Student>>> =
        repository.observeGuardianStudents(currentUserId)
            .asUiState("guardianStudents", "تعذر تحميل بيانات الأبناء المرتبطين")

    val guardianSubscriptionsState: StateFlow<UiState<List<Subscription>>> =
        repository.observeGuardianSubscriptions(currentUserId)
            .asUiState("guardianSubscriptions", "تعذر تحميل اشتراكات الأبناء")

    val guardianAttendanceState: StateFlow<UiState<List<AttendanceRecord>>> =
        repository.observeGuardianAttendance(currentUserId)
            .asUiState("guardianAttendance", "تعذر تحميل حضور الأبناء")

    val recipientAnnouncementsState: StateFlow<UiState<List<GroupAnnouncement>>> =
        extRepository.observeRecipientAnnouncements(currentUserId)
            .asUiState("recipientAnnouncements", "تعذر تحميل إعلانات المجموعات")

    private val _selectedDateKey = MutableStateFlow(ArabicDateHelper.todayDateKey())
    val selectedDateKey: StateFlow<String> = _selectedDateKey.asStateFlow()

    private val _selectedMonthKey = MutableStateFlow(ArabicDateHelper.currentMonthKey())
    val selectedMonthKey: StateFlow<String> = _selectedMonthKey.asStateFlow()

    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy.asStateFlow()

    private val _snackbarMessage = MutableStateFlow<String?>(null)
    val snackbarMessage: StateFlow<String?> = _snackbarMessage.asStateFlow()

    fun consumeSnackbar() {
        _snackbarMessage.value = null
    }

    fun showMessage(msg: String) {
        _snackbarMessage.value = msg
    }

    fun shiftSelectedDate(deltaDays: Int) {
        _selectedDateKey.value = ArabicDateHelper.shiftDateKey(_selectedDateKey.value, deltaDays)
    }

    fun resetSelectedDateToToday() {
        _selectedDateKey.value = ArabicDateHelper.todayDateKey()
    }

    fun shiftSelectedMonth(deltaMonths: Int) {
        _selectedMonthKey.value = ArabicDateHelper.shiftMonthKey(_selectedMonthKey.value, deltaMonths)
    }

    fun saveInitialProfile(
        displayName: String,
        mode: AccountMode,
        subject: String?,
        workspaceCode: String? = null,
        assistantCode: String? = null
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = when {
                mode == AccountMode.TEACHER && !workspaceCode.isNullOrBlank() ->
                    repository.activateTeacherWorkspace(workspaceCode).map { Unit }
                mode == AccountMode.ASSISTANT && !assistantCode.isNullOrBlank() ->
                    extRepository.claimAssistantInvite(assistantCode).map { Unit }
                else ->
                    repository.saveInitialProfile(displayName, mode, subject, workspaceCode)
            }
            _isBusy.value = false
            result.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ بيانات الحساب"
            }
        }
    }

    fun switchAccountMode(newMode: AccountMode) {
        viewModelScope.launch {
            _isBusy.value = true
            _inspectedWorkspace.value = null
            val result = repository.updateAccountMode(newMode)
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = when (newMode) {
                    AccountMode.PLATFORM_OWNER -> "تم التبديل إلى لوحة مالك المنصة"
                    AccountMode.TEACHER -> "تم التبديل إلى مساحة المعلم المعزولة"
                    AccountMode.ASSISTANT -> "تم التبديل إلى بوابة مساعد المعلم"
                    AccountMode.STUDENT -> "تم التبديل إلى بوابة الطالب"
                    AccountMode.GUARDIAN -> "تم التبديل إلى بوابة ولي الأمر"
                }
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تبديل الوضع"
            }
        }
    }

    // --- PLATFORM OWNER ACTIONS ---

    fun createTeacherWorkspace(
        teacherName: String,
        subject: String,
        teacherPhone: String?,
        onCreated: (TeacherWorkspace) -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.createTeacherWorkspace(teacherName, subject, teacherPhone)
            _isBusy.value = false
            result.onSuccess { ws ->
                _snackbarMessage.value = "تم إنشاء مساحة المعلم بكود: ${ws.workspaceCode}"
                onCreated(ws)
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر إنشاء مساحة المعلم"
            }
        }
    }

    fun toggleWorkspaceStatus(workspace: TeacherWorkspace) {
        viewModelScope.launch {
            val result = repository.toggleWorkspaceStatus(workspace)
            result.onSuccess {
                _snackbarMessage.value = "تم تحديث حالة مساحة ${workspace.teacherName}"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تحديث حالة المساحة"
            }
        }
    }

    fun activateTeacherWorkspace(code: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.activateTeacherWorkspace(code)
            _isBusy.value = false
            result.onSuccess { ws ->
                _snackbarMessage.value = "تم تفعيل مساحتك المعزولة والمشفرة (${ws.workspaceCode})"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تفعيل كود المساحة"
            }
        }
    }

    // --- ASSISTANT STAFF MANAGEMENT ---

    fun createAssistantInvite(
        teacherId: String,
        teacherName: String,
        assistantName: String,
        assistantPhone: String?,
        canScanQr: Boolean,
        canManageStudents: Boolean,
        canManageSubscriptions: Boolean,
        canSendGroupMessages: Boolean,
        onCreated: (AssistantInvite) -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = extRepository.createAssistantInvite(
                teacherId = teacherId,
                teacherName = teacherName,
                assistantName = assistantName,
                assistantPhone = assistantPhone,
                canScanQr = canScanQr,
                canManageStudents = canManageStudents,
                canManageSubscriptions = canManageSubscriptions,
                canSendGroupMessages = canSendGroupMessages
            )
            _isBusy.value = false
            result.onSuccess { invite ->
                _snackbarMessage.value = "تم إنشاء حساب المساعد بكود: ${invite.assistantCode}"
                onCreated(invite)
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر إنشاء كود المساعد"
            }
        }
    }

    fun claimAssistantInvite(code: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = extRepository.claimAssistantInvite(code)
            _isBusy.value = false
            result.onSuccess { staff ->
                _snackbarMessage.value = "تم تفعيل صلاحياتك كمساعد للأستاذ ${staff.teacherName}"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تفعيل كود المساعد"
            }
        }
    }

    fun updateStaffPermissions(
        staff: StaffAccess,
        active: Boolean,
        canScanQr: Boolean,
        canManageStudents: Boolean,
        canManageSubscriptions: Boolean,
        canSendGroupMessages: Boolean
    ) {
        viewModelScope.launch {
            val result = extRepository.updateStaffPermissions(
                staff = staff,
                active = active,
                canScanQr = canScanQr,
                canManageStudents = canManageStudents,
                canManageSubscriptions = canManageSubscriptions,
                canSendGroupMessages = canSendGroupMessages
            )
            result.onSuccess {
                _snackbarMessage.value = "تم تحديث صلاحيات المساعد ${staff.assistantName}"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تحديث صلاحيات المساعد"
            }
        }
    }

    fun deleteAssistantInvite(invite: AssistantInvite) {
        viewModelScope.launch {
            extRepository.deleteAssistantInvite(invite).onSuccess {
                _snackbarMessage.value = "تم حذف دعوة المساعد ${invite.assistantName}"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف الدعوة"
            }
        }
    }

    // --- GROUP ANNOUNCEMENTS ---

    fun sendGroupAnnouncement(
        teacherId: String,
        senderName: String,
        senderRole: String,
        groupName: String,
        gradeLevel: String?,
        title: String,
        body: String,
        studentsInWorkspace: List<Student>,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = extRepository.sendGroupAnnouncement(
                teacherId = teacherId,
                senderName = senderName,
                senderRole = senderRole,
                groupName = groupName,
                gradeLevel = gradeLevel,
                title = title,
                body = body,
                studentsInWorkspace = studentsInWorkspace
            )
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم إرسال الرسالة إلى $groupName بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر إرسال الرسالة للمجموعة"
            }
        }
    }

    fun deleteGroupAnnouncement(announcementId: String) {
        viewModelScope.launch {
            extRepository.deleteGroupAnnouncement(announcementId).onSuccess {
                _snackbarMessage.value = "تم حذف الرسالة"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف الرسالة"
            }
        }
    }

    // --- QR ATTENDANCE SCANNER ---

    fun handleQrScanAttendance(
        rawQr: String,
        workspaceTeacherId: String,
        students: List<Student>,
        todayAttendance: List<AttendanceRecord>,
        recordedBy: RecordedBy,
        onResult: (success: Boolean, message: String) -> Unit
    ) {
        val parsed = QrCodeHelper.parseStudentQrPayload(rawQr)
        if (parsed == null) {
            onResult(false, "كود QR غير صالح أو لا يخص تطبيق فصلي.")
            return
        }
        if (parsed.teacherId != null && parsed.teacherId != workspaceTeacherId) {
            onResult(false, "عذراً: هذا الطالب يتبع لمساحة معلم آخر (العزل التام مفعّل).")
            return
        }
        val matched = students.firstOrNull { stu ->
            (parsed.studentId != null && stu.id == parsed.studentId) ||
                (parsed.joinCode != null && stu.joinCode.equals(parsed.joinCode, ignoreCase = true)) ||
                (parsed.studentUid != null && stu.studentUid == parsed.studentUid)
        }
        if (matched == null) {
            onResult(false, "لم يتم العثور على هذا الطالب داخل مساحتك.")
            return
        }

        val todayKey = ArabicDateHelper.todayDateKey()
        val existing = todayAttendance.firstOrNull { it.studentId == matched.id && it.dateKey == todayKey }

        viewModelScope.launch {
            _isBusy.value = true
            val res = if (existing == null || existing.statusEnum == AttendanceStatus.ABSENT || existing.statusEnum == AttendanceStatus.EXCUSED) {
                repository.recordTeacherAttendance(
                    student = matched,
                    dateKey = todayKey,
                    status = AttendanceStatus.PRESENT,
                    existingRecord = existing,
                    notes = "تسجيل عبر مسح QR",
                    recordedBy = recordedBy
                ).map { "تم تسجيل حضور ${matched.fullName} (${matched.groupName}) الساعة ${ArabicDateHelper.currentTimeLabel()}" }
            } else if (existing.checkOutTime.isNullOrBlank()) {
                repository.recordTeacherCheckOut(
                    student = matched,
                    dateKey = todayKey,
                    existingRecord = existing,
                    recordedBy = recordedBy
                ).map { "تم تسجيل انصراف ${matched.fullName} الساعة ${ArabicDateHelper.currentTimeLabel()}" }
            } else {
                Result.success("تم تسجيل حضور وانصراف ${matched.fullName} اليوم مسبقاً (${existing.checkInTime} - ${existing.checkOutTime})")
            }
            _isBusy.value = false
            res.onSuccess { msg ->
                _snackbarMessage.value = msg
                onResult(true, msg)
            }.onFailure { err ->
                val msg = err.localizedMessage ?: "تعذر تسجيل الحضور عبر QR"
                _snackbarMessage.value = msg
                onResult(false, msg)
            }
        }
    }

    // --- TECHNICAL SUPPORT TICKETS ---

    fun submitSupportTicket(
        reporterName: String,
        reporterRole: AccountMode,
        affiliatedTeacherId: String?,
        affiliatedTeacherName: String?,
        affiliatedStudentName: String?,
        affiliatedGroupName: String?,
        category: SupportCategory,
        subject: String,
        description: String,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = extRepository.submitSupportTicket(
                reporterName = reporterName,
                reporterEmail = userEmail,
                reporterRole = reporterRole,
                affiliatedTeacherId = affiliatedTeacherId,
                affiliatedTeacherName = affiliatedTeacherName,
                affiliatedStudentName = affiliatedStudentName,
                affiliatedGroupName = affiliatedGroupName,
                category = category,
                subject = subject,
                description = description
            )
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم إرسال تذكرة الدعم الفني لمالك المنصة بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر إرسال تذكرة الدعم الفني"
            }
        }
    }

    fun replyToSupportTicket(
        ticketId: String,
        newStatus: SupportStatus,
        ownerReply: String,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = extRepository.replyToSupportTicket(ticketId, newStatus, ownerReply)
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم تحديث التذكرة وإرسال الرد بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ الرد"
            }
        }
    }

    // --- TEACHER / ASSISTANT STUDENT ACTIONS ---

    fun addStudent(
        teacherId: String,
        teacherName: String,
        fullName: String,
        gradeLevel: String,
        groupName: String,
        phone: String?,
        guardianPhone: String?,
        monthlyFee: Double,
        notes: String?,
        onSuccess: (Student) -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.addStudent(
                teacherId = teacherId,
                teacherName = teacherName,
                fullName = fullName,
                gradeLevel = gradeLevel,
                groupName = groupName,
                phone = phone,
                guardianPhone = guardianPhone,
                monthlyFee = monthlyFee,
                notes = notes
            )
            _isBusy.value = false
            result.onSuccess { student ->
                _snackbarMessage.value = "تم تسجيل الطالب بتشفير AES-256 وإنشاء QR وأكواد الطالب وولي الأمر"
                onSuccess(student)
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر إضافة الطالب"
            }
        }
    }

    fun updateStudent(
        student: Student,
        fullName: String,
        gradeLevel: String,
        groupName: String,
        phone: String?,
        guardianPhone: String?,
        monthlyFee: Double,
        notes: String?,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.updateStudent(
                student = student,
                fullName = fullName,
                gradeLevel = gradeLevel,
                groupName = groupName,
                phone = phone,
                guardianPhone = guardianPhone,
                monthlyFee = monthlyFee,
                notes = notes
            )
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم تحديث بيانات الطالب المشفرة بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تحديث بيانات الطالب"
            }
        }
    }

    fun deleteStudent(student: Student, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.deleteStudent(student)
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم حذف ملف الطالب ${student.fullName}"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف الطالب"
            }
        }
    }

    fun recordTeacherAttendance(
        student: Student,
        dateKey: String,
        status: AttendanceStatus,
        existingRecord: AttendanceRecord?,
        recordedBy: RecordedBy = RecordedBy.TEACHER
    ) {
        viewModelScope.launch {
            val result = repository.recordTeacherAttendance(
                student = student,
                dateKey = dateKey,
                status = status,
                existingRecord = existingRecord,
                recordedBy = recordedBy
            )
            result.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسجيل الحضور"
            }
        }
    }

    fun recordTeacherCheckOut(
        student: Student,
        dateKey: String,
        existingRecord: AttendanceRecord?,
        recordedBy: RecordedBy = RecordedBy.TEACHER
    ) {
        viewModelScope.launch {
            val result = repository.recordTeacherCheckOut(student, dateKey, existingRecord, recordedBy)
            result.onSuccess {
                _snackbarMessage.value = "تم تسجيل انصراف ${student.fullName}"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسجيل الانصراف"
            }
        }
    }

    fun markAllPresent(
        students: List<Student>,
        dateKey: String,
        existingMap: Map<String, AttendanceRecord>,
        recordedBy: RecordedBy = RecordedBy.TEACHER
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.markAllPresentForDate(students, dateKey, existingMap, recordedBy)
            _isBusy.value = false
            result.onSuccess { count ->
                _snackbarMessage.value = if (count > 0) {
                    "تم تسجيل حضور $count طالب بنجاح"
                } else {
                    "تم تسجيل حضور جميع الطلاب في هذا اليوم بالفعل"
                }
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تحضير الجميع"
            }
        }
    }

    fun saveSubscriptionPayment(
        student: Student,
        monthKey: String,
        paidAmount: Double,
        paymentMethod: PaymentMethod,
        paidDateLabel: String?,
        notes: String?,
        existingSubscription: Subscription?,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.saveSubscriptionPayment(
                student = student,
                monthKey = monthKey,
                paidAmount = paidAmount,
                paymentMethod = paymentMethod,
                paidDateLabel = paidDateLabel,
                notes = notes,
                existingSubscription = existingSubscription
            )
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم حفظ اشتراك ${student.fullName}"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ الاشتراك"
            }
        }
    }

    fun syncLinkedRecords(
        students: List<Student>,
        subscriptions: List<Subscription>,
        attendance: List<AttendanceRecord>
    ) {
        val linkedStudents = students.filter { it.linked || it.guardianLinked }
        if (linkedStudents.isEmpty()) return
        viewModelScope.launch {
            linkedStudents.forEach { student ->
                repository.syncLinkedStudentRecords(student, subscriptions, attendance)
            }
        }
    }

    // --- STUDENT & GUARDIAN ACTIONS ---

    fun linkStudentByCode(code: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.linkStudentByCode(code)
            _isBusy.value = false
            result.onSuccess { msg ->
                _snackbarMessage.value = msg
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر ربط كود الطالب"
            }
        }
    }

    fun linkGuardianByCode(code: String, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.linkGuardianByCode(code)
            _isBusy.value = false
            result.onSuccess { msg ->
                _snackbarMessage.value = msg
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر ربط كود ولي الأمر"
            }
        }
    }

    fun studentSelfCheckIn(student: Student) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.studentSelfCheckIn(student, ArabicDateHelper.todayDateKey())
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم تسجيل حضورك بنجاح"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسجيل الحضور"
            }
        }
    }

    fun studentSelfCheckOut(record: AttendanceRecord) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.studentSelfCheckOut(record)
            _isBusy.value = false
            result.onSuccess {
                _snackbarMessage.value = "تم تسجيل انصرافك بنجاح"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسجيل الانصراف"
            }
        }
    }

    private companion object {
        const val TAG = "FaslyVM"
        const val STOP_TIMEOUT_MILLIS = 5000L
    }
}
