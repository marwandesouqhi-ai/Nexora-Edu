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
  assert.equal(summary.availableForPayout, 235);
  assert.equal(summary.offlineCommissionDue, 15);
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
