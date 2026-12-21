'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const MKT = require('../marketplace');
const PAY = require('../payments/provider');

test('calculateFee adds platform fee when feeMode is ADD_TO_PRICE', () => {
  const res = MKT.calculateFee(200, { platformFeePerStudent: 15, feeMode: 'ADD_TO_PRICE', currency: 'EGP' });
  assert.equal(res.teacherPrice, 200);
  assert.equal(res.platformFee, 15);
  assert.equal(res.totalAmount, 215);
  assert.equal(res.teacherNetAmount, 200);
  assert.equal(res.currency, 'EGP');
});

test('calculateFee deducts platform fee when feeMode is DEDUCT_FROM_TEACHER', () => {
  const res = MKT.calculateFee(200, { platformFeePerStudent: 20, feeMode: 'DEDUCT_FROM_TEACHER', currency: 'EGP' });
  assert.equal(res.teacherPrice, 200);
  assert.equal(res.platformFee, 20);
  assert.equal(res.totalAmount, 200);
  assert.equal(res.teacherNetAmount, 180);
});

test('encryptWorkspaceField uses exact enc:v1 AES-256-GCM wire format and round-trips', () => {
  const key = crypto.randomBytes(32);
  const keyB64 = key.toString('base64');
  const secret = '01012345678';
  const encrypted = MKT.encryptWorkspaceField(keyB64, secret);
  assert.match(encrypted, /^enc:v1:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);

  const [, , ivB64, payloadB64] = encrypted.split(':');
  const iv = Buffer.from(ivB64, 'base64');
  const payload = Buffer.from(payloadB64, 'base64');
  const tag = payload.subarray(payload.length - 16);
  const ciphertext = payload.subarray(0, payload.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  assert.equal(decrypted, secret);
});

test('generateCode produces prefixed 5-char unambiguous codes', () => {
  const code = MKT.generateCode('STU');
  assert.match(code, /^STU-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);
});

test('payment provider falls back cleanly to MANUAL when gateway credentials are missing', async () => {
  const intent = await PAY.createPaymentIntent({
    providerName: 'PAYMOB',
    requestId: 'req_1',
    totalAmount: 215,
    currency: 'EGP',
    env: {},
  });
  assert.equal(intent.paymentProvider, 'MANUAL');
  assert.equal(intent.paymentStatus, 'PENDING_MANUAL');
  assert.equal(intent.gatewayReady, false);

  const verify = PAY.verifyWebhookSignature({ providerName: 'PAYMOB', headers: {}, rawBody: '', env: {} });
  assert.equal(verify.valid, false);
  assert.equal(verify.reason, 'GATEWAY_NOT_CONFIGURED');
});

test('SEC-02: encryptWorkspaceField rejects missing or invalid key instead of returning plaintext', () => {
  assert.throws(() => MKT.encryptWorkspaceField('', '01012345678'), (err) => err.code === 'failed-precondition');
  assert.throws(() => MKT.encryptWorkspaceField(null, '01012345678'), (err) => err.code === 'failed-precondition');
  const shortKey = Buffer.alloc(16).toString('base64');
  assert.throws(() => MKT.encryptWorkspaceField(shortKey, '01012345678'), (err) => err.code === 'failed-precondition');
  // Empty plaintext stays empty (no unnecessary error)
  assert.equal(MKT.encryptWorkspaceField('', ''), '');
});

test('SEC-02: approveEnrollmentRequest fails closed if workspace key is missing', async () => {
  const docs = new Map([
    [
      'enrollment_requests/req_1',
      {
        teacherId: 't1',
        studentUid: 's1',
        offeringId: 'off_1',
        status: 'PENDING',
        studentPhone: '01012345678',
      },
    ],
  ]);
  const makeSnap = (path) => ({
    exists: docs.has(path),
    data: () => docs.get(path),
  });
  const fakeDb = {
    collection: (col) => ({
      doc: (id) => ({
        get: async () => makeSnap(`${col}/${id}`),
      }),
    }),
  };
  const fakeFv = { serverTimestamp: () => 'TS', increment: (n) => n };
  await assert.rejects(
    () => MKT.approveEnrollmentRequest(fakeDb, { FieldValue: fakeFv }, 't1', 'req_1'),
    (err) => err.code === 'failed-precondition'
  );
});

test('SEC-03: submitEnrollmentRequest enforces duplicate and pending quota inside a transaction', async () => {
  let txUsed = false;
  const pendingDocs = Array.from({ length: MKT.MAX_PENDING_PER_STUDENT }, (_, i) => ({
    data: () => ({ status: 'PENDING', studentUid: 's1', offeringId: `other_${i}` }),
  }));
  const fakeDb = {
    collection: (col) => ({
      doc: (id) => ({ path: `${col}/${id}`, get: async () => {
        if (col === 'users') return { exists: true, data: () => ({ displayName: 'طالب تجريبي', phone: '01012345678' }) };
        if (col === 'platform_settings') return { exists: true, data: () => ({ platformFeePerStudent: 15, feeMode: 'ADD_TO_PRICE', currency: 'EGP' }) };
        return { exists: false, data: () => null };
      }}),
      where: () => ({ query: true, col }),
    }),
    runTransaction: async (fn) => {
      txUsed = true;
      const tx = {
        get: async (ref) => {
          if (ref.query) return { docs: pendingDocs };
          if (ref.path === 'public_offerings/off_1') {
            return {
              exists: true,
              data: () => ({
                teacherId: 't1',
                teacherName: 'أ. اختبار',
                teacherPublished: true,
                isOpenForEnrollment: true,
                seatsTotal: 10,
                seatsTaken: 2,
                price: 200,
              }),
            };
          }
          return { exists: false, data: () => null };
        },
        set: () => { throw new Error('Should not write when quota exceeded'); },
      };
      return fn(tx);
    },
  };
  const fakeFv = { serverTimestamp: () => 'TS' };
  await assert.rejects(
    () => MKT.submitEnrollmentRequest(fakeDb, { FieldValue: fakeFv }, 's1', { offeringId: 'off_1', paymentMethod: 'CASH_AT_CENTER' }),
    (err) => err.code === 'resource-exhausted'
  );
  assert.equal(txUsed, true);
});

test('summarizeTeacherSettlement separates online payable balance from offline commission due', () => {
  const summary = MKT.summarizeTeacherSettlement(
    [
      { status: 'APPROVED', paymentMethod: 'INSTAPAY', paymentStatus: 'PAID', teacherPrice: 250, platformFee: 15, teacherNetAmount: 250, commissionStatus: 'UNPAID' },
      { status: 'APPROVED', paymentMethod: 'WALLET_TRANSFER', paymentStatus: 'PAID', teacherPrice: 300, platformFee: 15, teacherNetAmount: 285, feeMode: 'DEDUCT_FROM_TEACHER', commissionStatus: 'COLLECTED' },
      { status: 'APPROVED', paymentMethod: 'CASH_AT_CENTER', paymentStatus: 'PENDING_MANUAL', teacherPrice: 200, platformFee: 15, teacherNetAmount: 200, commissionStatus: 'UNPAID' },
      { status: 'PENDING', paymentMethod: 'INSTAPAY', paymentStatus: 'PENDING_MANUAL', teacherPrice: 500, platformFee: 15, teacherNetAmount: 500, commissionStatus: 'UNPAID' },
    ],
    [
      { status: 'PAID', amount: 200 },
      { status: 'PENDING', amount: 100 },
      { status: 'REJECTED', amount: 999 },
    ]
  );
  assert.equal(summary.approvedCount, 3);
  assert.equal(summary.grossTeacherSales, 750);
  assert.equal(summary.onlineCollectedByPlatform, 535);
  assert.equal(summary.paidOut, 200);
  assert.equal(summary.pendingPayouts, 100);
  assert.equal(summary.rawAvailableForPayout, 235);
  assert.equal(summary.offlineCommissionDue, 15);
  assert.equal(summary.autoOffsetAmount, 15);
  assert.equal(summary.availableForPayout, 220);
});

test('payment webhook HMAC verification accepts valid signature and rejects tampered/missing', () => {
  const env = { PAYMOB_API_KEY: 'k', PAYMOB_INTEGRATION_ID: '1', PAYMOB_HMAC_SECRET: 'super_secret_hmac' };
  const rawBody = JSON.stringify({ merchantOrderId: 'req_1', amount: 250, currency: 'EGP', success: true });
  const goodSig = PAY.computeHmacHex('sha512', env.PAYMOB_HMAC_SECRET, rawBody);

  assert.deepEqual(
    PAY.verifyWebhookSignature({ providerName: 'PAYMOB', headers: { hmac: goodSig }, rawBody, env }),
    { valid: true, provider: 'PAYMOB' }
  );
  assert.deepEqual(
    PAY.verifyWebhookSignature({ providerName: 'PAYMOB', headers: { hmac: goodSig }, rawBody: rawBody + ' ', env }),
    { valid: false, reason: 'INVALID_SIGNATURE' }
  );
  assert.deepEqual(
    PAY.verifyWebhookSignature({ providerName: 'PAYMOB', headers: {}, rawBody, env }),
    { valid: false, reason: 'MISSING_SIGNATURE' }
  );
});

test('processVerifiedPaymentEvent enforces amount/currency match and idempotent replay handling', async () => {
  const store = new Map([
    ['enrollment_requests/req_1', { totalAmount: 250, currency: 'EGP', paymentStatus: 'AWAITING_GATEWAY', status: 'AWAITING_PAYMENT', platformFee: 15, teacherId: 't1', studentUid: 's1' }],
  ]);
  const fakeDb = {
    collection: (col) => ({ doc: (id) => ({ path: `${col}/${id}` }) }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => ({ exists: store.has(ref.path), data: () => store.get(ref.path) }),
        set: (ref, data) => store.set(ref.path, data),
        update: (ref, patch) => store.set(ref.path, { ...store.get(ref.path), ...patch }),
      };
      return fn(tx);
    },
  };
  const fv = { serverTimestamp: () => 'TS' };

  // Tampered amount must fail closed
  const bad = await PAY.processVerifiedPaymentEvent(fakeDb, { FieldValue: fv }, {
    provider: 'PAYMOB', requestId: 'req_1', externalTxId: 'tx_bad', paidAmount: 1, currency: 'EGP', status: 'PAID',
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.httpStatus, 400);
  assert.equal(store.get('enrollment_requests/req_1').paymentStatus, 'AWAITING_GATEWAY');

  // Valid payment succeeds once
  const ok1 = await PAY.processVerifiedPaymentEvent(fakeDb, { FieldValue: fv }, {
    provider: 'PAYMOB', requestId: 'req_1', externalTxId: 'tx_100', paidAmount: 250, currency: 'EGP', status: 'PAID',
  });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.duplicate, false);
  assert.equal(store.get('enrollment_requests/req_1').paymentStatus, 'PAID');
  assert.equal(store.get('enrollment_requests/req_1').commissionStatus, 'COLLECTED');

  // Duplicate webhook replay is safely ignored
  const ok2 = await PAY.processVerifiedPaymentEvent(fakeDb, { FieldValue: fv }, {
    provider: 'PAYMOB', requestId: 'req_1', externalTxId: 'tx_100', paidAmount: 250, currency: 'EGP', status: 'PAID',
  });
  assert.equal(ok2.ok, true);
  assert.equal(ok2.duplicate, true);
});

test('submitEnrollmentRequest charges separate onlinePrice vs offlinePrice for HYBRID offerings', async () => {
  const store = new Map([
    ['users/s1', { displayName: 'علي محمد', phone: '01012345678', gradeLevel: 'تالتة ثانوي' }],
    ['platform_settings/marketplace', { platformFeePerStudent: 15, feeMode: 'ADD_TO_PRICE', currency: 'EGP' }],
    [
      'public_offerings/off_hyb',
      {
        teacherId: 't1',
        teacherName: 'أحمد',
        teacherPublished: true,
        isOpenForEnrollment: true,
        deliveryMode: 'HYBRID',
        billingCycle: 'MONTHLY',
        title: 'مجموعة الفيزياء',
        subject: 'فيزياء',
        gradeLevel: 'تالتة ثانوي',
        price: 150,
        onlinePrice: 150,
        offlinePrice: 250,
        seatsTotal: 50,
        seatsTaken: 0,
      },
    ],
  ]);

  const makeDb = () => ({
    collection: (col) => ({
      doc: (id) => ({
        path: `${col}/${id}`,
        get: async () => ({ exists: store.has(`${col}/${id}`), data: () => store.get(`${col}/${id}`) }),
      }),
      where: (field, _op, val) => ({
        __query: { col, field, val },
      }),
    }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => {
          if (ref.__query) {
            const docs = [];
            for (const [k, v] of store.entries()) {
              if (k.startsWith(`${ref.__query.col}/`) && v[ref.__query.field] === ref.__query.val) {
                docs.push({ data: () => v });
              }
            }
            return { docs };
          }
          return { exists: store.has(ref.path), data: () => store.get(ref.path) };
        },
        set: (ref, data) => store.set(ref.path, data),
      };
      return fn(tx);
    },
  });

  const fv = { serverTimestamp: () => 'TS' };
  const onlineRes = await MKT.submitEnrollmentRequest(makeDb(), { FieldValue: fv }, 's1', {
    offeringId: 'off_hyb',
    selectedMode: 'ONLINE',
    paymentMethod: 'INSTAPAY',
  }, {});
  assert.equal(onlineRes.teacherPrice, 150);
  assert.equal(onlineRes.totalAmount, 165);
  assert.equal(store.get(`enrollment_requests/${onlineRes.requestId}`).deliveryMode, 'ONLINE');

  // Clear previous request to test OFFLINE selection on the same student
  store.delete(`enrollment_requests/${onlineRes.requestId}`);

  const offlineRes = await MKT.submitEnrollmentRequest(makeDb(), { FieldValue: fv }, 's1', {
    offeringId: 'off_hyb',
    selectedMode: 'OFFLINE',
    paymentMethod: 'CASH_AT_CENTER',
  }, {});
  assert.equal(offlineRes.teacherPrice, 250);
  assert.equal(offlineRes.totalAmount, 265);
  assert.equal(store.get(`enrollment_requests/${offlineRes.requestId}`).deliveryMode, 'OFFLINE');
});

test('requestTeacherPayout auto-offsets unpaid offline commissions and lifts suspension', async () => {
  const store = new Map([
    ['users/t1', { accountMode: 'TEACHER', displayName: 'أحمد' }],
    ['public_teachers/t1', { teacherId: 't1', commissionSuspended: true }],
    ['enrollment_requests/e_on', { teacherId: 't1', status: 'APPROVED', paymentMethod: 'ONLINE_GATEWAY', paymentStatus: 'PAID', teacherPrice: 300, platformFee: 15, teacherNetAmount: 285, commissionStatus: 'COLLECTED' }],
    ['enrollment_requests/e_cash', { teacherId: 't1', status: 'APPROVED', paymentMethod: 'CASH_AT_CENTER', paymentStatus: 'PAID', teacherPrice: 200, platformFee: 35, teacherNetAmount: 200, commissionStatus: 'UNPAID' }],
  ]);

  const fakeDb = {
    collection: (col) => ({
      doc: (id = 'pay_auto') => {
        const path = `${col}/${id}`;
        return {
          id,
          path,
          get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
        };
      },
      where: (field, _op, val) => ({ __query: { col, field, val } }),
    }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => {
          if (ref.__query) {
            const docs = [];
            for (const [k, v] of store.entries()) {
              if (k.startsWith(`${ref.__query.col}/`) && v[ref.__query.field] === ref.__query.val) {
                docs.push({ ref: { path: k }, data: () => v });
              }
            }
            return { docs };
          }
          return { exists: store.has(ref.path), data: () => store.get(ref.path) };
        },
        set: (ref, data) => store.set(ref.path, data),
        update: (ref, patch) => store.set(ref.path, { ...store.get(ref.path), ...patch }),
      };
      return fn(tx);
    },
  };

  const fv = { serverTimestamp: () => 'TS' };
  // Net available after auto-offsetting 35 EGP cash commission from 285 EGP = 250 EGP
  await assert.rejects(
    () => MKT.requestTeacherPayout(fakeDb, { FieldValue: fv }, 't1', { amount: 260, destination: '01012345678' }),
    (err) => err.code === 'failed-precondition'
  );

  const ok = await MKT.requestTeacherPayout(fakeDb, { FieldValue: fv }, 't1', { amount: 250, destination: '01012345678' });
  assert.equal(ok.offsetCommissionAmount, 35);
  assert.equal(ok.remainingAvailable, 0);
  assert.equal(store.get('enrollment_requests/e_cash').commissionStatus, 'COLLECTED');
  assert.equal(store.get('public_teachers/t1').commissionSuspended, false);
});

test('approveEnrollmentRequest blocks new approvals when offlineCommissionDue >= offlineCommissionLimit', async () => {
  const keyB64 = Buffer.alloc(32, 7).toString('base64');
  const store = new Map([
    ['users/t1', { accountMode: 'TEACHER', displayName: 'أحمد' }],
    ['workspace_keys/t1', { keyMaterial: keyB64 }],
    ['platform_settings/marketplace', { offlineCommissionLimit: 30, currency: 'EGP' }],
    ['public_teachers/t1', { teacherId: 't1', commissionSuspended: false }],
    ['enrollment_requests/req_old', { teacherId: 't1', status: 'APPROVED', paymentMethod: 'CASH_AT_CENTER', commissionStatus: 'UNPAID', platformFee: 30 }],
    ['enrollment_requests/req_new', { teacherId: 't1', status: 'PENDING', paymentMethod: 'CASH_AT_CENTER', studentName: 'سارة', studentPhone: '01011112222', offeringId: 'off1' }],
  ]);

  const fakeDb = {
    collection: (col) => ({
      doc: (id) => {
        const path = `${col}/${id}`;
        return {
          id,
          path,
          get: async () => ({ exists: store.has(path), data: () => store.get(path) }),
          update: async (patch) => store.set(path, { ...store.get(path), ...patch }),
        };
      },
      where: (field, _op, val) => ({
        get: async () => {
          const docs = [];
          for (const [k, v] of store.entries()) {
            if (k.startsWith(`${col}/`) && v[field] === val) docs.push({ data: () => v });
          }
          return { docs };
        },
      }),
    }),
  };

  await assert.rejects(
    () => MKT.approveEnrollmentRequest(fakeDb, { FieldValue: { serverTimestamp: () => 'TS' } }, 't1', 'req_new', {}),
    (err) => err.code === 'failed-precondition'
  );
  assert.equal(store.get('public_teachers/t1').commissionSuspended, true);
});
