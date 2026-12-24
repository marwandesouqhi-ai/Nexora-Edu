'use strict';
/**
 * Failed sign-ins on the admin and teacher sites. The person is not signed in, so firestore.rules cannot let the browser
 * write security_logs itself: this keeps only what it can check and words the entry on the server.
 */
const { FieldValue } = require('firebase-admin/firestore');

const CODES = new Set(['auth/too-many-requests', 'auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-email', 'auth/user-disabled', 'auth/network-request-failed']);

async function recordLoginFailure(db, data = {}) {
  const admin = data.portal === 'admin';
  const code = CODES.has(data.code) ? data.code : 'auth/other';
  const email = String(data.email || '').replace(/\s+/g, '').slice(0, 120);
  const limited = code === 'auth/too-many-requests';
  await db.collection('security_logs').add({
    eventType: limited ? 'LOGIN_RATE_LIMITED' : 'LOGIN_FAILED',
    severity: admin ? 'HIGH' : 'MEDIUM',
    portal: admin ? 'admin' : 'teacher',
    actorUid: null, // nobody is signed in: the address below is only what was typed
    actorEmail: email || null,
    actorName: null,
    actorRole: null,
    targetResource: admin ? 'web-admin' : 'auth',
    action: limited ? 'تجاوز حد محاولات تسجيل الدخول' : 'محاولة تسجيل دخول فاشلة',
    details: `${admin ? 'لوحة الأدمن' : 'موقع المدرس'}: البريد المكتوب ${email || 'فارغ'}`,
    errorCode: code,
    path: null,
    userAgent: null,
    resolved: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
}

module.exports = { recordLoginFailure };
