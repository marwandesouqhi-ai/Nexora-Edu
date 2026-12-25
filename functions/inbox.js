'use strict';
/**
 * Support inbox: mail that arrives at the support address is pulled over IMAP into Firestore
 * (inbox_threads/{id}/messages/{id}), and replies are sent back through the Trigger Email extension
 * (the `mail` collection), so they leave from the same address and keep the conversation threaded.
 *
 * The IMAP client and parser are passed in, so the logic runs against fakes in tests.
 */
const crypto = require('crypto');
const sanitizeHtml = require('sanitize-html');

const SUPPORT_ADDRESS = 'nexoraedu.support@gmail.com';
const MAX_TEXT = 100_000;
const MAX_HTML = 200_000;
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;
const THREAD_MATCH_DAYS = 30;
const RUN_BUDGET_MS = 80_000; // the function stops at 120 s; the rest waits for the next run
const FULL_TRIES = 6; // about an hour, at one run every ten minutes
const HEARTBEAT_MS = 55 * 60_000; // a run that changes nothing is recorded about once an hour, for the admin page
const MAX_WAITING = 100;
const NOTE_TOO_BIG = '⚠️ الرسالة دي حجمها كبير ومينفعش تتعرض هنا. افتحها من صندوق بريد الدعم على Gmail.';
const NOTE_UNREADABLE = '⚠️ تعذرت قراءة محتوى الرسالة دي هنا. افتحها من صندوق بريد الدعم على Gmail.';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Message-ID without angle brackets, lower-cased. */
const cleanMessageId = (id) => String(id || '').trim().replace(/^<|>$/g, '').toLowerCase();

/** Stable Firestore doc id for a Message-ID. */
const idKey = (messageId) => sha(cleanMessageId(messageId));

const normalizeSubject = (s) =>
  String(s || '')
    .replace(/^(\s*(re|fw|fwd|رد)\s*:\s*)+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, 200);

const toArray = (v) => (Array.isArray(v) ? v : v ? [v] : []);

/** Message-IDs a message answers, nearest first (In-Reply-To, then References from newest to oldest). */
function referencedIds(parsed) {
  const refs = toArray(parsed.references).flatMap((r) => String(r).split(/\s+/));
  return [parsed.inReplyTo, ...refs.reverse()].map(cleanMessageId).filter(Boolean);
}

/** Mail HTML is untrusted: keep formatting and links, drop scripts, forms, event handlers and remote images (trackers). */
function cleanHtml(html) {
  if (!html || typeof html !== 'string') return '';
  const out = sanitizeHtml(html, {
    allowedTags: [
      'p', 'br', 'div', 'span', 'b', 'strong', 'i', 'em', 'u', 's', 'blockquote', 'pre', 'code', 'hr',
      'ul', 'ol', 'li', 'a', 'h1', 'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'img',
    ],
    allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt'], td: ['colspan', 'rowspan'], th: ['colspan', 'rowspan'], '*': ['dir'] },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['data'] },
    transformTags: { a: sanitizeHtml.simpleTransform('a', { target: '_blank', rel: 'noopener noreferrer nofollow' }) },
  });
  return out.slice(0, MAX_HTML);
}

const snippetOf = (text) => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 160);

const escapeHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * Store one received message. Idempotent: the message doc id is derived from its Message-ID, so a message
 * that is fetched twice is stored once. Returns { threadId, created }.
 */
async function storeInbound(db, { FieldValue, Timestamp }, parsed, fallbackKey) {
  const from = parsed.from?.value?.[0] || {};
  const fromEmail = String(from.address || '').toLowerCase();
  if (!fromEmail) return { skipped: 'no-sender' };
  if (fromEmail === SUPPORT_ADDRESS) return { skipped: 'own-mail' };

  const messageId = cleanMessageId(parsed.messageId) || `${fallbackKey}`;
  const key = idKey(messageId);
  const subject = String(parsed.subject || '(بدون عنوان)').slice(0, 300);
  const text = String(parsed.text || '').slice(0, MAX_TEXT);
  const html = cleanHtml(parsed.html);
  const date = parsed.date instanceof Date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : new Date();

  // Which conversation does this belong to? First by headers, then by same sender + same subject.
  let threadId = null;
  for (const ref of referencedIds(parsed)) {
    const hit = await db.collection('inbox_message_ids').doc(idKey(ref)).get();
    if (hit.exists) {
      threadId = hit.data().threadId;
      break;
    }
  }
  if (!threadId) {
    const norm = normalizeSubject(subject);
    const since = Date.now() - THREAD_MATCH_DAYS * 86_400_000;
    const cands = await db.collection('inbox_threads').where('contactEmail', '==', fromEmail).limit(20).get();
    const match = cands.docs
      .filter((d) => d.data().normalizedSubject === norm && (d.data().lastMessageAt?.toMillis?.() ?? 0) >= since)
      .sort((a, b) => (b.data().lastMessageAt?.toMillis?.() ?? 0) - (a.data().lastMessageAt?.toMillis?.() ?? 0))[0];
    threadId = match ? match.id : db.collection('inbox_threads').doc().id;
  }

  const threadRef = db.collection('inbox_threads').doc(threadId);
  const msgRef = threadRef.collection('messages').doc(key);
  const idRef = db.collection('inbox_message_ids').doc(key);
  const ts = Timestamp.fromDate(date);

  const created = await db.runTransaction(async (tx) => {
    const [msgSnap, threadSnap] = await Promise.all([tx.get(msgRef), tx.get(threadRef)]);
    if (msgSnap.exists) return false;
    tx.set(msgRef, {
      direction: 'in',
      fromEmail,
      fromName: String(from.name || '').slice(0, 120),
      to: toArray(parsed.to?.value).map((a) => String(a.address || '').toLowerCase()).filter(Boolean).slice(0, 10),
      subject,
      text,
      html,
      attachments: toArray(parsed.attachments)
        .slice(0, 20)
        .map((a) => ({ name: String(a.filename || 'attachment').slice(0, 120), type: String(a.contentType || ''), size: Number(a.size) || 0 })),
      messageId,
      date: ts,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(idRef, { threadId });
    const base = {
      lastMessageAt: ts,
      lastMessagePreview: snippetOf(text),
      lastDirection: 'in',
      messageCount: FieldValue.increment(1),
      unread: true,
      status: 'open', // a new message reopens a closed conversation
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (threadSnap.exists) {
      tx.update(threadRef, base);
    } else {
      tx.set(threadRef, {
        ...base,
        subject,
        normalizedSubject: normalizeSubject(subject),
        contactEmail: fromEmail,
        contactName: String(from.name || '').slice(0, 120),
        createdAt: FieldValue.serverTimestamp(),
      });
    }
    return true;
  });
  return { threadId, created };
}

/** Stands in the inbox for a message that cannot be shown; the original stays in the mailbox. */
const placeholder = (envelope, note) => ({
  from: { value: toArray(envelope?.from) },
  to: { value: toArray(envelope?.to) },
  subject: envelope?.subject,
  messageId: envelope?.messageId,
  inReplyTo: envelope?.inReplyTo,
  date: envelope?.date ? new Date(envelope.date) : undefined,
  text: note,
});

/**
 * Pull new mail from the INBOX. `lastUid` (per UIDVALIDITY) is kept in inbox_state/imap so each run only
 * fetches what is new; the first run looks back 7 days. A message that could not be fetched or saved goes on the
 * `retry` list and is tried again in every run until it is stored, so nothing is lost and the ones behind it do not
 * wait. One that cannot be read at all is stored as a notice that points to the mailbox.
 */
async function syncMailbox({ db, fb, createClient, parse, maxPerRun = 40 }) {
  const stateRef = db.collection('inbox_state').doc('imap');
  const state = (await stateRef.get()).data() || {};
  const client = createClient();
  const result = { stored: 0, skipped: 0, failed: 0 };
  const started = Date.now();
  const late = () => Date.now() - started > RUN_BUDGET_MS;
  let lastUid = 0;
  let uidValidity = null;
  let retry = [];

  /** True once the message is stored, or has nothing to store. */
  const take = async (uid, tries) => {
    try {
      const msg = await client.fetchOne(String(uid), { envelope: true, source: { maxLength: MAX_SOURCE_BYTES + 1 } }, { uid: true });
      if (!msg) {
        result.skipped++; // no longer in the mailbox
        return true;
      }
      let parsed;
      if (!msg.source || msg.source.length > MAX_SOURCE_BYTES) parsed = placeholder(msg.envelope, NOTE_TOO_BIG);
      else if (tries >= FULL_TRIES) parsed = placeholder(msg.envelope, NOTE_UNREADABLE);
      else {
        parsed = await parse(msg.source).catch((e) => {
          console.error('inbox: message', uid, 'cannot be read:', e?.message || e);
          return placeholder(msg.envelope, NOTE_UNREADABLE);
        });
      }
      const r = await storeInbound(db, fb, parsed, `uid-${uidValidity}-${uid}`);
      if (r.skipped) result.skipped++;
      else if (r.created) result.stored++;
      return true;
    } catch (e) {
      result.failed++;
      console.error('inbox: message', uid, 'failed, will be tried again:', e?.message || e);
      return false;
    }
  };

  try {
    await client.connect();
    const lock = await client.getMailboxLock('INBOX');
    try {
      uidValidity = Number(client.mailbox.uidValidity);
      const sameBox = state.uidValidity === uidValidity;
      lastUid = sameBox ? Number(state.lastUid) || 0 : 0;
      const waiting = sameBox ? toArray(state.retry) : [];
      retry = waiting;
      const found = lastUid
        ? await client.search({ uid: `${lastUid + 1}:*` }, { uid: true })
        : await client.search({ since: new Date(Date.now() - 7 * 86_400_000) }, { uid: true });
      const uids = (found || []).filter((u) => u > lastUid).sort((a, b) => a - b).slice(0, maxPerRun);
      retry = [];
      for (const { uid, tries } of waiting) {
        if (late()) retry.push({ uid, tries });
        else if (!(await take(uid, tries))) retry.push({ uid, tries: tries + 1 });
      }
      for (const uid of uids) {
        if (late() || retry.length >= MAX_WAITING) break;
        if (!(await take(uid, 0))) retry.push({ uid, tries: 1 });
        lastUid = uid;
      }
    } finally {
      lock.release();
    }
    const seenAt = state.lastSyncAt?.toMillis?.() ?? 0;
    const unchanged =
      !result.stored && !result.failed && !state.lastError &&
      state.uidValidity === uidValidity && state.lastUid === lastUid &&
      !retry.length && !toArray(state.retry).length;
    if (unchanged && started - seenAt < HEARTBEAT_MS) return result;
    await stateRef.set(
      { uidValidity, lastUid, retry, lastSyncAt: fb.FieldValue.serverTimestamp(), lastError: null, lastResult: result },
      { merge: true }
    );
  } catch (e) {
    // keep progress made before the failure; surface the error so the page can show it
    await stateRef
      .set(
        {
          ...(uidValidity !== null ? { uidValidity, lastUid, retry } : {}),
          lastErrorAt: fb.FieldValue.serverTimestamp(),
          lastError: String(e?.message || e).slice(0, 300),
        },
        { merge: true }
      )
      .catch(() => {});
    throw e;
  } finally {
    await client.logout().catch(() => {});
  }
  return result;
}

/** Build the outgoing `mail` doc for a reply, threaded under the message it answers. */
function buildReplyMail({ thread, lastInboundId, body, agentName, messageId, supportAddress = SUPPORT_ADDRESS }) {
  const clean = String(body || '').trim();
  const subject = /^\s*(re|رد)\s*:/i.test(thread.subject || '') ? thread.subject : `Re: ${thread.subject || ''}`.trim();
  const signature = `\n\n—\n${agentName ? `${agentName} — ` : ''}فريق دعم Nexora EDU\n${supportAddress}`;
  const text = clean + signature;
  const html =
    `<div dir="auto" style="font-family:Cairo,'Segoe UI',Tahoma,Arial,sans-serif;font-size:15px;line-height:1.8;color:#0F172A">` +
    escapeHtml(clean).replace(/\n/g, '<br>') +
    `<br><br><span style="color:#64748B">—<br>${escapeHtml(agentName ? `${agentName} — ` : '')}فريق دعم Nexora EDU<br>${escapeHtml(supportAddress)}</span></div>`;
  const headers = { 'Message-ID': `<${messageId}>` };
  if (lastInboundId) {
    headers['In-Reply-To'] = `<${lastInboundId}>`;
    headers.References = `<${lastInboundId}>`;
  }
  return { to: [thread.contactEmail], headers, message: { subject: subject.slice(0, 300), text, html } };
}

/**
 * Send a reply on a thread. The caller has already been authorised. The mail goes through the
 * Trigger Email extension; the stored message carries the `mail` doc id so its delivery state can follow.
 */
async function sendReply(db, { FieldValue, Timestamp }, { threadId, body, agent, closeAfter }) {
  const clean = String(body || '').trim();
  if (clean.length < 1 || clean.length > 10_000) {
    const e = new Error('invalid-body');
    e.code = 'invalid-argument';
    throw e;
  }
  const threadRef = db.collection('inbox_threads').doc(threadId);
  const threadSnap = await threadRef.get();
  if (!threadSnap.exists) {
    const e = new Error('thread-not-found');
    e.code = 'not-found';
    throw e;
  }
  const thread = threadSnap.data();
  // newest received message, found without a composite index
  const recent = await threadRef.collection('messages').orderBy('date', 'desc').limit(10).get();
  const lastInboundId = recent.docs.find((d) => d.data().direction === 'in')?.data().messageId || null;

  const messageId = `${crypto.randomUUID()}@nexoraedu.support`;
  const mail = buildReplyMail({ thread, lastInboundId, body: clean, agentName: agent.name, messageId });
  const mailRef = db.collection('mail').doc();
  const key = idKey(messageId);
  const now = Timestamp.now();
  const batch = db.batch();
  batch.set(mailRef, { ...mail, inbox: { threadId, messageKey: key } });
  batch.set(threadRef.collection('messages').doc(key), {
    direction: 'out',
    fromEmail: SUPPORT_ADDRESS,
    fromName: agent.name || 'فريق الدعم',
    to: [thread.contactEmail],
    subject: mail.message.subject,
    text: clean,
    html: '',
    attachments: [],
    messageId,
    date: now,
    sentBy: { uid: agent.uid, name: agent.name || '' },
    mailDocId: mailRef.id,
    deliveryState: 'QUEUED',
    createdAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.collection('inbox_message_ids').doc(key), { threadId });
  batch.update(threadRef, {
    lastMessageAt: now,
    lastMessagePreview: snippetOf(clean),
    lastDirection: 'out',
    messageCount: FieldValue.increment(1),
    unread: false,
    status: closeAfter ? 'closed' : 'open',
    updatedAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  return { mailDocId: mailRef.id };
}

/** Owner, or an active team member holding one of the given permissions. */
async function inboxActor(db, uid, perms) {
  if (!uid) return null;
  const [ownerSnap, userSnap, teamSnap] = await Promise.all([
    db.collection('platform_owners').doc(uid).get(),
    db.collection('users').doc(uid).get(),
    db.collection('admin_team').doc(uid).get(),
  ]);
  const user = userSnap.data() || {};
  const team = teamSnap.data() || {};
  const isOwner = ownerSnap.exists || user.accountMode === 'PLATFORM_OWNER';
  const hasPerm = teamSnap.exists && team.active === true && perms.some((p) => team.permissions?.[p] === true);
  if (!isOwner && !hasPerm) return null;
  return { uid, name: String(team.displayName || user.displayName || '').slice(0, 80) };
}

module.exports = {
  SUPPORT_ADDRESS,
  cleanMessageId,
  idKey,
  normalizeSubject,
  referencedIds,
  cleanHtml,
  snippetOf,
  storeInbound,
  syncMailbox,
  buildReplyMail,
  sendReply,
  inboxActor,
};
