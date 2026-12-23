// A teacher who is hidden from the directory is not readable by the public, by any route.
const { test, before, after } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const profile = (id, listingStatus) => ({ teacherId: id, displayName: id, approvalStatus: 'approved', isPubliclyVisible: true, listingStatus });
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-directory-rules', firestore: { rules: readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') } });
  await env.withSecurityRulesDisabled(async (c) => {
    const f = c.firestore(DB);
    for (const [id, s] of [['SHOWN', 'PUBLISHED'], ['HID', 'HIDDEN'], ['WAIT', 'PENDING_REVIEW']]) await f.doc(`public_teachers/${id}`).set(profile(id, s));
  });
});
after(() => env.cleanup());

test('visitors and other accounts read only published teachers; the teacher always reads their own page', async () => {
  const visitor = env.unauthenticatedContext().firestore(DB);
  const other = env.authenticatedContext('KID', { email: 'k@example.com', email_verified: true }).firestore(DB);
  for (const db of [visitor, other]) {
    await assertSucceeds(db.doc('public_teachers/SHOWN').get());
    for (const id of ['HID', 'WAIT']) await assertFails(db.doc(`public_teachers/${id}`).get());
    await assertFails(db.collection('public_teachers').where('approvalStatus', '==', 'approved').where('isPubliclyVisible', '==', true).limit(50).get());
    await assertSucceeds(db.collection('public_teachers').where('approvalStatus', '==', 'approved').where('isPubliclyVisible', '==', true).where('listingStatus', '==', 'PUBLISHED').limit(50).get());
  }
  await assertSucceeds(env.authenticatedContext('HID', { email: 'h@example.com', email_verified: true }).firestore(DB).doc('public_teachers/HID').get());
});
