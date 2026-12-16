const { test, before, after } = require('node:test');
const fs = require('node:fs');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const past = () => new Date(Date.now() - 2000);
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(require('path').resolve(__dirname,'../../firestore.rules'), 'utf8'), host: (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8095').split(':')[0], port: Number((process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8095').split(':')[1]) } });
});
after(async () => env && env.cleanup());
const as = (uid, c = {}) => env.authenticatedContext(uid, c).firestore(DB);
const owner = () => as('OWN', { email: 'marwandesouqhi@gmail.com', email_verified: true });
const t = past();

// a Pro teacher that owns workspace T1, which the rules require
async function seedTeacher() {
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.collection('users').doc('T1').set({ workspaceCode: 'T1' });
    await f.collection('platform_plans').doc('pro').set({ name: 'Pro', price: 275, active: true });
    await f.collection('platform_owners').doc('OWN').set({ s: 1 });
    await f.collection('teacher_workspaces').doc('T1').set({ ownerUid: 'T1', teacherId: 'T1', planId: 'pro', status: 'ACTIVE', subscriptionStatus: 'active', customFeatureOverrides: { financialReports: true } });
  });
}

test('announcement (web payload) ok; >500 recipients denied; wrong sender denied', async () => {
  await env.clearFirestore();
  await seedTeacher();
  const base = { teacherId: 'T1', senderUid: 'T1', senderName: 'أ', senderRole: 'TEACHER', groupName: 'الكل', title: 'x', body: 'y', recipientUids: ['a', 'b'], createdAt: t, updatedAt: t };
  await assertSucceeds(as('T1').collection('group_announcements').doc('A1').set(base));
  await assertFails(as('T1').collection('group_announcements').doc('A2').set({ ...base, recipientUids: Array.from({ length: 501 }, (_, i) => 'u' + i) }));
  await assertFails(as('T2').collection('group_announcements').doc('A3').set(base));
});

test('expense (web payload) ok / notes null ok / foreign teacher denied', async () => {
  await env.clearFirestore();
  await seedTeacher();
  const e = { teacherId: 'T1', monthKey: '2026-12', category: 'OTHER', title: 'إيجار', amount: 500, currency: 'ج.م', expenseDateLabel: '2026-12-15', notes: null, createdAt: t, updatedAt: t };
  await assertSucceeds(as('T1').collection('teacher_expenses').doc('E1').set(e));
  await assertFails(as('T2').collection('teacher_expenses').doc('E2').set(e));
  await assertSucceeds(as('T1').collection('teacher_expenses').doc('E1').delete());
});

test('class schedule + study material (android-style payload) by teacher', async () => {
  await env.clearFirestore();
  await seedTeacher();
  await assertSucceeds(as('T1').collection('class_schedules').doc('C1').set({ teacherId: 'T1', teacherName: 'أ', groupName: 'أ', dayOfWeek: 'SAT', startTime: '16:00', endTime: '18:00', location: 'قاعة 1', recipientUids: [], createdAt: t, updatedAt: t }));
  await assertSucceeds(as('T1').collection('study_materials').doc('M1').set({ teacherId: 'T1', teacherName: 'أ', groupName: 'أ', materialType: 'HOMEWORK', title: 'واجب', description: 'd', resourceUrl: 'https://x.com/a', dueDateLabel: '2026-12-20', recipientUids: [], createdAt: t, updatedAt: t }));
  await assertFails(as('T2').collection('class_schedules').doc('C2').set({ teacherId: 'T1', teacherName: 'أ', groupName: 'أ', dayOfWeek: 'SAT', startTime: '16:00', recipientUids: [], createdAt: t, updatedAt: t }));
});

const ticket = { reporterUid: 'T1', reporterName: 'أ', reporterEmail: 'a@b.c', reporterRole: 'TEACHER', affiliatedTeacherId: 'T1', affiliatedTeacherName: 'أ', category: 'TECHNICAL', subject: 's', description: 'd', status: 'OPEN', createdAt: t, updatedAt: t };
test('support ticket: new web payload ok, OLD payload (ownerReply:null) denied, owner reply ok', async () => {
  await env.clearFirestore();
  await seedTeacher();
  await assertSucceeds(as('T1').collection('support_tickets').doc('K1').set(ticket));
  await assertFails(as('T1').collection('support_tickets').doc('K2').set({ ...ticket, ownerReply: null }));
  await assertSucceeds(owner().collection('support_tickets').doc('K1').update({ status: 'RESOLVED', ownerReply: 'تم', updatedAt: new Date(Date.now() - 1000) }));
});

const plan = { name: 'Pro', tier: 'PREMIUM', price: 275, currency: 'ج.م', durationDays: 30, maxStudents: 300, maxAssistants: 2, description: 'd', active: true, createdAt: t, updatedAt: t };
test('plans readable by teachers only when active', async () => {
  await env.clearFirestore();
  await seedTeacher();
  await env.withSecurityRulesDisabled(async (s) => { await s.firestore(DB).collection('platform_owners').doc('OWN').set({ seeded: true }); });
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    await f.collection('platform_plans').doc('pro').set(plan);
    await f.collection('platform_plans').doc('old').set({ ...plan, active: false });
  });
  await assertSucceeds(as('T1').collection('platform_plans').where('active', '==', true).get());
  await assertFails(as('T1').collection('platform_plans').get());
  await assertFails(as('T1').collection('platform_plans').doc('pro').set(plan));
});

test('platform_settings/payment: any user reads, only owner writes', async () => {
  await env.clearFirestore();
  await seedTeacher();
  await assertSucceeds(owner().collection('platform_settings').doc('payment').set({ instapay: 'a@instapay', vodafoneCash: '010', gatewayUrl: '', instructions: 'i', updatedAt: t }));
  await assertSucceeds(as('T1').collection('platform_settings').doc('payment').get());
  await assertFails(as('T1').collection('platform_settings').doc('payment').set({ instapay: 'x', updatedAt: t }));
  await assertFails(as('T1').collection('platform_settings').get());
});

const req = { teacherId: 'T1', workspaceCode: 'TCH-ABCDE', teacherName: 'أ', planId: 'pro', planName: 'Pro', amount: 275, currency: 'ج.م', method: 'INSTAPAY', reference: '123', status: 'PENDING', createdAt: t, updatedAt: t };
test('plan_requests lifecycle', async () => {
  await env.clearFirestore();
  await seedTeacher();
  await assertSucceeds(as('T1').collection('plan_requests').doc('R1').set({ ...req, proofImage: 'data:image/jpeg;base64,AAAA' }));
  await assertFails(as('T2').collection('plan_requests').doc('R2').set(req)); // spoofed teacherId
  await assertFails(as('T1').collection('plan_requests').doc('R3').set({ ...req, status: 'APPROVED' }));
  await assertFails(as('T1').collection('plan_requests').doc('R4').set({ ...req, proofImage: 'x'.repeat(400001) }));
  await assertFails(as('T1').collection('plan_requests').doc('R5').set({ ...req, extra: 1 }));
  // visibility
  await assertSucceeds(as('T1').collection('plan_requests').where('teacherId', '==', 'T1').get());
  await assertFails(as('T2').collection('plan_requests').where('teacherId', '==', 'T1').get());
  await assertFails(as('T1').collection('plan_requests').get());
  await assertSucceeds(owner().collection('plan_requests').orderBy('createdAt', 'desc').get());
  // teacher cannot self-approve
  await assertFails(as('T1').collection('plan_requests').doc('R1').update({ status: 'APPROVED', updatedAt: new Date(Date.now() - 500) }));
  // owner approves / rejects with note
  const later = new Date(Date.now() - 500);
  await assertSucceeds(owner().collection('plan_requests').doc('R1').update({ status: 'APPROVED', reviewedAt: later, updatedAt: later }));
  await assertFails(owner().collection('plan_requests').doc('R1').update({ status: 'REJECTED', updatedAt: later })); // not pending anymore
});
