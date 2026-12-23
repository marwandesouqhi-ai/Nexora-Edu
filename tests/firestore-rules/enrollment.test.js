// Groups, charges, payments, receipts and linked accounts: who reads them, and that no client writes them.
const { test, before, after, beforeEach } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const G1 = `g${'a'.repeat(20)}`;
const G2 = `g${'b'.repeat(20)}`;
let env;
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore(DB);
const now = new Date();

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-enrollment-rules', firestore: { rules: readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(() => env.cleanup());

const DOCS = {
  [`groups/${G1}`]: { teacherId: 'T1', name: 'السبت', status: 'ACTIVE' },
  [`group_memberships/S1_${G1}`]: { teacherId: 'T1', studentId: 'S1', groupId: G1, status: 'ACTIVE' },
  'subscriptions/S1_2026-12': { teacherId: 'T1', studentId: 'S1', studentUid: 'KID', guardianUid: 'MOM', monthKey: '2026-12', amount: 400, paidAmount: 0, status: 'UNPAID' },
  'tuition_payments/P1': { teacherId: 'T1', studentId: 'S1', amount: 400, status: 'ACTIVE' },
  'tuition_receipts/R-1': { teacherId: 'T1', studentId: 'S1', amount: 400, status: 'ACTIVE' },
  'receipt_counters/T1': { last: 1 },
  'guardian_students/MOM_S1': { guardianUid: 'MOM', studentId: 'S1', teacherId: 'T1', childId: 'S1', status: 'ACTIVE' },
  'student_dashboards/S1': { teacherId: 'T1', studentUid: 'KID', guardianUids: ['MOM', 'DAD'], charges: {} },
};

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    for (const [p, d] of Object.entries(DOCS)) await f.doc(p).set(d);
    await f.doc('students/S1').set({ teacherId: 'T1', fullName: 'S1', isDeleted: false });
    for (const [id, sub] of [['CASHIER', true], ['SCANNER', false]]) {
      await f.doc(`staff_access/${id}`).set({ assistantUid: id, teacherId: 'T1', active: true, canManageSubscriptions: sub, canScanQr: !sub, canManageStudents: false });
    }
  });
});

test('nobody writes these records from a browser, not even the teacher', async () => {
  for (const uid of ['T1', 'CASHIER', 'KID', 'MOM', 'T2']) {
    for (const p of Object.keys(DOCS)) {
      await assertFails(as(uid).doc(p).update({ status: 'PAID' }));
      await assertFails(as(uid).doc(p).delete());
      await assertFails(as(uid).doc(`${p.split('/')[0]}/NEW`).set(DOCS[p]));
    }
  }
});

test('payments and receipts are read by the teacher and by assistants of the money section only', async () => {
  for (const col of ['tuition_payments', 'tuition_receipts']) {
    const q = (uid) => as(uid).collection(col).where('teacherId', '==', 'T1').get();
    await assertSucceeds(q('T1'));
    await assertSucceeds(q('CASHIER'));
    for (const uid of ['SCANNER', 'T2', 'KID', 'MOM']) await assertFails(q(uid));
  }
  await assertFails(as('T1').doc('receipt_counters/T1').get());
});

test('groups and memberships are read inside the workspace only', async () => {
  for (const col of ['groups', 'group_memberships']) {
    const q = (uid) => as(uid).collection(col).where('teacherId', '==', 'T1').get();
    await assertSucceeds(q('T1'));
    await assertSucceeds(q('SCANNER'));
    for (const uid of ['T2', 'KID']) await assertFails(q(uid));
  }
});

test('a dashboard opens for its student and each linked parent, and for nobody else', async () => {
  const col = (uid) => as(uid).collection('student_dashboards');
  await assertSucceeds(col('KID').where('studentUid', '==', 'KID').get());
  await assertSucceeds(col('MOM').where('guardianUids', 'array-contains', 'MOM').get());
  await assertSucceeds(col('DAD').doc('S1').get());
  await assertFails(col('AUNT').doc('S1').get());
  await assertFails(col('AUNT').where('guardianUids', 'array-contains', 'MOM').get());
  await assertFails(col('KID').get());
  await assertSucceeds(as('MOM').collection('guardian_students').where('guardianUid', '==', 'MOM').get());
  await assertFails(as('AUNT').collection('guardian_students').where('guardianUid', '==', 'MOM').get());
});

test('attendance: one entry per student, day and group, and the id must match', async () => {
  const doc = (groupId) => ({ teacherId: 'T1', studentId: 'S1', studentName: 'S1', groupId, groupName: 'g', dateKey: '2026-12-20', status: 'PRESENT', recordedBy: 'TEACHER', createdAt: now, updatedAt: now });
  const d = as('T1');
  await assertSucceeds(d.doc(`attendance/S1_2026-12-20_${G1}`).get());
  await assertSucceeds(d.doc(`attendance/S1_2026-12-20_${G1}`).set(doc(G1)));
  await assertSucceeds(d.doc(`attendance/S1_2026-12-20_${G2}`).set(doc(G2)));
  await assertFails(d.doc('attendance/S1_2026-12-20').set(doc(G1)));
  await assertFails(d.doc(`attendance/S1_2026-12-21_${G1}`).set(doc(G1)));
  await assertFails(d.doc('attendance/S1_2026-12-20_x').set(doc('x')));
});

test('what a student pays: the teacher or an assistant of the money section, never one who only manages students', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('students/S9').set({ teacherId: 'T1', teacherName: 'a', fullName: 'S9', gradeLevel: 'g', groupName: 'g', monthlyFee: 500, currency: 'EGP', joinCode: 'STU-AAAAA', status: 'ACTIVE', createdAt: now, updatedAt: now });
    for (const [id, sub] of [['HELPER', false], ['MANAGER', true]]) {
      await f.doc(`staff_access/${id}`).set({ assistantUid: id, teacherId: 'T1', active: true, canManageSubscriptions: sub, canScanQr: false, canManageStudents: true });
    }
  });
  const edit = (uid, change) => as(uid).doc('students/S9').update({ ...change, updatedAt: new Date() });
  await assertSucceeds(edit('HELPER', { fullName: 'اسم جديد' }));
  await assertFails(edit('HELPER', { monthlyFee: 1 }));
  await assertSucceeds(edit('MANAGER', { monthlyFee: 450 }));
  await assertSucceeds(edit('T1', { monthlyFee: 500 }));
});
