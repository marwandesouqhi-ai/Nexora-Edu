// docs/SUBSCRIPTIONS.md of the app, sections 2, 4 and 7: the trial is server-only, an expired or suspended workspace
// is read-only, phones are Egyptian mobiles, and an unconfirmed teacher is not listed.
const { test, before, after, beforeEach } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const DAY = 86_400_000;
let env;
const t = new Date(Date.now() - 5000);
const now = () => new Date(Date.now() - 500);
const inDays = (d) => new Date(Date.now() + d * DAY);
const as = (uid, token = {}) => env.authenticatedContext(uid, { email_verified: true, ...token }).firestore(DB);
const owner = () => as('OWNER', { email: 'owner@example.com' });
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));

const lesson = (o) => ({ teacherId: 'T1', title: 'درس', groupId: 'g', type: 'LIVE', provider: 'ZOOM', url: 'https://example.com/x', requiresActiveSubscription: false, isPublished: true, createdAt: now(), updatedAt: now(), ...o });
const offering = (o) => ({ teacherId: 'T1', price: 100, deliveryMode: 'ONLINE', billingCycle: 'MONTHLY', ...o });
const enrollment = () => ({ studentId: 'STU', teacherId: 'T1', status: 'pending_approval', subscriptionAmount: 100, gatewayFee: 0, totalPaid: 100, durationType: 'monthly', createdAt: now(), updatedAt: now() });
const page = (o) => ({ teacherId: 'T1', displayName: 'أ', listingStatus: 'PENDING_REVIEW', approvalStatus: 'pending', isPubliclyVisible: false, verified: false, createdAt: t, updatedAt: t, ...o });
const user = (uid, o) => ({ userId: uid, displayName: 'a', accountMode: 'TEACHER', webPortalAllowed: true, createdAt: t, updatedAt: t, ...o });

const workspaceWith = (o = {}) => seed(async (f) => {
  await f.doc('users/T1').set(user('T1', { workspaceCode: 'TCH-AAAAA', phone: '+201000000000' }));
  await f.doc('teacher_workspaces/TCH-AAAAA').set({
    createdByUid: 'T1', ownerUid: 'T1', teacherName: 'أ', subject: 'math', workspaceCode: 'TCH-AAAAA', teacherPhone: '01000000000',
    status: 'ACTIVE', verified: false, planId: 'trial', planMaxStudents: 100, planMaxAssistants: null, subscriptionStatus: 'active',
    planExpiresAt: inDays(7), studentsCount: 0, assistantsCount: 0, createdAt: t, updatedAt: t, ...o,
  });
  await f.doc('staff_access/A1').set({ assistantUid: 'A1', teacherId: 'T1', active: true, canManageLessons: true, canScanQr: true, canManageStudents: true, createdAt: t, updatedAt: t });
  await f.doc('online_lessons/L1').set(lesson());
  await f.doc('public_offerings/O1').set(offering({ teacherPublished: false }));
  await f.doc('public_teachers/T1').set(page());
});

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-plan-rules', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (f) => { await f.doc('platform_owners/OWNER').set({ active: true }); });
});

/** One write of each kind that had no lock before, by whoever may normally make it. */
const writes = () => [
  ['teacher adds a lesson', () => as('T1').doc('online_lessons/L2').set(lesson())],
  ['assistant adds a lesson', () => as('A1').doc('online_lessons/L3').set(lesson())],
  ['teacher edits a lesson', () => as('T1').doc('online_lessons/L1').update({ title: 'x', updatedAt: now() })],
  ['teacher adds an offering', () => as('T1').doc('public_offerings/O2').set(offering())],
  ['teacher edits an offering', () => as('T1').doc('public_offerings/O1').update({ price: 90 })],
  ['teacher edits the public page', () => as('T1').doc('public_teachers/T1').update({ bio: 'x', updatedAt: now() })],
  ['student asks to enrol', () => as('STU').doc('enrollments/E1').set(enrollment())],
  ['teacher changes the phone', () => as('T1').doc('teacher_workspaces/TCH-AAAAA').update({ teacherPhone: '01111111111', updatedAt: now() })],
  ['teacher deletes a lesson', () => as('T1').doc('online_lessons/L1').delete()],
];

test('a running trial can write', async () => {
  await workspaceWith();
  for (const [, write] of writes()) await assertSucceeds(write());
});

for (const [state, patch] of [
  ['an expired trial', { planExpiresAt: inDays(-1) }],
  ['an expired paid month', { planId: 'plus_100', planExpiresAt: inDays(-1) }],
  ['a suspended teacher', { status: 'SUSPENDED' }],
]) {
  test(`${state} is read-only for the teacher, the assistants and new enrolments`, async () => {
    await workspaceWith(patch);
    for (const [label, write] of writes()) await assertFails(write()).catch((e) => { throw new Error(`${label}: ${e.message}`); });
    await assertSucceeds(as('T1').doc('online_lessons/L1').get()); // nothing is hidden or deleted
  });
}

test('the teacher cannot confirm himself, extend the plan, raise the limit or lift a suspension', async () => {
  await workspaceWith({ status: 'SUSPENDED' });
  const ws = as('T1').doc('teacher_workspaces/TCH-AAAAA');
  for (const patch of [{ verified: true }, { planExpiresAt: inDays(400) }, { planMaxStudents: 500 }, { planId: 'premium_500' }, { status: 'ACTIVE' }]) {
    await assertFails(ws.update({ ...patch, updatedAt: now() }));
  }
  await assertFails(as('T1').doc('teacher_trials/T1').set({ teacherId: 'T1' }));
  await assertFails(as('T1').doc('teacher_trials/T1').delete());
});

test('phones are Egyptian mobiles when new or changed; an older number does not block other edits', async () => {
  await workspaceWith();
  const me = as('T1').doc('users/T1'); // saved as +2010... before the rule
  await assertSucceeds(me.update({ displayName: 'b', updatedAt: now() }));
  await assertFails(me.update({ phone: '0123', updatedAt: now() }));
  await assertFails(me.update({ guardianPhone: '02000000000', updatedAt: now() }));
  await assertSucceeds(me.update({ phone: '01234567890', updatedAt: now() }));
  await assertFails(as('T1').doc('teacher_workspaces/TCH-AAAAA').update({ teacherPhone: '+201111111111', updatedAt: now() }));
  await assertFails(as('T9').doc('users/T9').set(user('T9', { phone: '0100' })));

  const parked = (phone) => ({ userId: 'T9', displayName: 'a', subject: 'x', phone, governorate: 'القاهرة', city: 'مدينة نصر', workplace: 'سنتر', createdAt: now(), updatedAt: now() });
  await assertFails(as('T9').doc('pending_teacher_signups/T9').set(parked('12345')));
  await assertSucceeds(as('T9').doc('pending_teacher_signups/T9').set(parked('01512345678')));
});

test('an unconfirmed teacher cannot be published in the directory; a confirmed one can', async () => {
  await workspaceWith();
  const publish = () => owner().doc('public_teachers/T1').update({ listingStatus: 'PUBLISHED', approvalStatus: 'approved', isPubliclyVisible: true, updatedAt: now() });
  await assertFails(publish());
  await seed((f) => f.doc('teacher_workspaces/TCH-AAAAA').update({ verified: true }));
  await assertSucceeds(publish());
});

test('only the platform owner writes the plan list; sign-up and audit records are for admins', async () => {
  await workspaceWith();
  const plans = { plans: { plus_100: { name: 'Plus 100', students: 100, price: 550 } } };
  await assertFails(as('T1').doc('platform_settings/plans').set(plans));
  await assertSucceeds(owner().doc('platform_settings/plans').set(plans));
  await seed(async (f) => {
    await f.doc('teacher_trials/T1').set({ teacherId: 'T1' });
    await f.doc('admin_audit/a1').set({ action: 'x' });
    await f.doc('plan_payment_references/h').set({ x: 1 });
  });
  await assertFails(as('T1').doc('teacher_trials/T1').get());
  await assertFails(as('T1').doc('admin_audit/a1').get());
  await assertSucceeds(owner().doc('teacher_trials/T1').get());
  await assertSucceeds(owner().doc('admin_audit/a1').get());
  await assertFails(owner().doc('admin_audit/a2').set({ action: 'x' }));
  await assertFails(owner().doc('plan_payment_references/h').get());
});
