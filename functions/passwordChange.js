'use strict';
/**
 * Clears "must change the temporary password" (users.mustChangePassword). The account itself cannot clear it
 * (firestore.rules): Firebase Authentication moves tokensValidAfterTime whenever a password changes, so a password
 * that is still the temporary one is seen here. The site changes the password with the Firebase SDK first.
 */
const { FieldValue } = require('firebase-admin/firestore');

const fail = (code, message) => Object.assign(new Error(message), { code });

async function confirmPasswordChanged(db, authAdmin, uid) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً.');
  const ref = db.collection('users').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw fail('not-found', 'الحساب غير موجود.');
  if (snap.data().mustChangePassword !== true) return { ok: true };
  const user = await authAdmin.getUser(uid);
  const changedAt = Date.parse(user.tokensValidAfterTime || '') || 0; // whole seconds
  // the profile is written just after the account is made with the temporary password; its server time cannot be chosen
  if (changedAt <= snap.createTime.toMillis()) throw fail('failed-precondition', 'غيّر كلمة المرور المؤقتة الأول.');
  await ref.update({ mustChangePassword: false, updatedAt: FieldValue.serverTimestamp() });
  return { ok: true };
}

module.exports = { confirmPasswordChanged };
