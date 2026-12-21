import { dropStalePortalCards, patchPortalCard, publishPortalCard, removePortalCards } from './portalApi';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  deleteUser,
  inMemoryPersistence,
  initializeAuth,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getCountFromServer,
  getAggregateFromServer,
  getDoc,
  getDocs,
  increment,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  sum,
  where,
  Timestamp,
  type DocumentSnapshot,
  type FieldValue,
} from 'firebase/firestore';
import { setDoc, updateDoc, deleteDoc, writeBatch } from './guardedFirestore';
import { assertInspectionWritable, isInspectionReadOnly } from './guardedFirestore';
import { auth, db, firebaseConfig, FIRESTORE_DATABASE_ID, attachAppCheck } from './firebase';
import { sendAssistantInviteEmail, sendPlanUpgradedEmail } from '../services/emailService';
import {
  decryptIfEncrypted,
  encryptOrPlain,
  generateWorkspaceKeyBase64,
  importWorkspaceKey,
} from './crypto';
import { generateCode, normalizeArabicName, todayDateKey } from './utils';
import type {
  AdminPermissions,
  AdminTeamMember,
  AssistantInviteCode,
  AttendanceSessionDoc,
  AttendanceStatus,
  BroadcastAudience,
  BroadcastMessage,
  ClassSchedule,
  ExamResult,
  GroupAnnouncement,
  PaymentMethod,
  PaymentSettings,
  PlanFeatures,
  PlanRequest,
  PlanRequestMethod,
  PlatformAd,
  PlatformPayment,
  PlatformPlan,
  PlanTier,
  SecurityLog,
  StaffAccess,
  Student,
  StudyMaterial,
  Subscription,
  SupportTicket,
  TeacherExpense,
  TeacherWorkspace,
  UserProfile,
  WorkspaceSummary,
} from '../types/models';
import { userMessage } from '../lib/userMessage';
import { logFirestoreFailure } from './securityLog';

export async function getOrCreateWorkspaceCryptoKey(teacherId: string): Promise<CryptoKey | null> {
  const keyRef = doc(db, 'workspace_keys', teacherId);
  const snap = await getDoc(keyRef);
  if (snap.exists()) {
    const keyMaterial = snap.data().keyMaterial as string | undefined;
    if (keyMaterial) return importWorkspaceKey(keyMaterial);
  }
  if (isInspectionReadOnly()) return null;
  const newKeyB64 = await generateWorkspaceKeyBase64();
  await setDoc(keyRef, {
    teacherId,
    keyMaterial: newKeyB64,
    algorithm: 'AES-256-GCM',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return importWorkspaceKey(newKeyB64);
}

async function findTeacherWorkspaceDoc(teacherId: string): Promise<{
  workspaceCode: string;
  studentsCount: number;
  assistantsCount: number;
} | null> {
  const snap = await getDocs(
    query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))
  );
  if (snap.empty) return null;
  const d = snap.docs[0];
  const data = d.data();
  return {
    workspaceCode: d.id,
    studentsCount:
      typeof data.studentsCount === 'number' && data.studentsCount >= 0 ? data.studentsCount : 0,
    assistantsCount:
      typeof data.assistantsCount === 'number' && data.assistantsCount >= 0
        ? data.assistantsCount
        : 0,
  };
}

export async function fetchWorkspaceSummary(teacherId: string): Promise<WorkspaceSummary | null> {
  const snap = await getDoc(doc(db, 'workspace_summaries', teacherId));
  if (!snap.exists()) return null;
  return snap.data() as WorkspaceSummary;
}

/** Students of a workspace, excluding soft-deleted ones (older docs have no isDeleted field). */
async function countActiveStudents(teacherId: string): Promise<number> {
  const mine = where('teacherId', '==', teacherId);
  const [all, deleted] = await Promise.all([
    getCountFromServer(query(collection(db, 'students'), mine)),
    getCountFromServer(query(collection(db, 'students'), mine, where('isDeleted', '==', true))),
  ]);
  return Math.max(0, all.data().count - deleted.data().count);
}

export async function fetchWorkspaceAggregates(teacherId: string, monthKey: string) {
  const [activeCount, aggSnap] = await Promise.all([
    countActiveStudents(teacherId),
    getAggregateFromServer(
      query(
        collection(db, 'subscriptions'),
        where('teacherId', '==', teacherId),
        where('monthKey', '==', monthKey)
      ),
      { totalPaid: sum('paidAmount') }
    ),
  ]);
  return {
    totalStudentsCount: activeCount,
    monthlyCollectedSum: Number(aggSnap.data().totalPaid || 0),
  };
}

export async function fetchStudentsPage(
  teacherId: string,
  cryptoKey: CryptoKey | null,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ students: Student[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const baseQ = lastDoc
    ? query(
        collection(db, 'students'),
        where('teacherId', '==', teacherId),
        orderBy('fullName'),
        startAfter(lastDoc),
        limit(pageSize)
      )
    : query(
        collection(db, 'students'),
        where('teacherId', '==', teacherId),
        orderBy('fullName'),
        limit(pageSize)
      );

  const snap = await getDocs(baseQ);
  const students = (
    await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data() as Omit<Student, 'id'>;
        if (data.isDeleted === true) return null;
        const [phone, guardianPhone, notes] = await Promise.all([
          decryptIfEncrypted(data.phone, cryptoKey),
          decryptIfEncrypted(data.guardianPhone, cryptoKey),
          decryptIfEncrypted(data.notes, cryptoKey),
        ]);
        return {
          ...data,
          id: d.id,
          phone,
          guardianPhone,
          notes,
        } as Student;
      })
    )
  ).filter((s): s is Student => s !== null);
  const lastVisible = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  return { students, lastVisible, hasMore: snap.docs.length === pageSize };
}

/**
 * The student of this workspace that belongs to a given student account (v2 QR cards). The same account can be
 * a student of several teachers, so the lookup is always scoped to one workspace.
 */
export async function fetchStudentByUid(teacherId: string, studentUid: string): Promise<Student | null> {
  const snap = await getDocs(
    query(
      collection(db, 'students'),
      where('teacherId', '==', teacherId),
      where('studentUid', '==', studentUid),
      limit(5)
    )
  );
  const live = snap.docs.find((d) => d.data().isDeleted !== true);
  return live ? ({ ...(live.data() as Omit<Student, 'id'>), id: live.id } as Student) : null;
}

/** Every active student, for actions that must not stop at the first page. */
export async function fetchAllStudents(teacherId: string, cryptoKey: CryptoKey | null): Promise<Student[]> {
  const all: Student[] = [];
  let last: DocumentSnapshot | null = null;
  for (;;) {
    const page = await fetchStudentsPage(teacherId, cryptoKey, last, 200);
    all.push(...page.students);
    if (!page.hasMore) return all;
    last = page.lastVisible;
  }
}

export async function searchStudentsPrefix(
  teacherId: string,
  prefix: string,
  cryptoKey: CryptoKey | null
): Promise<Student[]> {
  const clean = prefix.trim();
  if (clean.length < 2) return [];
  const byPrefix = (field: 'fullName' | 'normalizedFullName', value: string) =>
    getDocs(
      query(
        collection(db, 'students'),
        where('teacherId', '==', teacherId),
        orderBy(field),
        where(field, '>=', value),
        where(field, '<=', `${value}\uf8ff`),
        limit(25)
      )
    );
  const [exact, folded] = await Promise.all([
    byPrefix('fullName', clean),
    // needs its own composite index; fall back to the exact match until it is deployed
    byPrefix('normalizedFullName', normalizeArabicName(clean)).catch(() => null),
  ]);
  const docs = new Map([...exact.docs, ...(folded?.docs ?? [])].map((d) => [d.id, d]));
  return (
    await Promise.all(
      [...docs.values()].map(async (d) => {
        const data = d.data() as Omit<Student, 'id'>;
        if (data.isDeleted === true) return null;
        return {
          ...data,
          id: d.id,
          phone: await decryptIfEncrypted(data.phone, cryptoKey),
          guardianPhone: await decryptIfEncrypted(data.guardianPhone, cryptoKey),
          notes: await decryptIfEncrypted(data.notes, cryptoKey),
        } as Student;
      })
    )
  ).filter((s): s is Student => s !== null);
}

export async function createOrUpdateStudent(params: {
  teacherId: string;
  teacherName: string;
  subject?: string;
  cryptoKey: CryptoKey | null;
  existing?: Student | null;
  fullName: string;
  gradeLevel: string;
  groupName: string;
  phone?: string;
  guardianPhone?: string;
  monthlyFee: number;
  notes?: string;
}): Promise<void> {
  const {
    teacherId,
    teacherName,
    subject = 'المادة الدراسية',
    cryptoKey,
    existing,
    fullName,
    gradeLevel,
    groupName,
    phone,
    guardianPhone,
    monthlyFee,
    notes,
  } = params;

  const needsEncryption = Boolean(phone?.trim() || guardianPhone?.trim() || notes?.trim());
  const effectiveKey =
    cryptoKey ??
    (needsEncryption ? await getOrCreateWorkspaceCryptoKey(teacherId).catch(() => null) : null);

  const [encPhone, encGuardianPhone, encNotes] = await Promise.all([
    encryptOrPlain(phone, effectiveKey),
    encryptOrPlain(guardianPhone, effectiveKey),
    encryptOrPlain(notes, effectiveKey),
  ]);

  const normalized = normalizeArabicName(fullName);
  const ws = existing ? null : await findTeacherWorkspaceDoc(teacherId);
  const batch = writeBatch(db);
  let createdStudent: Student | null = null;

  if (existing) {
    const ref = doc(db, 'students', existing.id);
    batch.update(ref, {
      fullName: fullName.trim(),
      normalizedFullName: normalized,
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      phone: encPhone,
      guardianPhone: encGuardianPhone,
      monthlyFee,
      notes: encNotes,
      encrypted: Boolean(effectiveKey),
      updatedAt: serverTimestamp(),
    });
    const feeDelta = monthlyFee - existing.monthlyFee;
    if (feeDelta !== 0) {
      batch.set(
        doc(db, 'workspace_summaries', teacherId),
        {
          teacherId,
          totalExpectedMonthlyFee: increment(feeDelta),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } else {
    const stuRef = doc(collection(db, 'students'));
    const joinCode = generateCode('STU');
    const guardianCode = generateCode('PAR');

    batch.set(stuRef, {
      teacherId,
      teacherName,
      subject,
      fullName: fullName.trim(),
      normalizedFullName: normalized,
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      phone: encPhone,
      guardianPhone: encGuardianPhone,
      monthlyFee,
      currency: 'ج.م',
      joinCode,
      guardianCode,
      status: 'ACTIVE',
      notes: encNotes,
      encrypted: Boolean(effectiveKey),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // NOTE: firestore.rules only accept these exact keys on invite codes (non-PII, no claimedByUid on create).
    batch.set(doc(db, 'student_codes', joinCode), {
      studentId: stuRef.id,
      teacherId,
      teacherName,
      subject,
      groupName: groupName.trim(),
      gradeLevel: gradeLevel.trim(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'guardian_codes', guardianCode), {
      studentId: stuRef.id,
      teacherId,
      teacherName,
      groupName: groupName.trim(),
      gradeLevel: gradeLevel.trim(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        activeStudentsCount: increment(1),
        totalExpectedMonthlyFee: increment(monthlyFee),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (ws) {
      batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
        studentsCount: increment(1),
        lastCounterEventId: stuRef.id,
        updatedAt: serverTimestamp(),
      });
    }

    createdStudent = {
      id: stuRef.id,
      teacherId,
      teacherName,
      subject,
      fullName: fullName.trim(),
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      phone: phone?.trim() || null,
      guardianPhone: guardianPhone?.trim() || null,
      monthlyFee,
      currency: 'ج.م',
      joinCode,
      guardianCode,
      status: 'ACTIVE',
    };
  }

  await batch.commit();

  // Keep the student/parent portal card in sync (best-effort, never blocks the save)
  if (existing) {
    await dropStalePortalCards(existing, { joinCode: existing.joinCode, guardianCode: existing.guardianCode, phone, guardianPhone });
    await patchPortalCard(
      { joinCode: existing.joinCode, guardianCode: existing.guardianCode, phone, guardianPhone },
      {
        studentName: fullName.trim(),
        groupName: groupName.trim(),
        gradeLevel: gradeLevel.trim(),
        monthlyFee,
        teacherName,
        subject,
      }
    );
  } else if (createdStudent && (createdStudent.phone || createdStudent.guardianPhone)) {
    await publishPortalCard(createdStudent).catch(() => undefined);
  }
}

export async function deleteStudentRecord(student: Student): Promise<void> {
  const ws = await findTeacherWorkspaceDoc(student.teacherId);
  const batch = writeBatch(db);
  batch.update(doc(db, 'students', student.id), {
    isDeleted: true,
    deletedAt: serverTimestamp(),
    status: 'INACTIVE',
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'workspace_summaries', student.teacherId),
    {
      teacherId: student.teacherId,
      activeStudentsCount: increment(-1),
      totalExpectedMonthlyFee: increment(-student.monthlyFee),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  if (ws && ws.studentsCount > 0) {
    batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
      studentsCount: increment(-1),
      lastCounterEventId: student.id,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  await removePortalCards(student);
}

export async function fetchAttendanceSession(
  teacherId: string,
  dateKey: string
): Promise<AttendanceSessionDoc> {
  const snap = await getDoc(doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`));
  if (!snap.exists()) {
    return { teacherId, dateKey, entries: {} };
  }
  const data = snap.data();
  return {
    teacherId,
    dateKey,
    entries: (data.entries as AttendanceSessionDoc['entries']) || {},
  };
}

export async function recordAttendanceEntry(params: {
  teacherId: string;
  student: Student;
  dateKey: string;
  status: AttendanceStatus;
  recordedByUid: string;
  recordedByRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  recordedViaQr?: boolean;
  isCheckOut?: boolean;
  existingSession: AttendanceSessionDoc;
}): Promise<void> {
  const {
    teacherId,
    student,
    dateKey,
    status,
    recordedByUid,
    recordedByRole,
    recordedViaQr = false,
    isCheckOut = false,
    existingSession,
  } = params;

  const now = new Date();
  const timeLabel = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  const prevEntry = existingSession.entries[student.id];

  const nextEntry = {
    studentId: student.id,
    studentName: student.fullName,
    groupName: student.groupName,
    status: isCheckOut ? prevEntry?.status || 'PRESENT' : status,
    checkInMillis: prevEntry?.checkInMillis ?? (status === 'PRESENT' || status === 'LATE' ? now.getTime() : null),
    checkOutMillis: isCheckOut ? now.getTime() : prevEntry?.checkOutMillis ?? null,
    checkInTime: prevEntry?.checkInTime ?? (status === 'PRESENT' || status === 'LATE' ? timeLabel : null),
    checkOutTime: isCheckOut ? timeLabel : prevEntry?.checkOutTime ?? null,
    recordedViaQr: recordedViaQr || prevEntry?.recordedViaQr || false,
    recordedByUid,
    recordedByRole,
  };

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`),
    {
      teacherId,
      dateKey,
      entries: {
        [student.id]: nextEntry,
      },
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Per-student attendance doc for linked student/guardian apps.
  // firestore.rules: on CREATE `recordedBy` + `createdAt` are required; on UPDATE they must not change.
  const attRef = doc(db, 'attendance', `${student.id}_${dateKey}`);
  let attExists = Boolean(prevEntry);
  try {
    attExists = (await getDoc(attRef)).exists();
  } catch {
    /* fallback to existingSession entry */
  }
  batch.set(
    attRef,
    {
      teacherId,
      studentId: student.id,
      studentName: student.fullName,
      groupName: student.groupName,
      dateKey,
      status: nextEntry.status,
      checkInTime: nextEntry.checkInTime,
      checkOutTime: nextEntry.checkOutTime,
      studentUid: student.studentUid || null,
      guardianUid: student.guardianUid || null,
      updatedAt: serverTimestamp(),
      ...(attExists
        ? {}
        : {
            recordedBy: recordedByRole === 'ASSISTANT' ? 'ASSISTANT' : 'TEACHER',
            createdAt: serverTimestamp(),
          }),
    },
    { merge: true }
  );

  await batch.commit();

  await patchPortalCard(student, {
    [`attendance.${dateKey}`]: {
      status: nextEntry.status,
      checkIn: nextEntry.checkInTime ?? null,
      checkOut: nextEntry.checkOutTime ?? null,
    },
  });
}

export async function fetchMonthSubscriptions(
  teacherId: string,
  monthKey: string
): Promise<Subscription[]> {
  const q = query(
    collection(db, 'subscriptions'),
    where('teacherId', '==', teacherId),
    where('monthKey', '==', monthKey)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subscription, 'id'>) }));
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
function arabicMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  return `${AR_MONTHS[Number(m) - 1] ?? m} ${y}`;
}

export async function saveSubscriptionPayment(params: {
  teacherId: string;
  student: Student;
  monthKey: string;
  paidAmount: number;
  method: PaymentMethod;
  notes?: string;
  existing?: Subscription | null;
}): Promise<void> {
  const { teacherId, student, monthKey, paidAmount, method, notes, existing } = params;
  const subId = `${student.id}_${monthKey}`;
  const amount = existing?.amount ?? student.monthlyFee;
  const status =
    paidAmount >= amount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
  const prevPaid = existing?.paidAmount ?? 0;
  const delta = paidAmount - prevPaid;

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'subscriptions', subId),
    {
      teacherId,
      studentId: student.id,
      studentName: student.fullName,
      groupName: student.groupName,
      monthKey,
      monthLabel: arabicMonthLabel(monthKey),
      amount,
      paidAmount,
      currency: student.currency || 'ج.م',
      status,
      paymentMethod: method,
      paidDateLabel: todayDateKey(),
      notes: notes?.trim() || null,
      studentUid: student.studentUid || null,
      guardianUid: student.guardianUid || null,
      updatedAt: serverTimestamp(),
      ...(existing ? {} : { createdAt: serverTimestamp() }),
    },
    { merge: true }
  );

  if (delta !== 0) {
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        currentMonthKey: monthKey,
        monthlyCollectedRevenue: increment(delta),
        paidByMonth: { [monthKey]: increment(delta) },
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();

  await patchPortalCard(student, {
    [`subs.${monthKey}`]: {
      amount,
      paid: paidAmount,
      status,
      paidDate: todayDateKey(),
    },
  });
}

export async function fetchAnnouncements(teacherId: string): Promise<GroupAnnouncement[]> {
  const q = query(
    collection(db, 'group_announcements'),
    where('teacherId', '==', teacherId),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GroupAnnouncement, 'id'>) }));
}

export async function sendGroupAnnouncement(params: {
  teacherId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  groupName: string;
  title: string;
  body: string;
  students: Student[];
}): Promise<void> {
  const { teacherId, senderUid, senderName, senderRole, groupName, title, body, students } = params;
  // the caller only holds the pages it has loaded
  const everyone = await fetchAllStudents(teacherId, null);
  const targetStudents =
    groupName === 'الكل' ? everyone : everyone.filter((s) => s.groupName === groupName);
  const recipientSet = new Set<string>();
  targetStudents.forEach((s) => {
    if (s.studentUid) recipientSet.add(s.studentUid);
    if (s.guardianUid) recipientSet.add(s.guardianUid);
  });

  await setDoc(doc(collection(db, 'group_announcements')), {
    teacherId,
    senderUid,
    senderName,
    senderRole,
    groupName,
    title: title.trim(),
    body: body.trim(),
    recipientUids: Array.from(recipientSet),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function fetchAssistantsAndInvites(teacherId: string): Promise<{
  staff: StaffAccess[];
  invites: AssistantInviteCode[];
}> {
  const [staffSnap, invitesSnap] = await Promise.all([
    getDocs(query(collection(db, 'staff_access'), where('teacherId', '==', teacherId), limit(50))),
    getDocs(query(collection(db, 'assistant_codes'), where('teacherId', '==', teacherId), limit(50))),
  ]);
  return {
    staff: staffSnap.docs.map((d) => ({
      ...(d.data() as StaffAccess),
      assistantUid: d.id,
    })),
    invites: invitesSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<AssistantInviteCode, 'id'>),
    })),
  };
}

export async function createAssistantInvite(params: {
  teacherId: string;
  teacherName: string;
  assistantName: string;
  assistantPhone?: string;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
}): Promise<string> {
  const assistantCode = generateCode('AST');
  const ws = await findTeacherWorkspaceDoc(params.teacherId);
  const batch = writeBatch(db);
  batch.set(doc(db, 'assistant_codes', assistantCode), {
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    assistantName: params.assistantName.trim(),
    assistantPhone: params.assistantPhone?.trim() || null,
    assistantCode,
    canScanQr: params.canScanQr,
    canManageStudents: params.canManageStudents,
    canManageSubscriptions: params.canManageSubscriptions,
    canSendGroupMessages: params.canSendGroupMessages,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  if (ws) {
    batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
      assistantsCount: increment(1),
      lastCounterEventId: assistantCode,
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return assistantCode;
}

export async function createAssistantAccount(params: {
  teacherId: string;
  teacherName: string;
  assistantUsername: string;
  assistantEmail: string;
  tempPassword: string;
  assistantPhone?: string;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
}): Promise<{ assistantUid: string; assistantCode: string; email: string; username: string }> {
  const username = params.assistantUsername.trim();
  const email = params.assistantEmail.trim().toLowerCase();
  const phone = params.assistantPhone?.trim() || null;

  if (!username) throw new Error('يرجى إدخال اسم المستخدم للمساعد.');
  if (!email) throw new Error('يرجى إدخال البريد الإلكتروني للمساعد.');
  if (params.tempPassword.length < 6) {
    throw new Error('كلمة المرور المؤقتة يجب أن تكون 6 أحرف على الأقل.');
  }

  const assistantCode = await createAssistantInvite({
    teacherId: params.teacherId,
    teacherName: params.teacherName,
    assistantName: username,
    assistantPhone: phone ?? undefined,
    canScanQr: params.canScanQr,
    canManageStudents: params.canManageStudents,
    canManageSubscriptions: params.canManageSubscriptions,
    canSendGroupMessages: params.canSendGroupMessages,
  });

  const secondaryApp = initializeApp(
    firebaseConfig,
    `assistant-prov-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  attachAppCheck(secondaryApp);
  const secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
  const secondaryDb = initializeFirestore(secondaryApp, {}, FIRESTORE_DATABASE_ID);
  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    connectAuthEmulator(secondaryAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(secondaryDb, '127.0.0.1', Number(import.meta.env.VITE_FIRESTORE_EMULATOR_PORT || 8086));
  }

  assertInspectionWritable();
  let createdUser: User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, params.tempPassword);
    createdUser = cred.user;
    const uid = cred.user.uid;
    await updateProfile(cred.user, { displayName: username }).catch(() => undefined);

    const staffPayload: Record<string, unknown> = {
      assistantUid: uid,
      teacherId: params.teacherId,
      teacherName: params.teacherName,
      assistantName: username,
      assistantUsername: username,
      assistantEmail: email,
      assistantCode,
      active: true,
      canScanQr: params.canScanQr,
      canManageStudents: params.canManageStudents,
      canManageSubscriptions: params.canManageSubscriptions,
      canSendGroupMessages: params.canSendGroupMessages,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (phone) staffPayload.assistantPhone = phone;

    const userPayload: Record<string, unknown> = {
      userId: uid,
      displayName: username,
      username,
      accountMode: 'ASSISTANT',
      webPortalAllowed: true,
      mustChangePassword: true,
      assignedTeacherId: params.teacherId,
      assignedTeacherName: params.teacherName,
      assistantCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (phone) userPayload.phone = phone;

    const batch = writeBatch(secondaryDb);
    batch.update(doc(secondaryDb, 'assistant_codes', assistantCode), {
      claimedByUid: uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(secondaryDb, 'staff_access', uid), staffPayload);
    batch.set(doc(secondaryDb, 'users', uid), userPayload);
    await batch.commit();

    void sendAssistantInviteEmail(email, {
      assistantName: username,
      teacherName: params.teacherName,
      email,
      loginUrl: 'https://nexora-edu-app.web.app',
    }).catch(() => undefined);

    return { assistantUid: uid, assistantCode, email, username };
  } catch (err) {
    if (createdUser) {
      await deleteUser(createdUser).catch(() => undefined);
    }
    try {
      const ws = await findTeacherWorkspaceDoc(params.teacherId);
      const rbBatch = writeBatch(db);
      rbBatch.delete(doc(db, 'assistant_codes', assistantCode));
      if (ws && ws.assistantsCount > 0) {
        rbBatch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
          assistantsCount: increment(-1),
          lastCounterEventId: assistantCode,
          updatedAt: serverTimestamp(),
        });
      }
      await rbBatch.commit();
    } catch (rollbackErr) {
      await deleteDoc(doc(db, 'assistant_codes', assistantCode)).catch(() => undefined);
      logFirestoreFailure(rollbackErr, {
        action: 'فشل التراجع عن عدّاد المساعدين بعد خطأ في إنشاء الحساب',
        targetResource: 'teacher_workspaces',
        extraDetails: `كود المساعد: ${assistantCode} — قد تكون خانة مساعد محجوزة بدون استخدام`,
      });
    }

    const code = (err as { code?: string })?.code;
    if (code === 'auth/email-already-in-use') {
      throw new Error('هذا البريد الإلكتروني مسجّل بالفعل. استخدم بريداً آخر للمساعد.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('يرجى إدخال بريد إلكتروني صحيح.');
    }
    if (code === 'auth/weak-password') {
      throw new Error('كلمة المرور المؤقتة يجب أن تكون 6 أحرف على الأقل.');
    }
    throw err;
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
    await deleteApp(secondaryApp).catch(() => undefined);
  }
}

export async function updateStaffPermissions(
  assistantUid: string,
  updates: Partial<
    Pick<
      StaffAccess,
      'active' | 'canScanQr' | 'canManageStudents' | 'canManageSubscriptions' | 'canSendGroupMessages'
    >
  >
): Promise<void> {
  const staffRef = doc(db, 'staff_access', assistantUid);
  if (typeof updates.active === 'boolean') {
    const staffSnap = await getDoc(staffRef);
    if (staffSnap.exists()) {
      const prevActive = Boolean(staffSnap.data().active);
      const teacherId = staffSnap.data().teacherId as string;
      if (updates.active !== prevActive) {
        const ws = await findTeacherWorkspaceDoc(teacherId);
        const batch = writeBatch(db);
        batch.update(staffRef, {
          ...updates,
          updatedAt: serverTimestamp(),
        });
        if (ws) {
          if (updates.active === true) {
            batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
              assistantsCount: increment(1),
              lastCounterEventId: assistantUid,
              updatedAt: serverTimestamp(),
            });
          } else if (ws.assistantsCount > 0) {
            batch.update(doc(db, 'teacher_workspaces', ws.workspaceCode), {
              assistantsCount: increment(-1),
              lastCounterEventId: assistantUid,
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
        return;
      }
    }
  }
  await updateDoc(staffRef, {
    ...updates,
    updatedAt: serverTimestamp(),
  });
}

export async function fetchExams(teacherId: string): Promise<ExamResult[]> {
  const snap = await getDocs(
    query(collection(db, 'exam_results'), where('teacherId', '==', teacherId), limit(50))
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) }));
}

export async function createExamResult(params: {
  teacherId: string;
  student: Student;
  examTitle: string;
  score: number;
  maxScore: number;
  examDateLabel: string;
  notes?: string;
}): Promise<void> {
  const examRef = doc(collection(db, 'exam_results'));
  await setDoc(examRef, {
    teacherId: params.teacherId,
    studentId: params.student.id,
    studentName: params.student.fullName,
    groupName: params.student.groupName,
    studentUid: params.student.studentUid || null,
    guardianUid: params.student.guardianUid || null,
    examTitle: params.examTitle.trim(),
    score: params.score,
    maxScore: params.maxScore,
    examDateLabel: params.examDateLabel,
    notes: params.notes?.trim() || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  await patchPortalCard(params.student, {
    [`exams.${examRef.id}`]: {
      title: params.examTitle.trim(),
      score: params.score,
      max: params.maxScore,
      date: params.examDateLabel,
    },
  });
}

export async function fetchSchedules(teacherId: string): Promise<ClassSchedule[]> {
  const snap = await getDocs(
    query(collection(db, 'class_schedules'), where('teacherId', '==', teacherId), limit(50))
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassSchedule, 'id'>) }));
}

export async function fetchStudyMaterials(teacherId: string): Promise<StudyMaterial[]> {
  const snap = await getDocs(
    query(collection(db, 'study_materials'), where('teacherId', '==', teacherId), limit(50))
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyMaterial, 'id'>) }));
}

export async function fetchTeacherExpenses(
  teacherId: string,
  monthKey: string
): Promise<TeacherExpense[]> {
  const snap = await getDocs(
    query(
      collection(db, 'teacher_expenses'),
      where('teacherId', '==', teacherId),
      where('monthKey', '==', monthKey),
      limit(50)
    )
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherExpense, 'id'>) }))
    .filter((e) => e.isDeleted !== true);
}

export async function createTeacherExpense(params: {
  teacherId: string;
  monthKey: string;
  category: TeacherExpense['category'];
  title: string;
  amount: number;
  expenseDateLabel: string;
  notes?: string;
}): Promise<void> {
  await setDoc(doc(collection(db, 'teacher_expenses')), {
    teacherId: params.teacherId,
    monthKey: params.monthKey,
    category: params.category,
    title: params.title.trim(),
    amount: params.amount,
    currency: 'ج.م',
    expenseDateLabel: params.expenseDateLabel,
    notes: params.notes?.trim() || null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteTeacherExpense(expenseId: string): Promise<void> {
  await updateDoc(doc(db, 'teacher_expenses', expenseId), {
    isDeleted: true,
    deletedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// --- PLATFORM OWNER ---

export async function fetchAllWorkspaces(): Promise<TeacherWorkspace[]> {
  const snap = await getDocs(query(collection(db, 'teacher_workspaces'), limit(500)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherWorkspace, 'id'>) }));
}

export interface TeacherContactInfo {
  email?: string | null;
  phone?: string | null;
  educationalStage?: string | null;
}

export async function fetchTeacherContactsByUid(
  ownerUids: string[]
): Promise<Record<string, TeacherContactInfo>> {
  const uniqueUids = Array.from(new Set(ownerUids.map((u) => u.trim()).filter(Boolean)));
  const entries = await Promise.all(
    uniqueUids.map(async (uid) => {
      try {
        const snap = await getDoc(doc(db, 'users', uid));
        if (!snap.exists()) return [uid, {}] as const;
        const data = snap.data() as Partial<UserProfile>;
        return [
          uid,
          {
            email: data.email ?? null,
            phone: data.phone ?? null,
            educationalStage: data.educationalStage ?? null,
          },
        ] as const;
      } catch {
        return [uid, {}] as const;
      }
    })
  );
  return Object.fromEntries(entries);
}

export async function createTeacherWorkspace(params: {
  createdByUid: string;
  teacherName: string;
  subject: string;
  teacherPhone?: string;
}): Promise<string> {
  const workspaceCode = generateCode('TCH');
  await setDoc(doc(db, 'teacher_workspaces', workspaceCode), {
    createdByUid: params.createdByUid,
    teacherName: params.teacherName.trim(),
    subject: params.subject.trim(),
    teacherPhone: params.teacherPhone?.trim() || null,
    workspaceCode,
    status: 'ACTIVE',
    planId: 'starter',
    planName: 'Starter (مجانية)',
    planMaxStudents: STARTER_LIMITS.maxStudents,
    planMaxAssistants: STARTER_LIMITS.maxAssistants,
    planFeatures: STARTER_FEATURES,
    subscriptionStatus: 'active_free',
    studentsCount: 0,
    assistantsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return workspaceCode;
}

export async function updateWorkspaceCustomFeatures(
  workspaceCode: string,
  overrides: Record<string, boolean>
): Promise<void> {
  await updateDoc(doc(db, 'teacher_workspaces', workspaceCode), {
    customFeatureOverrides: overrides,
    updatedAt: serverTimestamp(),
  });
}

export async function toggleWorkspaceStatus(
  workspaceCode: string,
  nextStatus: 'ACTIVE' | 'SUSPENDED'
): Promise<void> {
  await updateDoc(doc(db, 'teacher_workspaces', workspaceCode), {
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
}

export async function fetchSupportTickets(reporterUid?: string): Promise<SupportTicket[]> {
  const q = reporterUid
    ? query(
        collection(db, 'support_tickets'),
        where('reporterUid', '==', reporterUid),
        limit(50)
      )
    : query(collection(db, 'support_tickets'), limit(50));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }));
}

export async function createSupportTicket(params: {
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: SupportTicket['reporterRole'];
  affiliatedTeacherId?: string | null;
  affiliatedTeacherName?: string | null;
  category: SupportTicket['category'];
  subject: string;
  description: string;
}): Promise<void> {
  await setDoc(doc(collection(db, 'support_tickets')), {
    reporterUid: params.reporterUid,
    reporterName: params.reporterName,
    reporterEmail: params.reporterEmail,
    reporterRole: params.reporterRole,
    affiliatedTeacherId: params.affiliatedTeacherId || null,
    affiliatedTeacherName: params.affiliatedTeacherName || null,
    category: params.category,
    subject: params.subject.trim(),
    description: params.description.trim(),
    status: 'OPEN',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export async function replySupportTicket(
  ticketId: string,
  status: SupportTicket['status'],
  ownerReply: string
): Promise<void> {
  await updateDoc(doc(db, 'support_tickets', ticketId), {
    status,
    ownerReply: ownerReply.trim(),
    updatedAt: serverTimestamp(),
  });
}

// --- PLATFORM OWNER: ANALYTICS & BILLING (real data) ---

export function tsToDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Timestamp) return v.toDate();
  if (v instanceof Date) return v;
  return null;
}

export async function fetchOwnerOverview() {
  const monthKeys = lastMonthKeys(6);
  const [studentsCount, deletedCount, teachersCount, assistantsCount, ...collected] = await Promise.all([
    getCountFromServer(collection(db, 'students')),
    getCountFromServer(query(collection(db, 'students'), where('isDeleted', '==', true))),
    getCountFromServer(query(collection(db, 'users'), where('accountMode', '==', 'TEACHER'))),
    getCountFromServer(query(collection(db, 'users'), where('accountMode', '==', 'ASSISTANT'))),
    ...monthKeys.map((k) =>
      getAggregateFromServer(
        query(collection(db, 'subscriptions'), where('monthKey', '==', k)),
        { total: sum('paidAmount') }
      )
    ),
  ]);
  return {
    totalStudents: Math.max(0, studentsCount.data().count - deletedCount.data().count),
    teacherAccounts: teachersCount.data().count,
    assistantAccounts: assistantsCount.data().count,
    studentCollectedByMonth: Object.fromEntries(
      monthKeys.map((k, i) => [k, Number(collected[i].data().total || 0)])
    ) as Record<string, number>,
  };
}

export function lastMonthKeys(n: number): string[] {
  const out: string[] = [];
  const d = new Date();
  d.setDate(1);
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

export async function fetchAllWorkspaceSummaries(): Promise<Record<string, WorkspaceSummary>> {
  const snap = await getDocs(query(collection(db, 'workspace_summaries'), limit(500)));
  const map: Record<string, WorkspaceSummary> = {};
  snap.docs.forEach((d) => {
    map[d.id] = { ...(d.data() as WorkspaceSummary), teacherId: d.id };
  });
  return map;
}

export async function fetchStudentCountsByTeacher(
  ownerUids: string[],
  workspaces: TeacherWorkspace[] = []
): Promise<Record<string, number>> {
  const known = new Map<string, number>();
  workspaces.forEach((w) => {
    if (w.ownerUid && typeof w.studentsCount === 'number') {
      known.set(w.ownerUid, w.studentsCount);
    }
  });
  const entries = await Promise.all(
    ownerUids.map(async (uid) => {
      if (known.has(uid)) return [uid, known.get(uid)!] as const;
      return [uid, await countActiveStudents(uid)] as const;
    })
  );
  return Object.fromEntries(entries);
}

export async function fetchAllStaff(): Promise<StaffAccess[]> {
  const snap = await getDocs(query(collection(db, 'staff_access'), limit(500)));
  return snap.docs.map((d) => ({ ...(d.data() as StaffAccess), assistantUid: d.id }));
}

export async function setStaffActive(assistantUid: string, active: boolean): Promise<void> {
  await updateDoc(doc(db, 'staff_access', assistantUid), { active, updatedAt: serverTimestamp() });
}

export async function fetchPlans(): Promise<PlatformPlan[]> {
  const snap = await getDocs(query(collection(db, 'platform_plans'), limit(100)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformPlan, 'id'>) }))
    .sort((a, b) => a.price - b.price);
}

export async function savePlan(params: {
  id?: string;
  name: string;
  tier: PlanTier;
  price: number;
  originalPrice?: number | null;
  offerLabel?: string | null;
  durationDays: number;
  maxStudents?: number | null;
  maxAssistants?: number | null;
  features?: PlanFeatures | null;
  dailyLimits?: PlatformPlan['dailyLimits'];
  description?: string;
  active: boolean;
}): Promise<void> {
  const ref = params.id ? doc(db, 'platform_plans', params.id) : doc(collection(db, 'platform_plans'));
  const cleanOriginalPrice =
    params.originalPrice != null && params.originalPrice > params.price ? params.originalPrice : null;
  const data = {
    name: params.name.trim(),
    tier: params.tier,
    price: params.price,
    originalPrice: cleanOriginalPrice,
    offerLabel: params.offerLabel?.trim() || null,
    currency: 'ج.م',
    durationDays: Math.round(params.durationDays),
    maxStudents: params.maxStudents ?? null,
    maxAssistants: params.maxAssistants ?? null,
    features: params.features ?? resolvePlanFeatures({ tier: params.tier, maxStudents: params.maxStudents, maxAssistants: params.maxAssistants }),
    ...(params.dailyLimits ? { dailyLimits: params.dailyLimits } : {}),
    description: params.description?.trim() || null,
    active: params.active,
    updatedAt: serverTimestamp(),
  };
  if (params.id) {
    const cur = await getDoc(ref);
    await setDoc(ref, { ...data, createdAt: cur.data()?.createdAt ?? serverTimestamp() });
  } else {
    await setDoc(ref, { ...data, createdAt: serverTimestamp() });
  }
}

export async function deletePlan(planId: string): Promise<void> {
  await deleteDoc(doc(db, 'platform_plans', planId));
}

export async function fetchPlatformPayments(): Promise<PlatformPayment[]> {
  const snap = await getDocs(
    query(collection(db, 'platform_payments'), orderBy('createdAt', 'desc'), limit(1000))
  );
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformPayment, 'id'>) }))
    .filter((p) => p.isDeleted !== true);
}

/** Records a platform payment and (re)activates the teacher's plan period in one batch. */
export async function recordPlatformPayment(params: {
  ownerUid: string;
  workspace: TeacherWorkspace;
  plan: PlatformPlan;
  amount: number;
  method: PaymentMethod;
  notes?: string;
  approveRequestId?: string;
}): Promise<void> {
  const { workspace, plan, approveRequestId } = params;
  const now = new Date();
  const currentEnd = tsToDate(workspace.planExpiresAt ?? workspace.subscriptionExpiresAt);
  const start = currentEnd && currentEnd > now ? currentEnd : now;
  const end = new Date(start.getTime() + plan.durationDays * 86_400_000);
  const resolvedFeatures = plan.features ?? resolvePlanFeatures(plan);

  const payRef = doc(collection(db, 'platform_payments'));
  const invoiceNo = `INV-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-${payRef.id
    .slice(0, 5)
    .toUpperCase()}`;

  const batch = writeBatch(db);
  batch.set(payRef, {
    invoiceNo,
    workspaceCode: workspace.workspaceCode,
    teacherName: workspace.teacherName,
    planId: plan.id,
    planName: plan.name,
    amount: params.amount,
    currency: plan.currency || 'ج.م',
    method: params.method,
    periodStart: Timestamp.fromDate(start),
    periodEnd: Timestamp.fromDate(end),
    notes: params.notes?.trim() || null,
    recordedByUid: params.ownerUid,
    createdAt: serverTimestamp(),
  });
  batch.update(doc(db, 'teacher_workspaces', workspace.workspaceCode), {
    planId: plan.id,
    planName: plan.name,
    planStartedAt: Timestamp.fromDate(start),
    planExpiresAt: Timestamp.fromDate(end),
    subscriptionExpiresAt: Timestamp.fromDate(end),
    subscriptionStatus: 'active',
    planMaxStudents: plan.maxStudents ?? null,
    planMaxAssistants: plan.maxAssistants ?? null,
    planFeatures: resolvedFeatures,
    updatedAt: serverTimestamp(),
  });
  if (approveRequestId) {
    batch.update(doc(db, 'plan_requests', approveRequestId), {
      status: 'APPROVED',
      reviewedBy: params.ownerUid,
      reviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

export async function deletePlatformPayment(paymentId: string): Promise<void> {
  await updateDoc(doc(db, 'platform_payments', paymentId), {
    isDeleted: true,
    deletedAt: serverTimestamp(),
  });
}

/** No paid features: the fallback for unknown, expired or suspended plans. */
export const BASIC_FEATURES: PlanFeatures = {
  whatsappAlerts: false,
  qrAttendance: false,
  nfcAttendance: false,
  examsModule: false,
  financialReports: false,
  multiTeacher: false,
};

/** The free trial has every feature; firestore.rules limits its daily usage instead. */
export const STARTER_FEATURES: PlanFeatures = {
  whatsappAlerts: true,
  qrAttendance: true,
  nfcAttendance: true,
  examsModule: true,
  financialReports: true,
  multiTeacher: true,
};

export const PRO_FEATURES: PlanFeatures = {
  whatsappAlerts: true,
  qrAttendance: true,
  nfcAttendance: false,
  examsModule: false,
  financialReports: true,
  multiTeacher: false,
};

export const PLUS_FEATURES: PlanFeatures = {
  whatsappAlerts: true,
  qrAttendance: true,
  nfcAttendance: true,
  examsModule: true,
  financialReports: true,
  multiTeacher: false,
};

export const CENTER_FEATURES: PlanFeatures = {
  whatsappAlerts: true,
  qrAttendance: true,
  nfcAttendance: true,
  examsModule: true,
  financialReports: true,
  multiTeacher: true,
};

export function resolvePlanFeatures(
  source?: {
    id?: string | null;
    planId?: string | null;
    tier?: PlanTier | null;
    maxStudents?: number | null;
    planMaxStudents?: number | null;
    maxAssistants?: number | null;
    planMaxAssistants?: number | null;
    features?: PlanFeatures | null;
    planFeatures?: PlanFeatures | null;
  } | null
): PlanFeatures {
  const explicit = source?.planFeatures ?? source?.features;
  if (explicit) {
    return {
      whatsappAlerts: Boolean(explicit.whatsappAlerts),
      qrAttendance: Boolean(explicit.qrAttendance),
      nfcAttendance: Boolean(explicit.nfcAttendance),
      examsModule: Boolean(explicit.examsModule),
      financialReports: Boolean(explicit.financialReports),
      multiTeacher: Boolean(explicit.multiTeacher),
    };
  }
  const id = (source?.planId ?? source?.id ?? '').toLowerCase();
  if (id.includes('center') || source?.tier === 'CUSTOM') return CENTER_FEATURES;
  if (id.includes('plus')) return PLUS_FEATURES;
  if (id.includes('pro') || source?.tier === 'PREMIUM' || source?.tier === 'ANNUAL') return PRO_FEATURES;
  const maxStu = source?.planMaxStudents ?? source?.maxStudents;
  if (maxStu === null || (typeof maxStu === 'number' && maxStu >= 5000)) return CENTER_FEATURES;
  if (typeof maxStu === 'number' && maxStu >= 1000) return PLUS_FEATURES;
  if (typeof maxStu === 'number' && maxStu > 100) return PRO_FEATURES;
  return BASIC_FEATURES;
}

/** NexoraEDU's official plan catalogue (EGP). Idempotent: fixed ids, safe to re-run. */
export const DEFAULT_PLANS: {
  id: string;
  name: string;
  tier: PlanTier;
  price: number;
  durationDays: number;
  maxStudents: number;
  maxAssistants: number;
  features: PlanFeatures;
  description: string;
  dailyLimits?: PlatformPlan['dailyLimits'];
}[] = [
  { id: 'starter', name: 'Starter (مجانية)', tier: 'TRIAL', price: 0, durationDays: 15, maxStudents: 100, maxAssistants: 1, features: STARTER_FEATURES, dailyLimits: { students: 10, attendance: 60, payments: 30, examResults: 60 }, description: 'تجربة 15 يوم بكل المميزات · حتى 100 طالب · مساعد واحد · حدود استخدام يومية' },
  { id: 'pro-monthly', name: 'Pro (الأساسية) — شهري', tier: 'PREMIUM', price: 275, durationDays: 30, maxStudents: 300, maxAssistants: 2, features: PRO_FEATURES, description: 'حتى 300 طالب · مساعدان · حضور QR وتنبيهات واتساب وتقارير مالية' },
  { id: 'pro-yearly', name: 'Pro (الأساسية) — سنوي', tier: 'ANNUAL', price: 2750, durationDays: 365, maxStudents: 300, maxAssistants: 2, features: PRO_FEATURES, description: 'حتى 300 طالب · مساعدان · حضور QR وتنبيهات واتساب وتقارير مالية' },
  { id: 'plus-monthly', name: 'Plus (المتقدمة) — شهري', tier: 'PREMIUM', price: 550, durationDays: 30, maxStudents: 1000, maxAssistants: 5, features: PLUS_FEATURES, description: 'حتى 1000 طالب · 5 مساعدين · QR وNFC وامتحانات ودرجات وتقارير مالية' },
  { id: 'plus-yearly', name: 'Plus (المتقدمة) — سنوي', tier: 'ANNUAL', price: 5500, durationDays: 365, maxStudents: 1000, maxAssistants: 5, features: PLUS_FEATURES, description: 'حتى 1000 طالب · 5 مساعدين · QR وNFC وامتحانات ودرجات وتقارير مالية' },
  { id: 'center-monthly', name: 'Center (السناتر) — شهري', tier: 'CUSTOM', price: 1500, durationDays: 30, maxStudents: 5000, maxAssistants: 15, features: CENTER_FEATURES, description: 'حتى 5000 طالب · 15 مساعد · إدارة عدة مدرسين ومواد وكافة الميزات' },
  { id: 'center-yearly', name: 'Center (السناتر) — سنوي', tier: 'CUSTOM', price: 15000, durationDays: 365, maxStudents: 5000, maxAssistants: 15, features: CENTER_FEATURES, description: 'حتى 5000 طالب · 15 مساعد · إدارة عدة مدرسين ومواد وكافة الميزات' },
];

export async function seedDefaultPlans(): Promise<void> {
  const batch = writeBatch(db);
  for (const p of DEFAULT_PLANS) {
    batch.set(doc(db, 'platform_plans', p.id), {
      name: p.name,
      tier: p.tier,
      price: p.price,
      currency: 'ج.م',
      durationDays: p.durationDays,
      maxStudents: p.maxStudents,
      maxAssistants: p.maxAssistants,
      features: p.features,
      ...(p.dailyLimits ? { dailyLimits: p.dailyLimits } : {}),
      description: p.description,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
}

// --- PLAN LIMITS ---

/** Limits applied to any workspace that has no plan limits stored yet. */
export const STARTER_LIMITS = { maxStudents: 100, maxAssistants: 0 } as const;

/** undefined (field absent) -> fallback; null -> unlimited; number -> that number. */
export function resolveLimit(value: number | null | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (value === null) return Infinity;
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export interface PlanUsage {
  planId: string;
  planName: string;
  maxStudents: number;
  maxAssistants: number;
  features: PlanFeatures;
  customFeatureOverrides: Record<string, boolean>;
  subscriptionStatus: string;
  trialExpired?: boolean;
  expiresAt: Date | null;
  students: number;
  /** Active assistants + pending invites. null when the viewer may not read them. */
  assistants: number | null;
}

export async function fetchPlanUsage(teacherId: string, viewerIsAssistant = false): Promise<PlanUsage> {
  const [wsSnap, summarySnap, studentsCount, staffCount, invitesSnap] = await Promise.all([
    getDocs(query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))).catch(
      () => null
    ),
    getDoc(doc(db, 'workspace_summaries', teacherId)).catch(() => null),
    countActiveStudents(teacherId),
    viewerIsAssistant
      ? Promise.resolve(null)
      : getCountFromServer(
          query(collection(db, 'staff_access'), where('teacherId', '==', teacherId), where('active', '==', true))
        ).catch(() => null),
    viewerIsAssistant
      ? Promise.resolve(null)
      : getDocs(query(collection(db, 'assistant_codes'), where('teacherId', '==', teacherId), limit(100))).catch(
          () => null
        ),
  ]);

  const ws = wsSnap && !wsSnap.empty ? (wsSnap.docs[0].data() as Partial<TeacherWorkspace>) : null;
  const summaryActive = summarySnap?.exists() ? summarySnap.data()?.activeStudentsCount : undefined;
  const activeStudents =
    typeof summaryActive === 'number' && summaryActive >= 0
      ? summaryActive
      : studentsCount;
  const pendingInvites = invitesSnap ? invitesSnap.docs.filter((d) => !d.data().claimedByUid).length : 0;
  const assistants = staffCount || invitesSnap ? (staffCount?.data().count ?? 0) + pendingInvites : null;
  const expiresAt = tsToDate(ws?.subscriptionExpiresAt ?? ws?.planExpiresAt);
  const isExpired =
    Boolean(expiresAt && expiresAt.getTime() <= Date.now()) ||
    ws?.subscriptionStatus === 'expired' ||
    ws?.status === 'SUSPENDED';

  // An expired free trial keeps its own limits; firestore.rules make it read-only.
  const trialEnd = tsToDate(ws?.planExpiresAt);
  const trialExpired = ws?.planId === 'starter' && !!trialEnd && trialEnd.getTime() <= Date.now();

  if (isExpired && !trialExpired) {
    return {
      planId: 'starter',
      planName: ws?.planName ? `${ws.planName} (منتهية — Starter)` : 'Starter (مجانية)',
      maxStudents: STARTER_LIMITS.maxStudents,
      maxAssistants: STARTER_LIMITS.maxAssistants,
      features: BASIC_FEATURES,
      customFeatureOverrides: {},
      subscriptionStatus: ws?.status === 'SUSPENDED' ? 'suspended' : 'expired',
      expiresAt,
      students: activeStudents,
      assistants,
    };
  }

  return {
    planId: ws?.planId || 'starter',
    planName: ws?.planName || 'Starter (مجانية)',
    maxStudents: resolveLimit(ws?.planMaxStudents, STARTER_LIMITS.maxStudents),
    maxAssistants: resolveLimit(ws?.planMaxAssistants, STARTER_LIMITS.maxAssistants),
    features: resolvePlanFeatures(ws),
    customFeatureOverrides: ws?.customFeatureOverrides ?? {},
    subscriptionStatus: ws?.subscriptionStatus || (ws?.planId && ws.planId !== 'starter' ? 'active' : 'active_free'),
    expiresAt,
    trialExpired: trialExpired && ws?.status !== 'SUSPENDED',
    students: activeStudents,
    assistants,
  };
}

// --- PLAN UPGRADE REQUESTS ---

/** Teacher-facing catalogue: only active, paid plans. */
export async function fetchActivePlans(): Promise<PlatformPlan[]> {
  const snap = await getDocs(query(collection(db, 'platform_plans'), where('active', '==', true), limit(50)));
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformPlan, 'id'>) }))
    .filter((p) => p.price > 0)
    .sort((a, b) => a.price - b.price);
}

export async function fetchPaymentSettings(): Promise<PaymentSettings> {
  const snap = await getDoc(doc(db, 'platform_settings', 'payment'));
  return snap.exists() ? (snap.data() as PaymentSettings) : {};
}

export async function savePaymentSettings(s: PaymentSettings): Promise<void> {
  await setDoc(doc(db, 'platform_settings', 'payment'), {
    instapay: (s.instapay ?? '').trim(),
    vodafoneCash: (s.vodafoneCash ?? '').trim(),
    gatewayUrl: (s.gatewayUrl ?? '').trim(),
    instructions: (s.instructions ?? '').trim(),
    updatedAt: serverTimestamp(),
  });
}

export async function createPlanRequest(params: {
  teacherId: string;
  workspaceCode: string;
  teacherName: string;
  plan: PlatformPlan;
  method: PlanRequestMethod;
  reference: string;
  proofImage?: string | null;
}): Promise<void> {
  const data: Record<string, unknown> = {
    teacherId: params.teacherId,
    workspaceCode: params.workspaceCode,
    teacherName: params.teacherName.slice(0, 80),
    planId: params.plan.id,
    planName: params.plan.name.slice(0, 120),
    amount: params.plan.price,
    currency: params.plan.currency || 'ج.م',
    method: params.method,
    reference: params.reference.trim().slice(0, 120),
    status: 'PENDING',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  const callerEmail = auth.currentUser?.email?.trim().toLowerCase();
  if (callerEmail) data.teacherEmail = callerEmail.slice(0, 160);
  if (params.proofImage) data.proofImage = params.proofImage;
  await setDoc(doc(collection(db, 'plan_requests')), data);
}

export async function fetchPlanRequestsPage(
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: PlanRequest[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const q = lastDoc
    ? query(collection(db, 'plan_requests'), orderBy('createdAt', 'desc'), startAfter(lastDoc), limit(pageSize))
    : query(collection(db, 'plan_requests'), orderBy('createdAt', 'desc'), limit(pageSize));
  const snap = await getDocs(q);
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlanRequest, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchPlanRequests(teacherId?: string): Promise<PlanRequest[]> {
  const base = collection(db, 'plan_requests');
  const q = teacherId
    ? query(base, where('teacherId', '==', teacherId), limit(25))
    : query(base, orderBy('createdAt', 'desc'), limit(25));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlanRequest, 'id'>) }));
  return teacherId
    ? rows.sort((a, b) => (tsToDate(b.createdAt)?.getTime() ?? 0) - (tsToDate(a.createdAt)?.getTime() ?? 0))
    : rows;
}

/** Owner 1-click approval: records the payment, applies plan limits to the workspace, closes the request. */
export async function approvePlanRequest(params: {
  ownerUid: string;
  request: PlanRequest;
  workspace: TeacherWorkspace;
  plan: PlatformPlan;
}): Promise<void> {
  const { request: r, workspace, plan, ownerUid } = params;
  await recordPlatformPayment({
    ownerUid,
    workspace,
    plan,
    amount: r.amount,
    method: r.method === 'VODAFONE_CASH' ? 'WALLET' : 'TRANSFER',
    notes: `طلب ترقية #${r.id.slice(0, 6)} — مرجع: ${r.reference || '—'}`,
    approveRequestId: r.id,
  });

  const userEmailSnap = r.teacherEmail
    ? null
    : await getDoc(doc(db, 'users', r.teacherId)).catch(() => null);
  const teacherEmail = (r.teacherEmail || (userEmailSnap?.data()?.email as string | undefined) || '').trim();
  if (teacherEmail) {
    const now = new Date();
    const currentEnd = tsToDate(workspace.planExpiresAt ?? workspace.subscriptionExpiresAt);
    const start = currentEnd && currentEnd > now ? currentEnd : now;
    const expiry = new Date(start.getTime() + plan.durationDays * 86_400_000);
    void sendPlanUpgradedEmail(teacherEmail, {
      teacherName: workspace.teacherName || r.teacherName,
      planName: plan.name,
      expiryDate: expiry.toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
      maxStudents: plan.maxStudents === null ? 'غير محدود' : String(plan.maxStudents ?? STARTER_LIMITS.maxStudents),
      maxAssistants: plan.maxAssistants === null ? 'غير محدود' : String(plan.maxAssistants ?? 0),
    }).catch(() => undefined);
  }
}

export async function rejectPlanRequest(
  requestId: string,
  note: string,
  reviewerUid?: string
): Promise<void> {
  await updateDoc(doc(db, 'plan_requests', requestId), {
    status: 'REJECTED',
    reviewNote: note.trim().slice(0, 500),
    ...(reviewerUid ? { reviewedBy: reviewerUid } : {}),
    reviewedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

// --- INTERNAL AD MANAGER (platform_ads) ---

const ADS_CACHE_PREFIX = 'nexora_ads_cache_v1_';
const ADS_CACHE_TTL_MS = 15 * 60 * 1000;

export async function fetchAllPlatformAds(): Promise<PlatformAd[]> {
  const snap = await getDocs(
    query(collection(db, 'platform_ads'), orderBy('createdAt', 'desc'), limit(100))
  ).catch(() => getDocs(query(collection(db, 'platform_ads'), limit(100))));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformAd, 'id'>) }));
}

export async function fetchActivePlatformAds(
  placement: 'student_portal' | 'teacher_starter'
): Promise<PlatformAd[]> {
  const cacheKey = `${ADS_CACHE_PREFIX}${placement}`;
  try {
    const raw = sessionStorage.getItem(cacheKey);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts: number; ads: PlatformAd[] };
      if (Date.now() - parsed.ts < ADS_CACHE_TTL_MS && Array.isArray(parsed.ads)) {
        return parsed.ads;
      }
    }
  } catch {
    /* ignore sessionStorage errors */
  }

  const snap = await getDocs(
    query(collection(db, 'platform_ads'), where('isActive', '==', true), limit(5))
  );
  const nowMs = Date.now();
  const active = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PlatformAd, 'id'>) }))
    .filter((ad) => {
      if (ad.placement !== placement && ad.placement !== 'both') return false;
      const startMs = tsToDate(ad.startsAt)?.getTime();
      const endMs = tsToDate(ad.endsAt)?.getTime();
      if (startMs && nowMs < startMs) return false;
      if (endMs && nowMs > endMs) return false;
      return true;
    });

  try {
    sessionStorage.setItem(cacheKey, JSON.stringify({ ts: nowMs, ads: active }));
  } catch {
    /* ignore */
  }
  return active;
}

export async function savePlatformAd(params: {
  id?: string;
  title: string;
  sponsorName: string;
  bannerMode: PlatformAd['bannerMode'];
  templateId?: string | null;
  headline: string;
  subheadline?: string | null;
  ctaText: string;
  accentTheme: PlatformAd['accentTheme'];
  imageUrl?: string | null;
  targetUrl: string;
  placement: PlatformAd['placement'];
  isActive: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
}): Promise<void> {
  const ref = params.id ? doc(db, 'platform_ads', params.id) : doc(collection(db, 'platform_ads'));
  const payload = {
    title: params.title.trim().slice(0, 120),
    sponsorName: params.sponsorName.trim().slice(0, 100),
    bannerMode: params.bannerMode,
    templateId: params.templateId || null,
    headline: params.headline.trim().slice(0, 160),
    subheadline: params.subheadline?.trim().slice(0, 160) || null,
    ctaText: params.ctaText.trim().slice(0, 50),
    accentTheme: params.accentTheme,
    imageUrl: params.imageUrl?.trim() || null,
    targetUrl: params.targetUrl.trim(),
    placement: params.placement,
    isActive: params.isActive,
    startsAt: params.startsAt ? Timestamp.fromDate(params.startsAt) : null,
    endsAt: params.endsAt ? Timestamp.fromDate(params.endsAt) : null,
    updatedAt: serverTimestamp(),
  };

  if (params.id) {
    await updateDoc(ref, payload);
  } else {
    await setDoc(ref, {
      ...payload,
      impressionsCount: 0,
      clicksCount: 0,
      createdAt: serverTimestamp(),
    });
  }
}

export async function togglePlatformAdActive(adId: string, isActive: boolean): Promise<void> {
  await updateDoc(doc(db, 'platform_ads', adId), {
    isActive,
    updatedAt: serverTimestamp(),
  });
}

export async function deletePlatformAd(adId: string): Promise<void> {
  await deleteDoc(doc(db, 'platform_ads', adId));
}

export async function trackAdImpression(adId: string): Promise<void> {
  if (!adId || adId.startsWith('house_')) return;
  const seenKey = `nexora_ad_imp_${adId}`;
  try {
    if (sessionStorage.getItem(seenKey) === '1') return;
    sessionStorage.setItem(seenKey, '1');
  } catch {
    /* ignore */
  }
  await updateDoc(doc(db, 'platform_ads', adId), {
    impressionsCount: increment(1),
  }).catch(() => undefined);
}

export async function trackAdClick(adId: string): Promise<void> {
  if (!adId || adId.startsWith('house_')) return;
  await updateDoc(doc(db, 'platform_ads', adId), {
    clicksCount: increment(1),
  }).catch(() => undefined);
}

// --- SECURITY & AUDIT LOGS (OWNER ONLY READ/MANAGE) ---

export async function fetchSecurityLogsPage(
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: SecurityLog[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const q = lastDoc
    ? query(collection(db, 'security_logs'), orderBy('createdAt', 'desc'), startAfter(lastDoc), limit(pageSize))
    : query(collection(db, 'security_logs'), orderBy('createdAt', 'desc'), limit(pageSize));
  const snap = await getDocs(q);
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityLog, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchSecurityLogs(max = 25): Promise<SecurityLog[]> {
  const snap = await getDocs(
    query(collection(db, 'security_logs'), orderBy('createdAt', 'desc'), limit(max))
  );
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SecurityLog, 'id'>) }));
}

export async function updateSecurityLogResolution(
  logId: string,
  resolved: boolean,
  resolvedNote?: string
): Promise<void> {
  await updateDoc(doc(db, 'security_logs', logId), {
    resolved,
    resolvedNote: resolvedNote?.trim() || null,
    resolvedAt: resolved ? serverTimestamp() : null,
  });
}

export async function deleteSecurityLog(logId: string): Promise<void> {
  await deleteDoc(doc(db, 'security_logs', logId));
}

// --- OWNER BROADCASTS (WEB PUSH + IN-APP INBOX) ---

function resolveAudienceKeys(audience: BroadcastAudience): string[] {
  switch (audience.type) {
    case 'all':
      return ['all'];
    case 'teachers':
      return ['teachers'];
    case 'assistants':
      return ['assistants'];
    case 'teacher':
      return [`teacher:${audience.teacherUid}`];
    case 'plan':
      return [`plan:${audience.planId}`];
  }
}

export async function fetchBroadcastMessages(): Promise<BroadcastMessage[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'broadcast_messages'), orderBy('createdAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastMessage, 'id'>) }));
  } catch {
    const snap = await getDocs(query(collection(db, 'broadcast_messages'), limit(50)));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BroadcastMessage, 'id'>) }));
  }
}

export async function createBroadcastMessage(params: {
  ownerUid: string;
  title: string;
  body: string;
  url?: string;
  audience: BroadcastAudience;
  audienceLabel: string;
}): Promise<string> {
  const ref = doc(collection(db, 'broadcast_messages'));
  const cleanUrl = params.url?.trim() || null;
  await setDoc(ref, {
    title: params.title.trim().slice(0, 80),
    body: params.body.trim().slice(0, 300),
    url: cleanUrl,
    audience: params.audience,
    audienceKeys: resolveAudienceKeys(params.audience),
    audienceLabel: params.audienceLabel.slice(0, 120),
    status: 'PENDING',
    createdBy: params.ownerUid,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteBroadcastMessage(messageId: string): Promise<void> {
  await deleteDoc(doc(db, 'broadcast_messages', messageId));
}

// --- PLATFORM ADMIN TEAM & PERMISSIONS (SUPER ADMIN ONLY) ---

export async function fetchAdminTeam(): Promise<AdminTeamMember[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'admin_team'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => ({ ...(d.data() as Omit<AdminTeamMember, 'uid'>), uid: d.id }));
  } catch {
    const snap = await getDocs(query(collection(db, 'admin_team'), limit(100)));
    return snap.docs.map((d) => ({ ...(d.data() as Omit<AdminTeamMember, 'uid'>), uid: d.id }));
  }
}

export async function createAdminTeamMember(params: {
  ownerUid: string;
  displayName: string;
  email: string;
  tempPassword: string;
  roleTitle: string;
  phone?: string;
  permissions: AdminPermissions;
}): Promise<{ uid: string; email: string; displayName: string }> {
  const displayName = params.displayName.trim().slice(0, 80);
  const email = params.email.trim().toLowerCase().slice(0, 120);
  const roleTitle = params.roleTitle.trim().slice(0, 60) || 'عضو فريق';
  const phone = (params.phone ?? '').trim().slice(0, 20);
  if (!displayName) throw new Error('يرجى إدخال الاسم الكامل.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('يرجى إدخال بريد إلكتروني صحيح.');
  if (params.tempPassword.length < 6) throw new Error('كلمة المرور المؤقتة يجب أن تكون 6 أحرف على الأقل.');

  const secondaryApp = initializeApp(
    firebaseConfig,
    `admin-team-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  attachAppCheck(secondaryApp);
  const secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
  if (import.meta.env.VITE_USE_EMULATORS === 'true') {
    connectAuthEmulator(secondaryAuth, 'http://127.0.0.1:9099', { disableWarnings: true });
  }

  let createdUser: User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, params.tempPassword);
    createdUser = cred.user;
    const uid = cred.user.uid;
    await updateProfile(cred.user, { displayName }).catch(() => undefined);

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      userId: uid,
      displayName,
      email,
      accountMode: 'ADMIN_STAFF',
      webPortalAllowed: true,
      mustChangePassword: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'admin_team', uid), {
      uid,
      displayName,
      email,
      roleTitle,
      ...(phone ? { phone } : {}),
      active: true,
      permissions: params.permissions,
      createdBy: params.ownerUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { uid, email, displayName };
  } catch (err) {
    if (createdUser) {
      await deleteUser(createdUser).catch(() => undefined);
    }
    const code = (err as { code?: string })?.code;
    if (code === 'auth/email-already-in-use') {
      throw new Error('هذا البريد الإلكتروني مسجّل بالفعل في النظام.');
    }
    throw err;
  } finally {
    await signOut(secondaryAuth).catch(() => undefined);
    await deleteApp(secondaryApp).catch(() => undefined);
  }
}

export async function updateAdminTeamMember(
  uid: string,
  patch: {
    displayName?: string;
    roleTitle?: string;
    permissions?: AdminPermissions;
    active?: boolean;
  }
): Promise<void> {
  const payload: {
    updatedAt: FieldValue;
    displayName?: string;
    roleTitle?: string;
    permissions?: AdminPermissions;
    active?: boolean;
  } = { updatedAt: serverTimestamp() };
  if (patch.displayName !== undefined) payload.displayName = patch.displayName.trim().slice(0, 80);
  if (patch.roleTitle !== undefined) payload.roleTitle = patch.roleTitle.trim().slice(0, 60);
  if (patch.permissions !== undefined) payload.permissions = patch.permissions;
  if (patch.active !== undefined) payload.active = patch.active;
  await updateDoc(doc(db, 'admin_team', uid), payload);
}

export async function deleteAdminTeamMember(uid: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'admin_team', uid));
  batch.delete(doc(db, 'users', uid));
  await batch.commit();
}
