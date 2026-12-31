'use strict';
/**
 * Online exams for the web student portal.
 * Primary identity: verified Firebase Auth session (`request.auth.uid`) matched against `students/{id}.studentUid`
 * (used when the student signs in with Google or Email/Password).
 * Fallback identity: STUDENT code (`STU-...`) + phone proof (legacy `portal_cards`).
 * All exam state lives in `exam_attempts/{examId}_{studentId}`, written ONLY here (Admin SDK).
 *
 * Pure helpers are exported for unit tests; the handlers take a Firestore instance and plain data.
 */
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const PLAN = require('./plan');
const P = require('./portal');
const { groupNamesOf } = require('./enrollment');
const { allDocs } = require('./paging');

const GRACE_MS = 30_000;
const MAX_VIOLATION_LOG = 50;
const DEFAULT_DURATION_MIN = 60;
const FEATURES = ['examsModule', 'aiQuestionBank'];
/** Counted towards maxViolations; the rest are logged as warnings only. */
const COUNTED = ['tab_hidden', 'window_blur', 'fullscreen_exit'];
const VIOLATION_TYPES = [...COUNTED, 'copy_cut_paste', 'context_menu', 'blocked_shortcut', 'print_screen'];

class ExamError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code; // maps 1:1 to HttpsError codes
  }
}

const attemptId = (examId, studentId) => `${examId}_${studentId}`;
const millis = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : null);

// ---------- pure helpers ----------

/** Deterministic PRNG (mulberry32) so a student's order is reproducible from the stored seed. */
function seededRandom(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(items, rand) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Student-visible exam window. Missing bounds are open. */
function windowState(exam, nowMs) {
  const s = millis(exam.startsAt);
  const e = millis(exam.endsAt);
  if (s != null && nowMs < s) return 'not_started';
  if (e != null && nowMs > e) return 'ended';
  return 'open';
}

function durationMs(exam) {
  const m = Number.isInteger(exam.durationMinutes) && exam.durationMinutes > 0 ? exam.durationMinutes : DEFAULT_DURATION_MIN;
  return m * 60_000;
}

/** expiresAt = startedAt + duration, never past the exam's own end time. */
function computeExpiresAtMs(exam, startedAtMs) {
  const end = millis(exam.endsAt);
  const byDuration = startedAtMs + durationMs(exam);
  return end != null ? Math.min(byDuration, end) : byDuration;
}

/** What may still be submitted at `nowMs`: normal, accepted inside the grace period, or too late. */
function submitTiming(attempt, nowMs) {
  const exp = millis(attempt.expiresAt);
  if (exp == null || nowMs <= exp) return 'on_time';
  return nowMs <= exp + GRACE_MS ? 'grace' : 'late';
}

/** Every group of the student with this teacher; older cards know only one. */
const cardGroups = (card) => (Array.isArray(card.groupNames) && card.groupNames.length ? card.groupNames : [card.groupName]);

/** Group/exam availability for a student. */
function examAvailable(exam, card, nowMs) {
  if (!exam || exam.published !== true) return false;
  if (exam.teacherId !== card.teacherId) return false;
  if (exam.group && !cardGroups(card).includes(exam.group)) return false;
  return windowState(exam, nowMs) === 'open';
}

function workspaceHasFeature(ws, key) {
  // No plans any more: every active workspace has every feature unless an admin override turns one off.
  if (!ws || ws.status !== 'ACTIVE') return false;
  const o = ws.customFeatureOverrides;
  if (o && typeof o === 'object' && typeof o[key] === 'boolean') return o[key];
  return true;
}

const isSheet = (exam) => exam && exam.mode === 'sheet';

/** Only Firebase Storage https URLs and known mime types ever reach the student's iframe / <img>. */
function safeSheetFiles(exam) {
  const list = Array.isArray(exam.sheetFiles) ? exam.sheetFiles : [];
  return list
    .filter((f) => f && typeof f.url === 'string' && /^https:\/\/firebasestorage\.googleapis\.com\//.test(f.url) && /^(application\/pdf|image\/(webp|jpeg|png))$/.test(f.mime))
    .slice(0, 20)
    .map((f) => ({ url: f.url, mime: f.mime, name: String(f.name ?? '').slice(0, 120) }));
}

/** Number of questions a student will see (sheet exams count their bubble rows). */
const examQuestionCount = (exam) =>
  isSheet(exam) ? (Array.isArray(exam.sheetItems) ? exam.sheetItems.length : 0) : Array.isArray(exam.questionIds) ? exam.questionIds.length : 0;

/**
 * Builds the per-student paper: ordered question snapshots with shuffled options.
 * Sheet exams (PDF / images + bubble sheet) are built straight from exam.sheetItems: no question_bank read, no shuffling,
 * so the numbering always matches the printed pages.
 */
function buildPaper(exam, questions, seed) {
  if (isSheet(exam)) {
    return (Array.isArray(exam.sheetItems) ? exam.sheetItems : []).map((it, i) => ({
      id: String(it.id),
      number: Number.isInteger(it.number) ? it.number : i + 1,
      type: it.type === 'tf' ? 'tf' : 'mcq',
      points: Number(it.points) || 1,
      prompt: `سؤال ${Number.isInteger(it.number) ? it.number : i + 1}`,
      options: it.type === 'tf' ? null : Array.isArray(it.options) && it.options.length >= 2 ? it.options : ['أ', 'ب', 'ج', 'د'],
      correctAnswer: it.correctAnswer ?? '',
      explanation: null,
      imageUrl: null,
    }));
  }
  const rand = seededRandom(seed);
  const byId = new Map(questions.map((q) => [q.id, q]));
  let ids = exam.questionIds.filter((id) => byId.has(id));
  if (exam.shuffleQuestions !== false) ids = shuffled(ids, rand);
  return ids.map((id) => {
    const q = byId.get(id);
    const opts = Array.isArray(q.options) ? q.options : [];
    return {
      id,
      type: q.type,
      points: Number(q.points) || 1,
      prompt: q.prompt,
      options: q.type === 'mcq' ? (exam.shuffleOptions !== false ? shuffled(opts, rand) : opts) : null,
      correctAnswer: q.correctAnswer ?? '',
      acceptedAnswers: q.type === 'short_answer' && Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers.slice(0, 20) : null,
      explanation: q.explanation ?? null,
      imageUrl: typeof q.imageUrl === 'string' && q.imageUrl.startsWith('https://firebasestorage.googleapis.com/') ? q.imageUrl : null,
    };
  });
}

/** Removes everything a student must not see (answers, accepted answers, explanations). */
function sanitizeQuestions(paper) {
  return paper.map((q) => ({
    id: q.id,
    type: q.type,
    points: q.points,
    prompt: q.prompt,
    options: q.options,
    ...(q.number != null ? { number: q.number } : {}),
    imageUrl: q.imageUrl ?? null,
  }));
}

/**
 * Canonical form used to compare free-text answers: trims/collapses spaces, drops Arabic diacritics and tatweel,
 * folds hamza alefs, taa marbouta, alef maqsura, Arabic-Indic digits and Latin case.
 */
function normalizeAnswerText(raw) {
  return String(raw ?? '')
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\u0640/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Server-side grading. mcq exact; tf/short_answer normalized; essays wait for the teacher. */
function gradeAnswers(paper, answers) {
  const a = answers && typeof answers === 'object' ? answers : {};
  let score = 0;
  let maxScore = 0;
  let essayMax = 0;
  const graded = {};
  for (const q of paper) {
    maxScore += q.points;
    if (q.type === 'essay') {
      essayMax += q.points;
      graded[q.id] = { correct: null, earned: 0 };
      continue;
    }
    const given = typeof a[q.id] === 'string' ? a[q.id].trim() : '';
    let ok = false;
    if (given !== '') {
      if (q.type === 'short_answer') {
        const g = normalizeAnswerText(given);
        const candidates = [q.correctAnswer, ...(Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers : [])]
          .map(normalizeAnswerText)
          .filter((c) => c !== '');
        ok = g !== '' && candidates.includes(g);
      } else if (q.type === 'tf') {
        ok = normalizeAnswerText(given) === normalizeAnswerText(q.correctAnswer);
      } else {
        ok = given === String(q.correctAnswer).trim();
      }
    }
    if (ok) score += q.points;
    graded[q.id] = { correct: ok, earned: ok ? q.points : 0 };
  }
  return { score, maxScore, essayMax, pendingManualGrading: essayMax > 0, graded };
}

// ---------- result visibility ----------

const resultsMode = (exam) => (['immediate', 'after_close', 'hidden'].includes(exam?.showResultsMode) ? exam.showResultsMode : 'immediate');

/** Are scores visible to the student at `now`? ('after_close' without an end time stays hidden until the teacher switches it.) */
function resultsVisible(exam, now) {
  const m = resultsMode(exam);
  if (m === 'immediate') return true;
  if (m === 'hidden') return false;
  const end = millis(exam?.endsAt);
  return end != null && now >= end;
}

/** Scores reach exam_results (and so portal_cards readers) automatically only when they are visible and fully graded. */
const autoPublishResult = (exam, pendingManualGrading, now) => !pendingManualGrading && resultsVisible(exam, now);

/** Only keeps answers for questions on this paper, as short strings. */
function cleanAnswers(paper, answers) {
  const out = {};
  if (!answers || typeof answers !== 'object') return out;
  for (const q of paper) {
    const v = answers[q.id];
    if (typeof v === 'string') out[q.id] = v.slice(0, 4000);
  }
  return out;
}

const cairoDateKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

// ---------- identity ----------

function studentToCard(studentId, s) {
  return {
    teacherId: s.teacherId,
    studentId,
    studentCode: String(s.joinCode || '').toUpperCase(),
    studentName: s.fullName || '',
    groupName: s.groupName || '',
    groupNames: groupNamesOf(s),
  };
}

/**
 * Verifies the student taking/listing an exam:
 * 1) Verified Firebase Auth session (`callerUid` from `request.auth.uid`) matched to `students.studentUid`
 *    (when `data.useSession === true` or no phone is sent). No phone number is required.
 * 2) Legacy STUDENT code (`STU-...`) + phone → portal card. A guardian code (`PAR-`) can never start an exam.
 */
async function verifyStudent(db, data, callerUid = null) {
  const code = String(data?.code ?? '').trim().toUpperCase();
  const phone = String(data?.phone ?? '');
  if (code.startsWith('PAR-')) {
    throw new ExamError('permission-denied', 'كود الطالب مطلوب (STU-...)، ولا يمكن لولي الأمر بدء الامتحان.');
  }

  const wantsSession = Boolean(callerUid && (data?.useSession === true || !phone.trim()));
  if (wantsSession) {
    let studentId = '';
    let s = null;
    const reqStudentId = String(data?.studentId ?? '').trim();
    const reqTeacherId = String(data?.teacherId ?? '').trim();

    if (reqStudentId && /^[A-Za-z0-9_-]{1,128}$/.test(reqStudentId)) {
      const stu = await db.collection('students').doc(reqStudentId).get();
      if (stu.exists) {
        const candidate = stu.data();
        if (candidate && candidate.studentUid === callerUid && (!reqTeacherId || candidate.teacherId === reqTeacherId)) {
          studentId = stu.id;
          s = candidate;
        }
      }
    } else if (/^STU-[A-Z0-9]{3,20}$/.test(code)) {
      const codeSnap = await db.collection('student_codes').doc(code).get();
      const mappedId = codeSnap.exists ? codeSnap.data()?.studentId : null;
      if (typeof mappedId === 'string' && mappedId) {
        const stu = await db.collection('students').doc(mappedId).get();
        if (stu.exists) {
          const candidate = stu.data();
          if (candidate && candidate.studentUid === callerUid && String(candidate.joinCode || '').toUpperCase() === code
              && (!codeSnap.data()?.teacherId || codeSnap.data().teacherId === candidate.teacherId)
              && (!reqTeacherId || candidate.teacherId === reqTeacherId)) {
            studentId = stu.id;
            s = candidate;
          }
        }
      }
    } else {
      // no limit: a student can be with any number of teachers
      const mine = db.collection('students').where('studentUid', '==', callerUid);
      const q = await (reqTeacherId ? mine.where('teacherId', '==', reqTeacherId) : mine).get();
      const active = q.docs
        .map((d) => ({ id: d.id, data: d.data() }))
        .filter((x) => x.data && x.data.isDeleted !== true && x.data.status !== 'INACTIVE');
      const picked = reqTeacherId ? active.find((x) => x.data.teacherId === reqTeacherId) : active[0];
      if (picked) {
        studentId = picked.id;
        s = picked.data;
      }
    }

    if (!s || s.isDeleted === true || s.status === 'INACTIVE') {
      throw new ExamError('permission-denied', 'حسابك غير مرتبط بملف طالب نشط لدى المدرس بعد.');
    }
    return { proofId: null, card: studentToCard(studentId, s), student: s };
  }

  if (!/^STU-[A-Z0-9]{3,20}$/.test(code)) throw new ExamError('permission-denied', 'كود الطالب مطلوب (STU-...)، ولا يمكن لولي الأمر بدء الامتحان.');
  const pid = P.proofId(code, phone);
  if (!pid) throw new ExamError('invalid-argument', 'رقم الهاتف غير صحيح');
  const snap = await db.collection('portal_cards').doc(pid).get();
  const card = snap.exists ? snap.data() : null;
  if (!card || String(card.studentCode).toUpperCase() !== code) throw new ExamError('permission-denied', 'البيانات غير مطابقة');
  const stu = await db.collection('students').doc(card.studentId).get();
  const s = stu.exists ? stu.data() : null;
  if (!s || s.isDeleted === true || s.teacherId !== card.teacherId || s.status === 'INACTIVE') {
    throw new ExamError('permission-denied', 'حساب الطالب غير نشط');
  }
  // the record is newer than the card, and it is what decides the student's groups
  return { proofId: pid, card: { ...card, groupName: s.groupName || '', groupNames: groupNamesOf(s) }, student: s };
}

async function teacherFeatureOn(db, teacherId) {
  const q = await db.collection('teacher_workspaces').where('ownerUid', '==', teacherId).limit(1).get();
  // Online exams are available to any workspace that has the exams module OR the AI question bank.
  return !q.empty && FEATURES.some((f) => workspaceHasFeature(q.docs[0].data(), f));
}

async function loadExam(db, examId, card, nowMs) {
  if (typeof examId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(examId)) throw new ExamError('invalid-argument', 'امتحان غير صحيح');
  const snap = await db.collection('generated_exams').doc(examId).get();
  const exam = snap.exists ? { id: snap.id, ...snap.data() } : null;
  if (!exam || exam.teacherId !== card.teacherId) throw new ExamError('not-found', 'الامتحان غير موجود');
  return { exam, nowMs };
}

// ---------- handlers ----------

/**
 * What the student may see after submitting. Honors exam.showResultsMode; per-question review (correct answer + explanation)
 * only when showCorrectAnswers is on, the results are visible and the attempt is submitted.
 */
function resultView(a, exam, now = Date.now()) {
  const pending = a.pendingManualGrading === true;
  // published by the teacher into the exam records: the student already sees the grade there
  const visible = (resultsVisible(exam, now) || a.resultPublished === true) && !pending;
  const base = {
    status: a.status,
    submitReason: a.submitReason ?? null,
    flagged: a.flagged === true,
    pendingManualGrading: pending,
    resultHidden: !visible && !pending,
    resultsAvailableAt: resultsMode(exam) === 'after_close' ? millis(exam?.endsAt) : null,
    score: visible ? a.score ?? null : null,
    maxScore: visible ? a.maxScore ?? null : null,
    review: null,
  };
  if (visible && exam?.showCorrectAnswers === true && a.status === 'submitted' && Array.isArray(a.questions)) {
    // the teacher gives one grade for all the essays together, so it belongs to a question only when there is one essay
    const essays = a.questions.filter((q) => q.type === 'essay').length;
    base.review = a.questions.map((q) => {
      const g = (a.graded && a.graded[q.id]) || {};
      return {
        id: q.id,
        type: q.type,
        prompt: q.prompt,
        number: q.number ?? null,
        options: q.options ?? null,
        imageUrl: q.imageUrl ?? null,
        given: (a.answers && a.answers[q.id]) ?? '',
        correctAnswer: q.type === 'essay' ? null : q.correctAnswer,
        explanation: q.explanation ?? null,
        correct: g.correct ?? null,
        earned: q.type === 'essay' ? (essays === 1 ? a.essayScore ?? null : null) : g.earned ?? 0,
        points: q.points,
      };
    });
  }
  return base;
}

async function listStudentExams(db, data, now = Date.now(), callerUid = null) {
  const { card, student } = await verifyStudent(db, data, callerUid);
  if (!(await teacherFeatureOn(db, card.teacherId))) return { serverNow: now, exams: [], featureDisabled: true };
  // equality filters only, so no composite index; the group is filtered in memory
  const docs = await allDocs(db.collection('generated_exams').where('teacherId', '==', card.teacherId).where('published', '==', true));
  const exams = docs.map((d) => ({ id: d.id, ...d.data() })).filter((e) => e.published === true && (!e.group || cardGroups(card).includes(e.group)));
  const refs = exams.map((e) => db.collection('exam_attempts').doc(attemptId(e.id, card.studentId)));
  const attempts = refs.length ? await db.getAll(...refs) : [];
  return {
    serverNow: now,
    exams: exams.map((e, i) => {
      const at = attempts[i].exists ? attempts[i].data() : null;
      const win = windowState(e, now);
      return {
        examId: e.id,
        title: e.title,
        subject: e.subject || '',
        durationMinutes: Number.isInteger(e.durationMinutes) ? e.durationMinutes : DEFAULT_DURATION_MIN,
        mode: isSheet(e) ? 'sheet' : 'bank',
        questionCount: examQuestionCount(e),
        startsAt: millis(e.startsAt),
        endsAt: millis(e.endsAt),
        window: win,
        antiCheatEnabled: e.antiCheatEnabled !== false,
        maxViolations: Number.isInteger(e.maxViolations) ? e.maxViolations : 3,
        status: at ? at.status : 'not_started',
        expiresAt: at && at.status === 'in_progress' ? millis(at.expiresAt) : null,
        result: at && at.status === 'submitted' ? resultView(at, e, now) : null,
        studentName: student.fullName,
      };
    }),
  };
}

function startPayload(exam, attempt, now) {
  return {
    serverNow: now,
    examId: attempt.examId,
    studentId: attempt.studentId,
    title: exam.title,
    mode: isSheet(exam) ? 'sheet' : 'bank',
    sheetFiles: isSheet(exam) ? safeSheetFiles(exam) : [],
    expiresAt: millis(attempt.expiresAt),
    startedAt: millis(attempt.startedAt),
    antiCheatEnabled: attempt.antiCheatEnabled !== false,
    maxViolations: attempt.maxViolations,
    violationsCount: attempt.violationsCount || 0,
    answers: attempt.answers || {},
    studentName: attempt.studentName,
    questions: sanitizeQuestions(attempt.questions),
  };
}

async function startExamAttempt(db, data, now = Date.now(), callerUid = null) {
  const { card, student } = await verifyStudent(db, data, callerUid);
  if (!(await teacherFeatureOn(db, card.teacherId))) throw new ExamError('failed-precondition', 'الميزة غير مفعّلة');
  const { exam } = await loadExam(db, data?.examId, card, now);
  const ref = db.collection('exam_attempts').doc(attemptId(exam.id, card.studentId));

  const existing = await ref.get();
  if (existing.exists) {
    const a = existing.data();
    if (a.status === 'submitted') throw new ExamError('failed-precondition', 'تم تسليم هذا الامتحان بالفعل');
    if (submitTiming(a, now) !== 'on_time') {
      await finalizeAttempt(db, ref, 'auto_timeout', a.answers || {}, now, exam);
      throw new ExamError('failed-precondition', 'انتهى وقت الامتحان');
    }
    return startPayload(exam, a, now);
  }

  // No new attempt for a workspace that is out of time or suspended. One already open (above) may finish.
  if (await PLAN.lockFor(db, card.teacherId, now)) throw new ExamError('failed-precondition', 'الامتحان مش متاح دلوقتي. كلّم المدرس');
  if (!examAvailable(exam, card, now)) {
    throw new ExamError('failed-precondition', windowState(exam, now) === 'not_started' ? 'الامتحان لم يبدأ بعد' : 'الامتحان غير متاح');
  }
  let questions = [];
  if (!isSheet(exam)) {
    const ids = (Array.isArray(exam.questionIds) ? exam.questionIds : []).slice(0, 200);
    const qSnaps = ids.length ? await db.getAll(...ids.map((id) => db.collection('question_bank').doc(id))) : [];
    questions = qSnaps.filter((s) => s.exists && s.data().teacherId === card.teacherId).map((s) => ({ id: s.id, ...s.data() }));
  }
  const seed = `${exam.id}:${card.studentId}`;
  const paper = buildPaper(exam, questions, seed);
  if (paper.length === 0) throw new ExamError('failed-precondition', 'الامتحان بلا أسئلة');

  const attempt = {
    teacherId: card.teacherId,
    examId: exam.id,
    examTitle: exam.title,
    studentId: card.studentId,
    studentName: card.studentName,
    studentCode: card.studentCode,
    groupName: exam.group || card.groupName || '',
    status: 'in_progress',
    startedAt: Timestamp.fromMillis(now),
    expiresAt: Timestamp.fromMillis(computeExpiresAtMs(exam, now)),
    seed,
    maxViolations: Number.isInteger(exam.maxViolations) ? exam.maxViolations : 3,
    antiCheatEnabled: exam.antiCheatEnabled !== false,
    questions: paper,
    answers: {},
    violations: [],
    violationsCount: 0,
    flagged: false,
    studentUid: student.studentUid || null,
    guardianUid: student.guardianUid || null,
  };
  try {
    await ref.create(attempt); // fails if two devices start at once
  } catch (e) {
    const again = await ref.get();
    if (again.exists && again.data().status === 'in_progress') return startPayload(exam, again.data(), now);
    throw new ExamError('failed-precondition', 'تعذر بدء الامتحان');
  }
  await require('./activeStudents').track(db, { teacherId: card.teacherId, studentId: card.studentId, studentName: card.studentName, type: 'EXAM', refId: exam.id }, new Date(now));
  return startPayload(exam, attempt, now);
}

/** Grades and closes an attempt exactly once. Returns the stored attempt. */
async function finalizeAttempt(db, ref, reason, answers, now = Date.now(), exam = null) {
  let waiting = null; // set when this call closed the attempt and its grade is not published yet
  const done = await db.runTransaction(async (tx) => {
    waiting = null;
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ExamError('not-found', 'المحاولة غير موجودة');
    const a = snap.data();
    if (a.status === 'submitted') return a;
    // decided on the fresh record: the last violation may have been stored after the caller read it
    if (reason === 'manual' && a.flagged) reason = 'auto_violations';
    const byViolations = reason === 'auto_violations';
    const clean = cleanAnswers(a.questions, reason === 'auto_timeout' && submitTiming(a, now) === 'late' ? a.answers || {} : answers);
    const g = gradeAnswers(a.questions, clean);
    const patch = {
      status: 'submitted',
      submitReason: reason,
      ...(byViolations ? { flagged: true, violationsCount: Math.max(a.violationsCount || 0, a.maxViolations || 0) } : {}),
      submittedAt: Timestamp.fromMillis(now),
      answers: clean,
      graded: g.graded,
      score: g.score,
      maxScore: g.maxScore,
      essayMax: g.essayMax,
      pendingManualGrading: g.pendingManualGrading,
    };
    tx.update(ref, patch);
    // the score reaches exam_results (readable by the portal) only when the exam's results mode makes it visible
    if (autoPublishResult(exam, g.pendingManualGrading, now)) {
      tx.set(ref.firestore.collection('exam_results').doc(`attempt_${ref.id}`), resultDoc({ ...a, ...patch }));
    } else waiting = a.studentId;
    return { ...a, ...patch };
  });
  if (waiting) await markSubmitted(db, waiting, ref.id, now).catch((e) => console.error('submitted exam not marked', e?.code || e?.message));
  return done;
}

/** The student's page says "handed in" instead of "no grades" while the grade is not published. No title and no score. */
async function markSubmitted(db, studentId, id, now) {
  const day = cairoDateKey(new Date(now));
  const key = `submitted.attempt_${id}`;
  const { student } = await P.patchStudentCards(db, studentId, { [key]: day });
  await require('./dashboards').patchDashboard(db, studentId, student, 'submitted', `attempt_${id}`, day);
}

function resultDoc(a) {
  return {
    teacherId: a.teacherId,
    studentId: a.studentId,
    studentName: a.studentName,
    groupName: a.groupName,
    studentUid: a.studentUid ?? null,
    guardianUid: a.guardianUid ?? null,
    examTitle: a.examTitle,
    score: a.score,
    maxScore: a.maxScore,
    examDateLabel: cairoDateKey(),
    notes: a.flagged ? 'امتحان أونلاين — تم تسجيل مخالفات' : 'امتحان أونلاين',
    source: 'online_exam',
    attemptId: `${a.examId}_${a.studentId}`,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

async function submitExamAttempt(db, data, now = Date.now(), callerUid = null) {
  const { card } = await verifyStudent(db, data, callerUid);
  const { exam } = await loadExam(db, data?.examId, card, now);
  const ref = db.collection('exam_attempts').doc(attemptId(exam.id, card.studentId));
  const snap = await ref.get();
  if (!snap.exists) throw new ExamError('not-found', 'لم تبدأ هذا الامتحان');
  const a = snap.data();
  if (a.status === 'submitted') return { serverNow: now, ...resultView(a, exam, now) };
  const timing = submitTiming(a, now);
  // the page reports the limit itself: its log of the last violation can arrive after this call
  const limitReached = a.flagged || (data?.reason === 'violations' && a.antiCheatEnabled !== false);
  const reason = timing === 'late' ? 'auto_timeout' : limitReached ? 'auto_violations' : data?.reason === 'timeout' ? 'auto_timeout' : 'manual';
  const done = await finalizeAttempt(db, ref, reason, data?.answers, now, exam);
  return { serverNow: now, ...resultView(done, exam, now) };
}

/** Keeps the answers while the student is still writing, so a lost connection at the end does not lose them. */
async function saveExamAnswers(db, data, now = Date.now(), callerUid = null) {
  const { card } = await verifyStudent(db, data, callerUid);
  const examId = String(data?.examId ?? '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(examId)) throw new ExamError('invalid-argument', 'امتحان غير معروف');
  const ref = db.collection('exam_attempts').doc(attemptId(examId, card.studentId));
  const saved = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const a = snap.exists ? snap.data() : null;
    if (!a || a.teacherId !== card.teacherId || a.status !== 'in_progress' || submitTiming(a, now) !== 'on_time') return false;
    tx.update(ref, { answers: cleanAnswers(a.questions, data?.answers) });
    return true;
  });
  return { serverNow: now, saved };
}

async function logExamViolation(db, data, now = Date.now(), callerUid = null) {
  const { card } = await verifyStudent(db, data, callerUid);
  const { exam } = await loadExam(db, data?.examId, card, now);
  const type = String(data?.type ?? '');
  if (!VIOLATION_TYPES.includes(type)) throw new ExamError('invalid-argument', 'نوع مخالفة غير معروف');
  const ref = db.collection('exam_attempts').doc(attemptId(exam.id, card.studentId));

  const out = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new ExamError('not-found', 'لم تبدأ هذا الامتحان');
    const a = snap.data();
    if (a.status !== 'in_progress' || a.antiCheatEnabled === false) return { a, exceeded: false, ignored: true };
    const counted = COUNTED.includes(type);
    const count = (a.violationsCount || 0) + (counted ? 1 : 0);
    const exceeded = counted && count >= a.maxViolations;
    const patch = { violationsCount: count, flagged: a.flagged || exceeded };
    // Never accept client answers once the time window is over (late edits).
    if (submitTiming(a, now) === 'on_time') patch.answers = cleanAnswers(a.questions, data?.answers);
    // the log is capped; the counter keeps counting
    if ((a.violations || []).length < MAX_VIOLATION_LOG) {
      patch.violations = FieldValue.arrayUnion({ type, at: now, counted });
    }
    tx.update(ref, patch);
    return { a: { ...a, ...patch }, exceeded, ignored: false };
  });

  let finalized = null;
  if (out.exceeded) {
    // Late attempts are closed as a timeout using the stored answers only.
    const late = submitTiming(out.a, now) === 'late';
    finalized = await finalizeAttempt(db, ref, late ? 'auto_timeout' : 'auto_violations', late ? out.a.answers || {} : data?.answers, now, exam);
  }
  return {
    serverNow: now,
    violationsCount: out.a.violationsCount || 0,
    maxViolations: out.a.maxViolations,
    flagged: out.a.flagged === true,
    finalized: Boolean(finalized),
    result: finalized ? resultView(finalized, exam, now) : null,
  };
}

/** Grading and publishing: the teacher, or an active assistant holding the exams permission. */
async function assertCanManageExams(db, uid, teacherId) {
  if (teacherId !== uid) {
    const snap = await db.collection('staff_access').doc(uid).get();
    const staff = snap.exists ? snap.data() : null;
    if (!(staff?.active === true && staff.teacherId === teacherId && staff.canManageExams === true)) throw new ExamError('permission-denied', 'غير مسموح');
  }
  await PLAN.assertOpen(db, teacherId, (code, message) => new ExamError(code, message));
}

/** Teacher/assistant approves an attempt that had essay questions: adds the manual essay score and publishes the grade. */
async function approveExamAttempt(db, uid, data, now = Date.now()) {
  const id = String(data?.attemptId ?? '');
  if (!/^[A-Za-z0-9_-]{1,260}$/.test(id)) throw new ExamError('invalid-argument', 'محاولة غير صحيحة');
  const ref = db.collection('exam_attempts').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new ExamError('not-found', 'المحاولة غير موجودة');
  const a = snap.data();
  await assertCanManageExams(db, uid, a.teacherId);
  if (a.status !== 'submitted' || !a.pendingManualGrading) throw new ExamError('failed-precondition', 'لا تحتاج هذه المحاولة إلى اعتماد');
  const essay = Number(data?.essayScore);
  if (!Number.isFinite(essay) || essay < 0 || essay > (a.essayMax || 0)) throw new ExamError('invalid-argument', `درجة المقالي بين 0 و ${a.essayMax}`);
  const patch = { score: a.score + essay, pendingManualGrading: false, essayScore: essay, approvedBy: uid, approvedAt: Timestamp.fromMillis(now) };
  const examSnap = await db.collection('generated_exams').doc(String(a.examId)).get();
  const exam = examSnap.exists ? examSnap.data() : null;
  const batch = db.batch();
  batch.update(ref, patch);
  // hidden / after_close exams keep the score off exam_results until the teacher publishes (see publishExamResults)
  const published = resultsVisible(exam, now);
  if (published) batch.set(db.collection('exam_results').doc(`attempt_${id}`), resultDoc({ ...a, ...patch }));
  await batch.commit();
  return { score: patch.score, maxScore: a.maxScore, published };
}

/**
 * Teacher releases the scores of a hidden / after_close exam to exam_results (and so to the portal), for every graded attempt.
 * 'after_close' needs the end time to have passed; 'hidden' is an explicit teacher decision.
 */
async function publishExamResults(db, uid, data, now = Date.now()) {
  const examId = String(data?.examId ?? '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(examId)) throw new ExamError('invalid-argument', 'امتحان غير صحيح');
  const examSnap = await db.collection('generated_exams').doc(examId).get();
  if (!examSnap.exists) throw new ExamError('not-found', 'الامتحان غير موجود');
  const exam = examSnap.data();
  await assertCanManageExams(db, uid, exam.teacherId);
  if (resultsMode(exam) === 'after_close' && !resultsVisible(exam, now)) {
    throw new ExamError('failed-precondition', 'لم ينتهِ وقت الامتحان بعد');
  }
  const attempts = await allDocs(db.collection('exam_attempts').where('teacherId', '==', exam.teacherId).where('examId', '==', examId));
  const todo = attempts.filter((d) => d.data().status === 'submitted' && d.data().pendingManualGrading !== true);
  // two writes per attempt at most, and a batch takes 500
  for (let i = 0; i < todo.length; i += 200) {
    const batch = db.batch();
    for (const d of todo.slice(i, i + 200)) {
      batch.set(db.collection('exam_results').doc(`attempt_${d.id}`), resultDoc(d.data()));
      if (d.data().resultPublished !== true) batch.update(d.ref, { resultPublished: true });
    }
    await batch.commit();
  }
  return { published: todo.length };
}

/** Reopens a student's exam attempt so they may retake it (teacher or canManageExams assistant). */
async function reopenExamAttempt(db, uid, data) {
  const examId = String(data?.examId ?? '');
  const studentId = String(data?.studentId ?? '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(examId) || !/^[A-Za-z0-9_-]{1,128}$/.test(studentId)) {
    throw new ExamError('invalid-argument', 'بيانات المحاولة غير صحيحة');
  }
  const examSnap = await db.collection('generated_exams').doc(examId).get();
  if (!examSnap.exists) throw new ExamError('not-found', 'الامتحان غير موجود');
  await assertCanManageExams(db, uid, examSnap.data().teacherId);
  const id = attemptId(examId, studentId);
  const attRef = db.collection('exam_attempts').doc(id);
  const resRef = db.collection('exam_results').doc(`attempt_${id}`);
  return db.runTransaction(async (tx) => {
    const attSnap = await tx.get(attRef);
    if (!attSnap.exists) return { ok: true, reopened: false };
    tx.delete(attRef);
    tx.delete(resRef);
    return { ok: true, reopened: true };
  });
}

module.exports = {
  ExamError, GRACE_MS, COUNTED, VIOLATION_TYPES, attemptId, seededRandom, shuffled, windowState, computeExpiresAtMs, submitTiming,
  examAvailable, workspaceHasFeature, buildPaper, sanitizeQuestions, gradeAnswers, cleanAnswers,
  normalizeAnswerText, resultView, resultsVisible, resultsMode, autoPublishResult, resultDoc, finalizeAttempt, examQuestionCount,
  verifyStudent, listStudentExams, startExamAttempt, submitExamAttempt, saveExamAnswers, logExamViolation, approveExamAttempt, publishExamResults, reopenExamAttempt,
};
