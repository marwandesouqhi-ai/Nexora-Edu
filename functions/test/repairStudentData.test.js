'use strict';
/** The one-off repair script and the paging it uses. Firestore emulator on 127.0.0.1:8086, a database of its own. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { allDocs } = require('../paging');
const T = require('../tools/repair-student-data');

let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), `repair-${process.pid}`);
});

test('a list longer than one page is read to the end', async () => {
  const batch = db.batch();
  for (let i = 0; i < 25; i++) batch.set(db.doc(`numbers/n${i}`), { at: new Date(1000 * i), on: true });
  await batch.commit();
  const q = db.collection('numbers').where('at', '>=', new Date(2000)).where('at', '<=', new Date(23_000));
  const got = await allDocs(q, 5);
  assert.equal(got.length, 22);
  assert.equal(new Set(got.map((d) => d.id)).size, 22);
  assert.equal((await allDocs(db.collection('numbers').where('on', '==', true), 25)).length, 25);
});

test('counters: a dry run writes nothing, --apply writes the right numbers', async () => {
  await db.doc('teacher_workspaces/WS1').set({ ownerUid: 'T1', studentsCount: 1 });
  await db.doc('workspace_summaries/T1').set({ activeStudentsCount: 1, totalExpectedMonthlyFee: 100, paidByMonth: { '2026-12': 5 } });
  await db.doc('students/a').set({ teacherId: 'T1', status: 'ACTIVE', monthlyFee: 100 });
  await db.doc('students/b').set({ teacherId: 'T1', monthlyFee: 250.5 });
  await db.doc('students/c').set({ teacherId: 'T1', status: 'INACTIVE', monthlyFee: 90 });
  await db.doc('students/d').set({ teacherId: 'T1', isDeleted: true, monthlyFee: 90 });
  const read = async () => [(await db.doc('workspace_summaries/T1').get()).data(), (await db.doc('teacher_workspaces/WS1').get()).data().studentsCount];
  const dry = await T.recountStudents(db);
  assert.deepEqual(dry.map((c) => c.after), [{ count: 2, fee: 350.5 }]);
  assert.equal((await read())[0].activeStudentsCount, 1);
  await T.recountStudents(db, { apply: true });
  const [sum, count] = await read();
  assert.deepEqual([sum.activeStudentsCount, sum.totalExpectedMonthlyFee, sum.paidByMonth['2026-12'], count], [2, 350.5, 5, 2]);
  assert.equal((await T.recountStudents(db)).length, 0);
});

test('links: only accounts that are no longer linked are taken off', async () => {
  await db.doc('students/a').set({ teacherId: 'T1', studentUid: 'new', guardianUids: ['g1'] }, { merge: true });
  await db.doc('attendance/x').set({ studentId: 'a', studentUid: 'old', guardianUid: 'g1' });
  await db.doc('subscriptions/y').set({ studentId: 'a', studentUid: 'new', guardianUid: null });
  assert.equal((await T.clearOldLinks(db)).length, 1);
  assert.equal((await db.doc('attendance/x').get()).data().studentUid, 'old');
  await T.clearOldLinks(db, { apply: true });
  assert.deepEqual((await db.doc('attendance/x').get()).data(), { studentId: 'a', studentUid: null, guardianUid: 'g1' });
  assert.equal((await db.doc('subscriptions/y').get()).data().studentUid, 'new');
});
