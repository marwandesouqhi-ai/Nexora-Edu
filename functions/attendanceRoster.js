'use strict';
/**
 * The student list for an assistant whose only job is attendance. firestore.rules does not let them read student records
 * (a rule cannot hide single fields), so they get names, groups and card numbers from here: no phones, fees, notes or codes.
 */
const E = require('./enrollment');

const MAX_STUDENTS = 5000;

function slim(id, s) {
  return {
    id,
    teacherId: s.teacherId,
    fullName: s.fullName || '',
    gradeLevel: s.gradeLevel || '',
    groupName: s.groupName || '',
    ...(Array.isArray(s.groupIds) && Array.isArray(s.groupNames) ? { groupIds: s.groupIds, groupNames: s.groupNames } : {}),
    status: s.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    cardId: s.cardId || null,
    cardIds: Array.isArray(s.cardIds) ? s.cardIds : [],
    studentUid: s.studentUid || null,
    guardianUid: s.guardianUid || null,
  };
}

/** `data.card` {cardId, studentUid, studentId}: only the students that card can belong to. Without it: the whole list. */
async function attendanceRoster(db, uid, data = {}) {
  if (!uid) throw E.fail('unauthenticated', 'سجّل الدخول أولاً');
  const staff = (await db.collection('staff_access').doc(uid).get()).data();
  if (!staff || staff.active !== true || staff.canScanQr !== true) throw E.fail('permission-denied', 'ليس لديك صلاحية تسجيل الحضور');
  const students = db.collection('students');
  const mine = students.where('teacherId', '==', staff.teacherId);
  const list = (docs) => docs.filter((d) => d.exists && d.data().teacherId === staff.teacherId && d.data().isDeleted !== true).map((d) => slim(d.id, d.data()));

  const card = data.card;
  if (!card) return { students: list((await mine.orderBy('fullName').limit(MAX_STUDENTS).get()).docs) };
  if (card.studentUid) return { students: list((await mine.where('studentUid', '==', String(card.studentUid)).limit(5).get()).docs) };
  if (card.cardId) {
    const found = list((await mine.where('cardIds', 'array-contains', String(card.cardId)).limit(5).get()).docs);
    if (found.length) return { students: found };
  }
  // an old card whose record has no stored number yet
  if (E.isId(String(card.studentId || ''))) return { students: list([await students.doc(String(card.studentId)).get()]) };
  return { students: [] };
}

module.exports = { attendanceRoster };
