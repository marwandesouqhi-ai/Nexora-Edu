'use strict';

const crypto = require('node:crypto');
const { computeHmacHex, safeHexEqual } = require('./provider');
const { assertOpen } = require('../plan');

/**
 * Hosted Checkout (EasyKash / Kashier) + Monthly Subscriptions Engine for NexoraEdu.
 *
 * Security guarantees:
 * - Server-side fee calculation only (client amounts are NEVER trusted).
 * - Constant-time HMAC webhook verification (`crypto.timingSafeEqual`).
 * - Fails closed when merchant credentials are missing.
 * - Atomic Firestore `runTransaction` for paid status, dates, seat decrement,
 *   immutable `transactions` ledger entry, and teacher `walletBalance` credit.
 * - Idempotent by deterministic `transactionId` derived from `gatewayName + referenceId`.
 */

const SUPPORTED_HOSTED_GATEWAYS = new Set(['EasyKash', 'Kashier']);

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normalizeHostedGateway(name) {
  const s = String(name || '').trim().toLowerCase();
  if (s === 'easykash') return 'EasyKash';
  if (s === 'kashier') return 'Kashier';
  return null;
}

/**
 * Compute exact monthly subscription timestamps in UTC:
 * Example: payment on 2026-12-20 ->
 *   startDate:       2026-12-20T00:00:00.000Z
 *   endDate:         2027-01-19T23:59:59.000Z
 *   nextRenewalDate: 2027-01-20T00:00:00.000Z
 *
 * Month-end safe: Jan 31 -> next renewal Feb 28 (or Feb 29 on leap year) 00:00:00Z,
 * endDate is 1 second before nextRenewalDate (Feb 27/28 23:59:59Z).
 */
function computeMonthlySubscriptionDates(paidAtInput = new Date()) {
  const d = paidAtInput instanceof Date ? paidAtInput : new Date(paidAtInput);
  if (Number.isNaN(d.getTime())) {
    throw new Error('Invalid paidAt date');
  }
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth(); // 0..11
  const day = d.getUTCDate(); // 1..31

  const startDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0));

  const nextMonthYear = month === 11 ? year + 1 : year;
  const nextMonth = month === 11 ? 0 : month + 1;
  const daysInNextMonth = new Date(Date.UTC(nextMonthYear, nextMonth + 1, 0)).getUTCDate();
  const renewalDay = Math.min(day, daysInNextMonth);

  const nextRenewalDate = new Date(Date.UTC(nextMonthYear, nextMonth, renewalDay, 0, 0, 0, 0));
  const endDate = new Date(nextRenewalDate.getTime() - 1000);

  return { startDate, endDate, nextRenewalDate };
}

function getHostedGatewayConfig(gatewayName, env = process.env) {
  const gateway = normalizeHostedGateway(gatewayName);
  if (gateway === 'EasyKash') {
    return {
      gateway,
      configured: Boolean(env.EASYKASH_API_KEY && env.EASYKASH_HMAC_SECRET),
      secret: env.EASYKASH_HMAC_SECRET || '',
    };
  }
  if (gateway === 'Kashier') {
    return {
      gateway,
      configured: Boolean(env.KASHIER_MERCHANT_ID && env.KASHIER_API_KEY),
      secret: env.KASHIER_API_KEY || '',
    };
  }
  return { gateway: null, configured: false, secret: '' };
}

function makeTxDocId(gatewayName, referenceId) {
  return `${String(gatewayName || 'GW')}_${String(referenceId || '')}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
}

function makeReferenceId(enrollmentId) {
  const short = String(enrollmentId || 'ENR').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `NEX-${short}-${Date.now()}-${rand}`;
}

async function readPaymentSettings(db) {
  try {
    const snap = await db.collection('platform_settings').doc('payments').get();
    return { defaultGateway: normalizeHostedGateway(snap.data()?.defaultGateway) || 'Kashier' };
  } catch {
    return { defaultGateway: 'Kashier' };
  }
}

/**
 * The platform's directory fee as a function of the price. No settings means no fee; a failed read throws, so the
 * gateway sends its callback again instead of the teacher being charged a guessed fee.
 */
async function readPlatformFeeRule(db) {
  const snap = await db.collection('platform_settings').doc('marketplace').get();
  const d = snap.exists ? snap.data() || {} : {};
  const flat = Number(d.feeAmount ?? d.platformFeePerStudent ?? 0);
  const pct = Number(d.feePercent || 0);
  return (price) => {
    if (d.feeType === 'PERCENT' && pct > 0) return round2(Math.min(price, (price * Math.min(pct, 50)) / 100));
    return flat > 0 ? round2(Math.min(price, flat)) : 0;
  };
}

/** The price and seats of the enrollment's own group, from the teacher's data only. The amount on the enrollment is the student's and is never used. */
async function readGroupPrice(db, { groupId, teacherId }) {
  const id = String(groupId || '').trim();
  if (id) {
    for (const col of ['public_offerings', 'groups']) {
      const snap = await db.collection(col).doc(id).get();
      if (!snap.exists) continue;
      const g = snap.data() || {};
      if (g.teacherId !== teacherId) throw makeHostedError('failed-precondition', 'المجموعة غير مرتبطة بهذا المدرس');
      return { price: round2(g.price ?? g.monthlyFee), availableSeats: g.availableSeats };
    }
  }
  throw makeHostedError('failed-precondition', 'المجموعة لم تعد موجودة، فلا يمكن تحديد قيمة الاشتراك. تواصل مع المدرس.');
}

const msOf = (v) => (v?.toMillis ? v.toMillis() : v ? new Date(v).getTime() : 0);

/**
 * Everything one successful payment writes, for every gateway: the enrollment with its dates, the seat, the ledger row
 * and the teacher's balance. Call it after all the transaction's reads.
 */
function writePaidSubscription(tx, db, { FieldValue }, { toTs, gatewayName, referenceId, txRef, enrRef, enr, offSnap, details, amount, gatewayFee, platformFee, paidAt, externalTransactionId = null, extra = {} }) {
  // paying before the current month ends adds a month to it
  const running = ['paid', 'active'].includes(enr?.status) ? msOf(enr.nextRenewalDate) : 0;
  const { startDate, endDate, nextRenewalDate } = computeMonthlySubscriptionDates(new Date(Math.max(paidAt.getTime(), running)));
  const totalPaid = round2(amount + gatewayFee);
  const teacherNetAmount = round2(Math.max(0, amount - platformFee));

  tx.set(
    enrRef,
    {
      ...details,
      ...extra,
      status: 'paid',
      durationType: 'monthly',
      gatewayName,
      subscriptionAmount: amount,
      gatewayFee,
      totalPaid,
      referenceId,
      paidAt: toTs(paidAt),
      startDate: toTs(startDate),
      endDate: toTs(endDate),
      nextRenewalDate: toTs(nextRenewalDate),
      ...(enr ? {} : { createdAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  // A renewal keeps the seat the student already has.
  if (offSnap?.exists && !enr?.paidAt) {
    const off = offSnap.data() || {};
    tx.update(offSnap.ref, {
      ...(typeof off.availableSeats === 'number' ? { availableSeats: Math.max(0, off.availableSeats - 1) } : {}),
      ...(typeof off.seatsTaken === 'number' ? { seatsTaken: off.seatsTaken + 1 } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  tx.set(txRef, {
    transactionId: txRef.id,
    enrollmentId: enrRef.id,
    studentId: details.studentId || null,
    studentName: details.studentName || '',
    teacherId: details.teacherId || null,
    teacherName: details.teacherName || '',
    groupId: details.groupId || '',
    subscriptionAmount: amount,
    gatewayFee,
    totalPaid,
    platformFee,
    teacherNetAmount,
    gatewayName,
    referenceId,
    externalTransactionId,
    status: 'paid',
    payoutStatus: 'unpaid',
    paidAt: toTs(paidAt),
  });

  if (details.teacherId && amount > 0) {
    tx.set(
      db.collection('teacher_wallets').doc(String(details.teacherId)),
      {
        teacherId: String(details.teacherId),
        grossRevenue: FieldValue.increment(amount),
        totalPlatformFee: FieldValue.increment(platformFee),
        walletBalance: FieldValue.increment(teacherNetAmount),
        paidStudentsCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }
  return { startDate, endDate, nextRenewalDate };
}

function makeHostedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/**
 * Create a Hosted Checkout session for an approved enrollment.
 * Never trusts client-provided amounts; the student pays the group's exact price, read server-side.
 */
async function createPaymentSession(
  db,
  { FieldValue },
  uid,
  { enrollmentId, gatewayName, returnUrl } = {},
  { env = process.env, checkoutAdapter = null } = {}
) {
  if (!uid) throw makeHostedError('unauthenticated', 'سجّل الدخول أولاً');
  const enrId = String(enrollmentId || '').trim();
  if (!enrId || enrId.length > 128) {
    throw makeHostedError('invalid-argument', 'معرّف الاشتراك غير صالح');
  }

  const enrRef = db.collection('enrollments').doc(enrId);
  const enrSnap = await enrRef.get();
  if (!enrSnap.exists) {
    throw makeHostedError('not-found', 'طلب الاشتراك غير موجود');
  }

  const enr = enrSnap.data() || {};
  if (enr.studentId !== uid) {
    throw makeHostedError('permission-denied', 'غير مصرح لك بدفع هذا الاشتراك');
  }
  if (enr.status !== 'approved_awaiting_payment' && enr.status !== 'expired') {
    throw makeHostedError(
      'failed-precondition',
      enr.status === 'paid'
        ? 'تم سداد هذا الاشتراك بالفعل'
        : 'لا يمكن الدفع قبل موافقة المدرس على الطلب'
    );
  }

  await assertOpen(db, enr.teacherId, makeHostedError);

  const settings = await readPaymentSettings(db);
  const selectedGateway = normalizeHostedGateway(gatewayName) || settings.defaultGateway;
  if (!SUPPORTED_HOSTED_GATEWAYS.has(selectedGateway)) {
    throw makeHostedError('invalid-argument', 'بوابة الدفع غير مدعومة');
  }

  const group = await readGroupPrice(db, enr);
  const subscriptionAmount = group.price;
  if (typeof group.availableSeats === 'number' && group.availableSeats <= 0 && enr.status === 'approved_awaiting_payment') {
    throw makeHostedError('failed-precondition', 'لا توجد مقاعد متاحة حالياً في هذه المجموعة');
  }
  if (!Number.isFinite(subscriptionAmount) || subscriptionAmount <= 0) {
    throw makeHostedError('failed-precondition', 'قيمة الاشتراك غير محددة بشكل صحيح');
  }

  const gatewayFee = 0; // nothing is added to the teacher's price
  const totalPaid = subscriptionAmount;
  const referenceId = makeReferenceId(enrId);

  const cfg = getHostedGatewayConfig(selectedGateway, env);
  let checkoutUrl;

  if (typeof checkoutAdapter === 'function') {
    const res = await checkoutAdapter({
      gatewayName: selectedGateway,
      referenceId,
      enrollmentId: enrId,
      subscriptionAmount,
      gatewayFee,
      totalPaid,
      currency: 'EGP',
      returnUrl: returnUrl || null,
      studentId: uid,
      teacherId: enr.teacherId,
    });
    checkoutUrl = res?.checkoutUrl || null;
  } else if (!cfg.configured) {
    throw makeHostedError(
      'failed-precondition',
      `بوابة الدفع ${selectedGateway} قيد الإعداد حالياً. تواصل مع إدارة المنصة لتفعيل مفاتيح الربط.`
    );
  } else {
    // Live gateway adapter hook (EasyKash / Kashier Hosted Checkout API)
    throw makeHostedError(
      'failed-precondition',
      `تم اكتشاف إعدادات ${selectedGateway} وجارٍ انتظار تفعيل نقطة الاتصال المباشرة.`
    );
  }

  if (!checkoutUrl) {
    throw makeHostedError('internal', 'تعذر إنشاء رابط الدفع من البوابة');
  }

  await enrRef.update({
    gatewayName: selectedGateway,
    subscriptionAmount,
    gatewayFee,
    totalPaid,
    referenceId,
    updatedAt: FieldValue.serverTimestamp(),
  });

  return {
    enrollmentId: enrId,
    referenceId,
    gatewayName: selectedGateway,
    subscriptionAmount,
    gatewayFee,
    totalPaid,
    currency: 'EGP',
    checkoutUrl,
  };
}

/**
 * Verify EasyKash / Kashier webhook HMAC-SHA256 signature in constant time.
 */
function verifyHostedWebhookSignature({ gatewayName, headers = {}, rawBody = '', env = process.env }) {
  const cfg = getHostedGatewayConfig(gatewayName, env);
  if (!cfg.gateway) return { valid: false, reason: 'UNSUPPORTED_GATEWAY' };
  if (!cfg.configured) return { valid: false, reason: 'GATEWAY_NOT_CONFIGURED' };

  const bodyStr = typeof rawBody === 'string' ? rawBody : String(rawBody || '');
  if (!bodyStr) return { valid: false, reason: 'EMPTY_BODY' };

  const norm = {};
  for (const [k, v] of Object.entries(headers || {})) {
    norm[String(k).toLowerCase()] = Array.isArray(v) ? v[0] : String(v ?? '');
  }

  const received =
    cfg.gateway === 'EasyKash'
      ? norm['x-easykash-signature'] || norm['x-signature']
      : norm['x-kashier-signature'] || norm['x-signature'];

  if (!received) return { valid: false, reason: 'MISSING_SIGNATURE' };

  const expected = computeHmacHex('sha256', cfg.secret, bodyStr);
  return safeHexEqual(expected, received)
    ? { valid: true, gatewayName: cfg.gateway }
    : { valid: false, reason: 'INVALID_SIGNATURE' };
}

/**
 * Atomically process a verified EasyKash / Kashier webhook event.
 * - Idempotent by `gatewayName + referenceId` once paid; a failed attempt can still be paid later.
 * - Verifies exact `totalPaid` amount match.
 * - Updates `enrollments` to `paid` with exact monthly dates.
 * - Decrements `availableSeats` (and increments `seatsTaken` if present).
 * - Creates immutable `transactions` ledger document.
 * - Increments teacher `walletBalance` by `teacherNetAmount`.
 */
async function processHostedPaymentWebhook(
  db,
  { FieldValue, Timestamp },
  {
    gatewayName,
    referenceId,
    enrollmentId,
    status,
    currency,
    paidAmount,
    externalTransactionId,
    paidAt = new Date(),
  }
) {
  const gw = normalizeHostedGateway(gatewayName);
  const refId = String(referenceId || '').trim();
  const paidUpper = String(status || '').toUpperCase();
  const isPaid = paidUpper === 'PAID' || paidUpper === 'SUCCESS' || paidUpper === 'CAPTURED';

  if (!gw || !refId) {
    return { ok: false, httpStatus: 400, error: 'MISSING_GATEWAY_OR_REFERENCE' };
  }
  // the amount is only comparable in the currency it was asked in
  if (isPaid && currency && String(currency).trim().toUpperCase() !== 'EGP') {
    return { ok: false, httpStatus: 400, error: 'CURRENCY_MISMATCH' };
  }

  const txDocId = makeTxDocId(gw, refId);
  const txRef = db.collection('transactions').doc(txDocId);

  // Resolve enrollment doc ref (prefer explicit enrollmentId, fallback to query by referenceId).
  let enrRef = null;
  if (enrollmentId) {
    enrRef = db.collection('enrollments').doc(String(enrollmentId).trim());
  } else {
    const qSnap = await db.collection('enrollments').where('referenceId', '==', refId).limit(1).get();
    if (!qSnap.empty) {
      enrRef = qSnap.docs[0].ref;
    }
  }
  if (!enrRef) {
    return { ok: false, httpStatus: 404, error: 'ENROLLMENT_NOT_FOUND' };
  }

  const platformFeeOf = await readPlatformFeeRule(db);

  const paidAtDate = paidAt instanceof Date ? paidAt : new Date(paidAt);
  const toTs = (d) => (Timestamp?.fromDate ? Timestamp.fromDate(d) : d);

  return db.runTransaction(async (tx) => {
    const [txSnap, enrSnap] = await Promise.all([tx.get(txRef), tx.get(enrRef)]);
    // A failed attempt is not the end: the same reference can still be paid. Only a paid one is final.
    const earlier = txSnap.exists ? txSnap.data()?.status : null;
    if (earlier === 'paid' || (earlier && !isPaid)) {
      return { ok: true, httpStatus: 200, duplicate: true, referenceId: refId, transactionId: txDocId };
    }
    if (!enrSnap.exists) {
      return { ok: false, httpStatus: 404, error: 'ENROLLMENT_NOT_FOUND' };
    }

    const enr = enrSnap.data() || {};
    // Only createPaymentSession writes a reference; before it the amount is the student's own number.
    if (!enr.referenceId) {
      return { ok: false, httpStatus: 409, error: 'NO_PAYMENT_SESSION' };
    }
    const subscriptionAmount = round2(enr.subscriptionAmount);
    const gatewayFee = round2(enr.gatewayFee ?? 0); // a session opened while a fee was still added keeps its own total
    const expectedTotal = round2(subscriptionAmount + gatewayFee);
    // Fail closed: a "paid" callback without a verifiable amount is never trusted.
    const hasAmount = paidAmount !== undefined && paidAmount !== null && paidAmount !== '' && Number.isFinite(Number(paidAmount));
    if (isPaid && !hasAmount) {
      return { ok: false, httpStatus: 400, error: 'MISSING_PAID_AMOUNT' };
    }
    const actualAmount = round2(hasAmount ? paidAmount : expectedTotal);

    if (isPaid && Math.round(actualAmount * 100) !== Math.round(expectedTotal * 100)) {
      tx.set(txRef, {
        transactionId: txDocId,
        enrollmentId: enrSnap.id,
        studentId: enr.studentId || null,
        studentName: enr.studentName || '',
        teacherId: enr.teacherId || null,
        teacherName: enr.teacherName || '',
        groupId: enr.groupId || '',
        subscriptionAmount,
        gatewayFee,
        totalPaid: actualAmount,
        platformFee: 0,
        teacherNetAmount: 0,
        gatewayName: gw,
        referenceId: refId,
        externalTransactionId: externalTransactionId || null,
        status: 'failed',
        payoutStatus: 'unpaid',
        failureReason: 'AMOUNT_MISMATCH',
        paidAt: toTs(paidAtDate),
      });
      return { ok: false, httpStatus: 400, error: 'AMOUNT_MISMATCH' };
    }

    if (!isPaid) {
      tx.set(txRef, {
        transactionId: txDocId,
        enrollmentId: enrSnap.id,
        studentId: enr.studentId || null,
        studentName: enr.studentName || '',
        teacherId: enr.teacherId || null,
        teacherName: enr.teacherName || '',
        groupId: enr.groupId || '',
        subscriptionAmount,
        gatewayFee,
        totalPaid: actualAmount,
        platformFee: 0,
        teacherNetAmount: 0,
        gatewayName: gw,
        referenceId: refId,
        externalTransactionId: externalTransactionId || null,
        status: 'failed',
        payoutStatus: 'unpaid',
        paidAt: toTs(paidAtDate),
      });
      return { ok: true, httpStatus: 200, status: 'failed', referenceId: refId, transactionId: txDocId };
    }

    // Optional group/offering read BEFORE any writes (Firestore transaction requirement).
    const offSnap = enr.groupId ? await tx.get(db.collection('public_offerings').doc(String(enr.groupId))) : null;
    const { startDate, endDate, nextRenewalDate } = writePaidSubscription(tx, db, { FieldValue }, {
      toTs,
      gatewayName: gw,
      referenceId: refId,
      txRef,
      enrRef,
      enr,
      offSnap,
      details: { studentId: enr.studentId || null, studentName: enr.studentName || '', teacherId: enr.teacherId || null, teacherName: enr.teacherName || '', groupId: enr.groupId || '' },
      amount: subscriptionAmount,
      gatewayFee,
      platformFee: platformFeeOf(subscriptionAmount),
      paidAt: paidAtDate,
      externalTransactionId: externalTransactionId || null,
    });

    return {
      ok: true,
      httpStatus: 200,
      duplicate: false,
      status: 'paid',
      referenceId: refId,
      transactionId: txDocId,
      enrollmentId: enrSnap.id,
      startDate: startDate.toISOString(),
      endDate: endDate.toISOString(),
      nextRenewalDate: nextRenewalDate.toISOString(),
    };
  });
}

/**
 * Scheduled job helper: marks all `paid` (or older `active`) enrollments whose `endDate <= now` as `expired`.
 */
async function expireDueSubscriptions(db, { FieldValue, Timestamp }, nowInput = new Date()) {
  const now = nowInput instanceof Date ? nowInput : new Date(nowInput);
  const cutoff = Timestamp?.fromDate ? Timestamp.fromDate(now) : now;

  const snap = await db
    .collection('enrollments')
    .where('status', 'in', ['paid', 'active'])
    .where('endDate', '<=', cutoff)
    .get();

  if (snap.empty) {
    return { expiredCount: 0 };
  }

  let expiredCount = 0;
  const docs = snap.docs;
  for (let i = 0; i < docs.length; i += 400) {
    const chunk = docs.slice(i, i + 400);
    const batch = db.batch();
    for (const docSnap of chunk) {
      batch.update(docSnap.ref, {
        status: 'expired',
        updatedAt: FieldValue.serverTimestamp(),
      });
      expiredCount += 1;
    }
    await batch.commit();
  }

  return { expiredCount };
}

module.exports = {
  SUPPORTED_HOSTED_GATEWAYS,
  round2,
  normalizeHostedGateway,
  computeMonthlySubscriptionDates,
  getHostedGatewayConfig,
  makeTxDocId,
  readPlatformFeeRule,
  writePaidSubscription,
  createPaymentSession,
  verifyHostedWebhookSignature,
  processHostedPaymentWebhook,
  expireDueSubscriptions,
};
