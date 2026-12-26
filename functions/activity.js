'use strict';
/**
 * activity_log/{id}: what happened in a teacher's workspace, written by the server only, never edited or deleted.
 *   { teacherId, type, studentId, studentName, details, actorUid, actorRole, createdAt }
 * One entry per action. A whole attendance sheet or exam is one entry (fixed id), not one per student.
 */
const { FieldValue } = require('firebase-admin/firestore');

const col = (db) => db.collection('activity_log');
const entry = ({ teacherId, type, studentId, studentName, details, actorUid, actorRole }) => ({
  teacherId,
  type,
  studentId: studentId || null,
  studentName: studentName || null,
  details: String(details || '').slice(0, 300),
  actorUid: actorUid || null,
  actorRole: actorRole || null,
  createdAt: FieldValue.serverTimestamp(),
});

/** In the same transaction as the change, so there is never one without the other. */
const logIn = (tx, db, e) => tx.create(col(db).doc(), entry(e));

/** From a trigger. With an `id` the entry is written once however many documents belong to it. */
async function log(db, e, id) {
  try {
    await (id ? col(db).doc(id) : col(db).doc()).create(entry(e));
    return true;
  } catch (err) {
    if (err?.code === 6) return false;
    console.error('activity_log', err?.message);
    return false;
  }
}

const STATUS = { PRESENT: 'حاضر', LATE: 'متأخر', ABSENT: 'غائب', EXCUSED: 'بعذر' };

/** The first mark of a class opens one entry for its sheet; changing a mark later is its own entry with old and new. */
async function followAttendance(db, before, after) {
  if (!after) return;
  if (!before) {
    await log(db, { teacherId: after.teacherId, type: 'ATTENDANCE', details: `${after.groupName} - ${after.dateKey}` }, `att_${after.teacherId}_${after.dateKey}_${after.groupId || 'all'}`);
    return;
  }
  if (before.status === after.status) return;
  const sheet = await db.collection('attendance_sessions').doc(`${after.teacherId}_${after.dateKey}`).get();
  const entries = (sheet.exists && sheet.data().entries) || {};
  const mark = entries[after.groupId ? `${after.studentId}_${after.groupId}` : after.studentId];
  await log(db, {
    teacherId: after.teacherId,
    type: 'ATTENDANCE_CORRECTED',
    studentId: after.studentId,
    studentName: after.studentName,
    details: `${after.groupName} - ${after.dateKey}: من ${STATUS[before.status] || before.status} إلى ${STATUS[after.status] || after.status}`,
    actorUid: mark?.recordedByUid,
    actorRole: mark?.recordedByRole,
  });
}

async function followStudent(db, studentId, before, after) {
  const was = Boolean(before && before.isDeleted !== true);
  const live = Boolean(after && after.isDeleted !== true);
  if (was && live) {
    // stopped by an older client straight in the database: setStudentStatus() writes statusChangedAt and its own entry
    const direct = !((after.statusChangedAt?.toMillis?.() ?? 0) > (before.statusChangedAt?.toMillis?.() ?? 0));
    if (after.status === 'INACTIVE' && before.status !== 'INACTIVE' && direct) {
      await log(db, { teacherId: after.teacherId, type: 'STUDENT_STOPPED', studentId, studentName: after.fullName, details: 'من تطبيق قديم' });
    }
    return;
  }
  if (was === live) return;
  if (!live && after?.deletedByUid) return; // removeStudent() logged it with its actor
  const s = after || before;
  await log(db, {
    teacherId: s.teacherId,
    type: live ? 'STUDENT_ADDED' : 'STUDENT_REMOVED',
    studentId,
    studentName: s.fullName,
    details: live ? `المجموعة: ${s.groupName || ''}` : 'السجل القديم محفوظ',
  });
}

async function followExam(db, before, after) {
  if (before || !after) return;
  const key = require('node:crypto').createHash('sha256').update([after.examTitle, after.groupName, after.examDateLabel].join('|')).digest('hex').slice(0, 16);
  await log(db, { teacherId: after.teacherId, type: 'RESULT_PUBLISHED', details: `${after.examTitle} - ${after.groupName || ''}` }, `exam_${after.teacherId}_${key}`);
}

module.exports = { logIn, log, followAttendance, followStudent, followExam };
