import { httpsCallable } from 'firebase/functions';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db, functions } from './firebase';
import { trackWorkspaceReads } from './telemetryTracker';
import type { PaymentMethod, Student, Subscription, TuitionPayment } from '../types/models';

/** Groups, charges, payments and linked accounts. Every change goes through a Cloud Function (functions/enrollment.js). */
async function run<T>(name: string, data: Record<string, unknown>): Promise<T> {
  return (await httpsCallable<Record<string, unknown>, T>(functions, name)(data)).data;
}

export type CancelledPayment = TuitionPayment & { studentName: string; cancelledAt: Date | null };

export type GroupState = Pick<Student, 'groupName' | 'monthlyFee'> & { groupIds: string[]; groupNames: string[] };

export const createGroup = (teacherId: string, name: string) => run<{ groupId: string; name: string }>('createGroup', { teacherId, name });
export const addStudentToGroup = (studentId: string, groupName: string) =>
  run<GroupState & { already: boolean }>('addStudentToGroup', { studentId, groupName });
export const removeStudentFromGroup = (studentId: string, groupId: string) => run<GroupState>('removeStudentFromGroup', { studentId, groupId });
export const transferStudentGroup = (studentId: string, fromGroupId: string, toGroupName: string) =>
  run<GroupState>('transferStudentGroup', { studentId, fromGroupId, toGroupName });

/** What the student pays this teacher each month, whatever the number of groups. */
export const setMonthlyFee = (studentId: string, monthlyFee: number) =>
  run<{ monthlyFee: number; previousFee: number; monthPaid: boolean }>('setMonthlyFee', { studentId, monthlyFee });

export interface PaidCharge {
  chargeId: string;
  paymentId: string;
  receiptNumber: string;
  originalAmount: number;
  discount: number;
  discountReason: string | null;
  amount: number;
  method: PaymentMethod;
  paidDate: string;
}
/** A subscription is addressed by its student and month: there is one a month. */
const target = (c: Subscription) => ({ studentId: c.studentId, monthKey: c.monthKey });

/** Old per-group charges are never owed; the paid ones stay visible with their receipts. MUST match functions/enrollment.js. */
export const countsForStudent = (c: Pick<Subscription, 'kind' | 'status'>) => c.kind !== 'EXTRA_GROUP' || c.status === 'PAID';

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Added to the reason of a charge that was paid in part before. */
export const PRIOR_REASON = 'مدفوع قبل كده';

/** A stored charge as the app shows it: one part-paid before full payment became the rule asks only for the rest, and keeps a discount agreed earlier. MUST match functions/enrollment.js. */
export function toCharge(id: string, data: unknown): Subscription {
  const c = { ...(data as Omit<Subscription, 'id'>), id };
  if ((c.status as string) !== 'PARTIAL') return c;
  const original = c.originalAmount ?? c.amount;
  const agreed = Math.min(c.discount || 0, original);
  const priorPaid = Math.min(c.paidAmount, round2(original - agreed));
  const discount = round2(agreed + priorPaid);
  const discountReason = [agreed > 0 ? c.discountReason : '', PRIOR_REASON].filter(Boolean).join(' + ');
  return { ...c, originalAmount: original, discount, discountReason, amount: round2(original - discount), priorPaid, status: 'UNPAID' };
}

export const payCharge = (
  charge: Subscription,
  input: { amount: number; method: PaymentMethod; paidDate: string; discount: number; discountReason: string; notes: string }
) => run<PaidCharge>('payCharge', { ...target(charge), ...input });
export const setChargeDiscount = (charge: Subscription, discount: number, reason: string) =>
  run<{ chargeId: string; originalAmount: number; discount: number; discountReason: string | null; amount: number }>('setChargeDiscount', {
    ...target(charge),
    discount,
    reason,
  });
export const cancelPayment = (paymentId: string, reason: string) => run<{ chargeId: string; receiptNumber: string }>('cancelPayment', { paymentId, reason });

/** Unpaid charges of the months before `monthKey`: the overdue balances. Read only when that list is opened. */
/** Cancelled payments of one month, newest first. Equality filters only, so no extra index. */
export async function fetchCancelledPayments(teacherId: string, monthKey: string): Promise<CancelledPayment[]> {
  const snap = await getDocs(
    query(
      collection(db, 'tuition_payments'),
      where('teacherId', '==', teacherId),
      where('status', '==', 'CANCELLED'),
      where('monthKey', '==', monthKey),
      limit(200)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs
    .map((d) => {
      const { cancelledAt, ...rest } = d.data() as Omit<CancelledPayment, 'id' | 'cancelledAt'> & { cancelledAt?: { toDate?: () => Date } };
      return { ...rest, id: d.id, cancelledAt: cancelledAt?.toDate?.() ?? null };
    })
    .sort((a, b) => (b.cancelledAt?.getTime() ?? 0) - (a.cancelledAt?.getTime() ?? 0));
}

export async function fetchOverdueCharges(teacherId: string, monthKey: string): Promise<Subscription[]> {
  const snap = await getDocs(
    query(
      collection(db, 'subscriptions'),
      where('teacherId', '==', teacherId),
      where('status', 'in', ['UNPAID', 'PARTIAL']),
      where('monthKey', '<', monthKey),
      orderBy('monthKey', 'desc'),
      limit(500)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => toCharge(d.id, d.data())).filter((c) => c.amount > 0 && countsForStudent(c));
}

/** One student's stored charge for a month, read fresh before taking a payment. */
export async function fetchStudentCharges(teacherId: string, studentId: string, monthKey: string): Promise<Subscription[]> {
  const snap = await getDocs(
    query(collection(db, 'subscriptions'), where('teacherId', '==', teacherId), where('studentId', '==', studentId), where('monthKey', '==', monthKey))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => toCharge(d.id, d.data()));
}

export async function fetchStudentPayments(teacherId: string, studentId: string, max = 12): Promise<TuitionPayment[]> {
  const snap = await getDocs(
    query(collection(db, 'tuition_payments'), where('teacherId', '==', teacherId), where('studentId', '==', studentId), orderBy('createdAt', 'desc'), limit(max))
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<TuitionPayment, 'id'>), id: d.id }));
}

/** The one charge of a student for a month: the stored one, or what will be issued. A free or stopped student gets no new one. */
export function chargesOf(student: Student, monthKey: string, stored: Subscription[] | undefined): Subscription[] {
  const monthly = stored?.find((c) => c.kind !== 'EXTRA_GROUP');
  if (monthly) return [monthly];
  if (!(student.monthlyFee > 0) || student.status === 'INACTIVE') return [];
  return [
    {
      id: `${student.id}_${monthKey}`,
      teacherId: student.teacherId,
      studentId: student.id,
      studentName: student.fullName,
      groupName: student.groupName,
      monthKey,
      originalAmount: student.monthlyFee,
      discount: 0,
      amount: student.monthlyFee,
      paidAmount: 0,
      currency: student.currency || 'ج.م',
      status: 'UNPAID',
    },
  ];
}

export const createGuardianInviteLink = (studentId: string) => run<{ token: string; expiresAt: string }>('createGuardianInviteLink', { studentId });
export const unlinkStudentAccount = (studentId: string, kind: 'STUDENT' | 'GUARDIAN') => run<{ changed: boolean }>('unlinkStudentAccount', { studentId, kind });
