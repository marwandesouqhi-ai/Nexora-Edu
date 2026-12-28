'use strict';
/**
 * Admin broadcast -> Web Push (FCM).
 * Triggered when the platform owner creates `broadcast_messages/{id}` (status PENDING).
 * Resolves the target device tokens from `push_tokens`, sends data-only web push messages
 * (the service worker shows the notification), prunes dead tokens and records delivery stats.
 */
const { FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

const MAX_TITLE = 80;
const MAX_BODY = 300;
const MULTICAST_LIMIT = 500;
const TOKEN_SCAN_LIMIT = 5000;
const IN_QUERY_LIMIT = 30;
const DEAD_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function sanitizeText(value, max) {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function safeUrl(value) {
  const v = String(value ?? '').trim();
  if (!v) return '/';
  if (v.startsWith('/') && !v.startsWith('//')) return v.slice(0, 300);
  return /^https:\/\/[^\s]+$/.test(v) ? v.slice(0, 300) : '/';
}

function isValidAudience(audience) {
  if (!audience || typeof audience !== 'object') return false;
  switch (audience.type) {
    case 'all':
    case 'teachers':
    case 'assistants':
      return true;
    case 'teacher':
      return typeof audience.teacherUid === 'string' && audience.teacherUid.length > 0;
    case 'plan':
      return typeof audience.planId === 'string' && audience.planId.length > 0;
    default:
      return false;
  }
}

/** Returns Map<token, docRef> for the audience (deduplicated by token). */
async function resolveTokenRefs(db, audience) {
  const col = db.collection('push_tokens');
  const found = new Map();
  const add = (snap) => snap.forEach((d) => {
    const t = d.get('token');
    if (typeof t === 'string' && t) found.set(t, d.ref);
  });

  switch (audience.type) {
    case 'all':
      add(await col.limit(TOKEN_SCAN_LIMIT).get());
      break;
    case 'teachers':
      add(await col.where('role', '==', 'TEACHER').limit(TOKEN_SCAN_LIMIT).get());
      break;
    case 'assistants':
      add(await col.where('role', '==', 'ASSISTANT').limit(TOKEN_SCAN_LIMIT).get());
      break;
    case 'teacher':
      add(await col.where('ownerUid', '==', audience.teacherUid).limit(200).get());
      break;
    case 'plan': {
      const ws = await db
        .collection('teacher_workspaces')
        .where('planId', '==', audience.planId)
        .limit(1000)
        .get();
      const owners = ws.docs.map((d) => d.get('ownerUid')).filter((u) => typeof u === 'string' && u);
      for (const part of chunk(owners, IN_QUERY_LIMIT)) {
        add(await col.where('ownerUid', 'in', part).limit(TOKEN_SCAN_LIMIT).get());
      }
      break;
    }
    default:
      break;
  }
  return found;
}

/** Firestore trigger handler. `snap` = created broadcast_messages document snapshot. */
async function handleBroadcast(db, snap, messaging = getMessaging()) {
  if (!snap || !snap.exists) return { status: 'IGNORED' };
  const data = snap.data();
  if (data.status !== 'PENDING') return { status: 'IGNORED' };

  const title = sanitizeText(data.title, MAX_TITLE);
  const body = sanitizeText(data.body, MAX_BODY);
  if (!title || !body || !isValidAudience(data.audience)) {
    await snap.ref.update({ status: 'FAILED', error: 'invalid-message', sentAt: FieldValue.serverTimestamp() });
    return { status: 'FAILED' };
  }

  await snap.ref.update({ status: 'SENDING' });

  const refs = await resolveTokenRefs(db, data.audience);
  const tokens = Array.from(refs.keys());
  if (tokens.length === 0) {
    await snap.ref.update({
      status: 'NO_RECIPIENTS',
      recipientsCount: 0,
      sentCount: 0,
      failedCount: 0,
      sentAt: FieldValue.serverTimestamp(),
    });
    return { status: 'NO_RECIPIENTS' };
  }

  const payloadData = { title, body, url: safeUrl(data.url), messageId: snap.id };
  let sent = 0;
  let failed = 0;
  const dead = [];

  for (const part of chunk(tokens, MULTICAST_LIMIT)) {
    const res = await messaging.sendEachForMulticast({
      tokens: part,
      data: payloadData,
      webpush: { headers: { Urgency: 'high', TTL: '86400' } },
      android: { priority: 'high', ttl: 86_400_000 },
    });
    sent += res.successCount;
    failed += res.failureCount;
    res.responses.forEach((r, i) => {
      if (!r.success && r.error && DEAD_TOKEN_CODES.has(r.error.code)) dead.push(part[i]);
    });
  }

  for (const part of chunk(dead, 400)) {
    const batch = db.batch();
    part.forEach((t) => {
      const ref = refs.get(t);
      if (ref) batch.delete(ref);
    });
    await batch.commit();
  }

  const status = sent > 0 ? 'SENT' : 'FAILED';
  await snap.ref.update({
    status,
    recipientsCount: tokens.length,
    sentCount: sent,
    failedCount: failed,
    prunedTokens: dead.length,
    sentAt: FieldValue.serverTimestamp(),
  });
  return { status, sent, failed };
}

module.exports = { chunk, sanitizeText, safeUrl, isValidAudience, resolveTokenRefs, handleBroadcast };
