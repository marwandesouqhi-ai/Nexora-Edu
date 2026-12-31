'use strict';
const nodeCrypto = require('node:crypto');
const PLAN = require('./plan');
const P = require('./portal');
const { groupNamesOf } = require('./enrollment');
const { guardiansOf } = require('./dashboards');

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;   // 7 days
const PARENT_TTL_MS = 180 * 24 * 60 * 60 * 1000; // 180 days
const MAGIC_COL = 'portal_magic_links';
const MAX_GUARDIANS = 4;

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
    await PLAN.assertOpen(db, student.teacherId, httpError);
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
  await PLAN.assertOpen(db, student.teacherId, httpError);
  return { student, teacherId: student.teacherId };
}

/** One-time invitation: `kind` decides who may redeem it, `hashField` keeps only the newest link of that kind alive. */
async function createInvite(db, { Timestamp }, callerUid, data, kind, hashField) {
  const studentId = String(data.studentId || '').trim();
  const { student, teacherId } = await assertCanManageStudent(db, callerUid, studentId);
  if (kind === 'student_invite' && student.studentUid) {
    throw httpError('failed-precondition', 'الطالب مربوط بحساب بالفعل. فك الربط أولاً لو عايز تغيّر الحساب');
  }
  const token = generateToken();
  const tokenHash = hashToken(token);
  const nowMs = Date.now();
  const expiresAtMs = nowMs + INVITE_TTL_MS;
  const stuRef = db.collection('students').doc(studentId);

  await db.runTransaction(async (tx) => {
    const oldHash = student[hashField];
    if (oldHash && typeof oldHash === 'string' && oldHash !== tokenHash) {
      tx.set(db.collection(MAGIC_COL).doc(oldHash), { revokedAt: Timestamp.fromMillis(nowMs) }, { merge: true });
    }
    tx.set(db.collection(MAGIC_COL).doc(tokenHash), {
      kind,
      teacherId,
      studentId,
      createdBy: callerUid,
      createdAt: Timestamp.fromMillis(nowMs),
      expiresAt: Timestamp.fromMillis(expiresAtMs),
      usedAt: null,
      usedByUid: null,
      revokedAt: null,
    });
    tx.set(stuRef, { [hashField]: tokenHash }, { merge: true });
  });

  return { token, expiresAt: new Date(expiresAtMs).toISOString() };
}

const createStudentInviteLink = (db, sdk, callerUid, data = {}) => createInvite(db, sdk, callerUid, data, 'student_invite', 'studentInviteHash');
const createGuardianInviteLink = (db, sdk, callerUid, data = {}) => createInvite(db, sdk, callerUid, data, 'guardian_invite', 'guardianInviteHash');

const HASH_FIELDS = { student_invite: 'studentInviteHash', guardian_invite: 'guardianInviteHash' };
const isLinkedBy = (kind, student, uid) => Boolean(uid) && (kind === 'student_invite' ? student.studentUid === uid : guardiansOf(student).includes(uid));

/**
 * Why a stored invitation cannot be used, or null. A used link opens again only for the account that used it, and only
 * while that account is still linked: after an unlink it must not bring the account back.
 */
function inviteProblem(link, tokenHash, student, callerUid, nowMs = Date.now()) {
  if (link.revokedAt) return 'تم إلغاء هذا الرابط. اطلب رابطاً جديداً من مدرسك';
  const expMs = typeof link.expiresAt?.toMillis === 'function' ? link.expiresAt.toMillis() : Number(link.expiresAt || 0);
  if (!expMs || nowMs > expMs) return 'انتهت صلاحية رابط الدعوة. اطلب رابطاً جديداً من مدرسك';
  if (link.usedAt && link.usedByUid) {
    if (link.usedByUid !== callerUid) return 'تم استخدام رابط الدعوة هذا بالفعل من حساب آخر';
    return isLinkedBy(link.kind, student, callerUid) ? null : 'تم فك ربط حسابك من هذا الملف. اطلب رابطاً جديداً من مدرسك';
  }
  // the record names its newest invitation: an older one is dead even if two were created at the same moment
  if (student[HASH_FIELDS[link.kind]] !== tokenHash) return 'فيه رابط أحدث من ده. افتح آخر رابط بعته المدرس';
  return null;
}

/** What the invitation page shows before sign-in. The holder of the link sees names only: no phones, codes or money. */
async function previewInvite(db, callerUid, data = {}) {
  const tokenHash = hashToken(data.token);
  const linkSnap = tokenHash ? await db.collection(MAGIC_COL).doc(tokenHash).get() : null;
  const link = linkSnap?.exists ? linkSnap.data() : null;
  if (!link || !['student_invite', 'guardian_invite'].includes(link.kind)) {
    throw httpError('not-found', 'رابط الدعوة غير موجود. تأكد إنك فتحت الرابط كاملاً');
  }
  const snap = await db.collection('students').doc(link.studentId).get();
  const s = snap.exists ? snap.data() : null;
  if (!s || s.isDeleted === true || s.teacherId !== link.teacherId) throw httpError('not-found', 'ملف الطالب غير موجود');
  const problem = inviteProblem(link, tokenHash, s, callerUid);
  if (problem) throw httpError('failed-precondition', problem);
  return {
    kind: link.kind === 'student_invite' ? 'STUDENT' : 'GUARDIAN',
    studentName: s.fullName || '',
    teacherName: s.teacherName || '',
    subject: s.subject || '',
    groups: groupNamesOf(s),
    alreadyLinked: isLinkedBy(link.kind, s, callerUid),
  };
}

/** Reads and checks everything a redemption needs, inside the transaction. */
async function readInvite(tx, db, token, kind, callerUid) {
  if (!callerUid || typeof callerUid !== 'string') {
    throw httpError('unauthenticated', 'سجّل الدخول أولاً بحساب Google أو البريد الإلكتروني');
  }
  const tokenHash = hashToken(token);
  if (!tokenHash) throw httpError('invalid-argument', 'رابط الدعوة غير صالح');
  const linkRef = db.collection(MAGIC_COL).doc(tokenHash);
  const linkSnap = await tx.get(linkRef);
  if (!linkSnap.exists) throw httpError('not-found', 'رابط الدعوة غير موجود أو منتهي الصلاحية');
  const link = linkSnap.data() || {};
  if (link.kind !== kind) throw httpError('invalid-argument', 'نوع الرابط غير صحيح');

  const stuRef = db.collection('students').doc(link.studentId);
  const stuSnap = await tx.get(stuRef);
  if (!stuSnap.exists || stuSnap.data()?.isDeleted === true) throw httpError('not-found', 'ملف الطالب غير موجود');
  const student = stuSnap.data() || {};
  if (student.teacherId !== link.teacherId) throw httpError('failed-precondition', 'تعذر التحقق من ملكية الملف');
  const problem = inviteProblem(link, tokenHash, student, callerUid);
  if (problem) throw httpError('failed-precondition', problem);

  const userRef = db.collection('users').doc(callerUid);
  const userSnap = await tx.get(userRef);
  const mode = userSnap.exists ? userSnap.data().accountMode : null;
  const wanted = kind === 'student_invite' ? 'STUDENT' : 'GUARDIAN';
  if (mode && mode !== wanted) {
    const names = { STUDENT: 'حساب طالب', GUARDIAN: 'حساب ولي أمر' };
    throw httpError('failed-precondition', `أنت داخل بـ${names[mode] || 'حساب مدرس أو إدارة'}، والدعوة دي محتاجة ${names[wanted]}. ادخل بحساب تاني.`);
  }
  return { link, linkRef, stuRef, student, userRef, hasProfile: userSnap.exists, wanted };
}

function writeInviteUsed(tx, { Timestamp }, inv, callerUid, account) {
  const now = Timestamp.fromMillis(Date.now());
  if (!inv.hasProfile) {
    tx.set(inv.userRef, {
      userId: callerUid,
      displayName: String(account?.name || (inv.wanted === 'STUDENT' ? inv.student.fullName : 'ولي أمر')).trim().slice(0, 80),
      email: String(account?.email || '').slice(0, 160),
      accountMode: inv.wanted,
      webPortalAllowed: false,
      createdAt: now,
      updatedAt: now,
    });
  }
  tx.set(inv.linkRef, { usedAt: now, usedByUid: callerUid }, { merge: true });
}

/** The signed-in student confirms the invitation: their account is attached to the teacher's existing record. */
async function redeemStudentInviteLink(db, sdk, callerUid, data = {}, account = null) {
  return db.runTransaction(async (tx) => {
    const inv = await readInvite(tx, db, data.token, 'student_invite', callerUid);
    const { student, link } = inv;
    if (student.studentUid && student.studentUid !== callerUid) {
      throw httpError('failed-precondition', 'هذا الطالب مربوط بالفعل بحساب آخر. تواصل مع مدرسك لتحديث الربط');
    }
    const mine = await tx.get(db.collection('students').where('teacherId', '==', link.teacherId).where('studentUid', '==', callerUid));
    if (mine.docs.some((d) => d.id !== link.studentId && d.data().isDeleted !== true)) {
      throw httpError('failed-precondition', 'حسابك مربوط بالفعل بسجل تاني عند نفس المدرس. اطلب منه يضيفك للمجموعة على سجلك الحالي');
    }
    tx.set(inv.stuRef, { studentUid: callerUid, studentInviteHash: null }, { merge: true });
    writeInviteUsed(tx, sdk, inv, callerUid, account);
    return {
      ok: true,
      teacherId: student.teacherId,
      teacherName: student.teacherName || '',
      studentId: link.studentId,
      studentName: student.fullName || '',
      studentCode: student.joinCode || '',
      groupName: groupNamesOf(student).join('، '),
    };
  });
}

/**
 * The signed-in parent confirms the invitation. `childId` is the parent's own answer to "is this a child you already
 * follow?": it groups the records of one child from different teachers. Records are never matched by name or phone;
 * two records of the same student account are the same child by definition.
 */
async function redeemGuardianInviteLink(db, sdk, callerUid, data = {}, account = null) {
  return db.runTransaction(async (tx) => {
    const inv = await readInvite(tx, db, data.token, 'guardian_invite', callerUid);
    const { student, link } = inv;
    if (student.studentUid === callerUid) throw httpError('failed-precondition', 'ده حساب الطالب نفسه. ادخل بحساب ولي الأمر');
    const guardians = guardiansOf(student);
    if (!guardians.includes(callerUid) && guardians.length >= MAX_GUARDIANS) {
      throw httpError('failed-precondition', 'وصل الطالب لأقصى عدد من أولياء الأمور المربوطين');
    }
    const linksSnap = await tx.get(db.collection('guardian_students').where('guardianUid', '==', callerUid));
    const links = linksSnap.docs.map((d) => d.data()).filter((l) => l.status === 'ACTIVE');
    const same = links.find((l) => l.studentId === link.studentId) || (student.studentUid ? links.find((l) => l.studentUid === student.studentUid) : null);
    const chosen = links.find((l) => l.childId === data.childId);
    const childId = (same || chosen)?.childId || link.studentId;

    const next = guardians.includes(callerUid) ? guardians : [...guardians, callerUid];
    tx.set(inv.stuRef, { guardianUids: next, guardianUid: next[0], guardianInviteHash: null }, { merge: true });
    tx.set(db.collection('guardian_students').doc(`${callerUid}_${link.studentId}`), {
      guardianUid: callerUid,
      studentId: link.studentId,
      studentUid: student.studentUid || null,
      childId,
      teacherId: student.teacherId,
      teacherName: student.teacherName || '',
      studentName: student.fullName || '',
      status: 'ACTIVE',
      linkedAt: sdk.Timestamp.fromMillis(Date.now()),
    });
    writeInviteUsed(tx, sdk, inv, callerUid, account);
    return { ok: true, studentId: link.studentId, childId, studentName: student.fullName || '', teacherName: student.teacherName || '' };
  });
}

/** Records that carry a copy of the linked account's id, which firestore.rules lets that account read directly. */
const UID_COPIES = ['subscriptions', 'attendance', 'exam_results', 'homework_submissions', 'exam_attempts'];
const BATCH_LIMIT = 400;

/** Takes `uids` off every record of one student. Finds only records that still carry them, so running it again is safe. */
async function clearUidCopies(db, studentId, field, uids) {
  let cleared = 0;
  for (const uid of uids) {
    const snaps = await Promise.all(UID_COPIES.map((col) => db.collection(col).where('studentId', '==', studentId).where(field, '==', uid).get()));
    const refs = snaps.flatMap((s) => s.docs.map((d) => d.ref));
    for (let i = 0; i < refs.length; i += BATCH_LIMIT) {
      const batch = db.batch();
      for (const ref of refs.slice(i, i + BATCH_LIMIT)) batch.update(ref, { [field]: null });
      await batch.commit();
    }
    cleared += refs.length;
  }
  return cleared;
}

/**
 * The teacher detaches a wrong account from a record. The grades, attendance and payments stay; the detached account
 * loses every way back to them: its id is taken off the records and its invitations stop working.
 */
async function unlinkAccount(db, { Timestamp }, callerUid, data = {}) {
  const studentId = String(data.studentId || '').trim();
  const { student: found } = await assertCanManageStudent(db, callerUid, studentId);
  if (data.kind !== 'STUDENT' && data.kind !== 'GUARDIAN') throw httpError('invalid-argument', 'نوع الحساب غير صحيح');
  const isStudent = data.kind === 'STUDENT';
  const field = isStudent ? 'studentUid' : 'guardianUid';
  const inviteKind = isStudent ? 'student_invite' : 'guardian_invite';
  const accountsOf = (s) => (isStudent ? [s.studentUid].filter(Boolean) : guardiansOf(s));
  const stuRef = db.collection('students').doc(studentId);

  // Before the link itself goes: if this fails nothing has changed yet and the teacher can simply try again.
  await clearUidCopies(db, studentId, field, accountsOf(found));

  const removed = await db.runTransaction(async (tx) => {
    const student = (await tx.get(stuRef)).data();
    const uids = accountsOf(student);
    if (!uids.length) return [];
    const now = Timestamp.fromMillis(Date.now());
    const links = await tx.get(db.collection(MAGIC_COL).where('studentId', '==', studentId));
    for (const d of links.docs) {
      const link = d.data();
      if (link.kind === inviteKind && !link.revokedAt) tx.set(db.collection(MAGIC_COL).doc(d.id), { revokedAt: now }, { merge: true });
    }
    tx.set(stuRef, { ...(isStudent ? { studentUid: null } : { guardianUids: [], guardianUid: null }), [HASH_FIELDS[inviteKind]]: null }, { merge: true });
    if (!isStudent) {
      for (const uid of uids) tx.set(db.collection('guardian_students').doc(`${uid}_${studentId}`), { status: 'ENDED', endedAt: now }, { merge: true });
    }
    return uids;
  });
  if (!removed.length) return { ok: true, changed: false };

  // Records saved while the link was being removed. The triggers in index.js also correct a late copy.
  await clearUidCopies(db, studentId, field, removed).catch((e) => console.error('unlink second pass failed:', e?.code || 'unknown'));
  return { ok: true, changed: true };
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
  const { updatedAt: _ts, ...safeCard } = P.parentCard(built);
  return { ...safeCard, active: student.status !== 'INACTIVE', messages: await require('./groupMessages').messagesFor(db, student) };
}

module.exports = {
  hashToken,
  createStudentInviteLink,
  createGuardianInviteLink,
  previewInvite,
  redeemGuardianInviteLink,
  unlinkAccount,
  clearUidCopies,
  UID_COPIES,
  redeemStudentInviteLink,
  createParentMagicLink,
  revokeParentMagicLink,
  resolveParentMagicLink,
};
