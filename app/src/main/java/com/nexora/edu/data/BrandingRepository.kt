package com.nexora.edu.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.ConcurrentHashMap

/** The centre's name, line and logo, as the teacher site stores them in teacher_workspaces.branding. */
data class CenterBranding(
    val centerName: String = "",
    val tagline: String = "",
    val logoDataUrl: String? = null,
    /** Not edited in the app; kept as it is. */
    val accentColor: String? = null
) {
    /** What is written: null when nothing is left, which brings the default look back. */
    fun toDoc(): Map<String, Any?>? {
        val name = centerName.trim()
        val line = tagline.trim()
        if (name.isEmpty() && line.isEmpty() && logoDataUrl == null) return null
        return mapOf(
            "centerName" to name.ifEmpty { null },
            "tagline" to line.ifEmpty { null },
            "logoDataUrl" to logoDataUrl,
            "accentColor" to accentColor
        )
    }

    companion object {
        const val MAX_NAME = 80
        const val MAX_TAGLINE = 100

        fun fromDoc(raw: Any?): CenterBranding {
            val b = raw as? Map<*, *> ?: return CenterBranding()
            return CenterBranding(
                centerName = (b["centerName"] as? String).orEmpty().trim(),
                tagline = (b["tagline"] as? String).orEmpty().trim(),
                logoDataUrl = (b["logoDataUrl"] as? String)?.takeIf { CenterLogo.isSafe(it) },
                accentColor = b["accentColor"] as? String
            )
        }
    }
}

/** The logo lives inside the workspace record as text, so it has to stay small. */
object CenterLogo {
    // the teacher site's limits (web-teacher/src/lib/imageCompressor.ts, preset "logo")
    private const val MAX_SIDE = 400
    private const val MAX_BYTES = 80 * 1024
    private val PREFIX = Regex("^data:image/(?:webp|jpeg|png);base64,")

    fun isSafe(dataUrl: String): Boolean = PREFIX.containsMatchIn(dataUrl)

    suspend fun fromPicture(context: Context, uri: Uri): String =
        "data:image/webp;base64," + StorageHelper.bytesToBase64NoWrap(StorageHelper.compressToWebp(context, uri, MAX_SIDE, MAX_BYTES))

    fun toBitmap(dataUrl: String?): Bitmap? {
        if (dataUrl == null || !isSafe(dataUrl)) return null
        return runCatching {
            val bytes = Base64.decode(dataUrl.substringAfter(','), Base64.DEFAULT)
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, size)
            var sample = 1
            while (maxOf(size.outWidth, size.outHeight) / sample > MAX_SIDE * 2) sample *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
        }.getOrNull()
    }
}

data class WorkspaceIdentity(val workspaceCode: String, val suspended: Boolean, val branding: CenterBranding) {
    /** A suspended workspace goes by the platform's own name and logo. */
    val shown: CenterBranding get() = if (suspended) CenterBranding() else branding
}

class BrandingRepository(private val db: FirebaseFirestore) {
    /** Read once and kept while the app runs; [fresh] reads again. Null when the teacher has no workspace yet. */
    suspend fun load(teacherId: String, fresh: Boolean = false): WorkspaceIdentity? {
        if (!fresh) cache[teacherId]?.let { return it }
        val ws = db.collection("teacher_workspaces").whereEqualTo("ownerUid", teacherId).limit(1).get().await()
            .documents.firstOrNull() ?: return null
        return WorkspaceIdentity(
            workspaceCode = ws.id,
            suspended = ws.getString("status") == WorkspaceStatus.SUSPENDED.name,
            branding = CenterBranding.fromDoc(ws.get("branding"))
        ).also { cache[teacherId] = it }
    }

    /** False when there is no connection: the phone keeps the change and sends it when the connection is back. */
    suspend fun save(teacherId: String, identity: WorkspaceIdentity, branding: CenterBranding): Boolean {
        val doc = branding.toDoc()
        val sent = withTimeoutOrNull(SAVE_WAIT_MS) {
            db.collection("teacher_workspaces").document(identity.workspaceCode)
                .update(mapOf("branding" to doc, "updatedAt" to FieldValue.serverTimestamp())).await()
            true
        }
        cache[teacherId] = identity.copy(branding = CenterBranding.fromDoc(doc))
        return sent == true
    }

    companion object {
        private const val SAVE_WAIT_MS = 15_000L
        private val cache = ConcurrentHashMap<String, WorkspaceIdentity>()

        fun cached(teacherId: String): WorkspaceIdentity? = cache[teacherId]
    }
}
