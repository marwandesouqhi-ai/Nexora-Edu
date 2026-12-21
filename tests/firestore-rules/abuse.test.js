// Abuse suite: every test plays the attacker (teacher / assistant / student / parent)
// and asserts that the Security Rules refuse the action.
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const firebase = require('firebase/compat/app').default;
require('firebase/compat/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
const past = (ms = 5000) => new Date(Date.now() - ms);
const inc = (n) => firebase.firestore.FieldValue.increment(n);
const now = () => firebase.firestore.FieldValue.serverTimestamp();
const HASH = 'a'.repeat(64);

let env;
const as = (uid) => env.authenticatedContext(uid).firestore(DB);

const student = (i, extra = {}) => ({
  teacherId: 'T1', teacherName: 'م', fullName: `طالب ${i}`, gradeLevel: 'ث', groupName: 'أ', monthlyFee: 100,
  currency: 'ج.م', joinCode: `STU-${i}`, guardianCode: `PAR-${i}`, status: 'ACTIVE', createdAt: now(), updatedAt: now(), ...extra,
});
const att = (extra = {}) => ({
  teacherId: 'T1', studentId: 'S1', studentName: 'طالب', groupName: 'أ', dateKey: '2026-12-01', status: 'PRESENT',
  recordedBy: 'TEACHER', createdAt: now(), updatedAt: now(), ...extra,
});
const sub = (extra = {}) => ({
  teacherId: 'T1', studentId: 'S1', studentName: 'طالب', groupName: 'أ', monthKey: '2026-12', monthLabel: 'ديسمبر',
  amount: 100, paidAmount: 100, currency: 'ج.م', status: 'PAID', createdAt: now(), updatedAt: now(), ...extra,
});
const code = (extra = {}) => ({
  teacherId: 'T1', teacherName: 'م', assistantName: 'مساعد', canScanQr: true, canManageStudents: true,
  canManageSubscriptions: true, canSendGroupMessages: true, createdAt: now(), updatedAt: now(), ...extra,
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-audit',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
});
after(async () => env && env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(DB);
    const t = past(60000);
    const set = (p, v) => d.doc(p).set(v);
    await set('users/T1', { userId: 'T1', displayName: 'م', accountMode: 'TEACHER', workspaceCode: 'WS-1', createdAt: t, updatedAt: t });
    await set('teacher_workspaces/WS-1', {
      createdByUid: 'T1', ownerUid: 'T1', teacherName: 'م', subject: 'ر', workspaceCode: 'WS-1', status: 'ACTIVE',
      planId: 'pro-monthly', planName: 'Pro', planMaxStudents: 3, planMaxAssistants: 1, subscriptionStatus: 'active_free',
      planFeatures: {}, studentsCount: 1, assistantsCount: 0, createdAt: t, updatedAt: t,
    });
    await set('students/S1', student(1, { studentUid: 'KID', guardianUid: 'MOM', createdAt: t, updatedAt: t }));
    await set('attendance/S1_2026-12-01', att({ status: 'ABSENT', studentUid: 'KID', guardianUid: 'MOM', createdAt: t, updatedAt: t }));
    await set('subscriptions/SUB1', sub({ paidAmount: 0, status: 'UNPAID', studentUid: 'KID', guardianUid: 'MOM', createdAt: t, updatedAt: t }));
    await set(`portal_cards/${HASH}`, { teacherId: 'T1', studentId: 'S1', studentCode: 'STU-1', studentName: 'طالب', attendance: {}, subs: {}, updatedAt: t });
    // assistant with NO permissions at all
    await set('staff_access/NOPERM', {
      assistantUid: 'NOPERM', teacherId: 'T1', teacherName: 'م', assistantName: 'ا', assistantCode: 'AST-NONE', active: true,
      canScanQr: false, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, createdAt: t, updatedAt: t,
    });
  });
});

// ---------------- Teacher: plan self-activation ----------------
test('teacher cannot activate a plan, raise limits, unlock features or become owner', async () => {
  const d = as('T1');
  const ws = d.doc('teacher_workspaces/WS-1');
  for (const patch of [
    { planId: 'pro-yearly' }, { planMaxStudents: 100000 }, { planMaxAssistants: 50 }, { subscriptionStatus: 'active' },
    { planFeatures: { examsModule: true, financialReports: true } }, { customFeatureOverrides: { examsModule: true } },
    { planExpiresAt: new Date(Date.now() + 1e10) }, { studentsCount: 0 }, { status: 'ACTIVE', planName: 'Pro' },
  ]) await assertFails(ws.update({ ...patch, updatedAt: now() }));
  await assertFails(d.doc('platform_owners/T1').set({ x: 1 }));
  await assertFails(d.doc('admin_team/T1').set({ uid: 'T1', active: true, permissions: { canManageBilling: true } }));
  await assertFails(d.doc('users/T1').update({ accountMode: 'PLATFORM_OWNER', updatedAt: now() }));
  await assertFails(d.doc('platform_payments/P1').set({ workspaceCode: 'WS-1', teacherName: 'م', amount: 0, method: 'CASH' }));
});

// ---------------- Teacher: quota bypass with batched writes ----------------
test('teacher cannot create many students with a single counter increment', async () => {
  const d = as('T1');
  const b = d.batch();
  for (let i = 10; i < 20; i++) b.set(d.doc(`students/S${i}`), student(i));
  b.update(d.doc('teacher_workspaces/WS-1'), { studentsCount: inc(1), lastCounterEventId: 'S10', updatedAt: now() });
  await assertFails(b.commit());
});
test('teacher can still add one student the normal way', async () => {
  const d = as('T1');
  const b = d.batch();
  b.set(d.doc('students/S2'), student(2));
  b.update(d.doc('teacher_workspaces/WS-1'), { studentsCount: inc(1), lastCounterEventId: 'S2', updatedAt: now() });
  await assertSucceeds(b.commit());
});
test('teacher cannot create many assistant codes with a single counter increment', async () => {
  const d = as('T1');
  const b = d.batch();
  for (const c of ['AST-AAA1', 'AST-AAA2', 'AST-AAA3']) b.set(d.doc(`assistant_codes/${c}`), code({ assistantCode: c }));
  b.update(d.doc('teacher_workspaces/WS-1'), { assistantsCount: inc(1), lastCounterEventId: 'AST-AAA1', updatedAt: now() });
  await assertFails(b.commit());
});

test('teacher cannot batch students/codes with the legacy bare increment either', async () => {
  const d = as('T1');
  const b = d.batch();
  for (let i = 20; i < 30; i++) b.set(d.doc(`students/S${i}`), student(i));
  b.update(d.doc('teacher_workspaces/WS-1'), { studentsCount: inc(1), updatedAt: now() });
  await assertFails(b.commit());
  const b2 = d.batch();
  for (const c of ['AST-BBB1', 'AST-BBB2']) b2.set(d.doc(`assistant_codes/${c}`), code({ assistantCode: c }));
  b2.update(d.doc('teacher_workspaces/WS-1'), { assistantsCount: inc(1), updatedAt: now() });
  await assertFails(b2.commit());
});

// ---------------- Assistant ----------------
test('removed assistant cannot re-create their own access from an already claimed code', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await c.firestore(DB).doc('assistant_codes/AST-OLD1').set(code({ assistantCode: 'AST-OLD1', claimedByUid: 'EX', createdAt: past(), updatedAt: past() }));
  });
  await assertFails(as('EX').doc('staff_access/EX').set(code({
    assistantUid: 'EX', assistantCode: 'AST-OLD1', active: true,
  })));
});
test('assistant cannot raise their own permissions or reactivate', async () => {
  const d = as('NOPERM');
  await assertFails(d.doc('staff_access/NOPERM').update({ canScanQr: true, updatedAt: now() }));
  await assertFails(d.doc('teacher_workspaces/WS-1').update({ planMaxAssistants: 9, updatedAt: now() }));
});
test('assistant without permissions cannot touch attendance, payments, students or the parent card', async () => {
  const d = as('NOPERM');
  await assertFails(d.doc('attendance/S1_2026-12-01').update({ status: 'PRESENT', updatedAt: now() }));
  await assertFails(d.doc('subscriptions/SUB1').update({ status: 'PAID', paidAmount: 100, updatedAt: now() }));
  await assertFails(d.doc('students/S1').update({ monthlyFee: 0, updatedAt: now() }));
  await assertFails(d.doc(`portal_cards/${HASH}`).update({ 'attendance.2026-12-01': { s: 'PRESENT' }, updatedAt: now() }));
  await assertFails(d.doc(`portal_cards/${HASH}`).update({ 'subs.2026-12': { status: 'PAID' }, updatedAt: now() }));
  await assertFails(d.doc(`portal_cards/${HASH}`).update({ studentName: 'x', updatedAt: now() }));
});

// ---------------- Student / parent ----------------
for (const uid of ['KID', 'MOM']) {
  test(`${uid}: cannot record or edit own attendance, payments, or student data`, async () => {
    const d = as(uid);
    await assertFails(d.doc('attendance/S1_2026-12-02').set(att({ dateKey: '2026-12-02', studentUid: uid, recordedBy: 'STUDENT' })));
    await assertFails(d.doc('attendance/S1_2026-12-01').update({ status: 'PRESENT', updatedAt: now() }));
    await assertFails(d.doc('attendance/S1_2026-12-01').update({ checkOutTime: '18:00', updatedAt: now() }));
    await assertFails(d.doc('attendance/S1_2026-12-01').delete());
    await assertFails(d.doc('subscriptions/SUB1').update({ status: 'PAID', paidAmount: 100, updatedAt: now() }));
    await assertFails(d.doc('students/S1').update({ monthlyFee: 0, updatedAt: now() }));
    await assertFails(d.doc('students/S9').set(student(9, { teacherId: 'T1' })));
    await assertFails(d.doc(`portal_cards/${HASH}`).update({ 'subs.2026-12': { status: 'PAID' }, updatedAt: now() }));
  });
}

// ---------------- Suspended / deleted ----------------
test('suspended teacher (and their assistant) cannot keep recording', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await c.firestore(DB).doc('teacher_workspaces/WS-1').update({ status: 'SUSPENDED' });
  });
  const d = as('T1');
  await assertFails(d.doc('attendance/S1_2026-12-03').set(att({ dateKey: '2026-12-03' })));
  await assertFails(d.doc('attendance/S1_2026-12-01').update({ status: 'PRESENT', updatedAt: now() }));
  await assertFails(d.doc('subscriptions/SUB2').set(sub({ monthKey: '2027-01' })));
});
test('a soft-deleted student (freed quota) cannot keep being used', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await c.firestore(DB).doc('students/S1').update({ isDeleted: true });
  });
  await assertFails(as('T1').doc('attendance/S1_2026-12-03').set(att({ dateKey: '2026-12-03' })));
  await assertFails(as('T1').doc('subscriptions/SUB2').set(sub({ monthKey: '2027-01' })));
});
test('teacher cannot file an upgrade request for someone else\'s workspace', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await c.firestore(DB).doc('platform_plans/pro').set({ name: 'Pro', price: 10, active: true });
  });
  const req = { teacherId: 'T1', workspaceCode: 'WS-OTHER', teacherName: 'م', planId: 'pro', planName: 'Pro', amount: 10, currency: 'ج.م', method: 'INSTAPAY', reference: 'r', status: 'PENDING', createdAt: now(), updatedAt: now() };
  await assertFails(as('T1').doc('plan_requests/R1').set(req));
  await assertSucceeds(as('T1').doc('plan_requests/R2').set({ ...req, workspaceCode: 'WS-1' }));
});

// ---------------- Legitimate bulk flows must survive the stricter rules ----------------
for (const n of [1, 10]) {
  test(`teacher can mark ${n} students present in one batch`, async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const f = c.firestore(DB);
      for (let i = 100; i < 100 + n; i++) await f.doc(`students/S${i}`).set(student(i, { createdAt: past(), updatedAt: past() }));
    });
    const d = as('T1');
    const b = d.batch();
    for (let i = 100; i < 100 + n; i++) b.set(d.doc(`attendance/S${i}_2026-12-05`), att({ studentId: `S${i}`, dateKey: '2026-12-05' }), { merge: true });
    await assertSucceeds(b.commit());
  });
}

test('assistant can mark 10 students present in one batch (with the session sheet)', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    for (let i = 100; i < 110; i++) await f.doc(`students/S${i}`).set(student(i, { createdAt: past(), updatedAt: past() }));
    await f.doc('staff_access/QR').set(code({ assistantUid: 'QR', assistantCode: 'AST-QR01', active: true, createdAt: past(), updatedAt: past() }));
  });
  const d = as('QR');
  const b = d.batch();
  b.set(d.doc('attendance_sessions/T1_2026-12-05'), { teacherId: 'T1', dateKey: '2026-12-05', entries: {}, updatedAt: now() }, { merge: true });
  for (let i = 100; i < 110; i++) b.set(d.doc(`attendance/S${i}_2026-12-05`), att({ studentId: `S${i}`, dateKey: '2026-12-05', recordedBy: 'ASSISTANT' }), { merge: true });
  await assertSucceeds(b.commit());
});

// ---------------- Portal card takeover ----------------
const card = (extra = {}) => ({ teacherId: 'T1', studentId: 'S1', studentCode: 'STU-1', studentName: 'طالب', updatedAt: now(), ...extra });
const seedCode = () => env.withSecurityRulesDisabled(async (c) => {
  await c.firestore(DB).doc('student_codes/STU-1').set({ teacherId: 'T1', studentId: 'S1' });
});
test('student/parent cannot create a fake card for themselves or read raw cards', async () => {
  await seedCode();
  const d = as('KID');
  const free = 'b'.repeat(64);
  await assertFails(d.doc(`portal_cards/${free}`).set(card({ teacherId: 'KID', subs: {} })));
  await assertFails(d.doc(`portal_cards/${free}`).set(card({ teacherId: 'KID', studentId: 'NOPE' })));
  await assertFails(d.doc(`portal_cards/${HASH}`).get());
  await assertFails(d.collection('portal_cards').get());
});
test('card must match a live student and code of the teacher', async () => {
  await seedCode();
  const d = as('T1');
  await assertSucceeds(d.doc(`portal_cards/${'c'.repeat(64)}`).set(card()));
  // the student's account id rides on the card (drives the QR that works with every teacher); it must be a short string
  await assertSucceeds(d.doc(`portal_cards/${'f'.repeat(64)}`).set(card({ studentUid: 'KID' })));
  await assertSucceeds(d.doc(`portal_cards/${'f'.repeat(64)}`).set(card({ studentUid: null })));
  await assertFails(d.doc(`portal_cards/${'f'.repeat(64)}`).set(card({ studentUid: 123 })));
  await assertFails(d.doc(`portal_cards/${'f'.repeat(64)}`).set(card({ studentUid: 'x'.repeat(129) })));
  await assertFails(d.doc(`portal_cards/${'d'.repeat(64)}`).set(card({ studentId: 'GHOST' })));
  await assertFails(d.doc(`portal_cards/${'e'.repeat(64)}`).set(card({ studentCode: 'STU-777' })));
  await assertFails(d.doc(`portal_cards/${HASH}`).update({ studentId: 'GHOST', updatedAt: now() }));
  await env.withSecurityRulesDisabled(async (c) => { await c.firestore(DB).doc('students/S1').update({ isDeleted: true }); });
  await assertFails(d.doc(`portal_cards/${HASH}`).update({ 'subs.2026-12': { status: 'PAID' }, updatedAt: now() }));
  await assertSucceeds(d.doc(`portal_cards/${HASH}`).delete());
});
test('suspended teacher cannot edit a student by linking to it first, nor rewrite announcements or cards', async () => {
  await seedCode();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('teacher_workspaces/WS-1').update({ status: 'SUSPENDED' });
    await f.doc('students/S1').update({ studentUid: 'T1' });
    await f.doc('group_announcements/AN1').set({ teacherId: 'T1', senderUid: 'T1', senderName: 'م', senderRole: 'TEACHER', groupName: 'أ', title: 't', body: 'b', recipientUids: [], createdAt: past(), updatedAt: past() });
  });
  const d = as('T1');
  await assertFails(d.doc('students/S1').update({ monthlyFee: 1, updatedAt: now() }));
  await assertFails(d.doc('group_announcements/AN1').update({ body: 'new', updatedAt: now() }));
  await assertFails(d.doc(`portal_cards/${HASH}`).update({ studentName: 'x', updatedAt: now() }));
});

test('a used invite code or an owned workspace is not readable by strangers who learned the code', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('student_codes/STU-USED').set({ teacherId: 'T1', studentId: 'S1', claimedByUid: 'KID' });
    await f.doc('student_codes/STU-FREE').set({ teacherId: 'T1', studentId: 'S1' });
  });
  await assertFails(as('EVIL').doc('student_codes/STU-USED').get());
  await assertFails(as('EVIL').doc('teacher_workspaces/WS-1').get());
  await assertSucceeds(as('EVIL').doc('student_codes/STU-FREE').get());
  await assertSucceeds(as('EVIL').doc('student_codes/STU-NONE').get());
  await assertSucceeds(as('KID').doc('student_codes/STU-USED').get());
  await assertSucceeds(as('T1').doc('student_codes/STU-USED').get());
  await assertSucceeds(as('T1').doc('teacher_workspaces/WS-1').get());
});

test('a trial teacher can save a 10-student bulk attendance chunk when it is listed in daily usage', async () => {
  const ids = Array.from({ length: 10 }, (_, i) => `TR${i}`);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('users/TRIAL').set({ role: 'TEACHER', teacherId: 'TRIAL', workspaceCode: 'WS-TRIAL' });
    await f.doc('teacher_workspaces/WS-TRIAL').set({ ownerUid: 'TRIAL', status: 'ACTIVE', planId: 'starter', planExpiresAt: new Date(Date.now() + 86400000), studentsCount: 10, assistantsCount: 0 });
    await f.doc('platform_plans/starter').set({ active: true, dailyLimits: { students: 10, attendance: 60, payments: 30, examResults: 60 } });
    for (const id of ids) await f.doc(`students/${id}`).set({ teacherId: 'TRIAL', fullName: id });
  });
  const db = as('TRIAL');
  const write = (withUsage) => {
    const b = db.batch();
    if (withUsage) b.set(db.doc('daily_usage/TRIAL'), { teacherId: 'TRIAL', day, attendance: { '2026-12-17': ids }, updatedAt: now() });
    b.set(db.doc('attendance_sessions/TRIAL_2026-12-17'), { teacherId: 'TRIAL', dateKey: '2026-12-17', entries: Object.fromEntries(ids.map((id) => [id, { status: 'PRESENT' }])), updatedAt: now() }, { merge: true });
    b.set(db.doc('workspace_summaries/TRIAL'), { teacherId: 'TRIAL', writesCount: 11, storageBytes: 6000, updatedAt: now() }, { merge: true });
    for (const id of ids) b.set(db.doc(`attendance/${id}_2026-12-17`), { teacherId: 'TRIAL', studentId: id, studentName: id, groupName: 'G', dateKey: '2026-12-17', status: 'PRESENT', recordedBy: 'TEACHER', createdAt: now(), updatedAt: now() });
    return b.commit();
  };
  await assertFails(write(false));
  await assertSucceeds(write(true));
});
