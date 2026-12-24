const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { createContactTicket, egyptMobile, CONTACT_UID } = require('../contact');
const { matchSender } = require('../whatsapp');

if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('Run inside the Firestore emulator');
const db = getFirestore(initializeApp({ projectId: 'contact-test' }, 'contact'));
const good = { name: ' منى  علي ', phone: '٠١٠١٢٣٤٥٦٧٨', role: 'parent', message: 'محتاجة أعرف طريقة المتابعة' };

test('a valid message becomes an open support ticket', async () => {
  const r = await createContactTicket(db, { ...good, status: 'RESOLVED', reporterUid: 'someone', teacherId: 'T1' });
  assert.equal(r.ok, true);
  const t = (await db.collection('support_tickets').get()).docs[0].data();
  assert.equal(t.status, 'OPEN');
  assert.equal(t.reporterUid, CONTACT_UID, 'the caller cannot pose as an account');
  assert.equal(t.teacherId, undefined);
  assert.equal(t.reporterName, 'منى علي');
  assert.equal(t.reporterRole, 'GUARDIAN');
  assert.equal(t.phone, '01012345678');
  assert.ok(t.subject.length <= 120 && t.description.includes(good.message));
});

test('missing or wrong fields are refused', async () => {
  for (const bad of [{ name: 'م' }, { name: 'x'.repeat(81) }, { phone: '0123' }, { phone: '01312345678' }, { role: 'admin' }, { role: 'constructor' }, { message: 'قصيرة' }, { message: 'x'.repeat(1501) }, { message: { a: 1 } }]) {
    await assert.rejects(createContactTicket(db, { ...good, ...bad }), { code: 'invalid-argument' }, JSON.stringify(bad).slice(0, 40));
  }
  assert.equal((await db.collection('support_tickets').get()).size, 1);
});

test('phone numbers are normalised', () => {
  for (const p of ['+20 101 234 5678', '00201012345678', '010-1234-5678']) assert.equal(egyptMobile(p), '01012345678');
});

test('a message signed "teacher" is not linked to any teacher account in the WhatsApp inbox', async () => {
  await createContactTicket(db, { ...good, phone: '01198765432', role: 'teacher' });
  const m = await matchSender(db, '201198765432');
  assert.equal(m.senderRole, 'teacher');
  assert.equal(m.linkedTeacherId, null);
  assert.equal(m.linkedUserId, null);
});
