// The reads and the write of the parents' daily summary in the Android app (app/src/main/java/com/nexora/edu/data/DailyDigestRepository.kt).
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { arrayUnion, collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
const DAY = '2026-12-28';
let env;
const as = (uid) => env.authenticatedContext(uid).firestore(DB);
const list = (d, c, field, ...rest) => getDocs(query(collection(d, c), where(field, '==', 'T1'), ...rest));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-android-digest', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', studentsCount: 0, assistantsCount: 2, createdAt: t, updatedAt: t });
    const staff = { teacherId: 'T1', active: true, canManageStudents: false, canManageSubscriptions: false, createdAt: t, updatedAt: t };
    await f.doc('staff_access/A1').set({ ...staff, assistantUid: 'A1', canScanQr: true, canSendGroupMessages: true });
    await f.doc('staff_access/A2').set({ ...staff, assistantUid: 'A2', canScanQr: true, canSendGroupMessages: false });
    await f.doc('exam_results/e1').set({ teacherId: 'T1', studentId: 's1', examDateLabel: DAY });
    await f.doc('exam_results/e2').set({ teacherId: 'T1', studentId: 's1', examDateLabel: '28/12/2026' });
    await f.doc('exam_results/e3').set({ teacherId: 'T1', studentId: 's1', examDateLabel: '2026-12-27' });
    await f.doc('subscriptions/s1_2026-12').set({ teacherId: 'T1', studentId: 's1', monthKey: '2026-12', status: 'PAID' });
  });
});
after(async () => env && env.cleanup());

const mark = (uid, studentId) =>
  setDoc(doc(as(uid), 'digest_logs', `T1_${DAY}`), { teacherId: 'T1', dateKey: DAY, sentStudentIds: arrayUnion(studentId), updatedAt: serverTimestamp() }, { merge: true });

test('the teacher reads the day, with the grades of the app and of the site', async () => {
  const d = as('T1');
  await assertSucceeds(getDoc(doc(d, 'attendance_sessions', `T1_${DAY}`)));
  assert.equal((await assertSucceeds(list(d, 'exam_results', 'teacherId', where('examDateLabel', 'in', [DAY, '28/12/2026'])))).size, 2);
  assert.equal((await assertSucceeds(list(d, 'subscriptions', 'teacherId', where('monthKey', '==', '2026-12')))).size, 1);
  assert.equal((await assertSucceeds(list(d, 'teacher_workspaces', 'ownerUid', limit(1)))).size, 1);
});

test('sent summaries add up, whoever sent them', async () => {
  await assertFails(getDoc(doc(as('T1'), 'digest_logs', `T1_${DAY}`))); // refused until the first one, and read as "none"
  await assertSucceeds(mark('T1', 's1'));
  await assertSucceeds(mark('A1', 's2'));
  assert.deepEqual((await assertSucceeds(getDoc(doc(as('A1'), 'digest_logs', `T1_${DAY}`)))).data().sentStudentIds, ['s1', 's2']);
});

test('an assistant without the payments permission gets no fees, and without messages records nothing', async () => {
  await assertFails(list(as('A1'), 'subscriptions', 'teacherId', where('monthKey', '==', '2026-12')));
  await assertFails(mark('A2', 's3'));
});
