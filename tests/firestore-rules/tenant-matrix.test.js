// Teacher B against every collection that holds teacher A's data: open, list, change, take over, delete.
// A new collection in firestore.rules fails the last test until it is put in one of the lists below.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const RULES = fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8');
let env;
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore(DB);
const t = new Date(Date.now() - 5000);

/** Records with a `teacherId` field, which teacher A reads with a query on it. */
const LISTED = [
  'students', 'subscriptions', 'attendance', 'exam_results', 'homework_submissions', 'group_announcements', 'class_schedules', 'study_materials',
  'teacher_expenses', 'attendance_sessions', 'groups', 'group_memberships', 'session_changes', 'activity_log', 'manual_payments', 'tuition_payments',
  'tuition_receipts', 'student_activity', 'active_counts', 'billing_snapshots', 'billing_invoices', 'billing_disputes', 'enrollment_requests',
  'enrollments', 'online_lessons', 'lesson_attendance_logs', 'lesson_views', 'payout_requests', 'transactions', 'plan_requests', 'staff_access',
  'staff_notifications', 'guardian_students', 'public_offerings', 'question_bank', 'generated_exams', 'exam_attempts',
];
/** One document per teacher, named by the teacher's id. */
const BY_ID = ['workspace_keys', 'workspace_summaries', 'teacher_wallets', 'teacher_referrals', 'daily_usage', 'public_teachers'];
/** Teacher data that no browser reads this way, or that is open to a holder of the code; writes are still refused. */
const CLOSED = ['portal_cards', 'digest_logs', 'receipt_counters', 'student_dashboards'];
const CODES = ['assistant_codes', 'student_codes', 'guardian_codes'];
/** Not one teacher's private data. Each has its own tests, or is written and read by the server or the admins only. */
const OTHER = [
  'platform_owners', 'admin_team', 'users', 'web_portal_sessions', 'pending_teacher_signups', 'teacher_workspaces', 'support_tickets', 'telegram_links',
  'portal_magic_links', 'referral_claims', 'referral_codes', 'platform_automations', 'platform_plans', 'platform_settings', 'platform_payments',
  'platform_ads', 'device_sessions', 'login_events', 'security_logs', 'push_tokens', 'broadcast_messages', 'email_templates', 'inbox_threads',
  'inbox_state', 'inbox_message_ids', 'whatsapp_conversations', 'whatsapp_state', 'mail', 'auth_email_daily', 'auth_email_log', 'auth_email_limits',
  'payment_transactions', 'payments', 'receipts', 'teacher_payment_settings', 'payment_references', 'receipt_images', 'payment_day_limits',
  'notification_state', 'lesson_codes', 'billing_alerts', 'student_push_tokens', 'teachers', 'teacher_trials', 'admin_audit', 'plan_payment_references',
];
const PRIVATE = [...LISTED, ...CLOSED];

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-tenant-matrix', firestore: { rules: RULES } });
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(DB);
    for (const T of ['T1', 'T2']) {
      await d.doc(`users/${T}`).set({ userId: T, accountMode: 'TEACHER', workspaceCode: `WS${T}`, createdAt: t, updatedAt: t });
      await d.doc(`teacher_workspaces/WS${T}`).set({ ownerUid: T, workspaceCode: `WS${T}`, status: 'ACTIVE', planId: 'pro', planFeatures: { examsModule: true }, createdAt: t, updatedAt: t });
      await d.doc(`staff_access/A${T}`).set({
        assistantUid: `A${T}`, teacherId: T, active: true, canScanQr: true, canManageStudents: true, canManageSubscriptions: true, canSendGroupMessages: true,
        canManageExams: true, canManageLessons: true, canManageRequests: true, canReviewPayments: true, createdAt: t, updatedAt: t,
      });
      for (const col of [...PRIVATE, ...CODES]) await d.doc(`${col}/${T}doc`).set({ teacherId: T, title: 'x', createdAt: t, updatedAt: t });
      for (const col of BY_ID) await d.doc(`${col}/${T}`).set({ teacherId: T, createdAt: t, updatedAt: t });
    }
  });
});
after(() => env && env.cleanup());

const ofT1 = (d, col) => d.collection(col).where('teacherId', '==', 'T1').limit(20).get();
/** Names the collection when a check fails. */
const check = (label, p) => p.catch((e) => assert.fail(`${label}: ${e.message}`));

test('teacher A reads their own records', async () => {
  for (const col of LISTED) await check(col, assertSucceeds(ofT1(as('T1'), col)));
  for (const col of BY_ID) await check(col, assertSucceeds(as('T1').doc(`${col}/T1`).get()));
});

for (const [who, uid] of [['teacher B', 'T2'], ["teacher B's assistant with every permission", 'AT2'], ['a signed-in stranger', 'NOBODY']]) {
  test(`${who} cannot open or list teacher A's records`, async () => {
    const d = as(uid);
    for (const col of PRIVATE) {
      await check(`${col} get`, assertFails(d.doc(`${col}/T1doc`).get()));
      await check(`${col} list`, assertFails(ofT1(d, col)));
      await check(`${col} list all`, assertFails(d.collection(col).limit(20).get()));
    }
    for (const col of CODES) await check(`${col} list`, assertFails(ofT1(d, col)));
    for (const col of BY_ID) {
      await check(`${col} get`, assertFails(d.doc(`${col}/T1`).get()));
      await check(`${col} list all`, assertFails(d.collection(col).limit(20).get()));
    }
  });

  test(`${who} cannot change, take over or delete teacher A's records`, async () => {
    const d = as(uid);
    const targets = [...[...PRIVATE, ...CODES].map((c) => [c, 'T1doc']), ...BY_ID.map((c) => [c, 'T1'])];
    for (const [col, id] of targets) {
      const ref = d.doc(`${col}/${id}`);
      await check(`${col} update`, assertFails(ref.update({ title: 'changed', updatedAt: new Date() })));
      await check(`${col} take over`, assertFails(ref.update({ teacherId: uid, updatedAt: new Date() })));
      await check(`${col} delete`, assertFails(ref.delete()));
    }
  });
}

test('every collection in the rules is covered by a list above', () => {
  const inRules = [...RULES.matchAll(/^ {4}match \/([a-z_]+)\/\{/gm)].map((m) => m[1]);
  assert.ok(inRules.length > 80, 'collections were not found in the rules file');
  const listed = [...LISTED, ...BY_ID, ...CLOSED, ...CODES, ...OTHER];
  assert.deepEqual(inRules.filter((c) => !listed.includes(c)), [], 'new collection: add it to a list in tenant-matrix.test.js');
  assert.deepEqual(listed.filter((c) => !inRules.includes(c)), [], 'collection no longer in the rules');
});
