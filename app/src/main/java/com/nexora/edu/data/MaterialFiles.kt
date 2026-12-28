package com.nexora.edu.data

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.google.firebase.storage.FirebaseStorage
import com.google.firebase.storage.StorageException
import com.google.firebase.storage.StorageMetadata
import com.google.firebase.storage.StorageReference
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext

/** The checks the teacher site makes on a file before sending it (web-teacher/src/lib/fileSecurity.ts). */
object MaterialFileRules {
    const val MAX_PDF_BYTES = 10 * 1024 * 1024
    private val HIDDEN = Regex("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]")

    private val ACTIVE_CONTENT = listOf(
        "/JavaScript\\b", "/JS\\b(?=\\s*(\\(|<|\\d+\\s+\\d+\\s+R))", "/OpenAction\\b", "/AA\\b(?=\\s*(<<|\\d+\\s+\\d+\\s+R))",
        "/Launch\\b", "/RichMedia\\b", "/EmbeddedFile\\b", "/XFA\\b", "/SubmitForm\\b", "/ImportData\\b", "/GoToR\\b", "javascript\\s*:"
    ).map { Regex(it, RegexOption.IGNORE_CASE) }

    /** The picked name without its extension, in characters that are safe inside a file path. */
    fun safeBaseName(name: String): String = name
        .replace(Regex("\\.[^.]+$"), "")
        .replace(HIDDEN, "")
        .replace(Regex("[\\\\/]+"), "_")
        .replace(Regex("\\.\\.+"), ".")
        .replace(Regex("[^a-zA-Z0-9._-]"), "_")
        .replace(Regex("^[._]+"), "")
        .replace(Regex("_+"), "_")
        .take(72)
        .replace(Regex("[._]+$"), "")
        .ifEmpty { "file" }

    /** Why this PDF cannot be sent, or null. */
    fun pdfProblem(bytes: ByteArray, maxBytes: Int = MAX_PDF_BYTES): String? {
        if (bytes.isEmpty()) return "ملف PDF فارغ."
        if (bytes.size > maxBytes) return tooBig(maxBytes)
        val text = String(bytes, Charsets.ISO_8859_1)
        val header = text.indexOf("%PDF-")
        if (header !in 0..1019) return "الملف ليس ملف PDF حقيقي أو تم تعديل امتداده."
        if (ACTIVE_CONTENT.any { it.containsMatchIn(text) }) {
            return "تم رفض ملف PDF لاحتوائه على أكواد أو عناصر نشطة غير آمنة (مثل JavaScript أو إجراءات تلقائية)."
        }
        return null
    }

    fun tooBig(maxBytes: Int) = "حجم ملف PDF يجب ألا يتجاوز ${maxBytes / (1024 * 1024)} ميجابايت."
    val TOO_BIG = tooBig(MAX_PDF_BYTES)
}

/** Study-material files go to materials/{teacherId}/, the folder the teacher site uses. */
object MaterialFiles {
    // the web's limit for a picture of a page
    private const val IMAGE_BYTES = 300 * 1024
    private const val RETRY_MS = 60_000L

    fun displayName(context: Context, uri: Uri): String =
        runCatching {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0) else null
            }
        }.getOrNull()?.takeIf { it.isNotBlank() } ?: "ملف"

    /** Sends the file and returns the link students open. */
    suspend fun upload(context: Context, teacherId: String, uri: Uri): String {
        val name = displayName(context, uri)
        val type = context.contentResolver.getType(uri).orEmpty()
        val isPdf = type == "application/pdf" || name.endsWith(".pdf", ignoreCase = true)
        require(isPdf || type.startsWith("image/")) { "يُسمح فقط بملفات PDF الآمنة أو صور (PNG / JPG / WEBP)." }

        val bytes = if (isPdf) {
            readPdf(context, uri, MaterialFileRules.MAX_PDF_BYTES)
        } else {
            StorageHelper.compressToWebp(context, uri, maxBytes = IMAGE_BYTES)
        }
        val fileName = MaterialFileRules.safeBaseName(name) + if (isPdf) ".pdf" else ".webp"
        val path = "materials/$teacherId/${System.currentTimeMillis()}_$fileName"
        return store(path, bytes, if (isPdf) "application/pdf" else "image/webp", fileName, teacherId)
    }

    /** Reads a picked PDF, or explains why it cannot be used. */
    suspend fun readPdf(context: Context, uri: Uri, maxBytes: Int): ByteArray = withContext(Dispatchers.IO) {
        StorageHelper.readBytes(context, uri, maxBytes.toLong(), MaterialFileRules.tooBig(maxBytes))
            .also { read -> MaterialFileRules.pdfProblem(read, maxBytes)?.let { throw IllegalArgumentException(it) } }
    }

    /** Sends the bytes to [path] and returns the link students open. */
    suspend fun store(path: String, bytes: ByteArray, mime: String, fileName: String, teacherId: String): String {
        val metadata = StorageMetadata.Builder()
            .setContentType(mime)
            .setContentDisposition("inline; filename=\"$fileName\"")
            .build()
        val storage = FirebaseStorage.getInstance().apply { maxUploadRetryTimeMillis = RETRY_MS }
        val ref = storage.reference.child(path)
        return try {
            send(ref, bytes, metadata, teacherId)
            ref.downloadUrl.await().toString()
        } catch (e: StorageException) {
            throw IllegalStateException(
                when (e.errorCode) {
                    StorageException.ERROR_NOT_AUTHORIZED -> "ليس لديك صلاحية رفع ملفات لهذه المساحة."
                    StorageException.ERROR_RETRY_LIMIT_EXCEEDED -> "تعذر رفع الملف، راجع الإنترنت وأعد المحاولة."
                    else -> "تعذر رفع الملف، أعد المحاولة."
                },
                e
            )
        }
    }

    /** Removes a file whose record was never saved. Only the teacher may delete, so an assistant's stays. */
    suspend fun discard(url: String) {
        runCatching { FirebaseStorage.getInstance().getReferenceFromUrl(url).delete().await() }
    }

    private suspend fun send(ref: StorageReference, bytes: ByteArray, metadata: StorageMetadata, teacherId: String) {
        try {
            ref.putBytes(bytes, metadata).await()
        } catch (e: StorageException) {
            if (e.errorCode != StorageException.ERROR_NOT_AUTHORIZED || Firebase.auth.currentUser?.uid == teacherId) throw e
            StorageHelper.refreshStaffFileAccess()
            ref.putBytes(bytes, metadata).await()
        }
    }
}
