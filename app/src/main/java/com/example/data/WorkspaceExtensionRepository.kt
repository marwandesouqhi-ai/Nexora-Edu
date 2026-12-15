package com.example.data

import com.google.firebase.Firebase
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.auth.auth
import com.google.firebase.firestore.DocumentSnapshot
import com.google.firebase.firestore.FieldValue
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.FirebaseFirestoreException
import com.google.firebase.firestore.Query
import com.google.firebase.firestore.snapshots
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.tasks.await
import java.security.SecureRandom

class WorkspaceExtensionRepository(
    private val db: FirebaseFirestore,
    private val auth: FirebaseAuth = Firebase.auth
) {
    private fun requireUserId(): String {
        return auth.currentUser?.uid
            ?: throw IllegalStateException("يجب تسجيل الدخول بحساب Google أولاً.")
    }

    private fun generateCode(prefix: String): String {
        val chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val random = SecureRandom()
        val suffix = (1..5).map { chars[random.nextInt(chars.length)] }.joinToString("")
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

    // --- ASSISTANT INVITES & STAFF RBAC ---

    /**
     * Single-document live listener for the signed-in assistant's RBAC flags (1 read)
     * so permission revocations take effect immediately.
     */
    fun observeMyStaffAccess(assistantUid: String): Flow<StaffAccess?> = flow {
        val uid = requireUserId()
        require(uid == assistantUid) { "Unauthorized staff access observation" }
        val path = "staff_access/$uid"
        emitAll(
            db.collection("staff_access").document(uid)
                .snapshots()
                .map { snap ->
                    if (snap.exists()) {
                        snap.toObject(
                            StaffAccess::class.java,
                            DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                        )
                    } else null
                }
                .logFirestoreErrors(uid, OperationType.GET, path)
        )
    }

    suspend fun fetchTeacherAssistantInvites(
        teacherId: String,
        limitCount: Long = DEFAULT_LIMIT
    ): Result<List<AssistantInvite>> {
        val path = "assistant_codes"
        return try {
            requireUserId()
            val snap = db.collection("assistant_codes")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                AssistantInvite::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchTeacherStaff(
        teacherId: String,
        limitCount: Long = DEFAULT_LIMIT
    ): Result<List<StaffAccess>> {
        val path = "staff_access"
        return try {
            requireUserId()
            val snap = db.collection("staff_access")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                StaffAccess::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun createAssistantInvite(
        teacherId: String,
        teacherName: String,
        assistantName: String,
        assistantPhone: String?,
        canScanQr: Boolean,
        canManageStudents: Boolean,
        canManageSubscriptions: Boolean,
        canSendGroupMessages: Boolean
    ): Result<AssistantInvite> {
        var path = "assistant_codes"
        return try {
            requireUserId()
            val cleanName = assistantName.trim().take(80)
            val cleanPhone = assistantPhone?.trim()?.take(30)?.takeIf { it.isNotEmpty() }
            val cleanTeacherName = teacherName.trim().take(80).ifEmpty { "المعلم" }
            require(cleanName.isNotEmpty()) { "يرجى إدخال اسم المساعد" }

            val code = generateCode("AST")
            val docRef = db.collection("assistant_codes").document(code)
            path = docRef.path

            val payload = mapOf(
                "teacherId" to teacherId,
                "teacherName" to cleanTeacherName,
                "assistantName" to cleanName,
                "assistantPhone" to cleanPhone,
                "assistantCode" to code,
                "canScanQr" to canScanQr,
                "canManageStudents" to canManageStudents,
                "canManageSubscriptions" to canManageSubscriptions,
                "canSendGroupMessages" to canSendGroupMessages,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                AssistantInvite(
                    id = code,
                    teacherId = teacherId,
                    teacherName = cleanTeacherName,
                    assistantName = cleanName,
                    assistantPhone = cleanPhone,
                    assistantCode = code,
                    canScanQr = canScanQr,
                    canManageStudents = canManageStudents,
                    canManageSubscriptions = canManageSubscriptions,
                    canSendGroupMessages = canSendGroupMessages
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun claimAssistantInvite(rawCode: String): Result<StaffAccess> {
        val code = rawCode.trim().uppercase()
        var path = "assistant_codes/$code"
        return try {
            val uid = requireUserId()
            require(code.length in 4..20 && code.matches(Regex("^[A-Z0-9\\-]+$"))) {
                "صيغة كود المساعد غير صحيحة، مثال: AST-7K2M9"
            }
            val codeRef = db.collection("assistant_codes").document(code)
            val snap = codeRef.get().await()
            if (!snap.exists()) {
                return Result.failure(IllegalArgumentException("لم يتم العثور على كود مساعد مطابق."))
            }
            val invite = snap.toObject(
                AssistantInvite::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ) ?: return Result.failure(IllegalStateException("تعذر قراءة بيانات كود المساعد."))

            if (!invite.claimedByUid.isNullOrBlank()) {
                if (invite.claimedByUid == uid) {
                    val staffSnap = db.collection("staff_access").document(uid).get().await()
                    val existingStaff = staffSnap.toObject(
                        StaffAccess::class.java,
                        DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
                    )
                    if (existingStaff != null) return Result.success(existingStaff)
                }
                return Result.failure(IllegalStateException("هذا الكود تم تفعيله بالفعل من حساب آخر."))
            }

            val staffRef = db.collection("staff_access").document(uid)
            val userRef = db.collection("users").document(uid)
            val userSnap = userRef.get().await()
            path = staffRef.path

            val staffPayload = mapOf(
                "assistantUid" to uid,
                "teacherId" to invite.teacherId,
                "teacherName" to invite.teacherName,
                "assistantName" to invite.assistantName,
                "assistantPhone" to invite.assistantPhone,
                "assistantCode" to invite.assistantCode,
                "active" to true,
                "canScanQr" to invite.canScanQr,
                "canManageStudents" to invite.canManageStudents,
                "canManageSubscriptions" to invite.canManageSubscriptions,
                "canSendGroupMessages" to invite.canSendGroupMessages,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            val batch = db.batch()
            batch.update(
                codeRef,
                mapOf("claimedByUid" to uid, "updatedAt" to FieldValue.serverTimestamp())
            )
            batch.set(staffRef, staffPayload)
            if (userSnap.exists()) {
                batch.update(
                    userRef,
                    mapOf(
                        "displayName" to invite.assistantName,
                        "accountMode" to AccountMode.ASSISTANT.name,
                        "webPortalAllowed" to true,
                        "assignedTeacherId" to invite.teacherId,
                        "assignedTeacherName" to invite.teacherName,
                        "assistantCode" to invite.assistantCode,
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            } else {
                batch.set(
                    userRef,
                    mapOf(
                        "userId" to uid,
                        "displayName" to invite.assistantName,
                        "accountMode" to AccountMode.ASSISTANT.name,
                        "webPortalAllowed" to true,
                        "assignedTeacherId" to invite.teacherId,
                        "assignedTeacherName" to invite.teacherName,
                        "assistantCode" to invite.assistantCode,
                        "createdAt" to FieldValue.serverTimestamp(),
                        "updatedAt" to FieldValue.serverTimestamp()
                    )
                )
            }
            batch.commit().await()

            Result.success(
                StaffAccess(
                    id = uid,
                    assistantUid = uid,
                    teacherId = invite.teacherId,
                    teacherName = invite.teacherName,
                    assistantName = invite.assistantName,
                    assistantPhone = invite.assistantPhone,
                    assistantCode = invite.assistantCode,
                    active = true,
                    canScanQr = invite.canScanQr,
                    canManageStudents = invite.canManageStudents,
                    canManageSubscriptions = invite.canManageSubscriptions,
                    canSendGroupMessages = invite.canSendGroupMessages
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.WRITE, path)
            Result.failure(e)
        }
    }

    suspend fun updateStaffPermissions(
        staff: StaffAccess,
        active: Boolean,
        canScanQr: Boolean,
        canManageStudents: Boolean,
        canManageSubscriptions: Boolean,
        canSendGroupMessages: Boolean
    ): Result<Unit> {
        val path = "staff_access/${staff.assistantUid}"
        return try {
            requireUserId()
            db.collection("staff_access").document(staff.assistantUid).update(
                mapOf(
                    "active" to active,
                    "canScanQr" to canScanQr,
                    "canManageStudents" to canManageStudents,
                    "canManageSubscriptions" to canManageSubscriptions,
                    "canSendGroupMessages" to canSendGroupMessages,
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

    suspend fun deleteAssistantInvite(invite: AssistantInvite): Result<Unit> {
        val path = "assistant_codes/${invite.assistantCode}"
        return try {
            requireUserId()
            db.collection("assistant_codes").document(invite.assistantCode).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    // --- GROUP ANNOUNCEMENTS / BROADCAST MESSAGES (BOUNDED ONE-TIME READS) ---

    suspend fun fetchTeacherAnnouncements(
        teacherId: String,
        limitCount: Long = ANNOUNCEMENTS_LIMIT
    ): Result<List<GroupAnnouncement>> {
        val path = "group_announcements"
        return try {
            requireUserId()
            val snap = db.collection("group_announcements")
                .whereEqualTo("teacherId", teacherId)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                GroupAnnouncement::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchRecipientAnnouncements(
        userUid: String,
        limitCount: Long = ANNOUNCEMENTS_LIMIT
    ): Result<List<GroupAnnouncement>> {
        val path = "group_announcements"
        return try {
            val uid = requireUserId()
            require(uid == userUid) { "Unauthorized announcements query" }
            val snap = db.collection("group_announcements")
                .whereArrayContains("recipientUids", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                GroupAnnouncement::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun sendGroupAnnouncement(
        teacherId: String,
        senderName: String,
        senderRole: String,
        groupName: String,
        gradeLevel: String?,
        title: String,
        body: String,
        studentsInWorkspace: List<Student>
    ): Result<GroupAnnouncement> {
        val docRef = db.collection("group_announcements").document()
        val path = docRef.path
        return try {
            val uid = requireUserId()
            val cleanGroup = groupName.trim().take(60)
            val cleanTitle = title.trim().take(120)
            val cleanBody = body.trim().take(2000)
            require(cleanGroup.isNotEmpty()) { "يرجى اختيار المجموعة المستهدفة" }
            require(cleanTitle.isNotEmpty()) { "يرجى إدخال عنوان الرسالة" }
            require(cleanBody.isNotEmpty()) { "يرجى كتابة نص الرسالة" }

            val targetStudents = if (cleanGroup == "الكل") {
                studentsInWorkspace
            } else {
                studentsInWorkspace.filter { it.groupName == cleanGroup }
            }
            val recipients = buildSet {
                targetStudents.forEach { stu ->
                    stu.studentUid?.takeIf { it.isNotBlank() }?.let { add(it) }
                    stu.guardianUid?.takeIf { it.isNotBlank() }?.let { add(it) }
                }
            }.take(500)

            val cleanSenderName = senderName.trim().take(80).ifEmpty { "المعلم" }
            val cleanGrade = gradeLevel?.trim()?.take(60)?.takeIf { it.isNotEmpty() }

            val payload = mapOf(
                "teacherId" to teacherId,
                "senderUid" to uid,
                "senderName" to cleanSenderName,
                "senderRole" to senderRole,
                "groupName" to cleanGroup,
                "gradeLevel" to cleanGrade,
                "title" to cleanTitle,
                "body" to cleanBody,
                "recipientUids" to recipients,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                GroupAnnouncement(
                    id = docRef.id,
                    teacherId = teacherId,
                    senderUid = uid,
                    senderName = cleanSenderName,
                    senderRole = senderRole,
                    groupName = cleanGroup,
                    gradeLevel = cleanGrade,
                    title = cleanTitle,
                    body = cleanBody,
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

    suspend fun deleteGroupAnnouncement(announcementId: String): Result<Unit> {
        val path = "group_announcements/$announcementId"
        return try {
            requireUserId()
            db.collection("group_announcements").document(announcementId).delete().await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.DELETE, path)
            Result.failure(e)
        }
    }

    // --- TECHNICAL SUPPORT TICKETS (BOUNDED ONE-TIME READS) ---

    suspend fun fetchMySupportTickets(
        userUid: String,
        limitCount: Long = DEFAULT_LIMIT
    ): Result<List<SupportTicket>> {
        val path = "support_tickets"
        return try {
            val uid = requireUserId()
            require(uid == userUid) { "Unauthorized support ticket observation" }
            val snap = db.collection("support_tickets")
                .whereEqualTo("reporterUid", uid)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                SupportTicket::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            ).sortedByDescending { it.createdAt?.seconds ?: 0L }
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun fetchAllSupportTickets(
        limitCount: Long = SUPPORT_OWNER_LIMIT
    ): Result<List<SupportTicket>> {
        val path = "support_tickets"
        return try {
            requireUserId()
            val snap = db.collection("support_tickets")
                .orderBy("createdAt", Query.Direction.DESCENDING)
                .limit(limitCount)
                .get()
                .await()
            val list = snap.toObjects(
                SupportTicket::class.java,
                DocumentSnapshot.ServerTimestampBehavior.ESTIMATE
            )
            Result.success(list)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.LIST, path)
            Result.failure(e)
        }
    }

    suspend fun submitSupportTicket(
        reporterName: String,
        reporterEmail: String,
        reporterRole: AccountMode,
        affiliatedTeacherId: String?,
        affiliatedTeacherName: String?,
        affiliatedStudentName: String?,
        affiliatedGroupName: String?,
        category: SupportCategory,
        subject: String,
        description: String
    ): Result<SupportTicket> {
        val docRef = db.collection("support_tickets").document()
        val path = docRef.path
        return try {
            val uid = requireUserId()
            val cleanSubject = subject.trim().take(120)
            val cleanDesc = description.trim().take(2000)
            require(cleanSubject.isNotEmpty()) { "يرجى كتابة عنوان المشكلة" }
            require(cleanDesc.isNotEmpty()) { "يرجى شرح المشكلة بالتفصيل" }

            val cleanReporter = reporterName.trim().take(80).ifEmpty { "مستخدم فصلي" }
            val cleanEmail = reporterEmail.trim().take(120)
            val cleanAffTeacherId = affiliatedTeacherId?.takeIf { it.isNotBlank() }
            val cleanAffTeacherName = affiliatedTeacherName?.trim()?.take(80)?.takeIf { it.isNotEmpty() }
            val cleanAffStudent = affiliatedStudentName?.trim()?.take(100)?.takeIf { it.isNotEmpty() }
            val cleanAffGroup = affiliatedGroupName?.trim()?.take(60)?.takeIf { it.isNotEmpty() }

            val payload = mapOf(
                "reporterUid" to uid,
                "reporterName" to cleanReporter,
                "reporterEmail" to cleanEmail,
                "reporterRole" to reporterRole.name,
                "affiliatedTeacherId" to cleanAffTeacherId,
                "affiliatedTeacherName" to cleanAffTeacherName,
                "affiliatedStudentName" to cleanAffStudent,
                "affiliatedGroupName" to cleanAffGroup,
                "category" to category.name,
                "subject" to cleanSubject,
                "description" to cleanDesc,
                "status" to SupportStatus.OPEN.name,
                "createdAt" to FieldValue.serverTimestamp(),
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>

            docRef.set(payload).await()
            Result.success(
                SupportTicket(
                    id = docRef.id,
                    reporterUid = uid,
                    reporterName = cleanReporter,
                    reporterEmail = cleanEmail,
                    reporterRole = reporterRole.name,
                    affiliatedTeacherId = cleanAffTeacherId,
                    affiliatedTeacherName = cleanAffTeacherName,
                    affiliatedStudentName = cleanAffStudent,
                    affiliatedGroupName = cleanAffGroup,
                    category = category.name,
                    subject = cleanSubject,
                    description = cleanDesc,
                    status = SupportStatus.OPEN.name
                )
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.CREATE, path)
            Result.failure(e)
        }
    }

    suspend fun replyToSupportTicket(
        ticketId: String,
        newStatus: SupportStatus,
        ownerReply: String
    ): Result<Unit> {
        val path = "support_tickets/$ticketId"
        return try {
            requireUserId()
            val cleanReply = ownerReply.trim().take(2000).takeIf { it.isNotEmpty() }
            val updateMap = mutableMapOf<String, Any?>(
                "status" to newStatus.name,
                "ownerReply" to cleanReply,
                "updatedAt" to FieldValue.serverTimestamp()
            ).filterValues { it != null } as Map<String, Any>
            db.collection("support_tickets").document(ticketId).update(updateMap).await()
            Result.success(Unit)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            handleFirestoreError(e, OperationType.UPDATE, path)
            Result.failure(e)
        }
    }

    companion object {
        const val DEFAULT_LIMIT = 25L
        const val ANNOUNCEMENTS_LIMIT = 30L
        const val SUPPORT_OWNER_LIMIT = 50L
    }
}
