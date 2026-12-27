'use strict';
/**
 * File rights of the platform's own team, inside their sign-in token, for the same reason as staffClaims.js: storage.rules
 * cannot read our named Firestore database.
 *   adminOwner: everything (platform_owners/{uid})
 *   adminInspect: open a teacher's files (canInspectWorkspaces), adminAds: ad pictures (canManageAds)
 * Firestore stays the source of truth. Taking a right away reaches the account at its next token, within an hour.
 */
const KEYS = ['adminOwner', 'adminInspect', 'adminAds'];

/** Only what is true is written, so an ordinary account carries nothing. */
function adminClaimsFor(isOwner, member) {
  if (isOwner) return { adminOwner: true };
  if (!member || member.active !== true) return {};
  const can = (p) => member.permissions?.[p] === true;
  return { ...(can('canInspectWorkspaces') ? { adminInspect: true } : {}), ...(can('canManageAds') ? { adminAds: true } : {}) };
}

/** Reads the rights as they are stored now, writes the claims only when they differ, and keeps every other claim. */
async function syncAdminClaims(db, auth, uid) {
  const [owner, team] = await Promise.all(['platform_owners', 'admin_team'].map((c) => db.collection(c).doc(uid).get()));
  const next = adminClaimsFor(owner.exists, team.exists ? team.data() : null);
  let user;
  try {
    user = await auth.getUser(uid);
  } catch (e) {
    if (e?.code === 'auth/user-not-found') return { changed: false };
    throw e;
  }
  const claims = user.customClaims || {};
  if (KEYS.every((k) => claims[k] === next[k])) return { changed: false };
  const other = Object.fromEntries(Object.entries(claims).filter(([k]) => !KEYS.includes(k)));
  await auth.setCustomUserClaims(uid, { ...other, ...next });
  return { changed: true };
}

const fail = (code, message) => Object.assign(new Error(message), { code });

/** Owner only. The sign-in account goes too: left behind, its email could never be added to the team again. */
async function removeTeamMember(db, auth, actorUid, data = {}) {
  if (!actorUid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const uid = String(data.uid || '');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid)) throw fail('invalid-argument', 'العضو غير معروف');
  const at = (c, id) => db.collection(c).doc(id);
  const [actor, target, member, user] = await Promise.all([at('platform_owners', actorUid), at('platform_owners', uid), at('admin_team', uid), at('users', uid)].map((r) => r.get()));
  if (!actor.exists) throw fail('permission-denied', 'حذف أعضاء الفريق لصاحب المنصة فقط');
  if (uid === actorUid || target.exists) throw fail('failed-precondition', 'لا يمكن حذف حساب صاحب المنصة');
  const staffAccount = user.exists ? user.data().accountMode === 'ADMIN_STAFF' : false;
  if (!member.exists && !staffAccount) throw fail('not-found', 'العضو غير موجود');
  if (staffAccount) {
    await auth.deleteUser(uid).catch((e) => {
      if (e?.code !== 'auth/user-not-found') throw e;
    });
  }
  const batch = db.batch();
  batch.delete(at('admin_team', uid));
  if (staffAccount) batch.delete(at('users', uid)); // an account that is also something else keeps its profile
  await batch.commit();
  return { ok: true };
}

module.exports = { adminClaimsFor, syncAdminClaims, removeTeamMember };
