'use strict';
/**
 * Groups, group memberships, monthly charges, full payments and receipts.
 *
 *   TeacherStudent    students/{studentId}                          one record per teacher and student
 *   Group             groups/{groupId}                              id derived from teacher + name
 *   GroupMembership   group_memberships/{studentId}_{groupId}       never deleted: ENDED keeps the history
 *   Subscription      subscriptions/{studentId}_{monthKey}          one a month per teacher and student, whatever the groups
 *   Payment           tuition_payments/{paymentId}                  ACTIVE | CANCELLED
 *   Receipt           tuition_receipts/{receiptNumber}
 *
 * Groups never touch money: joining, leaving or moving between them changes neither the fee nor a charge nor a payment.
 * The fee changes only through setMonthlyFee(). `groupName` on a charge or receipt is a printed label, nothing reads it.
 * Charges with kind EXTRA_GROUP come from an earlier design; see countsForStudent() and scripts/migrate-extra-group.cjs.
 *
 * A charge is UNPAID or PAID, nothing in between: the only accepted payment is the exact final amount.
 * `paidAmount` on a charge is derived (0 or the final amount) so month totals can be summed by a query.
 */
const nodeCrypto = require('node:crypto');
const PLAN = require('./plan');
const { FieldValue } = require('firebase-admin/firestore');
const CARDS = require('./cards');
const ACT = require('./activity');

const NO_GROUP = 'بدون مجموعة';
const METHODS = new Set(['CASH', 'WALLET', 'TRANSFER']);
const MAX_GROUPS_PER_STUDENT = 20;
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const cairoDateKey = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(d);
const currentMonthKey = (d = new Date()) => cairoDateKey(d).slice(0, 7);
const isMonthKey = (v) => typeof v === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(v);
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);

function arabicMonthLabel(monthKey) {
  const [y, m] = String(monthKey).split('-');
  return `${AR_MONTHS[Number(m) - 1] || m} ${y}`;
}

const cleanGroupName = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
const cleanText = (v, max) => String(v ?? '').trim().slice(0, max);

/** MUST match groupIdFor() in web-teacher/src/lib/groups.ts. */
function groupIdFor(teacherId, name) {
  return `g${nodeCrypto.createHash('sha256').update(`${teacherId}:${cleanGroupName(name)}`).digest('hex').slice(0, 20)}`;
}

/** Active groups of a record as [{ id, name }], primary first. Older records only have `groupName`. */
function groupsOf(student) {
  const names = Array.isArray(student?.groupNames) ? student.groupNames.filter((n) => typeof n === 'string' && n) : null;
  const list = names || (student?.groupName ? [student.groupName] : []);
  return list.filter((n) => n !== NO_GROUP).map((name) => ({ id: groupIdFor(student.teacherId, name), name }));
}
const groupNamesOf = (student) => groupsOf(student).map((g) => g.name);

/** The student fields that describe a list of groups. */
function groupFields(groups) {
  return {
    groupName: groups[0]?.name || NO_GROUP,
    groupIds: groups.map((g) => g.id),
    groupNames: groups.map((g) => g.name),
  };
}

// ---------- access ----------

/** The teacher, or an active assistant of that teacher holding `perm`. */
/** Accounts older than these two switches follow the permissions that covered them before (same in firestore.rules). */
const managesLessons = (s) => (s.canManageLessons ?? (s.canManageStudents === true || s.canSendGroupMessages === true)) === true;
const managesRequests = (s) => (s.canManageRequests ?? s.canManageStudents) === true;

/** `perm`: the name of an assistant's permission, or a check of their record. */
async function authorize(db, uid, teacherId, perm) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (uid !== teacherId) {
    const snap = await db.collection('staff_access').doc(uid).get();
    const s = snap.exists ? snap.data() : {};
    if (!(s.active === true && s.teacherId === teacherId && (typeof perm === 'function' ? perm(s) : s[perm] === true))) {
      throw fail('permission-denied', 'ليس لديك صلاحية لهذا الإجراء');
    }
  }
  await PLAN.assertOpen(db, teacherId, fail); // suspended, or out of time
  return uid === teacherId ? 'TEACHER' : 'ASSISTANT';
}

async function loadStudentFor(db, uid, studentId, perm) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!isId(studentId)) throw fail('invalid-argument', 'معرّف الطالب غير صالح');
  const snap = await db.collection('students').doc(studentId).get();
  if (!snap.exists || snap.data().isDeleted === true) throw fail('not-found', 'الطالب غير موجود');
  const role = await authorize(db, uid, snap.data().teacherId, perm);
  return { student: snap.data(), role };
}

// ---------- groups and memberships ----------

const groupRef = (db, id) => db.collection('groups').doc(id);
const memberRef = (db, studentId, groupId) => db.collection('group_memberships').doc(`${studentId}_${groupId}`);
const chargeRef = (db, studentId, monthKey) => db.collection('subscriptions').doc(`${studentId}_${monthKey}`);

/** Old per-group charges are never owed any more; the ones that were paid stay visible with their receipts. */
const countsForStudent = (charge) => charge.kind !== 'EXTRA_GROUP' || charge.status === 'PAID';
const groupsLabel = (student) => groupNamesOf(student).join('، ') || NO_GROUP;

const getMany = (tx, refs) => Promise.all(refs.map((r) => tx.get(r)));

function writeGroup(tx, ref, snap, teacherId, name) {
  if (snap.exists && snap.data().status === 'ACTIVE') return;
  tx.set(
    ref,
    {
      teacherId,
      name,
      status: 'ACTIVE',
      ...(snap.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

/** Refuses a group that would take a free trial over its limit. It only reads: call it before the transaction writes. */
async function assertGroupRoom(tx, db, teacherId, groupSnap) {
  if (groupSnap.exists && groupSnap.data().status === 'ACTIVE') return;
  const ws = await tx.get(workspaceQuery(db, teacherId));
  if (ws.empty || ws.docs[0].data().planId !== 'trial') return;
  const active = await tx.get(db.collection('groups').where('teacherId', '==', teacherId).where('status', '==', 'ACTIVE'));
  if (PLAN.groupsFull(ws.docs[0].data(), active.size)) throw fail('resource-exhausted', PLAN.groupLimitMessage);
}

/** Opens (or re-opens) a membership; an earlier period of the same group moves to `history`. */
function writeJoin(tx, ref, snap, { teacherId, studentId, studentName, group, source }) {
  const old = snap.exists ? snap.data() : null;
  if (old?.status === 'ACTIVE') return false;
  tx.set(ref, {
    teacherId,
    studentId,
    studentName: studentName || '',
    groupId: group.id,
    groupName: group.name,
    status: 'ACTIVE',
    source: source || 'TEACHER',
    joinedAt: FieldValue.serverTimestamp(),
    leftAt: null,
    endReason: null,
    history: old
      ? [...(old.history || []), { joinedAt: old.joinedAt ?? null, leftAt: old.leftAt ?? null, endReason: old.endReason ?? null }].slice(-20)
      : [],
    updatedAt: FieldValue.serverTimestamp(),
  });
  return true;
}

function writeLeave(tx, ref, snap, endReason, extra = {}) {
  if (!snap.exists || snap.data().status !== 'ACTIVE') return;
  tx.update(ref, { status: 'ENDED', leftAt: FieldValue.serverTimestamp(), endReason, ...extra, updatedAt: FieldValue.serverTimestamp() });
}

function requireGroupName(v) {
  const name = cleanGroupName(v);
  if (!name || name === NO_GROUP || name === 'الكل') throw fail('invalid-argument', 'اكتب اسم مجموعة صحيح');
  return name;
}

function requireFee(v) {
  const n = v == null || v === '' ? NaN : Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1000000) throw fail('invalid-argument', 'قيمة الاشتراك غير صحيحة');
  return round2(n);
}

async function createGroup(db, uid, data = {}) {
  const teacherId = String(data.teacherId || uid || '');
  await authorize(db, uid, teacherId, 'canManageStudents');
  const name = requireGroupName(data.name);
  const id = groupIdFor(teacherId, name);
  return db.runTransaction(async (tx) => {
    const ref = groupRef(db, id);
    const snap = await tx.get(ref);
    if (snap.exists && snap.data().status === 'ACTIVE') throw fail('already-exists', 'توجد مجموعة بنفس الاسم');
    await assertGroupRoom(tx, db, teacherId, snap);
    writeGroup(tx, ref, snap, teacherId, name);
    return { ok: true, groupId: id, name };
  });
}

/** Fresh student inside a transaction. */
async function txStudent(tx, db, studentId) {
  const ref = db.collection('students').doc(studentId);
  const snap = await tx.get(ref);
  if (!snap.exists || snap.data().isDeleted === true) throw fail('not-found', 'الطالب غير موجود');
  return { ref, student: snap.data() };
}

function bumpExpectedFee(tx, db, teacherId, delta) {
  if (!delta) return;
  tx.set(
    db.collection('workspace_summaries').doc(teacherId),
    { teacherId, totalExpectedMonthlyFee: FieldValue.increment(delta), updatedAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
}

/** Joins one more group. The teacher-student record is reused, never copied, and its fee and charges stay as they are. */
async function addStudentToGroup(db, uid, data = {}) {
  const studentId = String(data.studentId || '');
  const { role } = await loadStudentFor(db, uid, studentId, 'canManageStudents');
  const name = requireGroupName(data.groupName);
  return db.runTransaction(async (tx) => {
    const { ref, student } = await txStudent(tx, db, studentId);
    const group = { id: groupIdFor(student.teacherId, name), name };
    const groups = groupsOf(student);
    if (groups.some((g) => g.id === group.id)) return { ok: true, already: true, ...groupFields(groups), monthlyFee: student.monthlyFee };
    if (groups.length >= MAX_GROUPS_PER_STUDENT) throw fail('failed-precondition', 'وصل الطالب لأقصى عدد مجموعات');
    const [gSnap, mSnap] = await getMany(tx, [groupRef(db, group.id), memberRef(db, studentId, group.id)]);
    await assertGroupRoom(tx, db, student.teacherId, gSnap);
    writeGroup(tx, gSnap.ref, gSnap, student.teacherId, name);
    writeJoin(tx, mSnap.ref, mSnap, { teacherId: student.teacherId, studentId, studentName: student.fullName, group });
    const fields = groupFields([...groups, group]);
    tx.update(ref, { ...fields, updatedAt: FieldValue.serverTimestamp() });
    ACT.logIn(tx, db, { teacherId: student.teacherId, type: 'GROUP_ADDED', studentId, studentName: student.fullName, details: name, actorUid: uid, actorRole: role });
    return { ok: true, already: false, ...fields, monthlyFee: student.monthlyFee };
  });
}

/** Leaves one group. Attendance and grades keep the group they were recorded in; the fee and the charges do not change. */
async function removeStudentFromGroup(db, uid, data = {}) {
  const studentId = String(data.studentId || '');
  const { role } = await loadStudentFor(db, uid, studentId, 'canManageStudents');
  return db.runTransaction(async (tx) => {
    const { ref, student } = await txStudent(tx, db, studentId);
    const groups = groupsOf(student);
    const group = groups.find((g) => g.id === String(data.groupId || ''));
    if (!group) throw fail('failed-precondition', 'الطالب ليس في هذه المجموعة');
    const [mSnap] = await getMany(tx, [memberRef(db, studentId, group.id)]);
    writeLeave(tx, mSnap.ref, mSnap, 'REMOVED');
    const fields = groupFields(groups.filter((g) => g.id !== group.id));
    tx.update(ref, { ...fields, updatedAt: FieldValue.serverTimestamp() });
    ACT.logIn(tx, db, { teacherId: student.teacherId, type: 'GROUP_LEFT', studentId, studentName: student.fullName, details: group.name, actorUid: uid, actorRole: role });
    return { ok: true, ...fields, monthlyFee: student.monthlyFee };
  });
}

async function transferStudentGroup(db, uid, data = {}) {
  const studentId = String(data.studentId || '');
  const { role } = await loadStudentFor(db, uid, studentId, 'canManageStudents');
  const name = requireGroupName(data.toGroupName);
  return db.runTransaction(async (tx) => {
    const { ref, student } = await txStudent(tx, db, studentId);
    const groups = groupsOf(student);
    const from = groups.find((g) => g.id === String(data.fromGroupId || ''));
    if (!from) throw fail('failed-precondition', 'الطالب ليس في المجموعة المنقول منها');
    const to = { id: groupIdFor(student.teacherId, name), name };
    if (groups.some((g) => g.id === to.id)) throw fail('already-exists', 'الطالب موجود بالفعل في المجموعة المنقول إليها');
    const [gSnap, oldM, newM] = await getMany(tx, [groupRef(db, to.id), memberRef(db, studentId, from.id), memberRef(db, studentId, to.id)]);
    await assertGroupRoom(tx, db, student.teacherId, gSnap);
    writeGroup(tx, gSnap.ref, gSnap, student.teacherId, name);
    writeLeave(tx, oldM.ref, oldM, 'TRANSFERRED', { transferredToGroupId: to.id });
    writeJoin(tx, newM.ref, newM, {
      teacherId: student.teacherId, studentId, studentName: student.fullName, group: to, source: 'TRANSFER',
    });
    const fields = groupFields(groups.map((g) => (g.id === from.id ? to : g)));
    tx.update(ref, { ...fields, updatedAt: FieldValue.serverTimestamp() });
    ACT.logIn(tx, db, { teacherId: student.teacherId, type: 'GROUP_MOVED', studentId, studentName: student.fullName, details: `من ${from.name} إلى ${name}`, actorUid: uid, actorRole: role });
    return { ok: true, ...fields, monthlyFee: student.monthlyFee };
  });
}

// ---------- charges and payments ----------

/** The unpaid charge of one month: the fee agreed with this teacher. */
function chargeDoc(studentId, student, monthKey) {
  const fee = round2(student.monthlyFee);
  return {
    teacherId: student.teacherId,
    studentId,
    studentName: student.fullName || '',
    groupName: groupsLabel(student),
    studentUid: student.studentUid || null,
    guardianUid: student.guardianUid || null,
    kind: 'MONTHLY',
    monthKey,
    monthLabel: arabicMonthLabel(monthKey),
    originalAmount: fee,
    discount: 0,
    discountReason: null,
    amount: fee,
    paidAmount: 0,
    currency: student.currency || 'ج.م',
    status: 'UNPAID',
    paymentMethod: null,
    paidDateLabel: null,
    paymentId: null,
    receiptNumber: null,
    notes: null,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
}

const PRIOR_REASON = 'مدفوع قبل كده';

/** `rawDiscount` is everything taken off the fee, so it is never less than what was already paid of the month. */
function withDiscount(charge, rawDiscount, reason) {
  const original = round2(charge.originalAmount ?? charge.amount);
  const discount = rawDiscount == null || rawDiscount === '' ? 0 : Number(rawDiscount);
  if (!Number.isFinite(discount) || discount < 0) throw fail('invalid-argument', 'قيمة الخصم غير صحيحة');
  if (round2(discount) > original) throw fail('invalid-argument', 'الخصم أكبر من قيمة الاشتراك');
  const prior = Math.min(Number(charge.priorPaid) || 0, original);
  if (round2(discount) < prior) throw fail('invalid-argument', `الشهر ده مدفوع منه ${prior} قبل كده، فالخصم مينفعش يقل عن المبلغ ده`);
  return {
    originalAmount: original,
    discount: round2(discount),
    discountReason: discount > 0 ? cleanText(reason, 200) || null : null,
    amount: round2(original - round2(discount)),
  };
}

function resolveChargeId(data) {
  if (data.chargeId != null) {
    const id = String(data.chargeId);
    const m = /^([A-Za-z0-9-]+)_(20\d{2}-(?:0[1-9]|1[0-2]))$/.exec(id);
    if (!m) throw fail('invalid-argument', 'معرّف الاشتراك غير صالح');
    return { chargeId: id, studentId: m[1], monthKey: m[2] };
  }
  const studentId = String(data.studentId || '');
  if (!isId(studentId) || !isMonthKey(data.monthKey)) throw fail('invalid-argument', 'بيانات الاشتراك غير مكتملة');
  return { chargeId: `${studentId}_${data.monthKey}`, studentId, monthKey: data.monthKey };
}

/** The stored charge, or this month's charge built from the record when it was not issued yet. */
/**
 * Charges part-paid before full payment became the rule: what was already paid is taken off as a discount, on top of a
 * discount agreed earlier, so only the rest is asked for, and `priorPaid` keeps it in the month's income.
 * MUST match web-teacher/src/lib/enrollmentApi.ts.
 */
function settlePartPaid(c) {
  if (c.status !== 'PARTIAL') return c;
  const original = round2(c.originalAmount ?? c.amount);
  const agreed = Math.min(round2(c.discount), original);
  const priorPaid = Math.min(round2(c.paidAmount), round2(original - agreed));
  const discount = round2(agreed + priorPaid);
  const discountReason = [agreed > 0 ? c.discountReason : '', PRIOR_REASON].filter(Boolean).join(' + ');
  return { ...c, originalAmount: original, discount, discountReason, amount: round2(original - discount), priorPaid, status: 'UNPAID' };
}

function chargeOrNew(snap, target, student) {
  if (!snap.exists) return chargeDoc(target.studentId, student, target.monthKey);
  const c = settlePartPaid(snap.data());
  // old charges were saved without some of these, and an undefined field stops the whole write
  return {
    ...c,
    studentName: c.studentName || student.fullName || '',
    monthLabel: c.monthLabel || arabicMonthLabel(target.monthKey),
    currency: c.currency || student.currency || 'ج.م',
    originalAmount: c.originalAmount ?? c.amount,
    discount: c.discount ?? 0,
  };
}

/** This month's charge follows a changed fee while it is unpaid; a paid one is closed. */
function writeFeeOnCharge(tx, snap, fee) {
  if (!snap.exists) return;
  const c = settlePartPaid(snap.data());
  if (c.status === 'PAID' || round2(c.originalAmount ?? c.amount) === fee) return;
  const discount = Math.min(Number(c.discount) || 0, fee);
  const prior = c.priorPaid ? { priorPaid: c.priorPaid, discountReason: c.discountReason, status: 'UNPAID' } : {};
  tx.update(snap.ref, { ...prior, originalAmount: fee, discount, amount: round2(fee - discount), updatedAt: FieldValue.serverTimestamp() });
}

/** The counters that go with a student becoming active or stopped. `ws` was read in the same transaction. */
function writeActiveCount(tx, db, { teacherId, studentId, fee, ws, delta }) {
  const now = FieldValue.serverTimestamp();
  tx.set(
    db.collection('workspace_summaries').doc(teacherId),
    { teacherId, activeStudentsCount: FieldValue.increment(delta), totalExpectedMonthlyFee: FieldValue.increment(round2(fee) * delta), updatedAt: now },
    { merge: true }
  );
  if (!ws || ws.empty) return;
  const count = Math.max(0, (Number(ws.docs[0].data().studentsCount) || 0) + delta);
  tx.update(ws.docs[0].ref, { studentsCount: count, lastCounterEventId: studentId, updatedAt: now });
}
const workspaceQuery = (db, teacherId) => db.collection('teacher_workspaces').where('ownerUid', '==', teacherId).limit(1);

/**
 * Stops a student with THIS teacher, or brings them back. Nothing is deleted or refunded: charges, payments, receipts,
 * attendance and grades stay, the month already issued stays owed, and no new month is issued while stopped.
 * Records with other teachers and the student's card are not involved.
 */
async function setStudentStatus(db, uid, data = {}) {
  const studentId = String(data.studentId || '');
  const { role } = await loadStudentFor(db, uid, studentId, 'canManageStudents');
  if (typeof data.active !== 'boolean') throw fail('invalid-argument', 'الحالة المطلوبة غير صحيحة');
  const status = data.active ? 'ACTIVE' : 'INACTIVE';
  return db.runTransaction(async (tx) => {
    const { ref, student } = await txStudent(tx, db, studentId);
    if ((student.status || 'ACTIVE') === status) return { ok: true, changed: false, status };
    const ws = await tx.get(workspaceQuery(db, student.teacherId));
    // a stopped student does not count against the plan: bringing one back adds one
    const plan = ws.empty ? null : ws.docs[0].data();
    if (data.active && PLAN.studentsFull(plan, Number(plan?.studentsCount) || 0)) throw fail('resource-exhausted', PLAN.studentLimitMessage(plan.planMaxStudents));
    tx.update(ref, { status, statusChangedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    writeActiveCount(tx, db, { teacherId: student.teacherId, studentId, fee: student.monthlyFee, ws, delta: data.active ? 1 : -1 });
    ACT.logIn(tx, db, { teacherId: student.teacherId, type: data.active ? 'STUDENT_RESUMED' : 'STUDENT_STOPPED', studentId, studentName: student.fullName, details: data.active ? '' : 'الحضور والدرجات والإيصالات محفوظة', actorUid: uid, actorRole: role });
    return { ok: true, changed: true, status };
  });
}

/** The only way the app changes what a student pays this teacher each month. */
async function setMonthlyFee(db, uid, data = {}) {
  const studentId = String(data.studentId || '');
  const { role } = await loadStudentFor(db, uid, studentId, 'canManageSubscriptions');
  const fee = requireFee(data.monthlyFee);
  return db.runTransaction(async (tx) => {
    const { ref, student } = await txStudent(tx, db, studentId);
    const [snap] = await getMany(tx, [chargeRef(db, studentId, currentMonthKey())]);
    const previousFee = round2(student.monthlyFee);
    if (previousFee !== fee) {
      tx.update(ref, { monthlyFee: fee, updatedAt: FieldValue.serverTimestamp() });
      if (student.status !== 'INACTIVE') bumpExpectedFee(tx, db, student.teacherId, round2(fee - previousFee));
      writeFeeOnCharge(tx, snap, fee);
      ACT.logIn(tx, db, { teacherId: student.teacherId, type: 'FEE_CHANGED', studentId, studentName: student.fullName, details: `من ${previousFee} إلى ${fee}`, actorUid: uid, actorRole: role });
    }
    return { ok: true, monthlyFee: fee, previousFee, monthPaid: snap.exists && snap.data().status === 'PAID' };
  });
}

async function setChargeDiscount(db, uid, data = {}) {
  const target = resolveChargeId(data);
  await loadStudentFor(db, uid, target.studentId, 'canManageSubscriptions');
  return db.runTransaction(async (tx) => {
    const { student } = await txStudent(tx, db, target.studentId);
    const ref = db.collection('subscriptions').doc(target.chargeId);
    const charge = chargeOrNew(await tx.get(ref), target, student);
    if (charge.status === 'PAID') throw fail('failed-precondition', 'الاشتراك مدفوع بالفعل. ألغِ الدفعة أولاً لو الخصم اتنسى');
    const money = withDiscount(charge, data.discount, data.reason);
    tx.set(ref, { ...charge, ...money, status: 'UNPAID', paidAmount: charge.priorPaid || 0, updatedAt: FieldValue.serverTimestamp() });
    return { ok: true, chargeId: target.chargeId, ...money };
  });
}

function summaryPaid(tx, db, teacherId, monthKey, delta) {
  tx.set(
    db.collection('workspace_summaries').doc(teacherId),
    {
      teacherId,
      currentMonthKey: monthKey,
      monthlyCollectedRevenue: FieldValue.increment(delta),
      paidByMonth: { [monthKey]: FieldValue.increment(delta) },
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

const counterRef = (db, teacherId) => db.collection('receipt_counters').doc(teacherId);
const teacherTag = (teacherId) => nodeCrypto.createHash('sha256').update(String(teacherId)).digest('hex').slice(0, 6).toUpperCase();

/** Writes the payment, its receipt and the PAID charge. `counter` must have been read in the same transaction. */
function writePayment(tx, db, { ref, chargeId, charge, student, counter, method, paidDate, uid, role, notes, manualPaymentId }) {
  const seq = (counter.exists ? Number(counter.data().last) || 0 : 0) + 1;
  const receiptNumber = `R-${teacherTag(charge.teacherId)}-${paidDate.slice(0, 4)}-${String(seq).padStart(5, '0')}`;
  const paymentRef = db.collection('tuition_payments').doc();
  const now = FieldValue.serverTimestamp();
  const shared = {
    teacherId: charge.teacherId,
    studentId: charge.studentId,
    studentName: charge.studentName,
    chargeId,
    monthKey: charge.monthKey,
    groupName: groupsLabel(student),
    amount: charge.amount,
    currency: charge.currency,
    method,
    paidDate,
    status: 'ACTIVE',
    ...(manualPaymentId ? { manualPaymentId } : {}),
  };
  tx.set(counter.ref, { last: seq, updatedAt: now }, { merge: true });
  tx.create(paymentRef, { ...shared, receiptNumber, notes: notes || null, recordedByUid: uid, recordedByRole: role, cancelledAt: null, cancelledByUid: null, cancelReason: null, createdAt: now });
  tx.create(db.collection('tuition_receipts').doc(receiptNumber), {
    ...shared,
    receiptNumber,
    paymentId: paymentRef.id,
    teacherName: student.teacherName || '',
    subject: student.subject || '',
    monthLabel: charge.monthLabel,
    originalAmount: charge.originalAmount,
    discount: charge.discount,
    createdAt: now,
  });
  tx.set(ref, {
    ...charge,
    groupName: groupsLabel(student),
    status: 'PAID',
    paidAmount: round2(charge.amount + (charge.priorPaid || 0)),
    paymentMethod: method,
    paidDateLabel: paidDate,
    paymentId: paymentRef.id,
    receiptNumber,
    notes: notes || null,
    updatedAt: now,
  });
  summaryPaid(tx, db, charge.teacherId, charge.monthKey, charge.amount);
  ACT.logIn(tx, db, { teacherId: charge.teacherId, type: 'PAYMENT', studentId: charge.studentId, studentName: charge.studentName, details: `${charge.amount} ${charge.currency} - ${charge.monthLabel} - ${receiptNumber}`, actorUid: uid, actorRole: role });
  return { paymentId: paymentRef.id, receiptNumber };
}

/** Records the full payment of one charge. Any amount other than the final one is refused. */
async function payCharge(db, uid, data = {}) {
  const target = resolveChargeId(data);
  const { role } = await loadStudentFor(db, uid, target.studentId, 'canManageSubscriptions');
  const method = String(data.method || '').toUpperCase();
  if (!METHODS.has(method)) throw fail('invalid-argument', 'اختر طريقة الدفع');
  const today = cairoDateKey();
  const paidDate = data.paidDate ? String(data.paidDate) : today;
  if (!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(paidDate) || paidDate > today) throw fail('invalid-argument', 'تاريخ الدفع غير صحيح');
  if (typeof data.amount !== 'number' || !Number.isFinite(data.amount)) throw fail('invalid-argument', 'المبلغ مطلوب');
  return db.runTransaction(async (tx) => {
    const { student } = await txStudent(tx, db, target.studentId);
    const ref = db.collection('subscriptions').doc(target.chargeId);
    const [snap, counter] = await getMany(tx, [ref, counterRef(db, student.teacherId)]);
    let charge = chargeOrNew(snap, target, student);
    if (charge.status === 'PAID') throw fail('already-exists', 'الاشتراك ده مدفوع بالفعل');
    charge = { ...charge, ...withDiscount(charge, data.discount ?? charge.discount, data.discountReason ?? charge.discountReason) };
    if (round2(data.amount) !== charge.amount) {
      throw fail('invalid-argument', `لا يوجد دفع جزئي: المبلغ المطلوب ${charge.amount} ${charge.currency} بالكامل`);
    }
    const paid = writePayment(tx, db, { ref, chargeId: target.chargeId, charge, student, counter, method, paidDate, uid, role, notes: cleanText(data.notes, 400) });
    return {
      ok: true,
      chargeId: target.chargeId,
      ...paid,
      originalAmount: charge.originalAmount,
      discount: charge.discount,
      discountReason: charge.discountReason,
      amount: charge.amount,
      method,
      paidDate,
    };
  });
}

/** The cancelled payment and receipt stay on file, and the charge it paid is owed again. */
function writeCancel(tx, db, { paymentRef, p, cSnap, reason, uid, role, chargeExtra = {} }) {
  const cancel = { status: 'CANCELLED', cancelReason: reason, cancelledByUid: uid, cancelledAt: FieldValue.serverTimestamp() };
  tx.update(paymentRef, cancel);
  tx.update(db.collection('tuition_receipts').doc(p.receiptNumber), cancel);
  if (cSnap.exists && cSnap.data().paymentId === paymentRef.id) {
    tx.update(cSnap.ref, {
      status: 'UNPAID', paidAmount: cSnap.data().priorPaid || 0, paymentMethod: null, paidDateLabel: null, paymentId: null, receiptNumber: null, ...chargeExtra, updatedAt: FieldValue.serverTimestamp(),
    });
  }
  summaryPaid(tx, db, p.teacherId, p.monthKey, -p.amount);
  ACT.logIn(tx, db, { teacherId: p.teacherId, type: 'PAYMENT_CANCELLED', studentId: p.studentId, studentName: p.studentName, details: `${p.amount} ${p.currency} - ${p.receiptNumber} - السبب: ${reason}`, actorUid: uid, actorRole: role });
}

/** Cancels a wrong payment. The payment and its receipt stay on file as CANCELLED; the charge is unpaid again. */
async function cancelPayment(db, uid, data = {}) {
  const paymentId = String(data.paymentId || '');
  if (!isId(paymentId)) throw fail('invalid-argument', 'معرّف الدفعة غير صالح');
  const reason = cleanText(data.reason, 300);
  if (reason.length < 3) throw fail('invalid-argument', 'اكتب سبب إلغاء الدفعة');
  const ref = db.collection('tuition_payments').doc(paymentId);
  const peek = await ref.get();
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!peek.exists) throw fail('not-found', 'الدفعة غير موجودة');
  const role = await authorize(db, uid, peek.data().teacherId, 'canManageSubscriptions');
  return db.runTransaction(async (tx) => {
    const p = (await tx.get(ref)).data();
    if (p.status !== 'ACTIVE') throw fail('failed-precondition', 'الدفعة ملغية بالفعل');
    const cRef = db.collection('subscriptions').doc(p.chargeId);
    const cSnap = await tx.get(cRef);
    const chargeExtra = p.manualPaymentId ? { manualPayment: { id: p.manualPaymentId, status: 'rejected', reason } } : {};
    writeCancel(tx, db, { paymentRef: ref, p, cSnap, reason, uid, role, chargeExtra });
    // the student sent a receipt for it: they see why it no longer counts, and can send another one
    if (p.manualPaymentId) {
      const mRef = db.collection('manual_payments').doc(p.manualPaymentId);
      const at = FieldValue.serverTimestamp();
      tx.update(mRef, { status: 'rejected', rejectReason: reason, needsReview: false, reviewedBy: uid, reviewedByRole: role, reviewedAt: at, updatedAt: at });
      tx.create(mRef.collection('events').doc(), { from: 'confirmed', to: 'rejected', reason, actorUid: uid, actorRole: role, at });
    }
    return { ok: true, chargeId: p.chargeId, receiptNumber: p.receiptNumber };
  });
}

// ---------- keeping records complete, whoever wrote them ----------

/** Issues this month's charge once. Free records owe nothing. */
async function issueCharge(db, studentId, student, monthKey = currentMonthKey()) {
  if (!(Number(student.monthlyFee) > 0)) return false;
  try {
    await chargeRef(db, studentId, monthKey).create(chargeDoc(studentId, student, monthKey));
    return true;
  } catch (e) {
    if (e?.code === 6) return false; // already issued
    throw e;
  }
}

const sameList = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);

/**
 * Runs after every write of a student record. Records arrive from the teacher form, the Excel import, the directory
 * and older clients; this makes their groups, memberships and first charge exist, and is a no-op when they already do.
 */
async function reconcileStudent(db, studentId, before, after) {
  const wasLive = Boolean(before && before.isDeleted !== true);
  const live = Boolean(after && after.isDeleted !== true);
  if (!live) {
    if (!wasLive) return { skipped: true };
    const open = await db.collection('group_memberships').where('studentId', '==', studentId).where('status', '==', 'ACTIVE').get();
    const batch = db.batch();
    open.forEach((d) => batch.update(d.ref, { status: 'ENDED', leftAt: FieldValue.serverTimestamp(), endReason: 'STUDENT_REMOVED', updatedAt: FieldValue.serverTimestamp() }));
    if (!open.empty) await batch.commit();
    return { ended: open.size };
  }

  const complete = Array.isArray(after.groupNames) && Array.isArray(after.groupIds);
  const consistent = complete && after.groupName === (after.groupNames[0] || NO_GROUP);
  const groupsChanged = !wasLive || !consistent || !sameList(before.groupNames, after.groupNames);
  let carded = false;
  if (groupsChanged) {
    await db.runTransaction(async (tx) => {
      const sRef = db.collection('students').doc(studentId);
      const [sSnap, openSnap] = await Promise.all([
        tx.get(sRef),
        tx.get(db.collection('group_memberships').where('studentId', '==', studentId).where('status', '==', 'ACTIVE')),
      ]);
      const s = sSnap.data();
      if (!sSnap.exists || s.isDeleted === true) return;
      let groups = groupsOf(s);
      // an older client moved the student by changing `groupName` alone: that is a transfer of the first group
      if (Array.isArray(s.groupNames) && s.groupName !== (s.groupNames[0] || NO_GROUP)) {
        const name = cleanGroupName(s.groupName);
        const rest = groups.slice(1).filter((g) => g.name !== name);
        groups = name && name !== NO_GROUP ? [{ id: groupIdFor(s.teacherId, name), name }, ...rest] : rest;
      }
      const wanted = new Set(groups.map((g) => g.id));
      const snaps = await getMany(tx, groups.flatMap((g) => [groupRef(db, g.id), memberRef(db, studentId, g.id)]));
      groups.forEach((group, i) => {
        writeGroup(tx, snaps[i * 2].ref, snaps[i * 2], s.teacherId, group.name);
        writeJoin(tx, snaps[i * 2 + 1].ref, snaps[i * 2 + 1], { teacherId: s.teacherId, studentId, studentName: s.fullName, group });
      });
      openSnap.forEach((d) => {
        if (!wanted.has(d.data().groupId)) writeLeave(tx, d.ref, d, 'TRANSFERRED');
      });
      const fields = groupFields(groups);
      // a new record without a link gets its permanent card number in the same write; a linked one may already have a number
      const newCard = !s.cardId && !CARDS.isLinked(s);
      if (newCard || s.groupName !== fields.groupName || !sameList(s.groupNames, fields.groupNames) || !sameList(s.groupIds, fields.groupIds)) {
        tx.update(sRef, newCard ? { ...fields, ...CARDS.ownCard(studentId) } : fields);
      }
      if (newCard) carded = true;
    });
  }
  if (!carded || CARDS.isLinked(after)) await CARDS.followCard(db, studentId, before, after);

  // a stopped student who comes back owes the current month, once
  if (after.status !== 'INACTIVE' && (!wasLive || before.status === 'INACTIVE')) {
    await issueCharge(db, studentId, after);
  } else if (wasLive && Number(before.monthlyFee) !== Number(after.monthlyFee)) {
    await followFee(db, studentId);
  }
  return { groupsChanged };
}

/** A record whose fee was edited directly (older clients, the admin panel) settles like setMonthlyFee(). */
async function followFee(db, studentId) {
  const student = await db.runTransaction(async (tx) => {
    const [sSnap, snap] = await getMany(tx, [db.collection('students').doc(studentId), chargeRef(db, studentId, currentMonthKey())]);
    writeFeeOnCharge(tx, snap, round2(sSnap.data().monthlyFee));
    return sSnap.data();
  });
  // a stopped student owes nothing new; the charge is issued when they come back
  if (student.status !== 'INACTIVE') await issueCharge(db, studentId, student);
}

/** First day of the month: one unpaid charge per active student of every active workspace. Safe to run again. */
async function issueMonthlyCharges(db, monthKey = currentMonthKey()) {
  let issued = 0;
  const workspaces = await db.collection('teacher_workspaces').where('status', '==', 'ACTIVE').select('ownerUid').get();
  for (const ws of workspaces.docs) {
    const teacherId = ws.data().ownerUid;
    if (!teacherId) continue;
    const students = await db.collection('students').where('teacherId', '==', teacherId).get();
    const live = students.docs.filter((d) => d.data().isDeleted !== true && d.data().status !== 'INACTIVE');
    for (let i = 0; i < live.length; i += 50) {
      const done = await Promise.all(live.slice(i, i + 50).map((d) => issueCharge(db, d.id, d.data(), monthKey)));
      issued += done.filter(Boolean).length;
    }
  }
  return { monthKey, issued };
}

/**
 * Paid once a month per teacher: it opens the lessons of all the student's groups with this teacher. A receipt the
 * student sent opens them too while it waits for review (manualPayments.js); a rejected one closes them at once.
 * A student with a fee of 0 has no charge to pay, so nothing is locked for them.
 */
async function hasAccessFor(db, studentId, monthKey) {
  const snap = await chargeRef(db, studentId, monthKey).get();
  if (snap.exists) {
    const c = snap.data();
    return c.status === 'PAID' || c.manualPayment?.status === 'pending_review' || Number(c.amount) === 0;
  }
  const student = await db.collection('students').doc(studentId).get();
  return student.exists && Number(student.data().monthlyFee) === 0;
}

/**
 * Deletes a student record for the teacher. The history stays; who did it and when is logged, and a student who was
 * active this month is still counted in the month (activeStudents.js).
 */
async function removeStudent(db, uid, data = {}) {
  const studentId = String(data.studentId || '');
  const { role } = await loadStudentFor(db, uid, studentId, 'canManageStudents');
  return db.runTransaction(async (tx) => {
    const { ref, student } = await txStudent(tx, db, studentId);
    const live = student.status !== 'INACTIVE';
    const ws = live ? await tx.get(workspaceQuery(db, student.teacherId)) : null;
    const at = FieldValue.serverTimestamp();
    tx.update(ref, { isDeleted: true, deletedAt: at, deletedByUid: uid, status: 'INACTIVE', statusChangedAt: at, updatedAt: at });
    // a stopped student left these totals when they stopped
    if (live) writeActiveCount(tx, db, { teacherId: student.teacherId, studentId, fee: student.monthlyFee, ws, delta: -1 });
    ACT.logIn(tx, db, { teacherId: student.teacherId, type: 'STUDENT_REMOVED', studentId, studentName: student.fullName, details: 'السجل القديم محفوظ', actorUid: uid, actorRole: role });
    return { ok: true };
  });
}

/** attendance/{studentId}_{dateKey}_{groupId}, and the entry key inside attendance_sessions: {studentId}_{groupId}. */
const attendanceId = (studentId, dateKey, groupId) => `${studentId}_${dateKey}${groupId ? `_${groupId}` : ''}`;
const sessionKey = (studentId, groupId) => `${studentId}${groupId ? `_${groupId}` : ''}`;

module.exports = {
  attendanceId, sessionKey, getMany,
  NO_GROUP, fail, round2, cairoDateKey, currentMonthKey, isMonthKey, isId, arabicMonthLabel, cleanGroupName, groupIdFor, groupsOf, groupNamesOf, groupFields,
  authorize, managesLessons, managesRequests, groupRef, memberRef, chargeRef, counterRef, writeGroup, writeJoin, writePayment, chargeDoc, countsForStudent, settlePartPaid, writeFeeOnCharge, bumpExpectedFee, writeActiveCount, workspaceQuery,
  assertGroupRoom, createGroup, addStudentToGroup, removeStudentFromGroup, transferStudentGroup,
  setStudentStatus, setMonthlyFee, setChargeDiscount, payCharge, cancelPayment,
  issueCharge, reconcileStudent, issueMonthlyCharges, hasAccessFor, removeStudent,
  loadStudentFor, txStudent, resolveChargeId, chargeOrNew, writeCancel, cleanText,
};
