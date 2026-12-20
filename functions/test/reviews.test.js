'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../reviews');

function makeFakeDb(initial = {}) {
  const store = new Map();
  for (const [p, v] of Object.entries(initial)) store.set(p, structuredClone(v));

  const makeDocRef = (path) => ({
    path,
    id: path.split('/').pop(),
    collection(sub) {
      return {
        doc: (id) => makeDocRef(`${path}/${sub}/${id}`),
      };
    },
    async get() {
      const d = store.get(path);
      return { id: path.split('/').pop(), ref: this, exists: d !== undefined, data: () => (d ? structuredClone(d) : undefined) };
    },
    async set(data, opts) {
      const prev = opts?.merge ? store.get(path) || {} : {};
      store.set(path, { ...prev, ...structuredClone(data) });
    },
    async update(patch) {
      const prev = store.get(path) || {};
      store.set(path, { ...prev, ...structuredClone(patch) });
    },
  });

  const makeQuery = (col, filters = [], lim = Infinity) => ({
    where(f, op, v) { return makeQuery(col, [...filters, { f, op, v }], lim); },
    limit(n) { return makeQuery(col, filters, n); },
    async get() {
      const docs = [];
      for (const [path, data] of store.entries()) {
        if (!path.startsWith(`${col}/`)) continue;
        if (filters.every(({ f, op, v }) => op === '==' && data[f] === v)) {
          docs.push({ id: path.split('/').pop(), ref: makeDocRef(path), data: () => structuredClone(data) });
        }
      }
      const sliced = docs.slice(0, lim);
      return { empty: sliced.length === 0, docs: sliced };
    },
  });

  return {
    store,
    collection(col) {
      return {
        doc: (id) => makeDocRef(`${col}/${id}`),
        where: (f, op, v) => makeQuery(col, [{ f, op, v }]),
      };
    },
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        async get(ref) { return ref.get(); },
        set(ref, data, opts) { writes.push({ kind: 'set', path: ref.path, data, opts }); },
        update(ref, patch) { writes.push({ kind: 'update', path: ref.path, patch }); },
      };
      const res = await fn(tx);
      for (const w of writes) {
        const prev = w.kind === 'set' ? (w.opts?.merge ? store.get(w.path) || {} : {}) : store.get(w.path) || {};
        store.set(w.path, { ...prev, ...structuredClone(w.data || w.patch) });
      }
      return res;
    },
  };
}

const FieldValue = {
  serverTimestamp: () => new Date('2026-12-20T19:00:00.000Z'),
};

test('shortenStudentName protects student privacy', () => {
  assert.equal(R.shortenStudentName('أحمد محمد علي'), 'أحمد م.');
  assert.equal(R.shortenStudentName('سارة'), 'سارة');
  assert.equal(R.shortenStudentName(''), 'طالب مشترك');
});

test('submitTeacherReview enforces auth, enrollment eligibility, and rating bounds', async () => {
  const db = makeFakeDb({
    'enrollments/e1': { studentId: 's_paid', studentName: 'أحمد محمد علي', teacherId: 't1', status: 'paid' },
    'enrollments/e2': { studentId: 's_expired', studentName: 'منى سعيد', teacherId: 't1', status: 'expired' },
    'enrollments/e3': { studentId: 's_pending', studentName: 'كريم', teacherId: 't1', status: 'pending_approval' },
  });

  // Unauthenticated
  await assert.rejects(
    () => R.submitTeacherReview(db, { FieldValue }, null, { teacherId: 't1', rating: 5 }),
    (e) => e.code === 'unauthenticated'
  );

  // Pending / non-subscribed student blocked
  await assert.rejects(
    () => R.submitTeacherReview(db, { FieldValue }, 's_pending', { teacherId: 't1', rating: 5 }),
    (e) => e.code === 'permission-denied'
  );

  // Invalid rating blocked
  await assert.rejects(
    () => R.submitTeacherReview(db, { FieldValue }, 's_paid', { teacherId: 't1', rating: 6 }),
    (e) => e.code === 'invalid-argument'
  );
  await assert.rejects(
    () => R.submitTeacherReview(db, { FieldValue }, 's_paid', { teacherId: 't1', rating: 3.5 }),
    (e) => e.code === 'invalid-argument'
  );

  // Too-long comment blocked
  await assert.rejects(
    () => R.submitTeacherReview(db, { FieldValue }, 's_paid', { teacherId: 't1', rating: 5, comment: 'a'.repeat(401) }),
    (e) => e.code === 'invalid-argument'
  );

  // Paid student creates review
  const first = await R.submitTeacherReview(db, { FieldValue }, 's_paid', {
    teacherId: 't1',
    rating: 5,
    comment: 'شرح ممتاز',
  });
  assert.equal(first.updated, false);
  assert.equal(first.studentName, 'أحمد م.');

  // Updating overwrites same doc (no duplicates)
  const edit = await R.submitTeacherReview(db, { FieldValue }, 's_paid', {
    teacherId: 't1',
    rating: 4,
    comment: 'ممتاز جداً',
  });
  assert.equal(edit.updated, true);

  // Expired student can also review
  const exp = await R.submitTeacherReview(db, { FieldValue }, 's_expired', {
    teacherId: 't1',
    rating: 5,
  });
  assert.equal(exp.updated, false);
});

test('applyReviewAggregate handles create, update, and delete atomically on teachers & public_teachers', async () => {
  const db = makeFakeDb({
    'public_teachers/t1': { displayName: 'أستاذ علي', listingStatus: 'PUBLISHED' },
  });

  // Create #1: rating 5
  const c1 = await R.applyReviewAggregate(db, { FieldValue }, 't1', null, { rating: 5 });
  assert.equal(c1.ratingsCount, 1);
  assert.equal(c1.ratingsSum, 5);
  assert.equal(c1.averageRating, 5);

  // Create #2: rating 4 -> avg 4.5
  const c2 = await R.applyReviewAggregate(db, { FieldValue }, 't1', null, { rating: 4 });
  assert.equal(c2.ratingsCount, 2);
  assert.equal(c2.ratingsSum, 9);
  assert.equal(c2.averageRating, 4.5);
  assert.equal(db.store.get('public_teachers/t1').averageRating, 4.5);
  assert.equal(db.store.get('public_teachers/t1').ratingsCount, 2);

  // Update #2: 4 -> 2 -> sum 7, count still 2, avg 3.5
  const u1 = await R.applyReviewAggregate(db, { FieldValue }, 't1', { rating: 4 }, { rating: 2 });
  assert.equal(u1.ratingsCount, 2);
  assert.equal(u1.ratingsSum, 7);
  assert.equal(u1.averageRating, 3.5);

  // Delete #1: -5 -> sum 2, count 1, avg 2
  const d1 = await R.applyReviewAggregate(db, { FieldValue }, 't1', { rating: 5 }, null);
  assert.equal(d1.ratingsCount, 1);
  assert.equal(d1.ratingsSum, 2);
  assert.equal(d1.averageRating, 2);

  // Delete #2: empty -> all 0
  const d2 = await R.applyReviewAggregate(db, { FieldValue }, 't1', { rating: 2 }, null);
  assert.equal(d2.ratingsCount, 0);
  assert.equal(d2.ratingsSum, 0);
  assert.equal(d2.averageRating, 0);
});
