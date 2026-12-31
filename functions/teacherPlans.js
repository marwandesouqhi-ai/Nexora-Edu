'use strict';
/**
 * New teachers and their plans (docs/SUBSCRIPTIONS.md, sections 2 to 4). The server alone sets the trial, `verified`,
 * the status and the plan fields: firestore.rules refuses all of them from a teacher.
 *
 *   teacher_trials/{uid}              one for each account, for the support queue. Admin only.
 *   plan_payment_references/{hash}    a payment reference is accepted once.
 *   admin_audit/{id}                  what an admin did to a teacher's account.
 */
const crypto = require('crypto');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const P = require('./plan');

const DAY = 86_400_000;
const TRIAL = { days: 7, students: 100, id: 'trial', name: 'تجربة مجانية' };
const MONTH_DAYS = 30;
/** `payg` and `center` are not decided yet: they cannot be recorded. */
const SELLABLE = ['plus_100', 'plus_250', 'premium_500'];
const FEATURES = ['whatsappAlerts', 'qrAttendance', 'nfcAttendance', 'examsModule', 'financialReports', 'multiTeacher'];
const PHONE = /^01[0125][0-9]{8}$/;

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

const clean = (v, max) => String(v ?? '').trim().slice(0, max);

function workspaceCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return `TCH-${Array.from({ length: 10 }, () => alphabet[crypto.randomInt(alphabet.length)]).join('')}`;
}

async function hasPermission(db, uid, perm) {
  if (!uid) return false;
  if ((await db.collection('platform_owners').doc(uid).get()).exists) return true;
  const user = await db.collection('users').doc(uid).get();
  if (user.data()?.accountMode === 'PLATFORM_OWNER') return true;
  const member = (await db.collection('admin_team').doc(uid).get()).data();
  return member?.active === true && member.permissions?.[perm] === true;
}

/**
 * Turns the parked sign-up of a confirmed address into a teacher account with a 7-day trial. The client sends only its
 * device id: the plan, its length and its limit are decided here.
 */
async function createTeacherWorkspace(db, auth, data = {}, now = Date.now()) {
  const uid = auth?.uid;
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (auth.token?.email_verified !== true) throw fail('failed-precondition', 'أكّد بريدك الإلكتروني الأول');
  const deviceId = /^[a-f0-9]{24}$/.test(String(data.deviceId)) ? String(data.deviceId) : null;

  const userRef = db.collection('users').doc(uid);
  const pendingRef = db.collection('pending_teacher_signups').doc(uid);
  const trialRef = db.collection('teacher_trials').doc(uid);
  const code = workspaceCode();
  const wsRef = db.collection('teacher_workspaces').doc(code);
  const owned = db.collection('teacher_workspaces').where('ownerUid', '==', uid).limit(1);

  return db.runTransaction(async (tx) => {
    const [userSnap, pendingSnap, trialSnap, ownedSnap, codeSnap] = [
      await tx.get(userRef), await tx.get(pendingRef), await tx.get(trialRef), await tx.get(owned), await tx.get(wsRef),
    ];
    // A second call, or a second tap, finds the account it already made.
    if (!ownedSnap.empty) return { ok: true, already: true, workspaceCode: ownedSnap.docs[0].id };
    const mode = userSnap.data()?.accountMode;
    if (mode && mode !== 'TEACHER') throw fail('failed-precondition', 'البريد ده عليه حساب تاني. استخدم بريد مختلف');
    if (trialSnap.exists) throw fail('failed-precondition', 'التجربة المجانية مرة واحدة لكل حساب. كلّم الدعم');
    if (!pendingSnap.exists) throw fail('failed-precondition', 'ابدأ التسجيل من الأول');
    if (codeSnap.exists) throw fail('failed-precondition', 'جرّب تاني');

    const form = pendingSnap.data();
    const name = clean(form.displayName, 80);
    const subject = clean(form.subject, 80);
    const phone = clean(form.phone, 30);
    if (!name || !subject) throw fail('invalid-argument', 'الاسم والمادة مطلوبين');
    if (!PHONE.test(phone)) throw fail('invalid-argument', 'رقم الموبايل لازم 11 رقم مصري');

    // Marked for support to decide; never refused for it.
    const samePhone = await tx.get(db.collection('teacher_workspaces').where('teacherPhone', '==', phone).limit(1));
    const sameDevice = deviceId ? await tx.get(db.collection('teacher_trials').where('deviceId', '==', deviceId).limit(1)) : null;

    const at = Timestamp.fromMillis(now);
    const expires = Timestamp.fromMillis(now + TRIAL.days * DAY);
    const stage = clean(form.educationalStage, 80);
    const extra = {};
    for (const [key, max] of [['governorate', 60], ['city', 60]]) {
      if (clean(form[key], max)) extra[key] = clean(form[key], max);
    }
    const workplace = clean(form.workplace, 80);

    tx.set(userRef, {
      userId: uid,
      displayName: name,
      email: String(auth.token.email || form.email || '').toLowerCase(),
      accountMode: 'TEACHER',
      webPortalAllowed: true,
      subject,
      educationalStage: stage,
      phone,
      ...extra,
      workspaceCode: code,
      createdAt: at,
      updatedAt: at,
    });
    tx.set(wsRef, {
      createdByUid: uid,
      ownerUid: uid,
      teacherName: name,
      subject,
      educationalStage: stage,
      teacherPhone: phone,
      workspaceCode: code,
      status: 'ACTIVE',
      verified: false,
      planId: TRIAL.id,
      planName: TRIAL.name,
      planMaxStudents: TRIAL.students,
      planMaxAssistants: null,
      planFeatures: Object.fromEntries(FEATURES.map((f) => [f, true])),
      subscriptionStatus: 'active',
      planStartedAt: at,
      planExpiresAt: expires,
      ...extra,
      ...(workplace ? { workplace } : {}),
      studentsCount: 0,
      assistantsCount: 0,
      createdAt: at,
      updatedAt: at,
    });
    tx.create(trialRef, {
      teacherId: uid,
      workspaceCode: code,
      phone,
      deviceId,
      phoneUsedBefore: !samePhone.empty,
      deviceUsedBefore: Boolean(sameDevice && !sameDevice.empty),
      createdAt: at,
      expiresAt: expires,
    });
    tx.delete(pendingRef);
    return { ok: true, workspaceCode: code };
  });
}

/** The workspace the admin named, by its code or by the teacher's account id. */
async function workspaceRef(db, data) {
  const code = clean(data.workspaceCode, 24);
  if (/^[A-Z0-9-]{4,20}$/.test(code)) {
    const snap = await db.collection('teacher_workspaces').doc(code).get();
    if (snap.exists) return snap.ref;
  }
  const teacherId = clean(data.teacherId, 128);
  if (teacherId) {
    const found = await db.collection('teacher_workspaces').where('ownerUid', '==', teacherId).limit(1).get();
    if (!found.empty) return found.docs[0].ref;
  }
  throw fail('not-found', 'المدرس غير موجود');
}

const auditEntry = (db, tx, entry, now) => tx.create(db.collection('admin_audit').doc(), { ...entry, createdAt: Timestamp.fromMillis(now) });

/** After the call: confirm the teacher, suspend the account with a reason, or reopen it. Nothing is deleted. */
async function verifyTeacher(db, uid, data = {}, now = Date.now()) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!(await hasPermission(db, uid, 'canManageTeachers'))) throw fail('permission-denied', 'ليس لديك صلاحية لهذا الإجراء');
  const action = String(data.action || '');
  if (!['confirm', 'suspend', 'reopen'].includes(action)) throw fail('invalid-argument', 'الإجراء غير معروف');
  const reason = clean(data.reason, 500);
  if (action === 'suspend' && reason.length < 3) throw fail('invalid-argument', 'اكتب سبب الإيقاف');
  const ref = await workspaceRef(db, data);

  return db.runTransaction(async (tx) => {
    const ws = (await tx.get(ref)).data();
    const teacherId = ws.ownerUid || null;
    const publicRef = teacherId ? db.collection('public_teachers').doc(teacherId) : null;
    const trialRef = teacherId ? db.collection('teacher_trials').doc(teacherId) : null;
    const publicSnap = publicRef ? await tx.get(publicRef) : null;
    const trialSnap = trialRef ? await tx.get(trialRef) : null;
    const at = Timestamp.fromMillis(now);
    const patch = { updatedAt: at };

    if (action === 'confirm') {
      Object.assign(patch, { verified: true, verifiedAt: at, verifiedByUid: uid });
    } else if (action === 'suspend') {
      Object.assign(patch, { status: 'SUSPENDED', suspendReason: reason, suspendedAt: at, suspendedByUid: uid });
      // Off the public directory while suspended; marketplaceOnTeacherWritten hides the offerings.
      if (publicSnap?.exists && publicSnap.data().listingStatus === 'PUBLISHED') {
        tx.update(publicRef, { listingStatus: 'HIDDEN', isPubliclyVisible: false, updatedAt: FieldValue.serverTimestamp() });
        if (trialSnap?.exists) tx.update(trialRef, { wasListed: true });
      }
    } else {
      if (ws.status !== 'SUSPENDED') throw fail('failed-precondition', 'الحساب مش موقوف');
      Object.assign(patch, { status: 'ACTIVE', suspendReason: FieldValue.delete(), suspendedAt: FieldValue.delete(), suspendedByUid: FieldValue.delete() });
      if (publicSnap?.exists && trialSnap?.data()?.wasListed === true) {
        tx.update(publicRef, { listingStatus: 'PUBLISHED', isPubliclyVisible: true, updatedAt: FieldValue.serverTimestamp() });
        tx.update(trialRef, { wasListed: FieldValue.delete() });
      }
    }
    tx.update(ref, patch);
    auditEntry(db, tx, { action: `teacher.${action}`, actorUid: uid, teacherId, workspaceCode: ref.id, teacherName: ws.teacherName || '', reason: action === 'suspend' ? reason : null }, now);
    return { ok: true, workspaceCode: ref.id, verified: patch.verified ?? ws.verified ?? true, status: patch.status ?? ws.status };
  });
}

/** Names, limits and prices are the platform owner's, in `platform_settings/plans`. Nothing here holds a price. */
async function loadPlan(db, planId) {
  if (!SELLABLE.includes(planId)) throw fail('invalid-argument', 'الباقة غير متاحة');
  const plan = (await db.collection('platform_settings').doc('plans').get()).data()?.plans?.[planId];
  if (!plan || !plan.name || !(plan.students > 0) || !(plan.price > 0)) throw fail('failed-precondition', 'إعدادات الباقة ناقصة');
  return plan;
}

/**
 * Records money already received, and only that starts 30 days. Renewing early adds to the end, so no paid or trial
 * day is ever lost. There is no credit and no debt: the amount is the plan's price.
 */
async function recordPlanPayment(db, uid, data = {}, now = Date.now()) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  if (!(await hasPermission(db, uid, 'canManageBilling'))) throw fail('permission-denied', 'ليس لديك صلاحية لهذا الإجراء');
  const planId = String(data.planId || '');
  const plan = await loadPlan(db, planId);
  const amount = Number(data.amount);
  if (!Number.isFinite(amount) || amount !== plan.price) throw fail('invalid-argument', `المبلغ لازم يساوي سعر الباقة (${plan.price})`);
  const method = clean(data.method, 40).replace(/\s+/g, ' ');
  if (!method) throw fail('invalid-argument', 'اكتب طريقة الدفع');
  const reference = clean(data.reference, 80).replace(/\s+/g, ' ');
  if (reference.length < 3) throw fail('invalid-argument', 'اكتب رقم العملية');
  const referenceKey = `${method.toLowerCase()}|${reference.toLowerCase()}`;
  const referenceRef = db.collection('plan_payment_references').doc(crypto.createHash('sha256').update(referenceKey).digest('hex'));
  const ref = await workspaceRef(db, data);

  return db.runTransaction(async (tx) => {
    const ws = (await tx.get(ref)).data();
    if ((await tx.get(referenceRef)).exists) throw fail('already-exists', 'رقم العملية ده متسجل قبل كده');
    if (ws.verified === false) throw fail('failed-precondition', 'أكّد المدرس بعد المكالمة الأول');
    if (ws.status === 'SUSPENDED') throw fail('failed-precondition', 'الحساب موقوف. افتحه الأول');
    const students = (await tx.get(db.collection('students').where('teacherId', '==', ws.ownerUid))).docs.filter((d) => d.data().isDeleted !== true).length;
    if (students > plan.students) throw fail('failed-precondition', `عنده ${students} طالب، والباقة دي حدها ${plan.students}`);

    const current = P.millis(ws.planExpiresAt);
    const hasDaysLeft = current !== null && current > now;
    const isTrial = ['trial', 'starter'].includes(ws.planId);
    if (hasDaysLeft && !isTrial && typeof ws.planMaxStudents === 'number' && plan.students < ws.planMaxStudents) {
      throw fail('failed-precondition', `باقتك الحالية (${ws.planName || ws.planId}) لسه فيها أيام. مينفعش تنزل لباقة أقل (${plan.name}) قبل ما تخلص`);
    }
    const start = Math.max(now, current ?? now);
    const end = start + MONTH_DAYS * DAY;
    const at = Timestamp.fromMillis(now);
    tx.update(ref, {
      planId,
      planName: plan.name,
      planMaxStudents: plan.students,
      planStartedAt: at,
      planExpiresAt: Timestamp.fromMillis(end),
      subscriptionStatus: 'active',
      updatedAt: at,
    });
    const paymentRef = db.collection('platform_payments').doc();
    tx.create(paymentRef, {
      invoiceNo: `PLN-${now}-${paymentRef.id.slice(0, 5).toUpperCase()}`,
      workspaceCode: ref.id,
      teacherName: ws.teacherName || '',
      planId,
      planName: plan.name,
      amount,
      currency: 'EGP',
      method,
      reference,
      periodStart: Timestamp.fromMillis(start),
      periodEnd: Timestamp.fromMillis(end),
      notes: clean(data.notes, 300),
      recordedByUid: uid,
      createdAt: at,
    });
    tx.create(referenceRef, { method, reference, paymentId: paymentRef.id, workspaceCode: ref.id, createdAt: at });
    auditEntry(db, tx, { action: 'teacher.payment', actorUid: uid, teacherId: ws.ownerUid || null, workspaceCode: ref.id, teacherName: ws.teacherName || '', reason: null, planId, amount }, now);
    return { ok: true, paymentId: paymentRef.id, planId, planExpiresAt: end };
  });
}

module.exports = { TRIAL, SELLABLE, createTeacherWorkspace, verifyTeacher, recordPlanPayment };
