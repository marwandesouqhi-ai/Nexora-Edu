package com.nexora.edu.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.content.pm.ActivityInfo
import android.net.Uri
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.OpenInNew
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Quiz
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.LocalLifecycleOwner
import coil.compose.AsyncImage
import com.nexora.edu.R
import com.nexora.edu.data.ExamResultView
import com.nexora.edu.data.LessonAccess
import com.nexora.edu.data.ParityUtils
import com.nexora.edu.data.PaymentRules
import com.nexora.edu.data.SheetExam
import com.nexora.edu.data.StartedExam
import com.nexora.edu.data.StudentCloudRepository
import com.nexora.edu.data.StudentDashboardDoc
import com.nexora.edu.data.StudentExamItem
import com.nexora.edu.data.StudentLessonItem
import com.nexora.edu.ui.theme.adaptiveDangerColors
import com.nexora.edu.ui.theme.adaptiveSuccessColors
import com.pierfrancescosoffritti.androidyoutubeplayer.core.player.PlayerConstants
import com.pierfrancescosoffritti.androidyoutubeplayer.core.player.YouTubePlayer
import com.pierfrancescosoffritti.androidyoutubeplayer.core.player.listeners.AbstractYouTubePlayerListener
import com.pierfrancescosoffritti.androidyoutubeplayer.core.player.views.YouTubePlayerView
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

private tailrec fun Context.findHostActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findHostActivity()
    else -> null
}

/**
 * Applies WindowManager.LayoutParams.FLAG_SECURE strictly while the screen is open,
 * and clears it automatically when disposed.
 */
@Composable
private fun SecureScreenEffect() {
    val context = LocalContext.current
    DisposableEffect(context) {
        val window = context.findHostActivity()?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }
}

object ExamDraftStore {
    private const val PREFS = "nexora_exam_drafts"
    private const val VIDEO_PREFS = "nexora_video_pos"

    /**
     * Estimates server time using monotonic elapsedRealtime instead of device wall clock.
     * If the device rebooted (currentElapsedMs < syncElapsedMs), returns serverBaseMs safely.
     */
    fun estimateServerNowMs(
        serverBaseMs: Long,
        syncElapsedMs: Long,
        currentElapsedMs: Long
    ): Long {
        if (serverBaseMs <= 0L) return 0L
        val delta = currentElapsedMs - syncElapsedMs
        return if (delta >= 0L) serverBaseMs + delta else serverBaseMs
    }

    /**
     * Returns true when local draft should win over server answers.
     * Handles reboot detection so a stale draft saved before reboot cannot override newer server state.
     */
    fun shouldPreferLocalDraft(
        localUpdatedAtMs: Long,
        serverNowMs: Long,
        hasLocalAnswers: Boolean
    ): Boolean {
        return hasLocalAnswers && localUpdatedAtMs > 0L && localUpdatedAtMs >= serverNowMs
    }

    fun loadWithTimestamp(context: Context, key: String): Pair<Long, Map<String, String>> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(key, null)
            ?: return 0L to emptyMap()
        return runCatching {
            val wrapper = JSONObject(raw)
            val ts = wrapper.optLong("updatedAtMs", 0L)
            val ansObj = wrapper.optJSONObject("answers") ?: wrapper
            val map = buildMap {
                ansObj.keys().forEach { k -> put(k, ansObj.optString(k)) }
            }
            ts to map
        }.getOrDefault(0L to emptyMap())
    }

    fun save(
        context: Context,
        key: String,
        answers: Map<String, String>,
        updatedAtMs: Long = System.currentTimeMillis()
    ) {
        val ansObj = JSONObject()
        answers.forEach { (k, v) -> ansObj.put(k, v) }
        val wrapper = JSONObject()
            .put("updatedAtMs", updatedAtMs)
            .put("answers", ansObj)
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(key, wrapper.toString())
            .apply()
    }

    fun clear(context: Context, key: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .remove(key)
            .apply()
    }

    fun clearAll(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
        context.getSharedPreferences(VIDEO_PREFS, Context.MODE_PRIVATE).edit().clear().apply()
    }
}

@Composable
fun StudentLessonsAndExamsTab(
    dashboard: StudentDashboardDoc?,
    onToast: (String) -> Unit
) {
    if (dashboard == null) {
        Box(Modifier.fillMaxSize().padding(24.dp), Alignment.Center) {
            Text("اختر معلماً من الصفحة الرئيسية لعرض الدروس والامتحانات")
        }
        return
    }
    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    var tab by remember { mutableIntStateOf(0) }
    var lessons by remember { mutableStateOf<List<StudentLessonItem>>(emptyList()) }
    var exams by remember { mutableStateOf<List<StudentExamItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var activeLesson by remember { mutableStateOf<LessonAccess?>(null) }
    var activeExam by remember { mutableStateOf<StartedExam?>(null) }
    val (successBg, successFg) = adaptiveSuccessColors()
    val (dangerBg, dangerFg) = adaptiveDangerColors()

    fun reload() {
        scope.launch {
            loading = true
            lessons = runCatching { repo.listStudentLessons(dashboard.studentId, dashboard.teacherId) }.getOrDefault(emptyList())
            exams = runCatching { repo.listStudentExams(dashboard.studentId, dashboard.teacherId) }.getOrDefault(emptyList())
            loading = false
        }
    }
    LaunchedEffect(dashboard.studentId, dashboard.teacherId) { reload() }

    activeLesson?.let { access ->
        BackHandler { activeLesson = null; reload() }
        LessonRoomScreen(
            access = access,
            onClose = { activeLesson = null; reload() },
            onToast = onToast
        )
        return
    }

    activeExam?.let { started ->
        BackHandler { activeExam = null; reload() }
        OnlineExamRunnerScreen(
            teacherId = dashboard.teacherId,
            exam = started,
            onFinish = { activeExam = null; reload() },
            onToast = onToast
        )
        return
    }

    Column(Modifier.fillMaxSize()) {
        TabRow(selectedTabIndex = tab) {
            Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("الدروس (${lessons.size})") })
            Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("الامتحانات (${exams.size})") })
        }
        if (loading) {
            Box(Modifier.fillMaxSize(), Alignment.Center) { CircularProgressIndicator() }
        } else if (tab == 0) {
            if (lessons.isEmpty()) {
                Box(Modifier.fillMaxSize(), Alignment.Center) { Text("لا توجد دروس أونلاين متاحة حالياً") }
            } else {
                LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(lessons, key = { it.id }) { l ->
                        Card(
                            shape = MaterialTheme.shapes.medium,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(l.title, fontWeight = FontWeight.Bold)
                                    Text("${l.provider} • ${l.durationMinutes} د • ${l.status}", style = MaterialTheme.typography.bodySmall)
                                }
                                if (l.status == "LOCKED") {
                                    Icon(Icons.Filled.Lock, "مقفل", tint = dangerFg)
                                } else {
                                    Button(onClick = {
                                        scope.launch {
                                            runCatching { repo.getLessonAccess(dashboard.studentId, dashboard.teacherId, l.id) }
                                                .onSuccess { activeLesson = it }
                                                .onFailure { onToast(it.localizedMessage ?: "تعذر فتح الحصة") }
                                        }
                                    }) {
                                        Icon(Icons.Filled.PlayArrow, null, Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("دخول")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        } else {
            if (exams.isEmpty()) {
                Box(Modifier.fillMaxSize(), Alignment.Center) { Text("لا توجد امتحانات أونلاين حالياً") }
            } else {
                LazyColumn(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(exams, key = { it.examId }) { ex ->
                        Card(
                            shape = MaterialTheme.shapes.medium,
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                        ) {
                            Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(ex.title, fontWeight = FontWeight.Bold)
                                    Text("${ex.durationMinutes} د", style = MaterialTheme.typography.labelSmall)
                                }
                                Text("${ex.questionCount} سؤال • الحالة: ${ex.status}", style = MaterialTheme.typography.bodySmall)
                                if (ex.status == "submitted" && ex.result != null) {
                                    val r = ex.result
                                    Surface(color = if (r.pendingManualGrading) dangerBg else successBg, shape = RoundedCornerShape(8.dp)) {
                                        Text(
                                            text = when {
                                                r.resultHidden -> "تم التسليم — النتيجة مخفية حالياً"
                                                r.pendingManualGrading -> "تم التسليم — بانتظار تصحيح المقالي"
                                                else -> "الدرجة: ${r.score} / ${r.maxScore}"
                                            },
                                            color = if (r.pendingManualGrading) dangerFg else successFg,
                                            style = MaterialTheme.typography.labelMedium,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                } else if (ex.window == "open" || ex.status == "in_progress") {
                                    Button(onClick = {
                                        scope.launch {
                                            runCatching { repo.startExamAttempt(dashboard.studentId, dashboard.teacherId, ex.examId) }
                                                .onSuccess { activeExam = it }
                                                .onFailure { onToast(it.localizedMessage ?: "تعذر بدء الامتحان") }
                                        }
                                    }, modifier = Modifier.fillMaxWidth()) {
                                        Icon(Icons.Filled.Quiz, null, Modifier.size(16.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text(if (ex.status == "in_progress") "متابعة الامتحان" else "بدء الامتحان")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Policy-compliant YouTube lesson player using androidyoutubeplayer:core:13.1.0.
 * - Fullscreen with landscape rotation
 * - Playback speed selector (0.75x .. 2x)
 * - Resumes from last saved position
 * - Watermark placed BELOW the player (never overlaid on top of YouTube UI per YouTube API Policies)
 * - FLAG_SECURE active strictly while inside this room
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LessonRoomScreen(
    access: LessonAccess,
    onClose: () -> Unit,
    onToast: (String) -> Unit
) {
    SecureScreenEffect()

    val context = LocalContext.current
    val activity = remember(context) { context.findHostActivity() }
    val lifecycleOwner = LocalLifecycleOwner.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    val posPrefs = remember(context) { context.getSharedPreferences("nexora_video_pos", Context.MODE_PRIVATE) }

    var minutes by remember { mutableIntStateOf(access.minutes) }
    var presence by remember { mutableStateOf(access.presence) }
    var showCodeDialog by remember { mutableStateOf(false) }
    var isFullscreen by remember { mutableStateOf(false) }
    var currentSpeed by remember { mutableStateOf(PlayerConstants.PlaybackRate.RATE_1) }
    val videoKey = remember(access.studentId, access.lessonId) { "pos_${access.studentId}_${access.lessonId}" }
    val isJitsi = access.provider.equals("JITSI", ignoreCase = true)
    var lastSecond by remember { mutableFloatStateOf(posPrefs.getFloat(videoKey, 0f)) }
    var playerRef by remember { mutableStateOf<YouTubePlayer?>(null) }

    // Restore portrait orientation on exit
    DisposableEffect(isFullscreen) {
        activity?.requestedOrientation = if (isFullscreen) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        } else {
            ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
        onDispose {
            activity?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        }
    }

    // Periodic attendance heartbeat (YOUTUBE/in-app only — NOT JITSI because student is outside the app!)
    LaunchedEffect(access.lessonId, access.ticket, isJitsi) {
        if (isJitsi) return@LaunchedEffect
        while (true) {
            delay(access.beatEveryMs)
            runCatching { repo.lessonHeartbeat(access.lessonId, access.studentId, access.ticket, access.type) }
                .onSuccess { res ->
                    (res["minutes"] as? Number)?.let { minutes = it.toInt() }
                    res["presence"]?.toString()?.let { presence = it }
                }
        }
    }

    val ytId = access.youtubeVideoId?.takeIf { it.isNotBlank() }

    Scaffold(
        topBar = {
            if (!isFullscreen) {
                TopAppBar(
                    title = { Text(access.title, maxLines = 1) },
                    navigationIcon = {
                        IconButton(onClick = onClose) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.back_action_cd))
                        }
                    },
                    actions = {
                        IconButton(onClick = { showCodeDialog = true }) {
                            Icon(Icons.Filled.Key, "إدخال كود الحضور")
                        }
                    }
                )
            }
        }
    ) { pad ->
        Column(
            modifier = Modifier.fillMaxSize().padding(if (isFullscreen) androidx.compose.foundation.layout.PaddingValues(0.dp) else pad),
            verticalArrangement = Arrangement.spacedBy(if (isFullscreen) 0.dp else 10.dp)
        ) {
            if (!isFullscreen) {
                Surface(color = MaterialTheme.colorScheme.surfaceContainerLow, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text("الحضور التلقائي: $presence", style = MaterialTheme.typography.labelMedium)
                        Text("دقائق المشاهدة: $minutes", style = MaterialTheme.typography.labelMedium)
                    }
                }
            }

            if (ytId != null) {
                Box(
                    modifier = if (isFullscreen) Modifier.fillMaxSize()
                    else Modifier.fillMaxWidth().aspectRatio(16f / 9f)
                ) {
                    AndroidView(
                        factory = { ctx ->
                            YouTubePlayerView(ctx).apply {
                                lifecycleOwner.lifecycle.addObserver(this)
                                addYouTubePlayerListener(object : AbstractYouTubePlayerListener() {
                                    override fun onReady(youTubePlayer: YouTubePlayer) {
                                        playerRef = youTubePlayer
                                        youTubePlayer.loadVideo(ytId, lastSecond)
                                    }

                                    override fun onCurrentSecond(youTubePlayer: YouTubePlayer, second: Float) {
                                        lastSecond = second
                                        posPrefs.edit().putFloat(videoKey, second).apply()
                                    }
                                })
                            }
                        },
                        modifier = Modifier.fillMaxSize()
                    )
                }

                // Controls + policy-compliant watermark BELOW the YouTube player (never overlaid on video!)
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        listOf(
                            PlayerConstants.PlaybackRate.RATE_0_75 to "0.75x",
                            PlayerConstants.PlaybackRate.RATE_1 to "1x",
                            PlayerConstants.PlaybackRate.RATE_1_25 to "1.25x",
                            PlayerConstants.PlaybackRate.RATE_1_5 to "1.5x",
                            PlayerConstants.PlaybackRate.RATE_2 to "2x"
                        ).forEach { (rate, label) ->
                            FilterChip(
                                selected = currentSpeed == rate,
                                onClick = {
                                    currentSpeed = rate
                                    playerRef?.setPlaybackRate(rate)
                                },
                                label = { Text(label) }
                            )
                        }
                    }
                    IconButton(onClick = { isFullscreen = !isFullscreen }) {
                        Icon(
                            if (isFullscreen) Icons.Filled.FullscreenExit else Icons.Filled.Fullscreen,
                            contentDescription = stringResource(
                                if (isFullscreen) R.string.lesson_fullscreen_exit else R.string.lesson_fullscreen_enter
                            )
                        )
                    }
                }
            } else {
                // Jitsi / Zoom / Meet external launch (Option B: no Jitsi SDK, attendance via 4-digit code or teacher override)
                Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), Alignment.Center) {
                    Column(
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        if (isJitsi) {
                            Card(
                                shape = MaterialTheme.shapes.medium,
                                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = "افتح الحصة في المتصفح أو تطبيق Jitsi ثم عد هنا وأدخل كود الحضور (4 أرقام) من المعلم لتسجيل حضورك.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    modifier = Modifier.padding(16.dp)
                                )
                            }
                        }
                        Button(
                            onClick = {
                                com.nexora.edu.util.LiveLessonLauncher.openExternal(context, access.url)
                                    .onFailure { onToast("رابط الحصة غير آمن أو تعذر فتحه") }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.OpenInNew, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(R.string.lesson_open_external))
                        }
                        if (isJitsi) {
                            Button(
                                onClick = { showCodeDialog = true },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Icon(Icons.Filled.Key, null, Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("إدخال كود الحضور (4 أرقام)")
                            }
                        }
                    }
                }
            }

            if (!isFullscreen && access.watermarkText.isNotBlank()) {
                Surface(
                    shape = RoundedCornerShape(10.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerLow,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp)
                ) {
                    Text(
                        text = "${stringResource(R.string.lesson_watermark_caption)} ${access.watermarkText}",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }
        }
    }

    if (showCodeDialog) {
        var code by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showCodeDialog = false },
            title = { Text("إدخال كود الحضور (4 أرقام)") },
            text = { OutlinedTextField(code, { code = it.take(4) }, label = { Text("الكود") }, singleLine = true) },
            confirmButton = {
                Button(enabled = code.length == 4, onClick = {
                    scope.launch {
                        runCatching { repo.submitLessonCode(access.lessonId, access.studentId, access.ticket, code) }
                            .onSuccess { presence = "PRESENT"; showCodeDialog = false; onToast("تم تأكيد حضورك!") }
                            .onFailure { onToast(it.localizedMessage ?: "كود غير صحيح") }
                    }
                }) { Text("تأكيد") }
            },
            dismissButton = { TextButton(onClick = { showCodeDialog = false }) { Text("إلغاء") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OnlineExamRunnerScreen(
    teacherId: String,
    exam: StartedExam,
    onFinish: () -> Unit,
    onToast: (String) -> Unit
) {
    SecureScreenEffect()

    val context = LocalContext.current
    val repo = remember(context) { StudentCloudRepository(context) }
    val scope = rememberCoroutineScope()
    val draftKey = remember(exam.studentId, exam.examId, exam.startedAtMs) {
        "${exam.studentId}_${exam.examId}_${exam.startedAtMs}"
    }
    val (dangerBg, dangerFg) = adaptiveDangerColors()

    // Merge server answers + locally persisted draft answers (newer monotonic server timestamp wins!)
    val answers = remember {
        mutableStateMapOf<String, String>().apply {
            val (localTs, localAnswers) = ExamDraftStore.loadWithTimestamp(context, draftKey)
            if (ExamDraftStore.shouldPreferLocalDraft(localTs, exam.serverNowMs, localAnswers.isNotEmpty())) {
                putAll(exam.answers)
                putAll(localAnswers)
            } else {
                putAll(localAnswers)
                putAll(exam.answers)
            }
        }
    }

    var violations by remember { mutableIntStateOf(exam.violationsCount) }
    var submitting by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<ExamResultView?>(null) }

    val syncElapsedMs = remember(exam) { android.os.SystemClock.elapsedRealtime() }
    fun currentServerNowMs(): Long =
        ExamDraftStore.estimateServerNowMs(exam.serverNowMs, syncElapsedMs, android.os.SystemClock.elapsedRealtime())

    var remainingSec by remember {
        mutableLongStateOf(((exam.expiresAtMs - currentServerNowMs()) / 1000L).coerceAtLeast(0L))
    }

    fun updateAnswer(qId: String, value: String) {
        answers[qId] = value
        ExamDraftStore.save(context, draftKey, answers.toMap(), updatedAtMs = currentServerNowMs())
    }

    fun submit(reason: String? = null) {
        if (submitting || result != null) return
        submitting = true
        scope.launch {
            runCatching { repo.submitExamAttempt(exam.studentId, teacherId, exam.examId, answers.toMap(), reason) }
                .onSuccess {
                    ExamDraftStore.clear(context, draftKey)
                    result = it
                }
                .onFailure { onToast(it.localizedMessage ?: "تعذر التسليم، إجاباتك محفوظة على الجهاز") }
            submitting = false
        }
    }

    LaunchedEffect(exam.expiresAtMs) {
        while (result == null) {
            val left = ((exam.expiresAtMs - currentServerNowMs()) / 1000L).coerceAtLeast(0L)
            remainingSec = left
            if (left <= 0L) {
                submit("timeout")
                break
            }
            delay(1000L)
        }
    }

    LaunchedEffect(exam.examId) {
        while (result == null) {
            delay(60_000L)
            runCatching { repo.saveExamAnswers(exam.studentId, teacherId, exam.examId, answers.toMap()) }
        }
    }

    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) {
        if (exam.antiCheatEnabled && result == null && !submitting) {
            ExamDraftStore.save(context, draftKey, answers.toMap(), updatedAtMs = currentServerNowMs())
            scope.launch {
                runCatching {
                    repo.logExamViolation(exam.studentId, teacherId, exam.examId, "tab_hidden", answers.toMap())
                }.onSuccess { res ->
                    (res["violationsCount"] as? Number)?.let { violations = it.toInt() }
                    if (res["finalized"] == true) {
                        ExamDraftStore.clear(context, draftKey)
                        result = ExamResultView(status = "submitted", submitReason = "auto_violations", flagged = true)
                    }
                }
            }
        }
    }

    if (result != null) {
        val r = result!!
        AlertDialog(
            onDismissRequest = onFinish,
            title = { Text("تم تسليم الامتحان") },
            text = {
                Text(
                    when {
                        r.resultHidden -> "تم تسجيل إجاباتك بنجاح. ستظهر النتيجة لاحقاً."
                        r.pendingManualGrading -> "تم التسليم — بانتظار تصحيح الأسئلة المقالية من المعلم."
                        else -> "درجتك: ${r.score} / ${r.maxScore}"
                    }
                )
            },
            confirmButton = { Button(onClick = onFinish) { Text("عودة") } }
        )
        return
    }

    val mins = remainingSec / 60L
    val secs = remainingSec % 60L

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(exam.title, maxLines = 1) },
                actions = {
                    Surface(color = if (remainingSec < 120) dangerBg else MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(8.dp)) {
                        Text(
                            "%02d:%02d".format(mins, secs),
                            color = if (remainingSec < 120) dangerFg else MaterialTheme.colorScheme.primary,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                }
            )
        }
    ) { pad ->
        val sheet = exam.mode == "sheet"
        Column(Modifier.fillMaxSize().padding(pad)) {
        // the paper keeps its own scroll and zoom above the answers, so the two never move together
        if (sheet) ExamPaperView(exam.sheetFiles, Modifier.fillMaxWidth().weight(1.2f))
        LazyColumn(
            modifier = Modifier.fillMaxWidth().weight(1f).padding(horizontal = 16.dp),
            contentPadding = PaddingValues(vertical = if (sheet) 8.dp else 16.dp),
            verticalArrangement = Arrangement.spacedBy(if (sheet) 6.dp else 12.dp)
        ) {
            if (sheet) {
                item {
                    Text(
                        "ورقة الإجابة: ${exam.questions.count { !answers[it.id].isNullOrBlank() }} من ${exam.questions.size}",
                        fontWeight = FontWeight.Bold
                    )
                }
            }
            item {
                Text(
                    text = stringResource(R.string.exam_secure_hint),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            if (exam.antiCheatEnabled && violations > 0) {
                item {
                    Surface(color = dangerBg, shape = RoundedCornerShape(8.dp), modifier = Modifier.fillMaxWidth()) {
                        Text("تحذير مخالفات: $violations / ${exam.maxViolations}", color = dangerFg, modifier = Modifier.padding(10.dp))
                    }
                }
            }
            items(exam.questions, key = { it.id }) { q ->
                Card(
                    shape = MaterialTheme.shapes.medium,
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
                ) {
                    Column(Modifier.fillMaxWidth().padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        val name = if (sheet) "السؤال ${q.number ?: (exam.questions.indexOf(q) + 1)}" else q.prompt
                        Text("$name (${PaymentRules.formatAmount(q.points)} درجة)", fontWeight = FontWeight.Bold)
                        if (ParityUtils.isSafeHttpsUrl(q.imageUrl)) {
                            AsyncImage(
                                model = q.imageUrl,
                                contentDescription = "صورة السؤال",
                                contentScale = ContentScale.FillWidth,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                        if (sheet) {
                            WrapRow(spacing = 8.dp) {
                                (if (q.type == "tf") SheetExam.TRUE_FALSE else q.options).forEach { opt ->
                                    FilterChip(
                                        selected = answers[q.id] == opt,
                                        onClick = { updateAnswer(q.id, opt) },
                                        label = { Text(opt, style = MaterialTheme.typography.titleMedium) }
                                    )
                                }
                            }
                        } else when (q.type) {
                            "mcq", "tf" -> {
                                val opts = if (q.type == "tf") listOf("صح", "خطأ") else q.options
                                opts.forEach { opt ->
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        RadioButton(selected = answers[q.id] == opt, onClick = { updateAnswer(q.id, opt) })
                                        Text(opt)
                                    }
                                }
                            }
                            else -> {
                                OutlinedTextField(
                                    value = answers[q.id].orEmpty(),
                                    onValueChange = { updateAnswer(q.id, it) },
                                    label = { Text("اكتب إجابتك") },
                                    modifier = Modifier.fillMaxWidth(),
                                    minLines = if (q.type == "essay") 3 else 1
                                )
                            }
                        }
                    }
                }
            }
            item {
                Button(
                    enabled = !submitting,
                    onClick = { submit(null) },
                    modifier = Modifier.fillMaxWidth().height(52.dp)
                ) {
                    Text(if (submitting) "جارٍ التسليم..." else "تسليم الامتحان", fontWeight = FontWeight.Bold)
                }
                Spacer(Modifier.height(24.dp))
            }
        }
        }
    }
}
