'use strict';
/** Turns for the two Firebase emails: limits, privacy, daily count. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { claimAuthEmail, isEmailVerified } = require('../authEmails');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'auth-emails-unit');
});
const T0 = Date.UTC(2031, 0, 5, 10);
const MIN = 60_000;
let n = 0;
const address = () => `p${process.pid}x${Date.now()}x${++n}@example.com`;
const authAdmin = (user) => ({ getUser: async () => user, getUserByEmail: () => assert.fail('nobody looks the address up') });
const reset = (email, now) => claimAuthEmail(db, authAdmin(null), { data: { type: 'reset', email }, now });
const refused = (reason) => (e) => e.code === 'resource-exhausted' && e.details.reason === reason && e.details.retryAfterSeconds > 0;

test('one a minute and five an hour for an address, however it is written', async () => {
  const email = address();
  assert.equal((await reset(email, T0)).ok, true);
  await assert.rejects(reset(` ${email.toUpperCase()} `, T0 + 30_000), refused('cooldown'));
  for (let i = 1; i < 5; i++) await reset(email, T0 + i * 2 * MIN);
  await assert.rejects(reset(email, T0 + 12 * MIN), refused('hourly-limit'));
  assert.equal((await reset(address(), T0 + 12 * MIN)).ok, true, 'another address is free');
  assert.equal((await reset(email, T0 + 61 * MIN)).ok, true, 'an hour later');
});

test('two requests at the same moment get one turn', async () => {
  const email = address();
  const r = await Promise.allSettled([reset(email, T0), reset(email, T0), reset(email, T0)]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
});

test('verification goes to the address of the account, and shares the hourly limit with reset', async () => {
  const email = address();
  const verify = (data, now, user = { email, emailVerified: false }) => claimAuthEmail(db, authAdmin(user), { auth: { uid: 'u1' }, data: { type: 'verify', ...data }, now });
  await verify({ email: 'victim@example.com' }, T0);
  await assert.rejects(reset(email, T0 + 1000), refused('cooldown'));
  assert.equal((await reset('victim@example.com', T0 + n * 1000)).ok, true, 'the address in the request was ignored');
  assert.deepEqual(await verify({}, T0, { email, emailVerified: true }), { ok: true, alreadyVerified: true });
  await assert.rejects(claimAuthEmail(db, authAdmin(null), { data: { type: 'verify' } }), { code: 'unauthenticated' });
});

test('bad requests are refused', async () => {
  await assert.rejects(reset('nope', T0), { code: 'invalid-argument' });
  await assert.rejects(reset(`${'a'.repeat(170)}@x.com`, T0), { code: 'invalid-argument' });
  await assert.rejects(claimAuthEmail(db, authAdmin(null), { data: { type: 'welcome', email: address() } }), { code: 'invalid-argument' });
});

test('the log keeps no address, and the day is counted', async () => {
  const email = address();
  const day = Date.UTC(2032, 5, 1, 9);
  await reset(email, day);
  await claimAuthEmail(db, authAdmin({ email: address(), emailVerified: false }), { auth: { uid: 'u9' }, data: { type: 'verify' }, now: day });
  assert.partialDeepStrictEqual((await db.doc('auth_email_daily/2032-06-01').get()).data(), { reset: 1, verify: 1 });
  const all = [...(await db.collection('auth_email_log').get()).docs, ...(await db.collection('auth_email_limits').get()).docs].map((d) => d.id + JSON.stringify(d.data())).join();
  assert.ok(!all.includes('@'));
});

test('no code on this server sends an email', () => {
  const dir = path.join(__dirname, '..');
  const files = fs.readdirSync(dir, { recursive: true }).filter((f) => f.endsWith('.js') && !/^(node_modules|test)[\\/]/.test(f));
  assert.ok(files.length > 20);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /nodemailer|sendgrid|collection\('mail'\)|sendOobCode|generate(EmailVerification|PasswordReset|SignInWithEmail)Link|\.sendMail\(/i, f);
});

test('only a confirmed address counts as confirmed', () => {
  assert.deepEqual([isEmailVerified({ email_verified: true }), isEmailVerified({ email_verified: 'true' }), isEmailVerified(null)], [true, false, false]);
});
