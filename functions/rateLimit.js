'use strict';
/**
 * Request limits shared by every running copy of the functions (rate_limits/{hash}, removed later by a TTL policy).
 *
 * Reads and writes cost money, so each running copy first lets a few calls through on its own count: with at most
 * MAX_INSTANCES copies that share stays small, and an ordinary visitor never reaches the database. Limits below
 * 2 * MAX_INSTANCES are guarding something sensitive and are counted in the database from the first call.
 */
const nodeCrypto = require('node:crypto');
const { Timestamp } = require('firebase-admin/firestore');

const COLLECTION = 'rate_limits';
const MAX_INSTANCES = 10; // setGlobalOptions in index.js
const MAX_KEYS = 10_000;
const local = new Map();
const blocked = new Map();

const docId = (key) => nodeCrypto.createHash('sha256').update(key).digest('hex').slice(0, 40);
const freeCalls = (max) => Math.floor(max / (2 * MAX_INSTANCES));

/** Drops what is over; when a flood of new keys leaves nothing over, drops the oldest half, so memory and time stay bounded. */
function prune(map, over) {
  for (const [k, v] of map) if (over(v)) map.delete(k);
  let extra = map.size - MAX_KEYS / 2;
  if (map.size > MAX_KEYS) for (const k of map.keys()) if (extra-- > 0) map.delete(k); else break;
}

function localCount(key, windowMs, now) {
  const hit = local.get(key);
  const next = hit && hit.resetAt > now ? { n: hit.n + 1, resetAt: hit.resetAt } : { n: 1, resetAt: now + windowMs };
  local.set(key, next);
  if (local.size > MAX_KEYS) prune(local, (v) => v.resetAt <= now);
  return next.n;
}

/** Counts one call under `key`. Returns 0 when it is allowed, or the milliseconds to wait. */
async function take(db, key, max, windowMs = 60_000, now = Date.now()) {
  if (localCount(key, windowMs, now) <= freeCalls(max)) return 0;
  const refused = blocked.get(key);
  if (refused > now) return refused - now; // already over the limit: no need to ask the database again
  const ref = db.collection(COLLECTION).doc(docId(key));
  const wait = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const d = snap.exists ? snap.data() : null;
    const open = d && d.resetAt > now;
    if (open && d.n >= max) return d.resetAt - now; // refused calls write nothing
    const resetAt = open ? d.resetAt : now + windowMs;
    tx.set(ref, { n: open ? d.n + 1 : 1, resetAt, expireAt: Timestamp.fromMillis(resetAt + 60 * 60_000) });
    return 0;
  });
  if (wait) blocked.set(key, now + wait);
  else blocked.delete(key);
  if (blocked.size > MAX_KEYS) prune(blocked, (until) => until <= now);
  return wait;
}

/** The same count kept only in this running copy: free, so every callable can have one. Returns the milliseconds to wait. */
function takeLocal(key, max, windowMs = 60_000, now = Date.now()) {
  if (localCount(`local:${key}`, windowMs, now) <= max) return 0;
  return local.get(`local:${key}`).resetAt - now;
}

/**
 * The address Google saw the request come from. The caller can put anything at the START of X-Forwarded-For; Google adds
 * the real address at the end, so only the last entry counts.
 */
function clientIp(rawRequest) {
  const forwarded = String(rawRequest?.headers?.['x-forwarded-for'] || '').split(',').map((v) => v.trim()).filter(Boolean);
  return String(forwarded.at(-1) || rawRequest?.socket?.remoteAddress || 'unknown').slice(0, 64);
}

module.exports = { localSize: () => local.size, take, takeLocal, clientIp, docId, COLLECTION, resetLocal: () => { local.clear(); blocked.clear(); } };
