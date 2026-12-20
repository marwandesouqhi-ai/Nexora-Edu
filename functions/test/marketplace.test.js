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
