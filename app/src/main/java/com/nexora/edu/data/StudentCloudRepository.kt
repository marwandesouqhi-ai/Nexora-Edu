package com.nexora.edu.data

import android.content.Context
import android.net.Uri
import android.util.Log
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.tasks.await

/**
 * Full Student & Guardian Cloud Functions + server-maintained Firestore repository
 * mirroring web-student/src/lib/{accountApi,portalApi,marketplaceApi,examApi,directPayApi,easykashApi,hostedPaymentsApi,contact}.ts.
 */
class StudentCloudRepository(context: Context) {
    private val db: FirebaseFirestore = FirestoreProvider.getInstance(context)

    companion object {
        private const val TAG = "StudentCloudRepo"
    }

    // =========================================================
    // 1. MULTI-TEACHER & MULTI-CHILD DASHBOARDS
    // =========================================================

    suspend fun fetchStudentDashboards(uid: String): List<StudentDashboardDoc> {
        return try {
            val snap = db.collection("student_dashboards")
                .whereEqualTo("studentUid", uid)
                .limit(30)
                .get()
                .await()
            snap.documents.map { d -> mapStudentDashboard(d) }
        } catch (e: Exception) {
            Log.w(TAG, "fetchStudentDashboards: ${e.message}")
            emptyList()
        }
    }

    /** A failure is returned, not hidden: an empty list means "no child linked yet" to the parent's screen. */
    suspend fun fetchGuardianDashboards(uid: String): Result<List<StudentDashboardDoc>> {
        return try {
            val snap = db.collection("student_dashboards")
                .whereArrayContains("guardianUids", uid)
                .limit(30)
                .get()
                .await()
            Result.success(snap.documents.map { d -> mapStudentDashboard(d) })
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.w(TAG, "fetchGuardianDashboards: ${e.message}")
            Result.failure(e)
        }
    }

    suspend fun lookupStudentPortal(code: String, phone: String): PortalCardDoc {
        val res = CloudFunctionsClient.call(
            "lookupStudentPortal",
            mapOf("code" to code.trim().uppercase(), "phone" to ParityUtils.normalizeEgyptPhone(phone))
        )
        return mapPortalCard(res)
    }

    suspend fun previewInvite(token: String): Map<String, Any?> =
        CloudFunctionsClient.call("previewInvite", mapOf("token" to token.trim()))

    suspend fun redeemStudentInviteLink(token: String) {
        CloudFunctionsClient.call("redeemStudentInviteLink", mapOf("token" to token.trim()))
    }

    suspend fun redeemGuardianInviteLink(token: String, childId: String? = null) {
        CloudFunctionsClient.call(
            "redeemGuardianInviteLink",
            mapOf("token" to token.trim(), "childId" to childId)
        )
    }

    suspend fun getStudentAgenda(studentId: String): StudentAgenda {
        return try {
            val res = CloudFunctionsClient.call("getStudentAgenda", mapOf("studentId" to studentId))
            val sch = (res["schedule"] as? List<*>)?.mapNotNull { item ->
                val m = item as? Map<*, *> ?: return@mapNotNull null
                AgendaScheduleSlot(
                    id = m["id"]?.toString().orEmpty(),
                    groupName = m["groupName"]?.toString().orEmpty(),
                    dayOfWeek = m["dayOfWeek"]?.toString().orEmpty(),
                    startTime = m["startTime"]?.toString().orEmpty(),
                    endTime = m["endTime"]?.toString().orEmpty(),
                    location = m["location"]?.toString().orEmpty(),
                    notes = m["notes"]?.toString().orEmpty()
                )
            } ?: emptyList()
            val mats = (res["materials"] as? List<*>)?.mapNotNull { item ->
                val m = item as? Map<*, *> ?: return@mapNotNull null
                AgendaMaterial(
                    id = m["id"]?.toString().orEmpty(),
                    groupName = m["groupName"]?.toString().orEmpty(),
                    type = m["type"]?.toString() ?: "NOTE",
                    title = m["title"]?.toString().orEmpty(),
                    description = m["description"]?.toString().orEmpty(),
                    url = m["url"]?.toString().orEmpty(),
                    dueDate = m["dueDate"]?.toString().orEmpty()
                )
            } ?: emptyList()
            val changes = (res["changes"] as? List<*>)?.mapNotNull { item ->
                val m = item as? Map<*, *> ?: return@mapNotNull null
                SessionChange(
                    id = m["id"]?.toString().orEmpty(),
                    kind = m["kind"]?.toString() ?: "CANCELLED",
                    scheduleId = m["scheduleId"]?.toString(),
                    dateKey = m["dateKey"]?.toString().orEmpty(),
                    groupName = m["groupName"]?.toString().orEmpty(),
                    startTime = m["startTime"]?.toString().orEmpty(),
                    endTime = m["endTime"]?.toString(),
                    location = m["location"]?.toString().orEmpty(),
                    note = m["note"]?.toString().orEmpty()
                )
            } ?: emptyList()
            val msgs = (res["messages"] as? List<*>)?.mapNotNull { item ->
                val m = item as? Map<*, *> ?: return@mapNotNull null
                TeacherMessageItem(
                    id = m["id"]?.toString().orEmpty(),
                    title = m["title"]?.toString().orEmpty(),
                    body = m["body"]?.toString().orEmpty(),
                    groupName = m["groupName"]?.toString().orEmpty(),
                    sender = m["sender"]?.toString().orEmpty(),
                    atMs = (m["at"] as? Number)?.toLong() ?: 0L
                )
            } ?: emptyList()
            StudentAgenda(sch, mats, changes, msgs)
        } catch (e: Exception) {
            Log.w(TAG, "getStudentAgenda: ${e.message}")
            StudentAgenda()
        }
    }

    // =========================================================
    // 2. MARKETPLACE, DISCOVERY, REVIEWS & ENROLLMENT REQUESTS
    // =========================================================

    suspend fun fetchMarketplaceSettings(): MarketplaceSettings {
        return try {
            val d = db.collection("platform_settings").document("marketplace").get().await()
            MarketplaceSettings(
                platformFeePerStudent = d.getDouble("platformFeePerStudent") ?: 0.0,
                platformFeePercent = d.getDouble("platformFeePercent") ?: 0.0,
                feeType = d.getString("feeType") ?: "FIXED",
                feeMode = d.getString("feeMode") ?: "ADD_TO_PRICE",
                currency = d.getString("currency") ?: "EGP",
                gatewayEnabled = d.getBoolean("gatewayEnabled") ?: false,
                gatewayProvider = d.getString("gatewayProvider") ?: "EasyKash",
                offlineCommissionLimit = d.getDouble("offlineCommissionLimit") ?: 300.0
            )
        } catch (_: Exception) {
            MarketplaceSettings()
        }
    }

    suspend fun fetchPublicTeachers(): List<PublicTeacherProfile> {
        return try {
            val snap = db.collection("public_teachers")
                .whereEqualTo("approvalStatus", "approved")
                .whereEqualTo("isPubliclyVisible", true)
                .whereEqualTo("listingStatus", "PUBLISHED")
                .limit(60)
                .get()
                .await()
            snap.documents
                .filter { it.getBoolean("commissionSuspended") != true }
                .map { mapPublicTeacher(it) }
        } catch (e: Exception) {
            Log.w(TAG, "fetchPublicTeachers: ${e.message}")
            emptyList()
        }
    }

    suspend fun fetchTeacherOfferings(teacherId: String): List<PublicOffering> {
        return try {
            val snap = db.collection("public_offerings")
                .whereEqualTo("teacherId", teacherId)
                .limit(50)
                .get()
                .await()
            snap.documents.mapNotNull { d ->
                if (d.getBoolean("isOpenForEnrollment") == false) return@mapNotNull null
                PublicOffering(
                    id = d.id,
                    teacherId = d.getString("teacherId").orEmpty(),
                    teacherName = d.getString("teacherName").orEmpty(),
                    teacherPublished = d.getBoolean("teacherPublished") ?: false,
                    subject = d.getString("subject").orEmpty(),
                    gradeLevel = d.getString("gradeLevel").orEmpty(),
                    title = d.getString("title").orEmpty(),
                    description = d.getString("description").orEmpty(),
                    deliveryMode = d.getString("deliveryMode") ?: "ONLINE",
                    billingCycle = d.getString("billingCycle") ?: "MONTHLY",
                    price = d.getDouble("price") ?: 0.0,
                    onlinePrice = d.getDouble("onlinePrice") ?: 0.0,
                    offlinePrice = d.getDouble("offlinePrice") ?: 0.0,
                    currency = d.getString("currency") ?: "EGP",
                    seatsTotal = d.getLong("seatsTotal")?.toInt(),
                    seatsTaken = (d.getLong("seatsTaken") ?: 0L).toInt(),
                    isOpenForEnrollment = d.getBoolean("isOpenForEnrollment") ?: true,
                    scheduleSummary = d.getString("scheduleSummary").orEmpty(),
                    locationLabel = d.getString("locationLabel").orEmpty(),
                    linkedGroupName = d.getString("linkedGroupName").orEmpty(),
                    requiresPaymentProof = d.getBoolean("requiresPaymentProof") ?: false
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun fetchTeacherReviews(teacherId: String): List<TeacherReview> {
        return try {
            val snap = db.collection("teachers").document(teacherId)
                .collection("reviews")
                .orderBy("updatedAt", Query.Direction.DESCENDING)
                .limit(20)
                .get()
                .await()
            snap.documents.map { d ->
                TeacherReview(
                    id = d.id,
                    studentName = d.getString("studentName").orEmpty(),
                    rating = (d.getLong("rating") ?: 5L).toInt().coerceIn(1, 5),
                    comment = d.getString("comment").orEmpty(),
                    updatedAtMs = d.getTimestamp("updatedAt").toEpochMs()
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun submitTeacherReview(teacherId: String, rating: Int, comment: String) {
        CloudFunctionsClient.call(
            "submitTeacherReview",
            mapOf("teacherId" to teacherId, "rating" to rating.coerceIn(1, 5), "comment" to comment.trim().take(400))
        )
    }

    suspend fun submitEnrollmentRequest(
        offeringId: String,
        studentName: String,
        studentPhone: String,
        guardianPhone: String,
        gradeLevel: String,
        selectedMode: String,
        paymentMethod: String,
        paymentRef: String,
        studentNote: String
    ): Map<String, Any?> = CloudFunctionsClient.call(
        "submitEnrollmentRequest",
        mapOf(
            "offeringId" to offeringId,
            "studentName" to studentName.trim(),
            "studentPhone" to ParityUtils.normalizeEgyptPhone(studentPhone),
            "guardianPhone" to ParityUtils.normalizeEgyptPhone(guardianPhone).takeIf { it.isNotBlank() },
            "gradeLevel" to gradeLevel.trim(),
            "selectedMode" to selectedMode,
            "paymentMethod" to paymentMethod,
            "paymentRef" to paymentRef.trim().takeIf { it.isNotBlank() },
            "studentNote" to studentNote.trim().takeIf { it.isNotBlank() }
        )
    )

    suspend fun cancelEnrollmentRequest(requestId: String) {
        CloudFunctionsClient.call("cancelEnrollmentRequest", mapOf("requestId" to requestId))
    }

    suspend fun fetchMyEnrollmentRequests(uid: String): List<EnrollmentRequest> {
        return try {
            val snap = db.collection("enrollment_requests")
                .whereEqualTo("studentUid", uid)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(30)
                .get()
                .await()
            snap.documents.map { mapEnrollmentRequest(it) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    // =========================================================
    // 3. ONLINE LESSONS
    // =========================================================

    private fun identityMap(studentId: String, teacherId: String): Map<String, Any?> =
        mapOf("useSession" to true, "studentId" to studentId, "teacherId" to teacherId)

    suspend fun listStudentLessons(studentId: String, teacherId: String): List<StudentLessonItem> {
        val res = CloudFunctionsClient.call("listStudentLessons", identityMap(studentId, teacherId))
        val raw = res["lessons"] as? List<*> ?: return emptyList()
        return raw.mapNotNull { item ->
            val m = item as? Map<*, *> ?: return@mapNotNull null
            StudentLessonItem(
                id = m["id"]?.toString().orEmpty(),
                title = m["title"]?.toString().orEmpty(),
                groupId = m["groupId"]?.toString().orEmpty(),
                type = m["type"]?.toString() ?: "LIVE",
                provider = m["provider"]?.toString() ?: "YOUTUBE",
                startsAtMs = (m["startsAtMs"] as? Number)?.toLong(),
                durationMinutes = (m["durationMinutes"] as? Number)?.toInt() ?: 60,
                notes = m["notes"]?.toString().orEmpty(),
                requiresActiveSubscription = m["requiresActiveSubscription"] == true,
                status = m["status"]?.toString() ?: "AVAILABLE",
                alreadyJoined = m["alreadyJoined"] == true,
                presence = m["presence"]?.toString()
            )
        }
    }

    suspend fun getLessonAccess(studentId: String, teacherId: String, lessonId: String): LessonAccess {
        val res = CloudFunctionsClient.call(
            "getLessonAccess",
            identityMap(studentId, teacherId) + ("lessonId" to lessonId)
        )
        return LessonAccess(
            lessonId = res["lessonId"]?.toString().orEmpty(),
            title = res["title"]?.toString().orEmpty(),
            type = res["type"]?.toString() ?: "LIVE",
            provider = res["provider"]?.toString() ?: "YOUTUBE",
            url = res["url"]?.toString().orEmpty(),
            youtubeVideoId = res["youtubeVideoId"]?.toString(),
            jitsiEmbedUrl = res["jitsiEmbedUrl"]?.toString(),
            watermarkText = res["watermarkText"]?.toString().orEmpty(),
            studentId = res["studentId"]?.toString().orEmpty(),
            ticket = res["ticket"]?.toString().orEmpty(),
            presence = res["presence"]?.toString() ?: "PARTIAL",
            minutes = (res["minutes"] as? Number)?.toInt() ?: 0,
            beatEveryMs = ((res["beatEveryMs"] as? Number)?.toLong() ?: 30_000L).coerceAtLeast(15_000L)
        )
    }

    suspend fun lessonHeartbeat(lessonId: String, studentId: String, ticket: String, type: String): Map<String, Any?> {
        val payload = mutableMapOf<String, Any?>(
            "lessonId" to lessonId,
            "studentId" to studentId,
            "ticket" to ticket
        )
        if (type == "RECORDED") payload["kind"] = "RECORDED"
        return CloudFunctionsClient.call("lessonHeartbeat", payload)
    }

    suspend fun submitLessonCode(lessonId: String, studentId: String, ticket: String, code: String) {
        CloudFunctionsClient.call(
            "submitLessonCode",
            mapOf("lessonId" to lessonId, "studentId" to studentId, "ticket" to ticket, "code" to code.trim())
        )
    }

    // =========================================================
    // 4. ONLINE EXAMS
    // =========================================================

    suspend fun listStudentExams(studentId: String, teacherId: String): List<StudentExamItem> {
        val res = CloudFunctionsClient.call("listStudentExams", identityMap(studentId, teacherId))
        val raw = res["exams"] as? List<*> ?: return emptyList()
        return raw.mapNotNull { item ->
            val m = item as? Map<*, *> ?: return@mapNotNull null
            val resMap = m["result"] as? Map<*, *>
            StudentExamItem(
                examId = m["examId"]?.toString().orEmpty(),
                title = m["title"]?.toString().orEmpty(),
                subject = m["subject"]?.toString().orEmpty(),
                durationMinutes = (m["durationMinutes"] as? Number)?.toInt() ?: 30,
                questionCount = (m["questionCount"] as? Number)?.toInt() ?: 0,
                mode = m["mode"]?.toString() ?: "bank",
                startsAtMs = (m["startsAt"] as? Number)?.toLong(),
                endsAtMs = (m["endsAt"] as? Number)?.toLong(),
                window = m["window"]?.toString() ?: "open",
                antiCheatEnabled = m["antiCheatEnabled"] != false,
                maxViolations = (m["maxViolations"] as? Number)?.toInt() ?: 3,
                status = m["status"]?.toString() ?: "not_started",
                expiresAtMs = (m["expiresAt"] as? Number)?.toLong(),
                result = resMap?.let { mapExamResultView(it) }
            )
        }
    }

    suspend fun startExamAttempt(studentId: String, teacherId: String, examId: String): StartedExam {
        val res = CloudFunctionsClient.call(
            "startExamAttempt",
            identityMap(studentId, teacherId) + ("examId" to examId)
        )
        val rawQs = res["questions"] as? List<*> ?: emptyList<Any>()
        val qs = rawQs.mapNotNull { item ->
            val m = item as? Map<*, *> ?: return@mapNotNull null
            ExamQuestion(
                id = m["id"]?.toString().orEmpty(),
                type = m["type"]?.toString() ?: "mcq",
                points = (m["points"] as? Number)?.toDouble() ?: 1.0,
                prompt = m["prompt"]?.toString().orEmpty(),
                options = (m["options"] as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList(),
                number = (m["number"] as? Number)?.toInt(),
                imageUrl = m["imageUrl"]?.toString()
            )
        }
        val ansMap = (res["answers"] as? Map<*, *>)?.entries?.associate {
            it.key.toString() to (it.value?.toString().orEmpty())
        } ?: emptyMap()
        return StartedExam(
            serverNowMs = (res["serverNow"] as? Number)?.toLong() ?: System.currentTimeMillis(),
            examId = res["examId"]?.toString() ?: examId,
            studentId = res["studentId"]?.toString() ?: studentId,
            title = res["title"]?.toString().orEmpty(),
            mode = res["mode"]?.toString() ?: "bank",
            sheetFiles = (res["sheetFiles"] as? List<*>).orEmpty().mapNotNull(SheetFile::of),
            expiresAtMs = (res["expiresAt"] as? Number)?.toLong() ?: 0L,
            startedAtMs = (res["startedAt"] as? Number)?.toLong() ?: 0L,
            antiCheatEnabled = res["antiCheatEnabled"] != false,
            maxViolations = (res["maxViolations"] as? Number)?.toInt() ?: 3,
            violationsCount = (res["violationsCount"] as? Number)?.toInt() ?: 0,
            answers = ansMap,
            studentName = res["studentName"]?.toString().orEmpty(),
            questions = qs
        )
    }

    suspend fun saveExamAnswers(studentId: String, teacherId: String, examId: String, answers: Map<String, String>) {
        CloudFunctionsClient.call(
            "saveExamAnswers",
            identityMap(studentId, teacherId) + mapOf("examId" to examId, "answers" to answers)
        )
    }

    suspend fun logExamViolation(
        studentId: String,
        teacherId: String,
        examId: String,
        type: String,
        answers: Map<String, String>
    ): Map<String, Any?> = CloudFunctionsClient.call(
        "logExamViolation",
        identityMap(studentId, teacherId) + mapOf("examId" to examId, "type" to type, "answers" to answers)
    )

    suspend fun submitExamAttempt(
        studentId: String,
        teacherId: String,
        examId: String,
        answers: Map<String, String>,
        reason: String? = null
    ): ExamResultView {
        val payload = identityMap(studentId, teacherId).toMutableMap()
        payload["examId"] = examId
        payload["answers"] = answers
        if (reason != null) payload["reason"] = reason
        val res = CloudFunctionsClient.call("submitExamAttempt", payload)
        return mapExamResultView(res)
    }

    // =========================================================
    // 5. PAYMENTS & RECEIPTS
    // =========================================================

    suspend fun fetchTeacherPaymentSettings(teacherId: String): TeacherPaymentSettings? {
        return try {
            val d = db.collection("teacher_payment_settings").document(teacherId).get().await()
            if (!d.exists()) return null
            val wallets = (d.get("wallets") as? List<*>)?.mapNotNull { item ->
                val m = item as? Map<*, *> ?: return@mapNotNull null
                WalletAccount(
                    provider = m["provider"]?.toString() ?: "VODAFONE_CASH",
                    number = m["number"]?.toString().orEmpty(),
                    holder = m["holder"]?.toString().orEmpty()
                )
            } ?: emptyList()
            TeacherPaymentSettings(
                instapay = d.getString("instapay"),
                wallets = wallets,
                reviewWindowHours = (d.getLong("reviewWindowHours") ?: 48L).toInt()
            )
        } catch (_: Exception) {
            null
        }
    }

    suspend fun submitManualPaymentWithReceipt(
        context: Context,
        receiptUri: Uri,
        teacherId: String,
        uid: String,
        studentId: String,
        monthKey: String,
        method: String,
        amount: Double,
        reference: String
    ): Map<String, Any?> {
        val paymentId = StorageHelper.randomHex24()
        val webpBytes = StorageHelper.compressToWebp(context, receiptUri)
        StorageHelper.uploadManualPaymentReceipt(teacherId, uid, paymentId, webpBytes)
        return CloudFunctionsClient.call(
            "submitManualPayment",
            mapOf(
                "studentId" to studentId,
                "monthKey" to monthKey,
                "method" to method,
                "amount" to amount,
                "reference" to reference.trim(),
                "transferredAt" to System.currentTimeMillis(),
                "paymentId" to paymentId
            )
        )
    }

    suspend fun createEasyKashPayment(
        teacherId: String,
        groupId: String,
        paymentMethod: String, // card | fawry | wallet
        studentName: String,
        studentEmail: String,
        studentPhone: String,
        walletPhone: String? = null
    ): EasyKashPaymentResult {
        val res = CloudFunctionsClient.call(
            "createEasyKashPayment",
            mapOf(
                "teacherId" to teacherId,
                "groupId" to groupId,
                "paymentMethod" to paymentMethod,
                "studentName" to studentName.trim(),
                "studentEmail" to studentEmail.trim(),
                "studentPhone" to ParityUtils.normalizeEgyptPhone(studentPhone),
                "walletPhone" to walletPhone?.let { ParityUtils.normalizeEgyptPhone(it) }?.takeIf { it.isNotBlank() }
            )
        )
        val rawRedirect = res["redirectUrl"]?.toString()
        val safeRedirect = rawRedirect?.takeIf { ParityUtils.isSafeEasyKashRedirect(it) }
        return EasyKashPaymentResult(
            paymentId = res["paymentId"]?.toString().orEmpty(),
            redirectUrl = safeRedirect,
            referenceCode = res["referenceCode"]?.toString(),
            maskedPhone = res["maskedPhone"]?.toString().orEmpty(),
            amount = (res["amount"] as? Number)?.toDouble() ?: 0.0,
            fees = (res["fees"] as? Number)?.toDouble() ?: 0.0,
            totalAmount = (res["totalAmount"] as? Number)?.toDouble() ?: 0.0,
            currency = res["currency"]?.toString() ?: "EGP",
            expiresAt = res["expiresAt"]?.toString().orEmpty()
        )
    }

    fun observePaymentStatus(paymentId: String): Flow<Map<String, Any?>> = callbackFlow {
        val reg = db.collection("payments").document(paymentId)
            .addSnapshotListener { snap, err ->
                if (err != null) {
                    close(err)
                    return@addSnapshotListener
                }
                trySend(snap?.data ?: emptyMap())
            }
        awaitClose { reg.remove() }
    }

    suspend fun fetchMyReceipts(uid: String): List<PaymentReceiptDoc> {
        return try {
            val snap = db.collection("receipts")
                .whereEqualTo("studentId", uid)
                .limit(100)
                .get()
                .await()
            // sorted here: asking the server for the order needs an index this collection does not have
            snap.documents.sortedByDescending { it.getTimestamp("paidAt")?.toDate()?.time ?: Long.MAX_VALUE }.map { d ->
                PaymentReceiptDoc(
                    receiptNumber = d.getString("receiptNumber").orEmpty().ifBlank { d.id },
                    paymentId = d.getString("paymentId").orEmpty(),
                    teacherName = d.getString("teacherName").orEmpty(),
                    groupName = d.getString("groupName").orEmpty(),
                    amount = d.getDouble("amount") ?: 0.0,
                    fees = d.getDouble("fees") ?: 0.0,
                    totalAmount = d.getDouble("totalAmount") ?: 0.0,
                    currency = d.getString("currency") ?: "EGP",
                    paymentMethod = d.getString("paymentMethod").orEmpty(),
                    gateway = d.getString("gateway").orEmpty(),
                    paidAtMs = d.getTimestamp("paidAt").toEpochMs(),
                    status = d.getString("status") ?: "paid"
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    // =========================================================
    // 6. SUPPORT & CONTACT
    // =========================================================

    suspend fun submitContactMessage(name: String, phone: String, role: String, message: String): String {
        val res = CloudFunctionsClient.call(
            "submitContactMessage",
            mapOf(
                "name" to name.trim(),
                "phone" to ParityUtils.normalizeEgyptPhone(phone),
                "role" to role,
                "message" to message.trim()
            )
        )
        return res["reference"]?.toString().orEmpty()
    }

    suspend fun createStudentSupportTicket(
        uid: String,
        name: String,
        email: String,
        role: String,
        category: String,
        subject: String,
        description: String
    ) {
        db.collection("support_tickets").add(
            mapOf(
                "reporterUid" to uid,
                "reporterName" to name,
                "reporterEmail" to email,
                "reporterRole" to role,
                "senderRole" to "student",
                "senderId" to uid,
                "studentUid" to uid,
                "senderName" to name,
                "category" to category,
                "subject" to subject.trim().take(120),
                "description" to description.trim().take(2000),
                "status" to "OPEN",
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            )
        ).await()
    }
}

private fun mapExamResultView(m: Map<*, *>): ExamResultView = ExamResultView(
    status = m["status"]?.toString().orEmpty(),
    submitReason = m["submitReason"]?.toString(),
    flagged = m["flagged"] == true,
    pendingManualGrading = m["pendingManualGrading"] == true,
    score = (m["score"] as? Number)?.toDouble() ?: 0.0,
    maxScore = (m["maxScore"] as? Number)?.toDouble() ?: 0.0,
    resultHidden = m["resultHidden"] == true
)

private fun mapStudentDashboard(d: com.google.firebase.firestore.DocumentSnapshot): StudentDashboardDoc {
    val groupsRaw = d.get("groups") as? List<*> ?: emptyList<Any>()
    val groupNames = groupsRaw.mapNotNull { (it as? Map<*, *>)?.get("name")?.toString() }

    val chargesMap = d.get("charges") as? Map<*, *> ?: emptyMap<Any, Any>()
    val charges = chargesMap.entries.mapNotNull { (k, v) ->
        val m = v as? Map<*, *> ?: return@mapNotNull null
        val rev = m["review"] as? Map<*, *>
        StudentChargeItem(
            id = k.toString(),
            monthKey = m["monthKey"]?.toString().orEmpty(),
            monthLabel = m["monthLabel"]?.toString().orEmpty(),
            groupName = m["groupName"]?.toString().orEmpty(),
            originalAmount = (m["originalAmount"] as? Number)?.toDouble() ?: 0.0,
            discount = (m["discount"] as? Number)?.toDouble() ?: 0.0,
            amount = (m["amount"] as? Number)?.toDouble() ?: 0.0,
            status = m["status"]?.toString() ?: "UNPAID",
            method = m["method"]?.toString().orEmpty(),
            paidDate = m["paidDate"]?.toString().orEmpty(),
            receiptNumber = m["receiptNumber"]?.toString().orEmpty(),
            reviewStatus = rev?.get("status")?.toString(),
            reviewReason = rev?.get("reason")?.toString()
        )
    }.sortedByDescending { it.monthKey }

    val attMap = d.get("attendance") as? Map<*, *> ?: emptyMap<Any, Any>()
    val att = attMap.entries.mapNotNull { (k, v) ->
        val m = v as? Map<*, *> ?: return@mapNotNull null
        StudentAttendanceItem(
            id = k.toString(),
            dateKey = m["dateKey"]?.toString().orEmpty(),
            groupName = m["groupName"]?.toString().orEmpty(),
            status = m["status"]?.toString() ?: "PRESENT",
            checkIn = m["checkIn"]?.toString().orEmpty(),
            checkOut = m["checkOut"]?.toString().orEmpty()
        )
    }.sortedByDescending { it.dateKey }

    val examsMap = d.get("exams") as? Map<*, *> ?: emptyMap<Any, Any>()
    val exams = examsMap.entries.mapNotNull { (k, v) ->
        val m = v as? Map<*, *> ?: return@mapNotNull null
        StudentExamGradeItem(
            id = k.toString(),
            title = m["title"]?.toString().orEmpty(),
            score = (m["score"] as? Number)?.toDouble() ?: 0.0,
            max = (m["max"] as? Number)?.toDouble() ?: 100.0,
            date = m["date"]?.toString().orEmpty(),
            groupName = m["groupName"]?.toString().orEmpty(),
            notes = m["notes"]?.toString().orEmpty()
        )
    }

    val submittedMap = (d.get("submitted") as? Map<*, *>)?.entries?.associate {
        it.key.toString() to (it.value?.toString().orEmpty())
    } ?: emptyMap()

    return StudentDashboardDoc(
        docId = d.id,
        studentId = d.getString("studentId").orEmpty().ifBlank { d.id },
        teacherId = d.getString("teacherId").orEmpty(),
        studentUid = d.getString("studentUid").orEmpty(),
        studentName = d.getString("studentName").orEmpty(),
        studentCode = d.getString("studentCode").orEmpty(),
        cardId = d.getString("cardId").orEmpty(),
        active = d.getBoolean("active") ?: true,
        teacherName = d.getString("teacherName").orEmpty(),
        subject = d.getString("subject").orEmpty(),
        gradeLevel = d.getString("gradeLevel").orEmpty(),
        groupNames = groupNames,
        monthlyFee = d.getDouble("monthlyFee") ?: 0.0,
        currency = d.getString("currency") ?: "EGP",
        charges = charges,
        attendance = att,
        exams = exams,
        submitted = submittedMap
    )
}

private fun mapPortalCard(m: Map<String, Any?>): PortalCardDoc {
    val groups = (m["groupNames"] as? List<*>)?.mapNotNull { it?.toString() }
        ?: listOfNotNull(m["groupName"]?.toString())
    val attRaw = m["attendance"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val att = attRaw.entries.mapNotNull { (k, v) ->
        val row = v as? Map<*, *> ?: return@mapNotNull null
        StudentAttendanceItem(
            id = k.toString(),
            // the key is the day, or the day and the group
            dateKey = row["dateKey"]?.toString() ?: k.toString().take(10),
            groupName = (row["group"] ?: row["groupName"])?.toString().orEmpty(),
            status = row["status"]?.toString() ?: "PRESENT"
        )
    }.sortedByDescending { it.dateKey }

    val subsRaw = m["subs"] as? Map<*, *> ?: emptyMap<Any, Any>()
    val subs = subsRaw.entries.mapNotNull { (k, v) ->
        val row = v as? Map<*, *> ?: return@mapNotNull null
        StudentChargeItem(
            id = k.toString(),
            monthKey = k.toString(),
            monthLabel = row["monthLabel"]?.toString().orEmpty(),
            amount = (row["amount"] as? Number)?.toDouble() ?: (row["paid"] as? Number)?.toDouble() ?: 0.0,
            status = row["status"]?.toString() ?: "UNPAID"
        )
    }

    val msgsRaw = m["messages"] as? List<*> ?: emptyList<Any>()
    val msgs = msgsRaw.mapNotNull { item ->
        val row = item as? Map<*, *> ?: return@mapNotNull null
        TeacherMessageItem(
            id = row["id"]?.toString().orEmpty(),
            title = row["title"]?.toString().orEmpty(),
            body = row["body"]?.toString().orEmpty(),
            groupName = row["groupName"]?.toString().orEmpty(),
            atMs = (row["at"] as? Number)?.toLong() ?: 0L
        )
    }

    return PortalCardDoc(
        teacherId = m["teacherId"]?.toString().orEmpty(),
        studentId = m["studentId"]?.toString().orEmpty(),
        studentCode = m["studentCode"]?.toString().orEmpty(),
        studentName = m["studentName"]?.toString().orEmpty(),
        teacherName = m["teacherName"]?.toString().orEmpty(),
        subject = m["subject"]?.toString().orEmpty(),
        groupNames = groups,
        gradeLevel = m["gradeLevel"]?.toString().orEmpty(),
        cardId = m["cardId"]?.toString().orEmpty(),
        monthlyFee = (m["monthlyFee"] as? Number)?.toDouble() ?: 0.0,
        currency = m["currency"]?.toString() ?: "EGP",
        active = m["active"] != false,
        role = m["role"]?.toString() ?: "STUDENT",
        readOnly = m["readOnly"] == true,
        attendance = att,
        subs = subs,
        messages = msgs
    )
}
