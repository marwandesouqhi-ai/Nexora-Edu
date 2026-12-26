'use strict';
/**
 * Which devices are signed in, and what happened at the door (sign-in, sign-out, codes sent, refused passwords).
 *
 *   device_sessions/{uid}_{deviceId}  one signed-in browser. The browser says hello when it opens, then at most once an hour.
 *   login_events/{id}                 the log. Never changed after it is written.
 *
 * The address, the country and the browser come from the request itself, not from what the page says. Only the time zone,
 * the touch screen flag and the device id come from the page. The country is looked up in a file on this server, so no
 * address is sent to another company. Both collections are personal data: a TTL policy on `expireAt` removes them.
 *
 * Firebase cannot stop a single browser from the server. Ending one session tells that browser to sign out (it listens to its
 * own document), and the same sign-in cannot start again. Ending ALL the sessions of an account also cancels its refresh
 * tokens, which holds even if somebody changed the page: use it for a stolen account.
 */
const { createHash } = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');
const { inboxActor } = require('./inbox');
const { clientIp } = require('./rateLimit');

const DAY = 86_400_000;
const KEEP_EVENTS_MS = 90 * DAY;
const KEEP_SESSIONS_MS = 90 * DAY;
/** An ended session is kept longer, so its old sign-in stays refused. */
const KEEP_ENDED_MS = 400 * DAY;
/** The first hello of someone who signed in long ago (before this log existed) is not a new sign-in. */
const FRESH_LOGIN_MS = 3_600_000;
const PORTALS = ['student', 'teacher', 'admin'];

const fail = (code, message) => Object.assign(new Error(message), { code });

function parseAgent(ua = '', touch = false) {
  const has = (re) => re.test(ua);
  const ipad = has(/iPad/) || (has(/Macintosh/) && touch);
  const platform = ipad ? 'iPadOS' : has(/iPhone|iPod/) ? 'iOS' : has(/Android/) ? 'Android' : has(/Windows/) ? 'Windows' : has(/CrOS/) ? 'ChromeOS' : has(/Macintosh|Mac OS X/) ? 'macOS' : has(/Linux/) ? 'Linux' : 'غير معروف';
  const device = ipad || (platform === 'Android' && !has(/Mobile/)) ? 'Tablet' : ['iOS', 'Android'].includes(platform) ? 'Mobile' : platform === 'غير معروف' ? 'غير معروف' : 'Desktop';
  const browser = has(/FBAN|FBAV|Instagram|WhatsApp/) ? 'داخل تطبيق' : has(/Edg|EdgiOS|EdgA/) ? 'Edge' : has(/OPR|Opera|OPT\//) ? 'Opera' : has(/SamsungBrowser/) ? 'Samsung' : has(/Firefox|FxiOS/) ? 'Firefox' : has(/Chrome|CriOS/) ? 'Chrome' : has(/Safari/) ? 'Safari' : 'غير معروف';
  return { platform, device, browser };
}

let countries;
/** Two letters, or null for a private address or an unknown one. */
function countryOf(ip) {
  try {
    if (!countries) {
      const { Reader } = require('mmdb-lib');
      countries = new Reader(require('node:fs').readFileSync(require.resolve('@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb')));
    }
    return countries.get(String(ip).replace(/^::ffff:/, ''))?.country_code || null;
  } catch {
    return null;
  }
}

/** Where a request came from. `hint` is what the page says about itself. */
function originOf(rawRequest, hint = {}) {
  const ip = clientIp(rawRequest).replace(/^::ffff:/, '');
  const timezone = /^[A-Za-z0-9_+\-/]{1,60}$/.test(String(hint?.timezone || '')) ? hint.timezone : null;
  return { ip, country: countryOf(ip), timezone, ...parseAgent(String(rawRequest?.headers?.['user-agent'] || '').slice(0, 400), hint?.touch === true) };
}

const eventDoc = (type, who, origin, now) => ({
  type,
  uid: who.uid || null,
  name: who.name || null,
  email: who.email || null,
  role: who.role || null,
  portal: PORTALS.includes(who.portal) ? who.portal : null,
  ...(who.actorUid ? { actorUid: who.actorUid, actorName: who.actorName || null } : {}),
  ...origin,
  at: Timestamp.fromMillis(now),
  expireAt: Timestamp.fromMillis(now + KEEP_EVENTS_MS),
});
/** The log must never break the thing it describes. */
async function logEvent(db, type, who, origin, now = Date.now()) {
  await db.collection('login_events').add(eventDoc(type, who, origin, now)).catch((e) => console.error('login event failed:', e?.message || 'unknown'));
}

/** Entry with a student or parent code: there is no account, so it is only a line in the log, once a day for each device. */
const seenToday = new Set();
async function logCodeEntry(db, card, code, origin, now = Date.now()) {
  const parent = String(code).startsWith('PAR-');
  const day = new Date(now).toISOString().slice(0, 10);
  const mark = createHash('sha256').update(`${origin.ip}|${origin.platform}|${origin.browser}`).digest('hex').slice(0, 16);
  const id = `code_${card.studentId}_${parent ? 'P' : 'S'}_${day}_${mark}`;
  if (seenToday.has(id)) return;
  if (seenToday.size > 5000) seenToday.clear();
  seenToday.add(id);
  const who = { name: String(card.studentName || card.fullName || '').slice(0, 80), role: parent ? 'PARENT_CODE' : 'STUDENT_CODE', portal: 'student' };
  await db.collection('login_events').doc(id).create(eventDoc('CODE_LOGIN', who, origin, now)).catch((e) => {
    if (e?.code !== 6) console.error('login event failed:', e?.message || 'unknown');
  });
}

async function whoIs(db, uid, token, portal) {
  const [owner, team, user] = await db.getAll(...['platform_owners', 'admin_team', 'users'].map((c) => db.collection(c).doc(uid)));
  const u = user.data() || {};
  const role = owner.exists || u.accountMode === 'PLATFORM_OWNER' ? 'OWNER' : team.exists ? 'ADMIN' : u.accountMode === 'TEACHER' ? 'TEACHER' : u.accountMode === 'ASSISTANT' ? 'ASSISTANT' : 'STUDENT';
  return { uid, role, portal, name: String(team.data()?.displayName || u.displayName || token.name || '').slice(0, 80) || null, email: String(token.email || '').toLowerCase().slice(0, 120) || null };
}

const sessionRef = (db, id) => db.collection('device_sessions').doc(id);

/** The browser's hello. Returns { ended: true } when this sign-in was stopped and the page must sign out. */
async function trackSession(db, auth, data = {}, rawRequest, now = Date.now()) {
  const uid = auth?.uid;
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const deviceId = String(data.deviceId || '');
  if (!/^[a-f0-9]{24}$/.test(deviceId)) throw fail('invalid-argument', 'معرّف الجهاز غير صالح');
  const portal = PORTALS.includes(data.portal) ? data.portal : 'student';
  const authMs = Number(auth.token?.auth_time) * 1000 || now;
  const ref = sessionRef(db, `${uid}_${deviceId}`);
  const origin = originOf(rawRequest, data);
  const snap = await ref.get();
  const old = snap.exists ? snap.data() : null;
  const sameLogin = old && old.authMs === authMs;
  if (sameLogin && old.endedAt) return { ended: true };
  if (data.leaving === true) {
    if (!sameLogin) return { ok: true };
    const batch = db.batch();
    batch.update(ref, endFields('SELF', now));
    batch.create(db.collection('login_events').doc(), eventDoc('LOGOUT', { ...old, uid }, origin, now));
    await batch.commit();
    return { ok: true };
  }
  if (sameLogin) {
    await ref.update({ ...origin, lastAt: Timestamp.fromMillis(now), expireAt: Timestamp.fromMillis(now + KEEP_SESSIONS_MS) });
    return { ok: true };
  }
  // a new device id does not bring back a sign-in that was stopped
  const stopped = await db.collection('device_sessions').where('uid', '==', uid).where('authMs', '==', authMs).limit(5).get();
  if (stopped.docs.some((d) => d.data().endedBy === 'ADMIN')) return { ended: true };
  const who = await whoIs(db, uid, auth.token || {}, portal);
  const batch = db.batch();
  batch.set(ref, {
    ...who, ...origin, authMs,
    active: true,
    firstAt: Timestamp.fromMillis(Math.min(authMs, now)),
    lastAt: Timestamp.fromMillis(now),
    endedAt: null, endedBy: null, endedByUid: null,
    expireAt: Timestamp.fromMillis(now + KEEP_SESSIONS_MS),
  });
  if (now - authMs < FRESH_LOGIN_MS) batch.create(db.collection('login_events').doc(`${uid}_${deviceId}_${authMs}`), eventDoc('LOGIN', who, origin, authMs));
  await batch.commit().catch((e) => {
    if (e?.code !== 6) throw e; // two tabs said hello together: the first one wrote it
  });
  return { ok: true };
}

const endFields = (by, now, byUid = null) => ({ active: false, endedAt: Timestamp.fromMillis(now), endedBy: by, endedByUid: byUid, expireAt: Timestamp.fromMillis(now + KEEP_ENDED_MS) });

/** Reading the log is a permission; ending the session of someone in the management team is the owner's alone. */
async function stopper(db, uid, targetRole) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const actor = await inboxActor(db, uid, ['canViewSecurity']);
  if (!actor) throw fail('permission-denied', 'ليس لديك صلاحية سجل الأمان');
  if (['OWNER', 'ADMIN'].includes(targetRole) && !(await inboxActor(db, uid, []))) throw fail('permission-denied', 'أجهزة فريق الإدارة يوقفها مالك المنصة فقط');
  return actor;
}
const originFields = ({ ip, country, timezone, platform, device, browser }) => ({ ip, country, timezone, platform, device, browser });

async function endSession(db, uid, data = {}, now = Date.now()) {
  const id = String(data.sessionId || '');
  if (!/^[A-Za-z0-9_-]{10,200}$/.test(id)) throw fail('invalid-argument', 'معرّف الجهاز غير صالح');
  const snap = await sessionRef(db, id).get();
  const s = snap.data();
  const actor = await stopper(db, uid, s?.role);
  if (!s) throw fail('not-found', 'الجهاز ده مش موجود');
  if (s.endedAt) return { ok: true, already: true };
  const batch = db.batch();
  batch.update(snap.ref, endFields('ADMIN', now, uid));
  batch.create(db.collection('login_events').doc(), eventDoc('LOGOUT_BY_ADMIN', { ...s, actorUid: uid, actorName: actor.name }, originFields(s), now));
  await batch.commit();
  return { ok: true };
}

async function endAllSessions(db, authAdmin, uid, data = {}, now = Date.now()) {
  const target = String(data.uid || '');
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(target)) throw fail('invalid-argument', 'معرّف الحساب غير صالح');
  const snap = await db.collection('device_sessions').where('uid', '==', target).where('active', '==', true).limit(400).get();
  const who = snap.empty ? await whoIs(db, target, {}, null) : snap.docs[0].data();
  const actor = await stopper(db, uid, who.role);
  await authAdmin.revokeRefreshTokens(target);
  const batch = db.batch();
  for (const d of snap.docs) batch.update(d.ref, endFields('ADMIN', now, uid));
  batch.create(db.collection('login_events').doc(), eventDoc('LOGOUT_ALL_BY_ADMIN', { ...who, uid: target, actorUid: uid, actorName: actor.name }, {}, now));
  await batch.commit();
  return { ok: true, ended: snap.size };
}

module.exports = { trackSession, endSession, endAllSessions, logEvent, logCodeEntry, originOf, parseAgent, countryOf };
