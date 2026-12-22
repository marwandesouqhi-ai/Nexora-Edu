import { functions } from './firebase';
import { httpsCallable } from 'firebase/functions';
import { withVerifiedEmailRetry } from './emailVerificationApi';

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

export interface PortalSub {
  amount: number;
  paid: number;
  status: 'PAID' | 'PARTIAL' | 'UNPAID';
  paidDate?: string | null;
}
export interface PortalAttendance {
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

export async function fetchPortalCard(code: string, phone: string): Promise<PortalCard | null> {
  const lookup = httpsCallable<{ code: string; phone: string }, PortalCard>(functions, 'lookupStudentPortal');
  try {
    const result = await lookup({ code, phone });
    return result.data;
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === 'functions/not-found' || code === 'functions/invalid-argument') return null;
    throw error;
  }
}
