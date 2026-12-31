'use strict';
/**
 * Students pay the teacher directly (InstaPay or an Egyptian e-wallet) and send a picture of the transfer. The money
 * never passes through the platform; this module only keeps the receipt, its review and the access it opens.
 *
 *   teacher_payment_settings/{teacherId}      where the teacher receives money, the monthly price and the review window
 *   manual_payments/{paymentId}               one sent receipt
 *       events/{id}                           who changed its status, when, from what to what, and why
 *       private/fraud                         other receipts with the same picture: for reviewers, never for the student
 *   payment_references/{hash}                 a transfer number is used once per teacher
 *   receipt_images/{sha256}                   where the same picture was sent before
 *   payment_day_limits/{teacher_student_day}  receipts sent today
 *
 * Status:  pending_review -> confirmed | rejected | auto_confirmed      auto_confirmed -> rejected
 * A pending receipt opens the student's lessons at once; `subscriptions.manualPayment` mirrors its status, so the access
 * check and the student's page read nothing extra. Everything here is written by the server only.
 */
const nodeCrypto = require('node:crypto');
const PLAN = require('./plan');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const ENR = require('./enrollment');
const ACT = require('./activity');
const ACTIVE = require('./activeStudents');
const NOTIFY = require('./staffNotifications');
const PORTAL = require('./portal');

const { fail, cleanText } = ENR;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const INSTAPAY = 'INSTAPAY';
const WALLETS = { VODAFONE_CASH: 'فودافون كاش', ORANGE_CASH: 'أورنج كاش', ETISALAT_CASH: 'اتصالات كاش', WE_PAY: 'WE Pay' };
const METHOD_LABEL = { [INSTAPAY]: 'InstaPay', ...WALLETS };
const MAX_WALLETS = 3;
const WINDOW_HOURS = { min: 12, max: 72, default: 48 };
const MAX_IMAGE_BYTES = 500 * 1024;
const MAX_PER_DAY = 5;
const REMIND_EVERY_MS = 12 * HOUR;
/** The picture is deleted this long after the transfer. The payment, its number and the picture's hash stay. */
const KEEP_IMAGE_MS = 30 * DAY;
/** The spec gives access after every new receipt. Set to false to make a receipt sent after a rejection wait for the teacher. */
const ACCESS_AFTER_REJECTION = true;

const REJECT_REASONS = {
  NOT_RECEIVED: 'المبلغ لم يصل',
  WRONG_AMOUNT: 'المبلغ غير مطابق',
  UNCLEAR: 'صورة الإيصال غير واضحة',
  WRONG_REFERENCE: 'رقم العملية غير صحيح',
  OLD_RECEIPT: 'إيصال قديم أو مستخدم من قبل',
  OTHER: '',
};

const sha = (v) => nodeCrypto.createHash('sha256').update(v).digest('hex');
const latinDigits = (v) => String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d));

const paymentRef = (db, id) => db.collection('manual_payments').doc(id);
const settingsRef = (db, teacherId) => db.collection('teacher_payment_settings').doc(teacherId);
const receiptPath = (teacherId, studentUid, paymentId) => `receipts/${teacherId}/${studentUid}/${paymentId}.webp`;

// ---------- the teacher's settings ----------

const cleanPhone = (v) => {
  const p = latinDigits(v).replace(/[\s()+-]/g, '').replace(/^(?:00)?20(?=1\d{9}$)/, '0');
  return /^01[0125]\d{8}$/.test(p) ? p : null;
};
const cleanInstapay = (v) => {
  const raw = latinDigits(v).trim();
  const handle = raw.toLowerCase();
  return cleanPhone(raw) || (/^[a-z0-9][a-z0-9._-]{1,48}@instapay$/.test(handle) ? handle : null);
};

const hasMethods = (s) => Boolean(s && (s.instapay || (Array.isArray(s.wallets) && s.wallets.length)));

function validSettings(data = {}) {
  const out = { instapay: null, wallets: [] };
  if (String(data.instapay ?? '').trim()) {
    out.instapay = cleanInstapay(data.instapay);
    if (!out.instapay) throw fail('invalid-argument', 'عنوان InstaPay غير صحيح. اكتبه بالشكل name@instapay أو رقم موبايل يبدأ بـ 01');
  }
  const wallets = Array.isArray(data.wallets) ? data.wallets : [];
  if (wallets.length > MAX_WALLETS) throw fail('invalid-argument', `أقصى عدد محافظ ${MAX_WALLETS}`);
  for (const w of wallets) {
    if (!Object.hasOwn(WALLETS, String(w?.provider))) throw fail('invalid-argument', 'اختر نوع المحفظة');
    const number = cleanPhone(w.number);
    if (!number) throw fail('invalid-argument', 'رقم المحفظة غير صحيح. لازم يكون 11 رقم ويبدأ بـ 01');
    const holder = cleanText(w.holder, 80);
    if (holder.length < 3) throw fail('invalid-argument', 'اكتب اسم صاحب المحفظة');
    if (out.wallets.some((x) => x.provider === w.provider && x.number === number)) throw fail('invalid-argument', 'نفس المحفظة مكررة');
    out.wallets.push({ provider: w.provider, number, holder });
  }
  if (!hasMethods(out)) throw fail('invalid-argument', 'أضف طريقة استلام واحدة على الأقل');
  const price = Number(data.monthlyPrice);
  if (!Number.isFinite(price) || price < 1 || price > 100000) throw fail('invalid-argument', 'اكتب سعر الاشتراك الشهري');
  const hours = data.reviewWindowHours == null ? WINDOW_HOURS.default : Number(data.reviewWindowHours);
  if (!Number.isInteger(hours) || hours < WINDOW_HOURS.min || hours > WINDOW_HOURS.max) {
    throw fail('invalid-argument', `مدة المراجعة من ${WINDOW_HOURS.min} إلى ${WINDOW_HOURS.max} ساعة`);
  }
  return { ...out, monthlyPrice: ENR.round2(price), reviewWindowHours: hours };
}

/** Only the teacher: an assistant must not be able to change where the money goes. */
async function savePaymentSettings(db, uid, data = {}) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const ws = await ENR.workspaceQuery(db, uid).get();
  if (ws.empty) throw fail('permission-denied', 'إعدادات الدفع للمدرس صاحب الحساب فقط');
  await ENR.authorize(db, uid, uid);
  const settings = validSettings(data);
  const batch = db.batch();
  batch.set(settingsRef(db, uid), { teacherId: uid, teacherName: String(ws.docs[0].data().teacherName || '').slice(0, 80), ...settings, updatedAt: FieldValue.serverTimestamp() });
  await batch.commit();
  await ACT.log(db, {
    teacherId: uid,
    type: 'PAYMENT_SETTINGS',
    details: [settings.instapay && `InstaPay: ${settings.instapay}`, ...settings.wallets.map((w) => `${WALLETS[w.provider]}: ${w.number}`)].filter(Boolean).join(' - '),
    actorUid: uid,
    actorRole: 'TEACHER',
  });
  return { ok: true, ...settings };
}

// ---------- the student sends a receipt ----------

/** The same number typed with spaces, dashes, Arabic digits or small letters is the same transfer. */
function normalizeReference(v) {
  const ref = latinDigits(v).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ref.length >= 4 && ref.length <= 60 ? ref : null;
}
const referenceId = (teacherId, reference) => sha(`${teacherId}:${reference}`);

/** A real WebP without the parts that can carry the place and device the picture was taken with. */
function checkWebp(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 20 || buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') {
    throw fail('invalid-argument', 'ملف الإيصال ليس صورة صحيحة');
  }
  for (let at = 12; at + 8 <= buf.length; ) {
    const kind = buf.toString('latin1', at, at + 4);
    if (kind === 'EXIF' || kind === 'XMP ') throw fail('invalid-argument', 'الصورة تحتوي على بيانات الموقع أو الجهاز. اختر الصورة مرة تانية');
    const size = buf.readUInt32LE(at + 4);
    at += 8 + size + (size % 2);
  }
}

async function readReceipt(bucket, path) {
  const file = bucket.file(path);
  const [exists] = await file.exists();
  if (!exists) throw fail('failed-precondition', 'صورة الإيصال لم تُرفع. حاول مرة تانية');
  const [meta] = await file.getMetadata();
  const size = Number(meta.size);
  if (meta.contentType !== 'image/webp' || !(size > 0) || size > MAX_IMAGE_BYTES) throw fail('invalid-argument', 'صورة الإيصال غير مقبولة');
  const [buf] = await file.download();
  checkWebp(buf);
  return { size, hash: sha(buf) };
}

const checkPaymentId = (v) => {
  const id = String(v || '');
  if (!/^[A-Za-z0-9]{16,40}$/.test(id)) throw fail('invalid-argument', 'معرّف الإيصال غير صالح');
  return id;
};
const checkActive = (s) => {
  if (s.status === 'INACTIVE') throw fail('failed-precondition', 'اشتراكك مع المدرس متوقف. تواصل معه الأول');
};

/** The student's own active record, checked against the signed-in account. */
async function ownStudent(db, uid, studentId) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!ENR.isId(studentId)) throw fail('invalid-argument', 'معرّف الطالب غير صالح');
  const snap = await db.collection('students').doc(studentId).get();
  const s = snap.exists ? snap.data() : null;
  if (!s || s.isDeleted === true || s.studentUid !== uid) throw fail('permission-denied', 'هذا الملف غير مربوط بحسابك');
  checkActive(s);
  return s;
}

async function submitManualPayment(db, deps, uid, data = {}, nowMs = Date.now()) {
  const paymentId = checkPaymentId(data.paymentId);
  const target = ENR.resolveChargeId({ studentId: data.studentId, monthKey: data.monthKey });
  const student = await ownStudent(db, uid, target.studentId);
  // the page has already put the picture in the student's folder
  return submit(db, deps, { sender: { uid, folder: uid, owns: (s) => s.studentUid === uid }, data, paymentId, target, student, nowMs });
}

// ---------- the same without an account: the student's code and a registered phone ----------

/** The student behind a code. A parent's code only reads, so it is refused. */
async function studentByCode(db, data) {
  if (/^\s*PAR-/i.test(String(data.code || ''))) throw fail('permission-denied', 'حساب ولي الأمر للمتابعة بس. ارفع الإيصال من دخول الطالب');
  const found = await PORTAL.verifyCode(db, data.code, data.phone);
  if (!found) throw fail('permission-denied', 'بيانات الدخول اتغيرت. اخرج وادخل بالكود تاني');
  checkActive(found.student);
  return found;
}

/** How to pay this teacher, or null when nothing was added. Shaped like the document a signed-in student reads. */
async function portalPaymentMethods(db, data = {}) {
  const { teacherId } = await studentByCode(db, data);
  const snap = await settingsRef(db, teacherId).get();
  const s = snap.exists ? snap.data() : null;
  return { settings: hasMethods(s) ? { instapay: s.instapay ?? null, wallets: s.wallets ?? [], reviewWindowHours: s.reviewWindowHours } : null };
}

/** `image` is the WebP in base64: a visitor without an account cannot write to Storage, so the server stores it. */
async function submitPortalReceipt(db, deps, data = {}, nowMs = Date.now()) {
  const paymentId = checkPaymentId(data.paymentId);
  const { code, studentId, student } = await studentByCode(db, data);
  const target = ENR.resolveChargeId({ studentId, monthKey: data.monthKey });
  const text = typeof data.image === 'string' ? data.image : '';
  if (!text) throw fail('invalid-argument', 'ارفع صورة الإيصال');
  if (text.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4) throw fail('invalid-argument', 'صورة الإيصال غير مقبولة');
  const image = Buffer.from(text, 'base64');
  checkWebp(image);
  // a linked student keeps one folder and one daily count, whichever way they came in
  const uid = student.studentUid || null;
  const folder = uid || `code-${studentId}`;
  return submit(db, deps, { sender: { uid, folder, owns: (s) => String(s.joinCode || '').toUpperCase() === code }, data, paymentId, target, student, nowMs, image });
}

async function submit(db, { bucket, messaging }, { sender, data, paymentId, target, student, nowMs, image = null }) {
  const teacherId = student.teacherId;
  const path = receiptPath(teacherId, sender.folder, paymentId);
  const done = await paymentRef(db, paymentId).get();
  if (done.exists) {
    if (done.data().studentId !== target.studentId) throw fail('permission-denied', 'معرّف الإيصال غير صالح');
    return { ok: true, already: true, paymentId, status: done.data().status };
  }
  try {
    return await storeSubmission(db, { bucket, messaging }, { sender, data, paymentId, target, student, teacherId, path, nowMs, image });
  } catch (e) {
    // the picture belongs to no payment; keep it only if the same request was stored by a second click
    const stored = await paymentRef(db, paymentId).get().catch(() => ({ exists: true }));
    if (!stored.exists) await bucket.file(path).delete({ ignoreNotFound: true }).catch(() => {});
    throw e;
  }
}

const tooMany = () => fail('resource-exhausted', `وصلت لأقصى عدد إيصالات النهارده (${MAX_PER_DAY}). جرّب بكرة أو كلّم المدرس`);

async function storeSubmission(db, { bucket, messaging }, { sender, data, paymentId, target, student, teacherId, path, nowMs, image: sent }) {
  const now = new Date(nowMs);
  await ENR.authorize(db, teacherId, teacherId); // the teacher's account itself is not suspended
  if (target.monthKey > ENR.currentMonthKey(now)) throw fail('invalid-argument', 'الشهر ده لسه ما بدأش');
  const settingsSnap = await settingsRef(db, teacherId).get();
  const settings = settingsSnap.exists ? settingsSnap.data() : null;
  if (!hasMethods(settings)) throw fail('failed-precondition', 'المدرس لسه ما أضافش طرق استلام الدفع');

  const method = String(data.method || '');
  const offered = method === INSTAPAY ? settings.instapay : (settings.wallets || []).some((w) => w.provider === method);
  if (!offered) throw fail('invalid-argument', 'اختر طريقة دفع من طرق المدرس');
  const reference = normalizeReference(data.reference);
  if (!reference) throw fail('invalid-argument', 'اكتب رقم العملية كما هو في رسالة التحويل');
  const transferredMs = Number(data.transferredAt);
  if (!Number.isFinite(transferredMs) || transferredMs > nowMs + 10 * 60_000 || transferredMs < nowMs - 62 * DAY) {
    throw fail('invalid-argument', 'تاريخ ووقت التحويل غير صحيح');
  }
  if (typeof data.amount !== 'number' || !Number.isFinite(data.amount) || data.amount <= 0) throw fail('invalid-argument', 'اكتب المبلغ المحوّل');
  const image = sent ? { size: sent.length, hash: sha(sent) } : await readReceipt(bucket, path);

  const windowMs = (Number(settings.reviewWindowHours) || WINDOW_HOURS.default) * HOUR;
  const today = ENR.cairoDateKey(now);
  const refs = {
    payment: paymentRef(db, paymentId),
    charge: ENR.chargeRef(db, target.studentId, target.monthKey),
    reference: db.collection('payment_references').doc(referenceId(teacherId, reference)),
    image: db.collection('receipt_images').doc(image.hash),
    day: db.collection('payment_day_limits').doc(`${teacherId}_${sender.folder}_${today}`),
  };
  if (sent) {
    // refused before the picture is stored; the transaction below decides again
    const day = await refs.day.get();
    if (day.exists && Number(day.data().count) >= MAX_PER_DAY) throw tooMany();
    await bucket.file(path).save(sent, { resumable: false, contentType: 'image/webp', metadata: { metadata: { firebaseStorageDownloadTokens: nodeCrypto.randomUUID() } } });
  }

  const result = await db.runTransaction(async (tx) => {
    const [paySnap, chargeSnap, refSnap, imageSnap, daySnap] = await ENR.getMany(tx, [refs.payment, refs.charge, refs.reference, refs.image, refs.day]);
    if (paySnap.exists) return { already: true };
    const { student: fresh } = await ENR.txStudent(tx, db, target.studentId);
    if (!sender.owns(fresh) || fresh.status === 'INACTIVE') throw fail('permission-denied', 'هذا الملف غير مربوط بحسابك');
    const charge = ENR.chargeOrNew(chargeSnap, target, fresh);
    if (charge.status === 'PAID') throw fail('already-exists', 'اشتراك الشهر ده مدفوع بالفعل');
    if (charge.manualPayment?.status === 'pending_review') throw fail('already-exists', 'عندك إيصال للشهر ده قيد المراجعة بالفعل');
    if (!(charge.amount > 0)) throw fail('failed-precondition', 'مفيش مبلغ مطلوب عن الشهر ده');
    if (ENR.round2(data.amount) !== charge.amount) {
      throw fail('invalid-argument', `المبلغ المطلوب ${charge.amount} ${charge.currency} بالكامل. لو حوّلت مبلغ مختلف تواصل مع المدرس`);
    }
    const sentToday = daySnap.exists ? Number(daySnap.data().count) || 0 : 0;
    if (sentToday >= MAX_PER_DAY) throw tooMany();

    // the same transfer again is accepted only from the same student after the first receipt was rejected
    if (refSnap.exists) {
      const used = refSnap.data();
      const earlier = await tx.get(paymentRef(db, used.paymentId));
      const mine = earlier.exists && (earlier.data().studentId === target.studentId || (sender.uid && used.studentUid === sender.uid));
      if (!(mine && earlier.data().status === 'rejected')) {
        throw fail('already-exists', 'رقم العملية ده اتبعت قبل كده. راجع الرقم أو كلّم المدرس');
      }
    }

    const rejectedBefore = charge.manualPayment?.status === 'rejected';
    const at = FieldValue.serverTimestamp();
    const uses = (imageSnap.exists && imageSnap.data().uses) || [];
    tx.create(refs.payment, {
      teacherId,
      teacherName: fresh.teacherName || '',
      studentId: target.studentId,
      studentUid: sender.uid,
      studentName: fresh.fullName || '',
      groupNames: ENR.groupNamesOf(fresh),
      chargeId: target.chargeId,
      monthKey: target.monthKey,
      monthLabel: charge.monthLabel,
      amount: charge.amount,
      originalAmount: charge.originalAmount,
      discount: charge.discount,
      discountReason: charge.discountReason ?? null,
      currency: charge.currency,
      method,
      reference: cleanText(latinDigits(data.reference), 60),
      transferredAt: Timestamp.fromMillis(transferredMs),
      receiptPath: path,
      imageDeleteAt: Timestamp.fromMillis(transferredMs + KEEP_IMAGE_MS),
      imageHash: image.hash,
      imageBytes: image.size,
      imageReused: uses.length > 0,
      afterRejection: rejectedBefore,
      status: 'pending_review',
      needsReview: true,
      rejectReason: null,
      reviewedBy: null,
      reviewedByRole: null,
      reviewedAt: null,
      autoConfirmedAt: null,
      tuitionPaymentId: null,
      reviewDueAt: Timestamp.fromMillis(nowMs + windowMs),
      nextReminderAt: Timestamp.fromMillis(nowMs + REMIND_EVERY_MS),
      createdAt: Timestamp.fromMillis(nowMs),
      updatedAt: at,
    });
    tx.create(refs.payment.collection('events').doc(), { from: null, to: 'pending_review', reason: null, actorUid: sender.uid, actorRole: 'STUDENT', at });
    if (uses.length) {
      tx.set(refs.payment.collection('private').doc('fraud'), {
        teacherId,
        sameTeacher: uses.filter((u) => u.teacherId === teacherId).map(({ paymentId: id, studentName, monthKey }) => ({ paymentId: id, studentName, monthKey })),
        // another teacher's receipts are not shown to this one, only that there are some
        otherTeachers: uses.some((u) => u.teacherId !== teacherId),
      });
    }
    tx.set(refs.image, { uses: [...uses, { paymentId, teacherId, studentName: fresh.fullName || '', monthKey: target.monthKey }].slice(-20), updatedAt: at });
    tx.set(refs.reference, { teacherId, paymentId, studentUid: sender.uid, updatedAt: at });
    tx.set(refs.day, { count: sentToday + 1, expireAt: Timestamp.fromMillis(nowMs + 3 * DAY) });
    const access = ACCESS_AFTER_REJECTION || !rejectedBefore;
    tx.set(refs.charge, { ...charge, manualPayment: { id: paymentId, status: access ? 'pending_review' : 'waiting', reason: null }, updatedAt: at });
    return { already: false, access, charge };
  });
  if (result.already) return { ok: true, already: true, paymentId, status: 'pending_review' };

  await ACTIVE.track(db, { teacherId, studentId: target.studentId, studentName: student.fullName, type: 'PAYMENT', refId: paymentId }, now);
  await NOTIFY.notifyReviewers(db, { messaging }, teacherId, {
    title: 'إيصال دفع جديد',
    url: '/payment-review',
    body: `${student.fullName} - ${result.charge.amount} ${result.charge.currency} - ${result.charge.monthLabel}`,
  }, nowMs);
  return { ok: true, already: false, paymentId, status: 'pending_review', access: result.access, reviewWindowHours: windowMs / HOUR };
}

// ---------- review ----------

/** Marks the month paid from the receipt: the same payment, receipt number and totals as money taken by hand. */
function settle(tx, db, { id, p, chargeSnap, studentSnap, counter, status, uid, role }) {
  const student = studentSnap.exists ? studentSnap.data() : { teacherId: p.teacherId, teacherName: p.teacherName, groupNames: p.groupNames };
  const charge = {
    ...(chargeSnap.exists ? ENR.settlePartPaid(chargeSnap.data()) : ENR.chargeDoc(p.studentId, { ...student, fullName: p.studentName, monthlyFee: p.originalAmount }, p.monthKey)),
  };
  // already collected another way while the receipt was waiting: nothing more is recorded
  if (charge.status === 'PAID') {
    tx.update(chargeSnap.ref, { manualPayment: { id, status, reason: null }, updatedAt: FieldValue.serverTimestamp() });
    return null;
  }
  return ENR.writePayment(tx, db, {
    ref: ENR.chargeRef(db, p.studentId, p.monthKey),
    chargeId: p.chargeId,
    // the amount the student was asked for when they paid, even if the fee changed since
    charge: { ...charge, originalAmount: p.originalAmount, discount: p.discount, discountReason: p.discountReason, amount: p.amount, manualPayment: { id, status, reason: null } },
    student,
    counter,
    method: p.method === INSTAPAY ? 'TRANSFER' : 'WALLET',
    paidDate: ENR.cairoDateKey(p.transferredAt.toDate()),
    uid,
    role,
    notes: `${METHOD_LABEL[p.method]} - رقم العملية ${p.reference}${status === 'auto_confirmed' ? ' - تأكيد تلقائي' : ''}`,
    manualPaymentId: id,
  }).paymentId;
}

const writeEvent = (tx, ref, e) => tx.create(ref.collection('events').doc(), { reason: null, ...e, at: FieldValue.serverTimestamp() });

/** CONFIRM a waiting receipt, REJECT a waiting or automatically confirmed one, or ACKNOWLEDGE an automatic confirmation. */
async function reviewManualPayment(db, uid, data = {}) {
  const paymentId = String(data.paymentId || '');
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!ENR.isId(paymentId)) throw fail('invalid-argument', 'معرّف الإيصال غير صالح');
  const action = String(data.action || '');
  if (!['CONFIRM', 'REJECT', 'ACKNOWLEDGE'].includes(action)) throw fail('invalid-argument', 'الإجراء غير معروف');
  const ref = paymentRef(db, paymentId);
  const peek = await ref.get();
  if (!peek.exists) throw fail('permission-denied', 'ليس لديك صلاحية لهذا الإجراء');
  const { teacherId, studentId, monthKey } = peek.data();
  const role = await ENR.authorize(db, uid, teacherId, 'canReviewPayments');

  let reason = null;
  if (action === 'REJECT') {
    if (!Object.hasOwn(REJECT_REASONS, String(data.reasonCode))) throw fail('invalid-argument', 'اختر سبب الرفض');
    reason = [REJECT_REASONS[data.reasonCode], cleanText(data.note, 300)].filter(Boolean).join(' - ');
    if (reason.length < 3) throw fail('invalid-argument', 'اكتب سبب الرفض');
  }

  const out = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const p = snap.data();
    const allowed = { CONFIRM: ['pending_review'], REJECT: ['pending_review', 'auto_confirmed'], ACKNOWLEDGE: ['auto_confirmed'] }[action];
    if (!allowed.includes(p.status)) throw fail('failed-precondition', 'الإيصال ده اتراجع بالفعل');
    const [chargeSnap, studentSnap, counter] = await ENR.getMany(tx, [ENR.chargeRef(db, studentId, monthKey), db.collection('students').doc(studentId), ENR.counterRef(db, teacherId)]);
    const at = FieldValue.serverTimestamp();
    const reviewed = { reviewedBy: uid, reviewedByRole: role, reviewedAt: at, needsReview: false, updatedAt: at };
    if (action === 'ACKNOWLEDGE') {
      tx.update(ref, reviewed);
      writeEvent(tx, ref, { from: p.status, to: p.status, reason: 'تمت المراجعة', actorUid: uid, actorRole: role });
      return { status: p.status };
    }
    if (action === 'CONFIRM') {
      const tuitionPaymentId = settle(tx, db, { id: paymentId, p, chargeSnap, studentSnap, counter, status: 'confirmed', uid, role });
      tx.update(ref, { ...reviewed, status: 'confirmed', tuitionPaymentId });
      writeEvent(tx, ref, { from: p.status, to: 'confirmed', actorUid: uid, actorRole: role });
      return { status: 'confirmed' };
    }
    const manualPayment = { id: paymentId, status: 'rejected', reason };
    const payRef = p.tuitionPaymentId ? db.collection('tuition_payments').doc(p.tuitionPaymentId) : null;
    const pay = payRef ? await tx.get(payRef) : null;
    if (pay?.exists && pay.data().status === 'ACTIVE') {
      ENR.writeCancel(tx, db, { paymentRef: payRef, p: pay.data(), cSnap: chargeSnap, reason, uid, role, chargeExtra: { manualPayment } });
    } else if (chargeSnap.exists && chargeSnap.data().manualPayment?.id === paymentId) {
      tx.update(chargeSnap.ref, { manualPayment, updatedAt: at });
    }
    tx.update(ref, { ...reviewed, status: 'rejected', rejectReason: reason });
    writeEvent(tx, ref, { from: p.status, to: 'rejected', reason, actorUid: uid, actorRole: role });
    ACT.logIn(tx, db, { teacherId, type: 'RECEIPT_REJECTED', studentId, studentName: p.studentName, details: `${p.amount} ${p.currency} - ${p.monthLabel} - السبب: ${reason}`, actorUid: uid, actorRole: role });
    return { status: 'rejected', sentMonth: ENR.currentMonthKey(p.createdAt.toDate()) };
  });
  if (out.sentMonth) {
    await ACTIVE.dropPayment(db, { teacherId, studentId, refId: paymentId, monthKey: out.sentMonth }).catch((e) => console.error('payment activity not dropped', e?.code));
  }
  return { ok: true, paymentId, status: out.status };
}

// ---------- nobody is left waiting ----------

/** The teacher did not answer in time: the student keeps the access and the receipt stays in the queue, marked. */
async function autoConfirm(db, ref, nowMs) {
  // a workspace that is out of time or suspended takes no new payment: the receipt waits
  const teacher = (await ref.get()).data()?.teacherId;
  if (teacher && (await PLAN.lockFor(db, teacher, nowMs))) return null;
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data();
    if (p.status !== 'pending_review' || p.reviewDueAt.toMillis() > nowMs) return null;
    const [chargeSnap, studentSnap, counter] = await ENR.getMany(tx, [ENR.chargeRef(db, p.studentId, p.monthKey), db.collection('students').doc(p.studentId), ENR.counterRef(db, p.teacherId)]);
    const tuitionPaymentId = settle(tx, db, { id: ref.id, p, chargeSnap, studentSnap, counter, status: 'auto_confirmed', uid: 'system', role: 'SYSTEM' });
    const at = FieldValue.serverTimestamp();
    tx.update(ref, { status: 'auto_confirmed', autoConfirmedAt: at, needsReview: true, tuitionPaymentId, updatedAt: at });
    writeEvent(tx, ref, { from: 'pending_review', to: 'auto_confirmed', reason: 'انتهت مدة المراجعة', actorUid: null, actorRole: 'SYSTEM' });
    return p.teacherId;
  });
}

/**
 * TODO(whatsapp): send an approved template message to the teacher here once the Meta payment method is set and the
 * template is approved (functions/whatsapp.js already sends templates). Off until then: it never calls the API.
 */
const WHATSAPP_REMINDERS_ENABLED = false;
async function whatsappReminderHook(_teacherId, _count) {
  if (!WHATSAPP_REMINDERS_ENABLED) return { sent: false, reason: 'disabled' };
  return { sent: false, reason: 'not-implemented' };
}

const PAGE = 200;
async function eachPage(query, fn) {
  let last = null;
  for (;;) {
    const snap = await (last ? query.startAfter(last) : query).limit(PAGE).get();
    for (const d of snap.docs) await fn(d);
    if (snap.size < PAGE) return;
    last = snap.docs[snap.size - 1];
  }
}

/** Deletes the pictures whose month has passed. One that still waits for its review is kept until the answer. */
async function deleteOldImages(db, bucket, nowMs) {
  let deleted = 0;
  let failed = 0;
  const due = db.collection('manual_payments').where('imageDeleteAt', '<=', Timestamp.fromMillis(nowMs)).orderBy('imageDeleteAt');
  await eachPage(due, async (d) => {
    const p = d.data();
    if (p.status === 'pending_review' || p.needsReview === true) return;
    try {
      // the file first: if this stops half way, the next hour finds the document again
      if (p.receiptPath) await bucket.file(p.receiptPath).delete({ ignoreNotFound: true });
      await d.ref.update({ receiptPath: null, imageDeleteAt: null, imageDeletedAt: FieldValue.serverTimestamp() });
      deleted += 1;
    } catch (e) {
      failed += 1;
      console.error('receipt picture not deleted', d.id, e?.code || e?.message);
    }
  });
  return { deleted, failed };
}

/** Every hour: confirm what the teacher left past the window, remind about what has been waiting 12 hours, delete old pictures. */
async function manualPaymentsTick(db, { messaging, bucket } = {}, nowMs = Date.now()) {
  const waiting = db.collection('manual_payments').where('status', '==', 'pending_review');
  const now = Timestamp.fromMillis(nowMs);
  const confirmed = new Map();
  const reminded = new Map();
  let failed = 0;
  await eachPage(waiting.where('reviewDueAt', '<=', now).orderBy('reviewDueAt'), async (d) => {
    try {
      const teacherId = await autoConfirm(db, d.ref, nowMs);
      if (teacherId) confirmed.set(teacherId, (confirmed.get(teacherId) || 0) + 1);
    } catch (e) {
      failed += 1;
      console.error('auto-confirm failed', d.id, e?.code || e?.message);
    }
  });
  await eachPage(waiting.where('nextReminderAt', '<=', now).orderBy('nextReminderAt'), async (d) => {
    // still waiting, and moved on in the same write, so a second run cannot remind twice
    const teacherId = await db.runTransaction(async (tx) => {
      const p = (await tx.get(d.ref)).data();
      if (p.status !== 'pending_review' || p.nextReminderAt.toMillis() > nowMs) return null;
      tx.update(d.ref, { nextReminderAt: Timestamp.fromMillis(nowMs + REMIND_EVERY_MS), lastReminderAt: now });
      return p.teacherId;
    });
    if (teacherId) reminded.set(teacherId, (reminded.get(teacherId) || 0) + 1);
  });
  for (const [teacherId, count] of confirmed) {
    await NOTIFY.notifyReviewers(db, { messaging }, teacherId, { title: 'إيصالات اتأكدت تلقائيًا', body: `عدد ${count} - مدة المراجعة خلصت، راجعها من مراجعة المدفوعات`, url: '/payment-review' }, nowMs);
  }
  for (const [teacherId, count] of reminded) {
    await NOTIFY.notifyReviewers(db, { messaging }, teacherId, { title: 'إيصالات مستنية مراجعتك', body: `عدد ${count} بقاله أكتر من 12 ساعة`, url: '/payment-review' }, nowMs);
    await whatsappReminderHook(teacherId, count);
  }
  const sum = (m) => Array.from(m.values()).reduce((a, b) => a + b, 0);
  const images = bucket ? await deleteOldImages(db, bucket, nowMs) : { deleted: 0, failed: 0 };
  return { autoConfirmed: sum(confirmed), reminded: sum(reminded), imagesDeleted: images.deleted, failed: failed + images.failed };
}

module.exports = {
  WALLETS, REJECT_REASONS, MAX_PER_DAY, MAX_IMAGE_BYTES, WINDOW_HOURS,
  cleanPhone, cleanInstapay, validSettings, hasMethods, normalizeReference, checkWebp, receiptPath, settingsRef, paymentRef,
  savePaymentSettings, submitManualPayment, portalPaymentMethods, submitPortalReceipt, reviewManualPayment, manualPaymentsTick, whatsappReminderHook,
};
