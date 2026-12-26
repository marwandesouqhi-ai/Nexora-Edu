'use strict';
/** Storage sizes and cleanup: who may, what is kept, what the records say after. Firestore emulator. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const C = require('../storageCleanup');

const DAY = 86_400_000;
const NOW = Date.now();
const id = (c) => c.repeat(20);
let db;
before(() => { db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'storage-cleanup-unit'); });

/** Lists by name with page tokens, like the real bucket. `list` is [path, days old, size]. */
function fakeBucket(list) {
  const files = new Map(list.map(([name, age, size = 100]) => [name, { size: String(size), timeCreated: new Date(NOW - age * DAY - 1000).toISOString() }]));
  return {
    names: () => [...files.keys()].sort(),
    getFiles: async ({ prefix = '', maxResults, pageToken = '' }) => {
      const all = [...files.keys()].sort().filter((n) => n.startsWith(prefix) && n > pageToken);
      const page = all.slice(0, maxResults);
      return [page.map((name) => ({ name, metadata: files.get(name), delete: async () => files.delete(name) })), all.length > page.length ? { pageToken: page.at(-1) } : null];
    },
  };
}
const receipt = (c, student = 'STU') => `receipts/T1/${student}/${id(c)}.webp`;
const run = () => crypto.randomBytes(16).toString('hex');
async function cleanAll(bucket, data, uid = 'OWN') {
  const runId = run();
  const sum = { runId, deleted: 0, bytes: 0, skipped: 0, calls: 0 };
  let cursor = null;
  do {
    const r = await C.cleanStorage(db, bucket, uid, { ...data, runId, cursor }, NOW);
    for (const k of ['deleted', 'bytes', 'skipped']) sum[k] += r[k];
    sum.calls += 1;
    cursor = r.cursor;
  } while (cursor);
  return sum;
}
const refuses = (p, code) => assert.rejects(p, (e) => e.code === code || assert.fail(`${e.code}: ${e.message}`));

beforeEach(async () => {
  for (const c of await db.listCollections()) await db.recursiveDelete(c);
  await db.doc('platform_owners/OWN').set({});
  await db.doc('admin_team/STAFF').set({ active: true, permissions: { canInspectWorkspaces: true, canManageBilling: true, canManageSupport: true } });
});

test('only the owner sees the sizes or cleans', async () => {
  const bucket = fakeBucket([[receipt('a'), 60]]);
  for (const [uid, code] of [[undefined, 'unauthenticated'], ['STAFF', 'permission-denied'], ['T1', 'permission-denied']]) {
    await refuses(C.storageReport(db, bucket, uid, NOW), code);
    await refuses(C.cleanStorage(db, bucket, uid, { kind: 'receipts', days: 30, runId: run() }, NOW), code);
  }
  assert.equal(bucket.names().length, 1);
  assert.equal((await db.collection('storage_cleanups').get()).size, 0);
});

test('old receipts go, a receipt still waiting for its review stays, and the payment keeps its data', async () => {
  const pay = (c, needsReview, status) => db.doc(`manual_payments/${id(c)}`).set({ needsReview, status, amount: 300, imageHash: 'h', receiptPath: receipt(c), imageDeleteAt: new Date() });
  await pay('a', false, 'confirmed');
  await pay('b', true, 'pending_review');
  await pay('c', true, 'auto_confirmed');
  await pay('d', false, 'confirmed');
  const others = ['materials/T1/m.pdf', 'exam_files/T1/E1/x.webp', 'avatars/T1/a.webp', 'receipts/T1/plan.webp', `whatsapp_media/201/${id('w')}`];
  const bucket = fakeBucket([[receipt('a'), 40], [receipt('b'), 40], [receipt('c'), 40], [receipt('d'), 5], [receipt('e'), 40], ...others.map((n) => [n, 400])]);
  const r = await cleanAll(bucket, { kind: 'receipts', days: 30 });
  assert.deepEqual([r.deleted, r.bytes, r.skipped], [2, 200, 2]); // `e` belongs to no payment
  assert.deepEqual(bucket.names(), [receipt('b'), receipt('c'), receipt('d'), ...others].sort());
  const a = (await db.doc(`manual_payments/${id('a')}`).get()).data();
  assert.equal(a.receiptPath, null);
  assert.equal(a.imageDeleteAt, null);
  assert.ok(a.imageDeletedAt);
  assert.deepEqual([a.amount, a.status, a.imageHash], [300, 'confirmed', 'h']);
  assert.equal((await db.doc(`manual_payments/${id('b')}`).get()).data().receiptPath, receipt('b'));
  const log = (await db.doc(`storage_cleanups/${r.runId}`).get()).data();
  assert.deepEqual([log.byUid, log.kind, log.days, log.deleted, log.bytes, log.failed], ['OWN', 'receipts', 30, 2, 200, 0]);
});

test('WhatsApp files go and the message says so', async () => {
  await db.doc('whatsapp_conversations/201/messages/m1').set({ text: 'hi', mediaPath: 'whatsapp_media/201/m1', mediaStatus: 'stored' });
  const bucket = fakeBucket([['whatsapp_media/201/m1', 100], ['whatsapp_media/201/m2', 100], ['whatsapp_media/201/m3', 1], [receipt('a'), 100]]);
  assert.equal((await cleanAll(bucket, { kind: 'whatsapp', days: 90 })).deleted, 2);
  assert.deepEqual(bucket.names(), [receipt('a'), 'whatsapp_media/201/m3']);
  assert.deepEqual((await db.doc('whatsapp_conversations/201/messages/m1').get()).data(), { text: 'hi', mediaPath: null, mediaStatus: 'deleted' });
});

test('a long list is cleaned in pages, and nothing is missed', async () => {
  const bucket = fakeBucket(Array.from({ length: 450 }, (_, i) => [`whatsapp_media/20/${String(i).padStart(4, '0')}`, i % 10 ? 50 : 2, 10]));
  const r = await cleanAll(bucket, { kind: 'whatsapp', days: 14 });
  assert.deepEqual([r.deleted, r.bytes, r.calls], [405, 4050, 3]);
  assert.equal(bucket.names().length, 45);
  assert.equal((await db.doc(`storage_cleanups/${r.runId}`).get()).data().deleted, 405);
});

test('only the offered kinds and ages, and a run cannot change half way', async () => {
  const bucket = fakeBucket([['materials/T1/m.pdf', 400]]);
  const go = (d) => C.cleanStorage(db, bucket, 'OWN', { kind: 'receipts', days: 30, runId: run(), ...d }, NOW);
  for (const bad of [{ kind: 'materials' }, { kind: 'constructor' }, { days: 0 }, { days: 1 }, { days: '30' }, { runId: 'x' }, { cursor: 5 }]) await refuses(go(bad), 'invalid-argument');
  const runId = run();
  await go({ runId });
  await refuses(go({ runId }), 'already-exists');
  await refuses(go({ runId, kind: 'whatsapp', cursor: 'c' }), 'failed-precondition');
  await refuses(go({ cursor: 'c' }), 'failed-precondition');
  assert.deepEqual(bucket.names(), ['materials/T1/m.pdf']);
});

test('the report counts every kind and leaves waiting receipts out of what can go', async () => {
  await db.doc(`manual_payments/${id('b')}`).set({ needsReview: true, receiptPath: receipt('b') });
  const bucket = fakeBucket([[receipt('a'), 40, 1000], [receipt('b'), 40, 500], [receipt('c'), 10, 200], ['receipts/T1/plan.webp', 400, 7], ['materials/T1/m.pdf', 400, 50], ['ads/A/b.webp', 1, 5]]);
  await cleanAll(bucket, { kind: 'whatsapp', days: 7 });
  const r = await C.storageReport(db, bucket, 'OWN', NOW);
  assert.deepEqual(r.kinds.receipts, { files: 3, bytes: 1700, waiting: 1, older: { 7: { files: 2, bytes: 1200 }, 14: { files: 1, bytes: 1000 }, 30: { files: 1, bytes: 1000 }, 90: { files: 0, bytes: 0 } } });
  assert.deepEqual([r.kinds.materials, r.kinds.ads, r.kinds.other], [{ files: 1, bytes: 50 }, { files: 1, bytes: 5 }, { files: 1, bytes: 7 }]);
  assert.equal(r.partial, false);
  assert.deepEqual(r.runs.map((x) => [x.kind, x.days, x.deleted]), [['whatsapp', 7, 0]]);
});
