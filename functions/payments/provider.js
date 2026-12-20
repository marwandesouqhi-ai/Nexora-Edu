'use strict';

const crypto = require('node:crypto');

/**
 * PaymentProvider abstraction & hardened webhook verification for Nexora-Edu Marketplace.
 *
 * Phase 1 runs on `MANUAL` (cash at center / Vodafone Cash / InstaPay).
 * Paymob, Fawry, and Kashier adapters verify HMAC signatures using constant-time
 * comparison (`crypto.timingSafeEqual`) and fail closed whenever credentials are missing.
 */

const SUPPORTED_PROVIDERS = new Set(['MANUAL', 'PAYMOB', 'FAWRY', 'KASHIER']);

function normalizeProvider(name) {
  const upper = String(name || 'MANUAL').toUpperCase();
  return SUPPORTED_PROVIDERS.has(upper) ? upper : 'MANUAL';
}

function getProviderConfig(providerName, env = process.env) {
  const provider = normalizeProvider(providerName);
  if (provider === 'PAYMOB') {
    return {
      provider,
      configured: Boolean(env.PAYMOB_API_KEY && env.PAYMOB_INTEGRATION_ID && env.PAYMOB_HMAC_SECRET),
    };
  }
  if (provider === 'FAWRY') {
    return {
      provider,
      configured: Boolean(env.FAWRY_MERCHANT_CODE && env.FAWRY_SECURITY_KEY),
    };
  }
  if (provider === 'KASHIER') {
    return {
      provider,
      configured: Boolean(env.KASHIER_MERCHANT_ID && env.KASHIER_API_KEY),
    };
  }
  return { provider: 'MANUAL', configured: true };
}

function safeHexEqual(expectedHex, receivedHex) {
  const a = String(expectedHex || '').trim().toLowerCase();
  const b = String(receivedHex || '').trim().toLowerCase();
  if (!a || !b || a.length !== b.length || !/^[0-9a-f]+$/.test(a) || !/^[0-9a-f]+$/.test(b)) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

function computeHmacHex(algorithm, secret, payload) {
  return crypto.createHmac(algorithm, secret).update(payload, 'utf8').digest('hex');
}

/**
 * Create a payment intent for an enrollment request.
 * In MANUAL mode this returns `PENDING_MANUAL` immediately with no external call.
 */
async function createPaymentIntent({ providerName, requestId, totalAmount, currency, env = process.env }) {
  const cfg = getProviderConfig(providerName, env);
  if (cfg.provider === 'MANUAL' || !cfg.configured) {
    return {
      paymentProvider: 'MANUAL',
      paymentStatus: 'PENDING_MANUAL',
      checkoutUrl: null,
      externalRef: null,
      gatewayReady: cfg.provider !== 'MANUAL' ? false : null,
      note:
        cfg.provider !== 'MANUAL' && !cfg.configured
          ? `${cfg.provider} credentials are not configured yet; falling back to MANUAL.`
          : null,
    };
  }

  return {
    paymentProvider: cfg.provider,
    paymentStatus: 'AWAITING_GATEWAY',
    checkoutUrl: null,
    externalRef: `pending_${cfg.provider.toLowerCase()}_${requestId}_${Math.round(Number(totalAmount || 0) * 100)}_${currency || 'EGP'}`,
    gatewayReady: true,
    note: `${cfg.provider} adapter is armed and waiting for live merchant API call.`,
  };
}

/**
 * Verify an incoming gateway webhook payload using constant-time HMAC comparison.
 * ALWAYS fails closed if gateway is unconfigured, signature is missing, or signature mismatches.
 */
function verifyWebhookSignature({ providerName, headers = {}, rawBody = '', env = process.env }) {
  const cfg = getProviderConfig(providerName, env);
  if (cfg.provider === 'MANUAL' || !cfg.configured) {
    return { valid: false, reason: 'GATEWAY_NOT_CONFIGURED' };
  }
  const bodyStr = typeof rawBody === 'string' ? rawBody : String(rawBody || '');
  if (!bodyStr) {
    return { valid: false, reason: 'EMPTY_BODY' };
  }

  const normalizedHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    normalizedHeaders[String(k).toLowerCase()] = Array.isArray(v) ? v[0] : String(v ?? '');
  }

  if (cfg.provider === 'PAYMOB') {
    const received = normalizedHeaders['hmac'] || normalizedHeaders['x-signature'];
    if (!received) return { valid: false, reason: 'MISSING_SIGNATURE' };
    const expected = computeHmacHex('sha512', env.PAYMOB_HMAC_SECRET, bodyStr);
    return safeHexEqual(expected, received)
      ? { valid: true, provider: cfg.provider }
      : { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  if (cfg.provider === 'KASHIER') {
    const received = normalizedHeaders['x-kashier-signature'] || normalizedHeaders['x-signature'];
    if (!received) return { valid: false, reason: 'MISSING_SIGNATURE' };
    const expected = computeHmacHex('sha256', env.KASHIER_API_KEY, bodyStr);
    return safeHexEqual(expected, received)
      ? { valid: true, provider: cfg.provider }
      : { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  if (cfg.provider === 'FAWRY') {
    const received = normalizedHeaders['x-fawry-signature'] || normalizedHeaders['x-signature'];
    if (!received) return { valid: false, reason: 'MISSING_SIGNATURE' };
    const expected = computeHmacHex('sha256', env.FAWRY_SECURITY_KEY, bodyStr);
    return safeHexEqual(expected, received)
      ? { valid: true, provider: cfg.provider }
      : { valid: false, reason: 'INVALID_SIGNATURE' };
  }

  return { valid: false, reason: 'UNSUPPORTED_PROVIDER' };
}

/**
 * Idempotent, atomic payment settlement after webhook HMAC verification succeeds.
 * Prevents:
 * - amount/currency spoofing
 * - double-charging / double-fulfillment (replayed webhooks)
 * - silent lost updates (records every event in immutable `/payment_transactions/{txId}`)
 */
async function processVerifiedPaymentEvent(
  db,
  { FieldValue },
  { provider, requestId, externalTxId, paidAmount, currency, status }
) {
  const reqId = String(requestId || '').trim();
  const txId = String(externalTxId || '').trim();
  const paidUpper = String(status || '').toUpperCase();
  if (!reqId || !txId) {
    return { ok: false, httpStatus: 400, error: 'MISSING_IDS' };
  }
  const reqRef = db.collection('enrollment_requests').doc(reqId);
  const txRef = db.collection('payment_transactions').doc(`${provider}_${txId}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128));

  return db.runTransaction(async (tx) => {
    const [reqSnap, txSnap] = await Promise.all([tx.get(reqRef), tx.get(txRef)]);
    if (txSnap.exists) {
      return { ok: true, httpStatus: 200, duplicate: true, requestId: reqId };
    }
    if (!reqSnap.exists) {
      return { ok: false, httpStatus: 404, error: 'REQUEST_NOT_FOUND' };
    }
    const req = reqSnap.data();
    const expectedAmount = Math.round(Number(req.totalAmount || 0) * 100);
    const actualAmount = Math.round(Number(paidAmount || 0) * 100);
    const expectedCurrency = String(req.currency || 'EGP').toUpperCase();
    const actualCurrency = String(currency || '').toUpperCase();

    if (paidUpper === 'PAID' && (actualAmount !== expectedAmount || actualCurrency !== expectedCurrency)) {
      tx.set(txRef, {
        provider,
        externalTxId: txId,
        requestId: reqId,
        status: 'AMOUNT_MISMATCH',
        expectedAmount: req.totalAmount,
        actualAmount: Number(paidAmount || 0),
        expectedCurrency,
        actualCurrency,
        createdAt: FieldValue.serverTimestamp(),
      });
      return { ok: false, httpStatus: 400, error: 'AMOUNT_OR_CURRENCY_MISMATCH' };
    }

    const alreadyPaid = req.paymentStatus === 'PAID';
    tx.set(txRef, {
      provider,
      externalTxId: txId,
      requestId: reqId,
      teacherId: req.teacherId || null,
      studentUid: req.studentUid || null,
      amount: Number(paidAmount || 0),
      currency: actualCurrency || expectedCurrency,
      status: paidUpper === 'PAID' ? 'PAID' : 'FAILED',
      alreadyPaid,
      createdAt: FieldValue.serverTimestamp(),
    });

    if (paidUpper === 'PAID' && !alreadyPaid) {
      tx.update(reqRef, {
        paymentStatus: 'PAID',
        paymentProvider: provider,
        externalPaymentRef: txId,
        commissionStatus: Number(req.platformFee || 0) > 0 ? 'COLLECTED' : 'WAIVED',
        status: req.status === 'AWAITING_PAYMENT' ? 'PENDING' : req.status,
        paidAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    } else if (paidUpper !== 'PAID' && !alreadyPaid) {
      tx.update(reqRef, {
        paymentStatus: 'FAILED',
        externalPaymentRef: txId,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return { ok: true, httpStatus: 200, duplicate: alreadyPaid, requestId: reqId, paymentStatus: paidUpper === 'PAID' ? 'PAID' : 'FAILED' };
  });
}

module.exports = {
  SUPPORTED_PROVIDERS,
  normalizeProvider,
  getProviderConfig,
  safeHexEqual,
  computeHmacHex,
  createPaymentIntent,
  verifyWebhookSignature,
  processVerifiedPaymentEvent,
};
