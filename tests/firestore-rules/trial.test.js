// Self-signup opens a free, unlimited workspace (no plans) once the sign-up email is confirmed.
// The legacy Starter trial (daily limits, read-only once expired) still applies to workspaces that have not been moved to 'free' yet.
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { doc, getDoc, writeBatch, setDoc, updateDoc, deleteDoc, arrayUnion, serverTimestamp } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const DAY = 86_400_000;
const t = new Date(Date.now() - 5000);
const now = () => new Date(Date.now() - 500);
const inDays = (d) => new Date(Date.now() + d * DAY - 1000);
const off = { whatsappAlerts: false, qrAttendance: false, nfcAttendance: false, examsModule: false, financialReports: false, multiTeacher: false };
const allOn = Object.fromEntries(Object.keys(off).map((k) => [k, true]));
const cairo = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
const today = cairo();
const usageRef = (d) => doc(d, 'daily_usage', 'T1');
const usage = (o) => ({ teacherId: 'T1', day: today, updatedAt: serverTimestamp(), ...o });
let env;
const as = (u) => env.authenticatedContext(u).firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
const starter = (o) => ({ name: 'Starter', tier: 'TRIAL', price: 0, durationDays: 15, maxStudents: 100, maxAssistants: 0, active: true, ...o });
const ws = (o) => ({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'starter', planName: 'S', planMaxStudents: 100, planMaxAssistants: 0, planFeatures: allOn, planExpiresAt: inDays(15), subscriptionStatus: 'active_free', createdAt: t, updatedAt: t, ...o });
const asVerified = (u) => env.authenticatedContext(u, { email_verified: true }).firestore(DB);
// What a new teacher's workspace looks like now: no plans, free for everyone.
const free = (o) => ({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', planName: 'مجاني', planMaxStudents: null, planMaxAssistants: null, planFeatures: allOn, subscriptionStatus: 'active', createdAt: t, updatedAt: t, ...o });
const signup = (o, d = asVerified('T1')) => setDoc(doc(d, 'teacher_workspaces', 'TCH-ABCDE'), free(o));

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed((f) => f.doc('platform_plans/starter').set(starter()));
});

test('signup opens a free workspace with no student cap, no assistant cap and no expiry', async () => {
  await assertSucceeds(signup({}));
});

test('signup needs a confirmed email address', async () => {
  await assertFails(signup({}, as('T1'))); // the token carries no email_verified claim
  await assertFails(signup({}, env.authenticatedContext('T1', { email_verified: false }).firestore(DB)));
  await assertSucceeds(signup({}));
});

test('signup cannot pick another plan, set a cap, add an expiry or change the status', async () => {
  await assertFails(signup({ planId: 'starter' }));
  await assertFails(signup({ planId: 'pro-monthly' }));
  await assertFails(signup({ planMaxStudents: 50 }));
  await assertFails(signup({ planMaxAssistants: 1 }));
  await assertFails(signup({ planExpiresAt: inDays(15) }));
  await assertFails(signup({ subscriptionStatus: 'active_free' }));
  const { planId, ...noPlan } = free();
  await assertFails(setDoc(doc(asVerified('T1'), 'teacher_workspaces', 'TCH-ABCDE'), noPlan));
  await assertSucceeds(signup({})); // the honest shape passes, so the denials above are about the claims
});

test('signup is created with every feature on, not a partial, missing or extended set', async () => {
  await assertFails(signup({ planFeatures: off }));
  await assertFails(signup({ planFeatures: { examsModule: true } }));
  await assertFails(signup({ planFeatures: { ...allOn, extra: true } }));
  const { planFeatures, ...none } = free();
  await assertFails(setDoc(doc(asVerified('T1'), 'teacher_workspaces', 'TCH-ABCDE'), none));
  await assertSucceeds(signup({}));
});

test('signup no longer depends on the old Starter plan document', async () => {
  await seed((f) => f.doc('platform_plans/starter').delete());
  await assertSucceeds(signup({}));
});

const student = (id, o) => ({ teacherId: 'T1', teacherName: 'a', fullName: id, gradeLevel: 'g', groupName: 'g', monthlyFee: 100, currency: 'EGP', joinCode: 'STU-AAAAA', status: 'ACTIVE', createdAt: t, updatedAt: t, ...o });
const attendance = () => ({ teacherId: 'T1', studentId: 'S1', studentName: 'S1', groupName: 'g', dateKey: '2026-12-16', status: 'PRESENT', recordedBy: 'TEACHER', createdAt: now(), updatedAt: now() });
const addStudent = (id = 'S2', count = 2, { counted = true } = {}) => {
  const d = as('T1');
  const b = writeBatch(d);
  if (counted) b.set(usageRef(d), usage({ students: arrayUnion(id) }), { merge: true });
  b.set(doc(d, 'students', id), student(id, { createdAt: now(), updatedAt: now() }));
  b.update(doc(d, 'teacher_workspaces', 'TCH-ABCDE'), { studentsCount: count, lastCounterEventId: id, updatedAt: now() });
  return b.commit();
};
const attend = (sid, { counted = true, sheet = false, data = {} } = {}) => {
  const d = as('T1');
  const b = writeBatch(d);
  if (counted) b.set(usageRef(d), usage({ attendance: { '2026-12-16': arrayUnion(sid) } }), { merge: true });
  b.set(doc(d, 'attendance', `${sid}_2026-12-16`), { ...attendance(), studentId: sid, studentName: sid, ...data });
  if (sheet) b.set(doc(d, 'attendance_sessions', 'T1_2026-12-16'), { teacherId: 'T1', dateKey: '2026-12-16', entries: { [sid]: { status: 'PRESENT' } }, updatedAt: now() }, { merge: true });
  return b.commit();
};
const limits = (o) => seed((f) => f.doc('platform_plans/starter').set(starter({ dailyLimits: { students: 2, attendance: 2, payments: 1, examResults: 1, ...o } })));
const students = (...ids) => seed(async (f) => {
  for (const id of ids) await f.doc(`students/${id}`).set(student(id));
});
const workspaceWith = (o) => seed(async (f) => {
  await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
  await f.doc('teacher_workspaces/TCH-ABCDE').set(ws({ studentsCount: 1, ...o }));
  await f.doc('students/S1').set(student('S1'));
});

test('a running trial can write', async () => {
  await workspaceWith({});
  await assertSucceeds(addStudent());
  await assertSucceeds(attend('S1', { sheet: true }));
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

test('trial writes must be listed in today usage', async () => {
  await workspaceWith({});
  await assertFails(addStudent('S2', 2, { counted: false }));
  await assertFails(attend('S1', { counted: false }));
  await assertFails(attend('S1', { counted: false, data: { recordedBy: 'STUDENT' } }));
  await assertFails(setDoc(doc(as('T1'), 'attendance_sessions', 'T1_2026-12-16'), { teacherId: 'T1', dateKey: '2026-12-16', entries: { S1: {} }, updatedAt: now() }));
});

test('daily student and attendance limits are enforced and follow the plan', async () => {
  await limits();
  await workspaceWith({});
  await assertSucceeds(addStudent('S2', 2));
  await assertSucceeds(addStudent('S3', 3));
  await assertFails(addStudent('S4', 4));
  await assertSucceeds(attend('S1', { sheet: true }));
  await assertSucceeds(attend('S2', { sheet: true }));
  await assertFails(attend('S3', { sheet: true }));
  await assertFails(setDoc(doc(as('T1'), 'attendance_sessions', 'T1_2026-12-16'), { teacherId: 'T1', dateKey: '2026-12-16', entries: { S3: {} }, updatedAt: now() }, { merge: true }));
  // editing an already counted entry is free
  await assertSucceeds(setDoc(doc(as('T1'), 'attendance_sessions', 'T1_2026-12-16'), { entries: { S1: { status: 'LATE' } }, updatedAt: now() }, { merge: true }));
  await limits({ students: 3 });
  await assertSucceeds(addStudent('S4', 4));
});

test('default limits apply when the plan has none', async () => {
  await workspaceWith({});
  const d = as('T1');
  const ids = (n) => Array.from({ length: n }, (_, i) => `p${i}`);
  await assertFails(setDoc(usageRef(d), usage({ students: ids(11) })));
  await assertSucceeds(setDoc(usageRef(d), usage({ students: ids(10) })));
});

test('the daily counter cannot be reset, shrunk, deleted or moved to another day', async () => {
  await limits();
  await workspaceWith({});
  await assertSucceeds(addStudent('S2', 2));
  await assertSucceeds(attend('S1'));
  const d = as('T1');
  await assertFails(deleteDoc(usageRef(d)));
  await assertFails(setDoc(usageRef(d), usage({})));
  await assertFails(setDoc(usageRef(d), usage({ students: ['x'], attendance: { '2026-12-16': ['S1'] } })));
  await assertFails(setDoc(usageRef(d), usage({ students: ['S2'] })));
  await assertFails(setDoc(usageRef(d), usage({ students: ['S2'], attendance: { '2026-12-16': [] } })));
  for (const offset of [-2, -1, 1, 2]) {
    const day = cairo(new Date(Date.now() + offset * DAY));
    await assertFails(setDoc(usageRef(d), usage({ day, students: ['S9'] })));
  }
  await assertFails(setDoc(doc(d, 'daily_usage', 'T1-other'), usage({ students: [] })));
  await assertFails(setDoc(usageRef(as('T2')), usage({})));
  await assertFails(getDoc(usageRef(as('T2'))));
});

test('a new day starts from zero', async () => {
  await limits();
  await workspaceWith({});
  await seed((f) => f.doc('daily_usage/T1').set({ teacherId: 'T1', day: '2020-01-01', students: ['a', 'b'], updatedAt: t }));
  const d = as('T1');
  await assertFails(setDoc(usageRef(d), usage({ students: ['a', 'b', 'c'] })));
  await assertSucceeds(setDoc(usageRef(d), usage({ students: ['c'] })));
});

test('payments and exam grades are limited per day', async () => {
  await limits();
  await workspaceWith({});
  await students('S2');
  const pay = (sid, paid, { counted = true } = {}) => {
    const d = as('T1');
    const b = writeBatch(d);
    const id = `${sid}_2026-12`;
    if (counted) b.set(usageRef(d), usage({ payments: arrayUnion(id) }), { merge: true });
    b.set(doc(d, 'subscriptions', id), { teacherId: 'T1', studentId: sid, studentName: sid, groupName: 'g', monthKey: '2026-12', monthLabel: 'm', amount: 100, paidAmount: paid, currency: 'EGP', status: 'PARTIAL', paymentMethod: 'CASH', createdAt: t, updatedAt: now() });
    return b.commit();
  };
  await assertFails(pay('S1', 10, { counted: false }));
  await assertSucceeds(pay('S1', 10));
  await assertFails(pay('S2', 10));
  await assertSucceeds(pay('S1', 20));
  const exam = (id) => {
    const d = as('T1');
    const b = writeBatch(d);
    b.set(usageRef(d), usage({ exams: arrayUnion(id) }), { merge: true });
    b.set(doc(d, 'exam_results', id), { teacherId: 'T1', studentId: 'S1', studentName: 'S1', groupName: 'g', examTitle: 'e', score: 5, maxScore: 10, examDateLabel: '2026-12-16', createdAt: now(), updatedAt: now() });
    return b.commit();
  };
  await assertSucceeds(exam('E1'));
  await assertFails(exam('E2'));
});

test('paid plans have no daily limits', async () => {
  await limits({ students: 0, attendance: 0 });
  await workspaceWith({ planId: 'pro-monthly' });
  await assertSucceeds(addStudent('S2', 2, { counted: false }));
  await assertSucceeds(attend('S1', { counted: false, sheet: true }));
});

test('a free workspace has no daily limits, no student cap and never expires', async () => {
  await limits({ students: 0, attendance: 0 }); // the old Starter catalogue is irrelevant to it
  await seed(async (f) => {
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set(free({ studentsCount: 500 }));
    await f.doc('students/S1').set(student('S1'));
  });
  await assertSucceeds(addStudent('S2', 501, { counted: false }));
  await assertSucceeds(attend('S1', { counted: false, sheet: true }));
  await assertSucceeds(updateDoc(doc(as('T1'), 'students', 'S1'), { fullName: 'n', updatedAt: now() }));
});

test('an assistant works within the same daily limits', async () => {
  await limits({ students: 1, attendance: 1 });
  await workspaceWith({ planMaxAssistants: 1 });
  await seed((f) => f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canManageStudents: true, canScanQr: true, canManageSubscriptions: true }));
  const d = as('A1');
  const add = (id, count) => {
    const b = writeBatch(d);
    b.set(usageRef(d), usage({ students: arrayUnion(id) }), { merge: true });
    b.set(doc(d, 'students', id), student(id, { createdAt: now(), updatedAt: now() }));
    b.update(doc(d, 'teacher_workspaces', 'TCH-ABCDE'), { studentsCount: count, lastCounterEventId: id, updatedAt: now() });
    return b.commit();
  };
  const mark = (sid) => {
    const b = writeBatch(d);
    b.set(usageRef(d), usage({ attendance: { '2026-12-16': arrayUnion(sid) } }), { merge: true });
    b.set(doc(d, 'attendance', `${sid}_2026-12-16`), { ...attendance(), studentId: sid, studentName: sid, recordedBy: 'ASSISTANT' });
    b.set(doc(d, 'attendance_sessions', 'T1_2026-12-16'), { teacherId: 'T1', dateKey: '2026-12-16', entries: { [sid]: { status: 'PRESENT' } }, updatedAt: now() }, { merge: true });
    return b.commit();
  };
  await assertSucceeds(add('S2', 2));
  await assertFails(add('S3', 3));
  await assertSucceeds(mark('S1'));
  await assertFails(mark('S2'));
});

// Edits run the most helper calls per write; they must stay under the rules' expression limit.
for (const who of ['T1', 'A1']) {
  test(`${who === 'T1' ? 'the teacher' : 'an assistant'} on a running trial can edit existing records and the portal card`, async () => {
    await workspaceWith({ planMaxAssistants: 1 });
    const card = 'a'.repeat(64);
    const made = { createdAt: t, updatedAt: t };
    await seed(async (f) => {
      await f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canManageStudents: true, canScanQr: true, canManageSubscriptions: true });
      await f.doc('student_codes/STU-AAAAA').set({ teacherId: 'T1', studentId: 'S1' });
      await f.doc('attendance/S1_2026-12-16').set({ ...attendance(), ...made });
      await f.doc('attendance_sessions/T1_2026-12-16').set({ teacherId: 'T1', dateKey: '2026-12-16', entries: { S1: { status: 'PRESENT' } }, updatedAt: t });
      await f.doc('subscriptions/S1_2026-12').set({ teacherId: 'T1', studentId: 'S1', studentName: 'S1', groupName: 'g', monthKey: '2026-12', monthLabel: 'm', amount: 100, paidAmount: 50, currency: 'EGP', status: 'PARTIAL', ...made });
      await f.doc(`portal_cards/${card}`).set({ teacherId: 'T1', studentId: 'S1', studentCode: 'STU-AAAAA', studentName: 'S1', attendance: {}, subs: {}, updatedAt: t });
    });
    const d = as(who);
    await assertSucceeds(updateDoc(doc(d, 'students', 'S1'), { fullName: 'n', updatedAt: now() }));
    await assertSucceeds(updateDoc(doc(d, 'attendance', 'S1_2026-12-16'), { status: 'LATE', updatedAt: now() }));
    await assertSucceeds(setDoc(doc(d, 'attendance_sessions', 'T1_2026-12-16'), { entries: { S1: { status: 'LATE' } }, updatedAt: now() }, { merge: true }));
    await assertSucceeds(updateDoc(doc(d, 'subscriptions', 'S1_2026-12'), { paidAmount: 40, updatedAt: now() }));
    await assertSucceeds(updateDoc(doc(d, 'portal_cards', card), { 'attendance.2026-12-16': { status: 'LATE' }, updatedAt: now() }));
    await assertSucceeds(updateDoc(doc(d, 'portal_cards', card), { studentName: 'n', updatedAt: now() }));
    const del = writeBatch(d);
    del.update(doc(d, 'students', 'S1'), { isDeleted: true, deletedAt: now(), updatedAt: now() });
    del.update(doc(d, 'teacher_workspaces', 'TCH-ABCDE'), { studentsCount: 0, lastCounterEventId: 'S1', updatedAt: now() });
    await assertSucceeds(del.commit());
  });
}
