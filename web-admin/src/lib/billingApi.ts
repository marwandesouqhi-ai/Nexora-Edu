import { httpsCallable } from 'firebase/functions';
import { collection, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, Timestamp, where } from 'firebase/firestore';
import { db, functions } from './firebase';

/** The monthly bill per active student. Everything is written by functions/billing.js; this site only reads and asks. */
export interface ActiveCount {
  teacherId: string;
  monthKey: string;
  activeCount: number;
  /** Set when the month was closed. */
  final?: boolean;
}
export interface Invoice {
  id: string;
  teacherId: string;
  teacherName: string;
  monthKey: string;
  monthLabel: string;
  invoiceNo: string;
  activeCount: number;
  removedCount: number;
  billedCount: number;
  pricePerStudent: number;
  amount: number;
  currency: string;
  status: 'FREE' | 'OPEN' | 'PAID';
  openDisputes: number;
  disputeUntil: Timestamp;
}
export interface Dispute {
  id: string;
  teacherId: string;
  teacherName: string;
  monthKey: string;
  studentName: string;
  reasons: string[];
  reason: string;
  status: 'OPEN' | 'ACCEPTED' | 'REJECTED';
  resolutionNote: string | null;
}
export interface BillingAlert {
  id: string;
  teacherId: string;
  teacherName: string;
  monthKey: string;
  kind: 'ACTIVITY_OVER_PAYMENTS' | 'MASS_REMOVAL' | 'NO_PAYMENT_SETTINGS';
  details: string;
}
export interface InvoiceEvent {
  id: string;
  type: string;
  reason: string | null;
  at: Timestamp | null;
}
export interface CountedStudent {
  studentId: string;
  studentName: string;
  reasons: string[];
}

export const REASON_LABEL: Record<string, string> = {
  ATTENDANCE: 'حضر في السنتر',
  ONLINE_JOIN: 'دخل حصة أونلاين',
  LESSON_VIEW: 'شاف حصة مسجلة',
  EXAM: 'امتحن أو اترصدت له درجة',
  PAYMENT: 'بعت إيصال دفع',
  LOGIN: 'دخل حسابه',
};

async function list<T>(name: string, field: string, value: string): Promise<T[]> {
  const snap = await getDocs(query(collection(db, name), where(field, '==', value)));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id }) as T);
}

export interface PlatformPayment {
  teacherName: string;
  amount: number;
  at: Date;
}

/** Money teachers really paid to the platform since a date, newest first (a paid bill writes one row). */
export async function fetchPlatformPayments(since: Date, max: number): Promise<{ rows: PlatformPayment[]; capped: boolean }> {
  const snap = await getDocs(
    query(collection(db, 'platform_payments'), where('createdAt', '>=', Timestamp.fromDate(since)), orderBy('createdAt', 'desc'), limit(max))
  );
  const rows = snap.docs
    .map((d) => d.data())
    .filter((p) => p.isDeleted !== true)
    .map((p) => ({ teacherName: String(p.teacherName || 'غير معروف'), amount: Number(p.amount || 0), at: (p.createdAt as Timestamp).toDate() }));
  return { rows, capped: snap.size >= max };
}

export async function fetchBillingMonth(monthKey: string) {
  const [counts, invoices] = await Promise.all([list<ActiveCount>('active_counts', 'monthKey', monthKey), list<Invoice>('billing_invoices', 'monthKey', monthKey)]);
  return { counts, invoices };
}
export async function fetchOpenItems() {
  const [alerts, disputes] = await Promise.all([list<BillingAlert>('billing_alerts', 'status', 'OPEN'), list<Dispute>('billing_disputes', 'status', 'OPEN')]);
  return { alerts, disputes };
}
export async function fetchTeacherBilling(teacherId: string) {
  const [counts, invoices, disputes] = await Promise.all([
    list<ActiveCount>('active_counts', 'teacherId', teacherId),
    list<Invoice>('billing_invoices', 'teacherId', teacherId),
    list<Dispute>('billing_disputes', 'teacherId', teacherId),
  ]);
  return { counts: counts.sort((a, b) => b.monthKey.localeCompare(a.monthKey)), invoices, disputes };
}
/** Who was counted in a month: the closed list, or the live one before the month ends. */
export async function fetchCounted(teacherId: string, monthKey: string): Promise<{ students: CountedStudent[]; events: InvoiceEvent[] }> {
  const id = `${teacherId}_${monthKey}`;
  const closed = await getDoc(doc(db, 'billing_snapshots', id));
  if (closed.exists()) {
    const events = await getDocs(query(collection(db, 'billing_invoices', id, 'events'), orderBy('at')));
    return { students: closed.data().students, events: events.docs.map((d) => ({ ...d.data(), id: d.id }) as InvoiceEvent) };
  }
  const live = await getDocs(query(collection(db, 'student_activity'), where('teacherId', '==', teacherId), where('monthKey', '==', monthKey)));
  return {
    students: live.docs.map((d) => ({ studentId: d.data().studentId, studentName: d.data().studentName, reasons: Object.keys(d.data().reasons ?? {}) })).sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar')),
    events: [],
  };
}
export async function countOpenAlerts(): Promise<number> {
  const open = (name: string) => getCountFromServer(query(collection(db, name), where('status', '==', 'OPEN')));
  const [alerts, disputes] = await Promise.all([open('billing_alerts'), open('billing_disputes')]);
  return alerts.data().count + disputes.data().count;
}

const run = async (name: string, data: Record<string, unknown>) => void (await httpsCallable(functions, name)(data));
export const resolveDispute = (disputeId: string, accept: boolean, note: string) => run('resolveBillingDispute', { disputeId, accept, note });
export const markInvoicePaid = (invoiceId: string, method: 'CASH' | 'WALLET' | 'TRANSFER', note: string) => run('markInvoicePaid', { invoiceId, method, note });
export const markAlertSeen = (alertId: string) => run('markBillingAlertSeen', { alertId });
