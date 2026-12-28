package com.nexora.edu.ui

import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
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
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.firebase.firestore.FirebaseFirestoreException
import com.nexora.edu.data.BrandingRepository
import com.nexora.edu.data.CenterBranding
import com.nexora.edu.data.CenterLogo
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.WorkspaceIdentity
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** The centre's logo, or nothing when it has none. */
@Composable
fun CenterLogoImage(dataUrl: String?, modifier: Modifier = Modifier) {
    val picture = remember(dataUrl) { CenterLogo.toBitmap(dataUrl)?.asImageBitmap() } ?: return
    Image(bitmap = picture, contentDescription = "لوجو السنتر", contentScale = ContentScale.Fit, modifier = modifier)
}

/** The centre's name and logo. For the account owner only, as the rules allow. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CenterBrandingSheet(
    teacherId: String,
    onSaved: (WorkspaceIdentity) -> Unit,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    BackHandler(onBack = onClose)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val repo = remember(context) { BrandingRepository(FirestoreProvider.getInstance(context)) }
    var identity by remember { mutableStateOf<WorkspaceIdentity?>(null) }
    var draft by remember { mutableStateOf(CenterBranding()) }
    var problem by remember { mutableStateOf<String?>(null) }
    var attempt by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }

    // read again, so a change made on the site a moment ago is not written over
    LaunchedEffect(teacherId, attempt) {
        problem = null
        try {
            val found = repo.load(teacherId, fresh = true)
            draft = found?.branding ?: CenterBranding()
            identity = found
            if (found == null) problem = "مفيش مساحة عمل مفعّلة على الحساب ده."
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            problem = "تعذر تحميل بيانات السنتر، راجع الإنترنت وحاول تاني."
        }
    }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            busy = true
            try {
                draft = draft.copy(logoDataUrl = CenterLogo.fromPicture(context, uri))
                problem = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                problem = (e as? IllegalArgumentException)?.message ?: "تعذر قراءة الصورة."
            } finally {
                busy = false
            }
        }
    }

    fun save(target: WorkspaceIdentity, branding: CenterBranding) {
        scope.launch {
            busy = true
            problem = null
            try {
                val sent = repo.save(teacherId, target, branding)
                BrandingRepository.cached(teacherId)?.let(onSaved)
                onToast(if (sent) "تم حفظ اسم السنتر واللوجو" else "مفيش إنترنت. التعديل محفوظ على الموبايل وهيتبعت لما الاتصال يرجع.")
                onClose()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val refused = (e as? FirebaseFirestoreException)?.code == FirebaseFirestoreException.Code.PERMISSION_DENIED
                problem = if (refused) "التعديل ده مش متاح للحساب ده. كلّم الدعم." else "تعذر الحفظ، حاول تاني."
            } finally {
                busy = false
            }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("اسم السنتر واللوجو") },
                navigationIcon = {
                    IconButton(onClick = onClose) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "رجوع") }
                }
            )
        }
    ) { inner ->
        Column(
            verticalArrangement = Arrangement.spacedBy(14.dp),
            modifier = Modifier.fillMaxSize().padding(inner).verticalScroll(rememberScrollState()).padding(16.dp)
        ) {
            val current = identity
            if (current == null) {
                if (problem == null) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
            } else if (current.suspended) {
                Text("الحساب موقوف حالياً، فمش هينفع تعدّل اسم السنتر واللوجو.")
            } else {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Surface(
                        shape = MaterialTheme.shapes.large,
                        color = MaterialTheme.colorScheme.surfaceContainerLow,
                        modifier = Modifier.size(88.dp)
                    ) {
                        Box(contentAlignment = Alignment.Center) {
                            if (draft.logoDataUrl == null) {
                                Text("بدون لوجو", style = MaterialTheme.typography.labelSmall)
                            } else {
                                CenterLogoImage(draft.logoDataUrl, Modifier.fillMaxSize().padding(6.dp))
                            }
                        }
                    }
                    Column {
                        OutlinedButton(enabled = !busy, onClick = { picker.launch("image/*") }, modifier = Modifier.testTag("branding_pick_logo")) {
                            Text(if (draft.logoDataUrl == null) "اختيار لوجو" else "تغيير اللوجو")
                        }
                        if (draft.logoDataUrl != null) {
                            TextButton(enabled = !busy, onClick = { draft = draft.copy(logoDataUrl = null) }) { Text("حذف اللوجو") }
                        }
                    }
                }
                OutlinedTextField(
                    value = draft.centerName,
                    onValueChange = { draft = draft.copy(centerName = it.take(CenterBranding.MAX_NAME)) },
                    label = { Text("اسم السنتر") },
                    placeholder = { Text("مثال: سنتر النور التعليمي") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().testTag("branding_name")
                )
                OutlinedTextField(
                    value = draft.tagline,
                    onValueChange = { draft = draft.copy(tagline = it.take(CenterBranding.MAX_TAGLINE)) },
                    label = { Text("وصف مختصر (اختياري)") },
                    placeholder = { Text("مثال: ثانوية عامة · رياضيات") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Text(
                    "الاسم واللوجو بيظهروا فوق في التطبيق والموقع، ليك وللمساعدين. والاسم بيتكتب كمان في ملخص اليوم لولي الأمر.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                Button(
                    enabled = !busy && draft != current.branding,
                    onClick = { save(current, draft) },
                    modifier = Modifier.fillMaxWidth().height(50.dp).testTag("branding_save")
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp) else Text("حفظ", fontWeight = FontWeight.Bold)
                }
                if (current.branding.toDoc() != null) {
                    TextButton(enabled = !busy, onClick = { save(current, CenterBranding()) }, modifier = Modifier.fillMaxWidth()) {
                        Text("رجوع للشكل الافتراضي")
                    }
                }
            }
            problem?.let {
                Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium)
                if (current == null) TextButton(onClick = { attempt++ }) { Text("حاول تاني") }
            }
        }
    }
}
