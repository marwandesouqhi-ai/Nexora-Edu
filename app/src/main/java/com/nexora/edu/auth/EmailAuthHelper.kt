package com.nexora.edu.auth

import android.content.Context
import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.auth.EmailAuthProvider
import com.google.firebase.auth.FirebaseAuthException
import com.google.firebase.auth.FirebaseUser
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.functions.FirebaseFunctionsException
import com.nexora.edu.data.CloudFunctionCallException
import com.nexora.edu.data.CloudFunctionsClient
import com.nexora.edu.data.FirestoreProvider
import com.nexora.edu.data.ParityUtils
import kotlinx.coroutines.tasks.await
import java.util.Locale

data class TeacherPendingSignup(
    val userId: String = "",
    val displayName: String = "",
    val email: String = "",
    val subject: String = "",
    val educationalStage: String = "",
    val phone: String = "",
    val referralCode: String = ""
)

/**
 * Email + Password authentication, verification gate, reset/change password, and rules-compliant
 * teacher/student profile creation mirroring web-teacher and web-student.
 *
 * Key firestore.rules invariants:
 * - users/{uid} with accountMode == 'TEACHER' and teacher_workspaces/{code} BOTH require email_verified == true.
 * - Direct client updates cannot mutate accountMode or webPortalAllowed on existing non-owner users/{uid}.
 */
object EmailAuthHelper {
    private const val TAG = "EmailAuthHelper"

    private fun db(context: Context): FirebaseFirestore = FirestoreProvider.getInstance(context)

    fun mapAuthError(e: Throwable): String {
        val code = (e as? FirebaseAuthException)?.errorCode
        return when (code) {
            "ERROR_INVALID_EMAIL" -> "البريد الإلكتروني غير صحيح"
            "ERROR_WRONG_PASSWORD", "ERROR_INVALID_CREDENTIAL" -> "البريد الإلكتروني أو كلمة المرور غير صحيحة"
            "ERROR_USER_NOT_FOUND" -> "لا يوجد حساب مسجل بهذا البريد"
            "ERROR_EMAIL_ALREADY_IN_USE" -> "هذا البريد مسجل بالفعل، يمكنك تسجيل الدخول مباشرة"
            "ERROR_WEAK_PASSWORD" -> "كلمة المرور ضعيفة، استخدم 8 أحرف على الأقل تشمل حروفاً كبيرة وصغيرة وأرقاماً"
            "ERROR_TOO_MANY_REQUESTS" -> "تم إرسال محاولات كثيرة، انتظر قليلاً ثم حاول مجدداً"
            "ERROR_NETWORK_REQUEST_FAILED" -> "تعذر الاتصال بالإنترنت"
            "ERROR_USER_DISABLED" -> "تم تعطيل هذا الحساب، تواصل مع الدعم"
            else -> e.localizedMessage?.takeIf { it.isNotBlank() } ?: "حدث خطأ أثناء المصادقة"
        }
    }

    fun isPasswordProvider(user: FirebaseUser?): Boolean =
        user?.providerData?.any { it.providerId == EmailAuthProvider.PROVIDER_ID } == true

    suspend fun signInWithEmail(email: String, password: String): FirebaseUser {
        val cleanEmail = email.trim().lowercase(Locale.ROOT)
        val result = Firebase.auth.signInWithEmailAndPassword(cleanEmail, password).await()
        return result.user ?: throw IllegalStateException("تعذر إتمام تسجيل الدخول")
    }

    /**
     * Teacher Email Sign-Up:
     * 1) Creates Auth user
     * 2) Parks form data in pending_teacher_signups/{uid} (allowed before email verification)
     * 3) Calls claimAuthEmail({type:"verify", portal:"teacher"}) then sendEmailVerification()
     */
    suspend fun signUpTeacherWithEmail(
        context: Context,
        email: String,
        password: String,
        displayName: String,
        subject: String,
        educationalStage: String,
        phone: String,
        referralCode: String
    ): FirebaseUser {
        ParityUtils.validateNewPassword(password)?.let { throw IllegalArgumentException(it) }
        val cleanEmail = email.trim().lowercase(Locale.ROOT)
        val cleanPhone = ParityUtils.normalizeEgyptPhone(phone)
        val cleanRef = referralCode.trim().uppercase(Locale.ROOT)
        if (!ParityUtils.isValidReferralCode(cleanRef)) {
            throw IllegalArgumentException("كود الإحالة غير صحيح (مثال: REF-ABCD)")
        }

        val user = Firebase.auth.createUserWithEmailAndPassword(cleanEmail, password).await().user
            ?: throw IllegalStateException("تعذر إنشاء الحساب")

        val pendingPayload = hashMapOf<String, Any>(
            "userId" to user.uid,
            "displayName" to displayName.trim().take(80),
            "email" to cleanEmail.take(160),
            "subject" to subject.trim().ifBlank { "عام" }.take(80),
            "educationalStage" to educationalStage.trim().take(80),
            "phone" to cleanPhone,
            "createdAt" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (cleanRef.isNotBlank()) pendingPayload["referralCode"] = cleanRef

        db(context).collection("pending_teacher_signups").document(user.uid)
            .set(pendingPayload).await()

        sendVerificationEmailSafe("teacher")
        return user
    }

    /**
     * Student Email Sign-Up:
     * Creates Auth user + users/{uid} with accountMode='STUDENT' and webPortalAllowed=false.
     */
    suspend fun signUpStudentWithEmail(
        context: Context,
        email: String,
        password: String,
        displayName: String,
        phone: String,
        guardianPhone: String,
        gradeLevel: String,
        governorate: String,
        city: String
    ): FirebaseUser {
        ParityUtils.validateNewPassword(password)?.let { throw IllegalArgumentException(it) }
        val cleanEmail = email.trim().lowercase(Locale.ROOT)
        val user = Firebase.auth.createUserWithEmailAndPassword(cleanEmail, password).await().user
            ?: throw IllegalStateException("تعذر إنشاء الحساب")

        createStudentProfileDoc(
            context = context,
            user = user,
            displayName = displayName,
            phone = phone,
            guardianPhone = guardianPhone,
            gradeLevel = gradeLevel,
            governorate = governorate,
            city = city
        )
        sendVerificationEmailSafe("student")
        return user
    }

    suspend fun createStudentProfileDoc(
        context: Context,
        user: FirebaseUser,
        displayName: String,
        phone: String,
        guardianPhone: String,
        gradeLevel: String,
        governorate: String,
        city: String
    ) {
        val doc = hashMapOf<String, Any?>(
            "userId" to user.uid,
            "displayName" to displayName.trim().ifBlank { "طالب جديد" }.take(80),
            "email" to (user.email ?: "").trim().take(160),
            "accountMode" to "STUDENT",
            "webPortalAllowed" to false,
            "phone" to ParityUtils.normalizeEgyptPhone(phone).takeIf { it.isNotBlank() },
            "guardianPhone" to ParityUtils.normalizeEgyptPhone(guardianPhone).takeIf { it.isNotBlank() },
            "gradeLevel" to gradeLevel.trim().takeIf { it.isNotBlank() },
            "governorate" to governorate.trim().takeIf { it.isNotBlank() },
            "city" to city.trim().takeIf { it.isNotBlank() },
            "createdAt" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        ).filterValues { it != null }

        db(context).collection("users").document(user.uid).set(doc).await()
    }

    suspend fun loadPendingTeacherSignup(context: Context, uid: String): TeacherPendingSignup? {
        return try {
            val snap = db(context).collection("pending_teacher_signups").document(uid).get().await()
            if (!snap.exists()) return null
            TeacherPendingSignup(
                userId = snap.getString("userId").orEmpty(),
                displayName = snap.getString("displayName").orEmpty(),
                email = snap.getString("email").orEmpty(),
                subject = snap.getString("subject").orEmpty(),
                educationalStage = snap.getString("educationalStage").orEmpty(),
                phone = snap.getString("phone").orEmpty(),
                referralCode = snap.getString("referralCode").orEmpty()
            )
        } catch (e: Exception) {
            Log.w(TAG, "loadPendingTeacherSignup failed: ${e.message}")
            null
        }
    }

    /**
     * Completes Teacher workspace + profile creation in ONE atomic batch after email_verified == true.
     * Matches firestore.rules L711 & L897 exactly.
     */
    suspend fun completeVerifiedTeacherSetup(
        context: Context,
        user: FirebaseUser,
        pending: TeacherPendingSignup
    ): String {
        user.reload().await()
        if (!user.isEmailVerified) {
            throw IllegalStateException("البريد الإلكتروني غير مفعّل بعد، اضغط على رابط التفعيل في رسالتك ثم أعد المحاولة")
        }
        // Force refresh token so request.auth.token.email_verified == true is visible to Firestore rules.
        user.getIdToken(true).await()

        val firestore = db(context)
        val workspaceCode = ParityUtils.generateWorkspaceCode()
        val wsRef = firestore.collection("teacher_workspaces").document(workspaceCode)
        val userRef = firestore.collection("users").document(user.uid)
        val pendingRef = firestore.collection("pending_teacher_signups").document(user.uid)

        val features = mapOf(
            "whatsappAlerts" to true,
            "qrAttendance" to true,
            "nfcAttendance" to true,
            "examsModule" to true,
            "financialReports" to true,
            "multiTeacher" to true
        )

        val cleanName = pending.displayName.trim().ifBlank { user.displayName ?: "معلم" }.take(80)
        val cleanSubject = pending.subject.trim().ifBlank { "عام" }.take(80)
        val cleanPhone = ParityUtils.normalizeEgyptPhone(pending.phone)

        val wsData = hashMapOf<String, Any?>(
            "createdByUid" to user.uid,
            "ownerUid" to user.uid,
            "teacherName" to cleanName,
            "subject" to cleanSubject,
            "educationalStage" to pending.educationalStage.trim().takeIf { it.isNotBlank() },
            "teacherPhone" to cleanPhone.takeIf { it.isNotBlank() },
            "workspaceCode" to workspaceCode,
            "status" to "ACTIVE",
            "planId" to "free",
            "planName" to "مجاني",
            "planMaxStudents" to null,
            "planMaxAssistants" to null,
            "planFeatures" to features,
            "subscriptionStatus" to "active",
            "studentsCount" to 0,
            "assistantsCount" to 0,
            "createdAt" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        ).filterValues { it != null || it == null }.toMutableMap().apply {
            // Firestore rules explicitly require null planMaxStudents & planMaxAssistants
            put("planMaxStudents", null)
            put("planMaxAssistants", null)
        }

        val userData = hashMapOf<String, Any?>(
            "userId" to user.uid,
            "displayName" to cleanName,
            "email" to (user.email ?: pending.email).trim().take(160),
            "accountMode" to "TEACHER",
            "webPortalAllowed" to true,
            "subject" to cleanSubject,
            "educationalStage" to pending.educationalStage.trim().takeIf { it.isNotBlank() },
            "phone" to cleanPhone.takeIf { it.isNotBlank() },
            "workspaceCode" to workspaceCode,
            "createdAt" to FieldValue.serverTimestamp(),
            "updatedAt" to FieldValue.serverTimestamp()
        ).filterValues { it != null }

        val batch = firestore.batch()
        batch.set(wsRef, wsData)
        batch.set(userRef, userData)
        batch.delete(pendingRef)
        batch.commit().await()

        val refCode = pending.referralCode.trim().uppercase(Locale.ROOT)
        if (refCode.isNotBlank() && ParityUtils.isValidReferralCode(refCode)) {
            runCatching {
                CloudFunctionsClient.call("claimTeacherReferral", mapOf("referralCode" to refCode))
            }
        }
        return workspaceCode
    }

    suspend fun sendVerificationEmailSafe(portal: String): Int {
        val user = Firebase.auth.currentUser ?: return 0
        val res = runCatching {
            CloudFunctionsClient.call("claimAuthEmail", mapOf("type" to "verify", "portal" to portal))
        }.getOrNull()
        val cooldown = (res?.get("cooldownSeconds") as? Number)?.toInt() ?: 0
        if (res?.get("alreadyVerified") == true) return 0
        if (cooldown > 0 && res?.get("ok") == false) return cooldown
        user.sendEmailVerification().await()
        return 60
    }

    suspend fun sendPasswordReset(email: String, portal: String) {
        val cleanEmail = email.trim().lowercase(Locale.ROOT)
        if (cleanEmail.isBlank()) throw IllegalArgumentException("أدخل البريد الإلكتروني أولاً")
        runCatching {
            CloudFunctionsClient.call(
                "claimAuthEmail",
                mapOf("type" to "reset", "portal" to portal, "email" to cleanEmail)
            )
        }
        Firebase.auth.sendPasswordResetEmail(cleanEmail).await()
    }

    suspend fun changePassword(
        currentPassword: String,
        newPassword: String
    ) {
        ParityUtils.validateNewPassword(newPassword)?.let { throw IllegalArgumentException(it) }
        val user = Firebase.auth.currentUser ?: throw IllegalStateException("يرجى تسجيل الدخول أولاً")
        val email = user.email ?: throw IllegalStateException("الحساب لا يحتوي على بريد إلكتروني")
        val cred = EmailAuthProvider.getCredential(email, currentPassword)
        user.reauthenticate(cred).await()
        user.updatePassword(newPassword).await()
    }

    /**
     * Opens the account after the temporary password was changed. The server checks that it really changed
     * (functions/passwordChange.js), because firestore.rules do not let the account clear this itself.
     */
    suspend fun confirmPasswordChanged(context: Context) {
        val user = Firebase.auth.currentUser ?: throw IllegalStateException("يرجى تسجيل الدخول أولاً")
        try {
            CloudFunctionsClient.call("confirmPasswordChanged")
        } catch (e: CloudFunctionCallException) {
            // Only while the function is not deployed yet: until then the live rules still accept the direct write.
            if (e.code != FirebaseFunctionsException.Code.NOT_FOUND) throw e
            db(context).collection("users").document(user.uid)
                .update(mapOf("mustChangePassword" to false, "updatedAt" to FieldValue.serverTimestamp()))
                .await()
        }
    }
}
