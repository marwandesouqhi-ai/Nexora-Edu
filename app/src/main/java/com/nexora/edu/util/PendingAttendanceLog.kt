package com.nexora.edu.util

import android.content.Context
import android.util.Log
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Source
import com.nexora.edu.data.AttendanceSlots
import kotlinx.coroutines.tasks.await
import org.json.JSONArray
import org.json.JSONObject

data class PendingAttendanceItem(
    val userId: String,
    val teacherId: String,
    val recordId: String,
    val studentId: String,
    val studentName: String,
    val dateKey: String,
    val status: String,
    val type: String, // ATTENDANCE | CHECKOUT
    val createdAtMs: Long
)

/**
 * Lightweight persistent queue (SharedPreferences — NO Room/WorkManager) that survives process death.
 * After app restart or reconnect:
 * 1) Awaits Firestore waitForPendingWrites()
 * 2) Compares each queued item against Source.SERVER
 * 3) Confirmed items are removed; rejected/missing items are returned so UI informs the teacher by name.
 */
object PendingAttendanceLog {
    private const val PREFS = "nexora_pending_att"
    private const val KEY = "items"
    private const val TAG = "PendingAttendanceLog"

    fun list(context: Context): List<PendingAttendanceItem> {
        val raw = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    add(
                        PendingAttendanceItem(
                            userId = o.optString("userId"),
                            teacherId = o.optString("teacherId"),
                            recordId = o.optString("recordId"),
                            studentId = o.optString("studentId"),
                            studentName = o.optString("studentName"),
                            dateKey = o.optString("dateKey"),
                            status = o.optString("status"),
                            type = o.optString("type"),
                            createdAtMs = o.optLong("createdAtMs")
                        )
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    fun add(context: Context, item: PendingAttendanceItem) {
        val current = list(context).filterNot { it.recordId == item.recordId && it.type == item.type }
        save(context, current + item)
    }

    fun remove(context: Context, recordId: String, type: String) {
        save(context, list(context).filterNot { it.recordId == recordId && it.type == type })
    }

    fun clearAll(context: Context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
    }

    private fun save(context: Context, items: List<PendingAttendanceItem>) {
        val arr = JSONArray()
        items.takeLast(200).forEach { it ->
            arr.put(
                JSONObject()
                    .put("userId", it.userId)
                    .put("teacherId", it.teacherId)
                    .put("recordId", it.recordId)
                    .put("studentId", it.studentId)
                    .put("studentName", it.studentName)
                    .put("dateKey", it.dateKey)
                    .put("status", it.status)
                    .put("type", it.type)
                    .put("createdAtMs", it.createdAtMs)
            )
        }
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, arr.toString()).apply()
    }

    /**
     * Reconciles all queued items against Source.SERVER once online.
     * Returns the list of items that were NOT confirmed on the server (rejected/missing).
     */
    suspend fun reconcileWithServer(
        context: Context,
        db: FirebaseFirestore
    ): List<PendingAttendanceItem> {
        val items = list(context)
        if (items.isEmpty()) return emptyList()
        return try {
            db.waitForPendingWrites().await()
            val bySession = items.groupBy { it.teacherId to it.dateKey }
            val rejected = mutableListOf<PendingAttendanceItem>()
            for ((pair, sessionItems) in bySession) {
                val (teacherId, dateKey) = pair
                val sessionSnap = db.collection("attendance_sessions")
                    .document("${teacherId}_$dateKey")
                    .get(Source.SERVER)
                    .await()
                val entries = sessionSnap.get("entries") as? Map<*, *> ?: emptyMap<Any, Any>()
                for (item in sessionItems) {
                    val serverEntry = entries[AttendanceSlots.entryKeyOf(item.recordId, item.studentId, item.dateKey)] as? Map<*, *>
                    val confirmed = when (item.type) {
                        "CHECKOUT" -> !serverEntry?.get("checkOutTime")?.toString().isNullOrBlank()
                        else -> serverEntry?.get("status")?.toString() == item.status
                    }
                    if (confirmed) {
                        remove(context, item.recordId, item.type)
                    } else {
                        rejected.add(item)
                    }
                }
            }
            rejected
        } catch (e: Exception) {
            Log.w(TAG, "reconcileWithServer deferred: ${e.message}")
            emptyList()
        }
    }
}
