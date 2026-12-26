import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import { welcomeSeenHere } from './welcome';
import { withVerifiedEmailRetry } from './emailVerificationApi';
import { publicOnly, type OfferingSummary } from './offerings';
import { tidyArabic } from '../../seo/public-text.mjs';
import {
  DEFAULT_MARKETPLACE_SETTINGS,
  type EnrollmentRequest,
  type MarketplaceSettings,
  type PaymentMethod,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';

const FRESH_MS = 5 * 60_000;

/** Keeps a public answer for a few minutes, so moving between pages neither waits nor reads it again. A failure is not kept. */
function remember<T>(load: () => Promise<T>): () => Promise<T> {
  let kept: { at: number; value: Promise<T> } | null = null;
  return () => {
    if (!kept || Date.now() - kept.at > FRESH_MS) {
      const entry = { at: Date.now(), value: load() };
      kept = entry;
      entry.value.catch(() => {
        if (kept === entry) kept = null;
      });
    }
    return kept.value;
  };
}

export const fetchMarketplaceSettings = remember(async (): Promise<MarketplaceSettings> => {
  const snap = await getDoc(doc(db, 'platform_settings', 'marketplace'));
  if (!snap.exists()) return { ...DEFAULT_MARKETPLACE_SETTINGS };
  return { ...DEFAULT_MARKETPLACE_SETTINGS, ...(snap.data() as Partial<MarketplaceSettings>) };
});

const DIRECTORY_PAGE = 60;
type DirectoryPage = { teachers: PublicTeacher[]; next: QueryDocumentSnapshot | null };

/** Corrects common spelling slips in the subjects a teacher typed. */
const tidyTeacher = (t: PublicTeacher): PublicTeacher => ({ ...t, subjects: Array.from(new Set((t.subjects || []).map(tidyArabic))) });

/** One page of the directory; `next` starts the following one and is null after the last. */
async function loadTeachers(after?: QueryDocumentSnapshot): Promise<DirectoryPage> {
  const q = query(
    collection(db, 'public_teachers'),
    where('approvalStatus', '==', 'approved'),
    where('isPubliclyVisible', '==', true),
    // a teacher who hides the page only changes listingStatus
    where('listingStatus', '==', 'PUBLISHED'),
    ...(after ? [startAfter(after)] : []),
    limit(DIRECTORY_PAGE)
  );
  const snap = await getDocs(q);
  return {
    teachers: publicOnly(snap.docs.map((d) => tidyTeacher({ teacherId: d.id, ...(d.data() as Omit<PublicTeacher, 'teacherId'>) }))),
    next: snap.docs.length === DIRECTORY_PAGE ? snap.docs[snap.docs.length - 1] : null,
  };
}
const firstTeachers = remember(() => loadTeachers());
export const fetchPublishedTeachers = (after?: QueryDocumentSnapshot | null) => (after ? loadTeachers(after) : firstTeachers());

const OFFERINGS_KEY = 'nexora_open_groups';
type SavedOfferings = Record<string, { at: number; rows: OfferingSummary[] }>;
function savedOfferings(): SavedOfferings {
  try {
    return JSON.parse(sessionStorage.getItem(OFFERINGS_KEY) || '{}') as SavedOfferings;
  } catch {
    return {};
  }
}

/**
 * The open groups of the listed teachers, for "starts from" prices. One read per open group; the answer is kept
 * for a few minutes in this tab. The query matches what a visitor may list under firestore.rules.
 */
export async function fetchOpenOfferings(teacherIds: string[]): Promise<Record<string, OfferingSummary[]>> {
  const saved = savedOfferings();
  const missing = teacherIds.filter((id) => !saved[id] || Date.now() - saved[id].at > FRESH_MS);
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += 30) chunks.push(missing.slice(i, i + 30));
  const snaps = await Promise.all(
    chunks.map((ids) =>
      getDocs(
        query(
          collection(db, 'public_offerings'),
          where('teacherId', 'in', ids),
          where('teacherPublished', '==', true),
          where('isOpenForEnrollment', '==', true)
        )
      )
    )
  );
  for (const id of missing) saved[id] = { at: Date.now(), rows: [] };
  for (const o of publicOnly(snaps.flatMap((snap) => snap.docs.map((d) => d.data() as PublicOffering)))) {
    saved[o.teacherId]?.rows.push({
      teacherId: o.teacherId,
      deliveryMode: o.deliveryMode,
      billingCycle: o.billingCycle,
      price: o.price,
      onlinePrice: o.onlinePrice ?? null,
      offlinePrice: o.offlinePrice ?? null,
      locationLabel: o.locationLabel,
    });
  }
  try {
    sessionStorage.setItem(OFFERINGS_KEY, JSON.stringify(saved));
  } catch {
    // ignore storage restrictions
  }
  return Object.fromEntries(teacherIds.map((id) => [id, saved[id].rows]));
}

export async function fetchPublicTeacherById(teacherId: string): Promise<PublicTeacher | null> {
  // the rules refuse a hidden page: for a visitor it is the same as a page that does not exist
  const snap = await getDoc(doc(db, 'public_teachers', teacherId)).catch((e: { code?: string }) => {
    if (e?.code === 'permission-denied') return null;
    throw e;
  });
  if (!snap?.exists()) return null;
  return tidyTeacher({ teacherId: snap.id, ...(snap.data() as Omit<PublicTeacher, 'teacherId'>) });
}

export async function fetchTeacherOfferings(teacherId: string, onlyOpenPublic = false): Promise<PublicOffering[]> {
  const q = onlyOpenPublic
    ? query(
        collection(db, 'public_offerings'),
        where('teacherId', '==', teacherId),
        where('teacherPublished', '==', true),
        where('isOpenForEnrollment', '==', true),
        limit(50)
      )
    : query(collection(db, 'public_offerings'), where('teacherId', '==', teacherId), limit(50));
  const snap = await getDocs(q);
  const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicOffering, 'id'>) }));
  return onlyOpenPublic ? publicOnly(rows).map((o) => ({ ...o, subject: tidyArabic(o.subject), title: tidyArabic(o.title) })) : rows;
}

export async function fetchMyEnrollmentRequests(studentUid: string): Promise<EnrollmentRequest[]> {
  const q = query(
    collection(db, 'enrollment_requests'),
    where('studentUid', '==', studentUid),
    orderBy('createdAt', 'desc'),
    limit(30)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnrollmentRequest, 'id'>) }));
}

/** This account's record with one teacher (one read), or null for a new student. */
export async function fetchOwnRecord(uid: string, teacherId: string): Promise<{ monthlyFee: number } | null> {
  const snap = await getDocs(query(collection(db, 'student_dashboards'), where('studentUid', '==', uid), where('teacherId', '==', teacherId), limit(1)));
  return snap.empty ? null : { monthlyFee: Number(snap.docs[0].data().monthlyFee) || 0 };
}

export async function submitEnrollmentRequestApi(input: {
  offeringId: string;
  studentName: string;
  studentPhone: string;
  guardianPhone?: string;
  gradeLevel?: string;
  selectedMode?: 'ONLINE' | 'OFFLINE';
  paymentMethod: PaymentMethod;
  paymentRef?: string;
  studentNote?: string;
}) {
  const fn = httpsCallable<typeof input, {
    requestId: string;
    status: string;
    totalAmount: number;
    platformFee: number;
    teacherPrice: number;
    currency: string;
    paymentStatus: string;
    checkoutUrl: string | null;
    forExistingStudent: boolean;
  }>(functions, 'submitEnrollmentRequest');
  const res = await withVerifiedEmailRetry(() => fn(input));
  return res.data;
}

export async function cancelEnrollmentRequestApi(requestId: string) {
  const fn = httpsCallable<{ requestId: string }, { ok: boolean }>(functions, 'cancelEnrollmentRequest');
  const res = await fn({ requestId });
  return res.data;
}

export async function saveStudentProfile(
  uid: string,
  profile: {
    displayName: string;
    email?: string;
    gradeLevel: string;
    phone: string;
    guardianPhone?: string;
    governorate: string;
    city?: string;
  }
) {
  const ref = doc(db, 'users', uid);
  const existing = await getDoc(ref);
  const base = {
    displayName: profile.displayName.trim().slice(0, 120),
    email: (profile.email || '').trim().slice(0, 160),
    gradeLevel: profile.gradeLevel.trim().slice(0, 80),
    phone: profile.phone.trim().slice(0, 30),
    guardianPhone: (profile.guardianPhone || '').trim().slice(0, 30),
    governorate: profile.governorate.trim().slice(0, 60),
    city: (profile.city || '').trim().slice(0, 60),
    updatedAt: serverTimestamp(),
  };
  if (!existing.exists()) {
    await setDoc(ref, {
      userId: uid,
      accountMode: 'STUDENT',
      // Student accounts never open the teacher portal; firestore.rules require false here (isValidUserProfile).
      webPortalAllowed: false,
      ...base,
      ...(welcomeSeenHere(uid) ? { welcomeSeenAt: serverTimestamp() } : {}),
      createdAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, base);
  }
}
