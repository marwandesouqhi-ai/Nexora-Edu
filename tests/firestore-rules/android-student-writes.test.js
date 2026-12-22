// The student add / delete batches of the Android app (app/src/main/java/com/nexora/edu/data/FaslyRepository.kt).
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, writeBatch, increment, serverTimestamp } = require('firebase/firestore');
const assert = require('node:assert');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
let env;
const as = (u) => env.authenticatedContext(u).firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
const ref = (d, p) => doc(d, ...p.split('/'));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed((f) => f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t }));
  await seed((f) => f.doc('teacher_workspaces/TCH-ABCDE').set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', planMaxStudents: null, planMaxAssistants: null, studentsCount: 0, assistantsCount: 0, createdAt: t, updatedAt: t }));
});

const summary = (b, d, by) =>
  b.set(ref(d, 'workspace_summaries/T1'), { teacherId: 'T1', totalStudents: increment(by), activeStudents: increment(by), totalExpectedMonthlyFee: increment(100 * by), updatedAt: serverTimestamp() }, { merge: true });
const counter = (b, d, by, id) =>
  b.update(ref(d, 'teacher_workspaces/TCH-ABCDE'), { studentsCount: increment(by), lastCounterEventId: id, updatedAt: serverTimestamp() });
const read = async (p) => {
  let value;
  await seed(async (f) => { value = (await f.doc(p).get()).data(); });
  return value;
};
const count = async () => (await read('teacher_workspaces/TCH-ABCDE')).studentsCount;

const addStudent = (id, d = as('T1')) => {
  const b = writeBatch(d);
  const code = { teacherId: 'T1', teacherName: 'a', subject: 'x', studentId: id, gradeLevel: 'g', groupName: 'g', createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  b.set(ref(d, `students/${id}`), { teacherId: 'T1', teacherName: 'a', subject: 'x', fullName: id, normalizedFullName: id, gradeLevel: 'g', groupName: 'g', monthlyFee: 100, currency: 'ج.م', joinCode: `STU-${id}AAA`, guardianCode: `PAR-${id}AAA`, status: 'ACTIVE', encrypted: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  b.set(ref(d, `student_codes/STU-${id}AAA`), code);
  b.set(ref(d, `guardian_codes/PAR-${id}AAA`), code);
  summary(b, d, 1);
  counter(b, d, 1, id);
  return b.commit();
};

const deleteStudent = (id, d = as('T1')) => {
  const b = writeBatch(d);
  b.update(ref(d, `students/${id}`), { isDeleted: true, deletedAt: serverTimestamp(), status: 'INACTIVE', updatedAt: serverTimestamp() });
  b.delete(ref(d, `student_codes/STU-${id}AAA`));
  b.delete(ref(d, `guardian_codes/PAR-${id}AAA`));
  summary(b, d, -1);
  counter(b, d, -1, id);
  return b.commit();
};

test('a student added from the app is accepted and counted', async () => {
  await assertSucceeds(addStudent('S1'));
  assert.equal(await count(), 1);
});

test('an assistant who manages students can add from the app', async () => {
  await seed((f) => f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canManageStudents: true }));
  await assertSucceeds(addStudent('S1', as('A1')));
  assert.equal(await count(), 1);
});

test('a deletion from the app frees the slot and keeps the record', async () => {
  await assertSucceeds(addStudent('S1'));
  await assertSucceeds(addStudent('S2'));
  await assertSucceeds(deleteStudent('S1'));
  assert.equal(await count(), 1);
  assert.equal((await read('students/S1')).isDeleted, true);
});
