import { httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';
import { auth, db, functions, storage } from './firebase';

/** Paying the teacher directly: where to send the money, and the receipt for it. See functions/manualPayments.js. */
export const METHOD = { INSTAPAY: 'InstaPay', VODAFONE_CASH: 'فودافون كاش', ORANGE_CASH: 'أورنج كاش', ETISALAT_CASH: 'اتصالات كاش', WE_PAY: 'WE Pay' } as const;
export type PayMethod = keyof typeof METHOD;
export type ReviewStatus = 'pending_review' | 'confirmed' | 'auto_confirmed' | 'rejected' | 'waiting';

export interface PayTo {
  method: PayMethod;
  value: string;
  holder: string | null;
}
export interface TeacherMethods {
  methods: PayTo[];
  reviewWindowHours: number;
}

/** null: the teacher has not added any way to pay. */
export async function fetchTeacherMethods(teacherId: string): Promise<TeacherMethods | null> {
  const snap = await getDoc(doc(db, 'teacher_payment_settings', teacherId));
  if (!snap.exists()) return null;
  const s = snap.data() as { instapay: string | null; wallets?: { provider: PayMethod; number: string; holder: string }[]; reviewWindowHours: number };
  const methods: PayTo[] = [
    ...(s.instapay ? [{ method: 'INSTAPAY' as const, value: s.instapay, holder: null }] : []),
    ...(s.wallets ?? []).map((w) => ({ method: w.provider, value: w.number, holder: w.holder })),
  ];
  return methods.length ? { methods, reviewWindowHours: s.reviewWindowHours } : null;
}

export interface ReceiptInput {
  teacherId: string;
  studentId: string;
  monthKey: string;
  method: PayMethod;
  amount: number;
  reference: string;
  transferredAt: number;
  image: Blob;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sendReceipt({ image, teacherId, ...input }: ReceiptInput): Promise<{ status: ReviewStatus; access?: boolean; reviewWindowHours?: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('سجّل الدخول أولاً');
  const paymentId = newId();
  await uploadBytes(ref(storage, `receipts/${teacherId}/${uid}/${paymentId}.webp`), image, { contentType: 'image/webp' });
  const fn = httpsCallable<Record<string, unknown>, { status: ReviewStatus; access?: boolean; reviewWindowHours?: number }>(functions, 'submitManualPayment');
  return (await fn({ ...input, paymentId })).data;
}
