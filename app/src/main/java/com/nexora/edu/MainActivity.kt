package com.nexora.edu

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.FamilyRestroom
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.HowToReg
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import com.nexora.edu.auth.authStateFlow
import com.nexora.edu.auth.signOutFromGoogle
import com.nexora.edu.data.AcademicRepository
import com.nexora.edu.data.AccountMode
import com.nexora.edu.data.FaslyRepository
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.RecordedBy
import com.nexora.edu.data.Student
import com.nexora.edu.data.TeacherWorkspace
import com.nexora.edu.data.UserProfile
import com.nexora.edu.data.WorkspaceExtensionRepository
import com.nexora.edu.ui.AccountSettingsDialog
import com.nexora.edu.ui.AssistantActivationScreen
import com.nexora.edu.ui.AuthScreen
import com.nexora.edu.ui.CreateTeacherWorkspaceDialog
import com.nexora.edu.ui.EmptyStateCard
import com.nexora.edu.ui.ExamsAndGradesSheet
import com.nexora.edu.ui.FinanceLedgerSheet
import com.nexora.edu.ui.GroupAnnouncementsSheet
import com.nexora.edu.ui.GuardianPortalOverviewTab
import com.nexora.edu.ui.LeaderboardSheet
import com.nexora.edu.ui.PlatformOwnerConsoleScreen
import com.nexora.edu.ui.QrAttendanceScannerDialog
import com.nexora.edu.ui.RoleSelectionScreen
import com.nexora.edu.ui.SmartAlertsSheet
import com.nexora.edu.ui.StudentAttendanceTab
import com.nexora.edu.ui.StudentDetailSheet
import com.nexora.edu.ui.StudentFormDialog
import com.nexora.edu.ui.StudentOverviewTab
import com.nexora.edu.ui.StudentSubscriptionsTab
import com.nexora.edu.ui.StudyMaterialsSheet
import com.nexora.edu.ui.SupportCenterSheet
import com.nexora.edu.ui.TeacherAssistantsSheet
import com.nexora.edu.ui.TeacherAttendanceTab
import com.nexora.edu.ui.TeacherDashboardTab
import com.nexora.edu.ui.TeacherStudentsTab
import com.nexora.edu.ui.TeacherSubscriptionsTab
import com.nexora.edu.ui.WeeklyScheduleSheet
import com.nexora.edu.ui.WorkspaceCreatedShareDialog
import com.nexora.edu.ui.theme.FaslyTheme
import com.nexora.edu.ui.theme.StatusWarningBg
import com.nexora.edu.ui.theme.StatusWarningFg
import com.nexora.edu.util.ExcelExportHelper
import com.nexora.edu.util.PdfExportHelper
import com.nexora.edu.viewmodel.FaslyViewModel
import com.nexora.edu.viewmodel.UiState
import com.google.firebase.Firebase
import com.google.firebase.auth.auth

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val prefs = getSharedPreferences("nexora_ui_prefs", MODE_PRIVATE)
        val initialPref = prefs.getInt("dark_mode_pref", -1)
        setContent {
            val systemDark = isSystemInDarkTheme()
            var themePref by remember { mutableIntStateOf(initialPref) }
            val isDark = when (themePref) {
                1 -> true
                0 -> false
                else -> systemDark
            }
            FaslyTheme(darkTheme = isDark) {
                AppContent(
                    isDarkTheme = isDark,
                    onToggleDarkMode = {
                        val nextDark = !isDark
                        themePref = if (nextDark) 1 else 0
                        prefs.edit().putInt("dark_mode_pref", themePref).apply()
                    }
                )
            }
        }
    }
}

@Composable
fun AppContent(
    isDarkTheme: Boolean,
    onToggleDarkMode: () -> Unit
) {
    val auth = remember { Firebase.auth }
    val currentUser by auth.authStateFlow().collectAsStateWithLifecycle(initialValue = auth.currentUser)
    val user = currentUser

    if (user == null) {
        AuthScreen(onAuthSuccess = {})
    } else {
        val uid = user.uid
        val displayName = user.displayName.orEmpty()
        val email = user.email.orEmpty()
        key(uid) {
            AuthenticatedFaslyRoot(
                currentUserId = uid,
                defaultDisplayName = displayName,
                userEmail = email,
                isDarkTheme = isDarkTheme,
                onToggleDarkMode = onToggleDarkMode
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AuthenticatedFaslyRoot(
    currentUserId: String,
    defaultDisplayName: String,
    userEmail: String,
    isDarkTheme: Boolean,
    onToggleDarkMode: () -> Unit
) {
    val viewModel: FaslyViewModel = viewModel(
        key = currentUserId,
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY]) {
                    "APPLICATION_KEY missing from CreationExtras"
                }
                val db = FirestoreProvider.getInstance(app)
                FaslyViewModel(
                    repository = FaslyRepository(db),
                    extRepository = WorkspaceExtensionRepository(db),
                    academicRepository = AcademicRepository(db),
                    currentUserId = currentUserId,
                    defaultDisplayName = defaultDisplayName,
                    userEmail = userEmail
                )
            }
        }
    )

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember(context) { CredentialManager.create(context) }

    val profileState by viewModel.profileState.collectAsStateWithLifecycle()
    val isBusy by viewModel.isBusy.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(snackbarMessage) {
        snackbarMessage?.let { msg ->
            snackbarHostState.showSnackbar(msg)
            viewModel.consumeSnackbar()
        }
    }

    when (val state = profileState) {
        UiState.Loading -> {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier.fillMaxSize()
            ) {
                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
            }
        }
        is UiState.Error -> {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .fillMaxSize()
                    .padding(24.dp)
            ) {
                EmptyStateCard(
                    icon = Icons.Filled.AccountCircle,
                    title = "تعذر تحميل بيانات الحساب",
                    subtitle = state.message,
                    actionLabel = stringResource(R.string.action_sign_out),
                    onAction = { signOutFromGoogle(credentialManager, scope) }
                )
            }
        }
        is UiState.Success -> {
            val profile = state.data
            if (profile == null) {
                RoleSelectionScreen(
                    initialName = defaultDisplayName,
                    isPlatformOwner = viewModel.isPlatformOwnerAccount,
                    isBusy = isBusy,
                    onCompleteSetup = { name, mode, subject, workspaceCode ->
                        viewModel.saveInitialProfile(
                            displayName = name,
                            mode = mode,
                            subject = subject,
                            workspaceCode = workspaceCode
                        )
                    }
                )
            } else {
                FaslyMainScaffold(
                    profile = profile,
                    userEmail = userEmail,
                    viewModel = viewModel,
                    snackbarHostState = snackbarHostState,
                    isDarkTheme = isDarkTheme,
                    onToggleDarkMode = onToggleDarkMode,
                    onSignOut = { signOutFromGoogle(credentialManager, scope) }
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FaslyMainScaffold(
    profile: UserProfile,
    userEmail: String,
    viewModel: FaslyViewModel,
    snackbarHostState: SnackbarHostState,
    isDarkTheme: Boolean,
    onToggleDarkMode: () -> Unit,
    onSignOut: () -> Unit
) {
    val activeMode = if (profile.modeEnum == AccountMode.PLATFORM_OWNER && !viewModel.isPlatformOwnerAccount) {
        AccountMode.TEACHER
    } else {
        profile.modeEnum
    }

    var teacherTab by rememberSaveable { mutableIntStateOf(0) }
    var studentTab by rememberSaveable { mutableIntStateOf(0) }
    var guardianTab by rememberSaveable { mutableIntStateOf(0) }

    var showAccountDialog by remember { mutableStateOf(false) }
    var showCreateWorkspaceDialog by remember { mutableStateOf(false) }
    var newlyCreatedWorkspace by remember { mutableStateOf<TeacherWorkspace?>(null) }

    var showAddStudentDialog by remember { mutableStateOf(false) }
    var editingStudent by remember { mutableStateOf<Student?>(null) }
    var selectedStudentForSheet by remember { mutableStateOf<Student?>(null) }

    val context = LocalContext.current
    var showQrScannerDialog by remember { mutableStateOf(false) }
    var lastQrScanResult by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var showGroupAnnouncementsSheet by remember { mutableStateOf(false) }
    var showAssistantsSheet by remember { mutableStateOf(false) }
    var showSupportSheet by remember { mutableStateOf(false) }
    var showExamsSheet by remember { mutableStateOf(false) }
    var showScheduleSheet by remember { mutableStateOf(false) }
    var showMaterialsSheet by remember { mutableStateOf(false) }
    var showSmartAlertsSheet by remember { mutableStateOf(false) }
    var showLeaderboardSheet by remember { mutableStateOf(false) }
    var showFinanceSheet by remember { mutableStateOf(false) }

    val ownerWorkspacesState by viewModel.ownerWorkspacesState.collectAsStateWithLifecycle()
    val allSupportTicketsState by viewModel.allSupportTicketsState.collectAsStateWithLifecycle()
    val mySupportTicketsState by viewModel.mySupportTicketsState.collectAsStateWithLifecycle()
    val myStaffAccessState by viewModel.myStaffAccessState.collectAsStateWithLifecycle()
    val inspectedWorkspace by viewModel.inspectedWorkspace.collectAsStateWithLifecycle()

    val teacherStudentsState by viewModel.teacherStudentsState.collectAsStateWithLifecycle()
    val teacherSubsState by viewModel.teacherSubscriptionsState.collectAsStateWithLifecycle()
    val teacherAttState by viewModel.teacherAttendanceState.collectAsStateWithLifecycle()
    val workspaceAnnouncementsState by viewModel.workspaceAnnouncementsState.collectAsStateWithLifecycle()
    val teacherStaffState by viewModel.teacherStaffState.collectAsStateWithLifecycle()
    val teacherAssistantInvitesState by viewModel.teacherAssistantInvitesState.collectAsStateWithLifecycle()

    val linkedStudentsState by viewModel.linkedStudentsState.collectAsStateWithLifecycle()
    val studentSubsState by viewModel.studentSubscriptionsState.collectAsStateWithLifecycle()
    val studentAttState by viewModel.studentAttendanceState.collectAsStateWithLifecycle()

    val guardianStudentsState by viewModel.guardianStudentsState.collectAsStateWithLifecycle()
    val guardianSubsState by viewModel.guardianSubscriptionsState.collectAsStateWithLifecycle()
    val guardianAttState by viewModel.guardianAttendanceState.collectAsStateWithLifecycle()
    val recipientAnnouncementsState by viewModel.recipientAnnouncementsState.collectAsStateWithLifecycle()

    val workspaceExamsState by viewModel.workspaceExamsState.collectAsStateWithLifecycle()
    val workspaceSchedulesState by viewModel.workspaceSchedulesState.collectAsStateWithLifecycle()
    val workspaceMaterialsState by viewModel.workspaceMaterialsState.collectAsStateWithLifecycle()
    val studentExamsState by viewModel.studentExamsState.collectAsStateWithLifecycle()
    val guardianExamsState by viewModel.guardianExamsState.collectAsStateWithLifecycle()
    val recipientSchedulesState by viewModel.recipientSchedulesState.collectAsStateWithLifecycle()
    val recipientMaterialsState by viewModel.recipientMaterialsState.collectAsStateWithLifecycle()

    val workspaceHomeworkState by viewModel.workspaceHomeworkSubmissionsState.collectAsStateWithLifecycle()
    val studentHomeworkState by viewModel.studentHomeworkSubmissionsState.collectAsStateWithLifecycle()
    val guardianHomeworkState by viewModel.guardianHomeworkSubmissionsState.collectAsStateWithLifecycle()
    val teacherExpensesState by viewModel.teacherExpensesState.collectAsStateWithLifecycle()

    val selectedDateKey by viewModel.selectedDateKey.collectAsStateWithLifecycle()
    val selectedMonthKey by viewModel.selectedMonthKey.collectAsStateWithLifecycle()
    val isBusy by viewModel.isBusy.collectAsStateWithLifecycle()
    val isRefreshing by viewModel.isRefreshing.collectAsStateWithLifecycle()

    val workspaceSummary by viewModel.workspaceSummary.collectAsStateWithLifecycle()
    val workspaceAggregates by viewModel.workspaceAggregates.collectAsStateWithLifecycle()
    val hasMoreStudents by viewModel.hasMoreStudents.collectAsStateWithLifecycle()
    val isLoadingMoreStudents by viewModel.isLoadingMoreStudents.collectAsStateWithLifecycle()
    val serverSearchResults by viewModel.serverSearchResults.collectAsStateWithLifecycle()
    val isSearchingStudents by viewModel.isSearchingStudents.collectAsStateWithLifecycle()

    val ownerWorkspaces = (ownerWorkspacesState as? UiState.Success)?.data ?: emptyList()
    val allSupportTickets = (allSupportTicketsState as? UiState.Success)?.data ?: emptyList()
    val mySupportTickets = (mySupportTicketsState as? UiState.Success)?.data ?: emptyList()
    val myStaffAccess = (myStaffAccessState as? UiState.Success)?.data

    val teacherStudents = (teacherStudentsState as? UiState.Success)?.data ?: emptyList()
    val teacherSubs = (teacherSubsState as? UiState.Success)?.data ?: emptyList()
    val teacherAttendance = (teacherAttState as? UiState.Success)?.data ?: emptyList()
    val workspaceAnnouncements = (workspaceAnnouncementsState as? UiState.Success)?.data ?: emptyList()
    val teacherStaffList = (teacherStaffState as? UiState.Success)?.data ?: emptyList()
    val teacherAssistantInvites = (teacherAssistantInvitesState as? UiState.Success)?.data ?: emptyList()

    val linkedStudents = (linkedStudentsState as? UiState.Success)?.data ?: emptyList()
    val studentSubs = (studentSubsState as? UiState.Success)?.data ?: emptyList()
    val studentAttendance = (studentAttState as? UiState.Success)?.data ?: emptyList()

    val guardianStudents = (guardianStudentsState as? UiState.Success)?.data ?: emptyList()
    val guardianSubs = (guardianSubsState as? UiState.Success)?.data ?: emptyList()
    val guardianAttendance = (guardianAttState as? UiState.Success)?.data ?: emptyList()
    val recipientAnnouncements = (recipientAnnouncementsState as? UiState.Success)?.data ?: emptyList()

    val workspaceExams = (workspaceExamsState as? UiState.Success)?.data ?: emptyList()
    val workspaceSchedules = (workspaceSchedulesState as? UiState.Success)?.data ?: emptyList()
    val workspaceMaterials = (workspaceMaterialsState as? UiState.Success)?.data ?: emptyList()
    val studentExams = (studentExamsState as? UiState.Success)?.data ?: emptyList()
    val guardianExams = (guardianExamsState as? UiState.Success)?.data ?: emptyList()
    val recipientSchedules = (recipientSchedulesState as? UiState.Success)?.data ?: emptyList()
    val recipientMaterials = (recipientMaterialsState as? UiState.Success)?.data ?: emptyList()

    val workspaceHomeworkSubmissions = (workspaceHomeworkState as? UiState.Success)?.data ?: emptyList()
    val studentHomeworkSubmissions = (studentHomeworkState as? UiState.Success)?.data ?: emptyList()
    val guardianHomeworkSubmissions = (guardianHomeworkState as? UiState.Success)?.data ?: emptyList()
    val teacherExpenses = (teacherExpensesState as? UiState.Success)?.data ?: emptyList()

    // Determine effective workspace context & RBAC permissions
    val currentInspected = inspectedWorkspace
    val isOwnerInspecting = activeMode == AccountMode.PLATFORM_OWNER &&
        currentInspected != null && !currentInspected.ownerUid.isNullOrBlank()
    val isActiveAssistant = activeMode == AccountMode.ASSISTANT &&
        myStaffAccess != null && myStaffAccess.active
    val isWorkspaceShell = activeMode == AccountMode.TEACHER || isActiveAssistant || isOwnerInspecting

    val activeWorkspaceTeacherId = when {
        isOwnerInspecting -> currentInspected!!.ownerUid!!
        isActiveAssistant -> myStaffAccess!!.teacherId
        else -> viewModel.currentUserId
    }
    val activeWorkspaceTeacherName = when {
        isOwnerInspecting -> currentInspected!!.teacherName
        isActiveAssistant -> myStaffAccess!!.teacherName
        else -> profile.displayName
    }
    val activeWorkspaceSubject = when {
        isOwnerInspecting -> currentInspected?.subject
        else -> profile.subject
    }

    val canScanQr = !isActiveAssistant || (myStaffAccess?.canScanQr == true)
    val canManageStudents = !isActiveAssistant || (myStaffAccess?.canManageStudents == true)
    val canManageSubscriptions = !isActiveAssistant || (myStaffAccess?.canManageSubscriptions == true)
    val canSendGroupMessages = !isActiveAssistant || (myStaffAccess?.canSendGroupMessages == true)
    val canManageAssistants = !isActiveAssistant
    val effectiveRecordedBy = if (isActiveAssistant) RecordedBy.ASSISTANT else RecordedBy.TEACHER

    // Automatically sync studentUid and guardianUid onto pre-existing subscriptions/attendance once linked
    LaunchedEffect(activeMode, isOwnerInspecting, teacherStudents, teacherSubs.size, teacherAttendance.size) {
        if ((activeMode == AccountMode.TEACHER || isOwnerInspecting) &&
            teacherStudents.any { it.linked || it.guardianLinked }
        ) {
            viewModel.syncLinkedRecords(teacherStudents, teacherSubs, teacherAttendance)
        }
    }

    // Handle Back button cleanly
    when {
        isOwnerInspecting -> BackHandler { viewModel.stopInspectingWorkspace() }
        isWorkspaceShell && teacherTab != 0 -> BackHandler { teacherTab = 0 }
        activeMode == AccountMode.STUDENT && studentTab != 0 -> BackHandler { studentTab = 0 }
        activeMode == AccountMode.GUARDIAN && guardianTab != 0 -> BackHandler { guardianTab = 0 }
    }

    val topTitle = when {
        isOwnerInspecting -> "دعم: أ. ${currentInspected!!.teacherName}"
        activeMode == AccountMode.PLATFORM_OWNER -> stringResource(R.string.nav_owner_console)
        isWorkspaceShell -> when (teacherTab) {
            0 -> stringResource(R.string.app_name)
            1 -> stringResource(R.string.nav_students)
            2 -> stringResource(R.string.attendance_title)
            else -> stringResource(R.string.subscriptions_title)
        }
        activeMode == AccountMode.ASSISTANT -> "بوابة مساعد المعلم"
        activeMode == AccountMode.STUDENT -> when (studentTab) {
            0 -> stringResource(R.string.nav_student_card)
            1 -> stringResource(R.string.nav_student_attendance)
            else -> stringResource(R.string.nav_student_subscriptions)
        }
        else -> when (guardianTab) {
            0 -> stringResource(R.string.nav_guardian_children)
            1 -> stringResource(R.string.nav_guardian_attendance)
            else -> stringResource(R.string.nav_guardian_subscriptions)
        }
    }

    val modeSubtitle = when {
        isOwnerInspecting -> "تحكم مالك المنصة للدعم • ${currentInspected!!.workspaceCode}"
        activeMode == AccountMode.PLATFORM_OWNER -> "مالك المنصة • تطبيق + ويب"
        isActiveAssistant -> "مساعد للأستاذ ${myStaffAccess!!.teacherName} • تطبيق + ويب"
        activeMode == AccountMode.ASSISTANT -> "مساعد معلم • بانتظار التفعيل"
        activeMode == AccountMode.TEACHER -> "مساحة المعلم المعزولة • تطبيق + ويب"
        activeMode == AccountMode.STUDENT -> "بوابة الطالب • تطبيق فقط"
        else -> "بوابة ولي الأمر • تطبيق فقط"
    }

    if (showExamsSheet && isWorkspaceShell) {
        ExamsAndGradesSheet(
            students = teacherStudents,
            exams = workspaceExams,
            canAdd = canManageStudents,
            canDelete = canManageAssistants,
            isBusy = isBusy,
            onAddExam = { stu, title, score, maxScore, dateLabel, notes ->
                viewModel.addExamResult(
                    teacherId = activeWorkspaceTeacherId,
                    student = stu,
                    examTitle = title,
                    score = score,
                    maxScore = maxScore,
                    examDateLabel = dateLabel,
                    notes = notes
                )
            },
            onDeleteExam = { id -> viewModel.deleteExamResult(id) },
            onBack = { showExamsSheet = false }
        )
        return
    }

    if (showScheduleSheet && isWorkspaceShell) {
        WeeklyScheduleSheet(
            students = teacherStudents,
            schedules = workspaceSchedules,
            canAdd = canManageStudents,
            canDelete = canManageAssistants,
            isBusy = isBusy,
            onAddSchedule = { group, day, start, end, location, notes ->
                viewModel.addClassSchedule(
                    teacherId = activeWorkspaceTeacherId,
                    teacherName = activeWorkspaceTeacherName,
                    groupName = group,
                    dayOfWeek = day,
                    startTime = start,
                    endTime = end,
                    location = location,
                    notes = notes,
                    studentsInWorkspace = teacherStudents
                )
            },
            onDeleteSchedule = { id -> viewModel.deleteClassSchedule(id) },
            onBack = { showScheduleSheet = false }
        )
        return
    }

    if (showMaterialsSheet && isWorkspaceShell) {
        StudyMaterialsSheet(
            students = teacherStudents,
            materials = workspaceMaterials,
            submissions = workspaceHomeworkSubmissions,
            canAdd = canManageStudents || canSendGroupMessages,
            canDelete = canManageAssistants,
            isBusy = isBusy,
            onAddMaterial = { group, type, title, desc, url, due ->
                viewModel.addStudyMaterial(
                    teacherId = activeWorkspaceTeacherId,
                    teacherName = activeWorkspaceTeacherName,
                    groupName = group,
                    materialType = type,
                    title = title,
                    description = desc,
                    resourceUrl = url,
                    dueDateLabel = due,
                    studentsInWorkspace = teacherStudents
                )
            },
            onDeleteMaterial = { id -> viewModel.deleteStudyMaterial(id) },
            onGradeSubmission = { subId, status, score, feedback ->
                viewModel.gradeHomeworkSubmission(subId, status, score, feedback)
            },
            onDeleteSubmission = { subId -> viewModel.deleteHomeworkSubmission(subId) },
            onBack = { showMaterialsSheet = false }
        )
        return
    }

    if (showSmartAlertsSheet && isWorkspaceShell) {
        SmartAlertsSheet(
            students = teacherStudents,
            attendance = teacherAttendance,
            subscriptions = teacherSubs,
            teacherName = activeWorkspaceTeacherName,
            onBack = { showSmartAlertsSheet = false }
        )
        return
    }

    if (showLeaderboardSheet && isWorkspaceShell) {
        LeaderboardSheet(
            students = teacherStudents,
            attendance = teacherAttendance,
            exams = workspaceExams,
            submissions = workspaceHomeworkSubmissions,
            teacherName = activeWorkspaceTeacherName,
            onBack = { showLeaderboardSheet = false }
        )
        return
    }

    if (showFinanceSheet && isWorkspaceShell && canManageAssistants) {
        FinanceLedgerSheet(
            subscriptions = teacherSubs,
            expenses = teacherExpenses,
            selectedMonthKey = selectedMonthKey,
            isBusy = isBusy,
            onShiftMonth = { viewModel.shiftSelectedMonth(it) },
            onAddExpense = { monthKey, cat, title, amount, currency, dateLabel, notes ->
                viewModel.addTeacherExpense(
                    teacherId = activeWorkspaceTeacherId,
                    monthKey = monthKey,
                    category = cat,
                    title = title,
                    amount = amount,
                    currency = currency,
                    expenseDateLabel = dateLabel,
                    notes = notes
                )
            },
            onDeleteExpense = { expId -> viewModel.deleteTeacherExpense(expId) },
            onExportFinancePdf = { monthKey, collected, monthExpenses, currency ->
                PdfExportHelper.exportMonthlyFinancePdf(
                    context = context,
                    teacherName = activeWorkspaceTeacherName,
                    monthKey = monthKey,
                    collectedAmount = collected,
                    expenses = monthExpenses,
                    currency = currency
                ).onFailure {
                    viewModel.showMessage("تعذر تصدير التقرير المالي PDF")
                }
            },
            onBack = { showFinanceSheet = false }
        )
        return
    }

    Scaffold(
        contentWindowInsets = WindowInsets.safeDrawing,
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        topBar = {
            val isDashboardHeroTop = isWorkspaceShell && teacherTab == 0
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = topTitle,
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.ExtraBold,
                            color = when {
                                isDashboardHeroTop && !isDarkTheme -> androidx.compose.ui.graphics.Color.White
                                else -> MaterialTheme.colorScheme.onSurface
                            }
                        )
                        Text(
                            text = modeSubtitle,
                            style = MaterialTheme.typography.labelSmall,
                            color = when {
                                isDashboardHeroTop && !isDarkTheme -> androidx.compose.ui.graphics.Color(0xFFD1FAE5)
                                else -> MaterialTheme.colorScheme.primary
                            }
                        )
                    }
                },
                actions = {
                    val actionIconTint = if (isDashboardHeroTop && !isDarkTheme) {
                        androidx.compose.ui.graphics.Color.White
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    }
                    val primaryActionTint = if (isDashboardHeroTop && !isDarkTheme) {
                        androidx.compose.ui.graphics.Color.White
                    } else {
                        MaterialTheme.colorScheme.primary
                    }
                    IconButton(
                        onClick = { viewModel.refreshActiveView() },
                        enabled = !isRefreshing,
                        modifier = Modifier.testTag("manual_refresh_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Refresh,
                            contentDescription = "تحديث البيانات",
                            tint = actionIconTint
                        )
                    }
                    IconButton(
                        onClick = onToggleDarkMode,
                        modifier = Modifier.testTag("toggle_theme_mode_button")
                    ) {
                        Icon(
                            imageVector = if (isDarkTheme) Icons.Filled.LightMode else Icons.Filled.DarkMode,
                            contentDescription = if (isDarkTheme) "التبديل للوضع الفاتح" else "التبديل للوضع الداكن",
                            tint = primaryActionTint
                        )
                    }
                    if (activeMode != AccountMode.PLATFORM_OWNER) {
                        IconButton(
                            onClick = {
                                viewModel.ensureMySupportTicketsLoaded()
                                showSupportSheet = true
                            },
                            modifier = Modifier.testTag("open_support_center_button")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.SupportAgent,
                                contentDescription = "الدعم الفني",
                                tint = actionIconTint
                            )
                        }
                    }
                    IconButton(
                        onClick = { showAccountDialog = true },
                        modifier = Modifier.testTag("account_settings_button")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.AccountCircle,
                            contentDescription = stringResource(R.string.cd_account_menu),
                            tint = primaryActionTint
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = when {
                        isDashboardHeroTop && !isDarkTheme -> com.nexora.edu.ui.theme.NexoraEmerald
                        isDashboardHeroTop && isDarkTheme -> MaterialTheme.colorScheme.surfaceContainerLowest
                        else -> MaterialTheme.colorScheme.surfaceContainerLowest
                    }
                )
            )
        },
        floatingActionButton = {
            if (activeMode == AccountMode.PLATFORM_OWNER && !isOwnerInspecting) {
                FloatingActionButton(
                    onClick = { showCreateWorkspaceDialog = true },
                    containerColor = MaterialTheme.colorScheme.primary,
                    contentColor = MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.testTag("fab_create_workspace")
                ) {
                    Icon(
                        imageVector = Icons.Filled.Add,
                        contentDescription = stringResource(R.string.owner_create_workspace)
                    )
                }
            }
        },
        bottomBar = {
            if (isWorkspaceShell || activeMode == AccountMode.STUDENT || activeMode == AccountMode.GUARDIAN) {
                Column {
                    HorizontalDivider(
                        thickness = 1.dp,
                        color = MaterialTheme.colorScheme.outlineVariant
                    )
                    NavigationBar(
                        windowInsets = WindowInsets.navigationBars,
                        containerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                        tonalElevation = 0.dp
                    ) {
                    when {
                        isWorkspaceShell -> {
                            val navColors = NavigationBarItemDefaults.colors(
                                selectedIconColor = MaterialTheme.colorScheme.primary,
                                selectedTextColor = MaterialTheme.colorScheme.primary,
                                indicatorColor = MaterialTheme.colorScheme.primaryContainer
                            )
                            val firstItems = listOf(
                                Triple(stringResource(R.string.nav_dashboard), Icons.Filled.Dashboard, Icons.Outlined.Dashboard),
                                Triple(stringResource(R.string.nav_students), Icons.Filled.Groups, Icons.Outlined.Groups)
                            )
                            firstItems.forEachIndexed { idx, (label, selectedIcon, unselectedIcon) ->
                                NavigationBarItem(
                                    selected = teacherTab == idx,
                                    onClick = { teacherTab = idx },
                                    icon = {
                                        Icon(
                                            imageVector = if (teacherTab == idx) selectedIcon else unselectedIcon,
                                            contentDescription = label
                                        )
                                    },
                                    label = { Text(label, maxLines = 1) },
                                    colors = navColors,
                                    modifier = Modifier.testTag("teacher_nav_$idx")
                                )
                            }

                            // Center NexoraEDU Glowing '+' Quick Action Button
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .weight(0.9f)
                                    .padding(vertical = 6.dp)
                            ) {
                                Surface(
                                    onClick = {
                                        when {
                                            canManageStudents -> showAddStudentDialog = true
                                            canScanQr -> {
                                                lastQrScanResult = null
                                                showQrScannerDialog = true
                                            }
                                            else -> viewModel.showMessage("ليس لديك صلاحية إضافة طلاب")
                                        }
                                    },
                                    shape = androidx.compose.foundation.shape.CircleShape,
                                    color = MaterialTheme.colorScheme.primary,
                                    contentColor = MaterialTheme.colorScheme.onPrimary,
                                    shadowElevation = 6.dp,
                                    border = androidx.compose.foundation.BorderStroke(
                                        2.dp,
                                        if (isDarkTheme) com.nexora.edu.ui.theme.NexoraMintGlow.copy(alpha = 0.65f)
                                        else androidx.compose.ui.graphics.Color.White
                                    ),
                                    modifier = Modifier
                                        .size(50.dp)
                                        .testTag("fab_add_student")
                                ) {
                                    Box(contentAlignment = Alignment.Center) {
                                        Icon(
                                            imageVector = Icons.Filled.Add,
                                            contentDescription = stringResource(R.string.action_add_student),
                                            modifier = Modifier.size(26.dp)
                                        )
                                    }
                                }
                            }

                            val secondItems = listOf(
                                Triple(stringResource(R.string.nav_attendance), Icons.Filled.HowToReg, Icons.Outlined.HowToReg),
                                Triple(stringResource(R.string.nav_subscriptions), Icons.Filled.Payments, Icons.Outlined.Payments)
                            )
                            secondItems.forEachIndexed { offset, (label, selectedIcon, unselectedIcon) ->
                                val idx = offset + 2
                                NavigationBarItem(
                                    selected = teacherTab == idx,
                                    onClick = { teacherTab = idx },
                                    icon = {
                                        Icon(
                                            imageVector = if (teacherTab == idx) selectedIcon else unselectedIcon,
                                            contentDescription = label
                                        )
                                    },
                                    label = { Text(label, maxLines = 1) },
                                    colors = navColors,
                                    modifier = Modifier.testTag("teacher_nav_$idx")
                                )
                            }
                        }
                        activeMode == AccountMode.STUDENT -> {
                            val items = listOf(
                                Triple(stringResource(R.string.nav_student_card), Icons.Filled.Badge, Icons.Outlined.Badge),
                                Triple(stringResource(R.string.nav_student_attendance), Icons.Filled.HowToReg, Icons.Outlined.HowToReg),
                                Triple(stringResource(R.string.nav_student_subscriptions), Icons.Filled.Payments, Icons.Outlined.Payments)
                            )
                            items.forEachIndexed { idx, (label, selectedIcon, unselectedIcon) ->
                                NavigationBarItem(
                                    selected = studentTab == idx,
                                    onClick = { studentTab = idx },
                                    icon = {
                                        Icon(
                                            imageVector = if (studentTab == idx) selectedIcon else unselectedIcon,
                                            contentDescription = label
                                        )
                                    },
                                    label = { Text(label, maxLines = 1) },
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = MaterialTheme.colorScheme.primary,
                                        selectedTextColor = MaterialTheme.colorScheme.primary,
                                        indicatorColor = MaterialTheme.colorScheme.primaryContainer
                                    ),
                                    modifier = Modifier.testTag("student_nav_$idx")
                                )
                            }
                        }
                        activeMode == AccountMode.GUARDIAN -> {
                            val items = listOf(
                                Triple(stringResource(R.string.nav_guardian_children), Icons.Filled.FamilyRestroom, Icons.Outlined.FamilyRestroom),
                                Triple(stringResource(R.string.nav_attendance), Icons.Filled.HowToReg, Icons.Outlined.HowToReg),
                                Triple(stringResource(R.string.nav_guardian_subscriptions), Icons.Filled.Payments, Icons.Outlined.Payments)
                            )
                            items.forEachIndexed { idx, (label, selectedIcon, unselectedIcon) ->
                                NavigationBarItem(
                                    selected = guardianTab == idx,
                                    onClick = { guardianTab = idx },
                                    icon = {
                                        Icon(
                                            imageVector = if (guardianTab == idx) selectedIcon else unselectedIcon,
                                            contentDescription = label
                                        )
                                    },
                                    label = { Text(label, maxLines = 1) },
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = MaterialTheme.colorScheme.primary,
                                        selectedTextColor = MaterialTheme.colorScheme.primary,
                                        indicatorColor = MaterialTheme.colorScheme.primaryContainer
                                    ),
                                    modifier = Modifier.testTag("guardian_nav_$idx")
                                )
                            }
                        }
                    }
                }
                }
            }
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            // Platform Owner Live Support Inspection Banner
            if (isOwnerInspecting && currentInspected != null) {
                Surface(
                    color = StatusWarningBg,
                    contentColor = StatusWarningFg,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 8.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                imageVector = Icons.Filled.AdminPanelSettings,
                                contentDescription = null,
                                tint = StatusWarningFg,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(
                                text = "وضع الدعم: مساحة أ. ${currentInspected.teacherName}",
                                style = MaterialTheme.typography.labelLarge,
                                fontWeight = FontWeight.Bold
                            )
                        }
                        FilledTonalButton(
                            onClick = { viewModel.stopInspectingWorkspace() },
                            modifier = Modifier.testTag("exit_owner_inspection_button")
                        ) {
                            Text("العودة للمالك", style = MaterialTheme.typography.labelMedium)
                        }
                    }
                }
            }

            Box(modifier = Modifier.weight(1f)) {
                when {
                    activeMode == AccountMode.PLATFORM_OWNER && !isOwnerInspecting -> {
                        PlatformOwnerConsoleScreen(
                            workspaces = ownerWorkspaces,
                            supportTickets = allSupportTickets,
                            isBusy = isBusy,
                            onCreateWorkspace = { showCreateWorkspaceDialog = true },
                            onToggleStatus = { ws -> viewModel.toggleWorkspaceStatus(ws) },
                            onInspectWorkspace = { ws ->
                                teacherTab = 0
                                viewModel.startInspectingWorkspace(ws)
                            },
                            onReplyTicket = { ticket, status, reply ->
                                viewModel.replyToSupportTicket(ticket.id, status, reply)
                            },
                            onCodeCopied = { code ->
                                viewModel.showMessage("تم نسخ كود المعلم: $code")
                            }
                        )
                    }
                    activeMode == AccountMode.ASSISTANT && !isActiveAssistant -> {
                        AssistantActivationScreen(
                            staffAccess = myStaffAccess,
                            isBusy = isBusy
                        )
                    }
                    isWorkspaceShell -> {
                        when (teacherTab) {
                            0 -> TeacherDashboardTab(
                                profile = profile,
                                students = teacherStudents,
                                subscriptions = teacherSubs,
                                attendance = teacherAttendance,
                                workspaceSummary = workspaceSummary,
                                workspaceAggregates = workspaceAggregates,
                                workspaceHeaderName = activeWorkspaceTeacherName,
                                canScanQr = canScanQr,
                                canManageStudents = canManageStudents,
                                canManageSubscriptions = canManageSubscriptions,
                                canSendGroupMessages = canSendGroupMessages,
                                canManageAssistants = canManageAssistants,
                                onQuickAddStudent = { showAddStudentDialog = true },
                                onGoToAttendance = { teacherTab = 2 },
                                onGoToSubscriptions = { teacherTab = 3 },
                                onOpenQrScanner = {
                                    lastQrScanResult = null
                                    showQrScannerDialog = true
                                },
                                onOpenGroups = {
                                    viewModel.ensureWorkspaceAnnouncementsLoaded()
                                    showGroupAnnouncementsSheet = true
                                },
                                onOpenAssistants = {
                                    viewModel.ensureWorkspaceStaffLoaded()
                                    showAssistantsSheet = true
                                },
                                onOpenExams = {
                                    viewModel.ensureWorkspaceExamsLoaded()
                                    showExamsSheet = true
                                },
                                onOpenSchedule = {
                                    viewModel.ensureWorkspaceSchedulesLoaded()
                                    showScheduleSheet = true
                                },
                                onOpenMaterials = {
                                    viewModel.ensureWorkspaceMaterialsAndHomeworkLoaded()
                                    showMaterialsSheet = true
                                },
                                onOpenSmartAlerts = { showSmartAlertsSheet = true },
                                onOpenLeaderboard = {
                                    viewModel.ensureWorkspaceExamsLoaded()
                                    viewModel.ensureWorkspaceMaterialsAndHomeworkLoaded()
                                    showLeaderboardSheet = true
                                },
                                onOpenFinance = {
                                    if (canManageAssistants) {
                                        viewModel.ensureTeacherExpensesLoaded()
                                        showFinanceSheet = true
                                    }
                                },
                                onCheckOutNow = { student, record ->
                                    if (canScanQr) {
                                        viewModel.recordTeacherCheckOut(
                                            student = student,
                                            dateKey = record.dateKey,
                                            existingRecord = record,
                                            recordedBy = effectiveRecordedBy
                                        )
                                    } else {
                                        viewModel.showMessage("ليس لديك صلاحية تسجيل الحضور والانصراف")
                                    }
                                },
                                onSelectStudent = {
                                    viewModel.ensureWorkspaceExamsLoaded()
                                    selectedStudentForSheet = it
                                }
                            )
                            1 -> TeacherStudentsTab(
                                students = teacherStudents,
                                teacherName = activeWorkspaceTeacherName,
                                teacherSubject = activeWorkspaceSubject,
                                serverSearchResults = serverSearchResults,
                                isSearchingServer = isSearchingStudents,
                                hasMoreStudents = hasMoreStudents,
                                isLoadingMore = isLoadingMoreStudents,
                                onLoadMore = { viewModel.loadMoreStudents() },
                                onDebouncedSearch = { q -> viewModel.searchStudentsServerSide(q) },
                                onAddStudent = {
                                    if (canManageStudents) showAddStudentDialog = true
                                    else viewModel.showMessage("ليس لديك صلاحية إضافة طلاب")
                                },
                                onSelectStudent = {
                                    viewModel.ensureWorkspaceExamsLoaded()
                                    selectedStudentForSheet = it
                                },
                                onCodeCopied = { code ->
                                    viewModel.showMessage("تم نسخ الكود: $code")
                                },
                                onStatusMessage = { msg -> viewModel.showMessage(msg) }
                            )
                            2 -> TeacherAttendanceTab(
                                students = teacherStudents,
                                subscriptions = teacherSubs,
                                serverSearchResults = serverSearchResults,
                                attendance = teacherAttendance,
                                selectedDateKey = selectedDateKey,
                                selectedMonthKey = selectedMonthKey,
                                isBusy = isBusy,
                                teacherName = activeWorkspaceTeacherName,
                                canScanQr = canScanQr,
                                onDebouncedSearch = { q -> viewModel.searchStudentsServerSide(q) },
                                onOpenQrScanner = {
                                    lastQrScanResult = null
                                    showQrScannerDialog = true
                                },
                                onShiftDate = { viewModel.shiftSelectedDate(it) },
                                onResetToday = { viewModel.resetSelectedDateToToday() },
                                onShiftMonth = { viewModel.shiftSelectedMonth(it) },
                                onSetStatus = { student, status, rec ->
                                    if (canScanQr) {
                                        viewModel.recordTeacherAttendance(
                                            student = student,
                                            dateKey = selectedDateKey,
                                            status = status,
                                            existingRecord = rec,
                                            recordedBy = effectiveRecordedBy
                                        )
                                    } else {
                                        viewModel.showMessage("ليس لديك صلاحية تعديل الحضور")
                                    }
                                },
                                onRecordCheckOut = { student, rec ->
                                    if (canScanQr) {
                                        viewModel.recordTeacherCheckOut(
                                            student = student,
                                            dateKey = selectedDateKey,
                                            existingRecord = rec,
                                            recordedBy = effectiveRecordedBy
                                        )
                                    } else {
                                        viewModel.showMessage("ليس لديك صلاحية تسجيل الانصراف")
                                    }
                                },
                                onMarkAllPresent = { list, existingMap ->
                                    if (canScanQr) {
                                        viewModel.markAllPresent(
                                            students = list,
                                            dateKey = selectedDateKey,
                                            existingMap = existingMap,
                                            recordedBy = effectiveRecordedBy
                                        )
                                    }
                                },
                                onExportMonthlyPdf = { monthKey, studentsList, records ->
                                    PdfExportHelper.exportMonthlyAttendancePdf(
                                        context = context,
                                        teacherName = activeWorkspaceTeacherName,
                                        monthKey = monthKey,
                                        students = studentsList,
                                        records = records
                                    ).onFailure {
                                        viewModel.showMessage("تعذر تصدير ملف PDF للحضور")
                                    }
                                },
                                onExportMonthlyExcel = { monthKey, studentsList, records ->
                                    ExcelExportHelper.exportMonthlyAttendanceExcel(
                                        context = context,
                                        teacherName = activeWorkspaceTeacherName,
                                        monthKey = monthKey,
                                        students = studentsList,
                                        records = records
                                    ).onFailure {
                                        viewModel.showMessage("تعذر تصدير ملف Excel للحضور")
                                    }
                                },
                                onAddStudent = {
                                    if (canManageStudents) showAddStudentDialog = true
                                }
                            )
                            else -> {
                                if (!canManageSubscriptions) {
                                    Box(modifier = Modifier.padding(16.dp)) {
                                        EmptyStateCard(
                                            icon = Icons.Filled.Lock,
                                            title = "صلاحية الاشتراكات غير مفعّلة",
                                            subtitle = "يمكن للأستاذ $activeWorkspaceTeacherName تفعيل صلاحية متابعة وتسجيل الاشتراكات لحسابك من قسم المساعدين."
                                        )
                                    }
                                } else {
                                    TeacherSubscriptionsTab(
                                        students = teacherStudents,
                                        subscriptions = teacherSubs,
                                        selectedMonthKey = selectedMonthKey,
                                        isBusy = isBusy,
                                        teacherName = activeWorkspaceTeacherName,
                                        onShiftMonth = { viewModel.shiftSelectedMonth(it) },
                                        onSavePayment = { student, targetMonthKey, amount, method, paidDate, notes, existing ->
                                            viewModel.saveSubscriptionPayment(
                                                student = student,
                                                monthKey = targetMonthKey,
                                                paidAmount = amount,
                                                paymentMethod = method,
                                                paidDateLabel = paidDate,
                                                notes = notes,
                                                existingSubscription = existing
                                            )
                                        },
                                        onExportReceiptPdf = { student, sub ->
                                            PdfExportHelper.exportPaymentReceiptPdf(
                                                context = context,
                                                teacherName = activeWorkspaceTeacherName,
                                                student = student,
                                                subscription = sub
                                            ).onFailure {
                                                viewModel.showMessage("تعذر إنشاء إيصال الدفع PDF")
                                            }
                                        },
                                        onExportMonthlyPdf = { monthKey, studentsList, subsList ->
                                            PdfExportHelper.exportMonthlySubscriptionsPdf(
                                                context = context,
                                                teacherName = activeWorkspaceTeacherName,
                                                monthKey = monthKey,
                                                students = studentsList,
                                                subscriptions = subsList
                                            ).onFailure {
                                                viewModel.showMessage("تعذر تصدير كشف الاشتراكات PDF")
                                            }
                                        },
                                        onExportMonthlyExcel = { monthKey, studentsList, subsList ->
                                            ExcelExportHelper.exportMonthlySubscriptionsExcel(
                                                context = context,
                                                teacherName = activeWorkspaceTeacherName,
                                                monthKey = monthKey,
                                                students = studentsList,
                                                subscriptions = subsList
                                            ).onFailure {
                                                viewModel.showMessage("تعذر تصدير كشف الاشتراكات Excel")
                                            }
                                        },
                                        onAddStudent = {
                                            if (canManageStudents) showAddStudentDialog = true
                                        }
                                    )
                                }
                            }
                        }
                    }
                    activeMode == AccountMode.STUDENT -> {
                        when (studentTab) {
                            0 -> StudentOverviewTab(
                                linkedStudents = linkedStudents,
                                attendance = studentAttendance,
                                subscriptions = studentSubs,
                                announcements = recipientAnnouncements,
                                exams = studentExams,
                                schedules = recipientSchedules,
                                materials = recipientMaterials,
                                homeworkSubmissions = studentHomeworkSubmissions,
                                isBusy = isBusy,
                                onLinkCode = { code -> viewModel.linkStudentByCode(code) },
                                onSelfCheckIn = { student -> viewModel.studentSelfCheckIn(student) },
                                onSelfCheckOut = { record -> viewModel.studentSelfCheckOut(record) },
                                onSubmitHomework = { student, mat, note, url ->
                                    viewModel.submitStudentHomework(student, mat, note, url)
                                }
                            )
                            1 -> StudentAttendanceTab(attendance = studentAttendance)
                            else -> StudentSubscriptionsTab(subscriptions = studentSubs)
                        }
                    }
                    else -> {
                        when (guardianTab) {
                            0 -> GuardianPortalOverviewTab(
                                linkedChildren = guardianStudents,
                                attendance = guardianAttendance,
                                subscriptions = guardianSubs,
                                announcements = recipientAnnouncements,
                                exams = guardianExams,
                                schedules = recipientSchedules,
                                materials = recipientMaterials,
                                homeworkSubmissions = guardianHomeworkSubmissions,
                                isBusy = isBusy,
                                onLinkGuardianCode = { code -> viewModel.linkGuardianByCode(code) }
                            )
                            1 -> StudentAttendanceTab(attendance = guardianAttendance)
                            else -> StudentSubscriptionsTab(subscriptions = guardianSubs)
                        }
                    }
                }
            }
        }
    }

    if (showAccountDialog) {
        AccountSettingsDialog(
            profile = profile,
            email = userEmail,
            isPlatformOwner = viewModel.isPlatformOwnerAccount,
            isBusy = isBusy,
            onSwitchMode = { newMode -> viewModel.switchAccountMode(newMode) },
            onActivateWorkspaceCode = { code -> viewModel.activateTeacherWorkspace(code) },
            onStatusMessage = { msg -> viewModel.showMessage(msg) },
            onSignOut = onSignOut,
            onDismiss = { showAccountDialog = false }
        )
    }

    if (showCreateWorkspaceDialog) {
        CreateTeacherWorkspaceDialog(
            isBusy = isBusy,
            onCreate = { teacherName, subject, phone ->
                viewModel.createTeacherWorkspace(
                    teacherName = teacherName,
                    subject = subject,
                    teacherPhone = phone,
                    onCreated = { ws ->
                        showCreateWorkspaceDialog = false
                        newlyCreatedWorkspace = ws
                    }
                )
            },
            onDismiss = { showCreateWorkspaceDialog = false }
        )
    }

    newlyCreatedWorkspace?.let { ws ->
        WorkspaceCreatedShareDialog(
            workspace = ws,
            onCodeCopied = { code -> viewModel.showMessage("تم نسخ كود المعلم: $code") },
            onDismiss = { newlyCreatedWorkspace = null }
        )
    }

    if (showAddStudentDialog || editingStudent != null) {
        val currentEdit = editingStudent
        StudentFormDialog(
            initialStudent = currentEdit,
            isBusy = isBusy,
            onSave = { name, grade, group, phone, guardianPhone, fee, notes ->
                if (currentEdit == null) {
                    viewModel.addStudent(
                        teacherId = activeWorkspaceTeacherId,
                        teacherName = activeWorkspaceTeacherName,
                        subject = activeWorkspaceSubject,
                        fullName = name,
                        gradeLevel = grade,
                        groupName = group,
                        phone = phone,
                        guardianPhone = guardianPhone,
                        monthlyFee = fee,
                        notes = notes,
                        onSuccess = { createdStudent ->
                            showAddStudentDialog = false
                            selectedStudentForSheet = createdStudent
                        }
                    )
                } else {
                    viewModel.updateStudent(
                        student = currentEdit,
                        fullName = name,
                        gradeLevel = grade,
                        groupName = group,
                        phone = phone,
                        guardianPhone = guardianPhone,
                        monthlyFee = fee,
                        notes = notes,
                        onSuccess = {
                            editingStudent = null
                            selectedStudentForSheet = null
                        }
                    )
                }
            },
            onDismiss = {
                showAddStudentDialog = false
                editingStudent = null
            }
        )
    }

    selectedStudentForSheet?.let { stu ->
        val freshStudent = teacherStudents.firstOrNull { it.id == stu.id } ?: stu
        StudentDetailSheet(
            student = freshStudent,
            subscriptions = teacherSubs,
            attendance = teacherAttendance,
            exams = workspaceExams,
            teacherName = activeWorkspaceTeacherName,
            teacherSubject = activeWorkspaceSubject ?: freshStudent.subject,
            canEdit = canManageStudents,
            canDelete = canManageAssistants,
            onCopyCode = { code -> viewModel.showMessage("تم نسخ الكود: $code") },
            onStatusMessage = { msg -> viewModel.showMessage(msg) },
            onEdit = {
                selectedStudentForSheet = null
                editingStudent = freshStudent
            },
            onDelete = {
                viewModel.deleteStudent(freshStudent) {
                    selectedStudentForSheet = null
                }
            },
            onDismiss = { selectedStudentForSheet = null }
        )
    }

    if (showQrScannerDialog && canScanQr) {
        QrAttendanceScannerDialog(
            isBusy = isBusy,
            lastScanResult = lastQrScanResult,
            onQrDetected = { rawQr ->
                viewModel.handleQrScanAttendance(
                    rawQr = rawQr,
                    workspaceTeacherId = activeWorkspaceTeacherId,
                    students = teacherStudents,
                    todayAttendance = teacherAttendance,
                    recordedBy = effectiveRecordedBy,
                    onResult = { ok, msg ->
                        lastQrScanResult = ok to msg
                    }
                )
            },
            onDismiss = { showQrScannerDialog = false }
        )
    }

    if (showGroupAnnouncementsSheet && isWorkspaceShell) {
        GroupAnnouncementsSheet(
            students = teacherStudents,
            announcements = workspaceAnnouncements,
            canSend = canSendGroupMessages,
            canDelete = canManageAssistants,
            isBusy = isBusy,
            onSendAnnouncement = { groupName, gradeLevel, title, body ->
                viewModel.sendGroupAnnouncement(
                    teacherId = activeWorkspaceTeacherId,
                    senderName = profile.displayName,
                    senderRole = activeMode.name,
                    groupName = groupName,
                    gradeLevel = gradeLevel,
                    title = title,
                    body = body,
                    studentsInWorkspace = teacherStudents
                )
            },
            onDeleteAnnouncement = { annId ->
                viewModel.deleteGroupAnnouncement(annId)
            },
            onDismiss = { showGroupAnnouncementsSheet = false }
        )
    }

    if (showAssistantsSheet && isWorkspaceShell && canManageAssistants) {
        TeacherAssistantsSheet(
            staffList = teacherStaffList,
            invites = teacherAssistantInvites,
            isBusy = isBusy,
            onCreateAssistant = { name, phone, qr, stu, sub, msg ->
                viewModel.createAssistantInvite(
                    teacherId = activeWorkspaceTeacherId,
                    teacherName = activeWorkspaceTeacherName,
                    assistantName = name,
                    assistantPhone = phone,
                    canScanQr = qr,
                    canManageStudents = stu,
                    canManageSubscriptions = sub,
                    canSendGroupMessages = msg
                )
            },
            onUpdateStaff = { staff, active, qr, stu, sub, msg ->
                viewModel.updateStaffPermissions(staff, active, qr, stu, sub, msg)
            },
            onDeleteInvite = { inv ->
                viewModel.deleteAssistantInvite(inv)
            },
            onCodeCopied = { code ->
                viewModel.showMessage("تم نسخ كود المساعد: $code")
            },
            onDismiss = { showAssistantsSheet = false }
        )
    }

    if (showSupportSheet) {
        val affiliatedTeacherId: String? = when (activeMode) {
            AccountMode.TEACHER -> viewModel.currentUserId
            AccountMode.ASSISTANT -> myStaffAccess?.teacherId
            AccountMode.STUDENT -> linkedStudents.firstOrNull()?.teacherId
            AccountMode.GUARDIAN -> guardianStudents.firstOrNull()?.teacherId
            AccountMode.PLATFORM_OWNER -> null
        }
        val affiliatedTeacherName: String? = when (activeMode) {
            AccountMode.TEACHER -> profile.displayName
            AccountMode.ASSISTANT -> myStaffAccess?.teacherName
            AccountMode.STUDENT -> linkedStudents.firstOrNull()?.teacherName
            AccountMode.GUARDIAN -> guardianStudents.firstOrNull()?.teacherName
            AccountMode.PLATFORM_OWNER -> null
        }
        val affiliatedStudentName: String? = when (activeMode) {
            AccountMode.STUDENT -> linkedStudents.firstOrNull()?.fullName
            AccountMode.GUARDIAN -> guardianStudents.firstOrNull()?.fullName
            else -> null
        }
        val affiliatedGroupName: String? = when (activeMode) {
            AccountMode.STUDENT -> linkedStudents.firstOrNull()?.groupName
            AccountMode.GUARDIAN -> guardianStudents.firstOrNull()?.groupName
            else -> null
        }

        SupportCenterSheet(
            reporterName = profile.displayName,
            reporterEmail = userEmail,
            reporterUid = viewModel.currentUserId,
            reporterRole = activeMode,
            affiliatedTeacherName = affiliatedTeacherName,
            affiliatedStudentName = affiliatedStudentName,
            affiliatedGroupName = affiliatedGroupName,
            myTickets = mySupportTickets,
            isBusy = isBusy,
            onSubmitTicket = { category, subject, description ->
                viewModel.submitSupportTicket(
                    reporterName = profile.displayName,
                    reporterRole = activeMode,
                    affiliatedTeacherId = affiliatedTeacherId,
                    affiliatedTeacherName = affiliatedTeacherName,
                    affiliatedStudentName = affiliatedStudentName,
                    affiliatedGroupName = affiliatedGroupName,
                    category = category,
                    subject = subject,
                    description = description
                )
            },
            onDismiss = { showSupportSheet = false }
        )
    }
}
