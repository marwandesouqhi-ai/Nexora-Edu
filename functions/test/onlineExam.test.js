'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../onlineExam');
const P = require('../portal');

const ts = (ms) => ({ toMillis: () => ms });
const questions = [
  { id: 'q1', type: 'mcq', points: 2, prompt: 'a', options: ['x', 'y', 'z'], correctAnswer: 'y', explanation: 'because' },
  { id: 'q2', type: 'tf', points: 1, prompt: 'b', correctAnswer: 'صح', explanation: null },
  { id: 'q3', type: 'essay', points: 5, prompt: 'c', correctAnswer: 'model' },
];

test('gradeAnswers: auto-grades mcq/tf and leaves essays pending', () => {
  const paper = X.buildPaper({ questionIds: ['q1', 'q2', 'q3'] }, questions, 's');
  const g = X.gradeAnswers(paper, { q1: 'y', q2: 'خطأ', q3: 'whatever' });
  assert.equal(g.score, 2);
  assert.equal(g.maxScore, 8);
  assert.equal(g.essayMax, 5);
  assert.equal(g.pendingManualGrading, true);
  assert.equal(g.graded.q2.correct, false);
});

test('gradeAnswers: no essay -> not pending, blank/unknown answers score 0', () => {
  const paper = X.buildPaper({ questionIds: ['q1', 'q2'] }, questions, 's');
  const g = X.gradeAnswers(paper, { q1: ' y ', q9: 'y' });
  assert.equal(g.score, 2);
  assert.equal(g.pendingManualGrading, false);
});

test('sanitizeQuestions never leaks answers or explanations', () => {
  const paper = X.buildPaper({ questionIds: ['q1', 'q2', 'q3'] }, questions, 's');
  const json = JSON.stringify(X.sanitizeQuestions(paper));
  assert.ok(!json.includes('correctAnswer'));
  assert.ok(!json.includes('explanation'));
  assert.ok(!json.includes('because'));
});

test('buildPaper is deterministic per seed, shuffles, and keeps all options', () => {
  const exam = { questionIds: ['q1', 'q2', 'q3'] };
  const a = X.buildPaper(exam, questions, 'seed-1');
  const b = X.buildPaper(exam, questions, 'seed-1');
  assert.deepEqual(a, b);
  assert.deepEqual([...a.find((q) => q.id === 'q1').options].sort(), ['x', 'y', 'z']);
  const off = X.buildPaper({ ...exam, shuffleQuestions: false, shuffleOptions: false }, questions, 'seed-1');
  assert.deepEqual(off.map((q) => q.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(off[0].options, ['x', 'y', 'z']);
});

test('expiry is capped by endsAt and grace period works', () => {
  const exam = { durationMinutes: 10, endsAt: ts(5 * 60_000) };
  assert.equal(X.computeExpiresAtMs(exam, 0), 5 * 60_000);
  assert.equal(X.computeExpiresAtMs({ durationMinutes: 10 }, 1000), 601_000);
  const at = { expiresAt: ts(100_000) };
  assert.equal(X.submitTiming(at, 100_000), 'on_time');
  assert.equal(X.submitTiming(at, 100_000 + X.GRACE_MS), 'grace');
  assert.equal(X.submitTiming(at, 100_001 + X.GRACE_MS), 'late');
});

test('examAvailable: published, window, group, same teacher', () => {
  const card = { teacherId: 't', groupName: 'G1' };
  const base = { teacherId: 't', published: true, startsAt: ts(1000), endsAt: ts(2000) };
  assert.equal(X.examAvailable(base, card, 1500), true);
  assert.equal(X.examAvailable(base, card, 500), false);
  assert.equal(X.examAvailable(base, card, 2500), false);
  assert.equal(X.examAvailable({ ...base, published: false }, card, 1500), false);
  assert.equal(X.examAvailable({ ...base, group: 'G2' }, card, 1500), false);
  assert.equal(X.examAvailable({ ...base, group: 'G1' }, card, 1500), true);
  assert.equal(X.examAvailable({ ...base, teacherId: 'other' }, card, 1500), false);
});

test('workspaceHasFeature mirrors firestore.rules', () => {
  const ws = { status: 'ACTIVE', planFeatures: { aiQuestionBank: true } };
  assert.equal(X.workspaceHasFeature(ws, 'aiQuestionBank'), true);
  assert.equal(X.workspaceHasFeature({ ...ws, customFeatureOverrides: { aiQuestionBank: false } }, 'aiQuestionBank'), false);
  assert.equal(X.workspaceHasFeature({ status: 'ACTIVE', customFeatureOverrides: { aiQuestionBank: true } }, 'aiQuestionBank'), true);
  assert.equal(X.workspaceHasFeature({ ...ws, status: 'SUSPENDED' }, 'aiQuestionBank'), false);
  assert.equal(X.workspaceHasFeature({ status: 'ACTIVE' }, 'aiQuestionBank'), true); // no plans: all features on
});

function fakeDb({ cards = {}, students = {} }) {
  const col = (name) => ({
    doc: (id) => ({
      get: async () => {
        const src = name === 'portal_cards' ? cards : students;
        return { exists: id in src, data: () => src[id] };
      },
    }),
  });
  return { collection: col };
}

test('verifyStudent: student code + phone passes; guardian code is rejected before any read', async () => {
  const pid = P.proofId('STU-ABC12', '01012345678');
  const db = fakeDb({
    cards: { [pid]: { studentCode: 'STU-ABC12', studentId: 's1', teacherId: 't' } },
    students: { s1: { teacherId: 't', status: 'ACTIVE' } },
  });
  const ok = await X.verifyStudent(db, { code: 'stu-abc12', phone: '٠١٠١٢٣٤٥٦٧٨' });
  assert.equal(ok.card.studentId, 's1');
  await assert.rejects(X.verifyStudent(db, { code: 'PAR-ABC12', phone: '01012345678' }), { code: 'permission-denied' });
  await assert.rejects(X.verifyStudent(db, { code: 'STU-ABC12', phone: '01099999999' }), { code: 'permission-denied' });
  await assert.rejects(X.verifyStudent(db, { code: 'STU-ABC12', phone: '12' }), { code: 'invalid-argument' });
});

test('verifyStudent: deleted student cannot take exams', async () => {
  const pid = P.proofId('STU-ABC12', '01012345678');
  const db = fakeDb({
    cards: { [pid]: { studentCode: 'STU-ABC12', studentId: 's1', teacherId: 't' } },
    students: { s1: { teacherId: 't', isDeleted: true } },
  });
  await assert.rejects(X.verifyStudent(db, { code: 'STU-ABC12', phone: '01012345678' }), { code: 'permission-denied' });
});

function fakeSessionDb({ students = {}, studentCodes = {} }) {
  return {
    collection: (name) => ({
      doc: (id) => ({
        get: async () => {
          const src = name === 'student_codes' ? studentCodes : students;
          return { id, exists: id in src, data: () => src[id] };
        },
      }),
      where: (field, _op, val) => ({
        get: async () => ({
          docs: Object.entries(students)
            .filter(([, s]) => s[field] === val)
            .map(([id, s]) => ({ id, data: () => s })),
        }),
      }),
    }),
  };
}

test('verifyStudent: Firebase Auth session works without phone and blocks unlinked/parent/inactive', async () => {
  const db = fakeSessionDb({
    students: {
      s1: { teacherId: 't1', joinCode: 'STU-ABC12', fullName: 'علي', groupName: 'G1', studentUid: 'uid-1', status: 'ACTIVE' },
      s2: { teacherId: 't1', joinCode: 'STU-DEL99', fullName: 'محذوف', groupName: 'G1', studentUid: 'uid-del', isDeleted: true },
    },
    studentCodes: {
      'STU-ABC12': { studentId: 's1', teacherId: 't1' },
    },
  });

  // 1) By studentId with matching session UID (no phone)
  const byId = await X.verifyStudent(db, { useSession: true, studentId: 's1' }, 'uid-1');
  assert.equal(byId.card.studentId, 's1');
  assert.equal(byId.card.studentCode, 'STU-ABC12');

  // 2) By STU- code with matching session UID (no phone)
  const byCode = await X.verifyStudent(db, { code: 'stu-abc12' }, 'uid-1');
  assert.equal(byCode.card.studentId, 's1');

  // 3) By session UID query fallback (no studentId, no code, no phone)
  const byQuery = await X.verifyStudent(db, { useSession: true }, 'uid-1');
  assert.equal(byQuery.card.studentId, 's1');

  // 4) Wrong UID rejected
  await assert.rejects(X.verifyStudent(db, { useSession: true, studentId: 's1' }, 'uid-other'), { code: 'permission-denied' });

  // 5) Deleted student rejected
  await assert.rejects(X.verifyStudent(db, { useSession: true, studentId: 's2' }, 'uid-del'), { code: 'permission-denied' });

  // 6) Guardian code always rejected even with session
  await assert.rejects(X.verifyStudent(db, { useSession: true, code: 'PAR-ABC12' }, 'uid-1'), { code: 'permission-denied' });
});

// ---------- extension: normalization, short answer, results visibility, sheet mode ----------

test('normalizeAnswerText folds Arabic variants, diacritics, tatweel, spaces and Latin case', () => {
  const n = X.normalizeAnswerText;
  assert.equal(n('  أحمد   '), n('احمد'));
  assert.equal(n('إسلام'), n('اسلام'));
  assert.equal(n('آمال'), n('امال'));
  assert.equal(n('مدرسة'), n('مدرسه'));
  assert.equal(n('مصطفى'), n('مصطفي'));
  assert.equal(n('مُحَمَّد'), n('محمد'));
  assert.equal(n('مـــصر'), n('مصر'));
  assert.equal(n('Cairo   City'), 'cairo city');
  assert.equal(n('  a \n  b '), 'a b');
  assert.equal(n('٣'), '3');
  assert.equal(n(null), '');
});

test('short_answer: correct + acceptedAnswers match after normalization; empties ignored', () => {
  const qs = [{ id: 's1', type: 'short_answer', points: 3, prompt: 'عاصمة مصر', correctAnswer: 'القاهرة', acceptedAnswers: ['القاهره', 'Cairo', '  '] }];
  const paper = X.buildPaper({ questionIds: ['s1'] }, qs, 'x');
  assert.equal(X.gradeAnswers(paper, { s1: 'القاهرة' }).score, 3);
  assert.equal(X.gradeAnswers(paper, { s1: ' القَاهِره ' }).score, 3);
  assert.equal(X.gradeAnswers(paper, { s1: 'CAIRO' }).score, 3);
  assert.equal(X.gradeAnswers(paper, { s1: 'الاسكندرية' }).score, 0);
  assert.equal(X.gradeAnswers(paper, { s1: '' }).score, 0);
  assert.equal(X.gradeAnswers(paper, {}).pendingManualGrading, false);
  const json = JSON.stringify(X.sanitizeQuestions(paper));
  assert.ok(!json.includes('Cairo') && !json.includes('acceptedAnswers') && !json.includes('القاهرة'));
});

test('tf tolerates Arabic spelling variants; mcq stays exact', () => {
  const paper = X.buildPaper({ questionIds: ['a', 'b'] }, [
    { id: 'a', type: 'tf', points: 1, prompt: 'p', correctAnswer: 'خطأ' },
    { id: 'b', type: 'mcq', points: 1, prompt: 'p', options: ['X', 'Y'], correctAnswer: 'X' },
  ], 's');
  assert.equal(X.gradeAnswers(paper, { a: 'خطا', b: 'x' }).score, 1);
});

test('question imageUrl travels in the paper; only https urls are kept', () => {
  const qs = [
    { id: 'i1', type: 'mcq', points: 1, prompt: 'p', options: ['a', 'b'], correctAnswer: 'a', imageUrl: 'https://firebasestorage.googleapis.com/x?token=1' },
    { id: 'i2', type: 'mcq', points: 1, prompt: 'p', options: ['a', 'b'], correctAnswer: 'a', imageUrl: 'javascript:alert(1)' },
  ];
  const paper = X.buildPaper({ questionIds: ['i1', 'i2'], shuffleQuestions: false }, qs, 's');
  assert.equal(paper[0].imageUrl, 'https://firebasestorage.googleapis.com/x?token=1');
  assert.equal(paper[1].imageUrl, null);
  assert.equal(X.sanitizeQuestions(paper)[0].imageUrl, paper[0].imageUrl);
});

test('resultView: showResultsMode immediate / after_close / hidden', () => {
  const a = { status: 'submitted', score: 7, maxScore: 10, pendingManualGrading: false, questions: [], graded: {}, answers: {} };
  const imm = X.resultView(a, {}, 1000);
  assert.equal(imm.score, 7);
  assert.equal(imm.resultHidden, false);

  const hid = X.resultView(a, { showResultsMode: 'hidden' }, 1000);
  assert.equal(hid.score, null);
  assert.equal(hid.maxScore, null);
  assert.equal(hid.resultHidden, true);

  const ac = { showResultsMode: 'after_close', endsAt: ts(5000) };
  const before = X.resultView(a, ac, 4999);
  assert.equal(before.score, null);
  assert.equal(before.resultHidden, true);
  assert.equal(before.resultsAvailableAt, 5000);
  assert.equal(X.resultView(a, ac, 5000).score, 7);
  // no end time: stays hidden until the teacher switches mode
  assert.equal(X.resultView(a, { showResultsMode: 'after_close' }, 9e12).score, null);
  // the teacher published the grades into the exam records: same grade here
  assert.equal(X.resultView({ ...a, resultPublished: true }, { showResultsMode: 'hidden' }, 1).score, 7);
  assert.equal(X.resultView({ ...a, resultPublished: true, pendingManualGrading: true }, { showResultsMode: 'hidden' }, 1).score, null);
  // essays pending: never a score
  assert.equal(X.resultView({ ...a, pendingManualGrading: true }, {}, 1).score, null);
});

test('review (correct answers) needs showCorrectAnswers + visible results + submitted', () => {
  const paper = X.buildPaper({ questionIds: ['q1'], shuffleOptions: false }, [questions[0]], 's');
  const g = X.gradeAnswers(paper, { q1: 'x' });
  const a = { status: 'submitted', score: g.score, maxScore: g.maxScore, questions: paper, graded: g.graded, answers: { q1: 'x' } };
  assert.equal(X.resultView(a, {}, 1).review, null);
  const r = X.resultView(a, { showCorrectAnswers: true }, 1).review;
  assert.equal(r.length, 1);
  assert.equal(r[0].correctAnswer, 'y');
  assert.equal(r[0].explanation, 'because');
  assert.equal(r[0].given, 'x');
  assert.equal(r[0].correct, false);
  assert.equal(X.resultView(a, { showCorrectAnswers: true, showResultsMode: 'hidden' }, 1).review, null);
  assert.equal(X.resultView({ ...a, status: 'in_progress' }, { showCorrectAnswers: true }, 1).review, null);
});

test('autoPublishResult: exam_results only when visible and fully graded', () => {
  assert.equal(X.autoPublishResult({}, false, 1), true);
  assert.equal(X.autoPublishResult({}, true, 1), false);
  assert.equal(X.autoPublishResult({ showResultsMode: 'hidden' }, false, 1), false);
  assert.equal(X.autoPublishResult({ showResultsMode: 'after_close', endsAt: ts(10) }, false, 5), false);
  assert.equal(X.autoPublishResult({ showResultsMode: 'after_close', endsAt: ts(10) }, false, 10), true);
});

test('sheet mode: paper comes from sheetItems, unshuffled, without question_bank, no answer leaks', () => {
  const exam = {
    mode: 'sheet',
    questionIds: [],
    shuffleQuestions: true,
    shuffleOptions: true,
    sheetItems: [
      { id: 'a1', number: 1, type: 'mcq', options: ['أ', 'ب', 'ج', 'د'], correctAnswer: 'ج', points: 2 },
      { id: 'a2', number: 2, type: 'tf', options: [], correctAnswer: 'صح', points: 1 },
      { id: 'a3', number: 3, type: 'mcq', options: ['أ', 'ب'], correctAnswer: 'أ', points: 1 },
    ],
  };
  const paper = X.buildPaper(exam, [], 'seed');
  assert.deepEqual(paper.map((q) => q.number), [1, 2, 3]);
  assert.deepEqual(paper[0].options, ['أ', 'ب', 'ج', 'د']);
  assert.equal(paper[1].options, null);
  assert.equal(X.examQuestionCount(exam), 3);
  const g = X.gradeAnswers(paper, { a1: 'ج', a2: 'صح', a3: 'ب' });
  assert.equal(g.score, 3);
  assert.equal(g.maxScore, 4);
  assert.ok(!JSON.stringify(X.sanitizeQuestions(paper)).includes('correctAnswer'));
});

test('listStudentExams queries by teacherId only (no composite index) and filters published in memory', async () => {
  const pid = P.proofId('STU-ABC12', '01012345678');
  const wheres = [];
  const exams = {
    e1: { teacherId: 't', title: 'one', published: true, durationMinutes: 30, questionIds: ['q'], showResultsMode: 'hidden' },
    e2: { teacherId: 't', title: 'draft', published: false, questionIds: ['q'] },
    e3: { teacherId: 't', title: 'sheet', published: true, mode: 'sheet', sheetItems: [{ id: 'x' }, { id: 'y' }], questionIds: [] },
    e4: { teacherId: 't', title: 'other group', published: true, group: 'G9', questionIds: ['q'] },
  };
  const db = {
    collection(name) {
      if (name === 'portal_cards') return { doc: () => ({ get: async () => ({ exists: true, data: () => ({ studentCode: 'STU-ABC12', studentId: 's1', teacherId: 't', groupName: 'G1' }) }) }) };
      if (name === 'students') return { doc: () => ({ get: async () => ({ exists: true, data: () => ({ teacherId: 't', status: 'ACTIVE' }) }) }) };
      if (name === 'teacher_workspaces') {
        return { where: () => ({ limit: () => ({ get: async () => ({ empty: false, docs: [{ data: () => ({ status: 'ACTIVE', planFeatures: { aiQuestionBank: true } }) }] }) }) }) };
      }
      if (name === 'generated_exams') {
        const q = {
          where(f, op, v) { wheres.push([f, op, v]); return q; },
          limit() { return q; },
          get: async () => ({ docs: Object.entries(exams).map(([id, d]) => ({ id, data: () => d })) }),
        };
        return q;
      }
      return { doc: (id) => ({ id }) };
    },
    getAll: async (...refs) => refs.map(() => ({ exists: false })),
  };
  const out = await X.listStudentExams(db, { code: 'STU-ABC12', phone: '01012345678' }, 1000);
  assert.deepEqual(wheres, [['teacherId', '==', 't'], ['published', '==', true]]);
  assert.deepEqual(out.exams.map((e) => e.examId).sort(), ['e1', 'e3']);
  assert.equal(out.exams.find((e) => e.examId === 'e3').mode, 'sheet');
  assert.equal(out.exams.find((e) => e.examId === 'e3').questionCount, 2);
  assert.equal(out.exams.find((e) => e.examId === 'e1').mode, 'bank');
});

test('resultView: the grade of an essay is shown on it only when it is the only essay', () => {
  const q = (id, type) => ({ id, type, prompt: id, options: null, correctAnswer: 'MODEL', points: 3 });
  const view = (questions) => X.resultView({
    status: 'submitted', score: 4, maxScore: 9, essayScore: 2, pendingManualGrading: false, questions,
    answers: {}, graded: { a: { correct: true, earned: 3 }, e1: { correct: null, earned: 0 }, e2: { correct: null, earned: 0 } },
  }, { showCorrectAnswers: true }, 1).review;
  const one = view([q('a', 'mcq'), q('e1', 'essay')]);
  assert.deepEqual(one.map((r) => r.earned), [3, 2]);
  assert.deepEqual(view([q('a', 'mcq'), q('e1', 'essay'), q('e2', 'essay')]).map((r) => r.earned), [3, null, null]);
  assert.equal(one[1].correctAnswer, null, 'the model answer never leaves the server');
});

test('saveExamAnswers keeps the answers while time is left, and changes nothing after', async () => {
  const id = X.attemptId('e1', 's1');
  const questions = [{ id: 'q1', type: 'mcq', options: ['أ', 'ب'], correctAnswer: 'أ', points: 1 }];
  const attempts = { [id]: { teacherId: 't1', status: 'in_progress', questions, answers: {}, expiresAt: { toMillis: () => 1_000_000 } } };
  const students = { s1: { teacherId: 't1', joinCode: 'STU-ABC12', studentUid: 'u1', status: 'ACTIVE', groupName: 'G' } };
  const base = fakeSessionDb({ students });
  const db = {
    collection: (name) => (name === 'exam_attempts' ? { doc: (d) => ({ id: d }) } : base.collection(name)),
    runTransaction: (fn) => fn({
      get: async (ref) => ({ exists: ref.id in attempts, data: () => attempts[ref.id] }),
      update: (ref, patch) => Object.assign(attempts[ref.id], patch),
    }),
  };
  const save = (answer, now, examId = 'e1') => X.saveExamAnswers(db, { useSession: true, studentId: 's1', examId, answers: { q1: answer, other: 'x' } }, now, 'u1');
  assert.equal((await save('أ', 900_000)).saved, true);
  assert.deepEqual(attempts[id].answers, { q1: 'أ' });
  assert.equal((await save('ب', 1_000_000 + X.GRACE_MS + 1)).saved, false);
  attempts[id].status = 'submitted';
  assert.equal((await save('ب', 900_000)).saved, false);
  assert.equal((await save('ب', 900_000, 'e2')).saved, false);
  assert.deepEqual(attempts[id].answers, { q1: 'أ' });
  await assert.rejects(save('ب', 900_000, '../x'), { code: 'invalid-argument' });
});
