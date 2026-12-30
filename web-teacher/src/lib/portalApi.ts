import { toCharge } from './enrollmentApi';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  orderBy,
} from 'firebase/firestore';
import { db, functions } from './firebase';
import { httpsCallable } from 'firebase/functions';
import { withVerifiedEmailRetry } from './emailVerificationApi';
import type { Student } from '../types/models';
import { studentOrigin } from './hosts';
import { inGroup, namesOf } from './groups';

/**
 * Student / parent portal read-model.
 *
 * Existing student data requires an authenticated teacher/assistant (and phones are AES-encrypted),
 * so the portal cannot query `students` directly. Instead the teacher client publishes a small,
 * PII-free snapshot to `portal_cards/{proofId}` where
 *   proofId = SHA-256("nexora-portal:" + studentCode + ":" + last10DigitsOfPhone).
 * Rules allow only a single `get` on that id (never `list`), so a card can only be opened by someone
 * who knows BOTH the student code and a registered phone number.
 */

/**
 * The portal card is written by the server (functions/portal.js). This client publish is only an immediate
 * refresh, so a failure must not break the main write; it is reported to the page instead of disappearing.
 */
type PortalSyncReporter = (error: unknown) => void;
let reportSyncError: PortalSyncReporter | null = null;
export function onPortalSyncError(fn: PortalSyncReporter | null): void {
  reportSyncError = fn;
}
const reportSync = (error: unknown): void => {
  try {
    reportSyncError?.(error);
  } catch {
    /* the reporter must never throw */
  }
};

export interface PortalSub {
  amount: number;
  original?: number;
  discount?: number;
  status: 'PAID' | 'UNPAID';
  paidDate?: string | null;
  receipt?: string | null;
  group?: string | null;
}
export interface PortalAttendance {
  group?: string | null;
  status: string;
  checkIn?: string | null;
  checkOut?: string | null;
}
export interface PortalExam {
  title: string;
  score: number;
  max: number;
  date: string;
}
export interface PortalCard {
  teacherId: string;
  studentId: string;
  studentCode: string;
  studentName: string;
  teacherName?: string;
  subject?: string;
  groupName?: string;
  gradeLevel?: string;
  /** The student's account id; drives the attendance QR that works with every teacher. */
  studentUid?: string | null;
  monthlyFee?: number;
  currency?: string;
  schedule?: string[];
  subs?: Record<string, PortalSub>;
  attendance?: Record<string, PortalAttendance>;
  exams?: Record<string, PortalExam>;
  role?: 'STUDENT' | 'PARENT';
  readOnly?: boolean;
  updatedAt?: { toDate?: () => Date } | null;
}

const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/** Digits only, Arabic/Persian digits folded, last 10 digits (drops +20 / 0). null if too short. */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

export async function proofId(code: string, phone: string): Promise<string | null> {
  const p = normalizePhone(phone);
  if (!p) return null;
  const data = new TextEncoder().encode(`nexora-portal:${code.trim().toUpperCase()}:${p}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

type PortalIdentity = Pick<Student, 'joinCode' | 'phone' | 'guardianPhone'> & { guardianCode?: string | null };

/** A card is reachable under the student code AND the guardian code, each with either registered phone. */
async function proofIdsFor(student: PortalIdentity): Promise<string[]> {
  const codes = [student.joinCode, student.guardianCode].filter((c): c is string => Boolean(c));
  const ids = await Promise.all(
    codes.flatMap((code) =>
      [student.phone, student.guardianPhone].map((p) => (p ? proofId(code, p) : Promise.resolve(null)))
    )
  );
  return Array.from(new Set(ids.filter((x): x is string => Boolean(x))));
}

export function portalLink(code: string): string {
  return `${studentOrigin()}/portal?c=${encodeURIComponent(code)}`;
}

function appOrigin(): string {
  return studentOrigin();
}

export function buildStudentInviteUrl(token: string): string {
  return `${appOrigin()}/invite?token=${encodeURIComponent(token)}`;
}

/** The same page serves students and parents; the invitation itself says which one it is. */
export const buildGuardianInviteUrl = buildStudentInviteUrl;

export function buildParentMagicUrl(token: string): string {
  return `${appOrigin()}/portal?parent=${encodeURIComponent(token)}`;
}

export async function createStudentInviteLink(studentId: string): Promise<{ token: string; expiresAt: string }> {
  const fn = httpsCallable<{ studentId: string }, { token: string; expiresAt: string }>(functions, 'createStudentInviteLink');
  return (await fn({ studentId })).data;
}

export interface RedeemInviteResult {
  ok: boolean;
  teacherId: string;
  teacherName: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  groupName: string;
}

export async function redeemStudentInviteLink(token: string): Promise<RedeemInviteResult> {
  const fn = httpsCallable<{ token: string }, RedeemInviteResult>(functions, 'redeemStudentInviteLink');
  return (await withVerifiedEmailRetry(() => fn({ token }))).data;
}

export async function createParentMagicLink(studentId: string): Promise<{ token: string; expiresAt: string }> {
  const fn = httpsCallable<{ studentId: string }, { token: string; expiresAt: string }>(functions, 'createParentMagicLink');
  return (await fn({ studentId })).data;
}

export async function revokeParentMagicLink(studentId: string): Promise<{ ok: boolean; revoked: boolean }> {
  const fn = httpsCallable<{ studentId: string }, { ok: boolean; revoked: boolean }>(functions, 'revokeParentMagicLink');
  return (await fn({ studentId })).data;
}

export async function resolveParentMagicLink(token: string): Promise<PortalCard | null> {
  const fn = httpsCallable<{ token: string }, PortalCard>(functions, 'resolveParentMagicLink');
  try {
    return (await fn({ token })).data;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'functions/not-found' || code === 'functions/invalid-argument') return null;
    throw error;
  }
}

const DAY_AR: Record<string, string> = {
  SAT: 'السبت',
  SUN: 'الأحد',
  MON: 'الاثنين',
  TUE: 'الثلاثاء',
  WED: 'الأربعاء',
  THU: 'الخميس',
  FRI: 'الجمعة',
};

/**
 * Build (or refresh) the student's portal card(s). Returns how many cards were written
 * (0 = the student has no usable phone number, so no link can be issued).
 * Sections the caller may not read are left untouched (merge write).
 */
export async function publishPortalCard(student: Student): Promise<number> {
  const ids = await proofIdsFor(student);
  if (ids.length === 0) return 0;
  const tid = student.teacherId;

  const [subsSnap, examsSnap, attSnap, schedSnap] = await Promise.all([
    getDocs(
      query(collection(db, 'subscriptions'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('monthKey', 'desc'), limit(24))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'exam_results'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('createdAt', 'desc'), limit(50))
    ).catch(() => null),
    getDocs(
      query(collection(db, 'attendance'), where('teacherId', '==', tid), where('studentId', '==', student.id), orderBy('dateKey', 'desc'), limit(120))
    ).catch(() => null),
    getDocs(query(collection(db, 'class_schedules'), where('teacherId', '==', tid), limit(50))).catch(() => null),
  ]);

  const data: Record<string, unknown> = {
    teacherId: tid,
    studentId: student.id,
    studentCode: student.joinCode,
    studentName: student.fullName,
    teacherName: student.teacherName,
    subject: student.subject ?? '',
    groupName: student.groupName,
    groupNames: namesOf(student),
    gradeLevel: student.gradeLevel,
    studentUid: student.studentUid || null,
    monthlyFee: student.monthlyFee,
    currency: student.currency || 'ج.م',
    updatedAt: serverTimestamp(),
  };

  if (schedSnap) {
    data.schedule = schedSnap.docs
      .map((d) => d.data())
      .filter((s) => inGroup(student, String(s.groupName)))
      .map((s) => `${namesOf(student).length > 1 ? `${s.groupName}: ` : ''}${DAY_AR[s.dayOfWeek as string] ?? s.dayOfWeek} ${s.startTime}${s.location ? ` — ${s.location}` : ''}`);
  }
  if (subsSnap) {
    const subs: Record<string, PortalSub> = {};
    subsSnap.docs.forEach((d) => {
      const s = toCharge(d.id, d.data());
      const extra = s.kind === 'EXTRA_GROUP' && s.groupId; // retired: only the paid ones stay, for their receipts
      if (extra && s.status !== 'PAID') return;
      subs[extra ? `${s.monthKey}_${s.groupId}` : (s.monthKey as string)] = {
        amount: Number(s.amount) || 0,
        original: Number(s.originalAmount ?? s.amount) || 0,
        discount: Number(s.discount) || 0,
        status: s.status === 'PAID' ? 'PAID' : 'UNPAID',
        paidDate: s.paidDateLabel ?? null,
        receipt: s.receiptNumber ?? null,
        group: extra ? s.groupName : null,
      };
    });
    data.subs = subs;
  }
  if (attSnap) {
    const attendance: Record<string, PortalAttendance> = {};
    attSnap.docs.forEach((d) => {
      const a = d.data();
      attendance[a.groupId ? `${a.dateKey}_${a.groupId}` : (a.dateKey as string)] = {
        group: a.groupName ?? null,
        status: a.status,
        checkIn: a.checkInTime ?? null,
        checkOut: a.checkOutTime ?? null,
      };
    });
    data.attendance = attendance;
  }
  if (examsSnap) {
    const exams: Record<string, PortalExam> = {};
    examsSnap.docs.forEach((d) => {
      const e = d.data();
      exams[d.id] = {
        title: e.examTitle,
        score: Number(e.score) || 0,
        max: Number(e.maxScore) || 100,
        date: e.examDateLabel ?? '',
      };
    });
    data.exams = exams;
  }

  // An assistant may not be allowed to write attendance / fees: fall back to the identity fields.
  const { subs: _subs, attendance: _attendance, ...basic } = data;
  await Promise.all(
    ids.map((id) => {
      const ref = doc(db, 'portal_cards', id);
      return setDoc(ref, data, { merge: true }).catch((e) =>
        setDoc(ref, basic, { merge: true }).catch((e2) => {
          reportSync(e || e2);
        })
      );
    })
  );
  return ids.length;
}

/** Incremental best-effort update (dot-paths) of existing cards. Never throws. */
export async function patchPortalCard(
  student: PortalIdentity,
  patch: Record<string, unknown>
): Promise<void> {
  try {
    const ids = await proofIdsFor(student);
    await Promise.all(
      ids.map((id) =>
        updateDoc(doc(db, 'portal_cards', id), { ...patch, updatedAt: serverTimestamp() }).catch((e) => reportSync(e))
      )
    );
  } catch (e) {
    /* portal sync must never break the main write */
    reportSync(e);
  }
}

/** Remove cards that were issued under phone numbers the student no longer has. */
export async function dropStalePortalCards(
  before: PortalIdentity,
  after: PortalIdentity
): Promise<void> {
  try {
    const [oldIds, newIds] = await Promise.all([proofIdsFor(before), proofIdsFor(after)]);
    await Promise.all(
      oldIds.filter((id) => !newIds.includes(id)).map((id) => deleteDoc(doc(db, 'portal_cards', id)).catch(() => undefined))
    );
  } catch {
    /* ignore */
  }
}

export async function removePortalCards(student: PortalIdentity): Promise<void> {
  try {
    const ids = await proofIdsFor(student);
    await Promise.all(ids.map((id) => deleteDoc(doc(db, 'portal_cards', id)).catch(() => undefined)));
  } catch {
    /* ignore */
  }
}
