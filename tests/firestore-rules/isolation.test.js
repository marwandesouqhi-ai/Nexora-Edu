// Multi-tenant isolation suite: teachers / assistants / students / guardians / public / owner.
// Run: npm test   (uses firebase emulators:exec, see package.json)
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8095').split(':');
const past = () => new Date(Date.now() - 2000);
const t = past();
let env;
const as = (uid, c = {}) => env.authenticatedContext(uid, c).firestore(DB);
const anon = () => env.unauthenticatedContext().firestore(DB);
const owner = () => as('OWN', { email: 'marwandesouqhi@gmail.com', email_verified: true });
const fakeOwner = () => as('EVIL', { email: 'marwandesouqhi@gmail.com', email_verified: false });
const HASH = 'b'.repeat(64);

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'gen-lang-client-0125290990',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
  await env.withSecurityRulesDisabled(async (s) => { await s.firestore(DB).collection('platform_owners').doc('OWN').set({ seeded: true }); });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore(DB);
    const std = (id, tid, extra = {}) => d.collection('students').doc(id).set({ teacherId: tid, teacherName: 'م', fullName: 'ط' + id, gradeLevel: '3', groupName: 'أ', monthlyFee: 100, currency: 'ج.م', joinCode: 'STU-' + id.toUpperCase(), guardianCode: 'PAR-' + id.toUpperCase(), status: 'ACTIVE', createdAt: t, updatedAt: t, ...extra });
    await std('S1', 'T1', { studentUid: 'STU1', guardianUid: 'GUA1' });
    await std('S1b', 'T1', { studentUid: 'STU1b', guardianUid: 'GUA1b' });
    await std('S2', 'T2', { studentUid: 'STU2', guardianUid: 'GUA2' });
    for (const [id, tid, su, gu] of [['SUB1', 'T1', 'STU1', 'GUA1'], ['SUB1b', 'T1', 'STU1b', 'GUA1b'], ['SUB2', 'T2', 'STU2', 'GUA2']])
      await d.collection('subscriptions').doc(id).set({ teacherId: tid, studentId: 'x', studentName: 'ط', groupName: 'أ', studentUid: su, guardianUid: gu, monthKey: '2026-12', monthLabel: 'ديسمبر', amount: 100, paidAmount: 0, currency: 'ج.م', status: 'UNPAID', createdAt: t, updatedAt: t });
    for (const [id, tid, su, gu] of [['AT1', 'T1', 'STU1', 'GUA1'], ['AT1b', 'T1', 'STU1b', 'GUA1b'], ['AT2', 'T2', 'STU2', 'GUA2']])
      await d.collection('attendance').doc(id).set({ teacherId: tid, studentId: 'x', studentName: 'ط', groupName: 'أ', studentUid: su, guardianUid: gu, dateKey: '2026-12-15', status: 'PRESENT', recordedBy: 'TEACHER', createdAt: t, updatedAt: t });
    for (const [id, tid, su, gu] of [['EX1', 'T1', 'STU1', 'GUA1'], ['EX1b', 'T1', 'STU1b', 'GUA1b'], ['EX2', 'T2', 'STU2', 'GUA2']])
      await d.collection('exam_results').doc(id).set({ teacherId: tid, studentId: 'x', studentName: 'ط', groupName: 'أ', studentUid: su, guardianUid: gu, examTitle: 'ت', score: 5, maxScore: 10, examDateLabel: '2026-12-01', createdAt: t, updatedAt: t });
    for (const [id, tid, su, gu] of [['S1', 'T1', 'STU1', 'GUA1'], ['S1b', 'T1', 'STU1b', 'GUA1b']])
      await d.collection('student_dashboards').doc(id).set({ teacherId: tid, studentId: id, studentUid: su, guardianUids: [gu], charges: {} });
    for (const [id, tid] of [['EXP1', 'T1'], ['EXP2', 'T2']]) await d.collection('teacher_expenses').doc(id).set({ teacherId: tid, monthKey: '2026-12', category: 'OTHER', title: 'x', amount: 1, currency: 'ج.م', expenseDateLabel: '2026-12-01', createdAt: t, updatedAt: t });
    for (const tid of ['T1', 'T2']) {
      await d.collection('workspace_keys').doc(tid).set({ teacherId: tid, keyMaterial: 'AAAA', algorithm: 'AES-GCM', createdAt: t, updatedAt: t });
      await d.collection('workspace_summaries').doc(tid).set({ teacherId: tid, activeStudentsCount: 3, updatedAt: t });
      await d.collection('users').doc(tid).set({ userId: tid, displayName: 'م' + tid, accountMode: 'TEACHER', createdAt: t, updatedAt: t });
      await d.collection('attendance_sessions').doc(tid + '_2026-12-15').set({ teacherId: tid, dateKey: '2026-12-15', entries: {}, createdAt: t, updatedAt: t });
      await d.collection('class_schedules').doc('CS' + tid).set({ teacherId: tid, teacherName: 'م', groupName: 'أ', dayOfWeek: 'SAT', startTime: '16:00', recipientUids: tid === 'T1' ? ['STU1', 'GUA1'] : ['STU2'], createdAt: t, updatedAt: t });
      await d.collection('group_announcements').doc('AN' + tid).set({ teacherId: tid, senderUid: tid, senderName: 'م', senderRole: 'TEACHER', groupName: 'الكل', title: 't', body: 'b', recipientUids: tid === 'T1' ? ['STU1', 'GUA1'] : ['STU2'], createdAt: t, updatedAt: t });
      await d.collection('assistant_codes').doc('AST-' + tid).set({ teacherId: tid, teacherName: 'م', assistantName: 'ا', assistantCode: 'AST-' + tid, canScanQr: true, canManageStudents: true, canManageSubscriptions: true, canSendGroupMessages: true, createdAt: t, updatedAt: t });
      await d.collection('support_tickets').doc('TK' + tid).set({ reporterUid: tid, reporterName: 'م', reporterEmail: 'a@b.c', reporterRole: 'TEACHER', category: 'OTHER', subject: 's', description: 'd', status: 'OPEN', createdAt: t, updatedAt: t });
    }
    const staff = (uid, active, perms) => d.collection('staff_access').doc(uid).set({ assistantUid: uid, teacherId: 'T1', teacherName: 'م', assistantName: 'ا', assistantCode: 'AST-T1', active, canScanQr: false, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, ...perms, createdAt: t, updatedAt: t });
    await staff('AFULL', true, { canScanQr: true, canManageStudents: true, canManageSubscriptions: true, canSendGroupMessages: true });
    await staff('AOFF', false, { canScanQr: true, canManageStudents: true, canManageSubscriptions: true });
    await staff('ASCAN', true, { canScanQr: true });
    await d.collection('students').doc('S1').set({ teacherId: 'T1' }, { merge: true });
    await d.collection('student_codes').doc('STU-S1').set({ teacherId: 'T1', studentId: 'S1' });
    await d.collection('portal_cards').doc(HASH).set({ teacherId: 'T1', studentId: 'S1', studentCode: 'STU-S1', studentName: 'ط', updatedAt: t });
    await d.collection('platform_payments').doc('P1').set({ invoiceNo: 'INV', workspaceCode: 'W', teacherName: 'م', amount: 1, method: 'CASH', createdAt: t });
    await d.collection('plan_requests').doc('R1').set({ teacherId: 'T1', workspaceCode: 'W', teacherName: 'م', planId: 'p', planName: 'P', amount: 1, currency: 'ج.م', method: 'INSTAPAY', reference: 'r', status: 'PENDING', createdAt: t, updatedAt: t });
  });
});
after(async () => env && env.cleanup());

const q = (db, col, field, val) => db.collection(col).where(field, '==', val).get();

test('TEACHER ISOLATION — reads', async () => {
  const t1 = as('T1'), t2 = as('T2');
  for (const col of ['students', 'subscriptions', 'attendance', 'exam_results', 'teacher_expenses', 'class_schedules', 'group_announcements', 'attendance_sessions']) {
    await assertSucceeds(q(t1, col, 'teacherId', 'T1'));
    await assertFails(q(t2, col, 'teacherId', 'T1'));          // other tenant's data via constrained query
    await assertFails(t2.collection(col).get());                // unconstrained list
  }
  await assertSucceeds(t1.collection('students').doc('S1').get());
  await assertFails(t2.collection('students').doc('S1').get());
  await assertFails(t2.collection('subscriptions').doc('SUB1').get());
  await assertFails(t2.collection('attendance').doc('AT1').get());
  await assertFails(t2.collection('exam_results').doc('EX1').get());
  await assertFails(t2.collection('teacher_expenses').doc('EXP1').get());
});

test('TEACHER ISOLATION — encryption key, summaries, staff, codes, tickets, profiles', async () => {
  const t1 = as('T1'), t2 = as('T2');
  await assertSucceeds(t1.collection('workspace_keys').doc('T1').get());
  await assertFails(t2.collection('workspace_keys').doc('T1').get());   // key theft
  await assertFails(t2.collection('workspace_keys').get());
  await assertFails(t2.collection('workspace_summaries').doc('T1').get());
  await assertSucceeds(t1.collection('workspace_summaries').doc('T1').get());
  await assertFails(t2.collection('staff_access').doc('AFULL').get());
  await assertFails(q(t2, 'staff_access', 'teacherId', 'T1'));
  await assertSucceeds(q(t1, 'staff_access', 'teacherId', 'T1'));
  await assertFails(q(t2, 'assistant_codes', 'teacherId', 'T1'));
  await assertFails(t2.collection('support_tickets').doc('TKT1').get());
  await assertFails(q(t2, 'support_tickets', 'reporterUid', 'T1'));
  await assertFails(t2.collection('users').doc('T1').get());
  await assertFails(t2.collection('users').get());
  await assertFails(t2.collection('plan_requests').doc('R1').get());
  await assertFails(t2.collection('platform_payments').doc('P1').get());
});

test('TEACHER ISOLATION — writes / spoofing', async () => {
  const t2 = as('T2'); const p = past();
  await assertFails(t2.collection('students').doc('S1').update({ fullName: 'اختراق', updatedAt: p }));
  await assertFails(t2.collection('students').doc('S1').delete());
  await assertFails(t2.collection('subscriptions').doc('SUB1').update({ paidAmount: 100, status: 'PAID', updatedAt: p }));
  await assertFails(t2.collection('subscriptions').doc('SUB1').delete());
  await assertFails(t2.collection('teacher_expenses').doc('EXP1').delete());
  await assertFails(t2.collection('workspace_keys').doc('T1').set({ teacherId: 'T1', keyMaterial: 'EVIL', algorithm: 'AES-GCM', createdAt: p, updatedAt: p }));
  await assertFails(t2.collection('workspace_summaries').doc('T1').set({ teacherId: 'T1', activeStudentsCount: 0, updatedAt: p }));
  // create records "owned" by another teacher
  await assertFails(t2.collection('teacher_expenses').doc('X1').set({ teacherId: 'T1', monthKey: '2026-12', category: 'OTHER', title: 'x', amount: 1, currency: 'ج.م', expenseDateLabel: '2026-12-01', createdAt: p, updatedAt: p }));
  await assertFails(t2.collection('subscriptions').doc('X2').set({ teacherId: 'T2', studentId: 'S1', studentName: 'ط', groupName: 'أ', monthKey: '2026-12', monthLabel: 'x', amount: 1, paidAmount: 0, currency: 'ج.م', status: 'UNPAID', createdAt: p, updatedAt: p })); // student belongs to T1
  await assertFails(t2.collection('attendance').doc('X3').set({ teacherId: 'T2', studentId: 'S1', studentName: 'ط', groupName: 'أ', dateKey: '2026-12-16', status: 'PRESENT', recordedBy: 'TEACHER', createdAt: p, updatedAt: p }));
  await assertFails(t2.collection('group_announcements').doc('X4').set({ teacherId: 'T1', senderUid: 'T2', senderName: 'م', senderRole: 'TEACHER', groupName: 'الكل', title: 't', body: 'b', recipientUids: [], createdAt: p, updatedAt: p }));
  // cannot re-assign a student to himself
  await assertFails(t2.collection('students').doc('S1').update({ teacherId: 'T2', updatedAt: p }));
});

test('ASSISTANT ISOLATION', async () => {
  const full = as('AFULL'), off = as('AOFF'), scan = as('ASCAN'); const p = past();
  await assertSucceeds(q(full, 'students', 'teacherId', 'T1'));
  await assertFails(q(full, 'students', 'teacherId', 'T2'));
  await assertFails(full.collection('students').doc('S2').get());
  await assertSucceeds(q(full, 'subscriptions', 'teacherId', 'T1'));
  await assertFails(q(full, 'subscriptions', 'teacherId', 'T2'));
  await assertSucceeds(full.collection('workspace_keys').doc('T1').get());
  await assertFails(full.collection('workspace_keys').doc('T2').get());
  await assertFails(full.collection('teacher_expenses').doc('EXP1').get());   // finance is teacher-only
  await assertFails(q(full, 'teacher_expenses', 'teacherId', 'T1'));
  // deactivated assistant
  await assertFails(q(off, 'students', 'teacherId', 'T1'));
  await assertFails(off.collection('workspace_keys').doc('T1').get());
  await assertFails(q(off, 'attendance', 'teacherId', 'T1'));
  // scan-only assistant: attendance yes, money/students-management no
  await assertSucceeds(q(scan, 'attendance', 'teacherId', 'T1'));
  await assertFails(q(scan, 'subscriptions', 'teacherId', 'T1'));
  await assertFails(scan.collection('workspace_keys').doc('T1').get());
  await assertFails(scan.collection('students').doc('S1').update({ fullName: 'x', updatedAt: p }));
  await assertFails(scan.collection('subscriptions').doc('X5').set({ teacherId: 'T1', studentId: 'S1', studentName: 'ط', groupName: 'أ', monthKey: '2026-11', monthLabel: 'x', amount: 1, paidAmount: 0, currency: 'ج.م', status: 'UNPAID', createdAt: p, updatedAt: p }));
  // assistants cannot escalate themselves or touch plan / billing
  await assertFails(full.collection('staff_access').doc('ASCAN').update({ canManageSubscriptions: true, updatedAt: p }));
  await assertFails(full.collection('staff_access').doc('AFULL').update({ active: true, canManageStudents: true, updatedAt: p }));
  await assertFails(full.collection('plan_requests').doc('R9').set({ teacherId: 'T1', workspaceCode: 'W', teacherName: 'م', planId: 'p', planName: 'P', amount: 1, currency: 'ج.م', method: 'INSTAPAY', reference: 'r', status: 'PENDING', createdAt: p, updatedAt: p }));
  await assertFails(full.collection('portal_cards').doc('c'.repeat(64)).set({ teacherId: 'T2', studentId: 'S2', studentCode: 'STU-S2', studentName: 'x', updatedAt: p })); // other tenant's card
});

test('STUDENT & GUARDIAN ISOLATION (own dashboard only, never the teacher records)', async () => {
  const stu = as('STU1'), par = as('GUA1'); const p = past();
  for (const me of [stu, par]) {
    const who = me === stu ? 'studentUid' : 'guardianUid'; const uid = me === stu ? 'STU1' : 'GUA1';
    // their own copy opens; the teacher's records stay closed even where they carry this account's id
    await assertSucceeds(me.collection('student_dashboards').doc('S1').get());
    await assertFails(me.collection('student_dashboards').doc('S1b').get());
    for (const [col, id] of [['students', 'S1'], ['subscriptions', 'SUB1'], ['attendance', 'AT1'], ['exam_results', 'EX1']]) {
      await assertFails(me.collection(col).doc(id).get());
      await assertFails(q(me, col, who, uid));
    }
    // siblings in the SAME teacher's class and other tenants stay invisible
    await assertFails(me.collection('students').doc('S1b').get());
    await assertFails(me.collection('students').doc('S2').get());
    await assertFails(me.collection('subscriptions').doc('SUB1b').get());
    await assertFails(me.collection('subscriptions').doc('SUB2').get());
    await assertFails(me.collection('attendance').doc('AT1b').get());
    await assertFails(me.collection('exam_results').doc('EX1b').get());
    await assertFails(q(me, 'students', 'teacherId', 'T1'));       // whole class roster
    await assertFails(q(me, 'subscriptions', 'teacherId', 'T1'));
    await assertFails(me.collection('students').get());
    // no teacher-only data
    await assertFails(me.collection('workspace_keys').doc('T1').get());
    await assertFails(me.collection('workspace_summaries').doc('T1').get());
    await assertFails(me.collection('teacher_expenses').doc('EXP1').get());
    await assertFails(me.collection('attendance_sessions').doc('T1_2026-12-15').get());
    await assertFails(me.collection('staff_access').doc('AFULL').get());
    await assertFails(me.collection('users').doc('T1').get());
    // read-only: cannot modify own child's financial/academic data
    await assertFails(me.collection('subscriptions').doc('SUB1').update({ paidAmount: 100, status: 'PAID', updatedAt: p }));
    await assertFails(me.collection('exam_results').doc('EX1').update({ score: 10, updatedAt: p }));
    await assertFails(me.collection('attendance').doc('AT1').update({ status: 'ABSENT', updatedAt: p }));
    await assertFails(me.collection('students').doc('S1').update({ monthlyFee: 0, updatedAt: p }));
    await assertFails(me.collection('students').doc('S1').delete());
    await assertFails(me.collection('subscriptions').doc('SUB1').delete());
  }
  // announcements only for recipients
  await assertSucceeds(stu.collection('group_announcements').where('recipientUids', 'array-contains', 'STU1').get());
  await assertFails(stu.collection('group_announcements').doc('ANT2').get());
  await assertFails(as('STU2').collection('group_announcements').doc('ANT1').get());
  await assertFails(as('STU2').collection('students').doc('S1').get());
  // students/guardians cannot self-register as staff or owner
  await assertFails(stu.collection('users').doc('STU1').set({ userId: 'STU1', displayName: 'x', accountMode: 'PLATFORM_OWNER', createdAt: p, updatedAt: p }));
});

test('PUBLIC / ANONYMOUS ACCESS', async () => {
  const a = anon();
  for (const [col, id] of [['students', 'S1'], ['subscriptions', 'SUB1'], ['attendance', 'AT1'], ['exam_results', 'EX1'], ['teacher_expenses', 'EXP1'], ['workspace_keys', 'T1'], ['users', 'T1'], ['staff_access', 'AFULL'], ['platform_plans', 'x'], ['platform_settings', 'payment'], ['plan_requests', 'R1'], ['support_tickets', 'TKT1']])
    await assertFails(a.collection(col).doc(id).get());
  await assertFails(a.collection('students').get());
  await assertFails(a.collection('portal_cards').get());   // cannot enumerate cards
  await assertFails(a.collection('portal_cards').doc('not-a-hash').get());
  await assertFails(a.collection('portal_cards').doc(HASH).get());   // direct card reads are server-only
  await assertFails(a.collection('portal_cards').doc(HASH).set({ teacherId: 'T1', studentId: 'S1', studentCode: 'STU-S1', studentName: 'x', updatedAt: past() }));
  await assertFails(a.collection('portal_cards').doc(HASH).delete());
});

test('PORTAL CARD WRITE ISOLATION', async () => {
  const p = past();
  const card = { teacherId: 'T1', studentId: 'S1', studentCode: 'STU-S1', studentName: 'ط', updatedAt: p };
  await assertSucceeds(as('T1').collection('portal_cards').doc('d'.repeat(64)).set(card));
  await assertFails(as('T1').collection('portal_cards').doc('d'.repeat(64)).get());
  await assertFails(as('T2').collection('portal_cards').doc('d'.repeat(64)).set({ ...card, teacherId: 'T2' }));   // overwrite someone else's card
  await assertFails(as('T2').collection('portal_cards').doc('d'.repeat(64)).delete());
  await assertFails(as('T2').collection('portal_cards').doc('e'.repeat(64)).set(card));                            // forge card for T1
  await assertFails(owner().collection('portal_cards').doc('d'.repeat(64)).get()); // even owner clients use server SDK only
  await assertFails(as('STU1').collection('portal_cards').doc('f'.repeat(64)).set(card));
  await assertSucceeds(as('AFULL').collection('portal_cards').doc('9'.repeat(64)).set(card));
  await assertFails(as('AFULL').collection('portal_cards').doc('9'.repeat(64)).get());
  await assertFails(as('AOFF').collection('portal_cards').doc('8'.repeat(64)).set(card));
});

test('PLATFORM OWNER BOUNDARY', async () => {
  const o = owner(); const p = past();
  await assertSucceeds(o.collection('students').doc('S1').get());
  await assertSucceeds(q(o, 'students', 'teacherId', 'T2'));
  await assertSucceeds(o.collection('plan_requests').doc('R1').get());
  await assertSucceeds(o.collection('platform_payments').doc('P1').get());
  // spoofing the owner
  await assertFails(fakeOwner().collection('students').doc('S1').get());                 // email not verified
  await assertFails(as('EVIL', { email: 'other@x.com', email_verified: true }).collection('students').doc('S1').get());
  await assertFails(as('T1').collection('users').doc('T1').set({ userId: 'T1', displayName: 'م', accountMode: 'PLATFORM_OWNER', createdAt: p, updatedAt: p }));
  await assertFails(as('T1').collection('platform_plans').doc('free').set({ name: 'x', tier: 'CUSTOM', price: 0, currency: 'ج.م', durationDays: 3650, maxStudents: null, maxAssistants: null, active: true, createdAt: p, updatedAt: p }));
  // teacher cannot raise own plan limits
  await assertFails(as('T1').collection('teacher_workspaces').doc('TCH-ABCDE').set({ createdByUid: 'T1', teacherName: 'م', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planMaxStudents: null, planMaxAssistants: null, createdAt: p, updatedAt: p }));
});
