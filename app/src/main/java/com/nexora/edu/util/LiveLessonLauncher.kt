package com.nexora.edu.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.nexora.edu.data.ParityUtils

/**
 * Configurable launcher for external live lessons (Option B: Jitsi opened externally, no Jitsi SDK).
 * Allows switching away from the public meet.jit.si server later without changing UI screens.
 */
object LiveLessonLauncher {
    const val DEFAULT_JITSI_SERVER = "https://meet.jit.si"

    fun resolveLaunchUrl(rawUrl: String, jitsiServerBase: String = DEFAULT_JITSI_SERVER): String? {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return null
        val candidate = if (trimmed.startsWith("https://", ignoreCase = true)) {
            trimmed
        } else {
            val base = jitsiServerBase.trimEnd('/')
            val room = trimmed.trimStart('/')
            "$base/$room"
        }
        return candidate.takeIf { ParityUtils.isSafeHttpsUrl(it) }
    }

    fun openExternal(
        context: Context,
        rawUrl: String,
        jitsiServerBase: String = DEFAULT_JITSI_SERVER
    ): Result<Unit> = runCatching {
        val safeUrl = resolveLaunchUrl(rawUrl, jitsiServerBase)
            ?: throw IllegalArgumentException("رابط الحصة غير صالح")
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(safeUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
    }
}
