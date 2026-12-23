'use strict';
/**
 * Storage rules cannot read our Firestore database (they only reach the project's `(default)` one),
 * so an assistant's file permissions travel inside their sign-in token as custom claims:
 *   staffOf: teacherId, staffExams: exam files, staffMaterials: study materials.
 * staff_access/{uid} stays the source of truth.
 */
function claimsFor(staff) {
  if (!staff || staff.active !== true || typeof staff.teacherId !== 'string' || !staff.teacherId) return {};
  const exams = staff.canManageExams === true;
  const materials = staff.canManageStudents === true || staff.canSendGroupMessages === true;
  if (!exams && !materials) return {};
  return { staffOf: staff.teacherId, staffExams: exams, staffMaterials: materials };
}

/** Writes the claims only when they differ, and keeps any other claim on the account. */
async function applyStaffClaims(auth, uid, staff) {
  let user;
  try {
    user = await auth.getUser(uid);
  } catch (e) {
    if (e?.code === 'auth/user-not-found') return { changed: false };
    throw e;
  }
  const { staffOf, staffExams, staffMaterials, ...other } = user.customClaims || {};
  const next = claimsFor(staff);
  if (staffOf === next.staffOf && staffExams === next.staffExams && staffMaterials === next.staffMaterials) return { changed: false };
  await auth.setCustomUserClaims(uid, { ...other, ...next });
  return { changed: true };
}

module.exports = { claimsFor, applyStaffClaims };
