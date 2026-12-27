'use strict';
/** Receipts sent to the teacher: submit, provisional access, review, reminders, automatic confirmation. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const E = require('../enrollment');
const M = require('../manualPayments');
const A = require('../activeStudents');
const D = require('../dashboards');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'manual-payments-unit');
});

let n = 0;
const uniq = (p) => `${p}${process.pid}x${Date.now()}x${++n}`;
const month = E.currentMonthKey();
const HOUR = 3_600_000;
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));

/** A tiny WebP container; `body` makes each picture different. */
function webp(body, chunk = 'VP8 ') {
  const data = Buffer.from(body.length % 2 ? `${body} ` : body);
  const head = Buffer.alloc(20);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(12 + data.length, 4);
  head.write('WEBP', 8, 'latin1');
  head.write(chunk, 12, 'latin1');
  head.writeUInt32LE(data.length, 16);
  return Buffer.concat([head, data]);
}
function fakeBucket() {
  const files = new Map();
  return {
    files,
    file: (path) => ({
      exists: async () => [files.has(path)],
      getMetadata: async () => [{ size: String(files.get(path).data.length), contentType: files.get(path).type }],
      download: async () => [files.get(path).data],
      delete: async () => files.delete(path),
      save: async (data, o) => void files.set(path, { data, type: o.contentType }),
    }),
  };
}

const SETTINGS = { instapay: 'karim@instapay', wallets: [{ provider: 'VODAFONE_CASH', number: '01012345678', holder: 'كريم محمد' }], monthlyPrice: 500 };

async function setup({ settings = SETTINGS, fee = 500 } = {}) {
  const t = uniq('t');
  const uid = uniq('u');
  await db.doc(`teacher_workspaces/${uniq('w')}`).set({ ownerUid: t, teacherName: 'أ. كريم' });
  await db.doc(`users/${t}`).set({ email: `${t}@example.com` });
  if (settings) await M.savePaymentSettings(db, t, settings);
  const student = await addStudent(t, uid, fee);
  const bucket = fakeBucket();
  const send = (over = {}, { image, type = 'image/webp', as = uid, now } = {}) => {
    const paymentId = over.paymentId || uniq('p').padEnd(20, 'x');
    if (image !== null) bucket.files.set(M.receiptPath(t, as, paymentId), { data: image || webp(uniq('img')), type });
    return M.submitManualPayment(db, { bucket }, as, { studentId: student.id, monthKey: month, method: 'INSTAPAY', amount: fee, reference: uniq('REF'), transferredAt: (now || Date.now()) - HOUR, ...over, paymentId }, now);
  };
  return { t, uid, student, bucket, send };
}
async function addStudent(t, uid, fee = 500) {
  const ref = db.collection('students').doc(uniq('stu'));
  const doc = { teacherId: t, teacherName: 'أ. كريم', subject: 'رياضيات', fullName: 'أحمد علي', groupName: 'السبت', monthlyFee: fee, currency: 'ج.م', status: 'ACTIVE', isDeleted: false, studentUid: uid, joinCode: uniq('STU-') };
  await ref.set(doc);
  await E.reconcileStudent(db, ref.id, null, doc);
  return ref;
}
async function assistant(t, canReviewPayments) {
  const uid = uniq('a');
  await db.doc(`staff_access/${uid}`).set({ teacherId: t, active: true, canReviewPayments, assistantEmail: `${uid}@example.com` });
  return uid;
}
const pay = async (id) => (await M.paymentRef(db, id).get()).data();
const charge = async (s) => (await E.chargeRef(db, s.id, month).get()).data();
const access = (s) => E.hasAccessFor(db, s.id, month);
const events = async (id) => (await M.paymentRef(db, id).collection('events').orderBy('at').get()).docs.map((d) => [d.data().from, d.data().to, d.data().actorRole]);

test('settings: phones, InstaPay address, wallets, price and window are checked, and only the teacher saves them', async () => {
  const { t } = await setup();
  const save = (over) => M.savePaymentSettings(db, t, { ...SETTINGS, ...over });
  for (const bad of [
    { instapay: 'karim@bank' }, { instapay: '0212345678' }, { instapay: '', wallets: [] },
    { wallets: [{ provider: 'VODAFONE_CASH', number: '0101234567', holder: 'كريم' }] },
    { wallets: [{ provider: 'PAYPAL', number: '01012345678', holder: 'كريم' }] },
    { wallets: [{ provider: 'WE_PAY', number: '01512345678', holder: '' }] },
    { wallets: ['01012345671', '01012345672', '01012345673', '01012345674'].map((number) => ({ provider: 'WE_PAY', number, holder: 'كريم' })) },
    { reviewWindowHours: 11 }, { reviewWindowHours: 73 }, { monthlyPrice: 0 }, { monthlyPrice: 'x' },
  ]) await refuses(save(bad), 'invalid-argument');
  const ok = await save({ instapay: '٠١٠ ١٢٣٤ ٥٦٧٨', reviewWindowHours: 12 });
  assert.deepEqual([ok.instapay, ok.reviewWindowHours], ['01012345678', 12]);
  await refuses(M.savePaymentSettings(db, await assistant(t, true), SETTINGS), 'permission-denied');
});

test('a receipt opens the access at once, and accepting it records a normal payment', async () => {
  const { t, uid, student, send } = await setup();
  assert.equal(await access(student), false);
  const r = await send();
  assert.deepEqual([r.status, r.access, r.reviewWindowHours], ['pending_review', true, 48]);
  assert.equal(await access(student), true);
  assert.equal((await charge(student)).status, 'UNPAID');
  const p = await pay(r.paymentId);
  assert.equal(p.reviewDueAt.toMillis() - p.createdAt.toMillis(), 48 * HOUR);
  const activity = (await A.activityRef(db, t, month, student.id).get()).data();
  assert.equal(activity.reasons.PAYMENT.refId, r.paymentId);
  const bell = await db.collection('staff_notifications').where('teacherId', '==', t).get();
  assert.deepEqual(bell.docs.map((d) => d.data().audience), ['REVIEWERS']);

  await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'CONFIRM' });
  const c = await charge(student);
  assert.deepEqual([c.status, c.paidAmount, c.manualPayment.status], ['PAID', 500, 'confirmed']);
  assert.ok((await db.doc(`tuition_receipts/${c.receiptNumber}`).get()).exists);
  assert.deepEqual(await events(r.paymentId), [[null, 'pending_review', 'STUDENT'], ['pending_review', 'confirmed', 'TEACHER']]);
  await refuses(M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'REJECT', reasonCode: 'UNCLEAR' }), 'failed-precondition');
  await refuses(send(), 'already-exists');
  assert.equal((await pay(r.paymentId)).studentUid, uid);
});

test('an old charge that was saved without a month name can still be paid', async () => {
  const x = await setup();
  const charge = db.doc(`subscriptions/${x.student.id}_${month}`);
  await charge.set({ teacherId: x.t, studentId: x.student.id, studentName: 'أحمد علي', groupName: 'السبت', monthKey: month, amount: 500, paidAmount: 0, status: 'UNPAID' });
  const paymentId = uniq('p').padEnd(20, 'x');
  assert.equal((await x.send({ paymentId })).status, 'pending_review');
  await M.reviewManualPayment(db, x.t, { paymentId, action: 'CONFIRM' });
  const paid = (await charge.get()).data();
  assert.equal(paid.status, 'PAID');
  assert.ok((await db.doc(`tuition_receipts/${paid.receiptNumber}`).get()).data().monthLabel);
});

test('rejecting closes the access at once with a reason, and the student can send again', async () => {
  const { t, student, send } = await setup();
  const reference = 'IP-998877';
  const first = await send({ reference });
  const reject = (over) => M.reviewManualPayment(db, t, { paymentId: first.paymentId, action: 'REJECT', ...over });
  await refuses(reject({}), 'invalid-argument');
  await refuses(reject({ reasonCode: 'OTHER' }), 'invalid-argument');
  await reject({ reasonCode: 'NOT_RECEIVED', note: 'راجع الرقم' });
  assert.equal(await access(student), false);
  assert.equal((await pay(first.paymentId)).rejectReason, 'المبلغ لم يصل - راجع الرقم');
  assert.equal((await A.activityRef(db, t, month, student.id).get()).exists, false);
  assert.equal((await A.countRef(db, t, month).get()).data().activeCount, 0);
  const again = await send({ reference });
  assert.equal(again.status, 'pending_review');
  assert.equal((await pay(again.paymentId)).afterRejection, true);
  assert.equal(await access(student), true);
});

test('the same transfer number is refused for the teacher, however it is typed', async () => {
  const { t, bucket, send } = await setup();
  await send({ reference: 'ab-12 34 56' });
  const uid2 = uniq('u');
  const s2 = await addStudent(t, uid2);
  const id = uniq('p').padEnd(20, 'x');
  bucket.files.set(M.receiptPath(t, uid2, id), { data: webp('zz'), type: 'image/webp' });
  await refuses(
    M.submitManualPayment(db, { bucket }, uid2, { studentId: s2.id, monthKey: month, method: 'INSTAPAY', amount: 500, reference: 'AB١٢٣٤٥٦', transferredAt: Date.now(), paymentId: id }),
    'already-exists'
  );
  assert.equal(bucket.files.has(M.receiptPath(t, uid2, id)), false, 'the unused picture is removed');
  assert.equal((await setup().then((o) => o.send({ reference: 'AB123456' }))).status, 'pending_review', 'another teacher is another list');
});

test('the same picture is marked for the teacher, not blocked, and other teachers are not named', async () => {
  const image = webp(uniq('same'));
  const one = await setup();
  const other = await setup();
  await one.send({}, { image });
  const r = await other.send({}, { image });
  assert.equal((await pay(r.paymentId)).imageReused, true);
  const f = (await M.paymentRef(db, r.paymentId).collection('private').doc('fraud').get()).data();
  assert.deepEqual([f.sameTeacher, f.otherTeachers], [[], true]);
});

test('bad submissions are refused', async () => {
  const { t, send, student } = await setup();
  await refuses(send({ amount: 400 }), 'invalid-argument');
  await refuses(send({ amount: '500' }), 'invalid-argument');
  await refuses(send({ method: 'ORANGE_CASH' }), 'invalid-argument');
  await refuses(send({ reference: '12' }), 'invalid-argument');
  await refuses(send({ transferredAt: Date.now() + 2 * HOUR }), 'invalid-argument');
  await refuses(send({}, { image: null }), 'failed-precondition');
  await refuses(send({}, { type: 'image/png' }), 'invalid-argument');
  await refuses(send({}, { image: Buffer.from('not a picture at all, just text') }), 'invalid-argument');
  await refuses(send({}, { image: webp('gps', 'EXIF') }), 'invalid-argument');
  await refuses(send({}, { image: webp('x'.repeat(501 * 1024)) }), 'invalid-argument');
  await refuses(send({}, { as: uniq('stranger') }), 'permission-denied');
  await refuses(M.submitManualPayment(db, {}, null, {}), 'invalid-argument');
  assert.equal(await access(student), false);
  const none = await setup({ settings: null });
  await refuses(none.send(), 'failed-precondition');
  assert.ok(t);
});

test('five receipts a day for one student and teacher', async () => {
  const { t, send } = await setup();
  for (let i = 0; i < M.MAX_PER_DAY; i++) {
    const r = await send();
    await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'REJECT', reasonCode: 'UNCLEAR' });
  }
  await refuses(send(), 'resource-exhausted');
});

test('a double click stores one receipt', async () => {
  const { send, student } = await setup();
  const paymentId = uniq('p').padEnd(20, 'x');
  const image = webp('dbl');
  const both = await Promise.allSettled([send({ paymentId, reference: 'DBL1234' }, { image }), send({ paymentId, reference: 'DBL1234' }, { image })]);
  assert.deepEqual(both.map((r) => r.status), ['fulfilled', 'fulfilled']);
  assert.equal((await db.collection('manual_payments').where('studentId', '==', student.id).get()).size, 1);
});

test('only the teacher and assistants with the permission can review', async () => {
  const { t, uid, send } = await setup();
  const other = await setup();
  const r = await send();
  const confirm = (who) => M.reviewManualPayment(db, who, { paymentId: r.paymentId, action: 'CONFIRM' });
  for (const who of [uid, other.t, await assistant(t, false), await assistant(other.t, true)]) await refuses(confirm(who), 'permission-denied');
  const a = await assistant(t, true);
  await confirm(a);
  const p = await pay(r.paymentId);
  assert.deepEqual([p.status, p.reviewedBy, p.reviewedByRole], ['confirmed', a, 'ASSISTANT']);
});

test('reminder after 12 hours, once in 12 hours; then automatic confirmation that can still be rejected', async () => {
  const { t, student, send } = await setup();
  await assistant(t, true);
  await assistant(t, false);
  const start = Date.now();
  const r = await send({}, { now: start });
  const bells = async () => (await db.collection('staff_notifications').where('teacherId', '==', t).get()).size;
  const tick = (h) => M.manualPaymentsTick(db, {}, start + h * HOUR);
  await tick(11);
  assert.equal(await bells(), 1);
  await tick(12.1);
  assert.equal(await bells(), 2);
  await tick(13);
  assert.equal(await bells(), 2);
  await tick(47);
  assert.equal((await pay(r.paymentId)).status, 'pending_review');
  await tick(48.1);
  let p = await pay(r.paymentId);
  assert.deepEqual([p.status, p.needsReview, Boolean(p.autoConfirmedAt)], ['auto_confirmed', true, true]);
  assert.equal(await access(student), true);
  assert.equal((await charge(student)).status, 'PAID');
  await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'REJECT', reasonCode: 'NOT_RECEIVED' });
  p = await pay(r.paymentId);
  const c = await charge(student);
  assert.deepEqual([p.status, p.needsReview, c.status, c.manualPayment.status], ['rejected', false, 'UNPAID', 'rejected']);
  assert.equal(await access(student), false);
  assert.equal((await db.doc(`tuition_payments/${p.tuitionPaymentId}`).get()).data().status, 'CANCELLED');
  assert.deepEqual((await events(r.paymentId)).map((e) => e[1]), ['pending_review', 'auto_confirmed', 'rejected']);
  assert.equal((await db.collection('mail').get()).size, 0, 'the server sends no email');
});

test('the picture is deleted a month after the transfer, never while it waits, and the payment stays', async () => {
  const { t, uid, bucket, send } = await setup();
  const start = Date.now();
  const DAY = 24 * HOUR;
  const r = await send({ transferredAt: start - DAY }, { now: start });
  await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'CONFIRM' });
  const path = M.receiptPath(t, uid, r.paymentId);
  const before = await pay(r.paymentId);
  await M.manualPaymentsTick(db, { bucket }, start + 28 * DAY);
  assert.equal(bucket.files.has(path), true);
  await M.manualPaymentsTick(db, { bucket }, start + 29 * DAY + HOUR);
  assert.equal(bucket.files.has(path), false);
  const { receiptPath, imageDeleteAt, imageDeletedAt, ...after } = await pay(r.paymentId);
  assert.deepEqual([receiptPath, imageDeleteAt, Boolean(imageDeletedAt)], [null, null, true]);
  for (const k of ['status', 'amount', 'method', 'reference', 'transferredAt', 'tuitionPaymentId', 'imageHash', 'monthKey']) assert.deepEqual(after[k], before[k], k);
  assert.equal((await db.doc(`tuition_payments/${after.tuitionPaymentId}`).get()).data().status, 'ACTIVE');

  // sent late: the month has passed already, but the teacher has not looked at it yet
  const late = await setup();
  const w = await late.send({ transferredAt: start - 40 * DAY }, { now: start });
  const waiting = M.receiptPath(late.t, late.uid, w.paymentId);
  await M.manualPaymentsTick(db, { bucket: late.bucket }, start + HOUR);
  assert.equal(late.bucket.files.has(waiting), true);
  await M.reviewManualPayment(db, late.t, { paymentId: w.paymentId, action: 'REJECT', reasonCode: 'NOT_RECEIVED' });
  await M.manualPaymentsTick(db, { bucket: late.bucket }, start + 2 * HOUR);
  assert.equal(late.bucket.files.has(waiting), false);

  // confirmed by the clock: the teacher can still refuse it, so the picture stays until they have looked
  const auto = await setup();
  const x = await auto.send({ transferredAt: start - 40 * DAY }, { now: start });
  const unseen = M.receiptPath(auto.t, auto.uid, x.paymentId);
  await M.manualPaymentsTick(db, { bucket: auto.bucket }, start + 49 * HOUR);
  assert.deepEqual([(await pay(x.paymentId)).status, auto.bucket.files.has(unseen)], ['auto_confirmed', true]);
  await M.reviewManualPayment(db, auto.t, { paymentId: x.paymentId, action: 'REJECT', reasonCode: 'NOT_RECEIVED' });
  await M.manualPaymentsTick(db, { bucket: auto.bucket }, start + 50 * HOUR);
  assert.equal(auto.bucket.files.has(unseen), false);
});

test('an automatic confirmation can be acknowledged', async () => {
  const { t, send } = await setup();
  const now = Date.now();
  const r = await send({}, { now });
  await M.manualPaymentsTick(db, {}, now + 49 * HOUR);
  await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'ACKNOWLEDGE' });
  const p = await pay(r.paymentId);
  assert.deepEqual([p.status, p.needsReview], ['auto_confirmed', false]);
});

test('money taken by hand while a receipt waits is recorded once', async () => {
  const { t, student, send } = await setup();
  const r = await send();
  await E.payCharge(db, t, { studentId: student.id, monthKey: month, amount: 500, method: 'CASH' });
  await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'CONFIRM' });
  assert.equal((await db.collection('tuition_payments').where('studentId', '==', student.id).get()).size, 1);
  assert.equal((await pay(r.paymentId)).tuitionPaymentId, null);
});

test('cancelling the recorded payment rejects its receipt too', async () => {
  const { t, student, send } = await setup();
  const r = await send();
  await M.reviewManualPayment(db, t, { paymentId: r.paymentId, action: 'CONFIRM' });
  await E.cancelPayment(db, t, { paymentId: (await pay(r.paymentId)).tuitionPaymentId, reason: 'اتسجل بالغلط' });
  assert.equal((await pay(r.paymentId)).status, 'rejected');
  assert.equal(await access(student), false);
});

test('the student page shows the receipt state', () => {
  assert.deepEqual(D.chargeEntry({ status: 'UNPAID', amount: 5, originalAmount: 5, manualPayment: { id: 'p1', status: 'rejected', reason: 'x' } }).review, { id: 'p1', status: 'rejected', reason: 'x' });
  assert.equal('review' in D.chargeEntry({ status: 'UNPAID', amount: 5, originalAmount: 5 }), false);
});

test('the WhatsApp reminder stays off', async () => {
  assert.deepEqual(await M.whatsappReminderHook('t', 1), { sent: false, reason: 'disabled' });
});

// ---------- without an account: the student's code and phone ----------

async function byCode({ studentUid = null } = {}) {
  const x = await setup();
  const tail = uniq('A').toUpperCase().slice(-12);
  const s = { phone: '01012345678', guardianPhone: '01112345678', joinCode: `STU-${tail}`, guardianCode: `PAR-${tail}`, studentUid };
  const id = x.student.id;
  await x.student.update(s);
  await db.doc(`student_codes/${s.joinCode}`).set({ teacherId: x.t, studentId: id });
  await db.doc(`guardian_codes/${s.guardianCode}`).set({ teacherId: x.t, studentId: id });
  const send = (over = {}, body = webp(uniq('img'))) =>
    M.submitPortalReceipt(db, { bucket: x.bucket }, {
      code: s.joinCode, phone: s.phone, monthKey: month, method: 'INSTAPAY', amount: 500, reference: uniq('REF'), transferredAt: Date.now() - HOUR,
      paymentId: uniq('p').padEnd(20, 'x'), image: body.toString('base64'), ...over,
    });
  return { ...x, ...s, id, send };
}

test('by code: the receipt is stored, waits for the teacher, and accepting it pays the month', async () => {
  const x = await byCode();
  const { settings } = await M.portalPaymentMethods(db, { code: x.joinCode, phone: x.phone });
  assert.deepEqual([settings.instapay, settings.wallets.length], ['karim@instapay', 1]);
  const r = await x.send();
  const p = await pay(r.paymentId);
  assert.deepEqual([p.status, p.needsReview, p.studentUid, p.studentName], ['pending_review', true, null, 'أحمد علي']);
  assert.equal(p.receiptPath, `receipts/${x.t}/code-${x.id}/${r.paymentId}.webp`);
  assert.equal(x.bucket.files.get(p.receiptPath).type, 'image/webp');
  assert.equal(await access(x.student), true);
  assert.equal((await x.send({ paymentId: r.paymentId })).already, true, 'the same receipt sent twice is one receipt');
  await refuses(x.send(), 'already-exists');
  assert.equal(x.bucket.files.size, 1, 'the refused picture is removed');
  await M.reviewManualPayment(db, x.t, { paymentId: r.paymentId, action: 'CONFIRM' });
  assert.equal((await charge(x.student)).status, 'PAID');
});

test('by code: a rejected transfer can be sent again, also after an account was linked', async () => {
  const x = await byCode();
  const reference = uniq('IP');
  const first = await x.send({ reference });
  await M.reviewManualPayment(db, x.t, { paymentId: first.paymentId, action: 'REJECT', reasonCode: 'UNCLEAR' });
  const uid = uniq('u');
  await x.student.update({ studentUid: uid });
  const again = await x.send({ reference });
  assert.deepEqual([(await pay(again.paymentId)).studentUid, (await pay(again.paymentId)).afterRejection], [uid, true]);
});

test('by code: wrong phone, a parent, a stopped student and a bad picture are refused and store nothing', async () => {
  const x = await byCode();
  await refuses(x.send({ phone: '01099999999' }), 'permission-denied');
  await refuses(x.send({ code: x.guardianCode, phone: x.guardianPhone }), 'permission-denied');
  await refuses(M.portalPaymentMethods(db, { code: x.guardianCode, phone: x.guardianPhone }), 'permission-denied');
  await refuses(M.portalPaymentMethods(db, {}), 'permission-denied');
  await refuses(x.send({ image: '' }), 'invalid-argument');
  await refuses(x.send({ image: Buffer.from('not a picture at all, just text').toString('base64') }), 'invalid-argument');
  await refuses(x.send({}, webp('gps', 'EXIF')), 'invalid-argument');
  await refuses(x.send({}, webp('x'.repeat(501 * 1024))), 'invalid-argument');
  await refuses(x.send({ amount: 400 }), 'invalid-argument');
  await x.student.update({ status: 'INACTIVE' });
  await refuses(x.send(), 'failed-precondition');
  assert.equal(x.bucket.files.size, 0);
});

test('by code: five receipts a day', async () => {
  const x = await byCode();
  for (let i = 0; i < M.MAX_PER_DAY; i++) {
    const r = await x.send();
    await M.reviewManualPayment(db, x.t, { paymentId: r.paymentId, action: 'REJECT', reasonCode: 'UNCLEAR' });
  }
  const kept = x.bucket.files.size;
  await refuses(x.send(), 'resource-exhausted');
  assert.equal(x.bucket.files.size, kept);
});
