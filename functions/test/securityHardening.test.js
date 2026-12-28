'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { recordSecurityEvent } = require('../securityEvents');
const { confirmPasswordChanged } = require('../passwordChange');
const { appCheckMode, appCheckAllows } = require('../appCheckGate');
const EK = require('../payments/easykash');
const HOSTED = require('../payments/hostedCheckout');

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
const app = initializeApp({ projectId: process.env.GCLOUD_PROJECT || 'demo-nexora' }, 'hardening');
const db = getFirestore(app);
const logsOf = async (uid) => (await db.collection('security_logs').where('actorUid', '==', uid).get()).docs.map((d) => d.data());

test('a browser report: who, how serious and the time come from the server', async () => {
  const uid = `spoof-${crypto.randomUUID()}`;
  await db.doc(`users/${uid}`).set({ accountMode: 'STUDENT', displayName: 'طالب' });
  const r = await recordSecurityEvent(db, { uid, token: { email: 'me@nexora.test' } }, {
    eventType: 'PRIVILEGE_ESCALATION_ATTEMPT', severity: 'CRITICAL', actorUid: 'OWNER', actorEmail: 'owner@nexora.test', actorName: 'المالك', actorRole: 'PLATFORM_OWNER',
    portal: 'elsewhere', action: 'a\u202Eb\n<b>', details: 'x'.repeat(5000), resolved: true, extra: 1,
  });
  assert.deepEqual(r, { ok: true });
  const [log, ...more] = await logsOf(uid);
  assert.equal(more.length, 0);
  assert.equal(log.severity, 'HIGH');
  assert.equal(log.actorEmail, 'me@nexora.test');
  assert.equal(log.actorName, 'طالب');
  assert.equal(log.actorRole, 'STUDENT');
  assert.equal(log.portal, 'teacher');
  assert.equal(log.resolved, false);
  assert.equal(log.action, 'a b <b>');
  assert.ok(log.details.length <= 540);
  assert.equal('extra' in log, false);
});

test('a browser report: unknown kinds, visitors and a false "not an admin" write nothing', async () => {
  const uid = `adm-${crypto.randomUUID()}`;
  await db.doc(`admin_team/${uid}`).set({ active: true });
  assert.deepEqual(await recordSecurityEvent(db, { uid, token: {} }, { eventType: 'constructor' }), { ok: false });
  assert.deepEqual(await recordSecurityEvent(db, { uid, token: {} }, null), { ok: false });
  assert.deepEqual(await recordSecurityEvent(db, null, { eventType: 'LOGIN_FAILED' }), { ok: false });
  assert.deepEqual(await recordSecurityEvent(db, { uid, token: {} }, { eventType: 'UNAUTHORIZED_ADMIN_ACCESS' }), { ok: false });
  assert.equal((await logsOf(uid)).length, 0);
});

test('the temporary password flag opens only after Authentication saw a new password', async () => {
  const flag = async (uid) => (await db.doc(`users/${uid}`).get()).data().mustChangePassword;
  const uid = `pw-${crypto.randomUUID()}`;
  await db.doc(`users/${uid}`).set({ mustChangePassword: true });
  const authWith = (ms) => ({ getUser: async () => ({ tokensValidAfterTime: ms ? new Date(ms).toUTCString() : undefined }) });
  await assert.rejects(confirmPasswordChanged(db, authWith(Date.now() - 60_000), uid), { code: 'failed-precondition' });
  await assert.rejects(confirmPasswordChanged(db, authWith(0), uid), { code: 'failed-precondition' });
  await assert.rejects(confirmPasswordChanged(db, authWith(1), undefined), { code: 'unauthenticated' });
  await assert.rejects(confirmPasswordChanged(db, authWith(1), 'nobody'), { code: 'not-found' });
  assert.equal(await flag(uid), true);
  await confirmPasswordChanged(db, authWith(Date.now() + 5000), uid);
  assert.equal(await flag(uid), false);
});

test('Authentication itself moves the time when a password changes', { skip: !process.env.FIREBASE_AUTH_EMULATOR_HOST }, async () => {
  const auth = getAuth(app);
  const { uid } = await auth.createUser({ email: `pw-${crypto.randomUUID()}@nexora.test`, password: 'Temp-12345' });
  await db.doc(`users/${uid}`).set({ mustChangePassword: true });
  await assert.rejects(confirmPasswordChanged(db, auth, uid), { code: 'failed-precondition' });
  await new Promise((r) => setTimeout(r, 2100));
  await auth.updateUser(uid, { password: 'Newer-12345' });
  await confirmPasswordChanged(db, auth, uid);
  assert.equal((await db.doc(`users/${uid}`).get()).data().mustChangePassword, false);
});

test('App Check: off unless it is set, never on the emulators, and monitor lets calls pass', () => {
  const quiet = () => {};
  assert.equal(appCheckMode({}), 'off');
  assert.equal(appCheckMode({ APP_CHECK_MODE: 'nonsense' }), 'off');
  assert.equal(appCheckMode({ APP_CHECK_MODE: 'enforce', FUNCTIONS_EMULATOR: 'true' }), 'off');
  assert.equal(appCheckAllows({}, 'f', {}, quiet), true);
  assert.equal(appCheckAllows({}, 'f', { APP_CHECK_MODE: 'monitor' }, quiet), true);
  assert.equal(appCheckAllows({}, 'f', { APP_CHECK_MODE: ' Enforce ' }, quiet), false);
  assert.equal(appCheckAllows({ app: { appId: '1' } }, 'f', { APP_CHECK_MODE: 'enforce' }, quiet), true);
});

test('EasyKash: another currency and a wrong piastre are refused, and a repeated call pays once', async () => {
  const secret = 'test-secret';
  const id = `PAY-${crypto.randomBytes(5).toString('hex')}`;
  await db.doc(`payments/${id}`).set({ status: 'pending', studentId: `S-${id}`, studentName: 'س', teacherId: `T-${id}`, teacherName: 'م', groupId: `G-${id}`, groupName: 'أ', maskedPhone: '010', amount: 210, fees: 0, totalAmount: 210, currency: 'EGP', paymentMethod: 'fawry' });
  const send = (body, key = secret) => {
    const rawBody = JSON.stringify(body);
    return EK.processEasyKashWebhook(db, { FieldValue }, { rawBody, body, secret, headers: { 'x-easykash-signature': crypto.createHmac('sha256', key).update(rawBody).digest('hex') } });
  };
  const paid = { customerReference: id, status: 'PAID', Amount: 210 };
  assert.equal((await send(paid, 'other')).httpStatus, 401);
  assert.equal((await send({ ...paid, currency: 'USD' })).error, 'CURRENCY_MISMATCH');
  assert.equal((await send({ ...paid, Amount: 209.99 })).error, 'AMOUNT_MISMATCH');
  const first = await send({ ...paid, currency: 'egp' });
  assert.equal(first.status, 'paid');
  const again = await send(paid);
  assert.equal(again.idempotent, true);
  assert.equal(again.receiptNumber, first.receiptNumber);
  assert.equal((await db.collection('receipts').where('paymentId', '==', id).get()).size, 1);
  const hosted = await HOSTED.processHostedPaymentWebhook(db, { FieldValue }, { gatewayName: 'EasyKash', referenceId: 'R1', enrollmentId: 'E1', status: 'paid', currency: 'USD', paidAmount: 210 });
  assert.equal(hosted.error, 'CURRENCY_MISMATCH');
});
