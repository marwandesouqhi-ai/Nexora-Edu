'use strict';
const nodeCrypto = require('node:crypto');
const P = require('./portal');

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days
const PARENT_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days
const MAGIC_COL = 'portal_magic_links';

function hashToken(raw) {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (clean.length < 20 || clean.length > 128) return null;
  return nodeCrypto.createHash('sha256').update(`nexora-magic:${clean}`).digest('hex');
}

function generateToken() {
  return nodeCrypto.randomBytes(24).toString('base64url');
}

function httpError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** Verify caller is either the student's teacher owner or an active assistant in that workspace. */
async function assertCanManageStudent(db, callerUid, studentId) {
  if (!callerUid || typeof callerUid !== 'string') {
    throw httpError('unauthenticated', 'سجّل الدخول أولاً');
  }
  if (!studentId || typeof studentId !== 'string') {
    throw httpError('invalid-argument', 'معرّف الطالب غير صالح');
  }
  const stuSnap = await db.collection('students').doc(studentId).get();
  if (!stuSnap.exists) {
    throw httpError('not-found', 'الطالب غير موجود');
  }
  const student = stuSnap.data() || {};
  if (student.isDeleted === true || typeof student.teacherId !== 'string') {
    throw httpError('not-found', 'الطالب غير متاح');
  }
  if (callerUid === student.teacherId) {
    return { student, teacherId: student.teacherId };
  }
  // staff_access is the source of truth for assistant activation and permissions.
  const staffSnap = await db.collection('staff_access').doc(callerUid).get();
  const staff = staffSnap.exists ? (staffSnap.data() || {}) : {};
  const isAssistant = staff.active === true
    && staff.teacherId === student.teacherId
    && staff.canManageStudents === true;
  if (!isAssistant) {
    throw httpError('permission-denied', 'غير مصرح لك بإدارة رابط هذا الطالب');
  }
  return { student, teacherId: student.teacherId };
}

/** Teacher creates/regenerates a one-time invite link for an existing student to link their Google/Email account. */
async function createStudentInviteLink(db, { Timestamp }, callerUid, data = {}) {
  const studentId = String(data.studentId || '').trim();
  const { student, teacherId } = await assertCanManageStudent(db, callerUid, studentId);

  const token = generateToken();
  const tokenHash = hashToken(token);
  const nowMs = Date.now();
  const expiresAtMs = nowMs + INVITE_TTL_MS;

  const stuRef = db.collection('students').doc(studentId);
  const linkRef = db.collection(MAGIC_COL).doc(tokenHash);

  await db.runTransaction(async (tx) => {
    const oldHash = student.studentInviteHash;
    if (oldHash && typeof oldHash === 'string' && oldHash !== tokenHash) {
      tx.set(db.collection(MAGIC_COL).doc(oldHash), { revokedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    }
    tx.set(linkRef, {
      kind: 'student_invite',
      teacherId,
      studentId,
      createdBy: callerUid,
      createdAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      usedAt: null,
      usedByUid: null,
      revokedAt: null,
    });
    tx.set(stuRef, { studentInviteHash: tokenHash }, { merge: true });
  });

  return { token, expiresAt: new Date(expiresAtMs).toISOString() };
}

/** Authenticated student redeems a one-time invite token to attach their Firebase Auth UID to their existing record. */
async function redeemStudentInviteLink(db, { Timestamp }, callerUid, data = {}) {
  if (!callerUid || typeof callerUid !== 'string') {
    throw httpError('unauthenticated', 'سجّل الدخول أولاً بحساب Google أو البريد الإلكتروني');
  }
  const tokenHash = hashToken(data.token);
  if (!tokenHash) {
    throw httpError('invalid-argument', 'رابط الدعوة غير صالح');
  }

  const nowMs = Date.now();
  const linkRef = db.collection(MAGIC_COL).doc(tokenHash);

  return db.runTransaction(async (tx) => {
    const linkSnap = await tx.get(linkRef);
    if (!linkSnap.exists) {
      throw httpError('not-found', 'رابط الدعوة غير موجود أو منتهي الصلاحية');
    }
    const link = linkSnap.data() || {};
    if (link.kind !== 'student_invite') {
      throw httpError('invalid-argument', 'نوع الرابط غير صحيح');
    }
    if (link.revokedAt) {
      throw httpError('failed-precondition', 'تم إلغاء هذا الرابط. اطلب رابطاً جديداً من مدرسك');
    }
    const expMs = typeof link.expiresAt?.toMillis === 'function' ? link.expiresAt.toMillis() : Number(link.expiresAt || 0);
    if (expMs && nowMs > expMs) {
      throw httpError('failed-precondition', 'انتهت صلاحية رابط الدعوة. اطلب رابطاً جديداً من مدرسك');
    }
    if (link.usedAt && link.usedByUid && link.usedByUid !== callerUid) {
      throw httpError('failed-precondition', 'تم استخدام رابط الدعوة هذا بالفعل من حساب آخر');
    }

    const stuRef = db.collection('students').doc(link.studentId);
    const stuSnap = await tx.get(stuRef);
    if (!stuSnap.exists || stuSnap.data()?.isDeleted === true) {
      throw httpError('not-found', 'ملف الطالب غير موجود');
    }
    const student = stuSnap.data() || {};
    if (student.teacherId !== link.teacherId) {
      throw httpError('failed-precondition', 'تعذر التحقق من ملكية الملف');
    }
    if (student.studentUid && student.studentUid !== callerUid) {
      throw httpError('failed-precondition', 'هذا الطالب مربوط بالفعل بحساب آخر. تواصل مع مدرسك لتحديث الربط');
    }

    tx.set(stuRef, { studentUid: callerUid, studentInviteHash: null }, { merge: true });
    tx.set(linkRef, { usedAt: Timestamp.fromMillis(nowMs), usedByUid: callerUid }, { merge: true });

    return {
      ok: true,
      teacherId: student.teacherId,
      teacherName: student.teacherName || '',
      studentId: link.studentId,
      studentName: student.fullName || '',
      studentCode: student.joinCode || '',
      groupName: student.groupName || '',
    };
  });
}

/** Teacher creates/regenerates a long-lived view-only magic link for the student's parent. */
async function createParentMagicLink(db, { Timestamp }, callerUid, data = {}) {
  const studentId = String(data.studentId || '').trim();
  const { student, teacherId } = await assertCanManageStudent(db, callerUid, studentId);

  const token = generateToken();
  const tokenHash = hashToken(token);
  const nowMs = Date.now();
  const expiresAtMs = nowMs + PARENT_TTL_MS;

  const stuRef = db.collection('students').doc(studentId);
  const linkRef = db.collection(MAGIC_COL).doc(tokenHash);

  await db.runTransaction(async (tx) => {
    const oldHash = student.parentLinkHash;
    if (oldHash && typeof oldHash === 'string' && oldHash !== tokenHash) {
      tx.set(db.collection(MAGIC_COL).doc(oldHash), { revokedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    }
    tx.set(linkRef, {
      kind: 'parent_view',
      teacherId,
      studentId,
      createdBy: callerUid,
      createdAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      revokedAt: null,
    });
    tx.set(stuRef, { parentLinkHash: tokenHash }, { merge: true });
  });

  return { token, expiresAt: new Date(expiresAtMs).toISOString() };
}

/** Teacher revokes the active parent view link for a student. */
async function revokeParentMagicLink(db, { Timestamp }, callerUid, data = {}) {
  const studentId = String(data.studentId || '').trim();
  const { student } = await assertCanManageStudent(db, callerUid, studentId);
  const oldHash = student.parentLinkHash;
  if (!oldHash) return { ok: true, revoked: false };
  const nowMs = Date.now();
  await db.runTransaction(async (tx) => {
    tx.set(db.collection(MAGIC_COL).doc(oldHash), { revokedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    tx.set(db.collection('students').doc(studentId), { parentLinkHash: null }, { merge: true });
  });
  return { ok: true, revoked: true };
}

/** Public view-only parent lookup using the magic link token. Returns sanitized PortalCard (no phone/notes/studentUid). */
async function resolveParentMagicLink(db, data = {}) {
  const tokenHash = hashToken(data.token);
  if (!tokenHash) return null;
  const linkSnap = await db.collection(MAGIC_COL).doc(tokenHash).get();
  if (!linkSnap.exists) return null;
  const link = linkSnap.data() || {};
  if (link.kind !== 'parent_view' || link.revokedAt) return null;
  const expMs = typeof link.expiresAt?.toMillis === 'function' ? link.expiresAt.toMillis() : Number(link.expiresAt || 0);
  if (expMs && Date.now() > expMs) return null;

  const stuSnap = await db.collection('students').doc(link.studentId).get();
  if (!stuSnap.exists) return null;
  const student = stuSnap.data() || {};
  if (student.isDeleted === true || student.teacherId !== link.teacherId) return null;
  if (student.parentLinkHash && student.parentLinkHash !== tokenHash) return null;

  const built = await P.buildCard(db, link.studentId, student);
  const { studentUid: _uid, updatedAt: _ts, ...safeCard } = built;
  return { ...safeCard, role: 'PARENT', readOnly: true };
}

module.exports = {
  hashToken,
  createStudentInviteLink,
  redeemStudentInviteLink,
  createParentMagicLink,
  revokeParentMagicLink,
  resolveParentMagicLink,
};
