'use strict';
/**
 * What a signed-in browser reports about itself for the security log. The browser cannot write security_logs
 * (firestore.rules): who it was comes from the sign-in token and the stored profile, how serious it is is decided here,
 * and the browser's own words are kept as a claim. CRITICAL is never given to something only a browser said.
 */
const { FieldValue } = require('firebase-admin/firestore');

const SEVERITY = {
  UNAUTHORIZED_ADMIN_ACCESS: 'HIGH',
  PRIVILEGE_ESCALATION_ATTEMPT: 'HIGH',
  PERMISSION_DENIED: 'MEDIUM',
  ROLE_PORTAL_MISMATCH: 'MEDIUM',
  OPERATION_FAILED: 'MEDIUM',
  LOGIN_RATE_LIMITED: 'MEDIUM',
  LOGIN_FAILED: 'LOW',
  PLAN_QUOTA_BLOCKED: 'LOW',
  ASSISTANT_ACTIVATION_FAILED: 'LOW',
  PORTAL_LOOKUP_FAILED: 'LOW',
  SUSPICIOUS_ROUTE: 'LOW',
};
const PORTALS = new Set(['teacher', 'admin', 'student_portal']);

/** One line of plain text: no control or text-direction characters, which could disguise an entry. */
const clean = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]+/g, ' ').trim().slice(0, max) : '');

/** @returns {Promise<{ok: boolean}>} ok is false when there was nothing true to write down */
async function recordSecurityEvent(db, auth, data) {
  const d = data && typeof data === 'object' ? data : {};
  const eventType = Object.hasOwn(SEVERITY, d.eventType) ? d.eventType : null;
  if (!eventType || !auth?.uid) return { ok: false };
  const profile = (await db.collection('users').doc(auth.uid).get()).data() || {};
  const role = clean(profile.accountMode, 32) || 'UNKNOWN';
  if (eventType === 'UNAUTHORIZED_ADMIN_ACCESS') {
    const [owner, member] = await Promise.all([db.collection('platform_owners').doc(auth.uid).get(), db.collection('admin_team').doc(auth.uid).get()]);
    if (owner.exists || member.data()?.active === true) return { ok: false };
  }
  const action = clean(d.action, 120) || 'بلاغ من المتصفح';
  await db.collection('security_logs').add({
    eventType,
    severity: SEVERITY[eventType],
    portal: PORTALS.has(d.portal) ? d.portal : 'teacher',
    actorUid: auth.uid,
    actorEmail: clean(auth.token?.email, 120) || null,
    actorName: clean(profile.displayName || auth.token?.name, 80) || null,
    actorRole: role,
    targetResource: clean(d.targetResource, 120) || null,
    action,
    details: `بلاغ من متصفح الحساب: ${clean(d.details, 500) || action}`,
    errorCode: clean(d.errorCode, 80) || null,
    path: clean(d.path, 160) || null,
    userAgent: clean(d.userAgent, 200) || null,
    resolved: false,
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
}

module.exports = { recordSecurityEvent, SEVERITY };
