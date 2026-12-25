// Assistant permissions around exams: only canManageExams opens questions, exams, submissions, grades and the schedule.
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
const PROOF = 'a'.repeat(64);
let env;
const as = (uid) => env.authenticatedContext(uid, { email_verified: true }).firestore(DB);
const past = () => new Date(Date.now() - 2000);
const question = () => ({ teacherId: 'T1', subject: 'x', topic: 'y', type: 'mcq', difficulty: 'easy', prompt: 'p', options: ['a', 'b'], correctAnswer: 'a', points: 1, createdAt: past(), updatedAt: past() });
const exam = () => ({ teacherId: 'T1', title: 'e', subject: 'x', questionIds: ['Q1'], totalPoints: 1, createdAt: past() });
const grade = () => ({ teacherId: 'T1', studentId: 'S1', studentName: 's', groupName: 'g', examTitle: 'e', score: 5, maxScore: 10, examDateLabel: '2026-12-16', createdAt: past(), updatedAt: past() });
const slot = () => ({ teacherId: 'T1', teacherName: 't', groupName: 'g', dayOfWeek: 'SAT', startTime: '16:00', recipientUids: [], createdAt: past(), updatedAt: past() });
const STAFF = { QR: { canScanQr: true }, STU: { canManageStudents: true }, MSG: { canSendGroupMessages: true }, SUB: { canManageSubscriptions: true }, LEGACY: { canScanQr: true, canManageStudents: true } };

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-audit',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    for (const t of ['T1', 'T2']) {
      await db.doc(`users/${t}`).set({ userId: t, accountMode: 'TEACHER', workspaceCode: `WS${t}` });
      await db.doc(`teacher_workspaces/WS${t}`).set({ ownerUid: t, workspaceCode: `WS${t}`, status: 'ACTIVE', planId: 'free', planFeatures: { examsModule: true, aiQuestionBank: true, parentDailyDigest: true } });
    }
    for (const [uid, perms] of Object.entries({ ...STAFF, EXAMS: { canManageExams: true } })) await db.doc(`staff_access/${uid}`).set({ teacherId: 'T1', active: true, ...perms });
    await db.doc('staff_access/OFF').set({ teacherId: 'T1', active: false, canManageExams: true });
    await db.doc('staff_access/OTHER').set({ teacherId: 'T2', active: true, canManageExams: true });
    await db.doc('students/S1').set({ teacherId: 'T1', fullName: 's', groupName: 'g' });
    await db.doc('student_codes/CODE1').set({ teacherId: 'T1', studentId: 'S1' });
    await db.doc('question_bank/Q1').set(question());
    await db.doc('generated_exams/E1').set(exam());
    await db.doc('exam_attempts/E1_S1').set({ teacherId: 'T1', examId: 'E1', studentId: 'S1', status: 'submitted' });
    await db.doc('exam_results/R1').set(grade());
    await db.doc('workspace_summaries/T1').set({ teacherId: 'T1', examsCount: 1, writesCount: 1, storageBytes: 1, monthlyCollectedRevenue: 0, updatedAt: past() });
    await db.doc(`portal_cards/${PROOF}`).set({ teacherId: 'T1', studentId: 'S1', studentCode: 'CODE1', studentName: 's', exams: {}, subs: {}, updatedAt: past() });
  });
});
after(async () => { if (env) await env.cleanup(); });

const list = (db, col) => db.collection(col).where('teacherId', '==', 'T1').limit(50).get();

test('the teacher and the exams assistant read and write questions and exams', async () => {
  for (const uid of ['T1', 'EXAMS']) {
    const db = as(uid);
    for (const p of ['question_bank/Q1', 'generated_exams/E1', 'exam_attempts/E1_S1']) await assertSucceeds(db.doc(p).get());
    for (const c of ['question_bank', 'generated_exams', 'exam_attempts']) await assertSucceeds(list(db, c));
    await assertSucceeds(db.doc(`question_bank/N_${uid}`).set(question()));
    await assertSucceeds(db.doc(`generated_exams/N_${uid}`).set(exam()));
    await assertSucceeds(db.doc('question_bank/Q1').update({ correctAnswer: 'b', updatedAt: past() }));
    await assertSucceeds(db.doc('generated_exams/E1').update({ published: true }));
    await assertSucceeds(db.doc(`question_bank/N_${uid}`).delete());
  }
});

test('the group of an exam can change only while students cannot see it', async () => {
  const db = as('T1');
  const ref = db.doc('generated_exams/G1');
  await assertSucceeds(ref.set(exam()));
  await assertSucceeds(ref.update({ group: 'g', published: true }));
  await assertFails(ref.update({ group: null }));
  await assertFails(ref.update({ group: 'other', published: false }));
  await assertSucceeds(ref.update({ published: false }));
  await assertFails(ref.update({ group: 5 }));
  await assertFails(ref.update({ group: 'x'.repeat(81) }));
  await assertSucceeds(ref.update({ group: null }));
  await assertFails(as('OTHER').doc('generated_exams/G1').update({ group: 'g' }));
  await assertFails(ref.update({ title: 'changed' }));
});

test('any assistant without the exams permission is refused, reading and writing', async () => {
  for (const uid of [...Object.keys(STAFF), 'OFF', 'OTHER']) {
    const db = as(uid);
    for (const p of ['question_bank/Q1', 'generated_exams/E1', 'exam_attempts/E1_S1']) await assertFails(db.doc(p).get());
    for (const c of ['question_bank', 'generated_exams', 'exam_attempts']) await assertFails(list(db, c));
    await assertFails(db.doc(`question_bank/N_${uid}`).set(question()));
    await assertFails(db.doc(`generated_exams/N_${uid}`).set(exam()));
    await assertFails(db.doc('question_bank/Q1').update({ correctAnswer: 'b', updatedAt: past() }));
    await assertFails(db.doc('generated_exams/E1').update({ published: true }));
    await assertFails(db.doc('generated_exams/E1').delete());
  }
});

test('the exams assistant records a paper grade with its counters and portal card', async () => {
  const db = as('EXAMS');
  const batch = db.batch();
  batch.set(db.doc('exam_results/R2'), grade());
  batch.set(db.doc('workspace_summaries/T1'), { teacherId: 'T1', examsCount: 2, writesCount: 2, storageBytes: 801, updatedAt: past() }, { merge: true });
  await assertSucceeds(batch.commit());
  await assertSucceeds(db.doc('exam_results/R1').update({ score: 6, updatedAt: past() }));
  await assertSucceeds(db.doc(`portal_cards/${PROOF}`).update({ 'exams.R2': { title: 'e', score: 5, max: 10 }, updatedAt: past() }));
  await assertFails(db.doc('exam_results/R1').delete());
  await assertFails(db.doc(`portal_cards/${PROOF}`).update({ 'subs.x': { paid: 1 }, updatedAt: past() }));
  await assertFails(db.doc(`portal_cards/${PROOF}`).update({ studentName: 'x', updatedAt: past() }));
  await assertFails(db.doc('workspace_summaries/T1').update({ monthlyCollectedRevenue: 5, updatedAt: past() }));
});

test('the exams assistant adds a schedule slot; others without a permission cannot touch grades or the schedule', async () => {
  await assertSucceeds(as('EXAMS').doc('class_schedules/C1').set(slot()));
  await assertSucceeds(as('EXAMS').doc(`portal_cards/${PROOF}`).update({ schedule: [], updatedAt: past() }));
  for (const uid of ['QR', 'MSG', 'SUB', 'OFF', 'OTHER']) {
    await assertFails(as(uid).doc('exam_results/R1').update({ score: 6, updatedAt: past() }));
    await assertFails(as(uid).doc('class_schedules/C2').set(slot()));
    await assertFails(as(uid).doc(`portal_cards/${PROOF}`).update({ 'exams.R2': { score: 5 }, updatedAt: past() }));
  }
  await assertSucceeds(as('STU').doc('exam_results/R1').update({ score: 6, updatedAt: past() }));
});
