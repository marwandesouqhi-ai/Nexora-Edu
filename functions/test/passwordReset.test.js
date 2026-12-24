const { test } = require('node:test');
const assert = require('node:assert');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const PR = require('../passwordReset');

function fakeAuth(users) {
  const calls = { lookups: 0, links: 0 };
  return {
    calls,
    getUserByEmail: async (email) => {
      calls.lookups += 1;
      const u = users[email];
      if (!u) throw Object.assign(new Error('no user'), { code: 'auth/user-not-found' });
      return u;
    },
    generatePasswordResetLink: async (email) => {
      calls.links += 1;
      return `https://example.firebaseapp.com/__/auth/action?mode=resetPassword&oobCode=CODE${calls.links}&apiKey=k&lang=en`;
    },
  };
}

async function newDb(name) {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
  const app = initializeApp({ projectId: 'pr-test' }, name);
  return { app, db: getFirestore(app) };
}

const mails = async (db, to) => (await db.collection('mail').where('to', '==', to).get()).docs.map((d) => d.data());
const ask = (db, auth, args) => PR.requestPasswordReset(db, auth, { FieldValue }, args);

test('queues a password_reset mail whose link points at our own /reset/confirm page', async () => {
  const { app, db } = await newDb('pr1');
  const auth = fakeAuth({ 'teacher1@example.com': { displayName: 'أ. سلمى', disabled: false } });
  const r = await ask(db, auth, { email: ' Teacher1@Example.com ', audience: 'teacher', origin: 'https://evil.example', now: 1_000_000 });
  assert.equal(r.ok, true);
  const [m] = await mails(db, 'teacher1@example.com');
  assert.equal(m.template.name, 'password_reset');
  assert.equal(m.template.data.userName, 'أ. سلمى');
  assert.equal(m.template.data.expiryMinutes, '60');
  // the caller cannot choose the origin outside the emulator, and the Firebase-hosted domain never appears
  assert.equal(m.template.data.resetLink, 'https://teachers.nexoraedu.app/reset/confirm?oobCode=CODE1');
  assert.equal(JSON.stringify(m).includes('firebaseapp.com'), false);
  await deleteApp(app);
});

test('students get the student site; admins reset on the teachers site; the emulator may use localhost', async () => {
  const { app, db } = await newDb('pr2');
  const auth = fakeAuth({
    's@example.com': { disabled: false },
    'a@example.com': { displayName: 'Admin', disabled: false },
    'l@example.com': { disabled: false },
  });
  await ask(db, auth, { email: 's@example.com', audience: 'student', now: 1 });
  const [s] = await mails(db, 's@example.com');
  assert.equal(s.template.data.resetLink.startsWith('https://nexoraedu.app/reset/confirm?oobCode='), true);
  assert.equal(s.template.data.userName, 'عزيزي المستخدم');
  await ask(db, auth, { email: 'a@example.com', audience: 'admin', now: 1 });
  assert.equal((await mails(db, 'a@example.com'))[0].template.data.resetLink.startsWith('https://teachers.nexoraedu.app/reset/confirm'), true);
  await ask(db, auth, { email: 'l@example.com', audience: 'teacher', origin: 'http://localhost:5173', emulator: true, now: 1 });
  await ask(db, auth, { email: 'a@example.com', audience: 'admin', origin: 'http://localhost:5174', emulator: true, now: 100_000 });
  assert.equal((await mails(db, 'a@example.com')).some((m) => m.template.data.resetLink.startsWith('http://localhost:5173/reset/confirm?oobCode=')), true);
  assert.equal((await mails(db, 'l@example.com'))[0].template.data.resetLink.startsWith('http://localhost:5173/reset/confirm?oobCode='), true);
  await deleteApp(app);
});

test('an unknown or disabled address gets the same reply and no mail', async () => {
  const { app, db } = await newDb('pr3');
  const auth = fakeAuth({ 'off@example.com': { disabled: true } });
  const known = await ask(db, auth, { email: 'off@example.com', audience: 'teacher', now: 10 });
  const unknown = await ask(db, auth, { email: 'ghost@example.com', audience: 'teacher', now: 10 });
  assert.deepEqual(unknown, known);
  assert.equal((await mails(db, 'off@example.com')).length, 0);
  assert.equal((await mails(db, 'ghost@example.com')).length, 0);
  assert.equal(auth.calls.links, 0);
  await deleteApp(app);
});

test('invalid addresses are refused before anything is touched', async () => {
  const { app, db } = await newDb('pr4');
  const auth = fakeAuth({});
  for (const email of ['', 'nope', 'a@b', undefined, 42, `${'x'.repeat(170)}@example.com`]) {
    await assert.rejects(ask(db, auth, { email, audience: 'teacher' }), { code: 'invalid-argument' });
  }
  assert.equal(auth.calls.lookups, 0);
  await deleteApp(app);
});

test('requests are throttled per address: one minute apart and a daily cap, for unknown addresses too', async () => {
  const { app, db } = await newDb('pr5');
  const auth = fakeAuth({ 't@example.com': { disabled: false } });
  for (const email of ['t@example.com', 'nobody@example.com']) {
    const send = (now) => ask(db, auth, { email, audience: 'teacher', now });
    const t0 = 10_000_000;
    await send(t0);
    await assert.rejects(send(t0 + 1000), (e) => e.code === 'resource-exhausted' && e.details.reason === 'cooldown');
    for (let i = 1; i < PR.MAX_PER_WINDOW; i++) await send(t0 + i * (PR.COOLDOWN_MS + 1));
    await assert.rejects(send(t0 + PR.MAX_PER_WINDOW * (PR.COOLDOWN_MS + 1)), (e) => e.code === 'resource-exhausted' && e.details.reason === 'daily-limit');
    await send(t0 + PR.WINDOW_MS + 1); // a new day starts over
  }
  assert.equal((await mails(db, 't@example.com')).length, PR.MAX_PER_WINDOW + 1);
  await deleteApp(app);
});

test('a failure to create the link gives the slot back', async () => {
  const { app, db } = await newDb('pr6');
  const auth = fakeAuth({ 'f@example.com': { disabled: false } });
  const original = auth.generatePasswordResetLink;
  auth.generatePasswordResetLink = async () => {
    throw Object.assign(new Error('boom'), { code: 'auth/internal-error' });
  };
  await assert.rejects(ask(db, auth, { email: 'f@example.com', audience: 'teacher', now: 5_000_000 }), { code: 'internal' });
  auth.generatePasswordResetLink = original;
  const ok = await ask(db, auth, { email: 'f@example.com', audience: 'teacher', now: 5_000_001 });
  assert.equal(ok.ok, true);
  assert.equal((await mails(db, 'f@example.com')).length, 1);
  await deleteApp(app);
});

test('the mail never carries the one-time code anywhere but the link', async () => {
  const { app, db } = await newDb('pr7');
  const auth = fakeAuth({ 'c@example.com': { disabled: false } });
  await ask(db, auth, { email: 'c@example.com', audience: 'teacher', now: 7 });
  const [m] = await mails(db, 'c@example.com');
  assert.deepEqual(Object.keys(m.template.data).sort(), ['expiryMinutes', 'resetLink', 'userName']);
  assert.equal(m.template.data.resetLink.includes('apiKey'), false);
  await deleteApp(app);
});

test('a stranger asking for my address uses up their own attempts, not mine; the mailbox still has a total cap', async () => {
  const { app, db } = await newDb('pr7');
  const auth = fakeAuth({ 'me@example.com': { disabled: false } });
  const t0 = 50_000_000;
  const send = (caller, i) => ask(db, auth, { email: 'me@example.com', audience: 'teacher', caller, now: t0 + i * (PR.COOLDOWN_MS + 1) });
  for (let i = 0; i < PR.MAX_PER_WINDOW; i++) await send('6.6.6.6', i);
  await assert.rejects(send('6.6.6.6', PR.MAX_PER_WINDOW), (e) => e.details.reason === 'daily-limit');
  await send('41.1.1.1', PR.MAX_PER_WINDOW); // the owner, from their own connection, at the same moment
  let sent = PR.MAX_PER_WINDOW + 1;
  for (let c = 0; sent < PR.MAX_TOTAL_PER_WINDOW; c++) { await send(`7.7.7.${c}`, sent); sent++; }
  await assert.rejects(send('8.8.8.8', sent), (e) => e.details.reason === 'daily-limit');
  const all = await mails(db, 'me@example.com');
  assert.equal(all.length, PR.MAX_TOTAL_PER_WINDOW);
  assert.ok(all.every((m) => m.expireAt.toMillis() > Date.now()));
  await deleteApp(app);
});
