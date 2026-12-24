'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const W = require('../payments/wallet');

function makeFakeDb(initial = {}) {
  const store = new Map();
  for (const [p, v] of Object.entries(initial)) store.set(p, structuredClone(v));

  const apply = (base, patch, merge) => {
    const out = merge && base ? structuredClone(base) : {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (v && typeof v === 'object' && v.__op === 'increment') {
        out[k] = (typeof out[k] === 'number' ? out[k] : 0) + v.by;
      } else if (v && typeof v === 'object' && v.__op === 'serverTimestamp') {
        out[k] = new Date('2026-12-20T18:00:00.000Z');
      } else {
        out[k] = structuredClone(v);
      }
    }
    return out;
  };

  let seq = 1;
  const makeDocRef = (path) => ({
    path,
    id: path.split('/').pop(),
    async get() {
      const data = store.get(path);
      return { id: path.split('/').pop(), ref: this, exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined) };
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
        doc: (id) => makeDocRef(`${col}/${id || `auto_${seq++}`}`),
        where: (f, op, v) => makeQuery(col, [{ f, op, v }]),
      };
    },
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        async get(target) {
          return target.get();
        },
        set(ref, data, opts) { writes.push({ kind: 'set', path: ref.path, data, opts }); },
        update(ref, patch) { writes.push({ kind: 'update', path: ref.path, patch }); },
      };
      const result = await fn(tx);
      for (const w of writes) {
        if (w.kind === 'set') store.set(w.path, apply(store.get(w.path), w.data, Boolean(w.opts?.merge)));
        if (w.kind === 'update') store.set(w.path, apply(store.get(w.path), w.patch, true));
      }
      return result;
    },
  };
}

const FieldValue = {
  increment: (by) => ({ __op: 'increment', by }),
  serverTimestamp: () => ({ __op: 'serverTimestamp' }),
};

test('requestWalletPayout creates requested payout and marks unpaid transactions requested', async () => {
  const db = makeFakeDb({
    'public_teachers/t1': { displayName: 'أستاذ أحمد' },
    'teacher_wallets/t1': {
      teacherId: 't1',
      grossRevenue: 600,
      totalPlatformFee: 30,
      walletBalance: 570,
      totalPaidOut: 0,
      paidStudentsCount: 2,
    },
    'transactions/tx1': { teacherId: 't1', status: 'paid', payoutStatus: 'unpaid', teacherNetAmount: 285 },
    'transactions/tx2': { teacherId: 't1', status: 'paid', payoutStatus: 'unpaid', teacherNetAmount: 285 },
  });

  const res = await W.requestWalletPayout(db, { FieldValue }, 't1', {
    method: 'INSTAPAY',
    destination: 'ahmed@instapay',
  });
  assert.equal(res.status, 'requested');
  assert.equal(res.amount, 570);
  assert.equal(res.linkedTransactions, 2);
  assert.equal(db.store.get('transactions/tx1').payoutStatus, 'requested');
  assert.equal(db.store.get('transactions/tx2').payoutStatus, 'requested');

  // Duplicate active request must fail
  await assert.rejects(
    () => W.requestWalletPayout(db, { FieldValue }, 't1', { method: 'INSTAPAY', destination: 'ahmed@instapay' }),
    (e) => e.code === 'failed-precondition'
  );
});

test('settleTeacherPayout is owner-only, atomic, idempotent, updates wallet & transactions to settled', async () => {
  const db = makeFakeDb({
    'platform_owners/owner1': { active: true },
    'teacher_wallets/t1': {
      teacherId: 't1',
      grossRevenue: 600,
      totalPlatformFee: 30,
      walletBalance: 570,
      totalPaidOut: 0,
      paidStudentsCount: 2,
    },
    'payout_requests/p1': {
      payoutId: 'p1',
      teacherId: 't1',
      amount: 570,
      status: 'requested',
    },
    'transactions/tx1': { teacherId: 't1', status: 'paid', payoutStatus: 'requested', payoutId: 'p1', teacherNetAmount: 285 },
    'transactions/tx2': { teacherId: 't1', status: 'paid', payoutStatus: 'requested', payoutId: 'p1', teacherNetAmount: 285 },
  });

  // Non-owner must be rejected
  await assert.rejects(
    () => W.settleTeacherPayout(db, { FieldValue }, 'random_user', { payoutId: 'p1', transferRef: 'TRF-123' }),
    (e) => e.code === 'permission-denied'
  );

  // Authorized owner settles atomically
  const res = await W.settleTeacherPayout(db, { FieldValue }, 'owner1', {
    payoutId: 'p1',
    transferRef: 'INSTA-998877',
    adminNote: 'تم التحويل',
  });
  assert.equal(res.status, 'settled');
  assert.equal(res.settledAmount, 570);
  assert.equal(res.settledTransactions, 2);
  assert.equal(db.store.get('payout_requests/p1').status, 'settled');
  assert.equal(db.store.get('payout_requests/p1').transferRef, 'INSTA-998877');
  assert.equal(db.store.get('transactions/tx1').payoutStatus, 'settled');
  assert.equal(db.store.get('transactions/tx2').payoutStatus, 'settled');
  assert.equal(db.store.get('teacher_wallets/t1').walletBalance, 0);
  assert.equal(db.store.get('teacher_wallets/t1').totalPaidOut, 570);

  // Replaying settlement is idempotent
  const replay = await W.settleTeacherPayout(db, { FieldValue }, 'owner1', {
    payoutId: 'p1',
    transferRef: 'INSTA-998877',
  });
  assert.equal(replay.duplicate, true);
  assert.equal(db.store.get('teacher_wallets/t1').totalPaidOut, 570);
});

test('settling touches only what the request covers, and never a directory or rejected request', async () => {
  const db = makeFakeDb({
    'platform_owners/o': { active: true },
    'teacher_wallets/t1': { walletBalance: 300 },
    'payout_requests/p': { teacherId: 't1', amount: 200, status: 'requested' },
    'payout_requests/dir': { teacherId: 't1', amount: 50, status: 'PENDING' },
    'payout_requests/no': { teacherId: 't1', amount: 50, status: 'REJECTED' },
    'transactions/in': { teacherId: 't1', status: 'paid', payoutStatus: 'requested', payoutId: 'p', teacherNetAmount: 200 },
    'transactions/later': { teacherId: 't1', status: 'paid', payoutStatus: 'unpaid', teacherNetAmount: 100 },
  });
  const settle = (input) => W.settleTeacherPayout(db, { FieldValue }, 'o', { transferRef: 'REF-1', ...input });
  for (const payoutId of ['dir', 'no']) await assert.rejects(settle({ payoutId }), (e) => e.code === 'failed-precondition');
  await assert.rejects(settle({ teacherId: 't1' }), /طلب تسوية مفتوح/);
  assert.equal((await settle({ payoutId: 'p' })).settledAmount, 200);
  assert.equal(db.store.get('transactions/later').payoutStatus, 'unpaid');
  assert.equal((await settle({ teacherId: 't1' })).settledAmount, 100);
  assert.equal(db.store.get('transactions/later').payoutStatus, 'settled');
  assert.equal(db.store.get('teacher_wallets/t1').walletBalance, 0);
});

test('more payments than one request can hold: it asks for what it links, the rest waits', async () => {
  const seed = { 'teacher_wallets/t1': { walletBalance: 4050 } };
  for (let i = 0; i < 405; i += 1) seed[`transactions/x${i}`] = { teacherId: 't1', status: 'paid', payoutStatus: 'unpaid', teacherNetAmount: 10 };
  const res = await W.requestWalletPayout(makeFakeDb(seed), { FieldValue }, 't1', { destination: '01012345678' });
  assert.deepEqual([res.amount, res.linkedTransactions], [4000, 400]);
});
