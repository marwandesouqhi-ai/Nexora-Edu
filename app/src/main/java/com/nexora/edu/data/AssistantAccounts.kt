package com.nexora.edu.data

import com.google.firebase.FirebaseApp
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.UserProfileChangeRequest
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreSettings
import com.google.firebase.firestore.MemoryCacheSettings
import com.google.firebase.firestore.Source
import com.nexora.edu.R
import com.nexora.edu.auth.EmailAuthHelper
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.security.SecureRandom
import java.util.Locale
import java.util.UUID

/** What the teacher types to add an assistant. The password is temporary: the first sign-in asks for a new one. */
data class NewAssistant(
    val name: String,
    val email: String,
    val password: String,
    val phone: String?,
    val permissions: Set<StaffPermission>
) {
    /** Same limits as firestore.rules. */
    fun cleaned() = copy(
        name = name.trim().take(60),
        email = email.trim().lowercase(Locale.ROOT),
        phone = phone?.trim()?.take(30)?.takeIf { it.isNotEmpty() }
    )
}

/** A new account's sign-in details, shown once so the teacher can pass them on. */
data class CreatedAssistant(val account: NewAssistant, val teacherName: String)

object AssistantAccountRules {
    const val MIN_PASSWORD = 10
    // no look-alike characters (0/O, 1/l/I): the teacher may read this out
    private const val PASSWORD_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    private val EMAIL = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$")

    private fun isStrong(p: String) =
        p.length >= MIN_PASSWORD && p.any { it in 'A'..'Z' } && p.any { it in 'a'..'z' } && p.any { it in '0'..'9' }

    /** The first thing to fix, or null when the account can be created. */
    fun problem(input: NewAssistant): String? = when {
        input.name.isBlank() -> "يرجى إدخال اسم المساعد."
        input.email.trim().length > 120 || !EMAIL.matches(input.email.trim()) -> "يرجى إدخال بريد إلكتروني صحيح للمساعد."
        !isStrong(input.password) ->
            "كلمة المرور المؤقتة لازم تكون 10 أحرف على الأقل، فيها حرف كبير وحرف صغير ورقم. اضغط «توليد» لكلمة قوية."
        else -> null
    }

    fun temporaryPassword(length: Int = 12): String {
        val random = SecureRandom()
        while (true) {
            val password = String(CharArray(length) { PASSWORD_CHARS[random.nextInt(PASSWORD_CHARS.length)] })
            if (isStrong(password)) return password
        }
    }
}

/**
 * Creates an assistant's account the way the teacher site does (createAssistantAccount in web-teacher/src/lib/firestoreApi.ts):
 * the teacher reserves an invite, then the new account claims it. The account signs in on a second FirebaseApp,
 * so the teacher stays signed in on this one.
 */
class AssistantAccountCreator(private val db: FirebaseFirestore) {

    // Not cancellable: closing the screen half way would leave a taken email with no assistant behind it.
    suspend fun create(teacherId: String, teacherName: String, code: String, input: NewAssistant): CreatedAssistant =
        withContext(NonCancellable) {
            AssistantAccountRules.problem(input)?.let { throw IllegalArgumentException(it) }
            val account = input.cleaned()
            val teacher = teacherName.trim().take(80).ifEmpty { "المعلم" }
            // from the server, so a phone without internet is told now and nothing is left waiting to be sent
            val workspace = db.collection("teacher_workspaces").whereEqualTo("ownerUid", teacherId).limit(1)
                .get(Source.SERVER).await().documents.firstOrNull()
                ?: throw IllegalStateException("تعذر العثور على مساحة المعلم، أعد المحاولة.")
            val invite = db.collection("assistant_codes").document(code)
            val permissions = StaffPermission.entries.associate { it.field to (it in account.permissions) }

            db.batch()
                .set(invite, stamped(permissions + mapOf(
                    "teacherId" to teacherId,
                    "teacherName" to teacher,
                    "assistantName" to account.name,
                    "assistantPhone" to account.phone,
                    "assistantCode" to code
                )))
                .update(workspace.reference, countChange(1, code))
                .commit().await()

            try {
                claimWithNewAccount(teacherId, teacher, code, account, permissions)
            } catch (e: Exception) {
                runCatching {
                    db.batch().delete(invite).update(workspace.reference, countChange(-1, code)).commit().await()
                }
                throw readable(e)
            }
            CreatedAssistant(account, teacher)
        }

    private suspend fun claimWithNewAccount(
        teacherId: String,
        teacherName: String,
        code: String,
        account: NewAssistant,
        permissions: Map<String, Boolean>
    ) {
        val context = db.app.applicationContext
        val app = FirebaseApp.initializeApp(context, db.app.options, "assistant-${UUID.randomUUID()}")
        val auth = FirebaseAuth.getInstance(app)
        val store = FirebaseFirestore.getInstance(app, context.getString(R.string.firestore_database_id))
        var created: FirebaseUser? = null
        try {
            store.firestoreSettings = FirebaseFirestoreSettings.Builder()
                .setLocalCacheSettings(MemoryCacheSettings.newBuilder().build())
                .build()
            val user = auth.createUserWithEmailAndPassword(account.email, account.password).await().user
                ?: throw IllegalStateException("تعذر إنشاء حساب المساعد")
            created = user
            runCatching { user.updateProfile(UserProfileChangeRequest.Builder().setDisplayName(account.name).build()).await() }

            store.batch()
                .update(store.collection("assistant_codes").document(code), mapOf(
                    "claimedByUid" to user.uid,
                    "updatedAt" to FieldValue.serverTimestamp()
                ))
                .set(store.collection("staff_access").document(user.uid), stamped(permissions + mapOf(
                    "assistantUid" to user.uid,
                    "teacherId" to teacherId,
                    "teacherName" to teacherName,
                    "assistantName" to account.name,
                    "assistantUsername" to account.name,
                    "assistantEmail" to account.email,
                    "assistantPhone" to account.phone,
                    "assistantCode" to code,
                    "active" to true
                )))
                .set(store.collection("users").document(user.uid), stamped(mapOf(
                    "userId" to user.uid,
                    "displayName" to account.name,
                    "username" to account.name,
                    "accountMode" to "ASSISTANT",
                    "webPortalAllowed" to true,
                    "mustChangePassword" to true,
                    "assignedTeacherId" to teacherId,
                    "assignedTeacherName" to teacherName,
                    "assistantCode" to code,
                    "phone" to account.phone
                )))
                .commit().await()
        } catch (e: Exception) {
            // an account without its records could not be used, and would keep the email taken
            runCatching { created?.delete()?.await() }
            throw e
        } finally {
            auth.signOut()
            runCatching { store.terminate().await() }
            app.delete()
        }
    }

    private fun stamped(values: Map<String, Any?>): Map<String, Any> = buildMap {
        values.forEach { (key, value) -> if (value != null) put(key, value) }
        put("createdAt", FieldValue.serverTimestamp())
        put("updatedAt", FieldValue.serverTimestamp())
    }

    private fun countChange(by: Long, code: String): Map<String, Any> = mapOf(
        "assistantsCount" to FieldValue.increment(by),
        "lastCounterEventId" to code,
        "updatedAt" to FieldValue.serverTimestamp()
    )

    private fun readable(e: Exception): Exception = when {
        e !is FirebaseAuthException -> e
        e.errorCode == "ERROR_EMAIL_ALREADY_IN_USE" ->
            IllegalStateException("هذا البريد الإلكتروني مسجّل بالفعل. استخدم بريداً آخر للمساعد.", e)
        else -> IllegalStateException(EmailAuthHelper.mapAuthError(e), e)
    }
}
