import { dropStalePortalCards, patchPortalCard, publishPortalCard, removePortalCards } from './portalApi';
import { attendanceDocId, attendanceSlot, inGroup, NO_GROUP, withGroups, type GroupRow } from './groups';
import { toCharge } from './enrollmentApi';
import { guardianUidsOf } from './utils';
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
import type { QueryConstraint } from 'firebase/firestore';
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getCountFromServer,
  getAggregateFromServer,
  getDoc,
  getDocs,
  getDocsFromCache,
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
import { httpsCallable } from 'firebase/functions';
import { db, functions, storage, firebaseConfig, FIRESTORE_DATABASE_ID, attachAppCheck } from './firebase';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { compressImage } from './imageCompressor';
import { sanitizeFileName, validateSafePdf } from './fileSecurity';
import { uploadToWorkspace } from './staffUpload';
import { addDailyUsage } from './dailyLimits';
import { logFirestoreFailure, withAudit } from './securityLog';
import { trackWorkspaceReads } from './telemetryTracker';
import {
  decryptIfEncrypted,
  encryptOrPlain,
  generateWorkspaceKeyBase64,
  importWorkspaceKey,
  isMasked,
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
  PlanFeatures,
  StaffAccess,
  Student,
  StudyMaterial,
  Subscription,
  SupportTicket,
  TeacherExpense,
  TeacherWorkspace,
  WorkspaceBranding,
  WorkspaceSummary,
  AttendanceSessionEntry,
} from '../types/models';
import { teacherOrigin } from './hosts';
import { WEAK_PASSWORD, isWeakPasswordCode } from './passwordRule';

/** Without a connection the device answers an unknown list with "empty". That is a failure to load, not an empty list. */
const getDocsOnline: typeof getDocs = async (q) => {
  const snap = await getDocs(q);
  if (snap.empty && snap.metadata.fromCache) throw new Error('offline: the list is not on this device');
  return snap;
};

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

type WorkspaceRef = { workspaceCode: string; planId: string | null };
const workspaceRefCache = new Map<string, { at: number; ws: WorkspaceRef }>();

/** The workspace's code and plan, without its counters: read once in five minutes, not once per student or grade. */
async function workspaceRef(teacherId: string): Promise<WorkspaceRef | null> {
  const hit = workspaceRefCache.get(teacherId);
  if (hit && Date.now() - hit.at < 5 * 60 * 1000) return hit.ws;
  const ws = await findTeacherWorkspaceDoc(teacherId);
  if (!ws) return null;
  workspaceRefCache.set(teacherId, { at: Date.now(), ws: { workspaceCode: ws.workspaceCode, planId: ws.planId } });
  return ws;
}
const workspacePlanId = async (teacherId: string) => (await workspaceRef(teacherId))?.planId ?? null;

export async function fetchWorkspaceSummary(teacherId: string): Promise<WorkspaceSummary | null> {
  const snap = await getDoc(doc(db, 'workspace_summaries', teacherId));
  if (!snap.exists()) return null;
  return snap.data() as WorkspaceSummary;
}

/** Students of a workspace, excluding soft-deleted ones (older docs have no isDeleted field). */
export async function countActiveStudents(teacherId: string): Promise<number> {
  const mine = where('teacherId', '==', teacherId);
  const gone = where('isDeleted', '==', true);
  const stopped = where('status', '==', 'INACTIVE');
  // a deleted record is stopped too, so the last count puts back what the other two take away twice
  const [all, deleted, inactive, both] = await Promise.all(
    [[mine], [mine, gone], [mine, stopped], [mine, gone, stopped]].map((w) => getCountFromServer(query(collection(db, 'students'), ...w)))
  );
  return Math.max(0, all.data().count - deleted.data().count - inactive.data().count + both.data().count);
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
  const students = await toStudents(snap.docs, cryptoKey);
  const lastVisible = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  return { students, lastVisible, hasMore: snap.docs.length === pageSize };
}

async function toStudents(docs: DocumentSnapshot[], cryptoKey: CryptoKey | null): Promise<Student[]> {
  return (
    await Promise.all(
      docs.map(async (d) => {
        const data = d.data() as Omit<Student, 'id'>;
        if (data.isDeleted === true) return null;
        const [phone, guardianPhone, notes] = await Promise.all([
          decryptIfEncrypted(data.phone, cryptoKey),
          decryptIfEncrypted(data.guardianPhone, cryptoKey),
          decryptIfEncrypted(data.notes, cryptoKey),
        ]);
        return {
          ...(await withGroups(data)),
          id: d.id,
          phone,
          guardianPhone,
          notes,
        } as Student;
      })
    )
  ).filter((s): s is Student => s !== null);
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
  return live ? ({ ...(await withGroups(live.data() as Omit<Student, 'id'>)), id: live.id } as Student) : null;
}

/** One record by its id, so a single change does not download the whole roster again. */
export async function fetchStudentById(teacherId: string, studentId: string, cryptoKey: CryptoKey | null): Promise<Student | null> {
  const snap = await getDoc(doc(db, 'students', studentId));
  trackWorkspaceReads(teacherId, 1);
  const data = snap.data() as Omit<Student, 'id'> | undefined;
  if (!data || data.teacherId !== teacherId || data.isDeleted === true) return null;
  return {
    ...(await withGroups(data)),
    id: snap.id,
    phone: await decryptIfEncrypted(data.phone, cryptoKey),
    guardianPhone: await decryptIfEncrypted(data.guardianPhone, cryptoKey),
    notes: await decryptIfEncrypted(data.notes, cryptoKey),
  } as Student;
}

/** Every active student, for actions that must not stop at the first page. */
export async function fetchAllStudents(teacherId: string, cryptoKey: CryptoKey | null, onPart?: (soFar: Student[]) => void): Promise<Student[]> {
  const all: Student[] = [];
  let last: DocumentSnapshot | null = null;
  let answered = false;
  if (onPart) {
    // what this device already keeps, shown until the server answers; it costs no reads
    void getDocsFromCache(query(collection(db, 'students'), where('teacherId', '==', teacherId), orderBy('fullName'), limit(500)))
      .then((snap) => toStudents(snap.docs, cryptoKey))
      .then((kept) => { if (!answered && kept.length) onPart(kept); })
      .catch(() => undefined);
  }
  for (;;) {
    const page = await fetchStudentsPage(teacherId, cryptoKey, last, last ? 200 : FIRST_PART);
    answered = true;
    all.push(...page.students);
    if (!page.hasMore) return all;
    onPart?.([...all]);
    last = page.lastVisible;
  }
}
/** A small first page, so a sheet can be worked on while the rest is on its way. */
const FIRST_PART = 40;

/** The names of a workspace's groups, one read per group; the roster itself is never downloaded. */
export async function fetchStudentGroupNames(teacherId: string): Promise<string[]> {
  const snap = await getDocs(query(collection(db, 'groups'), where('teacherId', '==', teacherId), limit(200)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const active = snap.docs.filter((d) => d.data().status === 'ACTIVE').map((d) => String(d.data().name));
  const known = snap.docs.map((d) => String(d.data().name));
  // an assistant who cannot read students still gets the groups that have their own record
  const older = await olderGroupNames(teacherId, known).catch(() => []);
  return [...active, ...older];
}

/**
 * Groups of students saved before groups had their own records. The names between two known ones are looked up directly,
 * about one read each. Every student write now records its groups, so once nothing is missing this device stops looking.
 */
async function olderGroupNames(teacherId: string, known: string[]): Promise<string[]> {
  const doneKey = `nx-groups-complete:${teacherId}`;
  try {
    if (localStorage.getItem(doneKey)) return [];
  } catch {
    // no storage: look again
  }
  const students = collection(db, 'students');
  const mine = where('teacherId', '==', teacherId);
  const find = async (...range: QueryConstraint[]) => {
    const snap = await getDocs(query(students, mine, ...range));
    trackWorkspaceReads(teacherId, Math.max(1, snap.size));
    return snap;
  };
  const found: string[] = [];
  const names = Array.from(new Set(known)).sort((a, b) => (a < b ? -1 : 1));
  await Promise.all(
    ['', ...names].map(async (from, i) => {
      const until = names[i];
      for (let after = from; found.length < 200; ) {
        const snap = await find(where('groupName', '>', after), ...(until ? [where('groupName', '<', until)] : []), orderBy('groupName'), limit(1));
        if (snap.empty) return;
        const name = String(snap.docs[0].data().groupName);
        after = name;
        if (name === NO_GROUP) continue;
        const live = (d: DocumentSnapshot) => d.data()?.isDeleted !== true;
        if (!live(snap.docs[0])) {
          const some = await find(where('groupName', '==', name), limit(10));
          if (some.size < 10 && !some.docs.some(live)) continue;
        }
        found.push(name);
      }
    })
  );
  if (!found.length) {
    try {
      localStorage.setItem(doneKey, '1');
    } catch {
      // looked up again next time
    }
  }
  return found;
}

/** The students of one group only, so filtering by a group does not download the whole roster. */
export async function fetchStudentsByGroup(
  teacherId: string,
  groupName: string,
  cryptoKey: CryptoKey | null
): Promise<Student[]> {
  const mine = where('teacherId', '==', teacherId);
  let snap = await getDocs(query(collection(db, 'students'), mine, where('groupNames', 'array-contains', groupName)));
  // records saved before groups had their own list
  if (snap.empty) snap = await getDocs(query(collection(db, 'students'), mine, where('groupName', '==', groupName)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  const students = await Promise.all(
    snap.docs.map(async (d) => {
      const data = d.data() as Omit<Student, 'id'>;
      if (data.isDeleted === true) return null;
      return {
        ...(await withGroups(data)),
        id: d.id,
        phone: await decryptIfEncrypted(data.phone, cryptoKey),
        guardianPhone: await decryptIfEncrypted(data.guardianPhone, cryptoKey),
        notes: await decryptIfEncrypted(data.notes, cryptoKey),
      } as Student;
    })
  );
  return students
    .filter((s): s is Student => s !== null)
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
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
          ...(await withGroups(data)),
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

  // A value that never opened on this device stays exactly as it is stored, unless a new one was typed over it.
  const locked = (next: string | undefined, prev: string | null | undefined) => isMasked(prev) && (!next?.trim() || isMasked(next));
  const keepPhone = locked(phone, existing?.phone);
  const keepGuardianPhone = locked(guardianPhone, existing?.guardianPhone);
  const keepNotes = locked(notes, existing?.notes);

  // Dirty check on edit: skip write when nothing actually changed
  if (existing) {
    const unchanged =
      fullName.trim() === existing.fullName &&
      gradeLevel.trim() === existing.gradeLevel &&
      groupName.trim() === existing.groupName &&
      (keepPhone || (phone?.trim() || '') === (existing.phone || '')) &&
      (keepGuardianPhone || (guardianPhone?.trim() || '') === (existing.guardianPhone || '')) &&
      (keepNotes || (notes?.trim() || '') === (existing.notes || ''));
    if (unchanged) return false;
  }

  const needsEncryption = Boolean((!keepPhone && phone?.trim()) || (!keepGuardianPhone && guardianPhone?.trim()) || (!keepNotes && notes?.trim()));
  const effectiveKey =
    cryptoKey ??
    (needsEncryption ? await getOrCreateWorkspaceCryptoKey(teacherId).catch(() => null) : null);

  const [encPhone, encGuardianPhone, encNotes] = await Promise.all([
    keepPhone ? null : encryptOrPlain(phone, effectiveKey),
    keepGuardianPhone ? null : encryptOrPlain(guardianPhone, effectiveKey),
    keepNotes ? null : encryptOrPlain(notes, effectiveKey),
  ]);

  const normalized = normalizeArabicName(fullName);
  const ws = existing ? null : await workspaceRef(teacherId);
  const batch = writeBatch(db);
  let createdStudent: Student | null = null;

  if (existing) {
    const ref = doc(db, 'students', existing.id);
    batch.update(ref, {
      fullName: fullName.trim(),
      normalizedFullName: normalized,
      gradeLevel: gradeLevel.trim(),
      groupName: groupName.trim(),
      ...(keepPhone ? {} : { phone: encPhone }),
      ...(keepGuardianPhone ? {} : { guardianPhone: encGuardianPhone }),
      ...(keepNotes ? {} : { notes: encNotes }),
      ...(effectiveKey ? { encrypted: true } : {}),
      updatedAt: serverTimestamp(),
    }); // the fee is not here: setMonthlyFee() is the only way to change it
    batch.set(
      doc(db, 'workspace_summaries', teacherId),
      {
        teacherId,
        writesCount: increment(2),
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

    createdStudent = await withGroups({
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
      status: 'ACTIVE' as const,
    });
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

/** Goes through the server, which records who deleted the student (functions/enrollment.js removeStudent). */
export async function deleteStudentRecord(student: Student): Promise<void> {
  await withAudit(
    {
      action: 'حذف / أرشفة سجل طالب',
      targetResource: 'students',
      extraDetails: `الطالب: ${student.fullName}`,
    },
    () => httpsCallable(functions, 'removeStudent')({ studentId: student.id })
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

/** What the sheet said before the last correction, shown next to the student. The full trace is in the activity log. */
function correctionOf(prev: AttendanceSessionEntry | undefined, next: AttendanceStatus, now: Date) {
  if (!prev) return {};
  if (prev.status !== next) return { prevStatus: prev.status, correctedAtMillis: now.getTime() };
  return prev.prevStatus ? { prevStatus: prev.prevStatus, correctedAtMillis: prev.correctedAtMillis ?? null } : {};
}

export async function recordAttendanceEntry(params: {
  teacherId: string;
  /** The record, with the `groupId` / `groupName` of the class being recorded. */
  student: Student & { groupId?: string | null };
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
  // a sheet filled in later has no real arrival time
  const live = dateKey === todayDateKey();
  const timeLabel = now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
  const { key: entryKey, groupId, entry: prevEntry } = attendanceSlot(existingSession, student);

  // Dirty check: skip redundant write if status already matches and not checking out
  if (!isCheckOut && prevEntry && prevEntry.status === status) {
    return false;
  }

  const nextEntry = {
    studentId: student.id,
    studentName: student.fullName,
    ...(groupId ? { groupId } : {}),
    groupName: student.groupName,
    status: isCheckOut ? prevEntry?.status || 'PRESENT' : status,
    checkInMillis: prevEntry?.checkInMillis ?? (live && (status === 'PRESENT' || status === 'LATE') ? now.getTime() : null),
    checkOutMillis: isCheckOut ? now.getTime() : prevEntry?.checkOutMillis ?? null,
    checkInTime: prevEntry?.checkInTime ?? (live && (status === 'PRESENT' || status === 'LATE') ? timeLabel : null),
    checkOutTime: isCheckOut ? timeLabel : prevEntry?.checkOutTime ?? null,
    recordedViaQr: recordedViaQr || prevEntry?.recordedViaQr || false,
    recordedByUid,
    recordedByRole,
    ...correctionOf(prevEntry, isCheckOut ? prevEntry?.status || 'PRESENT' : status, now),
  };

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`),
    {
      teacherId,
      dateKey,
      entries: {
        [entryKey]: nextEntry,
      },
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  // Per-student attendance doc for linked student/guardian apps.
  // firestore.rules: on CREATE `recordedBy` + `createdAt` are required; on UPDATE they must not change.
  const attRef = doc(db, 'attendance', attendanceDocId(student.id, dateKey, groupId));
  let attExists = Boolean(prevEntry);
  if (!prevEntry) {
    try {
      attExists = (await getDoc(attRef)).exists();
    } catch {
      /* treat as new */
    }
  }
  if (!attExists || !prevEntry) {
    await addDailyUsage(batch, {
      teacherId,
      planId: await workspacePlanId(teacherId),
      kind: 'attendance',
      id: entryKey,
      dateKey,
    });
  }
  batch.set(
    attRef,
    {
      teacherId,
      studentId: student.id,
      studentName: student.fullName,
      ...(groupId ? { groupId } : {}),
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
    [`attendance.${dateKey}${groupId ? `_${groupId}` : ''}`]: {
      group: student.groupName,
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
  students: GroupRow[];
  dateKey: string;
  status: AttendanceStatus;
  recordedByUid: string;
  recordedByRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  existingSession: AttendanceSessionDoc;
}): Promise<{ updated: number; skipped: number; failed: number; error?: unknown }> {
  const { teacherId, students, dateKey, status, recordedByUid, recordedByRole, existingSession } = params;
  const slots = new Map(students.map((s) => [s.rowKey, attendanceSlot(existingSession, s)]));
  const slotOf = (s: GroupRow) => slots.get(s.rowKey)!;
  const targets = students.filter((s) => slotOf(s).entry?.status !== status);
  if (targets.length === 0) return { updated: 0, skipped: students.length, failed: 0 };

  const now = new Date();
  // a sheet filled in later has no real arrival time
  const live = dateKey === todayDateKey();
  const timeLabel = now.toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
  const entriesPatch: Record<string, Record<string, unknown>> = {};
  let newStorageBytes = 0;

  targets.forEach((stu) => {
    const { key, groupId, entry: prevEntry } = slotOf(stu);
    if (!prevEntry) newStorageBytes += 600;
    entriesPatch[key] = {
      studentId: stu.id,
      studentName: stu.fullName,
      ...(groupId ? { groupId } : {}),
      groupName: stu.groupName,
      status,
      checkInMillis: prevEntry?.checkInMillis ?? (live && (status === 'PRESENT' || status === 'LATE') ? now.getTime() : null),
      checkOutMillis: prevEntry?.checkOutMillis ?? null,
      checkInTime: prevEntry?.checkInTime ?? (live && (status === 'PRESENT' || status === 'LATE') ? timeLabel : null),
      checkOutTime: prevEntry?.checkOutTime ?? null,
      recordedViaQr: prevEntry?.recordedViaQr || false,
      recordedByUid,
      recordedByRole,
      ...correctionOf(prevEntry, status, now),
    };
  });

  // Security rules read each student doc, and one batch allows only 20 such reads.
  const CHUNK = 10;
  const planId = await workspacePlanId(teacherId);
  // All or nothing for the trial quota: check the whole class before the first chunk is saved.
  const unrecorded = targets.filter((s) => !slotOf(s).entry).map((s) => slotOf(s).key);
  await addDailyUsage(writeBatch(db), { teacherId, planId, kind: 'attendance', id: unrecorded, dateKey });
  let saved = 0;
  let error: unknown;
  for (let i = 0; i < targets.length; i += CHUNK) {
    const slice = targets.slice(i, i + CHUNK);
    try {
      const batch = writeBatch(db);
      await addDailyUsage(batch, {
        teacherId,
        planId,
        kind: 'attendance',
        id: slice.filter((stu) => !slotOf(stu).entry).map((stu) => slotOf(stu).key),
        dateKey,
      });
      batch.set(
        doc(db, 'attendance_sessions', `${teacherId}_${dateKey}`),
        {
          teacherId,
          dateKey,
          entries: Object.fromEntries(slice.map((stu) => [slotOf(stu).key, entriesPatch[slotOf(stu).key]])),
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
        const { key, groupId, entry: prevEntry } = slotOf(stu);
        const next = entriesPatch[key];
        batch.set(
          doc(db, 'attendance', attendanceDocId(stu.id, dateKey, groupId)),
          {
            teacherId,
            studentId: stu.id,
            studentName: stu.fullName,
            ...(groupId ? { groupId } : {}),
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
      saved += slice.length;
    } catch (e) {
      // what was saved stays saved; the caller says how many are left, and pressing again continues from there
      error = e;
      break;
    }
  }

  void Promise.allSettled(
    targets.slice(0, Math.min(50, saved)).map((stu) => {
      const { key, groupId } = slotOf(stu);
      const next = entriesPatch[key];
      return patchPortalCard(stu, {
        [`attendance.${dateKey}${groupId ? `_${groupId}` : ''}`]: {
          group: stu.groupName,
          status,
          checkIn: (next.checkInTime as string | null) ?? null,
          checkOut: (next.checkOutTime as string | null) ?? null,
        },
      });
    })
  );

  return { updated: saved, skipped: students.length - targets.length, failed: targets.length - saved, error };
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
    items: snap.docs.map((d) => toCharge(d.id, d.data())),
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
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => toCharge(d.id, d.data()));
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
  const snap = await getDocsOnline(makeQ(true)).catch(() => getDocsOnline(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<GroupAnnouncement, 'id'>) })),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
}

export async function sendGroupAnnouncement(params: {
  teacherId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  groupName: string;
  title: string;
  body: string;
  /** The whole roster when it is already cached, otherwise null. */
  roster: Student[] | null;
}): Promise<void> {
  const { teacherId, senderUid, senderName, senderRole, groupName, title, body, roster } = params;
  // Recipients must be complete: the cached roster, or else only the targeted group (the whole roster for 'الكل').
  const everyone =
    roster ??
    (groupName === 'الكل'
      ? await fetchAllStudents(teacherId, null)
      : await fetchStudentsByGroup(teacherId, groupName, null));
  const targetStudents = everyone.filter((s) => s.status !== 'INACTIVE' && (groupName === 'الكل' || inGroup(s, groupName)));
  const recipientSet = new Set<string>();
  targetStudents.forEach((s) => {
    if (s.studentUid) recipientSet.add(s.studentUid);
    guardianUidsOf(s).forEach((uid) => recipientSet.add(uid));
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
    // the rules refuse a longer list; delivery goes by group on the server and does not read it
    recipientUids: Array.from(recipientSet).slice(0, 500),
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
    getDocsOnline(query(collection(db, 'staff_access'), where('teacherId', '==', teacherId), limit(50))),
    getDocsOnline(query(collection(db, 'assistant_codes'), where('teacherId', '==', teacherId), limit(50))),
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
  canReviewPayments?: boolean;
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
    canReviewPayments: Boolean(params.canReviewPayments),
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
  canReviewPayments?: boolean;
}): Promise<{ assistantUid: string; assistantCode: string; email: string; username: string }> {
  const username = params.assistantUsername.trim();
  const email = params.assistantEmail.trim().toLowerCase();
  const phone = params.assistantPhone?.trim() || null;

  if (!username) throw new Error('يرجى إدخال اسم المستخدم للمساعد.');
  if (!email) throw new Error('يرجى إدخال البريد الإلكتروني للمساعد.');
  if (params.tempPassword.length < 10) {
    throw new Error('كلمة المرور المؤقتة يجب أن تكون 10 أحرف على الأقل.');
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
    canReviewPayments: Boolean(params.canReviewPayments),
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
    canReviewPayments: Boolean(params.canReviewPayments),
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

    // Assistant welcome/invite emails disabled to conserve Sender Quota; credentials shown in-app.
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
    if (isWeakPasswordCode(code)) {
      throw new Error(WEAK_PASSWORD);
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
      'active' | 'canScanQr' | 'canManageStudents' | 'canManageSubscriptions' | 'canSendGroupMessages' | 'canManageExams' | 'canManageLessons' | 'canManageRequests' | 'canReviewPayments'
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
  const snap = await getDocsOnline(makeQ(true)).catch(() => getDocsOnline(makeQ(false)));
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

/** Every grade of one day: two equality filters, so no composite index is needed. */
export async function fetchExamsOfDay(teacherId: string, dateKey: string): Promise<ExamResult[]> {
  const snap = await getDocs(query(collection(db, 'exam_results'), where('teacherId', '==', teacherId), where('examDateLabel', '==', dateKey)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ExamResult, 'id'>) }));
}

export async function createExamResult(params: {
  teacherId: string;
  /** The record, with the `groupId` / `groupName` of the group the exam was given to. */
  student: Student & { groupId?: string | null };
  examTitle: string;
  score: number;
  maxScore: number;
  examDateLabel: string;
  notes?: string;
}): Promise<void> {
  const examRef = doc(collection(db, 'exam_results'));
  const batch = writeBatch(db);
  await addDailyUsage(batch, {
    teacherId: params.teacherId,
    planId: await workspacePlanId(params.teacherId),
    kind: 'exams',
    id: examRef.id,
  });
  batch.set(examRef, {
    teacherId: params.teacherId,
    studentId: params.student.id,
    studentName: params.student.fullName,
    ...(params.student.groupId ? { groupId: params.student.groupId } : {}),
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
  const snap = await getDocsOnline(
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

/** `recipientUids` is left out when the group did not change. */
export async function updateClassSchedule(
  scheduleId: string,
  params: Pick<ClassSchedule, 'groupName' | 'dayOfWeek' | 'startTime'> & { endTime: string | null; location: string | null; recipientUids?: string[] }
): Promise<void> {
  await updateDoc(doc(db, 'class_schedules', scheduleId), {
    groupName: params.groupName.trim().slice(0, 60),
    dayOfWeek: params.dayOfWeek,
    startTime: params.startTime.trim().slice(0, 20),
    endTime: params.endTime?.trim().slice(0, 20) || null,
    location: params.location?.trim().slice(0, 120) || null,
    ...(params.recipientUids ? { recipientUids: params.recipientUids.slice(0, 500) } : {}),
    updatedAt: serverTimestamp(),
  });
}

export async function deleteClassSchedule(scheduleId: string): Promise<void> {
  await deleteDoc(doc(db, 'class_schedules', scheduleId));
}

export async function fetchStudyMaterials(teacherId: string): Promise<StudyMaterial[]> {
  const snap = await getDocsOnline(
    query(collection(db, 'study_materials'), where('teacherId', '==', teacherId), orderBy('createdAt', 'desc'), limit(50))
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
    await uploadToWorkspace(fileRef, file, {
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
    await uploadToWorkspace(fileRef, compressed.blob, {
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

/** `recipientUids` is left out when the group did not change. */
export async function updateStudyMaterial(
  materialId: string,
  params: Pick<StudyMaterial, 'groupName' | 'materialType' | 'title'> & {
    description: string | null;
    resourceUrl: string | null;
    dueDateLabel: string | null;
    recipientUids?: string[];
  }
): Promise<void> {
  await updateDoc(doc(db, 'study_materials', materialId), {
    groupName: params.groupName.trim().slice(0, 60),
    materialType: params.materialType,
    title: params.title.trim().slice(0, 120),
    description: params.description?.trim().slice(0, 1000) || null,
    resourceUrl: params.resourceUrl?.trim().slice(0, 600) || null,
    dueDateLabel: params.dueDateLabel?.trim().slice(0, 40) || null,
    ...(params.recipientUids ? { recipientUids: params.recipientUids.slice(0, 500) } : {}),
    updatedAt: serverTimestamp(),
  });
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
  const snap = await getDocsOnline(makeQ(true)).catch(() => getDocsOnline(makeQ(false)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<TeacherExpense, 'id'>) }))
      .filter((e) => e.isDeleted !== true),
    lastVisible: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
    hasMore: snap.docs.length === pageSize,
  };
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
      action: 'إضافة مصروف للمدرس',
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

export async function fetchSupportTickets(reporterUid?: string): Promise<SupportTicket[]> {
  const q = reporterUid
    ? query(
        collection(db, 'support_tickets'),
        where('reporterUid', '==', reporterUid),
        limit(50)
      )
    : query(collection(db, 'support_tickets'), limit(50));
  const snap = await getDocsOnline(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicket, 'id'>) }));
}

export async function createSupportTicket(params: {
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: SupportTicket['reporterRole'];
  affiliatedTeacherId?: string | null;
  affiliatedTeacherName?: string | null;
  whatsappPhone?: string | null;
  phone?: string | null;
  category: SupportTicket['category'];
  subject: string;
  description: string;
}): Promise<void> {
  const isStudent = params.reporterRole === 'STUDENT' || params.reporterRole === 'GUARDIAN';
  await setDoc(doc(collection(db, 'support_tickets')), {
    reporterUid: params.reporterUid,
    reporterName: params.reporterName,
    reporterEmail: params.reporterEmail,
    reporterRole: params.reporterRole,
    senderRole: isStudent ? 'student' : 'teacher',
    senderId: params.reporterUid,
    senderName: params.reporterName,
    whatsappPhone: params.whatsappPhone || params.phone || null,
    phone: params.phone || params.whatsappPhone || null,
    teacherId: params.affiliatedTeacherId || null,
    teacherName: params.affiliatedTeacherName || null,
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

// --- PLATFORM OWNER: ANALYTICS & BILLING (real data) ---

export function tsToDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Timestamp) return v.toDate();
  if (v instanceof Date) return v;
  return null;
}

/** Every feature is on for every workspace; this is what a new workspace document is created with. */
export const STARTER_FEATURES: PlanFeatures = {
  whatsappAlerts: true,
  qrAttendance: true,
  nfcAttendance: true,
  examsModule: true,
  financialReports: true,
  multiTeacher: true,
};

// --- WORKSPACE INFO ---

/** What the portal needs from the teacher's workspace document: centre identity and the suspended flag. */
export interface PlanUsage {
  /** Centre identity (customBranding add-on); null when unset or suspended. */
  branding: WorkspaceBranding | null;
  workspaceCode: string | null;
  /** 'active' or 'suspended' (an admin action). There are no plans, limits or expiry. */
  subscriptionStatus: string;
}

export function planUsageFromWorkspace(ws: Partial<TeacherWorkspace> | null): PlanUsage {
  const suspended = ws?.status === 'SUSPENDED';
  return {
    branding: suspended ? null : ws?.branding ?? null,
    workspaceCode: ws?.workspaceCode ?? null,
    subscriptionStatus: suspended ? 'suspended' : 'active',
  };
}

export async function fetchPlanUsage(teacherId: string): Promise<PlanUsage> {
  const wsSnap = await getDocs(
    query(collection(db, 'teacher_workspaces'), where('ownerUid', '==', teacherId), limit(1))
  ).catch(() => null);
  trackWorkspaceReads(teacherId, 1);
  const ws = wsSnap && !wsSnap.empty ? (wsSnap.docs[0].data() as Partial<TeacherWorkspace>) : null;
  return planUsageFromWorkspace(ws);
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
