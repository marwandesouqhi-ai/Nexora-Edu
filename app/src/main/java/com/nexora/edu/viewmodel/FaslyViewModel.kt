package com.nexora.edu.viewmodel

import android.net.Uri
import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.nexora.edu.data.AcademicRepository
import com.nexora.edu.data.AccountMode
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AssistantInvite
import com.nexora.edu.data.AttendanceRoster
import com.nexora.edu.data.AttendanceRow
import com.nexora.edu.data.AttendanceSlots
import com.nexora.edu.data.CreatedAssistant
import com.nexora.edu.data.NewAssistant
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.ClassSchedule
import com.nexora.edu.data.DayOfWeekKey
import com.nexora.edu.data.ExamResult
import com.nexora.edu.data.ExpenseCategory
import com.nexora.edu.data.FaslyRepository
import com.nexora.edu.data.GroupAnnouncement
import com.nexora.edu.data.GuardianPortalMapper
import com.nexora.edu.data.HomeworkStatus
import com.nexora.edu.data.HomeworkSubmission
import com.nexora.edu.data.MaterialType
import com.nexora.edu.data.PLATFORM_OWNER_EMAIL
import com.nexora.edu.data.PaymentMethod
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.RecordedBy
import com.nexora.edu.data.SessionChange
import com.nexora.edu.data.StaffAccess
import com.nexora.edu.data.StaffPermission
import com.nexora.edu.data.StaffPermissions
import com.nexora.edu.data.Student
import com.nexora.edu.data.StudentCloudRepository
import com.nexora.edu.data.StudentStatus
import com.nexora.edu.data.StudyMaterial
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SupportCategory
import com.nexora.edu.data.SupportStatus
import com.nexora.edu.data.SupportTicket
import com.nexora.edu.data.TeacherCloudRepository
import com.nexora.edu.data.TeacherExpense
import com.nexora.edu.data.TeacherWorkspace
import com.nexora.edu.data.UserProfile
import com.nexora.edu.data.WorkspaceAggregates
import com.nexora.edu.data.WorkspaceExtensionRepository
import com.nexora.edu.data.WorkspaceSummary
import com.nexora.edu.util.QrCodeHelper
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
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
    private val academicRepository: AcademicRepository,
    private val studentCloudRepository: StudentCloudRepository,
    private val teacherCloudRepository: TeacherCloudRepository,
    val currentUserId: String,
    val defaultDisplayName: String,
    val userEmail: String
) : ViewModel() {

    val isPlatformOwnerAccount: Boolean =
        userEmail.equals(PLATFORM_OWNER_EMAIL, ignoreCase = true)

    // --- CLIENT-SIDE TTL CACHE TRACKER (2-minute stale-time) ---
    private val lastFetchedAt = mutableMapOf<String, Long>()
    private var studentsLastSnapshot: DocumentSnapshot? = null
    private var loadedStudentsTeacherId: String? = null
    private var loadedNamesOnly = false
    private var activeTeacherIdCache: String? = null
    private var serverSearchJob: Job? = null

    private fun isFresh(key: String, forceRefresh: Boolean = false, maxAgeMs: Long = CACHE_STALE_TIME_MS): Boolean {
        if (forceRefresh) return false
        val ts = lastFetchedAt[key] ?: return false
        return (System.currentTimeMillis() - ts) < maxAgeMs
    }

    private fun markFresh(key: String) {
        lastFetchedAt[key] = System.currentTimeMillis()
    }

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

    // --- ONLY 3 SINGLE-DOC LIVE LISTENERS IN THE ENTIRE APP ---
    // 1. User profile (/users/{uid})
    val profileState: StateFlow<UiState<UserProfile?>> =
        repository.observeUserProfile(currentUserId)
            .asUiState("profile", "تعذر تحميل بيانات الحساب")

    // 2. Active assistant RBAC doc (/staff_access/{uid})
    val myStaffAccessState: StateFlow<UiState<StaffAccess?>> =
        extRepository.observeMyStaffAccess(currentUserId)
            .asUiState("myStaffAccess", "تعذر تحميل صلاحيات المساعد")

    // Platform Owner live support workspace inspection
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

    private val _selectedDateKey = MutableStateFlow(ArabicDateHelper.todayDateKey())
    val selectedDateKey: StateFlow<String> = _selectedDateKey.asStateFlow()

    private val _selectedMonthKey = MutableStateFlow(ArabicDateHelper.currentMonthKey())
    val selectedMonthKey: StateFlow<String> = _selectedMonthKey.asStateFlow()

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
    }.distinctUntilChanged()

    // 3. Single-document live listener for TODAY / SELECTED DATE grouped attendance session
    // (/attendance_sessions/{teacherId}_{dateKey} — 1 read for entire class!)
    private val liveDailyAttendanceFlow: Flow<Pair<String?, List<AttendanceRecord>>> = combine(
        activeWorkspaceTeacherId,
        _selectedDateKey
    ) { tId, dateKey -> tId to dateKey }
        .distinctUntilChanged()
        .flatMapLatest { (tId, dateKey) ->
            if (tId.isNullOrBlank()) flowOf(null to emptyList<AttendanceRecord>())
            else repository.observeDailyAttendanceSession(tId, dateKey)
                .map<List<AttendanceRecord>, Pair<String?, List<AttendanceRecord>>> { dateKey to it }
                .catch { err ->
                    Log.w(TAG, "liveDailyAttendance error", err)
                    emit(null to emptyList())
                }
        }

    /** The day whose sheet has arrived. A card is not recorded before that: it could cover what is already there. */
    private var openSheetDate: String? = null

    // --- CACHED ONE-TIME READ STATE FLOWS ---

    private val _workspaceSummary = MutableStateFlow<WorkspaceSummary?>(null)
    val workspaceSummary: StateFlow<WorkspaceSummary?> = _workspaceSummary.asStateFlow()

    private val _workspaceAggregates = MutableStateFlow<WorkspaceAggregates?>(null)
    val workspaceAggregates: StateFlow<WorkspaceAggregates?> = _workspaceAggregates.asStateFlow()

    private val _ownerWorkspacesState = MutableStateFlow<UiState<List<TeacherWorkspace>>>(UiState.Success(emptyList()))
    val ownerWorkspacesState: StateFlow<UiState<List<TeacherWorkspace>>> = _ownerWorkspacesState.asStateFlow()

    private val _allSupportTicketsState = MutableStateFlow<UiState<List<SupportTicket>>>(UiState.Success(emptyList()))
    val allSupportTicketsState: StateFlow<UiState<List<SupportTicket>>> = _allSupportTicketsState.asStateFlow()

    private val _mySupportTicketsState = MutableStateFlow<UiState<List<SupportTicket>>>(UiState.Success(emptyList()))
    val mySupportTicketsState: StateFlow<UiState<List<SupportTicket>>> = _mySupportTicketsState.asStateFlow()

    private val _teacherStudentsState = MutableStateFlow<UiState<List<Student>>>(UiState.Success(emptyList()))
    val teacherStudentsState: StateFlow<UiState<List<Student>>> = _teacherStudentsState.asStateFlow()

    private val _hasMoreStudents = MutableStateFlow(false)
    val hasMoreStudents: StateFlow<Boolean> = _hasMoreStudents.asStateFlow()

    private val _isLoadingMoreStudents = MutableStateFlow(false)
    val isLoadingMoreStudents: StateFlow<Boolean> = _isLoadingMoreStudents.asStateFlow()

    private val _serverSearchResults = MutableStateFlow<List<Student>>(emptyList())
    val serverSearchResults: StateFlow<List<Student>> = _serverSearchResults.asStateFlow()

    private val _isSearchingStudents = MutableStateFlow(false)
    val isSearchingStudents: StateFlow<Boolean> = _isSearchingStudents.asStateFlow()

    private val _teacherSubscriptionsState = MutableStateFlow<UiState<List<Subscription>>>(UiState.Success(emptyList()))
    val teacherSubscriptionsState: StateFlow<UiState<List<Subscription>>> = _teacherSubscriptionsState.asStateFlow()

    private val _monthlyAttendanceCache = MutableStateFlow<List<AttendanceRecord>>(emptyList())

    // Seamlessly merges cached monthly attendance sessions + live single-doc daily attendance
    val teacherAttendanceState: StateFlow<UiState<List<AttendanceRecord>>> = combine(
        _monthlyAttendanceCache,
        liveDailyAttendanceFlow
    ) { monthly, (sheetDate, liveDaily) ->
        openSheetDate = sheetDate
        val merged = LinkedHashMap<String, AttendanceRecord>(monthly.size + liveDaily.size)
        monthly.forEach { merged[it.id] = it }
        liveDaily.forEach { merged[it.id] = it }
        UiState.Success(merged.values.toList()) as UiState<List<AttendanceRecord>>
    }.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
        initialValue = UiState.Success(emptyList())
    )

    private val _workspaceAnnouncementsState = MutableStateFlow<UiState<List<GroupAnnouncement>>>(UiState.Success(emptyList()))
    val workspaceAnnouncementsState: StateFlow<UiState<List<GroupAnnouncement>>> = _workspaceAnnouncementsState.asStateFlow()

    private val _teacherStaffState = MutableStateFlow<UiState<List<StaffAccess>>>(UiState.Success(emptyList()))
    val teacherStaffState: StateFlow<UiState<List<StaffAccess>>> = _teacherStaffState.asStateFlow()

    private val _teacherAssistantInvitesState = MutableStateFlow<UiState<List<AssistantInvite>>>(UiState.Success(emptyList()))
    val teacherAssistantInvitesState: StateFlow<UiState<List<AssistantInvite>>> = _teacherAssistantInvitesState.asStateFlow()

    private val _linkedStudentsState = MutableStateFlow<UiState<List<Student>>>(UiState.Success(emptyList()))
    val linkedStudentsState: StateFlow<UiState<List<Student>>> = _linkedStudentsState.asStateFlow()

    private val _studentSubscriptionsState = MutableStateFlow<UiState<List<Subscription>>>(UiState.Success(emptyList()))
    val studentSubscriptionsState: StateFlow<UiState<List<Subscription>>> = _studentSubscriptionsState.asStateFlow()

    private val _studentAttendanceState = MutableStateFlow<UiState<List<AttendanceRecord>>>(UiState.Success(emptyList()))
    val studentAttendanceState: StateFlow<UiState<List<AttendanceRecord>>> = _studentAttendanceState.asStateFlow()

    private val _guardianStudentsState = MutableStateFlow<UiState<List<Student>>>(UiState.Loading)
    val guardianStudentsState: StateFlow<UiState<List<Student>>> = _guardianStudentsState.asStateFlow()

    private val _guardianSubscriptionsState = MutableStateFlow<UiState<List<Subscription>>>(UiState.Success(emptyList()))
    val guardianSubscriptionsState: StateFlow<UiState<List<Subscription>>> = _guardianSubscriptionsState.asStateFlow()

    private val _guardianAttendanceState = MutableStateFlow<UiState<List<AttendanceRecord>>>(UiState.Success(emptyList()))
    val guardianAttendanceState: StateFlow<UiState<List<AttendanceRecord>>> = _guardianAttendanceState.asStateFlow()

    private val _recipientAnnouncementsState = MutableStateFlow<UiState<List<GroupAnnouncement>>>(UiState.Success(emptyList()))
    val recipientAnnouncementsState: StateFlow<UiState<List<GroupAnnouncement>>> = _recipientAnnouncementsState.asStateFlow()

    private val _workspaceExamsState = MutableStateFlow<UiState<List<ExamResult>>>(UiState.Success(emptyList()))
    val workspaceExamsState: StateFlow<UiState<List<ExamResult>>> = _workspaceExamsState.asStateFlow()

    private val _workspaceSchedulesState = MutableStateFlow<UiState<List<ClassSchedule>>>(UiState.Success(emptyList()))
    val workspaceSchedulesState: StateFlow<UiState<List<ClassSchedule>>> = _workspaceSchedulesState.asStateFlow()

    private val _workspaceMaterialsState = MutableStateFlow<UiState<List<StudyMaterial>>>(UiState.Success(emptyList()))
    val workspaceMaterialsState: StateFlow<UiState<List<StudyMaterial>>> = _workspaceMaterialsState.asStateFlow()

    private val _studentExamsState = MutableStateFlow<UiState<List<ExamResult>>>(UiState.Success(emptyList()))
    val studentExamsState: StateFlow<UiState<List<ExamResult>>> = _studentExamsState.asStateFlow()

    private val _guardianExamsState = MutableStateFlow<UiState<List<ExamResult>>>(UiState.Success(emptyList()))
    val guardianExamsState: StateFlow<UiState<List<ExamResult>>> = _guardianExamsState.asStateFlow()

    private val _recipientSchedulesState = MutableStateFlow<UiState<List<ClassSchedule>>>(UiState.Success(emptyList()))
    val recipientSchedulesState: StateFlow<UiState<List<ClassSchedule>>> = _recipientSchedulesState.asStateFlow()

    private val _recipientMaterialsState = MutableStateFlow<UiState<List<StudyMaterial>>>(UiState.Success(emptyList()))
    val recipientMaterialsState: StateFlow<UiState<List<StudyMaterial>>> = _recipientMaterialsState.asStateFlow()

    private val _workspaceHomeworkSubmissionsState = MutableStateFlow<UiState<List<HomeworkSubmission>>>(UiState.Success(emptyList()))
    val workspaceHomeworkSubmissionsState: StateFlow<UiState<List<HomeworkSubmission>>> = _workspaceHomeworkSubmissionsState.asStateFlow()

    private val _studentHomeworkSubmissionsState = MutableStateFlow<UiState<List<HomeworkSubmission>>>(UiState.Success(emptyList()))
    val studentHomeworkSubmissionsState: StateFlow<UiState<List<HomeworkSubmission>>> = _studentHomeworkSubmissionsState.asStateFlow()

    private val _guardianHomeworkSubmissionsState = MutableStateFlow<UiState<List<HomeworkSubmission>>>(UiState.Success(emptyList()))
    val guardianHomeworkSubmissionsState: StateFlow<UiState<List<HomeworkSubmission>>> = _guardianHomeworkSubmissionsState.asStateFlow()

    private val _teacherExpensesState = MutableStateFlow<UiState<List<TeacherExpense>>>(UiState.Success(emptyList()))
    val teacherExpensesState: StateFlow<UiState<List<TeacherExpense>>> = _teacherExpensesState.asStateFlow()

    private val _isBusy = MutableStateFlow(false)
    val isBusy: StateFlow<Boolean> = _isBusy.asStateFlow()

    private val _isRefreshing = MutableStateFlow(false)
    val isRefreshing: StateFlow<Boolean> = _isRefreshing.asStateFlow()

    private val _snackbarMessage = MutableStateFlow<String?>(null)
    val snackbarMessage: StateFlow<String?> = _snackbarMessage.asStateFlow()

    init {
        // Role-gated one-time loader: ONLY fetches data belonging to the signed-in role!
        viewModelScope.launch {
            combine(
                profileState,
                myStaffAccessState,
                _inspectedWorkspace
            ) { profileUi, staffUi, inspected ->
                Triple(
                    (profileUi as? UiState.Success)?.data,
                    (staffUi as? UiState.Success)?.data,
                    inspected
                )
            }.distinctUntilChanged().collect { (profile, staff, inspected) ->
                if (profile == null) return@collect
                val mode = if (profile.modeEnum == AccountMode.PLATFORM_OWNER && !isPlatformOwnerAccount) {
                    AccountMode.TEACHER
                } else {
                    profile.modeEnum
                }
                when {
                    mode == AccountMode.PLATFORM_OWNER && inspected == null -> {
                        activeTeacherIdCache = null
                        loadOwnerConsoleData(forceRefresh = false)
                    }
                    mode == AccountMode.PLATFORM_OWNER && inspected != null && !inspected.ownerUid.isNullOrBlank() -> {
                        activeTeacherIdCache = inspected.ownerUid
                        loadWorkspaceCoreData(inspected.ownerUid, forceRefresh = false)
                    }
                    mode == AccountMode.TEACHER -> {
                        activeTeacherIdCache = currentUserId
                        loadWorkspaceCoreData(currentUserId, forceRefresh = false)
                    }
                    mode == AccountMode.ASSISTANT && staff != null && staff.active -> {
                        activeTeacherIdCache = staff.teacherId
                        loadWorkspaceCoreData(staff.teacherId, forceRefresh = false)
                    }
                    mode == AccountMode.STUDENT -> {
                        activeTeacherIdCache = null
                        loadStudentPortalData(forceRefresh = false)
                    }
                    mode == AccountMode.GUARDIAN -> {
                        activeTeacherIdCache = null
                        loadGuardianPortalData(forceRefresh = false)
                    }
                }
            }
        }
    }

    // --- ROLE-GATED CORE LOADERS (BOUNDED ONE-TIME READS + TTL CACHE) ---

    private fun loadOwnerConsoleData(forceRefresh: Boolean) {
        if (!isPlatformOwnerAccount) return
        viewModelScope.launch {
            if (!isFresh("owner_workspaces", forceRefresh)) {
                repository.fetchWorkspacesPage(pageSize = FaslyRepository.DEFAULT_PAGE_SIZE)
                    .onSuccess { page ->
                        _ownerWorkspacesState.value = UiState.Success(page.items)
                        markFresh("owner_workspaces")
                    }
                    .onFailure { _ownerWorkspacesState.value = UiState.Error(it.message ?: "تعذر تحميل مساحات المدرسين") }
            }
            if (!isFresh("owner_tickets", forceRefresh)) {
                extRepository.fetchAllSupportTickets()
                    .onSuccess { list ->
                        _allSupportTicketsState.value = UiState.Success(list)
                        markFresh("owner_tickets")
                    }
                    .onFailure { _allSupportTicketsState.value = UiState.Error(it.message ?: "تعذر تحميل التذاكر") }
            }
        }
    }

    private fun loadWorkspaceCoreData(teacherId: String, forceRefresh: Boolean) {
        val monthKey = _selectedMonthKey.value
        viewModelScope.launch {
            // 1. Single-read workspace summary + server-side count/sum aggregates
            val summaryKey = "ws_summary_${teacherId}_$monthKey"
            if (!isFresh(summaryKey, forceRefresh)) {
                repository.fetchWorkspaceSummary(teacherId).onSuccess { _workspaceSummary.value = it }
                repository.fetchWorkspaceAggregates(teacherId, monthKey).onSuccess { _workspaceAggregates.value = it }
                markFresh(summaryKey)
            }

            // 2. First page of students (cursor paginated, limit 25)
            val studentsKey = "ws_students_$teacherId"
            val staff = (myStaffAccessState.value as? UiState.Success)?.data
            val isAssistant = (profileState.value as? UiState.Success)?.data?.modeEnum == AccountMode.ASSISTANT
            val namesOnly = isAssistant && staff != null && StaffPermissions.namesOnly(StaffPermissions.granted(staff))
            val sameList = loadedStudentsTeacherId == teacherId && loadedNamesOnly == namesOnly
            if (namesOnly && (!sameList || !isFresh(studentsKey, forceRefresh))) {
                studentsLastSnapshot = null
                _hasMoreStudents.value = false
                try {
                    val names = AttendanceRoster.fetch()
                    loadedStudentsTeacherId = teacherId
                    loadedNamesOnly = true
                    _teacherStudentsState.value = UiState.Success(names)
                    markFresh(studentsKey)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    _snackbarMessage.value = "تعذر تحميل أسماء الطلاب. اتأكد من الإنترنت واعمل تحديث."
                    if (!sameList) _teacherStudentsState.value = UiState.Error(e.message ?: "تعذر تحميل قائمة الطلاب")
                }
            } else if (!namesOnly && (!sameList || !isFresh(studentsKey, forceRefresh))) {
                studentsLastSnapshot = null
                repository.fetchTeacherStudentsPage(teacherId, FaslyRepository.STUDENTS_PAGE_SIZE, null)
                    .onSuccess { page ->
                        loadedStudentsTeacherId = teacherId
                        loadedNamesOnly = false
                        studentsLastSnapshot = page.lastSnapshot
                        _hasMoreStudents.value = page.hasMore
                        _teacherStudentsState.value = UiState.Success(page.items)
                        markFresh(studentsKey)
                    }
                    .onFailure { _teacherStudentsState.value = UiState.Error(it.message ?: "تعذر تحميل قائمة الطلاب") }
            }

            // 3. Subscriptions strictly for the active monthKey (limit 50)
            if (!namesOnly) loadSubscriptionsForMonth(teacherId, monthKey, forceRefresh)

            // 4. Grouped monthly attendance sessions (max 31 docs/month instead of 15,000!)
            loadMonthlyAttendance(teacherId, monthKey, forceRefresh)
        }
    }

    private suspend fun loadSubscriptionsForMonth(teacherId: String, monthKey: String, forceRefresh: Boolean) {
        val key = "ws_subs_${teacherId}_$monthKey"
        if (isFresh(key, forceRefresh)) return
        repository.fetchTeacherSubscriptionsForMonth(teacherId, monthKey)
            .onSuccess { list ->
                _teacherSubscriptionsState.value = UiState.Success(list)
                markFresh(key)
            }
            .onFailure { _teacherSubscriptionsState.value = UiState.Error(it.message ?: "تعذر تحميل الاشتراكات") }
    }

    private suspend fun loadMonthlyAttendance(teacherId: String, monthKey: String, forceRefresh: Boolean) {
        val key = "ws_att_${teacherId}_$monthKey"
        if (isFresh(key, forceRefresh)) return
        repository.fetchTeacherMonthlyAttendance(teacherId, monthKey)
            .onSuccess { list ->
                _monthlyAttendanceCache.value = list
                markFresh(key)
            }
    }

    private fun loadStudentPortalData(forceRefresh: Boolean) {
        viewModelScope.launch {
            val key = "student_portal_$currentUserId"
            if (isFresh(key, forceRefresh)) return@launch
            repository.fetchLinkedStudents(currentUserId).onSuccess { _linkedStudentsState.value = UiState.Success(it) }
            repository.fetchStudentSubscriptions(currentUserId).onSuccess { _studentSubscriptionsState.value = UiState.Success(it) }
            repository.fetchStudentAttendance(currentUserId).onSuccess { _studentAttendanceState.value = UiState.Success(it) }
            extRepository.fetchRecipientAnnouncements(currentUserId).onSuccess { _recipientAnnouncementsState.value = UiState.Success(it) }
            academicRepository.fetchStudentExams(currentUserId).onSuccess { _studentExamsState.value = UiState.Success(it) }
            academicRepository.fetchRecipientSchedules(currentUserId).onSuccess { _recipientSchedulesState.value = UiState.Success(it) }
            academicRepository.fetchRecipientMaterials(currentUserId).onSuccess { _recipientMaterialsState.value = UiState.Success(it) }
            academicRepository.fetchStudentHomeworkSubmissions(currentUserId).onSuccess { _studentHomeworkSubmissionsState.value = UiState.Success(it) }
            markFresh(key)
        }
    }

    /**
     * A parent reads student_dashboards only: one read per child instead of one per payment, grade and attendance entry.
     * [waitForNewChild]: the server writes the new child's copy a moment after the link, so it is asked for again.
     */
    private fun loadGuardianPortalData(forceRefresh: Boolean, waitForNewChild: Boolean = false) {
        viewModelScope.launch {
            val key = "guardian_portal_$currentUserId"
            if (isFresh(key, forceRefresh)) return@launch
            val knownChildren = (_guardianStudentsState.value as? UiState.Success)?.data?.size ?: 0
            var result = studentCloudRepository.fetchGuardianDashboards(currentUserId)
            var retries = if (waitForNewChild) GUARDIAN_LINK_RETRIES else 0
            while (retries-- > 0 && (result.getOrNull()?.size ?: 0) <= knownChildren) {
                delay(GUARDIAN_LINK_RETRY_MS)
                result = studentCloudRepository.fetchGuardianDashboards(currentUserId)
            }
            val dashboards = result.getOrElse {
                if (_guardianStudentsState.value !is UiState.Success) {
                    _guardianStudentsState.value = UiState.Error("تعذر تحميل بيانات أبنائك. راجع الإنترنت وحاول تاني.")
                }
                return@launch
            }
            val data = GuardianPortalMapper.fromDashboards(dashboards)
            _guardianStudentsState.value = UiState.Success(data.children)
            _guardianAttendanceState.value = UiState.Success(data.attendance)
            _guardianSubscriptionsState.value = UiState.Success(data.subscriptions)
            _guardianExamsState.value = UiState.Success(data.exams)
            val agendas = data.children.filter { it.statusEnum == StudentStatus.ACTIVE }
                .map { child -> async { child to studentCloudRepository.getStudentAgenda(child.id) } }
                .awaitAll()
            val agenda = GuardianPortalMapper.fromAgendas(agendas)
            _recipientSchedulesState.value = UiState.Success(agenda.schedules)
            _recipientMaterialsState.value = UiState.Success(agenda.materials)
            _recipientAnnouncementsState.value = UiState.Success(agenda.announcements)
            markFresh(key)
        }
    }

    // --- ON-DEMAND LAZY LOADERS FOR SECONDARY SHEETS (0 READS UNTIL OPENED) ---

    fun ensureWorkspaceAnnouncementsLoaded(forceRefresh: Boolean = false) {
        val tId = activeTeacherIdCache ?: return
        val key = "ws_ann_$tId"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            extRepository.fetchTeacherAnnouncements(tId).onSuccess {
                _workspaceAnnouncementsState.value = UiState.Success(it)
                markFresh(key)
            }
        }
    }

    fun ensureWorkspaceStaffLoaded(forceRefresh: Boolean = false) {
        val tId = activeTeacherIdCache ?: return
        val profileMode = (profileState.value as? UiState.Success)?.data?.modeEnum
        if (profileMode == AccountMode.ASSISTANT) return
        val key = "ws_staff_$tId"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            extRepository.fetchTeacherStaff(tId).onSuccess { _teacherStaffState.value = UiState.Success(it) }
            extRepository.fetchTeacherAssistantInvites(tId).onSuccess { _teacherAssistantInvitesState.value = UiState.Success(it) }
            markFresh(key)
        }
    }

    fun ensureWorkspaceExamsLoaded(forceRefresh: Boolean = false) {
        val tId = activeTeacherIdCache ?: return
        val key = "ws_exams_$tId"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            academicRepository.fetchWorkspaceExams(tId).onSuccess {
                _workspaceExamsState.value = UiState.Success(it)
                markFresh(key)
            }
        }
    }

    fun ensureWorkspaceSchedulesLoaded(forceRefresh: Boolean = false) {
        val tId = activeTeacherIdCache ?: return
        val key = "ws_schedules_$tId"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            academicRepository.fetchWorkspaceSchedules(tId).onSuccess {
                _workspaceSchedulesState.value = UiState.Success(it)
                markFresh(key)
            }
        }
    }

    private val _sessionChanges = MutableStateFlow<List<SessionChange>>(emptyList())
    val sessionChanges: StateFlow<List<SessionChange>> = _sessionChanges.asStateFlow()

    /** The timetable with its cancelled and extra classes, for the strip above the attendance sheet. */
    fun ensureDayClassesLoaded() {
        val tId = activeTeacherIdCache ?: return
        if (!isFresh("ws_schedules_$tId", maxAgeMs = TIMETABLE_STALE_TIME_MS)) ensureWorkspaceSchedulesLoaded(forceRefresh = true)
        val key = "ws_session_changes_$tId"
        if (isFresh(key, maxAgeMs = TIMETABLE_STALE_TIME_MS)) return
        markFresh(key)
        viewModelScope.launch { _sessionChanges.value = teacherCloudRepository.fetchSessionChanges(tId) }
    }

    /** A class was cancelled or added: the next look at the attendance sheet reads the changes again. */
    fun forgetSessionChanges() {
        lastFetchedAt.keys.removeAll { it.startsWith("ws_session_changes_") }
    }

    fun ensureWorkspaceMaterialsAndHomeworkLoaded(forceRefresh: Boolean = false) {
        val tId = activeTeacherIdCache ?: return
        val key = "ws_materials_$tId"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            academicRepository.fetchWorkspaceMaterials(tId).onSuccess { _workspaceMaterialsState.value = UiState.Success(it) }
            academicRepository.fetchWorkspaceHomeworkSubmissions(tId).onSuccess { _workspaceHomeworkSubmissionsState.value = UiState.Success(it) }
            markFresh(key)
        }
    }

    fun ensureTeacherExpensesLoaded(forceRefresh: Boolean = false) {
        val tId = activeTeacherIdCache ?: return
        val profileMode = (profileState.value as? UiState.Success)?.data?.modeEnum
        if (profileMode == AccountMode.ASSISTANT) return
        val monthKey = _selectedMonthKey.value
        val key = "ws_expenses_${tId}_$monthKey"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            academicRepository.fetchTeacherExpensesForMonth(tId, monthKey).onSuccess {
                _teacherExpensesState.value = UiState.Success(it)
                markFresh(key)
            }
        }
    }

    fun ensureMySupportTicketsLoaded(forceRefresh: Boolean = false) {
        val key = "my_tickets_$currentUserId"
        if (isFresh(key, forceRefresh)) return
        viewModelScope.launch {
            extRepository.fetchMySupportTickets(currentUserId).onSuccess {
                _mySupportTicketsState.value = UiState.Success(it)
                markFresh(key)
            }
        }
    }

    // --- CURSOR-BASED PAGINATION & DEBOUNCED PREFIX SEARCH ---

    /** Attendance needs every student: a list that stops at the first page would hide a part of the class. */
    fun ensureAllStudentsLoaded() {
        if (!_hasMoreStudents.value || loadingAllStudents) return
        viewModelScope.launch {
            loadingAllStudents = true
            try {
                while (_hasMoreStudents.value) {
                    val tId = activeTeacherIdCache ?: break
                    val cursor = studentsLastSnapshot ?: break
                    val page = repository.fetchTeacherStudentsPage(tId, FaslyRepository.ALL_STUDENTS_PAGE_SIZE, cursor).getOrElse {
                        _snackbarMessage.value = "تعذر تحميل باقي الطلاب"
                        null
                    } ?: break
                    // the list was started again, or another workspace was opened, while this page was on its way
                    if (studentsLastSnapshot !== cursor || activeTeacherIdCache != tId) continue
                    val existing = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
                    val known = existing.map { it.id }.toSet()
                    _teacherStudentsState.value = UiState.Success(existing + page.items.filter { it.id !in known })
                    studentsLastSnapshot = page.lastSnapshot ?: cursor
                    _hasMoreStudents.value = page.hasMore
                }
            } finally {
                loadingAllStudents = false
            }
        }
    }

    private var loadingAllStudents = false

    fun loadMoreStudents() {
        val tId = activeTeacherIdCache ?: return
        val cursor = studentsLastSnapshot ?: return
        if (!_hasMoreStudents.value || _isLoadingMoreStudents.value) return
        viewModelScope.launch {
            _isLoadingMoreStudents.value = true
            repository.fetchTeacherStudentsPage(tId, FaslyRepository.STUDENTS_PAGE_SIZE, cursor)
                .onSuccess { page ->
                    val existing = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
                    val existingIds = existing.map { it.id }.toSet()
                    val merged = existing + page.items.filter { it.id !in existingIds }
                    _teacherStudentsState.value = UiState.Success(merged)
                    studentsLastSnapshot = page.lastSnapshot ?: cursor
                    _hasMoreStudents.value = page.hasMore
                }
                .onFailure {
                    _snackbarMessage.value = it.localizedMessage ?: "تعذر تحميل المزيد من الطلاب"
                }
            _isLoadingMoreStudents.value = false
        }
    }

    /**
     * Triggered AFTER 450ms UI debounce and ONLY when query length >= 2 characters.
     * Fires bounded server-side prefix query (limit 25) and never queries on every keystroke.
     */
    fun searchStudentsServerSide(debouncedQuery: String) {
        val clean = debouncedQuery.trim()
        serverSearchJob?.cancel()
        if (clean.length < 2) {
            _serverSearchResults.value = emptyList()
            _isSearchingStudents.value = false
            return
        }
        val tId = activeTeacherIdCache ?: return
        // If all students are already loaded locally (no more pages), avoid hitting server completely!
        if (!_hasMoreStudents.value) {
            _serverSearchResults.value = emptyList()
            _isSearchingStudents.value = false
            return
        }
        serverSearchJob = viewModelScope.launch {
            _isSearchingStudents.value = true
            repository.searchTeacherStudentsByPrefix(tId, clean, FaslyRepository.STUDENTS_PAGE_SIZE)
                .onSuccess { matches -> _serverSearchResults.value = matches }
                .onFailure { _serverSearchResults.value = emptyList() }
            _isSearchingStudents.value = false
        }
    }

    // --- MANUAL REFRESH ---

    fun refreshActiveView() {
        viewModelScope.launch {
            _isRefreshing.value = true
            lastFetchedAt.clear()
            val profile = (profileState.value as? UiState.Success)?.data
            val inspected = _inspectedWorkspace.value
            val tId = activeTeacherIdCache
            when {
                tId != null -> loadWorkspaceCoreData(tId, forceRefresh = true)
                isPlatformOwnerAccount && inspected == null && profile?.modeEnum == AccountMode.PLATFORM_OWNER ->
                    loadOwnerConsoleData(forceRefresh = true)
                profile?.modeEnum == AccountMode.STUDENT -> loadStudentPortalData(forceRefresh = true)
                profile?.modeEnum == AccountMode.GUARDIAN -> loadGuardianPortalData(forceRefresh = true)
            }
            _isRefreshing.value = false
            _snackbarMessage.value = "تم تحديث البيانات بنجاح"
        }
    }

    fun reloadGuardianPortal(afterLinking: Boolean = false) {
        if (_guardianStudentsState.value is UiState.Error) _guardianStudentsState.value = UiState.Loading
        loadGuardianPortalData(forceRefresh = true, waitForNewChild = afterLinking)
    }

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
        val nextMonth = ArabicDateHelper.shiftMonthKey(_selectedMonthKey.value, deltaMonths)
        _selectedMonthKey.value = nextMonth
        val tId = activeTeacherIdCache ?: return
        viewModelScope.launch {
            loadSubscriptionsForMonth(tId, nextMonth, forceRefresh = false)
            loadMonthlyAttendance(tId, nextMonth, forceRefresh = false)
            repository.fetchWorkspaceAggregates(tId, nextMonth).onSuccess { _workspaceAggregates.value = it }
            val profileMode = (profileState.value as? UiState.Success)?.data?.modeEnum
            if (profileMode != AccountMode.ASSISTANT) {
                ensureTeacherExpensesLoaded(forceRefresh = false)
            }
        }
    }

    fun saveInitialProfile(
        displayName: String,
        mode: AccountMode,
        subject: String?,
        workspaceCode: String? = null
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = when {
                mode == AccountMode.TEACHER && !workspaceCode.isNullOrBlank() ->
                    repository.activateTeacherWorkspace(workspaceCode).map { Unit }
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
            lastFetchedAt.clear()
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

    // --- PLATFORM OWNER ACTIONS (WITH LOCAL CACHE PATCHING) ---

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
                val cur = (_ownerWorkspacesState.value as? UiState.Success)?.data.orEmpty()
                _ownerWorkspacesState.value = UiState.Success(listOf(ws) + cur)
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
                val nextStatus = if (workspace.statusEnum == com.nexora.edu.data.WorkspaceStatus.ACTIVE) {
                    com.nexora.edu.data.WorkspaceStatus.SUSPENDED.name
                } else {
                    com.nexora.edu.data.WorkspaceStatus.ACTIVE.name
                }
                val cur = (_ownerWorkspacesState.value as? UiState.Success)?.data.orEmpty()
                _ownerWorkspacesState.value = UiState.Success(
                    cur.map { if (it.workspaceCode == workspace.workspaceCode) it.copy(status = nextStatus) else it }
                )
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

    private val _createdAssistant = MutableStateFlow<CreatedAssistant?>(null)
    /** Sign-in details of the assistant just added. Kept here so turning the phone does not lose the password. */
    val createdAssistant: StateFlow<CreatedAssistant?> = _createdAssistant.asStateFlow()

    fun createAssistantAccount(teacherId: String, teacherName: String, input: NewAssistant, onError: (String) -> Unit) {
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            val result = extRepository.createAssistantAccount(teacherId, teacherName, input)
            _isBusy.value = false
            result.onSuccess {
                _createdAssistant.value = it
                ensureWorkspaceStaffLoaded(forceRefresh = true)
            }.onFailure {
                onError(
                    when {
                        it is FirebaseFirestoreException && it.code == FirebaseFirestoreException.Code.UNAVAILABLE -> "تعذر الاتصال بالإنترنت، أعد المحاولة."
                        it is FirebaseFirestoreException -> "تعذر إنشاء حساب المساعد، أعد المحاولة."
                        else -> it.localizedMessage ?: "تعذر إنشاء حساب المساعد"
                    }
                )
            }
        }
    }

    fun clearCreatedAssistant() {
        _createdAssistant.value = null
    }

    fun setStaffPermission(staff: StaffAccess, permission: StaffPermission, on: Boolean) =
        saveStaff(staff, { extRepository.setStaffPermission(staff.assistantUid, permission, on) }) { StaffPermissions.with(it, permission, on) }

    fun setStaffActive(staff: StaffAccess, active: Boolean) =
        saveStaff(staff, { extRepository.setStaffActive(staff, active) }) { it.copy(active = active) }

    private fun saveStaff(staff: StaffAccess, save: suspend () -> Result<Unit>, change: (StaffAccess) -> StaffAccess) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = save()
            _isBusy.value = false
            result.onSuccess {
                val cur = (_teacherStaffState.value as? UiState.Success)?.data.orEmpty()
                _teacherStaffState.value = UiState.Success(cur.map { if (it.assistantUid == staff.assistantUid) change(it) else it })
                _snackbarMessage.value = "تم تحديث صلاحيات المساعد ${staff.assistantName}"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تحديث صلاحيات المساعد"
            }
        }
    }

    fun deleteAssistantInvite(invite: AssistantInvite) {
        viewModelScope.launch {
            extRepository.deleteAssistantInvite(invite).onSuccess {
                val cur = (_teacherAssistantInvitesState.value as? UiState.Success)?.data.orEmpty()
                _teacherAssistantInvitesState.value = UiState.Success(
                    cur.filterNot { it.assistantCode == invite.assistantCode }
                )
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
            result.onSuccess { created ->
                val cur = (_workspaceAnnouncementsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceAnnouncementsState.value = UiState.Success(listOf(created) + cur)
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
                val cur = (_workspaceAnnouncementsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceAnnouncementsState.value = UiState.Success(cur.filterNot { it.id == announcementId })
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
        /** The earlier day whose sheet is being filled in, or null for today. */
        scanDate: String?,
        recordedBy: RecordedBy,
        /** The class being recorded. Without it, a student of several groups is asked about through [onPickGroup]. */
        groupName: String?,
        onPickGroup: (student: Student, groups: List<String>) -> Unit,
        onResult: (success: Boolean, message: String) -> Unit
    ) {
        val parsed = QrCodeHelper.parseStudentQrPayload(rawQr)
        if (parsed == null) {
            onResult(false, "كود QR غير صالح أو لا يخص تطبيق Nexora Edu.")
            return
        }
        if (parsed.teacherId != null && parsed.teacherId != workspaceTeacherId) {
            onResult(false, "عذراً: هذا الطالب يتبع لمساحة معلم آخر (العزل التام مفعّل).")
            return
        }
        val hits = QrCodeHelper.studentsOf(parsed, workspaceTeacherId, students)
        if (hits.isEmpty() && _hasMoreStudents.value) {
            onResult(false, "لسه بنحمّل باقي الطلاب. امسح الكارت تاني بعد لحظات.")
            return
        }
        if (hits.isEmpty() && loadedNamesOnly) {
            // a student added after the names were loaded
            if (_isBusy.value) return
            viewModelScope.launch {
                _isBusy.value = true
                val found = try {
                    AttendanceRoster.fetch(parsed)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    null
                } finally {
                    _isBusy.value = false
                }
                when {
                    found == null -> onResult(false, "تعذر البحث عن الكارت. اتأكد من الإنترنت وامسحه تاني.")
                    QrCodeHelper.studentsOf(parsed, workspaceTeacherId, found).isEmpty() ->
                        onResult(false, "عذراً: لم يتم العثور على هذا الطالب داخل مساحتك (بطاقة غير تابعة لك).")
                    else -> {
                        val known = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
                        val all = known.filter { k -> found.none { it.id == k.id } } + found
                        _teacherStudentsState.value = UiState.Success(all)
                        handleQrScanAttendance(rawQr, workspaceTeacherId, all, scanDate, recordedBy, groupName, onPickGroup, onResult)
                    }
                }
            }
            return
        }
        if (hits.size > 1) {
            onResult(false, "البطاقة دي على أكتر من سجل عندك. راجع السجلين واربط الصح أو احذف المكرر، وبعدها سجّل الحضور.")
            return
        }
        val matched = hits.firstOrNull()
        if (matched == null) {
            onResult(false, "عذراً: لم يتم العثور على هذا الطالب داخل مساحتك (بطاقة غير تابعة لك).")
            return
        }

        if (matched.statusEnum == StudentStatus.INACTIVE) {
            onResult(false, "${matched.fullName} موقوف عندك. رجّعه من صفحته الأول.")
            return
        }
        val rows = AttendanceSlots.rows(listOf(matched))
        val row = rows.firstOrNull { it.student.groupName == groupName } ?: rows.singleOrNull()
        if (row == null) {
            onPickGroup(matched, rows.map { it.student.groupName })
            return
        }
        // read at the moment of the scan: the scanner can stay open past midnight
        val todayKey = ArabicDateHelper.todayDateKey()
        val day = scanDate ?: todayKey
        if (openSheetDate != day) {
            _selectedDateKey.value = day
            onResult(false, "لسه بنفتح كشف اليوم. امسح الكارت تاني بعد لحظات.")
            return
        }
        val sheet = (teacherAttendanceState.value as? UiState.Success)?.data.orEmpty()
        val existing = AttendanceSlots.find(sheet.associateBy { it.id }, row, day)
        val action = com.nexora.edu.util.AttendanceRules.decideQrAction(existing, System.currentTimeMillis(), isToday = day == todayKey)

        when (action) {
            com.nexora.edu.util.AttendanceRules.QrScanAction.DuplicateRecentlyCheckedIn -> {
                onResult(true, "تم تسجيل حضور ${matched.fullName} بالفعل")
                return
            }
            com.nexora.edu.util.AttendanceRules.QrScanAction.AlreadyCheckedOut -> {
                val msg = "تم تسجيل حضور وانصراف ${matched.fullName} اليوم مسبقاً (${existing?.checkInTime} - ${existing?.checkOutTime})"
                _snackbarMessage.value = msg
                onResult(true, msg)
                return
            }
            com.nexora.edu.util.AttendanceRules.QrScanAction.CheckIn,
            com.nexora.edu.util.AttendanceRules.QrScanAction.CheckOut -> Unit
        }

        viewModelScope.launch {
            _isBusy.value = true
            val res = if (action == com.nexora.edu.util.AttendanceRules.QrScanAction.CheckIn) {
                repository.recordTeacherAttendance(
                    student = row.student,
                    groupId = row.groupId,
                    dateKey = day,
                    status = AttendanceStatus.PRESENT,
                    existingRecord = existing,
                    notes = "تسجيل عبر مسح QR",
                    recordedBy = recordedBy,
                    viaQr = true,
                    onSyncRejected = { stuName, _ ->
                        _snackbarMessage.value = "تعذرت مزامنة حضور الطالب $stuName، يرجى إعادة المحاولة"
                    }
                ).map { rec ->
                    patchLocalAttendanceCache(rec)
                    "تم تسجيل حضور ${matched.fullName} (${row.student.groupName}) " +
                        if (day == todayKey) "الساعة ${ArabicDateHelper.currentTimeLabel()}" else "في كشف ${ArabicDateHelper.formatDateArabic(day)}"
                }
            } else {
                repository.recordTeacherCheckOut(
                    student = row.student,
                    dateKey = day,
                    existingRecord = existing,
                    recordedBy = recordedBy,
                    viaQr = true,
                    onSyncRejected = { stuName, _ ->
                        _snackbarMessage.value = "تعذرت مزامنة انصراف الطالب $stuName، يرجى إعادة المحاولة"
                    }
                ).map { rec ->
                    patchLocalAttendanceCache(rec)
                    "تم تسجيل انصراف ${matched.fullName} الساعة ${ArabicDateHelper.currentTimeLabel()}"
                }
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
            result.onSuccess { ticket ->
                val cur = (_mySupportTicketsState.value as? UiState.Success)?.data.orEmpty()
                _mySupportTicketsState.value = UiState.Success(listOf(ticket) + cur)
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
                val cur = (_allSupportTicketsState.value as? UiState.Success)?.data.orEmpty()
                _allSupportTicketsState.value = UiState.Success(
                    cur.map {
                        if (it.id == ticketId) it.copy(status = newStatus.name, ownerReply = ownerReply.trim())
                        else it
                    }
                )
                _snackbarMessage.value = "تم تحديث التذكرة وإرسال الرد بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ الرد"
            }
        }
    }

    // --- TEACHER / ASSISTANT STUDENT ACTIONS (OPTIMISTIC LOCAL CACHE UPDATES) ---

    fun addStudent(
        teacherId: String,
        teacherName: String,
        subject: String? = null,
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
                subject = subject,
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
                val cur = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
                _teacherStudentsState.value = UiState.Success((cur + student).sortedBy { it.fullName })
                _workspaceSummary.value = _workspaceSummary.value?.let {
                    it.copy(
                        totalStudents = it.totalStudents + 1L,
                        activeStudents = it.activeStudents + 1L,
                        totalExpectedMonthlyFee = it.totalExpectedMonthlyFee + student.monthlyFee
                    )
                }
                _workspaceAggregates.value = _workspaceAggregates.value?.let {
                    it.copy(
                        totalStudentsCount = it.totalStudentsCount + 1L,
                        activeStudentsCount = it.activeStudentsCount + 1L
                    )
                }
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
            result.onSuccess { updated ->
                val cur = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
                _teacherStudentsState.value = UiState.Success(
                    cur.map { if (it.id == updated.id) updated else it }.sortedBy { it.fullName }
                )
                _snackbarMessage.value = "تم تحديث بيانات الطالب المشفرة بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تحديث بيانات الطالب"
            }
        }
    }

    /** Groups or fee changed on the server: the lists on screen follow without reading them again. */
    fun applyStudentUpdate(updated: Student) {
        fun List<Student>.patched() = map { if (it.id == updated.id) updated else it }
        val cur = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
        val previousFee = (cur + _serverSearchResults.value).firstOrNull { it.id == updated.id }?.monthlyFee ?: updated.monthlyFee
        _teacherStudentsState.value = UiState.Success(cur.patched())
        _serverSearchResults.value = _serverSearchResults.value.patched()
        if (previousFee == updated.monthlyFee) return

        if (updated.statusEnum == StudentStatus.ACTIVE) {
            _workspaceSummary.value = _workspaceSummary.value?.let {
                it.copy(totalExpectedMonthlyFee = (it.totalExpectedMonthlyFee + updated.monthlyFee - previousFee).coerceAtLeast(0.0))
            }
        }
        val thisMonth = ParityUtils.cairoCurrentMonthKey()
        val subs = (_teacherSubscriptionsState.value as? UiState.Success)?.data ?: return
        _teacherSubscriptionsState.value = UiState.Success(
            subs.map { if (it.studentId == updated.id && it.monthKey == thisMonth) PaymentRules.withNewFee(it, updated.monthlyFee) else it }
        )
    }

    fun deleteStudent(student: Student, onSuccess: () -> Unit = {}) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.deleteStudent(student)
            _isBusy.value = false
            result.onSuccess {
                val cur = (_teacherStudentsState.value as? UiState.Success)?.data.orEmpty()
                _teacherStudentsState.value = UiState.Success(cur.filterNot { it.id == student.id })
                _workspaceSummary.value = _workspaceSummary.value?.let {
                    it.copy(
                        totalStudents = (it.totalStudents - 1L).coerceAtLeast(0L),
                        activeStudents = (it.activeStudents - 1L).coerceAtLeast(0L),
                        totalExpectedMonthlyFee = (it.totalExpectedMonthlyFee - student.monthlyFee).coerceAtLeast(0.0)
                    )
                }
                _workspaceAggregates.value = _workspaceAggregates.value?.let {
                    it.copy(
                        totalStudentsCount = (it.totalStudentsCount - 1L).coerceAtLeast(0L),
                        activeStudentsCount = (it.activeStudentsCount - 1L).coerceAtLeast(0L)
                    )
                }
                _snackbarMessage.value = "تم حذف ملف الطالب ${student.fullName}"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف الطالب"
            }
        }
    }

    private fun patchLocalAttendanceCache(record: AttendanceRecord) {
        val current = _monthlyAttendanceCache.value
        val updated = current.filterNot { it.id == record.id } + record
        _monthlyAttendanceCache.value = updated
    }

    fun recordTeacherAttendance(
        student: Student,
        groupId: String?,
        dateKey: String,
        status: AttendanceStatus,
        existingRecord: AttendanceRecord?,
        recordedBy: RecordedBy = RecordedBy.TEACHER
    ) {
        viewModelScope.launch {
            val result = repository.recordTeacherAttendance(
                student = student,
                groupId = groupId,
                dateKey = dateKey,
                status = status,
                existingRecord = existingRecord,
                recordedBy = recordedBy,
                onSyncRejected = { name, _ -> _snackbarMessage.value = "حضور $name ما اتسجلش، حاول تاني" }
            )
            result.onSuccess { rec ->
                patchLocalAttendanceCache(rec)
            }.onFailure {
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
            val result = repository.recordTeacherCheckOut(
                student = student,
                dateKey = dateKey,
                existingRecord = existingRecord,
                recordedBy = recordedBy,
                onSyncRejected = { name, _ -> _snackbarMessage.value = "انصراف $name ما اتسجلش، حاول تاني" }
            )
            result.onSuccess { rec ->
                patchLocalAttendanceCache(rec)
                _snackbarMessage.value = "تم تسجيل انصراف ${student.fullName}"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسجيل الانصراف"
            }
        }
    }

    fun markAllPresent(rows: List<AttendanceRow>, dateKey: String, recordedBy: RecordedBy = RecordedBy.TEACHER) {
        if (rows.isEmpty()) {
            _snackbarMessage.value = "تم تسجيل حضور جميع الطلاب في هذا اليوم بالفعل"
            return
        }
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            val result = repository.markPresent(rows, dateKey, recordedBy)
            _isBusy.value = false
            val ids = result.saved.map { it.id }.toSet()
            _monthlyAttendanceCache.value = _monthlyAttendanceCache.value.filterNot { it.id in ids } + result.saved
            _snackbarMessage.value = when {
                result.failed == 0 -> "تم تسجيل حضور ${result.saved.size} طالب بنجاح"
                result.saved.isEmpty() -> "الحضور الجماعي ما اتسجلش. حاول تاني."
                else -> "اتسجل ${result.saved.size}، و${result.failed} لسه. اضغط الزرار تاني يكمّل الباقي."
            }
        }
    }

    fun saveSubscriptionPayment(
        student: Student,
        monthKey: String,
        deal: PaymentRules.Deal,
        paymentMethod: PaymentMethod,
        paidDateLabel: String?,
        notes: String?,
        existingSubscription: Subscription?
    ) = changeCharge(existingSubscription, monthKey, "تم حفظ اشتراك ${student.fullName}", "تعذر حفظ الاشتراك") {
        repository.saveSubscriptionPayment(
            student = student,
            monthKey = monthKey,
            deal = deal,
            paymentMethod = paymentMethod,
            paidDateLabel = paidDateLabel,
            notes = notes,
            existingSubscription = existingSubscription
        )
    }

    fun saveChargeDiscount(student: Student, monthKey: String, deal: PaymentRules.Deal, existing: Subscription?) =
        changeCharge(existing, monthKey, "تم حفظ الخصم", "تعذر حفظ الخصم") {
            repository.saveChargeDiscount(student, monthKey, deal, existing)
        }

    fun cancelPayment(charge: Subscription, reason: String) =
        changeCharge(charge, charge.monthKey, "تم إلغاء الدفعة، والاشتراك رجع غير مدفوع", "تعذر إلغاء الدفعة") {
            repository.cancelPayment(charge, reason)
        }

    /** Runs one change to a month's charge, then shows it in the list and in the month's income without reading again. */
    private fun changeCharge(
        before: Subscription?,
        monthKey: String,
        done: String,
        failed: String,
        work: suspend () -> Result<Subscription>
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val result = work()
            _isBusy.value = false
            result.onSuccess { saved ->
                val cur = (_teacherSubscriptionsState.value as? UiState.Success)?.data.orEmpty()
                _teacherSubscriptionsState.value = UiState.Success(cur.filterNot { it.id == saved.id } + saved)
                val delta = saved.paidAmount - (before?.paidAmount ?: 0.0)
                if (monthKey == _selectedMonthKey.value && delta != 0.0) {
                    _workspaceAggregates.value = _workspaceAggregates.value?.let {
                        it.copy(monthlyCollectedSum = (it.monthlyCollectedSum + delta).coerceAtLeast(0.0))
                    }
                }
                _snackbarMessage.value = done
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: failed
            }
        }
    }

    private val syncedStudentIds = mutableSetOf<String>()

    fun syncLinkedRecords(
        students: List<Student>,
        subscriptions: List<Subscription>,
        attendance: List<AttendanceRecord>
    ) {
        val linkedStudents = students.filter { (it.linked || it.guardianLinked) && it.id !in syncedStudentIds }
        if (linkedStudents.isEmpty()) return
        viewModelScope.launch {
            linkedStudents.forEach { student ->
                syncedStudentIds.add(student.id)
                repository.syncLinkedStudentRecords(student, subscriptions, attendance)
                academicRepository.syncAcademicRecipientsForStudent(student, students)
            }
        }
    }

    // --- EXAMS, WEEKLY SCHEDULES & STUDY MATERIALS ACTIONS ---

    fun addExamResult(
        teacherId: String,
        student: Student,
        examTitle: String,
        score: Double,
        maxScore: Double,
        examDateLabel: String,
        notes: String?,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val res = academicRepository.addExamResult(
                teacherId = teacherId,
                student = student,
                examTitle = examTitle,
                score = score,
                maxScore = maxScore,
                examDateLabel = examDateLabel,
                notes = notes
            )
            _isBusy.value = false
            res.onSuccess { created ->
                val cur = (_workspaceExamsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceExamsState.value = UiState.Success(listOf(created) + cur)
                _snackbarMessage.value = "تم تسجيل درجة ${student.fullName} في $examTitle"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ درجة الامتحان"
            }
        }
    }

    fun deleteExamResult(resultId: String) {
        viewModelScope.launch {
            academicRepository.deleteExamResult(resultId).onSuccess {
                val cur = (_workspaceExamsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceExamsState.value = UiState.Success(cur.filterNot { it.id == resultId })
                _snackbarMessage.value = "تم حذف درجة الامتحان"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف درجة الامتحان"
            }
        }
    }

    fun addClassSchedule(
        teacherId: String,
        teacherName: String,
        groupName: String,
        dayOfWeek: DayOfWeekKey,
        startTime: String,
        endTime: String?,
        location: String?,
        notes: String?,
        studentsInWorkspace: List<Student>,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val res = academicRepository.addClassSchedule(
                teacherId = teacherId,
                teacherName = teacherName,
                groupName = groupName,
                dayOfWeek = dayOfWeek,
                startTime = startTime,
                endTime = endTime,
                location = location,
                notes = notes,
                studentsInWorkspace = studentsInWorkspace
            )
            _isBusy.value = false
            res.onSuccess { created ->
                val cur = (_workspaceSchedulesState.value as? UiState.Success)?.data.orEmpty()
                _workspaceSchedulesState.value = UiState.Success(
                    (cur + created).sortedWith(compareBy<ClassSchedule> { it.dayEnum.sortOrder }.thenBy { it.startTime })
                )
                _snackbarMessage.value = "تمت إضافة موعد حصة $groupName يوم ${dayOfWeek.arabicLabel}"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر إضافة موعد الحصة"
            }
        }
    }

    fun deleteClassSchedule(scheduleId: String) {
        viewModelScope.launch {
            academicRepository.deleteClassSchedule(scheduleId).onSuccess {
                val cur = (_workspaceSchedulesState.value as? UiState.Success)?.data.orEmpty()
                _workspaceSchedulesState.value = UiState.Success(cur.filterNot { it.id == scheduleId })
                _snackbarMessage.value = "تم حذف موعد الحصة من الجدول"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف موعد الحصة"
            }
        }
    }

    fun addStudyMaterial(
        teacherId: String,
        teacherName: String,
        groupName: String,
        materialType: MaterialType,
        title: String,
        description: String?,
        resourceUrl: String?,
        file: Uri?,
        dueDateLabel: String?,
        studentsInWorkspace: List<Student>,
        onDone: (error: String?) -> Unit
    ) {
        if (_isBusy.value) return
        viewModelScope.launch {
            _isBusy.value = true
            val res = academicRepository.addStudyMaterial(
                teacherId = teacherId,
                teacherName = teacherName,
                groupName = groupName,
                materialType = materialType,
                title = title,
                description = description,
                resourceUrl = resourceUrl,
                file = file,
                dueDateLabel = dueDateLabel,
                studentsInWorkspace = studentsInWorkspace
            )
            _isBusy.value = false
            res.onSuccess { created ->
                val cur = (_workspaceMaterialsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceMaterialsState.value = UiState.Success(listOf(created) + cur)
                _snackbarMessage.value = "تم نشر ${materialType.arabicLabel} لمجموعة $groupName"
                onDone(null)
            }.onFailure {
                val message = if (it is FirebaseFirestoreException) "تعذر نشر المحتوى الدراسي، أعد المحاولة." else it.localizedMessage ?: "تعذر نشر المحتوى الدراسي"
                // also here: the form may have been closed while the file was going up
                _snackbarMessage.value = message
                onDone(message)
            }
        }
    }

    fun deleteStudyMaterial(materialId: String) {
        viewModelScope.launch {
            academicRepository.deleteStudyMaterial(materialId).onSuccess {
                val cur = (_workspaceMaterialsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceMaterialsState.value = UiState.Success(cur.filterNot { it.id == materialId })
                _snackbarMessage.value = "تم حذف المحتوى الدراسي"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف المحتوى"
            }
        }
    }

    // --- HOMEWORK SUBMISSIONS & GRADING ACTIONS ---

    fun submitStudentHomework(
        student: Student,
        material: StudyMaterial,
        submissionNote: String?,
        submissionUrl: String?,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val res = academicRepository.submitStudentHomework(
                student = student,
                material = material,
                submissionNote = submissionNote,
                submissionUrl = submissionUrl
            )
            _isBusy.value = false
            res.onSuccess {
                loadStudentPortalData(forceRefresh = true)
                _snackbarMessage.value = "تم تسليم واجب (${material.title}) بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسليم الواجب"
            }
        }
    }

    fun gradeHomeworkSubmission(
        submissionId: String,
        status: HomeworkStatus,
        score: Double?,
        teacherFeedback: String?,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val res = academicRepository.gradeHomeworkSubmission(
                submissionId = submissionId,
                status = status,
                score = score,
                teacherFeedback = teacherFeedback
            )
            _isBusy.value = false
            res.onSuccess {
                val cur = (_workspaceHomeworkSubmissionsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceHomeworkSubmissionsState.value = UiState.Success(
                    cur.map {
                        if (it.id == submissionId) {
                            it.copy(status = status.name, score = score, teacherFeedback = teacherFeedback?.trim())
                        } else it
                    }
                )
                _snackbarMessage.value = "تم حفظ تقييم الواجب بنجاح"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ تقييم الواجب"
            }
        }
    }

    fun deleteHomeworkSubmission(submissionId: String) {
        viewModelScope.launch {
            academicRepository.deleteHomeworkSubmission(submissionId).onSuccess {
                val cur = (_workspaceHomeworkSubmissionsState.value as? UiState.Success)?.data.orEmpty()
                _workspaceHomeworkSubmissionsState.value = UiState.Success(cur.filterNot { it.id == submissionId })
                _snackbarMessage.value = "تم حذف تسليم الواجب"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف التسليم"
            }
        }
    }

    // --- TEACHER PRIVATE EXPENSES ACTIONS ---

    fun addTeacherExpense(
        teacherId: String,
        monthKey: String,
        category: ExpenseCategory,
        title: String,
        amount: Double,
        currency: String,
        expenseDateLabel: String,
        notes: String?,
        onSuccess: () -> Unit = {}
    ) {
        viewModelScope.launch {
            _isBusy.value = true
            val res = academicRepository.addTeacherExpense(
                teacherId = teacherId,
                monthKey = monthKey,
                category = category,
                title = title,
                amount = amount,
                currency = currency,
                expenseDateLabel = expenseDateLabel,
                notes = notes
            )
            _isBusy.value = false
            res.onSuccess { created ->
                val cur = (_teacherExpensesState.value as? UiState.Success)?.data.orEmpty()
                _teacherExpensesState.value = UiState.Success(listOf(created) + cur)
                _snackbarMessage.value = "تم تسجيل المصروف ($title) في الدفتر المالي"
                onSuccess()
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حفظ المصروف"
            }
        }
    }

    fun deleteTeacherExpense(expenseId: String) {
        viewModelScope.launch {
            academicRepository.deleteTeacherExpense(expenseId).onSuccess {
                val cur = (_teacherExpensesState.value as? UiState.Success)?.data.orEmpty()
                _teacherExpensesState.value = UiState.Success(cur.filterNot { it.id == expenseId })
                _snackbarMessage.value = "تم حذف بند المصروف"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر حذف المصروف"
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
                loadStudentPortalData(forceRefresh = true)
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
                loadGuardianPortalData(forceRefresh = true, waitForNewChild = true)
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
                loadStudentPortalData(forceRefresh = true)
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
                loadStudentPortalData(forceRefresh = true)
                _snackbarMessage.value = "تم تسجيل انصرافك بنجاح"
            }.onFailure {
                _snackbarMessage.value = it.localizedMessage ?: "تعذر تسجيل الانصراف"
            }
        }
    }

    private companion object {
        const val TAG = "FaslyVM"
        const val STOP_TIMEOUT_MILLIS = 5000L
        const val CACHE_STALE_TIME_MS = 120_000L // 2 minutes client-side stale-time
        const val TIMETABLE_STALE_TIME_MS = 600_000L // as on the teacher site
        const val GUARDIAN_LINK_RETRIES = 4
        const val GUARDIAN_LINK_RETRY_MS = 2_000L
    }
}
