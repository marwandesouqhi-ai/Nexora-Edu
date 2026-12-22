// Phase 3: Firestore Security Rules Automated Audit Suite
// Runs against the ALREADY RUNNING Firestore Emulator (FIRESTORE_EMULATOR_HOST=127.0.0.1:8086)
// Uses isolated projectId 'nexora-rules-audit' so E2E emulator data is never touched.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
const past = (ms = 5000) => new Date(Date.now() - ms);
const future = (ms = 86400000) => new Date(Date.now() + ms);

let env;

const as = (uid, claims = {}) => env.authenticatedContext(uid, claims).firestore(DB);

const makeStudentDoc = (teacherId, extra = {}) => {
  const t = past();
  return {
    teacherId,
    teacherName: 'أستاذ',
    fullName: 'طالب اختباري',
    gradeLevel: 'الأول الثانوي',
    groupName: 'مجموعة أ',
    monthlyFee: 200,
    currency: 'ج.م',
    joinCode: 'STU-' + teacherId.toUpperCase() + '1',
    guardianCode: 'PAR-' + teacherId.toUpperCase() + '1',
    status: 'ACTIVE',
    createdAt: t,
    updatedAt: t,
    ...extra,
  };
};

const makeExamResultDoc = (teacherId, studentId, extra = {}) => {
  const t = past();
  return {
    teacherId,
    studentId,
    studentName: 'طالب اختباري',
    groupName: 'مجموعة أ',
    examTitle: 'اختبار الشهر',
    score: 18,
    maxScore: 20,
    examDateLabel: '2026-12-16',
    createdAt: t,
    updatedAt: t,
    ...extra,
  };
};

const makeExpenseDoc = (teacherId, extra = {}) => {
  const t = past();
  return {
    teacherId,
    monthKey: '2026-12',
    category: 'HALL_RENT',
    title: 'إيجار القاعة',
    amount: 500,
    currency: 'ج.م',
    expenseDateLabel: '2026-12-16',
    createdAt: t,
    updatedAt: t,
    ...extra,
  };
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-audit',
    firestore: {
      rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'),
      host: hp[0],
      port: Number(hp[1]),
    },
  });
});

after(async () => {
  if (env) await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

// ---------------------------------------------------------------------------
// Test 1 — IDOR (Cross-Teacher Isolation on students)
// ---------------------------------------------------------------------------
test('Test 1 — IDOR: T2 cannot get, list, update, or delete T1 student; T1 succeeds', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (s) => { await s.firestore(DB).collection('platform_owners').doc('OWN').set({ seeded: true }); });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('students').doc('S_T1').set(makeStudentDoc('T1'));
    await db.collection('students').doc('S_T1_DEL').set(makeStudentDoc('T1', { joinCode: 'STU-T1DEL', guardianCode: 'PAR-T1DEL' }));
  });

  const t1 = as('T1');
  const t2 = as('T2');

  // T2 (attacker) fails on get, list (both constrained and unconstrained), update, delete
  await assertFails(t2.collection('students').doc('S_T1').get());
  await assertFails(t2.collection('students').where('teacherId', '==', 'T1').get());
  await assertFails(t2.collection('students').get());
  await assertFails(t2.collection('students').doc('S_T1').update({ fullName: 'اختراق IDOR', updatedAt: past(1000) }));
  await assertFails(t2.collection('students').doc('S_T1').delete());

  // T1 (owner) succeeds on get, list, update, delete
  await assertSucceeds(t1.collection('students').doc('S_T1').get());
  await assertSucceeds(t1.collection('students').where('teacherId', '==', 'T1').get());
  await assertSucceeds(t1.collection('students').doc('S_T1').update({ fullName: 'اسم محدث', updatedAt: past(1000) }));
  await assertSucceeds(t1.collection('students').doc('S_T1_DEL').delete());
});

// ---------------------------------------------------------------------------
// Test 2 — Feature gating without plans (customFeatureOverrides is the only switch)
// ---------------------------------------------------------------------------
test('Test 2 — Feature gating: no plan blocks a feature; only customFeatureOverrides switches one off', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    // Free teacher T1. Plans are cancelled, so a leftover planFeatures map (all false) must not block anything.
    await db.collection('users').doc('T1').set({
      userId: 'T1', displayName: 'أحمد', accountMode: 'TEACHER', workspaceCode: 'WS-FREE', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-FREE').set({
      createdByUid: 'T1', ownerUid: 'T1', teacherName: 'أحمد', subject: 'رياضيات',
      workspaceCode: 'WS-FREE', status: 'ACTIVE', planId: 'free', planName: 'مجاني',
      planMaxStudents: null, planMaxAssistants: null, subscriptionStatus: 'active',
      planFeatures: { examsModule: false, financialReports: false },
      studentsCount: 1, assistantsCount: 0, createdAt: t, updatedAt: t,
    });
    await db.collection('students').doc('STU_T1').set(makeStudentDoc('T1'));

    // Plus/Pro teacher T_PRO (examsModule: true, financialReports: true)
    await db.collection('users').doc('T_PRO').set({
      userId: 'T_PRO', displayName: 'كريم', accountMode: 'TEACHER', workspaceCode: 'WS-PLUS', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-PLUS').set({
      createdByUid: 'OWN', ownerUid: 'T_PRO', teacherName: 'كريم', subject: 'فيزياء',
      workspaceCode: 'WS-PLUS', status: 'ACTIVE', planId: 'plus-monthly', planName: 'Plus Monthly',
      planMaxStudents: 300, planMaxAssistants: 2, subscriptionStatus: 'active',
      planFeatures: { examsModule: true, financialReports: true },
      studentsCount: 1, assistantsCount: 0, createdAt: t, updatedAt: t,
    });
    await db.collection('students').doc('STU_PRO').set(makeStudentDoc('T_PRO'));
  });

  const t1 = as('T1');
  const tPro = as('T_PRO');
  const setOverrides = (overrides) => env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore(DB).collection('teacher_workspaces').doc('WS-FREE').update({ customFeatureOverrides: overrides });
  });

  // The free teacher writes exam_results and teacher_expenses despite the leftover planFeatures flags
  await assertSucceeds(t1.collection('exam_results').doc('EX_T1_OK').set(makeExamResultDoc('T1', 'STU_T1')));
  await assertSucceeds(t1.collection('teacher_expenses').doc('EXP_T1_OK').set(makeExpenseDoc('T1')));

  // A teacher still on an old paid workspace keeps working as before
  await assertSucceeds(tPro.collection('exam_results').doc('EX_PRO_OK').set(makeExamResultDoc('T_PRO', 'STU_PRO')));
  await assertSucceeds(tPro.collection('teacher_expenses').doc('EXP_PRO_OK').set(makeExpenseDoc('T_PRO')));

  // The platform switches the exams module off for this teacher only
  await setOverrides({ examsModule: false });
  await assertFails(t1.collection('exam_results').doc('EX_T1_OFF').set(makeExamResultDoc('T1', 'STU_T1')));
  await assertSucceeds(t1.collection('teacher_expenses').doc('EXP_T1_OK2').set(makeExpenseDoc('T1')));
  await assertSucceeds(tPro.collection('exam_results').doc('EX_PRO_OK2').set(makeExamResultDoc('T_PRO', 'STU_PRO')));

  // ...and back on
  await setOverrides({ examsModule: true });
  await assertSucceeds(t1.collection('exam_results').doc('EX_T1_ON').set(makeExamResultDoc('T1', 'STU_T1')));
});

// ---------------------------------------------------------------------------
// Test 3 — Price Tampering (plan_requests)
// ---------------------------------------------------------------------------
test('Test 3 — Price Tampering: tampered amount or planName rejected; matching catalog price & planName succeeds', async () => {
  const t = past();
  const planName = 'Pro (الأساسية) — شهري';
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore(DB).collection('platform_plans').doc('pro-monthly').set({
      name: planName,
      tier: 'PRO',
      price: 275,
      currency: 'ج.م',
      durationDays: 30,
      maxStudents: 300,
      maxAssistants: 2,
      active: true,
      createdAt: t,
      updatedAt: t,
    });
  });

  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore(DB).collection('teacher_workspaces').doc('WS-T1').set({ ownerUid: 'T1' });
  });

  const t1 = as('T1');
  const baseReq = {
    teacherId: 'T1',
    workspaceCode: 'WS-T1',
    teacherName: 'أحمد',
    planId: 'pro-monthly',
    planName,
    amount: 275,
    currency: 'ج.م',
    method: 'INSTAPAY',
    reference: 'TXN-9988',
    status: 'PENDING',
    createdAt: t,
    updatedAt: t,
  };

  // Tampered amount (1 instead of 275) MUST fail
  await assertFails(t1.collection('plan_requests').doc('REQ_TAMPER_PRICE').set({ ...baseReq, amount: 1 }));
  // Tampered planName MUST fail
  await assertFails(t1.collection('plan_requests').doc('REQ_TAMPER_NAME').set({ ...baseReq, planName: 'Starter' }));
  // Exact match MUST succeed
  await assertSucceeds(t1.collection('plan_requests').doc('REQ_OK').set(baseReq));
});

// ---------------------------------------------------------------------------
// Test 4 — QR-Only Assistant Isolation (workspace_summaries, students, attendance_sessions)
// ---------------------------------------------------------------------------
test('Test 4 — QR-Only Assistant Isolation: denied on workspace_summaries & students write; allowed on attendance_sessions', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('staff_access').doc('AST_QR').set({
      assistantUid: 'AST_QR',
      teacherId: 'T1',
      teacherName: 'أحمد',
      assistantName: 'مساعد حضور',
      assistantCode: 'AST-QR01',
      active: true,
      canScanQr: true,
      canManageStudents: false,
      canManageSubscriptions: false,
      canSendGroupMessages: false,
      createdAt: t,
      updatedAt: t,
    });
    await db.collection('students').doc('STU_1').set(makeStudentDoc('T1'));
    await db.collection('workspace_summaries').doc('T1').set({
      teacherId: 'T1',
      totalStudents: 1,
      activeStudents: 1,
      updatedAt: t,
    });
  });

  const qrAst = as('AST_QR');
  const nowPast = past(1000);

  // Denied writing workspace_summaries/{teacherId} (both update and create)
  await assertFails(qrAst.collection('workspace_summaries').doc('T1').update({ totalStudents: 99, updatedAt: nowPast }));
  await assertFails(qrAst.collection('workspace_summaries').doc('T1').set({ teacherId: 'T1', totalStudents: 99, updatedAt: nowPast }));

  // Denied updating or deleting students/{id}
  await assertFails(qrAst.collection('students').doc('STU_1').update({ fullName: 'تعديل غير مصرح', updatedAt: nowPast }));
  await assertFails(qrAst.collection('students').doc('STU_1').delete());

  // Allowed creating and updating attendance_sessions/{teacherId_dateKey}
  const sessionRef = qrAst.collection('attendance_sessions').doc('T1_2026-12-16');
  await assertSucceeds(sessionRef.set({
    teacherId: 'T1',
    dateKey: '2026-12-16',
    entries: { STU_1: { status: 'PRESENT', studentName: 'طالب اختباري' } },
    presentCount: 1,
    lateCount: 0,
    absentCount: 0,
    excusedCount: 0,
    createdAt: t,
    updatedAt: t,
  }));
  await assertSucceeds(sessionRef.update({
    entries: { STU_1: { status: 'LATE', studentName: 'طالب اختباري' } },
    presentCount: 0,
    lateCount: 1,
    updatedAt: nowPast,
  }));
});

// ---------------------------------------------------------------------------
// Test 5 — Quota & Expired Plan Enforcement
// ---------------------------------------------------------------------------
test('Test 5 — Quota & Expired Plan Enforcement: student #51 blocked on starter; expired plan blocked on students & exam_results', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    // Starter T1 at max quota (50/50)
    await db.collection('users').doc('T1').set({
      userId: 'T1', displayName: 'أحمد', accountMode: 'TEACHER', workspaceCode: 'WS-FULL', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-FULL').set({
      createdByUid: 'T1', ownerUid: 'T1', teacherName: 'أحمد', subject: 'رياضيات',
      workspaceCode: 'WS-FULL', status: 'ACTIVE', planId: 'starter', planName: 'Starter',
      planMaxStudents: 50, planMaxAssistants: 0, subscriptionStatus: 'active_free',
      studentsCount: 50, assistantsCount: 0, createdAt: t, updatedAt: t,
    });

    // Starter T_OK at 49/50 (positive control)
    await db.collection('users').doc('T_OK').set({
      userId: 'T_OK', displayName: 'سمير', accountMode: 'TEACHER', workspaceCode: 'WS-49', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-49').set({
      createdByUid: 'T_OK', ownerUid: 'T_OK', teacherName: 'سمير', subject: 'علوم',
      workspaceCode: 'WS-49', status: 'ACTIVE', planId: 'starter', planName: 'Starter',
      planMaxStudents: 50, planMaxAssistants: 0, subscriptionStatus: 'active_free',
      studentsCount: 49, assistantsCount: 0, createdAt: t, updatedAt: t,
    });

    // both new students are within the daily limit, so only the total cap decides
    await db.collection('daily_usage').doc('T1').set({ teacherId: 'T1', day: '2020-01-01', students: ['STU_51'] });
    await db.collection('daily_usage').doc('T_OK').set({ teacherId: 'T_OK', day: '2020-01-01', students: ['STU_50'] });

    // Expired teacher T_EXP (planExpiresAt in the past, even though planFeatures.examsModule is true)
    await db.collection('users').doc('T_EXP').set({
      userId: 'T_EXP', displayName: 'منتهي', accountMode: 'TEACHER', workspaceCode: 'WS-EXP', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-EXP').set({
      createdByUid: 'OWN', ownerUid: 'T_EXP', teacherName: 'منتهي', subject: 'تاريخ',
      workspaceCode: 'WS-EXP', status: 'ACTIVE', planId: 'plus-monthly', planName: 'Plus',
      planMaxStudents: 300, planMaxAssistants: 2, subscriptionStatus: 'active',
      planFeatures: { examsModule: true, financialReports: true },
      planExpiresAt: past(60000),
      studentsCount: 0, assistantsCount: 0, createdAt: t, updatedAt: t,
    });
    await db.collection('students').doc('STU_EXP_EXISTING').set(makeStudentDoc('T_EXP'));
  });

  // 1) T1 tries batch-creating student #51 (studentsCount: 50 -> 51) -> MUST fail
  const t1 = as('T1');
  const b51 = t1.batch();
  b51.set(t1.collection('students').doc('STU_51'), makeStudentDoc('T1', { joinCode: 'STU-0051', guardianCode: 'PAR-0051' }));
  b51.update(t1.collection('teacher_workspaces').doc('WS-FULL'), { studentsCount: 51, lastCounterEventId: 'STU_51', updatedAt: past(1000) });
  await assertFails(b51.commit());

  // Positive control: T_OK batch-creating student #50 (49 -> 50) -> MUST succeed
  const tOk = as('T_OK');
  const b50 = tOk.batch();
  b50.set(tOk.collection('students').doc('STU_50'), makeStudentDoc('T_OK', { joinCode: 'STU-0050', guardianCode: 'PAR-0050' }));
  b50.update(tOk.collection('teacher_workspaces').doc('WS-49'), { studentsCount: 50, lastCounterEventId: 'STU_50', updatedAt: past(1000) });
  await assertSucceeds(b50.commit());

  // 2) T_EXP with planExpiresAt in the past tries creating exam_results or students -> MUST fail
  const tExp = as('T_EXP');
  await assertFails(tExp.collection('exam_results').doc('EX_EXP_FAIL').set(makeExamResultDoc('T_EXP', 'STU_EXP_EXISTING')));

  const bExp = tExp.batch();
  bExp.set(tExp.collection('students').doc('STU_EXP_NEW'), makeStudentDoc('T_EXP', { joinCode: 'STU-EXP2', guardianCode: 'PAR-EXP2' }));
  bExp.update(tExp.collection('teacher_workspaces').doc('WS-EXP'), { studentsCount: 1, lastCounterEventId: 'STU_EXP_NEW', updatedAt: past(1000) });
  await assertFails(bExp.commit());
});

// ---------------------------------------------------------------------------
// Test 6 — Teacher Workspace Plan & Counter Tampering (Clean PERMISSION_DENIED)
// ---------------------------------------------------------------------------
test('Test 6 — Workspace Tampering: teacher cannot alter planId, planMaxStudents, or forge studentsCount without 1000-expr error', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('platform_owners').doc('OWN').set({ uid: 'OWN' });
    await db.collection('users').doc('T1').set({
      userId: 'T1', displayName: 'أحمد', accountMode: 'TEACHER', workspaceCode: 'WS-TAMP1', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-TAMP1').set({
      createdByUid: 'T1', ownerUid: 'T1', teacherName: 'أحمد', subject: 'رياضيات',
      workspaceCode: 'WS-TAMP1', status: 'ACTIVE', planId: 'starter', planName: 'Starter',
      planMaxStudents: 50, planMaxAssistants: 0, subscriptionStatus: 'active_free',
      studentsCount: 10, assistantsCount: 0, createdAt: t, updatedAt: t,
    });
  });

  const t1 = as('T1');
  const wsRef = t1.collection('teacher_workspaces').doc('WS-TAMP1');
  const nowPast = past(1000);

  const assertDeniedWithoutExprLimit = async (promise) => {
    const err = await assertFails(promise);
    assert.equal(err.code, 'permission-denied');
    assert.ok(
      !String(err.message).includes('1000 expressions'),
      `Unexpected 1000-expression limit error: ${err.message}`
    );
  };

  // Teacher cannot tamper with planId, planMaxStudents, or forge studentsCount
  await assertDeniedWithoutExprLimit(wsRef.update({ planId: 'pro-monthly', updatedAt: nowPast }));
  await assertDeniedWithoutExprLimit(wsRef.update({ planMaxStudents: 9999, updatedAt: nowPast }));
  await assertDeniedWithoutExprLimit(wsRef.update({ studentsCount: 0, updatedAt: nowPast }));
  await assertDeniedWithoutExprLimit(wsRef.update({ studentsCount: 5, updatedAt: nowPast }));
  await assertDeniedWithoutExprLimit(wsRef.update({ studentsCount: 9, lastCounterEventId: 'FAKE_ID', updatedAt: nowPast }));

  // Positive control: Platform Owner can update planId & planMaxStudents cleanly
  const own = as('OWN');
  await assertSucceeds(own.collection('teacher_workspaces').doc('WS-TAMP1').update({
    planId: 'pro-monthly',
    planMaxStudents: 300,
    updatedAt: nowPast,
  }));
});

// ---------------------------------------------------------------------------
// Test 7 — Email Templates & Trigger Email Mail Queue Security
// ---------------------------------------------------------------------------
test('Test 7 — Mail Queue & Templates: strict template/recipient gating and read isolation', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('platform_owners').doc('OWN').set({ uid: 'OWN' });
    await db.collection('users').doc('T_MAIL').set({
      userId: 'T_MAIL', displayName: 'أ/ مروان', email: 'teacher1@nexora.test',
      accountMode: 'TEACHER', workspaceCode: 'WS-MAIL1', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-MAIL1').set({
      createdByUid: 'OWN', ownerUid: 'T_MAIL', teacherName: 'أ/ مروان', subject: 'رياضيات',
      workspaceCode: 'WS-MAIL1', status: 'ACTIVE', planId: 'pro-monthly', planName: 'Pro',
      planMaxStudents: 300, planMaxAssistants: 2, subscriptionStatus: 'active',
      planExpiresAt: future(86_400_000), createdAt: t, updatedAt: t,
    });
    await db.collection('users').doc('T_MAIL_FREE').set({
      userId: 'T_MAIL_FREE', displayName: 'أ/ مجاني', email: 'free@nexora.test',
      accountMode: 'TEACHER', workspaceCode: 'WS-MAIL-FREE', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-MAIL-FREE').set({
      createdByUid: 'T_MAIL_FREE', ownerUid: 'T_MAIL_FREE', teacherName: 'أ/ مجاني', subject: 'علوم',
      workspaceCode: 'WS-MAIL-FREE', status: 'ACTIVE', planId: 'starter', planName: 'Starter',
      planMaxStudents: 50, planMaxAssistants: 0, subscriptionStatus: 'active_free',
      createdAt: t, updatedAt: t,
    });
    await db.collection('email_templates').doc('teacher_welcome').set({
      subject: 'مرحباً', html: '<p>test</p>',
    });
  });

  const teacher = as('T_MAIL', { email: 'teacher1@nexora.test' });
  const freeTeacher = as('T_MAIL_FREE', { email: 'free@nexora.test' });
  const own = as('OWN', { email: 'owner@nexora.test' });

  // Non-owner cannot read or write email_templates
  await assertFails(teacher.collection('email_templates').doc('teacher_welcome').get());
  await assertFails(teacher.collection('email_templates').doc('teacher_welcome').set({ subject: 'hacked', html: 'x' }));
  await assertSucceeds(own.collection('email_templates').doc('teacher_welcome').get());

  // Teacher can queue teacher_welcome only to own email, and Pro teacher can queue assistant_invite
  await assertSucceeds(teacher.collection('mail').doc('M_WELCOME_OK').set({
    to: 'teacher1@nexora.test',
    template: { name: 'teacher_welcome', data: { teacherName: 'أ/ مروان', planName: 'Starter', maxStudents: '50', portalUrl: 'https://nexora-edu-app.web.app' } },
    createdAt: t,
  }));
  await assertSucceeds(teacher.collection('mail').doc('M_ASSIST_OK').set({
    to: 'assistant@nexora.test',
    template: { name: 'assistant_invite', data: { assistantName: 'سارة', teacherName: 'أ/ مروان', email: 'assistant@nexora.test', loginUrl: 'https://nexora-edu-app.web.app' } },
    createdAt: t,
  }));
  // Free Starter teacher (planMaxAssistants == 0) cannot spam assistant_invite emails
  await assertFails(freeTeacher.collection('mail').doc('M_FREE_ASSIST_FAIL').set({
    to: 'victim@nexora.test',
    template: { name: 'assistant_invite', data: { assistantName: 'وهمي', teacherName: 'أ/ مجاني', email: 'victim@nexora.test', loginUrl: 'https://nexora-edu-app.web.app' } },
    createdAt: t,
  }));

  // Teacher DENIED queuing teacher_welcome to someone else, or plan_upgraded / password_reset
  await assertFails(teacher.collection('mail').doc('M_SPAM_FAIL').set({
    to: 'victim@nexora.test',
    template: { name: 'teacher_welcome', data: { teacherName: 'أ/ مروان', planName: 'Starter', maxStudents: '50', portalUrl: 'https://nexora-edu-app.web.app' } },
    createdAt: t,
  }));
  await assertFails(teacher.collection('mail').doc('M_UPGRADE_FAIL').set({
    to: 'teacher1@nexora.test',
    template: { name: 'plan_upgraded', data: { teacherName: 'أ/ مروان', planName: 'Pro', expiryDate: '2027-01-01', maxStudents: '300', maxAssistants: '2' } },
    createdAt: t,
  }));
  await assertFails(teacher.collection('mail').doc('M_RESET_FAIL').set({
    to: 'teacher1@nexora.test',
    template: { name: 'password_reset', data: { userName: 'أ/ مروان', resetLink: 'https://nexora-edu-app.web.app/reset', expiryMinutes: '60' } },
    createdAt: t,
  }));

  // Teacher cannot read, update, or delete queued mail docs
  await assertFails(teacher.collection('mail').doc('M_WELCOME_OK').get());
  await assertFails(teacher.collection('mail').doc('M_WELCOME_OK').update({ to: 'other@nexora.test' }));
  await assertFails(teacher.collection('mail').doc('M_WELCOME_OK').delete());

  // Platform Owner can queue plan_upgraded and password_reset
  await assertSucceeds(own.collection('mail').doc('M_OWN_UPGRADE').set({
    to: 'teacher1@nexora.test',
    template: { name: 'plan_upgraded', data: { teacherName: 'أ/ مروان', planName: 'Pro', expiryDate: '2027-01-01', maxStudents: '300', maxAssistants: '2' } },
    createdAt: t,
  }));
  await assertSucceeds(own.collection('mail').doc('M_OWN_RESET').set({
    to: 'teacher1@nexora.test',
    template: { name: 'password_reset', data: { userName: 'أ/ مروان', resetLink: 'https://nexora-edu-app.web.app/reset', expiryMinutes: '60' } },
    createdAt: t,
  }));
});

// ---------------------------------------------------------------------------
// Test 8 — Web Push: device tokens + owner-only broadcasts
// ---------------------------------------------------------------------------
test('Test 8 — Push tokens & broadcasts: owner-only sends, self-only token registration', async () => {
  const t = past();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('platform_owners').doc('OWN').set({ uid: 'OWN' });
    await db.collection('staff_access').doc('A_PUSH').set({
      assistantUid: 'A_PUSH', teacherId: 'T_PUSH', teacherName: 'أ', assistantName: 'م', assistantCode: 'AST-PUSH1',
      active: true, canScanQr: true, canManageStudents: false, canManageSubscriptions: false, canSendGroupMessages: false,
      createdAt: t, updatedAt: t,
    });
  });

  const teacher = as('T_PUSH');
  const assistant = as('A_PUSH');
  const own = as('OWN');
  const tok = 'x'.repeat(40);
  const tokenDoc = (uid, role, ownerUid) => ({ uid, token: tok, role, ownerUid, updatedAt: past(500) });

  // Teacher and active assistant register their own device tokens
  await assertSucceeds(teacher.collection('push_tokens').doc('T_PUSH_dev1').set(tokenDoc('T_PUSH', 'TEACHER', 'T_PUSH')));
  await assertSucceeds(assistant.collection('push_tokens').doc('A_PUSH_dev1').set(tokenDoc('A_PUSH', 'ASSISTANT', 'T_PUSH')));

  // Cannot register under another uid, spoof ownerUid, or list tokens
  await assertFails(teacher.collection('push_tokens').doc('A_PUSH_dev2').set(tokenDoc('T_PUSH', 'TEACHER', 'T_PUSH')));
  await assertFails(teacher.collection('push_tokens').doc('T_PUSH_dev3').set(tokenDoc('T_PUSH', 'TEACHER', 'SOMEONE_ELSE')));
  await assertFails(as('T_OTHER').collection('push_tokens').doc('T_OTHER_dev1').set(tokenDoc('T_OTHER', 'ASSISTANT', 'T_PUSH')));
  await assertFails(teacher.collection('push_tokens').get());
  await assertFails(as('T_OTHER').collection('push_tokens').doc('T_PUSH_dev1').get());

  const msg = (extra = {}) => ({
    title: 'تنبيه هام', body: 'نص الرسالة', url: 'https://nexora-edu-app.web.app',
    audience: { type: 'all' }, audienceKeys: ['all'], audienceLabel: 'الكل',
    status: 'PENDING', createdBy: 'OWN', createdAt: past(500), ...extra,
  });

  // Only the platform owner can create / alter broadcasts; audience isolation enforced on read & list
  await assertSucceeds(own.collection('broadcast_messages').doc('B1').set(msg()));
  await assertSucceeds(own.collection('broadcast_messages').doc('B_PRIV').set(msg({
    title: 'رسالة خاصة لمعلم محدد',
    audience: { type: 'teacher', teacherUid: 'T_PUSH' },
    audienceKeys: ['teacher:T_PUSH'],
    audienceLabel: 'معلم خاص',
  })));
  await assertFails(teacher.collection('broadcast_messages').doc('B2').set(msg({ createdBy: 'T_PUSH' })));
  await assertFails(own.collection('broadcast_messages').doc('B3').set(msg({ status: 'SENT' })));
  await assertFails(own.collection('broadcast_messages').doc('B4').set(msg({ url: 'javascript:alert(1)' })));
  await assertFails(own.collection('broadcast_messages').doc('B5').set(msg({ audience: { type: 'hackers' } })));
  await assertSucceeds(teacher.collection('broadcast_messages').doc('B1').get());
  await assertSucceeds(teacher.collection('broadcast_messages').doc('B_PRIV').get());
  await assertSucceeds(assistant.collection('broadcast_messages').doc('B_PRIV').get());
  await assertFails(as('T_OTHER').collection('broadcast_messages').doc('B_PRIV').get());
  await assertFails(as('T_OTHER').collection('broadcast_messages').get());
  await assertSucceeds(
    teacher.collection('broadcast_messages')
      .where('audienceKeys', 'array-contains-any', ['all', 'teachers', 'teacher:T_PUSH', 'plan:starter'])
      .get()
  );
  await assertFails(teacher.collection('broadcast_messages').doc('B1').update({ title: 'hacked' }));
  await assertFails(teacher.collection('broadcast_messages').doc('B1').delete());
});

// ---------------------------------------------------------------------------
// Test 9 — Admin Team RBAC (`admin_team` permissions + isolation)
// ---------------------------------------------------------------------------
test('Test 9 — Admin Team RBAC: sub-admin gets only granted collections; suspended/teacher blocked', async () => {
  const t = past();
  const basePerms = {
    canViewOverview: false,
    canManageTeachers: false,
    canManageBilling: false,
    canViewStudents: false,
    canManageAds: false,
    canSendBroadcasts: false,
    canManageSupport: true,
    canViewSecurity: false,
    canViewStatus: false,
    canViewReports: false,
  };

  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('platform_owners').doc('OWN').set({ uid: 'OWN' });
    await db.collection('users').doc('ADMIN_SUP').set({
      userId: 'ADMIN_SUP', displayName: 'أحمد دعم', email: 'sup@nexora.test',
      accountMode: 'ADMIN_STAFF', webPortalAllowed: true, mustChangePassword: true,
      createdAt: t, updatedAt: t,
    });
    await db.collection('admin_team').doc('ADMIN_SUP').set({
      uid: 'ADMIN_SUP', displayName: 'أحمد دعم', email: 'sup@nexora.test',
      roleTitle: 'مسؤول دعم فني', active: true, permissions: basePerms,
      createdBy: 'OWN', createdAt: t, updatedAt: t,
    });
    await db.collection('users').doc('ADMIN_SUSP').set({
      userId: 'ADMIN_SUSP', displayName: 'موقوف', email: 'susp@nexora.test',
      accountMode: 'ADMIN_STAFF', webPortalAllowed: true, mustChangePassword: false,
      createdAt: t, updatedAt: t,
    });
    await db.collection('admin_team').doc('ADMIN_SUSP').set({
      uid: 'ADMIN_SUSP', displayName: 'موقوف', email: 'susp@nexora.test',
      roleTitle: 'موقوف', active: false, permissions: basePerms,
      createdBy: 'OWN', createdAt: t, updatedAt: t,
    });
    await db.collection('support_tickets').doc('TK1').set({
      reporterUid: 'T_OTHER', reporterName: 'معلم', reporterEmail: 't@nexora.test',
      reporterRole: 'TEACHER', category: 'TECHNICAL', subject: 'مشكلة', description: 'تفاصيل',
      status: 'OPEN', createdAt: t, updatedAt: t,
    });
    await db.collection('platform_payments').doc('PAY1').set({
      invoiceNo: 'INV-1', workspaceCode: 'WS-1', teacherName: 'أ', planId: 'pro-monthly',
      planName: 'Pro', amount: 275, currency: 'ج.م', method: 'TRANSFER', recordedByUid: 'OWN', createdAt: t,
    });
    await db.collection('security_logs').doc('LOG1').set({
      eventType: 'LOGIN_FAILED', severity: 'HIGH', portal: 'admin', actorUid: 'T_OTHER',
      action: 'فشل', details: 'تجربة', resolved: false, createdAt: t,
    });
  });

  const sup = as('ADMIN_SUP');
  const susp = as('ADMIN_SUSP');
  const own = as('OWN');
  const teacher = as('T_OTHER');

  // Support sub-admin can read & reply to support_tickets, read own admin_team doc, and clear mustChangePassword
  await assertSucceeds(sup.collection('support_tickets').doc('TK1').get());
  await assertSucceeds(sup.collection('support_tickets').doc('TK1').update({
    status: 'IN_PROGRESS', ownerReply: 'جارٍ المتابعة', updatedAt: past(500),
  }));
  await assertSucceeds(sup.collection('admin_team').doc('ADMIN_SUP').get());
  await assertSucceeds(sup.collection('users').doc('ADMIN_SUP').update({
    mustChangePassword: false, updatedAt: past(500),
  }));

  // Support sub-admin DENIED billing, security logs, broadcasts, listing/modifying admin_team, or elevating own role
  await assertFails(sup.collection('platform_payments').doc('PAY1').get());
  await assertFails(sup.collection('security_logs').doc('LOG1').get());
  await assertFails(sup.collection('admin_team').get());
  await assertFails(sup.collection('admin_team').doc('ADMIN_SUP').update({
    permissions: { ...basePerms, canManageBilling: true }, updatedAt: past(500),
  }));
  await assertFails(sup.collection('users').doc('ADMIN_SUP').update({
    accountMode: 'PLATFORM_OWNER', updatedAt: past(500),
  }));

  // Suspended sub-admin denied support_tickets
  await assertFails(susp.collection('support_tickets').doc('TK1').get());

  // Teacher cannot self-create ADMIN_STAFF or touch admin_team
  await assertFails(teacher.collection('users').doc('T_OTHER').set({
    userId: 'T_OTHER', displayName: 'تسلل', accountMode: 'ADMIN_STAFF',
    webPortalAllowed: true, createdAt: t, updatedAt: t,
  }));
  await assertFails(teacher.collection('admin_team').doc('T_OTHER').set({
    uid: 'T_OTHER', displayName: 'x', email: 'x@x.com', roleTitle: 'x', active: true,
    permissions: basePerms, createdBy: 'T_OTHER', createdAt: t, updatedAt: t,
  }));

  // Platform Owner can provision new ADMIN_STAFF user + admin_team record
  const b = own.batch();
  b.set(own.collection('users').doc('NEW_STAFF'), {
    userId: 'NEW_STAFF', displayName: 'سارة مالية', email: 'sara@nexora.test',
    accountMode: 'ADMIN_STAFF', webPortalAllowed: true, mustChangePassword: true,
    createdAt: t, updatedAt: t,
  });
  b.set(own.collection('admin_team').doc('NEW_STAFF'), {
    uid: 'NEW_STAFF', displayName: 'سارة مالية', email: 'sara@nexora.test',
    roleTitle: 'محاسب', active: true, permissions: { ...basePerms, canManageBilling: true },
    createdBy: 'OWN', createdAt: t, updatedAt: t,
  });
  await assertSucceeds(b.commit());
});

// ---------------------------------------------------------------------------
// Test 10 — Update Plan Guards, reviewedBy, and workspace_summaries Telemetry
// ---------------------------------------------------------------------------
test('Test 10 — Backend Guards & Telemetry: switched-off features denied update on exams/expenses; reviewedBy enforced; telemetry list/write scoped', async () => {
  const t = past(10_000);
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.collection('platform_owners').doc('OWN').set({ uid: 'OWN' });
    await db.collection('admin_team').doc('SUB_STATUS').set({
      uid: 'SUB_STATUS', displayName: 'مراقب النظام', email: 'status@nexora.test',
      roleTitle: 'مراقب', active: true, createdBy: 'OWN', createdAt: t, updatedAt: t,
      permissions: {
        canViewOverview: false, canManageTeachers: false, canManageBilling: false,
        canViewStudents: false, canManageAds: false, canSendBroadcasts: false,
        canManageSupport: false, canViewSecurity: false, canViewStatus: true, canViewReports: false,
      },
    });
    await db.collection('users').doc('T_START').set({
      userId: 'T_START', displayName: 'مجاني', accountMode: 'TEACHER', workspaceCode: 'WS-START10', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-START10').set({
      createdByUid: 'T_START', ownerUid: 'T_START', teacherName: 'مجاني', subject: 'فيزياء',
      workspaceCode: 'WS-START10', status: 'ACTIVE', planId: 'free', planName: 'مجاني',
      planMaxStudents: null, planMaxAssistants: null, subscriptionStatus: 'active',
      planFeatures: { whatsappAlerts: true, qrAttendance: true, nfcAttendance: true, examsModule: true, financialReports: true, multiTeacher: true },
      // no plans: a feature is off only when the platform switches it off for this workspace
      customFeatureOverrides: { examsModule: false, financialReports: false },
      createdAt: t, updatedAt: t,
    });
    await db.collection('users').doc('T_PLUS').set({
      userId: 'T_PLUS', displayName: 'بلس', accountMode: 'TEACHER', workspaceCode: 'WS-PLUS10', createdAt: t, updatedAt: t,
    });
    await db.collection('teacher_workspaces').doc('WS-PLUS10').set({
      createdByUid: 'OWN', ownerUid: 'T_PLUS', teacherName: 'بلس', subject: 'كيمياء',
      workspaceCode: 'WS-PLUS10', status: 'ACTIVE', planId: 'plus-monthly', planName: 'Plus',
      planMaxStudents: 300, planMaxAssistants: 2, subscriptionStatus: 'active',
      planExpiresAt: future(86_400_000),
      planFeatures: { whatsappAlerts: true, qrAttendance: true, nfcAttendance: true, examsModule: true, financialReports: true, multiTeacher: false },
      createdAt: t, updatedAt: t,
    });
    await db.collection('students').doc('STU_S10').set(makeStudentDoc('T_START'));
    await db.collection('students').doc('STU_P10').set(makeStudentDoc('T_PLUS'));
    await db.collection('exam_results').doc('EX_S10').set(makeExamResultDoc('T_START', 'STU_S10'));
    await db.collection('exam_results').doc('EX_P10').set(makeExamResultDoc('T_PLUS', 'STU_P10'));
    await db.collection('teacher_expenses').doc('EXP_S10').set(makeExpenseDoc('T_START'));
    await db.collection('teacher_expenses').doc('EXP_P10').set(makeExpenseDoc('T_PLUS'));
    await db.collection('plan_requests').doc('REQ_10').set({
      teacherId: 'T_START', workspaceCode: 'WS-START10', teacherName: 'مجاني',
      planId: 'pro-monthly', planName: 'Pro', amount: 250, currency: 'ج.م',
      method: 'INSTAPAY', reference: 'REF-10', status: 'PENDING', createdAt: t, updatedAt: t,
    });
    await db.collection('staff_access').doc('AST_QR10').set({
      assistantUid: 'AST_QR10', teacherId: 'T_START', teacherName: 'مجاني', assistantName: 'مساعد QR',
      assistantCode: 'AST-QR10', active: true, canScanQr: true, canManageStudents: false,
      canManageSubscriptions: false, canSendGroupMessages: false, createdAt: t, updatedAt: t,
    });
    await db.collection('workspace_summaries').doc('T_START').set({
      teacherId: 'T_START', activeStudentsCount: 1, updatedAt: t,
    });
  });

  const tStart = as('T_START');
  const tPlus = as('T_PLUS');
  const own = as('OWN');
  const subStatus = as('SUB_STATUS');
  const qrAst = as('AST_QR10');
  const nowPast = past(1000);

  // Teacher whose exams/finance features were switched off is denied updating exam_results or teacher_expenses; Plus teacher allowed
  await assertFails(tStart.collection('exam_results').doc('EX_S10').update({ score: 19, updatedAt: nowPast }));
  await assertFails(tStart.collection('teacher_expenses').doc('EXP_S10').update({ amount: 500, updatedAt: nowPast }));
  await assertSucceeds(tPlus.collection('exam_results').doc('EX_P10').update({ score: 19, updatedAt: nowPast }));
  await assertSucceeds(tPlus.collection('teacher_expenses').doc('EXP_P10').update({ amount: 500, updatedAt: nowPast }));

  // plan_requests reviewedBy spoofing fails, matching uid succeeds
  await assertFails(own.collection('plan_requests').doc('REQ_10').update({
    status: 'APPROVED', reviewedBy: 'OTHER_ADMIN', reviewedAt: nowPast, updatedAt: nowPast,
  }));
  await assertSucceeds(own.collection('plan_requests').doc('REQ_10').update({
    status: 'APPROVED', reviewedBy: 'OWN', reviewedAt: nowPast, updatedAt: nowPast,
  }));

  // workspace_summaries listing: Owner & canViewStatus allowed, Teacher denied
  await assertSucceeds(own.collection('workspace_summaries').get());
  await assertSucceeds(subStatus.collection('workspace_summaries').get());
  await assertFails(tStart.collection('workspace_summaries').get());

  // Telemetry update allowed for teacher, denied for QR-only assistant
  await assertSucceeds(tStart.collection('workspace_summaries').doc('T_START').set({
    teacherId: 'T_START', readsCount: 12, writesCount: 4, storageBytes: 4096,
    groupsCount: 2, examsCount: 1, filesCount: 1, updatedAt: nowPast,
  }, { merge: true }));
  await assertFails(qrAst.collection('workspace_summaries').doc('T_START').set({
    teacherId: 'T_START', readsCount: 5, updatedAt: nowPast,
  }, { merge: true }));
});
