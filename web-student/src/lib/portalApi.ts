import { functions } from './firebase';
import { httpsCallable } from 'firebase/functions';
import type { TeacherMessage } from './accountApi';
import { errorCode, withRetry } from './callErrors';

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
  original?: number;
  discount?: number;
  status: 'PAID' | 'UNPAID';
  paidDate?: string | null;
  receipt?: string | null;
  /** The receipt the student sent for this month, while the teacher has not confirmed it. */
  review?: string | null;
  /** Why the teacher refused it. */
  reason?: string | null;
  method?: string | null;
  /** Set only on a paid group charge of the earlier design, kept for its receipt. */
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
  /** Empty for a parent: it is the student's own login. */
  studentCode: string;
  studentName: string;
  teacherName?: string;
  subject?: string;
  groupName?: string;
  groupNames?: string[];
  gradeLevel?: string;
  /** The student's account id; drives the attendance QR that works with every teacher. */
  studentUid?: string | null;
  /** The permanent number on the attendance card. */
  cardId?: string | null;
  monthlyFee?: number;
  currency?: string;
  schedule?: string[];
  subs?: Record<string, PortalSub>;
  attendance?: Record<string, PortalAttendance>;
  exams?: Record<string, PortalExam>;
  /** Online exams handed in whose grade is not published yet: the day of each. */
  submitted?: Record<string, string>;
  messages?: TeacherMessage[];
  role?: 'STUDENT' | 'PARENT';
  readOnly?: boolean;
  /** false when the teacher stopped the student. */
  active?: boolean;
  updatedAt?: { _seconds?: number } | null;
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

export async function resolveParentMagicLink(token: string): Promise<PortalCard | null> {
  const fn = httpsCallable<{ token: string }, PortalCard>(functions, 'resolveParentMagicLink');
  try {
    return (await withRetry(() => fn({ token }))).data;
  } catch (error) {
    if (['not-found', 'invalid-argument'].includes(errorCode(error))) return null;
    throw error;
  }
}

export async function fetchPortalCard(code: string, phone: string): Promise<PortalCard | null> {
  const lookup = httpsCallable<{ code: string; phone: string; retryOf?: string }, PortalCard>(functions, 'lookupStudentPortal');
  try {
    const result = await withRetry((retryOf) => lookup({ code, phone, ...(retryOf ? { retryOf } : {}) }));
    return result.data;
  } catch (error) {
    if (['not-found', 'invalid-argument'].includes(errorCode(error))) return null;
    throw error;
  }
}
