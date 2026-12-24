'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const C = require('../payments/cryptoUtils');
const EK = require('../payments/easykash');

const TEST_ENC_KEY = crypto.randomBytes(32).toString('hex');
const TEST_HMAC_SECRET = 'easykash-test-hmac-secret-998877';

test('cryptoUtils: AES-256-GCM round-trips with random IV and rejects tampering', () => {
  const ct1 = C.encryptAES256GCM('01012345678', TEST_ENC_KEY);
  const ct2 = C.encryptAES256GCM('01012345678', TEST_ENC_KEY);
  assert.notEqual(ct1, ct2, 'random IV must produce distinct ciphertexts');
  assert.equal(C.decryptAES256GCM(ct1, TEST_ENC_KEY), '01012345678');
  assert.throws(() => C.decryptAES256GCM(ct1.slice(0, -2) + 'AA', TEST_ENC_KEY));
  assert.throws(() => C.decryptAES256GCM(ct1, crypto.randomBytes(32).toString('hex')));
});

test('cryptoUtils: verifyHmacSignature uses timing-safe check and rejects bad signatures', () => {
  const raw = JSON.stringify({ customerReference: 'PAY-1', status: 'PAID', Amount: 210 });
  const good = crypto.createHmac('sha256', TEST_HMAC_SECRET).update(raw).digest('hex');
  assert.equal(C.verifyHmacSignature(raw, good, TEST_HMAC_SECRET), true);
  assert.equal(C.verifyHmacSignature(raw, `sha256=${good}`, TEST_HMAC_SECRET), true);
  assert.equal(C.verifyHmacSignature(raw, good.replace(/./, '0'), TEST_HMAC_SECRET), false);
  assert.equal(C.verifyHmacSignature(raw, 'not-a-hex-sig', TEST_HMAC_SECRET), false);
  assert.equal(C.verifyHmacSignature(raw, good, ''), false);
});

test('cryptoUtils: maskEgyptianPhone and redactForLog hide sensitive info', () => {
  assert.equal(C.maskEgyptianPhone('01012345678'), '010****5678');
  assert.equal(C.maskEgyptianPhone('+201012345678'), '010****5678');
  const redacted = C.redactForLog('err calling 01012345678 with authorization: secret123');
  assert.ok(!redacted.includes('01012345678'));
  assert.ok(!redacted.includes('secret123'));
});

const FieldValue = { increment: (n) => n, serverTimestamp: () => new Date() };

function fakeDb(seed = {}) {
  const store = new Map();
  for (const [k, v] of Object.entries(seed)) store.set(k, structuredClone(v));
  const makeRef = (col, id) => ({
    _path: `${col}/${id}`,
    id,
    get: async () => ({ ref: makeRef(col, id), exists: store.has(`${col}/${id}`), data: () => structuredClone(store.get(`${col}/${id}`)) }),
    set: async (data, opts) => {
      const prev = opts?.merge ? store.get(`${col}/${id}`) || {} : {};
      store.set(`${col}/${id}`, { ...prev, ...data });
    },
    update: async (patch) => {
      const prev = store.get(`${col}/${id}`) || {};
      store.set(`${col}/${id}`, { ...prev, ...patch });
    },
  });
  return {
    store,
    collection(col) {
      return {
        doc: (id) => makeRef(col, id),
        where: (field, _op, val) => {
          const q = {
            limit: () => q,
            get: async () => {
              const docs = [];
              for (const [k, v] of store.entries()) {
                if (k.startsWith(`${col}/`) && v[field] === val) {
                  docs.push({ id: k.slice(col.length + 1), data: () => structuredClone(v) });
                }
              }
              return { size: docs.length, docs };
            },
          };
          return q;
        },
      };
    },
    runTransaction: async (fn) => {
      const tx = {
        get: (ref) => ref.get(),
        set: (ref, data, opts) => ref.set(data, opts),
        update: (ref, patch) => ref.update(patch),
      };
      return fn(tx);
    },
  };
}

test('createEasyKashPayment: uses server price, encrypts phone, never leaks raw phone', async () => {
  const db = fakeDb({
    'public_teachers/t1': { displayName: 'أ. محمود', listingStatus: 'PUBLISHED' },
    'public_offerings/g1': { teacherId: 't1', title: 'رياضيات 3 ثانوي', price: 200, active: true },
    'platform_settings/payments': { gatewayFeeEgp: 10 },
  });

  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      redirectUrl: 'https://pay.easykash.net/session/abc',
      voucher: '9876543210',
    }),
  });

  const res = await EK.createEasyKashPayment(
    db,
    'stu1',
    {
      teacherId: 't1',
      groupId: 'g1',
      paymentMethod: 'fawry',
      studentName: 'أحمد علي',
      studentEmail: 'ahmed@example.com',
      studentPhone: '01012345678',
    },
    { apiKey: 'test-key', encryptionKey: TEST_ENC_KEY, fetchImpl: fakeFetch }
  );

  assert.equal(res.amount, 200);
  assert.equal(res.fees, 0);
  assert.equal(res.totalAmount, 200); // the stored gatewayFeeEgp is not added
  assert.equal(res.maskedPhone, '010****5678');
  assert.equal(res.referenceCode, '9876543210');
  assert.equal(res.redirectUrl, 'https://pay.easykash.net/session/abc');

  const stored = db.store.get(`payments/${res.paymentId}`);
  assert.equal(stored.status, 'pending');
  assert.ok(stored.encryptedPhone.startsWith('v1:'));
  assert.equal(C.decryptAES256GCM(stored.encryptedPhone, TEST_ENC_KEY), '01012345678');
  assert.ok(!('studentPhone' in stored), 'raw phone must NOT be stored');
});

test('createEasyKashPayment: rejects unexpected fields (e.g. client amount tampering)', async () => {
  const db = fakeDb();
  await assert.rejects(() =>
    EK.createEasyKashPayment(
      db,
      'stu1',
      {
        teacherId: 't1',
        groupId: 'g1',
        paymentMethod: 'card',
        studentName: 'أحمد',
        studentEmail: 'a@b.com',
        studentPhone: '01012345678',
        amount: 1,
      },
      { apiKey: 'test-key', encryptionKey: TEST_ENC_KEY }
    )
  );
});

test('processEasyKashWebhook: enforces HMAC, amount match, idempotency, receipt & enrollment', async () => {
  const db = fakeDb({
    'payments/PAY-123': {
      paymentId: 'PAY-123',
      studentId: 'stu1',
      studentName: 'أحمد علي',
      maskedPhone: '010****5678',
      teacherId: 't1',
      teacherName: 'أ. محمود',
      groupId: 'g1',
      groupName: 'رياضيات 3 ثانوي',
      amount: 200,
      fees: 10,
      totalAmount: 210,
      currency: 'EGP',
      paymentMethod: 'fawry',
      status: 'pending',
    },
  });

  // 1. Bad signature rejected
  const badSig = await EK.processEasyKashWebhook(db, { FieldValue }, {
    rawBody: '{"customerReference":"PAY-123","status":"PAID","Amount":210}',
    headers: { 'x-easykash-signature': 'bad' },
    body: { customerReference: 'PAY-123', status: 'PAID', Amount: 210 },
    secret: TEST_HMAC_SECRET,
  });
  assert.equal(badSig.httpStatus, 401);

  // 2. Amount mismatch rejected
  const mismatchRaw = JSON.stringify({ customerReference: 'PAY-123', status: 'PAID', Amount: 50 });
  const mismatchSig = crypto.createHmac('sha256', TEST_HMAC_SECRET).update(mismatchRaw).digest('hex');
  const mismatch = await EK.processEasyKashWebhook(db, { FieldValue }, {
    rawBody: mismatchRaw,
    headers: { 'x-easykash-signature': mismatchSig },
    body: JSON.parse(mismatchRaw),
    secret: TEST_HMAC_SECRET,
  });
  assert.equal(mismatch.httpStatus, 400);
  assert.equal(mismatch.error, 'AMOUNT_MISMATCH');

  // 3. Valid paid webhook activates enrollment & creates immutable receipt
  const paidRaw = JSON.stringify({ customerReference: 'PAY-123', status: 'PAID', Amount: 210 });
  const paidSig = crypto.createHmac('sha256', TEST_HMAC_SECRET).update(paidRaw).digest('hex');
  const ok = await EK.processEasyKashWebhook(db, { FieldValue }, {
    rawBody: paidRaw,
    headers: { 'x-easykash-signature': paidSig },
    body: JSON.parse(paidRaw),
    secret: TEST_HMAC_SECRET,
  });
  assert.equal(ok.httpStatus, 200);
  assert.equal(ok.status, 'paid');
  assert.match(ok.receiptNumber, /^NX-\d{4}-[0-9A-F]{6}$/);
  assert.equal(db.store.get('payments/PAY-123').status, 'paid');
  assert.equal(db.store.get(`receipts/${ok.receiptNumber}`).totalAmount, 210);
  assert.equal(db.store.get('enrollments/stu1_g1').status, 'paid');
  assert.equal(db.store.get('transactions/EasyKash_PAY-123').teacherNetAmount, 200);
  assert.equal(db.store.get('transactions/EasyKash_PAY-123').payoutStatus, 'unpaid');
  assert.equal(db.store.get('teacher_wallets/t1').walletBalance, 200);

  // 4. Duplicate replay is idempotent (no second receipt)
  const replay = await EK.processEasyKashWebhook(db, { FieldValue }, {
    rawBody: paidRaw,
    headers: { 'x-easykash-signature': paidSig },
    body: JSON.parse(paidRaw),
    secret: TEST_HMAC_SECRET,
  });
  assert.equal(replay.httpStatus, 200);
  assert.equal(replay.idempotent, true);
  assert.equal(replay.receiptNumber, ok.receiptNumber);
});
