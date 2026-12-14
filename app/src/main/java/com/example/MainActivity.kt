package com.example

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
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AccountCircle
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.Badge
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Payments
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
import com.example.auth.authStateFlow
import com.example.auth.signOutFromGoogle
import com.example.data.AccountMode
import com.example.data.FaslyRepository
import com.example.data.RecordedBy
import com.example.data.Student
import com.example.data.TeacherWorkspace
import com.example.data.UserProfile
import com.example.data.WorkspaceExtensionRepository
import com.example.ui.AccountSettingsDialog
import com.example.ui.AssistantActivationScreen
import com.example.ui.AuthScreen
import com.example.ui.CreateTeacherWorkspaceDialog
import com.example.ui.EmptyStateCard
import com.example.ui.GroupAnnouncementsSheet
import com.example.ui.GuardianPortalOverviewTab
import com.example.ui.PlatformOwnerConsoleScreen
import com.example.ui.QrAttendanceScannerDialog
import com.example.ui.RoleSelectionScreen
import com.example.ui.StudentAttendanceTab
import com.example.ui.StudentDetailSheet
import com.example.ui.StudentFormDialog
import com.example.ui.StudentOverviewTab
import com.example.ui.StudentSubscriptionsTab
import com.example.ui.SupportCenterSheet
import com.example.ui.TeacherAssistantsSheet
import com.example.ui.TeacherAttendanceTab
import com.example.ui.TeacherDashboardTab
import com.example.ui.TeacherStudentsTab
import com.example.ui.TeacherSubscriptionsTab
import com.example.ui.WorkspaceCreatedShareDialog
import com.example.ui.theme.FaslyTheme
import com.example.ui.theme.StatusWarningBg
import com.example.ui.theme.StatusWarningFg
import com.example.viewmodel.FaslyViewModel
import com.example.viewmodel.UiState
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FirebaseFirestore

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            FaslyTheme {
                AppContent()
            }
        }
    }
}

@Composable
fun AppContent() {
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
                userEmail = email
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AuthenticatedFaslyRoot(
    currentUserId: String,
    defaultDisplayName: String,
    userEmail: String
) {
    val viewModel: FaslyViewModel = viewModel(
        key = currentUserId,
        factory = viewModelFactory {
            initializer {
                val app = checkNotNull(this[APPLICATION_KEY]) {
                    "APPLICATION_KEY missing from CreationExtras"
                }
                val databaseId = app.getString(R.string.firestore_database_id)
                val db = FirebaseFirestore.getInstance(databaseId)
                FaslyViewModel(
                    repository = FaslyRepository(db),
                    extRepository = WorkspaceExtensionRepository(db),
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
                    onCompleteSetup = { name, mode, subject, workspaceCode, assistantCode ->
                        viewModel.saveInitialProfile(
                            displayName = name,
                            mode = mode,
                            subject = subject,
                            workspaceCode = workspaceCode,
                            assistantCode = assistantCode
                        )
                    }
                )
            } else {
                FaslyMainScaffold(
                    profile = profile,
                    userEmail = userEmail,
                    viewModel = viewModel,
                    snackbarHostState = snackbarHostState,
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

    var showQrScannerDialog by remember { mutableStateOf(false) }
    var lastQrScanResult by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var showGroupAnnouncementsSheet by remember { mutableStateOf(false) }
    var showAssistantsSheet by remember { mutableStateOf(false) }
    var showSupportSheet by remember { mutableStateOf(false) }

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

    val selectedDateKey by viewModel.selectedDateKey.collectAsStateWithLifecycle()
    val selectedMonthKey by viewModel.selectedMonthKey.collectAsStateWithLifecycle()
    val isBusy by viewModel.isBusy.collectAsStateWithLifecycle()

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

    Scaffold(
        contentWindowInsets = WindowInsets.safeDrawing,
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            text = topTitle,
                            style = MaterialTheme.typography.titleLarge
                        )
                        Text(
                            text = modeSubtitle,
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.primary
                        )
                    }
                },
                actions = {
                    if (activeMode != AccountMode.PLATFORM_OWNER) {
                        IconButton(
                            onClick = { showSupportSheet = true },
                            modifier = Modifier.testTag("open_support_center_button")
                        ) {
                            Icon(
                                imageVector = Icons.Filled.SupportAgent,
                                contentDescription = "الدعم الفني",
                                tint = MaterialTheme.colorScheme.secondary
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
                            tint = MaterialTheme.colorScheme.primary
                        )
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(
                    containerColor = MaterialTheme.colorScheme.background
                )
            )
        },
        floatingActionButton = {
            when {
                activeMode == AccountMode.PLATFORM_OWNER && !isOwnerInspecting -> {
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
                isWorkspaceShell && canManageStudents && (teacherTab == 0 || teacherTab == 1) -> {
                    FloatingActionButton(
                        onClick = { showAddStudentDialog = true },
                        containerColor = MaterialTheme.colorScheme.primary,
                        contentColor = MaterialTheme.colorScheme.onPrimary,
                        modifier = Modifier.testTag("fab_add_student")
                    ) {
                        Icon(
                            imageVector = Icons.Filled.Add,
                            contentDescription = stringResource(R.string.action_add_student)
                        )
                    }
                }
            }
        },
        bottomBar = {
            if (isWorkspaceShell || activeMode == AccountMode.STUDENT || activeMode == AccountMode.GUARDIAN) {
                NavigationBar(
                    windowInsets = WindowInsets.navigationBars,
                    containerColor = MaterialTheme.colorScheme.surfaceContainerLowest
                ) {
                    when {
                        isWorkspaceShell -> {
                            val items = listOf(
                                Triple(stringResource(R.string.nav_dashboard), Icons.Filled.Dashboard, Icons.Outlined.Dashboard),
                                Triple(stringResource(R.string.nav_students), Icons.Filled.Groups, Icons.Outlined.Groups),
                                Triple(stringResource(R.string.nav_attendance), Icons.Filled.HowToReg, Icons.Outlined.HowToReg),
                                Triple(stringResource(R.string.nav_subscriptions), Icons.Filled.Payments, Icons.Outlined.Payments)
                            )
                            items.forEachIndexed { idx, (label, selectedIcon, unselectedIcon) ->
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
                                    colors = NavigationBarItemDefaults.colors(
                                        selectedIconColor = MaterialTheme.colorScheme.primary,
                                        selectedTextColor = MaterialTheme.colorScheme.primary,
                                        indicatorColor = MaterialTheme.colorScheme.primaryContainer
                                    ),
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
                            isBusy = isBusy,
                            onClaimCode = { code -> viewModel.claimAssistantInvite(code) }
                        )
                    }
                    isWorkspaceShell -> {
                        when (teacherTab) {
                            0 -> TeacherDashboardTab(
                                profile = profile,
                                students = teacherStudents,
                                subscriptions = teacherSubs,
                                attendance = teacherAttendance,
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
                                onOpenGroups = { showGroupAnnouncementsSheet = true },
                                onOpenAssistants = { showAssistantsSheet = true },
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
                                onSelectStudent = { selectedStudentForSheet = it }
                            )
                            1 -> TeacherStudentsTab(
                                students = teacherStudents,
                                onAddStudent = {
                                    if (canManageStudents) showAddStudentDialog = true
                                    else viewModel.showMessage("ليس لديك صلاحية إضافة طلاب")
                                },
                                onSelectStudent = { selectedStudentForSheet = it },
                                onCodeCopied = { code ->
                                    viewModel.showMessage("تم نسخ الكود: $code")
                                }
                            )
                            2 -> TeacherAttendanceTab(
                                students = teacherStudents,
                                attendance = teacherAttendance,
                                selectedDateKey = selectedDateKey,
                                selectedMonthKey = selectedMonthKey,
                                isBusy = isBusy,
                                canScanQr = canScanQr,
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
                                isBusy = isBusy,
                                onLinkCode = { code -> viewModel.linkStudentByCode(code) },
                                onSelfCheckIn = { student -> viewModel.studentSelfCheckIn(student) },
                                onSelfCheckOut = { record -> viewModel.studentSelfCheckOut(record) }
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
            onClaimAssistantCode = { code -> viewModel.claimAssistantInvite(code) },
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
            canEdit = canManageStudents,
            canDelete = canManageAssistants,
            onCopyCode = { code -> viewModel.showMessage("تم نسخ الكود: $code") },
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
