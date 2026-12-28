package com.nexora.edu.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.util.Base64
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageMetadata
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.security.SecureRandom
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Firebase Storage helper mirroring web-student/src/lib/directPayApi.ts & receiptImage.ts.
 * Manual payment receipts are WebP-encoded (<= 1600px side, <= 500 KB) and stored at:
 *   receipts/{teacherId}/{uid}/{paymentId}.webp
 */
object StorageHelper {
    private const val TAG = "StorageHelper"
    private const val MAX_INPUT_BYTES = 10L * 1024L * 1024L
    private val rng = SecureRandom()

    private val storage: FirebaseStorage by lazy {
        FirebaseStorage.getInstance()
    }

    fun randomHex24(): String {
        val bytes = ByteArray(12)
        rng.nextBytes(bytes)
        return bytes.joinToString("") { "%02x".format(it) }
    }

    fun receiptPath(teacherId: String, uid: String, paymentId: String): String =
        "receipts/$teacherId/$uid/$paymentId.webp"

    /** Reads a picked file and stops as soon as it passes [maxBytes]. */
    fun readBytes(context: Context, uri: Uri, maxBytes: Long, tooBig: String): ByteArray =
        context.contentResolver.openInputStream(uri)?.use { stream ->
            val out = ByteArrayOutputStream()
            val buf = ByteArray(8192)
            var total = 0L
            while (true) {
                val n = stream.read(buf)
                if (n <= 0) break
                total += n
                require(total <= maxBytes) { tooBig }
                out.write(buf, 0, n)
            }
            out.toByteArray()
        } ?: throw IllegalArgumentException("تعذر قراءة الملف المختار")

    /** An assistant's file permission travels in the sign-in token: one given a moment ago is not in it yet. */
    suspend fun refreshStaffFileAccess() {
        CloudFunctionsClient.call("refreshStaffClaims")
        Firebase.auth.currentUser?.getIdToken(true)?.await()
    }

    /** Phones save a turned photo as it is plus a note saying "turn it"; the note is lost when the picture is made smaller. */
    private fun upright(bitmap: Bitmap, source: ByteArray): Bitmap {
        val degrees = runCatching {
            when (ExifInterface(ByteArrayInputStream(source)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
        }.getOrDefault(0f)
        if (degrees == 0f) return bitmap
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, Matrix().apply { postRotate(degrees) }, true)
            .also { if (it != bitmap) bitmap.recycle() }
    }

    @Suppress("DEPRECATION")
    suspend fun compressToWebp(
        context: Context,
        uri: Uri,
        maxSide: Int = 1600,
        maxBytes: Int = 500_000
    ): ByteArray = withContext(Dispatchers.IO) {
        val rawBytes = readBytes(context, uri, MAX_INPUT_BYTES, "حجم الصورة كبير جداً (الحد الأقصى 10 ميجابايت)")

        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, bounds)
        val origW = bounds.outWidth
        val origH = bounds.outHeight
        if (origW <= 0 || origH <= 0) {
            throw IllegalArgumentException("الملف المختار ليس صورة صالحة")
        }

        var sample = 1
        while (max(origW / sample, origH / sample) > maxSide * 2) {
            sample *= 2
        }
        val decodeOpts = BitmapFactory.Options().apply { inSampleSize = sample }
        val decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.size, decodeOpts)
            ?: throw IllegalArgumentException("تعذر فك ضغط الصورة")

        val largest = max(decoded.width, decoded.height)
        val resized = if (largest > maxSide) {
            val scale = maxSide.toFloat() / largest.toFloat()
            val nw = max(1, (decoded.width * scale).roundToInt())
            val nh = max(1, (decoded.height * scale).roundToInt())
            Bitmap.createScaledBitmap(decoded, nw, nh, true).also {
                if (it != decoded) decoded.recycle()
            }
        } else {
            decoded
        }
        val scaled = upright(resized, rawBytes)

        val format = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            Bitmap.CompressFormat.WEBP
        }

        var quality = 82
        var result = ByteArray(0)
        try {
            while (quality >= 30) {
                val out = ByteArrayOutputStream()
                scaled.compress(format, quality, out)
                result = out.toByteArray()
                if (result.size <= maxBytes) break
                quality -= 10
            }
        } finally {
            scaled.recycle()
        }

        if (result.isEmpty() || result.size > maxBytes) {
            throw IllegalArgumentException("تعذر تصغير الصورة للحجم المسموح (${maxBytes / 1024} كيلوبايت)")
        }
        result
    }

    fun bytesToBase64NoWrap(bytes: ByteArray): String =
        Base64.encodeToString(bytes, Base64.NO_WRAP)

    suspend fun uploadManualPaymentReceipt(
        teacherId: String,
        uid: String,
        paymentId: String,
        webpBytes: ByteArray
    ): String {
        val path = receiptPath(teacherId, uid, paymentId)
        val ref = storage.reference.child(path)
        val meta = StorageMetadata.Builder()
            .setContentType("image/webp")
            .build()
        ref.putBytes(webpBytes, meta).await()
        return path
    }

    suspend fun getDownloadUrl(path: String): String? {
        if (path.isBlank()) return null
        return try {
            storage.reference.child(path).downloadUrl.await().toString()
        } catch (e: Exception) {
            Log.w(TAG, "getDownloadUrl failed for $path: ${e.message}")
            null
        }
    }
}
