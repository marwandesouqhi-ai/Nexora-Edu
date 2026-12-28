// Fixes from the 2026-12-24 review: linking by code, assistant reads, support staff limits, broadcasts.
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
let env;
const as = (uid, token = { email_verified: true }) => env.authenticatedContext(uid, token).firestore(DB);
const past = () => new Date(Date.now() - 2000);
const future = (ms = 3_600_000) => new Date(Date.now() + ms);
const seed = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore(DB)));

const NO_PERMS = { canScanQr: false, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false };
const STAFF = {
  SCAN: { canScanQr: true },
  STU: { canManageStudents: true },
  SUB: { canManageSubscriptions: true },
  MSG: { canSendGroupMessages: true },
  EXAMS: { canManageExams: true },
  REQ: { canManageRequests: true },
};
const staffDoc = (uid, perms) => ({ assistantUid: uid, teacherId: 'T1', teacherName: 'أ', assistantName: 'م', assistantCode: `AST-${uid}`, active: true, ...NO_PERMS, ...perms, createdAt: past(), updatedAt: past() });
const student = (over = {}) => ({ teacherId: 'T1', teacherName: 'أ', subject: 'x', fullName: 'سارة', gradeLevel: 'g', groupName: 'g', monthlyFee: 300, currency: 'ج.م', joinCode: 'STU-AAAA1', guardianCode: 'PAR-AAAA1', status: 'ACTIVE', createdAt: past(), updatedAt: past(), ...over });
const code = () => ({ teacherId: 'T1', teacherName: 'أ', subject: 'x', studentId: 'S1', gradeLevel: 'g', groupName: 'g', createdAt: past(), updatedAt: past() });
const invite = (over = {}) => ({ kind: 'student_invite', teacherId: 'T1', studentId: 'S1', createdBy: 'T1', createdAt: past(), expiresAt: future(), usedAt: null, usedByUid: null, revokedAt: null, ...over });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-review',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    for (const t of ['T1', 'T2']) {
      await db.doc(`users/${t}`).set({ userId: t, accountMode: 'TEACHER', workspaceCode: `WS${t}` });
      await db.doc(`teacher_workspaces/WS${t}`).set({ ownerUid: t, workspaceCode: `WS${t}`, status: 'ACTIVE', planId: 'free', planMaxAssistants: null, assistantsCount: 1, planFeatures: { examsModule: true } });
    }
    for (const [uid, perms] of Object.entries(STAFF)) await db.doc(`staff_access/${uid}`).set(staffDoc(uid, perms));
    await db.doc('students/S1').set(student());
    await db.doc('student_codes/STU-AAAA1').set(code());
    await db.doc('guardian_codes/PAR-AAAA1').set(code());
    await db.doc('exam_results/R1').set({ teacherId: 'T1', studentId: 'S1', score: 5 });
    await db.doc('homework_submissions/H1').set({ teacherId: 'T1', studentId: 'S1', studentUid: 'KID', score: 5 });
    await db.doc('attendance/S1_2026-12-01').set({ teacherId: 'T1', studentId: 'S1', dateKey: '2026-12-01' });
  });
});
after(async () => { if (env) await env.cleanup(); });

const list = (uid, col) => as(uid).collection(col).where('teacherId', '==', 'T1').limit(50).get();

test('an assistant reads only what their role needs', async () => {
  const can = {
    students: ['STU', 'SUB', 'MSG', 'EXAMS', 'REQ'],
    exam_results: ['STU', 'EXAMS'],
    homework_submissions: ['STU', 'EXAMS', 'MSG'],
  };
  const one = { students: 'S1', exam_results: 'R1', homework_submissions: 'H1' };
  for (const [col, allowed] of Object.entries(can)) {
    for (const uid of Object.keys(STAFF)) {
      const check = allowed.includes(uid) ? assertSucceeds : assertFails;
      await check(list(uid, col));
      await check(as(uid).collection(col).doc(one[col]).get());
    }
    await assertSucceeds(list('T1', col));
  }
  await assertSucceeds(list('SCAN', 'attendance')); // the scan assistant keeps the attendance they record
});

const claim = (db, col, id, field, uid) => {
  const b = db.batch();
  b.update(db.collection(col).doc(id), { claimedByUid: uid, updatedAt: new Date() });
  b.update(db.collection('students').doc('S1'), { [field]: uid, updatedAt: new Date() });
  return b.commit();
};

test('a student or parent code alone never links an account', async () => {
  await assertFails(claim(as('KID'), 'student_codes', 'STU-AAAA1', 'studentUid', 'KID'));
  await assertFails(claim(as('MOM'), 'guardian_codes', 'PAR-AAAA1', 'guardianUid', 'MOM'));
  // nor can the code be taken without linking, which would lock the real student out
  await assertFails(as('KID').doc('student_codes/STU-AAAA1').update({ claimedByUid: 'KID', updatedAt: new Date() }));
  for (const bad of [{ expiresAt: past() }, { revokedAt: past() }, { usedAt: past(), usedByUid: 'X' }, { studentId: 'S9' }]) {
    await seed(async (db) => {
      await db.doc('portal_magic_links/hash1').set(invite(bad));
      await db.doc('students/S1').update({ studentInviteHash: 'hash1' });
    });
    await assertFails(claim(as('KID'), 'student_codes', 'STU-AAAA1', 'studentUid', 'KID'));
  }
});

test('with an open invitation from the teacher and a verified email the older code flow still works', async () => {
  await seed(async (db) => {
    await db.doc('portal_magic_links/hash1').set(invite());
    await db.doc('portal_magic_links/hash2').set(invite({ kind: 'guardian_invite' }));
    await db.doc('students/S1').update({ studentInviteHash: 'hash1', guardianInviteHash: 'hash2' });
  });
  await assertFails(claim(as('KID', { email_verified: false }), 'student_codes', 'STU-AAAA1', 'studentUid', 'KID'));
  await assertSucceeds(claim(as('KID'), 'student_codes', 'STU-AAAA1', 'studentUid', 'KID'));
  await assertSucceeds(claim(as('MOM'), 'guardian_codes', 'PAR-AAAA1', 'guardianUid', 'MOM'));
});

test('support staff can stop an assistant but not change what the assistant may do', async () => {
  await seed((db) => db.doc('admin_team/SUPPORT').set({ uid: 'SUPPORT', active: true, permissions: { canManageSupport: true } }));
  const ref = (uid) => as(uid).doc('staff_access/SCAN');
  await assertFails(ref('SUPPORT').update({ canManageStudents: true, updatedAt: new Date(Date.now() - 2000) }));
  await assertSucceeds(ref('SUPPORT').update({ active: false, updatedAt: new Date(Date.now() - 2000) }));
  await assertSucceeds(ref('SUPPORT').update({ active: true, updatedAt: new Date(Date.now() - 2000) }));
  await assertSucceeds(ref('T1').update({ canManageStudents: true, updatedAt: new Date(Date.now() - 2000) }));
});

test('platform messages reach only the teachers and assistants they were sent to', async () => {
  const msg = (type, keys, extra = {}) => ({ title: 't', body: 'b', audience: { type, ...extra }, audienceKeys: keys, status: 'SENT', createdAt: past() });
  await seed(async (db) => {
    await db.doc('broadcast_messages/ALL').set(msg('all', ['all']));
    await db.doc('broadcast_messages/TEACHERS').set(msg('teachers', ['teachers']));
    await db.doc('broadcast_messages/ASSISTANTS').set(msg('assistants', ['assistants']));
    await db.doc('broadcast_messages/ONE').set(msg('teacher', ['teacher:T1'], { teacherUid: 'T1' }));
  });
  const sees = { T1: ['ALL', 'TEACHERS', 'ONE'], T2: ['ALL', 'TEACHERS'], SCAN: ['ALL', 'ASSISTANTS', 'ONE'], KID: [] };
  for (const [uid, ids] of Object.entries(sees)) {
    for (const id of ['ALL', 'TEACHERS', 'ASSISTANTS', 'ONE']) await (ids.includes(id) ? assertSucceeds : assertFails)(as(uid).doc(`broadcast_messages/${id}`).get());
  }
  // the queries of NotificationsInbox
  const inbox = (uid, keys) => as(uid).collection('broadcast_messages').where('audienceKeys', 'array-contains-any', keys).limit(20).get();
  await assertSucceeds(inbox('T1', ['all', 'teachers', 'teacher:T1']));
  await assertSucceeds(inbox('SCAN', ['all', 'assistants', 'teacher:T1']));
  await assertFails(inbox('KID', ['all']));
  await assertFails(inbox('KID', ['teachers']));
});
