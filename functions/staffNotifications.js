'use strict';
/**
 * staff_notifications/{id}: messages the server sends into a teacher's own bell, beside the owner's broadcasts.
 *   audience REVIEWERS: the teacher and the assistants allowed to review payments
 *   audience TEACHER:   the teacher only (invoices)
 * Also sends the same text to their registered devices. No email: the platform sends two kinds only (authEmails.js).
 */
const { Timestamp } = require('firebase-admin/firestore');

const KEEP_MS = 45 * 24 * 3_600_000;

async function reviewersOf(db, teacherId) {
  const snap = await db.collection('staff_access').where('teacherId', '==', teacherId).get();
  return snap.docs.filter((d) => d.data().active === true && d.data().canReviewPayments === true).map((d) => ({ uid: d.id }));
}

async function push(db, messaging, teacherId, uids, { title, body, url }) {
  if (!messaging) return 0;
  const snap = await db.collection('push_tokens').where('ownerUid', '==', teacherId).limit(200).get();
  const tokens = [...new Set(snap.docs.filter((d) => uids.has(d.data().uid)).map((d) => d.data().token).filter(Boolean))];
  if (!tokens.length) return 0;
  const res = await messaging.sendEachForMulticast({ tokens, data: { title, body, url }, webpush: { headers: { Urgency: 'high', TTL: '86400' } }, android: { priority: 'high', ttl: 86_400_000 } });
  return res.successCount;
}

/** Never fails the work it announces. */
async function send(db, { messaging } = {}, teacherId, audience, { title, body, url = '/' }, nowMs = Date.now()) {
  try {
    await db.collection('staff_notifications').add({ teacherId, audience, title, body: String(body).slice(0, 300), url, createdAt: Timestamp.fromMillis(nowMs), expireAt: Timestamp.fromMillis(nowMs + KEEP_MS) });
    const reviewers = audience === 'REVIEWERS' ? await reviewersOf(db, teacherId) : [];
    await push(db, messaging, teacherId, new Set([teacherId, ...reviewers.map((r) => r.uid)]), { title, body, url });
    return true;
  } catch (e) {
    console.error('staff notification failed', e?.code || e?.message);
    return false;
  }
}

const notifyReviewers = (db, deps, teacherId, message, nowMs) => send(db, deps, teacherId, 'REVIEWERS', message, nowMs);
const notifyTeacher = (db, deps, teacherId, message, nowMs) => send(db, deps, teacherId, 'TEACHER', message, nowMs);

module.exports = { reviewersOf, notifyReviewers, notifyTeacher };
