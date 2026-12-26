'use strict';
/**
 * The platform sends two emails only, and Firebase Authentication itself sends both:
 *   verify  after a new sign-up with email + password (sendEmailVerification)
 *   reset   after "نسيت الباسورد" (sendPasswordResetEmail)
 * Nothing on this server sends an email. Before each one the site asks for a turn here: one a minute, five an hour for an
 * address. The turn is refused or given before anybody looks the address up, so the answer never says if it has an account.
 *
 *   auth_email_limits/{hash}   the turns of an address (the address itself is not stored)
 *   auth_email_log/{id}        type, account or hashed address, time. No link and no text.
 *   auth_email_daily/{day}     how many a day, for the admin site
 */
const { createHash } = require('node:crypto');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');

const COOLDOWN_MS = 60_000;
const HOUR_MS = 3_600_000;
const MAX_PER_HOUR = 5;
const KEEP_LOG_MS = 90 * 86_400_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const fail = (code, message, details) => Object.assign(new Error(message), { code, details });
const hashOf = (v) => createHash('sha256').update(v).digest('hex').slice(0, 40);
const cairoDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

/** Callables that need a confirmed address (enrollment, invite redemption) call this with request.auth.token. */
const isEmailVerified = (token) => Boolean(token && token.email_verified === true);

/** Takes the next turn, or throws resource-exhausted. A signed-in account can only ask for its own address. */
async function claimAuthEmail(db, authAdmin, { auth, data = {}, now = Date.now() }) {
  const type = data.type;
  if (type !== 'verify' && type !== 'reset') throw fail('invalid-argument', 'طلب غير صالح');
  let email = String(data.email || '').trim().toLowerCase();
  let uid = null;
  if (type === 'verify') {
    if (!auth?.uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
    uid = auth.uid;
    const user = await authAdmin.getUser(uid).catch(() => null);
    if (!user?.email) throw fail('failed-precondition', 'الحساب ده مفيهوش بريد إلكتروني.');
    if (user.emailVerified) return { ok: true, alreadyVerified: true };
    email = user.email.toLowerCase();
  }
  if (email.length > 160 || !EMAIL_RE.test(email)) throw fail('invalid-argument', 'اكتب بريداً إلكترونياً صحيحاً.');

  const emailHash = hashOf(email);
  const ref = db.collection('auth_email_limits').doc(emailHash);
  const day = cairoDay(now);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const sent = (snap.data()?.sent || []).map(Number).filter((t) => now - t < HOUR_MS);
    const last = sent.at(-1);
    if (last && now - last < COOLDOWN_MS) {
      const wait = Math.ceil((COOLDOWN_MS - (now - last)) / 1000);
      throw fail('resource-exhausted', `استنى ${wait} ثانية وجرّب تاني.`, { reason: 'cooldown', retryAfterSeconds: wait });
    }
    if (sent.length >= MAX_PER_HOUR) {
      const wait = Math.ceil((HOUR_MS - (now - sent[0])) / 1000);
      throw fail('resource-exhausted', `وصلت لأقصى عدد رسايل في الساعة. جرّب تاني بعد ${Math.ceil(wait / 60)} دقيقة.`, { reason: 'hourly-limit', retryAfterSeconds: wait });
    }
    tx.set(ref, { sent: [...sent, now], expireAt: Timestamp.fromMillis(now + 2 * HOUR_MS) });
    tx.create(db.collection('auth_email_log').doc(), {
      type,
      ...(uid ? { uid } : { emailHash }),
      at: Timestamp.fromMillis(now),
      expireAt: Timestamp.fromMillis(now + KEEP_LOG_MS),
    });
    tx.set(db.collection('auth_email_daily').doc(day), { day, [type]: FieldValue.increment(1), expireAt: Timestamp.fromMillis(now + 4 * KEEP_LOG_MS) }, { merge: true });
  });
  return { ok: true, cooldownSeconds: COOLDOWN_MS / 1000 };
}

module.exports = { claimAuthEmail, isEmailVerified, COOLDOWN_MS, MAX_PER_HOUR };
