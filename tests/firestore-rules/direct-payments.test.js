// Receipts, activity, invoices and online attendance: who can read what, and that no browser can write any of it.
// Needs the Firestore and Storage emulators (npm test).
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
const sp = (process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199').split(':');
const read = (f) => fs.readFileSync(path.resolve(__dirname, '../..', f), 'utf8');
const t = new Date(Date.now() - 2000);
const PAY = 'p'.repeat(20);
const RECEIPT = `receipts/T1/STU1/${PAY}.webp`;
const REVIEWER = { staffOf: 'T1', staffExams: false, staffMaterials: false, staffPayments: true };
let env;
const as = (uid, c = {}) => env.authenticatedContext(uid, c).firestore(DB);
const files = (uid, c = {}) => env.authenticatedContext(uid, c).storage();
const anonFiles = () => env.unauthenticatedContext().storage();
const webp = (bytes = 100) => new Uint8Array(bytes);
const put = (st, p, data = webp(), contentType = 'image/webp') => st.ref(p).put(data, { contentType }).then((x) => x);

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'gen-lang-client-0125290990',
    firestore: { rules: read('firestore.rules'), host: hp[0], port: Number(hp[1]) },
    storage: { rules: read('storage.rules'), host: sp[0], port: Number(sp[1]) },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore(DB);
    await d.doc('platform_owners/OWN').set({ seeded: true });
    const team = (uid, permissions) => d.doc(`admin_team/${uid}`).set({ active: true, permissions });
    await team('BILL', { canManageBilling: true });
    await team('SUPP', { canManageSupport: true });
    await team('SEC', { canViewSecurity: true });
    for (const u of ['STU1', 'STU2']) await d.doc(`device_sessions/${u}_d`).set({ uid: u, ip: '1.2.3.4', active: true, lastAt: t });
    for (const c of ['auth_email_daily', 'auth_email_log', 'auth_email_limits']) await d.doc(`${c}/x`).set({ verify: 1 });
    await d.doc('users/STU1').set({ userId: 'STU1', displayName: 'أحمد', accountMode: 'STUDENT', webPortalAllowed: false, createdAt: t, updatedAt: t });
    await d.doc('login_events/e1').set({ uid: 'STU1', type: 'LOGIN', at: t });
    const staff = (uid, teacherId, perms, active = true) =>
      d.doc(`staff_access/${uid}`).set({ assistantUid: uid, teacherId, teacherName: 'م', assistantName: 'ا', assistantCode: 'AST-1', active, canScanQr: true, canManageStudents: true, canManageSubscriptions: true, canSendGroupMessages: true, ...perms, createdAt: t, updatedAt: t });
    await staff('AREV', 'T1', { canReviewPayments: true });
    await staff('ANO', 'T1', {});
    await staff('AOFF', 'T1', { canReviewPayments: true }, false);
    await staff('AT2', 'T2', { canReviewPayments: true });
    for (const [id, teacherId, studentUid] of [['P1', 'T1', 'STU1'], ['P1b', 'T1', 'STU1b'], ['P2', 'T2', 'STU2']]) {
      await d.doc(`manual_payments/${id}`).set({ teacherId, studentUid, studentId: 'x', status: 'pending_review', needsReview: true, createdAt: t });
      await d.doc(`manual_payments/${id}/events/e`).set({ to: 'pending_review' });
      await d.doc(`manual_payments/${id}/private/fraud`).set({ sameTeacher: [] });
    }
    for (const T of ['T1', 'T2']) {
      await d.doc(`teacher_payment_settings/${T}`).set({ teacherId: T, instapay: 'a@instapay', wallets: [] });
      await d.doc(`staff_notifications/R${T}`).set({ teacherId: T, audience: 'REVIEWERS', createdAt: t });
      await d.doc(`staff_notifications/O${T}`).set({ teacherId: T, audience: 'TEACHER', createdAt: t });
      for (const c of ['student_activity', 'active_counts', 'billing_snapshots', 'billing_invoices', 'billing_disputes', 'billing_alerts', 'lesson_views', 'lesson_attendance_logs']) {
        await d.doc(`${c}/${T}_2026-12`).set({ teacherId: T, monthKey: '2026-12', activeCount: 3, amount: 30, status: 'OPEN', students: [], presence: 'PARTIAL' });
      }
      await d.doc(`billing_invoices/${T}_2026-12/events/e`).set({ type: 'ISSUED' });
    }
    await d.doc('subscriptions/x_2026-12').set({ teacherId: 'T1', studentUid: 'STU1', status: 'UNPAID', manualPayment: { id: 'P1', status: 'pending_review' } });
    for (const c of ['payment_references', 'receipt_images', 'payment_day_limits', 'notification_state', 'lesson_codes']) await d.doc(`${c}/x`).set({ teacherId: 'T1', studentUid: 'STU1', code: '1234' });
    await ctx.storage().ref(RECEIPT).put(webp(), { contentType: 'image/webp' });
  });
});
after(async () => env && env.cleanup());

const own = (db, col, field, val) => db.collection(col).where(field, '==', val).get();

test('a student reads only their own payments', async () => {
  const s = as('STU1');
  await assertSucceeds(s.doc('manual_payments/P1').get());
  await assertSucceeds(own(s, 'manual_payments', 'studentUid', 'STU1'));
  for (const id of ['P1b', 'P2']) await assertFails(s.doc(`manual_payments/${id}`).get());
  await assertFails(own(s, 'manual_payments', 'studentUid', 'STU1b'));
  await assertFails(own(s, 'manual_payments', 'teacherId', 'T1'));
  await assertFails(s.collection('manual_payments').get());
  // not who reviewed it or that the picture was seen before
  await assertFails(s.doc('manual_payments/P1/events/e').get());
  await assertFails(s.doc('manual_payments/P1/private/fraud').get());
});

test('a teacher reads only the payments sent to them', async () => {
  const t1 = as('T1');
  await assertSucceeds(own(t1, 'manual_payments', 'teacherId', 'T1'));
  await assertSucceeds(t1.doc('manual_payments/P1/events/e').get());
  await assertSucceeds(t1.doc('manual_payments/P1/private/fraud').get());
  await assertFails(own(t1, 'manual_payments', 'teacherId', 'T2'));
  for (const p of ['manual_payments/P2', 'manual_payments/P2/events/e', 'manual_payments/P2/private/fraud']) await assertFails(t1.doc(p).get());
});

test('an assistant needs the permission, for their own teacher, while active', async () => {
  await assertSucceeds(own(as('AREV'), 'manual_payments', 'teacherId', 'T1'));
  await assertSucceeds(as('AREV').doc('manual_payments/P1/events/e').get());
  await assertFails(as('AREV').doc('manual_payments/P2').get());
  for (const uid of ['ANO', 'AOFF', 'AT2']) {
    await assertFails(as(uid).doc('manual_payments/P1').get());
    await assertFails(own(as(uid), 'manual_payments', 'teacherId', 'T1'));
    await assertFails(as(uid).doc('manual_payments/P1/private/fraud').get());
  }
});

test('nobody changes a payment from a browser: status, reviewer, times, audit', async () => {
  for (const uid of ['STU1', 'T1', 'AREV', 'ANO', 'T2', 'OWN']) {
    const d = as(uid);
    await assertFails(d.doc('manual_payments/P1').update({ status: 'confirmed' }));
    await assertFails(d.doc('manual_payments/P1').update({ reviewedBy: uid, reviewedAt: t }));
    await assertFails(d.doc('manual_payments/P1').update({ autoConfirmedAt: t }));
    await assertFails(d.doc('manual_payments/P1').delete());
    await assertFails(d.collection('manual_payments').add({ teacherId: 'T1', studentUid: uid, status: 'confirmed' }));
    await assertFails(d.collection('manual_payments/P1/events').add({ to: 'confirmed' }));
    await assertFails(d.doc('manual_payments/P1/events/e').delete());
    // the document that opens the lessons
    await assertFails(d.doc('subscriptions/x_2026-12').update({ manualPayment: { id: 'P1', status: 'pending_review' } }));
    await assertFails(d.doc('subscriptions/x_2026-12').update({ status: 'PAID' }));
  }
});

test('payment settings: any signed-in user reads one teacher, no list, no browser writes', async () => {
  await assertSucceeds(as('STU1').doc('teacher_payment_settings/T1').get());
  await assertFails(env.unauthenticatedContext().firestore(DB).doc('teacher_payment_settings/T1').get());
  await assertFails(as('STU1').collection('teacher_payment_settings').get());
  for (const uid of ['T1', 'T2', 'AREV', 'STU1']) await assertFails(as(uid).doc('teacher_payment_settings/T1').set({ teacherId: 'T1', instapay: 'evil@instapay' }));
});

test('activity, counts, snapshots, invoices and disputes: own teacher and the billing admins only', async () => {
  for (const c of ['student_activity', 'active_counts', 'billing_snapshots', 'billing_invoices', 'billing_disputes']) {
    const p = `${c}/T1_2026-12`;
    for (const uid of ['T1', 'OWN', 'BILL']) await assertSucceeds(as(uid).doc(p).get());
    await assertSucceeds(own(as('T1'), c, 'teacherId', 'T1'));
    await assertFails(own(as('T2'), c, 'teacherId', 'T1'));
    for (const uid of ['T2', 'AREV', 'ANO', 'STU1', 'SUPP']) await assertFails(as(uid).doc(p).get());
    for (const uid of ['T1', 'T2', 'AREV', 'STU1', 'OWN', 'BILL']) {
      await assertFails(as(uid).doc(p).update({ activeCount: 0, amount: 0, status: 'PAID' }));
      await assertFails(as(uid).doc(p).delete());
      await assertFails(as(uid).doc(`${c}/T1_2027-01`).set({ teacherId: 'T1', monthKey: '2027-01', activeCount: 0 }));
    }
  }
  await assertFails(as('T1').doc('billing_alerts/T1_2026-12').get());
  await assertFails(as('T1').doc('billing_invoices/T1_2026-12/events/e').get());
  await assertSucceeds(as('BILL').doc('billing_alerts/T1_2026-12').get());
  await assertFails(as('BILL').doc('billing_alerts/T1_2026-12').update({ status: 'SEEN' }));
});

test('online attendance: the teacher reads it, nobody writes minutes or reads the check code', async () => {
  for (const c of ['lesson_attendance_logs', 'lesson_views']) {
    await assertSucceeds(own(as('T1'), c, 'teacherId', 'T1'));
    await assertFails(as('T2').doc(`${c}/T1_2026-12`).get());
    await assertFails(as('STU1').doc(`${c}/T1_2026-12`).get());
    for (const uid of ['T1', 'STU1']) await assertFails(as(uid).doc(`${c}/T1_2026-12`).update({ minutes: 60, presence: 'PRESENT' }));
  }
});

test('server bookkeeping is closed to everyone', async () => {
  for (const c of ['payment_references', 'receipt_images', 'payment_day_limits', 'notification_state', 'lesson_codes']) {
    for (const uid of ['T1', 'STU1', 'AREV', 'OWN']) {
      await assertFails(as(uid).doc(`${c}/x`).get());
      await assertFails(as(uid).doc(`${c}/x`).set({ code: '1' }));
    }
  }
});

test('bell: payment notes only for reviewers, invoice notes only for the teacher', async () => {
  const list = (uid, audience, T = 'T1') => as(uid).collection('staff_notifications').where('teacherId', '==', T).where('audience', '==', audience).get();
  await assertSucceeds(own(as('T1'), 'staff_notifications', 'teacherId', 'T1'));
  await assertSucceeds(list('AREV', 'REVIEWERS'));
  await assertFails(list('AREV', 'TEACHER'));
  await assertFails(list('ANO', 'REVIEWERS'));
  await assertFails(list('AREV', 'REVIEWERS', 'T2'));
  await assertFails(own(as('T1'), 'staff_notifications', 'teacherId', 'T2'));
});

test('an assistant cannot give themselves the permission', async () => {
  await assertFails(as('ANO').doc('staff_access/ANO').update({ canReviewPayments: true, updatedAt: new Date() }));
});

test('receipt picture: read by its student, the teacher and allowed assistants; never listed', async () => {
  const url = (st) => st.ref(RECEIPT).getDownloadURL();
  await assertSucceeds(url(files('STU1')));
  await assertSucceeds(url(files('T1')));
  await assertSucceeds(url(files('AREV', REVIEWER)));
  await assertFails(url(files('STU1b')));
  await assertFails(url(files('T2')));
  await assertFails(url(files('ANO', { staffOf: 'T1', staffExams: true, staffMaterials: true })));
  await assertFails(url(files('AT2', { ...REVIEWER, staffOf: 'T2' })));
  await assertFails(url(anonFiles()));
  for (const st of [files('STU1'), files('T1'), files('AREV', REVIEWER)]) {
    await assertFails(st.ref('receipts/T1/STU1').listAll());
    await assertFails(st.ref('receipts/T1').listAll());
  }
});

test('receipt upload: own folder, WebP, up to 500 KB, once', async () => {
  const s = files('STU1');
  const at = (c, ext = 'webp') => `receipts/T1/STU1/${c.repeat(20)}.${ext}`;
  await assertSucceeds(put(s, at('a')));
  await assertSucceeds(put(s, at('b'), webp(500 * 1024)));
  await assertFails(put(s, at('c'), webp(500 * 1024 + 1)));
  await assertFails(put(s, at('d'), webp(), 'image/png'));
  await assertFails(put(s, at('d'), webp(), 'application/pdf'));
  await assertFails(put(s, at('d', 'pdf'), webp()));
  await assertFails(put(s, at('e'), webp(0)));
  await assertFails(put(s, 'receipts/T1/STU1b/' + 'f'.repeat(20) + '.webp'));
  await assertFails(put(files('T1'), at('g')));
  await assertFails(put(anonFiles(), at('h')));
  await assertFails(put(s, RECEIPT)); // already sent: not replaced
  await assertFails(s.ref(RECEIPT).delete());
  await assertFails(files('T1').ref(RECEIPT).delete());
});

test('devices and the sign-in log: only the owner and the security permission read them, nobody writes them', async () => {
  for (const who of ['OWN', 'SEC']) {
    await assertSucceeds(as(who).collection('device_sessions').where('active', '==', true).get());
    await assertSucceeds(as(who).collection('login_events').get());
  }
  await assertSucceeds(as('STU1').doc('device_sessions/STU1_d').get());
  await assertFails(as('STU1').doc('device_sessions/STU2_d').get());
  await assertFails(own(as('STU1'), 'device_sessions', 'uid', 'STU1'));
  for (const who of ['STU1', 'T1', 'AREV', 'SUPP']) {
    await assertFails(as(who).collection('device_sessions').get());
    await assertFails(as(who).collection('login_events').get());
    await assertFails(as(who).doc('login_events/e1').get());
  }
  for (const who of ['STU1', 'SEC', 'OWN']) {
    await assertFails(as(who).doc('device_sessions/STU1_d').update({ active: false }));
    await assertFails(as(who).doc('device_sessions/STU1_d').delete());
    await assertFails(as(who).doc('login_events/new').set({ type: 'LOGIN' }));
    await assertFails(as(who).doc('login_events/e1').delete());
  }
});

test('the email log and its daily count are for the owner and the security permission; the turns are for nobody', async () => {
  for (const who of ['OWN', 'SEC']) for (const c of ['auth_email_daily', 'auth_email_log']) await assertSucceeds(as(who).collection(c).get());
  for (const who of ['STU1', 'T1', 'SUPP']) for (const c of ['auth_email_daily', 'auth_email_log']) await assertFails(as(who).collection(c).get());
  for (const who of ['STU1', 'OWN']) {
    await assertFails(as(who).doc('auth_email_limits/x').get());
    for (const c of ['auth_email_daily', 'auth_email_log', 'auth_email_limits']) await assertFails(as(who).doc(`${c}/x`).set({ verify: 0 }));
  }
});

test('a person marks their own welcome as seen, and only with a time', async () => {
  const now = new Date();
  await assertFails(as('STU2').doc('users/STU1').update({ welcomeSeenAt: now, updatedAt: now }));
  await assertFails(as('STU1').doc('users/STU1').update({ welcomeSeenAt: 'yes', updatedAt: now }));
  await assertSucceeds(as('STU1').doc('users/STU1').update({ welcomeSeenAt: now, updatedAt: now }));
});
