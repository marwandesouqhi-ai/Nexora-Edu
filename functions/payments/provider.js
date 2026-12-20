'use strict';

/**
 * PaymentProvider abstraction for Nexora-Edu Marketplace.
 *
 * Phase 1 runs on `MANUAL` (cash at center / Vodafone Cash / InstaPay).
 * Paymob, Fawry, and Kashier adapters are pre-wired as ready-to-connect stubs:
 * once merchant keys are configured in Firebase Secrets / env vars and
 * `gatewayEnabled: true` is turned on in `/platform_settings/marketplace`,
 * only the HTTP/HMAC logic inside the selected adapter needs to be enabled.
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

  // Gateway integration hook (enable when provider credentials are supplied).
  return {
    paymentProvider: cfg.provider,
    paymentStatus: 'AWAITING_GATEWAY',
    checkoutUrl: null,
    externalRef: `pending_${cfg.provider.toLowerCase()}_${requestId}_${Math.round(Number(totalAmount || 0) * 100)}_${currency || 'EGP'}`,
    gatewayReady: true,
    note: `${cfg.provider} adapter stub is ready for live API call.`,
  };
}

/**
 * Verify an incoming gateway webhook payload.
 * Rejects unverified requests by default until merchant HMAC secrets are wired.
 */
function verifyWebhookSignature({ providerName, headers = {}, rawBody = '', env = process.env }) {
  const cfg = getProviderConfig(providerName, env);
  if (cfg.provider === 'MANUAL' || !cfg.configured) {
    return { valid: false, reason: 'GATEWAY_NOT_CONFIGURED' };
  }
  // Placeholder check — replace with provider-specific HMAC-SHA512/SHA256 verification.
  const hasSig = Boolean(headers['x-signature'] || headers['hmac'] || headers['x-kashier-signature']);
  if (!hasSig || !rawBody) {
    return { valid: false, reason: 'MISSING_SIGNATURE' };
  }
  return { valid: false, reason: 'ADAPTER_VERIFICATION_NOT_ENABLED' };
}

module.exports = {
  SUPPORTED_PROVIDERS,
  normalizeProvider,
  getProviderConfig,
  createPaymentIntent,
  verifyWebhookSignature,
};
