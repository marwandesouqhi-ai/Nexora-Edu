// New team permissions: canManageAutomations and canInspectWorkspaces (read-only preview).
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
let env;
const as = (uid) => env.authenticatedContext(uid, { email_verified: true }).firestore(DB);
const member = (perms, active = true) => ({
  uid: 'x', displayName: 'm', email: 'm@example.com', roleTitle: 'r', active, permissions: perms,
  createdBy: 'OWNER', createdAt: new Date(), updatedAt: new Date(),
});
const auto = { enabled: true, intervalHours: 24, config: {} };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-audit',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.doc('platform_owners/OWNER').set({ ok: true });
    await db.doc('admin_team/AUTO').set(member({ canManageAutomations: true }));
    await db.doc('admin_team/INSPECT').set(member({ canInspectWorkspaces: true }));
    await db.doc('admin_team/INSPECT_OFF').set(member({ canInspectWorkspaces: true }, false));
    await db.doc('admin_team/OTHER').set(member({ canManageSupport: true }));
    await db.doc('platform_automations/digest').set(auto);
    await db.doc('students/S1').set({ teacherId: 'T1', fullName: 'a' });
    await db.doc('attendance_sessions/T1_2026-01-01').set({ teacherId: 'T1', entries: {} });
    await db.doc('teacher_expenses/E1').set({ teacherId: 'T1', amount: 5 });
    await db.doc('workspace_keys/T1').set({ teacherId: 'T1', keyMaterial: 'k' });
  });
});
after(async () => { if (env) await env.cleanup(); });

test('canManageAutomations can read and switch automations', async () => {
  await assertSucceeds(as('AUTO').doc('platform_automations/digest').get());
  await assertSucceeds(as('AUTO').doc('platform_automations/digest').update({ enabled: false }));
  await assertSucceeds(as('AUTO').doc('platform_automations/security').set(auto));
});

test('team members without canManageAutomations cannot touch automations', async () => {
  await assertFails(as('OTHER').doc('platform_automations/digest').get());
  await assertFails(as('OTHER').doc('platform_automations/digest').update({ enabled: false }));
  await assertFails(as('INSPECT').doc('platform_automations/digest').get());
});

test('canInspectWorkspaces can read teacher data', async () => {
  await assertSucceeds(as('INSPECT').doc('students/S1').get());
  await assertSucceeds(as('INSPECT').doc('attendance_sessions/T1_2026-01-01').get());
  await assertSucceeds(as('INSPECT').doc('teacher_expenses/E1').get());
  await assertSucceeds(as('INSPECT').doc('workspace_keys/T1').get());
});

test('canInspectWorkspaces never allows writing teacher data', async () => {
  await assertFails(as('INSPECT').doc('students/S1').update({ fullName: 'b' }));
  await assertFails(as('INSPECT').doc('students/S1').delete());
  await assertFails(as('INSPECT').doc('teacher_expenses/E9').set({ teacherId: 'T1', amount: 1 }));
  await assertFails(as('INSPECT').doc('attendance_sessions/T1_2026-01-01').update({ entries: { a: 1 } }));
});

test('without canInspectWorkspaces (or when inactive) the expense and key reads stay closed', async () => {
  await assertFails(as('OTHER').doc('teacher_expenses/E1').get());
  await assertFails(as('OTHER').doc('workspace_keys/T1').get());
  await assertFails(as('INSPECT_OFF').doc('teacher_expenses/E1').get());
  await assertFails(as('INSPECT_OFF').doc('workspace_keys/T1').get());
});

test('the owner keeps inspect and automation access', async () => {
  await assertSucceeds(as('OWNER').doc('teacher_expenses/E1').get());
  await assertSucceeds(as('OWNER').doc('platform_automations/digest').get());
});
