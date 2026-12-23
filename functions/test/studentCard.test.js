'use strict';
/** Permanent card, stopped students, single-class changes and the activity log, on the Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const E = require('../enrollment');
const M = require('../magicLinks');
const D = require('../dashboards');
const C = require('../cards');
const S = require('../sessions');
const A = require('../activity');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'cards-unit');
});
let n = 0;
const uniq = (p) => `${p}${process.pid}x${Date.now()}x${++n}`;
const month = E.currentMonthKey();
const read = async (ref) => (await ref.get()).data();
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));

/** What the trigger does after a write, repeated until nothing changes, as in production. */
async function settle(ref, before) {
  for (let i = 0; i < 6; i++) {
    const after = await read(ref);
    if (JSON.stringify(before) === JSON.stringify(after)) return after;
    await E.reconcileStudent(db, ref.id, before, after);
    await D.syncDashboard(db, ref.id, before, after);
    before = after;
  }
  return read(ref);
}
async function add(teacherId, extra = {}) {
  const ref = db.collection('students').doc(uniq('stu'));
  await ref.set({ teacherId, teacherName: 'أ. كريم', subject: 'رياضيات', fullName: 'أحمد علي', gradeLevel: 'الصف الأول الثانوي', groupName: 'السبت', monthlyFee: 500, currency: 'ج.م', status: 'ACTIVE', joinCode: uniq('STU-'), createdAt: Timestamp.now(), ...extra });
  await settle(ref, null);
  return ref;
}
async function change(ref, work) {
  const before = await read(ref);
  const r = await work();
  await settle(ref, before);
  return r;
}
const link = (ref, uid) => change(ref, () => ref.update({ studentUid: uid }));
const card = async (ref) => (await read(ref)).cardId;
const opens = async (teacherId, id) =>
  (await db.collection('students').where('teacherId', '==', teacherId).where('cardIds', 'array-contains', id).get()).docs.filter((d) => d.data().isDeleted !== true).map((d) => d.id);

test('A: an account that is not enrolled has no card', async () => {
  const uid = uniq('acc');
  await db.doc(`users/${uid}`).set({ accountMode: 'STUDENT' });
  assert.equal((await db.collection('students').where('studentUid', '==', uid).get()).size, 0);
  assert.equal(JSON.stringify(await read(db.doc(`users/${uid}`))).includes('NX-'), false);
});

test('B, C, J: every enrolled record gets its own valid number, also with the same name and phone', async () => {
  const t = uniq('t');
  const [a, b] = [await add(t, { phone: '01000000001' }), await add(t, { phone: '01000000001' })];
  for (const r of [a, b]) {
    const s = await read(r);
    assert.match(s.cardId, C.CARD_ID);
    assert.equal(s.cardId, C.cardIdFor(r.id));
    assert.deepEqual(s.cardIds, [s.cardId]);
  }
  assert.notEqual(await card(a), await card(b));
});

test('D, G, H, I: linking, groups, moving, name, grade and teacher data never change the number', async () => {
  const t = uniq('t');
  const s = await add(t);
  const first = await card(s);
  await link(s, uniq('acc'));
  assert.equal(await card(s), first);
  await change(s, () => E.addStudentToGroup(db, t, { studentId: s.id, groupName: 'الأحد' }));
  await change(s, () => E.addStudentToGroup(db, t, { studentId: s.id, groupName: 'الاثنين' }));
  await change(s, () => E.transferStudentGroup(db, t, { studentId: s.id, fromGroupId: E.groupIdFor(t, 'السبت'), toGroupName: 'الخميس' }));
  await change(s, () => s.update({ fullName: 'أحمد علي محمود', gradeLevel: 'الصف الثاني الثانوي', subject: 'فيزياء' }));
  assert.equal(await card(s), first);
  assert.deepEqual((await read(s)).groupNames, ['الخميس', 'الأحد', 'الاثنين']);
  const dash = await read(db.doc(`student_dashboards/${s.id}`));
  assert.deepEqual([dash.cardId, dash.studentName, dash.gradeLevel], [first, 'أحمد علي محمود', 'الصف الثاني الثانوي']);
});

test('E, F: one card with ten teachers, then an eleventh; stopping at one leaves the others alone', async () => {
  const uid = uniq('acc');
  const teachers = Array.from({ length: 10 }, () => uniq('t'));
  const records = [];
  for (const t of teachers) records.push(await add(t, { studentUid: uid }));
  const first = await card(records[0]);
  teachers.push(uniq('t'));
  records.push(await add(teachers[10], { studentUid: uid }));
  for (let i = 0; i < 11; i++) {
    assert.equal(await card(records[i]), first);
    assert.deepEqual(await opens(teachers[i], first), [records[i].id]);
  }
  const charges = await db.collection('subscriptions').where('studentId', 'in', records.map((r) => r.id)).get();
  assert.equal(charges.size, 11, 'one charge per teacher');
  await change(records[3], () => E.setStudentStatus(db, teachers[3], { studentId: records[3].id, active: false }));
  await change(records[4], () => records[4].update({ isDeleted: true, status: 'INACTIVE' }));
  for (const i of [0, 3, 10]) assert.equal(await card(records[i]), first);
  assert.equal((await read(records[5])).status, 'ACTIVE');
  const later = await add(uniq('t'), { studentUid: uid });
  assert.equal(await card(later), first, 'a new teacher after stopping still uses the same card');
});

test('two cards printed before linking both stay valid with both teachers', async () => {
  const [t1, t2] = [uniq('t'), uniq('t')];
  const [a, b] = [await add(t1), await add(t2)];
  const [ca, cb] = [await card(a), await card(b)];
  assert.notEqual(ca, cb, 'not assumed to be one person');
  const uid = uniq('acc');
  await link(a, uid);
  await link(b, uid);
  assert.equal(await card(b), ca);
  assert.equal(await card(a), ca);
  for (const id of [ca, cb]) {
    assert.deepEqual(await opens(t1, id), [a.id]);
    assert.deepEqual(await opens(t2, id), [b.id]);
  }
});

test('N: a card of the old formats leads to the same number', async () => {
  const [t1, t2] = [uniq('t'), uniq('t')];
  const [a, b] = [await add(t1), await add(t2)];
  const uid = uniq('acc');
  await link(b, uid);
  await link(a, uid);
  // v1 carries the record id: its number is derived from it, so an old card opens the student with every linked teacher
  assert.deepEqual(await opens(t2, C.cardIdFor(a.id)), [b.id]);
  // a record saved before cards existed gets its number on its next write, and a second run changes nothing
  const old = db.collection('students').doc(uniq('old'));
  await old.set({ teacherId: t1, fullName: 'قديم', groupName: 'السبت', groupNames: ['السبت'], groupIds: [E.groupIdFor(t1, 'السبت')], monthlyFee: 0, status: 'ACTIVE', joinCode: 'STU-OLD' });
  const before = await read(old);
  await C.syncCard(db, old.id);
  assert.equal(await card(old), C.cardIdFor(old.id));
  assert.equal((await C.syncCard(db, old.id)).written, 0);
  assert.equal(before.cardId, undefined);
});

test('a wrong account is detached: the record gets its own number back and stops opening with the other one', async () => {
  const [t1, t2] = [uniq('t'), uniq('t')];
  const [a, b] = [await add(t1), await add(t2)];
  const [ca, cb] = [await card(a), await card(b)];
  const uid = uniq('acc');
  await link(a, uid);
  await link(b, uid);
  await change(b, () => M.unlinkAccount(db, { Timestamp }, t2, { studentId: b.id, kind: 'STUDENT' }));
  assert.equal(await card(b), cb);
  assert.deepEqual(await opens(t2, ca), []);
  assert.deepEqual((await read(a)).cardIds, [ca]);
  // the only record of an account keeps its card when the student just changes accounts
  await change(a, () => M.unlinkAccount(db, { Timestamp }, t1, { studentId: a.id, kind: 'STUDENT' }));
  await link(a, uniq('acc'));
  assert.equal(await card(a), ca);
});

async function follow(guardian, ref, childId) {
  const s = await read(ref);
  await db.doc(`guardian_students/${guardian}_${ref.id}`).set({ guardianUid: guardian, studentId: ref.id, childId, teacherId: s.teacherId, status: 'ACTIVE' });
  await change(ref, () => ref.update({ guardianUids: [guardian], guardianUid: guardian }));
}

test('O: a parent has one card per child; two students put under one child are kept apart', async () => {
  const g = uniq('g');
  const [t1, t2] = [uniq('t'), uniq('t')];
  const [ali, aliToo, sara] = [await add(t1), await add(t2), await add(t1, { fullName: 'سارة' })];
  await follow(g, ali, ali.id);
  await follow(g, aliToo, ali.id);
  await follow(g, sara, sara.id);
  assert.equal(await card(aliToo), await card(ali));
  assert.notEqual(await card(sara), await card(ali));
  const other = await add(t1, { fullName: 'أخوه' });
  const own = await card(other);
  await follow(g, other, ali.id); // same teacher, so it cannot be the same person
  assert.equal(await card(other), own);
  assert.deepEqual(await opens(t1, await card(ali)), [ali.id]);
});

test('stopping a student: this month stays owed or paid, no new month, history stays, and coming back works', async () => {
  const t = uniq('t');
  const ws = db.doc(`teacher_workspaces/${uniq('WS')}`);
  await ws.set({ ownerUid: t, status: 'ACTIVE', planId: 'free', studentsCount: 2 });
  const [paid, unpaid] = [await add(t), await add(t)];
  await E.payCharge(db, t, { studentId: paid.id, monthKey: month, amount: 500, method: 'CASH' });
  for (const r of [paid, unpaid]) assert.equal((await change(r, () => E.setStudentStatus(db, t, { studentId: r.id, active: false }))).changed, true);
  assert.equal((await E.setStudentStatus(db, t, { studentId: paid.id, active: false })).changed, false, 'a second press counts once');
  assert.equal((await read(ws)).studentsCount, 0);
  const chargeOf = (r, m = month) => read(E.chargeRef(db, r.id, m));
  assert.deepEqual([(await chargeOf(paid)).status, (await chargeOf(unpaid)).status], ['PAID', 'UNPAID']);
  assert.ok((await read(db.doc(`tuition_receipts/${(await chargeOf(paid)).receiptNumber}`))).status === 'ACTIVE');
  await E.issueMonthlyCharges(db, '2031-05');
  assert.equal(await chargeOf(paid, '2031-05'), undefined);
  assert.equal((await E.memberRef(db, paid.id, E.groupIdFor(t, 'السبت')).get()).data().status, 'ACTIVE');
  await E.payCharge(db, t, { studentId: unpaid.id, monthKey: month, amount: 500, method: 'CASH' }); // the old month can still be collected
  await change(paid, () => E.setStudentStatus(db, t, { studentId: paid.id, active: true }));
  assert.equal((await read(ws)).studentsCount, 1);
  await E.issueMonthlyCharges(db, '2031-05');
  await E.issueMonthlyCharges(db, '2031-05');
  assert.equal((await chargeOf(paid, '2031-05')).status, 'UNPAID');
  assert.equal(await chargeOf(unpaid, '2031-05'), undefined);
  await refuses(E.setStudentStatus(db, uniq('stranger'), { studentId: paid.id, active: false }), 'permission-denied');
});

const inDays = (d) => E.cairoDateKey(new Date(Date.now() + d * 86400000));

test('one class can be cancelled, put back or added; the weekly time and other days stay', async () => {
  const t = uniq('t');
  const s = await add(t, { studentUid: uniq('acc') });
  const day = inDays(3);
  const slot = db.collection('class_schedules').doc();
  await slot.set({ teacherId: t, groupName: 'السبت', dayOfWeek: S.dayOf(day), startTime: '04:00 م', endTime: '06:00 م' });
  const agenda = async () => D.getStudentAgenda(db, (await read(s)).studentUid, { studentId: s.id });
  await refuses(S.cancelSession(db, t, { teacherId: t, scheduleId: slot.id, dateKey: inDays(4) }), 'invalid-argument');
  await refuses(S.cancelSession(db, t, { teacherId: t, scheduleId: slot.id, dateKey: inDays(-4) }), 'failed-precondition');
  await refuses(S.cancelSession(db, uniq('x'), { teacherId: t, scheduleId: slot.id, dateKey: day }), 'permission-denied');
  const c = await S.cancelSession(db, t, { teacherId: t, scheduleId: slot.id, dateKey: day, note: 'إجازة' });
  assert.equal((await S.cancelSession(db, t, { teacherId: t, scheduleId: slot.id, dateKey: day })).already, true);
  const extra = { teacherId: t, groupName: 'السبت', dateKey: inDays(5), startTime: '05:00 م' };
  await S.addExtraSession(db, t, extra);
  await refuses(S.addExtraSession(db, t, extra), 'already-exists');
  await S.addExtraSession(db, t, { ...extra, groupName: 'مجموعة تانية' });
  let a = await agenda();
  assert.deepEqual(a.changes.map((x) => x.kind), ['CANCELLED', 'EXTRA'], 'only the classes of the student');
  assert.equal(a.schedule.length, 1);
  await S.undoSessionChange(db, t, { id: c.id });
  a = await agenda();
  assert.deepEqual(a.changes.map((x) => x.kind), ['EXTRA']);
  const today = E.cairoDateKey();
  const todaySlot = db.collection('class_schedules').doc();
  await todaySlot.set({ teacherId: t, groupName: 'السبت', dayOfWeek: S.dayOf(today), startTime: '04:00 م' });
  await db.doc(`attendance_sessions/${t}_${today}`).set({ teacherId: t, dateKey: today, entries: { x: { groupName: 'السبت', status: 'PRESENT' } } });
  await refuses(S.cancelSession(db, t, { teacherId: t, scheduleId: todaySlot.id, dateKey: today }), 'failed-precondition');
});

test('the activity log: one entry per action, one per sheet, old and new value of a correction', async () => {
  const t = uniq('t');
  const s = await add(t);
  await A.followStudent(db, s.id, null, await read(s));
  await E.addStudentToGroup(db, t, { studentId: s.id, groupName: 'الأحد' });
  const { paymentId } = await E.payCharge(db, t, { studentId: s.id, monthKey: month, amount: 500, method: 'CASH' });
  await E.cancelPayment(db, t, { paymentId, reason: 'اتسجلت غلط' });
  await refuses(E.cancelPayment(db, t, { paymentId, reason: 'تاني' }), 'failed-precondition');
  const g = E.groupIdFor(t, 'السبت');
  const mark = { teacherId: t, studentId: s.id, studentName: 'أحمد علي', groupId: g, groupName: 'السبت', dateKey: '2026-12-01', status: 'ABSENT' };
  await db.doc(`attendance_sessions/${t}_2026-12-01`).set({ teacherId: t, entries: { [`${s.id}_${g}`]: { recordedByUid: 'helper', recordedByRole: 'ASSISTANT' } } });
  await A.followAttendance(db, null, mark);
  await A.followAttendance(db, null, { ...mark, studentId: 'other' });
  await A.followAttendance(db, mark, { ...mark, status: 'PRESENT' });
  await A.followAttendance(db, mark, { ...mark, checkInTime: '4:00' });
  await A.followExam(db, null, { teacherId: t, examTitle: 'اختبار 1', groupName: 'السبت', examDateLabel: '2026-12-02' });
  await A.followExam(db, null, { teacherId: t, examTitle: 'اختبار 1', groupName: 'السبت', examDateLabel: '2026-12-02' });
  const log = (await db.collection('activity_log').where('teacherId', '==', t).get()).docs.map((d) => d.data());
  assert.deepEqual(log.map((e) => e.type).sort(), ['ATTENDANCE', 'ATTENDANCE_CORRECTED', 'GROUP_ADDED', 'PAYMENT', 'PAYMENT_CANCELLED', 'RESULT_PUBLISHED', 'STUDENT_ADDED']);
  const fix = log.find((e) => e.type === 'ATTENDANCE_CORRECTED');
  assert.match(fix.details, /من غائب إلى حاضر/);
  assert.deepEqual([fix.actorUid, fix.actorRole], ['helper', 'ASSISTANT']);
  assert.match(log.find((e) => e.type === 'PAYMENT_CANCELLED').details, /اتسجلت غلط/);
});
