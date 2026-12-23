'use strict';
/** scripts/migrate-student-cards.cjs on the Firestore emulator, in a database of its own. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, Timestamp } = require('firebase-admin/firestore');
const { migrate } = require('../../scripts/migrate-student-cards.cjs');
const { cardIdFor } = require('../cards');

test('dry run writes nothing, apply finishes, a second run changes nothing, and same names are only listed', async () => {
  const db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), `cardmig${process.pid}`);
  const add = (id, d) => db.doc(`students/${id}`).set({ fullName: 'محمد أحمد', teacherId: 'T1', status: 'ACTIVE', createdAt: Timestamp.fromMillis(d.at), ...d });
  await add('a1', { at: 1, studentUid: 'U1' });
  await add('a2', { at: 2, studentUid: 'U1', teacherId: 'T2' });
  await add('b1', { at: 3, teacherId: 'T3' });
  await add('gone', { at: 4, fullName: 'محذوف', isDeleted: true });
  await add('off', { at: 5, fullName: 'موقوف', status: 'INACTIVE' });
  await db.doc('attendance/a1_x').set({ studentId: 'a1', status: 'PRESENT' });
  const card = async (id) => (await db.doc(`students/${id}`).get()).data().cardId;

  const dry = await migrate(db);
  assert.equal(dry.mode, 'DRY_RUN');
  assert.deepEqual([dry.students, dry.deletedSkipped, dry.toWrite, dry.written], [5, 1, 4, 0]);
  assert.equal(await card('a1'), undefined);

  const run = await migrate(db, { apply: true });
  assert.equal(run.written, 4);
  assert.equal(await card('a1'), cardIdFor('a1'));
  assert.equal(await card('a2'), cardIdFor('a1'), 'one account, one card');
  assert.equal(await card('b1'), cardIdFor('b1'), 'the same name is not the same person');
  assert.equal(await card('off'), cardIdFor('off'));
  assert.equal(await card('gone'), undefined);
  assert.deepEqual(run.review.map((r) => [r.reason, r.studentIds.sort()]), [['SAME_NAME_NOT_LINKED', ['a1', 'a2', 'b1']]]);

  const again = await migrate(db, { apply: true });
  assert.deepEqual([again.alreadyDone, again.toWrite, again.written], [4, 0, 0]);
  assert.equal((await db.doc('attendance/a1_x').get()).data().status, 'PRESENT');
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = 'firestore.googleapis.com:443';
  await assert.rejects(migrate(db), /local Firestore emulator only/);
  process.env.FIRESTORE_EMULATOR_HOST = host;
});
