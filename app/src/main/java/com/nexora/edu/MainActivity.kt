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
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.HowToReg
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Notifications
import androidx.compose.material.icons.filled.Payments
import androidx.compose.material.icons.filled.PlayLesson
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material.icons.outlined.Badge
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.Explore
import androidx.compose.material.icons.outlined.FamilyRestroom
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.HowToReg
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.PlayLesson
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.TextButton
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
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.BrandingRepository
import com.nexora.edu.data.FaslyRepository
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.RecordedBy
import com.nexora.edu.data.Student
import com.nexora.edu.data.TeacherWorkspace
import com.nexora.edu.data.UserProfile
import com.nexora.edu.data.WorkspaceExtensionRepository
import com.nexora.edu.ui.CenterBrandingSheet
import com.nexora.edu.ui.CenterLogoImage
import com.nexora.edu.ui.DailyDigestSheet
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import com.nexora.edu.auth.EmailAuthHelper
import com.nexora.edu.auth.TeacherPendingSignup
import com.nexora.edu.data.StudentCloudRepository
import com.nexora.edu.data.StudentDashboardDoc
import com.nexora.edu.data.StudentGroups
import com.nexora.edu.ui.FeeSetupDialog
import com.nexora.edu.ui.StudentGroupsModal
import com.nexora.edu.ui.ActivityLogSheet
import com.nexora.edu.ui.AddStudentChooserDialog
import com.nexora.edu.ui.BulkGradingModal
import com.nexora.edu.ui.ForcePasswordChangeScreen
import com.nexora.edu.ui.InviteOnboardingDialog
import com.nexora.edu.ui.MarketplaceTeacherSheet
import com.nexora.edu.ui.NotificationsInboxSheet
import com.nexora.edu.ui.OnlineExamsAndBankSheet
import com.nexora.edu.ui.OnlineLessonsSheet
import com.nexora.edu.ui.PaymentMethodsSheet
import com.nexora.edu.ui.PaymentReviewSheet
import com.nexora.edu.ui.PlatformBillSheet
import com.nexora.edu.ui.QuickPortalLookupSheet
import com.nexora.edu.ui.SessionsBoardSheet
import com.nexora.edu.ui.StudentAttendanceHistorySection
import com.nexora.edu.ui.StudentCardModal
import com.nexora.edu.ui.StudentDigitalIdCard
import com.nexora.edu.ui.StudentExploreTab
import com.nexora.edu.ui.StudentImportSheet
import com.nexora.edu.ui.StudentLessonsAndExamsTab
import com.nexora.edu.ui.StudentParityHomeTab
import com.nexora.edu.ui.StudentPaymentsTab
import com.nexora.edu.ui.StudentReadySheet
import com.nexora.edu.ui.StudentSupportAndContactSheet
import com.nexora.edu.ui.TeacherOnlinePaymentsSheet
import com.nexora.edu.ui.TeacherWalletSheet
import com.nexora.edu.ui.VerifyEmailGateScreen
import com.nexora.edu.data.StaffPermission
import com.nexora.edu.data.StaffPermissions
import com.nexora.edu.push.NexoraMessagingService
import com.nexora.edu.push.PushAlertsHost
import com.nexora.edu.push.PushRules
import com.nexora.edu.push.PushScreen
import com.nexora.edu.push.PushTap
import com.nexora.edu.push.PushTarget
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private val pendingInviteToken = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)
    private val pendingPush = kotlinx.coroutines.flow.MutableStateFlow<PushTap?>(null)
    private lateinit var networkMonitor: com.nexora.edu.util.NetworkMonitor

    /** An alert was pressed. The screen opens once the account is ready (FaslyMainScaffold). */
    private fun handlePushIntent(intent: android.content.Intent?) {
        if (intent?.action != NexoraMessagingService.ACTION) return
        // opened again from the recent apps list: the press was handled before
        if (intent.flags and android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
        val url = intent.getStringExtra(NexoraMessagingService.EXTRA_URL).orEmpty()
        val external = PushRules.externalUrl(url)
        if (external != null) {
            try {
                startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(external)))
            } catch (_: android.content.ActivityNotFoundException) {
                // no browser on this phone: the app is open anyway
            }
            return
        }
        pendingPush.value = PushTap(
            url = url,
            lessonId = intent.getStringExtra(NexoraMessagingService.EXTRA_LESSON).orEmpty(),
            teacherId = intent.getStringExtra(NexoraMessagingService.EXTRA_TEACHER).orEmpty()
        )
    }

    private fun handleDeepLinkIntent(intent: android.content.Intent?) {
        val uri = intent?.data ?: return
        if (!uri.scheme.equals("https", ignoreCase = true)) return
        if (!uri.host.equals("nexoraedu.app", ignoreCase = true)) return
        val path = uri.path.orEmpty()
        // Never log tokens.
        val token = when {
            path.startsWith("/invite") -> uri.getQueryParameter("token")
            path.startsWith("/portal") -> uri.getQueryParameter("parent") ?: uri.getQueryParameter("token")
            else -> null
        }?.trim()?.takeIf { it.isNotEmpty() }
        if (token != null) {
            pendingInviteToken.value = token
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        networkMonitor = com.nexora.edu.util.NetworkMonitor(this)
        networkMonitor.start()
        handleDeepLinkIntent(intent)
        if (savedInstanceState == null) handlePushIntent(intent)
        val prefs = getSharedPreferences("nexora_ui_prefs", MODE_PRIVATE)
        val initialPref = prefs.getInt("dark_mode_pref", -1)
        setContent {
            val systemDark = isSystemInDarkTheme()
            var themePref by remember { mutableIntStateOf(initialPref) }
            val isOnline by networkMonitor.isOnline.collectAsStateWithLifecycle()
            val inviteToken by pendingInviteToken.collectAsStateWithLifecycle()
            val pushTap by pendingPush.collectAsStateWithLifecycle()
            val isDark = when (themePref) {
                1 -> true
                0 -> false
                else -> systemDark
            }
            FaslyTheme(darkTheme = isDark) {
                Column(modifier = Modifier.fillMaxSize()) {
                    if (!isOnline) {
                        val (warnBg, warnFg) = com.nexora.edu.ui.theme.adaptiveWarningColors()
                        Surface(color = warnBg, modifier = Modifier.fillMaxWidth()) {
                            Text(
                                text = stringResource(R.string.offline_banner_text),
                                style = MaterialTheme.typography.labelMedium,
                                color = warnFg,
                                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                            )
                        }
                    }
                    Box(modifier = Modifier.weight(1f)) {
                        AppContent(
                            isDarkTheme = isDark,
                            isOnline = isOnline,
                            pendingInviteToken = inviteToken,
                            pendingPush = pushTap,
                            onConsumePush = { pendingPush.value = null },
                            onConsumeInviteToken = { pendingInviteToken.value = null },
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
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleDeepLinkIntent(intent)
        handlePushIntent(intent)
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::networkMonitor.isInitialized) networkMonitor.stop()
    }
}

@Composable
fun AppContent(
    isDarkTheme: Boolean,
    isOnline: Boolean = true,
    pendingInviteToken: String? = null,
    pendingPush: PushTap? = null,
    onConsumePush: () -> Unit = {},
    onConsumeInviteToken: () -> Unit = {},
    onToggleDarkMode: () -> Unit
) {
    val auth = remember { Firebase.auth }
    val currentUser by auth.authStateFlow().collectAsStateWithLifecycle(initialValue = auth.currentUser)
    val user = currentUser

    if (user == null) {
        var showQuickLookup by remember { mutableStateOf(false) }
        if (showQuickLookup) {
            BackHandler { showQuickLookup = false }
            QuickPortalLookupSheet(onClose = { showQuickLookup = false })
        } else {
            Column(modifier = Modifier.fillMaxSize()) {
                if (pendingInviteToken != null) {
                    val (infoBg, infoFg) = com.nexora.edu.ui.theme.adaptiveInfoColors()
                    Surface(color = infoBg, modifier = Modifier.fillMaxWidth()) {
                        Text(
                            text = "${stringResource(R.string.invite_received_title)} — ${stringResource(R.string.invite_sign_in_prompt)}",
                            style = MaterialTheme.typography.labelMedium,
                            color = infoFg,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                        )
                    }
                }
                Box(modifier = Modifier.weight(1f)) {
                    AuthScreen(
                        onAuthSuccess = {},
                        onToggleTheme = onToggleDarkMode,
                        onOpenQuickPortalLookup = { showQuickLookup = true }
                    )
                }
            }
        }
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
                isOnline = isOnline,
                pendingInviteToken = pendingInviteToken,
                pendingPush = pendingPush,
                onConsumePush = onConsumePush,
                onConsumeInviteToken = onConsumeInviteToken,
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
    isOnline: Boolean = true,
    pendingInviteToken: String? = null,
    pendingPush: PushTap? = null,
    onConsumePush: () -> Unit = {},
    onConsumeInviteToken: () -> Unit = {},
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
                    studentCloudRepository = StudentCloudRepository(app),
                    teacherCloudRepository = com.nexora.edu.data.TeacherCloudRepository(app),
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
                    onAction = { signOutFromGoogle(context, credentialManager, scope) }
                )
            }
        }
        is UiState.Success -> {
            val profile = state.data
            if (profile == null) {
                var pendingTeacher by remember(currentUserId) { mutableStateOf<TeacherPendingSignup?>(null) }
                var checkedPending by remember(currentUserId) { mutableStateOf(false) }
                LaunchedEffect(currentUserId) {
                    pendingTeacher = EmailAuthHelper.loadPendingTeacherSignup(context, currentUserId)
                    checkedPending = true
                }
                if (!checkedPending) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                    }
                } else if (pendingTeacher != null) {
                    VerifyEmailGateScreen(
                        pending = pendingTeacher!!,
                        onVerifiedAndReady = {
                            pendingTeacher = null
                            viewModel.refreshActiveView()
                        },
                        onSignOut = { signOutFromGoogle(context, credentialManager, scope) }
                    )
                } else {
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
                }
            } else if (profile.mustChangePassword) {
                ForcePasswordChangeScreen(
                    onChanged = { viewModel.refreshActiveView() },
                    onSignOut = { signOutFromGoogle(context, credentialManager, scope) }
                )
            } else {
                FaslyMainScaffold(
                    profile = profile,
                    userEmail = userEmail,
                    viewModel = viewModel,
                    snackbarHostState = snackbarHostState,
                    isDarkTheme = isDarkTheme,
                    isOnline = isOnline,
                    pendingInviteToken = pendingInviteToken,
                    pendingPush = pendingPush,
                    onConsumePush = onConsumePush,
                    onConsumeInviteToken = onConsumeInviteToken,
                    onToggleDarkMode = onToggleDarkMode,
                    onSignOut = { signOutFromGoogle(context, credentialManager, scope) }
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
    isOnline: Boolean = true,
    pendingInviteToken: String? = null,
    pendingPush: PushTap? = null,
    onConsumePush: () -> Unit = {},
    onConsumeInviteToken: () -> Unit = {},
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
    var showPendingSignOutDialog by remember { mutableStateOf(false) }
    var pendingSignOutCount by remember { mutableStateOf(0) }
    var showCreateWorkspaceDialog by remember { mutableStateOf(false) }
    var newlyCreatedWorkspace by remember { mutableStateOf<TeacherWorkspace?>(null) }

    var showAddStudentDialog by remember { mutableStateOf(false) }
    var editingStudent by remember { mutableStateOf<Student?>(null) }
    var selectedStudentForSheet by remember { mutableStateOf<Student?>(null) }
    var groupsStudent by remember { mutableStateOf<Student?>(null) }
    var feeStudent by remember { mutableStateOf<Student?>(null) }

    val context = LocalContext.current
    var showQrScannerDialog by remember { mutableStateOf(false) }
    var lastQrScanResult by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
    var qrGroup by remember { mutableStateOf<String?>(null) }
    // the scanned code, the student and their groups, while the teacher says which class this is
    var qrGroupPick by remember { mutableStateOf<Triple<String, String, List<String>>?>(null) }
    // the other day being filled in; null records today, whenever the card is scanned
    var qrDate by remember { mutableStateOf<String?>(null) }
    val openQrScanner = { group: String?, date: String? ->
        lastQrScanResult = null
        qrGroup = group
        qrGroupPick = null
        qrDate = date?.takeIf { it != ArabicDateHelper.todayDateKey() }
        // the sheet being recorded must be the one being followed
        if (qrDate == null) viewModel.resetSelectedDateToToday()
        showQrScannerDialog = true
    }
    var showGroupAnnouncementsSheet by remember { mutableStateOf(false) }
    var showAssistantsSheet by remember { mutableStateOf(false) }
    var showSupportSheet by remember { mutableStateOf(false) }
    var showExamsSheet by remember { mutableStateOf(false) }
    var showScheduleSheet by remember { mutableStateOf(false) }
    var showMaterialsSheet by remember { mutableStateOf(false) }
    var showSmartAlertsSheet by remember { mutableStateOf(false) }
    // the group the attendance sheet was showing; null is every group
    var showDigestSheet by remember { mutableStateOf(false) }
    var showBrandingSheet by remember { mutableStateOf(false) }
    var digestGroup by remember { mutableStateOf<String?>(null) }
    var showLeaderboardSheet by remember { mutableStateOf(false) }
    var showFinanceSheet by remember { mutableStateOf(false) }

    // Phase 3 Teacher parity sheets
    var showSessionsBoardSheet by remember { mutableStateOf(false) }
    var showOnlineLessonsSheet by remember { mutableStateOf(false) }
    var showOnlineExamsSheet by remember { mutableStateOf(false) }
    var showBulkGradingSheet by remember { mutableStateOf(false) }
    var showPaymentMethodsSheet by remember { mutableStateOf(false) }
    var showPaymentReviewSheet by remember { mutableStateOf(false) }
    var showOnlinePaymentsSheet by remember { mutableStateOf(false) }
    var showWalletSheet by remember { mutableStateOf(false) }
    var showPlatformBillSheet by remember { mutableStateOf(false) }
    var showMarketplaceSheet by remember { mutableStateOf(false) }
    var showActivityLogSheet by remember { mutableStateOf(false) }
    var showNotificationsSheet by remember { mutableStateOf(false) }
    var showAddChooserDialog by remember { mutableStateOf(false) }
    var showStudentImportSheet by remember { mutableStateOf(false) }
    var readySheetStudent by remember { mutableStateOf<Student?>(null) }

    // Phase 4 Student parity state (student_dashboards projection)
    val studentCloudRepo = remember(context) { StudentCloudRepository(context) }
    var studentDashboards by remember { mutableStateOf<List<StudentDashboardDoc>>(emptyList()) }
    var selectedStudentDash by remember { mutableStateOf<StudentDashboardDoc?>(null) }
    var studentDashLoading by remember { mutableStateOf(false) }
    var showStudentInviteDialog by remember { mutableStateOf(false) }
    var activeInviteToken by remember { mutableStateOf("") }
    LaunchedEffect(pendingInviteToken) {
        if (!pendingInviteToken.isNullOrBlank()) {
            activeInviteToken = pendingInviteToken
            showStudentInviteDialog = true
            onConsumeInviteToken()
        }
    }
    var showStudentQuickLookup by remember { mutableStateOf(false) }
    var showStudentSupportSheet by remember { mutableStateOf(false) }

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
    val createdAssistant by viewModel.createdAssistant.collectAsStateWithLifecycle()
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
    val sessionChanges by viewModel.sessionChanges.collectAsStateWithLifecycle()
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

    val staffGranted = remember(myStaffAccess) { myStaffAccess?.let { StaffPermissions.granted(it) }.orEmpty() }
    fun may(permission: StaffPermission) = !isActiveAssistant || permission in staffGranted
    val canScanQr = may(StaffPermission.SCAN_QR)
    val canManageStudents = may(StaffPermission.STUDENTS)
    val canManageSubscriptions = may(StaffPermission.SUBSCRIPTIONS)
    val canSendGroupMessages = may(StaffPermission.GROUP_MESSAGES)
    val canManageExams = may(StaffPermission.EXAMS)
    val canManageLessons = may(StaffPermission.LESSONS)
    val canManageRequests = may(StaffPermission.REQUESTS)
    val canReviewPayments = may(StaffPermission.REVIEW_PAYMENTS)
    val canManageAssistants = !isActiveAssistant
    // the tabs whose data the rules open to this account
    val canSeeStudents = !isActiveAssistant || StaffPermissions.worksWithStudents(staffGranted)
    val namesOnly = isActiveAssistant && StaffPermissions.namesOnly(staffGranted)
    val openTabs = listOf(true, canSeeStudents, canSeeStudents || canScanQr, canManageSubscriptions)
    LaunchedEffect(openTabs, teacherTab, isWorkspaceShell) {
        if (isWorkspaceShell && !openTabs[teacherTab]) teacherTab = 0
    }
    val daySchedules = remember(workspaceSchedules, activeWorkspaceTeacherId) {
        workspaceSchedules.filter { it.teacherId == activeWorkspaceTeacherId }
    }
    val effectiveRecordedBy = if (isActiveAssistant) RecordedBy.ASSISTANT else RecordedBy.TEACHER
    val parityScope = rememberCoroutineScope()

    LaunchedEffect(isOnline, viewModel.currentUserId) {
        if (isOnline && activeMode != AccountMode.STUDENT && activeMode != AccountMode.GUARDIAN) {
            val rejected = com.nexora.edu.util.PendingAttendanceLog.reconcileWithServer(
                context = context,
                db = FirestoreProvider.getInstance(context)
            )
            if (rejected.isNotEmpty()) {
                val names = rejected.joinToString("، ") { it.studentName }
                viewModel.showMessage("تعذرت مزامنة حضور: $names — يرجى إعادة المحاولة")
            }
        }
    }

    val availableGroupNames = remember(teacherStudents) {
        teacherStudents.map { it.groupName }.filter { it.isNotBlank() }.distinct()
    }

    LaunchedEffect(activeMode, viewModel.currentUserId) {
        // a parent's dashboards are loaded by the view model
        if (activeMode == AccountMode.STUDENT) {
            studentDashLoading = true
            studentDashboards = studentCloudRepo.fetchStudentDashboards(viewModel.currentUserId)
            if (selectedStudentDash == null || studentDashboards.none { it.studentId == selectedStudentDash?.studentId }) {
                selectedStudentDash = studentDashboards.firstOrNull()
            }
            studentDashLoading = false
        }
    }

    // Alerts on this phone: who they are for, and the screen a pressed one opens
    val pushTarget: PushTarget? = when {
        activeMode == AccountMode.TEACHER -> PushTarget.Staff("TEACHER", viewModel.currentUserId)
        isActiveAssistant -> PushTarget.Staff("ASSISTANT", myStaffAccess!!.teacherId)
        activeMode == AccountMode.STUDENT -> PushTarget.Account(studentDashboards.map { it.studentId })
        activeMode == AccountMode.GUARDIAN -> PushTarget.Account(guardianStudents.map { it.id })
        else -> null
    }
    if (pushTarget != null) {
        PushAlertsHost(
            uid = viewModel.currentUserId,
            target = pushTarget,
            isOnline = isOnline,
            onMessage = { viewModel.showMessage(it) }
        )
    }
    var studentAgendaReload by remember { mutableIntStateOf(0) }
    LaunchedEffect(pendingPush, activeMode, isWorkspaceShell, studentDashboards) {
        val tap = pendingPush ?: return@LaunchedEffect
        when {
            activeMode == AccountMode.STUDENT -> {
                showAccountDialog = false
                studentTab = if (PushRules.accountScreen(tap.lessonId) == PushScreen.STUDENT_LESSONS) 2 else 0
                // the teacher who sent it; wait for the list when the app has just opened
                if (tap.teacherId.isNotEmpty()) {
                    if (studentDashboards.isEmpty()) return@LaunchedEffect
                    studentDashboards.firstOrNull { it.teacherId == tap.teacherId }?.let { selectedStudentDash = it }
                }
                studentAgendaReload++
                onConsumePush()
            }
            activeMode == AccountMode.GUARDIAN -> {
                showAccountDialog = false
                guardianTab = 0
                // on a fresh start the first load already brings the message
                if (guardianStudentsState is UiState.Success) viewModel.reloadGuardianPortal()
                onConsumePush()
            }
            isWorkspaceShell -> {
                showAccountDialog = false
                // a screen that is already open stays on top: closing it could lose what is being written in it
                when (PushRules.staffScreen(tap.url)) {
                    PushScreen.DASHBOARD -> teacherTab = 0
                    PushScreen.STUDENTS -> teacherTab = 1
                    PushScreen.ATTENDANCE -> teacherTab = 2
                    PushScreen.SUBSCRIPTIONS -> teacherTab = 3
                    PushScreen.ONLINE_PAYMENTS -> if (canManageAssistants) showOnlinePaymentsSheet = true else showNotificationsSheet = true
                    PushScreen.LESSONS -> if (canManageLessons) showOnlineLessonsSheet = true else showNotificationsSheet = true
                    PushScreen.EXAMS -> if (canManageExams) {
                        viewModel.ensureWorkspaceExamsLoaded()
                        showExamsSheet = true
                    } else {
                        showNotificationsSheet = true
                    }
                    PushScreen.ACTIVITY -> if (canManageAssistants) showActivityLogSheet = true else showNotificationsSheet = true
                    PushScreen.SETTINGS -> showAccountDialog = true
                    PushScreen.SUPPORT -> {
                        viewModel.ensureMySupportTicketsLoaded()
                        showSupportSheet = true
                    }
                    PushScreen.GROUP_MESSAGES -> if (canSendGroupMessages) {
                        viewModel.ensureWorkspaceAnnouncementsLoaded()
                        showGroupAnnouncementsSheet = true
                    } else {
                        showNotificationsSheet = true
                    }
                    PushScreen.PAYMENT_REVIEW -> if (canReviewPayments) showPaymentReviewSheet = true else showNotificationsSheet = true
                    PushScreen.PAYMENT_METHODS -> if (canManageAssistants) showPaymentMethodsSheet = true else showNotificationsSheet = true
                    PushScreen.PLATFORM_BILL -> if (canManageAssistants) showPlatformBillSheet = true else showNotificationsSheet = true
                    PushScreen.MARKETPLACE -> if (canManageRequests) showMarketplaceSheet = true else showNotificationsSheet = true
                    PushScreen.FINANCE -> if (canManageAssistants) {
                        viewModel.ensureTeacherExpensesLoaded()
                        showFinanceSheet = true
                    } else {
                        showNotificationsSheet = true
                    }
                    PushScreen.ASSISTANTS -> if (canManageAssistants) {
                        viewModel.ensureWorkspaceStaffLoaded()
                        showAssistantsSheet = true
                    } else {
                        showNotificationsSheet = true
                    }
                    PushScreen.NOTIFICATIONS, PushScreen.HOME, PushScreen.STUDENT_LESSONS -> showNotificationsSheet = true
                }
                onConsumePush()
            }
        }
    }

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

    // the centre's name and logo: one read while the app runs
    val showsBranding = isWorkspaceShell && !isOwnerInspecting
    var centerIdentity by remember(activeWorkspaceTeacherId) { mutableStateOf(BrandingRepository.cached(activeWorkspaceTeacherId)) }
    LaunchedEffect(activeWorkspaceTeacherId, showsBranding) {
        if (!showsBranding || activeWorkspaceTeacherId.isBlank() || centerIdentity != null) return@LaunchedEffect
        try {
            centerIdentity = BrandingRepository(FirestoreProvider.getInstance(context)).load(activeWorkspaceTeacherId)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // the platform's own name stays
        }
    }
    val centerBranding = centerIdentity?.shown?.takeIf { showsBranding }

    val topTitle = when {
        isOwnerInspecting -> "دعم: أ. ${currentInspected!!.teacherName}"
        activeMode == AccountMode.PLATFORM_OWNER -> stringResource(R.string.nav_owner_console)
        isWorkspaceShell -> when (teacherTab) {
            0 -> centerBranding?.centerName?.ifEmpty { null } ?: "Nexora Edu"
            1 -> stringResource(R.string.nav_students)
            2 -> "الحضور والانصراف"
            else -> "الاشتراكات"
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
        isOwnerInspecting -> "وضع الدعم • ${currentInspected!!.workspaceCode}"
        activeMode == AccountMode.PLATFORM_OWNER -> "مالك المنصة"
        isActiveAssistant -> "مساعد • أ. ${myStaffAccess!!.teacherName}"
        activeMode == AccountMode.ASSISTANT -> "بانتظار التفعيل"
        activeMode == AccountMode.TEACHER -> "معلم • تطبيق + ويب"
        activeMode == AccountMode.STUDENT -> "طالب • تطبيق + ويب"
        else -> "ولي أمر"
    }

    if (showExamsSheet && isWorkspaceShell && canManageExams) {
        ExamsAndGradesSheet(
            students = teacherStudents,
            exams = workspaceExams,
            canAdd = canManageExams,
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
            canAdd = canManageExams,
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

    if (showMaterialsSheet && isWorkspaceShell && (canManageStudents || canSendGroupMessages || canManageExams)) {
        StudyMaterialsSheet(
            students = teacherStudents,
            materials = workspaceMaterials,
            submissions = workspaceHomeworkSubmissions,
            canAdd = canManageStudents || canSendGroupMessages,
            canDelete = canManageAssistants,
            isBusy = isBusy,
            onAddMaterial = { group, type, title, desc, url, file, due, onDone ->
                viewModel.addStudyMaterial(
                    teacherId = activeWorkspaceTeacherId,
                    teacherName = activeWorkspaceTeacherName,
                    groupName = group,
                    materialType = type,
                    title = title,
                    description = desc,
                    resourceUrl = url,
                    file = file,
                    dueDateLabel = due,
                    studentsInWorkspace = teacherStudents,
                    onDone = onDone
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

    if (showBrandingSheet && showsBranding && canManageAssistants) {
        CenterBrandingSheet(
            teacherId = activeWorkspaceTeacherId,
            onSaved = { centerIdentity = it },
            onClose = { showBrandingSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }

    if (showDigestSheet && isWorkspaceShell && !namesOnly) {
        LaunchedEffect(hasMoreStudents, teacherStudents.size) {
            if (hasMoreStudents) viewModel.ensureAllStudentsLoaded()
        }
        DailyDigestSheet(
            teacherId = activeWorkspaceTeacherId,
            teacherName = activeWorkspaceTeacherName,
            students = teacherStudents,
            allLoaded = !hasMoreStudents,
            initialDateKey = selectedDateKey,
            initialGroup = digestGroup,
            // a full first page may have more behind it
            knownCharges = { month ->
                teacherSubs.takeIf { month == selectedMonthKey && it.isNotEmpty() && it.size < FaslyRepository.SUBSCRIPTIONS_PAGE_SIZE }
                    ?.takeIf { list -> list.all { it.monthKey == month && it.teacherId == activeWorkspaceTeacherId } }
            },
            canSend = canSendGroupMessages,
            onClose = { showDigestSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }

    if (showSmartAlertsSheet && isWorkspaceShell && !namesOnly) {
        SmartAlertsSheet(
            students = teacherStudents,
            attendance = teacherAttendance,
            subscriptions = teacherSubs,
            teacherName = activeWorkspaceTeacherName,
            onBack = { showSmartAlertsSheet = false }
        )
        return
    }

    if (showLeaderboardSheet && isWorkspaceShell && (canManageStudents || canManageExams)) {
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

    // --- Phase 3 Teacher Parity Sheets (with BackHandler so edge-swipe never exits the app) ---
    if (showSessionsBoardSheet && isWorkspaceShell && canManageExams) {
        BackHandler {
            viewModel.forgetSessionChanges()
            showSessionsBoardSheet = false
        }
        SessionsBoardSheet(
            teacherId = activeWorkspaceTeacherId,
            schedules = workspaceSchedules,
            availableGroups = availableGroupNames,
            onClose = {
                viewModel.forgetSessionChanges()
                showSessionsBoardSheet = false
            },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showOnlineLessonsSheet && isWorkspaceShell && canManageLessons) {
        BackHandler { showOnlineLessonsSheet = false }
        OnlineLessonsSheet(
            teacherId = activeWorkspaceTeacherId,
            availableGroups = availableGroupNames,
            canDelete = canManageAssistants,
            onClose = { showOnlineLessonsSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showOnlineExamsSheet && isWorkspaceShell && canManageExams) {
        BackHandler { showOnlineExamsSheet = false }
        OnlineExamsAndBankSheet(
            teacherId = activeWorkspaceTeacherId,
            defaultSubject = activeWorkspaceSubject ?: "عام",
            availableGroups = availableGroupNames,
            onClose = { showOnlineExamsSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showBulkGradingSheet && isWorkspaceShell && canManageExams) {
        BackHandler { showBulkGradingSheet = false }
        BulkGradingModal(
            teacherId = activeWorkspaceTeacherId,
            students = teacherStudents,
            onClose = { showBulkGradingSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showPaymentMethodsSheet && isWorkspaceShell && canManageAssistants) {
        BackHandler { showPaymentMethodsSheet = false }
        PaymentMethodsSheet(
            teacherId = activeWorkspaceTeacherId,
            onClose = { showPaymentMethodsSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showPaymentReviewSheet && isWorkspaceShell && canReviewPayments) {
        BackHandler { showPaymentReviewSheet = false }
        PaymentReviewSheet(
            teacherId = activeWorkspaceTeacherId,
            onClose = { showPaymentReviewSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showOnlinePaymentsSheet && isWorkspaceShell && canManageAssistants) {
        BackHandler { showOnlinePaymentsSheet = false }
        TeacherOnlinePaymentsSheet(
            teacherId = activeWorkspaceTeacherId,
            onClose = { showOnlinePaymentsSheet = false }
        )
        return
    }
    if (showWalletSheet && isWorkspaceShell && canManageAssistants) {
        BackHandler { showWalletSheet = false }
        TeacherWalletSheet(
            teacherId = activeWorkspaceTeacherId,
            onClose = { showWalletSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showPlatformBillSheet && isWorkspaceShell && canManageAssistants) {
        BackHandler { showPlatformBillSheet = false }
        PlatformBillSheet(
            teacherId = activeWorkspaceTeacherId,
            onClose = { showPlatformBillSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showMarketplaceSheet && isWorkspaceShell && canManageRequests) {
        BackHandler { showMarketplaceSheet = false }
        MarketplaceTeacherSheet(
            teacherId = activeWorkspaceTeacherId,
            teacherName = activeWorkspaceTeacherName,
            defaultSubject = activeWorkspaceSubject ?: "عام",
            requestsOnly = !canManageAssistants,
            onClose = { showMarketplaceSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showActivityLogSheet && isWorkspaceShell && canManageAssistants) {
        BackHandler { showActivityLogSheet = false }
        ActivityLogSheet(
            teacherId = activeWorkspaceTeacherId,
            onClose = { showActivityLogSheet = false }
        )
        return
    }
    if (showNotificationsSheet && isWorkspaceShell) {
        BackHandler { showNotificationsSheet = false }
        NotificationsInboxSheet(
            ownerUid = activeWorkspaceTeacherId,
            isAssistant = isActiveAssistant,
            canReviewPayments = canReviewPayments,
            onClose = { showNotificationsSheet = false }
        )
        return
    }
    if (showStudentImportSheet && isWorkspaceShell) {
        BackHandler { showStudentImportSheet = false }
        StudentImportSheet(
            existingStudents = teacherStudents,
            onImportBatch = { _, _ -> },
            onImportRows = { rows ->
                rows.forEach { r ->
                    viewModel.addStudent(
                        teacherId = activeWorkspaceTeacherId,
                        teacherName = activeWorkspaceTeacherName,
                        subject = activeWorkspaceSubject,
                        fullName = r["fullName"]?.toString().orEmpty(),
                        gradeLevel = r["gradeLevel"]?.toString().orEmpty(),
                        groupName = r["groupName"]?.toString().orEmpty(),
                        phone = r["phone"]?.toString().takeIf { !it.isNullOrBlank() },
                        guardianPhone = r["guardianPhone"]?.toString().takeIf { !it.isNullOrBlank() },
                        monthlyFee = (r["monthlyFee"] as? Number)?.toDouble() ?: 0.0,
                        notes = r["notes"]?.toString().takeIf { !it.isNullOrBlank() },
                        onSuccess = {}
                    )
                }
            },
            onClose = { showStudentImportSheet = false },
            onToast = { viewModel.showMessage(it) }
        )
        return
    }
    if (showStudentQuickLookup && (activeMode == AccountMode.STUDENT || activeMode == AccountMode.GUARDIAN)) {
        BackHandler { showStudentQuickLookup = false }
        QuickPortalLookupSheet(onClose = { showStudentQuickLookup = false })
        return
    }
    if (showStudentSupportSheet && (activeMode == AccountMode.STUDENT || activeMode == AccountMode.GUARDIAN)) {
        BackHandler { showStudentSupportSheet = false }
        StudentSupportAndContactSheet(
            uid = viewModel.currentUserId,
            name = profile.displayName,
            email = userEmail,
            phone = profile.phone.orEmpty(),
            onClose = { showStudentSupportSheet = false },
            onToast = { viewModel.showMessage(it) }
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
                            maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            color = when {
                                isDashboardHeroTop && !isDarkTheme -> androidx.compose.ui.graphics.Color.White
                                else -> MaterialTheme.colorScheme.onSurface
                            }
                        )
                        Text(
                            text = modeSubtitle,
                            style = MaterialTheme.typography.labelSmall,
                            maxLines = 1,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                            color = when {
                                isDashboardHeroTop && !isDarkTheme -> androidx.compose.ui.graphics.Color(0xFFDBEAFE)
                                else -> MaterialTheme.colorScheme.primary
                            }
                        )
                    }
                },
                navigationIcon = {
                    CenterLogoImage(centerBranding?.logoDataUrl, Modifier.padding(start = 12.dp).size(36.dp))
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
                    if (isWorkspaceShell) {
                        IconButton(onClick = { showNotificationsSheet = true }) {
                            Icon(
                                imageVector = Icons.Filled.Notifications,
                                contentDescription = "الإشعارات",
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
                                if (!openTabs[idx]) return@forEachIndexed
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
                                            canManageStudents -> showAddChooserDialog = true
                                            canScanQr -> {
                                                openQrScanner(null, null)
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
                                if (!openTabs[idx]) return@forEachIndexed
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
                                Triple("الرئيسية", Icons.Filled.Dashboard, Icons.Outlined.Dashboard),
                                Triple("استكشف", Icons.Filled.Explore, Icons.Outlined.Explore),
                                Triple("الدروس", Icons.Filled.PlayLesson, Icons.Outlined.PlayLesson),
                                Triple("الدفع", Icons.Filled.Payments, Icons.Outlined.Payments),
                                Triple("حسابي", Icons.Filled.Badge, Icons.Outlined.Badge)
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
                                    openQrScanner(null, null)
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
                                onOpenSessionsBoard = { showSessionsBoardSheet = true },
                                onOpenOnlineLessons = { showOnlineLessonsSheet = true },
                                onOpenOnlineExams = { showOnlineExamsSheet = true },
                                onOpenBulkGrading = { showBulkGradingSheet = true },
                                onOpenPaymentReview = { showPaymentReviewSheet = true },
                                onOpenPaymentMethods = { showPaymentMethodsSheet = true },
                                onOpenOnlinePayments = { showOnlinePaymentsSheet = true },
                                onOpenWallet = { showWalletSheet = true },
                                onOpenPlatformBill = { showPlatformBillSheet = true },
                                onOpenMarketplace = { showMarketplaceSheet = true },
                                onOpenActivityLog = { showActivityLogSheet = true },
                                onOpenStudentImport = { showStudentImportSheet = true },
                                canReviewPayments = canReviewPayments,
                                canOpenAttendance = openTabs[2],
                                namesOnly = namesOnly,
                                canManageExams = canManageExams,
                                canManageLessons = canManageLessons,
                                canManageRequests = canManageRequests,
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
                                allLoaded = !hasMoreStudents,
                                namesOnly = namesOnly,
                                canAddStudent = canManageStudents,
                                schedules = daySchedules,
                                sessionChanges = sessionChanges,
                                onDebouncedSearch = { q -> viewModel.searchStudentsServerSide(q) },
                                onOpenQrScanner = { group -> openQrScanner(group, selectedDateKey) },
                                onOpenDigest = { group ->
                                    digestGroup = group
                                    showDigestSheet = true
                                },
                                onShiftDate = { viewModel.shiftSelectedDate(it) },
                                onResetToday = { viewModel.resetSelectedDateToToday() },
                                onShiftMonth = { viewModel.shiftSelectedMonth(it) },
                                onSetStatus = { row, status, rec ->
                                    if (canScanQr) {
                                        viewModel.recordTeacherAttendance(
                                            student = row.student,
                                            groupId = row.groupId,
                                            dateKey = selectedDateKey,
                                            status = status,
                                            existingRecord = rec,
                                            recordedBy = effectiveRecordedBy
                                        )
                                    } else {
                                        viewModel.showMessage("ليس لديك صلاحية تعديل الحضور")
                                    }
                                },
                                onRecordCheckOut = { row, rec ->
                                    if (canScanQr) {
                                        viewModel.recordTeacherCheckOut(
                                            student = row.student,
                                            dateKey = selectedDateKey,
                                            existingRecord = rec,
                                            recordedBy = effectiveRecordedBy
                                        )
                                    } else {
                                        viewModel.showMessage("ليس لديك صلاحية تسجيل الانصراف")
                                    }
                                },
                                onMarkAllPresent = { rows ->
                                    if (canScanQr) {
                                        viewModel.markAllPresent(
                                            rows = rows,
                                            dateKey = selectedDateKey,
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
                                        onSaveDiscount = { student, targetMonthKey, deal, existing ->
                                            viewModel.saveChargeDiscount(student, targetMonthKey, deal, existing)
                                        },
                                        onCancelPayment = { charge, reason -> viewModel.cancelPayment(charge, reason) },
                                        onSavePayment = { student, targetMonthKey, deal, method, paidDate, notes, existing ->
                                            viewModel.saveSubscriptionPayment(
                                                student = student,
                                                monthKey = targetMonthKey,
                                                deal = deal,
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
                            0 -> StudentParityHomeTab(
                                dashboards = studentDashboards,
                                selectedDashboard = selectedStudentDash,
                                onSelectDashboard = { selectedStudentDash = it },
                                loading = studentDashLoading,
                                reloadKey = studentAgendaReload,
                                onOpenInviteDialog = { showStudentInviteDialog = true },
                                onOpenPortalLookup = { showStudentQuickLookup = true },
                                onRefresh = {
                                    parityScope.launch {
                                        studentDashLoading = true
                                        studentDashboards = studentCloudRepo.fetchStudentDashboards(viewModel.currentUserId)
                                        selectedStudentDash = studentDashboards.firstOrNull()
                                        studentDashLoading = false
                                    }
                                }
                            )
                            1 -> StudentExploreTab(
                                uid = viewModel.currentUserId,
                                defaultStudentName = profile.displayName,
                                defaultPhone = profile.phone.orEmpty(),
                                defaultGrade = profile.gradeLevel.orEmpty(),
                                onToast = { viewModel.showMessage(it) }
                            )
                            2 -> StudentLessonsAndExamsTab(
                                dashboard = selectedStudentDash,
                                onToast = { viewModel.showMessage(it) }
                            )
                            3 -> StudentPaymentsTab(
                                uid = viewModel.currentUserId,
                                studentName = profile.displayName,
                                studentEmail = userEmail,
                                studentPhone = profile.phone.orEmpty(),
                                dashboard = selectedStudentDash,
                                isOnline = isOnline,
                                onToast = { viewModel.showMessage(it) }
                            )
                            else -> Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .verticalScroll(rememberScrollState())
                                    .padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Text("حسابي وبطاقة الطالب", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                                selectedStudentDash?.let { doc ->
                                    StudentDigitalIdCard(doc)
                                    StudentAttendanceHistorySection(doc)
                                } ?: Text("انضم لمعلم أولاً لعرض بطاقتك وسجل حضورك")
                                FilledTonalButton(
                                    onClick = { showStudentSupportSheet = true },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Icon(Icons.Filled.SupportAgent, null)
                                    Spacer(Modifier.width(8.dp))
                                    Text("الدعم الفني والتواصل")
                                }
                            }
                        }
                    }
                    else -> {
                        val guardianLoad = guardianStudentsState
                        when {
                            guardianLoad is UiState.Loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator()
                            }
                            guardianLoad is UiState.Error -> Box(Modifier.padding(16.dp)) {
                                EmptyStateCard(
                                    icon = Icons.Filled.FamilyRestroom,
                                    title = "تعذر تحميل البيانات",
                                    subtitle = guardianLoad.message,
                                    actionLabel = "حاول تاني",
                                    onAction = { viewModel.reloadGuardianPortal() }
                                )
                            }
                            guardianTab == 0 -> GuardianPortalOverviewTab(
                                linkedChildren = guardianStudents,
                                attendance = guardianAttendance,
                                subscriptions = guardianSubs,
                                announcements = recipientAnnouncements,
                                exams = guardianExams,
                                schedules = recipientSchedules,
                                materials = recipientMaterials,
                                homeworkSubmissions = guardianHomeworkSubmissions,
                                isBusy = isBusy,
                                onLinkGuardianCode = { code -> viewModel.linkGuardianByCode(code) },
                                onOpenInviteLink = { showStudentInviteDialog = true }
                            )
                            guardianTab == 1 -> StudentAttendanceTab(attendance = guardianAttendance)
                            else -> StudentSubscriptionsTab(subscriptions = guardianSubs)
                        }
                    }
                }
            }
        }
    }

    if (showAccountDialog) {
        BackHandler { showAccountDialog = false }
        com.nexora.edu.ui.UserProfileSettingsSheet(
            profile = profile,
            email = userEmail,
            isDarkTheme = isDarkTheme,
            isPlatformOwner = viewModel.isPlatformOwnerAccount,
            onToggleDarkMode = onToggleDarkMode,
            onOpenSupport = {
                viewModel.ensureMySupportTicketsLoaded()
                showSupportSheet = true
            },
            onActivateWorkspaceCode = { code -> viewModel.activateTeacherWorkspace(code) },
            onProfileSaved = { viewModel.refreshActiveView() },
            onStatusMessage = { msg -> viewModel.showMessage(msg) },
            onSignOut = {
                val pending = com.nexora.edu.util.PendingAttendanceLog.list(context)
                if (pending.isNotEmpty()) {
                    pendingSignOutCount = pending.size
                    showPendingSignOutDialog = true
                } else {
                    com.nexora.edu.ui.ExamDraftStore.clearAll(context)
                    onSignOut()
                }
            },
            onClose = { showAccountDialog = false },
            pushTarget = pushTarget,
            onOpenBranding = if (showsBranding && canManageAssistants) ({ showBrandingSheet = true }) else null
        )
        if (showPendingSignOutDialog) {
            AlertDialog(
                onDismissRequest = { showPendingSignOutDialog = false },
                title = { Text("عمليات لم تتم مزامنتها") },
                text = {
                    Text("لديك $pendingSignOutCount عملية حضور أو انصراف لم تتم مزامنتها مع السيرفر بعد. هل تريد الانتظار حتى تكتمل المزامنة؟")
                },
                confirmButton = {
                    Button(
                        onClick = {
                            showPendingSignOutDialog = false
                            parityScope.launch {
                                val rejected = com.nexora.edu.util.PendingAttendanceLog.reconcileWithServer(
                                    context = context,
                                    db = FirestoreProvider.getInstance(context)
                                )
                                if (rejected.isNotEmpty()) {
                                    val names = rejected.joinToString("، ") { it.studentName }
                                    viewModel.showMessage("تعذرت مزامنة حضور: $names")
                                } else {
                                    viewModel.showMessage("تمت مزامنة العمليات المعلقة بنجاح")
                                }
                            }
                        }
                    ) {
                        Text("انتظر المزامنة")
                    }
                },
                dismissButton = {
                    TextButton(
                        onClick = {
                            showPendingSignOutDialog = false
                            com.nexora.edu.util.PendingAttendanceLog.clearAll(context)
                            com.nexora.edu.ui.ExamDraftStore.clearAll(context)
                            onSignOut()
                        }
                    ) {
                        Text("خروج على أي حال")
                    }
                }
            )
        }
        return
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
                            readySheetStudent = createdStudent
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
            onManageGroups = if (canManageStudents) {
                { groupsStudent = freshStudent }
            } else null,
            onEditFee = if (canManageSubscriptions) {
                { feeStudent = freshStudent }
            } else null,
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

    // keeps the open student sheet and the lists in step with what the server answered
    val onStudentUpdated: (Student) -> Unit = { updated ->
        viewModel.applyStudentUpdate(updated)
        if (selectedStudentForSheet?.id == updated.id) selectedStudentForSheet = updated
    }
    groupsStudent?.let { stu ->
        StudentGroupsModal(
            student = stu,
            availableGroups = remember(teacherStudents) {
                teacherStudents.flatMap { s -> StudentGroups.of(s).map { it.name } }.distinct().sorted()
            },
            onDismiss = { groupsStudent = null },
            onToast = { viewModel.showMessage(it) },
            onChanged = { updated ->
                groupsStudent = updated
                onStudentUpdated(updated)
            }
        )
    }
    feeStudent?.let { stu ->
        FeeSetupDialog(
            student = stu,
            onDismiss = { feeStudent = null },
            onToast = { viewModel.showMessage(it) },
            onUpdated = onStudentUpdated
        )
    }

    // a past day shows only what was recorded, so it needs no timetable
    val needsTimetable = isWorkspaceShell && teacherTab == 2 && selectedDateKey >= ArabicDateHelper.todayDateKey()
    LaunchedEffect(needsTimetable, activeWorkspaceTeacherId) {
        if (needsTimetable) viewModel.ensureDayClassesLoaded()
    }

    val needsAllStudents = !activeWorkspaceTeacherId.isNullOrBlank() && (teacherTab == 2 || showQrScannerDialog)
    LaunchedEffect(needsAllStudents, hasMoreStudents, teacherStudents.size) {
        if (needsAllStudents && hasMoreStudents) viewModel.ensureAllStudentsLoaded()
    }

    if (showQrScannerDialog && canScanQr) {
        val scan = { rawQr: String, group: String? ->
            viewModel.handleQrScanAttendance(
                rawQr = rawQr,
                workspaceTeacherId = activeWorkspaceTeacherId,
                students = teacherStudents,
                scanDate = qrDate,
                recordedBy = effectiveRecordedBy,
                groupName = group,
                onPickGroup = { student, groups -> qrGroupPick = Triple(rawQr, student.fullName, groups) },
                onResult = { ok, msg ->
                    lastQrScanResult = ok to msg
                }
            )
        }
        qrGroupPick?.let { (rawQr, studentName, groups) ->
            AlertDialog(
                onDismissRequest = {
                    qrGroupPick = null
                    lastQrScanResult = false to "لم يتم اختيار المجموعة، فلم يُسجَّل الحضور"
                },
                title = { Text("$studentName في أكتر من مجموعة") },
                text = {
                    Column {
                        Text("الحضور ده لأنهي مجموعة؟")
                        groups.forEach { group ->
                            TextButton(
                                onClick = {
                                    qrGroupPick = null
                                    scan(rawQr, group)
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) { Text(group) }
                        }
                    }
                },
                confirmButton = {}
            )
        }
        QrAttendanceScannerDialog(
            isBusy = isBusy,
            lastScanResult = lastQrScanResult,
            scanDate = qrDate,
            onQrDetected = { rawQr -> if (qrGroupPick == null) scan(rawQr, qrGroup) },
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
            createdAssistant = createdAssistant,
            onCreateAssistant = { input, onError ->
                viewModel.createAssistantAccount(activeWorkspaceTeacherId, activeWorkspaceTeacherName, input, onError)
            },
            onCreatedSeen = viewModel::clearCreatedAssistant,
            onSetActive = { staff, active -> viewModel.setStaffActive(staff, active) },
            onSetPermission = { staff, permission, on -> viewModel.setStaffPermission(staff, permission, on) },
            onDeleteInvite = { inv ->
                viewModel.deleteAssistantInvite(inv)
            },
            onDetailsCopied = { viewModel.showMessage("تم نسخ بيانات دخول المساعد") },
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

    if (showStudentInviteDialog) {
        InviteOnboardingDialog(
            isGuardian = activeMode == AccountMode.GUARDIAN,
            initialToken = activeInviteToken,
            onDismiss = {
                showStudentInviteDialog = false
                activeInviteToken = ""
            },
            onRedeemed = {
                parityScope.launch {
                    if (activeMode == AccountMode.GUARDIAN) {
                        viewModel.reloadGuardianPortal(afterLinking = true)
                    } else {
                        studentDashboards = studentCloudRepo.fetchStudentDashboards(viewModel.currentUserId)
                        selectedStudentDash = studentDashboards.firstOrNull()
                    }
                }
            },
            onToast = { viewModel.showMessage(it) }
        )
    }
    if (showAddChooserDialog) {
        AddStudentChooserDialog(
            onDismiss = { showAddChooserDialog = false },
            onAddNew = { showAddStudentDialog = true },
            onOpenImport = { showStudentImportSheet = true },
            onManageExistingGroups = { teacherTab = 1 }
        )
    }
    readySheetStudent?.let { stu ->
        StudentReadySheet(
            student = stu,
            teacherName = activeWorkspaceTeacherName,
            subject = activeWorkspaceSubject,
            onDismiss = { readySheetStudent = null },
            onToast = { viewModel.showMessage(it) }
        )
    }
}
