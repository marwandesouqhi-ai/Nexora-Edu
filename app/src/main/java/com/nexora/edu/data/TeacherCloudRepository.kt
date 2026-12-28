package com.nexora.edu.data

import android.content.Context
import android.util.Log
import com.google.firebase.Timestamp
import com.google.firebase.firestore.AggregateSource
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.android.gms.tasks.Task
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.Date

/**
 * Full Teacher Cloud Functions + server-maintained Firestore repository
 * mirroring web-teacher/src/lib/{firestoreApi,examApi,addonsApi,marketplaceApi,directPayApi,billingApi}.ts.
 */
class TeacherCloudRepository(context: Context) {
    private val db: FirebaseFirestore = FirestoreProvider.getInstance(context)

    companion object {
        private const val TAG = "TeacherCloudRepo"
        private const val SAVE_WAIT_MS = 20_000L
    }

    // =========================================================
    // 1. OPERATIONS (Daily Collection, Sessions, Activity, Notifications)
    // =========================================================

    suspend fun fetchDailyCollection(teacherId: String, dateKey: String): List<TuitionPayment> {
        return try {
            val snap = db.collection("tuition_payments")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("paidDate", dateKey)
                .whereEqualTo("status", "ACTIVE")
                .limit(500)
                .get()
                .await()
            snap.documents.map { d ->
                TuitionPayment(
                    id = d.id,
                    studentId = d.getString("studentId").orEmpty(),
                    studentName = d.getString("studentName").orEmpty(),
                    groupName = d.getString("groupName").orEmpty(),
                    monthKey = d.getString("monthKey").orEmpty(),
                    amount = d.getDouble("amount") ?: 0.0,
                    method = d.getString("method") ?: "CASH",
                    paidDate = d.getString("paidDate").orEmpty(),
                    receiptNumber = d.getString("receiptNumber").orEmpty(),
                    status = d.getString("status") ?: "ACTIVE",
                    cancelReason = d.getString("cancelReason").orEmpty()
                )
            }.sortedByDescending { it.receiptNumber }
        } catch (e: Exception) {
            Log.w(TAG, "fetchDailyCollection: ${e.message}")
            emptyList()
        }
    }

    suspend fun fetchSessionChanges(teacherId: String): List<SessionChange> {
        val fromDate = ParityUtils.cairoAddDays(ParityUtils.cairoTodayDateKey(), -7)
        return try {
            val snap = db.collection("session_changes")
                .whereEqualTo("teacherId", teacherId)
                .whereGreaterThanOrEqualTo("dateKey", fromDate)
                .orderBy("dateKey", Query.Direction.ASCENDING)
                .limit(100)
                .get()
                .await()
            snap.documents.map { d ->
                SessionChange(
                    id = d.id,
                    kind = d.getString("kind") ?: "CANCELLED",
                    scheduleId = d.getString("scheduleId"),
                    dateKey = d.getString("dateKey").orEmpty(),
                    groupName = d.getString("groupName").orEmpty(),
                    startTime = d.getString("startTime").orEmpty(),
                    endTime = d.getString("endTime"),
                    location = d.getString("location").orEmpty(),
                    note = d.getString("note").orEmpty()
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchSessionChanges: ${e.message}")
            emptyList()
        }
    }

    suspend fun cancelSession(teacherId: String, scheduleId: String, dateKey: String, note: String): String {
        val res = CloudFunctionsClient.call(
            "cancelSession",
            mapOf("teacherId" to teacherId, "scheduleId" to scheduleId, "dateKey" to dateKey, "note" to note)
        )
        return res["id"]?.toString().orEmpty()
    }

    suspend fun addExtraSession(
        teacherId: String,
        groupName: String,
        dateKey: String,
        startTime: String,
        endTime: String?,
        location: String,
        note: String
    ): String {
        val res = CloudFunctionsClient.call(
            "addExtraSession",
            mapOf(
                "teacherId" to teacherId,
                "groupName" to groupName,
                "dateKey" to dateKey,
                "startTime" to startTime,
                "endTime" to endTime,
                "location" to location,
                "note" to note
            )
        )
        return res["id"]?.toString().orEmpty()
    }

    suspend fun undoSessionChange(id: String) {
        CloudFunctionsClient.call("undoSessionChange", mapOf("id" to id))
    }

    suspend fun fetchActivityLog(teacherId: String, limitCount: Long = 40): List<ActivityLogItem> {
        return try {
            val snap = db.collection("activity_log")
                .whereEqualTo("teacherId", teacherId)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(limitCount)
                .get()
                .await()
            snap.documents.map { d ->
                ActivityLogItem(
                    id = d.id,
                    type = d.getString("type").orEmpty(),
                    studentId = d.getString("studentId").orEmpty(),
                    studentName = d.getString("studentName").orEmpty(),
                    details = d.getString("details").orEmpty(),
                    actorRole = d.getString("actorRole").orEmpty(),
                    createdAtMs = d.getTimestamp("createdAt").toEpochMs()
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchActivityLog: ${e.message}")
            emptyList()
        }
    }

    suspend fun fetchNotifications(
        ownerUid: String,
        isAssistant: Boolean,
        canReviewPayments: Boolean
    ): List<TeacherNotification> {
        val out = mutableListOf<TeacherNotification>()
        runCatching {
            val audience = listOf("all", if (isAssistant) "assistants" else "teachers", "teacher:$ownerUid")
            val snap = db.collection("broadcast_messages")
                .whereArrayContainsAny("audienceKeys", audience)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(20)
                .get()
                .await()
            snap.documents.forEach { d ->
                out.add(
                    TeacherNotification(
                        id = "b_${d.id}",
                        title = d.getString("title").orEmpty(),
                        body = d.getString("body").orEmpty(),
                        source = "BROADCAST",
                        createdAtMs = d.getTimestamp("createdAt").toEpochMs()
                    )
                )
            }
        }
        if (canReviewPayments) {
            runCatching {
                var q: Query = db.collection("staff_notifications")
                    .whereEqualTo("teacherId", ownerUid)
                if (isAssistant) {
                    q = q.whereEqualTo("audience", "REVIEWERS")
                }
                val snap = q.orderBy("createdAt", Query.Direction.DESCENDING)
                    .limit(15)
                    .get()
                    .await()
                snap.documents.forEach { d ->
                    out.add(
                        TeacherNotification(
                            id = "s_${d.id}",
                            title = d.getString("title").orEmpty(),
                            body = d.getString("body").orEmpty(),
                            source = "STAFF",
                            createdAtMs = d.getTimestamp("createdAt").toEpochMs()
                        )
                    )
                }
            }
        }
        return out.sortedByDescending { it.createdAtMs }
    }

    // =========================================================
    // 2. GROUPS, STUDENTS & INVITES (Cloud Functions)
    // =========================================================

    suspend fun createGroup(teacherId: String, name: String): Map<String, Any?> =
        CloudFunctionsClient.call("createGroup", mapOf("teacherId" to teacherId, "name" to name.trim()))

    suspend fun addStudentToGroup(studentId: String, groupName: String): Map<String, Any?> =
        CloudFunctionsClient.call("addStudentToGroup", mapOf("studentId" to studentId, "groupName" to groupName.trim()))

    suspend fun removeStudentFromGroup(studentId: String, groupId: String): Map<String, Any?> =
        CloudFunctionsClient.call("removeStudentFromGroup", mapOf("studentId" to studentId, "groupId" to groupId))

    suspend fun transferStudentGroup(studentId: String, fromGroupId: String, toGroupName: String): Map<String, Any?> =
        CloudFunctionsClient.call(
            "transferStudentGroup",
            mapOf("studentId" to studentId, "fromGroupId" to fromGroupId, "toGroupName" to toGroupName.trim())
        )

    suspend fun setStudentStatus(studentId: String, active: Boolean) {
        CloudFunctionsClient.call("setStudentStatus", mapOf("studentId" to studentId, "active" to active))
    }

    suspend fun removeStudent(studentId: String) {
        CloudFunctionsClient.call("removeStudent", mapOf("studentId" to studentId))
    }

    suspend fun createStudentInviteLink(studentId: String): String {
        val res = CloudFunctionsClient.call("createStudentInviteLink", mapOf("studentId" to studentId))
        val token = res["token"]?.toString().orEmpty()
        return if (token.isNotBlank()) "https://nexoraedu.app/invite?token=$token" else ""
    }

    suspend fun createGuardianInviteLink(studentId: String): String {
        val res = CloudFunctionsClient.call("createGuardianInviteLink", mapOf("studentId" to studentId))
        val token = res["token"]?.toString().orEmpty()
        return if (token.isNotBlank()) "https://nexoraedu.app/invite?token=$token" else ""
    }

    suspend fun createParentMagicLink(studentId: String): String {
        val res = CloudFunctionsClient.call("createParentMagicLink", mapOf("studentId" to studentId))
        val token = res["token"]?.toString().orEmpty()
        return if (token.isNotBlank()) "https://nexoraedu.app/portal?parent=$token" else ""
    }

    suspend fun revokeParentMagicLink(studentId: String) {
        CloudFunctionsClient.call("revokeParentMagicLink", mapOf("studentId" to studentId))
    }

    suspend fun unlinkStudentAccount(studentId: String, kind: String) {
        CloudFunctionsClient.call("unlinkStudentAccount", mapOf("studentId" to studentId, "kind" to kind))
    }

    // =========================================================
    // 3. ONLINE LESSONS
    // =========================================================

    suspend fun fetchOnlineLessons(teacherId: String): List<OnlineLesson> {
        return try {
            val snap = db.collection("online_lessons")
                .whereEqualTo("teacherId", teacherId)
                .limit(200)
                .get()
                .await()
            // sorted here: asking the server for the order needs an index this collection does not have
            snap.documents.sortedByDescending { it.getTimestamp("createdAt")?.toDate()?.time ?: Long.MAX_VALUE }.map { d ->
                OnlineLesson(
                    id = d.id,
                    teacherId = d.getString("teacherId").orEmpty(),
                    title = d.getString("title").orEmpty(),
                    groupId = d.getString("groupId") ?: "ALL",
                    type = d.getString("type") ?: "LIVE",
                    provider = d.getString("provider") ?: "YOUTUBE",
                    url = d.getString("url").orEmpty(),
                    startsAtMs = d.getTimestamp("startsAt")?.toDate()?.time,
                    durationMinutes = (d.getLong("durationMinutes") ?: 60L).toInt(),
                    notes = d.getString("notes").orEmpty(),
                    requiresActiveSubscription = d.getBoolean("requiresActiveSubscription") ?: false,
                    isPublished = d.getBoolean("isPublished") ?: true,
                    attendanceCount = (d.getLong("attendanceCount") ?: 0L).toInt()
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchOnlineLessons: ${e.message}")
            emptyList()
        }
    }

    suspend fun saveOnlineLesson(lesson: OnlineLesson) {
        require(lesson.url.trim().startsWith("https://")) { "رابط الحصة يجب أن يبدأ بـ https://" }
        val payload = hashMapOf<String, Any?>(
            "teacherId" to lesson.teacherId,
            "title" to lesson.title.trim().take(140),
            "groupId" to lesson.groupId.ifBlank { "ALL" },
            "type" to lesson.type,
            "provider" to lesson.provider,
            "url" to lesson.url.trim().take(500),
            "startsAt" to lesson.startsAtMs?.let { Timestamp(Date(it)) },
            "durationMinutes" to lesson.durationMinutes.coerceIn(5, 360),
            "notes" to lesson.notes.trim().take(1000),
            "requiresActiveSubscription" to lesson.requiresActiveSubscription,
            "isPublished" to lesson.isPublished,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (lesson.id.isBlank()) {
            payload["attendanceCount"] = 0
            payload["createdAt"] = FieldValue.serverTimestamp()
            db.collection("online_lessons").add(payload).await()
        } else {
            db.collection("online_lessons").document(lesson.id).update(payload).await()
        }
    }

    suspend fun deleteOnlineLesson(lessonId: String) {
        db.collection("online_lessons").document(lessonId).delete().await()
    }

    suspend fun fetchLessonAttendanceLogs(teacherId: String, lessonId: String): List<LessonAttendanceLog> {
        return try {
            val snap = db.collection("lesson_attendance_logs")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("lessonId", lessonId)
                .limit(200)
                .get()
                .await()
            snap.documents.map { d ->
                LessonAttendanceLog(
                    id = d.id,
                    studentId = d.getString("studentId").orEmpty(),
                    studentName = d.getString("studentName").orEmpty(),
                    groupId = d.getString("groupId").orEmpty(),
                    presence = d.getString("presence") ?: "PARTIAL",
                    minutes = (d.getLong("minutes") ?: 0L).toInt(),
                    codeOk = d.getBoolean("codeOk") ?: false,
                    overriddenBy = d.getString("overriddenBy")
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchLessonAttendanceLogs: ${e.message}")
            emptyList()
        }
    }

    suspend fun notifyLessonLive(lessonId: String): Map<String, Any?> =
        CloudFunctionsClient.call("notifyLessonLive", mapOf("lessonId" to lessonId))

    suspend fun generateLessonCode(lessonId: String): Pair<String, Long> {
        val res = CloudFunctionsClient.call("generateLessonCode", mapOf("lessonId" to lessonId))
        return (res["code"]?.toString().orEmpty()) to ((res["expiresMs"] as? Number)?.toLong() ?: 0L)
    }

    suspend fun overrideLessonAttendance(lessonId: String, studentId: String, status: String) {
        CloudFunctionsClient.call(
            "overrideLessonAttendance",
            mapOf("lessonId" to lessonId, "studentId" to studentId, "status" to status)
        )
    }

    // =========================================================
    // 4. QUESTION BANK & ONLINE EXAMS
    // =========================================================

    suspend fun fetchQuestionBank(teacherId: String): List<QuestionBankItem> {
            val snap = db.collection("question_bank")
                .whereEqualTo("teacherId", teacherId)
                .limit(1000)
                .get()
                .await()
            return snap.documents.sortedByDescending { it.getTimestamp("createdAt")?.toDate()?.time ?: Long.MAX_VALUE }.map { d ->
                QuestionBankItem(
                    id = d.id,
                    teacherId = d.getString("teacherId").orEmpty(),
                    subject = d.getString("subject").orEmpty(),
                    topic = d.getString("topic").orEmpty(),
                    group = d.getString("group"),
                    type = d.getString("type") ?: "mcq",
                    difficulty = d.getString("difficulty") ?: "medium",
                    prompt = d.getString("prompt").orEmpty(),
                    options = (d.get("options") as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList(),
                    correctAnswer = d.getString("correctAnswer").orEmpty(),
                    explanation = d.getString("explanation").orEmpty(),
                    points = d.getDouble("points") ?: 1.0,
                    imageUrl = d.getString("imageUrl")
                )
            }
    }

    suspend fun saveQuestion(item: QuestionBankItem) {
        val data = hashMapOf<String, Any?>(
            "teacherId" to item.teacherId,
            "subject" to item.subject.trim(),
            "topic" to item.topic.trim(),
            "group" to item.group?.takeIf { it.isNotBlank() },
            "type" to item.type,
            "difficulty" to item.difficulty,
            "prompt" to item.prompt.trim(),
            "options" to if (item.type == "mcq") item.options else if (item.type == "tf") listOf("صح", "خطأ") else null,
            "correctAnswer" to item.correctAnswer.trim(),
            "acceptedAnswers" to item.acceptedAnswers.takeIf { item.type == "short_answer" && it.isNotEmpty() },
            "explanation" to item.explanation.trim().takeIf { it.isNotBlank() },
            "points" to item.points.coerceAtLeast(0.5),
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (item.id.isBlank()) {
            data["createdAt"] = FieldValue.serverTimestamp()
            db.collection("question_bank").add(data).await()
        } else {
            db.collection("question_bank").document(item.id).update(data).await()
        }
    }

    suspend fun deleteQuestion(id: String) {
        db.collection("question_bank").document(id).delete().await()
    }

    suspend fun fetchGeneratedExams(teacherId: String): List<GeneratedExam> {
            val snap = db.collection("generated_exams")
                .whereEqualTo("teacherId", teacherId)
                .limit(200)
                .get()
                .await()
            return snap.documents.sortedByDescending { it.getTimestamp("createdAt")?.toDate()?.time ?: Long.MAX_VALUE }.map { d ->
                GeneratedExam(
                    id = d.id,
                    teacherId = d.getString("teacherId").orEmpty(),
                    title = d.getString("title").orEmpty(),
                    subject = d.getString("subject").orEmpty(),
                    group = d.getString("group"),
                    questionIds = (d.get("questionIds") as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList(),
                    totalPoints = d.getDouble("totalPoints") ?: 0.0,
                    durationMinutes = d.getLong("durationMinutes")?.toInt(),
                    mode = d.getString("mode") ?: "bank",
                    published = d.getBoolean("published") ?: false,
                    startsAtMs = d.getTimestamp("startsAt")?.toDate()?.time,
                    endsAtMs = d.getTimestamp("endsAt")?.toDate()?.time,
                    maxViolations = (d.getLong("maxViolations") ?: 3L).toInt(),
                    antiCheatEnabled = d.getBoolean("antiCheatEnabled") ?: true,
                    showResultsMode = d.getString("showResultsMode") ?: "immediate",
                    showCorrectAnswers = d.getBoolean("showCorrectAnswers") ?: false,
                    sheetFiles = (d.get("sheetFiles") as? List<*>).orEmpty().mapNotNull(SheetFile::of),
                    sheetItemCount = (d.get("sheetItems") as? List<*>)?.size ?: 0
                )
            }
    }

    /**
     * Waits for the server's answer, but not forever: without internet Firestore gives none, keeps the write on the
     * phone and sends it later. False then; a refusal still throws.
     */
    private suspend fun arrived(write: Task<*>): Boolean = withTimeoutOrNull(SAVE_WAIT_MS) { write.await(); true } ?: false

    /** False when the exam waits on the phone for the internet. */
    suspend fun createGeneratedExam(exam: GeneratedExam): Boolean {
        val data = hashMapOf<String, Any?>(
            "teacherId" to exam.teacherId,
            "title" to exam.title.trim(),
            "subject" to exam.subject.trim(),
            "group" to exam.group?.takeIf { it.isNotBlank() },
            "questionIds" to exam.questionIds.take(200),
            "totalPoints" to exam.totalPoints,
            "durationMinutes" to exam.durationMinutes,
            "mode" to "bank",
            "published" to exam.published,
            "maxViolations" to exam.maxViolations.coerceIn(1, 20),
            "antiCheatEnabled" to exam.antiCheatEnabled,
            "shuffleQuestions" to false,
            "shuffleOptions" to false,
            "showResultsMode" to exam.showResultsMode,
            "showCorrectAnswers" to exam.showCorrectAnswers,
            "createdAt" to FieldValue.serverTimestamp()
        )
        return arrived(db.collection("generated_exams").add(data))
    }

    suspend fun updateGeneratedExamPublish(
        examId: String,
        published: Boolean,
        showResultsMode: String,
        showCorrectAnswers: Boolean,
        antiCheatEnabled: Boolean,
        maxViolations: Int
    ) {
        db.collection("generated_exams").document(examId).update(
            mapOf(
                "published" to published,
                "showResultsMode" to showResultsMode,
                "showCorrectAnswers" to showCorrectAnswers,
                "antiCheatEnabled" to antiCheatEnabled,
                "maxViolations" to maxViolations.coerceIn(1, 20)
            )
        ).await()
    }

    /** A paper exam owns its files: they go with it. */
    suspend fun deleteGeneratedExam(exam: GeneratedExam) {
        // the files stay until the server has let the exam go
        if (arrived(db.collection("generated_exams").document(exam.id).delete())) exam.sheetFiles.forEach { MaterialFiles.discard(it.url) }
    }

    /** Uploads the paper, then writes the exam. The files are removed again when it is refused. False: it waits for the internet. */
    suspend fun createSheetExam(
        teacherId: String,
        info: ExamInfo,
        subject: String,
        pages: List<SheetPage>,
        rows: List<SheetExam.Row>,
        optionCount: Int
    ): Boolean {
        val doc = db.collection("generated_exams").document()
        val uploaded = mutableListOf<SheetFile>()
        try {
            pages.forEachIndexed { i, page ->
                val fileName = MaterialFileRules.safeBaseName(page.name).take(64) + "." + page.extension
                val path = SheetExam.filePath(teacherId, doc.id, i, StorageHelper.randomHex24().take(6), page.extension)
                uploaded += SheetFile(MaterialFiles.store(path, page.bytes, page.mime, fileName, teacherId), path, fileName, page.mime)
            }
        } catch (e: Exception) {
            withContext(NonCancellable) { uploaded.forEach { MaterialFiles.discard(it.url) } }
            throw e
        }
        // once written, the phone may still send it after this screen is gone: only a refusal removes the files
        val write = doc.set(
            SheetExam.toDoc(teacherId, info, subject, uploaded, rows, optionCount) + ("createdAt" to FieldValue.serverTimestamp())
        )
        return try {
            arrived(write)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            withContext(NonCancellable) { uploaded.forEach { MaterialFiles.discard(it.url) } }
            throw e
        }
    }

    /**
     * Saves imported questions and, when [exam] is given, the exam made of them.
     * The exam goes last, so a failure never leaves an exam pointing at missing questions.
     * Without internet everything waits on the phone and is sent in the same order; the answer is then false.
     */
    suspend fun importQuestions(teacherId: String, questions: List<ImportedQuestion>, common: ImportInfo, exam: ExamInfo?): Boolean {
        var online = true
        val refs = questions.map { db.collection("question_bank").document() }
        questions.zip(refs).chunked(400).forEach { chunk ->
            val batch = db.batch()
            chunk.forEach { (q, ref) ->
                batch.set(
                    ref,
                    q.toDoc(teacherId, common) + mapOf(
                        "createdAt" to FieldValue.serverTimestamp(),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }
            val write = batch.commit()
            if (online) online = arrived(write)
        }
        if (exam != null) {
            val examArrived = createGeneratedExam(
                GeneratedExam(
                    teacherId = teacherId,
                    title = exam.title,
                    subject = common.subject,
                    group = common.group,
                    questionIds = refs.map { it.id },
                    totalPoints = questions.sumOf { it.points },
                    durationMinutes = exam.durationMinutes
                )
            )
            online = online && examArrived
        }
        return online
    }

    suspend fun fetchExamAttempts(teacherId: String, examId: String): List<ExamAttempt> {
        return try {
            val snap = db.collection("exam_attempts")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("examId", examId)
                .limit(200)
                .get()
                .await()
            snap.documents.map { d ->
                ExamAttempt(
                    id = d.id,
                    examId = d.getString("examId").orEmpty(),
                    studentId = d.getString("studentId").orEmpty(),
                    studentName = d.getString("studentName").orEmpty(),
                    groupName = d.getString("groupName").orEmpty(),
                    status = d.getString("status") ?: "in_progress",
                    submitReason = d.getString("submitReason"),
                    flagged = d.getBoolean("flagged") ?: false,
                    violationsCount = (d.getLong("violationsCount") ?: 0L).toInt(),
                    score = d.getDouble("score") ?: 0.0,
                    maxScore = d.getDouble("maxScore") ?: 0.0,
                    essayMax = d.getDouble("essayMax") ?: 0.0,
                    pendingManualGrading = d.getBoolean("pendingManualGrading") ?: false,
                    essayScore = d.getDouble("essayScore") ?: 0.0,
                    essays = EssayGrading.essaysOf(d.get("questions"), d.get("answers"))
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchExamAttempts: ${e.message}")
            emptyList()
        }
    }

    suspend fun approveExamAttempt(attemptId: String, essayScore: Double): Map<String, Any?> =
        CloudFunctionsClient.call("approveExamAttempt", mapOf("attemptId" to attemptId, "essayScore" to essayScore))

    suspend fun publishExamResults(examId: String): Int {
        val res = CloudFunctionsClient.call("publishExamResults", mapOf("examId" to examId))
        return (res["published"] as? Number)?.toInt() ?: 0
    }

    // =========================================================
    // 5. PAYMENTS, WALLET, PLATFORM BILLING & REFERRALS
    // =========================================================

    suspend fun setMonthlyFee(studentId: String, monthlyFee: Double): Map<String, Any?> =
        CloudFunctionsClient.call("setMonthlyFee", mapOf("studentId" to studentId, "monthlyFee" to monthlyFee))

    suspend fun payCharge(
        studentId: String,
        monthKey: String,
        amount: Double,
        method: String,
        paidDate: String,
        discount: Double = 0.0,
        discountReason: String = "",
        notes: String = ""
    ): Map<String, Any?> = CloudFunctionsClient.call(
        "payCharge",
        mapOf(
            "studentId" to studentId,
            "monthKey" to monthKey,
            "amount" to amount,
            "method" to method,
            "paidDate" to paidDate,
            "discount" to discount,
            "discountReason" to discountReason,
            "notes" to notes
        )
    )

    suspend fun setChargeDiscount(
        studentId: String,
        monthKey: String,
        discount: Double,
        reason: String
    ): Map<String, Any?> = CloudFunctionsClient.call(
        "setChargeDiscount",
        mapOf("studentId" to studentId, "monthKey" to monthKey, "discount" to discount, "reason" to reason)
    )

    suspend fun cancelPayment(paymentId: String, reason: String) {
        CloudFunctionsClient.call("cancelPayment", mapOf("paymentId" to paymentId, "reason" to reason))
    }

    suspend fun fetchPaymentSettings(teacherId: String): TeacherPaymentSettings? {
        return try {
            val snap = db.collection("teacher_payment_settings").document(teacherId).get().await()
            if (!snap.exists()) return null
            val walletsRaw = snap.get("wallets") as? List<*> ?: emptyList<Any>()
            val wallets = walletsRaw.mapNotNull { item ->
                val m = item as? Map<*, *> ?: return@mapNotNull null
                WalletAccount(
                    provider = m["provider"]?.toString() ?: "VODAFONE_CASH",
                    number = m["number"]?.toString().orEmpty(),
                    holder = m["holder"]?.toString().orEmpty()
                )
            }
            TeacherPaymentSettings(
                instapay = snap.getString("instapay"),
                wallets = wallets,
                monthlyPrice = snap.getDouble("monthlyPrice") ?: 0.0,
                reviewWindowHours = (snap.getLong("reviewWindowHours") ?: 48L).toInt()
            )
        } catch (e: Exception) {
            Log.w(TAG, "fetchPaymentSettings: ${e.message}")
            null
        }
    }

    suspend fun savePaymentSettings(settings: TeacherPaymentSettings) {
        val wallets = settings.wallets.take(3).map {
            mapOf("provider" to it.provider, "number" to it.number.trim(), "holder" to it.holder.trim())
        }
        CloudFunctionsClient.call(
            "savePaymentSettings",
            mapOf(
                "instapay" to settings.instapay?.trim()?.takeIf { it.isNotBlank() },
                "wallets" to wallets,
                "monthlyPrice" to settings.monthlyPrice,
                "reviewWindowHours" to settings.reviewWindowHours.coerceIn(12, 72)
            )
        )
    }

    suspend fun fetchManualPayments(teacherId: String, filter: String = "TODO"): List<ManualPayment> {
        return try {
            var q: Query = db.collection("manual_payments").whereEqualTo("teacherId", teacherId)
            when (filter) {
                "TODO" -> q = q.whereEqualTo("needsReview", true)
                "ALL" -> {}
                else -> q = q.whereEqualTo("status", filter)
            }
            val snap = q.orderBy("createdAt", Query.Direction.DESCENDING).limit(25).get().await()
            snap.documents.map { d ->
                ManualPayment(
                    id = d.id,
                    studentId = d.getString("studentId").orEmpty(),
                    studentName = d.getString("studentName").orEmpty(),
                    groupName = d.getString("groupName").orEmpty(),
                    monthKey = d.getString("monthKey").orEmpty(),
                    method = d.getString("method").orEmpty(),
                    amount = d.getDouble("amount") ?: 0.0,
                    reference = d.getString("reference").orEmpty(),
                    status = d.getString("status") ?: "pending_review",
                    needsReview = d.getBoolean("needsReview") ?: false,
                    imageReused = d.getBoolean("imageReused") ?: false,
                    receiptPath = d.getString("receiptPath"),
                    rejectReason = d.getString("rejectReason").orEmpty(),
                    createdAtMs = d.getTimestamp("createdAt").toEpochMs()
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchManualPayments: ${e.message}")
            emptyList()
        }
    }

    suspend fun countPendingManualPayments(teacherId: String): Long {
        return try {
            db.collection("manual_payments")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("needsReview", true)
                .count()
                .get(AggregateSource.SERVER)
                .await()
                .count
        } catch (_: Exception) {
            0L
        }
    }

    suspend fun reviewManualPayment(
        paymentId: String,
        action: String, // CONFIRM | REJECT | ACKNOWLEDGE
        reasonCode: String? = null,
        note: String? = null
    ) {
        CloudFunctionsClient.call(
            "reviewManualPayment",
            mapOf("paymentId" to paymentId, "action" to action, "reasonCode" to reasonCode, "note" to note)
        )
    }

    suspend fun fetchPaidEnrollments(teacherId: String): List<PaymentReceiptDoc> {
        return try {
            val snap = db.collection("enrollments")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("status", "paid")
                .orderBy("paidAt", Query.Direction.DESCENDING)
                .limit(50)
                .get()
                .await()
            snap.documents.map { d ->
                PaymentReceiptDoc(
                    receiptNumber = d.getString("referenceId").orEmpty(),
                    paymentId = d.id,
                    teacherName = d.getString("studentName").orEmpty(),
                    groupName = d.getString("groupName").orEmpty(),
                    amount = d.getDouble("subscriptionAmount") ?: 0.0,
                    fees = d.getDouble("gatewayFee") ?: 0.0,
                    totalAmount = d.getDouble("totalPaid") ?: 0.0,
                    paymentMethod = d.getString("gatewayName").orEmpty(),
                    gateway = d.getString("gatewayName").orEmpty(),
                    paidAtMs = d.getTimestamp("paidAt").toEpochMs(),
                    status = "paid"
                )
            }
        } catch (e: Exception) {
            Log.w(TAG, "fetchPaidEnrollments: ${e.message}")
            emptyList()
        }
    }

    suspend fun fetchTeacherWallet(teacherId: String): TeacherWallet {
        return try {
            val snap = db.collection("teacher_wallets").document(teacherId).get().await()
            TeacherWallet(
                grossRevenue = snap.getDouble("grossRevenue") ?: 0.0,
                totalPlatformFee = snap.getDouble("totalPlatformFee") ?: 0.0,
                walletBalance = snap.getDouble("walletBalance") ?: 0.0,
                totalPaidOut = snap.getDouble("totalPaidOut") ?: 0.0,
                paidStudentsCount = (snap.getLong("paidStudentsCount") ?: 0L).toInt()
            )
        } catch (_: Exception) {
            TeacherWallet()
        }
    }

    suspend fun fetchWalletTransactions(teacherId: String): List<WalletTransaction> {
        return try {
            val snap = db.collection("transactions")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("status", "paid")
                .limit(200)
                .get()
                .await()
            snap.documents.sortedByDescending { it.getTimestamp("paidAt")?.toDate()?.time ?: Long.MAX_VALUE }.take(25).map { d ->
                WalletTransaction(
                    id = d.id,
                    studentName = d.getString("studentName").orEmpty(),
                    subscriptionAmount = d.getDouble("subscriptionAmount") ?: 0.0,
                    platformFee = d.getDouble("platformFee") ?: 0.0,
                    teacherNetAmount = d.getDouble("teacherNetAmount") ?: 0.0,
                    payoutStatus = d.getString("payoutStatus") ?: "unpaid",
                    paidAtMs = d.getTimestamp("paidAt").toEpochMs()
                )
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun requestWalletPayout(method: String, destination: String, note: String): Map<String, Any?> =
        CloudFunctionsClient.call(
            "requestWalletPayout",
            mapOf("method" to method, "destination" to destination.trim(), "note" to note.trim())
        )

    suspend fun fetchPlatformBilling(
        teacherId: String,
        monthKey: String
    ): Triple<Int, List<ActiveStudentBillingItem>, List<PlatformBillingInvoice>> {
        val activeCount = runCatching {
            val snap = db.collection("active_counts")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("monthKey", monthKey)
                .limit(1)
                .get()
                .await()
            snap.documents.firstOrNull()?.getLong("activeCount")?.toInt() ?: 0
        }.getOrDefault(0)

        val students = runCatching {
            val snap = db.collection("student_activity")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("monthKey", monthKey)
                .limit(200)
                .get()
                .await()
            snap.documents.map { d ->
                val reasonsMap = d.get("reasons") as? Map<*, *>
                val reasons = reasonsMap?.keys?.mapNotNull { it?.toString() } ?: emptyList()
                ActiveStudentBillingItem(
                    studentId = d.getString("studentId").orEmpty(),
                    studentName = d.getString("studentName").orEmpty(),
                    reasons = reasons
                )
            }
        }.getOrDefault(emptyList())

        val invoices = runCatching {
            val snap = db.collection("billing_invoices")
                .whereEqualTo("teacherId", teacherId)
                .limit(24)
                .get()
                .await()
            snap.documents.map { d ->
                PlatformBillingInvoice(
                    id = d.id,
                    monthKey = d.getString("monthKey").orEmpty(),
                    monthLabel = d.getString("monthLabel").orEmpty(),
                    invoiceNo = d.getString("invoiceNo").orEmpty(),
                    activeCount = (d.getLong("activeCount") ?: 0L).toInt(),
                    billedCount = (d.getLong("billedCount") ?: 0L).toInt(),
                    pricePerStudent = d.getDouble("pricePerStudent") ?: 10.0,
                    amount = d.getDouble("amount") ?: 0.0,
                    currency = d.getString("currency") ?: "EGP",
                    status = d.getString("status") ?: "OPEN",
                    openDisputes = (d.getLong("openDisputes") ?: 0L).toInt()
                )
            }.sortedByDescending { it.monthKey }
        }.getOrDefault(emptyList())

        return Triple(activeCount, students, invoices)
    }

    suspend fun openBillingDispute(monthKey: String, studentId: String, reason: String) {
        CloudFunctionsClient.call(
            "openBillingDispute",
            mapOf("monthKey" to monthKey, "studentId" to studentId, "reason" to reason.trim())
        )
    }

    suspend fun getMyReferralSummary(): ReferralSummary {
        val res = CloudFunctionsClient.call("getMyReferralSummary")
        return ReferralSummary(
            referralCode = res["referralCode"]?.toString().orEmpty(),
            shareUrl = res["shareUrl"]?.toString().orEmpty(),
            referredCount = (res["referredCount"] as? Number)?.toInt() ?: 0,
            freeStudentCredits = (res["freeStudentCredits"] as? Number)?.toInt() ?: 0,
            creditsPerReferral = (res["creditsPerReferral"] as? Number)?.toInt() ?: 5
        )
    }

    // =========================================================
    // 6. MARKETPLACE PROFILE, OFFERINGS & REQUESTS
    // =========================================================

    suspend fun fetchPublicTeacherProfile(teacherId: String): PublicTeacherProfile? {
        return try {
            val d = db.collection("public_teachers").document(teacherId).get().await()
            if (!d.exists()) return null
            mapPublicTeacher(d)
        } catch (_: Exception) {
            null
        }
    }

    /** [formLoaded]: the form was filled from the saved page. Without it, saving would replace the page with an empty form. */
    suspend fun savePublicTeacherProfile(profile: PublicTeacherProfile, submitForReview: Boolean, formLoaded: Boolean) {
        val ref = db.collection("public_teachers").document(profile.teacherId)
        val existing = ref.get().await()
        check(formLoaded || !existing.exists()) { "بيانات صفحتك لم تُحمَّل. تأكد من الإنترنت ثم افتح الشاشة مرة أخرى" }
        val status = PublicPageRules.next(existing.getString("listingStatus"), existing.getString("approvalStatus"), submitForReview)
        // Strictly omit admin-only fields (verified, featured, reviewNote, isPubliclyVisible on update, ratings).
        val data = hashMapOf<String, Any?>(
            "teacherId" to profile.teacherId,
            "displayName" to profile.displayName.trim().take(80),
            "bio" to profile.bio.trim().take(1000),
            "phone" to ParityUtils.normalizeEgyptPhone(profile.phone),
            "subjects" to profile.subjects.take(20),
            "gradeLevels" to profile.gradeLevels.take(20),
            "serviceModes" to profile.serviceModes.ifEmpty { listOf("ONLINE") },
            "governorate" to profile.governorate.trim(),
            "city" to profile.city.trim(),
            "centerName" to profile.centerName.trim(),
            "addressHint" to profile.addressHint.trim(),
            "onlinePlatform" to profile.onlinePlatform.trim(),
            "minMonthlyFee" to profile.minMonthlyFee.coerceAtLeast(0.0),
            "onlineMonthlyFee" to profile.onlineMonthlyFee.coerceAtLeast(0.0),
            "offlineMonthlyFee" to profile.offlineMonthlyFee.coerceAtLeast(0.0),
            "currency" to "EGP",
            "listingStatus" to status.listing,
            "approvalStatus" to status.approval,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (status.listing == "PENDING_REVIEW") data["submittedForReviewAt"] = FieldValue.serverTimestamp()
        if (!existing.exists()) {
            data["isPubliclyVisible"] = false
            ref.set(data).await()
        } else {
            ref.update(data.filterKeys { it in PublicPageRules.EDITED_HERE }).await()
        }
    }

    suspend fun fetchPublicOfferings(teacherId: String): List<PublicOffering> {
        return try {
            val snap = db.collection("public_offerings")
                .whereEqualTo("teacherId", teacherId)
                .limit(50)
                .get()
                .await()
            snap.documents.map { d ->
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

    suspend fun savePublicOffering(offering: PublicOffering) {
        // firestore.rules requires teacherPublished to match live public_teachers.listingStatus == 'PUBLISHED'
        val liveTeacher = db.collection("public_teachers").document(offering.teacherId).get().await()
        val livePublished = liveTeacher.getString("listingStatus") == "PUBLISHED"
        val data = hashMapOf<String, Any?>(
            "teacherId" to offering.teacherId,
            "teacherName" to offering.teacherName.trim(),
            "teacherPublished" to livePublished,
            "subject" to offering.subject.trim(),
            "gradeLevel" to offering.gradeLevel.trim(),
            "title" to offering.title.trim(),
            "description" to offering.description.trim(),
            "deliveryMode" to offering.deliveryMode,
            "billingCycle" to offering.billingCycle,
            "price" to offering.price.coerceAtLeast(0.0),
            "onlinePrice" to offering.onlinePrice.coerceAtLeast(0.0),
            "offlinePrice" to offering.offlinePrice.coerceAtLeast(0.0),
            "currency" to "EGP",
            "seatsTotal" to offering.seatsTotal,
            "isOpenForEnrollment" to offering.isOpenForEnrollment,
            "scheduleSummary" to offering.scheduleSummary.trim(),
            "locationLabel" to offering.locationLabel.trim(),
            "linkedGroupName" to offering.linkedGroupName.trim(),
            "requiresPaymentProof" to offering.requiresPaymentProof,
            "updatedAt" to FieldValue.serverTimestamp()
        )
        if (offering.id.isBlank()) {
            data["seatsTaken"] = 0
            data["createdAt"] = FieldValue.serverTimestamp()
            db.collection("public_offerings").add(data).await()
        } else {
            db.collection("public_offerings").document(offering.id).update(data).await()
        }
    }

    suspend fun deletePublicOffering(id: String) {
        db.collection("public_offerings").document(id).delete().await()
    }

    suspend fun fetchEnrollmentRequests(teacherId: String): List<EnrollmentRequest> {
        return try {
            val snap = db.collection("enrollment_requests")
                .whereEqualTo("teacherId", teacherId)
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(50)
                .get()
                .await()
            snap.documents.map { d -> mapEnrollmentRequest(d) }
        } catch (_: Exception) {
            emptyList()
        }
    }

    suspend fun approveEnrollmentRequest(
        requestId: String,
        teacherReply: String = "",
        markPaidNow: Boolean = false,
        linkStudentId: String? = null
    ): Map<String, Any?> = CloudFunctionsClient.call(
        "approveEnrollmentRequest",
        mapOf(
            "requestId" to requestId,
            "teacherReply" to teacherReply.takeIf { it.isNotBlank() },
            "markPaidNow" to markPaidNow,
            "linkStudentId" to linkStudentId
        )
    )

    suspend fun rejectEnrollmentRequest(requestId: String, reason: String = "") {
        CloudFunctionsClient.call(
            "rejectEnrollmentRequest",
            mapOf("requestId" to requestId, "reason" to reason.trim())
        )
    }
}

fun mapPublicTeacher(d: com.google.firebase.firestore.DocumentSnapshot): PublicTeacherProfile =
    PublicTeacherProfile(
        teacherId = d.id,
        displayName = d.getString("displayName").orEmpty(),
        avatarUrl = d.getString("avatarUrl"),
        bio = d.getString("bio").orEmpty(),
        phone = d.getString("phone").orEmpty(),
        subjects = (d.get("subjects") as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList(),
        gradeLevels = (d.get("gradeLevels") as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList(),
        serviceModes = (d.get("serviceModes") as? List<*>)?.mapNotNull { it?.toString() } ?: emptyList(),
        governorate = d.getString("governorate").orEmpty(),
        city = d.getString("city").orEmpty(),
        area = d.getString("area").orEmpty(),
        centerName = d.getString("centerName").orEmpty(),
        addressHint = d.getString("addressHint").orEmpty(),
        onlinePlatform = d.getString("onlinePlatform").orEmpty(),
        sampleVideoUrl = d.getString("sampleVideoUrl").orEmpty(),
        minMonthlyFee = d.getDouble("minMonthlyFee") ?: 0.0,
        onlineMonthlyFee = d.getDouble("onlineMonthlyFee") ?: 0.0,
        offlineMonthlyFee = d.getDouble("offlineMonthlyFee") ?: 0.0,
        currency = d.getString("currency") ?: "EGP",
        verified = d.getBoolean("verified") ?: false,
        featured = d.getBoolean("featured") ?: false,
        averageRating = d.getDouble("averageRating") ?: 0.0,
        ratingsCount = (d.getLong("ratingsCount") ?: 0L).toInt(),
        listingStatus = d.getString("listingStatus") ?: "DRAFT",
        approvalStatus = d.getString("approvalStatus") ?: "draft",
        isPubliclyVisible = d.getBoolean("isPubliclyVisible") ?: false
    )

fun mapEnrollmentRequest(d: com.google.firebase.firestore.DocumentSnapshot): EnrollmentRequest =
    EnrollmentRequest(
        requestId = d.id,
        studentUid = d.getString("studentUid").orEmpty(),
        studentName = d.getString("studentName").orEmpty(),
        studentPhone = d.getString("studentPhone").orEmpty(),
        guardianPhone = d.getString("guardianPhone").orEmpty(),
        gradeLevel = d.getString("gradeLevel").orEmpty(),
        teacherId = d.getString("teacherId").orEmpty(),
        teacherName = d.getString("teacherName").orEmpty(),
        offeringId = d.getString("offeringId").orEmpty(),
        offeringTitle = d.getString("offeringTitle").orEmpty(),
        subject = d.getString("subject").orEmpty(),
        linkedGroupName = d.getString("linkedGroupName").orEmpty(),
        deliveryMode = d.getString("deliveryMode") ?: "ONLINE",
        billingCycle = d.getString("billingCycle") ?: "MONTHLY",
        teacherPrice = d.getDouble("teacherPrice") ?: 0.0,
        platformFee = d.getDouble("platformFee") ?: 0.0,
        totalAmount = d.getDouble("totalAmount") ?: 0.0,
        currency = d.getString("currency") ?: "EGP",
        paymentMethod = d.getString("paymentMethod") ?: "NONE",
        paymentRef = d.getString("paymentRef").orEmpty(),
        paymentStatus = d.getString("paymentStatus").orEmpty(),
        status = d.getString("status") ?: "PENDING",
        studentNote = d.getString("studentNote").orEmpty(),
        teacherReply = d.getString("teacherReply").orEmpty(),
        createdJoinCode = d.getString("createdJoinCode"),
        createdAtMs = d.getTimestamp("createdAt").toEpochMs()
    )
