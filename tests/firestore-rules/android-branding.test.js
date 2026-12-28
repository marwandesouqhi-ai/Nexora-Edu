// The read and the write of the centre's name and logo in the Android app (app/src/main/java/com/nexora/edu/data/BrandingRepository.kt).
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { collection, doc, getDocs, limit, query, serverTimestamp, updateDoc, where } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
let env;
const as = (uid) => env.authenticatedContext(uid).firestore(DB);
const read = (uid) => getDocs(query(collection(as(uid), 'teacher_workspaces'), where('ownerUid', '==', 'T1'), limit(1)));
const save = (uid, branding) => updateDoc(doc(as(uid), 'teacher_workspaces', 'TCH-ABCDE'), { branding, updatedAt: serverTimestamp() });
const branding = { centerName: 'سنتر النور', tagline: null, logoDataUrl: `data:image/webp;base64,${'A'.repeat(109228)}`, accentColor: null };

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-android-branding', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    for (const id of ['T1', 'T2']) await f.doc(`users/${id}`).set({ userId: id, displayName: 'a', accountMode: 'TEACHER', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', studentsCount: 0, assistantsCount: 1, createdAt: t, updatedAt: t });
    await f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canScanQr: true, canSendGroupMessages: true, canManageStudents: true, canManageSubscriptions: true, createdAt: t, updatedAt: t });
  });
});
after(async () => env && env.cleanup());

test('the teacher saves the largest logo the app makes, and the assistant sees it', async () => {
  await assertSucceeds(save('T1', branding));
  assert.equal((await assertSucceeds(read('A1'))).docs[0].data().branding.centerName, 'سنتر النور');
});

test('nobody else changes it, and another teacher cannot read it', async () => {
  await assertFails(save('A1', branding));
  await assertFails(save('T2', branding));
  await assertFails(read('T2'));
});

test('the default look comes back', async () => {
  await assertSucceeds(save('T1', null));
  assert.equal((await assertSucceeds(read('T1'))).docs[0].data().branding, null);
});
