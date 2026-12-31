'use strict';
/**
 * The one place that says whether a teacher's workspace may be written (docs/SUBSCRIPTIONS.md, section 4).
 * firestore.rules holds the same rule in isWorkspaceLocked: change both together.
 * Suspended, or out of time (the trial or a paid month): nothing is deleted and everything can still be read, but
 * neither the teacher, the assistants, nor anyone acting for them writes anything new.
 */
const millis = (v) => (v?.toMillis ? v.toMillis() : v instanceof Date ? v.getTime() : null);

/** Why nothing may be written for this workspace, in Arabic; null when it is open. */
function lockReason(ws, now = Date.now()) {
  if (!ws) return null;
  if (ws.status === 'SUSPENDED') return 'حساب المدرس موقوف مؤقتاً';
  const end = millis(ws.planExpiresAt);
  if (end === null || end > now) return null;
  return ['trial', 'starter'].includes(ws.planId) ? 'انتهت الفترة التجريبية لهذا الحساب' : 'مدة الباقة خلصت، وبياناتك محفوظة';
}

/** The workspace the teacher's account points at, as firestore.rules finds it; null when there is none. */
async function workspaceOf(db, teacherId) {
  const code = (await db.collection('users').doc(teacherId).get()).data()?.workspaceCode;
  if (!code) return null;
  const ws = (await db.collection('teacher_workspaces').doc(code).get()).data();
  return ws?.ownerUid === teacherId ? ws : null;
}

const lockFor = async (db, teacherId, now = Date.now()) => lockReason(await workspaceOf(db, teacherId), now);

/** `fail(code, message)` is the calling module's own error, so its wrapper maps it as usual. */
async function assertOpen(db, teacherId, fail) {
  const reason = await lockFor(db, teacherId);
  if (reason) throw fail('failed-precondition', reason);
}

/** True when the plan has a student limit and `count` has reached it. */
const studentsFull = (ws, count) => typeof ws?.planMaxStudents === 'number' && count >= ws.planMaxStudents;
const studentLimitMessage = (max) => `وصلت لـ ${max} طالب، وده حد باقتك`;

/** The free trial alone limits how many groups there are; firestore.rules holds a student to the existing ones. */
const TRIAL_GROUPS = 2;
const groupsFull = (ws, count) => ws?.planId === 'trial' && count >= TRIAL_GROUPS;
const groupLimitMessage = 'وصلت لمجموعتين، وده حد التجربة المجانية';

module.exports = { millis, lockReason, workspaceOf, lockFor, assertOpen, studentsFull, studentLimitMessage, groupsFull, groupLimitMessage };
