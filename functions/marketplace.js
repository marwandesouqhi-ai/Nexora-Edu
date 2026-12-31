'use strict';

const crypto = require('node:crypto');
const PLAN = require('./plan');
const ENR = require('./enrollment');
const { createPaymentIntent } = require('./payments/provider');

const DEFAULT_MARKETPLACE_SETTINGS = {
  platformFeePerStudent: 0, // the directory commission is cancelled; only the stored setting can bring one back
  feeType: 'FIXED', // 'FIXED' (EGP per student) | 'PERCENT' (of the teacher price)
  platformFeePercent: 10,
  currency: 'EGP',
  defaultPaymentMode: 'MANUAL', // 'MANUAL' | 'GATEWAY'
  manualPaymentInstructions: '',
  instapay: '',
  vodafoneCash: '',
  gatewayEnabled: false,
  gatewayProvider: 'NONE', // 'NONE' | 'PAYMOB' | 'FAWRY' | 'KASHIER'
  offlineCommissionLimit: 300, // 0 disables the offline debt cap
};

const MAX_PENDING_PER_STUDENT = 5;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function generateCode(prefix) {
  // same length as the codes made in web-teacher/src/lib/utils.ts
  const bytes = crypto.randomBytes(10);
  let out = '';
  for (let i = 0; i < 10; i += 1) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${out}`;
}

/** The directory uses short grade names; student records use the full ones teachers write. */
const GRADE_FULL_NAMES = {
  'أولى إعدادي': 'الصف الأول الإعدادي',
  'تانية إعدادي': 'الصف الثاني الإعدادي',
  'تالتة إعدادي': 'الصف الثالث الإعدادي',
  'أولى ثانوي': 'الصف الأول الثانوي',
  'تانية ثانوي': 'الصف الثاني الثانوي',
  'تالتة ثانوي': 'الصف الثالث الثانوي',
};
const fullGradeName = (grade) => GRADE_FULL_NAMES[String(grade || '').trim()] || grade || '';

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
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المدرس غير متوفر');
  }
  const key = Buffer.from(keyMaterialB64, 'base64');
  if (key.length !== 32) {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المدرس غير صالح');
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
 * The student always pays the teacher's exact price: any fee comes out of the teacher's side, whatever an old setting says.
 */
function calculateFee(rawTeacherPrice, rawSettings = {}) {
  const s = { ...DEFAULT_MARKETPLACE_SETTINGS, ...(rawSettings || {}) };
  const teacherPrice = Math.max(0, Number(rawTeacherPrice) || 0);
  const pct = Math.min(100, Math.max(0, Number(s.platformFeePercent) || 0));
  const platformFee = s.feeType === 'PERCENT'
    ? Math.round(teacherPrice * pct) / 100
    : Math.max(0, Number(s.platformFeePerStudent) || 0);
  return {
    teacherPrice,
    platformFee,
    totalAmount: teacherPrice,
    teacherNetAmount: Math.max(0, teacherPrice - platformFee),
    feeMode: 'DEDUCT_FROM_TEACHER',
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
  return s.active === true && s.teacherId === teacherId && ENR.managesRequests(s);
}

async function loadMarketplaceSettings(db) {
  const snap = await db.collection('platform_settings').doc('marketplace').get();
  const raw = snap.exists ? { ...DEFAULT_MARKETPLACE_SETTINGS, ...snap.data() } : { ...DEFAULT_MARKETPLACE_SETTINGS };
  return {
    ...raw,
    offlineCommissionLimit: Math.max(0, Number(raw.offlineCommissionLimit ?? DEFAULT_MARKETPLACE_SETTINGS.offlineCommissionLimit) || 0),
  };
}

const ONLINE_METHODS = new Set(['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY']);

function isUnpaidOfflineCommission(r) {
  if (!r || r.status !== 'APPROVED') return false;
  const isOnline = ONLINE_METHODS.has(String(r.paymentMethod || '').toUpperCase());
  return !isOnline && r.commissionStatus === 'UNPAID' && Number(r.platformFee || 0) > 0;
}

/**
 * Recomputes a teacher's unpaid cash commission and toggles `public_teachers/{teacherId}.commissionSuspended`
 * based on `settings.offlineCommissionLimit` (0 disables suspension).
 */
async function syncCommissionSuspension(db, { FieldValue }, teacherId, settings) {
  if (!teacherId) return { offlineCommissionDue: 0, suspended: false };
  const limit = Math.max(0, Number(settings?.offlineCommissionLimit ?? DEFAULT_MARKETPLACE_SETTINGS.offlineCommissionLimit) || 0);
  const snap = await db.collection('enrollment_requests').where('teacherId', '==', teacherId).get();
  let offlineCommissionDue = 0;
  for (const d of snap.docs) {
    const r = d.data();
    if (isUnpaidOfflineCommission(r)) offlineCommissionDue += Number(r.platformFee || 0);
  }
  const suspended = limit > 0 && offlineCommissionDue >= limit;
  const tRef = db.collection('public_teachers').doc(teacherId);
  const tSnap = await tRef.get();
  if (tSnap.exists && Boolean(tSnap.data()?.commissionSuspended) !== suspended) {
    await tRef.update({
      commissionSuspended: suspended,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return { offlineCommissionDue, suspended };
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
  const offered = (await offeringRef.get()).data();
  if (offered && (await PLAN.lockFor(db, String(offered.teacherId)))) {
    throw makeError('failed-precondition', 'المدرس لا يستقبل طلبات اشتراك جديدة حالياً');
  }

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
    // Commission limit reached: the directory hides the teacher, and a saved link must not get around that.
    const teacherSnap = await tx.get(db.collection('public_teachers').doc(String(offering.teacherId)));
    if (teacherSnap.exists && teacherSnap.data()?.commissionSuspended === true) {
      throw makeError('failed-precondition', 'المدرس لا يستقبل طلبات اشتراك جديدة حالياً');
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

    const rawOfferingMode = String(offering.deliveryMode || 'OFFLINE').toUpperCase();
    const selectedModeRaw = String(payload.selectedMode || '').toUpperCase();
    let effectiveDeliveryMode = rawOfferingMode;
    let unitPrice = offering.price;
    if (rawOfferingMode === 'HYBRID') {
      effectiveDeliveryMode = selectedModeRaw === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
      if (effectiveDeliveryMode === 'ONLINE' && typeof offering.onlinePrice === 'number' && offering.onlinePrice > 0) {
        unitPrice = offering.onlinePrice;
      } else if (effectiveDeliveryMode === 'OFFLINE' && typeof offering.offlinePrice === 'number' && offering.offlinePrice > 0) {
        unitPrice = offering.offlinePrice;
      }
    }

    // One more group for a student this teacher already has: it joins the current subscription, so nothing is paid and no commission is due.
    const mine = await tx.get(db.collection('students').where('teacherId', '==', offering.teacherId).where('studentUid', '==', uid));
    const forExistingStudent = mine.docs.some((d) => d.data().isDeleted !== true);
    const fee = calculateFee(unitPrice, settings);
    if (forExistingStudent) Object.assign(fee, { platformFee: 0, totalAmount: 0, teacherNetAmount: 0 });
    const chosenProvider =
      !forExistingStudent && settings.gatewayEnabled && paymentMethod === 'ONLINE_GATEWAY' ? settings.gatewayProvider : 'MANUAL';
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
      deliveryMode: effectiveDeliveryMode,
      billingCycle: offering.billingCycle || 'MONTHLY',
      teacherPrice: fee.teacherPrice,
      platformFee: fee.platformFee,
      totalAmount: fee.totalAmount,
      teacherNetAmount: fee.teacherNetAmount,
      feeMode: fee.feeMode,
      currency: fee.currency,
      forExistingStudent,
      paymentMethod: forExistingStudent ? 'NONE' : paymentMethod,
      paymentRef: forExistingStudent ? '' : paymentRef,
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
      forExistingStudent,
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
  await PLAN.assertOpen(db, peekData.teacherId, makeError);

  // SEC-02: Load teacher AES-256-GCM key material inside approval; fail closed if invalid,
  // or refuse cleanly if missing so no phone/note is ever stored as plaintext.
  const keyRef = db.collection('workspace_keys').doc(peekData.teacherId);
  const keySnap = await keyRef.get();
  if (!keySnap.exists) {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المدرس غير مهيأ — افتح بوابة المدرس أولاً ثم أعد المحاولة');
  }
  const keyMaterial = keySnap.data()?.keyMaterial;
  if (!keyMaterial || Buffer.from(keyMaterial, 'base64').length !== 32) {
    throw makeError('failed-precondition', 'مفتاح تشفير مساحة المدرس غير صالح');
  }

  // Offline Debt Cap: block new approvals once unpaid cash commission reaches the platform limit.
  const settings = await loadMarketplaceSettings(db);
  const debtLimit = settings.offlineCommissionLimit;
  const existingEnrollSnap = await db.collection('enrollment_requests').where('teacherId', '==', peekData.teacherId).get();
  let currentOfflineDue = 0;
  for (const d of existingEnrollSnap.docs) {
    const row = d.data();
    if (isUnpaidOfflineCommission(row)) currentOfflineDue += Number(row.platformFee || 0);
  }
  if (debtLimit > 0 && currentOfflineDue >= debtLimit) {
    const tRef = db.collection('public_teachers').doc(peekData.teacherId);
    const tSnap = await tRef.get();
    if (tSnap.exists) {
      await tRef.update({ commissionSuspended: true, updatedAt: FieldValue.serverTimestamp() }).catch(() => undefined);
    }
    throw makeError(
      'failed-precondition',
      `تجاوزت مديونية عمولات الدفع النقدي (${currentOfflineDue} ${settings.currency}) الحد المسموح (${debtLimit} ${settings.currency}). يرجى سداد المستحق عبر إنستاباي أو فودافون كاش لإعادة قبول الطلبات والظهور في الدليل.`
    );
  }

  const monthKey = ENR.isMonthKey(options.monthKey) ? options.monthKey : ENR.currentMonthKey();
  // the teacher's own choice of an existing record for this student; names and phones are never matched automatically
  const linkStudentId = ENR.isId(options.linkStudentId) ? options.linkStudentId : null;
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

    // The same workflow as a manual invitation: one record per teacher and account, reused when it already exists.
    const mine = await tx.get(db.collection('students').where('teacherId', '==', r.teacherId).where('studentUid', '==', r.studentUid));
    let record = mine.docs.find((d) => d.data().isDeleted !== true) || null;
    if (linkStudentId && record?.id !== linkStudentId) {
      if (record) throw makeError('failed-precondition', 'حساب الطالب مربوط بالفعل بسجل آخر عندك');
      record = await tx.get(db.collection('students').doc(linkStudentId));
      const d = record.exists ? record.data() : null;
      if (!d || d.isDeleted === true || d.teacherId !== r.teacherId) throw makeError('not-found', 'سجل الطالب المختار غير موجود');
      if (d.studentUid) throw makeError('failed-precondition', 'السجل المختار مربوط بحساب طالب آخر');
    }
    const existing = record ? record.data() : null;
    const studentRef = existing ? record.ref : db.collection('students').doc();
    const studentId = studentRef.id;
    const name = ENR.cleanGroupName(r.linkedGroupName || r.offeringTitle) || 'عام';
    const group = { id: ENR.groupIdFor(r.teacherId, name), name };
    const groups = existing ? ENR.groupsOf(existing) : [];
    const isMember = groups.some((g) => g.id === group.id);
    const comesBack = existing?.status === 'INACTIVE'; // stopped earlier: the same record, card and history go on

    const offRef = db.collection('public_offerings').doc(r.offeringId);
    const [offSnap, groupSnap, memberSnap, base, counter] = await ENR.getMany(tx, [
      offRef, ENR.groupRef(db, group.id), ENR.memberRef(db, studentId, group.id),
      ENR.chargeRef(db, studentId, monthKey), ENR.counterRef(db, r.teacherId),
    ]);
    const ws = comesBack || !existing ? await tx.get(ENR.workspaceQuery(db, r.teacherId)) : null;
    // ---- every read is above this line ----

    // A new record, or one coming back, adds a student to the plan.
    const plan = ws && !ws.empty ? ws.docs[0].data() : null;
    if (PLAN.studentsFull(plan, Number(plan?.studentsCount) || 0)) {
      throw makeError('resource-exhausted', PLAN.studentLimitMessage(plan.planMaxStudents));
    }
    if (!isMember) await ENR.assertGroupRoom(tx, db, r.teacherId, groupSnap);

    if (offSnap.exists && !isMember) {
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

    const price = ENR.round2(r.teacherPrice);
    const joinCode = existing?.joinCode || generateCode('STU');
    const guardianCode = existing?.guardianCode || generateCode('PAR');
    let student;

    if (existing) {
      // the fee agreed with this teacher already covers every group: only the membership is new
      const fields = isMember ? {} : ENR.groupFields([...groups, group]);
      student = { ...existing, ...fields, studentUid: r.studentUid };
      tx.update(studentRef, {
        studentUid: r.studentUid,
        ...fields,
        ...(comesBack ? { status: 'ACTIVE', statusChangedAt: FieldValue.serverTimestamp() } : {}),
        enrollmentRequestId: id,
        offeringId: r.offeringId,
        updatedAt: FieldValue.serverTimestamp(),
      });
      if (comesBack) ENR.writeActiveCount(tx, db, { teacherId: r.teacherId, studentId, fee: existing.monthlyFee, ws, delta: 1 });
    } else {
      student = {
        teacherId: r.teacherId,
        teacherName: r.teacherName || '',
        subject: r.subject || '',
        fullName: r.studentName,
        normalizedFullName: normalizeArabicName(r.studentName),
        gradeLevel: fullGradeName(r.gradeLevel),
        ...ENR.groupFields([group]),
        phone: encryptWorkspaceField(keyMaterial, r.studentPhone),
        guardianPhone: encryptWorkspaceField(keyMaterial, r.guardianPhone),
        notes: encryptWorkspaceField(
          keyMaterial,
          `انضم عبر دليل المنصة (${r.deliveryMode === 'ONLINE' ? 'أونلاين' : 'أوفلاين'})${r.studentNote ? ` — ${r.studentNote}` : ''}`
        ),
        monthlyFee: price,
        currency: !r.currency || r.currency === 'EGP' ? 'ج.م' : r.currency, // as in records the teacher adds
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
      };
      tx.set(studentRef, student);
      const codeDoc = {
        studentId,
        teacherId: r.teacherId,
        teacherName: r.teacherName || '',
        studentName: r.studentName,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      tx.set(db.collection('student_codes').doc(joinCode), { ...codeDoc, code: joinCode, claimedByUid: r.studentUid });
      tx.set(db.collection('guardian_codes').doc(guardianCode), { ...codeDoc, code: guardianCode, claimedByUid: null });
      ENR.writeActiveCount(tx, db, { teacherId: r.teacherId, studentId, fee: price, ws, delta: 1 });
    }

    ENR.writeGroup(tx, groupSnap.ref, groupSnap, r.teacherId, group.name);
    ENR.writeJoin(tx, memberSnap.ref, memberSnap, {
      teacherId: r.teacherId, studentId, studentName: student.fullName, group, source: 'MARKETPLACE',
    });

    // The one charge of this month for this student and teacher.
    let due = null;
    if (base.exists) {
      due = { ref: base.ref, charge: base.data() };
    } else if (Number(student.monthlyFee) > 0) {
      due = { ref: base.ref, charge: ENR.chargeDoc(studentId, student, monthKey) };
      tx.set(due.ref, due.charge);
    }
    // "Paid now" means the price of this request was received: it closes the charge only when it covers it in full.
    let receiptNumber = null;
    let paymentNotRecorded = false;
    if (markPaidNow) {
      if (due && due.charge.status !== 'PAID' && ENR.round2(due.charge.amount) === price) {
        receiptNumber = ENR.writePayment(tx, db, {
          ref: due.ref, chargeId: due.ref.id, charge: due.charge, student, counter,
          method: ['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(r.paymentMethod) ? 'TRANSFER' : 'CASH',
          paidDate: ENR.cairoDateKey(), uid: actorUid, role: actorUid === r.teacherId ? 'TEACHER' : 'STAFF', notes: `طلب اشتراك #${id}`,
        }).receiptNumber;
      } else {
        paymentNotRecorded = true;
      }
    }

    // The commission is for bringing the teacher a new student. The record decides at approval, not at sending:
    // the teacher may link the request to a record, or the old record may be gone. Money already received is left as it is.
    let commission = Number(r.platformFee || 0);
    let terms = {};
    if (existing && r.paymentStatus !== 'PAID') {
      commission = 0;
      terms = { forExistingStudent: true, platformFee: 0, totalAmount: 0, teacherNetAmount: 0, commissionStatus: 'WAIVED' };
    } else if (!existing && r.forExistingStudent) {
      const fee = calculateFee(price, settings);
      commission = fee.platformFee;
      terms = {
        forExistingStudent: false, platformFee: fee.platformFee, totalAmount: fee.totalAmount, teacherNetAmount: fee.teacherNetAmount,
        commissionStatus: fee.platformFee > 0 ? 'UNPAID' : 'WAIVED',
      };
    }

    tx.update(reqRef, {
      ...terms,
      status: 'APPROVED',
      // A teacher's manual "mark paid" must never flip an online-method request to PAID:
      // that status feeds onlineCollectedByPlatform (withdrawable balance) and is only
      // set by a verified gateway callback.
      paymentStatus: markPaidNow && !paymentNotRecorded && !['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(String(r.paymentMethod || '').toUpperCase())
        ? 'PAID'
        : r.paymentStatus,
      teacherReply: reply,
      handledByUid: actorUid,
      createdStudentId: studentId,
      createdJoinCode: joinCode,
      createdGuardianCode: guardianCode,
      approvedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return { ok: true, alreadyApproved: false, studentId, joinCode, guardianCode, reusedRecord: Boolean(existing), alreadyInGroup: isMember, receiptNumber, paymentNotRecorded, commission };
  });

  if (debtLimit > 0 && !ONLINE_METHODS.has(String(peekData.paymentMethod || '').toUpperCase())) {
    const nextDue = currentOfflineDue + Number(result.commission || 0);
    if (nextDue >= debtLimit) {
      const tRef = db.collection('public_teachers').doc(peekData.teacherId);
      const tSnap = await tRef.get();
      if (tSnap.exists) {
        await tRef.update({ commissionSuspended: true, updatedAt: FieldValue.serverTimestamp() }).catch(() => undefined);
      }
    }
  }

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
  await PLAN.assertOpen(db, d.teacherId, makeError);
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
  await syncCommissionSuspension(db, { FieldValue }, snap.data()?.teacherId, await loadMarketplaceSettings(db)).catch(() => undefined);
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

/**
 * Computes a teacher's live Marketplace settlement summary from APPROVED enrollment_requests
 * and payout_requests. Pure helper so both server functions and unit tests share exact math.
 */
function summarizeTeacherSettlement(enrollments = [], payouts = []) {
  let approvedCount = 0;
  let grossTeacherSales = 0;
  let platformFeesTotal = 0;
  let onlineCollectedByPlatform = 0;
  let offlineCommissionDue = 0;

  for (const r of enrollments) {
    if (r.status !== 'APPROVED') continue;
    approvedCount += 1;
    const teacherPrice = r.forExistingStudent ? 0 : Number(r.teacherPrice || 0); // another group sells nothing
    const platformFee = Number(r.platformFee || 0);
    const teacherNet = Number(r.teacherNetAmount ?? (r.feeMode === 'DEDUCT_FROM_TEACHER' ? Math.max(0, teacherPrice - platformFee) : teacherPrice));
    grossTeacherSales += teacherPrice;
    platformFeesTotal += platformFee;

    const isOnlineMethod = ['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(String(r.paymentMethod || '').toUpperCase());
    if (isOnlineMethod && r.paymentStatus === 'PAID') {
      onlineCollectedByPlatform += teacherNet;
    } else if (!isOnlineMethod && r.commissionStatus === 'UNPAID') {
      offlineCommissionDue += platformFee;
    }
  }

  let paidOut = 0;
  let pendingPayouts = 0;
  let offsetCommissionTotal = 0;
  for (const p of payouts) {
    const amt = Number(p.amount || 0);
    if (p.status === 'PAID') {
      paidOut += amt;
      offsetCommissionTotal += Number(p.offsetCommissionAmount || 0);
    } else if (p.status === 'PENDING') {
      pendingPayouts += amt;
      offsetCommissionTotal += Number(p.offsetCommissionAmount || 0);
    }
  }

  // Auto-Offset: unpaid offline cash commissions are deducted before releasing online earnings.
  const rawAvailableForPayout = Math.max(0, onlineCollectedByPlatform - paidOut - pendingPayouts - offsetCommissionTotal);
  const autoOffsetAmount = Math.min(rawAvailableForPayout, offlineCommissionDue);
  const availableForPayout = Math.max(0, rawAvailableForPayout - offlineCommissionDue);
  return {
    approvedCount,
    grossTeacherSales,
    platformFeesTotal,
    onlineCollectedByPlatform,
    paidOut,
    pendingPayouts,
    offsetCommissionTotal,
    rawAvailableForPayout,
    autoOffsetAmount,
    availableForPayout,
    offlineCommissionDue,
  };
}

/**
 * Teacher requests a payout of their available online Marketplace earnings.
 * Runs inside a transaction so concurrent requests cannot double-spend balance.
 */
async function requestTeacherPayout(db, { FieldValue }, actorUid, payload = {}) {
  if (!actorUid) throw makeError('unauthenticated', 'سجّل الدخول أولاً');
  const amount = Math.round((Number(payload.amount) || 0) * 100) / 100;
  if (amount <= 0) throw makeError('invalid-argument', 'أدخل مبلغاً صحيحاً أكبر من صفر');

  const methodRaw = String(payload.method || 'INSTAPAY').toUpperCase();
  const allowedMethods = new Set(['INSTAPAY', 'WALLET', 'BANK_TRANSFER']);
  const method = allowedMethods.has(methodRaw) ? methodRaw : 'INSTAPAY';
  const destination = sanitizeStr(payload.destination, 160);
  if (destination.length < 4) throw makeError('invalid-argument', 'أدخل رقم المحفظة أو حساب InstaPay أو الحساب البنكي');
  const note = sanitizeStr(payload.note, 400);

  const userSnap = await db.collection('users').doc(actorUid).get();
  if (!userSnap.exists || userSnap.data()?.accountMode !== 'TEACHER') {
    throw makeError('permission-denied', 'طلب سحب الأرباح متاح لحسابات المدرسين فقط');
  }
  const teacherName = sanitizeStr(userSnap.data()?.displayName, 120);

  const enrollQuery = db.collection('enrollment_requests').where('teacherId', '==', actorUid);
  const payoutQuery = db.collection('payout_requests').where('teacherId', '==', actorUid);
  const newRef = db.collection('payout_requests').doc();

  return db.runTransaction(async (tx) => {
    // every read comes before the first write
    const tRef = db.collection('public_teachers').doc(actorUid);
    const [eSnap, pSnap, tSnap] = await Promise.all([tx.get(enrollQuery), tx.get(payoutQuery), tx.get(tRef)]);
    const summary = summarizeTeacherSettlement(
      eSnap.docs.map((d) => d.data()),
      pSnap.docs.map((d) => d.data())
    );
    if (amount > summary.availableForPayout) {
      const offsetHint =
        summary.offlineCommissionDue > 0
          ? ` (بعد خصم مقاصة عمولات الكاش ${summary.offlineCommissionDue})`
          : '';
      throw makeError(
        'failed-precondition',
        `المبلغ المطلوب (${amount}) أكبر من الرصيد المتاح للسحب (${summary.availableForPayout})${offsetHint}`
      );
    }

    // Auto-Offset: settle all unpaid offline cash commissions atomically using online earnings.
    let offsetCommissionAmount = 0;
    if (summary.offlineCommissionDue > 0 && summary.rawAvailableForPayout >= summary.offlineCommissionDue) {
      offsetCommissionAmount = summary.offlineCommissionDue;
      for (const docSnap of eSnap.docs) {
        if (isUnpaidOfflineCommission(docSnap.data())) {
          tx.update(docSnap.ref, {
            commissionStatus: 'COLLECTED',
            commissionOffsetPayoutId: newRef.id,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }
      if (tSnap.exists && tSnap.data()?.commissionSuspended === true) {
        tx.update(tRef, {
          commissionSuspended: false,
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    }

    const docData = {
      payoutId: newRef.id,
      teacherId: actorUid,
      teacherName,
      amount,
      offsetCommissionAmount,
      currency: sanitizeStr(payload.currency || 'EGP', 10),
      method,
      destination,
      note,
      status: 'PENDING',
      transferRef: '',
      adminNote: '',
      processedByUid: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    tx.set(newRef, docData);
    return {
      ok: true,
      payoutId: newRef.id,
      amount,
      offsetCommissionAmount,
      status: 'PENDING',
      remainingAvailable: Math.max(0, summary.availableForPayout - amount),
    };
  });
}

/**
 * Platform owner / billing admin marks a PENDING teacher payout as PAID or REJECTED.
 */
async function processTeacherPayout(db, { FieldValue }, actorUid, payload = {}) {
  if (!(await isOwnerOrAdminPerm(db, actorUid, 'canManageBilling'))) {
    throw makeError('permission-denied', 'صلاحية مالك المنصة أو المحاسبة مطلوبة');
  }
  const payoutId = sanitizeStr(payload.payoutId, 128);
  const nextStatus = String(payload.status || '').toUpperCase();
  if (!payoutId || !['PAID', 'REJECTED'].includes(nextStatus)) {
    throw makeError('invalid-argument', 'بيانات معالجة طلب السحب غير صحيحة');
  }

  const ref = db.collection('payout_requests').doc(payoutId);
  let reopenedFor = null;
  const result = await db.runTransaction(async (tx) => {
    reopenedFor = null;
    const snap = await tx.get(ref);
    if (!snap.exists) throw makeError('not-found', 'طلب السحب غير موجود');
    const cur = snap.data();
    if (cur.status !== 'PENDING') {
      throw makeError('failed-precondition', 'تمت معالجة هذا الطلب بالفعل');
    }
    // Nothing was paid, so the cash commission this request had settled is due again.
    if (nextStatus === 'REJECTED' && Number(cur.offsetCommissionAmount) > 0) {
      const offset = await tx.get(db.collection('enrollment_requests').where('commissionOffsetPayoutId', '==', payoutId));
      for (const d of offset.docs) {
        if (d.data()?.commissionStatus !== 'COLLECTED') continue;
        tx.update(d.ref, { commissionStatus: 'UNPAID', commissionOffsetPayoutId: null, updatedAt: FieldValue.serverTimestamp() });
      }
      reopenedFor = cur.teacherId;
    }
    tx.update(ref, {
      status: nextStatus,
      transferRef: sanitizeStr(payload.transferRef, 120),
      adminNote: sanitizeStr(payload.adminNote, 400),
      processedByUid: actorUid,
      processedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    return { ok: true, payoutId, status: nextStatus };
  });
  if (reopenedFor) {
    await syncCommissionSuspension(db, { FieldValue }, reopenedFor, await loadMarketplaceSettings(db)).catch(() => undefined);
  }
  return result;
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
  summarizeTeacherSettlement,
  requestTeacherPayout,
  processTeacherPayout,
};
