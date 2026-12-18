'use strict';

// Runs without the Firestore emulator: the live Telegram bot's QR attendance card.
const { test } = require('node:test');
const assert = require('node:assert');
const T = require('../telegramBot');

function fakeDb(students) {
  const sessions = new Map();
  return {
    collection(name) {
      if (name === 'students') {
        return {
          where(field, _op, value) {
            const docs = students
              .filter((s) => s.data[field] === value)
              .map((s) => ({ id: s.id, data: () => s.data }));
            return { limit: () => ({ get: async () => ({ docs }) }) };
          },
        };
      }
      if (name === 'portal_cards') {
        return { doc: () => ({ get: async () => ({ exists: true }), set: async () => {} }) };
      }
      return {
        doc(id) {
          return {
            get: async () => ({ exists: sessions.has(id), data: () => sessions.get(id) || {} }),
            set: async (patch) => sessions.set(id, { ...(sessions.get(id) || {}), ...patch }),
          };
        },
      };
    },
  };
}

function mockFetch(sent) {
  return async (url, init) => {
    const method = url.split('/').pop();
    if (init.body instanceof FormData) {
      sent.push({ method, caption: init.body.get('caption'), photo: init.body.get('photo') });
    } else {
      sent.push({ method, body: JSON.parse(init.body) });
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
  };
}

const student = (id, extra) => ({
  id,
  data: {
    teacherId: `T_${id}`,
    teacherName: 'أ. محمود',
    subject: 'كيمياء',
    fullName: 'أحمد محمد علي',
    groupName: 'مجموعة السبت',
    phone: '01012345678',
    guardianPhone: null,
    encrypted: false,
    joinCode: `STU-${id}`,
    isDeleted: false,
    ...extra,
  },
});

async function lookup(students, text) {
  const sent = [];
  const bot = T.createBotHandler({ db: fakeDb(students), botToken: '1:T', fetchImpl: mockFetch(sent), nowFn: () => 1_700_000_000_000 });
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text } });
  return sent;
}

test('payload: v2 with the account id, v1 per teacher without one', () => {
  assert.equal(T.buildQrPayload({ studentUid: 'U123', studentId: 's', teacherId: 't', studentCode: 'STU-X' }), 'FASLY_QR|v2|uid=U123');
  assert.equal(
    T.buildQrPayload({ studentUid: '', studentId: 's1', teacherId: 't1', studentCode: 'STU-X' }),
    'FASLY_QR|v1|sid=s1|tid=t1|uid=PENDING|code=STU-X'
  );
});

test('linked student: link message, then one QR photo that names no teacher or subject', async () => {
  const sent = await lookup([student('AAAA1', { studentUid: 'UID-9' })], 'STU-AAAA1\n01012345678');
  assert.equal(sent[0].method, 'sendMessage');
  const photo = sent.find((s) => s.method === 'sendPhoto');
  assert.ok(photo, 'QR photo sent');
  assert.ok(photo.caption.includes('أحمد محمد علي'));
  assert.equal(photo.caption.includes('أ. محمود'), false, 'no teacher on the shared card');
  assert.equal(photo.caption.includes('كيمياء'), false, 'no subject on the shared card');
  assert.equal(photo.caption.includes('STU-AAAA1'), false, 'no join code on the card');
  assert.ok(photo.photo.size > 500, 'a real PNG was attached');
});

test('unlinked student: per-teacher card that says so', async () => {
  const sent = await lookup([student('BBBB2', {})], 'STU-BBBB2\n01012345678');
  const photo = sent.find((s) => s.method === 'sendPhoto');
  assert.ok(photo);
  assert.ok(photo.caption.includes('أ. محمود'));
  assert.ok(photo.caption.includes('تعمل مع هذا المدرس فقط'));
});

test('a wrong phone gets neither the link nor a QR', async () => {
  const sent = await lookup([student('CCCC3', { studentUid: 'UID-3' })], 'STU-CCCC3\n01099999999');
  assert.equal(sent.some((s) => s.method === 'sendPhoto'), false);
  assert.ok(sent.at(-1).body.text.includes('لم نتمكن من العثور'));
});

test('a failing sendPhoto never hides the lookup result', async () => {
  const sent = [];
  const failing = async (url, init) => {
    const method = url.split('/').pop();
    if (method === 'sendPhoto') return { ok: false, status: 400, json: async () => ({ ok: false, description: 'boom' }) };
    sent.push({ method, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, result: {} }) };
  };
  const bot = T.createBotHandler({ db: fakeDb([student('DDDD4', { studentUid: 'U4' })]), botToken: '1:T', fetchImpl: failing, nowFn: () => 1_700_000_000_000 });
  await bot.handleUpdate({ message: { chat: { id: 1, type: 'private' }, from: { id: 1 }, text: 'STU-DDDD4\n01012345678' } });
  assert.ok(sent[0].body.text.includes('STU-DDDD4'));
});
