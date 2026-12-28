package com.nexora.edu.data

import android.content.Context
import com.nexora.edu.security.WorkspaceCrypto
import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.AggregateField
import com.google.firebase.firestore.AggregateSource
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.SetOptions
import com.google.firebase.firestore.WriteBatch
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import java.security.SecureRandom
import javax.crypto.SecretKey

class FaslyRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    constructor(context: Context) : this(FirestoreProvider.getInstance(context))

    @Volatile
    private var cachedKeyUid: String? = null
    @Volatile
    private var cachedSecretKey: SecretKey? = null

    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("يجب تسجيل الدخول بحساب Google أولاً.")
    }

    private fun generateCode(prefix: String): String {
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val random = SecureRandom()
        val suffix = (1..10).map { chars[random.nextInt(chars.length)] }.joinToString("")
        return "$prefix-$suffix"
    }

    private fun <T> Flow<T>.logFirestoreErrors(
        uid: String,
        operationType: OperationType,
        path: String
    ): Flow<T> = catch { error ->
        val firestoreError = generateSequence(error) { it.cause }
            .filterIsInstance<FirebaseFirestoreException>()
            .firstOrNull()
        if (firestoreError == null && error is CancellationException) throw error
        val exceptionToLog = firestoreError ?: (error as? Exception)
        if (exceptionToLog != null && auth.currentUser?.uid == uid) {
            handleFirestoreError(exceptionToLog, operationType, path)
        }
        throw error
    }

    // --- PRIVATE PER-TEACHER AES-256-GCM KEY VAULT ---

    suspend fun ensureTeacherEncryptionKey(targetTeacherId: String? = null): SecretKey? {
        val uid = auth.currentUser?.uid ?: return null
        val keyOwnerId = targetTeacherId?.takeIf { it.isNotBlank() } ?: uid
        if (cachedKeyUid == keyOwnerId && cachedSecretKey != null) return cachedSecretKey
        val path = "workspace_keys/$keyOwnerId"
        return try {
            val docRef = db.collection("workspace_keys").document(keyOwnerId)
            val snap = docRef.get().await()
            val keyBase64 = if (snap.exists()) {
                snap.getString("keyMaterial")
            } else if (keyOwnerId == uid) {
                val freshKey = WorkspaceCrypto.generateKeyBase64()
                val payload = mapOf(
                    "teacherId" to uid,
                    "keyMaterial" to freshKey,
                    "algorithm" to "AES-256-GCM",
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                docRef.set(payload).await()
                freshKey
            } else {
                null
            }
            val decoded = keyBase64?.let { WorkspaceCrypto.decodeKey(it) }
            if (decoded != null) {
                cachedKeyUid = keyOwnerId
                cachedSecretKey = decoded
            }
            decoded
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.GET, path)
            null
        }
    }

    private fun decryptStudentForTeacher(student: Student, key: SecretKey?): Student {
        if (!student.encrypted) return student
        return student.copy(
            phone = WorkspaceCrypto.decryptIfEncrypted(student.phone, key),
            guardianPhone = WorkspaceCrypto.decryptIfEncrypted(student.guardianPhone, key),
            notes = WorkspaceCrypto.decryptIfEncrypted(student.notes, key)
        )
    }

    // --- USER PROFILE (SINGLE-DOCUMENT LIVE LISTENER — 1 READ) ---

    fun observeUserProfile(userId: String): Flow<UserProfile?> = flow {
        val uid = requireUserId()
        require(uid == userId) { "Unauthorized profile observation" }
        val path = "users/$uid"
        emitAll(
            db.collection("users").document(uid)
                .snapshots()
                .map { snapshot ->
                    if (snapshot.exists()) {
                        snapshot.toObject(
                            UserProfile::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        )
                    } else null
                }
                .logFirestoreErrors(uid, OperationType.GET, path)
        )
    }

    suspend fun saveInitialProfile(
        displayName: String,
        accountMode: AccountMode,
        subject: String? = null,
        workspaceCode: String? = null
    ): Result<Unit> {
        val cleanName = displayName.trim().take(80)
        val cleanSubject = subject?.trim()?.take(80)?.takeIf { it.isNotEmpty() }
        val cleanCode = workspaceCode?.trim()?.uppercase()?.take(24)?.takeIf { it.isNotEmpty() }
        var path = "users/unauthenticated"
        return try {
            val uid = requireUserId()
            require(cleanName.isNotEmpty()) { "يرجى إدخال الاسم" }
            val docRef = db.collection("users").document(uid)
            path = docRef.path
            val existingSnap = docRef.get().await()
            if (existingSnap.exists()) {
                val updateMap = mutableMapOf<String, Any?>(
                    "displayName" to cleanName,
                    "accountMode" to accountMode.name,
                    "webPortalAllowed" to accountMode.webPortalAllowed,
                    "subject" to cleanSubject,
                    "workspaceCode" to cleanCode,
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                docRef.update(updateMap).await()
            } else {
                val createMap = mutableMapOf<String, Any?>(
                    "userId" to uid,
                    "displayName" to cleanName,
                    "accountMode" to accountMode.name,
                    "webPortalAllowed" to accountMode.webPortalAllowed,
                    "subject" to cleanSubject,
                    "workspaceCode" to cleanCode,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                docRef.set(createMap).await()
            }
            if (accountMode == AccountMode.TEACHER) {
                ensureTeacherEncryptionKey(uid)
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun updateAccountMode(newMode: AccountMode): Result<Unit> {
        var path = "users/unauthenticated"
        return try {
            val uid = requireUserId()
            val email = com.google.firebase.Firebase.auth.currentUser?.email.orEmpty()
            // firestore.rules:719 forbids direct client mutation of accountMode/webPortalAllowed
            // on existing non-owner users/{uid} documents.
            if (!email.equals(PLATFORM_OWNER_EMAIL, ignoreCase = true)) {
                return Result.failure(
                    IllegalStateException("لا يمكن تغيير نوع الحساب بعد إنشائه. سجّل الدخول بحساب آخر.")
                )
            }
            val docRef = db.collection("users").document(uid)
            path = docRef.path
            docRef.update(
                mapOf(
                    "accountMode" to newMode.name,
                    "webPortalAllowed" to newMode.webPortalAllowed,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            if (newMode == AccountMode.TEACHER) {
                ensureTeacherEncryptionKey(uid)
            }
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    // --- PLATFORM OWNER -> TEACHER WORKSPACES (BOUNDED ONE-TIME READ + PAGINATION) ---

    suspend fun fetchWorkspacesPage(
        pageSize: Long = DEFAULT_PAGE_SIZE,
        lastSnapshot: DocumentSnapshot? = null
    ): Result<PagedResult<TeacherWorkspace>> {
        val path = "teacher_workspaces"
        return try {
            requireUserId()
            var query: Query = db.collection("teacher_workspaces")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(pageSize)
            if (lastSnapshot != null) {
                query = query.startAfter(lastSnapshot)
            }
            val snap = query.get().await()
            val items = snap.toObjects(
                TeacherWorkspace::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            )
            Result.success(
                PagedResult(
                    items = items,
                    lastSnapshot = snap.documents.lastOrNull(),
                    hasMore = snap.size().toLong() >= pageSize
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun createTeacherWorkspace(
        teacherName: String,
        subject: String,
        teacherPhone: String?
    ): Result<TeacherWorkspace> {
        var path = "teacher_workspaces"
        return try {
            val uid = requireUserId()
            val cleanName = teacherName.trim().take(80)
            val cleanSubject = subject.trim().take(80)
            val cleanPhone = teacherPhone?.trim()?.take(30)?.takeIf { it.isNotEmpty() }
            require(cleanName.isNotEmpty()) { "يرجى إدخال اسم المعلم" }
            require(cleanSubject.isNotEmpty()) { "يرجى إدخال المادة الدراسية" }

            val workspaceCode = generateCode("TCH")
            val docRef = db.collection("teacher_workspaces").document(workspaceCode)
            path = docRef.path

            val payload = mapOf(
                "createdByUid" to uid,
                "teacherName" to cleanName,
                "subject" to cleanSubject,
                "teacherPhone" to cleanPhone,
                "workspaceCode" to workspaceCode,
                "status" to WorkspaceStatus.ACTIVE.name,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                TeacherWorkspace(
                    id = workspaceCode,
                    createdByUid = uid,
                    teacherName = cleanName,
                    subject = cleanSubject,
                    teacherPhone = cleanPhone,
                    workspaceCode = workspaceCode,
                    status = WorkspaceStatus.ACTIVE.name
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun toggleWorkspaceStatus(workspace: TeacherWorkspace): Result<Unit> {
        val path = "teacher_workspaces/${workspace.workspaceCode}"
        return try {
            requireUserId()
            val nextStatus = if (workspace.statusEnum == WorkspaceStatus.ACTIVE) {
                WorkspaceStatus.SUSPENDED
            } else {
                WorkspaceStatus.ACTIVE
            }
            db.collection("teacher_workspaces").document(workspace.workspaceCode).update(
                mapOf(
                    "status" to nextStatus.name,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun activateTeacherWorkspace(rawCode: String): Result<TeacherWorkspace> {
        val code = rawCode.trim().uppercase()
        val path = "teacher_workspaces/$code"
        return try {
            val uid = requireUserId()
            require(code.length in 4..20 && code.matches(Regex("^[A-Z0-9\\-]+$"))) {
                "صيغة كود المساحة غير صحيحة، مثال: TCH-8K4M"
            }
            val ref = db.collection("teacher_workspaces").document(code)
            val snap = ref.get().await()
            if (!snap.exists()) {
                return Result.failure(IllegalArgumentException("لم يتم العثور على مساحة معلم بهذا الكود."))
            }
            val workspace = snap.toObject(
                TeacherWorkspace::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.failure(IllegalStateException("تعذر قراءة بيانات المساحة."))

            if (workspace.statusEnum != WorkspaceStatus.ACTIVE) {
                return Result.failure(IllegalStateException("هذه المساحة موقوفة مؤقتاً من قبل مالك المنصة."))
            }
            if (!workspace.ownerUid.isNullOrBlank() && workspace.ownerUid != uid) {
                return Result.failure(IllegalStateException("هذا الكود مفعّل بالفعل على حساب معلم آخر."))
            }

            if (workspace.ownerUid.isNullOrBlank()) {
                ref.update(
                    mapOf(
                        "ownerUid" to uid,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                ).await()
            }

            ensureTeacherEncryptionKey()

            val userRef = db.collection("users").document(uid)
            val userSnap = userRef.get().await()
            if (userSnap.exists()) {
                // Respect firestore.rules:719 — never mutate accountMode or webPortalAllowed on existing doc.
                val existingMode = userSnap.getString("accountMode")
                val updateMap = mutableMapOf<String, Any>(
                    "displayName" to workspace.teacherName,
                    "subject" to workspace.subject,
                    "workspaceCode" to workspace.workspaceCode,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                if (existingMode == AccountMode.PLATFORM_OWNER.name) {
                    updateMap["accountMode"] = AccountMode.TEACHER.name
                    updateMap["webPortalAllowed"] = true
                }
                userRef.update(updateMap).await()
            } else {
                userRef.set(
                    mapOf(
                        "userId" to uid,
                        "displayName" to workspace.teacherName,
                        "subject" to workspace.subject,
                        "accountMode" to AccountMode.TEACHER.name,
                        "webPortalAllowed" to true,
                        "workspaceCode" to workspace.workspaceCode,
                        "createdAt" to FieldValue.serverTimestamp(),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                ).await()
            }
            Result.success(workspace.copy(ownerUid = uid))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    // --- DENORMALIZED WORKSPACE SUMMARY (1 READ) & SERVER-SIDE AGGREGATIONS ---

    suspend fun fetchWorkspaceSummary(teacherId: String): Result<WorkspaceSummary?> {
        val path = "workspace_summaries/$teacherId"
        return try {
            requireUserId()
            val snap = db.collection("workspace_summaries").document(teacherId).get().await()
            val summary = if (snap.exists()) {
                snap.toObject(
                    WorkspaceSummary::class.java,
                    DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                )
            } else null
            Result.success(summary)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.GET, path)
            Result.failure(e)
        }
    }

    /**
     * Server-side Firestore aggregation queries: count() + sum("paidAmount").
     * Costs 1 index read per 1,000 entries instead of downloading every student/payment doc.
     */
    suspend fun fetchWorkspaceAggregates(
        teacherId: String,
        monthKey: String
    ): Result<WorkspaceAggregates> {
        return try {
            requireUserId()
            // Older students have no isDeleted field, so count all and subtract the deleted ones.
            val teacherStudents = db.collection("students").whereEqualTo("teacherId", teacherId)
            val studentsCountSnap = teacherStudents.count().get(AggregateSource.SERVER).await()
            val deletedCountSnap = teacherStudents.whereEqualTo("isDeleted", true)
                .count().get(AggregateSource.SERVER).await()

            val paidAmountSumField = AggregateField.sum("paidAmount")
            val subsAggSnap = db.collection("subscriptions")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("monthKey", monthKey)
                .aggregate(paidAmountSumField, AggregateField.count())
                .get(AggregateSource.SERVER)
                .await()

            val totalStudents = (studentsCountSnap.count - deletedCountSnap.count).coerceAtLeast(0L)
            val collectedSum = (subsAggSnap.getDouble(paidAmountSumField) ?: 0.0).coerceAtLeast(0.0)
            val paidDocsCount = subsAggSnap.count

            Result.success(
                WorkspaceAggregates(
                    totalStudentsCount = totalStudents,
                    activeStudentsCount = totalStudents,
                    monthlyCollectedSum = collectedSum,
                    monthlyPaidCount = paidDocsCount
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Gracefully degrade without crashing offline sessions
            Result.failure(e)
        }
    }

    // --- TEACHER QUERIES: BOUNDED PAGINATED ONE-TIME READS + PREFIX SEARCH ---

    suspend fun fetchTeacherStudentsPage(
        teacherId: String,
        pageSize: Long = STUDENTS_PAGE_SIZE,
        lastSnapshot: DocumentSnapshot? = null
    ): Result<PagedResult<Student>> {
        val path = "students"
        return try {
            requireUserId()
            val secretKey = ensureTeacherEncryptionKey(teacherId)
            var query: Query = db.collection("students")
                .whereEqualTo("teacherId", teacherId)
                .orderBy("fullName", Query.Direction.ASCENDING)
                .limit(pageSize)
            if (lastSnapshot != null) {
                query = query.startAfter(lastSnapshot)
            }
            val snap = query.get().await()
            val students = snap.toObjects(
                Student::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).filterNot { it.isDeleted }.map { decryptStudentForTeacher(it, secretKey) }
            Result.success(
                PagedResult(
                    items = students,
                    lastSnapshot = snap.documents.lastOrNull(),
                    hasMore = snap.size().toLong() >= pageSize
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    /**
     * Debounced server-side prefix search on fullName (>= prefix && <= prefix + \uf8ff).
     * Strictly scoped by teacherId + limit(25).
     */
    suspend fun searchTeacherStudentsByPrefix(
        teacherId: String,
        rawPrefix: String,
        limitCount: Long = STUDENTS_PAGE_SIZE
    ): Result<List<Student>> {
        val prefix = rawPrefix.trim()
        if (prefix.length < 2) return Result.success(emptyList())
        val path = "students"
        return try {
            requireUserId()
            val secretKey = ensureTeacherEncryptionKey(teacherId)
            val snap = db.collection("students")
                .whereEqualTo("teacherId", teacherId)
                .orderBy("fullName", Query.Direction.ASCENDING)
                .whereGreaterThanOrEqualTo("fullName", prefix)
                .whereLessThanOrEqualTo("fullName", "$prefix\uf8ff")
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                Student::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).filterNot { it.isDeleted }.map { decryptStudentForTeacher(it, secretKey) }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    /**
     * One-time read of subscriptions strictly scoped to teacherId + selected monthKey + limit.
     * Eliminates downloading all historical months on every app launch.
     */
    suspend fun fetchTeacherSubscriptionsForMonth(
        teacherId: String,
        monthKey: String,
        pageSize: Long = SUBSCRIPTIONS_PAGE_SIZE
    ): Result<List<Subscription>> {
        val path = "subscriptions"
        return try {
            requireUserId()
            val snap = db.collection("subscriptions")
                .whereEqualTo("teacherId", teacherId)
                .whereEqualTo("monthKey", monthKey)
                .limit(pageSize)
                .get()
                .await()
            val items = snap.toObjects(
                Subscription::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            )
            Result.success(items)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    /**
     * LIVE real-time listener ONLY for the single grouped session document of the active day:
     * /attendance_sessions/{teacherId}_{dateKey} — 1 document read for up to 500 students!
     * Falls back seamlessly to a bounded one-time query on /attendance if no grouped doc exists yet.
     */
    fun observeDailyAttendanceSession(
        teacherId: String,
        dateKey: String
    ): Flow<List<AttendanceRecord>> = flow {
        val uid = requireUserId()
        val sessionId = "${teacherId}_$dateKey"
        val path = "attendance_sessions/$sessionId"
        emitAll(
            db.collection("attendance_sessions").document(sessionId)
                .snapshots()
                .map { snap ->
                    if (snap.exists()) {
                        val sessionDoc = snap.toObject(
                            AttendanceSessionDoc::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        )
                        val isPending = snap.metadata.hasPendingWrites()
                        sessionDoc?.toAttendanceRecords().orEmpty().map { it.copy(hasPendingWrites = isPending) }
                    } else {
                        // One-time bounded fallback for legacy attendance docs or student self-check-ins
                        val legacySnap = runCatching {
                            db.collection("attendance")
                                .whereEqualTo("teacherId", teacherId)
                                .whereEqualTo("dateKey", dateKey)
                                .limit(SUBSCRIPTIONS_PAGE_SIZE)
                                .get()
                                .await()
                        }.getOrNull()
                        legacySnap?.toObjects(
                            AttendanceRecord::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        ).orEmpty()
                    }
                }
                .logFirestoreErrors(uid, OperationType.GET, path)
        )
    }

    /**
     * Fetches an entire month of attendance using grouped /attendance_sessions docs (max 31 reads/month
     * instead of N students × 31 days!). Seamlessly merges legacy individual docs if needed.
     */
    suspend fun fetchTeacherMonthlyAttendance(
        teacherId: String,
        monthKey: String
    ): Result<List<AttendanceRecord>> {
        val path = "attendance_sessions"
        return try {
            requireUserId()
            val startKey = "$monthKey-01"
            val endKey = "$monthKey-31"
            val sessionSnap = db.collection("attendance_sessions")
                .whereEqualTo("teacherId", teacherId)
                .whereGreaterThanOrEqualTo("dateKey", startKey)
                .whereLessThanOrEqualTo("dateKey", endKey)
                .limit(31)
                .get()
                .await()

            val fromSessions = sessionSnap.toObjects(
                AttendanceSessionDoc::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).flatMap { it.toAttendanceRecords() }

            if (fromSessions.isNotEmpty()) {
                return Result.success(fromSessions)
            }

            // Legacy bounded fallback when workspace has not yet migrated to grouped session docs
            val legacySnap = db.collection("attendance")
                .whereEqualTo("teacherId", teacherId)
                .whereGreaterThanOrEqualTo("dateKey", startKey)
                .whereLessThanOrEqualTo("dateKey", endKey)
                .limit(LEGACY_ATTENDANCE_FALLBACK_LIMIT)
                .get()
                .await()
            val legacyItems = legacySnap.toObjects(
                AttendanceRecord::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            )
            Result.success(legacyItems)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    // --- STUDENT ONE-TIME BOUNDED QUERIES (ZERO CONTINUOUS LISTENERS) ---

    suspend fun fetchLinkedStudents(studentUid: String): Result<List<Student>> {
        val path = "students"
        return try {
            val uid = requireUserId()
            require(uid == studentUid) { "Unauthorized linked students query" }
            val snap = db.collection("students")
                .whereEqualTo("studentUid", uid)
                .limit(PORTAL_LINKED_LIMIT)
                .get()
                .await()
            Result.success(
                snap.toObjects(Student::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    .filterNot { it.isDeleted }
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchStudentSubscriptions(studentUid: String): Result<List<Subscription>> {
        val path = "subscriptions"
        return try {
            val uid = requireUserId()
            require(uid == studentUid) { "Unauthorized student subscriptions query" }
            val snap = db.collection("subscriptions")
                .whereEqualTo("studentUid", uid)
                .limit(PORTAL_RECORDS_LIMIT)
                .get()
                .await()
            val list = snap.toObjects(
                Subscription::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.monthKey }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchStudentAttendance(studentUid: String): Result<List<AttendanceRecord>> {
        val path = "attendance"
        return try {
            val uid = requireUserId()
            require(uid == studentUid) { "Unauthorized student attendance query" }
            val snap = db.collection("attendance")
                .whereEqualTo("studentUid", uid)
                .limit(PORTAL_RECORDS_LIMIT)
                .get()
                .await()
            val list = snap.toObjects(
                AttendanceRecord::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.dateKey }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    // --- GUARDIAN / PARENT ONE-TIME BOUNDED QUERIES (STRICT READ-ONLY ISOLATION) ---

    suspend fun fetchGuardianStudents(guardianUid: String): Result<List<Student>> {
        val path = "students"
        return try {
            val uid = requireUserId()
            require(uid == guardianUid) { "Unauthorized guardian students query" }
            val snap = db.collection("students")
                .whereEqualTo("guardianUid", uid)
                .limit(PORTAL_LINKED_LIMIT)
                .get()
                .await()
            Result.success(
                snap.toObjects(Student::class.java, DocumentSnapshot.ServerTimestampBehavior.ESTIMATE)
                    .filterNot { it.isDeleted }
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchGuardianSubscriptions(guardianUid: String): Result<List<Subscription>> {
        val path = "subscriptions"
        return try {
            val uid = requireUserId()
            require(uid == guardianUid) { "Unauthorized guardian subscriptions query" }
            val snap = db.collection("subscriptions")
                .whereEqualTo("guardianUid", uid)
                .limit(PORTAL_RECORDS_LIMIT)
                .get()
                .await()
            val list = snap.toObjects(
                Subscription::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.monthKey }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchGuardianAttendance(guardianUid: String): Result<List<AttendanceRecord>> {
        val path = "attendance"
        return try {
            val uid = requireUserId()
            require(uid == guardianUid) { "Unauthorized guardian attendance query" }
            val snap = db.collection("attendance")
                .whereEqualTo("guardianUid", uid)
                .limit(PORTAL_RECORDS_LIMIT)
                .get()
                .await()
            val list = snap.toObjects(
                AttendanceRecord::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.dateKey }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    // --- STUDENT MANAGEMENT (TEACHER) WITH AES-256-GCM + ATOMIC SUMMARY COUNTERS ---

    // The rules require the workspace's studentsCount to move in the same batch as the student.
    private val workspaceCodes = mutableMapOf<String, String>()

    private suspend fun fetchOwnedWorkspace(teacherId: String): DocumentSnapshot? =
        db.collection("teacher_workspaces")
            .whereEqualTo("ownerUid", teacherId)
            .limit(1)
            .get()
            .await()
            .documents
            .firstOrNull()
            ?.also { workspaceCodes[teacherId] = it.id }

    private fun WriteBatch.moveStudentsCount(workspaceCode: String, studentId: String, delta: Long) {
        update(
            db.collection("teacher_workspaces").document(workspaceCode),
            mapOf(
                "studentsCount" to FieldValue.increment(delta),
                "lastCounterEventId" to studentId,
                "updatedAt" to FieldValue.serverTimestamp()
            )
        )
    }

    suspend fun addStudent(
        teacherId: String? = null,
        teacherName: String,
        subject: String? = null,
        fullName: String,
        gradeLevel: String,
        groupName: String,
        phone: String?,
        guardianPhone: String?,
        monthlyFee: Double,
        notes: String?
    ): Result<Student> {
        var path = "students"
        return try {
            val uid = requireUserId()
            val targetTeacherId = teacherId?.takeIf { it.isNotBlank() } ?: uid
            val cleanName = fullName.trim().take(100)
            val normalizedName = ArabicTextNormalizer.normalizeFullName(cleanName)
            val cleanGrade = gradeLevel.trim().take(60)
            val cleanGroup = groupName.trim().take(60)
            val cleanTeacherName = teacherName.trim().take(80).ifEmpty { "المعلم" }
            val cleanSubject = subject?.trim()?.take(80)?.takeIf { it.isNotEmpty() }
            require(cleanName.isNotEmpty()) { "يرجى إدخال اسم الطالب" }
            require(cleanGrade.isNotEmpty()) { "يرجى إدخال الصف الدراسي" }
            require(cleanGroup.isNotEmpty()) { "يرجى إدخال اسم المجموعة" }
            require(monthlyFee in 0.0..1000000.0) { "قيمة الاشتراك غير صالحة" }

            val secretKey = ensureTeacherEncryptionKey(targetTeacherId)
            val encPhone = WorkspaceCrypto.encryptOrPlain(phone?.trim()?.take(30), secretKey)
            val encGuardianPhone = WorkspaceCrypto.encryptOrPlain(guardianPhone?.trim()?.take(30), secretKey)
            val encNotes = WorkspaceCrypto.encryptOrPlain(notes?.trim()?.take(400), secretKey)

            val studentRef = db.collection("students").document()
            val studentCode = generateCode("STU")
            val guardianCode = generateCode("PAR")
            val studentCodeRef = db.collection("student_codes").document(studentCode)
            val guardianCodeRef = db.collection("guardian_codes").document(guardianCode)
            val summaryRef = db.collection("workspace_summaries").document(targetTeacherId)
            path = studentRef.path
            val workspaceCode = workspaceCodes[targetTeacherId] ?: fetchOwnedWorkspace(targetTeacherId)?.id

            val studentPayload = mapOf(
                "teacherId" to targetTeacherId,
                "teacherName" to cleanTeacherName,
                "subject" to cleanSubject,
                "fullName" to cleanName,
                "normalizedFullName" to normalizedName,
                "gradeLevel" to cleanGrade,
                "groupName" to cleanGroup,
                "phone" to encPhone,
                "guardianPhone" to encGuardianPhone,
                "monthlyFee" to monthlyFee,
                "currency" to "ج.م",
                "joinCode" to studentCode,
                "guardianCode" to guardianCode,
                "status" to StudentStatus.ACTIVE.name,
                "notes" to encNotes,
                "encrypted" to (secretKey != null),
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            val codePayload = mapOf(
                "teacherId" to targetTeacherId,
                "teacherName" to cleanTeacherName,
                "subject" to cleanSubject,
                "studentId" to studentRef.id,
                "gradeLevel" to cleanGrade,
                "groupName" to cleanGroup,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            val summaryPayload = mapOf(
                "teacherId" to targetTeacherId,
                "totalStudents" to FieldValue.increment(1L),
                "activeStudents" to FieldValue.increment(1L),
                "totalExpectedMonthlyFee" to FieldValue.increment(monthlyFee),
                "updatedAt" to FieldValue.serverTimestamp()
            )

            val batch = db.batch()
            batch.set(studentRef, studentPayload)
            batch.set(studentCodeRef, codePayload)
            batch.set(guardianCodeRef, codePayload)
            batch.set(summaryRef, summaryPayload, SetOptions.merge())
            workspaceCode?.let { batch.moveStudentsCount(it, studentRef.id, 1L) }
            batch.commit().await()

            Result.success(
                Student(
                    id = studentRef.id,
                    teacherId = targetTeacherId,
                    teacherName = cleanTeacherName,
                    subject = cleanSubject,
                    fullName = cleanName,
                    normalizedFullName = normalizedName,
                    gradeLevel = cleanGrade,
                    groupName = cleanGroup,
                    phone = phone?.trim()?.take(30)?.takeIf { it.isNotEmpty() },
                    guardianPhone = guardianPhone?.trim()?.take(30)?.takeIf { it.isNotEmpty() },
                    monthlyFee = monthlyFee,
                    currency = "ج.م",
                    joinCode = studentCode,
                    guardianCode = guardianCode,
                    status = StudentStatus.ACTIVE.name,
                    notes = notes?.trim()?.take(400)?.takeIf { it.isNotEmpty() },
                    encrypted = secretKey != null
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun updateStudent(
        student: Student,
        fullName: String,
        gradeLevel: String,
        groupName: String,
        phone: String?,
        guardianPhone: String?,
        monthlyFee: Double,
        notes: String?
    ): Result<Student> {
        val path = "students/${student.id}"
        return try {
            requireUserId()
            val cleanName = fullName.trim().take(100)
            val normalizedName = ArabicTextNormalizer.normalizeFullName(cleanName)
            val cleanGrade = gradeLevel.trim().take(60)
            val cleanGroup = groupName.trim().take(60)
            require(cleanName.isNotEmpty() && cleanGrade.isNotEmpty() && cleanGroup.isNotEmpty()) {
                "يرجى استكمال الحقول المطلوبة"
            }
            require(monthlyFee in 0.0..1000000.0) { "قيمة الاشتراك غير صالحة" }

            val secretKey = ensureTeacherEncryptionKey(student.teacherId)
            val encPhone = WorkspaceCrypto.encryptOrPlain(phone?.trim()?.take(30), secretKey)
            val encGuardianPhone = WorkspaceCrypto.encryptOrPlain(guardianPhone?.trim()?.take(30), secretKey)
            val encNotes = WorkspaceCrypto.encryptOrPlain(notes?.trim()?.take(400), secretKey)

            val updateMap = mutableMapOf<String, Any?>(
                "fullName" to cleanName,
                "normalizedFullName" to normalizedName,
                "gradeLevel" to cleanGrade,
                "groupName" to cleanGroup,
                "phone" to encPhone,
                "guardianPhone" to encGuardianPhone,
                "monthlyFee" to monthlyFee,
                "notes" to encNotes,
                "encrypted" to (secretKey != null),
                "updatedAt" to FieldValue.serverTimestamp()
            )

            val feeDelta = monthlyFee - student.monthlyFee
            val batch = db.batch()
            batch.update(db.collection("students").document(student.id), updateMap)
            if (feeDelta != 0.0) {
                val summaryRef = db.collection("workspace_summaries").document(student.teacherId)
                batch.set(
                    summaryRef,
                    mapOf(
                        "teacherId" to student.teacherId,
                        "totalExpectedMonthlyFee" to FieldValue.increment(feeDelta),
                        "updatedAt" to FieldValue.serverTimestamp()
                    ),
                    SetOptions.merge()
                )
            }
            batch.commit().await()

            Result.success(
                student.copy(
                    fullName = cleanName,
                    normalizedFullName = normalizedName,
                    gradeLevel = cleanGrade,
                    groupName = cleanGroup,
                    phone = phone?.trim()?.take(30)?.takeIf { it.isNotEmpty() },
                    guardianPhone = guardianPhone?.trim()?.take(30)?.takeIf { it.isNotEmpty() },
                    monthlyFee = monthlyFee,
                    notes = notes?.trim()?.take(400)?.takeIf { it.isNotEmpty() },
                    encrypted = secretKey != null
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    suspend fun deleteStudent(student: Student): Result<Unit> {
        val path = "students/${student.id}"
        return try {
            val uid = requireUserId()
            check(student.teacherId == uid) { "غير مصرح بحذف هذا الطالب" }
            val summaryRef = db.collection("workspace_summaries").document(student.teacherId)
            // Read fresh: the rules reject a counter that would drop below zero.
            val workspace = fetchOwnedWorkspace(student.teacherId)
            val batch = db.batch()
            batch.update(
                db.collection("students").document(student.id),
                mapOf(
                    "isDeleted" to true,
                    "deletedAt" to FieldValue.serverTimestamp(),
                    "status" to StudentStatus.INACTIVE.name,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            )
            if (workspace != null && (workspace.getLong("studentsCount") ?: 0L) > 0L) {
                batch.moveStudentsCount(workspace.id, student.id, -1L)
            }
            if (student.joinCode.isNotBlank()) {
                batch.delete(db.collection("student_codes").document(student.joinCode))
            }
            if (!student.guardianCode.isNullOrBlank()) {
                batch.delete(db.collection("guardian_codes").document(student.guardianCode))
            }
            batch.set(
                summaryRef,
                mapOf(
                    "teacherId" to student.teacherId,
                    "totalStudents" to FieldValue.increment(-1L),
                    "activeStudents" to FieldValue.increment(-1L),
                    "totalExpectedMonthlyFee" to FieldValue.increment(-student.monthlyFee),
                    "updatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            )
            batch.commit().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    // --- STUDENT & GUARDIAN ATOMIC LINKING ---

    suspend fun linkStudentByCode(rawCode: String): Result<String> {
        val code = rawCode.trim().uppercase()
        var path = "student_codes/$code"
        return try {
            val uid = requireUserId()
            require(code.length in 4..20 && code.matches(Regex("^[A-Z0-9\\-]+$"))) {
                "صيغة الكود غير صحيحة، مثال: STU-7K2M"
            }
            val codeRef = db.collection("student_codes").document(code)
            val codeSnap = codeRef.get().await()
            if (!codeSnap.exists()) {
                return Result.failure(IllegalArgumentException("لم يتم العثور على كود طالب مطابق."))
            }
            val codeData = codeSnap.toObject(
                StudentCode::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.failure(IllegalStateException("تعذر قراءة بيانات الكود."))

            if (!codeData.claimedByUid.isNullOrBlank()) {
                return if (codeData.claimedByUid == uid) {
                    Result.success("تم ربط حسابك بهذا الكود مسبقاً.")
                } else {
                    Result.failure(IllegalStateException("هذا الكود مرتبط بحساب طالب آخر بالفعل."))
                }
            }

            val studentRef = db.collection("students").document(codeData.studentId)
            path = studentRef.path

            val batch = db.batch()
            batch.update(
                codeRef,
                mapOf("claimedByUid" to uid, "updatedAt" to FieldValue.serverTimestamp())
            )
            batch.update(
                studentRef,
                mapOf("studentUid" to uid, "updatedAt" to FieldValue.serverTimestamp())
            )
            batch.commit().await()
            Result.success("تم ربط حساب الطالب بنجاح مع أستاذ ${codeData.teacherName}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun linkGuardianByCode(rawCode: String): Result<String> {
        val code = rawCode.trim().uppercase()
        var path = "guardian_codes/$code"
        return try {
            val uid = requireUserId()
            require(code.length in 4..20 && code.matches(Regex("^[A-Z0-9\\-]+$"))) {
                "صيغة كود ولي الأمر غير صحيحة، مثال: PAR-9N3P"
            }
            val codeRef = db.collection("guardian_codes").document(code)
            val codeSnap = codeRef.get().await()
            if (!codeSnap.exists()) {
                return Result.failure(IllegalArgumentException("لم يتم العثور على كود ولي أمر مطابق."))
            }
            val codeData = codeSnap.toObject(
                StudentCode::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.failure(IllegalStateException("تعذر قراءة بيانات الكود."))

            if (!codeData.claimedByUid.isNullOrBlank()) {
                return if (codeData.claimedByUid == uid) {
                    Result.success("تم ربط حساب ولي الأمر بهذا الكود مسبقاً.")
                } else {
                    Result.failure(IllegalStateException("هذا الكود مرتبط بحساب ولي أمر آخر بالفعل."))
                }
            }

            val studentRef = db.collection("students").document(codeData.studentId)
            path = studentRef.path

            val batch = db.batch()
            batch.update(
                codeRef,
                mapOf("claimedByUid" to uid, "updatedAt" to FieldValue.serverTimestamp())
            )
            batch.update(
                studentRef,
                mapOf("guardianUid" to uid, "updatedAt" to FieldValue.serverTimestamp())
            )
            batch.commit().await()
            Result.success("تم ربط حساب ولي الأمر بنجاح لمتابعة الطالب مع أستاذ ${codeData.teacherName}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun syncLinkedStudentRecords(
        student: Student,
        subscriptions: List<Subscription>,
        attendance: List<AttendanceRecord>
    ): Result<Unit> {
        val linkedStudentUid = student.studentUid?.takeIf { it.isNotBlank() }
        val linkedGuardianUid = student.guardianUid?.takeIf { it.isNotBlank() }
        if (linkedStudentUid == null && linkedGuardianUid == null) return Result.success(Unit)
        return try {
            val uid = requireUserId()
            if (student.teacherId != uid) return Result.success(Unit)

            val subsToSync = subscriptions.filter { sub ->
                sub.studentId == student.id &&
                    ((linkedStudentUid != null && sub.studentUid != linkedStudentUid) ||
                        (linkedGuardianUid != null && sub.guardianUid != linkedGuardianUid))
            }
            val attToSync = attendance.filter { att ->
                att.studentId == student.id &&
                    ((linkedStudentUid != null && att.studentUid != linkedStudentUid) ||
                        (linkedGuardianUid != null && att.guardianUid != linkedGuardianUid))
            }
            if (subsToSync.isEmpty() && attToSync.isEmpty()) return Result.success(Unit)

            val batch = db.batch()
            subsToSync.take(150).forEach { sub ->
                val updates = mutableMapOf<String, Any>(
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                linkedStudentUid?.let { updates["studentUid"] = it }
                linkedGuardianUid?.let { updates["guardianUid"] = it }
                batch.update(db.collection("subscriptions").document(sub.id), updates)
            }
            attToSync.take(150).forEach { att ->
                val updates = mutableMapOf<String, Any>(
                    "updatedAt" to FieldValue.serverTimestamp()
                )
                linkedStudentUid?.let { updates["studentUid"] = it }
                linkedGuardianUid?.let { updates["guardianUid"] = it }
                batch.update(db.collection("attendance").document(att.id), updates)
            }
            batch.commit().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, "students/${student.id}/sync")
            Result.failure(e)
        }
    }

    // --- SUBSCRIPTIONS WITH ATOMIC REVENUE COUNTER UPDATE ---

    suspend fun saveSubscriptionPayment(
        student: Student,
        monthKey: String,
        paidAmount: Double,
        paymentMethod: PaymentMethod,
        paidDateLabel: String?,
        notes: String?,
        existingSubscription: Subscription?
    ): Result<Subscription> {
        val docId = "${student.id}_$monthKey"
        val path = "subscriptions/$docId"
        return try {
            requireUserId()
            require(paidAmount in 0.0..1000000.0) { "المبلغ المدفوع غير صالح" }

            val expected = student.monthlyFee.coerceAtLeast(0.0)
            val status = when {
                paidAmount <= 0.0 -> SubscriptionStatus.UNPAID
                paidAmount >= expected && expected > 0.0 -> SubscriptionStatus.PAID
                paidAmount > 0.0 && expected == 0.0 -> SubscriptionStatus.PAID
                else -> SubscriptionStatus.PARTIAL
            }
            val cleanNotes = notes?.trim()?.take(300)?.takeIf { it.isNotEmpty() }
            val resolvedPaidDate = if (paidAmount > 0.0) {
                paidDateLabel?.trim()?.take(30)?.takeIf { it.isNotEmpty() }
                    ?: ArabicDateHelper.todayShortDate()
            } else {
                null
            }
            // firestore.rules:1231 forbids direct client writes to subscriptions/{id}.
            // Always route payments through the payCharge Cloud Function (europe-west2).
            val discount = (expected - paidAmount).coerceAtLeast(0.0).takeIf { paidAmount in 0.01..(expected - 0.01) } ?: 0.0
            val cfResult = CloudFunctionsClient.call(
                "payCharge",
                mapOf(
                    "studentId" to student.id,
                    "monthKey" to monthKey,
                    "amount" to paidAmount,
                    "method" to paymentMethod.name,
                    "paidDate" to (resolvedPaidDate ?: ParityUtils.cairoTodayDateKey()),
                    "discount" to discount,
                    "discountReason" to if (discount > 0.0) "دفع جزئي / خصم" else "",
                    "notes" to cleanNotes.orEmpty()
                )
            )
            val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
            return Result.success(
                Subscription(
                    id = cfResult["chargeId"]?.toString() ?: docId,
                    teacherId = student.teacherId,
                    studentId = student.id,
                    studentName = student.fullName,
                    groupName = student.groupName,
                    monthKey = monthKey,
                    monthLabel = monthLabel,
                    amount = expected,
                    paidAmount = paidAmount,
                    status = if (paidAmount > 0.0) SubscriptionStatus.PAID.name else SubscriptionStatus.UNPAID.name,
                    paymentMethod = paymentMethod.name,
                    paidDateLabel = cfResult["paidDate"]?.toString() ?: resolvedPaidDate,
                    notes = cleanNotes,
                    currency = student.currency
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    @Suppress("unused")
    private suspend fun legacyUnusedBatchPlaceholder(
        student: Student,
        monthKey: String,
        paidAmount: Double,
        paymentMethod: PaymentMethod,
        paidDateLabel: String?,
        notes: String?,
        existingSubscription: Subscription?
    ): Result<Subscription> {
        val docId = "${student.id}_$monthKey"
        val path = "subscriptions/$docId"
        return try {
            val expected = student.monthlyFee.coerceAtLeast(0.0)
            val status = SubscriptionStatus.PAID
            val cleanNotes = notes?.trim()?.take(300)?.takeIf { it.isNotEmpty() }
            val resolvedPaidDate = paidDateLabel?.trim()?.take(30)?.takeIf { it.isNotEmpty() }
                ?: ArabicDateHelper.todayShortDate()
            val docRef = db.collection("subscriptions").document(docId)
            val summaryRef = db.collection("workspace_summaries").document(student.teacherId)
            val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
            val batch = db.batch()
            if (existingSubscription != null) {
                val updateMap = mutableMapOf<String, Any?>(
                    "studentName" to student.fullName,
                    "groupName" to student.groupName,
                    "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "monthLabel" to monthLabel,
                    "amount" to expected,
                    "paidAmount" to paidAmount,
                    "currency" to student.currency,
                    "status" to status.name,
                    "paymentMethod" to paymentMethod.name,
                    "paidDateLabel" to resolvedPaidDate,
                    "notes" to cleanNotes,
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                batch.update(docRef, updateMap)
            } else {
                val createMap = mapOf(
                    "teacherId" to student.teacherId,
                    "studentId" to student.id,
                    "studentName" to student.fullName,
                    "groupName" to student.groupName,
                    "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "monthKey" to monthKey,
                    "monthLabel" to monthLabel,
                    "amount" to expected,
                    "paidAmount" to paidAmount,
                    "currency" to student.currency,
                    "status" to status.name,
                    "paymentMethod" to paymentMethod.name,
                    "paidDateLabel" to resolvedPaidDate,
                    "notes" to cleanNotes,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                batch.set(docRef, createMap)
            }

            // Atomically update current-month revenue counter on workspace_summaries/{teacherId}
            if (monthKey == ArabicDateHelper.currentMonthKey()) {
                val revenueDelta = paidAmount - (existingSubscription?.paidAmount ?: 0.0)
                if (revenueDelta != 0.0) {
                    batch.set(
                        summaryRef,
                        mapOf(
                            "teacherId" to student.teacherId,
                            "currentMonthKey" to monthKey,
                            "monthlyCollectedRevenue" to FieldValue.increment(revenueDelta),
                            "updatedAt" to FieldValue.serverTimestamp()
                        ),
                        SetOptions.merge()
                    )
                }
            }

            batch.commit().await()

            Result.success(
                Subscription(
                    id = docId,
                    teacherId = student.teacherId,
                    studentId = student.id,
                    studentName = student.fullName,
                    groupName = student.groupName,
                    studentUid = student.studentUid,
                    guardianUid = student.guardianUid,
                    monthKey = monthKey,
                    monthLabel = monthLabel,
                    amount = expected,
                    paidAmount = paidAmount,
                    currency = student.currency,
                    status = status.name,
                    paymentMethod = paymentMethod.name,
                    paidDateLabel = resolvedPaidDate,
                    notes = cleanNotes
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    // --- ATTENDANCE & DEPARTURE: GROUPED SESSION DOC (1 READ/CLASS) + STUDENT ISOLATION ---

    suspend fun recordTeacherAttendance(
        student: Student,
        dateKey: String,
        status: AttendanceStatus,
        existingRecord: AttendanceRecord?,
        notes: String? = existingRecord?.notes,
        recordedBy: RecordedBy = RecordedBy.TEACHER,
        onSyncRejected: ((studentName: String, error: Exception) -> Unit)? = null
    ): Result<AttendanceRecord> {
        val docId = "${student.id}_$dateKey"
        val sessionId = "${student.teacherId}_$dateKey"
        val path = "attendance_sessions/$sessionId"
        return try {
            val uid = requireUserId()
            val nowMs = System.currentTimeMillis()
            val nowTime = ArabicDateHelper.currentTimeLabel()
            val checkInEpochMs = when (status) {
                AttendanceStatus.PRESENT, AttendanceStatus.LATE ->
                    existingRecord?.checkInEpochMs
                        ?: existingRecord?.updatedAt?.toDate()?.time
                        ?: existingRecord?.createdAt?.toDate()?.time
                        ?: nowMs
                AttendanceStatus.ABSENT, AttendanceStatus.EXCUSED -> null
            }
            val checkInTime = when (status) {
                AttendanceStatus.PRESENT, AttendanceStatus.LATE ->
                    existingRecord?.checkInTime?.takeIf { it.isNotBlank() } ?: nowTime
                AttendanceStatus.ABSENT, AttendanceStatus.EXCUSED -> null
            }
            val checkOutTime = if (status == AttendanceStatus.ABSENT || status == AttendanceStatus.EXCUSED) {
                null
            } else {
                existingRecord?.checkOutTime
            }
            val cleanNotes = notes?.trim()?.take(300)?.takeIf { it.isNotEmpty() }
            val sessionRef = db.collection("attendance_sessions").document(sessionId)
            val individualRef = db.collection("attendance").document(docId)
            val summaryRef = db.collection("workspace_summaries").document(student.teacherId)

            val sessionEntry = mutableMapOf<String, Any?>(
                "studentName" to student.fullName,
                "groupName" to student.groupName,
                "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                "status" to status.name,
                "checkInTime" to checkInTime,
                "checkOutTime" to checkOutTime,
                "recordedBy" to recordedBy.name,
                "notes" to cleanNotes
            )

            val batch = db.batch()
            // 1) Update grouped session document (1 read for the entire teacher/assistant class!)
            batch.set(
                sessionRef,
                mapOf(
                    "teacherId" to student.teacherId,
                    "dateKey" to dateKey,
                    "entries" to mapOf(student.id to sessionEntry),
                    "updatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            )

            // 2) Keep individual record synced for Student/Guardian portals when linked (or if record already existed)
            if (student.linked || student.guardianLinked || existingRecord != null) {
                val individualPayload = mapOf(
                    "teacherId" to student.teacherId,
                    "studentId" to student.id,
                    "studentName" to student.fullName,
                    "groupName" to student.groupName,
                    "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "dateKey" to dateKey,
                    "status" to status.name,
                    "checkInTime" to checkInTime,
                    "checkOutTime" to checkOutTime,
                    "recordedBy" to recordedBy.name,
                    "notes" to cleanNotes,
                    "createdAt" to (existingRecord?.createdAt ?: FieldValue.serverTimestamp()),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                batch.set(individualRef, individualPayload)
            }

            // 3) Atomic daily counter delta on workspace_summaries/{teacherId}
            if (dateKey == ArabicDateHelper.todayDateKey()) {
                val prevPresent = existingRecord?.statusEnum == AttendanceStatus.PRESENT ||
                    existingRecord?.statusEnum == AttendanceStatus.LATE
                val nowPresent = status == AttendanceStatus.PRESENT || status == AttendanceStatus.LATE
                val prevAbsent = existingRecord?.statusEnum == AttendanceStatus.ABSENT
                val nowAbsent = status == AttendanceStatus.ABSENT

                val presentDelta = (if (nowPresent) 1L else 0L) - (if (prevPresent) 1L else 0L)
                val absentDelta = (if (nowAbsent) 1L else 0L) - (if (prevAbsent) 1L else 0L)

                if (presentDelta != 0L || absentDelta != 0L) {
                    val summaryUpdate = mutableMapOf<String, Any>(
                        "teacherId" to student.teacherId,
                        "lastAttendanceDateKey" to dateKey,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                    if (presentDelta != 0L) summaryUpdate["todayPresentCount"] = FieldValue.increment(presentDelta)
                    if (absentDelta != 0L) summaryUpdate["todayAbsentCount"] = FieldValue.increment(absentDelta)
                    batch.set(summaryRef, summaryUpdate, SetOptions.merge())
                }
            }

            // Persist lightweight pending log BEFORE commit so process death never drops a rejected write.
            val appCtx = runCatching { db.app.applicationContext }.getOrNull()
            if (appCtx != null) {
                com.nexora.edu.util.PendingAttendanceLog.add(
                    appCtx,
                    com.nexora.edu.util.PendingAttendanceItem(
                        userId = uid,
                        teacherId = student.teacherId,
                        recordId = docId,
                        studentId = student.id,
                        studentName = student.fullName,
                        dateKey = dateKey,
                        status = status.name,
                        type = "ATTENDANCE",
                        createdAtMs = nowMs
                    )
                )
            }

            // Queue write locally immediately so airplane mode confirms in < 100ms instead of hanging.
            // Firestore persists the batch and syncs automatically upon reconnect.
            batch.commit()
                .addOnSuccessListener {
                    if (appCtx != null) {
                        com.nexora.edu.util.PendingAttendanceLog.remove(appCtx, docId, "ATTENDANCE")
                    }
                }
                .addOnFailureListener { err ->
                    handleFirestoreError(err, OperationType.WRITE, path)
                    com.nexora.edu.util.CrashReporter.recordWriteError("attendance_sessions", "recordAttendance", err)
                    onSyncRejected?.invoke(student.fullName, err)
                }

            Result.success(
                AttendanceRecord(
                    id = docId,
                    teacherId = student.teacherId,
                    studentId = student.id,
                    studentName = student.fullName,
                    groupName = student.groupName,
                    studentUid = student.studentUid,
                    guardianUid = student.guardianUid,
                    dateKey = dateKey,
                    status = status.name,
                    checkInTime = checkInTime,
                    checkOutTime = checkOutTime,
                    recordedBy = recordedBy.name,
                    notes = cleanNotes,
                    hasPendingWrites = true,
                    checkInEpochMs = checkInEpochMs
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun recordTeacherCheckOut(
        student: Student,
        dateKey: String,
        existingRecord: AttendanceRecord?,
        recordedBy: RecordedBy = RecordedBy.TEACHER,
        onSyncRejected: ((studentName: String, error: Exception) -> Unit)? = null
    ): Result<AttendanceRecord> {
        val docId = "${student.id}_$dateKey"
        val sessionId = "${student.teacherId}_$dateKey"
        val path = "attendance_sessions/$sessionId"
        return try {
            val uid = requireUserId()
            val nowMs = System.currentTimeMillis()
            val nowTime = ArabicDateHelper.currentTimeLabel()
            val resolvedCheckIn = existingRecord?.checkInTime?.takeIf { it.isNotBlank() } ?: nowTime
            val resolvedStatus = existingRecord?.status ?: AttendanceStatus.PRESENT.name

            val sessionRef = db.collection("attendance_sessions").document(sessionId)
            val individualRef = db.collection("attendance").document(docId)

            val sessionEntry = mapOf(
                "studentName" to student.fullName,
                "groupName" to student.groupName,
                "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                "status" to resolvedStatus,
                "checkInTime" to resolvedCheckIn,
                "checkOutTime" to nowTime,
                "recordedBy" to (existingRecord?.recordedBy ?: recordedBy.name),
                "notes" to existingRecord?.notes
            )

            val batch = db.batch()
            batch.set(
                sessionRef,
                mapOf(
                    "teacherId" to student.teacherId,
                    "dateKey" to dateKey,
                    "entries" to mapOf(student.id to sessionEntry),
                    "updatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            )
            if (student.linked || student.guardianLinked || existingRecord != null) {
                val individualPayload = mapOf(
                    "teacherId" to student.teacherId,
                    "studentId" to student.id,
                    "studentName" to student.fullName,
                    "groupName" to student.groupName,
                    "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "dateKey" to dateKey,
                    "status" to resolvedStatus,
                    "checkInTime" to resolvedCheckIn,
                    "checkOutTime" to nowTime,
                    "recordedBy" to (existingRecord?.recordedBy ?: recordedBy.name),
                    "notes" to existingRecord?.notes,
                    "createdAt" to (existingRecord?.createdAt ?: FieldValue.serverTimestamp()),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                batch.set(individualRef, individualPayload)
            }
            val appCtx = runCatching { db.app.applicationContext }.getOrNull()
            if (appCtx != null) {
                com.nexora.edu.util.PendingAttendanceLog.add(
                    appCtx,
                    com.nexora.edu.util.PendingAttendanceItem(
                        userId = uid,
                        teacherId = student.teacherId,
                        recordId = docId,
                        studentId = student.id,
                        studentName = student.fullName,
                        dateKey = dateKey,
                        status = resolvedStatus,
                        type = "CHECKOUT",
                        createdAtMs = nowMs
                    )
                )
            }
            batch.commit()
                .addOnSuccessListener {
                    if (appCtx != null) {
                        com.nexora.edu.util.PendingAttendanceLog.remove(appCtx, docId, "CHECKOUT")
                    }
                }
                .addOnFailureListener { err ->
                    handleFirestoreError(err, OperationType.UPDATE, path)
                    com.nexora.edu.util.CrashReporter.recordWriteError("attendance_sessions", "recordCheckOut", err)
                    onSyncRejected?.invoke(student.fullName, err)
                }

            Result.success(
                AttendanceRecord(
                    id = docId,
                    teacherId = student.teacherId,
                    studentId = student.id,
                    studentName = student.fullName,
                    groupName = student.groupName,
                    studentUid = student.studentUid,
                    guardianUid = student.guardianUid,
                    dateKey = dateKey,
                    status = resolvedStatus,
                    checkInTime = resolvedCheckIn,
                    checkOutTime = nowTime,
                    recordedBy = existingRecord?.recordedBy ?: recordedBy.name,
                    notes = existingRecord?.notes,
                    hasPendingWrites = true,
                    checkInEpochMs = existingRecord?.checkInEpochMs
                        ?: existingRecord?.updatedAt?.toDate()?.time
                        ?: existingRecord?.createdAt?.toDate()?.time
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    /**
     * Marks all unmarked students present in ONE grouped session document write
     * (plus individual writes ONLY for linked students/guardians so unlinked students cost 0 extra writes!).
     */
    suspend fun markAllPresentForDate(
        students: List<Student>,
        dateKey: String,
        existingMap: Map<String, AttendanceRecord>,
        recordedBy: RecordedBy = RecordedBy.TEACHER
    ): Result<Int> {
        return try {
            requireUserId()
            val nowTime = ArabicDateHelper.currentTimeLabel()
            val unmarked = students.filter { it.id !in existingMap }.take(400)
            if (unmarked.isEmpty()) return Result.success(0)

            val teacherId = unmarked.first().teacherId
            val sessionId = "${teacherId}_$dateKey"
            val sessionRef = db.collection("attendance_sessions").document(sessionId)
            val summaryRef = db.collection("workspace_summaries").document(teacherId)

            val entriesMap = unmarked.associate { student ->
                student.id to mapOf(
                    "studentName" to student.fullName,
                    "groupName" to student.groupName,
                    "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "status" to AttendanceStatus.PRESENT.name,
                    "checkInTime" to nowTime,
                    "recordedBy" to recordedBy.name
                )
            }

            val batch = db.batch()
            // 1 single grouped write for the entire class!
            batch.set(
                sessionRef,
                mapOf(
                    "teacherId" to teacherId,
                    "dateKey" to dateKey,
                    "entries" to entriesMap,
                    "updatedAt" to FieldValue.serverTimestamp()
                ),
                SetOptions.merge()
            )

            // Sync individual docs ONLY for students who actually linked their app / guardian app
            unmarked.filter { it.linked || it.guardianLinked }.forEach { student ->
                val docId = "${student.id}_$dateKey"
                val ref = db.collection("attendance").document(docId)
                val payload = mapOf(
                    "teacherId" to student.teacherId,
                    "studentId" to student.id,
                    "studentName" to student.fullName,
                    "groupName" to student.groupName,
                    "studentUid" to student.studentUid?.takeIf { it.isNotBlank() },
                    "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                    "dateKey" to dateKey,
                    "status" to AttendanceStatus.PRESENT.name,
                    "checkInTime" to nowTime,
                    "recordedBy" to recordedBy.name,
                    "createdAt" to FieldValue.serverTimestamp(),
                    "updatedAt" to FieldValue.serverTimestamp()
                ).filterValues { it != null } as Map<String, Any>
                batch.set(ref, payload)
            }

            if (dateKey == ArabicDateHelper.todayDateKey()) {
                batch.set(
                    summaryRef,
                    mapOf(
                        "teacherId" to teacherId,
                        "lastAttendanceDateKey" to dateKey,
                        "todayPresentCount" to FieldValue.increment(unmarked.size.toLong()),
                        "updatedAt" to FieldValue.serverTimestamp()
                    ),
                    SetOptions.merge()
                )
            }

            batch.commit().await()
            Result.success(unmarked.size)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, "attendance_sessions/batch/$dateKey")
            Result.failure(e)
        }
    }

    // --- STUDENT SELF CHECK-IN & CHECK-OUT ---

    suspend fun studentSelfCheckIn(student: Student, dateKey: String): Result<Unit> {
        val docId = "${student.id}_$dateKey"
        val path = "attendance/$docId"
        return try {
            val uid = requireUserId()
            check(student.studentUid == uid) { "غير مصرح بتسجيل الحضور لهذا الملف" }
            val nowTime = ArabicDateHelper.currentTimeLabel()
            val payload = mapOf(
                "teacherId" to student.teacherId,
                "studentId" to student.id,
                "studentName" to student.fullName,
                "groupName" to student.groupName,
                "studentUid" to uid,
                "guardianUid" to student.guardianUid?.takeIf { it.isNotBlank() },
                "dateKey" to dateKey,
                "status" to AttendanceStatus.PRESENT.name,
                "checkInTime" to nowTime,
                "recordedBy" to RecordedBy.STUDENT.name,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>
            db.collection("attendance").document(docId).set(payload).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun studentSelfCheckOut(record: AttendanceRecord): Result<Unit> {
        val path = "attendance/${record.id}"
        return try {
            val uid = requireUserId()
            check(record.studentUid == uid) { "غير مصرح بتسجيل الانصراف لهذا السجل" }
            val nowTime = ArabicDateHelper.currentTimeLabel()
            db.collection("attendance").document(record.id).update(
                mapOf(
                    "checkOutTime" to nowTime,
                    "updatedAt" to FieldValue.serverTimestamp()
                )
            ).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    companion object {
        const val DEFAULT_PAGE_SIZE = 25L
        const val STUDENTS_PAGE_SIZE = 25L
        const val SUBSCRIPTIONS_PAGE_SIZE = 50L
        const val PORTAL_LINKED_LIMIT = 15L
        const val PORTAL_RECORDS_LIMIT = 50L
        const val LEGACY_ATTENDANCE_FALLBACK_LIMIT = 200L
    }
}
