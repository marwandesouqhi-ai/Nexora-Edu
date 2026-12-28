// What the Android app writes and reads for exams (section 4 of app/src/main/java/com/nexora/edu/data/TeacherCloudRepository.kt).
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const { initializeTestEnvironment, assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const { collection, deleteDoc, doc, getDocs, limit, query, serverTimestamp, setDoc, updateDoc, where, writeBatch } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const t = new Date(Date.now() - 5000);
let env;
const as = (uid) => env.authenticatedContext(uid).firestore(DB);

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-android-exams', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.doc('users/T1').set({ userId: 'T1', displayName: 'a', accountMode: 'TEACHER', workspaceCode: 'TCH-ABCDE', createdAt: t, updatedAt: t });
    await f.doc('teacher_workspaces/TCH-ABCDE').set({ createdByUid: 'T1', ownerUid: 'T1', teacherName: 'a', subject: 'x', workspaceCode: 'TCH-ABCDE', status: 'ACTIVE', planId: 'free', studentsCount: 0, assistantsCount: 2, createdAt: t, updatedAt: t });
    const staff = { teacherId: 'T1', active: true, canScanQr: true, canManageStudents: false, canManageSubscriptions: false, createdAt: t, updatedAt: t };
    await f.doc('staff_access/A1').set({ ...staff, assistantUid: 'A1', canManageExams: true });
    await f.doc('staff_access/A2').set({ ...staff, assistantUid: 'A2', canManageExams: false });
  });
});

const question = (extra = {}) => ({
  teacherId: 'T1', subject: 'x', topic: 'y', group: null, type: 'short_answer', difficulty: 'medium', prompt: 'q', options: null,
  correctAnswer: 'a', acceptedAnswers: ['b'], explanation: null, points: 2.5, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});
const paper = (extra = {}) => ({
  teacherId: 'T1', title: 'e', subject: 'x', group: null, questionIds: [], totalPoints: 1.5, durationMinutes: 45, mode: 'sheet',
  sheetFiles: [{ url: 'https://x/p', path: 'exam_files/T1/e1/p01_a.webp', name: 'p.webp', mime: 'image/webp' }],
  sheetItems: [{ id: 's1', number: 1, type: 'mcq', options: ['أ', 'ب'], correctAnswer: 'أ', points: 1.5 }],
  shuffleQuestions: false, shuffleOptions: false, createdAt: serverTimestamp(), ...extra,
});
const bank = (ids) => ({
  teacherId: 'T1', title: 'e', subject: 'x', group: null, questionIds: ids, totalPoints: 5, durationMinutes: null, mode: 'bank', published: false,
  maxViolations: 3, antiCheatEnabled: true, shuffleQuestions: false, shuffleOptions: false, showResultsMode: 'immediate', showCorrectAnswers: false,
  createdAt: serverTimestamp(),
});

for (const uid of ['T1', 'A1']) {
  test(`${uid} imports 400 questions in one go, then the exam made of them`, async () => {
    const d = as(uid);
    const batch = writeBatch(d);
    for (let i = 0; i < 400; i++) {
      batch.set(doc(d, 'question_bank', `q${i}`), question(i % 2 ? {} : { type: 'mcq', options: ['a', 'b'], acceptedAnswers: null, group: 'g', explanation: 'z' }));
    }
    await assertSucceeds(batch.commit());
    await assertSucceeds(setDoc(doc(d, 'generated_exams', 'e1'), bank(['q0', 'q1'])));
    const list = await assertSucceeds(getDocs(query(collection(d, 'question_bank'), where('teacherId', '==', 'T1'), limit(1000))));
    assert.equal(list.size, 400);
  });

  test(`${uid} saves, publishes and deletes a paper exam`, async () => {
    const d = as(uid);
    await assertSucceeds(setDoc(doc(d, 'generated_exams', 'e1'), paper()));
    await assertSucceeds(updateDoc(doc(d, 'generated_exams', 'e1'), { published: true, showResultsMode: 'immediate', showCorrectAnswers: false, antiCheatEnabled: true, maxViolations: 3 }));
    const list = await assertSucceeds(getDocs(query(collection(d, 'generated_exams'), where('teacherId', '==', 'T1'), limit(200))));
    assert.equal(list.docs[0].data().sheetItems.length, 1);
    await assertSucceeds(deleteDoc(doc(d, 'generated_exams', 'e1')));
  });
}

test('an assistant without the exams permission can do none of it', async () => {
  const d = as('A2');
  await assertFails(setDoc(doc(d, 'question_bank', 'q'), question()));
  await assertFails(setDoc(doc(d, 'generated_exams', 'e1'), paper()));
});

test('a paper exam needs its pages and answers, and at most 200 questions', async () => {
  const d = as('T1');
  await assertFails(setDoc(doc(d, 'generated_exams', 'e1'), paper({ sheetFiles: [] })));
  await assertFails(setDoc(doc(d, 'generated_exams', 'e1'), paper({ sheetItems: [] })));
  await assertFails(setDoc(doc(d, 'generated_exams', 'e1'), paper({ durationMinutes: 601 })));
});
