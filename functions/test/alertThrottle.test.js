const { test } = require('node:test');
const assert = require('node:assert');
const { initializeApp, deleteApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { allowAlert, WINDOW_MS, PER_ACTOR, PER_KIND } = require('../alertThrottle');

test('alerts are capped per sender and per kind, and recover after the window', async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
  const app = initializeApp({ projectId: 'throttle-test' }, 'throttle');
  const db = getFirestore(app);
  const t0 = Date.now();
  for (let i = 0; i < PER_ACTOR; i++) assert.equal(await allowAlert(db, 'security', 'spammer', t0), true);
  assert.equal(await allowAlert(db, 'security', 'spammer', t0), false);
  assert.equal(await allowAlert(db, 'security', 'honest', t0), true);
  assert.equal(await allowAlert(db, 'support', 'spammer', t0), true);
  let sent = PER_ACTOR + 1;
  for (let i = 0; i < PER_KIND * 2; i++) if (await allowAlert(db, 'security', `bot${i}`, t0)) sent++;
  assert.equal(sent, PER_KIND);
  assert.equal(await allowAlert(db, 'security', 'spammer', t0 + WINDOW_MS + 1), true);
  await deleteApp(app);
});
