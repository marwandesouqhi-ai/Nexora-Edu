// platform_automations: only the platform owner edits switches; results come from Cloud Functions.
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
let env;
const as = (uid) => env.authenticatedContext(uid, { email_verified: true }).firestore(DB);
const settings = (extra = {}) => ({ enabled: true, intervalHours: 24, config: { retentionDays: 7 }, ...extra });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-audit',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.doc('platform_owners/OWNER').set({ ok: true });
    await db.doc('platform_automations/digest').set(settings({ lastStatus: 'ok', lastRunAt: new Date() }));
  });
});
after(async () => { if (env) await env.cleanup(); });

test('the owner can create and change a switch', async () => {
  await assertSucceeds(as('OWNER').doc('platform_automations/security').set(settings()));
  await assertSucceeds(as('OWNER').doc('platform_automations/digest').update({ enabled: false, intervalHours: 12, config: { lookbackDays: 3 } }));
});

test('the owner can switch the event alerts', async () => {
  await assertSucceeds(as('OWNER').doc('platform_automations/planAlerts').set({ enabled: false, intervalHours: 24, config: {} }));
  await assertSucceeds(as('OWNER').doc('platform_automations/supportAlerts').set({ enabled: true, intervalHours: 24, config: {} }));
});

test('the owner cannot write run results or unknown automations', async () => {
  await assertFails(as('OWNER').doc('platform_automations/digest').update({ lastStatus: 'alert' }));
  await assertFails(as('OWNER').doc('platform_automations/digest').update({ lastRunAt: new Date() }));
  await assertFails(as('OWNER').doc('platform_automations/other').set(settings()));
  await assertFails(as('OWNER').doc('platform_automations/monitoring').set({ ...settings(), lastStatus: 'ok' }));
});

test('the owner cannot set a bad interval or delete', async () => {
  await assertFails(as('OWNER').doc('platform_automations/digest').update({ intervalHours: 0 }));
  await assertFails(as('OWNER').doc('platform_automations/digest').update({ intervalHours: 9999 }));
  await assertFails(as('OWNER').doc('platform_automations/digest').delete());
});

test('no one else can read or write', async () => {
  await assertFails(as('TEACHER').doc('platform_automations/digest').get());
  await assertFails(as('TEACHER').doc('platform_automations/digest').update({ enabled: true }));
  await assertFails(as('TEACHER').doc('platform_automations/backup').set(settings()));
  await assertFails(env.unauthenticatedContext().firestore(DB).doc('platform_automations/digest').get());
});
