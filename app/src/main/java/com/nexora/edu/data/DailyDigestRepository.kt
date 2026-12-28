package com.nexora.edu.data

import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.SetOptions
import com.nexora.edu.util.DigestDay
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.tasks.await

/** Reads one day for the parents' summary, only when its screen is open. */
class DailyDigestRepository(private val db: FirebaseFirestore) {
    private val chargesByMonth = mutableMapOf<String, List<Subscription>?>()
    private val brandingRepository = BrandingRepository(db)

    /** Fails when the attendance cannot be read: a summary without it would tell the parent something untrue. */
    suspend fun load(teacherId: String, dateKey: String, knownCharges: List<Subscription>?): DigestDay = coroutineScope {
        val month = dateKey.take(7)
        val sheet = async { db.collection("attendance_sessions").document("${teacherId}_$dateKey").get().await() }
        val exams = async {
            // grades entered in the app carry the day as dd/MM/yyyy, those of the site as yyyy-MM-dd
            val (y, m, d) = dateKey.split("-")
            orNullIfClosed {
                db.collection("exam_results").whereEqualTo("teacherId", teacherId)
                    .whereIn("examDateLabel", listOf(dateKey, "$d/$m/$y")).get().await().toObjects(ExamResult::class.java)
            }
        }
        val charges = async {
            when {
                knownCharges != null -> knownCharges
                month in chargesByMonth -> chargesByMonth[month]
                else -> orNullIfClosed {
                    db.collection("subscriptions").whereEqualTo("teacherId", teacherId)
                        .whereEqualTo("monthKey", month).get().await().toObjects(Subscription::class.java)
                }.also { chargesByMonth[month] = it }
            }
        }
        // the rules refuse a day nothing was sent on, because its record does not exist yet
        val sent = async { orNullIfClosed { log(teacherId, dateKey).get().await().get("sentStudentIds") as? List<*> } }
        val center = async { orNullIfClosed { brandingRepository.load(teacherId) }?.shown?.centerName }
        DigestDay(
            dateKey = dateKey,
            attendance = sheet.await().toObject(AttendanceSessionDoc::class.java)?.toAttendanceRecords().orEmpty(),
            exams = exams.await(),
            charges = charges.await(),
            sentStudentIds = sent.await().orEmpty().filterIsInstance<String>().toSet(),
            centerName = center.await()
        )
    }

    suspend fun markSent(teacherId: String, dateKey: String, studentId: String) {
        log(teacherId, dateKey).set(
            mapOf(
                "teacherId" to teacherId,
                "dateKey" to dateKey,
                "sentStudentIds" to FieldValue.arrayUnion(studentId),
                "updatedAt" to FieldValue.serverTimestamp()
            ),
            SetOptions.merge()
        ).await()
    }

    private fun log(teacherId: String, dateKey: String) = db.collection("digest_logs").document("${teacherId}_$dateKey")

    private suspend fun <T> orNullIfClosed(read: suspend () -> T): T? = try {
        read()
    } catch (e: FirebaseFirestoreException) {
        if (e.code == FirebaseFirestoreException.Code.PERMISSION_DENIED) null else throw e
    }
}
