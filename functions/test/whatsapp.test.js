'use strict';
/** WhatsApp inbox: webhook security, storing, sending rules and templates. Firestore emulator on 127.0.0.1:8086; no network. */
process.env.FIRESTORE_EMULATOR_HOST ||= '127.0.0.1:8086';
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp, getApps } = require('firebase-admin/app');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const W = require('../whatsapp');

const fb = { FieldValue, Timestamp };
let db;
before(() => {
  db = getFirestore(getApps()[0] || initializeApp({ projectId: 'demo-nexora' }), 'whatsapp-unit');
});
let n = 0;
const PHONE_ID = '1561549483704432';
const newPhone = () => `2010${String(process.pid % 1000).padStart(3, '0')}${String(Date.now() % 1000).padStart(3, '0')}${String(++n).padStart(2, '0')}`;
const wamid = () => `wamid.T${process.pid}/${Date.now()}${++n}==`;
const seconds = (msAgo = 0) => String(Math.floor((Date.now() - msAgo) / 1000));
const event = (value, id = PHONE_ID) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: id }, ...value } }] }] });
const incoming = (from, extra = {}) => ({ from, id: wamid(), timestamp: seconds(), type: 'text', text: { body: 'مرحبا' }, ...extra });
const receive = (m, name = 'سامي') => W.handleWebhook(db, fb, event({ contacts: [{ wa_id: m.from, profile: { name } }], messages: [m] }), PHONE_ID);
const conv = async (p) => (await db.doc(`whatsapp_conversations/${p}`).get()).data();
const messages = async (p) => (await db.collection(`whatsapp_conversations/${p}/messages`).get()).docs.map((d) => ({ id: d.id, ...d.data() }));

const TEMPLATES = [
  { name: 'hello', language: 'ar', status: 'APPROVED', components: [{ type: 'BODY', text: 'أهلًا {{1}}، موعدك {{2}}' }] },
  { name: 'named', language: 'ar', status: 'APPROVED', components: [{ type: 'BODY', text: 'أهلًا {{first_name}}' }] },
  { name: 'picture', language: 'ar', status: 'APPROVED', components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'صورة' }] },
];
/** Stands in for Meta and records what would have been sent. */
function meta({ error, before } = {}) {
  const sent = [];
  const fetchImpl = async (url, o = {}) => {
    if (url.includes('/message_templates')) return Response.json({ data: TEMPLATES });
    const body = JSON.parse(o.body);
    sent.push({ url, body });
    const id = wamid();
    await before?.(id);
    return error ? Response.json({ error: { code: error, message: 'x' } }, { status: 400 }) : Response.json({ messages: [{ id }] });
  };
  return { sent, fetchImpl };
}
const send = (data, m) => W.sendMessage(db, fb, { data, uid: 'admin1', token: 't', phoneNumberId: PHONE_ID, fetchImpl: m.fetchImpl });

test('phones become E.164 without +', () => {
  for (const raw of ['01006836041', '+20 100 683 6041', '00201006836041', '201006836041', '1006836041', '٠١٠٠٦٨٣٦٠٤١', '+2001006836041']) assert.equal(W.normalizePhone(raw), '201006836041', raw);
  assert.equal(W.normalizePhone('+966501234567'), '966501234567');
  for (const raw of ['', null, '12', '0100683', 'abc']) assert.equal(W.normalizePhone(raw), null);
  assert.equal(W.conversationKey('EG.12345'), 'EG.12345');
});

test('GET handshake and body signature', () => {
  const q = { 'hub.mode': 'subscribe', 'hub.verify_token': 'v', 'hub.challenge': '42' };
  assert.equal(W.verifyChallenge(q, 'v'), '42');
  assert.equal(W.verifyChallenge(q, 'other'), null);
  assert.equal(W.verifyChallenge({ ...q, 'hub.verify_token': '' }, ''), null);
  assert.equal(W.verifyChallenge({ ...q, 'hub.mode': 'x' }, 'v'), null);
  const raw = Buffer.from('{"a":1}');
  assert.equal(W.verifySignature(raw, W.signBody(raw, 's'), 's'), true);
  assert.equal(W.verifySignature(Buffer.from('{"a":2}'), W.signBody(raw, 's'), 's'), false);
  assert.equal(W.verifySignature(raw, undefined, 's'), false);
  assert.equal(W.verifySignature(raw, W.signBody(raw, 'x'), ''), false);
});

test('a message is stored and counted once, however often it is delivered', async () => {
  const p = newPhone();
  const m = incoming(p);
  await receive(m);
  await receive(m);
  const list = await messages(p);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, W.safeId(m.id));
  assert.equal(list[0].wamid, m.id);
  const c = await conv(p);
  assert.deepEqual([c.unreadCount, c.lastMessage, c.senderName, c.senderRole, c.phone], [1, 'مرحبا', 'سامي', 'unknown', p]);
});

test('an older message that arrives late does not move the chat back', async () => {
  const p = newPhone();
  await receive(incoming(p, { text: { body: 'الجديدة' } }));
  await receive(incoming(p, { timestamp: seconds(3600_000), text: { body: 'القديمة' } }));
  const c = await conv(p);
  assert.equal(c.lastMessage, 'الجديدة');
  assert.equal(c.unreadCount, 2);
  assert.ok(Date.now() - c.lastInboundAt.toMillis() < 60_000);
});

test('every message type keeps what matters', () => {
  const type = (t, v) => W.parseMessage({ type: t, [t]: v });
  assert.deepEqual(type('image', { id: 'M', mime_type: 'image/jpeg', caption: 'شرح' }), { type: 'image', text: 'شرح', mediaId: 'M', mimeType: 'image/jpeg', fileName: null });
  assert.equal(type('document', { id: 'M', filename: 'a.pdf' }).fileName, 'a.pdf');
  for (const t of ['audio', 'video']) assert.equal(type(t, { id: 'M' }).mediaId, 'M');
  assert.equal(type('location', { latitude: 30.1, longitude: 31.2, name: 'السنتر' }).location.latitude, 30.1);
  assert.equal(type('button', { text: 'نعم' }).text, 'نعم');
  assert.equal(type('interactive', { type: 'button_reply', button_reply: { id: '1', title: 'موافق' } }).text, 'موافق');
  assert.equal(type('interactive', { type: 'list_reply', list_reply: { id: '1', title: 'الأول' } }).text, 'الأول');
  assert.equal(W.parseMessage({}).type, 'unsupported');
});

test('the sender is recognised from accounts, workspaces and tickets, whatever way the number was typed', async () => {
  const [t, w, s, k, g] = [newPhone(), newPhone(), newPhone(), newPhone(), newPhone()];
  const local = (p) => `0${p.slice(2)}`;
  const id = `x${process.pid}${Date.now()}`;
  await db.doc(`users/${id}t`).set({ accountMode: 'TEACHER', phone: local(t), displayName: 'أ. كريم' });
  await db.doc(`teacher_workspaces/${id}`).set({ ownerUid: `${id}w`, teacherPhone: `+${w}`, teacherName: 'أ. منى' });
  await db.doc(`users/${id}s`).set({ accountMode: 'STUDENT', phone: s, displayName: 'سارة' });
  await db.doc(`support_tickets/${id}k`).set({ reporterUid: 'r1', senderRole: 'student', senderName: 'علي', whatsappPhone: local(k), status: 'OPEN', createdAt: Timestamp.now() });
  await db.doc(`support_tickets/${id}g`).set({ reporterUid: 'r2', senderRole: 'student', senderName: 'هنا', parentPhone: local(g), status: 'RESOLVED', createdAt: Timestamp.now() });
  for (const p of [t, w, s, k, g]) await receive(incoming(p));
  const pick = async (p) => { const c = await conv(p); return [c.senderRole, c.linkedUserId, c.senderName]; };
  assert.deepEqual(await pick(t), ['teacher', `${id}t`, 'أ. كريم']);
  assert.deepEqual(await pick(w), ['teacher', `${id}w`, 'أ. منى']);
  assert.deepEqual(await pick(s), ['student', `${id}s`, 'سارة']);
  assert.deepEqual(await pick(k), ['student', 'r1', 'علي']);
  assert.equal((await conv(k)).ticketId, `${id}k`);
  assert.equal((await conv(g)).senderRelation, 'guardian');
});

test('a hidden number is kept under its user id, and joins the chat it already has', async () => {
  const id = `EG.${process.pid}${Date.now()}`;
  const hidden = (extra = {}) => W.handleWebhook(db, fb, event({ contacts: [{ user_id: id, profile: { name: 'خفي' } }], messages: [{ ...incoming(undefined), from_user_id: id, ...extra }] }), PHONE_ID);
  await hidden();
  assert.equal((await conv(id)).unreadCount, 1);
  const p = newPhone();
  const other = `EG.9${process.pid}${Date.now()}`;
  await receive({ ...incoming(p), from_user_id: other });
  await W.handleWebhook(db, fb, event({ messages: [{ ...incoming(undefined), from_user_id: other }] }), PHONE_ID);
  assert.equal((await messages(p)).length, 2);
});

test('events for another phone number, and Meta\'s sample, are ignored', async () => {
  const p = newPhone();
  await W.handleWebhook(db, fb, event({ messages: [incoming(p)] }, '123456123'), PHONE_ID);
  assert.equal(await conv(p), undefined);
});

test('free text only within 24 hours of the customer\'s last message', async () => {
  const m = meta();
  const p = newPhone();
  await assert.rejects(send({ phone: p, text: 'أهلا' }, m), /24 ساعة/);
  await receive(incoming(p, { timestamp: seconds(25 * 3600_000) }));
  await assert.rejects(send({ phone: p, text: 'أهلا' }, m), /24 ساعة/);
  assert.equal(m.sent.length, 0);
  await receive(incoming(p));
  const { messageId } = await send({ phone: `+${p}`, text: ' أهلا ' }, m);
  const { biz_opaque_callback_data: ref, ...body } = m.sent[0].body;
  assert.match(ref, /^out_/);
  assert.deepEqual(body, { messaging_product: 'whatsapp', recipient_type: 'individual', to: `+${p}`, type: 'text', text: { body: 'أهلا', preview_url: true } });
  assert.match(m.sent[0].url, new RegExp(`^https://graph\\.facebook\\.com/${W.GRAPH_API_VERSION}/${PHONE_ID}/messages$`));
  const out = (await messages(p)).filter((x) => x.direction === 'out');
  assert.deepEqual([out.length, out[0].id, out[0].status, out[0].sentByUid], [1, messageId, 'sent', 'admin1']);
});

test('templates open a chat; only approved ones with all their values', async () => {
  const m = meta();
  const p = newPhone();
  await send({ phone: p, templateName: 'hello', language: 'ar', params: ['سامي', 'السبت'] }, m);
  assert.deepEqual(m.sent[0].body.template, { name: 'hello', language: { code: 'ar' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'سامي' }, { type: 'text', text: 'السبت' }] }] });
  assert.equal((await messages(p))[0].text, 'أهلًا سامي، موعدك السبت');
  assert.equal((await conv(p)).unreadCount, 0);
  await send({ phone: p, templateName: 'named', language: 'ar', params: ['سامي'] }, m);
  assert.equal(m.sent[1].body.template.components[0].parameters[0].parameter_name, 'first_name');
  await assert.rejects(send({ phone: p, templateName: 'hello', language: 'ar', params: ['سامي'] }, m), /2 من المتغيرات/);
  await assert.rejects(send({ phone: p, templateName: 'nope', language: 'ar' }, m), /مش موجود/);
  await assert.rejects(send({ phone: p, templateName: 'picture', language: 'ar' }, m), /غير مدعوم/);
  assert.equal(m.sent.length, 2);
});

test('a refusal from Meta is saved on the message and explained in Arabic', async () => {
  const p = newPhone();
  await assert.rejects(send({ phone: p, templateName: 'named', language: 'ar', params: ['س'] }, meta({ error: 131042 })), /وسيلة دفع/);
  const [m] = await messages(p);
  assert.deepEqual([m.status, m.errorCode], ['failed', 131042]);
  assert.match(m.errorText, /وسيلة دفع/);
});

test('delivery states only move forward, and one that beats our own save is not lost', async () => {
  const p = newPhone();
  await receive(incoming(p));
  const state = (id, status, extra = {}) => W.handleWebhook(db, fb, event({ statuses: [{ id, status, recipient_id: p, timestamp: seconds(), ...extra }] }), PHONE_ID);
  const { messageId } = await send({ phone: p, text: 'سؤال' }, meta());
  const { wamid: id } = (await messages(p)).find((x) => x.id === messageId);
  await state(id, 'read');
  await state(id, 'delivered');
  assert.equal((await messages(p)).find((x) => x.id === messageId).status, 'read');

  const early = await send({ phone: p, text: 'سريع' }, meta({ before: (w) => state(w, 'delivered') }));
  const saved = (await messages(p)).find((x) => x.id === early.messageId);
  assert.deepEqual([saved.status, saved.text], ['delivered', 'سريع']);

  const bad = await send({ phone: p, text: 'لن تصل' }, meta());
  await state((await messages(p)).find((x) => x.id === bad.messageId).wamid, 'failed', { errors: [{ code: 131026, title: 'Undeliverable' }] });
  const f = (await messages(p)).find((x) => x.id === bad.messageId);
  assert.deepEqual([f.status, f.errorCode, f.errorDetails], ['failed', 131026, 'Undeliverable']);
});

test('no answer from Meta is "unknown", and the delivery state settles it', async () => {
  const p = newPhone();
  await receive(incoming(p));
  let body;
  const silent = { fetchImpl: async (_, o) => { body = JSON.parse(o.body); throw new Error('timeout'); } };
  await assert.rejects(send({ phone: p, text: 'وصلت؟' }, silent), { code: 'unavailable' });
  const [temp] = (await messages(p)).filter((x) => x.direction === 'out');
  assert.deepEqual([temp.status, body.biz_opaque_callback_data], ['unknown', temp.id]);

  const status = { id: wamid(), status: 'delivered', timestamp: seconds(), recipient_id: p, biz_opaque_callback_data: temp.id };
  await W.handleWebhook(db, fb, event({ statuses: [status] }), PHONE_ID);
  await W.handleWebhook(db, fb, event({ statuses: [{ ...status, status: 'sent' }] }), PHONE_ID);
  const out = (await messages(p)).filter((x) => x.direction === 'out');
  assert.deepEqual(out.map((x) => [x.status, x.text, x.errorText]), [['delivered', 'وصلت؟', null]]);

  const cut = { fetchImpl: async () => new Response('<html>', { status: 502 }) };
  await assert.rejects(send({ phone: p, text: 'تانية' }, cut), { code: 'unavailable' });
  assert.equal((await messages(p)).find((x) => x.text === 'تانية').status, 'unknown');
});

test('the token is never sent to a host that is not Meta\'s', async () => {
  assert.equal(W.isMetaMediaUrl('https://lookaside.fbsbx.com/x'), true);
  for (const u of ['https://evil.com/x', 'https://fbsbx.com.evil.com/', 'http://lookaside.fbsbx.com/x', 'nope']) assert.equal(W.isMetaMediaUrl(u), false, u);
  const ref = db.doc(`whatsapp_conversations/${newPhone()}/messages/m1`);
  await ref.set({ mediaStatus: 'pending' });
  const calls = [];
  const fetchImpl = async (u) => { calls.push(u); return Response.json({ url: 'https://evil.com/x' }); };
  await W.saveMedia({ bucket: null, fetchImpl, token: 't', ref, phone: 'p', message: { mediaId: 'M' }, attempts: 1 });
  assert.equal(calls.length, 1);
  assert.equal((await ref.get()).data().mediaStatus, 'failed');
});

test('the file claim is added and removed without touching other claims', async () => {
  let claims = { staffOf: 'T1' };
  const auth = { getUser: async () => ({ customClaims: claims }), setCustomUserClaims: async (_, c) => { claims = c; } };
  assert.equal(await W.applyInboxClaim(auth, 'u', true), true);
  assert.deepEqual(claims, { staffOf: 'T1', waInbox: true });
  assert.equal(await W.applyInboxClaim(auth, 'u', true), false);
  await W.applyInboxClaim(auth, 'u', false);
  assert.deepEqual(claims, { staffOf: 'T1' });
});

test('the settings page works without a token and never contains one', async () => {
  const none = await W.readStatus(db, { token: '', phoneNumberId: '' });
  assert.match(none.phoneError, /Secret Manager/);
  const fetchImpl = async (u) => (u.includes('message_templates') ? Response.json({ data: TEMPLATES }) : Response.json({ display_phone_number: '+20 100 683 6041', verified_name: 'Nexora Edu' }));
  const s = await W.readStatus(db, { token: 'SECRET-T', phoneNumberId: PHONE_ID, fetchImpl, fresh: true });
  assert.equal(s.displayName, 'Nexora Edu');
  assert.equal(s.templates.length, 3);
  assert.ok(!JSON.stringify(s).includes('SECRET-T'));
});
