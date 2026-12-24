// WhatsApp inbox: only the owner and the support team read it, and from the client only the unread counter changes.
const { test, before, after } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const CONV = 'whatsapp_conversations/201000000001';
let env;
const member = (permissions, active = true) => ({ uid: 'x', active, permissions });
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-whatsapp-rules', firestore: { rules: readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') } });
  // seeded in the named database the rules read
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore(DB);
    await db.doc('platform_owners/OWNER').set({ uid: 'OWNER' });
    await db.doc('admin_team/SUPPORT').set(member({ canManageSupport: true }));
    await db.doc('admin_team/STOPPED').set(member({ canManageSupport: true }, false));
    await db.doc('admin_team/BILLING').set(member({ canManageBilling: true, canViewInbox: true }));
    await db.doc('users/TEACHER').set({ accountMode: 'TEACHER' });
    await db.doc(CONV).set({ phone: '201000000001', unreadCount: 3, lastMessage: 'x', senderRole: 'unknown' });
    await db.doc(`${CONV}/messages/m1`).set({ text: 'x', direction: 'in' });
    await db.doc('whatsapp_state/status').set({ lastWebhookAt: 1 });
  });
});
after(() => env.cleanup());
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore(DB);

test('the owner and the support team read chats and reset the counter', async () => {
  for (const uid of ['OWNER', 'SUPPORT']) {
    const db = as(uid);
    await assertSucceeds(db.collection('whatsapp_conversations').get());
    await assertSucceeds(db.collection(`${CONV}/messages`).get());
    await assertSucceeds(db.doc(CONV).update({ unreadCount: 0 }));
  }
});

test('nobody else reads or changes anything', async () => {
  for (const db of [as('STOPPED'), as('BILLING'), as('TEACHER'), env.unauthenticatedContext().firestore(DB)]) {
    await assertFails(db.collection('whatsapp_conversations').get());
    await assertFails(db.doc(`${CONV}/messages/m1`).get());
    await assertFails(db.doc(CONV).update({ unreadCount: 0 }));
  }
});

test('even the owner writes no messages and no other field', async () => {
  const db = as('OWNER');
  await assertFails(db.doc(CONV).update({ unreadCount: 0, lastMessage: 'y' }));
  await assertFails(db.doc(CONV).update({ unreadCount: -1 }));
  await assertFails(db.doc(CONV).update({ unreadCount: 'x' }));
  await assertFails(db.doc(CONV).delete());
  await assertFails(db.doc('whatsapp_conversations/2').set({ phone: '2', unreadCount: 0 }));
  await assertFails(db.doc(`${CONV}/messages/m2`).set({ text: 'y' }));
  await assertFails(db.doc(`${CONV}/messages/m1`).update({ text: 'y' }));
  await assertFails(db.doc('whatsapp_state/status').get());
});
