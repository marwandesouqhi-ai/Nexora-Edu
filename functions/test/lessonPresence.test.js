'use strict';
/** Live lessons: joining, minutes, the check code and the teacher's decision. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const E = require('../enrollment');
const L = require('../lessons');
const P = require('../lessonPresence');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'lesson-presence-unit');
});

let n = 0;
const uniq = (p) => `${p}${process.pid}x${Date.now()}x${++n}`;
const MIN = 60_000;
const START = Date.parse('2026-12-10T16:00:00Z');
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));

async function setup({ type = 'LIVE', paid = true } = {}) {
  const t = uniq('t');
  const uid = uniq('u');
  const studentId = uniq('s');
  const lessonId = uniq('l');
  await db.doc(`teacher_workspaces/${uniq('w')}`).set({ ownerUid: t, teacherName: 'أ. كريم' });
  await db.doc(`students/${studentId}`).set({ teacherId: t, fullName: 'أحمد', groupName: 'السبت', status: 'ACTIVE', isDeleted: false, studentUid: uid, joinCode: 'STU-1' });
  if (paid) await db.doc(`subscriptions/${studentId}_2026-12`).set({ status: 'PAID' });
  await db.doc(`online_lessons/${lessonId}`).set({
    teacherId: t, title: 'حصة', groupId: 'ALL', type, provider: 'JITSI', url: 'https://meet.jit.si/NexoraRoom', isPublished: true, requiresActiveSubscription: true,
    durationMinutes: 60, startsAt: Timestamp.fromMillis(START), attendanceCount: 0,
  });
  const join = (at) => L.getLessonAccess(db, { FieldValue }, { useSession: true, studentId, lessonId }, at, uid);
  const beat = (ticket, at, extra) => P.lessonHeartbeat(db, { lessonId, studentId, ticket, ...extra }, at);
  const log = async () => (await P.logRef(db, lessonId, studentId).get()).data();
  const att = async () => (await db.collection('attendance').where('studentId', '==', studentId).get()).docs.map((d) => d.data().status);
  /** Beats every minute from one minute mark to another. */
  const stay = async (ticket, from, to) => {
    let last;
    for (let m = from; m <= to; m++) last = await beat(ticket, START + m * MIN);
    return last;
  };
  return { t, uid, studentId, lessonId, join, beat, stay, log, att };
}

test('joining is partial; 70% of the class makes the student present', async () => {
  const x = await setup();
  const a = await x.join(START - 5 * MIN);
  assert.deepEqual([a.presence, a.attendanceRecorded, a.url], ['PARTIAL', false, 'https://meet.jit.si/NexoraRoom']);
  assert.deepEqual(await x.att(), []);
  await x.beat(a.ticket, START - 4 * MIN);
  await x.beat(a.ticket, START - 1 * MIN);
  assert.equal((await x.log()).presentMs, 0, 'nothing counts before the class');
  await x.beat(a.ticket, START);
  let r = await x.stay(a.ticket, 1, 41);
  assert.deepEqual([r.minutes, r.presence], [41, 'PARTIAL']);
  r = await x.stay(a.ticket, 42, 42);
  assert.deepEqual([r.minutes, r.presence], [42, 'PRESENT']);
  assert.deepEqual(await x.att(), ['PRESENT']);
  const sheet = (await db.doc(`attendance_sessions/${x.t}_2026-12-10`).get()).data();
  assert.equal(Object.values(sheet.entries)[0].status, 'PRESENT');
});

test('silence, quick repeats and time after the class are not counted', async () => {
  const x = await setup();
  const { ticket } = await x.join(START);
  await x.stay(ticket, 1, 5);
  await x.beat(ticket, START + 5 * MIN); // the same minute again
  await x.beat(ticket, START + 30 * MIN); // 25 minutes of silence
  assert.equal((await x.log()).minutes, 5);
  await x.beat(ticket, START + 59 * MIN);
  await x.beat(ticket, START + 61 * MIN);
  await x.beat(ticket, START + 62 * MIN);
  assert.equal((await x.log()).minutes, 6);
  assert.equal((await x.log()).presence, 'PARTIAL');
});

test('the ticket is needed, and joining again keeps the minutes', async () => {
  const x = await setup();
  const a = await x.join(START);
  await x.stay(a.ticket, 1, 10);
  await refuses(x.beat('A'.repeat(24), START + 11 * MIN), 'permission-denied');
  const b = await x.join(START + 11 * MIN);
  assert.deepEqual([b.newlyLogged, b.minutes], [false, 10]);
  await refuses(x.beat(a.ticket, START + 12 * MIN), 'permission-denied');
  assert.equal((await x.beat(b.ticket, START + 12 * MIN)).minutes, 11);
  assert.equal((await db.doc(`online_lessons/${x.lessonId}`).get()).data().attendanceCount, 1);
});

test('the link is refused without a subscription, and given while a receipt is under review', async () => {
  const x = await setup({ paid: false });
  await refuses(x.join(START), 'failed-precondition');
  const ref = db.doc(`subscriptions/${x.studentId}_2026-12`);
  await ref.set({ status: 'UNPAID', manualPayment: { id: 'p', status: 'pending_review' } });
  assert.ok((await x.join(START)).url);
  await ref.set({ status: 'UNPAID', manualPayment: { id: 'p', status: 'rejected' } });
  await refuses(x.join(START), 'failed-precondition');
});

test('the check code: teacher only, class time only, three minutes, five tries', async () => {
  const x = await setup();
  const { ticket } = await x.join(START);
  const gen = (uid, at) => P.generateLessonCode(db, uid, { lessonId: x.lessonId }, at);
  const enter = (code, at) => P.submitLessonCode(db, { lessonId: x.lessonId, studentId: x.studentId, ticket, code }, at);
  await refuses(gen(x.uid, START + MIN), 'permission-denied');
  await refuses(gen(x.t, START - MIN), 'failed-precondition');
  await refuses(enter('1234', START + MIN), 'failed-precondition');
  const { code, expiresMs } = await gen(x.t, START + MIN);
  assert.match(code, /^\d{4}$/);
  assert.equal(expiresMs, START + 4 * MIN);
  await refuses(enter(code, START + 5 * MIN), 'failed-precondition');
  const wrong = code === '0000' ? '0001' : '0000';
  for (let i = 0; i < 5; i++) await refuses(enter(wrong, START + 2 * MIN), 'invalid-argument');
  await refuses(enter(code, START + 2 * MIN), 'resource-exhausted');
  const next = await gen(x.t, START + 6 * MIN);
  assert.equal((await enter(next.code, START + 7 * MIN)).presence, 'PRESENT');
  const log = await x.log();
  assert.equal(log.codeOk, true);
  assert.ok(log.codeAt);
  assert.deepEqual(await x.att(), ['PRESENT']);
});

test('the teacher decides for a student who joined, it is logged, and minutes do not undo it', async () => {
  const x = await setup();
  const { ticket } = await x.join(START);
  const set = (uid, status) => P.overrideLessonAttendance(db, uid, { lessonId: x.lessonId, studentId: x.studentId, status });
  await refuses(set(x.uid, 'PRESENT'), 'permission-denied');
  await set(x.t, 'PRESENT');
  assert.deepEqual(await x.att(), ['PRESENT']);
  await set(x.t, 'ABSENT');
  await x.stay(ticket, 1, 45);
  assert.equal((await x.log()).presence, 'ABSENT');
  assert.deepEqual(await x.att(), ['ABSENT']);
  const logged = (await db.collection('activity_log').where('teacherId', '==', x.t).get()).docs.map((d) => d.data());
  assert.deepEqual(logged.map((l) => [l.type, l.actorUid]), [['LESSON_ATTENDANCE_SET', x.t], ['LESSON_ATTENDANCE_SET', x.t]]);
});

test('a recorded lesson still marks attendance, and also counts views and watched minutes', async () => {
  const x = await setup({ type: 'RECORDED' });
  const a = await x.join(START);
  assert.equal(a.presence, 'PRESENT');
  assert.deepEqual(await x.att(), ['PRESENT']);
  await x.beat(a.ticket, START + MIN, { kind: 'RECORDED' });
  await x.beat(a.ticket, START + 2 * MIN, { kind: 'RECORDED' });
  await x.join(START + 3 * MIN);
  const v = (await P.viewRef(db, x.lessonId, x.studentId).get()).data();
  assert.deepEqual([v.views, v.watchedMinutes], [2, 2]);
  assert.ok(E);
});

test('an assistant whose lessons switch is off is refused; one from before the switch follows the old permissions', async () => {
  const x = await setup();
  const staff = async (perms) => {
    const uid = uniq('a');
    await db.doc(`staff_access/${uid}`).set({ teacherId: x.t, active: true, ...perms });
    return E.authorize(db, uid, x.t, E.managesLessons);
  };
  assert.equal(await staff({ canManageLessons: true }), 'ASSISTANT');
  assert.equal(await staff({ canSendGroupMessages: true }), 'ASSISTANT');
  await refuses(staff({ canManageStudents: true, canSendGroupMessages: true, canManageLessons: false }), 'permission-denied');
  await refuses(staff({ canScanQr: true }), 'permission-denied');
  assert.deepEqual([{ canManageStudents: true }, { canManageStudents: true, canManageRequests: false }, { canManageRequests: true }, {}].map(E.managesRequests), [true, false, true, false]);
});
