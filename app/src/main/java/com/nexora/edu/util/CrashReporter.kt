package com.nexora.edu.util

import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.crashlytics.crashlytics

/**
 * Privacy-safe Firebase Crashlytics reporter.
 * Never logs PII (names, phone numbers, emails, invite tokens, or QR payloads).
 */
object CrashReporter {
    private const val TAG = "CrashReporter"

    fun recordFunctionError(functionName: String, errorCode: String?, error: Throwable) {
        try {
            val crashlytics = Firebase.crashlytics
            crashlytics.setCustomKey("cf_name", functionName.take(64))
            crashlytics.setCustomKey("cf_code", (errorCode ?: "UNKNOWN").take(40))
            crashlytics.recordException(
                RuntimeException("CF_ERROR:$functionName:${errorCode ?: "UNKNOWN"}", error)
            )
        } catch (e: Exception) {
            Log.w(TAG, "Crashlytics log skipped: ${e.message}")
        }
    }

    fun recordWriteError(collection: String, operation: String, error: Throwable) {
        try {
            val crashlytics = Firebase.crashlytics
            crashlytics.setCustomKey("fs_collection", collection.take(64))
            crashlytics.setCustomKey("fs_operation", operation.take(32))
            crashlytics.recordException(
                RuntimeException("FS_WRITE_ERROR:$collection:$operation", error)
            )
        } catch (e: Exception) {
            Log.w(TAG, "Crashlytics log skipped: ${e.message}")
        }
    }
}
