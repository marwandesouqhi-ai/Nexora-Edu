package com.nexora.edu.data

import android.util.Log
import com.google.firebase.functions.FirebaseFunctions
import com.google.firebase.functions.FirebaseFunctionsException
import com.nexora.edu.util.CrashReporter
import kotlinx.coroutines.tasks.await

/**
 * Exception carrying Firebase Functions error code and details alongside a friendly Arabic message.
 */
class CloudFunctionCallException(
    val code: FirebaseFunctionsException.Code?,
    val details: Any?,
    val userMessage: String,
    cause: Throwable? = null
) : Exception(userMessage, cause) {
    val reason: String?
        get() = (details as? Map<*, *>)?.get("reason")?.toString()
}

/**
 * Shared client for all Nexora-Edu Cloud Functions v2 (region: europe-west2).
 * Uses the exact same function names and payloads as web-teacher/src and web-student/src.
 */
object CloudFunctionsClient {
    private const val TAG = "CloudFunctionsClient"
    const val REGION = "europe-west2"

    private val functions: FirebaseFunctions by lazy {
        FirebaseFunctions.getInstance(REGION)
    }

    @Suppress("UNCHECKED_CAST")
    suspend fun call(
        name: String,
        data: Map<String, Any?> = emptyMap()
    ): Map<String, Any?> {
        return try {
            val cleanData = data.filterValues { it != null }
            val result = functions
                .getHttpsCallable(name)
                .call(cleanData)
                .await()
            val raw = result.getData()
            when (raw) {
                null -> emptyMap()
                is Map<*, *> -> raw as Map<String, Any?>
                else -> mapOf("value" to raw)
            }
        } catch (e: FirebaseFunctionsException) {
            Log.w(TAG, "Function $name failed [${e.code}]: ${e.message} details=${e.details}")
            CrashReporter.recordFunctionError(name, e.code.name, e)
            throw CloudFunctionCallException(
                code = e.code,
                details = e.details,
                userMessage = mapErrorMessage(e),
                cause = e
            )
        } catch (e: Exception) {
            Log.w(TAG, "Function $name error: ${e.message}", e)
            CrashReporter.recordFunctionError(name, null, e)
            throw CloudFunctionCallException(
                code = null,
                details = null,
                userMessage = e.localizedMessage?.takeIf { it.isNotBlank() }
                    ?: "تعذر الاتصال بالخادم، حاول مرة أخرى",
                cause = e
            )
        }
    }

    fun mapErrorMessage(e: FirebaseFunctionsException): String {
        val rawMsg = e.message?.trim().orEmpty()
        // If server already returned an Arabic message, show it directly.
        if (rawMsg.any { it in '\u0600'..'\u06FF' }) return rawMsg
        val reason = (e.details as? Map<*, *>)?.get("reason")?.toString()
        if (reason == "email-not-verified") {
            return "يجب تفعيل بريدك الإلكتروني أولاً قبل إتمام هذه الخطوة"
        }
        return when (e.code) {
            FirebaseFunctionsException.Code.UNAUTHENTICATED ->
                "يرجى تسجيل الدخول أولاً"
            FirebaseFunctionsException.Code.PERMISSION_DENIED ->
                "ليس لديك صلاحية تنفيذ هذا الإجراء"
            FirebaseFunctionsException.Code.NOT_FOUND ->
                "البيانات المطلوبة غير موجودة"
            FirebaseFunctionsException.Code.INVALID_ARGUMENT ->
                "البيانات المدخلة غير صحيحة، راجع الحقول وحاول مجدداً"
            FirebaseFunctionsException.Code.ALREADY_EXISTS ->
                "هذا السجل موجود بالفعل"
            FirebaseFunctionsException.Code.RESOURCE_EXHAUSTED ->
                "تم تجاوز الحد المسموح مؤقتاً، حاول بعد قليل"
            FirebaseFunctionsException.Code.FAILED_PRECONDITION ->
                "لا يمكن إتمام الإجراء حالياً، تأكد من استيفاء الشروط المطلوبة"
            FirebaseFunctionsException.Code.DEADLINE_EXCEEDED,
            FirebaseFunctionsException.Code.UNAVAILABLE ->
                "الخادم غير متاح حالياً، تحقق من الإنترنت وحاول مجدداً"
            else -> rawMsg.ifBlank { "حدث خطأ غير متوقع، حاول مرة أخرى" }
        }
    }
}
