// Email verification at sign-up, rules side.
//  - A teacher can create the TEACHER profile and open a workspace only with a confirmed email address.
//  - The sign-up form waits in /pending_teacher_signups/{uid} (private to the signer) until the address is confirmed.
// Students are held back by the callables instead (submitEnrollmentRequest / redeemStudentInviteLink): see functions/test.
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const allOn = { whatsappAlerts: true, qrAttendance: true, nfcAttendance: true, examsModule: true, financialReports: true, multiTeacher: true };
const past = (ms = 500) => new Date(Date.now() - ms);
let env;

// email_verified: true is what Firebase puts in the ID token once the address is confirmed (and for Google accounts).
const verified = (uid) => env.authenticatedContext(uid, { email_verified: true }).firestore(DB);
const unverified = (uid) => env.authenticatedContext(uid, { email_verified: false }).firestore(DB);
const noClaim = (uid) => env.authenticatedContext(uid).firestore(DB);
const anon = () => env.unauthenticatedContext().firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore(DB)));
// withSecurityRulesDisabled resolves to nothing, so the answer is carried out through a variable.
const exists = async (p) => {
  let found;
  await seed(async (f) => { found = (await f.doc(p).get()).exists; });
  return found;
};
const parkedRef = (d, uid) => d.collection('pending_teacher_signups').doc(uid);

const user = (uid, o = {}) => ({ userId: uid, displayName: 'مدرس', email: 'a@b.co', accountMode: 'TEACHER', webPortalAllowed: true, subject: 'math', educationalStage: '', phone: '', workspaceCode: 'TCH-AAAAA', createdAt: past(), updatedAt: past(), ...o });
const workspace = (uid, o = {}) => ({ createdByUid: uid, ownerUid: uid, teacherName: 'مدرس', subject: 'math', educationalStage: '', teacherPhone: '', workspaceCode: 'TCH-AAAAA', status: 'ACTIVE', planId: 'free', planName: 'مجاني', planMaxStudents: null, planMaxAssistants: null, planFeatures: allOn, subscriptionStatus: 'active', studentsCount: 0, assistantsCount: 0, createdAt: past(), updatedAt: past(), ...o });
const parked = (uid, o = {}) => ({ userId: uid, displayName: 'مدرس', email: 'a@b.co', subject: 'math', educationalStage: 'ثانوي', phone: '01000000000', createdAt: past(), updatedAt: past(), ...o });

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'gen-lang-client-0125290990', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(async () => env && env.cleanup());
beforeEach(async () => env.clearFirestore());

test('a workspace can be opened only by a signer whose email is confirmed', async () => {
  const open = (d, uid) => d.doc('teacher_workspaces/TCH-AAAAA').set(workspace(uid));
  await assertFails(open(noClaim('T1'), 'T1')); // the token has no email_verified claim
  await assertFails(open(unverified('T1'), 'T1')); // email_verified: false
  await assertFails(open(anon(), 'T1'));
  await assertSucceeds(open(verified('T1'), 'T1'));
});

test('the TEACHER profile can be created only by a signer whose email is confirmed', async () => {
  const profile = (d, uid) => d.doc(`users/${uid}`).set(user(uid, { workspaceCode: null }));
  await assertFails(profile(noClaim('T1'), 'T1'));
  await assertFails(profile(unverified('T1'), 'T1'));
  await assertSucceeds(profile(verified('T1'), 'T1'));
});

test('finishing the sign-up (profile + workspace + parked form removed) works only after confirmation', async () => {
  const finish = (d, uid) => {
    const b = d.batch();
    b.set(d.doc(`users/${uid}`), user(uid));
    b.set(d.doc('teacher_workspaces/TCH-AAAAA'), workspace(uid));
    b.delete(parkedRef(d, uid));
    return b.commit();
  };
  await seed((f) => f.doc('pending_teacher_signups/T1').set(parked('T1')));
  await assertFails(finish(unverified('T1'), 'T1'));
  // all or nothing: the form is still parked and neither document was written
  assert.equal(await exists('users/T1'), false);
  assert.equal(await exists('teacher_workspaces/TCH-AAAAA'), false);
  assert.equal(await exists('pending_teacher_signups/T1'), true);
  await assertSucceeds(finish(verified('T1'), 'T1'));
  assert.equal(await exists('users/T1'), true);
  assert.equal(await exists('teacher_workspaces/TCH-AAAAA'), true);
  assert.equal(await exists('pending_teacher_signups/T1'), false);
});

test('confirming the email does not let a signer take someone else workspace or profile', async () => {
  await seed((f) => f.doc('teacher_workspaces/TCH-AAAAA').set(workspace('T1')));
  const d = verified('T2');
  await assertFails(d.doc('users/T2').set(user('T2'))); // TCH-AAAAA belongs to T1
  await assertFails(d.doc('users/T1').set(user('T1'))); // a profile for another uid
});

test('an admin can still create a workspace for a teacher: no email claim is needed', async () => {
  await seed((f) => f.doc('platform_owners/OWN').set({ seeded: true }));
  await assertSucceeds(noClaim('OWN').doc('teacher_workspaces/TCH-ADMIN').set({
    createdByUid: 'OWN', teacherName: 'مدرس', subject: 'math', workspaceCode: 'TCH-ADMIN', status: 'ACTIVE', createdAt: past(), updatedAt: past(),
  }));
});

test('student profiles are not held back by the teacher gate (students are checked by the callables)', async () => {
  await assertSucceeds(noClaim('S1').doc('users/S1').set({ userId: 'S1', displayName: 'طالب', accountMode: 'STUDENT', webPortalAllowed: false, phone: '01000000000', createdAt: past(), updatedAt: past() }));
});

test('pending_teacher_signups: the signer creates, reads, updates and deletes only their own form', async () => {
  const d = unverified('T1'); // the form is written exactly while the address is not confirmed yet
  await assertSucceeds(parkedRef(d, 'T1').get()); // the resume check reads it before it exists
  await assertSucceeds(parkedRef(d, 'T1').set(parked('T1')));
  await assertSucceeds(parkedRef(d, 'T1').get());
  await assertSucceeds(parkedRef(d, 'T1').set(parked('T1', { displayName: 'اسم جديد' }))); // overwrite
  await assertSucceeds(parkedRef(d, 'T1').update({ phone: '01111111111', updatedAt: past() }));
  await assertSucceeds(parkedRef(d, 'T1').delete());
});

test('pending_teacher_signups: nobody else can read, write or delete it, and it cannot be listed', async () => {
  await seed((f) => f.doc('pending_teacher_signups/T1').set(parked('T1')));
  await seed((f) => f.doc('platform_owners/OWN').set({ seeded: true }));
  for (const other of [unverified('T2'), verified('T2'), noClaim('OWN'), anon()]) {
    await assertFails(parkedRef(other, 'T1').get());
    await assertFails(parkedRef(other, 'T1').set(parked('T1')));
    await assertFails(parkedRef(other, 'T1').update({ displayName: 'x', updatedAt: past() }));
    await assertFails(parkedRef(other, 'T1').delete());
  }
  // a signer cannot park a form under another uid, nor for another user under their own uid
  await assertFails(parkedRef(unverified('T2'), 'T3').set(parked('T3')));
  await assertFails(parkedRef(unverified('T2'), 'T2').set(parked('T3')));
  // listing is closed to everyone, the owner included
  await assertFails(unverified('T1').collection('pending_teacher_signups').get());
  await assertFails(unverified('T1').collection('pending_teacher_signups').where('userId', '==', 'T1').get());
  await assertFails(noClaim('OWN').collection('pending_teacher_signups').get());
});

test('pending_teacher_signups: only the expected fields, sizes, types and a valid referral code', async () => {
  const put = (o) => parkedRef(unverified('T1'), 'T1').set(parked('T1', o));
  const without = (k) => {
    const x = parked('T1');
    delete x[k];
    return parkedRef(unverified('T1'), 'T1').set(x);
  };
  for (const k of ['userId', 'displayName', 'subject', 'createdAt', 'updatedAt']) await assertFails(without(k));
  await assertFails(put({ accountMode: 'PLATFORM_OWNER' })); // unknown keys
  await assertFails(put({ workspaceCode: 'TCH-AAAAA' }));
  await assertFails(put({ displayName: '' }));
  await assertFails(put({ displayName: 'x'.repeat(81) }));
  await assertFails(put({ displayName: 123 }));
  await assertFails(put({ subject: '' }));
  await assertFails(put({ subject: 'x'.repeat(81) }));
  await assertFails(put({ email: 'x'.repeat(161) }));
  await assertFails(put({ educationalStage: 'x'.repeat(81) }));
  await assertFails(put({ phone: '1'.repeat(31) }));
  await assertFails(put({ userId: 'T2' })); // must be the signer
  await assertFails(put({ createdAt: new Date(Date.now() + 3_600_000) })); // from the future
  await assertFails(put({ updatedAt: '2026-12-22' })); // not a timestamp
  for (const bad of ['ref-abcd', 'REF-', 'REF-AB', 'REF-ABCDEFGHIJKLM', 'REF-AB CD', 'REF-AB-CD', 42]) {
    await assertFails(put({ referralCode: bad }));
  }
  await assertSucceeds(put({})); // the honest shape passes, so the denials above are about the fields
  await assertSucceeds(put({ referralCode: 'REF-AB12' }));
  await assertSucceeds(put({ referralCode: 'REF-ABCDEFGHIJKL' }));
  await assertSucceeds(put({ displayName: 'x'.repeat(80), subject: 'x'.repeat(80), email: 'x'.repeat(160), educationalStage: 'x'.repeat(80), phone: '1'.repeat(30) }));
});
