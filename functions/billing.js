'use strict';
/**
 * The platform's monthly bill to a teacher: 10 EGP per ACTIVE student (activeStudents.js), first 30 days free.
 *
 *   billing_snapshots/{teacherId}_{monthKey}              who was counted and why; created once, never changed
 *   billing_invoices/{teacherId}_{monthKey}               FREE | OPEN | PAID
 *       events/{id}                                       every change to the invoice and who made it
 *   billing_disputes/{teacherId}_{monthKey}_{studentId}   OPEN | ACCEPTED | REJECTED
 *   billing_alerts/{teacherId}_{monthKey}_{kind}          OPEN | SEEN, for the admin
 *
 * Server only. A paid invoice also becomes a `platform_payments` document, which the admin's reports already read.
 */
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const ENR = require('./enrollment');
const NOTIFY = require('./staffNotifications');
const { inboxActor } = require('./inbox');

const { fail, cleanText } = ENR;
const PRICE_PER_STUDENT = 10;
const FREE_DAYS = 30;
const DISPUTE_DAYS = 3;
const DAY = 86_400_000;
const CURRENCY = 'ج.م';

/** Removing 5 students, or a fifth of the list, in the last 5 days of a month. */
const REMOVALS = { lastDays: 5, count: 5, share: 0.2 };
/** Active students above the ones who paid: at least 5 more, and at least 30% more. */
const UNPAID_GAP = { count: 5, ratio: 1.3 };

const previousMonth = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
};
const nextMonth = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
/** The moment a Cairo day begins, whatever the summer time. */
function cairoMidnight(dateKey) {
  const utc = Date.parse(`${dateKey}T00:00:00Z`);
  for (const hours of [3, 2]) if (ENR.cairoDateKey(new Date(utc - hours * 3_600_000)) === dateKey && ENR.cairoDateKey(new Date(utc - hours * 3_600_000 - 1)) !== dateKey) return utc - hours * 3_600_000;
  return utc - 2 * 3_600_000;
}

/** MUST match isFreeMonth() in web-admin/src/admin/BillingPage.tsx: the month starts within 30 days of the workspace. */
const isFreeMonth = (createdMs, monthKey) => Boolean(createdMs) && cairoMidnight(`${monthKey}-01`) < createdMs + FREE_DAYS * DAY;
const isDemo = (w) => w.isDemo === true || String(w.teacherName || '').includes('تجريبي');

const invoiceId = (teacherId, monthKey) => `${teacherId}_${monthKey}`;
const invoiceRef = (db, id) => db.collection('billing_invoices').doc(id);
const snapshotRef = (db, id) => db.collection('billing_snapshots').doc(id);
const eventOn = (tx, ref, e) => tx.create(ref.collection('events').doc(), { reason: null, studentId: null, ...e, at: FieldValue.serverTimestamp() });

// ---------- closing a month ----------

/** One teacher's month: the counted students and the invoice, both created once. Running it again changes nothing. */
async function closeTeacherMonth(db, teacherId, workspace, monthKey, nowMs) {
  const id = invoiceId(teacherId, monthKey);
  if ((await snapshotRef(db, id).get()).exists) return { created: false };
  const activity = await db.collection('student_activity').where('teacherId', '==', teacherId).where('monthKey', '==', monthKey).get();
  // about 150 bytes a student: one document holds around 6,000 students of one teacher
  const students = activity.docs
    .map((d) => ({ studentId: d.data().studentId, studentName: d.data().studentName || '', reasons: Object.keys(d.data().reasons || {}) }))
    .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
  const count = students.length;
  if (!count) return { created: false, count };
  const free = isFreeMonth(workspace.createdAt?.toMillis?.(), monthKey);
  const amount = free ? 0 : count * PRICE_PER_STUDENT;
  const base = { teacherId, teacherName: workspace.teacherName || '', workspaceCode: workspace.workspaceCode || '', monthKey, monthLabel: ENR.arabicMonthLabel(monthKey) };
  const at = FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.create(snapshotRef(db, id), { ...base, activeCount: count, students, createdAt: at });
  batch.create(invoiceRef(db, id), {
    ...base,
    invoiceNo: `C-${monthKey}-${teacherId.slice(0, 6).toUpperCase()}`,
    pricePerStudent: PRICE_PER_STUDENT,
    activeCount: count,
    removedCount: 0,
    billedCount: count,
    amount,
    currency: CURRENCY,
    free,
    status: free ? 'FREE' : 'OPEN',
    openDisputes: 0,
    disputeUntil: Timestamp.fromMillis(nowMs + DISPUTE_DAYS * DAY),
    paidAt: null,
    createdAt: Timestamp.fromMillis(nowMs),
    updatedAt: at,
  });
  batch.create(invoiceRef(db, id).collection('events').doc(), { type: 'ISSUED', reason: null, studentId: null, actorUid: null, actorRole: 'SYSTEM', amount, at });
  // the live number becomes the final one, including entries stored in the minutes before this ran
  batch.set(db.collection('active_counts').doc(id), { teacherId, monthKey, activeCount: count, final: true, updatedAt: at }, { merge: true });
  try {
    await batch.commit();
  } catch (e) {
    if (e?.code === 6) return { created: false };
    throw e;
  }
  return { created: true, count, amount, free };
}

async function raiseAlert(db, { teacherId, teacherName, monthKey, kind, details, numbers }) {
  await db
    .collection('billing_alerts')
    .doc(`${teacherId}_${monthKey}_${kind}`)
    .create({ teacherId, teacherName: teacherName || '', monthKey, kind, details, numbers, status: 'OPEN', createdAt: FieldValue.serverTimestamp() })
    .catch((e) => {
      if (e?.code !== 6) throw e; // already raised
    });
}

/** Students of one teacher whose month is paid, by any method, or has a receipt under review. */
async function payingStudents(db, teacherId, monthKey) {
  const charges = db.collection('subscriptions').where('teacherId', '==', teacherId).where('monthKey', '==', monthKey);
  const [paid, pending] = await Promise.all([
    charges.where('status', '==', 'PAID').count().get(),
    charges.where('manualPayment.status', '==', 'pending_review').count().get(),
  ]);
  return paid.data().count + pending.data().count;
}

async function checkTeacher(db, teacherId, teacherName, monthKey, activeCount) {
  const [paying, settings] = await Promise.all([payingStudents(db, teacherId, monthKey), db.collection('teacher_payment_settings').doc(teacherId).get()]);
  if (activeCount - paying >= UNPAID_GAP.count && activeCount >= paying * UNPAID_GAP.ratio) {
    await raiseAlert(db, { teacherId, teacherName, monthKey, kind: 'ACTIVITY_OVER_PAYMENTS', details: `${activeCount} طالب نشط، و${paying} بس دفعوا`, numbers: { active: activeCount, paying } });
  }
  if (!settings.exists) {
    await raiseAlert(db, { teacherId, teacherName, monthKey, kind: 'NO_PAYMENT_SETTINGS', details: `${activeCount} طالب نشط من غير طرق استلام دفع`, numbers: { active: activeCount } });
  }
}

/** Teachers who deleted or stopped many students just before the month closed. */
async function checkRemovals(db, monthKey) {
  const end = cairoMidnight(`${nextMonth(monthKey)}-01`);
  const start = cairoMidnight(ENR.cairoDateKey(new Date(end - REMOVALS.lastDays * DAY + 6 * 3_600_000)));
  const snap = await db
    .collection('activity_log')
    .where('type', 'in', ['STUDENT_REMOVED', 'STUDENT_STOPPED'])
    .where('createdAt', '>=', Timestamp.fromMillis(start))
    .where('createdAt', '<', Timestamp.fromMillis(end))
    .get();
  const byTeacher = new Map();
  snap.docs.forEach((d) => {
    const { teacherId, studentId } = d.data();
    if (!byTeacher.has(teacherId)) byTeacher.set(teacherId, new Set());
    byTeacher.get(teacherId).add(studentId);
  });
  for (const [teacherId, students] of byTeacher) {
    const removed = students.size;
    const [summary, ws] = await Promise.all([db.collection('workspace_summaries').doc(teacherId).get(), ENR.workspaceQuery(db, teacherId).get()]);
    if (ws.empty || isDemo(ws.docs[0].data())) continue;
    const before = Math.max(0, Number(summary.data()?.activeStudentsCount) || 0) + removed;
    if (removed < REMOVALS.count && removed < before * REMOVALS.share) continue;
    await raiseAlert(db, {
      teacherId, teacherName: ws.docs[0].data().teacherName, monthKey, kind: 'MASS_REMOVAL',
      details: `حذف أو إيقاف ${removed} من ${before} طالب في آخر ${REMOVALS.lastDays} أيام من الشهر`, numbers: { removed, before },
    });
  }
}

/** The 1st of the month: closes the month before. Safe to run again after a failure. */
async function closeMonth(db, { messaging } = {}, nowMs = Date.now(), monthKey = previousMonth(ENR.currentMonthKey(new Date(nowMs)))) {
  const counts = await db.collection('active_counts').where('monthKey', '==', monthKey).get();
  const result = { monthKey, invoices: 0, free: 0, amount: 0, failed: 0 };
  for (const c of counts.docs) {
    const { teacherId } = c.data();
    try {
      const ws = await ENR.workspaceQuery(db, teacherId).get();
      if (ws.empty || isDemo(ws.docs[0].data())) continue;
      const workspace = { workspaceCode: ws.docs[0].id, ...ws.docs[0].data() };
      const closed = await closeTeacherMonth(db, teacherId, workspace, monthKey, nowMs);
      const active = closed.count ?? (Number(c.data().activeCount) || 0);
      if (active > 0) await checkTeacher(db, teacherId, workspace.teacherName, monthKey, active);
      if (!closed.created) continue;
      result.invoices += 1;
      result.free += closed.free ? 1 : 0;
      result.amount += closed.amount;
      await NOTIFY.notifyTeacher(db, { messaging }, teacherId, {
        title: `كشف شهر ${ENR.arabicMonthLabel(monthKey)}`,
        url: '/money/platform-bill',
        body: closed.free ? `${closed.count} طالب نشط - فترة مجانية` : `${closed.count} طالب نشط - ${closed.amount} ${CURRENCY}. عندك ${DISPUTE_DAYS} أيام للاعتراض`,
      }, nowMs);
    } catch (e) {
      result.failed += 1;
      console.error('month not closed', teacherId, e?.code || e?.message);
    }
  }
  await checkRemovals(db, monthKey);
  if (result.failed) throw Object.assign(new Error('some teachers were not closed'), { result }); // the scheduler runs it again
  return result;
}

// ---------- disputes ----------

/** The teacher says a listed student should not have been counted. Three days, one dispute per student. */
async function openBillingDispute(db, uid, data = {}, nowMs = Date.now()) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const { monthKey, studentId } = data;
  if (!ENR.isMonthKey(monthKey) || !ENR.isId(studentId)) throw fail('invalid-argument', 'بيانات الاعتراض غير مكتملة');
  const reason = cleanText(data.reason, 400);
  if (reason.length < 5) throw fail('invalid-argument', 'اكتب سبب الاعتراض');
  const id = invoiceId(uid, monthKey);
  const ref = invoiceRef(db, id);
  const dispute = db.collection('billing_disputes').doc(`${id}_${studentId}`);
  return db.runTransaction(async (tx) => {
    const [inv, snap, old] = await ENR.getMany(tx, [ref, snapshotRef(db, id), dispute]);
    if (!inv.exists || !snap.exists) throw fail('not-found', 'الفاتورة غير موجودة');
    const i = inv.data();
    if (i.status !== 'OPEN') throw fail('failed-precondition', i.status === 'FREE' ? 'الشهر ده مجاني' : 'الفاتورة مدفوعة بالفعل');
    if (i.disputeUntil.toMillis() < nowMs) throw fail('failed-precondition', `مدة الاعتراض (${DISPUTE_DAYS} أيام) خلصت`);
    if (old.exists) throw fail('already-exists', 'اعترضت على الطالب ده قبل كده');
    const student = snap.data().students.find((s) => s.studentId === studentId);
    if (!student) throw fail('not-found', 'الطالب مش في كشف الشهر ده');
    const at = FieldValue.serverTimestamp();
    tx.create(dispute, {
      invoiceId: id, teacherId: uid, teacherName: i.teacherName, monthKey, studentId, studentName: student.studentName, reasons: student.reasons,
      reason, status: 'OPEN', resolutionNote: null, resolvedBy: null, resolvedAt: null, createdAt: at,
    });
    tx.update(ref, { openDisputes: FieldValue.increment(1), updatedAt: at });
    eventOn(tx, ref, { type: 'DISPUTE_OPENED', studentId, reason, actorUid: uid, actorRole: 'TEACHER' });
    return { ok: true };
  });
}

async function billingAdmin(db, uid) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const agent = await inboxActor(db, uid, ['canManageBilling']);
  if (!agent) throw fail('permission-denied', 'ليس لديك صلاحية الحسابات');
  return agent;
}

/** ACCEPTED takes the student off the invoice; the snapshot itself never changes. */
async function resolveBillingDispute(db, uid, data = {}) {
  await billingAdmin(db, uid);
  const id = String(data.disputeId || '');
  if (!ENR.isId(id)) throw fail('invalid-argument', 'معرّف الاعتراض غير صالح');
  if (typeof data.accept !== 'boolean') throw fail('invalid-argument', 'اختر قبول أو رفض');
  const note = cleanText(data.note, 400);
  if (note.length < 3) throw fail('invalid-argument', 'اكتب سبب القرار');
  const ref = db.collection('billing_disputes').doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail('not-found', 'الاعتراض غير موجود');
    const d = snap.data();
    if (d.status !== 'OPEN') throw fail('failed-precondition', 'الاعتراض ده اتحسم بالفعل');
    const iRef = invoiceRef(db, d.invoiceId);
    const i = (await tx.get(iRef)).data();
    const at = FieldValue.serverTimestamp();
    if (data.accept && i.status !== 'OPEN') throw fail('failed-precondition', 'الفاتورة اتدفعت، مينفعش تتعدل');
    const billedCount = i.billedCount - (data.accept ? 1 : 0);
    const amount = billedCount * i.pricePerStudent;
    tx.update(ref, { status: data.accept ? 'ACCEPTED' : 'REJECTED', resolutionNote: note, resolvedBy: uid, resolvedAt: at });
    tx.update(iRef, { openDisputes: FieldValue.increment(-1), ...(data.accept ? { billedCount, removedCount: i.activeCount - billedCount, amount } : {}), updatedAt: at });
    eventOn(tx, iRef, { type: data.accept ? 'DISPUTE_ACCEPTED' : 'DISPUTE_REJECTED', studentId: d.studentId, reason: note, actorUid: uid, actorRole: 'ADMIN', amount: data.accept ? amount : i.amount });
    return { ok: true, billedCount, amount: data.accept ? amount : i.amount };
  });
}

/** The teacher paid the platform. */
async function markInvoicePaid(db, uid, data = {}) {
  await billingAdmin(db, uid);
  const id = String(data.invoiceId || '');
  const method = String(data.method || '');
  if (!ENR.isId(id)) throw fail('invalid-argument', 'معرّف الفاتورة غير صالح');
  if (!['CASH', 'WALLET', 'TRANSFER'].includes(method)) throw fail('invalid-argument', 'اختر طريقة الدفع');
  const ref = invoiceRef(db, id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw fail('not-found', 'الفاتورة غير موجودة');
    const i = snap.data();
    if (i.status !== 'OPEN') throw fail('failed-precondition', i.status === 'PAID' ? 'الفاتورة مدفوعة بالفعل' : 'الشهر ده مجاني');
    if (i.openDisputes > 0) throw fail('failed-precondition', 'فيه اعتراضات لسه مفتوحة على الفاتورة');
    const at = FieldValue.serverTimestamp();
    tx.update(ref, { status: 'PAID', paidAt: at, paidMethod: method, updatedAt: at });
    eventOn(tx, ref, { type: 'PAID', reason: cleanText(data.note, 200) || null, actorUid: uid, actorRole: 'ADMIN', amount: i.amount });
    tx.create(db.collection('platform_payments').doc(`inv_${id}`), {
      invoiceNo: i.invoiceNo, workspaceCode: i.workspaceCode, teacherName: i.teacherName, planId: 'active_students', planName: `طلاب نشطين - ${i.monthLabel}`,
      amount: i.amount, currency: i.currency, method, notes: `${i.billedCount} طالب نشط`, recordedByUid: uid, createdAt: at,
    });
    return { ok: true };
  });
}

async function markBillingAlertSeen(db, uid, data = {}) {
  await billingAdmin(db, uid);
  const id = String(data.alertId || '');
  if (!ENR.isId(id)) throw fail('invalid-argument', 'معرّف التنبيه غير صالح');
  const ref = db.collection('billing_alerts').doc(id);
  if (!(await ref.get()).exists) throw fail('not-found', 'التنبيه غير موجود');
  await ref.update({ status: 'SEEN', seenBy: uid, seenAt: FieldValue.serverTimestamp() });
  return { ok: true };
}

module.exports = {
  PRICE_PER_STUDENT, previousMonth, cairoMidnight, isFreeMonth, invoiceId,
  closeMonth, openBillingDispute, resolveBillingDispute, markInvoicePaid, markBillingAlertSeen,
};
