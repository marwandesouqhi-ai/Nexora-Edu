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
  updateDoc,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase';
import { withVerifiedEmailRetry } from './emailVerificationApi';
import {
  DEFAULT_MARKETPLACE_SETTINGS,
  type EnrollmentRequest,
  type MarketplaceSettings,
  type PaymentMethod,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';

export async function fetchMarketplaceSettings(): Promise<MarketplaceSettings> {
  const snap = await getDoc(doc(db, 'platform_settings', 'marketplace'));
  if (!snap.exists()) return { ...DEFAULT_MARKETPLACE_SETTINGS };
  return { ...DEFAULT_MARKETPLACE_SETTINGS, ...(snap.data() as Partial<MarketplaceSettings>) };
}

export async function fetchPublishedTeachers(): Promise<PublicTeacher[]> {
  const q = query(
    collection(db, 'public_teachers'),
    where('approvalStatus', '==', 'approved'),
    where('isPubliclyVisible', '==', true),
    // a teacher who hides the page only changes listingStatus
    where('listingStatus', '==', 'PUBLISHED'),
    limit(100)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ teacherId: d.id, ...(d.data() as Omit<PublicTeacher, 'teacherId'>) }));
}

export async function fetchPublicTeacherById(teacherId: string): Promise<PublicTeacher | null> {
  // the rules refuse a hidden page: for a visitor it is the same as a page that does not exist
  const snap = await getDoc(doc(db, 'public_teachers', teacherId)).catch((e: { code?: string }) => {
    if (e?.code === 'permission-denied') return null;
    throw e;
  });
  if (!snap?.exists()) return null;
  return { teacherId: snap.id, ...(snap.data() as Omit<PublicTeacher, 'teacherId'>) };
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
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PublicOffering, 'id'>) }));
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
      createdAt: serverTimestamp(),
    });
  } else {
    await updateDoc(ref, base);
  }
}
