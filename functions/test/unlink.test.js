// Unlinking a wrong account closes every way back: copied account ids, used and unused invitations. Runs on the emulator.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const M = require('../magicLinks');
const REC = require('../recordSync');
const { attendanceRoster } = require('../attendanceRoster');

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
const db = getFirestore(initializeApp({ projectId: 'unlink-test' }, 'unlink'));
const sdk = { Timestamp };
let n = 0;

async function record(over = {}) {
  const t = `t${++n}`;
  const ref = db.collection('students').doc(`s${n}`);
  await ref.set({ teacherId: t, teacherName: 'أ', fullName: 'سارة', groupName: 'g', joinCode: `STU-${n}`, status: 'ACTIVE', phone: '01000000000', monthlyFee: 300, ...over });
  return { t, ref, id: ref.id, get: async () => (await ref.get()).data() };
}
const invite = async (r, kind = 'Student') => (await M[`create${kind}InviteLink`](db, sdk, r.t, { studentId: r.id })).token;
const redeem = (uid, token) => M.redeemStudentInviteLink(db, sdk, uid, { token });
const refused = (p) => assert.rejects(p, { code: 'failed-precondition' });

test('unlinking takes the account id off every record, keeps the other account, and can run again', async () => {
  const r = await record({ studentUid: 'wrong', guardianUid: 'mom', guardianUids: ['mom', 'dad'] });
  const cols = M.UID_COPIES;
  for (const col of cols) {
    await db.collection(col).doc(`${r.id}_1`).set({ teacherId: r.t, studentId: r.id, studentUid: 'wrong', guardianUid: 'mom', score: 7 });
    await db.collection(col).doc(`${r.id}_2`).set({ teacherId: r.t, studentId: 'someone-else', studentUid: 'wrong', guardianUid: 'mom' });
  }
  const bulk = db.batch();
  for (let i = 0; i < 450; i++) bulk.set(db.collection('attendance').doc(`${r.id}_b${i}`), { teacherId: r.t, studentId: r.id, studentUid: 'wrong', guardianUid: 'dad' });
  await bulk.commit();

  assert.deepEqual(await M.unlinkAccount(db, sdk, r.t, { studentId: r.id, kind: 'STUDENT' }), { ok: true, changed: true });
  for (const col of cols) {
    const mine = (await db.collection(col).doc(`${r.id}_1`).get()).data();
    assert.equal(mine.studentUid, null, col);
    assert.equal(mine.guardianUid, 'mom', col);
    assert.equal(mine.score, 7, 'the record itself is untouched');
    assert.equal((await db.collection(col).doc(`${r.id}_2`).get()).data().studentUid, 'wrong', 'other students are untouched');
    assert.equal((await db.collection(col).where('studentId', '==', r.id).where('studentUid', '==', 'wrong').get()).size, 0);
  }
  assert.equal(await M.clearUidCopies(db, r.id, 'studentUid', ['wrong']), 0);
  assert.deepEqual(await M.unlinkAccount(db, sdk, r.t, { studentId: r.id, kind: 'STUDENT' }), { ok: true, changed: false });

  await M.unlinkAccount(db, sdk, r.t, { studentId: r.id, kind: 'GUARDIAN' });
  for (const uid of ['mom', 'dad']) assert.equal((await db.collection('attendance').where('studentId', '==', r.id).where('guardianUid', '==', uid).get()).size, 0);
});

test('an unlinked account cannot come back with its old invitation, and a new one still works for it', async () => {
  const r = await record();
  const first = await invite(r);
  await redeem('kid', first);
  await redeem('kid', first); // opening the same link twice while linked is fine
  await M.unlinkAccount(db, sdk, r.t, { studentId: r.id, kind: 'STUDENT' });
  await refused(redeem('kid', first));
  await refused(M.previewInvite(db, 'kid', { token: first }));

  const second = await invite(r);
  await refused(redeem('kid', first));
  await redeem('kid', second);
  assert.equal((await r.get()).studentUid, 'kid');
});

test('a used link stops working when the link is gone or expired, and an unused one when unlinking or replaced', async () => {
  const r = await record();
  const used = await invite(r);
  await redeem('kid', used);
  await r.ref.update({ studentUid: null }); // removed by an older version, which did not cancel the invitation
  await refused(redeem('kid', used));
  await r.ref.update({ studentUid: 'kid' });
  await db.collection('portal_magic_links').doc(M.hashToken(used)).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
  await refused(redeem('kid', used));

  const g = await record({ guardianUids: ['mom'], guardianUid: 'mom' });
  const open = await invite(g, 'Guardian');
  await M.unlinkAccount(db, sdk, g.t, { studentId: g.id, kind: 'GUARDIAN' });
  await refused(M.redeemGuardianInviteLink(db, sdk, 'mom', { token: open }));

  const old = await invite(g, 'Guardian');
  // two invitations created at the same moment: only the one the record names is alive
  await g.ref.update({ guardianInviteHash: 'newer' });
  await refused(M.redeemGuardianInviteLink(db, sdk, 'mom', { token: old }));
});

test('a record written with an account that is no longer linked is corrected, and cards show the stored state', async () => {
  const r = await record({ studentUid: 'kid', guardianUids: ['mom'], guardianUid: 'mom', guardianPhone: '01111111111' });
  const id = `${r.id}_2026-12-10`;
  const ref = db.collection('attendance').doc(id);
  const base = { teacherId: r.t, studentId: r.id, groupName: 'g', dateKey: '2026-12-10', checkInTime: null, checkOutTime: null };
  const absent = { ...base, status: 'ABSENT', studentUid: 'old', guardianUid: 'mom' };
  const present = { ...base, status: 'PRESENT', studentUid: 'old', guardianUid: 'mom' };
  await ref.set(present); // the teacher already changed it again when the first event arrives
  assert.deepEqual((await REC.followRecord(db, 'attendance', id, null, absent)).fixed, ['studentUid']);
  const stored = (await ref.get()).data();
  assert.equal(stored.studentUid, null);
  assert.equal(stored.guardianUid, 'mom');
  const dash = (await db.collection('student_dashboards').doc(r.id).get()).data();
  assert.equal(dash.attendance['2026-12-10'].status, 'PRESENT');
  const cards = await db.collection('portal_cards').where('studentId', '==', r.id).get();
  assert.ok(cards.size > 0);
  cards.forEach((c) => assert.equal(c.data().attendance['2026-12-10'].status, 'PRESENT'));
  // taking the id off changes nothing anyone sees, so it costs no reads
  assert.deepEqual(await REC.followRecord(db, 'attendance', id, present, { ...present, studentUid: null }), { skipped: true });
  await ref.delete();
  await REC.followRecord(db, 'attendance', id, stored, null);
  assert.equal((await db.collection('student_dashboards').doc(r.id).get()).data().attendance['2026-12-10'], undefined);
});

test('the attendance assistant gets names and cards only, from their own teacher', async () => {
  const r = await record({ cardId: 'NX-1', cardIds: ['NX-1'], studentUid: 'kid9', notes: 'secret' });
  await db.collection('students').doc(`${r.id}-gone`).set({ teacherId: r.t, fullName: 'محذوف', isDeleted: true });
  const other = await record({ cardIds: ['NX-2'] });
  await db.collection('staff_access').doc('scan').set({ teacherId: r.t, active: true, canScanQr: true });
  await db.collection('staff_access').doc('noscan').set({ teacherId: r.t, active: true, canScanQr: false });
  const { students } = await attendanceRoster(db, 'scan');
  assert.deepEqual(students.map((s) => s.id), [r.id]);
  for (const hidden of ['phone', 'guardianPhone', 'notes', 'monthlyFee', 'joinCode', 'guardianCode']) assert.equal(hidden in students[0], false);
  const by = async (card) => (await attendanceRoster(db, 'scan', { card })).students.map((s) => s.id);
  assert.deepEqual(await by({ cardId: 'NX-1' }), [r.id]);
  assert.deepEqual(await by({ studentUid: 'kid9' }), [r.id]);
  assert.deepEqual(await by({ cardId: 'NX-9', studentId: r.id }), [r.id]);
  assert.deepEqual(await by({ cardId: 'NX-2', studentId: other.id }), []);
  await assert.rejects(attendanceRoster(db, 'noscan'), { code: 'permission-denied' });
  await assert.rejects(attendanceRoster(db, 'stranger'), { code: 'permission-denied' });
  await assert.rejects(attendanceRoster(db, null), { code: 'unauthenticated' });
});
