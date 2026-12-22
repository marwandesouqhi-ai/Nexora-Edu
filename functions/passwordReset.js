'use strict';

/**
 * Branded password-reset email.
 *
 * Firebase's own sendPasswordResetEmail sends a generic message ("Reset your password for <owner>'s Apps") from the
 * project's default sender with a link on the *.firebaseapp.com domain. Instead the client asks this callable, which
 * creates the one-time code with the Admin SDK, points the link at our own /reset/confirm page and queues the message in
 * the same `mail` collection as every other transactional email (Trigger Email extension -> Resend, template
 * `password_reset`).
 *
 * The caller is NOT signed in, so the answer never reveals whether an address has an account: an unknown address gets
 * exactly the same reply as a known one, and the throttle is applied before the account lookup.
 */

const COOLDOWN_MS = 60 * 1000; // minimum gap between two emails for the same address
const WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const THROTTLE_COLLECTION = 'password_reset_throttle';
const EXPIRY_MINUTES = '60'; // Firebase password-reset codes live for one hour
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ORIGINS = {
  teacher: 'https://teachers.nexoraedu.app',
  student: 'https://nexoraedu.app',
};
// Only honoured inside the emulator suite, so a production caller can never point the link elsewhere.
// 5173 = teacher app, 5175 = student app.
const DEV_ORIGINS = new Set(['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:5175', 'http://127.0.0.1:5175']);
// The platform-admin app runs on 5174 locally; its reset page lives on the teachers app (5173).
const DEV_ADMIN_ORIGINS = new Set(['http://localhost:5174', 'http://127.0.0.1:5174']);

function makeError(code, message, details) {
  const err = new Error(message);
  err.code = code;
  if (details) err.details = details;
  return err;
}

/** Students go to the student site; teachers and platform admins both reset on the teachers site (it owns /reset/confirm). */
function resolveOrigin(audience, requestedOrigin, emulator) {
  if (emulator && DEV_ORIGINS.has(requestedOrigin)) return requestedOrigin;
  if (emulator && audience === 'admin' && DEV_ADMIN_ORIGINS.has(requestedOrigin)) return 'http://localhost:5173';
  return audience === 'student' ? ORIGINS.student : ORIGINS.teacher;
}

function normalizeEmail(raw) {
  return typeof raw === 'string' ? raw.trim().toLowerCase() : '';
}

function throttleDocId(crypto, email) {
  return crypto.createHash('sha256').update(email).digest('hex').slice(0, 40);
}

/** Takes the next slot for this address or throws resource-exhausted. Returns a function that gives the slot back. */
async function reserveSlot(db, crypto, email, now) {
  const ref = db.collection(THROTTLE_COLLECTION).doc(throttleDocId(crypto, email));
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
      throw makeError('resource-exhausted', 'وصلت للحد اليومي لطلبات استعادة كلمة المرور. حاول غداً أو تواصل مع الدعم.', {
        reason: 'daily-limit',
      });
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
 * Queues the password-reset email for `email` when an enabled account owns it.
 * @param db        Firestore (Admin SDK)
 * @param authAdmin Admin Auth (getUserByEmail, generatePasswordResetLink)
 */
async function requestPasswordReset(db, authAdmin, { FieldValue }, { email, audience, origin, emulator = false, now = Date.now() }) {
  const crypto = require('crypto');
  const to = normalizeEmail(email);
  if (!to || to.length > 160 || !EMAIL_RE.test(to)) {
    throw makeError('invalid-argument', 'اكتب بريداً إلكترونياً صحيحاً.');
  }
  const who = audience === 'student' || audience === 'admin' ? audience : 'teacher';

  // Throttle first, for known and unknown addresses alike.
  const release = await reserveSlot(db, crypto, to, now);
  const reply = { ok: true, cooldownSeconds: COOLDOWN_MS / 1000 };

  let user = null;
  try {
    user = await authAdmin.getUserByEmail(to);
  } catch (err) {
    if (err && err.code === 'auth/user-not-found') return reply; // same answer as for a real account
    await release();
    console.error('requestPasswordReset lookup failed:', err && err.message ? err.message : 'unknown');
    throw makeError('internal', 'تعذر إرسال رسالة الاستعادة حالياً. حاول مرة أخرى بعد قليل.');
  }
  if (!user || user.disabled) return reply;

  try {
    const link = await authAdmin.generatePasswordResetLink(to);
    const oobCode = new URL(link).searchParams.get('oobCode');
    if (!oobCode) throw new Error('reset link has no oobCode');
    const resetLink = `${resolveOrigin(who, origin, emulator)}/reset/confirm?oobCode=${encodeURIComponent(oobCode)}`;
    await db.collection('mail').add({
      to,
      template: {
        name: 'password_reset',
        data: {
          userName: String(user.displayName || '').trim().slice(0, 80) || 'عزيزي المستخدم',
          resetLink,
          expiryMinutes: EXPIRY_MINUTES,
        },
      },
      createdAt: FieldValue.serverTimestamp(),
    });
  } catch (err) {
    await release();
    console.error('requestPasswordReset failed:', err && err.message ? err.message : 'unknown');
    throw makeError('internal', 'تعذر إرسال رسالة الاستعادة حالياً. حاول مرة أخرى بعد قليل.');
  }
  return reply;
}

module.exports = {
  requestPasswordReset,
  resolveOrigin,
  normalizeEmail,
  COOLDOWN_MS,
  MAX_PER_WINDOW,
  WINDOW_MS,
  THROTTLE_COLLECTION,
  EXPIRY_MINUTES,
};
