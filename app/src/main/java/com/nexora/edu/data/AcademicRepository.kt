package com.nexora.edu.data

import android.net.Uri
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.tasks.await

class AcademicRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("يجب تسجيل الدخول بحساب Google أولاً.")
    }

    // --- 1. EXAM RESULTS & GRADES (BOUNDED ONE-TIME READS) ---

    suspend fun fetchWorkspaceExams(
        teacherId: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<ExamResult>> {
        return try {
            requireUserId()
            val snap = db.collection("exam_results")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                ExamResult::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "exam_results")
            Result.failure(e)
        }
    }

    suspend fun fetchStudentExams(
        studentUid: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<ExamResult>> {
        return try {
            val uid = requireUserId()
            require(uid == studentUid) { "Unauthorized exam query" }
            val snap = db.collection("exam_results")
                .whereEqualTo("studentUid", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                ExamResult::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "exam_results")
            Result.failure(e)
        }
    }

    suspend fun fetchGuardianExams(
        guardianUid: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<ExamResult>> {
        return try {
            val uid = requireUserId()
            require(uid == guardianUid) { "Unauthorized guardian exam query" }
            val snap = db.collection("exam_results")
                .whereEqualTo("guardianUid", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                ExamResult::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "exam_results")
            Result.failure(e)
        }
    }

    suspend fun addExamResult(
        teacherId: String,
        student: Student,
        examTitle: String,
        score: Double,
        maxScore: Double,
        examDateLabel: String,
        notes: String?
    ): Result<ExamResult> {
        val docRef = db.collection("exam_results").document()
        val path = docRef.path
        return try {
            requireUserId()
            val cleanTitle = examTitle.trim().take(120)
            val cleanDate = examDateLabel.trim().take(40).ifEmpty { ArabicDateHelper.todayShortDate() }
            val cleanNotes = notes?.trim()?.take(500)?.takeIf { it.isNotEmpty() }
            require(cleanTitle.isNotEmpty()) { "يرجى إدخال اسم الامتحان أو الاختبار" }
            require(maxScore > 0.0 && maxScore <= 10000.0) { "الدرجة النهائية غير صالحة" }
            require(score >= 0.0 && score <= maxScore) { "درجة الطالب يجب أن تكون بين 0 و $maxScore" }

            val cleanStudentName = student.fullName.trim().take(100)
            val cleanGroupName = student.groupName.trim().take(60)
            val payload = mapOf(
                "teacherId" to teacherId,
                "studentId" to student.id,
                "studentName" to cleanStudentName,
                "groupName" to cleanGroupName,
                "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                "examTitle" to cleanTitle,
                "score" to score,
                "maxScore" to maxScore,
                "examDateLabel" to cleanDate,
                "notes" to cleanNotes,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                ExamResult(
                    id = docRef.id,
                    teacherId = teacherId,
                    studentId = student.id,
                    studentName = cleanStudentName,
                    groupName = cleanGroupName,
                    studentUid = student.studentUid,
                    guardianUid = student.guardianUid,
                    examTitle = cleanTitle,
                    score = score,
                    maxScore = maxScore,
                    examDateLabel = cleanDate,
                    notes = cleanNotes
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteExamResult(resultId: String): Result<Unit> {
        val path = "exam_results/$resultId"
        return try {
            requireUserId()
            db.collection("exam_results").document(resultId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    // --- 2. WEEKLY CLASS SCHEDULES (BOUNDED ONE-TIME READS) ---

    suspend fun fetchWorkspaceSchedules(
        teacherId: String,
        limitCount: Long = SCHEDULE_LIMIT
    ): Result<List<ClassSchedule>> {
        return try {
            requireUserId()
            val snap = db.collection("class_schedules")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                ClassSchedule::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedWith(compareBy<ClassSchedule> { it.dayEnum.sortOrder }.thenBy { it.startTime })
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "class_schedules")
            Result.failure(e)
        }
    }

    suspend fun fetchRecipientSchedules(
        userUid: String,
        limitCount: Long = SCHEDULE_LIMIT
    ): Result<List<ClassSchedule>> {
        return try {
            val uid = requireUserId()
            require(uid == userUid) { "Unauthorized schedule query" }
            val snap = db.collection("class_schedules")
                .whereArrayContains("recipientUids", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                ClassSchedule::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedWith(compareBy<ClassSchedule> { it.dayEnum.sortOrder }.thenBy { it.startTime })
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "class_schedules")
            Result.failure(e)
        }
    }

    suspend fun addClassSchedule(
        teacherId: String,
        teacherName: String,
        groupName: String,
        dayOfWeek: DayOfWeekKey,
        startTime: String,
        endTime: String?,
        location: String?,
        notes: String?,
        studentsInWorkspace: List<Student>
    ): Result<ClassSchedule> {
        val docRef = db.collection("class_schedules").document()
        val path = docRef.path
        return try {
            requireUserId()
            val cleanGroup = groupName.trim().take(60)
            val cleanStart = startTime.trim().take(20)
            require(cleanGroup.isNotEmpty()) { "يرجى اختيار المجموعة" }
            require(cleanStart.isNotEmpty()) { "يرجى تحديد وقت بداية الحصة" }

            val cleanTeacherName = teacherName.trim().take(80).ifEmpty { "المعلم" }
            val cleanEnd = endTime?.trim()?.take(20)?.takeIf { it.isNotEmpty() }
            val cleanLocation = location?.trim()?.take(120)?.takeIf { it.isNotEmpty() }
            val cleanNotes = notes?.trim()?.take(400)?.takeIf { it.isNotEmpty() }
            val recipients = buildGroupRecipientUids(cleanGroup, studentsInWorkspace)

            val payload = mapOf(
                "teacherId" to teacherId,
                "teacherName" to cleanTeacherName,
                "groupName" to cleanGroup,
                "dayOfWeek" to dayOfWeek.name,
                "startTime" to cleanStart,
                "endTime" to cleanEnd,
                "location" to cleanLocation,
                "notes" to cleanNotes,
                "recipientUids" to recipients,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                ClassSchedule(
                    id = docRef.id,
                    teacherId = teacherId,
                    teacherName = cleanTeacherName,
                    groupName = cleanGroup,
                    dayOfWeek = dayOfWeek.name,
                    startTime = cleanStart,
                    endTime = cleanEnd,
                    location = cleanLocation,
                    notes = cleanNotes,
                    recipientUids = recipients
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteClassSchedule(scheduleId: String): Result<Unit> {
        val path = "class_schedules/$scheduleId"
        return try {
            requireUserId()
            db.collection("class_schedules").document(scheduleId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    // --- 3. GROUP STUDY MATERIALS & HOMEWORK (BOUNDED ONE-TIME READS) ---

    suspend fun fetchWorkspaceMaterials(
        teacherId: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<StudyMaterial>> {
        return try {
            requireUserId()
            val snap = db.collection("study_materials")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                StudyMaterial::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "study_materials")
            Result.failure(e)
        }
    }

    suspend fun fetchRecipientMaterials(
        userUid: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<StudyMaterial>> {
        return try {
            val uid = requireUserId()
            require(uid == userUid) { "Unauthorized materials query" }
            val snap = db.collection("study_materials")
                .whereArrayContains("recipientUids", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                StudyMaterial::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "study_materials")
            Result.failure(e)
        }
    }

    suspend fun addStudyMaterial(
        teacherId: String,
        teacherName: String,
        groupName: String,
        materialType: MaterialType,
        title: String,
        description: String?,
        resourceUrl: String?,
        file: Uri?,
        dueDateLabel: String?,
        studentsInWorkspace: List<Student>
    ): Result<StudyMaterial> {
        val docRef = db.collection("study_materials").document()
        val path = docRef.path
        var uploadedUrl: String? = null
        return try {
            requireUserId()
            val cleanGroup = groupName.trim().take(60)
            val cleanTitle = title.trim().take(120)
            require(cleanGroup.isNotEmpty()) { "يرجى اختيار المجموعة" }
            require(cleanTitle.isNotEmpty()) { "يرجى كتابة عنوان المذكرة أو الواجب" }
            uploadedUrl = file?.let { MaterialFiles.upload(db.app.applicationContext, teacherId, it) }
            val rawUrl = uploadedUrl ?: resourceUrl?.trim()?.take(600)?.takeIf { it.isNotEmpty() }
            if (rawUrl != null) {
                val safeScheme = rawUrl.startsWith("https://", ignoreCase = true) ||
                    rawUrl.startsWith("http://", ignoreCase = true)
                require(safeScheme) { "يجب أن يبدأ الرابط بـ https:// أو http:// فقط لأسباب أمنية." }
            }

            val cleanTeacherName = teacherName.trim().take(80).ifEmpty { "المعلم" }
            val cleanDesc = description?.trim()?.take(1000)?.takeIf { it.isNotEmpty() }
            val cleanDue = dueDateLabel?.trim()?.take(40)?.takeIf { it.isNotEmpty() }
            val recipients = buildGroupRecipientUids(cleanGroup, studentsInWorkspace)

            val payload = mapOf(
                "teacherId" to teacherId,
                "teacherName" to cleanTeacherName,
                "groupName" to cleanGroup,
                "materialType" to materialType.name,
                "title" to cleanTitle,
                "description" to cleanDesc,
                "resourceUrl" to rawUrl,
                "dueDateLabel" to cleanDue,
                "recipientUids" to recipients,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                StudyMaterial(
                    id = docRef.id,
                    teacherId = teacherId,
                    teacherName = cleanTeacherName,
                    groupName = cleanGroup,
                    materialType = materialType.name,
                    title = cleanTitle,
                    description = cleanDesc,
                    resourceUrl = rawUrl,
                    dueDateLabel = cleanDue,
                    recipientUids = recipients
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            uploadedUrl?.let { MaterialFiles.discard(it) }
            if (e is FirebaseFirestoreException) handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteStudyMaterial(materialId: String): Result<Unit> {
        val path = "study_materials/$materialId"
        return try {
            requireUserId()
            db.collection("study_materials").document(materialId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    /**
     * Bounded recipient sync so linking a student never triggers unbounded collection scans.
     */
    suspend fun syncAcademicRecipientsForStudent(
        student: Student,
        studentsInWorkspace: List<Student>
    ): Result<Int> {
        return try {
            requireUserId()
            var updatedCount = 0

            val examSnap = db.collection("exam_results")
                .whereEqualTo("teacherId", student.teacherId)
                .whereEqualTo("studentId", student.id)
                .limit(SYNC_LIMIT)
                .get()
                .await()

            val batch = db.batch()
            examSnap.documents.forEach { doc ->
                val updates = mutableMapOf<String, Any>()
                if (!student.studentUid.isNullOrBlank() && doc.getString("studentUid") != student.studentUid) {
                    updates["studentUid"] = student.studentUid
                }
                if (!student.guardianUid.isNullOrBlank() && doc.getString("guardianUid") != student.guardianUid) {
                    updates["guardianUid"] = student.guardianUid
                }
                if (updates.isNotEmpty()) {
                    updates["updatedAt"] = FieldValue.serverTimestamp()
                    batch.update(doc.reference, updates)
                    updatedCount++
                }
            }

            val scheduleSnap = db.collection("class_schedules")
                .whereEqualTo("teacherId", student.teacherId)
                .limit(SYNC_LIMIT)
                .get()
                .await()
            scheduleSnap.documents.forEach { doc ->
                val grp = doc.getString("groupName") ?: return@forEach
                if (grp == "الكل" || grp == student.groupName) {
                    val expected = buildGroupRecipientUids(grp, studentsInWorkspace)
                    @Suppress("UNCHECKED_CAST")
                    val current = (doc.get("recipientUids") as? List<String>).orEmpty()
                    if (expected.toSet() != current.toSet()) {
                        batch.update(
                            doc.reference,
                            mapOf(
                                "recipientUids" to expected,
                                "updatedAt" to FieldValue.serverTimestamp()
                            )
                        )
                        updatedCount++
                    }
                }
            }

            val materialSnap = db.collection("study_materials")
                .whereEqualTo("teacherId", student.teacherId)
                .limit(SYNC_LIMIT)
                .get()
                .await()
            materialSnap.documents.forEach { doc ->
                val grp = doc.getString("groupName") ?: return@forEach
                if (grp == "الكل" || grp == student.groupName) {
                    val expected = buildGroupRecipientUids(grp, studentsInWorkspace)
                    @Suppress("UNCHECKED_CAST")
                    val current = (doc.get("recipientUids") as? List<String>).orEmpty()
                    if (expected.toSet() != current.toSet()) {
                        batch.update(
                            doc.reference,
                            mapOf(
                                "recipientUids" to expected,
                                "updatedAt" to FieldValue.serverTimestamp()
                            )
                        )
                        updatedCount++
                    }
                }
            }

            if (!student.guardianUid.isNullOrBlank()) {
                val hwSnap = db.collection("homework_submissions")
                    .whereEqualTo("teacherId", student.teacherId)
                    .whereEqualTo("studentId", student.id)
                    .limit(SYNC_LIMIT)
                    .get()
                    .await()
                hwSnap.documents.forEach { doc ->
                    if (doc.getString("guardianUid") != student.guardianUid) {
                        batch.update(
                            doc.reference,
                            mapOf(
                                "guardianUid" to student.guardianUid,
                                "updatedAt" to FieldValue.serverTimestamp()
                            )
                        )
                        updatedCount++
                    }
                }
            }

            if (updatedCount > 0) {
                batch.commit().await()
            }
            Result.success(updatedCount)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    // --- 4. HOMEWORK SUBMISSIONS & GRADING (BOUNDED ONE-TIME READS) ---

    suspend fun fetchWorkspaceHomeworkSubmissions(
        teacherId: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<HomeworkSubmission>> {
        return try {
            requireUserId()
            val snap = db.collection("homework_submissions")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                HomeworkSubmission::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.updatedAt?.seconds ?: it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "homework_submissions")
            Result.failure(e)
        }
    }

    suspend fun fetchStudentHomeworkSubmissions(
        studentUid: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<HomeworkSubmission>> {
        return try {
            val uid = requireUserId()
            require(uid == studentUid) { "Unauthorized homework query" }
            val snap = db.collection("homework_submissions")
                .whereEqualTo("studentUid", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                HomeworkSubmission::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.updatedAt?.seconds ?: it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "homework_submissions")
            Result.failure(e)
        }
    }

    suspend fun fetchGuardianHomeworkSubmissions(
        guardianUid: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<HomeworkSubmission>> {
        return try {
            val uid = requireUserId()
            require(uid == guardianUid) { "Unauthorized guardian homework query" }
            val snap = db.collection("homework_submissions")
                .whereEqualTo("guardianUid", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                HomeworkSubmission::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.updatedAt?.seconds ?: it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "homework_submissions")
            Result.failure(e)
        }
    }

    suspend fun submitStudentHomework(
        student: Student,
        material: StudyMaterial,
        submissionNote: String?,
        submissionUrl: String?
    ): Result<Unit> {
        val docId = "${material.id}_${student.id}".take(120)
        val docRef = db.collection("homework_submissions").document(docId)
        val path = docRef.path
        return try {
            val uid = requireUserId()
            require(student.studentUid == uid) { "حسابك غير مرتبط بملف هذا الطالب." }
            val cleanNote = submissionNote?.trim()?.take(1000)?.takeIf { it.isNotEmpty() }
            val rawUrl = submissionUrl?.trim()?.take(600)?.takeIf { it.isNotEmpty() }
            require(cleanNote != null || rawUrl != null) { "يرجى كتابة ملاحظة التسليم أو إرفاق رابط الحل." }
            if (rawUrl != null) {
                val safeScheme = rawUrl.startsWith("https://", ignoreCase = true) ||
                    rawUrl.startsWith("http://", ignoreCase = true)
                require(safeScheme) { "يجب أن يبدأ رابط الحل بـ https:// أو http:// فقط لأسباب أمنية." }
            }

            val existing = docRef.get().await()
            if (existing.exists()) {
                val updates = mutableMapOf<String, Any>(
                    "status" to HomeworkStatus.SUBMITTED.name,
                    "updatedAt" to FieldValue.serverTimestamp(),
                    "submissionNote" to (cleanNote ?: FieldValue.delete()),
                    "submissionUrl" to (rawUrl ?: FieldValue.delete())
                )
                docRef.update(updates).await()
            } else {
                val payload = mapOf(
                    "teacherId" to material.teacherId,
                    "materialId" to material.id,
                    "materialTitle" to material.title.trim().take(120),
                    "studentId" to student.id,
                    "studentName" to student.fullName.trim().take(100),
                    "groupName" to student.groupName.trim().take(60),
                    "studentUid" to uid,
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "status" to HomeworkStatus.SUBMITTED.name,
                    "submissionNote" to cleanNote,
                    "submissionUrl" to rawUrl,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                docRef.set(payload).await()
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun gradeHomeworkSubmission(
        submissionId: String,
        status: HomeworkStatus,
        score: Double?,
        teacherFeedback: String?
    ): Result<Unit> {
        val path = "homework_submissions/$submissionId"
        return try {
            requireUserId()
            if (score != null) {
                require(score in 0.0..100.0) { "درجة الواجب يجب أن تكون بين 0 و 100." }
            }
            val cleanFeedback = teacherFeedback?.trim()?.take(600)?.takeIf { it.isNotEmpty() }
            val updates = mutableMapOf<String, Any>(
                "status" to status.name,
                "score" to (score ?: FieldValue.delete()),
                "teacherFeedback" to (cleanFeedback ?: FieldValue.delete()),
                "updatedAt" to FieldValue.serverTimestamp()
            )
            db.collection("homework_submissions").document(submissionId).update(updates).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteHomeworkSubmission(submissionId: String): Result<Unit> {
        val path = "homework_submissions/$submissionId"
        return try {
            requireUserId()
            db.collection("homework_submissions").document(submissionId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    // --- 5. TEACHER PRIVATE EXPENSES (STRICTLY SCOPED BY teacherId + monthKey + limit) ---

    suspend fun fetchTeacherExpensesForMonth(
        teacherId: String,
        monthKey: String,
        limitCount: Long = DEFAULT_PAGE_LIMIT
    ): Result<List<TeacherExpense>> {
        return try {
            requireUserId()
            val snap = db.collection("teacher_expenses")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("monthKey", monthKey)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                TeacherExpense::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, "teacher_expenses")
            Result.failure(e)
        }
    }

    suspend fun addTeacherExpense(
        teacherId: String,
        monthKey: String,
        category: ExpenseCategory,
        title: String,
        amount: Double,
        currency: String,
        expenseDateLabel: String,
        notes: String?
    ): Result<TeacherExpense> {
        val docRef = db.collection("teacher_expenses").document()
        val path = docRef.path
        return try {
            requireUserId()
            val cleanTitle = title.trim().take(120)
            val cleanMonth = monthKey.trim().take(10)
            val cleanDate = expenseDateLabel.trim().take(40).ifEmpty { ArabicDateHelper.todayShortDate() }
            val cleanCurrency = currency.trim().take(16).ifEmpty { "ج.م" }
            val cleanNotes = notes?.trim()?.take(500)?.takeIf { it.isNotEmpty() }
            require(cleanTitle.isNotEmpty()) { "يرجى إدخال بيان المصروف" }
            require(amount > 0.0 && amount <= 10_000_000.0) { "يرجى إدخال مبلغ صحيح أكبر من صفر" }

            val payload = mapOf(
                "teacherId" to teacherId,
                "monthKey" to cleanMonth,
                "category" to category.name,
                "title" to cleanTitle,
                "amount" to amount,
                "currency" to cleanCurrency,
                "expenseDateLabel" to cleanDate,
                "notes" to cleanNotes,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                TeacherExpense(
                    id = docRef.id,
                    teacherId = teacherId,
                    monthKey = cleanMonth,
                    category = category.name,
                    title = cleanTitle,
                    amount = amount,
                    currency = cleanCurrency,
                    expenseDateLabel = cleanDate,
                    notes = cleanNotes
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteTeacherExpense(expenseId: String): Result<Unit> {
        val path = "teacher_expenses/$expenseId"
        return try {
            requireUserId()
            db.collection("teacher_expenses").document(expenseId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    private fun buildGroupRecipientUids(groupName: String, studentsInWorkspace: List<Student>): List<String> {
        val targetStudents = if (groupName == "الكل") {
            studentsInWorkspace
        } else {
            studentsInWorkspace.filter { it.groupName == groupName }
        }
        return buildSet {
            targetStudents.forEach { stu ->
                stu.studentUid?.takeIf { it.isNotBlank() }?.let { add(it) }
                stu.guardianUid?.takeIf { it.isNotBlank() }?.let { add(it) }
            }
        }.take(500)
    }

    companion object {
        const val DEFAULT_PAGE_LIMIT = 50L
        const val SCHEDULE_LIMIT = 40L
        const val SYNC_LIMIT = 50L
    }
}
