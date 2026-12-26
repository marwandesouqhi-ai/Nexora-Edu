import { httpsCallable } from 'firebase/functions';
import {
  collection, doc, getCountFromServer, getDoc, getDocs, limit, orderBy, query, startAfter, where,
  type QueryDocumentSnapshot, type Timestamp,
} from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { db, functions, storage } from './firebase';
import { fetchMarketplaceSettings } from './marketplaceApi';
import { trackWorkspaceReads } from './telemetryTracker';

/** Receipts students send for money paid straight to the teacher, and the platform's monthly bill. Written by functions/manualPayments.js and billing.js. */
async function run<T>(name: string, data: Record<string, unknown>): Promise<T> {
  return (await httpsCallable<Record<string, unknown>, T>(functions, name)(data)).data;
}

// ---------- where the teacher receives money ----------
/** MUST match WALLETS in functions/manualPayments.js. */
export const WALLETS = { VODAFONE_CASH: 'فودافون كاش', ORANGE_CASH: 'أورنج كاش', ETISALAT_CASH: 'اتصالات كاش', WE_PAY: 'WE Pay' } as const;
export type WalletProvider = keyof typeof WALLETS;
export const methodLabel = (m: string) => (m === 'INSTAPAY' ? 'InstaPay' : WALLETS[m as WalletProvider] ?? m);

export interface PaymentSettings {
  instapay: string | null;
  wallets: { provider: WalletProvider; number: string; holder: string }[];
  monthlyPrice: number;
  reviewWindowHours: number;
}

export async function fetchPaymentSettings(teacherId: string): Promise<PaymentSettings | null> {
  const snap = await getDoc(doc(db, 'teacher_payment_settings', teacherId));
  return snap.exists() ? (snap.data() as PaymentSettings) : null;
}
export const savePaymentSettings = (s: PaymentSettings) => run<PaymentSettings>('savePaymentSettings', { ...s });

// ---------- review ----------
export type ReceiptStatus = 'pending_review' | 'confirmed' | 'auto_confirmed' | 'rejected';
export interface ManualPayment {
  id: string;
  studentName: string;
  groupNames: string[];
  monthLabel: string;
  amount: number;
  currency: string;
  method: string;
  reference: string;
  transferredAt: Timestamp;
  createdAt: Timestamp;
  reviewDueAt: Timestamp;
  /** null once the picture is deleted, a month after the transfer; the payment itself stays */
  receiptPath: string | null;
  imageReused: boolean;
  afterRejection: boolean;
  status: ReceiptStatus;
  needsReview: boolean;
  rejectReason: string | null;
}
export type ReceiptFilter = 'TODO' | 'ALL' | ReceiptStatus;
export const REJECT_REASONS = [
  ['NOT_RECEIVED', 'المبلغ لم يصل'],
  ['WRONG_AMOUNT', 'المبلغ غير مطابق'],
  ['UNCLEAR', 'صورة الإيصال غير واضحة'],
  ['WRONG_REFERENCE', 'رقم العملية غير صحيح'],
  ['OLD_RECEIPT', 'إيصال قديم أو مستخدم من قبل'],
  ['OTHER', 'سبب آخر'],
] as const;

const PAGE = 25;
export async function fetchReceipts(teacherId: string, filter: ReceiptFilter, after: QueryDocumentSnapshot | null) {
  const snap = await getDocs(
    query(
      collection(db, 'manual_payments'),
      where('teacherId', '==', teacherId),
      ...(filter === 'TODO' ? [where('needsReview', '==', true)] : filter === 'ALL' ? [] : [where('status', '==', filter)]),
      orderBy('createdAt', 'desc'),
      ...(after ? [startAfter(after)] : []),
      limit(PAGE)
    )
  );
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return {
    items: snap.docs.map((d) => ({ ...(d.data() as Omit<ManualPayment, 'id'>), id: d.id })),
    last: snap.size === PAGE ? snap.docs[snap.size - 1] : null,
  };
}

/** The number on the menu: one read, however many are waiting. */
export async function countToReview(teacherId: string): Promise<number> {
  const snap = await getCountFromServer(query(collection(db, 'manual_payments'), where('teacherId', '==', teacherId), where('needsReview', '==', true)));
  return snap.data().count;
}

export const receiptUrl = (path: string) => getDownloadURL(ref(storage, path));

export interface ReceiptHistory {
  events: { id: string; from: ReceiptStatus | null; to: ReceiptStatus; reason: string | null; actorRole: string; at: Date | null }[];
  /** Other receipts with the same picture. */
  same: { paymentId: string; studentName: string; monthKey: string }[];
  otherTeachers: boolean;
}
export async function fetchReceiptHistory(p: ManualPayment): Promise<ReceiptHistory> {
  const [events, fraud] = await Promise.all([
    getDocs(query(collection(db, 'manual_payments', p.id, 'events'), orderBy('at'))),
    p.imageReused ? getDoc(doc(db, 'manual_payments', p.id, 'private', 'fraud')) : null,
  ]);
  return {
    events: events.docs.map((d) => ({ ...(d.data() as Omit<ReceiptHistory['events'][number], 'id' | 'at'>), id: d.id, at: d.data().at?.toDate?.() ?? null })),
    same: fraud?.data()?.sameTeacher ?? [],
    otherTeachers: fraud?.data()?.otherTeachers ?? false,
  };
}

export const reviewReceipt = (paymentId: string, action: 'CONFIRM' | 'REJECT' | 'ACKNOWLEDGE', reject?: { reasonCode: string; note: string }) =>
  run<{ status: ReceiptStatus }>('reviewManualPayment', { paymentId, action, ...reject });

// ---------- active students and the platform's bill ----------
export const REASON_LABEL: Record<string, string> = {
  ATTENDANCE: 'حضر في السنتر',
  ONLINE_JOIN: 'دخل حصة أونلاين',
  LESSON_VIEW: 'شاف حصة مسجلة',
  EXAM: 'امتحن أو اترصدت له درجة',
  PAYMENT: 'بعت إيصال دفع',
  LOGIN: 'دخل حسابه',
};
export interface Invoice {
  id: string;
  monthKey: string;
  monthLabel: string;
  invoiceNo: string;
  activeCount: number;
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
  studentId: string;
  reason: string;
  status: 'OPEN' | 'ACCEPTED' | 'REJECTED';
  resolutionNote: string | null;
}
export interface CountedStudent {
  studentId: string;
  studentName: string;
  reasons: string[];
}

export async function fetchActiveCount(teacherId: string, monthKey: string): Promise<number> {
  const snap = await getDocs(query(collection(db, 'active_counts'), where('teacherId', '==', teacherId), where('monthKey', '==', monthKey), limit(1)));
  return snap.docs[0]?.data().activeCount ?? 0;
}
export async function fetchActiveStudents(teacherId: string, monthKey: string): Promise<CountedStudent[]> {
  const snap = await getDocs(query(collection(db, 'student_activity'), where('teacherId', '==', teacherId), where('monthKey', '==', monthKey)));
  trackWorkspaceReads(teacherId, Math.max(1, snap.size));
  return snap.docs
    .map((d) => ({ studentId: d.data().studentId, studentName: d.data().studentName, reasons: Object.keys(d.data().reasons ?? {}) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
}
export async function fetchInvoices(teacherId: string): Promise<Invoice[]> {
  const snap = await getDocs(query(collection(db, 'billing_invoices'), where('teacherId', '==', teacherId)));
  return snap.docs.map((d) => ({ ...(d.data() as Omit<Invoice, 'id'>), id: d.id })).sort((a, b) => b.monthKey.localeCompare(a.monthKey));
}
export async function fetchInvoiceDetail(teacherId: string, invoice: Invoice): Promise<{ students: CountedStudent[]; disputes: Dispute[] }> {
  const [snap, disputes] = await Promise.all([
    getDoc(doc(db, 'billing_snapshots', invoice.id)),
    getDocs(query(collection(db, 'billing_disputes'), where('teacherId', '==', teacherId), where('monthKey', '==', invoice.monthKey))),
  ]);
  return { students: snap.data()?.students ?? [], disputes: disputes.docs.map((d) => ({ ...(d.data() as Omit<Dispute, 'id'>), id: d.id })) };
}
export const openDispute = (monthKey: string, studentId: string, reason: string) => run<{ ok: true }>('openBillingDispute', { monthKey, studentId, reason });

// ---------- online lessons ----------
export const generateLessonCode = (lessonId: string) => run<{ code: string; expiresMs: number }>('generateLessonCode', { lessonId });
export const overrideLessonAttendance = (lessonId: string, studentId: string, status: 'PRESENT' | 'ABSENT') =>
  run<{ presence: 'PRESENT' | 'ABSENT' }>('overrideLessonAttendance', { lessonId, studentId, status });

// ---------- old directory commissions ----------
export interface OldCommission { due: number; limit: number; stopped: boolean; currency: string; instapay: string; vodafoneCash: string }
/** Commissions from before the monthly bill that are still unpaid. At the limit the server stops new requests. Null when nothing is due. */
export async function fetchOldCommission(teacherId: string): Promise<OldCommission | null> {
  const snap = await getDocs(query(collection(db, 'enrollment_requests'), where('teacherId', '==', teacherId), where('status', '==', 'APPROVED'), where('commissionStatus', '==', 'UNPAID')));
  // MUST match isUnpaidOfflineCommission() in functions/marketplace.js
  const due = snap.docs
    .map((d) => d.data())
    .filter((r) => !['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(String(r.paymentMethod || '').toUpperCase()))
    .reduce((sum, r) => sum + Number(r.platformFee || 0), 0);
  if (due <= 0) return null;
  const s = await fetchMarketplaceSettings();
  const limit = Math.max(0, Number(s.offlineCommissionLimit ?? 300) || 0);
  return { due, limit, stopped: limit > 0 && due >= limit, currency: s.currency, instapay: s.instapay || '', vodafoneCash: s.vodafoneCash || '' };
}
