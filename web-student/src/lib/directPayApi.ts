import { httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { withRetry } from './callErrors';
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

/** The code and phone of a student who has no account open: the server checks them on every call. */
export interface CodeLogin {
  code: string;
  phone: string;
}
interface PaySettings {
  instapay: string | null;
  wallets?: { provider: PayMethod; number: string; holder: string }[];
  reviewWindowHours: number;
}
async function readSettings(teacherId: string, login?: CodeLogin): Promise<PaySettings | null> {
  if (login) return (await withRetry(() => httpsCallable<CodeLogin, { settings: PaySettings | null }>(functions, 'portalPaymentMethods')(login))).data.settings;
  const snap = await getDoc(doc(db, 'teacher_payment_settings', teacherId));
  return snap.exists() ? (snap.data() as PaySettings) : null;
}

/** null: the teacher has not added any way to pay. */
export async function fetchTeacherMethods(teacherId: string, login?: CodeLogin): Promise<TeacherMethods | null> {
  const s = await readSettings(teacherId, login);
  if (!s) return null;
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
  login?: CodeLogin;
}
interface SentReceipt {
  status: ReviewStatus;
  access?: boolean;
  reviewWindowHours?: number;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

const base64 = (blob: Blob) =>
  new Promise<string>((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => failed(reader.error);
    reader.readAsDataURL(blob);
  });

/** The student opens the picture of a receipt sent from their account. It is deleted a month after the transfer. */
export const receiptPictureUrl = (teacherId: string, uid: string, paymentId: string) => getDownloadURL(ref(storage, `receipts/${teacherId}/${uid}/${paymentId}.webp`));

export async function sendReceipt({ image, teacherId, login, ...input }: ReceiptInput): Promise<SentReceipt> {
  if (login) {
    // the same id on every try, so a receipt that arrived before the answer was lost is not stored twice
    const body = { ...input, ...login, paymentId: newId(), image: await base64(image) };
    return (await withRetry(() => httpsCallable<Record<string, unknown>, SentReceipt>(functions, 'submitPortalReceipt')(body))).data;
  }
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('سجّل الدخول أولاً');
  const paymentId = newId();
  await uploadBytes(ref(storage, `receipts/${teacherId}/${uid}/${paymentId}.webp`), image, { contentType: 'image/webp' });
  const fn = httpsCallable<Record<string, unknown>, SentReceipt>(functions, 'submitManualPayment');
  return (await fn({ ...input, paymentId })).data;
}
