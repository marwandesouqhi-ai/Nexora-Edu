// Self-signup follows the admin-managed Starter plan, and an expired trial is read-only.
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, writeBatch, setDoc, updateDoc, deleteDoc } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const DAY = 86_400_000;
const t = new Date(Date.now() - 5000);
const now = () => new Date(Date.now() - 500);
const inDays = (d) => new Date(Date.now() + d * DAY - 1000);
const off = { whatsappAlerts: false, qrAttendance: false, nfcAttendance: false, examsModule: false, financialReports: false, multiTeacher: false };
let env;
const as = (u) => env.authenticatedContext(u).firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
const starter = (o) => ({ name: 'Starter', tier: 'TRIAL', price: 0, durationDays: 15, maxStudents: 30, maxAssistants: 0, active: true, ...o });
const ws = (o) => ({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'starter', planName: 'S', planMaxStudents: 30, planMaxAssistants: 0, planFeatures: off, planExpiresAt: inDays(15), subscriptionStatus: 'active_free', createdAt: t, updatedAt: t, ...o });
const signup = (o) => setDoc(doc(as('T1'), 'teacher_workspaces', 'TCH-ABCDE'), ws(o));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed((f) => f.doc('platform_plans/starter').set(starter()));
});

test('signup with the Starter plan limits and trial length works', async () => {
  await assertSucceeds(signup({}));
});

test('signup cannot raise limits, extend the trial or drop the expiry', async () => {
  await assertFails(signup({ planMaxStudents: 50 }));
  await assertFails(signup({ planMaxStudents: null }));
  await assertFails(signup({ planMaxAssistants: 1 }));
  await assertFails(signup({ planExpiresAt: inDays(16) }));
  await assertFails(signup({ planExpiresAt: null }));
  const { planExpiresAt, ...noExpiry } = ws();
  await assertFails(setDoc(doc(as('T1'), 'teacher_workspaces', 'TCH-ABCDE'), noExpiry));
});

test('signup follows an admin change to the Starter plan', async () => {
  await seed((f) => f.doc('platform_plans/starter').set(starter({ maxStudents: 40, durationDays: 7 })));
  await assertFails(signup({}));
  await assertSucceeds(signup({ planMaxStudents: 40, planExpiresAt: inDays(7) }));
});

test('signup is denied when the Starter plan is missing or inactive', async () => {
  await seed((f) => f.doc('platform_plans/starter').set(starter({ active: false })));
  await assertFails(signup({}));
  await seed((f) => f.doc('platform_plans/starter').delete());
  await assertFails(signup({}));
});

const student = (id, o) => ({ teacherId: 'T1', teacherName: 'a', fullName: id, gradeLevel: 'g', groupName: 'g', monthlyFee: 100, currency: 'EGP', joinCode: 'STU-AAAAA', status: 'ACTIVE', createdAt: t, updatedAt: t, ...o });
const attendance = () => ({ teacherId: 'T1', studentId: 'S1', studentName: 'S1', groupName: 'g', dateKey: '2026-12-16', status: 'PRESENT', recordedBy: 'TEACHER', createdAt: now(), updatedAt: now() });
const addStudent = () => {
  const d = as('T1');
  const b = writeBatch(d);
  b.set(doc(d, 'students', 'S2'), student('S2', { createdAt: now(), updatedAt: now() }));
  b.update(doc(d, 'teacher_workspaces', 'TCH-ABCDE'), { studentsCount: 2, updatedAt: now() });
  return b.commit();
};
const workspaceWith = (o) => seed(async (f) => {
  await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
  await f.doc('teacher_workspaces/TCH-ABCDE').set(ws({ studentsCount: 1, ...o }));
  await f.doc('students/S1').set(student('S1'));
});

test('a running trial can write', async () => {
  await workspaceWith({});
  await assertSucceeds(addStudent());
  await assertSucceeds(setDoc(doc(as('T1'), 'attendance', 'S1_2026-12-16'), attendance()));
});

test('an expired trial can read and ask for support but cannot change data', async () => {
  await workspaceWith({ planExpiresAt: inDays(-1) });
  const d = as('T1');
  await assertSucceeds(getDoc(doc(d, 'students', 'S1')));
  await assertFails(addStudent());
  await assertFails(updateDoc(doc(d, 'students', 'S1'), { fullName: 'n', updatedAt: now() }));
  await assertFails(deleteDoc(doc(d, 'students', 'S1')));
  await assertFails(setDoc(doc(d, 'attendance', 'S1_2026-12-16'), attendance()));
  await assertFails(setDoc(doc(d, 'attendance_sessions', 'T1_2026-12-16'), { teacherId: 'T1', dateKey: '2026-12-16', entries: {}, updatedAt: now() }));
  await assertFails(setDoc(doc(d, 'workspace_summaries', 'T1'), { teacherId: 'T1', updatedAt: now() }));
  await assertSucceeds(setDoc(doc(d, 'support_tickets', 'TKT1'), { reporterUid: 'T1', reporterName: 'a', reporterEmail: '', reporterRole: 'TEACHER', category: 'SUBSCRIPTION', subject: 's', description: 'd', status: 'OPEN', createdAt: now(), updatedAt: now() }));
});

test('an expired paid plan is not turned read-only by the trial rule', async () => {
  await workspaceWith({ planId: 'pro-monthly', planExpiresAt: inDays(-1) });
  await assertSucceeds(setDoc(doc(as('T1'), 'attendance', 'S1_2026-12-16'), attendance()));
});
