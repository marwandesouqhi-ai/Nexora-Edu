'use strict';
/**
 * One attendance entry, monthly charge or grade was written: bring the parent card (portal_cards) and the signed-in
 * dashboard (student_dashboards) in line with it.
 *
 * Triggers can arrive out of order when a teacher changes the same record twice in a row, so the event only says WHICH
 * record changed; what is copied is always the record as it is stored now.
 */
const { FieldValue } = require('firebase-admin/firestore');
const P = require('./portal');
const DASH = require('./dashboards');
const ENR = require('./enrollment');

const KINDS = {
  attendance: { card: (r) => `attendance.${P.attKey(r)}`, cardEntry: P.attEntry, field: 'attendance', entry: DASH.attendanceEntry },
  exam_results: { card: (r, id) => `exams.${id}`, cardEntry: P.examEntry, field: 'exams', entry: DASH.examEntry },
  subscriptions: { card: (r) => `subs.${P.subKey(r)}`, cardEntry: P.subEntry, field: 'charges', entry: DASH.chargeEntry, shown: ENR.countsForStudent },
};
const UID_FIELDS = ['studentUid', 'guardianUid'];

/** Nothing a card or dashboard shows changed, and no account id was put on the record. */
function onlyUidsRemoved(kind, id, before, after) {
  if (!before || !after) return false;
  if (UID_FIELDS.some((f) => after[f] && after[f] !== before[f])) return false;
  const seen = (r) => JSON.stringify([kind.card(r, id), kind.shown ? Boolean(kind.shown(r)) : true, kind.cardEntry(r), kind.entry(r)]);
  return seen(before) === seen(after);
}

/** Account ids on `record` that are no longer linked to the student: a device with an old student list wrote them. */
function staleUids(record, student) {
  const fix = {};
  if (record.studentUid && record.studentUid !== student.studentUid) fix.studentUid = null;
  if (record.guardianUid && !DASH.guardiansOf(student).includes(record.guardianUid)) fix.guardianUid = null;
  return fix;
}

async function followRecord(db, collection, id, before, after) {
  const kind = KINDS[collection];
  const changed = after || before;
  if (!changed || onlyUidsRemoved(kind, id, before, after)) return { skipped: true };

  const ref = db.collection(collection).doc(id);
  const snap = await ref.get();
  const now = snap.exists ? snap.data() : null;
  const shown = now && (!kind.shown || kind.shown(now)) ? now : null;
  const { student } = await P.patchStudentCards(db, changed.studentId, { [kind.card(now || changed, id)]: shown ? kind.cardEntry(shown) : FieldValue.delete() });
  await DASH.patchDashboard(db, changed.studentId, student, kind.field, id, shown && kind.entry(shown));

  const fix = now && student ? staleUids(now, student) : {};
  if (Object.keys(fix).length) await ref.update(fix);
  return { fixed: Object.keys(fix) };
}

module.exports = { followRecord, staleUids };
