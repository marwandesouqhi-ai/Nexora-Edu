'use strict';
/**
 * Which students were ACTIVE with a teacher in a calendar month (Africa/Cairo). The platform bills on this.
 *
 *   student_activity/{teacherId}_{monthKey}_{studentId}   one per student and month; `reasons` says why it counts
 *   active_counts/{teacherId}_{monthKey}                  the live number shown to the teacher and the admin
 *
 * Written by the server only. A student counts from the first event and stays counted when the teacher deletes or stops
 * them later in the month. The monthly close (billing.js) counts the documents themselves, not the live number.
 */
const { FieldValue } = require('firebase-admin/firestore');
const ENR = require('./enrollment');

const REASONS = ['ATTENDANCE', 'ONLINE_JOIN', 'LESSON_VIEW', 'EXAM', 'PAYMENT', 'LOGIN'];

const activityRef = (db, teacherId, monthKey, studentId) => db.collection('student_activity').doc(`${teacherId}_${monthKey}_${studentId}`);
const countRef = (db, teacherId, monthKey) => db.collection('active_counts').doc(`${teacherId}_${monthKey}`);

/** Events this instance already stored, so a class of 30 does not read the same 30 documents again every day. */
const seen = new Set();
const SEEN_MAX = 20000;
const seenKey = (teacherId, monthKey, studentId, type) => `${teacherId}|${monthKey}|${studentId}|${type}`;

/**
 * Records one event. Repeating it changes nothing. `monthKey` is the month the event belongs to (default: now);
 * an entry for a month that already ended is kept but marked `late`, so back-dating is visible to the admin.
 */
async function record(db, { teacherId, studentId, studentName, type, monthKey, refId }, now = new Date()) {
  if (!REASONS.includes(type) || !ENR.isId(teacherId) || !ENR.isId(studentId)) return false;
  const current = ENR.currentMonthKey(now);
  const month = ENR.isMonthKey(monthKey) && monthKey < current ? monthKey : current;
  const key = seenKey(teacherId, month, studentId, type);
  if (type !== 'PAYMENT' && seen.has(key)) return false; // a payment can be dropped again, so it is always checked
  const ref = activityRef(db, teacherId, month, studentId);
  const late = month < current;
  const added = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists && snap.data().reasons?.[type]) return false;
    const at = FieldValue.serverTimestamp();
    const reason = { [type]: { at, refId: refId || null } };
    if (snap.exists) {
      tx.set(ref, { reasons: reason, lastAt: at }, { merge: true });
    } else {
      tx.create(ref, { teacherId, monthKey: month, studentId, studentName: String(studentName || '').slice(0, 120), reasons: reason, late, firstAt: at, lastAt: at });
      tx.set(
        countRef(db, teacherId, month),
        { teacherId, monthKey: month, [late ? 'lateCount' : 'activeCount']: FieldValue.increment(1), updatedAt: at },
        { merge: true }
      );
    }
    return true;
  });
  if (seen.size >= SEEN_MAX) seen.clear();
  seen.add(key);
  return added;
}

/** For triggers and student calls: a failure here must never fail what the student or teacher was doing. */
async function track(db, event, now) {
  try {
    return await record(db, event, now);
  } catch (e) {
    console.error('activity not recorded', event?.type, e?.code || e?.message);
    return false;
  }
}

/** A rejected payment is not activity. The student stays counted when anything else happened in the month. */
async function dropPayment(db, { teacherId, studentId, refId, monthKey }) {
  const ref = activityRef(db, teacherId, monthKey, studentId);
  return db.runTransaction(async (tx) => {
    const [snap, count] = await ENR.getMany(tx, [ref, countRef(db, teacherId, monthKey)]);
    // a closed month is not rewritten: the teacher can dispute the student on the invoice
    if (count.exists && count.data().final) return false;
    if (!snap.exists || snap.data().reasons?.PAYMENT?.refId !== refId) return false;
    if (Object.keys(snap.data().reasons).length > 1) {
      tx.update(ref, { 'reasons.PAYMENT': FieldValue.delete() });
      return true;
    }
    tx.delete(ref);
    tx.set(countRef(db, teacherId, monthKey), { [snap.data().late ? 'lateCount' : 'activeCount']: FieldValue.increment(-1), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return true;
  });
}

const CAME = new Set(['PRESENT', 'LATE']);
/** Attendance taken in class. What an online lesson writes is recorded where the student opened it. */
async function followAttendance(db, after) {
  if (!after || !CAME.has(after.status) || after.source === 'ONLINE_LESSON') return false;
  return track(db, { teacherId: after.teacherId, studentId: after.studentId, studentName: after.studentName, type: 'ATTENDANCE', monthKey: String(after.dateKey || '').slice(0, 7) });
}

/** A grade was entered or changed. */
async function followExam(db, before, after) {
  if (!after || (before && before.score === after.score)) return false;
  return track(db, { teacherId: after.teacherId, studentId: after.studentId, studentName: after.studentName, type: 'EXAM' });
}

module.exports = { REASONS, activityRef, countRef, record, track, dropPayment, followAttendance, followExam, _seen: seen };
