'use strict';
/**
 * group_announcements/{id}: a message from the teacher (or an assistant) to one group or to all students.
 * Students and parents see it on their page, and it reaches the devices that allowed notifications even when the
 * site is closed. student_push_tokens/{studentId}_{deviceId} holds those devices: written by the lesson button
 * (lessons.js, no `uid`) and by registerAccountPush below (`uid` + `role`), read here and by the live-lesson alerts.
 */
const E = require('./enrollment');
const { guardiansOf } = require('./dashboards');

const ALL = 'الكل';
const KEEP_DAYS = 30;
const SHOWN = 10;
const MULTICAST_LIMIT = 500;
const DEAD = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

const isActive = (s) => Boolean(s) && s.isDeleted !== true && s.status !== 'INACTIVE';
const namesOf = (s) => [...E.groupsOf(s).map((g) => g.name), ALL];

/** The last messages of one teacher to these groups, newest first. */
async function recentMessages(db, teacherId, names, nowMs = Date.now()) {
  if (!teacherId || !names.length) return [];
  const snap = await db.collection('group_announcements').where('teacherId', '==', teacherId).where('groupName', 'in', names.slice(0, 30)).orderBy('createdAt', 'desc').limit(SHOWN).get();
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .map((m) => ({ id: m.id, title: m.title || '', body: m.body || '', groupName: m.groupName, sender: m.senderName || '', at: m.createdAt?.toMillis?.() || 0 }))
    .filter((m) => m.at >= nowMs - KEEP_DAYS * 86_400_000);
}
const messagesFor = (db, student) => (isActive(student) ? recentMessages(db, student.teacherId, namesOf(student)) : Promise.resolve([]));

/** This browser of a signed-in student or parent gets the messages of every teacher they are linked to. `off` stops it. */
async function registerAccountPush(db, { FieldValue }, uid, data = {}) {
  if (!uid) throw E.fail('unauthenticated', 'سجّل الدخول أولاً');
  const deviceId = String(data.deviceId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  if (deviceId.length < 6) throw E.fail('invalid-argument', 'معرّف الجهاز غير صالح');
  const col = db.collection('student_push_tokens');
  const mine = await col.where('uid', '==', uid).limit(200).get();
  const old = mine.docs.filter((d) => d.data().deviceId === deviceId);
  if (data.off === true) {
    await Promise.all(old.map((d) => d.ref.delete()));
    return { ok: true, records: 0 };
  }
  const token = String(data.token || '').trim();
  if (token.length < 20 || token.length > 4096) throw E.fail('invalid-argument', 'رمز الإشعار غير صالح');
  const dash = db.collection('student_dashboards');
  const [own, children] = await Promise.all([dash.where('studentUid', '==', uid).get(), dash.where('guardianUids', 'array-contains', uid).get()]);
  const docs = new Map();
  const add = (role) => (d) => {
    const s = d.data();
    const groupNames = (s.groups || []).map((g) => g.name);
    docs.set(`${d.id}_${role === 'GUARDIAN' ? 'g_' : ''}${deviceId}`, {
      studentId: d.id, teacherId: s.teacherId, groupName: groupNames[0] || '', groupNames, joinCode: s.studentCode || '', token, uid, role, deviceId, updatedAt: FieldValue.serverTimestamp(),
    });
  };
  own.docs.forEach(add('STUDENT'));
  children.docs.forEach(add('GUARDIAN'));
  // a shared phone: the account that used it before must not keep getting its alerts here
  const others = (await col.where('token', '==', token).limit(50).get()).docs.filter((d) => d.data().uid && d.data().uid !== uid);
  await Promise.all([
    ...[...old, ...others].filter((d) => !docs.has(d.id)).map((d) => d.ref.delete()),
    ...Array.from(docs, ([id, value]) => col.doc(id).set(value)),
  ]);
  return { ok: true, records: docs.size };
}

/** Sends one message to the devices of the group. The student records decide who is in the group now, not the stored token. */
async function notifyGroupMessage(db, { messaging }, id, message) {
  if (!message?.teacherId || !message.title) return { targeted: 0, sent: 0 };
  const snap = await db.collection('student_push_tokens').where('teacherId', '==', message.teacherId).get();
  if (snap.empty) return { targeted: 0, sent: 0 };
  const ids = [...new Set(snap.docs.map((d) => d.data().studentId).filter(Boolean))];
  const students = new Map();
  for (let i = 0; i < ids.length; i += 300) {
    (await db.getAll(...ids.slice(i, i + 300).map((x) => db.collection('students').doc(x)))).forEach((d) => d.exists && students.set(d.id, d.data()));
  }
  const targets = new Map(); // token -> { url, refs }: one alert per device, also for a parent of two children in the group
  for (const d of snap.docs) {
    const t = d.data();
    const s = students.get(t.studentId);
    if (!t.token || !isActive(s) || s.teacherId !== message.teacherId || !namesOf(s).includes(message.groupName)) continue;
    if (t.uid && !(t.role === 'GUARDIAN' ? guardiansOf(s).includes(t.uid) : s.studentUid === t.uid)) continue;
    const seen = targets.get(t.token) ?? { url: '/portal', refs: [] };
    if (t.uid) seen.url = '/account';
    seen.refs.push(d.ref);
    targets.set(t.token, seen);
  }
  let sent = 0;
  const from = String(message.senderName || '').trim();
  const title = `${from ? `${from}: ` : ''}${message.title}`.slice(0, 120);
  const body = String(message.body || '').replace(/\s+/g, ' ').trim().slice(0, 300);
  for (const url of ['/account', '/portal']) {
    const tokens = [...targets].filter(([, t]) => t.url === url).map(([token]) => token);
    for (let i = 0; i < tokens.length; i += MULTICAST_LIMIT) {
      const part = tokens.slice(i, i + MULTICAST_LIMIT);
      // the service worker shows it, also when no page is open; a phone that is off gets it within a day
      const res = await messaging.sendEachForMulticast({ tokens: part, data: { title, body, url, messageId: `group_${id}`, teacherId: message.teacherId }, webpush: { headers: { Urgency: 'high', TTL: '86400' } }, android: { priority: 'high', ttl: 86_400_000 } });
      sent += res.successCount;
      await Promise.all(res.responses.flatMap((r, n) => (!r.success && DEAD.has(r.error?.code) ? targets.get(part[n]).refs.map((ref) => ref.delete()) : [])));
    }
  }
  return { targeted: targets.size, sent };
}

module.exports = { isActive, recentMessages, messagesFor, registerAccountPush, notifyGroupMessage };
