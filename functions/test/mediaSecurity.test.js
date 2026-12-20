'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const M = require('../mediaSecurity');

test('signBunnyStreamUrl fails closed when missing signing key', () => {
  const res = M.signBunnyStreamUrl({ libraryId: '123', videoId: 'vid-abc', signingKey: '' });
  assert.equal(res.configured, false);
  assert.equal(res.url, null);
});

test('signBunnyStreamUrl produces valid SHA-256 expiring embed URL', () => {
  const nowMs = Date.UTC(2026, 11, 21, 0, 0, 0);
  const res = M.signBunnyStreamUrl({
    libraryId: '999',
    videoId: 'abc-123',
    signingKey: 'super_secret_bunny_key',
    ttlSeconds: 1800,
    nowMs,
  });
  assert.equal(res.configured, true);
  assert.ok(res.url.startsWith('https://iframe.mediadelivery.net/embed/999/abc-123?token='));
  const expectedExpires = Math.floor(nowMs / 1000) + 1800;
  assert.equal(res.expiresAt, expectedExpires);
  const expectedToken = crypto.createHash('sha256').update(`super_secret_bunny_keyabc-123${expectedExpires}`).digest('hex');
  assert.ok(res.url.includes(`token=${expectedToken}`));
});

test('createLiveKitAccessToken fails closed when missing API credentials', () => {
  const res = M.createLiveKitAccessToken({
    apiKey: '',
    apiSecret: '',
    roomName: 'nexora_t1_l1',
    identity: 'stu1',
  });
  assert.equal(res.configured, false);
  assert.equal(res.token, null);
});

test('createLiveKitAccessToken generates verifiable HS256 JWT with strict host vs student grants', () => {
  const nowMs = Date.UTC(2026, 11, 21, 0, 0, 0);
  const studentTok = M.createLiveKitAccessToken({
    apiKey: 'APIkey123',
    apiSecret: 'secret_abc',
    roomName: 'nexora_t1_l1',
    identity: 'stu_1',
    name: 'Ahmed',
    isHost: false,
    ttlSeconds: 600,
    nowMs,
  });
  assert.equal(studentTok.configured, true);
  const [h, p, s] = studentTok.token.split('.');
  const expectedSig = crypto
    .createHmac('sha256', 'secret_abc')
    .update(`${h}.${p}`)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  assert.equal(s, expectedSig);
  const decoded = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  assert.equal(decoded.video.room, 'nexora_t1_l1');
  assert.equal(decoded.video.roomAdmin, false);
  assert.equal(decoded.video.canPublish, false);
  assert.equal(decoded.video.canSubscribe, true);

  const hostTok = M.createLiveKitAccessToken({
    apiKey: 'APIkey123',
    apiSecret: 'secret_abc',
    roomName: 'nexora_t1_l1',
    identity: 'teacher_1',
    isHost: true,
    nowMs,
  });
  const hostPayload = JSON.parse(Buffer.from(hostTok.token.split('.')[1], 'base64url').toString('utf8'));
  assert.equal(hostPayload.video.roomAdmin, true);
  assert.equal(hostPayload.video.canPublish, true);
});
