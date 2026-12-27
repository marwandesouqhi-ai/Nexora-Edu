import { createHmac } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call, createOwner, createTeacher, createUser, db, idToken, poll, phone, uniq, FieldValue } from '../support/backend.mjs';
import { APPS, EMU, PROJECT_ID, REGION } from '../support/env.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';
import { localSecrets } from '../../whatsapp/local-secrets.mjs';

const shots = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../reports/whatsapp');
mkdirSync(shots, { recursive: true });
const S = localSecrets();
const hook = `http://${EMU.functions}/${PROJECT_ID}/${REGION}/whatsappWebhook`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

/** Stands in for Meta: the functions emulator talks to this port and never to graph.facebook.com. */
const sent = [];
let failWith = null;
const meta = http.createServer((req, res) => {
  const json = (o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    if (req.headers.authorization !== `Bearer ${S.WHATSAPP_TOKEN}`) return json({ error: { code: 190 } }, 401);
    if (req.url.includes('/message_templates')) return json({ data: [{ name: 'follow_up', language: 'ar', category: 'UTILITY', status: 'APPROVED', components: [{ type: 'BODY', text: 'أهلًا {{1}}، نتابع معك طلبك.' }] }] });
    if (req.url === '/file') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(PNG); }
    if (req.url.endsWith('/MEDIA1')) return json({ url: 'http://127.0.0.1:9777/file', mime_type: 'image/png', file_size: PNG.length, id: 'MEDIA1' });
    if (req.method === 'POST' && req.url.endsWith('/messages')) {
      if (failWith) return json({ error: { code: failWith, message: 'refused' } }, 400);
      sent.push(JSON.parse(body));
      return json({ messages: [{ id: `wamid.OUT${uniq()}` }] });
    }
    return json({ display_phone_number: '+20 100 683 6041', verified_name: 'Nexora Edu', quality_rating: 'GREEN' });
  });
});
test.beforeAll(() => new Promise((ok, bad) => { meta.once('error', bad); meta.listen(9777, '127.0.0.1', ok); }));
test.afterAll(() => new Promise((ok) => { meta.close(ok); meta.closeAllConnections(); }));

const post = (value, secret = S.WHATSAPP_APP_SECRET) => {
  const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: S.WHATSAPP_PHONE_NUMBER_ID }, ...value } }] }] });
  return fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` }, body });
};
const message = (from, extra = {}, ago = 0) => ({ from, id: `wamid.IN${uniq()}`, timestamp: String(Math.floor((Date.now() - ago) / 1000)), type: 'text', text: { body: 'السلام عليكم' }, ...extra });
const intl = (p) => `2${p}`;

test.describe('15. WhatsApp inbox', () => {
  test.describe.configure({ timeout: 240_000 });

  test('the webhook verifies Meta, and the functions refuse everybody but the support team', async () => {
    const ask = (t) => fetch(`${hook}?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=777`);
    const ok = await ask(S.WHATSAPP_VERIFY_TOKEN);
    expect([ok.status, await ok.text()]).toEqual([200, '777']);
    expect(ok.headers.get('content-type')).toContain('text/plain');
    expect((await ask('wrong')).status).toBe(403);
    expect((await post({ messages: [message(intl(phone()))] }, 'wrong')).status).toBe(401);

    const teacher = await createTeacher();
    const member = await createUser('billing');
    await db.doc(`admin_team/${member.uid}`).set({ uid: member.uid, active: true, permissions: { canManageBilling: true } });
    for (const token of [null, await idToken(teacher.email), await idToken(member.email)]) {
      for (const fn of ['sendWhatsappMessage', 'getWhatsappStatus']) {
        const r = await call(fn, { phone: '201000000009', text: 'x' }, token);
        expect(['UNAUTHENTICATED', 'PERMISSION_DENIED']).toContain(r.code);
      }
    }
    expect(sent).toHaveLength(0);
  });

  test('a message arrives live, with its picture; the reply is sent and its ticks follow', async ({ open }) => {
    const teacher = await createTeacher();
    const profile = (await db.doc(`users/${teacher.uid}`).get()).data();
    const p = intl(profile.phone);
    const owner = await createOwner();
    const admin = await open('admin', '/whatsapp');
    await loginStaff(admin, owner.email);
    await expect(admin.getByRole('heading', { name: 'دردشات واتساب' })).toBeVisible({ timeout: 30_000 });

    expect((await post({ contacts: [{ wa_id: p, profile: { name: 'WA name' } }], messages: [message(p)] })).status).toBe(200);
    const row = admin.getByLabel('قائمة المحادثات').getByRole('button').filter({ hasText: profile.displayName });
    await expect(row).toContainText('السلام عليكم', { timeout: 30_000 });
    await expect(row).toContainText('مدرس');
    await expect(row.getByLabel('1 رسائل غير مقروءة')).toBeVisible();
    await admin.getByRole('button', { name: 'مدرسون', exact: true }).click();
    await expect(row).toBeVisible();
    await row.click();
    const chat = admin.getByRole('log', { name: 'الرسائل' });
    await expect(chat).toContainText('السلام عليكم');
    await poll(async () => (await db.doc(`whatsapp_conversations/${p}`).get()).data().unreadCount === 0, { what: 'the counter to reset' });

    await post({ contacts: [{ wa_id: p }], messages: [message(p, { type: 'image', text: undefined, image: { id: 'MEDIA1', mime_type: 'image/png', caption: 'صورة المشكلة' } })] });
    const img = chat.getByRole('img', { name: 'صورة المشكلة' });
    await expect(img).toBeVisible({ timeout: 60_000 });
    expect(await img.evaluate((e) => e.naturalWidth)).toBe(1);

    await admin.getByLabel('اكتب ردك').fill('وعليكم السلام، تحت أمرك');
    await admin.getByRole('button', { name: 'إرسال', exact: true }).click();
    await expect(chat.getByLabel('أُرسلت')).toBeVisible({ timeout: 30_000 });
    expect(sent.at(-1)).toMatchObject({ to: `+${p}`, type: 'text', text: { body: 'وعليكم السلام، تحت أمرك' } });
    const out = (await db.collection(`whatsapp_conversations/${p}/messages`).where('direction', '==', 'out').get()).docs[0].data();
    expect(out.sentByUid).toBe(owner.uid);
    await post({ statuses: [{ id: out.wamid, status: 'read', recipient_id: p, timestamp: '1' }] });
    await expect(chat.getByLabel('قُرئت')).toBeVisible();
    await admin.screenshot({ path: path.join(shots, 'chat-dark.png') });
    await admin.getByText('فاتح', { exact: true }).click();
    await admin.screenshot({ path: path.join(shots, 'chat-light.png'), animations: 'disabled' });
    await admin.getByRole('button', { name: 'ملف المدرس' }).click();
    await expect(admin.getByRole('cell', { name: profile.displayName }).or(admin.getByText(profile.displayName)).first()).toBeVisible();
    expect(new URL(admin.url()).pathname).toBe('/');
    expect(admin.consoleErrors).toEqual([]);
  });

  test('a ticket opens its chat; outside 24 hours only a template goes out, and a refusal is explained', async ({ open }) => {
    const local = phone();
    const p = intl(local);
    const subject = `مشكلة ${uniq()}`;
    await db.collection('support_tickets').add({
      reporterUid: 'someone', reporterName: 'منى', reporterEmail: 'a@b.test', reporterRole: 'STUDENT', senderRole: 'student', senderName: 'منى', whatsappPhone: local,
      category: 'TECHNICAL', subject, description: 'وصف', status: 'OPEN', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    });
    const member = await createUser('support');
    await db.doc(`users/${member.uid}`).set({ userId: member.uid, displayName: 'دعم', email: member.email, accountMode: 'ADMIN_STAFF', webPortalAllowed: true });
    await db.doc(`admin_team/${member.uid}`).set({ uid: member.uid, displayName: 'دعم', email: member.email, roleTitle: 'دعم', active: true, permissions: { canManageSupport: true }, createdBy: 'o' });
    const admin = await open('admin');
    await loginStaff(admin, member.email);
    await nav(admin, 'الدعم والبريد');
    await admin.getByRole('article').filter({ hasText: subject }).getByRole('button', { name: 'فتح محادثة واتساب' }).click();
    await expect(admin.getByText('تقدر تبعت قالب معتمد فقط', { exact: false })).toBeVisible({ timeout: 30_000 });
    await expect(admin.getByLabel('اكتب ردك')).toHaveCount(0);
    await expect(admin.getByLabel('المحادثة', { exact: true })).toContainText('طالب');
    await admin.getByLabel('اختر قالبًا معتمدًا').selectOption('follow_up:ar');
    await admin.getByLabel('المتغير 1').fill('منى');
    await admin.screenshot({ path: path.join(shots, 'template.png') });

    failWith = 131042;
    await admin.getByRole('button', { name: 'إرسال القالب' }).click();
    await expect(admin.getByRole('log').getByText(/مفيش وسيلة دفع/)).toBeVisible({ timeout: 30_000 });
    failWith = null;
    await admin.getByRole('button', { name: 'إرسال القالب' }).click();
    await expect(admin.getByRole('log').getByLabel('أُرسلت')).toBeVisible({ timeout: 30_000 });
    expect(sent.at(-1)).toMatchObject({ to: `+${p}`, type: 'template', template: { name: 'follow_up' } });
    const conv = (await db.doc(`whatsapp_conversations/${p}`).get()).data();
    expect([conv.senderRole, conv.senderName, Boolean(conv.ticketId)]).toEqual(['student', 'منى', true]);

    await admin.getByRole('tab', { name: 'إعدادات واتساب' }).click();
    await expect(admin.getByText('+20 100 683 6041')).toBeVisible();
    await expect(admin.getByText('متصل', { exact: true })).toBeVisible();
    await expect(admin.getByText('follow_up')).toBeVisible();
    expect(await admin.content()).not.toContain(S.WHATSAPP_TOKEN);
    await admin.screenshot({ path: path.join(shots, 'settings.png') });
    await admin.setViewportSize({ width: 390, height: 844 });
    await admin.getByRole('tab', { name: 'المحادثات' }).click();
    await expect(admin.getByRole('log')).toContainText('نتابع معك طلبك');
    await admin.screenshot({ path: path.join(shots, 'mobile.png') });
  });

  test('a team member without the support permission has no menu item and cannot open the address', async ({ open }) => {
    const member = await createUser('billing');
    await db.doc(`users/${member.uid}`).set({ userId: member.uid, displayName: 'مالية', email: member.email, accountMode: 'ADMIN_STAFF', webPortalAllowed: true });
    await db.doc(`admin_team/${member.uid}`).set({ uid: member.uid, displayName: 'مالية', email: member.email, roleTitle: 'مالية', active: true, permissions: { canManageBilling: true }, createdBy: 'o' });
    const admin = await open('admin', '/whatsapp');
    await loginStaff(admin, member.email);
    await expect(admin.getByRole('button', { name: 'الماليات' }).first()).toBeVisible({ timeout: 30_000 });
    await expect(admin.getByRole('button', { name: 'دردشات واتساب' })).toHaveCount(0);
    await expect(admin.getByRole('heading', { name: 'دردشات واتساب' })).toHaveCount(0);
    expect(admin.url()).toBe(`${APPS.admin}/`);
  });
});
