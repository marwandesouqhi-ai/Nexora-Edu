// Fields the server adds to a document must not stop its owner from editing the rest, and stay out of the owner's reach.
const { test, before, beforeEach, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
let env;
const as = (uid) => env.authenticatedContext(uid, { email_verified: true }).firestore(DB);
const seed = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore(DB)));
// The rules refuse a time after the server's own; this machine and the emulator can differ by some milliseconds.
const past = () => new Date(Date.now() - 2000);
const page = (over = {}) => ({ teacherId: 'T1', displayName: 'أ. كريم', bio: 'x', listingStatus: 'DRAFT', approvalStatus: 'draft', isPubliclyVisible: false, verified: false, featured: false, createdAt: past(), updatedAt: past(), ...over });
const lesson = (over = {}) => ({ teacherId: 'T1', title: 'حصة', groupId: 'ALL', type: 'LIVE', provider: 'JITSI', url: 'https://meet.jit.si/x', requiresActiveSubscription: true, isPublished: true, attendanceCount: 0, createdAt: past(), updatedAt: past(), ...over });
const STAFF = {
  ON: { canManageLessons: true, canManageRequests: true },
  OFF: { canManageLessons: false, canManageRequests: false, canManageStudents: true, canSendGroupMessages: true },
  OLD: { canManageStudents: true },
};

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'nexora-rules-server-fields',
    firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) },
  });
});
beforeEach(async () => {
  await env.clearFirestore();
  await seed(async (db) => {
    for (const t of ['T1', 'T2']) await db.doc(`users/${t}`).set({ userId: t, accountMode: 'TEACHER' });
    await db.doc('platform_owners/OWN').set({ uid: 'OWN' });
    await db.doc('admin_team/BILL').set({ uid: 'BILL', active: true, permissions: { canManageBilling: true } });
    await db.doc('admin_team/ADS').set({ uid: 'ADS', active: true, permissions: { canManageAds: true } });
    for (const [uid, perms] of Object.entries(STAFF)) await db.doc(`staff_access/${uid}`).set({ teacherId: 'T1', active: true, ...perms });
    await db.doc('public_teachers/T1').set(page({ averageRating: 4.5, ratingsCount: 2, ratingsSum: 9 }));
    await db.doc('online_lessons/L1').set(lesson({ liveNotifiedAt: past() }));
    await db.doc('enrollment_requests/R1').set({ teacherId: 'T1', studentUid: 'KID', status: 'PENDING' });
  });
});
after(async () => { if (env) await env.cleanup(); });

test('a teacher with reviews can still edit the public page and send it for review, but not the rating', async () => {
  const ref = as('T1').doc('public_teachers/T1');
  await assertSucceeds(ref.update({ bio: 'جديد', updatedAt: past() }));
  await assertSucceeds(ref.update({ listingStatus: 'PENDING_REVIEW', approvalStatus: 'pending', submittedForReviewAt: past(), updatedAt: past() }));
  await assertFails(ref.update({ averageRating: 5 }));
  await assertFails(ref.update({ ratingsCount: 100, ratingsSum: 500 }));
  await assertSucceeds(as('OWN').doc('public_teachers/T1').update({ verified: true, updatedAt: past() }));
  await assertFails(as('OWN').doc('public_teachers/T1').update({ averageRating: 5 }));
  await assertSucceeds(as('T2').doc('public_teachers/T2').set(page({ teacherId: 'T2' })));
  await seed((db) => db.doc('public_teachers/T2').delete());
  await assertFails(as('T2').doc('public_teachers/T2').set(page({ teacherId: 'T2', averageRating: 5 })));
});

test('a teacher can save every field of the page at once, with every field already filled', async () => {
  const filled = { phone: '01000000000', subjects: ['a'], gradeLevels: ['b'], serviceModes: ['ONLINE'], governorate: 'g', city: 'c', area: 'a', centerName: 'c', addressHint: 'h', onlinePlatform: 'z', sampleVideoUrl: 'https://x.y/z', locationLat: 30, locationLng: 31, minMonthlyFee: 100, onlineMonthlyFee: 100, offlineMonthlyFee: 100, currency: 'EGP', submittedForReviewAt: past(), reviewNote: 'n', rejectionReason: 'r', reviewedAt: past(), totalActiveOfferings: 1, commissionSuspended: false, averageRating: 4.5, ratingsCount: 2, ratingsSum: 9 };
  await seed((db) => db.doc('public_teachers/T1').set(page(filled)));
  const ref = as('T1').doc('public_teachers/T1');
  await assertSucceeds(ref.update({ displayName: 'n', bio: 'n', phone: null, subjects: ['q'], gradeLevels: ['q'], serviceModes: ['OFFLINE'], governorate: 'n', city: 'n', area: 'n', centerName: 'n', addressHint: 'n', onlinePlatform: 'n', sampleVideoUrl: '', locationLat: null, locationLng: null, minMonthlyFee: 0, onlineMonthlyFee: null, offlineMonthlyFee: null, currency: 'USD', listingStatus: 'PENDING_REVIEW', approvalStatus: 'pending', submittedForReviewAt: past(), updatedAt: past() }));
  for (const bad of [{ bio: 'x'.repeat(1001) }, { displayName: 5 }, { subjects: 'x' }, { locationLat: 91 }, { minMonthlyFee: -1 }, { onlineMonthlyFee: 100001 }, { submittedForReviewAt: 'x' }, { listingStatus: 'PUBLISHED' }, { approvalStatus: 'approved' }, { updatedAt: new Date(Date.now() + 60000) }, { extra: 1 }]) await assertFails(ref.update(bad));
});

test('on the public page each writer stays within their own fields', async () => {
  await seed((db) => db.doc('admin_team/TEAM').set({ uid: 'TEAM', active: true, permissions: { canManageTeachers: true } }));
  const at = (uid) => as(uid).doc('public_teachers/T1');
  for (const own of [{ verified: true }, { featured: true }, { reviewNote: 'x' }, { isPubliclyVisible: true }, { rejectionReason: 'x' }, { reviewedAt: past() }, { totalActiveOfferings: 5 }, { commissionSuspended: true }, { createdAt: past() }, { teacherId: 'T2' }]) await assertFails(at('T1').update(own));
  for (const uid of ['OWN', 'TEAM']) {
    await assertSucceeds(at(uid).update({ listingStatus: 'PUBLISHED', approvalStatus: 'approved', isPubliclyVisible: true, verified: true, featured: true, reviewNote: 'ok', rejectionReason: null, reviewedAt: past(), updatedAt: past() }));
    for (const bad of [{ bio: 'other' }, { verified: 'yes' }, { reviewNote: 'x'.repeat(501) }, { listingStatus: 'OTHER' }]) await assertFails(at(uid).update(bad));
  }
  for (const uid of ['T2', 'BILL', 'ADS', 'ON']) for (const ch of [{ bio: 'other' }, { verified: false }]) await assertFails(at(uid).update(ch));
});

test('the directory list opens for the billing member too', async () => {
  await assertSucceeds(as('BILL').collection('public_teachers').limit(50).get());
  await assertFails(as('ADS').collection('public_teachers').limit(50).get());
});

test('a lesson the group was told about can still be edited and hidden', async () => {
  const ref = as('T1').doc('online_lessons/L1');
  await assertSucceeds(ref.update({ url: 'https://meet.jit.si/y', title: 'حصة 2', updatedAt: past() }));
  await assertSucceeds(ref.update({ isPublished: false, updatedAt: past() }));
  await assertFails(ref.update({ liveNotifiedAt: null }));
  await assertSucceeds(as('T1').doc('online_lessons/L2').set(lesson()));
  await assertFails(as('T1').doc('online_lessons/L3').set(lesson({ liveNotifiedAt: past() })));
});

test('the lessons and requests switches of an assistant decide, and accounts from before them keep what they had', async () => {
  for (const [uid, check] of [['ON', assertSucceeds], ['OLD', assertSucceeds], ['OFF', assertFails]]) {
    const db = as(uid);
    await check(db.collection('online_lessons').where('teacherId', '==', 'T1').limit(50).get());
    await check(db.doc('online_lessons/L1').update({ title: uid, updatedAt: past() }));
    await check(db.collection('enrollment_requests').where('teacherId', '==', 'T1').limit(50).get());
  }
});

test('attendance of a large teacher: more than 500 marks in a day, up to 2000', async () => {
  const day = (n) => ({ teacherId: 'T1', dateKey: '2026-12-20', entries: Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, { status: 'PRESENT' }])), updatedAt: past() });
  await assertSucceeds(as('T1').doc('attendance_sessions/T1_2026-12-20').set(day(600)));
  await assertFails(as('T1').doc('attendance_sessions/T1_2026-12-20').set(day(2001)));
});
