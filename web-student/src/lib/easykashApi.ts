import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';

export type EasyKashMethod = 'card' | 'fawry' | 'wallet';

export interface CreateEasyKashPaymentInput {
  teacherId: string;
  groupId: string;
  paymentMethod: EasyKashMethod;
  studentName: string;
  studentEmail: string;
  studentPhone: string;
  walletPhone?: string;
  deliveryMode?: 'ONLINE' | 'OFFLINE';
}

export interface CreateEasyKashPaymentResult {
  paymentId: string;
  redirectUrl: string | null;
  referenceCode: string | null;
  maskedPhone: string;
  amount: number;
  fees: number;
  totalAmount: number;
  currency: 'EGP';
  expiresAt: string;
}

export interface PaymentRecord {
  paymentId: string;
  studentId: string;
  studentName: string;
  maskedPhone: string;
  teacherId: string;
  teacherName: string;
  groupId: string;
  groupName: string;
  /** Online and center can have different prices; a retry keeps the same one. */
  deliveryMode?: 'ONLINE' | 'OFFLINE' | null;
  amount: number;
  fees: number;
  totalAmount: number;
  currency: string;
  paymentMethod: EasyKashMethod;
  gateway: string;
  status: 'pending' | 'paid' | 'failed' | 'expired';
  referenceCode?: string | null;
  receiptNumber?: string | null;
  expiresAt?: unknown;
  paidAt?: unknown;
  createdAt?: unknown;
}

export interface ReceiptRecord {
  receiptNumber: string;
  paymentId: string;
  studentId: string;
  studentName: string;
  maskedPhone: string;
  teacherId: string;
  teacherName: string;
  groupId: string;
  groupName: string;
  amount: number;
  fees: number;
  totalAmount: number;
  currency: string;
  paymentMethod: EasyKashMethod;
  gateway: string;
  paidAt?: unknown;
  status: 'paid';
  createdAt?: unknown;
}

/** Strict Open-Redirect guard: only allows https:// URLs on easykash.net domains. */
export function isSafeEasyKashRedirect(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'https:' && /(^|\.)easykash\.net$/i.test(u.hostname);
  } catch {
    return false;
  }
}

export function isValidPaymentRef(raw: string | null | undefined): boolean {
  return Boolean(raw && /^[A-Za-z0-9_-]{4,128}$/.test(raw.trim()));
}

export function paymentMethodLabel(method: string): string {
  switch (method) {
    case 'card':
      return 'بطاقة بنكية (فيزا / ماستركارد / ميزة)';
    case 'fawry':
      return 'فوري (Fawry)';
    case 'wallet':
      return 'محفظة إلكترونية';
    default:
      return method;
  }
}

export function toJsDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'object' && v !== null && 'toDate' in v && typeof (v as { toDate: () => Date }).toDate === 'function') {
    const d = (v as { toDate: () => Date }).toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const d = new Date(v as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function createEasyKashPaymentApi(
  input: CreateEasyKashPaymentInput
): Promise<CreateEasyKashPaymentResult> {
  const fn = httpsCallable<CreateEasyKashPaymentInput, CreateEasyKashPaymentResult>(
    functions,
    'createEasyKashPayment'
  );
  const res = await fn(input);
  return res.data;
}

export function watchPayment(
  paymentId: string,
  onData: (payment: PaymentRecord | null) => void,
  onError?: () => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'payments', paymentId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data() as PaymentRecord;
      onData({ ...d, paymentId: d.paymentId || snap.id });
    },
    () => onError?.()
  );
}

export async function fetchReceiptByNumber(receiptNumber: string): Promise<ReceiptRecord | null> {
  if (!isValidPaymentRef(receiptNumber)) return null;
  const snap = await getDoc(doc(db, 'receipts', receiptNumber));
  if (!snap.exists()) return null;
  const d = snap.data() as ReceiptRecord;
  return { ...d, receiptNumber: d.receiptNumber || snap.id };
}

export async function fetchStudentReceipts(studentId: string): Promise<ReceiptRecord[]> {
  try {
    const q = query(
      collection(db, 'receipts'),
      where('studentId', '==', studentId),
      orderBy('paidAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ ...(d.data() as ReceiptRecord), receiptNumber: d.id }));
  } catch {
    const fallback = query(collection(db, 'receipts'), where('studentId', '==', studentId), limit(100));
    const snap = await getDocs(fallback);
    return snap.docs
      .map((d) => ({ ...(d.data() as ReceiptRecord), receiptNumber: d.id }))
      .sort((a, b) => (toJsDate(b.paidAt)?.getTime() || 0) - (toJsDate(a.paidAt)?.getTime() || 0));
  }
}
