'use strict';

const crypto = require('node:crypto');
const { createPaymentIntent } = require('./payments/provider');

const DEFAULT_MARKETPLACE_SETTINGS = {
  platformFeePerStudent: 15,
  currency: 'EGP',
  feeMode: 'ADD_TO_PRICE', // 'ADD_TO_PRICE' | 'DEDUCT_FROM_TEACHER'
  defaultPaymentMode: 'MANUAL', // 'MANUAL' | 'GATEWAY'
  manualPaymentInstructions: '',
  instapay: '',
  vodafoneCash: '',
  gatewayEnabled: false,
  gatewayProvider: 'NONE', // 'NONE' | 'PAYMOB' | 'FAWRY' | 'KASHIER'
};

const MAX_PENDING_PER_STUDENT = 5;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function generateCode(prefix) {
  const bytes = crypto.randomBytes(5);
  let out = '';
  for (let i = 0; i < 5; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${out}`;
}

function currentMonthKey(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function normalizeArabicName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ');
}

function sanitizeStr(val, maxLen) {
  return String(val ?? '').trim().slice(0, maxLen);
}

/**
 * Encrypts plaintext using the exact Nexora-Edu AES-256-GCM wire format:
 *   enc:v1:<Base64(12-byte IV)>:<Base64(Ciphertext + 128-bit GCM Auth Tag)>
 *
 * Security (SEC-02): NEVER silently fall back to plaintext when key material is missing or invalid.
 */
function encryptWorkspaceField(keyMaterialB64, plaintext) {
  const clean = String(plaintext ?? '');
  if (!clean) return '';
  if (!keyMaterialB64 || typeof keyMaterialB64 !== 'string') {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المعلم غير متوفر');
  }
  const key = Buffer.from(keyMaterialB64, 'base64');
  if (key.length !== 32) {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المعلم غير صالح');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, tag]);
  return `enc:v1:${iv.toString('base64')}:${combined.toString('base64')}`;
}

/**
 * Deterministic platform fee calculation (mirrors `/platform_settings/marketplace`).
 */
function calculateFee(rawTeacherPrice, rawSettings = {}) {
  const s = { ...DEFAULT_MARKETPLACE_SETTINGS, ...(rawSettings || {}) };
  const teacherPrice = Math.max(0, Number(rawTeacherPrice) || 0);
  const platformFee = Math.max(0, Number(s.platformFeePerStudent) || 0);
  const feeMode = s.feeMode === 'DEDUCT_FROM_TEACHER' ? 'DEDUCT_FROM_TEACHER' : 'ADD_TO_PRICE';
  const totalAmount = feeMode === 'ADD_TO_PRICE' ? teacherPrice + platformFee : teacherPrice;
  const teacherNetAmount = feeMode === 'DEDUCT_FROM_TEACHER' ? Math.max(0, teacherPrice - platformFee) : teacherPrice;
  return {
    teacherPrice,
    platformFee,
    totalAmount,
    teacherNetAmount,
    feeMode,
    currency: s.currency || 'EGP',
  };
}

function deterministicRequestKey(studentUid, offeringId) {
  const raw = `${studentUid}_${offeringId}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  return raw.slice(0, 120);
}

async function isOwnerOrAdminPerm(db, uid, perm) {
  if (!uid) return false;
  const ownerSnap = await db.collection('platform_owners').doc(uid).get();
  if (ownerSnap.exists) return true;
  const userSnap = await db.collection('users').doc(uid).get();
  if (userSnap.exists && userSnap.data()?.accountMode === 'PLATFORM_OWNER') return true;
  if (!perm) return false;
  const teamSnap = await db.collection('admin_team').doc(uid).get();
  if (!teamSnap.exists) return false;
  const d = teamSnap.data() || {};
  return d.active === true && d.permissions?.[perm] === true;
}

async function canActForTeacher(db, actorUid, teacherId) {
  if (!actorUid || !teacherId) return false;
  if (actorUid === teacherId) return true;
  if (await isOwnerOrAdminPerm(db, actorUid, 'canManageTeachers')) return true;
  const staffSnap = await db.collection('staff_access').doc(actorUid).get();
  if (!staffSnap.exists) return false;
  const s = staffSnap.data() || {};
  return s.active === true && s.teacherId === teacherId && s.canManageStudents === true;
}

async function loadMarketplaceSettings(db) {
  const snap = await db.collection('platform_settings').doc('marketplace').get();
  return snap.exists ? { ...DEFAULT_MARKETPLACE_SETTINGS, ...snap.data() } : { ...DEFAULT_MARKETPLACE_SETTINGS };
}

/**
 * Student submits an enrollment request against a published teacher offering.
 * Price, platform fee, duplicate protection, and pending quota are enforced server-side.
 */
async function submitEnrollmentRequest(db, { FieldValue }, uid, payload = {}, env = process.env) {
  if (!uid) throw makeError('unauthenticated', 'سجّل الدخول أولاً');
  const offeringId = sanitizeStr(payload.offeringId, 128);
  if (!offeringId) throw makeError('invalid-argument', 'اختر المجموعة أو الباقة المطلوبة');

  const userSnap = await db.collection('users').doc(uid).get();
  const userData = userSnap.exists ? userSnap.data() : {};
  const studentName = sanitizeStr(payload.studentName || userData.displayName, 120);
  const studentPhone = sanitizeStr(payload.studentPhone || userData.phone, 30);
  const guardianPhone = sanitizeStr(payload.guardianPhone || userData.guardianPhone, 30);
  const gradeLevel = sanitizeStr(payload.gradeLevel || userData.gradeLevel, 80);
  const studentNote = sanitizeStr(payload.studentNote, 500);
  const paymentMethodRaw = String(payload.paymentMethod || 'CASH_AT_CENTER').toUpperCase();
  const allowedMethods = new Set(['NONE', 'CASH_AT_CENTER', 'WALLET_TRANSFER', 'INSTAPAY', 'ONLINE_GATEWAY']);
  const paymentMethod = allowedMethods.has(paymentMethodRaw) ? paymentMethodRaw : 'CASH_AT_CENTER';

  if (studentName.length < 2) throw makeError('invalid-argument', 'اكتب اسمك الكامل');
  if (studentPhone.length < 8) throw makeError('invalid-argument', 'اكتب رقم هاتف صحيح');

  const reqId = deterministicRequestKey(uid, offeringId);
  const existingRef = db.collection('enrollment_requests').doc(reqId);
  const offeringRef = db.collection('public_offerings').doc(offeringId);
  const pendingQuery = db.collection('enrollment_requests').where('studentUid', '==', uid);

  const settings = await loadMarketplaceSettings(db);
  const paymentRef = sanitizeStr(payload.paymentRef, 120);

  // SEC-03: Run duplicate check, pending quota check, seat check, and write atomically in a single transaction.
  return db.runTransaction(async (tx) => {
    const [offeringSnap, existingSnap, pendingSnap] = await Promise.all([
      tx.get(offeringRef),
      tx.get(existingRef),
      tx.get(pendingQuery),
    ]);

    if (!offeringSnap.exists) throw makeError('not-found', 'العرض غير متاح حالياً');
    const offering = offeringSnap.data();

    if (!offering.teacherPublished || !offering.isOpenForEnrollment) {
      throw makeError('failed-precondition', 'هذا العرض غير مفتوح للاشتراك حالياً');
    }
    const seatsTotal = Number(offering.seatsTotal || 0);
    const seatsTaken = Number(offering.seatsTaken || 0);
    if (seatsTotal > 0 && seatsTaken >= seatsTotal) {
      throw makeError('resource-exhausted', 'اكتمل عدد المقاعد في هذه المجموعة');
    }

    if (existingSnap.exists && ['PENDING', 'AWAITING_PAYMENT', 'APPROVED'].includes(existingSnap.data()?.status)) {
      throw makeError('already-exists', 'لديك طلب سابق قائم بالفعل على هذه المجموعة');
    }

    const pendingCount = pendingSnap.docs.filter((d) =>
      ['PENDING', 'AWAITING_PAYMENT'].includes(d.data()?.status)
    ).length;
    if (pendingCount >= MAX_PENDING_PER_STUDENT) {
      throw makeError('resource-exhausted', `لا يمكنك إرسال أكثر من ${MAX_PENDING_PER_STUDENT} طلبات معلقة في نفس الوقت`);
    }

    const fee = calculateFee(offering.price, settings);
    const chosenProvider =
      settings.gatewayEnabled && paymentMethod === 'ONLINE_GATEWAY' ? settings.gatewayProvider : 'MANUAL';
    const intent = await createPaymentIntent({
      providerName: chosenProvider,
      requestId: reqId,
      totalAmount: fee.totalAmount,
      currency: fee.currency,
      env,
    });

    const docData = {
      requestId: reqId,
      studentUid: uid,
      studentEmail: sanitizeStr(payload.studentEmail || userData.email, 160),
      studentName,
      studentPhone,
      guardianPhone,
      gradeLevel: gradeLevel || offering.gradeLevel || '',
      teacherId: offering.teacherId,
      teacherName: offering.teacherName || '',
      offeringId,
      offeringTitle: offering.title || '',
      subject: offering.subject || '',
      linkedGroupName: offering.linkedGroupName || offering.title || 'عام',
      deliveryMode: offering.deliveryMode || 'OFFLINE',
      billingCycle: offering.billingCycle || 'MONTHLY',
      teacherPrice: fee.teacherPrice,
      platformFee: fee.platformFee,
      totalAmount: fee.totalAmount,
      teacherNetAmount: fee.teacherNetAmount,
      feeMode: fee.feeMode,
      currency: fee.currency,
      paymentMethod,
      paymentRef,
      paymentProvider: intent.paymentProvider,
      paymentStatus: intent.paymentStatus,
      externalPaymentRef: intent.externalRef,
      commissionStatus: fee.platformFee > 0 ? 'UNPAID' : 'WAIVED',
      status: intent.paymentStatus === 'AWAITING_GATEWAY' ? 'AWAITING_PAYMENT' : 'PENDING',
      studentNote,
      teacherReply: '',
      handledByUid: null,
      createdStudentId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    tx.set(existingRef, docData);
    return {
      requestId: reqId,
      status: docData.status,
      totalAmount: fee.totalAmount,
      platformFee: fee.platformFee,
      teacherPrice: fee.teacherPrice,
      currency: fee.currency,
      paymentStatus: intent.paymentStatus,
      checkoutUrl: intent.checkoutUrl,
    };
  });
}

/**
 * Student cancels their own pending enrollment request.
 */
async function cancelEnrollmentRequest(db, { FieldValue }, uid, requestId) {
  if (!uid) throw makeError('unauthenticated', 'سجّل الدخول أولاً');
  const id = sanitizeStr(requestId, 128);
  if (!id) throw makeError('invalid-argument', 'معرّف الطلب غير صحيح');

  const ref = db.collection('enrollment_requests').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw makeError('not-found', 'الطلب غير موجود');
  const d = snap.data();
  if (d.studentUid !== uid) throw makeError('permission-denied', 'لا تملك صلاحية إلغاء هذا الطلب');
  if (!['PENDING', 'AWAITING_PAYMENT'].includes(d.status)) {
    throw makeError('failed-precondition', 'لا يمكن إلغاء طلب تم البت فيه بالفعل');
  }

  await ref.update({
    status: 'CANCELLED',
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, requestId: id, status: 'CANCELLED' };
}

/**
 * Teacher / authorized assistant / platform owner approves an enrollment request.
 * Runs inside a Firestore transaction to atomically:
 * - Reserve a seat (`seatsTaken + 1`)
 * - Create `/students/{studentId}` with AES-256-GCM encrypted phone/guardianPhone
 * - Provision `/student_codes/{joinCode}` & `/guardian_codes/{guardianCode}`
 * - Create initial `/subscriptions/{studentId}_{monthKey}` (PENDING/UNPAID unless paid via gateway)
 * - Increment `workspace_summaries/{teacherId}`
 * - Update request status to `APPROVED`
 */
async function approveEnrollmentRequest(db, { FieldValue }, actorUid, requestId, options = {}) {
  const id = sanitizeStr(requestId, 128);
  if (!id) throw makeError('invalid-argument', 'معرّف الطلب غير صحيح');

  const reqRef = db.collection('enrollment_requests').doc(id);
  const reqPeek = await reqRef.get();
  if (!reqPeek.exists) throw makeError('not-found', 'الطلب غير موجود');
  const peekData = reqPeek.data();

  if (!(await canActForTeacher(db, actorUid, peekData.teacherId))) {
    throw makeError('permission-denied', 'لا تملك صلاحية قبول هذا الطلب');
  }

  // SEC-02: Load teacher AES-256-GCM key material inside approval; fail closed if invalid,
  // or refuse cleanly if missing so no phone/note is ever stored as plaintext.
  const keyRef = db.collection('workspace_keys').doc(peekData.teacherId);
  const keySnap = await keyRef.get();
  if (!keySnap.exists) {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المعلم غير مهيأ — افتح لوحة المعلم أولاً ثم أعد المحاولة');
  }
  const keyMaterial = keySnap.data()?.keyMaterial;
  if (!keyMaterial || Buffer.from(keyMaterial, 'base64').length !== 32) {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المعلم غير صالح');
  }

  const monthKey = options.monthKey || currentMonthKey();
  const reply = sanitizeStr(options.teacherReply, 500);
  const markPaidNow = options.markPaidNow === true || peekData.paymentStatus === 'PAID';

  const result = await db.runTransaction(async (tx) => {
    const rSnap = await tx.get(reqRef);
    if (!rSnap.exists) throw makeError('not-found', 'الطلب غير موجود');
    const r = rSnap.data();

    if (r.status === 'APPROVED') {
      return { ok: true, alreadyApproved: true, studentId: r.createdStudentId, joinCode: r.createdJoinCode || null };
    }
    if (!['PENDING', 'AWAITING_PAYMENT'].includes(r.status)) {
      throw makeError('failed-precondition', 'لا يمكن قبول طلب غير معلق');
    }

    const offRef = db.collection('public_offerings').doc(r.offeringId);
    const offSnap = await tx.get(offRef);
    if (offSnap.exists) {
      const off = offSnap.data();
      const total = Number(off.seatsTotal || 0);
      const taken = Number(off.seatsTaken || 0);
      if (total > 0 && taken >= total) {
        throw makeError('resource-exhausted', 'اكتمل عدد المقاعد في هذه المجموعة');
      }
      tx.update(offRef, {
        seatsTaken: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    const studentRef = db.collection('students').doc();
    const studentId = studentRef.id;
    const joinCode = generateCode('STU');
    const guardianCode = generateCode('PAR');
    const encPhone = encryptWorkspaceField(keyMaterial, r.studentPhone);
    const encGuardianPhone = encryptWorkspaceField(keyMaterial, r.guardianPhone);
    const encNotes = encryptWorkspaceField(
      keyMaterial,
      `انضم عبر دليل المنصة (${r.deliveryMode === 'ONLINE' ? 'أونلاين' : 'أوفلاين'})${r.studentNote ? ` — ${r.studentNote}` : ''}`
    );

    const groupName = sanitizeStr(r.linkedGroupName || r.offeringTitle || 'عام', 120);
    const monthlyFee = Number(r.teacherPrice || 0);

    tx.set(studentRef, {
      teacherId: r.teacherId,
      teacherName: r.teacherName || '',
      fullName: r.studentName,
      normalizedFullName: normalizeArabicName(r.studentName),
      gradeLevel: r.gradeLevel || '',
      groupName,
      phone: encPhone,
      guardianPhone: encGuardianPhone,
      notes: encNotes,
      monthlyFee,
      currency: r.currency || 'EGP',
      joinCode,
      guardianCode,
      status: 'ACTIVE',
      encrypted: true,
      studentUid: r.studentUid,
      guardianUid: null,
      deliveryMode: r.deliveryMode || 'OFFLINE',
      enrollmentRequestId: id,
      offeringId: r.offeringId,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(db.collection('student_codes').doc(joinCode), {
      code: joinCode,
      studentId,
      teacherId: r.teacherId,
      teacherName: r.teacherName || '',
      studentName: r.studentName,
      claimedByUid: r.studentUid,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(db.collection('guardian_codes').doc(guardianCode), {
      code: guardianCode,
      studentId,
      teacherId: r.teacherId,
      teacherName: r.teacherName || '',
      studentName: r.studentName,
      claimedByUid: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    const subRef = db.collection('subscriptions').doc(`${studentId}_${monthKey}`);
    tx.set(subRef, {
      teacherId: r.teacherId,
      studentId,
      studentName: r.studentName,
      groupName,
      studentUid: r.studentUid,
      monthKey,
      amountDue: monthlyFee,
      amountPaid: markPaidNow ? monthlyFee : 0,
      currency: r.currency || 'EGP',
      status: markPaidNow ? 'PAID' : 'UNPAID',
      paymentMethod: r.paymentMethod === 'INSTAPAY' || r.paymentMethod === 'WALLET_TRANSFER' ? 'TRANSFER' : 'CASH',
      notes: `طلب اشتراك #${id}`,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    tx.set(
      db.collection('workspace_summaries').doc(r.teacherId),
      {
        teacherId: r.teacherId,
        totalStudents: FieldValue.increment(1),
        activeStudents: FieldValue.increment(1),
        totalExpectedMonthlyFee: FieldValue.increment(monthlyFee),
        monthlyCollectedRevenue: markPaidNow ? FieldValue.increment(monthlyFee) : FieldValue.increment(0),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

    tx.update(reqRef, {
      status: 'APPROVED',
      paymentStatus: markPaidNow ? 'PAID' : r.paymentStatus,
      teacherReply: reply,
      handledByUid: actorUid,
      createdStudentId: studentId,
      createdJoinCode: joinCode,
      createdGuardianCode: guardianCode,
      approvedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { ok: true, alreadyApproved: false, studentId, joinCode, guardianCode };
  });

  return result;
}

/**
 * Teacher / authorized assistant / platform owner rejects an enrollment request.
 */
async function rejectEnrollmentRequest(db, { FieldValue }, actorUid, requestId, reason = '') {
  const id = sanitizeStr(requestId, 128);
  if (!id) throw makeError('invalid-argument', 'معرّف الطلب غير صحيح');

  const ref = db.collection('enrollment_requests').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw makeError('not-found', 'الطلب غير موجود');
  const d = snap.data();

  if (!(await canActForTeacher(db, actorUid, d.teacherId))) {
    throw makeError('permission-denied', 'لا تملك صلاحية رفض هذا الطلب');
  }
  if (!['PENDING', 'AWAITING_PAYMENT'].includes(d.status)) {
    throw makeError('failed-precondition', 'تم البت في هذا الطلب بالفعل');
  }

  await ref.update({
    status: 'REJECTED',
    teacherReply: sanitizeStr(reason, 500),
    handledByUid: actorUid,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, requestId: id, status: 'REJECTED' };
}

/**
 * Platform owner / billing admin updates manual commission collection status.
 */
async function updateCommissionStatus(db, { FieldValue }, actorUid, requestId, nextStatus) {
  const allowed = new Set(['UNPAID', 'COLLECTED', 'WAIVED']);
  const status = String(nextStatus || '').toUpperCase();
  if (!allowed.has(status)) throw makeError('invalid-argument', 'حالة عمولة غير صالحة');
  if (!(await isOwnerOrAdminPerm(db, actorUid, 'canManageBilling'))) {
    throw makeError('permission-denied', 'صلاحية مالك المنصة أو المحاسبة مطلوبة');
  }
  const ref = db.collection('enrollment_requests').doc(sanitizeStr(requestId, 128));
  const snap = await ref.get();
  if (!snap.exists) throw makeError('not-found', 'الطلب غير موجود');
  await ref.update({
    commissionStatus: status,
    commissionUpdatedByUid: actorUid,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { ok: true, commissionStatus: status };
}

/**
 * Mirrors a teacher's listingStatus (`PUBLISHED` or not) to all their public_offerings.
 */
async function syncTeacherOfferingsVisibility(db, { FieldValue }, teacherId, listingStatus) {
  if (!teacherId) return 0;
  const published = listingStatus === 'PUBLISHED';
  const snap = await db.collection('public_offerings').where('teacherId', '==', teacherId).get();
  if (snap.empty) return 0;
  const batch = db.batch();
  let updated = 0;
  for (const docSnap of snap.docs) {
    if (docSnap.data()?.teacherPublished !== published) {
      batch.update(docSnap.ref, {
        teacherPublished: published,
        updatedAt: FieldValue.serverTimestamp(),
      });
      updated += 1;
    }
  }
  if (updated > 0) await batch.commit();
  return updated;
}

module.exports = {
  DEFAULT_MARKETPLACE_SETTINGS,
  MAX_PENDING_PER_STUDENT,
  calculateFee,
  encryptWorkspaceField,
  generateCode,
  deterministicRequestKey,
  submitEnrollmentRequest,
  cancelEnrollmentRequest,
  approveEnrollmentRequest,
  rejectEnrollmentRequest,
  updateCommissionStatus,
  syncTeacherOfferingsVisibility,
};
