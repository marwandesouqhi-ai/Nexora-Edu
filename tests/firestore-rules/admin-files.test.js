// The platform team in Storage: which files the owner and each permission open or change (functions/adminClaims.js).
// Needs the Firestore and Storage emulators (npm test).
const { test, before, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const sp = (process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199').split(':');
let env;
const files = (uid, c = {}) => env.authenticatedContext(uid, c).storage();
const OWNER = () => files('OWN', { adminOwner: true });
const INSPECT = () => files('INS', { adminInspect: true });
const ADS = () => files('ADS', { adminAds: true });
/** Other people: a team member without a file permission, a stopped one, a teacher, an assistant, forged values. */
const OTHERS = () => [files('SUPP', { waInbox: true }), files('EX'), files('T2'), files('A1', { staffOf: 'T2', staffExams: true, staffMaterials: true, staffPayments: true }), files('EVIL', { adminOwner: 'true', adminInspect: 1, adminAds: 'yes' })];
const webp = { contentType: 'image/webp' };
const put = (st, p) => st.ref(p).put(new Uint8Array(100), webp).then((x) => x);
const open = (st, p) => st.ref(p).getDownloadURL();

const PRIVATE = ['receipts/T1/r.webp', `receipts/T1/STU1/${'p'.repeat(20)}.webp`, 'avatars/T1/a.webp', 'materials/T1/m.webp', 'exam_files/T1/E1/x.webp'];
const WHATSAPP = 'whatsapp_media/201000000000/w.webp';
const seed = () => env.withSecurityRulesDisabled(async (c) => {
  for (const p of [...PRIVATE, WHATSAPP, 'ads/AD1/b.webp']) await put(c.storage(), p);
});

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'gen-lang-client-0125290990',
    storage: { rules: fs.readFileSync(path.resolve(__dirname, '../../storage.rules'), 'utf8'), host: sp[0], port: Number(sp[1]) },
  });
  await seed();
});
after(async () => env && env.cleanup());

test('the owner and the workspace inspector open a teacher\'s files, nobody else on the team does', async () => {
  for (const p of PRIVATE) {
    await assertSucceeds(open(OWNER(), p));
    await assertSucceeds(open(INSPECT(), p));
    await assertFails(open(ADS(), p));
    for (const st of OTHERS()) await assertFails(open(st, p));
  }
});

test('only the owner deletes stored files, student receipts and WhatsApp pictures included', async () => {
  for (const p of [...PRIVATE, WHATSAPP]) for (const st of [INSPECT(), ADS(), ...OTHERS()]) await assertFails(st.ref(p).delete());
  for (const st of [files('STU1'), files('T1')]) await assertFails(st.ref(PRIVATE[1]).delete());
  for (const p of [PRIVATE[1], WHATSAPP]) await assertFails(put(OWNER(), p)); // removed, never replaced
  for (const p of [...PRIVATE, WHATSAPP]) await assertSucceeds(OWNER().ref(p).delete());
  await seed();
});

test('an inspector reads only', async () => {
  for (const p of ['receipts/T1/n.webp', 'avatars/T1/n.webp', 'materials/T1/n.webp', 'exam_files/T1/E1/n.webp']) await assertFails(put(INSPECT(), p));
});

test('ad pictures: seen by all, changed by the owner and the ads permission', async () => {
  await assertSucceeds(open(env.unauthenticatedContext().storage(), 'ads/AD1/b.webp'));
  for (const st of [OWNER(), ADS()]) {
    await assertSucceeds(put(st, 'ads/AD2/n.webp'));
    await assertSucceeds(st.ref('ads/AD2/n.webp').delete());
  }
  for (const st of [INSPECT(), ...OTHERS()]) {
    await assertFails(put(st, 'ads/AD3/n.webp'));
    await assertFails(st.ref('ads/AD1/b.webp').delete());
  }
});
