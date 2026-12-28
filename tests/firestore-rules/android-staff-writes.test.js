// What the Android app writes for assistants (app/src/main/java/com/nexora/edu/data/WorkspaceExtensionRepository.kt).
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { doc, writeBatch, updateDoc, increment, serverTimestamp, collection, query, where, limit, getDocs, orderBy } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
const WS = 'teacher_workspaces/TCH-ABCDE';
let env;
const as = (u) => env.authenticatedContext(u).firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
const ref = (d, p) => doc(d, ...p.split('/'));
const read = async (p) => { let v; await seed(async (f) => { v = (await f.doc(p).get()).data(); }); return v; };
const staff = (extra) => ({ assistantUid: 'A1', teacherId: 'T1', teacherName: 'a', assistantName: 'h', assistantCode: 'AST-AAAAA', active: true, canScanQr: false, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, createdAt: t, updatedAt: t, ...extra });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-android-staff', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed((f) => f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t }));
  await seed((f) => f.doc(WS).set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', planMaxStudents: null, planMaxAssistants: null, studentsCount: 0, assistantsCount: 1, createdAt: t, updatedAt: t }));
});

const setActive = (active) => {
  const d = as('T1');
  const b = writeBatch(d);
  b.update(ref(d, 'staff_access/A1'), { active, updatedAt: serverTimestamp() });
  b.update(ref(d, WS), { assistantsCount: increment(active ? 1 : -1), lastCounterEventId: 'A1', updatedAt: serverTimestamp() });
  return b.commit();
};

test('one switch is saved and the others stay as the web left them', async () => {
  await seed((f) => f.doc('staff_access/A1').set(staff({ canManageExams: true })));
  for (const field of ['canManageLessons', 'canManageRequests', 'canReviewPayments', 'canScanQr']) {
    await assertSucceeds(updateDoc(ref(as('T1'), 'staff_access/A1'), { [field]: true, updatedAt: serverTimestamp() }));
  }
  const saved = await read('staff_access/A1');
  assert.deepEqual([saved.canManageExams, saved.canManageLessons, saved.canManageRequests, saved.canReviewPayments, saved.canManageStudents], [true, true, true, true, false]);
});

test('an assistant cannot give themselves a permission', async () => {
  await seed((f) => f.doc('staff_access/A1').set(staff()));
  await assertFails(updateDoc(ref(as('A1'), 'staff_access/A1'), { canReviewPayments: true, updatedAt: serverTimestamp() }));
});

test('stopping and restarting an assistant moves the count', async () => {
  await seed((f) => f.doc('staff_access/A1').set(staff()));
  await assertSucceeds(setActive(false));
  assert.equal((await read(WS)).assistantsCount, 0);
  await assertFails(updateDoc(ref(as('T1'), 'staff_access/A1'), { active: true, updatedAt: serverTimestamp() }));
  await assertSucceeds(setActive(true));
  assert.equal((await read(WS)).assistantsCount, 1);
});

test('each permission opens its own lists and no other', async () => {
  const lists = {
    exams: (d) => getDocs(query(collection(d, 'exam_results'), where('teacherId', '==', 'T1'), limit(5))),
    lessons: (d) => getDocs(query(collection(d, 'online_lessons'), where('teacherId', '==', 'T1'), limit(5))),
    requests: (d) => getDocs(query(collection(d, 'enrollment_requests'), where('teacherId', '==', 'T1'), orderBy('createdAt', 'desc'), limit(5))),
    payments: (d) => getDocs(query(collection(d, 'manual_payments'), where('teacherId', '==', 'T1'), where('needsReview', '==', true), orderBy('createdAt', 'desc'), limit(5))),
  };
  await seed(async (f) => {
    await f.doc('exam_results/E1').set({ teacherId: 'T1' });
    await f.doc('online_lessons/L1').set({ teacherId: 'T1' });
    await f.doc('enrollment_requests/R1').set({ teacherId: 'T1', createdAt: t });
    await f.doc('manual_payments/P1').set({ teacherId: 'T1', needsReview: true, createdAt: t });
  });
  const field = { exams: 'canManageExams', lessons: 'canManageLessons', requests: 'canManageRequests', payments: 'canReviewPayments' };
  for (const granted of Object.keys(lists)) {
    await seed((f) => f.doc('staff_access/A1').set(staff({ canManageLessons: false, canManageRequests: false, [field[granted]]: true })));
    for (const [name, list] of Object.entries(lists)) await (name === granted ? assertSucceeds : assertFails)(list(as('A1')));
  }
});

// AssistantAccountCreator in app/src/main/java/com/nexora/edu/data/AssistantAccounts.kt
const CODE = 'AST-BBBBBBBBBB';
const PERMS = { canScanQr: true, canManageStudents: true, canManageSubscriptions: false, canSendGroupMessages: false, canManageExams: true, canManageLessons: false, canManageRequests: false, canReviewPayments: false };
const stamps = () => ({ createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
const move = (b, d, by) => b.update(ref(d, WS), { assistantsCount: increment(by), lastCounterEventId: CODE, updatedAt: serverTimestamp() });
const reserve = () => {
  const d = as('T1');
  const b = writeBatch(d);
  b.set(ref(d, `assistant_codes/${CODE}`), { ...PERMS, teacherId: 'T1', teacherName: 'a', assistantName: 'h', assistantPhone: '01000000000', assistantCode: CODE, ...stamps() });
  move(b, d, 1);
  return b.commit();
};
const claim = (uid, perms = PERMS) => {
  const d = as(uid);
  const b = writeBatch(d);
  b.update(ref(d, `assistant_codes/${CODE}`), { claimedByUid: uid, updatedAt: serverTimestamp() });
  b.set(ref(d, `staff_access/${uid}`), { ...perms, assistantUid: uid, teacherId: 'T1', teacherName: 'a', assistantName: 'h', assistantUsername: 'h', assistantEmail: 'h@example.com', assistantPhone: '01000000000', assistantCode: CODE, active: true, ...stamps() });
  b.set(ref(d, `users/${uid}`), { userId: uid, displayName: 'h', username: 'h', accountMode: 'ASSISTANT', webPortalAllowed: true, mustChangePassword: true, assignedTeacherId: 'T1', assignedTeacherName: 'a', assistantCode: CODE, phone: '01000000000', ...stamps() });
  return b.commit();
};

test('the app creates an assistant: the teacher reserves, the new account claims', async () => {
  await assertSucceeds(reserve());
  await assertSucceeds(claim('N1'));
  assert.equal((await read(WS)).assistantsCount, 2);
  assert.equal((await read('users/N1')).mustChangePassword, true);
  await assertFails(claim('N2'));
});

test('the new account cannot take more than the teacher gave', async () => {
  await assertSucceeds(reserve());
  await assertFails(claim('N1', { ...PERMS, canReviewPayments: true }));
});

test('a failed creation gives the place back', async () => {
  await assertSucceeds(reserve());
  const d = as('T1');
  const b = writeBatch(d);
  b.delete(ref(d, `assistant_codes/${CODE}`));
  move(b, d, -1);
  await assertSucceeds(b.commit());
  assert.equal((await read(WS)).assistantsCount, 1);
});
