'use strict';
/** Groups, full payments, invitations and parents, on the Firestore emulator (127.0.0.1:8086). */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const E = require('../enrollment');
const M = require('../magicLinks');
const D = require('../dashboards');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'enrollment-unit');
});

let n = 0;
const uniq = (p) => `${p}${process.pid}x${Date.now()}x${++n}`;
const month = E.currentMonthKey();

/** A record as the teacher app writes it, followed by what the trigger does. */
async function addStudent(teacherId, { group = 'السبت', fee = 500, ...extra } = {}) {
  const ref = db.collection('students').doc(uniq('stu'));
  const doc = { teacherId, teacherName: 'أ. كريم', subject: 'رياضيات', fullName: 'أحمد علي', groupName: group, monthlyFee: fee, currency: 'ج.م', status: 'ACTIVE', isDeleted: false, studentUid: null, joinCode: uniq('STU-'), ...extra };
  await ref.set(doc);
  await E.reconcileStudent(db, ref.id, null, doc);
  return ref;
}
/** Applies a change to a record, then runs the trigger with the real before/after. */
async function withTrigger(ref, change) {
  const before = (await ref.get()).data();
  const result = await change();
  const after = (await ref.get()).data();
  await E.reconcileStudent(db, ref.id, before, after);
  await D.syncDashboard(db, ref.id, before, after);
  return result;
}
const charge = async (ref) => (await E.chargeRef(db, ref.id, month).get()).data();
const chargesOf = async (ref) => (await db.collection('subscriptions').where('studentId', '==', ref.id).get()).docs.map((d) => d.data());
const receiptsOf = async (t) => (await db.collection('tuition_receipts').where('teacherId', '==', t).get()).size;
const join = (t, s, groupName) => withTrigger(s, () => E.addStudentToGroup(db, t, { studentId: s.id, groupName }));
const move = (t, s, from, toGroupName) => withTrigger(s, () => E.transferStudentGroup(db, t, { studentId: s.id, fromGroupId: E.groupIdFor(t, from), toGroupName }));
const payFull = (t, s, amount) => E.payCharge(db, t, { studentId: s.id, monthKey: month, amount, method: 'CASH' });
const member = async (ref, t, name) => (await E.memberRef(db, ref.id, E.groupIdFor(t, name)).get()).data();
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));

test('a new record gets its group, membership and first unpaid charge once', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  await E.reconcileStudent(db, s.id, null, (await s.get()).data());
  assert.deepEqual((await s.get()).data().groupNames, ['السبت']);
  assert.equal((await member(s, t, 'السبت')).status, 'ACTIVE');
  const c = await charge(s);
  assert.deepEqual([c.status, c.originalAmount, c.amount, c.paidAmount], ['UNPAID', 500, 500, 0]);
});

test('500 with a discount of 100: only exactly 400 is accepted, with a unique receipt', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  const pay = (amount, extra) => E.payCharge(db, t, { studentId: s.id, monthKey: month, amount, method: 'CASH', ...extra });
  await E.setChargeDiscount(db, t, { studentId: s.id, monthKey: month, discount: 100, reason: 'أخوات' });
  assert.deepEqual([(await charge(s)).amount, (await charge(s)).status], [400, 'UNPAID']);
  for (const wrong of [200, 399.99, 500, 0, -400, '400', NaN]) await refuses(pay(wrong), 'invalid-argument');
  await refuses(pay(400, { method: 'BARTER' }), 'invalid-argument');
  await refuses(pay(400, { paidDate: '2999-01-01' }), 'invalid-argument');
  const both = await Promise.allSettled([pay(400), pay(400)]);
  assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1, 'a double click pays once');
  const c = await charge(s);
  assert.deepEqual([c.status, c.paidAmount, c.originalAmount, c.discount], ['PAID', 400, 500, 100]);
  const receipt = (await db.doc(`tuition_receipts/${c.receiptNumber}`).get()).data();
  assert.deepEqual([receipt.amount, receipt.originalAmount, receipt.discount, receipt.paymentId], [400, 500, 100, c.paymentId]);
  await refuses(E.setChargeDiscount(db, t, { studentId: s.id, monthKey: month, discount: 0 }), 'failed-precondition');
  const other = await addStudent(t);
  const r2 = await E.payCharge(db, t, { studentId: other.id, monthKey: month, amount: 500, method: 'WALLET' });
  assert.notEqual(r2.receiptNumber, c.receiptNumber);
});

test('cancelling needs a reason, restores UNPAID and keeps the cancelled payment on file', async () => {
  const t = uniq('t');
  const s = await addStudent(t, { fee: 300 });
  const paid = await E.payCharge(db, t, { studentId: s.id, monthKey: month, amount: 300, method: 'CASH' });
  await refuses(E.cancelPayment(db, t, { paymentId: paid.paymentId, reason: ' ' }), 'invalid-argument');
  await refuses(E.cancelPayment(db, uniq('stranger'), { paymentId: paid.paymentId, reason: 'غلط في الطالب' }), 'permission-denied');
  await E.cancelPayment(db, t, { paymentId: paid.paymentId, reason: 'غلط في الطالب' });
  assert.deepEqual([(await charge(s)).status, (await charge(s)).paidAmount, (await charge(s)).receiptNumber], ['UNPAID', 0, null]);
  assert.equal((await db.doc(`tuition_payments/${paid.paymentId}`).get()).data().cancelReason, 'غلط في الطالب');
  assert.equal((await db.doc(`tuition_receipts/${paid.receiptNumber}`).get()).data().status, 'CANCELLED');
  await refuses(E.cancelPayment(db, t, { paymentId: paid.paymentId, reason: 'مرة تانية' }), 'failed-precondition');
  const again = await E.payCharge(db, t, { studentId: s.id, monthKey: month, amount: 300, method: 'CASH' });
  assert.notEqual(again.receiptNumber, paid.receiptNumber);
  assert.equal((await db.doc(`workspace_summaries/${t}`).get()).data().paidByMonth[month], 300);
});

test('A. three groups with one teacher: one charge of 500, one fee, no money written by joining', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  await join(t, s, ' التلات ');
  assert.equal((await join(t, s, 'التلات')).already, true);
  await join(t, s, 'مراجعة');
  const d = (await s.get()).data();
  assert.deepEqual([d.groupNames, d.monthlyFee], [['السبت', 'التلات', 'مراجعة'], 500]);
  const all = await chargesOf(s);
  assert.deepEqual(all.map((c) => [c.kind, c.amount, c.status]), [['MONTHLY', 500, 'UNPAID']]);
  assert.equal((await db.collection('students').where('teacherId', '==', t).get()).size, 1);
  assert.equal((await db.doc(`workspace_summaries/${t}`).get()).exists, false, 'expected income is not touched');
  // an extra fee sent by an old page is ignored
  await withTrigger(s, () => E.addStudentToGroup(db, t, { studentId: s.id, groupName: 'رابعة', extraFee: 200 }));
  assert.deepEqual([(await s.get()).data().monthlyFee, (await chargesOf(s)).length], [500, 1]);
});

test('B. paid 500, then moved and joined another group: still paid, same receipt, nothing new', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  const paid = await payFull(t, s, 500);
  await move(t, s, 'السبت', 'الخميس');
  await join(t, s, 'التلات');
  const all = await chargesOf(s);
  assert.deepEqual(all.map((c) => [c.status, c.paidAmount, c.receiptNumber]), [['PAID', 500, paid.receiptNumber]]);
  assert.equal(await receiptsOf(t), 1);
  assert.equal((await db.doc(`tuition_payments/${paid.paymentId}`).get()).data().status, 'ACTIVE');
  assert.equal(await E.hasAccessFor(db, s.id, month), true);
  assert.equal((await db.doc(`workspace_summaries/${t}`).get()).data().paidByMonth[month], 500, 'collected once');
});

test('C. an unpaid student who moves stays unpaid with the same amount', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  await move(t, s, 'السبت', 'الخميس');
  assert.deepEqual((await chargesOf(s)).map((c) => [c.status, c.amount]), [['UNPAID', 500]]);
  assert.equal(await E.hasAccessFor(db, s.id, month), false);
  assert.equal(await receiptsOf(t), 0);
});

test('D. leaving one group and keeping another changes neither the fee nor the charge', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  await join(t, s, 'التلات');
  await withTrigger(s, () => E.removeStudentFromGroup(db, t, { studentId: s.id, groupId: E.groupIdFor(t, 'السبت') }));
  const d = (await s.get()).data();
  assert.deepEqual([d.groupNames, d.monthlyFee, (await member(s, t, 'السبت')).status], [['التلات'], 500, 'ENDED']);
  assert.deepEqual((await chargesOf(s)).map((c) => [c.status, c.amount]), [['UNPAID', 500]]);
});

test('E. two teachers, 500 and 300: each has a separate charge, payment and total', async () => {
  const [ahmed, mohamed] = [uniq('t'), uniq('t')];
  const a = await addStudent(ahmed, { studentUid: 'same' });
  const m = await addStudent(mohamed, { fee: 300, studentUid: 'same' });
  await payFull(ahmed, a, 500);
  assert.deepEqual([(await charge(a)).status, (await charge(m)).status, (await charge(m)).amount], ['PAID', 'UNPAID', 300]);
  await refuses(payFull(ahmed, m, 300), 'permission-denied');
  await payFull(mohamed, m, 300);
  const total = async (t) => (await db.doc(`workspace_summaries/${t}`).get()).data().paidByMonth[month];
  assert.deepEqual([await total(ahmed), await total(mohamed)], [500, 300]);
});

test('I. next month is issued once per student and teacher, whatever the groups', async () => {
  const [t1, t2] = [uniq('t'), uniq('t')];
  for (const t of [t1, t2]) await db.collection('teacher_workspaces').doc(uniq('w')).set({ ownerUid: t, status: 'ACTIVE' });
  const a = await addStudent(t1);
  const b = await addStudent(t2, { fee: 300 });
  await join(t1, a, 'التلات');
  await join(t1, a, 'مراجعة');
  await E.issueMonthlyCharges(db, '2031-02');
  await E.issueMonthlyCharges(db, '2031-02');
  const next = async (s) => (await chargesOf(s)).filter((c) => c.monthKey === '2031-02').map((c) => c.amount);
  assert.deepEqual([await next(a), await next(b)], [[500], [300]]);
});

test('J. attendance and grades stay with the group they were recorded in after a move', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  const sat = E.groupIdFor(t, 'السبت');
  const att = db.doc(`attendance/${E.attendanceId(s.id, '2026-12-20', sat)}`);
  const grade = db.collection('exam_results').doc(uniq('e'));
  await att.set({ teacherId: t, studentId: s.id, dateKey: '2026-12-20', groupId: sat, groupName: 'السبت', status: 'PRESENT' });
  await grade.set({ teacherId: t, studentId: s.id, groupName: 'السبت', examTitle: 'أول', score: 9, maxScore: 10 });
  await move(t, s, 'السبت', 'الخميس');
  assert.deepEqual([(await att.get()).data().groupName, (await grade.get()).data().groupName], ['السبت', 'السبت']);
  assert.notEqual(E.attendanceId(s.id, '2026-12-20', E.groupIdFor(t, 'الخميس')), att.id, 'the new group has its own entry');
});

test('the fee changes only by its own action: an unpaid month follows, a paid one is closed', async () => {
  const t = uniq('t');
  const helper = uniq('helper');
  await db.doc(`staff_access/${helper}`).set({ teacherId: t, active: true, canManageStudents: true, canManageSubscriptions: false });
  const s = await addStudent(t);
  const set = (uid, monthlyFee) => withTrigger(s, () => E.setMonthlyFee(db, uid, { studentId: s.id, monthlyFee }));
  await refuses(E.setMonthlyFee(db, helper, { studentId: s.id, monthlyFee: 1 }), 'permission-denied');
  for (const bad of ['', null, -1, 'abc']) await refuses(E.setMonthlyFee(db, t, { studentId: s.id, monthlyFee: bad }), 'invalid-argument');
  await E.setChargeDiscount(db, t, { studentId: s.id, monthKey: month, discount: 100, reason: 'أخوات' });
  assert.deepEqual(await set(t, 600), { ok: true, monthlyFee: 600, previousFee: 500, monthPaid: false });
  assert.deepEqual([(await charge(s)).originalAmount, (await charge(s)).discount, (await charge(s)).amount], [600, 100, 500]);
  await payFull(t, s, 500);
  assert.equal((await set(t, 700)).monthPaid, true);
  assert.deepEqual([(await charge(s)).amount, (await charge(s)).status, (await s.get()).data().monthlyFee], [500, 'PAID', 700]);
  assert.equal((await db.doc(`workspace_summaries/${t}`).get()).data().totalExpectedMonthlyFee, 200);
});

test('old EXTRA_GROUP data: unpaid is retired, paid is kept, unclear fees are left for review; running again changes nothing', async () => {
  const { migrateExtraGroup } = require('../../scripts/migrate-extra-group.cjs');
  /** A record as the earlier design left it: a fee of 500, then a second group for 200 more. */
  const old = async ({ paid = false, fee = 700 } = {}) => {
    const t = uniq('t');
    const s = await addStudent(t);
    await join(t, s, 'التلات');
    const g = E.groupIdFor(t, 'التلات');
    await s.update({ monthlyFee: fee });
    await E.memberRef(db, s.id, g).update({ fee: 200 });
    const extra = db.doc(`subscriptions/${s.id}_${month}_${g}`);
    await extra.set({ ...(await charge(s)), kind: 'EXTRA_GROUP', groupId: g, groupName: 'التلات', originalAmount: 200, amount: 200, ...(paid ? { status: 'PAID', paidAmount: 200, receiptNumber: 'R-OLD', paymentId: `pay${s.id}` } : {}) });
    if (paid) await db.doc(`tuition_payments/pay${s.id}`).set({ studentId: s.id, teacherId: t, chargeId: extra.id, amount: 200, status: 'ACTIVE', receiptNumber: 'R-OLD' });
    return { t, s, extra, mine: (r, k) => r[k].filter((x) => x.studentId === s.id).map((x) => x.action || x.reason) };
  };
  const [unpaid, paid, unclear] = [await old(), await old({ paid: true }), await old({ fee: 900 })];
  const later = await old();
  const extraMonth = '2026-01'; // the group joined in an earlier month, and this month was issued at 700
  await later.extra.update({ monthKey: extraMonth });
  await db.doc(`subscriptions/${later.s.id}_${extraMonth}`).set({ ...(await charge(later.s)), monthKey: extraMonth });
  await E.chargeRef(db, later.s.id, month).update({ originalAmount: 700, amount: 700 });

  const dry = await migrateExtraGroup(db);
  assert.equal(dry.applied, false);
  assert.equal((await unpaid.s.get()).data().monthlyFee, 700, 'a report writes nothing');
  assert.equal((await unpaid.extra.get()).data().isDeleted, undefined);

  const r = await migrateExtraGroup(db, { apply: true });
  assert.deepEqual([unpaid.mine(r, 'done'), unpaid.mine(r, 'review')], [['RETIRED_UNPAID_GROUP_CHARGE', 'FEE_WITHOUT_GROUPS'], []]);
  assert.deepEqual([(await unpaid.s.get()).data().monthlyFee, (await unpaid.extra.get()).data().isDeleted, (await charge(unpaid.s)).amount], [500, true, 500]);
  assert.deepEqual([paid.mine(r, 'done'), paid.mine(r, 'review')], [['FEE_WITHOUT_GROUPS'], ['PAID_GROUP_CHARGE']]);
  assert.deepEqual([(await paid.extra.get()).data().status, (await db.doc(`tuition_payments/pay${paid.s.id}`).get()).data().status], ['PAID', 'ACTIVE']);
  assert.deepEqual([unclear.mine(r, 'review'), (await unclear.s.get()).data().monthlyFee], [['FEE_NEEDS_DECISION'], 900]);
  assert.deepEqual([later.mine(r, 'done').at(-1), (await charge(later.s)).amount], ['CURRENT_MONTH_LOWERED', 500]);

  const again = await migrateExtraGroup(db, { apply: true });
  assert.deepEqual([unpaid, paid, unclear, later].flatMap((x) => x.mine(again, 'done')), []);
  assert.deepEqual([paid.mine(again, 'review'), unclear.mine(again, 'review')], [['PAID_GROUP_CHARGE'], ['FEE_NEEDS_DECISION']]);

  // what the student and the parent see: the unpaid one is gone, the paid receipt stays
  await D.build(db, paid.s.id, (await paid.s.get()).data());
  await D.build(db, unpaid.s.id, (await unpaid.s.get()).data());
  const seen = async (x) => Object.values((await db.doc(`student_dashboards/${x.s.id}`).get()).data().charges).map((c) => [c.extraGroup, c.status]).sort();
  assert.deepEqual([await seen(unpaid), await seen(paid)], [[[false, 'UNPAID']], [[false, 'UNPAID'], [true, 'PAID']]]);
  await refuses(E.payCharge(db, unpaid.t, { chargeId: unpaid.extra.id, amount: 200, method: 'CASH' }), 'invalid-argument');

  const host = process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = 'firestore.googleapis.com:443';
  await assert.rejects(migrateExtraGroup(db, { apply: true }), /emulator only/);
  process.env.FIRESTORE_EMULATOR_HOST = host;
});

test('transfer ends the old membership and keeps it; an old client changing groupName does the same', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  await withTrigger(s, () => E.transferStudentGroup(db, t, { studentId: s.id, fromGroupId: E.groupIdFor(t, 'السبت'), toGroupName: 'الأحد' }));
  assert.deepEqual([(await member(s, t, 'السبت')).status, (await member(s, t, 'السبت')).endReason, (await member(s, t, 'الأحد')).status], ['ENDED', 'TRANSFERRED', 'ACTIVE']);
  await withTrigger(s, () => s.update({ groupName: 'الاتنين' }));
  assert.deepEqual((await s.get()).data().groupNames, ['الاتنين']);
  assert.equal((await member(s, t, 'الأحد')).status, 'ENDED');
  await withTrigger(s, () => s.update({ groupName: 'السبت' }));
  const back = await member(s, t, 'السبت');
  assert.deepEqual([back.status, back.history.length], ['ACTIVE', 1]);
});

test('another teacher and an assistant without the permission are refused', async () => {
  const t = uniq('t');
  const helper = uniq('helper');
  const s = await addStudent(t);
  await db.doc(`staff_access/${helper}`).set({ teacherId: t, active: true, canManageStudents: true, canManageSubscriptions: false });
  const pay = (uid) => E.payCharge(db, uid, { studentId: s.id, monthKey: month, amount: 500, method: 'CASH' });
  await refuses(pay(uniq('t')), 'permission-denied');
  await refuses(pay(helper), 'permission-denied');
  await refuses(pay(null), 'unauthenticated');
  await refuses(E.addStudentToGroup(db, uniq('t'), { studentId: s.id, groupName: 'x' }), 'permission-denied');
  await E.addStudentToGroup(db, helper, { studentId: s.id, groupName: 'التلات' });
});

test('monthly charges are issued once per student', async () => {
  const t = uniq('t');
  await db.collection('teacher_workspaces').doc(uniq('w')).set({ ownerUid: t, status: 'ACTIVE' });
  const s = await addStudent(t);
  await E.issueMonthlyCharges(db, '2031-01');
  await E.issueMonthlyCharges(db, '2031-01');
  assert.equal((await db.collection('subscriptions').where('studentId', '==', s.id).get()).size, 2);
});

test('one student account, two teachers; one parent, two children; nothing is matched by name', async () => {
  const [t1, t2, student, parent] = ['t', 't', 'student', 'parent'].map(uniq);
  const math = await addStudent(t1);
  const physics = await addStudent(t2, { group: 'الأحد' });
  const sister = await addStudent(t1, { fullName: 'سارة علي' });
  const sdk = { Timestamp };
  const invite = async (t, ref, kind = 'Student') => (await M[`create${kind}InviteLink`](db, sdk, t, { studentId: ref.id })).token;

  const token = await invite(t1, math);
  const preview = await M.previewInvite(db, null, { token });
  assert.deepEqual(preview, { kind: 'STUDENT', studentName: 'أحمد علي', teacherName: 'أ. كريم', subject: 'رياضيات', groups: ['السبت'], alreadyLinked: false });
  await withTrigger(math, () => M.redeemStudentInviteLink(db, sdk, student, { token }));
  await withTrigger(physics, async () => M.redeemStudentInviteLink(db, sdk, student, { token: await invite(t2, physics) }));
  assert.equal((await db.collection('student_dashboards').where('studentUid', '==', student).get()).size, 2);
  await refuses(M.redeemStudentInviteLink(db, sdk, student, { token: await invite(t1, sister) }), 'failed-precondition');
  await refuses(M.createStudentInviteLink(db, sdk, t1, { studentId: math.id }), 'failed-precondition');

  const accept = async (t, ref, extra) => withTrigger(ref, async () => M.redeemGuardianInviteLink(db, sdk, parent, { token: await invite(t, ref, 'Guardian'), ...extra }));
  assert.equal((await accept(t1, math)).childId, math.id);
  assert.equal((await accept(t2, physics)).childId, math.id, 'same student account means same child');
  assert.equal((await accept(t1, sister)).childId, sister.id, 'another record is another child unless the parent says otherwise');
  assert.equal((await db.collection('student_dashboards').where('guardianUids', 'array-contains', parent).get()).size, 3);
  await refuses(M.redeemStudentInviteLink(db, sdk, parent, { token: await invite(t1, sister) }), 'failed-precondition');

  const agenda = await D.getStudentAgenda(db, parent, { studentId: math.id });
  assert.deepEqual(agenda, { studentCode: '', schedule: [], materials: [], changes: [], messages: [] });
  await refuses(D.getStudentAgenda(db, uniq('stranger'), { studentId: math.id }), 'permission-denied');

  await withTrigger(math, () => M.unlinkAccount(db, sdk, t1, { studentId: math.id, kind: 'GUARDIAN' }));
  assert.equal((await db.collection('student_dashboards').where('guardianUids', 'array-contains', parent).get()).size, 2);
  assert.equal((await db.doc(`guardian_students/${parent}_${math.id}`).get()).data().status, 'ENDED');
});

test('the dashboard follows charges and attendance of both groups', async () => {
  const t = uniq('t');
  const s = await addStudent(t);
  await withTrigger(s, () => s.update({ studentUid: 'u1' }));
  const student = (await s.get()).data();
  await E.payCharge(db, t, { studentId: s.id, monthKey: month, amount: 500, method: 'CASH' });
  await D.patchDashboard(db, s.id, student, 'charges', `${s.id}_${month}`, D.chargeEntry(await charge(s)));
  await D.patchDashboard(db, s.id, student, 'attendance', `${s.id}_2026-12-20_gabc`, D.attendanceEntry({ dateKey: '2026-12-20', groupName: 'السبت', status: 'PRESENT' }));
  const d = (await db.doc(`student_dashboards/${s.id}`).get()).data();
  assert.equal(d.charges[month].status, 'PAID');
  assert.match(d.charges[month].receiptNumber, /^R-/);
  assert.equal(d.attendance['2026-12-20_gabc'].groupName, 'السبت');
});

test('changing the fee of a stopped student makes no debt; the month is charged when they come back', async () => {
  const t = uniq('t');
  const s = await addStudent(t, { status: 'INACTIVE' });
  assert.equal(await charge(s), undefined);
  await withTrigger(s, () => s.update({ monthlyFee: 300 }));
  assert.equal(await charge(s), undefined);
  await withTrigger(s, () => s.update({ status: 'ACTIVE' }));
  assert.equal((await charge(s)).amount, 300);
});

test('homework: the newest is shown even when the teacher has more than fits', async () => {
  const t = uniq('t');
  const s = await addStudent(t, { studentUid: uniq('u') });
  const { studentUid } = (await s.get()).data();
  await D.syncDashboard(db, s.id, null, (await s.get()).data());
  const batch = db.batch();
  for (let i = 0; i < 70; i++) batch.set(db.collection('study_materials').doc(), { teacherId: t, groupName: 'السبت', title: `m${i}`, materialType: 'HOMEWORK', createdAt: new Date(1_700_000_000_000 + i * 1000) });
  await batch.commit();
  const { materials } = await D.getStudentAgenda(db, studentUid, { studentId: s.id });
  assert.deepEqual([materials.length, materials[0].title, materials[59].title], [60, 'm69', 'm10']);
});
