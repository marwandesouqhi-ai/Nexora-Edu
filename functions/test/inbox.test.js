'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../inbox');

// ---- a small in-memory Firestore: just what inbox.js uses -------------------------------------------------
const INC = Symbol('inc');
const fb = {
  FieldValue: { serverTimestamp: () => 'SERVER_TS', increment: (n) => ({ [INC]: n }) },
  Timestamp: {
    fromDate: (d) => ({ toMillis: () => d.getTime(), toDate: () => d }),
    now: () => fb.Timestamp.fromDate(new Date()),
  },
};
const millis = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : v);

function makeDb() {
  const store = new Map(); // path -> data
  let autoId = 0;
  const apply = (cur, patch) => {
    const next = { ...cur };
    for (const [k, v] of Object.entries(patch)) next[k] = v && typeof v === 'object' && INC in v ? (next[k] || 0) + v[INC] : v;
    return next;
  };
  const docRef = (path) => ({
    id: path.split('/').pop(),
    path,
    get: async () => ({ exists: store.has(path), id: path.split('/').pop(), data: () => store.get(path) }),
    set: async (d, o) => void store.set(path, o?.merge ? apply(store.get(path) || {}, d) : apply({}, d)),
    update: async (d) => {
      if (!store.has(path)) throw new Error('NOT_FOUND');
      store.set(path, apply(store.get(path), d));
    },
    collection: (n) => colRef(`${path}/${n}`),
  });
  const colRef = (path) => {
    const run = (filters, order, lim) => ({
      where: (f, op, v) => run([...filters, [f, v]], order, lim),
      orderBy: (f, dir = 'asc') => run(filters, [f, dir], lim),
      limit: (n) => run(filters, order, n),
      get: async () => {
        let docs = [...store.entries()]
          .filter(([p]) => p.startsWith(`${path}/`) && !p.slice(path.length + 1).includes('/'))
          .filter(([, d]) => filters.every(([f, v]) => d[f] === v))
          .map(([p, d]) => ({ id: p.split('/').pop(), data: () => d }));
        if (order) {
          const [f, dir] = order;
          docs.sort((a, b) => (millis(a.data()[f]) - millis(b.data()[f])) * (dir === 'desc' ? -1 : 1));
        }
        if (lim) docs = docs.slice(0, lim);
        return { docs };
      },
    });
    return { ...run([], null, null), doc: (id) => docRef(`${path}/${id || `auto${++autoId}`}`) };
  };
  return {
    store,
    collection: colRef,
    runTransaction: async (fn) =>
      fn({
        get: (ref) => ref.get(),
        set: (ref, d) => ref.set(d),
        update: (ref, d) => ref.update(d),
      }),
    batch: () => {
      const ops = [];
      return {
        set: (ref, d) => ops.push(() => ref.set(d)),
        update: (ref, d) => ops.push(() => ref.update(d)),
        commit: async () => {
          for (const op of ops) await op();
        },
      };
    },
  };
}

const parsedMail = (o = {}) => ({
  from: { value: [{ name: 'أحمد', address: 'Ahmed@Example.com' }] },
  to: { value: [{ address: I.SUPPORT_ADDRESS }] },
  subject: 'مشكلة في الدخول',
  messageId: '<m1@example.com>',
  date: new Date('2026-12-18T10:00:00Z'),
  text: 'مش قادر أدخل',
  html: '<p>مش قادر أدخل</p><script>alert(1)</script>',
  attachments: [],
  ...o,
});

// ---- helpers ----------------------------------------------------------------------------------------------
test('subjects are compared without Re:/Fwd: prefixes and case', () => {
  assert.equal(I.normalizeSubject('Re: RE: مشكلة   في الدخول'), 'مشكلة في الدخول');
  assert.equal(I.normalizeSubject('Fwd: Hello'), 'hello');
  assert.equal(I.normalizeSubject(undefined), '');
});

test('message ids ignore brackets and case', () => {
  assert.equal(I.idKey('<ABC@x.com>'), I.idKey('abc@x.com'));
  assert.notEqual(I.idKey('a@x.com'), I.idKey('b@x.com'));
});

test('referenced ids: In-Reply-To first, then References newest to oldest', () => {
  const r = I.referencedIds({ inReplyTo: '<c@x>', references: ['<a@x> <b@x> <c@x>'] });
  assert.deepEqual(r, ['c@x', 'c@x', 'b@x', 'a@x']);
});

test('received HTML loses scripts, handlers, remote images and javascript: links', () => {
  const out = I.cleanHtml(
    '<p onclick="x()">hi</p><script>alert(1)</script><img src="https://t.example/p.gif"><img src="data:image/png;base64,AAAA">' +
      '<a href="javascript:alert(1)">bad</a><a href="https://ok.example">ok</a><iframe src="https://e.example"></iframe>'
  );
  assert.ok(!/script|onclick|iframe|t\.example|javascript:/i.test(out), out);
  assert.ok(out.includes('data:image/png'));
  assert.ok(out.includes('https://ok.example') && out.includes('noopener'));
});

test('a reply is threaded under the message it answers and signed', () => {
  const mail = I.buildReplyMail({
    thread: { subject: 'مشكلة <في> الدخول', contactEmail: 'a@x.com' },
    lastInboundId: 'm1@example.com',
    body: 'أهلاً <b>\nجرّب كذا',
    agentName: 'منى',
    messageId: 'new@nexoraedu.support',
  });
  assert.deepEqual(mail.to, ['a@x.com']);
  assert.equal(mail.headers['In-Reply-To'], '<m1@example.com>');
  assert.equal(mail.headers['Message-ID'], '<new@nexoraedu.support>');
  assert.ok(mail.message.subject.startsWith('Re: '));
  assert.ok(mail.message.text.includes('منى') && mail.message.text.includes(I.SUPPORT_ADDRESS));
  assert.ok(!mail.message.html.includes('<b>'), 'user text must be escaped in the HTML part');
  assert.equal(I.buildReplyMail({ thread: { subject: 'Re: x', contactEmail: 'a@x.com' }, body: 'y', messageId: 'i' }).message.subject, 'Re: x');
});

// ---- storing and threading --------------------------------------------------------------------------------
test('a received message creates a thread once, even if fetched twice', async () => {
  const db = makeDb();
  const a = await I.storeInbound(db, fb, parsedMail(), 'k');
  const b = await I.storeInbound(db, fb, parsedMail(), 'k');
  assert.equal(a.created, true);
  assert.equal(b.created, false);
  const threads = (await db.collection('inbox_threads').get()).docs;
  assert.equal(threads.length, 1);
  const t = threads[0].data();
  assert.equal(t.contactEmail, 'ahmed@example.com');
  assert.equal(t.messageCount, 1);
  assert.equal(t.unread, true);
  const msgs = (await db.collection('inbox_threads').doc(a.threadId).collection('messages').get()).docs;
  assert.equal(msgs.length, 1);
  assert.ok(!msgs[0].data().html.includes('script'));
});

test('a reply by header and a same-subject message from the same sender land in the same thread', async () => {
  const db = makeDb();
  const first = await I.storeInbound(db, fb, parsedMail(), 'k1');
  const byHeader = await I.storeInbound(
    db,
    fb,
    parsedMail({ messageId: '<m2@example.com>', inReplyTo: '<m1@example.com>', subject: 'Re: مشكلة في الدخول' }),
    'k2'
  );
  const bySubject = await I.storeInbound(db, fb, parsedMail({ messageId: '<m3@example.com>', subject: 'RE: مشكلة في الدخول' }), 'k3');
  const other = await I.storeInbound(
    db,
    fb,
    parsedMail({ messageId: '<m4@example.com>', subject: 'سؤال عن الباقات', from: { value: [{ address: 'sara@example.com' }] } }),
    'k4'
  );
  assert.equal(byHeader.threadId, first.threadId);
  assert.equal(bySubject.threadId, first.threadId);
  assert.notEqual(other.threadId, first.threadId);
  assert.equal((await db.collection('inbox_threads').doc(first.threadId).get()).data().messageCount, 3);
});

test('a new message reopens a closed thread; our own mail is ignored', async () => {
  const db = makeDb();
  const first = await I.storeInbound(db, fb, parsedMail(), 'k1');
  await db.collection('inbox_threads').doc(first.threadId).update({ status: 'closed', unread: false });
  await I.storeInbound(db, fb, parsedMail({ messageId: '<m2@example.com>', inReplyTo: '<m1@example.com>' }), 'k2');
  const t = (await db.collection('inbox_threads').doc(first.threadId).get()).data();
  assert.equal(t.status, 'open');
  assert.equal(t.unread, true);
  const own = await I.storeInbound(db, fb, parsedMail({ from: { value: [{ address: I.SUPPORT_ADDRESS }] } }), 'k3');
  assert.equal(own.skipped, 'own-mail');
});

// ---- replying ---------------------------------------------------------------------------------------------
test('a reply is queued on the mail collection and recorded on the thread', async () => {
  const db = makeDb();
  const first = await I.storeInbound(db, fb, parsedMail(), 'k1');
  const r = await I.sendReply(db, fb, { threadId: first.threadId, body: 'جرّب إعادة التعيين', agent: { uid: 'U1', name: 'منى' }, closeAfter: true });
  const mail = (await db.collection('mail').doc(r.mailDocId).get()).data();
  assert.deepEqual(mail.to, ['ahmed@example.com']);
  assert.equal(mail.headers['In-Reply-To'], '<m1@example.com>');
  assert.equal(mail.inbox.threadId, first.threadId);
  const t = (await db.collection('inbox_threads').doc(first.threadId).get()).data();
  assert.equal(t.status, 'closed');
  assert.equal(t.lastDirection, 'out');
  assert.equal(t.unread, false);
  assert.equal(t.messageCount, 2);
  const out = (await db.collection('inbox_threads').doc(first.threadId).collection('messages').get()).docs.map((d) => d.data()).find((m) => m.direction === 'out');
  assert.equal(out.sentBy.uid, 'U1');
  assert.equal(out.deliveryState, 'QUEUED');
});

test('replies reject empty or oversized bodies and unknown threads', async () => {
  const db = makeDb();
  const first = await I.storeInbound(db, fb, parsedMail(), 'k1');
  const agent = { uid: 'U1', name: 'م' };
  await assert.rejects(I.sendReply(db, fb, { threadId: first.threadId, body: '   ', agent }), { code: 'invalid-argument' });
  await assert.rejects(I.sendReply(db, fb, { threadId: first.threadId, body: 'x'.repeat(10_001), agent }), { code: 'invalid-argument' });
  await assert.rejects(I.sendReply(db, fb, { threadId: 'nope', body: 'hi', agent }), { code: 'not-found' });
});

// ---- permissions ------------------------------------------------------------------------------------------
test('only the owner or an active member with the permission may act', async () => {
  const db = makeDb();
  await db.collection('platform_owners').doc('OWN').set({ ok: true });
  await db.collection('admin_team').doc('REP').set({ active: true, displayName: 'منى', permissions: { canReplyInbox: true } });
  await db.collection('admin_team').doc('VIEW').set({ active: true, permissions: { canViewInbox: true } });
  await db.collection('admin_team').doc('OFF').set({ active: false, permissions: { canReplyInbox: true } });
  assert.ok(await I.inboxActor(db, 'OWN', ['canReplyInbox']));
  assert.equal((await I.inboxActor(db, 'REP', ['canReplyInbox'])).name, 'منى');
  assert.equal(await I.inboxActor(db, 'VIEW', ['canReplyInbox']), null, 'view-only cannot reply');
  assert.equal(await I.inboxActor(db, 'OFF', ['canReplyInbox']), null, 'suspended member cannot reply');
  assert.equal(await I.inboxActor(db, 'NOBODY', ['canReplyInbox']), null);
  assert.equal(await I.inboxActor(db, '', ['canReplyInbox']), null);
});

// ---- mailbox sync -----------------------------------------------------------------------------------------
function fakeImap(messages, { uidValidity = 7, failOn = [], envelope } = {}) {
  const client = {
    mailbox: { uidValidity },
    connect: async () => {},
    logout: async () => {},
    getMailboxLock: async () => ({ release() {} }),
    search: async (q) => {
      if (q.uid) {
        const from = Number(String(q.uid).split(':')[0]);
        const all = messages.map((m) => m.uid);
        const hit = all.filter((u) => u >= from);
        return hit.length ? hit : [Math.max(...all)]; // IMAP "N:*" always returns the last message
      }
      return messages.map((m) => m.uid);
    },
    fetchOne: async (uid) => {
      if (failOn.includes(Number(uid))) throw new Error('boom');
      const m = messages.find((x) => x.uid === Number(uid));
      return m && { source: m.raw, envelope };
    },
  };
  return () => client;
}
const parseFake = async (raw) => JSON.parse(raw);
const raw = (id, o = {}) => JSON.stringify({ ...parsedMail({ messageId: `<${id}@example.com>`, subject: `s${id}` }), date: undefined, ...o });

test('sync stores only new mail and remembers where it stopped', async () => {
  const db = makeDb();
  const msgs = [{ uid: 1, raw: raw('a') }, { uid: 2, raw: raw('b') }];
  const r1 = await I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake });
  assert.equal(r1.stored, 2);
  assert.equal((await db.collection('inbox_state').doc('imap').get()).data().lastUid, 2);
  const r2 = await I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake });
  assert.equal(r2.stored, 0, 'nothing new');
  msgs.push({ uid: 3, raw: raw('c') });
  const r3 = await I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake });
  assert.equal(r3.stored, 1);
  assert.equal((await db.collection('inbox_threads').get()).docs.length, 3);
});

test('a run that finds nothing new writes nothing, except once an hour and after an error', async () => {
  const db = makeDb();
  const msgs = [{ uid: 1, raw: raw('a') }];
  const ref = db.collection('inbox_state').doc('imap');
  const sync = () => I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake });
  const seen = async (minutesAgo, more = {}) => ref.set({ lastSyncAt: fb.Timestamp.fromDate(new Date(Date.now() - minutesAgo * 60_000)), ...more }, { merge: true });
  const wrote = async () => (await ref.get()).data().lastSyncAt === 'SERVER_TS';
  await sync();
  assert.equal(await wrote(), true, 'new mail');
  await seen(10);
  await sync();
  assert.equal(await wrote(), false, 'nothing new');
  await seen(56);
  await sync();
  assert.equal(await wrote(), true, 'once an hour');
  await seen(10, { lastError: 'Invalid credentials' });
  await sync();
  assert.equal((await ref.get()).data().lastError, null, 'the error goes away with the first good run');
  await seen(10);
  msgs.push({ uid: 2, raw: raw('b') });
  assert.equal((await sync()).stored, 1);
  assert.deepEqual([await wrote(), (await ref.get()).data().lastUid], [true, 2]);
});

test('a message that fails does not block the ones after it', async () => {
  const db = makeDb();
  const msgs = [{ uid: 1, raw: raw('a') }, { uid: 2, raw: raw('b') }, { uid: 3, raw: raw('c') }];
  const r = await I.syncMailbox({ db, fb, createClient: fakeImap(msgs, { failOn: [2] }), parse: parseFake });
  assert.deepEqual([r.stored, r.failed], [2, 1]);
  const state = async () => (await db.collection('inbox_state').doc('imap').get()).data();
  assert.equal((await state()).lastUid, 3);
  assert.deepEqual((await state()).retry, [{ uid: 2, tries: 1 }]);
  await I.syncMailbox({ db, fb, createClient: fakeImap(msgs, { failOn: [2] }), parse: parseFake });
  assert.deepEqual((await state()).retry, [{ uid: 2, tries: 2 }]);
  const later = await I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake });
  assert.equal(later.stored, 1, 'the message that failed is stored once it can be');
  assert.deepEqual((await state()).retry, []);
});

test('a message is kept when the database refuses it for a while', async () => {
  const db = makeDb();
  const msgs = [{ uid: 1, raw: raw('a') }];
  const run = db.runTransaction;
  db.runTransaction = async () => { throw new Error('UNAVAILABLE'); };
  await I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake });
  db.runTransaction = run;
  assert.equal((await I.syncMailbox({ db, fb, createClient: fakeImap(msgs), parse: parseFake })).stored, 1);
});

test('a message that cannot be read or is too big leaves a notice', async () => {
  const db = makeDb();
  const envelope = { from: [{ name: 'سارة', address: 'sara@example.com' }], subject: 'ملف', messageId: '<big@example.com>', date: new Date() };
  const r = await I.syncMailbox({ db, fb, createClient: fakeImap([{ uid: 1, raw: Buffer.alloc(8 * 1024 * 1024 + 1) }], { envelope }), parse: parseFake });
  assert.equal(r.stored, 1);
  const bad = await I.syncMailbox({
    db, fb, createClient: fakeImap([{ uid: 2, raw: 'x' }], { envelope: { ...envelope, subject: 'تالف', messageId: '<bad@example.com>' } }), parse: async () => { throw new Error('bad mail'); },
  });
  assert.deepEqual([bad.stored, bad.failed], [1, 0]);
  const threads = (await db.collection('inbox_threads').get()).docs.map((d) => d.data());
  assert.deepEqual(threads.map((t) => [t.contactEmail, t.subject]), [['sara@example.com', 'ملف'], ['sara@example.com', 'تالف']]);
  assert.match(threads[0].lastMessagePreview, /Gmail/);
});

test('a changed UIDVALIDITY starts over instead of skipping mail', async () => {
  const db = makeDb();
  const msgs = [{ uid: 1, raw: raw('a') }];
  await I.syncMailbox({ db, fb, createClient: fakeImap(msgs, { uidValidity: 7 }), parse: parseFake });
  const r = await I.syncMailbox({ db, fb, createClient: fakeImap([{ uid: 1, raw: raw('z') }], { uidValidity: 8 }), parse: parseFake });
  assert.equal(r.stored, 1);
});

test('a connection failure is recorded for the admin page and rethrown', async () => {
  const db = makeDb();
  const createClient = () => ({ connect: async () => { throw new Error('Invalid credentials'); }, logout: async () => {} });
  await assert.rejects(I.syncMailbox({ db, fb, createClient, parse: parseFake }), /Invalid credentials/);
  assert.match((await db.collection('inbox_state').doc('imap').get()).data().lastError, /Invalid credentials/);
});
