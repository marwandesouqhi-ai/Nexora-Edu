// Releasing a slot right after taking it: the workspace's lastCounterEventId already holds that id.
// The decrement must still pass, and must still count each release only once.
// The batches mirror the writers in web-teacher/src/lib/firestoreApi.ts and web-admin.
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, writeBatch, increment, serverTimestamp } = require('firebase/firestore');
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
  // The rules find the workspace through the teacher's profile.
  await seed((f) => f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t }));
  await seed((f) => f.doc('teacher_workspaces/TCH-ABCDE').set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', planMaxStudents: null, planMaxAssistants: null, studentsCount: 0, assistantsCount: 0, createdAt: t, updatedAt: t }));
});

const counter = (b, d, field, by, id) =>
  b.update(ref(d, 'teacher_workspaces/TCH-ABCDE'), { [field]: increment(by), lastCounterEventId: id, updatedAt: serverTimestamp() });
const summary = (b, d, by) =>
  b.set(ref(d, 'workspace_summaries/T1'), { teacherId: 'T1', activeStudentsCount: increment(by), updatedAt: serverTimestamp() }, { merge: true });
const count = async (field) => {
  let value;
  await seed(async (f) => { value = (await f.doc('teacher_workspaces/TCH-ABCDE').get()).data()[field]; });
  return value;
};

const addStudent = (id, d = as('T1')) => {
  const b = writeBatch(d);
  b.set(ref(d, `students/${id}`), { teacherId: 'T1', teacherName: 'a', fullName: id, gradeLevel: 'g', groupName: 'g', monthlyFee: 100, currency: 'EGP', joinCode: 'STU-AAAAA', status: 'ACTIVE', createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  summary(b, d, 1);
  counter(b, d, 'studentsCount', 1, id);
  return b.commit();
};
const softDelete = (b, d, id) => b.update(ref(d, `students/${id}`), { isDeleted: true, deletedAt: serverTimestamp(), status: 'INACTIVE', updatedAt: serverTimestamp() });
const deleteStudent = (id, { d = as('T1'), times = 1 } = {}) => {
  const b = writeBatch(d);
  softDelete(b, d, id);
  summary(b, d, -1);
  for (let i = 0; i < times; i++) counter(b, d, 'studentsCount', -1, id);
  return b.commit();
};

test('the student added last can be deleted, and is counted off only once', async () => {
  await assertSucceeds(addStudent('S1'));
  await assertSucceeds(addStudent('S2'));
  await assertSucceeds(deleteStudent('S2'));
  assert.equal(await count('studentsCount'), 1);
  await assertFails(deleteStudent('S2')); // already deleted
  const d = as('T1');
  const alone = writeBatch(d);
  counter(alone, d, 'studentsCount', -1, 'S2');
  await assertFails(alone.commit()); // a decrement with no deletion in the batch
  assert.equal(await count('studentsCount'), 1);
});

test('one deletion cannot take two off the counter in the same batch', async () => {
  await assertSucceeds(addStudent('S1'));
  await assertSucceeds(addStudent('S2'));
  await assertFails(deleteStudent('S2', { times: 2 })); // lastCounterEventId already S2
  await assertFails(deleteStudent('S1', { times: 2 })); // lastCounterEventId is another id
  assert.equal(await count('studentsCount'), 2);
});

test('an older student can still be deleted', async () => {
  await assertSucceeds(addStudent('S1'));
  await assertSucceeds(addStudent('S2'));
  await assertSucceeds(deleteStudent('S1'));
  assert.equal(await count('studentsCount'), 1);
});

test('an assistant who manages students can delete the one they just added', async () => {
  await seed((f) => f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canManageStudents: true }));
  await assertSucceeds(addStudent('S1', as('A1')));
  await assertSucceeds(deleteStudent('S1', { d: as('A1') }));
  assert.equal(await count('studentsCount'), 0);
});

const invite = (code) => {
  const d = as('T1');
  const b = writeBatch(d);
  b.set(ref(d, `assistant_codes/${code}`), { teacherId: 'T1', teacherName: 'a', assistantName: 'h', assistantCode: code, canScanQr: true, canManageStudents: true, canManageSubscriptions: false, canSendGroupMessages: false, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  counter(b, d, 'assistantsCount', 1, code);
  return b.commit();
};

test('an unclaimed invite can be rolled back right after it was made', async () => {
  await assertSucceeds(invite('AST-AAAAA'));
  const d = as('T1');
  const rollback = () => {
    const b = writeBatch(d);
    b.delete(ref(d, 'assistant_codes/AST-AAAAA'));
    counter(b, d, 'assistantsCount', -1, 'AST-AAAAA');
    return b.commit();
  };
  await assertSucceeds(rollback());
  await assertFails(rollback());
  assert.equal(await count('assistantsCount'), 0);
});

test('an assistant can be deactivated again after being reactivated', async () => {
  await seed(async (f) => {
    await f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', teacherName: 'a', assistantName: 'h', assistantCode: 'AST-AAAAA', active: true, canScanQr: true, canManageStudents: true, canManageSubscriptions: false, canSendGroupMessages: false, createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').update({ assistantsCount: 1 });
  });
  const d = as('T1');
  const setActive = (active) => {
    const b = writeBatch(d);
    b.update(ref(d, 'staff_access/A1'), { active, updatedAt: serverTimestamp() });
    counter(b, d, 'assistantsCount', active ? 1 : -1, 'A1');
    return b.commit();
  };
  await assertSucceeds(setActive(false));
  await assertSucceeds(setActive(true));
  await assertSucceeds(setActive(false));
  await assertFails(setActive(false)); // already inactive
  assert.equal(await count('assistantsCount'), 0);
  assert.equal((await getDoc(ref(d, 'staff_access/A1'))).data().active, false);
});
