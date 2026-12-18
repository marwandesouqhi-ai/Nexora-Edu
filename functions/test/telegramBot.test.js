'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert');
const nodeCrypto = require('node:crypto');
const { initializeApp, getApps, getApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const P = require('../portal');
const T = require('../telegramBot');

const DB_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
let db;

function encryptForTest(plain, keyBuf) {
  const iv = nodeCrypto.randomBytes(12);
  const cipher = nodeCrypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return `enc:v1:${iv.toString('base64')}:${ct.toString('base64')}`;
}

function makeMockFetch(sent) {
  return async (url, init) => {
    const method = url.split('/').pop();
    // QR photos go out as multipart (covered by telegramQr.test.js); keep `sent` to the JSON messages
    if (init.body instanceof FormData) {
      return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
    }
    const body = JSON.parse(init.body);
    sent.push({ method, body });
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: sent.length } }) };
  };
}

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('Run inside the Firestore emulator');
  }
  const app = getApps().length ? getApp() : initializeApp({ projectId: 'gen-lang-client-0125290990' });
  db = getFirestore(app, DB_ID);
});

test('extractCodeAndPhone handles code, phone, both, and names', () => {
  assert.deepEqual(T.extractCodeAndPhone('stu-tg001\n01012345678'), { code: 'STU-TG001', phone: '01012345678' });
  assert.deepEqual(T.extractCodeAndPhone('/start PAR-AB12CD34EF'), { code: 'PAR-AB12CD34EF', phone: null });
  assert.deepEqual(T.extractCodeAndPhone('+20 101 234 5678'), { code: null, phone: '+20 101 234 5678' });
  assert.deepEqual(T.extractCodeAndPhone('أحمد محمد علي'), { code: null, phone: null });
});

test('verifyWebhookSecret validates constant-time matching and rejects empty/wrong tokens', () => {
  assert.equal(T.verifyWebhookSecret('my-secret-32-chars-token-value!!', 'my-secret-32-chars-token-value!!'), true);
  assert.equal(T.verifyWebhookSecret('wrong-secret', 'my-secret-32-chars-token-value!!'), false);
  assert.equal(T.verifyWebhookSecret('', 'my-secret-32-chars-token-value!!'), false);
  assert.equal(T.verifyWebhookSecret('abc', ''), false);
});

test('2-step flow, 1-message lookup, guardian/Arabic normalization, soft delete, and rate limit', async () => {
  const keyBuf = nodeCrypto.randomBytes(32);
  await db.collection('workspace_keys').doc('T_TG').set({
    keyMaterial: keyBuf.toString('base64'),
  });

  await db.collection('students').doc('S_TG_1').set({
    teacherId: 'T_TG',
    teacherName: 'أ. محمود',
    subject: 'كيمياء',
    fullName: 'أحمد محمد علي',
    normalizedFullName: 'أحمد محمد علي',
    groupName: 'مجموعة السبت',
    phone: encryptForTest('01012345678', keyBuf),
    guardianPhone: encryptForTest('01298765432', keyBuf),
    encrypted: true,
    joinCode: 'STU-TG001',
    guardianCode: 'PAR-TG001',
    isDeleted: false,
  });

  await db.collection('students').doc('S_TG_DEL').set({
    teacherId: 'T_TG',
    teacherName: 'أ. محمود',
    subject: 'كيمياء',
    fullName: 'يوسف حسن علي',
    normalizedFullName: 'يوسف حسن علي',
    groupName: 'مجموعة الأحد',
    phone: encryptForTest('01555555551', keyBuf),
    guardianPhone: null,
    encrypted: true,
    joinCode: 'STU-DEL99',
    isDeleted: true,
  });

  const sent = [];
  let now = 1_700_000_000_000;
  const bot = T.createBotHandler({
    db,
    botToken: '123:TEST',
    fetchImpl: makeMockFetch(sent),
    nowFn: () => now,
  });

  // 1) 2-step flow: /start -> name -> phone
  await bot.handleUpdate({ message: { chat: { id: 1001 }, from: { id: 1001 }, text: '/start' } });
  assert.ok(sent.at(-1).body.text.includes('الكود الذي وصلك'));

  await bot.handleUpdate({ message: { chat: { id: 1001 }, from: { id: 1001 }, text: 'STU-TG001' } });
  assert.ok(sent.at(-1).body.text.includes('رقم هاتف'));

  await bot.handleUpdate({ message: { chat: { id: 1001 }, from: { id: 1001 }, text: '01012345678' } });
  const twoStepReply = sent.at(-1).body;
  assert.ok(twoStepReply.text.includes('STU-TG001'));
  assert.ok(twoStepReply.text.includes('https://nexora-edu-app.web.app/portal?c=STU-TG001'));
  assert.equal(twoStepReply.reply_markup.inline_keyboard[0][0].url, 'https://nexora-edu-app.web.app/portal?c=STU-TG001');

  const expectedCardId = P.proofId('STU-TG001', '01012345678');
  assert.equal((await db.collection('portal_cards').doc(expectedCardId).get()).exists, true, 'portal card lazily created');

  // 2) 1-message flow with guardian code + guardian Arabic-digits phone
  await bot.handleUpdate({
    message: { chat: { id: 1002 }, from: { id: 1002 }, text: 'par-tg001\n٠١٢٩٨٧٦٥٤٣٢' },
  });
  const oneMsgReply = sent.at(-1).body;
  assert.ok(oneMsgReply.text.includes('STU-TG001'));
  assert.ok(oneMsgReply.text.includes('https://nexora-edu-app.web.app/portal?c=STU-TG001'));

  // 3) Unregistered phone must NOT return any code
  await bot.handleUpdate({
    message: { chat: { id: 1003 }, from: { id: 1003 }, text: 'STU-TG001\n01099999999' },
  });
  assert.ok(sent.at(-1).body.text.includes('لم نتمكن من العثور'));
  assert.equal(sent.at(-1).body.text.includes('STU-TG001'), false);

  // 4) Soft-deleted student must NOT be returned
  await bot.handleUpdate({
    message: { chat: { id: 1004 }, from: { id: 1004 }, text: 'STU-DEL99\n01555555551' },
  });
  assert.ok(sent.at(-1).body.text.includes('لم نتمكن من العثور'));
  assert.equal(sent.at(-1).body.text.includes('STU-DEL99'), false);

  // 5) Rate limit: 8 allowed, 9th blocked within 10 minutes
  for (let i = 0; i < T.RATE_MAX_ATTEMPTS; i++) {
    await bot.handleUpdate({
      message: { chat: { id: 1005 }, from: { id: 1005 }, text: 'STU-NOPE9\n01011111111' },
    });
    assert.ok(sent.at(-1).body.text.includes('لم نتمكن من العثور'));
  }
  await bot.handleUpdate({
    message: { chat: { id: 1005 }, from: { id: 1005 }, text: 'STU-TG001\n01012345678' },
  });
  assert.ok(sent.at(-1).body.text.includes('تم تجاوز الحد المسموح'));
  assert.equal(sent.at(-1).body.text.includes('STU-TG001'), false);

  // After 10 minutes, user can search again
  now += T.RATE_WINDOW_MS + 1000;
  await bot.handleUpdate({
    message: { chat: { id: 1005 }, from: { id: 1005 }, text: 'STU-TG001\n01012345678' },
  });
  assert.ok(sent.at(-1).body.text.includes('STU-TG001'));
});

test('cross-teacher same-name isolation and private-chat-only guard', async () => {
  const keyBuf2 = nodeCrypto.randomBytes(32);
  await db.collection('workspace_keys').doc('T_TG_2').set({
    keyMaterial: keyBuf2.toString('base64'),
  });

  await db.collection('students').doc('S_TG_2').set({
    teacherId: 'T_TG_2',
    teacherName: 'أ. كريم',
    subject: 'فيزياء',
    fullName: 'أحمد محمد علي',
    normalizedFullName: 'أحمد محمد علي',
    groupName: 'مجموعة الاثنين',
    phone: encryptForTest('01087654321', keyBuf2),
    guardianPhone: null,
    encrypted: true,
    joinCode: 'STU-TG002',
    isDeleted: false,
  });

  const sent = [];
  const bot = T.createBotHandler({
    db,
    botToken: '123:TEST',
    fetchImpl: makeMockFetch(sent),
    nowFn: () => 1_700_005_000_000,
  });

  // Search with Student 1 phone -> returns ONLY STU-TG001, never STU-TG002
  await bot.handleUpdate({
    message: { chat: { id: 2001, type: 'private' }, from: { id: 2001 }, text: 'STU-TG001\n01012345678' },
  });
  assert.ok(sent.at(-1).body.text.includes('STU-TG001'));
  assert.equal(sent.at(-1).body.text.includes('STU-TG002'), false);

  // Search with Student 2 phone -> returns ONLY STU-TG002, never STU-TG001
  await bot.handleUpdate({
    message: { chat: { id: 2002, type: 'private' }, from: { id: 2002 }, text: 'STU-TG002\n01087654321' },
  });
  assert.ok(sent.at(-1).body.text.includes('STU-TG002'));
  assert.equal(sent.at(-1).body.text.includes('STU-TG001'), false);

  // Name + phone alone must never reveal anything (the old lookup)
  await bot.handleUpdate({
    message: { chat: { id: 2004, type: 'private' }, from: { id: 2004 }, text: 'أحمد محمد علي\n01012345678' },
  });
  assert.equal(sent.at(-1).body.text.includes('STU-TG00'), false);

  // WhatsApp deep link "/start CODE" then phone
  await bot.handleUpdate({ message: { chat: { id: 2005 }, from: { id: 2005 }, text: '/start STU-TG001' } });
  assert.ok(sent.at(-1).body.text.includes('رقم هاتف'));
  await bot.handleUpdate({ message: { chat: { id: 2005 }, from: { id: 2005 }, contact: { phone_number: '+201012345678' } } });
  assert.ok(sent.at(-1).body.text.includes('portal?c=STU-TG001'));

  // A right phone with someone else's code returns nothing
  await bot.handleUpdate({
    message: { chat: { id: 2006 }, from: { id: 2006 }, text: 'STU-TG002\n01012345678' },
  });
  assert.ok(sent.at(-1).body.text.includes('لم نتمكن من العثور'));

  // Group chat attempt with valid credentials -> blocked & no code leaked
  const beforeCount = sent.length;
  await bot.handleUpdate({
    message: { chat: { id: -5001, type: 'group' }, from: { id: 2003 }, text: 'STU-TG001\n01012345678' },
  });
  assert.equal(sent.length, beforeCount, 'group lookup message should be ignored silently');

  // Group chat /start -> privacy reminder only, no lookup
  await bot.handleUpdate({
    message: { chat: { id: -5001, type: 'group' }, from: { id: 2003 }, text: '/start' },
  });
  assert.ok(sent.at(-1).body.text.includes('محادثة خاصة فقط'));
  assert.equal(sent.at(-1).body.text.includes('STU-TG001'), false);
});
