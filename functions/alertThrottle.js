'use strict';

/**
 * Admin Telegram alerts are triggered by documents any signed-in account can create,
 * so cap them per sender and per alert kind. The documents themselves are still stored
 * and visible in the admin panel.
 */
const WINDOW_MS = 60 * 60 * 1000;
const PER_ACTOR = 3;
const PER_KIND = 20;

async function allowAlert(db, kind, actor, now = Date.now()) {
  const actorKey = String(actor || 'unknown').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 100);
  const refs = [
    db.collection('alert_throttle').doc(`${kind}__${actorKey}`),
    db.collection('alert_throttle').doc(`${kind}__all`),
  ];
  const limits = [PER_ACTOR, PER_KIND];
  return db.runTransaction(async (tx) => {
    const snaps = [await tx.get(refs[0]), await tx.get(refs[1])];
    const states = snaps.map((s) => {
      const d = s.exists ? s.data() : null;
      return d && now - d.windowStart < WINDOW_MS ? d : { windowStart: now, count: 0 };
    });
    // A sender over their own cap must not consume the shared one.
    if (states.some((s, i) => s.count >= limits[i])) return false;
    states.forEach((s, i) => tx.set(refs[i], { windowStart: s.windowStart, count: s.count + 1 }));
    return true;
  });
}

module.exports = { allowAlert, WINDOW_MS, PER_ACTOR, PER_KIND };
