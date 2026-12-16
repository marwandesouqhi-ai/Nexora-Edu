'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../usage');

const DB = 'dbid';
const ser = (end, v, db = DB) => ({ resource: { labels: { database_id: db } }, points: [{ interval: { endTime: end }, value: { int64Value: String(v) } }] });

test('pickMetrics selects read/write/delete and storage', () => {
  const m = U.pickMetrics([
    'firestore.googleapis.com/document/read_count',
    'firestore.googleapis.com/document/write_count',
    'firestore.googleapis.com/document/delete_count',
    'firestore.googleapis.com/storage/total_bytes',
    'firestore.googleapis.com/api/request_count',
  ]);
  assert.equal(m.reads, 'firestore.googleapis.com/document/read_count');
  assert.equal(m.storage, 'firestore.googleapis.com/storage/total_bytes');
});

test('mergeSeries prefers own database and sums points', () => {
  const r = U.mergeSeries([ser('2026-12-01T01:00:00Z', 5), ser('2026-12-01T01:00:00Z', 7), ser('2026-12-01T01:00:00Z', 100, 'other')], DB);
  assert.equal(r.length, 1);
  assert.equal(r[0].value, 12);
});

test('estimateCost applies the daily free quota', () => {
  const e = U.estimateCost({
    days: [{ day: '2026-12-01', reads: 150_000, writes: 20_000, deletes: 0 }],
    storageBytes: 0,
    now: new Date('2026-12-10T00:00:00Z'),
    rates: U.DEFAULT_RATES,
  });
  assert.equal(e.billableOps.reads, 100_000);
  assert.equal(e.monthToDate.reads, 0.03);
  assert.equal(e.monthToDate.writes, 0);
});

test('estimateCost charges storage above 1 GiB', () => {
  const e = U.estimateCost({ days: [], storageBytes: 2 * 1024 ** 3, now: new Date('2026-12-31T00:00:00Z'), rates: U.DEFAULT_RATES });
  assert.equal(e.projectedMonth, 0.18);
});

test('sanitizeRates ignores junk', () => {
  assert.equal(U.sanitizeRates({ readsPer100k: -1, writesPer100k: 'x' }).readsPer100k, 0.03);
  assert.equal(U.sanitizeRates({ readsPer100k: 0.05 }).readsPer100k, 0.05);
});

test('collectUsage end-to-end with mocked HTTP', async () => {
  const request = async (url) => {
    if (url.includes('metricDescriptors')) {
      return { metricDescriptors: ['document/read_count', 'document/write_count', 'document/delete_count', 'storage/total_bytes'].map((t) => ({ type: `firestore.googleapis.com/${t}` })) };
    }
    const end = '2026-12-15T10:00:00Z';
    if (url.includes('read_count')) return { timeSeries: [ser(end, 1000)] };
    if (url.includes('write_count')) return { timeSeries: [ser(end, 50)] };
    if (url.includes('delete_count')) return { timeSeries: [] };
    return { timeSeries: [ser(end, 5000)] };
  };
  const r = await U.collectUsage({ request, project: 'p', databaseId: DB, now: new Date('2026-12-15T12:00:00Z') });
  assert.equal(r.today.reads, 1000);
  assert.equal(r.today.writes, 50);
  assert.equal(r.storageBytes, 5000);
  assert.equal(r.billing.available, false);
  assert.deepEqual(r.errors, []);
});
