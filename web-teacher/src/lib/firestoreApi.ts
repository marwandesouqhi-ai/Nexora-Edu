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
  setDoc,
  startAfter,
  sum,
  updateDoc,
  deleteDoc,
  where,
  writeBatch,
  Timestamp,
  type DocumentSnapshot,
} from 'firebase/firestore';
import { auth, db, storage, firebaseConfig, FIRESTORE_DATABASE_ID, attachAppCheck } from './firebase';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { compressImage } from './imageCompressor';
import { sanitizeFileName, validateSafePdf } from './fileSecurity';
import { addDailyUsage } from './dailyLimits';
import { sendAssistantInviteEmail, sendPlanUpgradedEmail } from '../services/emailService';
import { logFirestoreFailure, withAudit } from './securityLog';
import { trackWorkspaceReads } from './telemetryTracker';
import {
  decryptIfEncrypted,
  encryptOrPlain,
  generateWorkspaceKeyBase64,
  importWorkspaceKey,
} from './crypto';
import { generateCode, normalizeArabicName, todayDateKey } from './utils';
import type {
  AssistantInviteCode,
  AttendanceSessionDoc,
  AttendanceStatus,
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
  StaffAccess,
  Student,
  StudyMaterial,
  Subscription,
  SupportTicket,
  TeacherExpense,
  TeacherWorkspace,
  WorkspaceBranding,
  WorkspaceSummary,
} from '../types/models';
import { userMessage } from '../lib/userMessage';

export async function getOrCreateWorkspaceCryptoKey(teacherId: string): Promise<CryptoKey | null> {
  const keyRef = doc(db, 'workspace_keys', teacherId);
  const snap = await getDoc(keyRef);
  if (snap.exists()) {
    const keyMaterial = snap.data().keyMaterial as string | undefined;
    if (keyMaterial) return importWorkspaceKey(keyMaterial);
  }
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
  planId: string | null;
} | null> {
  const snap = await getDocs(
    query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))
  );
  if (snap.empty) return null;
  const d = snap.docs[0];
  const data = d.data();
  return {
    workspaceCode: d.id,
    planId: typeof data.planId === 'string' ? data.planId : null,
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
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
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
 * a student of several teachers, so the lookup is always scoped to one workspace. Phones stay encrypted, which
 * attendance does not use.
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
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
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
  nextGroupsCount?: number;
  /** Called once a NEW student is saved (with the generated codes), after the portal card is published. */
  onCreated?: (student: Student) => void;
}): Promise<boolean> {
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
    nextGroupsCount,
    onCreated,
  } = params;

  // Dirty check on edit: skip write when nothing actually changed
  if (existing) {
    const unchanged =
      fullName.trim() === existing.fullName &&
      gradeLevel.trim() === existing.gradeLevel &&
      groupName.trim() === existing.groupName &&
      (phone?.trim() || '') === (existing.phone || '') &&
      (guardianPhone?.trim() || '') === (existing.guardianPhone || '') &&
      monthlyFee === existing.monthlyFee &&
      (notes?.trim() || '') === (existing.notes || '');
    if (unchanged) return false;
  }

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
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        writesCount: increment(2),
        ...(feeDelta !== 0 ? { totalExpectedMonthlyFee: increment(feeDelta) } : {}),
        ...(typeof nextGroupsCount === 'number' ? { groupsCount: nextGroupsCount } : {}),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  } else {
    const stuRef = doc(collection(db, 'students'));
    const joinCode = generateCode('STU');
    const guardianCode = generateCode('PAR');

    await addDailyUsage(batch, { teacherId, planId: ws?.planId, kind: 'students', id: stuRef.id });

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
        writesCount: increment(5),
        storageBytes: increment(1800),
        ...(typeof nextGroupsCount === 'number' ? { groupsCount: nextGroupsCount } : {}),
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

  await withAudit(
    {
      action: existing ? 'تعديل بيانات طالب' : 'إضافة طالب جديد',
      targetResource: 'students',
      extraDetails: `الطالب: ${fullName.trim()}`,
    },
    () => batch.commit()
  );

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
  if (!existing && createdStudent) onCreated?.(createdStudent);
  return true;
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
      writesCount: increment(3),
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
  await withAudit(
    {
      action: 'حذف / أرشفة سجل طالب',
      targetResource: 'students',
      extraDetails: `الطالب: ${student.fullName}`,
    },
    () => batch.commit()
  );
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
}): Promise<boolean> {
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

  // Dirty check: skip redundant write if status already matches and not checking out
  if (!isCheckOut && prevEntry && prevEntry.status === status) {
    return false;
  }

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
  if (!attExists || !prevEntry) {
    const ws = await findTeacherWorkspaceDoc(teacherId);
    await addDailyUsage(batch, {
      teacherId,
      planId: ws?.planId,
      kind: 'attendance',
      id: student.id,
      dateKey,
    });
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

  // Telemetry only written by Teacher (QR-only assistants cannot write workspace_summaries).
  if (recordedByRole === 'TEACHER') {
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        writesCount: increment(2),
        ...(attExists ? {} : { storageBytes: increment(600) }),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  await withAudit(
    {
      action: 'تسجيل حضور / غياب طالب',
      targetResource: 'attendance_sessions',
      actorRole: recordedByRole,
      extraDetails: `الطالب: ${student.fullName} — التاريخ: ${dateKey}`,
    },
    () => batch.commit()
  );

  await patchPortalCard(student, {
    [`attendance.${dateKey}`]: {
      status: nextEntry.status,
      checkIn: nextEntry.checkInTime ?? null,
      checkOut: nextEntry.checkOutTime ?? null,
    },
  });
  return true;
}

/** Bulk attendance in writeBatch chunks: skips unchanged rows, bundles session + student docs + telemetry. */
export async function recordBulkAttendanceBatch(params: {
  teacherId: string;
  students: Student[];
  dateKey: string;
  status: AttendanceStatus;
  recordedByUid: string;
  recordedByRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  existingSession: AttendanceSessionDoc;
}): Promise<{ updated: number; skipped: number }> {
  const { teacherId, students, dateKey, status, recordedByUid, recordedByRole, existingSession } = params;
  const targets = students.filter((s) => existingSession.entries[s.id]?.status !== status);
  if (targets.length === 0) return { updated: 0, skipped: students.length };

  const now = new Date();
  const timeLabel = now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
  const entriesPatch: Record<string, Record<string, unknown>> = {};
  let newStorageBytes = 0;

  targets.forEach((stu) => {
    const prevEntry = existingSession.entries[stu.id];
    if (!prevEntry) newStorageBytes += 600;
    entriesPatch[stu.id] = {
      studentId: stu.id,
      studentName: stu.fullName,
      groupName: stu.groupName,
      status,
      checkInMillis: prevEntry?.checkInMillis ?? (status === 'PRESENT' || status === 'LATE' ? now.getTime() : null),
      checkOutMillis: prevEntry?.checkOutMillis ?? null,
      checkInTime: prevEntry?.checkInTime ?? (status === 'PRESENT' || status === 'LATE' ? timeLabel : null),
      checkOutTime: prevEntry?.checkOutTime ?? null,
      recordedViaQr: prevEntry?.recordedViaQr || false,
      recordedByUid,
      recordedByRole,
    };
  });

  // Security rules read each student doc, and one batch allows only 20 such reads.
  const CHUNK = 10;
  const planId = (await findTeacherWorkspaceDoc(teacherId))?.planId;
  // All or nothing for the trial quota: check the whole class before the first chunk is saved.
  const unrecorded = targets.filter((s) => !existingSession.entries[s.id]).map((s) => s.id);
  await addDailyUsage(writeBatch(db), { teacherId, planId, kind: 'attendance', id: unrecorded, dateKey });
  for (let i = 0; i < targets.length; i += CHUNK) {
    const slice = targets.slice(i, i + CHUNK);
    const batch = writeBatch(db);
    await addDailyUsage(batch, {
      teacherId,
      planId,
      kind: 'attendance',
      id: slice.filter((stu) => !existingSession.entries[stu.id]).map((stu) => stu.id),
      dateKey,
    });
    batch.set(
      doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`),
      {
        teacherId,
        dateKey,
        entries: Object.fromEntries(slice.map((stu) => [stu.id, entriesPatch[stu.id]])),
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
    if (i === 0) {
      if (recordedByRole === 'TEACHER') {
        batch.set(
          doc(db, 'workspace_summaries', teacherId),
          {
            teacherId,
            writesCount: increment(targets.length + 1),
            ...(newStorageBytes > 0 ? { storageBytes: increment(newStorageBytes) } : {}),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
    }
    slice.forEach((stu) => {
      const prevEntry = existingSession.entries[stu.id];
      const next = entriesPatch[stu.id];
      batch.set(
        doc(db, 'attendance', `${stu.id}_${dateKey}`),
        {
          teacherId,
          studentId: stu.id,
          studentName: stu.fullName,
          groupName: stu.groupName,
          dateKey,
          status,
          checkInTime: next.checkInTime,
          checkOutTime: next.checkOutTime,
          studentUid: stu.studentUid || null,
          guardianUid: stu.guardianUid || null,
          updatedAt: serverTimestamp(),
          ...(prevEntry
            ? {}
            : {
                recordedBy: recordedByRole === 'ASSISTANT' ? 'ASSISTANT' : 'TEACHER',
                createdAt: serverTimestamp(),
              }),
        },
        { merge: true }
      );
    });
    await withAudit(
      {
        action: 'تسجيل حضور جماعي',
        targetResource: 'attendance_sessions',
        actorRole: recordedByRole,
        extraDetails: `${slice.length} طالب — التاريخ: ${dateKey}`,
      },
      () => batch.commit()
    );
  }

  void Promise.allSettled(
    targets.slice(0, 50).map((stu) => {
      const next = entriesPatch[stu.id];
      return patchPortalCard(stu, {
        [`attendance.${dateKey}`]: {
          status,
          checkIn: (next.checkInTime as string | null) ?? null,
          checkOut: (next.checkOutTime as string | null) ?? null,
        },
      });
    })
  );

  return { updated: targets.length, skipped: students.length - targets.length };
}

export async function fetchMonthSubscriptionsPage(
  teacherId: string,
  monthKey: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: Subscription[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) => {
    const parts = [
      where('teacherId', '==', teacherId),
      where('monthKey', '==', monthKey),
      ...(withOrder ? [orderBy('studentName')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize),
    ];
    return query(collection(db, 'subscriptions'), ...parts);
  };
  const snap = await getDocs(makeQ(true)).catch(() => getDocs(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Subscription, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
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
}): Promise<boolean> {
  const { teacherId, student, monthKey, paidAmount, method, notes, existing } = params;
  // Dirty check: skip write when values match existing record
  if (
    existing &&
    existing.paidAmount === paidAmount &&
    existing.paymentMethod === method &&
    (existing.notes ?? '') === (notes?.trim() ?? '')
  ) {
    return false;
  }

  const subId = `${student.id}_${monthKey}`;
  const amount = existing?.amount ?? student.monthlyFee;
  const status =
    paidAmount >= amount ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
  const prevPaid = existing?.paidAmount ?? 0;
  const delta = paidAmount - prevPaid;

  const batch = writeBatch(db);
  if (!existing || delta > 0) {
    const ws = await findTeacherWorkspaceDoc(teacherId);
    await addDailyUsage(batch, { teacherId, planId: ws?.planId, kind: 'payments', id: subId });
  }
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

  batch.set(
    doc(db, 'workspace_summaries', teacherId),
    {
      teacherId,
      writesCount: increment(2),
      ...(existing ? {} : { storageBytes: increment(700) }),
      ...(delta !== 0
        ? {
            currentMonthKey: monthKey,
            monthlyCollectedRevenue: increment(delta),
            paidByMonth: { [monthKey]: increment(delta) },
          }
        : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  await withAudit(
    {
      action: 'تسجيل دفع اشتراك طالب',
      targetResource: 'subscriptions',
      extraDetails: `الطالب: ${student.fullName} — الشهر: ${monthKey}`,
    },
    () => batch.commit()
  );

  await patchPortalCard(student, {
    [`subs.${monthKey}`]: {
      amount,
      paid: paidAmount,
      status,
      paidDate: todayDateKey(),
    },
  });
  return true;
}

export async function fetchAnnouncementsPage(
  teacherId: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: GroupAnnouncement[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'group_announcements'),
      where('teacherId', '==', teacherId),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocs(makeQ(true)).catch(() => getDocs(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GroupAnnouncement, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchAnnouncements(teacherId: string): Promise<GroupAnnouncement[]> {
  return (await fetchAnnouncementsPage(teacherId, null, 25)).items;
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
  // Use already-loaded students when targeting a group to avoid scanning the full collection on every message;
  // fall back to full list only for broadcast to 'الكل' when more than 1 page may exist.
  const everyone =
    students.length >= 25
      ? await fetchAllStudents(teacherId, null)
      : students;
  const targetStudents =
    groupName === 'الكل' ? everyone : everyone.filter((s) => s.groupName === groupName);
  const recipientSet = new Set<string>();
  targetStudents.forEach((s) => {
    if (s.studentUid) recipientSet.add(s.studentUid);
    if (s.guardianUid) recipientSet.add(s.guardianUid);
  });

  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'group_announcements')), {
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
  if (senderRole === 'TEACHER') {
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      { teacherId, writesCount: increment(1), storageBytes: increment(500), updatedAt: serverTimestamp() },
      { merge: true }
    );
  }

  await withAudit(
    {
      action: 'إرسال إشعار / رسالة جماعية',
      targetResource: 'group_announcements',
      actorRole: senderRole,
      extraDetails: `المجموعة: ${groupName}`,
    },
    () => batch.commit()
  );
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
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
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
    canManageExams: Boolean(params.canManageExams),
    canManageLessons: Boolean(params.canManageLessons),
    canManageRequests: Boolean(params.canManageRequests),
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
  await withAudit(
    {
      action: 'إنشاء كود دعوة مساعد',
      targetResource: 'assistant_codes',
      extraDetails: `المساعد: ${params.assistantName.trim()}`,
    },
    () => batch.commit()
  );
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
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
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
    canManageExams: Boolean(params.canManageExams),
    canManageLessons: Boolean(params.canManageLessons),
    canManageRequests: Boolean(params.canManageRequests),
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
      canManageExams: Boolean(params.canManageExams),
      canManageLessons: Boolean(params.canManageLessons),
      canManageRequests: Boolean(params.canManageRequests),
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
      loginUrl: typeof window !== 'undefined' ? window.location.origin : 'https://nexora-edu-app.web.app',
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

    logFirestoreFailure(err, {
      action: 'إنشاء حساب مساعد مباشر',
      targetResource: 'staff_access',
      extraDetails: `البريد: ${email} — اسم المستخدم: ${username}`,
    });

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
      'active' | 'canScanQr' | 'canManageStudents' | 'canManageSubscriptions' | 'canSendGroupMessages' | 'canManageExams' | 'canManageLessons' | 'canManageRequests'
    >
  >
): Promise<void> {
  const runUpdate = async () => {
    const staffRef = doc(db, 'staff_access', assistantUid);
    const staffSnap = await getDoc(staffRef);
    if (staffSnap.exists()) {
      const prev = staffSnap.data();
      // Dirty check: skip write when no permission or active state changed
      const changed = (Object.keys(updates) as Array<keyof typeof updates>).some(
        (k) => prev[k] !== updates[k]
      );
      if (!changed) return;

      if (typeof updates.active === 'boolean') {
        const prevActive = Boolean(prev.active);
        const teacherId = prev.teacherId as string;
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
  };

  await withAudit(
    {
      action: 'تعديل صلاحيات مساعد',
      targetResource: 'staff_access',
      extraDetails: `معرّف المساعد: ${assistantUid}`,
    },
    runUpdate
  );
}

export async function fetchExamsPage(
  teacherId: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: ExamResult[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'exam_results'),
      where('teacherId', '==', teacherId),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocs(makeQ(true)).catch(() => getDocs(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchExams(teacherId: string): Promise<ExamResult[]> {
  return (await fetchExamsPage(teacherId, null, 25)).items;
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
  const ws = await findTeacherWorkspaceDoc(params.teacherId);
  const batch = writeBatch(db);
  await addDailyUsage(batch, {
    teacherId: params.teacherId,
    planId: ws?.planId,
    kind: 'exams',
    id: examRef.id,
  });
  batch.set(examRef, {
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
  batch.set(
    doc(db, 'workspace_summaries', params.teacherId),
    {
      teacherId: params.teacherId,
      examsCount: increment(1),
      writesCount: increment(1),
      storageBytes: increment(800),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  await withAudit(
    {
      action: 'تسجيل درجة امتحان',
      targetResource: 'exam_results',
      extraDetails: `الطالب: ${params.student.fullName} — الامتحان: ${params.examTitle.trim()}`,
    },
    () => batch.commit()
  );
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
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClassSchedule, 'id'>) }));
}

export async function createClassSchedule(params: {
  teacherId: string;
  teacherName: string;
  groupName: string;
  dayOfWeek: ClassSchedule['dayOfWeek'];
  startTime: string;
  endTime?: string | null;
  location?: string | null;
  notes?: string | null;
  recipientUids: string[];
}): Promise<string> {
  const ref = doc(collection(db, 'class_schedules'));
  const uids = Array.from(new Set(params.recipientUids.filter((u) => typeof u === 'string' && u.length > 0))).slice(0, 500);
  await setDoc(ref, {
    teacherId: params.teacherId,
    teacherName: params.teacherName.trim().slice(0, 80) || 'المدرس',
    groupName: params.groupName.trim().slice(0, 60),
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime.trim().slice(0, 20),
    endTime: params.endTime?.trim() ? params.endTime.trim().slice(0, 20) : null,
    location: params.location?.trim() ? params.location.trim().slice(0, 120) : null,
    notes: params.notes?.trim() ? params.notes.trim().slice(0, 400) : null,
    recipientUids: uids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteClassSchedule(scheduleId: string): Promise<void> {
  await deleteDoc(doc(db, 'class_schedules', scheduleId));
}

export async function fetchStudyMaterials(teacherId: string): Promise<StudyMaterial[]> {
  const snap = await getDocs(
    query(collection(db, 'study_materials'), where('teacherId', '==', teacherId), limit(50))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StudyMaterial, 'id'>) }));
}

export async function uploadStudyMaterialFile(teacherId: string, file: File): Promise<string> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isImage = /^image\/(jpeg|png|webp|gif|heic|heif|bmp|avif)$/.test(file.type);

  if (isPdf) {
    await validateSafePdf(file, 10 * 1024 * 1024, file.name);
    const base = sanitizeFileName(file.name.replace(/\.pdf$/i, ''), 72);
    const safeName = `${base}.pdf`;
    const fileRef = storageRef(storage, `materials/${teacherId}/${Date.now()}_${safeName}`);
    await uploadBytes(fileRef, file, {
      contentType: 'application/pdf',
      contentDisposition: `inline; filename="${safeName}"`,
    });
    return getDownloadURL(fileRef);
  }

  if (isImage) {
    const compressed = await compressImage(file, 'studyMaterial');
    const ext = compressed.mime === 'image/webp' ? 'webp' : 'jpg';
    const base = sanitizeFileName(file.name.replace(/\.[^.]+$/, ''), 72);
    const safeName = `${base}.${ext}`;
    const fileRef = storageRef(storage, `materials/${teacherId}/${Date.now()}_${safeName}`);
    await uploadBytes(fileRef, compressed.blob, {
      contentType: compressed.mime,
      contentDisposition: `inline; filename="${safeName}"`,
    });
    return getDownloadURL(fileRef);
  }

  throw new Error('يُسمح فقط بملفات PDF الآمنة أو صور (PNG / JPG / WEBP).');
}

export async function createStudyMaterial(params: {
  teacherId: string;
  teacherName: string;
  groupName: string;
  materialType: StudyMaterial['materialType'];
  title: string;
  description?: string | null;
  resourceUrl?: string | null;
  dueDateLabel?: string | null;
  recipientUids: string[];
}): Promise<string> {
  const ref = doc(collection(db, 'study_materials'));
  const uids = Array.from(new Set(params.recipientUids.filter((u) => typeof u === 'string' && u.length > 0))).slice(0, 500);
  const rawUrl = params.resourceUrl?.trim() || '';
  const validUrl = rawUrl && /^https:\/\/.+/.test(rawUrl) ? rawUrl.slice(0, 600) : null;
  await setDoc(ref, {
    teacherId: params.teacherId,
    teacherName: params.teacherName.trim().slice(0, 80) || 'المدرس',
    groupName: params.groupName.trim().slice(0, 60),
    materialType: params.materialType,
    title: params.title.trim().slice(0, 120),
    description: params.description?.trim() ? params.description.trim().slice(0, 1000) : null,
    resourceUrl: validUrl,
    dueDateLabel: params.dueDateLabel?.trim() ? params.dueDateLabel.trim().slice(0, 40) : null,
    recipientUids: uids,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deleteStudyMaterial(materialId: string): Promise<void> {
  await deleteDoc(doc(db, 'study_materials', materialId));
}

export async function fetchTeacherExpensesPage(
  teacherId: string,
  monthKey: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 25
): Promise<{ items: TeacherExpense[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'teacher_expenses'),
      where('teacherId', '==', teacherId),
      where('monthKey', '==', monthKey),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocs(makeQ(true)).catch(() => getDocs(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherExpense, 'id'>) }))
      .filter((e) => e.isDeleted !== true),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchTeacherExpenses(
  teacherId: string,
  monthKey: string
): Promise<TeacherExpense[]> {
  return (await fetchTeacherExpensesPage(teacherId, monthKey, null, 25)).items;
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
  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'teacher_expenses')), {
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
  batch.set(
    doc(db, 'workspace_summaries', params.teacherId),
    { teacherId: params.teacherId, writesCount: increment(1), storageBytes: increment(600), updatedAt: serverTimestamp() },
    { merge: true }
  );
  await withAudit(
    {
      action: 'إضافة مصروف للمعلم',
      targetResource: 'teacher_expenses',
      extraDetails: `البند: ${params.title.trim()}`,
    },
    () => batch.commit()
  );
}

export async function deleteTeacherExpense(expenseId: string): Promise<void> {
  await withAudit(
    {
      action: 'حذف / أرشفة مصروف',
      targetResource: 'teacher_expenses',
      extraDetails: `معرّف المصروف: ${expenseId}`,
    },
    () =>
      updateDoc(doc(db, 'teacher_expenses', expenseId), {
        isDeleted: true,
        deletedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
  );
}

// --- PLATFORM OWNER ---

export async function fetchAllWorkspaces(): Promise<TeacherWorkspace[]> {
  const snap = await getDocs(query(collection(db, 'teacher_workspaces'), limit(500)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherWorkspace, 'id'>) }));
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

export async function fetchStudentCountsByTeacher(
  ownerUids: string[]
): Promise<Record<string, number>> {
  const entries = await Promise.all(
    ownerUids.map(async (uid) => {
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
  durationDays: number;
  maxStudents?: number | null;
  maxAssistants?: number | null;
  features?: PlanFeatures | null;
  dailyLimits?: PlatformPlan['dailyLimits'];
  description?: string;
  active: boolean;
}): Promise<void> {
  const ref = params.id ? doc(db, 'platform_plans', params.id) : doc(collection(db, 'platform_plans'));
  const data = {
    name: params.name.trim(),
    tier: params.tier,
    price: params.price,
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
  /** Centre identity (customBranding add-on); null when unset, expired or suspended. */
  branding: WorkspaceBranding | null;
  workspaceCode: string | null;
  subscriptionStatus: string;
  trialExpired?: boolean;
  expiresAt: Date | null;
  students: number;
  /** Active assistants + pending invites. null when the viewer may not read them. */
  assistants: number | null;
}

export function planUsageFromWorkspace(
  ws: Partial<TeacherWorkspace> | null,
  counts: { students: number; assistants: number | null }
): PlanUsage {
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
      branding: null,
      workspaceCode: ws?.workspaceCode ?? null,
      subscriptionStatus: ws?.status === 'SUSPENDED' ? 'suspended' : 'expired',
      expiresAt,
      students: counts.students,
      assistants: counts.assistants,
    };
  }

  return {
    planId: ws?.planId || 'starter',
    planName: ws?.planName || 'Starter (مجانية)',
    maxStudents: resolveLimit(ws?.planMaxStudents, STARTER_LIMITS.maxStudents),
    maxAssistants: resolveLimit(ws?.planMaxAssistants, STARTER_LIMITS.maxAssistants),
    features: resolvePlanFeatures(ws),
    customFeatureOverrides: ws?.customFeatureOverrides ?? {},
    branding: ws?.branding ?? null,
    workspaceCode: ws?.workspaceCode ?? null,
    subscriptionStatus: ws?.subscriptionStatus || (ws?.planId && ws.planId !== 'starter' ? 'active' : 'active_free'),
    expiresAt,
    trialExpired: trialExpired && ws?.status !== 'SUSPENDED',
    students: counts.students,
    assistants: counts.assistants,
  };
}

export async function fetchPlanUsage(teacherId: string, viewerIsAssistant = false): Promise<PlanUsage> {
  const wsSnap = await getDocs(
    query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))
  ).catch(() => null);
  trackWorkspaceReads(teacherId, 1);

  const ws = wsSnap && !wsSnap.empty ? (wsSnap.docs[0].data() as Partial<TeacherWorkspace>) : null;
  const needLegacyStudents = typeof ws?.studentsCount !== 'number';
  const needLegacyAssistants = !viewerIsAssistant && typeof ws?.assistantsCount !== 'number';

  const [summarySnap, legacyStudentsCount, staffCount, invitesSnap] = await Promise.all([
    needLegacyStudents ? getDoc(doc(db, 'workspace_summaries', teacherId)).catch(() => null) : Promise.resolve(null),
    needLegacyStudents ? countActiveStudents(teacherId) : Promise.resolve(0),
    needLegacyAssistants
      ? getCountFromServer(
          query(collection(db, 'staff_access'), where('teacherId', '==', teacherId), where('active', '==', true))
        ).catch(() => null)
      : Promise.resolve(null),
    needLegacyAssistants
      ? getDocs(query(collection(db, 'assistant_codes'), where('teacherId', '==', teacherId), limit(100))).catch(
          () => null
        )
      : Promise.resolve(null),
  ]);

  const summaryActive = summarySnap?.exists() ? summarySnap.data()?.activeStudentsCount : undefined;
  const activeStudents =
    typeof ws?.studentsCount === 'number'
      ? ws.studentsCount
      : typeof summaryActive === 'number' && summaryActive >= 0
      ? summaryActive
      : legacyStudentsCount;

  let assistants: number | null = null;
  if (!viewerIsAssistant) {
    if (typeof ws?.assistantsCount === 'number') {
      assistants = ws.assistantsCount;
    } else if (staffCount || invitesSnap) {
      const pendingInvites = invitesSnap ? invitesSnap.docs.filter((d) => !d.data().claimedByUid).length : 0;
      assistants = (staffCount?.data().count ?? 0) + pendingInvites;
    }
  }

  return planUsageFromWorkspace(ws, { students: activeStudents, assistants });
}

/** Owner-only (enforced by firestore.rules); the live workspace listener pushes it to every open session. */
export async function updateWorkspaceBranding(
  workspaceCode: string,
  branding: WorkspaceBranding | null
): Promise<void> {
  const clean: WorkspaceBranding | null = branding
    ? {
        centerName: branding.centerName?.trim() || null,
        tagline: branding.tagline?.trim() || null,
        logoDataUrl: branding.logoDataUrl || null,
        accentColor: branding.accentColor || null,
      }
    : null;
  await updateDoc(doc(db, 'teacher_workspaces', workspaceCode), {
    branding: clean,
    updatedAt: serverTimestamp(),
  });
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

  const batch = writeBatch(db);
  batch.set(doc(collection(db, 'plan_requests')), data);
  batch.set(
    doc(db, 'workspace_summaries', params.teacherId),
    {
      teacherId: params.teacherId,
      writesCount: increment(1),
      ...(params.proofImage
        ? { filesCount: increment(1), storageBytes: increment(Math.round(params.proofImage.length * 0.75)) }
        : {}),
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  await withAudit(
    {
      action: 'إرسال طلب ترقية باقة',
      targetResource: 'plan_requests',
      extraDetails: `الباقة: ${params.plan.name}`,
    },
    () => batch.commit()
  );
}

export async function fetchPlanRequestsPage(
  teacherId: string,
  lastDoc: DocumentSnapshot | null = null,
  pageSize = 20
): Promise<{ items: PlanRequest[]; lastVisible: DocumentSnapshot | null; hasMore: boolean }> {
  const makeQ = (withOrder: boolean) =>
    query(
      collection(db, 'plan_requests'),
      where('teacherId', '==', teacherId),
      ...(withOrder ? [orderBy('createdAt', 'desc')] : []),
      ...(withOrder && lastDoc ? [startAfter(lastDoc)] : []),
      limit(pageSize)
    );
  const snap = await getDocs(makeQ(true)).catch(() => getDocs(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const items = snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<PlanRequest, 'id'>) }))
    .sort((a, b) => (tsToDate(b.createdAt)?.getTime() ?? 0) - (tsToDate(a.createdAt)?.getTime() ?? 0));
  return {
    items,
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function fetchPlanRequests(teacherId?: string): Promise<PlanRequest[]> {
  if (teacherId) return (await fetchPlanRequestsPage(teacherId, null, 20)).items;
  const snap = await getDocs(query(collection(db, 'plan_requests'), orderBy('createdAt', 'desc'), limit(25)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PlanRequest, 'id'>) }));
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

export async function rejectPlanRequest(requestId: string, note: string): Promise<void> {
  await updateDoc(doc(db, 'plan_requests', requestId), {
    status: 'REJECTED',
    reviewNote: note.trim().slice(0, 500),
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
