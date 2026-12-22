#!/usr/bin/env node
/**
 * Idempotent seed for the LOCAL Firebase emulators only.
 *
 *   $env:FIRESTORE_EMULATOR_HOST='127.0.0.1:8086'; $env:FIREBASE_AUTH_EMULATOR_HOST='127.0.0.1:9099'
 *   node scripts/seed-emulator.mjs
 *
 * Aborts immediately when the emulator env vars are missing, so it can never write to production.
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fromFunctions = (id) => require(require.resolve(id, { paths: [path.join(root, 'functions')] }));

// ---- hard safety gate ------------------------------------------------------------------------
const fsHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const isLocal = (h) => /^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(h || '');
if (!isLocal(fsHost) || !isLocal(authHost)) {
  console.error(
    'ABORT: FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST must both point at a local emulator ' +
      '(e.g. 127.0.0.1:8086 / 127.0.0.1:9099). Refusing to run so production is never touched.'
  );
  process.exit(1);
}

const { initializeApp } = fromFunctions('firebase-admin/app');
const { getAuth } = fromFunctions('firebase-admin/auth');
const { getFirestore, FieldValue } = fromFunctions('firebase-admin/firestore');
const portal = require(path.join(root, 'functions', 'portal.js'));

const PROJECT_ID = 'gen-lang-client-0125290990';
const DATABASE_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const PASSWORD = 'Test@123456';
const WORKSPACE_CODE = 'TCH-LOCALTEST1';

const app = initializeApp({ projectId: PROJECT_ID });
const auth = getAuth(app);
const db = getFirestore(app, DATABASE_ID);

async function ensureUser(uid, email, displayName) {
  try {
    await auth.getUser(uid);
    await auth.updateUser(uid, { email, password: PASSWORD, displayName, emailVerified: true });
  } catch (e) {
    if (e.code !== 'auth/user-not-found') throw e;
    await auth.createUser({ uid, email, password: PASSWORD, displayName, emailVerified: true });
  }
}

const OWNER_UID = 'local-owner-uid';
const TEACHER_UID = 'local-teacher-uid';

// ---- accounts --------------------------------------------------------------------------------
await ensureUser(OWNER_UID, 'owner@local.test', 'مالك المنصة (تجريبي)');
await ensureUser(TEACHER_UID, 'teacher@local.test', 'أ. محمد (تجريبي)');

await db.collection('users').doc(OWNER_UID).set(
  {
    userId: OWNER_UID,
    displayName: 'مالك المنصة (تجريبي)',
    email: 'owner@local.test',
    accountMode: 'PLATFORM_OWNER',
    webPortalAllowed: true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  },
  { merge: true }
);
await db.collection('platform_owners').doc(OWNER_UID).set({ uid: OWNER_UID, email: 'owner@local.test', createdAt: FieldValue.serverTimestamp() }, { merge: true });

await db.collection('users').doc(TEACHER_UID).set(
  {
    userId: TEACHER_UID,
    displayName: 'أ. محمد (تجريبي)',
    email: 'teacher@local.test',
    accountMode: 'TEACHER',
    webPortalAllowed: true,
    subject: 'رياضيات',
    educationalStage: 'الثانوية',
    phone: '01000000000',
    workspaceCode: WORKSPACE_CODE,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  },
  { merge: true }
);

await db.collection('teacher_workspaces').doc(WORKSPACE_CODE).set(
  {
    createdByUid: TEACHER_UID,
    ownerUid: TEACHER_UID,
    teacherName: 'أ. محمد (تجريبي)',
    subject: 'رياضيات',
    educationalStage: 'الثانوية',
    teacherPhone: '01000000000',
    workspaceCode: WORKSPACE_CODE,
    status: 'ACTIVE',
    planId: 'pro',
    planName: 'Pro (تجريبية)',
    planMaxStudents: null,
    planMaxAssistants: null,
    planExpiresAt: new Date(Date.now() + 365 * 86_400_000),
    planFeatures: {
      whatsappAlerts: true,
      qrAttendance: true,
      nfcAttendance: true,
      examsModule: true,
      financialReports: true,
      multiTeacher: true,
    },
    customFeatureOverrides: { customBranding: true, parentDailyDigest: true, aiQuestionBank: true },
    subscriptionStatus: 'active',
    studentsCount: 3,
    assistantsCount: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  },
  { merge: true }
);

// ---- students + portal cards -----------------------------------------------------------------
const STUDENTS = [
  { n: 1, name: 'أحمد علي', phone: '01000000001' },
  { n: 2, name: 'سارة محمود', phone: '01000000002' },
  { n: 3, name: 'يوسف حسن', phone: '01000000003' },
];
const cards = [];
for (const s of STUDENTS) {
  const id = `seed-stu-${1000 + s.n}`;
  const joinCode = `STU-${1000 + s.n}`;
  const guardianCode = `PAR-${1000 + s.n}`;
  const student = {
    teacherId: TEACHER_UID,
    teacherName: 'أ. محمد (تجريبي)',
    subject: 'رياضيات',
    fullName: s.name,
    normalizedFullName: s.name,
    gradeLevel: 'الصف الثالث الثانوي',
    groupName: 'مجموعة السبت',
    phone: s.phone,
    guardianPhone: null,
    monthlyFee: 300,
    currency: 'ج.م',
    joinCode,
    guardianCode,
    status: 'ACTIVE',
    isDeleted: false,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  await db.collection('students').doc(id).set(student, { merge: true });
  // exact same sync the Cloud Function runs (functions/portal.js)
  await portal.syncStudent(db, id, null, student);
  cards.push({ joinCode, guardianCode, phone: s.phone, proofId: portal.proofId(joinCode, s.phone) });
}

// ---- question bank ---------------------------------------------------------------------------
const QUESTIONS = [
  {
    id: 'seed-q-1',
    type: 'mcq',
    difficulty: 'easy',
    topic: 'الجبر',
    prompt: 'ما ناتج 7 × 8؟',
    options: ['54', '56', '58', '64'],
    correctAnswer: '56',
    explanation: '7 × 8 = 56',
    points: 1,
  },
  {
    id: 'seed-q-2',
    type: 'short_answer',
    difficulty: 'medium',
    topic: 'الهندسة',
    prompt: 'اكتب اسم المضلع الذي له ثلاثة أضلاع.',
    options: null,
    correctAnswer: 'مثلث',
    acceptedAnswers: ['المثلث'],
    explanation: null,
    points: 2,
  },
];
for (const { id, ...q } of QUESTIONS) {
  await db.collection('question_bank').doc(id).set(
    {
      teacherId: TEACHER_UID,
      subject: 'رياضيات',
      group: null,
      imageUrl: null,
      imagePath: null,
      acceptedAnswers: null,
      ...q,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

// ---- summary ---------------------------------------------------------------------------------
console.log('\nSeed OK (emulator only: Firestore ' + fsHost + ', Auth ' + authHost + ')\n');
console.log('Owner   : owner@local.test   / ' + PASSWORD + '  (web-admin  http://localhost:5174)');
console.log('Teacher : teacher@local.test / ' + PASSWORD + '  (web-teacher http://localhost:5173, students: web-student http://localhost:5175)  workspace ' + WORKSPACE_CODE);
console.log('\nStudents (http://localhost:5173/portal -> code + phone):');
for (const c of cards) console.log(`  ${c.joinCode}  phone ${c.phone}  (guardian code ${c.guardianCode})  card ${c.proofId.slice(0, 12)}...`);
console.log('\nQuestions: ' + QUESTIONS.length + ' in question_bank');
process.exit(0);
