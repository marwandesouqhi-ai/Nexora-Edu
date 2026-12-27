'use strict';
/**
 * student_dashboards/{studentId}: what the signed-in student and the linked parents see of ONE teacher's record.
 * One document per teacher record, so opening the portal costs one read per teacher instead of one per grade, payment
 * and attendance entry. Only records with a linked account have one. Written by the server only.
 */
const { FieldValue } = require('firebase-admin/firestore');
const E = require('./enrollment');

const guardiansOf = (s) => Array.from(new Set([...(Array.isArray(s?.guardianUids) ? s.guardianUids : []), s?.guardianUid].filter(Boolean)));
const P = () => require('./portal'); // loaded late: portal.js and this file are used by the same modules
const isLinked = (s) => Boolean(s && (s.studentUid || guardiansOf(s).length));
const ref = (db, studentId) => db.collection('student_dashboards').doc(studentId);

const chargeEntry = (stored) => {
  const c = E.settlePartPaid(stored);
  return {
  monthKey: c.monthKey,
  monthLabel: c.monthLabel || E.arabicMonthLabel(c.monthKey),
  groupName: c.groupName || '',
  extraGroup: c.kind === 'EXTRA_GROUP', // a paid group charge of the earlier design, kept for its receipt
  originalAmount: Number(c.originalAmount ?? c.amount) || 0,
  discount: Number(c.discount) || 0,
  amount: Number(c.amount) || 0,
  status: c.status === 'PAID' ? 'PAID' : 'UNPAID',
  method: c.status === 'PAID' ? c.paymentMethod ?? null : null,
  paidDate: c.status === 'PAID' ? c.paidDateLabel ?? null : null,
  receiptNumber: c.status === 'PAID' ? c.receiptNumber ?? null : null,
  // a receipt the student sent: { id, status, reason }. See manualPayments.js.
  ...(c.manualPayment ? { review: { id: c.manualPayment.id, status: c.manualPayment.status, reason: c.manualPayment.reason ?? null } } : {}),
  };
};
const attendanceEntry = (a) => ({ dateKey: a.dateKey, groupName: a.groupName || '', status: a.status, checkIn: a.checkInTime ?? null, checkOut: a.checkOutTime ?? null });
const examEntry = (e) => ({ title: e.examTitle, score: Number(e.score) || 0, max: Number(e.maxScore) || 100, date: e.examDateLabel ?? '', groupName: e.groupName || '', notes: e.notes ?? null });

/** Key of a record inside a map field: its id without the student part. */
const keyOf = (id, studentId) => (id.startsWith(`${studentId}_`) ? id.slice(studentId.length + 1) : id);

function header(studentId, s) {
  return {
    studentId,
    teacherId: s.teacherId,
    studentUid: s.studentUid || null,
    guardianUids: guardiansOf(s),
    studentName: s.fullName || '',
    // the parents read this document too, and the code is the student's own login: with a linked parent it is left out
    studentCode: guardiansOf(s).length ? '' : s.joinCode || '',
    cardId: s.cardId || null,
    active: s.status !== 'INACTIVE',
    teacherName: s.teacherName || '',
    subject: s.subject || '',
    gradeLevel: s.gradeLevel || '',
    groups: E.groupsOf(s),
    monthlyFee: Number(s.monthlyFee) || 0,
    currency: s.currency || 'ج.م',
    updatedAt: FieldValue.serverTimestamp(),
  };
}

async function build(db, studentId, student) {
  const mine = (col) => db.collection(col).where('teacherId', '==', student.teacherId).where('studentId', '==', studentId);
  const [charges, attendance, exams, submitted] = await Promise.all([
    mine('subscriptions').orderBy('monthKey', 'desc').limit(36).get(),
    mine('attendance').orderBy('dateKey', 'desc').limit(200).get(),
    mine('exam_results').orderBy('createdAt', 'desc').limit(100).get(),
    P().submittedExams(db, student.teacherId, studentId),
  ]);
  const map = (snap, entry, keep = () => true) => Object.fromEntries(snap.docs.filter((d) => keep(d.data())).map((d) => [keyOf(d.id, studentId), entry(d.data())]));
  await ref(db, studentId).set({
    ...header(studentId, student),
    charges: map(charges, chargeEntry, E.countsForStudent),
    attendance: map(attendance, attendanceEntry),
    exams: map(exams, examEntry),
    submitted: P().withoutKeys(submitted, Object.fromEntries(exams.docs.map((d) => [d.id, 1]))),
  });
}

const HEADER_KEYS = ['teacherId', 'studentUid', 'fullName', 'joinCode', 'teacherName', 'subject', 'gradeLevel', 'groupName', 'monthlyFee', 'currency', 'cardId', 'status'];
const sameHeader = (a, b) =>
  HEADER_KEYS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null)) &&
  JSON.stringify([guardiansOf(a), a?.groupNames || []]) === JSON.stringify([guardiansOf(b), b?.groupNames || []]);

/** Student record written: build on the first link, refresh the header on edits, remove when nobody is linked. */
async function syncDashboard(db, studentId, before, after) {
  const was = before && before.isDeleted !== true && isLinked(before);
  const now = after && after.isDeleted !== true && isLinked(after);
  if (!now) {
    if (was) await ref(db, studentId).delete();
    return;
  }
  if (!was) return build(db, studentId, after);
  if (sameHeader(before, after)) return;
  await ref(db, studentId).update(header(studentId, after)).catch((e) => {
    if (e?.code !== 5) throw e;
    return build(db, studentId, after);
  });
}

/** One charge, grade or attendance entry changed. `student` was already read by the caller. */
async function patchDashboard(db, studentId, student, field, id, value) {
  if (!student || student.isDeleted === true || !isLinked(student)) return;
  await ref(db, studentId)
    .update({ [`${field}.${keyOf(id, studentId)}`]: value ?? FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() })
    .catch((e) => {
      if (e?.code !== 5) throw e;
      return build(db, studentId, student);
    });
}

/** Weekly schedule, homework and group messages of one record, read only when the page asks for them. */
async function getStudentAgenda(db, uid, data = {}) {
  if (!uid) throw E.fail('unauthenticated', 'سجّل الدخول أولاً');
  const studentId = String(data.studentId || '');
  if (!E.isId(studentId)) throw E.fail('invalid-argument', 'معرّف الطالب غير صالح');
  const snap = await ref(db, studentId).get();
  const d = snap.exists ? snap.data() : null;
  if (!d || !(d.studentUid === uid || d.guardianUids.includes(uid))) throw E.fail('permission-denied', 'هذا الملف غير مربوط بحسابك');
  const names = [...d.groups.map((g) => g.name), 'الكل'];
  const forGroups = (col, max) => db.collection(col).where('teacherId', '==', d.teacherId).where('groupName', 'in', names).limit(max).get();
  // the signed-in portal asks for this when it opens: the student is using it
  if (d.studentUid === uid && d.active !== false) await require('./activeStudents').track(db, { teacherId: d.teacherId, studentId, studentName: d.studentName, type: 'LOGIN' });
  const studentCode = d.studentUid !== uid ? '' : d.studentCode || (await db.collection('students').doc(studentId).get()).data()?.joinCode || '';
  if (d.active === false) return { studentCode, schedule: [], materials: [], changes: [], messages: [] };
  const [schedules, materials, changes, messages] = await Promise.all([
    forGroups('class_schedules', 60),
    // the newest first: a teacher can have more than are shown
    db.collection('study_materials').where('teacherId', '==', d.teacherId).where('groupName', 'in', names.slice(0, 30)).orderBy('createdAt', 'desc').limit(60).get(),
    db.collection('session_changes').where('teacherId', '==', d.teacherId).where('dateKey', '>=', E.cairoDateKey()).orderBy('dateKey').limit(60).get(),
    require('./groupMessages').recentMessages(db, d.teacherId, names),
  ]);
  return {
    studentCode,
    messages,
    changes: changes.docs
      .map((x) => ({ id: x.id, ...x.data() }))
      .filter((c) => names.includes(c.groupName))
      .map((c) => ({ id: c.id, kind: c.kind, scheduleId: c.scheduleId ?? null, dateKey: c.dateKey, groupName: c.groupName, startTime: c.startTime, endTime: c.endTime ?? null, location: c.location ?? null, note: c.note ?? null })),
    schedule: schedules.docs.map((x) => {
      const s = x.data();
      return { id: x.id, groupName: s.groupName, dayOfWeek: s.dayOfWeek, startTime: s.startTime, endTime: s.endTime ?? null, location: s.location ?? null, notes: s.notes ?? null };
    }),
    materials: materials.docs
      .map((x) => ({ id: x.id, ...x.data() }))
      .map((m) => ({ id: m.id, groupName: m.groupName, type: m.materialType, title: m.title, description: m.description ?? null, url: m.resourceUrl ?? null, dueDate: m.dueDateLabel ?? null })),
  };
}

module.exports = { guardiansOf, isLinked, chargeEntry, attendanceEntry, examEntry, build, syncDashboard, patchDashboard, getStudentAgenda };
