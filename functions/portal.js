'use strict';
/**
 * Portal-card sync logic (pure, takes a Firestore instance so it can be unit-tested on the emulator).
 *
 * MUST stay byte-compatible with web/src/lib/portalApi.ts:
 *   proofId = SHA-256("nexora-portal:" + CODE + ":" + last10Digits(phone)) as lowercase hex
 *   phones are AES-256-GCM "enc:v1:<ivB64>:<ctB64>" (WebCrypto layout: ciphertext || 16-byte tag)
 */
const nodeCrypto = require('node:crypto');
const { FieldValue } = require('firebase-admin/firestore');
const { groupNamesOf, countsForStudent, settlePartPaid, cairoDateKey } = require('./enrollment');

const ENC_PREFIX = 'enc:v1:';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const DAY_AR = { SAT: 'السبت', SUN: 'الأحد', MON: 'الاثنين', TUE: 'الثلاثاء', WED: 'الأربعاء', THU: 'الخميس', FRI: 'الجمعة' };

function normalizePhone(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const digits = raw
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : null;
}

function proofId(code, phone) {
  const p = normalizePhone(phone);
  if (!p || !code) return null;
  return nodeCrypto.createHash('sha256').update(`nexora-portal:${String(code).trim().toUpperCase()}:${p}`).digest('hex');
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a || '').toUpperCase());
  const right = Buffer.from(String(b || '').toUpperCase());
  return left.length === right.length && nodeCrypto.timingSafeEqual(left, right);
}

/** Checks a code with a registered phone. Returns { code, phone, studentId, teacherId, student }, or null when they do not match. */
async function verifyCode(db, code, phone) {
  const normalizedCode = typeof code === 'string' ? code.trim().toUpperCase() : '';
  const normalizedPhone = normalizePhone(phone);
  if (!/^(STU|PAR)-[A-Z0-9_-]{2,18}$/.test(normalizedCode) || !normalizedPhone) return null;

  const codeCollection = normalizedCode.startsWith('PAR-') ? 'guardian_codes' : 'student_codes';
  const codeSnap = await db.collection(codeCollection).doc(normalizedCode).get();
  if (!codeSnap.exists) return null;
  const codeData = codeSnap.data() || {};
  if (typeof codeData.studentId !== 'string' || typeof codeData.teacherId !== 'string') return null;

  const studentSnap = await db.collection('students').doc(codeData.studentId).get();
  if (!studentSnap.exists) return null;
  const student = studentSnap.data() || {};
  if (student.isDeleted === true || student.teacherId !== codeData.teacherId) return null;
  if (normalizedCode.startsWith('STU-') && !safeEqual(student.joinCode, normalizedCode)) return null;
  if (normalizedCode.startsWith('PAR-') && !safeEqual(student.guardianCode, normalizedCode)) return null;

  const key = student.encrypted || String(student.phone || '').startsWith(ENC_PREFIX) || String(student.guardianPhone || '').startsWith(ENC_PREFIX)
    ? await workspaceKey(db, student.teacherId)
    : null;
  const registeredPhones = [student.phone, student.guardianPhone].map((p) => normalizePhone(decrypt(p, key))).filter(Boolean);
  if (!registeredPhones.some((p) => safeEqual(p, normalizedPhone))) return null;
  return { code: normalizedCode, phone: normalizedPhone, studentId: codeData.studentId, teacherId: codeData.teacherId, student };
}

/** What a parent gets: the same record to read, without the codes the student signs in or attends with. */
const parentCard = ({ studentUid: _uid, cardId: _card, ...card }) => ({ ...card, studentCode: '', role: 'PARENT', readOnly: true });

/** Verify portal credentials server-side without exposing the Firestore card document path. */
async function lookupStudentPortal(db, code, phone) {
  const found = await verifyCode(db, code, phone);
  if (!found) return null;
  const { studentId, teacherId, student } = found;
  const parent = found.code.startsWith('PAR-');
  const cardSnap = await db.collection('portal_cards').doc(proofId(found.code, found.phone)).get();
  if (!cardSnap.exists) return null;
  const card = cardSnap.data() || {};
  if (card.studentId !== studentId || card.teacherId !== teacherId) return null;
  if (!parent && student.status !== 'INACTIVE') {
    await require('./activeStudents').track(db, { teacherId, studentId, studentName: student.fullName, type: 'LOGIN' });
  }
  const { studentUid: _studentUid, ...studentPortalCard } = card;
  const [schedule, messages] = await Promise.all([scheduleLines(db, student), require('./groupMessages').messagesFor(db, student)]);
  const view = { ...studentPortalCard, active: student.status !== 'INACTIVE', schedule, messages };
  return parent ? parentCard(view) : view;
}

function decrypt(value, keyBuf) {
  if (!value || typeof value !== 'string') return null;
  if (!value.startsWith(ENC_PREFIX)) return value;
  if (!keyBuf) return null;
  try {
    const [ivB64, ctB64] = value.slice(ENC_PREFIX.length).split(':');
    const iv = Buffer.from(ivB64, 'base64');
    const all = Buffer.from(ctB64, 'base64');
    const tag = all.subarray(all.length - 16);
    const ct = all.subarray(0, all.length - 16);
    const d = nodeCrypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(ct), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

async function workspaceKey(db, teacherId) {
  const snap = await db.collection('workspace_keys').doc(teacherId).get();
  if (!snap.exists) return null;
  const buf = Buffer.from(String(snap.data().keyMaterial || '').trim(), 'base64');
  return buf.length === 32 ? buf : null;
}

/** All portal proof ids a student is reachable under (student phone + guardian phone). */
async function proofIdsFor(db, student) {
  const key = student.encrypted || String(student.phone || '').startsWith(ENC_PREFIX) || String(student.guardianPhone || '').startsWith(ENC_PREFIX)
    ? await workspaceKey(db, student.teacherId)
    : null;
  const phones = [student.phone, student.guardianPhone].map((p) => decrypt(p, key));
  // reachable under the student code AND the guardian code, each with either registered phone
  const codes = [student.joinCode, student.guardianCode].filter(Boolean);
  const ids = codes.flatMap((code) => phones.map((p) => proofId(code, p))).filter(Boolean);
  return Array.from(new Set(ids));
}

/** The weekly times of the student's own groups, read when they are shown: the teacher can change them at any time. */
async function scheduleLines(db, student) {
  const groupNames = groupNamesOf(student);
  if (!student.teacherId || !groupNames.length) return [];
  const snap = await db.collection('class_schedules').where('teacherId', '==', student.teacherId).where('groupName', 'in', groupNames.slice(0, 30)).limit(60).get();
  return snap.docs
    .map((d) => d.data())
    .map((s) => `${groupNames.length > 1 ? `${s.groupName}: ` : ''}${DAY_AR[s.dayOfWeek] || s.dayOfWeek} ${s.startTime}${s.location ? ` — ${s.location}` : ''}`);
}

/** Online exams the student handed in: { attempt_{id}: day }. Shown as handed in until their grade is published. */
async function submittedExams(db, teacherId, studentId) {
  const snap = await db.collection('exam_attempts').where('teacherId', '==', teacherId).where('studentId', '==', studentId).where('status', '==', 'submitted').select('submittedAt').limit(50).get();
  return Object.fromEntries(snap.docs.map((d) => [`attempt_${d.id}`, submittedDay(d.data().submittedAt)]));
}
const submittedDay = (at) => cairoDateKey(at?.toDate?.() ?? new Date());
const withoutKeys = (map, known) => Object.fromEntries(Object.entries(map).filter(([k]) => !Object.hasOwn(known, k)));

async function buildCard(db, studentId, student) {
  const tid = student.teacherId;
  const groupNames = groupNamesOf(student);
  const [subsSnap, examsSnap, attSnap, schedule, submitted, messages] = await Promise.all([
    db.collection('subscriptions').where('teacherId', '==', tid).where('studentId', '==', studentId).orderBy('monthKey', 'desc').limit(24).get(),
    db.collection('exam_results').where('teacherId', '==', tid).where('studentId', '==', studentId).orderBy('createdAt', 'desc').limit(50).get(),
    db.collection('attendance').where('teacherId', '==', tid).where('studentId', '==', studentId).orderBy('dateKey', 'desc').limit(120).get(),
    scheduleLines(db, student),
    submittedExams(db, tid, studentId),
    // the teacher's group messages used to reach the card only when the teacher's browser republished it
    require('./groupMessages').recentMessages(db, tid, [...groupNames, 'الكل']).catch(() => []),
  ]);

  const subs = {};
  subsSnap.forEach((d) => { const s = d.data(); if (countsForStudent(s)) subs[subKey(s)] = subEntry(s); });
  const attendance = {};
  attSnap.forEach((d) => { const a = d.data(); attendance[attKey(a)] = attEntry(a); });
  const exams = {};
  examsSnap.forEach((d) => { exams[d.id] = examEntry(d.data()); });
  return {
    teacherId: tid,
    studentId,
    studentCode: student.joinCode,
    studentName: student.fullName,
    teacherName: student.teacherName || '',
    subject: student.subject || '',
    groupName: student.groupName || '',
    groupNames,
    gradeLevel: student.gradeLevel || '',
    // the student's account id: the attendance QR on the card works with every teacher they study with
    studentUid: student.studentUid || null,
    cardId: student.cardId || null,
    monthlyFee: Number(student.monthlyFee) || 0,
    currency: student.currency || 'ج.م',
    schedule,
    subs,
    attendance,
    exams,
    submitted: withoutKeys(submitted, exams),
    messages,
    updatedAt: FieldValue.serverTimestamp(),
  };
}

// one subscription a month; a paid group charge of the earlier design keeps its own key so its receipt stays visible.
// a student can have two classes in one day
const subKey = (s) => (s.kind === 'EXTRA_GROUP' && s.groupId ? `${s.monthKey}_${s.groupId}` : s.monthKey);
const attKey = (a) => (a.groupId ? `${a.dateKey}_${a.groupId}` : a.dateKey);
const subEntry = (stored) => {
  const s = settlePartPaid(stored);
  return {
  amount: Number(s.amount) || 0, original: Number(s.originalAmount ?? s.amount) || 0, discount: Number(s.discount) || 0,
  status: s.status === 'PAID' ? 'PAID' : 'UNPAID', paidDate: s.paidDateLabel ?? null, receipt: s.receiptNumber ?? null,
  method: s.status === 'PAID' ? s.paymentMethod ?? null : null,
  // a receipt the student sent and the teacher has not answered: the page must not ask for the money again
  review: s.status === 'PAID' ? null : s.manualPayment?.status ?? null,
  reason: s.status !== 'PAID' && s.manualPayment?.status === 'rejected' ? s.manualPayment.reason ?? null : null,
  group: s.kind === 'EXTRA_GROUP' ? s.groupName : null,
  };
};
const attEntry = (a) => ({ status: a.status, group: a.groupName ?? null, checkIn: a.checkInTime ?? null, checkOut: a.checkOutTime ?? null });
const examEntry = (e) => ({ title: e.examTitle, score: Number(e.score) || 0, max: Number(e.maxScore) || 100, date: e.examDateLabel ?? '' });

const STUDENT_FIELDS = ['fullName', 'groupName', 'gradeLevel', 'phone', 'guardianPhone', 'monthlyFee', 'teacherName', 'subject', 'joinCode', 'guardianCode', 'currency', 'studentUid', 'cardId', 'portalVersion'];
// `portalVersion` is a marker an operator can bump on student docs to force a re-sync of their cards
// (e.g. when the set of codes a card is issued under changes).
const sameStudent = (a, b) =>
  STUDENT_FIELDS.every((f) => (a?.[f] ?? null) === (b?.[f] ?? null)) && JSON.stringify(a?.groupNames ?? null) === JSON.stringify(b?.groupNames ?? null);

/** Student created / edited / deleted → (re)build its cards, drop cards of removed phone numbers. */
async function syncStudent(db, studentId, before, after) {
  const live = after && after.isDeleted !== true ? after : null; // soft delete = delete
  if (before && live && before.isDeleted !== true && sameStudent(before, live)) return { skipped: true };
  const oldIds = before ? await proofIdsFor(db, before) : [];
  const newIds = live ? await proofIdsFor(db, live) : [];
  const stale = oldIds.filter((id) => !newIds.includes(id));
  await Promise.all(stale.map((id) => db.collection('portal_cards').doc(id).delete()));
  if (live && newIds.length) {
    const card = await buildCard(db, studentId, live);
    await Promise.all(newIds.map((id) => db.collection('portal_cards').doc(id).set(card)));
  }
  return { written: newIds.length, deleted: stale.length };
}

/** A child record (attendance / payment / exam) changed → patch (or lazily create) the student's cards. */
async function patchStudentCards(db, studentId, patch) {
  const snap = await db.collection('students').doc(studentId).get();
  if (!snap.exists || snap.data().isDeleted === true) return { written: 0, student: null };
  const student = snap.data();
  const ids = await proofIdsFor(db, student);
  let full = null;
  for (const id of ids) {
    const ref = db.collection('portal_cards').doc(id);
    try {
      await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() });
    } catch (e) {
      if (e && (e.code === 5 || /NOT_FOUND/.test(String(e.message)))) {
        full = full || (await buildCard(db, studentId, student));
        await ref.set(full);
      } else {
        throw e;
      }
    }
  }
  return { written: ids.length, student };
}

/** A message was sent to a group: rebuild the cards of that group's students so it shows without the teacher's browser. */
async function refreshGroupCards(db, teacherId, groupName, limit = 200) {
  if (!teacherId || !groupName) return { students: 0 };
  const snap = await db
    .collection('students')
    .where('teacherId', '==', teacherId)
    .where('groupName', '==', groupName)
    .limit(limit)
    .get();
  const live = snap.docs.filter((d) => d.data().isDeleted !== true && d.data().status !== 'INACTIVE');
  let done = 0;
  for (let i = 0; i < live.length; i += 10) {
    await Promise.all(
      live.slice(i, i + 10).map(async (d) => {
        try {
          await syncStudent(db, d.id, null, d.data());
          done += 1;
        } catch (e) {
          console.error('portal card refresh failed', d.id, e?.message);
        }
      })
    );
  }
  return { students: done };
}

module.exports = {
  normalizePhone, proofId, safeEqual, verifyCode, parentCard, submittedExams, withoutKeys, submittedDay, lookupStudentPortal, decrypt, proofIdsFor, buildCard, syncStudent, patchStudentCards, refreshGroupCards, subKey, attKey, subEntry, attEntry, examEntry, sameStudent,
};
