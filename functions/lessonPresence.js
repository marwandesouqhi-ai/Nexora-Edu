'use strict';
/**
 * Who really attended a live online lesson. Joining alone is "partial"; a student is PRESENT after 70% of the class
 * time with the class page open, or after typing the check code the teacher shows during the class.
 *
 *   lesson_attendance_logs/{lessonId}_{studentId}   join time, minutes, code, result (live and recorded lessons)
 *   lesson_views/{lessonId}_{studentId}             recorded lessons: views and watched minutes
 *   lesson_codes/{lessonId}                         the current 4-digit code; nobody can read it from a browser
 *
 * The open page calls lessonHeartbeat() once a minute with the ticket it got when it joined. The ticket replaces
 * identifying the student again, so a beat costs one read and one write.
 */
const nodeCrypto = require('node:crypto');
const PLAN = require('./plan');
const { FieldValue } = require('firebase-admin/firestore');
const ENR = require('./enrollment');
const ACT = require('./activity');

const { fail } = ENR;
const PRESENT_SHARE = 0.7;
const BEAT_MS = 60_000;
/** One missed beat still counts; a longer silence (page closed, phone locked) does not. */
const MAX_GAP_MS = 2.5 * BEAT_MS;
const CODE_MS = 3 * 60_000;
const MAX_CODE_TRIES = 5;

const hash = (v) => nodeCrypto.createHash('sha256').update(String(v)).digest('hex');
const newTicket = () => {
  const ticket = nodeCrypto.randomBytes(18).toString('base64url');
  return { ticket, ticketHash: hash(ticket) };
};
const logRef = (db, lessonId, studentId) => db.collection('lesson_attendance_logs').doc(`${lessonId}_${studentId}`);
const viewRef = (db, lessonId, studentId) => db.collection('lesson_views').doc(`${lessonId}_${studentId}`);

/** Time to add for a beat at `now` after one at `last`, inside the class window only. */
function creditFor(last, now, startMs, endMs) {
  if (!(now > last) || now - last > MAX_GAP_MS) return 0;
  return Math.max(0, Math.min(now, endMs) - Math.max(last, startMs));
}
const isPresent = (log) => log.codeOk === true || (log.durationMs > 0 && log.presentMs >= PRESENT_SHARE * log.durationMs);
const minutes = (ms) => Math.floor((ms || 0) / 60_000);

/** The attendance entry and the teacher's day sheet, exactly as the lessons page always wrote them. */
function writeAttendance(tx, db, { teacherId, studentId, student, group, lessonId, dateKey, timeLabel, nowMs, status, uid, role }) {
  const at = FieldValue.serverTimestamp();
  tx.set(db.collection('attendance').doc(ENR.attendanceId(studentId, dateKey, group.id)), {
    teacherId,
    studentId,
    studentName: student.fullName || '',
    groupName: group.name,
    groupId: group.id,
    studentUid: student.studentUid || null,
    guardianUid: student.guardianUid || null,
    dateKey,
    status,
    source: 'ONLINE_LESSON',
    lessonId,
    checkInTime: timeLabel,
    recordedBy: role === 'STUDENT' ? 'STUDENT' : 'TEACHER', // required by firestore.rules when the teacher corrects the status later
    createdAt: at,
    updatedAt: at,
  });
  // the teacher's day sheet reads this document, not the per-student one
  tx.set(
    db.collection('attendance_sessions').doc(`${teacherId}_${dateKey}`),
    {
      teacherId,
      dateKey,
      entries: {
        [ENR.sessionKey(studentId, group.id)]: {
          studentId,
          groupId: group.id,
          studentName: student.fullName || '',
          groupName: group.name,
          status,
          checkInMillis: nowMs,
          checkOutMillis: null,
          checkInTime: timeLabel,
          checkOutTime: null,
          recordedViaQr: false,
          recordedByUid: uid || student.studentUid || null,
          recordedByRole: role,
        },
      },
      updatedAt: at,
    },
    { merge: true }
  );
}

const timeLabelOf = (ms) => new Date(ms).toLocaleTimeString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });

/** Applies `patch` to the log and, the first time it makes the student present, takes their attendance. */
async function applyInTx(tx, db, ref, log, patch, nowMs) {
  const next = { ...log, ...patch };
  const becomes = log.presence === 'PARTIAL' && !log.overriddenBy && isPresent(next);
  if (becomes) {
    const dateKey = ENR.cairoDateKey(new Date(log.startMs));
    const group = { id: log.groupKey ?? null, name: log.groupId || '' };
    const attRef = db.collection('attendance').doc(ENR.attendanceId(log.studentId, dateKey, group.id));
    const [att, stu] = await ENR.getMany(tx, [attRef, db.collection('students').doc(log.studentId)]);
    // what the teacher already marked for that day stays as they marked it
    if (!att.exists && stu.exists) {
      const joinedMs = log.joinedAt?.toMillis?.() ?? nowMs;
      writeAttendance(tx, db, { teacherId: log.teacherId, studentId: log.studentId, student: stu.data(), group, lessonId: log.lessonId, dateKey, timeLabel: timeLabelOf(joinedMs), nowMs: joinedMs, status: 'PRESENT', role: 'STUDENT' });
    }
  }
  tx.update(ref, { ...patch, ...(becomes ? { presence: 'PRESENT', presentAt: FieldValue.serverTimestamp() } : {}) });
  return becomes ? 'PRESENT' : log.presence;
}

function readTicket(data) {
  const { lessonId, studentId, ticket } = data || {};
  if (!ENR.isId(lessonId) || !ENR.isId(studentId) || typeof ticket !== 'string' || ticket.length < 16 || ticket.length > 64) throw fail('invalid-argument', 'بيانات الحصة غير مكتملة');
  return { lessonId, studentId, ticketHash: hash(ticket) };
}

async function lessonHeartbeat(db, data, nowMs = Date.now()) {
  const { lessonId, studentId, ticketHash } = readTicket(data);
  const recorded = data.kind === 'RECORDED';
  const ref = recorded ? viewRef(db, lessonId, studentId) : logRef(db, lessonId, studentId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const log = snap.exists ? snap.data() : null;
    if (!log || log.ticketHash !== ticketHash) throw fail('permission-denied', 'ادخل الحصة تاني');
    if (await PLAN.lockFor(db, log.teacherId, nowMs)) throw fail('failed-precondition', 'الحصة مش متاحة دلوقتي. كلّم المدرس');
    if (recorded) {
      const watchedMs = (log.watchedMs || 0) + creditFor(log.lastBeatMs, nowMs, 0, Infinity);
      tx.update(ref, { watchedMs, watchedMinutes: minutes(watchedMs), lastBeatMs: nowMs });
      return { ok: true, minutes: minutes(watchedMs) };
    }
    const endMs = log.startMs + log.durationMs;
    if (nowMs < log.startMs || log.lastBeatMs >= endMs) return { ok: true, minutes: minutes(log.presentMs), presence: log.presence, open: nowMs < endMs }; // outside the class
    const presentMs = log.presentMs + creditFor(log.lastBeatMs, nowMs, log.startMs, endMs);
    const presence = await applyInTx(tx, db, ref, log, { presentMs, minutes: minutes(presentMs), lastBeatMs: nowMs }, nowMs);
    return { ok: true, minutes: minutes(presentMs), presence, open: nowMs < endMs };
  });
}

// ---------- the check code ----------

/** The teacher, or an assistant who manages the online lessons (same people firestore.rules lets edit them). */
async function lessonFor(db, uid, lessonId) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!ENR.isId(lessonId)) throw fail('invalid-argument', 'معرّف الحصة مطلوب');
  const snap = await db.collection('online_lessons').doc(lessonId).get();
  if (!snap.exists) throw fail('not-found', 'الحصة غير موجودة');
  const lesson = snap.data();
  return { lesson, role: await ENR.authorize(db, uid, lesson.teacherId, ENR.managesLessons) };
}

async function generateLessonCode(db, uid, data = {}, nowMs = Date.now()) {
  const lessonId = String(data.lessonId || '');
  const { lesson } = await lessonFor(db, uid, lessonId);
  const startMs = lesson.startsAt?.toMillis?.() ?? null;
  const endMs = startMs === null ? null : startMs + Math.max(5, Number(lesson.durationMinutes || 60)) * 60_000;
  if (lesson.type !== 'LIVE' || startMs === null || nowMs < startMs || nowMs > endMs) throw fail('failed-precondition', 'الكود بيشتغل وقت الحصة المباشرة بس');
  const code = String(nodeCrypto.randomInt(0, 10000)).padStart(4, '0');
  const expiresMs = nowMs + CODE_MS;
  await db.collection('lesson_codes').doc(lessonId).set({ teacherId: lesson.teacherId, code, codeId: nodeCrypto.randomBytes(6).toString('hex'), expiresMs, createdBy: uid, createdAt: FieldValue.serverTimestamp() });
  return { code, expiresMs };
}

async function submitLessonCode(db, data, nowMs = Date.now()) {
  const { lessonId, studentId, ticketHash } = readTicket(data);
  const typed = String(data.code ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).trim();
  if (!/^\d{4}$/.test(typed)) throw fail('invalid-argument', 'الكود 4 أرقام');
  const ref = logRef(db, lessonId, studentId);
  const out = await db.runTransaction(async (tx) => {
    const [snap, codeSnap] = await ENR.getMany(tx, [ref, db.collection('lesson_codes').doc(lessonId)]);
    const log = snap.exists ? snap.data() : null;
    if (!log || log.ticketHash !== ticketHash) throw fail('permission-denied', 'ادخل الحصة الأول');
    if (await PLAN.lockFor(db, log.teacherId, nowMs)) throw fail('failed-precondition', 'الحصة مش متاحة دلوقتي. كلّم المدرس');
    if (log.codeOk) return { presence: log.presence };
    const c = codeSnap.exists ? codeSnap.data() : null;
    if (!c || c.expiresMs < nowMs) throw fail('failed-precondition', 'الكود خلص وقته. اطلب من المدرس كود جديد');
    const tries = log.codeTries?.codeId === c.codeId ? log.codeTries.count : 0;
    if (tries >= MAX_CODE_TRIES) throw fail('resource-exhausted', 'محاولات كتير غلط. استنى الكود الجديد');
    if (c.code !== typed) {
      tx.update(ref, { codeTries: { codeId: c.codeId, count: tries + 1 } });
      return { wrong: true };
    }
    return { presence: await applyInTx(tx, db, ref, log, { codeOk: true, codeAt: FieldValue.serverTimestamp() }, nowMs) };
  });
  if (out.wrong) throw fail('invalid-argument', 'الكود غلط. راجعه وجرّب تاني'); // after the transaction, so the try is counted
  return { ok: true, presence: out.presence };
}

/** The teacher decides for a student who joined. Logged, and later minutes do not change it. */
async function overrideLessonAttendance(db, uid, data = {}, nowMs = Date.now()) {
  const lessonId = String(data.lessonId || '');
  const studentId = String(data.studentId || '');
  if (!ENR.isId(studentId)) throw fail('invalid-argument', 'معرّف الطالب غير صالح');
  const status = String(data.status || '');
  if (!['PRESENT', 'ABSENT'].includes(status)) throw fail('invalid-argument', 'اختر حاضر أو غائب');
  const { lesson, role } = await lessonFor(db, uid, lessonId);
  const ref = logRef(db, lessonId, studentId);
  return db.runTransaction(async (tx) => {
    const [snap, stu] = await ENR.getMany(tx, [ref, db.collection('students').doc(studentId)]);
    if (!snap.exists || snap.data().teacherId !== lesson.teacherId) throw fail('not-found', 'الطالب ما دخلش الحصة دي');
    if (!stu.exists || stu.data().isDeleted === true) throw fail('not-found', 'الطالب غير موجود');
    const log = snap.data();
    const joinedMs = log.joinedAt?.toMillis?.() ?? nowMs;
    writeAttendance(tx, db, {
      teacherId: lesson.teacherId, studentId, student: stu.data(), group: { id: log.groupKey ?? null, name: log.groupId || '' }, lessonId,
      dateKey: ENR.cairoDateKey(new Date(log.startMs ?? joinedMs)), timeLabel: timeLabelOf(joinedMs), nowMs: joinedMs, status, uid, role,
    });
    tx.update(ref, { presence: status, overriddenBy: uid, overriddenByRole: role, overriddenAt: FieldValue.serverTimestamp() });
    ACT.logIn(tx, db, {
      teacherId: lesson.teacherId, type: 'LESSON_ATTENDANCE_SET', studentId, studentName: log.studentName,
      details: `${lesson.title || ''}: من ${log.presence === 'PRESENT' ? 'حاضر' : log.presence === 'ABSENT' ? 'غائب' : 'حضور جزئي'} إلى ${status === 'PRESENT' ? 'حاضر' : 'غائب'}`, actorUid: uid, actorRole: role,
    });
    return { ok: true, presence: status };
  });
}

module.exports = { PRESENT_SHARE, BEAT_MS, MAX_GAP_MS, creditFor, isPresent, minutes, newTicket, logRef, viewRef, writeAttendance, timeLabelOf, lessonHeartbeat, generateLessonCode, submitLessonCode, overrideLessonAttendance };
