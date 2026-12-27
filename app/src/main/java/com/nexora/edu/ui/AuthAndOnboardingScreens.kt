package com.nexora.edu.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AdminPanelSettings
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.FamilyRestroom
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.ManageAccounts
import androidx.compose.material.icons.filled.MarkEmailRead
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.PhoneAndroid
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.QrCode2
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.MenuAnchorType
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.credentials.CredentialManager
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.nexora.edu.R
import com.nexora.edu.auth.EmailAuthHelper
import com.nexora.edu.auth.TeacherPendingSignup
import com.nexora.edu.auth.attemptAutoSignIn
import com.nexora.edu.auth.onGoogleSignInClicked
import com.nexora.edu.data.AccountMode
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.ui.theme.LocalIsDarkTheme
import com.nexora.edu.ui.theme.RoyalBlue
import com.nexora.edu.ui.theme.RoyalBlueDeep
import com.nexora.edu.ui.theme.StatusDangerBg
import com.nexora.edu.ui.theme.StatusDangerFg
import com.nexora.edu.ui.theme.StatusSuccessBg
import com.nexora.edu.ui.theme.StatusSuccessFg
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Unified Arabic RTL Entry Screen for Nexora Edu (Teacher + Student + Quick Student Portal Lookup).
 * Mirrors web-teacher/src/components/AuthGateScreen.tsx and web-student/src/components/AccountAuthForm.tsx.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AuthScreen(
    onAuthSuccess: () -> Unit,
    onToggleTheme: (() -> Unit)? = null,
    onOpenQuickPortalLookup: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val credentialManager = remember(context) { CredentialManager.create(context) }
    val isDark = LocalIsDarkTheme.current

    // 0 = Teacher, 1 = Student
    var portalRole by remember { mutableIntStateOf(0) }
    // 0 = Sign In, 1 = Sign Up
    var authTab by remember { mutableIntStateOf(0) }

    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var passwordVisible by remember { mutableStateOf(false) }

    // Shared signup fields
    var displayName by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }

    // Teacher signup fields
    var subject by remember { mutableStateOf("") }
    var educationalStage by remember { mutableStateOf("") }
    var referralCode by remember { mutableStateOf("") }

    // Student signup fields
    var guardianPhone by remember { mutableStateOf("") }
    var gradeLevel by remember { mutableStateOf(ParityUtils.GRADE_LEVELS[9]) }
    var governorate by remember { mutableStateOf("القاهرة") }
    var city by remember { mutableStateOf("") }
    var gradeMenuOpen by remember { mutableStateOf(false) }
    var govMenuOpen by remember { mutableStateOf(false) }

    var isBusy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var infoMessage by remember { mutableStateOf<String?>(null) }
    var showResetDialog by remember { mutableStateOf(false) }

    // Firebase Auth already persists signed-in sessions via currentUser/authStateFlow.
    // Do not auto-invoke CredentialManager on screen mount (causes ANR/lag on emulators and steals focus from Email/Password fields).

    Box(
        contentAlignment = Alignment.TopCenter,
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(
                        MaterialTheme.colorScheme.background,
                        MaterialTheme.colorScheme.surfaceContainerLow
                    )
                )
            )
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            modifier = Modifier
                .widthIn(max = 540.dp)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 14.dp)
        ) {
            // Top bar with Nexora brand & theme toggle
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Surface(
                        color = RoyalBlue,
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(
                            imageVector = Icons.Filled.School,
                            contentDescription = null,
                            tint = Color.White,
                            modifier = Modifier
                                .padding(8.dp)
                                .size(22.dp)
                        )
                    }
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = "Nexora Edu",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = MaterialTheme.colorScheme.onBackground
                        )
                        Text(
                            text = "منصة المعلم والطالب الموحدة",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                if (onToggleTheme != null) {
                    IconButton(onClick = onToggleTheme) {
                        Icon(
                            imageVector = if (isDark) Icons.Filled.LightMode else Icons.Filled.DarkMode,
                            contentDescription = "تبديل المظهر",
                            tint = MaterialTheme.colorScheme.primary
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(14.dp))

            // Compact Hero Banner
            Card(
                shape = MaterialTheme.shapes.extraLarge,
                elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .height(140.dp)
            ) {
                Box(modifier = Modifier.fillMaxSize()) {
                    Image(
                        painter = painterResource(id = R.drawable.img_welcome_hero_1797272841241),
                        contentDescription = stringResource(R.string.cd_welcome_illustration),
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                    Box(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(
                                Brush.horizontalGradient(
                                    listOf(
                                        RoyalBlueDeep.copy(alpha = 0.88f),
                                        RoyalBlue.copy(alpha = 0.55f)
                                    )
                                )
                            )
                    )
                    Column(
                        modifier = Modifier
                            .align(Alignment.CenterStart)
                            .padding(18.dp)
                    ) {
                        Text(
                            text = if (portalRole == 0) "بوابة المعلمين والمساعدين" else "بوابة الطلاب وأولياء الأمور",
                            style = MaterialTheme.typography.titleLarge,
                            fontWeight = FontWeight.Bold,
                            color = Color.White
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(
                            text = if (portalRole == 0) {
                                "حضور QR • اشتراكات • حصص أونلاين • امتحانات • متجر المعلم"
                            } else {
                                "بطاقة الطالب • استكشاف المعلمين • الدروس • الامتحانات • المدفوعات"
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = Color.White.copy(alpha = 0.92f)
                        )
                    }
                }
            }

            Spacer(modifier = Modifier.height(16.dp))

            // Role selector chips: Teacher vs Student
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                FilterChip(
                    selected = portalRole == 0,
                    onClick = {
                        portalRole = 0
                        errorMessage = null
                    },
                    label = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.School, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("معلم", fontWeight = FontWeight.Bold)
                        }
                    },
                    modifier = Modifier.weight(1f)
                )
                FilterChip(
                    selected = portalRole == 1,
                    onClick = {
                        portalRole = 1
                        errorMessage = null
                    },
                    label = {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.Person, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("طالب", fontWeight = FontWeight.Bold)
                        }
                    },
                    modifier = Modifier.weight(1f)
                )
            }

            Spacer(modifier = Modifier.height(12.dp))

            // Auth Card
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    TabRow(selectedTabIndex = authTab) {
                        Tab(
                            selected = authTab == 0,
                            onClick = { authTab = 0; errorMessage = null },
                            text = { Text("تسجيل الدخول", fontWeight = FontWeight.Bold) }
                        )
                        Tab(
                            selected = authTab == 1,
                            onClick = { authTab = 1; errorMessage = null },
                            text = { Text("إنشاء حساب", fontWeight = FontWeight.Bold) }
                        )
                    }

                    Spacer(modifier = Modifier.height(16.dp))

                    if (errorMessage != null) {
                        Surface(
                            color = MaterialTheme.colorScheme.errorContainer,
                            contentColor = MaterialTheme.colorScheme.onErrorContainer,
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 12.dp)
                        ) {
                            Text(
                                text = errorMessage!!,
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    if (infoMessage != null) {
                        Surface(
                            color = StatusSuccessBg,
                            contentColor = StatusSuccessFg,
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 12.dp)
                        ) {
                            Text(
                                text = infoMessage!!,
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.padding(10.dp)
                            )
                        }
                    }

                    if (authTab == 1) {
                        OutlinedTextField(
                            value = displayName,
                            onValueChange = { displayName = it },
                            label = { Text(if (portalRole == 0) "الاسم الكامل للمعلم" else "اسم الطالب ثلاثياً") },
                            leadingIcon = { Icon(Icons.Filled.Person, null) },
                            singleLine = true,
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                    }

                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("البريد الإلكتروني") },
                        leadingIcon = { Icon(Icons.Filled.Email, null) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        singleLine = true,
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier.fillMaxWidth()
                    )

                    Spacer(modifier = Modifier.height(10.dp))

                    OutlinedTextField(
                        value = password,
                        onValueChange = { password = it },
                        label = { Text("كلمة المرور") },
                        leadingIcon = { Icon(Icons.Filled.Lock, null) },
                        trailingIcon = {
                            IconButton(onClick = { passwordVisible = !passwordVisible }) {
                                Icon(
                                    if (passwordVisible) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                                    contentDescription = null
                                )
                            }
                        },
                        visualTransformation = if (passwordVisible) VisualTransformation.None else PasswordVisualTransformation(),
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                        singleLine = true,
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier.fillMaxWidth()
                    )

                    if (authTab == 1) {
                        Spacer(modifier = Modifier.height(6.dp))
                        PasswordRulesHint(password)
                        Spacer(modifier = Modifier.height(10.dp))

                        OutlinedTextField(
                            value = phone,
                            onValueChange = { phone = it },
                            label = { Text("رقم الهاتف (مثال: 01012345678)") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                            singleLine = true,
                            shape = MaterialTheme.shapes.medium,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Spacer(modifier = Modifier.height(10.dp))

                        if (portalRole == 0) {
                            OutlinedTextField(
                                value = subject,
                                onValueChange = { subject = it },
                                label = { Text("المادة الدراسية") },
                                singleLine = true,
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            OutlinedTextField(
                                value = educationalStage,
                                onValueChange = { educationalStage = it },
                                label = { Text("المرحلة التعليمية (اختياري)") },
                                singleLine = true,
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            OutlinedTextField(
                                value = referralCode,
                                onValueChange = { referralCode = it.uppercase() },
                                label = { Text("كود الإحالة (اختياري — REF-...)") },
                                singleLine = true,
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier.fillMaxWidth()
                            )
                        } else {
                            OutlinedTextField(
                                value = guardianPhone,
                                onValueChange = { guardianPhone = it },
                                label = { Text("رقم هاتف ولي الأمر (اختياري)") },
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                                singleLine = true,
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier.fillMaxWidth()
                            )
                            Spacer(modifier = Modifier.height(10.dp))
                            ExposedDropdownMenuBox(
                                expanded = gradeMenuOpen,
                                onExpandedChange = { gradeMenuOpen = !gradeMenuOpen }
                            ) {
                                OutlinedTextField(
                                    value = gradeLevel,
                                    onValueChange = {},
                                    readOnly = true,
                                    label = { Text("الصف الدراسي") },
                                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(gradeMenuOpen) },
                                    modifier = Modifier
                                        .menuAnchor(MenuAnchorType.PrimaryNotEditable)
                                        .fillMaxWidth()
                                )
                                ExposedDropdownMenu(
                                    expanded = gradeMenuOpen,
                                    onDismissRequest = { gradeMenuOpen = false }
                                ) {
                                    ParityUtils.GRADE_LEVELS.forEach { g ->
                                        DropdownMenuItem(
                                            text = { Text(g) },
                                            onClick = { gradeLevel = g; gradeMenuOpen = false }
                                        )
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            ExposedDropdownMenuBox(
                                expanded = govMenuOpen,
                                onExpandedChange = { govMenuOpen = !govMenuOpen }
                            ) {
                                OutlinedTextField(
                                    value = governorate,
                                    onValueChange = {},
                                    readOnly = true,
                                    label = { Text("المحافظة") },
                                    trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(govMenuOpen) },
                                    modifier = Modifier
                                        .menuAnchor(MenuAnchorType.PrimaryNotEditable)
                                        .fillMaxWidth()
                                )
                                ExposedDropdownMenu(
                                    expanded = govMenuOpen,
                                    onDismissRequest = { govMenuOpen = false }
                                ) {
                                    ParityUtils.EGYPT_GOVERNORATES.forEach { g ->
                                        DropdownMenuItem(
                                            text = { Text(g) },
                                            onClick = { governorate = g; govMenuOpen = false }
                                        )
                                    }
                                }
                            }
                            Spacer(modifier = Modifier.height(10.dp))
                            OutlinedTextField(
                                value = city,
                                onValueChange = { city = it },
                                label = { Text("المدينة / المنطقة (اختياري)") },
                                singleLine = true,
                                shape = MaterialTheme.shapes.medium,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    } else {
                        Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.CenterEnd) {
                            TextButton(onClick = { showResetDialog = true }) {
                                Text("نسيت كلمة المرور؟")
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(8.dp))

                    Button(
                        onClick = {
                            errorMessage = null
                            infoMessage = null
                            if (email.isBlank() || password.isBlank()) {
                                errorMessage = "أدخل البريد الإلكتروني وكلمة المرور"
                                return@Button
                            }
                            if (authTab == 1 && displayName.trim().length < 2) {
                                errorMessage = "أدخل الاسم الكامل"
                                return@Button
                            }
                            isBusy = true
                            scope.launch {
                                try {
                                    if (authTab == 0) {
                                        EmailAuthHelper.signInWithEmail(email, password)
                                        onAuthSuccess()
                                    } else if (portalRole == 0) {
                                        EmailAuthHelper.signUpTeacherWithEmail(
                                            context = context,
                                            email = email,
                                            password = password,
                                            displayName = displayName,
                                            subject = subject.ifBlank { "عام" },
                                            educationalStage = educationalStage,
                                            phone = phone,
                                            referralCode = referralCode
                                        )
                                        infoMessage = "تم إنشاء الحساب وإرسال رابط التفعيل إلى بريدك الإلكتروني."
                                        onAuthSuccess()
                                    } else {
                                        EmailAuthHelper.signUpStudentWithEmail(
                                            context = context,
                                            email = email,
                                            password = password,
                                            displayName = displayName,
                                            phone = phone,
                                            guardianPhone = guardianPhone,
                                            gradeLevel = gradeLevel,
                                            governorate = governorate,
                                            city = city
                                        )
                                        onAuthSuccess()
                                    }
                                } catch (e: Throwable) {
                                    errorMessage = EmailAuthHelper.mapAuthError(e)
                                } finally {
                                    isBusy = false
                                }
                            }
                        },
                        enabled = !isBusy,
                        shape = MaterialTheme.shapes.medium,
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.primary),
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(52.dp)
                    ) {
                        if (isBusy) {
                            CircularProgressIndicator(
                                color = MaterialTheme.colorScheme.onPrimary,
                                strokeWidth = 2.dp,
                                modifier = Modifier.size(20.dp)
                            )
                        } else {
                            Text(
                                text = if (authTab == 0) "تسجيل الدخول" else "إنشاء حساب جديد",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }

                    Spacer(modifier = Modifier.height(12.dp))
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        HorizontalDivider(Modifier.weight(1f))
                        Text(
                            text = "  أو  ",
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        HorizontalDivider(Modifier.weight(1f))
                    }
                    Spacer(modifier = Modifier.height(12.dp))

                    OutlinedButton(
                        onClick = {
                            errorMessage = null
                            isBusy = true
                            onGoogleSignInClicked(
                                context = context,
                                credentialManager = credentialManager,
                                onAuthSuccess = {
                                    isBusy = false
                                    onAuthSuccess()
                                },
                                onAuthError = { msg ->
                                    isBusy = false
                                    errorMessage = msg
                                },
                                scope = scope,
                                onAuthCancelled = { isBusy = false }
                            )
                        },
                        enabled = !isBusy,
                        shape = MaterialTheme.shapes.medium,
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(50.dp)
                            .testTag("google_sign_in_button")
                    ) {
                        Text(
                            text = stringResource(R.string.sign_in_with_google),
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }

            if (onOpenQuickPortalLookup != null) {
                Spacer(modifier = Modifier.height(12.dp))
                OutlinedButton(
                    onClick = onOpenQuickPortalLookup,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Filled.QrCode2, null, Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("دخول سريع للطالب/ولي الأمر بالكود والهاتف")
                }
            }

            Spacer(modifier = Modifier.height(10.dp))
            val uriHandler = LocalUriHandler.current
            TextButton(
                onClick = { runCatching { uriHandler.openUri("https://nexoraedu.app/privacy") } },
                modifier = Modifier.testTag("privacy_policy_link")
            ) {
                Text(
                    text = "سياسة الخصوصية • Privacy Policy",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }

    if (showResetDialog) {
        var resetEmail by remember { mutableStateOf(email) }
        var resetBusy by remember { mutableStateOf(false) }
        var resetMsg by remember { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!resetBusy) showResetDialog = false },
            title = { Text("استعادة كلمة المرور") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "سنرسل رابط إعادة تعيين كلمة المرور إلى بريدك الإلكتروني.",
                        style = MaterialTheme.typography.bodySmall
                    )
                    OutlinedTextField(
                        value = resetEmail,
                        onValueChange = { resetEmail = it },
                        label = { Text("البريد الإلكتروني") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (resetMsg != null) {
                        Text(resetMsg!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.primary)
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !resetBusy && resetEmail.isNotBlank(),
                    onClick = {
                        resetBusy = true
                        scope.launch {
                            try {
                                EmailAuthHelper.sendPasswordReset(
                                    resetEmail,
                                    if (portalRole == 0) "teacher" else "student"
                                )
                                resetMsg = "تم إرسال الرابط إلى بريدك الإلكتروني."
                            } catch (e: Throwable) {
                                resetMsg = EmailAuthHelper.mapAuthError(e)
                            } finally {
                                resetBusy = false
                            }
                        }
                    }
                ) {
                    Text("إرسال الرابط")
                }
            },
            dismissButton = {
                TextButton(onClick = { showResetDialog = false }) { Text("إغلاق") }
            }
        )
    }
}

@Composable
fun PasswordRulesHint(password: String) {
    val rules = listOf(
        "8 أحرف على الأقل" to (password.length >= 8),
        "حرف كبير (A-Z)" to password.any { it.isUpperCase() },
        "حرف صغير (a-z)" to password.any { it.isLowerCase() },
        "رقم (0-9)" to password.any { it.isDigit() }
    )
    val okColors = com.nexora.edu.ui.theme.adaptiveSuccessColors()
    Row(
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        rules.forEach { (label, met) ->
            Surface(
                shape = RoundedCornerShape(8.dp),
                color = if (met) okColors.first else MaterialTheme.colorScheme.surfaceContainerLow,
                modifier = Modifier.weight(1f)
            ) {
                Text(
                    text = if (met) "✓ $label" else label,
                    style = MaterialTheme.typography.labelSmall,
                    color = if (met) okColors.second else MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    modifier = Modifier.padding(vertical = 4.dp, horizontal = 2.dp)
                )
            }
        }
    }
}

/**
 * Shown when a teacher signed up with Email/Password and hasn't verified their email yet.
 * Matches firestore.rules lines 711 & 897.
 */
@Composable
fun VerifyEmailGateScreen(
    pending: TeacherPendingSignup,
    onVerifiedAndReady: () -> Unit,
    onSignOut: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var isBusy by remember { mutableStateOf(false) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var cooldown by remember { mutableIntStateOf(0) }

    LaunchedEffect(cooldown) {
        if (cooldown > 0) {
            delay(1000L)
            cooldown -= 1
        }
    }

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(20.dp)
    ) {
        Card(
            shape = MaterialTheme.shapes.extraLarge,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.widthIn(max = 460.dp).fillMaxWidth()
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(24.dp)
            ) {
                Box(
                    contentAlignment = Alignment.Center,
                    modifier = Modifier
                        .size(64.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.primaryContainer)
                ) {
                    Icon(
                        imageVector = Icons.Filled.MarkEmailRead,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(34.dp)
                    )
                }
                Text(
                    text = "تأكيد البريد الإلكتروني",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    text = "أرسلنا رابط التفعيل إلى ${pending.email.ifBlank { Firebase.auth.currentUser?.email.orEmpty() }}. افتح بريدك واضغط على الرابط ثم عد واضغط الزر أدناه لفتح مساحتك كمعلم.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center
                )

                if (errorMsg != null) {
                    Surface(
                        color = MaterialTheme.colorScheme.errorContainer,
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            errorMsg!!,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }
                if (statusMsg != null) {
                    Surface(
                        color = StatusSuccessBg,
                        shape = MaterialTheme.shapes.small,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            statusMsg!!,
                            style = MaterialTheme.typography.bodySmall,
                            color = StatusSuccessFg,
                            modifier = Modifier.padding(10.dp)
                        )
                    }
                }

                Button(
                    onClick = {
                        val user = Firebase.auth.currentUser ?: return@Button
                        isBusy = true
                        errorMsg = null
                        statusMsg = null
                        scope.launch {
                            try {
                                EmailAuthHelper.completeVerifiedTeacherSetup(context, user, pending)
                                onVerifiedAndReady()
                            } catch (e: Throwable) {
                                errorMsg = e.localizedMessage ?: "لم يتم تأكيد البريد بعد"
                            } finally {
                                isBusy = false
                            }
                        }
                    },
                    enabled = !isBusy,
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    if (isBusy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    else Text("تم التفعيل — متابعة للمنصة", fontWeight = FontWeight.Bold)
                }

                OutlinedButton(
                    onClick = {
                        isBusy = true
                        errorMsg = null
                        scope.launch {
                            try {
                                cooldown = EmailAuthHelper.sendVerificationEmailSafe("teacher")
                                statusMsg = "تم إعادة إرسال رابط التفعيل بنجاح."
                            } catch (e: Throwable) {
                                errorMsg = EmailAuthHelper.mapAuthError(e)
                            } finally {
                                isBusy = false
                            }
                        }
                    },
                    enabled = !isBusy && cooldown == 0,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(if (cooldown > 0) "إعادة الإرسال بعد ${cooldown}ث" else "إعادة إرسال رابط التفعيل")
                }

                TextButton(onClick = onSignOut) {
                    Text("تسجيل الخروج")
                }
            }
        }
    }
}

/**
 * Forced password change screen when users/{uid}.mustChangePassword == true.
 */
@Composable
fun ForcePasswordChangeScreen(
    onChanged: () -> Unit,
    onSignOut: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var currentPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }
    var confirmPw by remember { mutableStateOf("") }
    var isBusy by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
            .padding(20.dp)
    ) {
        Card(
            shape = MaterialTheme.shapes.extraLarge,
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.widthIn(max = 460.dp).fillMaxWidth()
        ) {
            Column(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                modifier = Modifier.padding(24.dp)
            ) {
                Text(
                    "يجب تغيير كلمة المرور",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold
                )
                Text(
                    "لأمان حسابك، قم بتعيين كلمة مرور جديدة خاصة بك قبل المتابعة.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (errorMsg != null) {
                    Text(errorMsg!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
                var showCurrentPw by remember { mutableStateOf(false) }
                var showNewPw by remember { mutableStateOf(false) }
                var showConfirmPw by remember { mutableStateOf(false) }
                OutlinedTextField(
                    value = currentPw,
                    onValueChange = { currentPw = it },
                    label = { Text("كلمة المرور الحالية") },
                    visualTransformation = if (showCurrentPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showCurrentPw = !showCurrentPw }) {
                            Icon(if (showCurrentPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null)
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = newPw,
                    onValueChange = { newPw = it },
                    label = { Text("كلمة المرور الجديدة") },
                    visualTransformation = if (showNewPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showNewPw = !showNewPw }) {
                            Icon(if (showNewPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null)
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                PasswordRulesHint(newPw)
                OutlinedTextField(
                    value = confirmPw,
                    onValueChange = { confirmPw = it },
                    label = { Text("تأكيد كلمة المرور الجديدة") },
                    visualTransformation = if (showConfirmPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showConfirmPw = !showConfirmPw }) {
                            Icon(if (showConfirmPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null)
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Button(
                    enabled = !isBusy && currentPw.isNotBlank() && newPw == confirmPw,
                    onClick = {
                        isBusy = true
                        errorMsg = null
                        scope.launch {
                            try {
                                EmailAuthHelper.changePasswordAndClearFlag(
                                    context = context,
                                    currentPassword = currentPw,
                                    newPassword = newPw,
                                    clearMustChange = true
                                )
                                onChanged()
                            } catch (e: Throwable) {
                                errorMsg = EmailAuthHelper.mapAuthError(e)
                            } finally {
                                isBusy = false
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(50.dp)
                ) {
                    if (isBusy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    else Text("تحديث كلمة المرور والمتابعة", fontWeight = FontWeight.Bold)
                }
                TextButton(onClick = onSignOut, modifier = Modifier.align(Alignment.CenterHorizontally)) {
                    Text("تسجيل الخروج")
                }
            }
        }
    }
}

@Composable
fun ChangePasswordDialog(
    onDismiss: () -> Unit,
    onSuccess: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var currentPw by remember { mutableStateOf("") }
    var newPw by remember { mutableStateOf("") }
    var confirmPw by remember { mutableStateOf("") }
    var isBusy by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = { if (!isBusy) onDismiss() },
        title = { Text("تغيير كلمة المرور") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (errorMsg != null) {
                    Text(errorMsg!!, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                }
                var showCurrentPw by remember { mutableStateOf(false) }
                var showNewPw by remember { mutableStateOf(false) }
                var showConfirmPw by remember { mutableStateOf(false) }
                OutlinedTextField(
                    value = currentPw,
                    onValueChange = { currentPw = it },
                    label = { Text("كلمة المرور الحالية") },
                    visualTransformation = if (showCurrentPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showCurrentPw = !showCurrentPw }) {
                            Icon(if (showCurrentPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null)
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = newPw,
                    onValueChange = { newPw = it },
                    label = { Text("كلمة المرور الجديدة") },
                    visualTransformation = if (showNewPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showNewPw = !showNewPw }) {
                            Icon(if (showNewPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null)
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                PasswordRulesHint(newPw)
                OutlinedTextField(
                    value = confirmPw,
                    onValueChange = { confirmPw = it },
                    label = { Text("تأكيد كلمة المرور الجديدة") },
                    visualTransformation = if (showConfirmPw) VisualTransformation.None else PasswordVisualTransformation(),
                    trailingIcon = {
                        IconButton(onClick = { showConfirmPw = !showConfirmPw }) {
                            Icon(if (showConfirmPw) Icons.Filled.VisibilityOff else Icons.Filled.Visibility, contentDescription = null)
                        }
                    },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        },
        confirmButton = {
            Button(
                enabled = !isBusy && currentPw.isNotBlank() && newPw == confirmPw && newPw.isNotBlank(),
                onClick = {
                    isBusy = true
                    errorMsg = null
                    scope.launch {
                        try {
                            EmailAuthHelper.changePasswordAndClearFlag(
                                context = context,
                                currentPassword = currentPw,
                                newPassword = newPw,
                                clearMustChange = false
                            )
                            onSuccess("تم تغيير كلمة المرور بنجاح")
                            onDismiss()
                        } catch (e: Throwable) {
                            errorMsg = EmailAuthHelper.mapAuthError(e)
                        } finally {
                            isBusy = false
                        }
                    }
                }
            ) {
                Text(if (isBusy) "جارٍ الحفظ..." else "حفظ")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("إلغاء") }
        }
    )
}

@Composable
fun RoleSelectionScreen(
    initialName: String,
    isPlatformOwner: Boolean,
    isBusy: Boolean,
    onCompleteSetup: (
        displayName: String,
        mode: AccountMode,
        subject: String?,
        workspaceCode: String?
    ) -> Unit
) {
    var selectedMode by remember(isPlatformOwner) {
        mutableStateOf(if (isPlatformOwner) AccountMode.PLATFORM_OWNER else AccountMode.TEACHER)
    }
    var displayName by remember(initialName) { mutableStateOf(initialName) }
    var subject by remember { mutableStateOf("") }
    var workspaceCode by remember { mutableStateOf("") }

    Box(
        contentAlignment = Alignment.TopCenter,
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .statusBarsPadding()
            .navigationBarsPadding()
    ) {
        Column(
            modifier = Modifier
                .widthIn(max = 560.dp)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = stringResource(R.string.choose_account_mode_title),
                style = MaterialTheme.typography.headlineLarge,
                color = MaterialTheme.colorScheme.onBackground
            )
            Text(
                text = stringResource(R.string.choose_account_mode_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )

            if (isPlatformOwner) {
                RoleOptionCard(
                    title = stringResource(R.string.mode_owner_title),
                    description = stringResource(R.string.mode_owner_desc),
                    accessBadge = "تطبيق + منصة الويب (تحكم كامل)",
                    webAllowed = true,
                    icon = Icons.Filled.AdminPanelSettings,
                    selected = selectedMode == AccountMode.PLATFORM_OWNER,
                    onClick = { selectedMode = AccountMode.PLATFORM_OWNER },
                    modifier = Modifier.testTag("select_owner_mode_card")
                )
            }

            RoleOptionCard(
                title = stringResource(R.string.mode_teacher_title),
                description = stringResource(R.string.mode_teacher_desc),
                accessBadge = "تطبيق + منصة الويب",
                webAllowed = true,
                icon = Icons.Filled.School,
                selected = selectedMode == AccountMode.TEACHER,
                onClick = { selectedMode = AccountMode.TEACHER },
                modifier = Modifier.testTag("select_teacher_mode_card")
            )

            RoleOptionCard(
                title = stringResource(R.string.mode_assistant_title),
                description = stringResource(R.string.mode_assistant_desc),
                accessBadge = "تطبيق + ويب حسب الصلاحيات",
                webAllowed = true,
                icon = Icons.Filled.ManageAccounts,
                selected = selectedMode == AccountMode.ASSISTANT,
                onClick = { selectedMode = AccountMode.ASSISTANT },
                modifier = Modifier.testTag("select_assistant_mode_card")
            )

            RoleOptionCard(
                title = stringResource(R.string.mode_student_title),
                description = stringResource(R.string.mode_student_desc),
                accessBadge = "بوابة الطالب • تطبيق + ويب",
                webAllowed = true,
                icon = Icons.Filled.Person,
                selected = selectedMode == AccountMode.STUDENT,
                onClick = { selectedMode = AccountMode.STUDENT },
                modifier = Modifier.testTag("select_student_mode_card")
            )

            RoleOptionCard(
                title = stringResource(R.string.mode_guardian_title),
                description = stringResource(R.string.mode_guardian_desc),
                accessBadge = "متابعة الأبناء",
                webAllowed = false,
                icon = Icons.Filled.FamilyRestroom,
                selected = selectedMode == AccountMode.GUARDIAN,
                onClick = { selectedMode = AccountMode.GUARDIAN },
                modifier = Modifier.testTag("select_guardian_mode_card")
            )

            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it },
                label = { Text(stringResource(R.string.field_display_name)) },
                singleLine = true,
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .testTag("onboarding_name_input")
            )

            if (selectedMode == AccountMode.TEACHER) {
                OutlinedTextField(
                    value = workspaceCode,
                    onValueChange = { workspaceCode = it.uppercase() },
                    label = { Text(stringResource(R.string.field_workspace_code_optional)) },
                    placeholder = { Text("TCH-7K2M9 (اتركه فارغاً لإنشاء مساحة مجانية فوراً)") },
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("onboarding_workspace_code_input")
                )
                OutlinedTextField(
                    value = subject,
                    onValueChange = { subject = it },
                    label = { Text(stringResource(R.string.field_subject_optional)) },
                    singleLine = true,
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .testTag("onboarding_subject_input")
                )
            }

            Spacer(modifier = Modifier.height(6.dp))

            Button(
                onClick = {
                    onCompleteSetup(
                        displayName.trim().ifEmpty { initialName.ifEmpty { "مستخدم Nexora" } },
                        selectedMode,
                        if (selectedMode == AccountMode.TEACHER) subject.trim().takeIf { it.isNotEmpty() } else null,
                        if (selectedMode == AccountMode.TEACHER) workspaceCode.trim().takeIf { it.isNotEmpty() } else null
                    )
                },
                enabled = !isBusy && displayName.trim().isNotEmpty(),
                shape = MaterialTheme.shapes.medium,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(54.dp)
                    .testTag("complete_onboarding_button")
            ) {
                if (isBusy) {
                    CircularProgressIndicator(
                        color = MaterialTheme.colorScheme.onPrimary,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(22.dp)
                    )
                } else {
                    Text(
                        text = stringResource(R.string.btn_start_now),
                        style = MaterialTheme.typography.titleMedium
                    )
                }
            }
        }
    }
}

@Composable
private fun RoleOptionCard(
    title: String,
    description: String,
    accessBadge: String,
    webAllowed: Boolean,
    icon: ImageVector,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val borderColor = if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant
    val bgColor = if (selected) {
        MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f)
    } else {
        MaterialTheme.colorScheme.surfaceContainerLowest
    }

    Card(
        shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = bgColor),
        border = BorderStroke(if (selected) 2.dp else 1.dp, borderColor),
        modifier = modifier
            .fillMaxWidth()
            .clip(MaterialTheme.shapes.large)
            .clickable(onClick = onClick)
    ) {
        Row(
            verticalAlignment = Alignment.Top,
            modifier = Modifier.padding(16.dp)
        ) {
            Box(
                contentAlignment = Alignment.Center,
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(
                        if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceContainer
                    )
            ) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary,
                    modifier = Modifier.size(26.dp)
                )
            }
            Spacer(modifier = Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = title,
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onSurface
                    )
                    if (selected) {
                        Icon(
                            imageVector = Icons.Filled.CheckCircle,
                            contentDescription = null,
                            tint = MaterialTheme.colorScheme.primary,
                            modifier = Modifier.size(22.dp)
                        )
                    }
                }
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Spacer(modifier = Modifier.height(8.dp))
                Surface(
                    shape = RoundedCornerShape(999.dp),
                    color = if (webAllowed) StatusSuccessBg else StatusDangerBg
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    ) {
                        Icon(
                            imageVector = if (webAllowed) Icons.Filled.Public else Icons.Filled.PhoneAndroid,
                            contentDescription = null,
                            tint = if (webAllowed) StatusSuccessFg else StatusDangerFg,
                            modifier = Modifier.size(13.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text(
                            text = accessBadge,
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Bold,
                            color = if (webAllowed) StatusSuccessFg else StatusDangerFg
                        )
                    }
                }
            }
        }
    }
}
