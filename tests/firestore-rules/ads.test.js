// platform_ads + customFeatureOverrides rules. Run against the emulator (npm test in this folder, or from the repo root).
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8095').split(':');
const t = new Date(Date.now() - 2000);
let env;
const as = (u, c = {}) => env.authenticatedContext(u, c).firestore(DB);
const anon = () => env.unauthenticatedContext().firestore(DB);
const owner = () => as('OWN', { email: 'marwandesouqhi@gmail.com', email_verified: true });
const ad = (o = {}) => ({ title: 't', sponsorName: 's', bannerMode: 'template', placement: 'both', isActive: true, impressionsCount: 0, clicksCount: 0, headline: 'h', ctaText: 'c', targetUrl: 'https://x.com', createdAt: t, updatedAt: t, ...o });
const { increment } = require('firebase/firestore');

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) } });
  await env.withSecurityRulesDisabled(async (s) => { await s.firestore(DB).collection('platform_owners').doc('OWN').set({ seeded: true }); });
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(DB);
    await d.collection('platform_ads').doc('A1').set(ad());
    await d.collection('platform_ads').doc('A2').set(ad({ isActive: false }));
    await d.collection('teacher_workspaces').doc('TCH-ABCDE').set({ createdByUid: 'OWN', ownerUid: 'T1', teacherName: 'م', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'starter', planName: 'S', planMaxStudents: 50, planMaxAssistants: 0, subscriptionStatus: 'active_free', createdAt: t, updatedAt: t });
  });
});
after(async () => env && env.cleanup());

test('ads: read rules', async () => {
  for (const db of [anon(), as('T1'), as('STU1')]) {
    await assertSucceeds(db.collection('platform_ads').doc('A1').get());
    await assertSucceeds(db.collection('platform_ads').where('isActive', '==', true).get());
    await assertFails(db.collection('platform_ads').doc('A2').get());     // inactive hidden
    await assertFails(db.collection('platform_ads').get());               // unfiltered list leaks inactive
  }
  await assertSucceeds(owner().collection('platform_ads').doc('A2').get());
});

test('ads: only owner creates / edits content / deletes', async () => {
  await assertSucceeds(owner().collection('platform_ads').doc('A3').set(ad()));
  for (const db of [anon(), as('T1')]) {
    await assertFails(db.collection('platform_ads').doc('A4').set(ad()));
    await assertFails(db.collection('platform_ads').doc('A1').update({ targetUrl: 'https://evil.com', updatedAt: t }));
    await assertFails(db.collection('platform_ads').doc('A1').update({ isActive: false }));
    await assertFails(db.collection('platform_ads').doc('A1').delete());
  }
  await assertFails(owner().collection('platform_ads').doc('bad id!').set(ad()));
  await assertFails(owner().collection('platform_ads').doc('A5').set(ad({ bannerMode: 'html' })));
  await assertFails(owner().collection('platform_ads').doc('A5').set(ad({ placement: 'everywhere' })));
});

test('ads: counters move by exactly +1, only on active ads', async () => {
  const { doc, updateDoc, increment: inc } = require('firebase/firestore');
  const d = as('T1');
  const ref = d.collection('platform_ads').doc('A1');
  await assertSucceeds(ref.update({ impressionsCount: 1 }));
  await assertFails(ref.update({ impressionsCount: 50 }));
  await assertFails(ref.update({ impressionsCount: 0 }));
  await assertSucceeds(ref.update({ clicksCount: 1 }));
  await assertFails(ref.update({ clicksCount: 99 }));
  await assertFails(ref.update({ impressionsCount: 2, clicksCount: 2 }));
  await assertFails(d.collection('platform_ads').doc('A2').update({ impressionsCount: 1 }));
});

test('workspace customFeatureOverrides: owner only', async () => {
  const ref = (db) => db.collection('teacher_workspaces').doc('TCH-ABCDE');
  await assertFails(ref(as('T1')).update({ customFeatureOverrides: { hideAds: true }, updatedAt: new Date(Date.now() - 1000) }));
  await assertFails(ref(as('T1')).update({ planFeatures: { qrAttendance: true }, updatedAt: new Date(Date.now() - 1000) }));
  await assertSucceeds(ref(owner()).update({ customFeatureOverrides: { hideAds: true }, updatedAt: new Date(Date.now() - 1000) }));
});

test('owner self-heal profile (admin gate): create + update as PLATFORM_OWNER; others cannot', async () => {
  const p = new Date(Date.now() - 1000);
  const o = owner();
  await assertSucceeds(o.collection('users').doc('OWN').set({ userId: 'OWN', displayName: 'مالك', accountMode: 'PLATFORM_OWNER', webPortalAllowed: true, createdAt: p, updatedAt: p }));
  await env.withSecurityRulesDisabled(async (c) => c.firestore(DB).collection('users').doc('OWN').set({ userId: 'OWN', displayName: 'مالك', accountMode: 'TEACHER', createdAt: t, updatedAt: t }));
  await assertSucceeds(o.collection('users').doc('OWN').update({ accountMode: 'PLATFORM_OWNER', webPortalAllowed: true, updatedAt: p }));
  await assertFails(as('T9').collection('users').doc('T9').set({ userId: 'T9', displayName: 'x', accountMode: 'PLATFORM_OWNER', webPortalAllowed: true, createdAt: p, updatedAt: p }));
  await assertFails(as('EVIL', { email: 'marwandesouqhi@gmail.com', email_verified: false }).collection('users').doc('EVIL').set({ userId: 'EVIL', displayName: 'x', accountMode: 'PLATFORM_OWNER', webPortalAllowed: true, createdAt: p, updatedAt: p }));
});

test('assistant web activation batch (claim code + staff_access + ASSISTANT profile)', async () => {
  const p = new Date(Date.now() - 1000);
  await env.withSecurityRulesDisabled(async (c) => c.firestore(DB).collection('assistant_codes').doc('AST-WEB1').set({ teacherId: 'T1', teacherName: 'م', assistantName: 'مساعد', assistantCode: 'AST-WEB1', canScanQr: true, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, createdAt: t, updatedAt: t }));
  const payload = (uid, over = {}) => ({ assistantUid: uid, teacherId: 'T1', teacherName: 'م', assistantName: 'مساعد', assistantCode: 'AST-WEB1', active: true, canScanQr: true, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, createdAt: p, updatedAt: p, ...over });
  const prof = { userId: 'AW1', displayName: 'مساعد', accountMode: 'ASSISTANT', webPortalAllowed: true, assignedTeacherId: 'T1', assignedTeacherName: 'م', assistantCode: 'AST-WEB1', createdAt: p, updatedAt: p };
  const run = (db, uid, over = {}, pr = prof) => { const b = db.batch(); b.update(db.collection('assistant_codes').doc('AST-WEB1'), { claimedByUid: uid, updatedAt: p }); b.set(db.collection('staff_access').doc(uid), payload(uid, over)); b.set(db.collection('users').doc(uid), { ...pr, userId: uid }); return b.commit(); };
  // privilege escalation: assistant asks for more permissions than the invite grants
  await assertFails(run(as('AW1'), 'AW1', { canManageSubscriptions: true }));
  // pointing at another teacher
  await assertFails(run(as('AW1'), 'AW1', { teacherId: 'T2' }));
  // as TEACHER profile smuggled with staff access is still denied by profile rule when webPortalAllowed false
  await assertSucceeds(run(as('AW1'), 'AW1'));
  // code can't be claimed twice by someone else
  await assertFails(run(as('AW2'), 'AW2'));
  // activated assistant now sees only T1 data
  await assertSucceeds(as('AW1').collection('attendance').where('teacherId', '==', 'T1').get());
  // the invite allows scanning only: student records (phones, fees, notes) stay closed
  await assertFails(as('AW1').collection('students').where('teacherId', '==', 'T1').get());
  await assertFails(as('AW1').collection('attendance').where('teacherId', '==', 'T2').get());
  await assertFails(as('AW1').collection('students').where('teacherId', '==', 'T2').get());
  await assertFails(as('AW1').collection('workspace_keys').doc('T2').get());
});
