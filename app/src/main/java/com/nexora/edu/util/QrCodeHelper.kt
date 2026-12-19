package com.nexora.edu.util

import android.graphics.Bitmap
import android.graphics.Color
import com.nexora.edu.data.Student
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter

data class ParsedStudentQr(
    val studentId: String? = null,
    val teacherId: String? = null,
    val studentUid: String? = null,
    val joinCode: String? = null
)

object QrCodeHelper {

    private const val PREFIX = "FASLY_QR|v1|"

    /** v2: the student's account id only, so one card is valid with every teacher the student belongs to. */
    private const val PREFIX_V2 = "FASLY_QR|v2|"

    fun buildStudentQrPayload(student: Student): String {
        val uid = student.studentUid?.takeIf { it.isNotBlank() }
        // A student without an account yet keeps the per-teacher v1 payload.
        if (uid != null) return "${PREFIX_V2}uid=$uid"
        return "${PREFIX}sid=${student.id}|tid=${student.teacherId}|uid=PENDING|code=${student.joinCode}"
    }

    fun parseStudentQrPayload(raw: String): ParsedStudentQr? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty()) return null
        val prefix = when {
            trimmed.startsWith(PREFIX_V2) -> PREFIX_V2
            trimmed.startsWith(PREFIX) -> PREFIX
            else -> null
        }
        if (prefix != null) {
            val map = trimmed.removePrefix(prefix)
                .split("|")
                .mapNotNull { part ->
                    val idx = part.indexOf('=')
                    if (idx > 0) part.substring(0, idx) to part.substring(idx + 1) else null
                }
                .toMap()
            val sid = map["sid"]?.takeIf { it.isNotBlank() }
            val tid = map["tid"]?.takeIf { it.isNotBlank() }
            val uid = map["uid"]?.takeIf { it.isNotBlank() && it != "PENDING" }
            val code = map["code"]?.takeIf { it.isNotBlank() }
            if (sid == null && code == null && uid == null) return null
            return ParsedStudentQr(
                studentId = sid,
                teacherId = tid,
                studentUid = uid,
                joinCode = code
            )
        }
        // Fallback: direct join code or UID entry
        val upper = trimmed.uppercase()
        return if (upper.startsWith("STU-") || upper.startsWith("FSL-")) {
            ParsedStudentQr(joinCode = upper)
        } else {
            ParsedStudentQr(studentId = trimmed, studentUid = trimmed, joinCode = upper)
        }
    }

    fun generateQrBitmap(content: String, sizePx: Int = 512): Bitmap? {
        if (content.isBlank() || sizePx <= 0) return null
        return runCatching {
            val hints = mapOf(
                EncodeHintType.CHARACTER_SET to "UTF-8",
                EncodeHintType.MARGIN to 1
            )
            val bitMatrix = QRCodeWriter().encode(
                content,
                BarcodeFormat.QR_CODE,
                sizePx,
                sizePx,
                hints
            )
            val width = bitMatrix.width
            val height = bitMatrix.height
            val pixels = IntArray(width * height)
            val darkColor = Color.rgb(15, 61, 62) // DeepTeal #0F3D3E
            val lightColor = Color.WHITE
            for (y in 0 until height) {
                val offset = y * width
                for (x in 0 until width) {
                    pixels[offset + x] = if (bitMatrix[x, y]) darkColor else lightColor
                }
            }
            Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply {
                setPixels(pixels, 0, width, 0, 0, width, height)
            }
        }.getOrNull()
    }
}
