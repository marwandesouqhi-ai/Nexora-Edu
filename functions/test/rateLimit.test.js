const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const RL = require('../rateLimit');
const { recordLoginFailure } = require('../authFailures');

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
const db = getFirestore(initializeApp({ projectId: 'rate-test' }, 'rate'));
const stored = async (key) => (await db.collection(RL.COLLECTION).doc(RL.docId(key)).get()).data();

test('a sensitive limit is shared by every running copy and opens again after the window', async () => {
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(await RL.take(db, 'code:A', 5, 60_000, t0 + i), 0);
    RL.resetLocal(); // another copy, or a restart: the count is not lost
  }
  const wait = await RL.take(db, 'code:A', 5, 60_000, t0 + 10);
  assert.ok(wait > 0 && wait <= 60_000);
  assert.equal((await stored('code:A')).n, 5, 'refused calls write nothing');
  assert.equal(await RL.take(db, 'code:B', 5, 60_000, t0 + 10), 0, 'other keys are separate');
  assert.equal(await RL.take(db, 'code:A', 5, 60_000, t0 + 61_000), 0);
});

test('an ordinary visitor of a wide limit never reaches the database', async () => {
  for (let i = 0; i < 3; i++) assert.equal(await RL.take(db, 'exam:kid', 60), 0);
  assert.equal(await stored('exam:kid'), undefined);
  await RL.take(db, 'exam:kid', 60);
  assert.equal((await stored('exam:kid')).n, 1);
});

test('the caller cannot choose their own address', () => {
  const ip = (v) => RL.clientIp({ headers: { 'x-forwarded-for': v } });
  assert.equal(ip('1.1.1.1, 9.9.9.9, 41.2.3.4'), '41.2.3.4');
  assert.equal(ip('41.2.3.4'), '41.2.3.4');
  assert.equal(RL.clientIp({ headers: {}, socket: { remoteAddress: '::1' } }), '::1');
  assert.equal(RL.clientIp(undefined), 'unknown');
});

test('a failed admin login is logged with words chosen by the server', async () => {
  await recordLoginFailure(db, { portal: 'admin', email: ` a@b.co ${'x'.repeat(300)}`, code: 'auth/wrong-password', details: 'injected', actorUid: 'OWNER' });
  await recordLoginFailure(db, { portal: 'x', code: '<script>' });
  const logs = (await db.collection('security_logs').get()).docs.map((d) => d.data());
  const admin = logs.find((l) => l.portal === 'admin');
  assert.equal(admin.eventType, 'LOGIN_FAILED');
  assert.equal(admin.severity, 'HIGH');
  assert.equal(admin.actorUid, null);
  assert.ok(admin.actorEmail.length <= 120);
  assert.equal(JSON.stringify(admin).includes('injected'), false);
  assert.equal(logs.find((l) => l.portal === 'teacher').errorCode, 'auth/other');
});
