package com.nexora.edu.util

import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.net.Uri
import android.text.TextPaint
import android.text.TextUtils
import com.nexora.edu.data.BrandingRepository
import com.nexora.edu.data.CenterBranding
import com.nexora.edu.data.CenterLogo
import androidx.core.content.FileProvider
import com.nexora.edu.data.Student
import java.io.File
import java.io.FileOutputStream

/**
 * Handles Telegram Bot deep-link invitations (for iOS / no-phone students) and
 * zero-permission FileProvider sharing of high-resolution branded Arabic QR cards
 * directly to WhatsApp, Telegram, or the system share sheet.
 *
 * Security invariant: Only the PUBLIC Telegram bot username (e.g., "NexoraEduBot")
 * is stored on-device. The secret TELEGRAM_BOT_TOKEN never enters the Android APK.
 */
object TelegramBotShareHelper {

    private const val PREFS_NAME = "nexora_telegram_prefs"
    private const val KEY_BOT_USERNAME = "telegram_bot_username"
    const val DEFAULT_BOT_USERNAME = "NexoraEduBot"

    const val PACKAGE_WHATSAPP = "com.whatsapp"
    const val PACKAGE_TELEGRAM = "org.telegram.messenger"

    private val usernameSanitizeRegex = Regex("[^a-zA-Z0-9_]")

    fun sanitizeBotUsername(raw: String?): String {
        val cleaned = raw.orEmpty()
            .trim()
            .removePrefix("https://t.me/")
            .removePrefix("http://t.me/")
            .removePrefix("t.me/")
            .removePrefix("@")
            .substringBefore('?')
            .substringBefore('/')
            .replace(usernameSanitizeRegex, "")
            .take(32)
        return if (cleaned.length >= 5) cleaned else DEFAULT_BOT_USERNAME
    }

    fun getSavedBotUsername(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val stored = prefs.getString(KEY_BOT_USERNAME, DEFAULT_BOT_USERNAME)
        return sanitizeBotUsername(stored)
    }

    fun saveBotUsername(context: Context, rawUsername: String): String {
        val clean = sanitizeBotUsername(rawUsername)
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_BOT_USERNAME, clean)
            .apply()
        return clean
    }

    fun buildBotDeepLink(botUsername: String, joinCode: String): String {
        val cleanBot = sanitizeBotUsername(botUsername)
        val cleanCode = joinCode.trim().uppercase()
        return if (cleanCode.isNotEmpty()) {
            "https://t.me/$cleanBot?start=$cleanCode"
        } else {
            "https://t.me/$cleanBot"
        }
    }

    fun buildTelegramBotInviteMessage(
        student: Student,
        teacherName: String,
        subject: String?,
        botUsername: String
    ): String = buildString {
        val resolvedTeacher = teacherName.ifBlank { student.teacherName }.ifBlank { "المعلم" }
        val resolvedSubject = subject?.takeIf { it.isNotBlank() } ?: student.subject?.takeIf { it.isNotBlank() }
        val deepLink = buildBotDeepLink(botUsername, student.joinCode)

        appendLine("🎓 *بطاقة الحضور وبوت تليجرام — Nexora Edu*")
        appendLine("أهلاً يا ${student.fullName} 👋")
        appendLine("يمكنك الآن الحصول على رمز الـ QR الخاص بحصص أستاذ *$resolvedTeacher* ومتابعة اشتراكاتك، حضورك، درجاتك ومواعيدك من أي هاتف (أيفون / أندرويد / هاتف ولي الأمر) عبر بوت تليجرام:")
        appendLine()
        if (!resolvedSubject.isNullOrBlank()) {
            appendLine("📘 المادة: $resolvedSubject")
        }
        appendLine("📚 الصف والمجموعة: ${student.gradeLevel} • ${student.groupName}")
        appendLine("🔑 كود التفعيل لمرة واحدة: `${student.joinCode}`")
        appendLine()
        appendLine("📲 *اضغط الرابط لتفعيل حسابك فوراً:*")
        appendLine(deepLink)
        appendLine()
        appendLine("💡 إذا كنت مشتركاً مع أكثر من مدرس على منصة Nexora Edu، يمكنك ربط أكوادهم داخل نفس البوت ليظهر لك رمز QR منفصل لكل مادة.")
    }

    fun sendBotInviteViaTelegram(
        context: Context,
        student: Student,
        teacherName: String,
        subject: String?,
        botUsername: String
    ) {
        val message = buildTelegramBotInviteMessage(student, teacherName, subject, botUsername)
        val deepLink = buildBotDeepLink(botUsername, student.joinCode)
        val tgShareUrl = "https://t.me/share/url?url=${Uri.encode(deepLink)}&text=${Uri.encode(message)}"
        val tgIntent = Intent(Intent.ACTION_VIEW, Uri.parse(tgShareUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(tgIntent)
        } catch (_: Exception) {
            val fallback = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, message)
            }
            val chooser = Intent.createChooser(fallback, "مشاركة رابط بوت تليجرام").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(chooser) }
        }
    }

    fun generateBrandedQrCardBitmap(
        student: Student,
        teacherName: String,
        subject: String?,
        branding: CenterBranding = BrandingRepository.cached(student.teacherId)?.shown ?: CenterBranding()
    ): Bitmap? {
        val qrPayload = QrCodeHelper.buildStudentQrPayload(student)
        val qrBitmap = QrCodeHelper.generateQrBitmap(qrPayload, sizePx = 560) ?: return null

        val width = 900
        val height = 1220
        val card = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(card)

        // Crisp background
        canvas.drawColor(Color.parseColor("#F5F9FA"))

        // Top emerald-teal gradient banner
        val headerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            shader = LinearGradient(
                0f, 0f, width.toFloat(), 320f,
                Color.parseColor("#0F3D3E"),
                Color.parseColor("#00A896"),
                Shader.TileMode.CLAMP
            )
        }
        val headerRect = RectF(0f, 0f, width.toFloat(), 310f)
        canvas.drawRoundRect(headerRect, 0f, 0f, headerPaint)

        // Brand title & subtitle
        val brandPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 46f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }
        // the centre's own name and logo when it has them; the platform's name otherwise
        val logo = CenterLogo.toBitmap(branding.logoDataUrl)
        val title = branding.centerName.ifEmpty { "Nexora Edu" }
        val titleRoom = if (logo != null) width - 2 * 210f else width - 2 * 60f
        while (brandPaint.textSize > 20f && brandPaint.measureText(title) > titleRoom) brandPaint.textSize -= 1f
        val shownTitle = TextUtils.ellipsize(title, TextPaint(brandPaint), titleRoom, TextUtils.TruncateAt.END).toString()
        canvas.drawText(shownTitle, width / 2f, 92f, brandPaint)
        if (logo != null) {
            val frame = RectF(width - 190f, 30f, width - 70f, 150f)
            canvas.drawRoundRect(frame, 24f, 24f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE })
            val room = frame.width() - 20f
            val scale = minOf(room / logo.width, room / logo.height)
            val halfW = logo.width * scale / 2f
            val halfH = logo.height * scale / 2f
            canvas.drawBitmap(
                logo,
                null,
                RectF(frame.centerX() - halfW, frame.centerY() - halfH, frame.centerX() + halfW, frame.centerY() + halfH),
                Paint(Paint.FILTER_BITMAP_FLAG)
            )
            logo.recycle()
        }

        val subtitlePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#CCFBF1")
            textSize = 28f
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText(
            if (branding.centerName.isEmpty()) "بطاقة الحضور الرقمية (QR Attendance Pass)" else "بطاقة الحضور الرقمية • Nexora Edu",
            width / 2f,
            144f,
            subtitlePaint
        )

        // Teacher & Subject pill inside header
        val resolvedTeacher = teacherName.ifBlank { student.teacherName }.ifBlank { "المعلم" }
        val resolvedSubject = subject?.takeIf { it.isNotBlank() } ?: student.subject?.takeIf { it.isNotBlank() }
        val teacherLine = if (!resolvedSubject.isNullOrBlank()) {
            "أستاذ $resolvedTeacher  •  $resolvedSubject"
        } else {
            "أستاذ $resolvedTeacher"
        }
        val pillBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.argb(46, 255, 255, 255)
        }
        canvas.drawRoundRect(RectF(90f, 174f, width - 90f, 240f), 33f, 33f, pillBgPaint)
        val pillTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            textSize = 30f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText(teacherLine.take(46), width / 2f, 217f, pillTextPaint)

        // Elevated white QR card container
        val panelPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.WHITE
            setShadowLayer(18f, 0f, 8f, Color.argb(30, 15, 61, 62))
        }
        val panelRect = RectF(70f, 265f, width - 70f, 1085f)
        canvas.drawRoundRect(panelRect, 40f, 40f, panelPaint)

        val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 3f
            color = Color.parseColor("#D6ECE9")
        }
        canvas.drawRoundRect(panelRect, 40f, 40f, borderPaint)

        // Draw QR bitmap centered inside panel
        val qrSize = 540
        val qrLeft = (width - qrSize) / 2
        val qrTop = 315
        canvas.drawBitmap(
            qrBitmap,
            null,
            Rect(qrLeft, qrTop, qrLeft + qrSize, qrTop + qrSize),
            Paint(Paint.FILTER_BITMAP_FLAG)
        )

        // Student Full Name
        val namePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#0F172A")
            textSize = 40f
            typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText(student.fullName.take(36), width / 2f, 920f, namePaint)

        // Grade & Group
        val groupPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#475569")
            textSize = 30f
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText("${student.gradeLevel}  •  ${student.groupName}".take(48), width / 2f, 972f, groupPaint)

        // Student Join Code badge
        val codeBgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#E6F7F5")
        }
        canvas.drawRoundRect(RectF(230f, 1002f, width - 230f, 1062f), 20f, 20f, codeBgPaint)
        val codeTextPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#00796B")
            textSize = 32f
            typeface = Typeface.create(Typeface.MONOSPACE, Typeface.BOLD)
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText("كود الطالب: ${student.joinCode}", width / 2f, 1043f, codeTextPaint)

        // Footer hint
        val footerPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = Color.parseColor("#64748B")
            textSize = 24f
            textAlign = Paint.Align.CENTER
        }
        canvas.drawText(
            "أظهر هذه البطاقة للمساعد عند دخول الحصة لتسجيل حضورك فورياً",
            width / 2f,
            1156f,
            footerPaint
        )

        qrBitmap.recycle()
        return card
    }

    fun shareQrCardImage(
        context: Context,
        student: Student,
        teacherName: String,
        subject: String?,
        botUsername: String,
        targetPackage: String? = null
    ): Result<Unit> = runCatching {
        val bitmap = generateBrandedQrCardBitmap(student, teacherName, subject)
            ?: error("تعذر إنشاء صورة بطاقة QR")

        val qrDir = File(context.cacheDir, "qr_cards").apply { mkdirs() }
        // Clean stale temp cards (> 20 files)
        qrDir.listFiles()
            ?.sortedByDescending { it.lastModified() }
            ?.drop(15)
            ?.forEach { runCatching { it.delete() } }

        val safeCode = student.joinCode.replace(Regex("[^A-Za-z0-9_-]"), "")
        val outFile = File(qrDir, "nexora_qr_${safeCode.ifBlank { student.id }}.png")
        FileOutputStream(outFile).use { fos ->
            bitmap.compress(Bitmap.CompressFormat.PNG, 100, fos)
            fos.flush()
        }
        bitmap.recycle()

        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            outFile
        )

        val caption = buildTelegramBotInviteMessage(
            student = student,
            teacherName = teacherName,
            subject = subject,
            botUsername = botUsername
        )

        val sendIntent = Intent(Intent.ACTION_SEND).apply {
            type = "image/png"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_TEXT, caption)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (!targetPackage.isNullOrBlank()) {
                setPackage(targetPackage)
            }
        }

        if (!targetPackage.isNullOrBlank()) {
            try {
                context.startActivity(sendIntent)
                return@runCatching
            } catch (_: Exception) {
                // Target app not installed — gracefully fall back to system chooser
                sendIntent.setPackage(null)
            }
        }

        val chooser = Intent.createChooser(sendIntent, "مشاركة بطاقة QR للطالب").apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(chooser)
    }
}
