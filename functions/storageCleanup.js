'use strict';
/**
 * Storage cleanup for the platform owner: how much each kind of file takes, and deleting old pictures.
 *
 * Deleted here: receipt pictures of students and WhatsApp files. Study materials, exam files and profile pictures are
 * only counted, because lessons and exams still point at them. A receipt that nobody reviewed yet is never deleted.
 * The records stay: a payment keeps its amount, number and picture hash, a chat keeps its message.
 *
 *   storage_cleanups/{runId}   one per cleanup: who, when, what, how many. Read through storageReport only.
 */
const { FieldValue } = require('firebase-admin/firestore');
const ENR = require('./enrollment');
const { inboxActor } = require('./inbox');

const { fail } = ENR;
const DAY = 86_400_000;
const AGES = [7, 14, 30, 90];
const PAGE = 200;
const LIST_PAGE = 1000;
/** A report reads the file list only (one operation per 1000 files). Past this it says the numbers are partial. */
const MAX_LISTED = 200_000;
const AT_ONCE = 20;

const STUDENT_RECEIPT = /^receipts\/[^/]+\/[^/]+\/([A-Za-z0-9]{16,40})\.webp$/;
const WHATSAPP_FILE = /^whatsapp_media\/([^/]+)\/([^/]+)$/;
const CLEANABLE = { receipts: { prefix: 'receipts/', name: STUDENT_RECEIPT }, whatsapp: { prefix: 'whatsapp_media/', name: WHATSAPP_FILE } };
const COUNTED = { materials: 'materials/', exam_files: 'exam_files/', avatars: 'avatars/', ads: 'ads/' };

function kindOf(path) {
  for (const [kind, k] of Object.entries(CLEANABLE)) if (k.name.test(path)) return kind;
  for (const [kind, prefix] of Object.entries(COUNTED)) if (path.startsWith(prefix)) return kind;
  return 'other';
}
const sizeOf = (f) => Number(f.metadata.size) || 0;
const createdMs = (f) => Date.parse(f.metadata.timeCreated) || Infinity; // no date: treated as new, never deleted

async function onlyOwner(db, uid) {
  if (!uid) throw fail('unauthenticated', 'سجّل الدخول أولاً');
  const actor = await inboxActor(db, uid, []);
  if (!actor) throw fail('permission-denied', 'تنظيف التخزين لمالك المنصة فقط');
  return actor;
}

async function storageReport(db, bucket, uid, nowMs = Date.now()) {
  await onlyOwner(db, uid);
  const [waiting, runs] = await Promise.all([
    db.collection('manual_payments').where('needsReview', '==', true).select('receiptPath').get(),
    db.collection('storage_cleanups').orderBy('startedAt', 'desc').limit(10).get(),
  ]);
  const kept = new Set(waiting.docs.map((d) => d.data().receiptPath).filter(Boolean));
  const kinds = Object.fromEntries([...Object.keys(CLEANABLE), ...Object.keys(COUNTED), 'other'].map((k) => [k, { files: 0, bytes: 0 }]));
  for (const k of Object.keys(CLEANABLE)) kinds[k].older = Object.fromEntries(AGES.map((a) => [a, { files: 0, bytes: 0 }]));
  kinds.receipts.waiting = 0;

  let listed = 0;
  let pageToken;
  do {
    const [files, next] = await bucket.getFiles({ maxResults: LIST_PAGE, autoPaginate: false, ...(pageToken ? { pageToken } : {}) });
    for (const f of files) {
      const kind = kinds[kindOf(f.name)];
      kind.files += 1;
      kind.bytes += sizeOf(f);
      if (kept.has(f.name)) kinds.receipts.waiting += 1;
      else if (kind.older) {
        for (const a of AGES) {
          if (createdMs(f) > nowMs - a * DAY) continue;
          kind.older[a].files += 1;
          kind.older[a].bytes += sizeOf(f);
        }
      }
    }
    listed += files.length;
    pageToken = next?.pageToken;
  } while (pageToken && listed < MAX_LISTED);

  return {
    kinds,
    partial: Boolean(pageToken),
    runs: runs.docs.map((d) => {
      const r = d.data();
      return { id: d.id, kind: r.kind, days: r.days, byName: r.byName, deleted: r.deleted || 0, bytes: r.bytes || 0, at: r.startedAt?.toMillis?.() ?? null };
    }),
  };
}

/** The files of this page that may go, each with the record that points at it (null when there is none). */
async function deletable(db, kind, files) {
  if (!files.length) return [];
  const refs = files.map((f) => {
    const m = CLEANABLE[kind].name.exec(f.name);
    return kind === 'receipts' ? db.collection('manual_payments').doc(m[1]) : db.collection('whatsapp_conversations').doc(m[1]).collection('messages').doc(m[2]);
  });
  const snaps = await db.getAll(...refs);
  return files.map((file, i) => ({ file, record: snaps[i].exists ? snaps[i] : null })).filter(({ record }) => kind !== 'receipts' || record?.data().needsReview !== true);
}

const markDeleted = (kind) =>
  kind === 'receipts' ? { receiptPath: null, imageDeleteAt: null, imageDeletedAt: FieldValue.serverTimestamp() } : { mediaPath: null, mediaStatus: 'deleted' };

/** One page of a cleanup. The page calls again with `cursor` until it comes back null. */
async function cleanStorage(db, bucket, uid, data = {}, nowMs = Date.now()) {
  const actor = await onlyOwner(db, uid);
  const { kind, days, runId, cursor } = data;
  if (!Object.hasOwn(CLEANABLE, String(kind))) throw fail('invalid-argument', 'اختر نوع الملفات');
  if (!AGES.includes(days)) throw fail('invalid-argument', 'اختر عمر الملفات');
  if (!/^[a-f0-9]{32}$/.test(String(runId))) throw fail('invalid-argument', 'معرّف العملية غير صالح');
  if (cursor != null && (typeof cursor !== 'string' || cursor.length > 2000)) throw fail('invalid-argument', 'معرّف العملية غير صالح');

  const run = db.collection('storage_cleanups').doc(runId);
  if (!cursor) {
    // written before the first file goes, so a cleanup that stops half way is still in the log
    await run.create({ kind, days, byUid: uid, byName: actor.name, deleted: 0, bytes: 0, failed: 0, startedAt: FieldValue.serverTimestamp() }).catch((e) => {
      if (e?.code === 6) throw fail('already-exists', 'العملية دي بدأت بالفعل');
      throw e;
    });
  } else {
    const r = (await run.get()).data();
    if (!r || r.byUid !== uid || r.kind !== kind || r.days !== days) throw fail('failed-precondition', 'العملية دي مش موجودة. ابدأ من جديد');
  }

  const { prefix, name } = CLEANABLE[kind];
  const [files, next] = await bucket.getFiles({ prefix, maxResults: PAGE, autoPaginate: false, ...(cursor ? { pageToken: cursor } : {}) });
  const old = files.filter((f) => name.test(f.name) && createdMs(f) <= nowMs - days * DAY);
  const targets = await deletable(db, kind, old);
  const out = { deleted: 0, bytes: 0, failed: 0 };
  for (let i = 0; i < targets.length; i += AT_ONCE) {
    await Promise.all(
      targets.slice(i, i + AT_ONCE).map(async ({ file, record }) => {
        try {
          // the file first: a record that says "deleted" while the file is still there would hide it for good
          await file.delete({ ignoreNotFound: true });
          out.deleted += 1;
          out.bytes += sizeOf(file);
          if (record) await record.ref.update(markDeleted(kind));
        } catch (e) {
          out.failed += 1;
          console.error('stored file not cleaned', kind, e?.code || e?.message);
        }
      })
    );
  }
  await run.update({ deleted: FieldValue.increment(out.deleted), bytes: FieldValue.increment(out.bytes), failed: FieldValue.increment(out.failed) });
  return { ...out, skipped: old.length - targets.length, cursor: next?.pageToken || null };
}

module.exports = { AGES, kindOf, storageReport, cleanStorage };
