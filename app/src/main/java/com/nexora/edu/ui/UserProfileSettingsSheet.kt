package com.nexora.edu.ui

import android.content.Context
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.DarkMode
import androidx.compose.material.icons.filled.LightMode
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.SupportAgent
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FieldValue
import com.nexora.edu.auth.EmailAuthHelper
import com.nexora.edu.data.AccountMode
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.push.PushAlertsSwitchRow
import com.nexora.edu.push.PushTarget
import com.nexora.edu.data.UserProfile
import com.nexora.edu.util.TelegramBotShareHelper
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.File

object LocalAvatarStore {
    private const val PREFS = "nexora_ui_prefs"

    fun getAvatarPath(context: Context, uid: String): String? {
        val p = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString("avatar_path_$uid", null)
        return p?.takeIf { File(it).exists() }
    }

    suspend fun saveAvatarFromUri(context: Context, uid: String, uri: Uri): String =
        withContext(Dispatchers.IO) {
            val dest = File(context.filesDir, "avatar_$uid.jpg")
            context.contentResolver.openInputStream(uri)?.use { input ->
                dest.outputStream().use { output -> input.copyTo(output) }
            } ?: throw IllegalArgumentException("تعذر قراءة الصورة المختارة")
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putString("avatar_path_$uid", dest.absolutePath)
                .apply()
            dest.absolutePath
        }
}

/**
 * Full-screen Profile & Settings screen replacing the cramped AccountSettingsDialog.
 * - Photo picker (stored locally in app filesDir so it works cleanly with firestore.rules)
 * - Mandatory Phone Number validation (Save is blocked if phone is empty or invalid)
 * - Dark/Light theme toggle
 * - Support & Contact entry
 * - Change Password (email/password accounts)
 * - Telegram bot username (teachers/assistants)
 * - Sign Out
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun UserProfileSettingsSheet(
    profile: UserProfile,
    email: String,
    isDarkTheme: Boolean,
    isPlatformOwner: Boolean,
    onToggleDarkMode: () -> Unit,
    onOpenSupport: () -> Unit,
    onActivateWorkspaceCode: (String) -> Unit,
    onProfileSaved: () -> Unit,
    onStatusMessage: (String) -> Unit,
    onSignOut: () -> Unit,
    onClose: () -> Unit,
    pushTarget: PushTarget? = null,
    /** Null for everyone but a teacher with a workspace. */
    onOpenBranding: (() -> Unit)? = null
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val uid = profile.userId.ifBlank { profile.id }

    var avatarPath by remember(uid) { mutableStateOf(LocalAvatarStore.getAvatarPath(context, uid)) }
    var displayName by remember(profile.displayName) { mutableStateOf(profile.displayName) }
    var phone by remember(profile.phone) { mutableStateOf(profile.phone.orEmpty()) }
    var workspaceCodeInput by remember { mutableStateOf("") }
    var botUsernameInput by remember { mutableStateOf(TelegramBotShareHelper.getSavedBotUsername(context)) }
    var saving by remember { mutableStateOf(false) }
    var showChangePassword by remember { mutableStateOf(false) }

    val normalizedPhone = ParityUtils.normalizeEgyptPhone(phone)
    val isPhoneValid = normalizedPhone.isNotBlank() && ParityUtils.isValidEgyptPhone(normalizedPhone)
    val isNameValid = displayName.trim().length >= 2
    val isPasswordAccount = remember { EmailAuthHelper.isPasswordProvider(Firebase.auth.currentUser) }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching { LocalAvatarStore.saveAvatarFromUri(context, uid, uri) }
                .onSuccess {
                    avatarPath = it
                    onStatusMessage("تم تحديث الصورة الشخصية")
                }
                .onFailure {
                    onStatusMessage(it.localizedMessage ?: "تعذر حفظ الصورة")
                }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("الملف الشخصي والإعدادات", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع")
                    }
                }
            )
        }
    ) { pad ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(pad)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            // Avatar & User Info Card
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth().padding(20.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(92.dp)
                            .clickable { photoPicker.launch("image/*") }
                    ) {
                        if (avatarPath != null) {
                            AsyncImage(
                                model = File(avatarPath!!),
                                contentDescription = "الصورة الشخصية",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clip(CircleShape)
                            )
                        } else {
                            Box(
                                contentAlignment = Alignment.Center,
                                modifier = Modifier
                                    .fillMaxSize()
                                    .clip(CircleShape)
                                    .background(MaterialTheme.colorScheme.primaryContainer)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Person,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(44.dp)
                                )
                            }
                        }
                        Surface(
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primary,
                            modifier = Modifier
                                .align(Alignment.BottomEnd)
                                .size(30.dp)
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    imageVector = Icons.Filled.CameraAlt,
                                    contentDescription = "تغيير الصورة",
                                    tint = MaterialTheme.colorScheme.onPrimary,
                                    modifier = Modifier.size(16.dp)
                                )
                            }
                        }
                    }

                    Text(
                        text = "اضغط على الصورة لتغييرها",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (email.isNotBlank()) {
                        Text(
                            text = email,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            // Editable Name & Mandatory Phone Card
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.padding(16.dp)
                ) {
                    Text("البيانات الشخصية", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

                    OutlinedTextField(
                        value = displayName,
                        onValueChange = { displayName = it },
                        label = { Text("الاسم الكامل") },
                        leadingIcon = { Icon(Icons.Filled.Person, null) },
                        singleLine = true,
                        isError = !isNameValid,
                        modifier = Modifier.fillMaxWidth()
                    )

                    OutlinedTextField(
                        value = phone,
                        onValueChange = { phone = it },
                        label = { Text("رقم الهاتف (إلزامي) *") },
                        placeholder = { Text("01012345678") },
                        leadingIcon = { Icon(Icons.Filled.Phone, null) },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                        singleLine = true,
                        isError = !isPhoneValid,
                        supportingText = {
                            if (phone.isBlank()) {
                                Text("رقم الهاتف إلزامي — لا يمكن الحفظ بدونه")
                            } else if (!isPhoneValid) {
                                Text("أدخل رقم موبايل مصري صحيح (11 رقم يبدأ بـ 010/011/012/015)")
                            }
                        },
                        modifier = Modifier.fillMaxWidth()
                    )

                    Button(
                        enabled = !saving && isNameValid && isPhoneValid,
                        onClick = {
                            saving = true
                            scope.launch {
                                runCatching {
                                    val db = FirestoreProvider.getInstance(context)
                                    db.collection("users").document(uid).update(
                                        mapOf(
                                            "displayName" to displayName.trim().take(80),
                                            "phone" to normalizedPhone,
                                            "updatedAt" to FieldValue.serverTimestamp()
                                        )
                                    ).await()
                                }.onSuccess {
                                    onStatusMessage("تم حفظ بيانات الحساب بنجاح")
                                    onProfileSaved()
                                }.onFailure {
                                    onStatusMessage(it.localizedMessage ?: "تعذر حفظ البيانات")
                                }
                                saving = false
                            }
                        },
                        modifier = Modifier.fillMaxWidth().height(50.dp)
                    ) {
                        if (saving) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Filled.Save, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("حفظ البيانات", fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Preferences & Security Card (Theme, Support, Password)
            Card(
                shape = MaterialTheme.shapes.large,
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("الإعدادات والأمان", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)

                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                if (isDarkTheme) Icons.Filled.DarkMode else Icons.Filled.LightMode,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.primary
                            )
                            Spacer(Modifier.width(10.dp))
                            Column {
                                Text("الوضع الداكن", fontWeight = FontWeight.Medium)
                                Text(
                                    if (isDarkTheme) "مفعّل حالياً" else "الوضع الفاتح مفعّل",
                                    style = MaterialTheme.typography.labelSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        Switch(checked = isDarkTheme, onCheckedChange = { onToggleDarkMode() })
                    }

                    if (pushTarget != null) {
                        PushAlertsSwitchRow(uid = uid, target = pushTarget, onMessage = onStatusMessage)
                    }

                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

                    if (isPasswordAccount) {
                        OutlinedButton(
                            onClick = { showChangePassword = true },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.Lock, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("تغيير كلمة المرور")
                        }
                    }

                    if (onOpenBranding != null) {
                        OutlinedButton(onClick = onOpenBranding, modifier = Modifier.fillMaxWidth()) {
                            Text("اسم السنتر واللوجو")
                        }
                    }

                    if (!isPlatformOwner) {
                        OutlinedButton(
                            onClick = {
                                onClose()
                                onOpenSupport()
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.SupportAgent, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text("الدعم الفني والتواصل")
                        }
                    }
                }
            }

            // Teacher workspace code activation (only if missing)
            if (profile.modeEnum == AccountMode.TEACHER && profile.workspaceCode.isNullOrBlank()) {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("تفعيل كود مساحة معلم", fontWeight = FontWeight.Bold)
                        OutlinedTextField(
                            value = workspaceCodeInput,
                            onValueChange = { workspaceCodeInput = it.uppercase() },
                            label = { Text("TCH-...") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        Button(
                            enabled = workspaceCodeInput.trim().length >= 4,
                            onClick = {
                                onActivateWorkspaceCode(workspaceCodeInput.trim())
                                onClose()
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("تفعيل المساحة") }
                    }
                }
            }

            // Telegram Bot config (Teachers / Assistants)
            if (profile.modeEnum == AccountMode.TEACHER ||
                profile.modeEnum == AccountMode.ASSISTANT ||
                profile.modeEnum == AccountMode.PLATFORM_OWNER
            ) {
                Card(
                    shape = MaterialTheme.shapes.large,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("بوت تليجرام للطلاب", fontWeight = FontWeight.Bold)
                        OutlinedTextField(
                            value = botUsernameInput,
                            onValueChange = { botUsernameInput = it.trim().take(36) },
                            label = { Text("اسم مستخدم البوت") },
                            prefix = { Text("@") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedButton(
                            onClick = {
                                val saved = TelegramBotShareHelper.saveBotUsername(context, botUsernameInput)
                                botUsernameInput = saved
                                onStatusMessage("تم حفظ اسم بوت تليجرام: @$saved")
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("حفظ اسم البوت") }
                    }
                }
            }

            // Sign Out
            Button(
                onClick = {
                    onClose()
                    onSignOut()
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = MaterialTheme.colorScheme.errorContainer,
                    contentColor = MaterialTheme.colorScheme.onErrorContainer
                ),
                modifier = Modifier.fillMaxWidth().height(50.dp)
            ) {
                Icon(Icons.AutoMirrored.Filled.Logout, null, Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("تسجيل الخروج", fontWeight = FontWeight.Bold)
            }

            Spacer(Modifier.height(16.dp))
        }
    }

    if (showChangePassword) {
        ChangePasswordDialog(
            onDismiss = { showChangePassword = false },
            onSuccess = onStatusMessage
        )
    }
}
