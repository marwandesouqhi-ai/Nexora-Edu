// Single-class changes and the activity log: written by the server only, and read only inside the workspace.
const { test, before, after } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-session-rules', firestore: { rules: readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') } });
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('session_changes/c1').set({ teacherId: 'T1', dateKey: '2026-12-24', kind: 'CANCELLED' });
    await f.doc('activity_log/a1').set({ teacherId: 'T1', type: 'PAYMENT' });
  });
});
after(() => env.cleanup());
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore(DB);

test('the teacher reads both; nobody else does, and nobody writes them', async () => {
  for (const p of ['session_changes/c1', 'activity_log/a1']) {
    await assertSucceeds(as('T1').doc(p).get());
    await assertFails(as('T2').doc(p).get());
    await assertFails(as('KID').doc(p).get());
    await assertFails(env.unauthenticatedContext().firestore(DB).doc(p).get());
    await assertFails(as('T1').doc(p).update({ kind: 'X' }));
    await assertFails(as('T1').doc(p).delete());
  }
  await assertFails(as('T1').doc('activity_log/new').set({ teacherId: 'T1', type: 'PAYMENT' }));
  await assertFails(as('T1').doc('session_changes/new').set({ teacherId: 'T1', kind: 'EXTRA' }));
});
