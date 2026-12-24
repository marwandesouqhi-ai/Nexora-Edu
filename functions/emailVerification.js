'use strict';

/**
 * Email verification for first-time sign-ups (teachers and students who register with email + password).
 *
 * The one-time code comes from the Admin SDK, but the link points at our own /verify-email page (the page calls
 * applyActionCode), and the message goes through the same `mail` queue as every other transactional email
 * (Trigger Email extension -> Resend, template `verify_email`).
 *
 * Google sign-ins arrive with email_verified = true, so they never need this.
 */

const COOLDOWN_MS = 60 * 1000; // minimum gap between two emails to the same account
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PER_WINDOW = 6;
const { Timestamp } = require('firebase-admin/firestore');

const THROTTLE_COLLECTION = 'email_verification_throttle';

const ORIGINS = {
  teacher: 'https://teachers.nexoraedu.app',
  student: 'https://nexoraedu.app',
};
// Only honoured inside the emulator suite, so a production caller can never point the link elsewhere.
// 5173 = teacher app, 5175 = student app.
const DEV_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5175', 'http://127.0.0.1:5175']);

function makeError(code, message, details) {
  const err = new Error(message);
  err.code = code;
  if (details) err.details = details;
  return err;
}

function resolveOrigin(audience, requestedOrigin, emulator) {
  if (emulator && DEV_ORIGINS.has(requestedOrigin)) return requestedOrigin;
  return audience === 'student' ? ORIGINS.student : ORIGINS.teacher;
}

/** Takes the next slot for this account or throws resource-exhausted. Returns a function that gives the slot back. */
async function reserveSlot(db, uid, now) {
  const ref = db.collection(THROTTLE_COLLECTION).doc(String(uid).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128));
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : {};
    const lastSentAt = Number(d.lastSentAt || 0);
    if (lastSentAt && now - lastSentAt < COOLDOWN_MS) {
      const wait = Math.ceil((COOLDOWN_MS - (now - lastSentAt)) / 1000);
      throw makeError('resource-exhausted', `انتظر ${wait} ثانية ثم أعد المحاولة.`, { reason: 'cooldown', retryAfterSeconds: wait });
    }
    const sameWindow = d.windowStart && now - Number(d.windowStart) < WINDOW_MS;
    const windowStart = sameWindow ? Number(d.windowStart) : now;
    const count = sameWindow ? Number(d.count || 0) : 0;
    if (count >= MAX_PER_WINDOW) {
      throw makeError('resource-exhausted', 'وصلت للحد اليومي لرسائل التفعيل. حاول غداً أو تواصل مع الدعم.', { reason: 'daily-limit' });
    }
    tx.set(ref, { lastSentAt: now, windowStart, count: count + 1 });
  });
  return async () => {
    // The email was never queued: let the user try again straight away.
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const d = snap.data();
      tx.set(ref, { lastSentAt: 0, windowStart: d.windowStart, count: Math.max(0, Number(d.count || 1) - 1) });
    }).catch(() => undefined);
  };
}

/**
 * Queues the verification email for the signed-in account.
 * @param db        Firestore (Admin SDK)
 * @param authAdmin Admin Auth (getUser, generateEmailVerificationLink)
 */
async function sendVerificationEmail(db, authAdmin, { FieldValue }, { uid, audience, origin, emulator = false, now = Date.now() }) {
  if (!uid) throw makeError('unauthenticated', 'سجّل الدخول أولاً');
  const who = audience === 'student' ? 'student' : 'teacher';

  const user = await authAdmin.getUser(uid).catch(() => null);
  if (!user) throw makeError('not-found', 'الحساب غير موجود');
  if (!user.email) throw makeError('failed-precondition', 'هذا الحساب لا يحتوي على بريد إلكتروني.');
  if (user.emailVerified) return { ok: true, alreadyVerified: true };

  const release = await reserveSlot(db, uid, now);
  try {
    const link = await authAdmin.generateEmailVerificationLink(user.email);
    const oobCode = new URL(link).searchParams.get('oobCode');
    if (!oobCode) throw new Error('verification link has no oobCode');
    // `aud` tells the page who the link is for on hosts that serve both sites (local, legacy).
    const verifyLink = `${resolveOrigin(who, origin, emulator)}/verify-email?oobCode=${encodeURIComponent(oobCode)}&aud=${who}`;
    await db.collection('mail').add({
      to: user.email,
      template: {
        name: 'verify_email',
        data: {
          userName: String(user.displayName || '').trim().slice(0, 80) || 'عزيزي المستخدم',
          verifyLink,
        },
      },
      createdAt: FieldValue.serverTimestamp(),
      // the link works for three days; delivered entries are removed by inboxMailDelivery, the rest by the TTL policy
      expireAt: Timestamp.fromMillis(Date.now() + 3 * 24 * 60 * 60 * 1000),
    });
  } catch (err) {
    await release();
    if (err && err.code && typeof err.code === 'string' && !err.code.startsWith('auth/')) throw err;
    console.error('sendVerificationEmail failed:', err && err.message ? err.message : 'unknown');
    throw makeError('internal', 'تعذر إرسال رسالة التفعيل حالياً. حاول مرة أخرى بعد قليل.');
  }
  return { ok: true, alreadyVerified: false, cooldownSeconds: COOLDOWN_MS / 1000 };
}

/** Callables that need a confirmed address (enrollment, invite redemption) call this with request.auth.token. */
function isEmailVerified(token) {
  return Boolean(token && token.email_verified === true);
}

module.exports = {
  sendVerificationEmail,
  isEmailVerified,
  resolveOrigin,
  COOLDOWN_MS,
  MAX_PER_WINDOW,
  WINDOW_MS,
  THROTTLE_COLLECTION,
};
