'use strict';
/** Active students, the monthly close, disputes and admin alerts. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const E = require('../enrollment');
const A = require('../activeStudents');
const B = require('../billing');

let db;
before(() => {
  // a database of its own per run: closeMonth() works on every teacher in it
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), `billing-${process.pid}-${Date.now()}`);
});

let n = 0;
const uniq = (p) => `${p}${process.pid}x${++n}`;
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));
const NOV = new Date('2026-11-10T10:00:00Z');
const CLOSE = Date.parse('2026-12-01T01:00:00Z'); // 03:00 Cairo
const DAY = 86_400_000;

async function teacher({ createdAt = '2026-01-01T00:00:00Z', ...extra } = {}) {
  const t = uniq('t');
  await db.doc(`teacher_workspaces/${uniq('w')}`).set({ ownerUid: t, teacherName: `مدرس ${t}`, createdAt: Timestamp.fromDate(new Date(createdAt)), ...extra });
  return t;
}
const active = (t, s, type = 'ATTENDANCE', now = NOV) => A.record(db, { teacherId: t, studentId: s, studentName: `طالب ${s}`, type }, now);
const invoice = async (t, m = '2026-11') => (await db.doc(`billing_invoices/${t}_${m}`).get()).data();
const alerts = async (t) => (await db.collection('billing_alerts').where('teacherId', '==', t).get()).docs.map((d) => d.data().kind).sort();
async function owner() {
  const uid = uniq('owner');
  await db.doc(`platform_owners/${uid}`).set({ active: true });
  return uid;
}

test('a student counts once a month whatever they do, on the Cairo calendar', async () => {
  const t = await teacher();
  assert.equal(await active(t, 's1'), true);
  A._seen.clear();
  assert.equal(await active(t, 's1'), false, 'repeating it changes nothing');
  assert.equal(await active(t, 's1', 'EXAM'), true);
  await Promise.all([active(t, 's2'), active(t, 's2', 'LOGIN')]);
  assert.equal((await A.countRef(db, t, '2026-11').get()).data().activeCount, 2);
  await active(t, 's3', 'LOGIN', new Date('2026-11-30T22:30:00Z')); // already December in Cairo
  assert.equal((await A.countRef(db, t, '2026-12').get()).data().activeCount, 1);
  assert.equal(await active(t, 's1', 'SOMETHING'), false);
});

test('attendance counts only for students who came, in the month of the class', async () => {
  const t = await teacher();
  const month = E.currentMonthKey();
  const row = (studentId, status, source) => ({ teacherId: t, studentId, studentName: 'x', status, dateKey: `${month}-01`, ...(source ? { source } : {}) });
  await A.followAttendance(db, row('p', 'PRESENT'));
  await A.followAttendance(db, row('l', 'LATE'));
  await A.followAttendance(db, row('a', 'ABSENT'));
  await A.followAttendance(db, null);
  assert.equal((await A.countRef(db, t, month).get()).data().activeCount, 2);
});

test('a deleted student stays counted, and the deletion says who did it', async () => {
  const t = await teacher();
  const ref = db.collection('students').doc(uniq('stu'));
  const doc = { teacherId: t, teacherName: 'x', fullName: 'منى', groupName: 'السبت', monthlyFee: 100, currency: 'ج.م', status: 'ACTIVE', isDeleted: false, studentUid: null };
  await ref.set(doc);
  await E.reconcileStudent(db, ref.id, null, doc);
  await active(t, ref.id);
  await refuses(E.removeStudent(db, uniq('stranger'), { studentId: ref.id }), 'permission-denied');
  await E.removeStudent(db, t, { studentId: ref.id });
  assert.equal((await ref.get()).data().isDeleted, true);
  const log = (await db.collection('activity_log').where('teacherId', '==', t).get()).docs.map((d) => d.data()).filter((l) => l.type === 'STUDENT_REMOVED');
  assert.deepEqual(log.map((l) => [l.actorUid, l.actorRole, l.studentId]), [[t, 'TEACHER', ref.id]]);
  assert.equal((await A.activityRef(db, t, '2026-11', ref.id).get()).exists, true);
});

test('month end: snapshot, invoice, free period, disputes, payment and alerts', async () => {
  const paying = await teacher();
  const fresh = await teacher({ createdAt: '2026-10-20T00:00:00Z' });
  const demo = await teacher({ isDemo: true });
  for (let i = 0; i < 6; i++) await active(paying, `p${i}`, i ? 'ATTENDANCE' : 'LOGIN');
  await db.doc(`teacher_payment_settings/${paying}`).set({ teacherId: paying });
  await active(fresh, 'f1');
  await active(demo, 'd1');
  for (let i = 0; i < 6; i++) {
    await db.collection('activity_log').add({ teacherId: paying, type: 'STUDENT_REMOVED', studentId: `p${i}`, createdAt: Timestamp.fromDate(new Date('2026-11-28T12:00:00Z')) });
    await db.collection('activity_log').add({ teacherId: fresh, type: 'STUDENT_REMOVED', studentId: `q${i}`, createdAt: Timestamp.fromDate(new Date('2026-11-20T12:00:00Z')) });
  }

  const r = await B.closeMonth(db, {}, CLOSE);
  assert.deepEqual([r.monthKey, r.free, r.failed], ['2026-11', 1, 0]); // the teachers of the tests above are closed too
  const i = await invoice(paying);
  assert.deepEqual([i.status, i.activeCount, i.amount, i.disputeUntil.toMillis() - CLOSE], ['OPEN', 6, 60, 3 * DAY]);
  assert.deepEqual([(await invoice(fresh)).status, (await invoice(fresh)).amount], ['FREE', 0]);
  assert.equal(await invoice(demo), undefined);
  const snap = (await db.doc(`billing_snapshots/${paying}_2026-11`).get()).data();
  assert.deepEqual(snap.students.find((s) => s.studentId === 'p0').reasons, ['LOGIN']);

  // six active and none paid; six deleted in the last days. The other teacher deleted earlier in the month.
  assert.deepEqual(await alerts(paying), ['ACTIVITY_OVER_PAYMENTS', 'MASS_REMOVAL']);
  assert.deepEqual(await alerts(fresh), ['NO_PAYMENT_SETTINGS']);

  // again, with something new in the closed month: the snapshot and invoice do not move
  await active(paying, 'late1');
  assert.equal((await B.closeMonth(db, {}, CLOSE + 1000)).invoices, 0);
  assert.equal((await invoice(paying)).activeCount, 6);

  const dispute = (over, who = paying, now = CLOSE + DAY) => B.openBillingDispute(db, who, { monthKey: '2026-11', studentId: 'p1', reason: 'الطالب ما حضرش خالص', ...over }, now);
  await refuses(dispute({}, fresh), 'failed-precondition');
  await refuses(dispute({ studentId: 'nobody' }), 'not-found');
  await refuses(dispute({ reason: '' }), 'invalid-argument');
  await refuses(dispute({}, paying, CLOSE + 4 * DAY), 'failed-precondition');
  await dispute();
  await refuses(dispute(), 'already-exists');
  await dispute({ studentId: 'p2' });
  assert.equal((await invoice(paying)).openDisputes, 2);

  const admin = await owner();
  const id = `${paying}_2026-11`;
  await refuses(B.resolveBillingDispute(db, paying, { disputeId: `${id}_p1`, accept: true, note: 'تمام' }), 'permission-denied');
  await refuses(B.markInvoicePaid(db, paying, { invoiceId: id, method: 'CASH' }), 'permission-denied');
  await refuses(B.markInvoicePaid(db, admin, { invoiceId: id, method: 'CASH' }), 'failed-precondition');
  await B.resolveBillingDispute(db, admin, { disputeId: `${id}_p1`, accept: true, note: 'اتراجع' });
  await refuses(B.resolveBillingDispute(db, admin, { disputeId: `${id}_p1`, accept: true, note: 'اتراجع' }), 'failed-precondition');
  await B.resolveBillingDispute(db, admin, { disputeId: `${id}_p2`, accept: false, note: 'حضر يوم 10' });
  const after = await invoice(paying);
  assert.deepEqual([after.billedCount, after.amount, after.openDisputes, after.activeCount], [5, 50, 0, 6]);
  await B.markInvoicePaid(db, admin, { invoiceId: id, method: 'WALLET' });
  assert.equal((await db.doc(`platform_payments/inv_${id}`).get()).data().amount, 50);
  await refuses(B.markInvoicePaid(db, admin, { invoiceId: id, method: 'WALLET' }), 'failed-precondition');
  const log = (await db.collection(`billing_invoices/${id}/events`).get()).docs.map((d) => d.data().type).sort();
  assert.deepEqual(log, ['DISPUTE_ACCEPTED', 'DISPUTE_OPENED', 'DISPUTE_OPENED', 'DISPUTE_REJECTED', 'ISSUED', 'PAID']);

  // rejecting a payment after the close does not change the closed month
  assert.equal(await A.dropPayment(db, { teacherId: paying, studentId: 'p0', refId: 'x', monthKey: '2026-11' }), false);
  await B.markBillingAlertSeen(db, admin, { alertId: `${paying}_2026-11_MASS_REMOVAL` });
  assert.equal((await db.doc(`billing_alerts/${paying}_2026-11_MASS_REMOVAL`).get()).data().status, 'SEEN');
});

test('Cairo midnight in summer and winter time, and the months around a new year', () => {
  assert.equal(new Date(B.cairoMidnight('2026-07-01')).toISOString(), '2026-06-30T21:00:00.000Z');
  assert.equal(new Date(B.cairoMidnight('2026-12-01')).toISOString(), '2026-11-30T22:00:00.000Z');
  assert.equal(B.previousMonth('2027-01'), '2026-12');
});
