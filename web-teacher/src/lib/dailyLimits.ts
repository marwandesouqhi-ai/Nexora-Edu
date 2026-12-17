import { arrayUnion, doc, getDoc, serverTimestamp, type WriteBatch } from 'firebase/firestore';
import { db } from './firebase';

/**
 * Daily usage limits of the free trial. firestore.rules rejects a limited write unless the
 * same batch lists it in daily_usage/{teacherId} for today (Cairo); this adds that entry and
 * turns a full quota into a readable message before the rules refuse the batch.
 */
export interface DailyLimits {
  students: number;
  attendance: number;
  payments: number;
  examResults: number;
}

export const DEFAULT_DAILY_LIMITS: DailyLimits = {
  students: 10,
  attendance: 60,
  payments: 30,
  examResults: 60,
};

export type DailyUsageKind = 'students' | 'attendance' | 'payments' | 'exams';

const KINDS: Record<DailyUsageKind, { limit: keyof DailyLimits; label: string }> = {
  students: { limit: 'students', label: 'طلاب جدد' },
  attendance: { limit: 'attendance', label: 'تسجيلات حضور' },
  payments: { limit: 'payments', label: 'دفعات' },
  exams: { limit: 'examResults', label: 'درجات امتحانات' },
};

/** Attendance can be recorded for this many different dates within one day. */
const MAX_ATTENDANCE_DATES = 4;

export class DailyLimitError extends Error {}

export function cairoDayKey(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** No-op for paid plans. `dateKey` is the attendance date (attendance only). */
export async function addDailyUsage(
  batch: WriteBatch,
  params: {
    teacherId: string;
    planId?: string | null;
    kind: DailyUsageKind;
    /** One id, or several for a bulk write. */
    id: string | string[];
    dateKey?: string;
  }
): Promise<void> {
  const { teacherId, planId, kind, id, dateKey } = params;
  if (planId !== 'starter') return;
  const ids = Array.isArray(id) ? id : [id];
  if (ids.length === 0) return;

  const day = cairoDayKey();
  const ref = doc(db, 'daily_usage', teacherId);
  const [usageSnap, planSnap] = await Promise.all([
    getDoc(ref).catch(() => null),
    getDoc(doc(db, 'platform_plans', 'starter')).catch(() => null),
  ]);
  // yesterday's lists are dropped by overwriting the document
  const sameDay = usageSnap?.data()?.day === day;
  const usage = sameDay ? usageSnap!.data()! : {};
  const limit: number =
    planSnap?.data()?.dailyLimits?.[KINDS[kind].limit] ?? DEFAULT_DAILY_LIMITS[KINDS[kind].limit];

  const byDate: Record<string, string[]> = usage.attendance ?? {};
  const listed: string[] = kind === 'attendance' ? byDate[dateKey!] ?? [] : usage[kind] ?? [];
  const fresh = ids.filter((x) => !listed.includes(x));
  if (fresh.length === 0) {
    // already counted today
  } else {
    const used = kind === 'attendance' ? Object.values(byDate).flat().length : listed.length;
    if (used + fresh.length > limit) {
      throw new DailyLimitError(
        `وصلت للحد اليومي في الباقة التجريبية: ${limit} ${KINDS[kind].label} في اليوم. حاول بكرة أو رقّي الباقة.`
      );
    }
    if (kind === 'attendance' && !byDate[dateKey!] && Object.keys(byDate).length >= MAX_ATTENDANCE_DATES) {
      throw new DailyLimitError(
        `الباقة التجريبية تسمح بتسجيل حضور ${MAX_ATTENDANCE_DATES} تواريخ مختلفة فقط في اليوم. حاول بكرة أو رقّي الباقة.`
      );
    }
  }

  batch.set(
    ref,
    {
      teacherId,
      day,
      [kind]: kind === 'attendance' ? { [dateKey!]: arrayUnion(...ids) } : arrayUnion(...ids),
      updatedAt: serverTimestamp(),
    },
    { merge: sameDay }
  );
}
