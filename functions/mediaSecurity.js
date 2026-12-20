'use strict';

const crypto = require('node:crypto');

/**
 * Pro Media Security Helpers (Zero extra npm dependencies — uses built-in `node:crypto`).
 *
 * Ready to arm as soon as the owner sets Firebase Secrets:
 * - Bunny Stream (Recorded VOD): `BUNNY_STREAM_LIBRARY_ID`, `BUNNY_STREAM_SIGNING_KEY`
 * - LiveKit Cloud / Self-hosted (Live Classes): `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`
 *
 * Both helpers FAIL CLOSED when credentials are missing so no unsigned/open URL is ever returned.
 */

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Generate a time-limited Bunny Stream SHA-256 signed embed URL.
 * Format: https://iframe.mediadelivery.net/embed/{libraryId}/{videoId}?token={sha256}&expires={unix}
 */
function signBunnyStreamUrl({ libraryId, videoId, signingKey, ttlSeconds = 1800, nowMs = Date.now() }) {
  const lib = String(libraryId || '').trim();
  const vid = String(videoId || '').trim();
  const key = String(signingKey || '').trim();
  if (!lib || !vid || !key) {
    return { configured: false, url: null, expiresAt: null };
  }
  const expires = Math.floor(nowMs / 1000) + Math.max(60, Number(ttlSeconds) || 1800);
  const hashable = `${key}${vid}${expires}`;
  const token = crypto.createHash('sha256').update(hashable, 'utf8').digest('hex');
  return {
    configured: true,
    expiresAt: expires,
    url: `https://iframe.mediadelivery.net/embed/${encodeURIComponent(lib)}/${encodeURIComponent(vid)}?token=${token}&expires=${expires}&autoplay=false&responsive=true`,
  };
}

/**
 * Generate a standards-compliant HS256 LiveKit Access Token JWT using built-in `node:crypto`.
 * Strictly scopes permissions:
 * - Teacher (isHost=true): roomJoin, roomAdmin, canPublish, canSubscribe, canPublishData
 * - Student (isHost=false): roomJoin, canSubscribe, canPublishData (no publish/admin unless teacher allows)
 */
function createLiveKitAccessToken({
  apiKey,
  apiSecret,
  roomName,
  identity,
  name,
  isHost = false,
  ttlSeconds = 3600,
  nowMs = Date.now(),
}) {
  const key = String(apiKey || '').trim();
  const secret = String(apiSecret || '').trim();
  const room = String(roomName || '').trim();
  const sub = String(identity || '').trim();
  if (!key || !secret || !room || !sub) {
    return { configured: false, token: null, expiresAt: null };
  }

  const iat = Math.floor(nowMs / 1000);
  const exp = iat + Math.max(60, Number(ttlSeconds) || 3600);
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    iss: key,
    sub,
    name: String(name || sub).slice(0, 80),
    nbf: iat - 5,
    iat,
    exp,
    video: {
      room,
      roomJoin: true,
      roomAdmin: Boolean(isHost),
      canPublish: Boolean(isHost),
      canSubscribe: true,
      canPublishData: true,
    },
  };

  const encodedHeader = base64Url(JSON.stringify(header));
  const encodedPayload = base64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', secret)
    .update(signingInput, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  return {
    configured: true,
    token: `${signingInput}.${signature}`,
    expiresAt: exp,
  };
}

module.exports = {
  signBunnyStreamUrl,
  createLiveKitAccessToken,
};
