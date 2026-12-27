'use strict';

/**
 * Zero-Trust Cryptographic Utilities for EasyKash Payments (Nexora Edu).
 *
 * Uses built-in Node.js `crypto` only:
 * - AES-256-GCM authenticated encryption (random 12-byte IV per operation + 16-byte Auth Tag).
 * - HMAC-SHA256 webhook signature verification using constant-time `crypto.timingSafeEqual`.
 * - Safe Egyptian phone masking for UI and receipts.
 */

const crypto = require('node:crypto');

const IV_BYTES = 12;
const KEY_BYTES = 32;

/**
 * Derives a guaranteed 32-byte key from a secret string (supports raw 64-char hex,
 * 32-byte base64, or arbitrary passphrase hashed with SHA-256).
 */
function normalizeKey(secretKey) {
  if (!secretKey || typeof secretKey !== 'string' || secretKey.trim().length < 16) {
    throw new Error('DATA_ENCRYPTION_KEY is missing or too short (min 16 chars)');
  }
  const trimmed = secretKey.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, 'hex');
  }
  const b64 = Buffer.from(trimmed, 'base64');
  if (b64.length === KEY_BYTES && b64.toString('base64') === trimmed) {
    return b64;
  }
  return crypto.createHash('sha256').update(trimmed, 'utf8').digest();
}

/**
 * Encrypts plaintext using AES-256-GCM.
 * Returns a versioned colon-delimited payload: `v1:<iv_b64>:<tag_b64>:<cipher_b64>`.
 */
function encryptAES256GCM(plainText, secretKey) {
  const key = normalizeKey(secretKey);
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText ?? ''), 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

/**
 * Decrypts a `v1:<iv_b64>:<tag_b64>:<cipher_b64>` payload using AES-256-GCM.
 * Throws if tampered or wrong key.
 */
function decryptAES256GCM(cipherPayload, secretKey) {
  const key = normalizeKey(secretKey);
  const parts = String(cipherPayload ?? '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted payload format');
  }
  const iv = Buffer.from(parts[1], 'base64');
  const authTag = Buffer.from(parts[2], 'base64');
  const ciphertext = Buffer.from(parts[3], 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString('utf8');
}

/**
 * Constant-time HMAC-SHA256 verification to prevent timing attacks.
 */
function verifyHmacSignature(rawBody, signature, secret) {
  if (!secret || typeof secret !== 'string' || !signature || typeof signature !== 'string') {
    return false;
  }
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''), 'utf8');
  const expectedHex = crypto.createHmac('sha256', secret.trim()).update(bodyBuf).digest('hex');
  const providedHex = signature.trim().replace(/^sha256=/i, '');
  if (!/^[0-9a-fA-F]{64}$/.test(providedHex)) {
    return false;
  }
  const a = Buffer.from(expectedHex, 'hex');
  const b = Buffer.from(providedHex, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Masks an Egyptian phone number for safe display in UI and receipts (e.g., `010****1234`).
 */
function maskEgyptianPhone(phone) {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const local = digits.startsWith('20') && digits.length === 12 ? `0${digits.slice(2)}` : digits;
  if (local.length >= 7) {
    return `${local.slice(0, 3)}****${local.slice(-4)}`;
  }
  return '****';
}

/**
 * Redacts phone numbers and long secrets from error strings before server logging.
 */
function redactForLog(input) {
  return String(input ?? '')
    .replace(/\b(?:\+?20)?0?1[0125]\d{8}\b/g, '[PHONE]')
    .replace(/(bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/(api[_-]?key|secret|token|authorization)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]')
    .slice(0, 400);
}

module.exports = {
  encryptAES256GCM,
  decryptAES256GCM,
  verifyHmacSignature,
  maskEgyptianPhone,
  redactForLog,
};
