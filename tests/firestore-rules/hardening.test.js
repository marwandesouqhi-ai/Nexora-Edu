// Regressions for the 2026-12 audit (S1, S2, S3, S5): abuse is denied, honest flows still work.
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, writeBatch, updateDoc, setDoc } = require('firebase/firestore');
const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
const now = () => new Date(Date.now() - 500);
let env;
const as = (u) => env.authenticatedContext(u).firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
const ws = (o) => ({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'starter', planName: 'S', planMaxStudents: 50, planMaxAssistants: 2, subscriptionStatus: 'active_free', createdAt: t, updatedAt: t, ...o });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());

// No plans any more: a new teacher gets a free, unlimited workspace and nothing else can be claimed at sign-up.
// The signer must have confirmed their email address (see email-verification.test.js for the rest of that gate).
const all = { whatsappAlerts: true, qrAttendance: true, nfcAttendance: true, examsModule: true, financialReports: true, multiTeacher: true };
const asVerified = (u) => env.authenticatedContext(u, { email_verified: true }).firestore(DB);
const free = (uid, o) => ({ createdByUid: uid, ownerUid: uid, teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ZZZZZ', status: 'ACTIVE', planId: 'free', planName: 'مجاني', planMaxStudents: null, planMaxAssistants: null, planFeatures: all, subscriptionStatus: 'active', createdAt: t, updatedAt: t, ...o });

test('H1 self-signup cannot claim a paid plan, a cap, an expiry or extra feature flags', async () => {
  await env.clearFirestore();
  const d = asVerified('T9');
  const mine = (o) => setDoc(doc(d, 'teacher_workspaces', 'TCH-ZZZZZ'), free('T9', o));
  await assertFails(mine({ planId: 'pro-monthly' }));
  await assertFails(mine({ planId: 'starter', planMaxStudents: 100, planMaxAssistants: 0, planExpiresAt: new Date(Date.now() + 14 * 86_400_000), subscriptionStatus: 'active_free' }));
  await assertFails(mine({ planFeatures: { examsModule: true, financialReports: true } }));
  await assertFails(mine({ planFeatures: { ...all, customBranding: true } }));
  await assertFails(mine({ planMaxStudents: 100 }));
  await assertFails(mine({ planMaxAssistants: 2 }));
  await assertFails(mine({ planExpiresAt: new Date(Date.now() + 14 * 86_400_000) }));
  await assertFails(mine({ studentsCount: 50 }));
  await assertSucceeds(mine({})); // the honest shape passes, so the denials above are about the claims
});

test('H1b honest self-signup still works', async () => {
  await env.clearFirestore();
  await assertSucceeds(setDoc(doc(asVerified('T9'), 'teacher_workspaces', 'TCH-ZZZZZ'), free('T9')));
});

test('H2 borrowing another teacher paid workspace is denied', async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-PAID1', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-PAID1').set(ws({ ownerUid: 'OTHER', workspaceCode: 'TCH-PAID1', planFeatures: { financialReports: true } }));
  });
  const d = as('T1');
  await assertFails(setDoc(doc(d, 'teacher_expenses', 'E1'), { teacherId: 'T1', monthKey: '2026-12', category: 'OTHER', title: 'r', amount: 5, currency: 'EGP', expenseDateLabel: '2026-12-15', notes: null, createdAt: now(), updatedAt: now() }));
});

test('H3 restoring a soft-deleted student is denied', async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set(ws({ studentsCount: 1 }));
    await f.doc('students/S1').set({ teacherId: 'T1', teacherName: 'a', subject: 'x', fullName: 'n', gradeLevel: 'g', groupName: 'g', monthlyFee: 100, currency: 'EGP', joinCode: 'STU-AAAAA', status: 'INACTIVE', isDeleted: true, createdAt: t, updatedAt: t });
  });
  await assertFails(updateDoc(doc(as('T1'), 'students', 'S1'), { isDeleted: false, updatedAt: now() }));
});

test('H5 deleting a claimed assistant code does not free a seat', async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set(ws({ assistantsCount: 1 }));
    await f.doc('assistant_codes/AST-AAAAA').set({ teacherId: 'T1', teacherName: 'a', assistantName: 'b', assistantCode: 'AST-AAAAA', canScanQr: true, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, claimedByUid: 'AS1', createdAt: t, updatedAt: t });
  });
  const d = as('T1');
  const b = writeBatch(d);
  b.delete(doc(d, 'assistant_codes', 'AST-AAAAA'));
  b.update(doc(d, 'teacher_workspaces', 'TCH-ABCDE'), { assistantsCount: 0, lastCounterEventId: 'AST-AAAAA', updatedAt: now() });
  await assertFails(b.commit());
});

test('S2 a teacher cannot hop to a second self-made workspace', async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set(ws({}));
    await f.doc('teacher_workspaces/TCH-SECND').set(ws({ workspaceCode: 'TCH-SECND' }));
    await f.doc('teacher_workspaces/TCH-OWNER').set(ws({ createdByUid: 'OWN', workspaceCode: 'TCH-OWNER' }));
  });
  const d = as('T1');
  await assertFails(updateDoc(doc(d, 'users', 'T1'), { workspaceCode: 'TCH-SECND', updatedAt: now() }));
  await assertSucceeds(updateDoc(doc(d, 'users', 'T1'), { workspaceCode: 'TCH-OWNER', updatedAt: now() }));
});

test('S2 honest signup writes profile and workspace together; a foreign code is denied', async () => {
  await env.clearFirestore();
  const d = asVerified('T9');
  const user = { userId: 'T9', displayName: 'a', accountMode: 'TEACHER', webPortalAllowed: true, workspaceCode: 'TCH-ZZZZZ', createdAt: now(), updatedAt: now() };
  const b = writeBatch(d);
  b.set(doc(d, 'users', 'T9'), user);
  b.set(doc(d, 'teacher_workspaces', 'TCH-ZZZZZ'), free('T9'));
  await assertSucceeds(b.commit());
  // T8 has a confirmed email as well, so this is refused because the workspace belongs to T9.
  await assertFails(setDoc(doc(asVerified('T8'), 'users', 'T8'), { ...user, userId: 'T8' }));
});
