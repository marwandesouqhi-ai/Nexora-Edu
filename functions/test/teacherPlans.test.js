'use strict';
/** The trial, the support call and recorded plan payments. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const T = require('../teacherPlans');
const ENR = require('../enrollment');
const P = require('../plan');

const DAY = 86_400_000;
let db;
before(async () => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'teacher-plans-unit');
  await db.doc('platform_settings/plans').set({ plans: { plus_100: { name: 'Plus 100', students: 100, price: 550 }, plus_250: { name: 'Plus 250', students: 250, price: 1500 } } });
});

let n = 0;
const uniq = (p) => `${p}${process.pid}x${Date.now()}x${++n}`;
const phone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));
const auth = (uid, verified = true) => ({ uid, token: { email: `${uid}@x.test`, email_verified: verified } });
const device = () => require('node:crypto').randomBytes(12).toString('hex');

async function parked(uid, o = {}) {
  await db.doc(`pending_teacher_signups/${uid}`).set({ userId: uid, displayName: 'أ. منى', subject: 'رياضيات', phone: phone(), governorate: 'القاهرة', city: 'مدينة نصر', workplace: 'سنتر النور', ...o });
}
async function signUp(o = {}, data = { deviceId: device() }) {
  const uid = uniq('t');
  await parked(uid, o);
  const { workspaceCode } = await T.createTeacherWorkspace(db, auth(uid), data);
  return { uid, ref: db.doc(`teacher_workspaces/${workspaceCode}`), trial: async () => (await db.doc(`teacher_trials/${uid}`).get()).data() };
}
async function admin(perm) {
  const uid = uniq('adm');
  await db.doc(`admin_team/${uid}`).set({ uid, active: true, permissions: { [perm]: true } });
  return uid;
}
const ws = async (t) => (await t.ref.get()).data();

test('the server opens a 7-day trial for 40 students, whatever the caller sends', async () => {
  const before = Date.now();
  const t = await signUp({}, { deviceId: device(), planId: 'premium_500', planMaxStudents: 500, verified: true });
  const w = await ws(t);
  assert.partialDeepStrictEqual(w, { ownerUid: t.uid, status: 'ACTIVE', verified: false, planId: 'trial', planMaxStudents: 40, studentsCount: 0, governorate: 'القاهرة', workplace: 'سنتر النور' });
  assert.ok(Math.abs(w.planExpiresAt.toMillis() - before - 7 * DAY) < 60_000);
  assert.equal((await db.doc(`users/${t.uid}`).get()).data().accountMode, 'TEACHER');
  assert.equal((await db.doc(`pending_teacher_signups/${t.uid}`).get()).exists, false);
  assert.equal(await P.lockFor(db, t.uid), null);
});

test('the trial has two groups, and a paid plan has no group limit', async () => {
  const t = await signUp();
  const make = (name) => ENR.createGroup(db, t.uid, { teacherId: t.uid, name });
  await make('a');
  await make('b');
  await refuses(make('c'), 'resource-exhausted');
  await db.doc(`students/${t.uid}-s`).set({ teacherId: t.uid, fullName: 'x', groupName: 'a', groupNames: ['a'] });
  await refuses(ENR.addStudentToGroup(db, t.uid, { studentId: `${t.uid}-s`, groupName: 'c' }), 'resource-exhausted');
  await ENR.addStudentToGroup(db, t.uid, { studentId: `${t.uid}-s`, groupName: 'b' }); // an existing group is fine
  await t.ref.update({ planId: 'plus_100' });
  await make('c');
});

test('the trial cannot start twice, needs a confirmed email, and needs a valid phone', async () => {
  const t = await signUp();
  assert.equal((await T.createTeacherWorkspace(db, auth(t.uid))).already, true);
  await t.ref.delete(); // even with the workspace gone, the trial is used
  await parked(t.uid);
  await refuses(T.createTeacherWorkspace(db, auth(t.uid)), 'failed-precondition');

  const uid = uniq('t');
  await parked(uid);
  await refuses(T.createTeacherWorkspace(db, auth(uid, false)), 'failed-precondition');
  await parked(uid, { phone: '12345' });
  await refuses(T.createTeacherWorkspace(db, auth(uid)), 'invalid-argument');
  const student = uniq('s');
  await db.doc(`users/${student}`).set({ accountMode: 'STUDENT' });
  await parked(student);
  await refuses(T.createTeacherWorkspace(db, auth(student)), 'failed-precondition');
});

test('a phone or device used before is marked for support, not refused', async () => {
  const number = phone();
  const d = device();
  const first = await signUp({ phone: number }, { deviceId: d });
  const second = await signUp({ phone: number }, { deviceId: d });
  assert.partialDeepStrictEqual(await first.trial(), { phoneUsedBefore: false, deviceUsedBefore: false });
  assert.partialDeepStrictEqual(await second.trial(), { phoneUsedBefore: true, deviceUsedBefore: true });
});

test('confirm, suspend with a reason and reopen; the public page follows; each is audited', async () => {
  const t = await signUp();
  const boss = await admin('canManageTeachers');
  await refuses(T.verifyTeacher(db, t.uid, { action: 'confirm', teacherId: t.uid }), 'permission-denied');
  await refuses(T.verifyTeacher(db, boss, { action: 'suspend', teacherId: t.uid }), 'invalid-argument');
  await refuses(T.verifyTeacher(db, boss, { action: 'reopen', teacherId: t.uid }), 'failed-precondition');

  await T.verifyTeacher(db, boss, { action: 'confirm', teacherId: t.uid });
  assert.equal((await ws(t)).verified, true);
  const pageRef = db.doc(`public_teachers/${t.uid}`);
  await pageRef.set({ teacherId: t.uid, listingStatus: 'PUBLISHED', isPubliclyVisible: true });

  await T.verifyTeacher(db, boss, { action: 'suspend', reason: 'رقم غلط', workspaceCode: t.ref.id });
  assert.partialDeepStrictEqual(await ws(t), { status: 'SUSPENDED', suspendReason: 'رقم غلط' });
  assert.equal((await pageRef.get()).data().listingStatus, 'HIDDEN');
  assert.match(await P.lockFor(db, t.uid), /موقوف/);

  await T.verifyTeacher(db, boss, { action: 'reopen', teacherId: t.uid });
  assert.equal((await ws(t)).status, 'ACTIVE');
  assert.equal((await pageRef.get()).data().listingStatus, 'PUBLISHED');
  const audit = await db.collection('admin_audit').where('teacherId', '==', t.uid).get();
  assert.deepEqual(audit.docs.map((d) => d.data().action).sort(), ['teacher.confirm', 'teacher.reopen', 'teacher.suspend']);
});

test('a payment starts 30 days at the end of what is left, once for each reference', async () => {
  const t = await signUp();
  const boss = await admin('canManageTeachers');
  const cashier = await admin('canManageBilling');
  const reference = uniq('REF ');
  const pay = (o) => T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'InstaPay', reference, ...o });
  await refuses(pay(), 'failed-precondition'); // not confirmed yet
  await T.verifyTeacher(db, boss, { action: 'confirm', teacherId: t.uid });
  await refuses(T.recordPlanPayment(db, boss, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'x', reference }), 'permission-denied');
  await refuses(pay({ amount: 500 }), 'invalid-argument');
  await refuses(pay({ planId: 'center' }), 'invalid-argument');

  const trialEnd = (await ws(t)).planExpiresAt.toMillis();
  const paid = await pay();
  assert.equal(paid.planExpiresAt, trialEnd + 30 * DAY); // paying during the trial loses no day
  assert.partialDeepStrictEqual(await ws(t), { planId: 'plus_100', planName: 'Plus 100', planMaxStudents: 100 });
  assert.equal((await db.doc(`platform_payments/${paid.paymentId}`).get()).data().amount, 550);
  await refuses(pay({ reference: reference.toLowerCase() }), 'already-exists');

  await t.ref.update({ planExpiresAt: Timestamp.fromMillis(Date.now() - DAY) });
  assert.match(await P.lockFor(db, t.uid), /مدة الباقة/);
  const again = await pay({ reference: uniq('REF2 ') });
  assert.ok(Math.abs(again.planExpiresAt - Date.now() - 30 * DAY) < 60_000);
  assert.equal(await P.lockFor(db, t.uid), null);
});

test('a plan smaller than the students he has is refused', async () => {
  const t = await signUp();
  await T.verifyTeacher(db, await admin('canManageTeachers'), { action: 'confirm', teacherId: t.uid });
  const batch = db.batch();
  for (let i = 0; i < 101; i++) batch.set(db.doc(`students/${t.uid}-${i}`), { teacherId: t.uid, isDeleted: false });
  await batch.commit();
  const cashier = await admin('canManageBilling');
  const data = { teacherId: t.uid, method: 'CASH' };
  await refuses(T.recordPlanPayment(db, cashier, { ...data, planId: 'plus_100', amount: 550, reference: uniq('R') }), 'failed-precondition');
  await T.recordPlanPayment(db, cashier, { ...data, planId: 'plus_250', amount: 1500, reference: uniq('R') });
});

test('the same reference is accepted for a different method and refused for the same method', async () => {
  const t = await signUp();
  await T.verifyTeacher(db, await admin('canManageTeachers'), { action: 'confirm', teacherId: t.uid });
  const cashier = await admin('canManageBilling');
  const rawRef = uniq('TXN  ');
  await T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'InstaPay', reference: rawRef });
  // Same method with different case and spacing -> refused
  await refuses(
    T.recordPlanPayment(db, cashier, {
      teacherId: t.uid,
      planId: 'plus_100',
      amount: 550,
      method: '  instapay  ',
      reference: rawRef.replace(/\s+/g, ' ').toLowerCase(),
    }),
    'already-exists',
  );
  // Different method with the exact same reference -> accepted
  await T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'Vodafone Cash', reference: rawRef });
});

test('a lower paid plan is refused while the current paid plan has days left, and allowed after expiry or on trial', async () => {
  const t = await signUp();
  await T.verifyTeacher(db, await admin('canManageTeachers'), { action: 'confirm', teacherId: t.uid });
  const cashier = await admin('canManageBilling');

  // Trial is never treated as a paid plan to downgrade from (even if planMaxStudents > plan.students).
  await t.ref.update({ planId: 'trial', planMaxStudents: 250 });
  await T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'CASH', reference: uniq('TR') });

  // Active paid plan with empty planMaxStudents is not blocked.
  await t.ref.update({ planId: 'plus_250', planMaxStudents: null, planExpiresAt: Timestamp.fromMillis(Date.now() + 10 * DAY) });
  await T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'CASH', reference: uniq('EMPTY') });

  // Upgrade to plus_250 with days remaining, then try downgrading to plus_100 -> refused.
  await T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_250', amount: 1500, method: 'CASH', reference: uniq('UP') });
  await refuses(
    T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'CASH', reference: uniq('DOWN') }),
    'failed-precondition',
  );

  // After expiry, moving down to plus_100 is allowed.
  await t.ref.update({ planExpiresAt: Timestamp.fromMillis(Date.now() - DAY) });
  await T.recordPlanPayment(db, cashier, { teacherId: t.uid, planId: 'plus_100', amount: 550, method: 'CASH', reference: uniq('AFTER') });
  assert.equal((await ws(t)).planId, 'plus_100');
});
