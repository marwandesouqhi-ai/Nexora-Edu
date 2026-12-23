'use strict';
/**
 * The student's permanent attendance card.
 *
 * `cardId` (NX-XXXXX-XXXXX) is the public number printed on the card and the whole content of its QR. A record gets its
 * own number the first time it is enrolled with a teacher: it is derived from the record id, so it never depends on a
 * group, a teacher's data, a name or an account, and it is the same however often it is computed.
 *
 * `cardIds` holds every number that opens the record. Two records of one person start with two numbers; when they are
 * linked, both keep working everywhere and both show the number the person already had. A printed card is never
 * invalidated by linking.
 *
 * Records are the same person only through an approved link: the same student account, or a parent who confirmed that
 * two records are one child. Names and phones are never compared.
 */
const nodeCrypto = require('node:crypto');

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O, U: easy to read aloud and to type
const CARD_ID = /^NX-[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/;

/** MUST match cardIdFor() in web-teacher/src/lib/studentCard.ts. */
function cardIdFor(studentId) {
  const hash = nodeCrypto.createHash('sha256').update(`nexora-card:${studentId}`).digest();
  const s = Array.from(hash.subarray(0, 10), (b) => ALPHABET[b & 31]).join('');
  return `NX-${s.slice(0, 5)}-${s.slice(5)}`;
}

const idsOf = (s) => (Array.isArray(s?.cardIds) ? s.cardIds : []);
const ownCard = (studentId) => ({ cardId: cardIdFor(studentId), cardIds: [cardIdFor(studentId)] });
const guardiansOf = (s) => Array.from(new Set([...(Array.isArray(s?.guardianUids) ? s.guardianUids : []), s?.guardianUid].filter(Boolean)));
const isLinked = (s) => Boolean(s?.studentUid || guardiansOf(s).length);
const isLive = (s) => s?.isDeleted !== true;
const millis = (s) => s.createdAt?.toMillis?.() ?? 0;

/** Two live records with one teacher, or two student accounts, cannot be one person. */
function clash(records) {
  const teachers = new Set();
  const accounts = new Set();
  for (const { data } of records.values()) {
    if (data.studentUid) accounts.add(data.studentUid);
    if (!isLive(data)) continue;
    if (teachers.has(data.teacherId)) return true;
    teachers.add(data.teacherId);
  }
  return accounts.size > 1;
}

/** Every record of the same person, found through approved links only. Records with a stopped teacher count too. */
async function personRecords(tx, db, studentId, student, { parents = true } = {}) {
  const found = new Map([[studentId, { ref: db.collection('students').doc(studentId), data: student }]]);
  const queue = [studentId];
  const seen = new Set();
  const add = (snap) => {
    if (!snap.exists || found.has(snap.id)) return;
    found.set(snap.id, { ref: snap.ref, data: snap.data() });
    queue.push(snap.id);
  };
  while (queue.length) {
    const id = queue.shift();
    const { data } = found.get(id);
    if (data.studentUid && !seen.has(data.studentUid)) {
      seen.add(data.studentUid);
      (await tx.get(db.collection('students').where('studentUid', '==', data.studentUid))).forEach(add);
    }
    if (!parents) continue;
    for (const uid of guardiansOf(data)) {
      const links = (await tx.get(db.collection('guardian_students').where('guardianUid', '==', uid))).docs.map((d) => d.data()).filter((l) => l.status === 'ACTIVE');
      const childId = links.find((l) => l.studentId === id)?.childId;
      if (!childId || seen.has(`${uid}/${childId}`)) continue;
      seen.add(`${uid}/${childId}`);
      const others = links.filter((l) => l.childId === childId && !found.has(l.studentId));
      (await Promise.all(others.map((l) => tx.get(db.collection('students').doc(l.studentId))))).forEach(add);
    }
  }
  return found;
}

/** Gives a record its number, or the number its person already has. Safe to run again: a finished record is not written. */
async function syncCard(db, studentId) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(db.collection('students').doc(studentId));
    if (!snap.exists || !isLive(snap.data())) return { skipped: true };
    const student = snap.data();
    let records = await personRecords(tx, db, studentId, student);
    let review = false;
    if (clash(records)) {
      // a parent put two different students under one child: keep the cards apart and leave it to a person
      review = true;
      records = await personRecords(tx, db, studentId, student, { parents: false });
      if (clash(records)) records = new Map([[studentId, records.get(studentId)]]);
    }
    const list = Array.from(records, ([id, r]) => ({ id, ...r })).sort((a, b) => millis(a.data) - millis(b.data) || (a.id < b.id ? -1 : 1));
    const known = list.find((r) => r.id !== studentId && r.data.cardId)?.data.cardId;
    const cardId = known || student.cardId || cardIdFor(list[0].id);
    const cardIds = Array.from(new Set([cardId, ...list.flatMap((r) => [cardIdFor(r.id), ...idsOf(r.data)])])).sort();
    let written = 0;
    for (const r of list) {
      if (r.data.cardId === cardId && JSON.stringify([...idsOf(r.data)].sort()) === JSON.stringify(cardIds)) continue;
      tx.update(r.ref, { cardId, cardIds });
      written++;
    }
    return { cardId, cardIds, written, review };
  });
}

/**
 * A teacher detached a wrong account: the record goes back to its own number. When nobody else holds the shared number
 * the record keeps it, so the printed card of a student who only changes accounts goes on working.
 */
async function releaseCard(db, studentId, oldUid) {
  return db.runTransaction(async (tx) => {
    const ref = db.collection('students').doc(studentId);
    const snap = await tx.get(ref);
    if (!snap.exists || !isLive(snap.data()) || snap.data().studentUid) return { skipped: true };
    const rest = (await tx.get(db.collection('students').where('studentUid', '==', oldUid))).docs.filter((d) => d.id !== studentId);
    if (!rest.length) return { kept: true };
    const own = ownCard(studentId);
    tx.update(ref, own);
    for (const d of rest) {
      const ids = idsOf(d.data());
      if (d.data().cardId !== own.cardId && ids.includes(own.cardId)) tx.update(d.ref, { cardIds: ids.filter((c) => c !== own.cardId) });
    }
    return { cardId: own.cardId };
  });
}

/** Called for every write of a student record; reads nothing unless the card is missing or a link changed. */
async function followCard(db, studentId, before, after) {
  if (!after || !isLive(after)) return;
  const oldUid = before?.studentUid || null;
  const newUid = after.studentUid || null;
  if (oldUid && !newUid) return releaseCard(db, studentId, oldUid);
  const had = guardiansOf(before);
  const linkAdded = (newUid && newUid !== oldUid) || guardiansOf(after).some((g) => !had.includes(g));
  if (!after.cardId || (linkAdded && isLinked(after))) return syncCard(db, studentId);
}

module.exports = { CARD_ID, cardIdFor, ownCard, isLinked, syncCard, releaseCard, followCard };
