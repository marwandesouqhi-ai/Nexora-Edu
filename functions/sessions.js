'use strict';
/**
 * session_changes/{id}: one class that differs from the weekly timetable.
 *   CANCELLED   {scheduleId}_{dateKey}   the weekly class does not take place on that day
 *   EXTRA       a make-up or additional class on one day
 * The weekly time stays in class_schedules, so changing it moves the coming classes only: past attendance is stored by
 * day and group, and nothing here or there rewrites it. All dates are Cairo dates.
 */
const { FieldValue } = require('firebase-admin/firestore');
const E = require('./enrollment');
const ACT = require('./activity');

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const isDateKey = (v) => typeof v === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`)) && new Date(`${v}T12:00:00Z`).toISOString().slice(0, 10) === v;
const dayOf = (dateKey) => DAYS[new Date(`${dateKey}T12:00:00Z`).getUTCDay()];
const text = (v, max) => String(v ?? '').trim().slice(0, max) || null;
const col = (db) => db.collection('session_changes');

/** The timetable is edited by whoever may edit exams or students, as in firestore.rules. */
async function authorize(db, uid, teacherId) {
  if (!E.isId(teacherId)) throw E.fail('invalid-argument', 'المدرس غير محدد');
  try {
    return await E.authorize(db, uid, teacherId, 'canManageExams');
  } catch (e) {
    if (e.code !== 'permission-denied') throw e;
    return E.authorize(db, uid, teacherId, 'canManageStudents');
  }
}

async function cancelSession(db, uid, data = {}) {
  const teacherId = String(data.teacherId || '');
  const actorRole = await authorize(db, uid, teacherId);
  const scheduleId = String(data.scheduleId || '');
  const { dateKey } = data;
  if (!E.isId(scheduleId) || !isDateKey(dateKey)) throw E.fail('invalid-argument', 'حدد الحصة والتاريخ');
  if (dateKey < E.cairoDateKey()) throw E.fail('failed-precondition', 'الحصة دي عدّت خلاص');
  return db.runTransaction(async (tx) => {
    const ref = col(db).doc(`${scheduleId}_${dateKey}`);
    const [slot, old, sheet] = await E.getMany(tx, [db.collection('class_schedules').doc(scheduleId), ref, db.collection('attendance_sessions').doc(`${teacherId}_${dateKey}`)]);
    if (!slot.exists || slot.data().teacherId !== teacherId) throw E.fail('not-found', 'الموعد غير موجود');
    const s = slot.data();
    if (s.dayOfWeek !== dayOf(dateKey)) throw E.fail('invalid-argument', 'التاريخ ده مش يوم الحصة');
    if (old.exists) return { ok: true, id: ref.id, already: true };
    const marks = Object.values((sheet.exists && sheet.data().entries) || {});
    if (marks.some((m) => m.groupName === s.groupName)) throw E.fail('failed-precondition', 'اتسجل حضور في الحصة دي، فمينفعش تتلغي');
    tx.create(ref, {
      teacherId, kind: 'CANCELLED', scheduleId, dateKey, groupId: E.groupIdFor(teacherId, s.groupName), groupName: s.groupName,
      startTime: s.startTime, endTime: s.endTime ?? null, location: s.location ?? null, note: text(data.note, 200), createdByUid: uid, createdAt: FieldValue.serverTimestamp(),
    });
    ACT.logIn(tx, db, { teacherId, type: 'SESSION_CANCELLED', details: `${s.groupName} - ${dateKey} ${s.startTime}`, actorUid: uid, actorRole });
    return { ok: true, id: ref.id, already: false };
  });
}

async function addExtraSession(db, uid, data = {}) {
  const teacherId = String(data.teacherId || '');
  const actorRole = await authorize(db, uid, teacherId);
  const groupName = E.cleanGroupName(data.groupName);
  const { dateKey } = data;
  const startTime = text(data.startTime, 20);
  if (!groupName || !startTime) throw E.fail('invalid-argument', 'اختار المجموعة ووقت البداية');
  if (!isDateKey(dateKey)) throw E.fail('invalid-argument', 'التاريخ غير صحيح');
  if (dateKey < E.cairoDateKey()) throw E.fail('failed-precondition', 'اختار يوم جاي');
  return db.runTransaction(async (tx) => {
    const sameDay = await tx.get(col(db).where('teacherId', '==', teacherId).where('dateKey', '==', dateKey));
    if (sameDay.docs.some((d) => d.data().kind === 'EXTRA' && d.data().groupName === groupName && d.data().startTime === startTime)) {
      throw E.fail('already-exists', 'الحصة دي مضافة بالفعل');
    }
    const ref = col(db).doc();
    tx.create(ref, {
      teacherId, kind: 'EXTRA', scheduleId: null, dateKey, groupId: E.groupIdFor(teacherId, groupName), groupName,
      startTime, endTime: text(data.endTime, 20), location: text(data.location, 120), note: text(data.note, 200), createdByUid: uid, createdAt: FieldValue.serverTimestamp(),
    });
    ACT.logIn(tx, db, { teacherId, type: 'SESSION_ADDED', details: `${groupName} - ${dateKey} ${startTime}`, actorUid: uid, actorRole });
    return { ok: true, id: ref.id };
  });
}

/** Puts a cancelled class back, or removes an extra one. */
async function undoSessionChange(db, uid, data = {}) {
  const id = String(data.id || '');
  if (!E.isId(id)) throw E.fail('invalid-argument', 'الحصة غير محددة');
  const ref = col(db).doc(id);
  const snap = await ref.get();
  if (!uid) throw E.fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!snap.exists) return { ok: true, already: true };
  const c = snap.data();
  const actorRole = await authorize(db, uid, c.teacherId);
  if (c.dateKey < E.cairoDateKey()) throw E.fail('failed-precondition', 'الحصة دي عدّت خلاص');
  await db.runTransaction(async (tx) => {
    if (!(await tx.get(ref)).exists) return;
    tx.delete(ref);
    ACT.logIn(tx, db, { teacherId: c.teacherId, type: c.kind === 'EXTRA' ? 'SESSION_REMOVED' : 'SESSION_RESTORED', details: `${c.groupName} - ${c.dateKey} ${c.startTime}`, actorUid: uid, actorRole });
  });
  return { ok: true, already: false };
}

module.exports = { isDateKey, dayOf, cancelSession, addExtraSession, undoSessionChange };
