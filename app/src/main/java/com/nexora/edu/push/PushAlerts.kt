package com.nexora.edu.push

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.Firebase
import com.google.firebase.auth.auth
import com.google.firebase.firestore.FieldValue
import com.google.firebase.messaging.FirebaseMessaging
import com.nexora.edu.data.CloudFunctionsClient
import com.nexora.edu.data.FirestoreProvider
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull

/**
 * Alerts on this phone. Teachers and assistants are kept in push_tokens, students and parents through registerAccountPush,
 * the same places the web sites use, so one message reaches a person's browser and phone alike.
 */
object PushAlerts {
    private const val TAG = "PushAlerts"
    const val PREFS = "nexora_push"
    private const val DEVICE = "device_id"

    /** The account this phone's push address was given out for. Cleared only once that address is dead. */
    private const val OWNER = "owner"
    private const val STATE = "state"
    private const val ROLE = "role"
    private const val STAFF_OWNER = "staff_owner"
    private const val RECORDS = "records"

    private val lock = Mutex()

    private fun prefs(context: Context) = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun wasAsked(context: Context, uid: String) = prefs(context).getBoolean("asked_$uid", false)
    fun markAsked(context: Context, uid: String) = prefs(context).edit().putBoolean("asked_$uid", true).apply()

    fun isWanted(context: Context, uid: String) = prefs(context).getBoolean("on_$uid", false)
    fun setWanted(context: Context, uid: String, on: Boolean) = prefs(context).edit().putBoolean("on_$uid", on).apply()

    fun isAllowed(context: Context): Boolean {
        val granted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return granted && NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    /** An alert is shown only to the account it was meant for: phones are shared at home. */
    fun mayShow(context: Context): Boolean {
        val uid = Firebase.auth.currentUser?.uid ?: return false
        return prefs(context).getString(OWNER, "") == uid && isWanted(context, uid)
    }

    private fun deviceId(context: Context): String {
        val p = prefs(context)
        p.getString(DEVICE, null)?.let { return it }
        return UUID.randomUUID().toString().replace("-", "").take(20).also { p.edit().putString(DEVICE, it).apply() }
    }

    /** Tells the server where to send this account's alerts, when it does not know yet. */
    suspend fun sync(context: Context, uid: String, target: PushTarget): Result<Unit> = guarded {
        if (!isWanted(context, uid) || !isAllowed(context)) return@guarded
        if (target is PushTarget.Account && target.recordIds.isEmpty()) return@guarded // nothing to be told about yet
        lock.withLock {
            withTimeout(25_000) {
                val messaging = FirebaseMessaging.getInstance()
                val p = prefs(context)
                val owner = p.getString(OWNER, "").orEmpty()
                if (owner.isNotEmpty() && owner != uid) {
                    // the account before this one left without the server hearing: end its address first
                    messaging.deleteToken().await()
                    p.edit().remove(STATE).remove(OWNER).commit()
                }
                messaging.isAutoInitEnabled = true
                val token = messaging.token.await()
                if (p.getString(STATE, "") == PushRules.stateOf(uid, target, token)) return@withTimeout
                register(context, uid, target, token)
            }
        }
    }

    /** Firebase gave this phone a new address while alerts were on. */
    suspend fun addressChanged(context: Context, token: String): Result<Unit> = guarded {
        lock.withLock {
            val p = prefs(context)
            val state = p.getString(STATE, "").orEmpty()
            val uid = Firebase.auth.currentUser?.uid
            if (uid == null || p.getString(OWNER, "") != uid || state.isEmpty() || state.endsWith("|$token")) return@withLock
            val role = p.getString(ROLE, "").orEmpty()
            val target = if (role.isNotEmpty()) {
                PushTarget.Staff(role, p.getString(STAFF_OWNER, "").orEmpty())
            } else {
                PushTarget.Account(p.getString(RECORDS, "").orEmpty().split(',').filter { it.isNotEmpty() })
            }
            p.edit().remove(STATE).commit() // if this fails, the next opening of the app does it
            withTimeout(15_000) { register(context, uid, target, token) }
        }
    }

    private suspend fun register(context: Context, uid: String, target: PushTarget, token: String) {
        val p = prefs(context)
        p.edit().putString(OWNER, uid).commit()
        val device = deviceId(context)
        when (target) {
            is PushTarget.Staff -> FirestoreProvider.getInstance(context).collection("push_tokens").document("${uid}_$device").set(
                mapOf(
                    "uid" to uid,
                    "token" to token,
                    "role" to target.role,
                    "ownerUid" to target.ownerUid,
                    "userAgent" to "Nexora Edu Android ${Build.VERSION.RELEASE}".take(200),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            is PushTarget.Account -> CloudFunctionsClient.call("registerAccountPush", mapOf("deviceId" to device, "token" to token))
        }
        p.edit()
            .putString(STATE, PushRules.stateOf(uid, target, token))
            .putString(ROLE, (target as? PushTarget.Staff)?.role.orEmpty())
            .putString(STAFF_OWNER, (target as? PushTarget.Staff)?.ownerUid.orEmpty())
            .putString(RECORDS, (target as? PushTarget.Account)?.recordIds?.distinct()?.sorted()?.joinToString(",").orEmpty())
            .commit()
    }

    /** The switch in the settings. */
    suspend fun turnOff(context: Context, uid: String) {
        setWanted(context, uid, false)
        stop(context, 8_000)
    }

    /** Before signing out: the next person on this phone must not get these alerts. Never holds the sign-out for long. */
    suspend fun stopForSignOut(context: Context) = stop(context, 3_000)

    private suspend fun stop(context: Context, limitMs: Long) {
        val p = prefs(context)
        val uid = p.getString(OWNER, "").orEmpty()
        if (uid.isEmpty()) return
        val wasStaff = p.getString(ROLE, "").orEmpty().isNotEmpty()
        p.edit().remove(STATE).commit()
        NotificationManagerCompat.from(context).cancelAll()
        val finished = withTimeoutOrNull(limitMs) {
            lock.withLock {
                // the address first: once it is dead nothing arrives, even if the record below stays (the server clears dead ones)
                val dead = guarded {
                    val messaging = FirebaseMessaging.getInstance()
                    messaging.isAutoInitEnabled = false
                    messaging.deleteToken().await()
                }.isSuccess
                if (dead) p.edit().remove(OWNER).commit()
                if (Firebase.auth.currentUser?.uid == uid) {
                    guarded {
                        if (wasStaff) {
                            FirestoreProvider.getInstance(context).collection("push_tokens").document("${uid}_${deviceId(context)}").delete().await()
                        } else {
                            CloudFunctionsClient.call("registerAccountPush", mapOf("deviceId" to deviceId(context), "off" to true))
                        }
                    }
                }
            }
        }
        if (finished == null) Log.w(TAG, "Stopping alerts did not finish in time")
    }

    private suspend fun guarded(block: suspend () -> Unit): Result<Unit> = try {
        block()
        Result.success(Unit)
    } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
        Result.failure(e)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.w(TAG, "Alerts: ${e.javaClass.simpleName}") // never the token
        Result.failure(e)
    }
}
