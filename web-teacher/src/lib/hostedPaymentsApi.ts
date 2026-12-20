import { collection, getDocs, limit, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';

export type EnrollmentPayStatus =
  | 'pending_approval'
  | 'approved_awaiting_payment'
  | 'paid'
  | 'expired'
  | 'rejected';

export type HostedGatewayName = 'EasyKash' | 'Kashier';

export interface MonthlyEnrollment {
  id: string;
  studentId: string;
  studentName: string;
  teacherId: string;
  teacherName: string;
  groupId: string;
  groupName: string;
  status: EnrollmentPayStatus;
  subscriptionAmount: number;
  gatewayFee: number;
  totalPaid: number;
  durationType: 'monthly';
  gatewayName?: HostedGatewayName | null;
  referenceId?: string | null;
  rejectionReason?: string | null;
  paidAt?: Timestamp | Date | null;
  startDate?: Timestamp | Date | null;
  endDate?: Timestamp | Date | null;
  nextRenewalDate?: Timestamp | Date | null;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface CreatePaymentSessionResult {
  enrollmentId: string;
  referenceId: string;
  gatewayName: HostedGatewayName;
  subscriptionAmount: number;
  gatewayFee: number;
  totalPaid: number;
  currency: 'EGP';
  checkoutUrl: string;
}

export function toDateSafe(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'object' && v !== null && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
    const d = (v as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDateTimeAr(v: unknown): string {
  const d = toDateSafe(v);
  if (!d) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatDateAr(v: unknown): string {
  const d = toDateSafe(v);
  if (!d) return '—';
  return new Intl.DateTimeFormat('ar-EG', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).format(d);
}

export async function fetchStudentEnrollments(studentId: string): Promise<MonthlyEnrollment[]> {
  const q = query(collection(db, 'enrollments'), where('studentId', '==', studentId), limit(25));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ({ id: d.id, ...(d.data() as Omit<MonthlyEnrollment, 'id'>) }))
    .sort((a, b) => (toDateSafe(b.createdAt)?.getTime() || 0) - (toDateSafe(a.createdAt)?.getTime() || 0));
}

export async function fetchTeacherPaidEnrollments(teacherId: string): Promise<MonthlyEnrollment[]> {
  const q = query(
    collection(db, 'enrollments'),
    where('teacherId', '==', teacherId),
    where('status', '==', 'paid'),
    orderBy('paidAt', 'desc'),
    limit(50)
  );
  try {
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MonthlyEnrollment, 'id'>) }));
  } catch {
    // Fallback without composite index requirement (bounded by limit(100)).
    const qFallback = query(collection(db, 'enrollments'), where('teacherId', '==', teacherId), limit(100));
    const snap = await getDocs(qFallback);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<MonthlyEnrollment, 'id'>) }))
      .filter((e) => e.status === 'paid')
      .sort((a, b) => (toDateSafe(b.paidAt)?.getTime() || 0) - (toDateSafe(a.paidAt)?.getTime() || 0));
  }
}

export async function startHostedPaymentSession(params: {
  enrollmentId: string;
  gatewayName: HostedGatewayName;
  returnUrl?: string;
}): Promise<CreatePaymentSessionResult> {
  const fn = httpsCallable<typeof params, CreatePaymentSessionResult>(functions, 'createPaymentSession');
  const res = await fn(params);
  return res.data;
}
