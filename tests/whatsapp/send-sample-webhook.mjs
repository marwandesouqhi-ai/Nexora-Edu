#!/usr/bin/env node
/**
 * Sends a signed sample message to the LOCAL whatsappWebhook, then checks that it is in Firestore.
 *
 *   node tests/whatsapp/local-secrets.mjs            (once, before starting the emulators)
 *   node tests/whatsapp/send-sample-webhook.mjs [phone] [text]
 *
 * EMULATOR_PROJECT chooses the emulator project (default gen-lang-client-0125290990). It only talks to 127.0.0.1.
 */
import { createHmac, randomBytes } from 'node:crypto';
import { localSecrets } from './local-secrets.mjs';

const DATABASE = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const project = process.env.EMULATOR_PROJECT || 'gen-lang-client-0125290990';
const url = `http://127.0.0.1:5001/${project}/europe-west2/whatsappWebhook`;
const phone = (process.argv[2] || '201000000001').replace(/\D/g, '');
const text = process.argv[3] || 'رسالة تجربة من السكربت المحلي';
const s = localSecrets();
const wamid = `wamid.LOCAL${randomBytes(12).toString('hex')}`;

const check = (ok, label) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
  if (!ok) process.exitCode = 1;
};
const body = JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [{ id: '1155217764169792', changes: [{ field: 'messages', value: {
    messaging_product: 'whatsapp',
    metadata: { display_phone_number: '201006836041', phone_number_id: s.WHATSAPP_PHONE_NUMBER_ID },
    contacts: [{ profile: { name: 'عميل تجريبي' }, wa_id: phone }],
    messages: [{ from: phone, id: wamid, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text } }],
  } }] }],
});
const post = (signature) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature }, body });

const get = await fetch(`${url}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(s.WHATSAPP_VERIFY_TOKEN)}&hub.challenge=12345`);
check(get.status === 200 && (await get.text()) === '12345', 'GET verification returns the challenge');
check((await fetch(`${url}?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status === 403, 'GET with a wrong token is refused (403)');
check((await post('sha256=00')).status === 401, 'POST with a bad signature is refused (401)');
const good = `sha256=${createHmac('sha256', s.WHATSAPP_APP_SECRET).update(body).digest('hex')}`;
check((await post(good)).status === 200, 'signed POST is accepted (200)');
check((await post(good)).status === 200, 'the same POST again is accepted');

// "Bearer owner" is the emulator's admin access; it means nothing outside it
const read = async (path) =>
  (await fetch(`http://127.0.0.1:8086/v1/projects/${project}/databases/${DATABASE}/documents/${path}`, { headers: { authorization: 'Bearer owner' } })).json();
const saved = await read(`whatsapp_conversations/${phone}/messages/${wamid}`);
check(saved.fields?.text?.stringValue === text, 'the message is in Firestore');
const conv = await read(`whatsapp_conversations/${phone}`);
check(conv.fields?.lastMessage?.stringValue === text.slice(0, 160), `the conversation ${phone} shows it (unread: ${conv.fields?.unreadCount?.integerValue})`);
console.log(`\nOpen the admin site > دردشات واتساب to see it. Message id: ${wamid}`);
