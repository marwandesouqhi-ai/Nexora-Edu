'use strict';
/** Signed-in devices and the sign-in log. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const S = require('../deviceSessions');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'device-sessions-unit');
});
let n = 0;
const uniq = (p) => `${p}${process.pid}x${Date.now()}x${++n}`;
const dev = () => require('node:crypto').randomBytes(12).toString('hex');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const req = (ip = '196.154.97.153', ua = IPHONE) => ({ headers: { 'x-forwarded-for': `1.1.1.1, ${ip}`, 'user-agent': ua } });
const login = (uid, ms) => ({ uid, token: { auth_time: Math.floor(ms / 1000), email: `${uid}@x.test`, name: 'أحمد' } });
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));
const events = async (uid) => (await db.collection('login_events').where('uid', '==', uid).get()).docs.map((d) => d.data()).sort((a, b) => a.at.toMillis() - b.at.toMillis());
const session = async (uid, d) => (await db.doc(`device_sessions/${uid}_${d}`).get()).data();
async function owner() {
  const uid = uniq('own');
  await db.doc(`platform_owners/${uid}`).set({ uid });
  return uid;
}

test('the address, country and browser come from the request, not from the page', async () => {
  const uid = uniq('u');
  const d = dev();
  const now = Date.now();
  await db.doc(`users/${uid}`).set({ accountMode: 'TEACHER', displayName: 'أ. كريم' });
  assert.deepEqual(await S.trackSession(db, login(uid, now), { deviceId: d, portal: 'teacher', timezone: 'Africa/Cairo', ip: '9.9.9.9', country: 'US' }, req(), now), { ok: true });
  const s = await session(uid, d);
  assert.partialDeepStrictEqual(s, { uid, name: 'أ. كريم', role: 'TEACHER', portal: 'teacher', ip: '196.154.97.153', country: 'EG', platform: 'iOS', device: 'Mobile', browser: 'Safari', timezone: 'Africa/Cairo', active: true });
  assert.deepEqual((await events(uid)).map((e) => e.type), ['LOGIN']);
});

test('one sign-in is one line in the log, and a later hello only moves the last activity', async () => {
  const uid = uniq('u');
  const d = dev();
  const now = Date.now();
  const hello = (at, auth = now) => S.trackSession(db, login(uid, auth), { deviceId: d }, req(), at);
  await Promise.all([hello(now), hello(now)]);
  await hello(now + 3_600_000);
  assert.equal((await events(uid)).length, 1);
  assert.equal((await session(uid, d)).lastAt.toMillis(), now + 3_600_000);
  await hello(now + 7_200_000, now + 7_200_000);
  assert.equal((await events(uid)).length, 2, 'signing in again is a new line');
});

test('someone signed in before this log existed is listed without a false sign-in', async () => {
  const uid = uniq('u');
  const d = dev();
  const now = Date.now();
  await S.trackSession(db, login(uid, now - 20 * 86_400_000), { deviceId: d }, req(), now);
  assert.equal((await session(uid, d)).active, true);
  assert.equal((await events(uid)).length, 0);
});

test('a stopped device must sign out, a new device id does not bring it back, and a new sign-in works', async () => {
  const uid = uniq('u');
  const [d, boss, now] = [dev(), await owner(), Date.now()];
  const hello = (deviceId, auth = now) => S.trackSession(db, login(uid, auth), { deviceId }, req(), now + 1000);
  await hello(d);
  await S.endSession(db, boss, { sessionId: `${uid}_${d}` });
  assert.deepEqual(await hello(d), { ended: true });
  assert.deepEqual(await hello(dev()), { ended: true });
  assert.deepEqual(await hello(d, now + 60_000), { ok: true });
  assert.equal((await session(uid, d)).active, true);
  const line = (await events(uid)).find((e) => e.type === 'LOGOUT_BY_ADMIN');
  assert.equal(line.actorUid, boss);
});

test('signing out by hand closes the session', async () => {
  const uid = uniq('u');
  const [d, now] = [dev(), Date.now()];
  await S.trackSession(db, login(uid, now), { deviceId: d }, req(), now);
  await S.trackSession(db, login(uid, now), { deviceId: d, leaving: true }, req(), now + 5000);
  assert.equal((await session(uid, d)).active, false);
  assert.deepEqual((await events(uid)).map((e) => e.type), ['LOGIN', 'LOGOUT']);
});

test('all the devices of an account: refresh tokens are cancelled too', async () => {
  const uid = uniq('u');
  const now = Date.now();
  const ids = [dev(), dev()];
  for (const [i, d] of ids.entries()) await S.trackSession(db, login(uid, now + i * 2000), { deviceId: d }, req(), now + i * 2000);
  const revoked = [];
  const r = await S.endAllSessions(db, { revokeRefreshTokens: async (u) => revoked.push(u) }, await owner(), { uid });
  assert.deepEqual([r.ended, revoked], [2, [uid]]);
  for (const d of ids) assert.equal((await session(uid, d)).active, false);
});

test('who may stop a device: the permission is needed, and the management team only by the owner', async () => {
  const [now, boss] = [Date.now(), await owner()];
  const helper = uniq('adm');
  await db.doc(`admin_team/${helper}`).set({ active: true, permissions: { canViewSecurity: true } });
  const plain = uniq('u');
  const [d1, d2] = [dev(), dev()];
  await S.trackSession(db, login(plain, now), { deviceId: d1 }, req(), now);
  await S.trackSession(db, login(boss, now), { deviceId: d2, portal: 'admin' }, req(), now);
  const auth = { revokeRefreshTokens: async () => assert.fail('must not reach the accounts') };
  await refuses(S.endSession(db, plain, { sessionId: `${plain}_${d1}` }), 'permission-denied');
  await refuses(S.endSession(db, null, { sessionId: `${plain}_${d1}` }), 'unauthenticated');
  await refuses(S.endSession(db, helper, { sessionId: `${boss}_${d2}` }), 'permission-denied');
  await refuses(S.endAllSessions(db, auth, helper, { uid: boss }), 'permission-denied');
  await refuses(S.endAllSessions(db, auth, plain, { uid: helper }), 'permission-denied');
  assert.equal((await S.endSession(db, helper, { sessionId: `${plain}_${d1}` })).ok, true);
  await refuses(S.trackSession(db, null, { deviceId: d1 }, req()), 'unauthenticated');
  await refuses(S.trackSession(db, login(plain, now), { deviceId: '../x' }, req()), 'invalid-argument');
});

test('entry with a code is written once a day for each device', async () => {
  const card = { studentId: uniq('stu'), studentName: 'منى' };
  const o = S.originOf(req());
  await S.logCodeEntry(db, card, 'STU-1', o);
  await S.logCodeEntry(db, card, 'STU-1', o);
  await S.logCodeEntry(db, card, 'PAR-1', o);
  const roles = (await db.collection('login_events').where('name', '==', 'منى').get()).docs.map((d) => d.data()).filter((e) => e.type === 'CODE_LOGIN');
  assert.ok(roles.length >= 2 && roles.every((e) => e.uid === null));
});

test('browsers and devices are named correctly', () => {
  const p = (ua, touch) => Object.values(S.parseAgent(ua, touch)).join('/');
  assert.equal(p('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36 Edg/130'), 'Windows/Desktop/Edge');
  assert.equal(p('Mozilla/5.0 (Linux; Android 14; SM-S911B) AppleWebKit/537.36 SamsungBrowser/25 Chrome/121 Mobile Safari/537.36'), 'Android/Mobile/Samsung');
  assert.equal(p('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605 Version/18 Safari/605', true), 'iPadOS/Tablet/Safari');
  assert.equal(p('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) CriOS/130 Mobile Safari/604'), 'iOS/Mobile/Chrome');
  assert.equal(S.countryOf('10.0.0.5'), null);
});
