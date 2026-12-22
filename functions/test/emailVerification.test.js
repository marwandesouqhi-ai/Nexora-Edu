const { test } = require('node:test');
const assert = require('node:assert');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const EV = require('../emailVerification');

function fakeAuth(users) {
  const calls = { links: 0 };
  return {
    calls,
    getUser: async (uid) => {
      if (!users[uid]) throw new Error('not found');
      return users[uid];
    },
    generateEmailVerificationLink: async (email) => {
      calls.links += 1;
      return `https://example.firebaseapp.com/__/auth/action?mode=verifyEmail&oobCode=CODE${calls.links}&apiKey=k&email=${encodeURIComponent(email)}`;
    },
  };
}

async function newDb(name) {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
  const app = initializeApp({ projectId: 'ev-test' }, name);
  return { app, db: getFirestore(app) };
}

const mails = async (db, to) => (await db.collection('mail').where('to', '==', to).get()).docs.map((d) => d.data());

test('queues a verify_email mail whose link points at our own /verify-email page', async () => {
  const { app, db } = await newDb('ev1');
  const auth = fakeAuth({ u1: { email: 'teacher1@example.com', displayName: 'أ. سلمى', emailVerified: false } });
  const r = await EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 'u1', audience: 'teacher', origin: 'https://evil.example', now: 1_000_000 });
  assert.equal(r.ok, true);
  assert.equal(r.alreadyVerified, false);
  const [m] = await mails(db, 'teacher1@example.com');
  assert.equal(m.template.name, 'verify_email');
  assert.equal(m.template.data.userName, 'أ. سلمى');
  // the caller cannot choose the origin outside the emulator
  assert.equal(m.template.data.verifyLink, 'https://teachers.nexoraedu.app/verify-email?oobCode=CODE1&aud=teacher');
  await deleteApp(app);
});

test('students get the student origin, and the emulator may use localhost', async () => {
  const { app, db } = await newDb('ev2');
  const auth = fakeAuth({ s1: { email: 'stu@example.com', emailVerified: false }, s2: { email: 'stu2@example.com', emailVerified: false } });
  await EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 's1', audience: 'student', now: 1 });
  assert.equal((await mails(db, 'stu@example.com'))[0].template.data.verifyLink.startsWith('https://nexoraedu.app/verify-email?oobCode='), true);
  assert.equal((await mails(db, 'stu@example.com'))[0].template.data.userName, 'عزيزي المستخدم');
  await EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 's2', audience: 'student', origin: 'http://localhost:5173', emulator: true, now: 1 });
  assert.equal((await mails(db, 'stu2@example.com'))[0].template.data.verifyLink.startsWith('http://localhost:5173/verify-email?oobCode='), true);
  await deleteApp(app);
});

test('already verified accounts get nothing, and accounts without an email are refused', async () => {
  const { app, db } = await newDb('ev3');
  const auth = fakeAuth({ v: { email: 'v@example.com', emailVerified: true }, p: { emailVerified: false } });
  assert.deepEqual(await EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 'v', audience: 'teacher' }), { ok: true, alreadyVerified: true });
  assert.equal((await mails(db, 'v@example.com')).length, 0);
  await assert.rejects(EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 'p', audience: 'teacher' }), { code: 'failed-precondition' });
  await assert.rejects(EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 'missing', audience: 'teacher' }), { code: 'not-found' });
  await assert.rejects(EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: '', audience: 'teacher' }), { code: 'unauthenticated' });
  await deleteApp(app);
});

test('resending is throttled: one minute apart and a daily cap, both recover', async () => {
  const { app, db } = await newDb('ev4');
  const auth = fakeAuth({ t: { email: 't@example.com', emailVerified: false } });
  const send = (now) => EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 't', audience: 'teacher', now });
  const t0 = 10_000_000;
  await send(t0);
  await assert.rejects(send(t0 + 1000), (e) => e.code === 'resource-exhausted' && e.details.reason === 'cooldown');
  for (let i = 1; i < EV.MAX_PER_WINDOW; i++) await send(t0 + i * (EV.COOLDOWN_MS + 1));
  await assert.rejects(send(t0 + EV.MAX_PER_WINDOW * (EV.COOLDOWN_MS + 1)), (e) => e.code === 'resource-exhausted' && e.details.reason === 'daily-limit');
  await send(t0 + EV.WINDOW_MS + 1); // a new day starts over
  assert.equal((await mails(db, 't@example.com')).length, EV.MAX_PER_WINDOW + 1);
  await deleteApp(app);
});

test('a failure to create the link gives the slot back', async () => {
  const { app, db } = await newDb('ev5');
  const auth = fakeAuth({ f: { email: 'f@example.com', emailVerified: false } });
  auth.generateEmailVerificationLink = async () => {
    throw Object.assign(new Error('boom'), { code: 'auth/internal-error' });
  };
  await assert.rejects(EV.sendVerificationEmail(db, auth, { FieldValue }, { uid: 'f', audience: 'teacher', now: 5_000_000 }), { code: 'internal' });
  const auth2 = fakeAuth({ f: { email: 'f@example.com', emailVerified: false } });
  const ok = await EV.sendVerificationEmail(db, auth2, { FieldValue }, { uid: 'f', audience: 'teacher', now: 5_000_001 });
  assert.equal(ok.ok, true);
  await deleteApp(app);
});

test('isEmailVerified reads the token claim', () => {
  assert.equal(EV.isEmailVerified({ email_verified: true }), true);
  assert.equal(EV.isEmailVerified({ email_verified: false }), false);
  assert.equal(EV.isEmailVerified({}), false);
  assert.equal(EV.isEmailVerified(undefined), false);
});
