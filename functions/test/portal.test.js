// Run: firebase emulators:exec --only firestore "node --test functions/test"
const { test, before } = require('node:test');
const assert = require('node:assert');
const nodeCrypto = require('node:crypto');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const P = require('../portal');

const DB_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
let db;
before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
  initializeApp({ projectId: 'gen-lang-client-0125290990' });
  db = getFirestore(DB_ID);
});

const sha = (s) => nodeCrypto.createHash('sha256').update(s).digest('hex');
const student = (o = {}) => ({ teacherId: 'T1', teacherName: 'أ. أحمد', subject: 'فيزياء', fullName: 'علي', gradeLevel: '3ث', groupName: 'أ', phone: '0100 000 0001', guardianPhone: '٠١٢٠٠٠٠٠٠٠٢', monthlyFee: 100, currency: 'ج.م', joinCode: 'STU-ABCDE', ...o });

test('portal code and phone checks use timing-safe exact matching', () => {
  assert.equal(P.safeEqual('STU-ABCDE', 'stu-abcde'), true);
  assert.equal(P.safeEqual('STU-ABCDE', 'STU-ABCDE<script>'), false);
  assert.equal(P.safeEqual('STU-ABCDE', 'STU-ABCD'), false);
});

test('hash is SHA-256("nexora-portal:CODE:last10") and folds Arabic digits', () => {
  assert.equal(P.proofId('stu-abcde', '01000000001'), sha('nexora-portal:STU-ABCDE:1000000001'));
  assert.equal(P.proofId('STU-ABCDE', '٠١٢٠٠٠٠٠٠٠٢'), sha('nexora-portal:STU-ABCDE:1200000002'));
  assert.equal(P.proofId('STU-ABCDE', '123'), null);
});

test('server portal lookup requires the right student/guardian code and registered phone', async () => {
  const s = student({
    teacherId: 'LOOKUP-T',
    joinCode: 'STU-LOOKUP1',
    guardianCode: 'PAR-LOOKUP1',
    phone: '01012345678',
    guardianPhone: '01112345678',
  });
  await db.collection('students').doc('LOOKUP-S').set(s);
  await db.collection('student_codes').doc(s.joinCode).set({ teacherId: s.teacherId, studentId: 'LOOKUP-S' });
  await db.collection('guardian_codes').doc(s.guardianCode).set({ teacherId: s.teacherId, studentId: 'LOOKUP-S' });
  await P.syncStudent(db, 'LOOKUP-S', null, s);

  // times added after the card was written show at once, and only those of the student's group
  await db.collection('class_schedules').add({ teacherId: s.teacherId, groupName: s.groupName, dayOfWeek: 'SATURDAY', startTime: '19:00' });
  await db.collection('class_schedules').add({ teacherId: s.teacherId, groupName: 'ب', dayOfWeek: 'SATURDAY', startTime: '20:00' });
  const validStudent = await P.lookupStudentPortal(db, s.joinCode, s.phone);
  assert.equal(validStudent.schedule.length, 1);
  assert.match(validStudent.schedule[0], /19:00/);
  assert.equal(validStudent.studentId, 'LOOKUP-S');
  assert.equal(validStudent.studentName, s.fullName);
  assert.equal('studentUid' in validStudent, false);
  assert.equal(validStudent.active, true);
  await db.collection('students').doc('LOOKUP-S').update({ status: 'INACTIVE' });
  assert.equal((await P.lookupStudentPortal(db, s.joinCode, s.phone)).active, false); // the page must not show a month as owed
  const review = (over) => P.subEntry({ monthKey: '2026-12', amount: 300, status: 'UNPAID', manualPayment: { status: 'pending_review' }, ...over }).review;
  assert.deepEqual([review(), review({ status: 'PAID' }), review({ manualPayment: null })], ['pending_review', null, null]);
  const validGuardian = await P.lookupStudentPortal(db, s.guardianCode, s.guardianPhone);
  assert.equal(validGuardian.studentId, 'LOOKUP-S');
  // a parent reads the same record without the student's login or card number
  assert.deepEqual([validGuardian.role, validGuardian.readOnly, validGuardian.studentCode, 'cardId' in validGuardian], ['PARENT', true, '', false]);
  assert.equal(JSON.stringify(validGuardian).includes(s.joinCode), false);
  assert.deepEqual([validStudent.role, validStudent.studentCode], [undefined, s.joinCode]);
  assert.equal(await P.lookupStudentPortal(db, s.joinCode, '01999999999'), null);
  assert.equal(await P.lookupStudentPortal(db, 'STU-UNKNOWN', s.phone), null);
  assert.equal(await P.lookupStudentPortal(db, 'STU-LOOKUP1<script>', s.phone), null);
  assert.equal(await P.lookupStudentPortal(db, s.guardianCode, '01999999999'), null);
});

test('student create builds cards for student + guardian; phone change swaps hash', async () => {
  const s1 = student();
  await db.collection('students').doc('S1').set(s1);
  await db.collection('subscriptions').add({ teacherId: 'T1', studentId: 'S1', monthKey: '2026-12', amount: 100, paidAmount: 100, status: 'PAID', paidDateLabel: '2026-12-01' });
  // per-group charges of the earlier design: an unpaid one is not owed, a paid one keeps its receipt
  const extra = { teacherId: 'T1', studentId: 'S1', monthKey: '2026-12', kind: 'EXTRA_GROUP', amount: 50 };
  await db.collection('subscriptions').add({ ...extra, groupId: 'g1', groupName: 'ب', status: 'UNPAID' });
  await db.collection('subscriptions').add({ ...extra, groupId: 'g2', groupName: 'ج', status: 'PAID', receiptNumber: 'R-1' });
  await db.collection('class_schedules').add({ teacherId: 'T1', groupName: 'أ', dayOfWeek: 'SAT', startTime: '16:00', location: 'قاعة 1' });
  await P.syncStudent(db, 'S1', null, s1);
  const hStu = P.proofId('STU-ABCDE', s1.phone), hPar = P.proofId('STU-ABCDE', s1.guardianPhone);
  const c = (await db.collection('portal_cards').doc(hStu).get()).data();
  assert.equal(c.studentName, 'علي');
  assert.deepEqual([c.subs['2026-12'].status, c.subs['2026-12'].amount], ['PAID', 100]);
  assert.deepEqual(Object.keys(c.subs).sort(), ['2026-12', '2026-12_g2']);
  assert.equal(c.subs['2026-12_g2'].receipt, 'R-1');
  assert.deepEqual(c.schedule, ['السبت 16:00 — قاعة 1']);
  assert.ok((await db.collection('portal_cards').doc(hPar).get()).exists);

  const s2 = { ...s1, phone: '01555555555' };
  await db.collection('students').doc('S1').set(s2);
  await P.syncStudent(db, 'S1', s1, s2);
  assert.equal((await db.collection('portal_cards').doc(hStu).get()).exists, false, 'old hash deleted');
  assert.ok((await db.collection('portal_cards').doc(P.proofId('STU-ABCDE', s2.phone)).get()).exists, 'new hash created');
  assert.ok((await db.collection('portal_cards').doc(hPar).get()).exists, 'guardian card untouched');
});

test('child patches update the card; delete removes the entry; missing card is rebuilt', async () => {
  const h = P.proofId('STU-ABCDE', '01555555555');
  await P.patchStudentCards(db, 'S1', { 'attendance.2026-12-15': P.attEntry({ status: 'ABSENT' }) });
  let c = (await db.collection('portal_cards').doc(h).get()).data();
  assert.equal(c.attendance['2026-12-15'].status, 'ABSENT');
  await P.patchStudentCards(db, 'S1', { 'exams.E1': P.examEntry({ examTitle: 'نصف الترم', score: 45, maxScore: 50, examDateLabel: '2026-12-10' }) });
  c = (await db.collection('portal_cards').doc(h).get()).data();
  assert.equal(c.exams.E1.score, 45);
  await P.patchStudentCards(db, 'S1', { 'attendance.2026-12-15': require('firebase-admin/firestore').FieldValue.delete() });
  c = (await db.collection('portal_cards').doc(h).get()).data();
  assert.equal(c.attendance['2026-12-15'], undefined);
  await db.collection('portal_cards').doc(h).delete();
  await P.patchStudentCards(db, 'S1', { 'subs.2027-01': P.subEntry({ amount: 100, paidAmount: 0, status: 'UNPAID' }) });
  assert.ok((await db.collection('portal_cards').doc(h).get()).exists, 'lazily rebuilt');
});

test('encrypted phones are decrypted with the workspace key (WebCrypto-compatible)', async () => {
  const key = nodeCrypto.randomBytes(32);
  await db.collection('workspace_keys').doc('T9').set({ keyMaterial: key.toString('base64') });
  const ck = await globalThis.crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
  const iv = nodeCrypto.randomBytes(12);
  const ct = Buffer.from(await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, ck, new TextEncoder().encode('01099999999')));
  const enc = `enc:v1:${iv.toString('base64')}:${ct.toString('base64')}`;
  const s = student({ teacherId: 'T9', phone: enc, guardianPhone: null, encrypted: true, joinCode: 'STU-ZZZZZ' });
  const ids = await P.proofIdsFor(db, s);
  assert.deepEqual(ids, [P.proofId('STU-ZZZZZ', '01099999999')]);
});

test('student delete removes cards; no-op edits are skipped', async () => {
  const s2 = student({ phone: '01555555555' });
  assert.deepEqual(await P.syncStudent(db, 'S1', s2, { ...s2 }), { skipped: true });
  await P.syncStudent(db, 'S1', s2, null);
  assert.equal((await db.collection('portal_cards').doc(P.proofId('STU-ABCDE', '01555555555')).get()).exists, false);
  assert.equal((await db.collection('portal_cards').doc(P.proofId('STU-ABCDE', student().guardianPhone)).get()).exists, false);
});

test('soft delete removes the cards and a later child event does not bring them back', async () => {
  const s = student({ joinCode: 'STU-SOFTD' });
  const ref = db.collection('students').doc('S7');
  await ref.set(s);
  await P.syncStudent(db, 'S7', null, s);
  const h = P.proofId('STU-SOFTD', s.phone);
  assert.ok((await db.collection('portal_cards').doc(h).get()).exists);

  const gone = { ...s, isDeleted: true };
  await ref.set(gone);
  await P.syncStudent(db, 'S7', s, gone);
  await P.patchStudentCards(db, 'S7', { 'attendance.2026-12-15': P.attEntry({ status: 'ABSENT' }) });
  assert.equal((await db.collection('portal_cards').doc(h).get()).exists, false);
});

test('an exam handed in is on the card without a grade, and leaves the list once its grade is there', async () => {
  const s = student({ teacherId: 'T-SUB', studentUid: 'u-sub', guardianUids: [] });
  await db.collection('students').doc('SUB1').set(s);
  const attempt = { teacherId: 'T-SUB', studentId: 'SUB1', submittedAt: new Date('2026-12-20T10:00:00Z') };
  await db.collection('exam_attempts').doc('e1_SUB1').set({ ...attempt, status: 'submitted' });
  await db.collection('exam_attempts').doc('e2_SUB1').set({ ...attempt, status: 'submitted' });
  await db.collection('exam_attempts').doc('e3_SUB1').set({ ...attempt, status: 'in_progress' });
  await db.collection('exam_results').doc('attempt_e2_SUB1').set({ teacherId: 'T-SUB', studentId: 'SUB1', examTitle: 'م', score: 5, maxScore: 5, createdAt: new Date() });
  const card = await P.buildCard(db, 'SUB1', s);
  assert.deepEqual(card.submitted, { attempt_e1_SUB1: '2026-12-20' });
  assert.deepEqual(Object.keys(card.exams), ['attempt_e2_SUB1']);
  const D = require('../dashboards');
  const dash = async (over) => {
    await D.build(db, 'SUB1', { ...s, ...over });
    return (await db.doc('student_dashboards/SUB1').get()).data();
  };
  const own = await dash({});
  assert.deepEqual([own.submitted, own.studentCode], [{ attempt_e1_SUB1: '2026-12-20' }, s.joinCode]);
  // the parents read the same document: the student's code is not in it
  await dash({ guardianUids: ['p1'] });
  assert.equal((await db.doc('student_dashboards/SUB1').get()).data().studentCode, '');
  assert.equal((await D.getStudentAgenda(db, 'u-sub', { studentId: 'SUB1' })).studentCode, s.joinCode);
  assert.equal((await D.getStudentAgenda(db, 'p1', { studentId: 'SUB1' })).studentCode, '');
});
