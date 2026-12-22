import {
  addDoc,
  collection,
  deleteDoc,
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
  type ListingStatus,
  type MarketplaceSettings,
  type PaymentMethod,
  type PayoutMethod,
  type PayoutRequest,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';

export async function fetchMarketplaceSettings(): Promise<MarketplaceSettings> {
  const snap = await getDoc(doc(db, 'platform_settings', 'marketplace'));
  if (!snap.exists()) return { ...DEFAULT_MARKETPLACE_SETTINGS };
  return { ...DEFAULT_MARKETPLACE_SETTINGS, ...(snap.data() as Partial<MarketplaceSettings>) };
}

/** Normalize Egyptian mobile phone to `01xxxxxxxxx` (no spaces/symbols). */
export function normalizeEgyptPhone(raw?: string | null): string {
  let digits = String(raw || '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (digits.startsWith('0020')) digits = `0${digits.slice(4)}`;
  else if (digits.startsWith('20') && digits.length === 12) digits = `0${digits.slice(2)}`;
  else if (/^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;
  return digits.slice(0, 11);
}

export async function fetchPublishedTeachers(): Promise<PublicTeacher[]> {
  const q = query(
    collection(db, 'public_teachers'),
    where('approvalStatus', '==', 'approved'),
    where('isPubliclyVisible', '==', true),
    limit(100)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ teacherId: d.id, ...(d.data() as Omit<PublicTeacher, 'teacherId'>) }));
}

export async function fetchPublicTeacherById(teacherId: string): Promise<PublicTeacher | null> {
  const snap = await getDoc(doc(db, 'public_teachers', teacherId));
  if (!snap.exists()) return null;
  return { teacherId: snap.id, ...(snap.data() as Omit<PublicTeacher, 'teacherId'>) };
}

export async function saveTeacherPublicProfile(
  teacherId: string,
  payload: Partial<Omit<PublicTeacher, 'teacherId' | 'verified' | 'featured' | 'reviewNote'>>,
  targetStatus: ListingStatus
): Promise<void> {
  const ref = doc(db, 'public_teachers', teacherId);
  const existing = await getDoc(ref);
  const alreadyPublished = existing.exists() && existing.data()?.listingStatus === 'PUBLISHED';
  // Admin approval is required only the first time; already-PUBLISHED teachers stay PUBLISHED when editing.
  const allowedStatus: ListingStatus =
    targetStatus === 'PUBLISHED' && alreadyPublished
      ? 'PUBLISHED'
      : ['DRAFT', 'PENDING_REVIEW', 'HIDDEN'].includes(targetStatus)
      ? targetStatus
      : 'PENDING_REVIEW';

  const cleanData = {
    displayName: String(payload.displayName || '').trim().slice(0, 120),
    bio: String(payload.bio || '').trim().slice(0, 1000),
    subjects: (payload.subjects || []).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    gradeLevels: (payload.gradeLevels || []).map((s) => s.trim()).filter(Boolean).slice(0, 20),
    serviceModes: payload.serviceModes?.length ? payload.serviceModes : (['OFFLINE'] as Array<'ONLINE' | 'OFFLINE'>),
    governorate: String(payload.governorate || '').trim().slice(0, 60),
    city: String(payload.city || '').trim().slice(0, 60),
    area: String(payload.area || '').trim().slice(0, 80),
    centerName: String(payload.centerName || '').trim().slice(0, 120),
    addressHint: String(payload.addressHint || '').trim().slice(0, 200),
    phone: normalizeEgyptPhone(payload.phone),
    onlinePlatform: String(payload.onlinePlatform || '').trim().slice(0, 120),
    sampleVideoUrl: String(payload.sampleVideoUrl || '').trim().slice(0, 300),
    minMonthlyFee: Math.max(0, Number(payload.minMonthlyFee) || 0),
    onlineMonthlyFee:
      payload.onlineMonthlyFee === null || payload.onlineMonthlyFee === undefined
        ? null
        : Math.max(0, Number(payload.onlineMonthlyFee) || 0),
    offlineMonthlyFee:
      payload.offlineMonthlyFee === null || payload.offlineMonthlyFee === undefined
        ? null
        : Math.max(0, Number(payload.offlineMonthlyFee) || 0),
    currency: payload.currency || 'EGP',
    locationLat:
      typeof payload.locationLat === 'number' && Number.isFinite(payload.locationLat) && payload.locationLat >= -90 && payload.locationLat <= 90
        ? Math.round(payload.locationLat * 10000) / 10000
        : null,
    locationLng:
      typeof payload.locationLng === 'number' && Number.isFinite(payload.locationLng) && payload.locationLng >= -180 && payload.locationLng <= 180
        ? Math.round(payload.locationLng * 10000) / 10000
        : null,
    listingStatus: allowedStatus,
    updatedAt: serverTimestamp(),
  };

  if (!existing.exists()) {
    await setDoc(ref, {
      teacherId,
      verified: false,
      featured: false,
      approvalStatus: targetStatus === 'PENDING_REVIEW' ? 'pending' : 'draft',
      isPubliclyVisible: false,
      rejectionReason: null,
      submittedForReviewAt: targetStatus === 'PENDING_REVIEW' ? serverTimestamp() : null,
      reviewedAt: null,
      totalActiveOfferings: 0,
      ...cleanData,
      createdAt: serverTimestamp(),
    });
  } else {
    const prevApproval = existing.data()?.approvalStatus || 'draft';
    const nextApproval =
      targetStatus === 'PENDING_REVIEW' && (prevApproval === 'draft' || prevApproval === 'rejected')
        ? 'pending'
        : prevApproval;
    await updateDoc(ref, {
      ...cleanData,
      approvalStatus: nextApproval,
      ...(nextApproval === 'pending' && prevApproval !== 'pending'
        ? { submittedForReviewAt: serverTimestamp() }
        : {}),
    });
  }
}

export async function submitTeacherForReview(teacherId: string): Promise<void> {
  await updateDoc(doc(db, 'public_teachers', teacherId), {
    approvalStatus: 'pending',
    listingStatus: 'PENDING_REVIEW',
    submittedForReviewAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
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

export async function savePublicOffering(
  teacherId: string,
  teacherName: string,
  teacherPublished: boolean,
  offering: Omit<PublicOffering, 'id' | 'teacherId' | 'teacherName' | 'teacherPublished' | 'seatsTaken' | 'createdAt' | 'updatedAt'>,
  existingId?: string
): Promise<string> {
  // Always verify the live listingStatus so teacherPublished never drifts out of sync with firestore.rules.
  let livePublished = teacherPublished;
  try {
    const tSnap = await getDoc(doc(db, 'public_teachers', teacherId));
    livePublished = tSnap.exists() && tSnap.data()?.listingStatus === 'PUBLISHED';
  } catch {
    // Keep passed flag if read fails
  }

  const data = {
    teacherId,
    teacherName: String(teacherName || '').trim().slice(0, 120),
    teacherPublished: livePublished,
    subject: String(offering.subject || '').trim().slice(0, 80),
    gradeLevel: String(offering.gradeLevel || '').trim().slice(0, 80),
    title: String(offering.title || '').trim().slice(0, 120),
    description: String(offering.description || '').trim().slice(0, 500),
    deliveryMode: offering.deliveryMode,
    billingCycle: offering.billingCycle,
    price: Math.max(0, Number(offering.price) || 0),
    onlinePrice:
      offering.deliveryMode === 'HYBRID' && offering.onlinePrice !== null && offering.onlinePrice !== undefined
        ? Math.max(0, Number(offering.onlinePrice) || 0)
        : null,
    offlinePrice:
      offering.deliveryMode === 'HYBRID' && offering.offlinePrice !== null && offering.offlinePrice !== undefined
        ? Math.max(0, Number(offering.offlinePrice) || 0)
        : null,
    currency: offering.currency || 'EGP',
    seatsTotal: Math.max(0, Math.floor(Number(offering.seatsTotal) || 0)),
    isOpenForEnrollment: offering.isOpenForEnrollment,
    scheduleSummary: String(offering.scheduleSummary || '').trim().slice(0, 200),
    locationLabel: String(offering.locationLabel || '').trim().slice(0, 160),
    linkedGroupName: String(offering.linkedGroupName || offering.title || 'عام').trim().slice(0, 120),
    requiresPaymentProof: Boolean(offering.requiresPaymentProof),
    updatedAt: serverTimestamp(),
  };

  if (existingId) {
    await updateDoc(doc(db, 'public_offerings', existingId), data);
    return existingId;
  }
  const ref = await addDoc(collection(db, 'public_offerings'), {
    ...data,
    seatsTaken: 0,
    createdAt: serverTimestamp(),
  });
  return ref.id;
}

export async function deletePublicOffering(offeringId: string): Promise<void> {
  await deleteDoc(doc(db, 'public_offerings', offeringId));
}

export async function fetchTeacherEnrollmentRequests(teacherId: string): Promise<EnrollmentRequest[]> {
  const q = query(
    collection(db, 'enrollment_requests'),
    where('teacherId', '==', teacherId),
    orderBy('createdAt', 'desc'),
    limit(50)
  );
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<EnrollmentRequest, 'id'>) }));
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
  }>(functions, 'submitEnrollmentRequest');
  const res = await withVerifiedEmailRetry(() => fn(input));
  return res.data;
}

export async function cancelEnrollmentRequestApi(requestId: string) {
  const fn = httpsCallable<{ requestId: string }, { ok: boolean }>(functions, 'cancelEnrollmentRequest');
  const res = await fn({ requestId });
  return res.data;
}

export async function approveEnrollmentRequestApi(input: {
  requestId: string;
  teacherReply?: string;
  markPaidNow?: boolean;
}) {
  const fn = httpsCallable<typeof input, {
    ok: boolean;
    alreadyApproved?: boolean;
    studentId?: string;
    joinCode?: string | null;
    guardianCode?: string | null;
  }>(functions, 'approveEnrollmentRequest');
  const res = await fn(input);
  return res.data;
}

export async function rejectEnrollmentRequestApi(input: { requestId: string; reason?: string }) {
  const fn = httpsCallable<typeof input, { ok: boolean }>(functions, 'rejectEnrollmentRequest');
  const res = await fn(input);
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

export async function fetchTeacherPayouts(teacherId: string): Promise<PayoutRequest[]> {
  const q = query(collection(db, 'payout_requests'), where('teacherId', '==', teacherId), limit(30));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayoutRequest, 'id'>) }));
}

export async function requestTeacherPayoutApi(input: {
  amount: number;
  method: PayoutMethod;
  destination: string;
  currency?: string;
  note?: string;
}) {
  const fn = httpsCallable<
    typeof input,
    { ok: boolean; payoutId: string; amount: number; status: string; remainingAvailable: number }
  >(functions, 'requestTeacherPayout');
  const res = await fn(input);
  return res.data;
}
