// Emulator-only backend helpers: seeding through the Admin SDK, and calling the backend exactly as a signed-in browser would.
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8086';
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIREBASE_STORAGE_EMULATOR_HOST = '127.0.0.1:9199';
delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { DATABASE_ID, EMU, PASSWORD, PREFIX, PROJECT_ID, REGION } from './env.mjs';

const app = getApps()[0] ?? initializeApp({ projectId: PROJECT_ID });
export const auth = getAuth(app);
export const db = getFirestore(app, DATABASE_ID);
export { FieldValue, Timestamp };

export const uniq = () => randomBytes(4).toString('hex');
export const phone = () => `010${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
export const code = (p) => `${p}-${randomBytes(6).toString('hex').toUpperCase().slice(0, 8)}`;
export const monthKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
export const dayKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);

/** The same group id the server derives from the teacher and the group name (functions/enrollment.js). */
export const groupId = (teacherId, name) => `g${createHash('sha256').update(`${teacherId}:${name}`).digest('hex').slice(0, 20)}`;
/** Attendance is kept per group and day. `s` is a student from createStudent(). */
export const attendancePath = (s, day = dayKey(), group = s.groupName) => `attendance/${s.id}_${day}_${groupId(s.teacherId, group)}`;

export async function poll(fn, { timeout = 15_000, every = 250, what = 'condition' } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, every));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

export async function createUser(kind, extra = {}) {
  const email = `${PREFIX}${kind}_${uniq()}@nexora.test`;
  const u = await auth.createUser({ email, password: PASSWORD, emailVerified: true, displayName: `${PREFIX}${kind}`, ...extra });
  return { uid: u.uid, email };
}

export async function createOwner() {
  const u = await createUser('owner');
  await db.doc(`platform_owners/${u.uid}`).set({ uid: u.uid, email: u.email });
  await db.doc(`users/${u.uid}`).set({ userId: u.uid, displayName: `${PREFIX}owner`, email: u.email, accountMode: 'PLATFORM_OWNER', webPortalAllowed: true, createdAt: FieldValue.serverTimestamp() });
  return u;
}

/** A complete teacher workspace, as the sign-up flow leaves it. */
export async function createTeacher({ name = `${PREFIX}مدرس ${uniq()}`, published = false } = {}) {
  const u = await createUser('teacher');
  const workspaceCode = code('TCH');
  await db.doc(`users/${u.uid}`).set({
    userId: u.uid, displayName: name, email: u.email, accountMode: 'TEACHER', webPortalAllowed: true, subject: 'فيزياء',
    educationalStage: 'الثانوية', phone: phone(), workspaceCode, welcomeSeenAt: Timestamp.now(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  });
  await db.doc(`teacher_workspaces/${workspaceCode}`).set({
    createdByUid: u.uid, ownerUid: u.uid, teacherName: name, subject: 'فيزياء', educationalStage: 'الثانوية', workspaceCode, status: 'ACTIVE',
    planId: 'free', planName: 'مجاني', planMaxStudents: null, planMaxAssistants: null, planFeatures: {}, subscriptionStatus: 'active',
    studentsCount: 0, assistantsCount: 0, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  });
  await db.doc(`workspace_keys/${u.uid}`).set({ teacherId: u.uid, keyMaterial: randomBytes(32).toString('base64'), createdAt: FieldValue.serverTimestamp() });
  const teacher = { ...u, name, workspaceCode };
  if (published) {
    await db.doc(`public_teachers/${u.uid}`).set({
      teacherId: u.uid, displayName: name, bio: 'e2e', subjects: ['فيزياء'], gradeLevels: ['تالتة ثانوي'], serviceModes: ['OFFLINE'], governorate: 'القاهرة',
      city: '', phone: phone(), verified: true, featured: false, approvalStatus: 'approved', isPubliclyVisible: true, listingStatus: 'PUBLISHED',
      minMonthlyFee: 300, currency: 'EGP', totalActiveOfferings: 1, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
  }
  return teacher;
}

export async function createOffering(teacher, extra = {}) {
  const ref = db.collection('public_offerings').doc();
  await ref.set({
    teacherId: teacher.uid, teacherName: teacher.name, teacherPublished: true, subject: 'فيزياء', gradeLevel: 'تالتة ثانوي', title: `${PREFIX}مجموعة ${uniq()}`,
    description: '', deliveryMode: 'OFFLINE', billingCycle: 'MONTHLY', price: 300, onlinePrice: null, offlinePrice: null, currency: 'EGP', seatsTotal: 10,
    seatsTaken: 0, isOpenForEnrollment: true, scheduleSummary: 'السبت 4م', locationLabel: 'سنتر', linkedGroupName: `${PREFIX}مجموعة`, requiresPaymentProof: false,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...extra,
  });
  return { id: ref.id, ...(await ref.get()).data() };
}

/** A student file plus portal cards (the cards are written by the real Cloud Function trigger). */
export async function createStudent(teacher, { group = `${PREFIX}أ`, paid = null, fee = 300, name = `${PREFIX}طالب ${uniq()}`, studentUid = null } = {}) {
  const ref = db.collection('students').doc();
  const s = {
    teacherId: teacher.uid, teacherName: teacher.name, subject: 'فيزياء', fullName: name, normalizedFullName: name, gradeLevel: 'تالتة ثانوي', groupName: group,
    phone: phone(), guardianPhone: phone(), monthlyFee: fee, currency: 'ج.م', joinCode: code('STU'), guardianCode: code('PAR'), status: 'ACTIVE',
    isDeleted: false, studentUid, guardianUid: null,
  };
  const codeDoc = { studentId: ref.id, teacherId: teacher.uid };
  await db.doc(`student_codes/${s.joinCode}`).set(codeDoc);
  await db.doc(`guardian_codes/${s.guardianCode}`).set(codeDoc);
  await ref.set({ ...s, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  if (paid !== null) await setSubscription({ id: ref.id, ...s }, paid);
  await poll(async () => !(await db.collection('portal_cards').where('studentId', '==', ref.id).limit(1).get()).empty, { timeout: 30_000, what: 'portal card trigger' });
  return { id: ref.id, ...s };
}

/** A month is paid in full or not at all: anything below the fee is an unpaid month. */
export async function setSubscription(student, paid) {
  const mk = monthKey();
  const full = paid >= student.monthlyFee;
  await db.doc(`subscriptions/${student.id}_${mk}`).set({
    teacherId: student.teacherId, studentId: student.id, studentName: student.fullName, groupName: student.groupName, monthKey: mk, amount: student.monthlyFee,
    originalAmount: student.monthlyFee, discount: 0, kind: 'MONTHLY', studentUid: student.studentUid ?? null, paidAmount: full ? student.monthlyFee : 0, currency: 'ج.م', status: full ? 'PAID' : 'UNPAID', paymentMethod: full ? 'CASH' : null, paidDateLabel: full ? dayKey() : null,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  });
}

export async function idToken(email) {
  const r = await fetch(`http://${EMU.auth}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }),
  });
  const j = await r.json();
  if (!j.idToken) throw new Error(`sign-in failed for ${email}: ${JSON.stringify(j.error)}`);
  return j.idToken;
}

/** Calls a Cloud Function the way the web SDK does. Never throws on a refusal: returns { ok, code, message, data, raw }. */
export async function call(name, data, token = null) {
  const r = await fetch(`http://${EMU.functions}/${PROJECT_ID}/${REGION}/${name}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ data }),
  });
  const raw = await r.text();
  let j = {};
  try { j = JSON.parse(raw); } catch { /* non-JSON error page */ }
  return { ok: r.ok && !j.error, status: r.status, code: j.error?.status ?? null, message: j.error?.message ?? '', data: j.result ?? null, raw };
}

const functionsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'functions');
/** Runs a scheduled job of functions/ at a chosen moment: the emulator has no scheduler. No messaging: nothing is sent. */
export function runJob(file, fn, ...args) {
  const script = `const {initializeApp}=require('firebase-admin/app');const {getFirestore}=require('firebase-admin/firestore');
    const db=getFirestore(initializeApp({projectId:'${PROJECT_ID}'}),'${DATABASE_ID}');
    require('./${file}').${fn}(db,{},...${JSON.stringify(args)}).then(r=>{console.log('RESULT'+JSON.stringify(r??null));process.exit(0)},e=>{console.error(e);process.exit(1)})`;
  const r = spawnSync(process.execPath, ['-e', script], { cwd: functionsDir, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error(`${file}.${fn} failed: ${r.stderr}`);
  return JSON.parse(r.stdout.split('RESULT')[1]);
}

const docsUrl = `http://${EMU.firestore}/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents`;
const headers = (token) => ({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) });
const enc = (v) => v === null ? { nullValue: null } : v instanceof Date ? { timestampValue: v.toISOString() } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : typeof v === 'boolean' ? { booleanValue: v } : Number.isInteger(v) ? { integerValue: String(v) } : typeof v === 'number' ? { doubleValue: v } : { stringValue: String(v) };

/** Direct Firestore access under the real security rules (what a tampered client could try). Each returns { status, body }. */
export const rules = {
  async get(path, token) {
    const r = await fetch(`${docsUrl}/${path}`, { headers: headers(token) });
    return { status: r.status, body: await r.text() };
  },
  async patch(path, fields, token) {
    const mask = Object.keys(fields).map((k) => `updateMask.fieldPaths=${k}`).join('&');
    const r = await fetch(`${docsUrl}/${path}?${mask}`, { method: 'PATCH', headers: headers(token), body: JSON.stringify({ fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, enc(v)])) }) });
    return { status: r.status, body: await r.text() };
  },
  async query(collectionId, filters, token) {
    const f = filters.map(([field, value]) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: enc(value) } }));
    const r = await fetch(`${docsUrl}:runQuery`, { method: 'POST', headers: headers(token), body: JSON.stringify({ structuredQuery: { from: [{ collectionId }], where: { compositeFilter: { op: 'AND', filters: f } }, limit: 5 } }) });
    return { status: r.status, body: await r.text() };
  },
};

/** The emails the Auth emulator kept instead of sending, oldest first: { email, requestType, oobCode, oobLink }. */
export async function sentEmails(email) {
  const r = await fetch(`http://${EMU.auth}/emulator/v1/projects/${PROJECT_ID}/oobCodes`);
  return ((await r.json()).oobCodes ?? []).filter((m) => m.email === email);
}
/** Path and query of the link in the last email of this kind, on our own page. */
export async function emailLink(email, type = 'VERIFY_EMAIL') {
  const m = await poll(async () => (await sentEmails(email)).filter((x) => x.requestType === type).at(-1), { timeout: 30_000, what: `${type} email to ${email}` });
  const q = new URL(m.oobLink).searchParams;
  return `/auth/action?${new URLSearchParams({ mode: q.get('mode'), oobCode: q.get('oobCode'), continueUrl: q.get('continueUrl') ?? '', lang: q.get('lang') ?? '' })}`;
}

/** What the portal shows for a code + phone right now (student with STU-, parent with PAR-). */
export const portalCard = async (code, ph) => (await call('lookupStudentPortal', { code, phone: ph })).data;

/** A published question-bank exam: one MCQ and one essay, each carrying unique marker texts that must never reach a student. */
export async function createExam(teacher, { group = null, exam = {} } = {}) {
  const id = uniq();
  const secret = { essay: `SECRET-ESSAY-${id}`, explain: `SECRET-EXPLAIN-${id}` };
  const base = { teacherId: teacher.uid, subject: 'فيزياء', topic: 'e2e', group, difficulty: 'easy', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
  const mcq = db.collection('question_bank').doc();
  await mcq.set({ ...base, type: 'mcq', prompt: `سؤال اختيار ${id}`, options: ['نيوتن', 'جول', 'وات', 'أمبير'], correctAnswer: 'نيوتن', explanation: secret.explain, points: 2 });
  const essay = db.collection('question_bank').doc();
  await essay.set({ ...base, type: 'essay', prompt: `سؤال مقالي ${id}`, options: null, correctAnswer: secret.essay, explanation: secret.explain, points: 3 });
  const ref = db.collection('generated_exams').doc();
  const title = `${PREFIX}امتحان ${id}`;
  await ref.set({ teacherId: teacher.uid, title, subject: 'فيزياء', group, questionIds: [mcq.id, essay.id], totalPoints: 5, durationMinutes: 30, published: true, maxViolations: 3,
    antiCheatEnabled: true, shuffleQuestions: true, shuffleOptions: true, showResultsMode: 'hidden', showCorrectAnswers: false, createdAt: FieldValue.serverTimestamp(), ...exam });
  return { id: ref.id, title, mcq: mcq.id, essay: essay.id, secret };
}

export async function createAssistant(teacher, perms = {}) {
  const u = await createUser('assistant');
  await db.doc(`users/${u.uid}`).set({ userId: u.uid, displayName: `${PREFIX}مساعد`, email: u.email, accountMode: 'ASSISTANT', webPortalAllowed: true, workspaceCode: teacher.workspaceCode, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  await db.doc(`staff_access/${u.uid}`).set({ assistantUid: u.uid, teacherId: teacher.uid, teacherName: teacher.name, assistantName: `${PREFIX}مساعد`, assistantUsername: `${PREFIX}مساعد`, assistantEmail: u.email, active: true,
    canScanQr: false, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false, canManageExams: false, canManageLessons: false, canManageRequests: false, ...perms, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
  return u;
}

/** Waits until every stored portal card of the student matches. Reads the database, because the portal lookup allows 12 calls a minute per code. */
export const cardsReady = (studentId, test, what) => poll(async () => {
  const cards = (await db.collection('portal_cards').where('studentId', '==', studentId).get()).docs;
  return cards.length > 0 && cards.every((d) => test(d.data()));
}, { timeout: 45_000, what });
