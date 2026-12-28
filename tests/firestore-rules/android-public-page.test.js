// What the Android app sends when a teacher saves the public page (PublicPageRules.kt), in every state of the page.
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertSucceeds } = require('@firebase/rules-unit-testing');
const firebase = require('firebase/compat/app').default;
require('firebase/compat/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const hp = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8086').split(':');
const now = () => firebase.firestore.FieldValue.serverTimestamp();
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-android-page', firestore: { rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'), host: hp[0], port: Number(hp[1]) } });
  await env.withSecurityRulesDisabled((c) => c.firestore(DB).doc('users/T1').set({ userId: 'T1', accountMode: 'TEACHER' }));
});
after(async () => { if (env) await env.cleanup(); });

const form = (listingStatus, approvalStatus) => ({ displayName: 'أ. كريم', bio: 'نبذة', phone: '01000000000', governorate: 'الجيزة', city: 'الدقي', centerName: '', minMonthlyFee: 200, listingStatus, approvalStatus, updatedAt: now(), ...(listingStatus === 'PENDING_REVIEW' ? { submittedForReviewAt: now() } : {}) });
const first = { teacherId: 'T1', subjects: ['فيزياء'], gradeLevels: [], serviceModes: ['ONLINE'], addressHint: '', onlinePlatform: '', onlineMonthlyFee: 0, offlineMonthlyFee: 0, currency: 'EGP', isPubliclyVisible: false };

test('the first save, as a draft or sent for review', async () => {
  const ref = env.authenticatedContext('T1', { email_verified: true }).firestore(DB).doc('public_teachers/T1');
  for (const s of [['DRAFT', 'draft'], ['PENDING_REVIEW', 'pending']]) {
    await env.withSecurityRulesDisabled((c) => c.firestore(DB).doc('public_teachers/T1').delete());
    await assertSucceeds(ref.set({ ...first, ...form(...s) }));
  }
});

test('an edit is accepted in every state of the page', async () => {
  const ref = env.authenticatedContext('T1', { email_verified: true }).firestore(DB).doc('public_teachers/T1');
  for (const [from, to] of [
    [['DRAFT', 'draft'], ['DRAFT', 'draft']], [['DRAFT', 'draft'], ['PENDING_REVIEW', 'pending']],
    [['PENDING_REVIEW', 'pending'], ['DRAFT', 'pending']], [['PENDING_REVIEW', 'pending'], ['PENDING_REVIEW', 'pending']],
    [['REJECTED', 'rejected'], ['DRAFT', 'rejected']], [['REJECTED', 'rejected'], ['PENDING_REVIEW', 'pending']],
    [['PUBLISHED', 'approved'], ['PUBLISHED', 'approved']],
    [['HIDDEN', 'approved'], ['DRAFT', 'approved']], [['HIDDEN', 'approved'], ['PENDING_REVIEW', 'approved']],
  ]) {
    await env.withSecurityRulesDisabled((c) => c.firestore(DB).doc('public_teachers/T1').set({ ...first, displayName: 'x', listingStatus: from[0], approvalStatus: from[1], averageRating: 4, ratingsCount: 1, ratingsSum: 4 }));
    await assertSucceeds(ref.update(form(...to)));
  }
});
