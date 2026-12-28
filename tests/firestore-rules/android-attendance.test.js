// What the Android app writes for attendance (queueAttendance and markPresent in app/src/main/java/com/nexora/edu/data/FaslyRepository.kt).
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { collection, doc, getDoc, getDocs, limit, orderBy, query, serverTimestamp, where, writeBatch } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
const DAY = '2026-12-28';
const G1 = `g${'a'.repeat(20)}`;
const G2 = `g${'b'.repeat(20)}`;
let env;
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
const read = async (p) => { let v; await seed(async (f) => { v = (await f.doc(p).get()).data(); }); return v; };

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-android-attendance', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (f) => {
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', studentsCount: 0, assistantsCount: 1, createdAt: t, updatedAt: t });
    await f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canScanQr: true, canManageStudents: false, canManageSubscriptions: false, createdAt: t, updatedAt: t });
    await f.doc('staff_access/A2').set({ assistantUid: 'A2', teacherId: 'T1', active: true, canScanQr: false, canManageStudents: true, canManageSubscriptions: false, createdAt: t, updatedAt: t });
    for (let i = 0; i < 10; i++) await f.doc(`students/s${i}`).set({ teacherId: 'T1', fullName: `s${i}` });
  });
});

const save = (uid, role, ids, { groupId = G1, status = 'PRESENT', isNew = true } = {}) => {
  const d = env.authenticatedContext(uid).firestore(DB);
  const b = writeBatch(d);
  const row = (s) => ({ studentId: s, studentName: s, ...(groupId ? { groupId } : {}), groupName: 'x', studentUid: null, guardianUid: null, status, checkInTime: '10:00', checkOutTime: null, notes: null });
  const entries = Object.fromEntries(ids.map((s) => [groupId ? `${s}_${groupId}` : s, { ...row(s), checkInMillis: 1, checkOutMillis: null, recordedBy: role, recordedByUid: uid, recordedByRole: role }]));
  b.set(doc(d, 'attendance_sessions', `T1_${DAY}`), { teacherId: 'T1', dateKey: DAY, entries, updatedAt: serverTimestamp() }, { merge: true });
  for (const s of ids) {
    b.set(doc(d, 'attendance', `${s}_${DAY}${groupId ? `_${groupId}` : ''}`), { teacherId: 'T1', dateKey: DAY, ...row(s), updatedAt: serverTimestamp(), ...(isNew ? { recordedBy: role, createdAt: serverTimestamp() } : {}) }, { merge: true });
  }
  return b.commit();
};

test('two groups on one day are two entries', async () => {
  await assertSucceeds(save('T1', 'TEACHER', ['s0']));
  await assertSucceeds(save('T1', 'TEACHER', ['s0'], { groupId: G2, status: 'ABSENT' }));
  const { entries } = await read(`attendance_sessions/T1_${DAY}`);
  assert.deepEqual([entries[`s0_${G1}`].status, entries[`s0_${G2}`].status], ['PRESENT', 'ABSENT']);
  assert.equal((await read(`attendance/s0_${DAY}_${G2}`)).status, 'ABSENT');
});

test('an entry can be corrected again and again, by the assistant too', async () => {
  await assertSucceeds(save('T1', 'TEACHER', ['s0']));
  await assertSucceeds(save('A1', 'ASSISTANT', ['s0'], { status: 'LATE', isNew: false }));
  await assertSucceeds(save('T1', 'TEACHER', ['s0'], { status: 'ABSENT', isNew: false }));
  const own = await read(`attendance/s0_${DAY}_${G1}`);
  assert.deepEqual([own.status, own.recordedBy], ['ABSENT', 'TEACHER']);
});

test('an old day is corrected in place, with or without a record of its own', async () => {
  await seed((f) => f.doc(`attendance_sessions/T1_${DAY}`).set({ teacherId: 'T1', dateKey: DAY, entries: { s0: { status: 'PRESENT', groupName: 'x' }, s1: { status: 'PRESENT', groupName: 'x' } }, updatedAt: t }));
  await seed((f) => f.doc(`attendance/s1_${DAY}`).set({ teacherId: 'T1', studentId: 's1', studentName: 's1', groupName: 'x', dateKey: DAY, status: 'PRESENT', recordedBy: 'TEACHER', createdAt: t, updatedAt: t }));
  await assertSucceeds(save('A1', 'ASSISTANT', ['s0'], { groupId: null, status: 'LATE' }));
  await assertSucceeds(save('A1', 'ASSISTANT', ['s1'], { groupId: null, status: 'LATE', isNew: false }));
});

test('a whole part of a class is saved at once, by the assistant who only takes attendance', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => `s${i}`);
  await assertSucceeds(save('A1', 'ASSISTANT', ids));
  await assertSucceeds(save('T1', 'TEACHER', ids, { groupId: G2 }));
});

test('without the attendance permission nothing is saved', async () => {
  await assertFails(save('A2', 'ASSISTANT', ['s0']));
});

test('the assistant who only takes attendance reads the timetable and the sheet, not the student records', async () => {
  await seed(async (f) => {
    await f.doc('class_schedules/c1').set({ teacherId: 'T1', groupName: 'x', dayOfWeek: 'MON', startTime: '4:00', recipientUids: [], createdAt: t, updatedAt: t });
    await f.doc(`session_changes/c1_${DAY}`).set({ teacherId: 'T1', kind: 'CANCELLED', scheduleId: 'c1', dateKey: DAY, groupName: 'x', startTime: '4:00', createdAt: t });
  });
  const d = env.authenticatedContext('A1').firestore(DB);
  const of = (c, ...rest) => getDocs(query(collection(d, c), where('teacherId', '==', 'T1'), ...rest));
  assert.equal((await assertSucceeds(of('class_schedules', limit(100)))).size, 1);
  assert.equal((await assertSucceeds(of('session_changes', where('dateKey', '>=', '2026-12-21'), orderBy('dateKey'), limit(100)))).size, 1);
  await assertSucceeds(getDoc(doc(d, 'attendance_sessions', 'T1_2026-12-20')));
  await assertFails(of('students', limit(25)));
});
