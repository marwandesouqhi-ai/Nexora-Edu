'use strict';

/**
 * Dedicated EasyKash Checkout & Webhook Engine (Zero-Trust, PCI-DSS compliant).
 *
 * Security guarantees:
 * - Never accepts or stores card numbers, CVV, or expiry dates.
 * - Reads authoritative group price & teacher approval strictly from Firestore.
 * - Encrypts student/wallet phone with AES-256-GCM; exposes only `maskedPhone`.
 * - Enforces per-student pending payment rate limiting.
 * - Verifies webhook HMAC-SHA256 using `crypto.timingSafeEqual`.
 * - Uses atomic Firestore `runTransaction` for idempotent payment confirmation,
 *   immutable `receipts/{receiptNumber}` creation, and `enrollments/{studentId}_{groupId}` activation.
 */

const crypto = require('node:crypto');
const { assertOpen } = require('../plan');
const {
  encryptAES256GCM,
  verifyHmacSignature,
  maskEgyptianPhone,
  redactForLog,
} = require('./cryptoUtils');
const { makeTxDocId, readPlatformFeeRule, writePaidSubscription } = require('./hostedCheckout');

const ALLOWED_METHODS = new Set(['card', 'fawry', 'wallet']);
const EGYPT_PHONE_RE = /^01[0125]\d{8}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ID_RE = /^[A-Za-z0-9_-]{2,128}$/;
const ALLOWED_EASYKASH_HOST_RE = /(^|\.)easykash\.net$/i;
const MAX_PENDING_PER_WINDOW = 5;
const PENDING_WINDOW_MS = 15 * 60 * 1000;

class EasyKashError extends Error {
  constructor(code, message, httpStatus = 400) {
    super(message);
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function sanitizeText(v, maxLen = 100) {
  return String(v ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function normalizeEgyptPhone(raw) {
  const digits = String(raw ?? '')
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length === 12) return `0${digits.slice(2)}`;
  if (digits.startsWith('0020') && digits.length === 14) return `0${digits.slice(4)}`;
  return digits;
}

function isSafeEasyKashUrl(raw) {
  try {
    const u = new URL(String(raw ?? '').trim());
    return u.protocol === 'https:' && ALLOWED_EASYKASH_HOST_RE.test(u.hostname);
  } catch {
    return false;
  }
}

function generatePaymentId() {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `PAY-${ts}-${rnd}`;
}

function generateReceiptNumber(now = new Date()) {
  const year = now.getUTCFullYear();
  const rnd = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `NX-${year}-${rnd}`;
}

function millisOf(v) {
  if (!v) return 0;
  if (typeof v.toMillis === 'function') return v.toMillis();
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function assertAllowedInputKeys(data) {
  const allowed = new Set([
    'teacherId',
    'groupId',
    'paymentMethod',
    'studentName',
    'studentEmail',
    'studentPhone',
    'walletPhone',
    'deliveryMode',
  ]);
  for (const key of Object.keys(data || {})) {
    if (!allowed.has(key)) {
      throw new EasyKashError('invalid-argument', 'بيانات الطلب غير صالحة.');
    }
  }
}

/**
 * Resolves teacher approval and authoritative group price from Firestore.
 * Supports both `public_teachers` (`listingStatus: 'PUBLISHED'`) and legacy `approvalStatus/isPubliclyVisible`.
 */
async function resolveTeacherAndGroup(db, teacherId, groupId, deliveryMode) {
  const tSnap = await db.collection('public_teachers').doc(teacherId).get();
  if (!tSnap.exists) {
    throw new EasyKashError('not-found', 'المدرس غير موجود.');
  }
  const teacher = tSnap.data() || {};
  const isApproved =
    teacher.listingStatus === 'PUBLISHED' ||
    (teacher.approvalStatus === 'approved' && teacher.isPubliclyVisible === true);
  if (!isApproved) {
    throw new EasyKashError('failed-precondition', 'هذا المدرس غير متاح لاستقبال مدفوعات حالياً.');
  }
  if (teacher.commissionSuspended === true) {
    throw new EasyKashError('failed-precondition', 'التسجيل الجديد متوقف مؤقتاً لهذا المدرس.');
  }

  let group = null;
  const oSnap = await db.collection('public_offerings').doc(groupId).get();
  if (oSnap.exists) {
    const o = oSnap.data() || {};
    if (o.teacherId && o.teacherId !== teacherId) {
      throw new EasyKashError('invalid-argument', 'المجموعة غير مرتبطة بهذا المدرس.');
    }
    if (o.active === false || o.isActive === false) {
      throw new EasyKashError('failed-precondition', 'هذه المجموعة غير متاحة حالياً.');
    }
    let price = Number(o.price ?? o.monthlyFee ?? 0);
    if (o.deliveryMode === 'HYBRID' || deliveryMode === 'ONLINE' || deliveryMode === 'OFFLINE') {
      if (deliveryMode === 'ONLINE' && Number(o.onlinePrice) > 0) price = Number(o.onlinePrice);
      else if (deliveryMode === 'OFFLINE' && Number(o.offlinePrice) > 0) price = Number(o.offlinePrice);
    }
    group = {
      name: sanitizeText(o.title || o.name || o.groupName || 'مجموعة دراسية', 100),
      price: round2(price),
    };
  } else {
    const gSnap = await db.collection('groups').doc(groupId).get();
    if (gSnap.exists) {
      const g = gSnap.data() || {};
      if (g.teacherId && g.teacherId !== teacherId) {
        throw new EasyKashError('invalid-argument', 'المجموعة غير مرتبطة بهذا المدرس.');
      }
      if (g.isActive === false || g.active === false) {
        throw new EasyKashError('failed-precondition', 'هذه المجموعة غير متاحة حالياً.');
      }
      group = {
        name: sanitizeText(g.name || g.title || 'مجموعة دراسية', 100),
        price: round2(Number(g.price ?? g.monthlyFee ?? 0)),
      };
    }
  }

  if (!group || !Number.isFinite(group.price) || group.price <= 0) {
    throw new EasyKashError('not-found', 'تعذر العثور على المجموعة أو سعرها غير محدد.');
  }

  return {
    teacherName: sanitizeText(teacher.displayName || teacher.teacherName || 'المدرس', 100),
    groupName: group.name,
    amount: group.price,
  };
}

/**
 * Creates a server-verified pending payment record and calls EasyKash API.
 * Only safe, non-sensitive values are returned to the client.
 */
async function createEasyKashPayment(
  db,
  uid,
  data = {},
  {
    apiKey = process.env.EASYKASH_API_KEY,
    encryptionKey = process.env.DATA_ENCRYPTION_KEY,
    fetchImpl = globalThis.fetch,
    now = new Date(),
  } = {}
) {
  if (!uid) throw new EasyKashError('unauthenticated', 'سجّل الدخول أولاً.');
  if (!apiKey || !encryptionKey) {
    throw new EasyKashError('failed-precondition', 'بوابة الدفع الإلكتروني غير مفعّلة حالياً.');
  }

  assertAllowedInputKeys(data);

  const teacherId = String(data.teacherId ?? '').trim();
  const groupId = String(data.groupId ?? '').trim();
  const paymentMethod = String(data.paymentMethod ?? '').trim().toLowerCase();
  const studentName = sanitizeText(data.studentName, 100);
  const studentEmail = String(data.studentEmail ?? '').trim().toLowerCase();
  const studentPhone = normalizeEgyptPhone(data.studentPhone);
  const walletPhone = paymentMethod === 'wallet' ? normalizeEgyptPhone(data.walletPhone || studentPhone) : '';
  const deliveryMode = data.deliveryMode === 'ONLINE' || data.deliveryMode === 'OFFLINE' ? data.deliveryMode : null;

  if (!ID_RE.test(teacherId) || !ID_RE.test(groupId)) {
    throw new EasyKashError('invalid-argument', 'بيانات المدرس أو المجموعة غير صالحة.');
  }
  if (!ALLOWED_METHODS.has(paymentMethod)) {
    throw new EasyKashError('invalid-argument', 'اختر طريقة دفع صالحة (بطاقة بنكية، فوري، أو محفظة).');
  }
  if (studentName.length < 2) {
    throw new EasyKashError('invalid-argument', 'أدخل اسم الطالب بشكل صحيح.');
  }
  if (!EMAIL_RE.test(studentEmail) || studentEmail.length > 160) {
    throw new EasyKashError('invalid-argument', 'أدخل بريد إلكتروني صحيح.');
  }
  if (!EGYPT_PHONE_RE.test(studentPhone)) {
    throw new EasyKashError('invalid-argument', 'أدخل رقم هاتف مصري صحيح (مثال: 01012345678).');
  }
  if (paymentMethod === 'wallet' && !EGYPT_PHONE_RE.test(walletPhone)) {
    throw new EasyKashError('invalid-argument', 'أدخل رقم المحفظة الإلكترونية الصحيح.');
  }

  // Per-student rate limit on pending payments
  const recentSnap = await db
    .collection('payments')
    .where('studentId', '==', uid)
    .limit(30)
    .get();
  const nowMs = now.getTime();
  const recentPending = recentSnap.docs.filter((d) => {
    const x = d.data() || {};
    return x.status === 'pending' && nowMs - millisOf(x.createdAt) < PENDING_WINDOW_MS;
  }).length;
  if (recentPending >= MAX_PENDING_PER_WINDOW) {
    throw new EasyKashError(
      'resource-exhausted',
      'لديك عدد كبير من طلبات الدفع المعلقة حالياً. انتظر قليلاً أو أكمل الطلب السابق.'
    );
  }

  await assertOpen(db, teacherId, (code, msg) => new EasyKashError(code, msg));
  const resolved = await resolveTeacherAndGroup(db, teacherId, groupId, deliveryMode);
  const fees = 0; // the student pays the teacher's exact price
  const totalAmount = resolved.amount;
  const paymentId = generatePaymentId();
  const expiresAt = new Date(nowMs + 24 * 60 * 60 * 1000);
  const phoneForMask = paymentMethod === 'wallet' ? walletPhone : studentPhone;
  const maskedPhone = maskEgyptianPhone(phoneForMask);
  const encryptedPhone = encryptAES256GCM(studentPhone, encryptionKey);
  const encryptedWalletPhone = paymentMethod === 'wallet' ? encryptAES256GCM(walletPhone, encryptionKey) : null;
  const redirectBackUrl = `https://nexoraedu.app/payment-status?ref=${encodeURIComponent(paymentId)}`;

  // Persist pending payment BEFORE calling external gateway
  await db.collection('payments').doc(paymentId).set({
    paymentId,
    studentId: uid,
    studentName,
    studentEmail,
    teacherId,
    teacherName: resolved.teacherName,
    groupId,
    groupName: resolved.groupName,
    deliveryMode, // a retry must ask for the same price
    encryptedPhone,
    encryptedWalletPhone,
    maskedPhone,
    amount: resolved.amount,
    fees,
    totalAmount,
    currency: 'EGP',
    paymentMethod,
    gateway: 'easykash',
    status: 'pending',
    redirectBackUrl,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  });

  // Map payment method to EasyKash Direct Pay API payload
  const easyKashOption =
    paymentMethod === 'fawry' ? 'Fawry' : paymentMethod === 'wallet' ? 'Wallet' : 'Card';

  let gwRes;
  let gwJson = {};
  try {
    gwRes = await fetchImpl('https://back.easykash.net/api/directpayv1/pay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        authorization: apiKey.trim(),
      },
      body: JSON.stringify({
        amount: totalAmount,
        currency: 'EGP',
        paymentOptions: [easyKashOption],
        cashExpiry: 24,
        name: studentName,
        email: studentEmail,
        mobile: paymentMethod === 'wallet' ? walletPhone : studentPhone,
        redirectUrl: redirectBackUrl,
        customerReference: paymentId,
      }),
    });
    gwJson = await gwRes.json().catch(() => ({}));
  } catch (err) {
    console.error('EasyKash API network error:', redactForLog(err?.message));
    await db.collection('payments').doc(paymentId).set({ status: 'failed', updatedAt: new Date() }, { merge: true });
    throw new EasyKashError('unavailable', 'تعذر الاتصال ببوابة الدفع حالياً. حاول مرة أخرى.');
  }

  if (!gwRes.ok) {
    console.error('EasyKash API non-OK:', gwRes.status, redactForLog(gwJson?.message || ''));
    await db.collection('payments').doc(paymentId).set({ status: 'failed', updatedAt: new Date() }, { merge: true });
    throw new EasyKashError('internal', 'تعذر إنشاء طلب الدفع لدى البوابة. حاول مرة أخرى.');
  }

  const rawRedirect = gwJson.redirectUrl || gwJson.redirect_url || gwJson.url || null;
  const redirectUrl = rawRedirect && isSafeEasyKashUrl(rawRedirect) ? String(rawRedirect) : null;
  const referenceCode =
    gwJson.voucher || gwJson.referenceCode || gwJson.fawryCode || gwJson.easykashRef || null;

  await db.collection('payments').doc(paymentId).set(
    {
      referenceCode: referenceCode ? String(referenceCode).slice(0, 64) : null,
      gatewayRedirectUrl: redirectUrl,
      updatedAt: new Date(),
    },
    { merge: true }
  );

  return {
    paymentId,
    redirectUrl,
    referenceCode: referenceCode ? String(referenceCode).slice(0, 64) : null,
    maskedPhone,
    amount: resolved.amount,
    fees,
    totalAmount,
    currency: 'EGP',
    expiresAt: expiresAt.toISOString(),
  };
}

/**
 * Processes an EasyKash webhook POST inside an atomic Firestore transaction.
 * Enforces constant-time HMAC-SHA256 verification, amount matching, idempotency,
 * immutable receipt archival (`receipts/{receiptNumber}`), and enrollment activation.
 */
async function processEasyKashWebhook(
  db,
  { FieldValue },
  {
    rawBody,
    headers = {},
    body = {},
    secret = process.env.EASYKASH_SECRET_KEY,
    now = new Date(),
  } = {}
) {
  if (!secret || typeof secret !== 'string' || !secret.trim()) {
    return { httpStatus: 503, ok: false, error: 'GATEWAY_NOT_CONFIGURED' };
  }

  // NOTE: Verify header/field name against your live EasyKash merchant webhook docs when activating:
  const signature =
    headers['x-easykash-signature'] ||
    headers['signaturehash'] ||
    headers['x-signature'] ||
    body.signatureHash ||
    '';

  if (!verifyHmacSignature(rawBody, String(signature), secret)) {
    return { httpStatus: 401, ok: false, error: 'INVALID_SIGNATURE' };
  }

  const paymentId = String(body.customerReference || body.paymentId || body.referenceId || '').trim();
  if (!ID_RE.test(paymentId)) {
    return { httpStatus: 400, ok: false, error: 'INVALID_REFERENCE' };
  }

  const rawStatus = String(body.status || '').trim().toUpperCase();
  const isPaid = rawStatus === 'PAID' || rawStatus === 'SUCCESS' || rawStatus === 'SUCCEEDED';
  const isExpired = rawStatus === 'EXPIRED' || rawStatus === 'TIMEOUT';
  const paidAmount = Number(body.Amount ?? body.amount ?? body.paidAmount);

  const paymentRef = db.collection('payments').doc(paymentId);
  const platformFeeOf = isPaid ? await readPlatformFeeRule(db) : null;

  // the amount is only comparable in the currency it was asked in
  const currency = String(body.currency ?? body.Currency ?? 'EGP').trim().toUpperCase();
  if (isPaid && currency !== 'EGP') return { httpStatus: 400, ok: false, error: 'CURRENCY_MISMATCH' };

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(paymentRef);
    if (!snap.exists) {
      return { httpStatus: 404, ok: false, error: 'PAYMENT_NOT_FOUND' };
    }
    const payment = snap.data() || {};

    // Idempotency: already confirmed paid -> ack immediately with 200 OK
    if (payment.status === 'paid') {
      return { httpStatus: 200, ok: true, idempotent: true, receiptNumber: payment.receiptNumber || null };
    }

    if (isPaid) {
      if (!Number.isFinite(paidAmount) || paidAmount <= 0) {
        return { httpStatus: 400, ok: false, error: 'MISSING_PAID_AMOUNT' };
      }
      if (Math.round(paidAmount * 100) !== Math.round(Number(payment.totalAmount) * 100)) {
        // money arrived but not the right amount: keep a trace for the admin
        tx.update(paymentRef, { failureReason: 'AMOUNT_MISMATCH', receivedAmount: round2(paidAmount), updatedAt: now });
        return { httpStatus: 400, ok: false, error: 'AMOUNT_MISMATCH' };
      }

      const receiptNumber = payment.receiptNumber || generateReceiptNumber(now);
      const receiptRef = db.collection('receipts').doc(receiptNumber);
      const enrollmentId = `${payment.studentId}_${payment.groupId}`;
      const enrollmentRef = db.collection('enrollments').doc(enrollmentId);
      const [enrSnap, offSnap] = await Promise.all([
        tx.get(enrollmentRef),
        tx.get(db.collection('public_offerings').doc(String(payment.groupId))),
      ]);

      // Update payment record
      tx.update(paymentRef, {
        status: 'paid',
        paidAt: now,
        receiptNumber,
        updatedAt: now,
      });

      // Immutable frozen snapshot receipt
      tx.set(receiptRef, {
        receiptNumber,
        paymentId,
        studentId: payment.studentId,
        studentName: payment.studentName,
        maskedPhone: payment.maskedPhone,
        teacherId: payment.teacherId,
        teacherName: payment.teacherName,
        groupId: payment.groupId,
        groupName: payment.groupName,
        amount: payment.amount,
        fees: payment.fees,
        totalAmount: payment.totalAmount,
        currency: payment.currency || 'EGP',
        paymentMethod: payment.paymentMethod,
        gateway: 'easykash',
        paidAt: now,
        status: 'paid',
        createdAt: now,
      });

      // The subscription, the ledger row and the teacher's balance, the same as every other gateway
      writePaidSubscription(tx, db, { FieldValue }, {
        toTs: (d) => d,
        gatewayName: 'EasyKash',
        referenceId: paymentId,
        txRef: db.collection('transactions').doc(makeTxDocId('EasyKash', paymentId)),
        enrRef: enrollmentRef,
        enr: enrSnap.exists ? enrSnap.data() || {} : null,
        offSnap,
        details: {
          studentId: payment.studentId,
          studentName: payment.studentName,
          teacherId: payment.teacherId,
          teacherName: payment.teacherName,
          groupId: payment.groupId,
          groupName: payment.groupName,
        },
        amount: round2(payment.amount),
        gatewayFee: round2(payment.fees),
        platformFee: platformFeeOf(round2(payment.amount)),
        paidAt: now,
        extra: { receiptNumber },
      });

      return { httpStatus: 200, ok: true, status: 'paid', receiptNumber, enrollmentId };
    }

    const nextStatus = isExpired ? 'expired' : 'failed';
    tx.update(paymentRef, { status: nextStatus, updatedAt: now });
    return { httpStatus: 200, ok: true, status: nextStatus };
  });
}

module.exports = {
  EasyKashError,
  createEasyKashPayment,
  processEasyKashWebhook,
  generateReceiptNumber,
  isSafeEasyKashUrl,
};
