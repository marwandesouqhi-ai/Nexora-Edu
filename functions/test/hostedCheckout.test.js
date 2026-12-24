'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeHmacHex } = require('../payments/provider');
const H = require('../payments/hostedCheckout');

function makeFakeDb(initial = {}) {
  const store = new Map();
  for (const [path, val] of Object.entries(initial)) {
    store.set(path, structuredClone(val));
  }

  const applyPatch = (base, patch, merge = false) => {
    const out = merge && base ? structuredClone(base) : {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (v && typeof v === 'object' && v.__op === 'increment') {
        out[k] = (typeof out[k] === 'number' ? out[k] : 0) + v.by;
      } else if (v && typeof v === 'object' && v.__op === 'serverTimestamp') {
        out[k] = new Date('2026-12-20T12:00:00.000Z');
      } else {
        out[k] = structuredClone(v);
      }
    }
    return out;
  };

  const makeSnap = (path, data) => ({
    id: path.split('/').pop(),
    ref: makeDocRef(path),
    exists: data !== undefined,
    data: () => (data !== undefined ? structuredClone(data) : undefined),
  });

  const makeDocRef = (path) => ({
    path,
    id: path.split('/').pop(),
    async get() {
      return makeSnap(path, store.get(path));
    },
    async update(patch) {
      if (!store.has(path)) throw new Error(`Missing doc ${path}`);
      store.set(path, applyPatch(store.get(path), patch, true));
    },
    async set(data, opts) {
      store.set(path, applyPatch(store.get(path), data, Boolean(opts?.merge)));
    },
  });

  const makeQuery = (collName, filters = []) => ({
    where(field, op, val) {
      return makeQuery(collName, [...filters, { field, op, val }]);
    },
    limit(n) {
      const q = makeQuery(collName, filters);
      q._limit = n;
      return q;
    },
    async get() {
      const docs = [];
      for (const [path, data] of store.entries()) {
        if (!path.startsWith(`${collName}/`)) continue;
        const ok = filters.every(({ field, op, val }) => {
          const cur = data[field];
          const curMs = cur instanceof Date ? cur.getTime() : cur;
          const valMs = val instanceof Date ? val.getTime() : val;
          if (op === '==') return cur === val;
          if (op === 'in') return val.includes(cur);
          if (op === '<=') return curMs <= valMs;
          return false;
        });
        if (ok) docs.push(makeSnap(path, data));
      }
      return { empty: docs.length === 0, docs };
    },
  });

  return {
    _store: store,
    collection(name) {
      return {
        doc: (id) => makeDocRef(`${name}/${id}`),
        where: (field, op, val) => makeQuery(name, [{ field, op, val }]),
      };
    },
    async runTransaction(fn) {
      const writes = [];
      const tx = {
        async get(ref) {
          return ref.get();
        },
        set(ref, data, opts) {
          writes.push({ kind: 'set', path: ref.path, data, opts });
        },
        update(ref, patch) {
          writes.push({ kind: 'update', path: ref.path, patch });
        },
      };
      const result = await fn(tx);
      for (const w of writes) {
        if (w.kind === 'set') store.set(w.path, applyPatch(store.get(w.path), w.data, Boolean(w.opts?.merge)));
        if (w.kind === 'update') {
          if (!store.has(w.path)) throw new Error(`Missing doc ${w.path}`);
          store.set(w.path, applyPatch(store.get(w.path), w.patch, true));
        }
      }
      return result;
    },
    batch() {
      const ops = [];
      return {
        update(ref, patch) {
          ops.push({ path: ref.path, patch });
        },
        async commit() {
          for (const op of ops) {
            store.set(op.path, applyPatch(store.get(op.path), op.patch, true));
          }
        },
      };
    },
  };
}

const FieldValue = {
  increment: (by) => ({ __op: 'increment', by }),
  serverTimestamp: () => ({ __op: 'serverTimestamp' }),
};

const Timestamp = {
  fromDate: (d) => d,
};

test('computeMonthlySubscriptionDates: 2026-12-20 matches exact renewal & end dates', () => {
  const { startDate, endDate, nextRenewalDate } = H.computeMonthlySubscriptionDates('2026-12-20T14:35:00.000Z');
  assert.equal(startDate.toISOString(), '2026-12-20T00:00:00.000Z');
  assert.equal(endDate.toISOString(), '2027-01-19T23:59:59.000Z');
  assert.equal(nextRenewalDate.toISOString(), '2027-01-20T00:00:00.000Z');
});

test('computeMonthlySubscriptionDates: handles Jan 31 in non-leap year safely', () => {
  const { startDate, endDate, nextRenewalDate } = H.computeMonthlySubscriptionDates('2026-01-31T08:00:00.000Z');
  assert.equal(startDate.toISOString(), '2026-01-31T00:00:00.000Z');
  assert.equal(nextRenewalDate.toISOString(), '2026-02-28T00:00:00.000Z');
  assert.equal(endDate.toISOString(), '2026-02-27T23:59:59.000Z');
});

test('computeMonthlySubscriptionDates: handles Dec 1 -> Dec 31 endDate', () => {
  const { startDate, endDate, nextRenewalDate } = H.computeMonthlySubscriptionDates('2026-12-01T10:00:00.000Z');
  assert.equal(startDate.toISOString(), '2026-12-01T00:00:00.000Z');
  assert.equal(endDate.toISOString(), '2026-12-31T23:59:59.000Z');
  assert.equal(nextRenewalDate.toISOString(), '2027-01-01T00:00:00.000Z');
});

test('createPaymentSession computes total server-side and rejects unauthorized / unapproved / unconfigured', async () => {
  const db = makeFakeDb({
    'enrollments/enr1': {
      studentId: 'stu1',
      studentName: 'Ahmed',
      teacherId: 't1',
      teacherName: 'Mr. Ali',
      groupId: 'grp1',
      groupName: 'Math 3rd',
      status: 'approved_awaiting_payment',
      subscriptionAmount: 1, // the student's own number is ignored
      gatewayFee: 10,
      totalPaid: 310,
      durationType: 'monthly',
    },
    'public_offerings/grp1': {
      teacherId: 't1',
      price: 300,
      availableSeats: 5,
      seatsTaken: 2,
    },
    'platform_settings/payments': {
      gatewayFeeEgp: 10,
      defaultGateway: 'Kashier',
    },
  });

  // Wrong student
  await assert.rejects(
    () => H.createPaymentSession(db, { FieldValue }, 'stu2', { enrollmentId: 'enr1' }),
    (e) => e.code === 'permission-denied'
  );

  // Unconfigured gateway fails closed
  await assert.rejects(
    () => H.createPaymentSession(db, { FieldValue }, 'stu1', { enrollmentId: 'enr1', gatewayName: 'EasyKash' }, { env: {} }),
    (e) => e.code === 'failed-precondition'
  );

  // Valid session with injected adapter ignores any client-provided amount
  const res = await H.createPaymentSession(
    db,
    { FieldValue },
    'stu1',
    { enrollmentId: 'enr1', gatewayName: 'Kashier', totalPaid: 1 },
    {
      checkoutAdapter: async ({ referenceId, totalPaid }) => ({
        checkoutUrl: `https://checkout.kashier.io/${referenceId}?amount=${totalPaid}`,
      }),
    }
  );
  assert.equal(res.subscriptionAmount, 300);
  assert.equal(res.gatewayFee, 0); // the stored gatewayFeeEgp is not added
  assert.equal(res.totalPaid, 300);
  assert.equal(res.gatewayName, 'Kashier');
  assert.ok(res.checkoutUrl.includes('amount=300'));
});

test('verifyHostedWebhookSignature validates EasyKash and Kashier HMAC-SHA256 in constant time', () => {
  const rawBody = JSON.stringify({ referenceId: 'NEX-1', totalPaid: 310, status: 'paid' });
  const env = {
    EASYKASH_API_KEY: 'ek_key',
    EASYKASH_HMAC_SECRET: 'ek_secret',
    KASHIER_MERCHANT_ID: 'MID-123',
    KASHIER_API_KEY: 'kash_secret',
  };

  const validEkSig = computeHmacHex('sha256', env.EASYKASH_HMAC_SECRET, rawBody);
  assert.deepEqual(
    H.verifyHostedWebhookSignature({
      gatewayName: 'EasyKash',
      headers: { 'x-easykash-signature': validEkSig },
      rawBody,
      env,
    }),
    { valid: true, gatewayName: 'EasyKash' }
  );

  assert.equal(
    H.verifyHostedWebhookSignature({
      gatewayName: 'Kashier',
      headers: { 'x-kashier-signature': '00'.repeat(32) },
      rawBody,
      env,
    }).reason,
    'INVALID_SIGNATURE'
  );

  assert.equal(
    H.verifyHostedWebhookSignature({
      gatewayName: 'EasyKash',
      headers: { 'x-easykash-signature': validEkSig },
      rawBody,
      env: {},
    }).reason,
    'GATEWAY_NOT_CONFIGURED'
  );
});

test('processHostedPaymentWebhook is atomic, idempotent, decrements seat & credits wallet', async () => {
  const db = makeFakeDb({
    'enrollments/enr1': {
      studentId: 'stu1',
      studentName: 'Ahmed',
      teacherId: 't1',
      teacherName: 'Mr. Ali',
      groupId: 'grp1',
      groupName: 'Math 3rd',
      status: 'approved_awaiting_payment',
      subscriptionAmount: 300,
      gatewayFee: 10,
      totalPaid: 310,
      durationType: 'monthly',
      referenceId: 'NEX-EN1-1',
    },
    'public_offerings/grp1': {
      price: 300,
      availableSeats: 5,
      seatsTaken: 2,
    },
    'platform_settings/marketplace': {
      feeType: 'FLAT',
      feeAmount: 15,
    },
  });

  const paidAt = new Date('2026-12-20T15:00:00.000Z');
  const first = await H.processHostedPaymentWebhook(db, { FieldValue, Timestamp }, {
    gatewayName: 'Kashier',
    referenceId: 'NEX-EN1-1',
    enrollmentId: 'enr1',
    status: 'paid',
    paidAmount: 310,
    paidAt,
  });

  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.startDate, '2026-12-20T00:00:00.000Z');
  assert.equal(first.endDate, '2027-01-19T23:59:59.000Z');
  assert.equal(first.nextRenewalDate, '2027-01-20T00:00:00.000Z');

  assert.equal(db._store.get('enrollments/enr1').status, 'paid');
  assert.equal(db._store.get('public_offerings/grp1').availableSeats, 4);
  assert.equal(db._store.get('public_offerings/grp1').seatsTaken, 3);
  assert.equal(db._store.get('teacher_wallets/t1').walletBalance, 285);

  const tx = db._store.get('transactions/Kashier_NEX-EN1-1');
  assert.equal(tx.subscriptionAmount, 300);
  assert.equal(tx.gatewayFee, 10);
  assert.equal(tx.totalPaid, 310);
  assert.equal(tx.platformFee, 15);
  assert.equal(tx.teacherNetAmount, 285);
  assert.equal(tx.status, 'paid');
  assert.equal(tx.payoutStatus, 'unpaid');

  // Replayed webhook MUST be idempotent
  const replay = await H.processHostedPaymentWebhook(db, { FieldValue, Timestamp }, {
    gatewayName: 'Kashier',
    referenceId: 'NEX-EN1-1',
    enrollmentId: 'enr1',
    status: 'paid',
    paidAmount: 310,
    paidAt,
  });
  assert.equal(replay.duplicate, true);
  assert.equal(db._store.get('public_offerings/grp1').availableSeats, 4);
  assert.equal(db._store.get('teacher_wallets/t1').walletBalance, 285);
});

test('processHostedPaymentWebhook rejects amount mismatch and records failed tx', async () => {
  const db = makeFakeDb({
    'enrollments/enr2': {
      studentId: 'stu1',
      studentName: 'Ahmed',
      teacherId: 't1',
      teacherName: 'Mr. Ali',
      groupId: 'grp1',
      status: 'approved_awaiting_payment',
      subscriptionAmount: 300,
      gatewayFee: 10,
      totalPaid: 310,
      referenceId: 'NEX-TAMPER',
    },
  });

  const res = await H.processHostedPaymentWebhook(db, { FieldValue, Timestamp }, {
    gatewayName: 'EasyKash',
    referenceId: 'NEX-TAMPER',
    enrollmentId: 'enr2',
    status: 'paid',
    paidAmount: 100,
  });
  assert.equal(res.ok, false);
  assert.equal(res.httpStatus, 400);
  assert.equal(res.error, 'AMOUNT_MISMATCH');
  assert.equal(db._store.get('enrollments/enr2').status, 'approved_awaiting_payment');
  assert.equal(db._store.get('transactions/EasyKash_NEX-TAMPER').status, 'failed');
});

test('expireDueSubscriptions expires only paid enrollments past endDate', async () => {
  const db = makeFakeDb({
    'enrollments/old': { status: 'paid', endDate: new Date('2026-12-19T23:59:59.000Z') },
    'enrollments/older': { status: 'active', endDate: new Date('2026-12-18T00:00:00.000Z') },
    'enrollments/active': { status: 'paid', endDate: new Date('2027-01-19T23:59:59.000Z') },
    'enrollments/pending': { status: 'pending_approval', endDate: null },
  });

  const res = await H.expireDueSubscriptions(db, { FieldValue, Timestamp }, new Date('2026-12-20T00:00:00.000Z'));
  assert.equal(res.expiredCount, 2);
  assert.equal(db._store.get('enrollments/older').status, 'expired');
  assert.equal(db._store.get('enrollments/old').status, 'expired');
  assert.equal(db._store.get('enrollments/active').status, 'paid');
  assert.equal(db._store.get('enrollments/pending').status, 'pending_approval');
});

const awaiting = (extra = {}) => ({ studentId: 'stu1', teacherId: 't1', groupId: 'grp1', status: 'approved_awaiting_payment', subscriptionAmount: 300, gatewayFee: 10, referenceId: 'R1', ...extra });
const hook = (db, extra = {}) =>
  H.processHostedPaymentWebhook(db, { FieldValue, Timestamp }, { gatewayName: 'Kashier', referenceId: 'R1', enrollmentId: 'e', status: 'paid', paidAmount: 310, paidAt: new Date('2026-12-20T15:00:00.000Z'), ...extra });

test('a payment that succeeds after a failed attempt with the same reference activates the subscription', async () => {
  const db = makeFakeDb({ 'enrollments/e': awaiting() });
  assert.equal((await hook(db, { status: 'failed' })).status, 'failed');
  assert.equal((await hook(db, { paidAmount: 5 })).error, 'AMOUNT_MISMATCH');
  assert.equal((await hook(db)).status, 'paid');
  assert.equal(db._store.get('enrollments/e').status, 'paid');
  assert.equal(db._store.get('transactions/Kashier_R1').status, 'paid');
  // no fee settings: the platform takes nothing
  assert.equal(db._store.get('teacher_wallets/t1').walletBalance, 300);
  // a late "failed" never undoes a paid one
  assert.equal((await hook(db, { status: 'failed' })).duplicate, true);
  assert.equal(db._store.get('transactions/Kashier_R1').status, 'paid');
  assert.equal(db._store.get('teacher_wallets/t1').walletBalance, 300);
});

test('a renewal before the month ends adds a month and takes no second seat', async () => {
  const db = makeFakeDb({
    'enrollments/e': awaiting({ status: 'paid', paidAt: new Date('2026-12-01'), nextRenewalDate: new Date('2027-01-01T00:00:00.000Z') }),
    'public_offerings/grp1': { teacherId: 't1', price: 300, availableSeats: 4, seatsTaken: 3 },
  });
  assert.equal((await hook(db)).nextRenewalDate, '2027-02-01T00:00:00.000Z');
  assert.equal(db._store.get('public_offerings/grp1').availableSeats, 4);
});

test('no group, another teacher\'s group or no payment session: no payment', async () => {
  const open = (docs) => H.createPaymentSession(makeFakeDb(docs), { FieldValue }, 'stu1', { enrollmentId: 'e' }, { checkoutAdapter: async () => ({ checkoutUrl: 'https://x' }) });
  await assert.rejects(open({ 'enrollments/e': awaiting() }), (e) => e.code === 'failed-precondition');
  await assert.rejects(open({ 'enrollments/e': awaiting({ groupId: '' }) }), (e) => e.code === 'failed-precondition');
  await assert.rejects(open({ 'enrollments/e': awaiting(), 'public_offerings/grp1': { teacherId: 't2', price: 5 } }), (e) => e.code === 'failed-precondition');
  assert.equal((await open({ 'enrollments/e': awaiting(), 'groups/grp1': { teacherId: 't1', monthlyFee: 250 } })).subscriptionAmount, 250);
  assert.equal((await hook(makeFakeDb({ 'enrollments/e': awaiting({ referenceId: null }) }))).error, 'NO_PAYMENT_SESSION');
});
