'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const A = require('../telegramApi');

test('verifyWebhookSecret validates constant-time matching and rejects empty/wrong tokens', () => {
  assert.equal(A.verifyWebhookSecret('my-secret-32-chars-token-value!!', 'my-secret-32-chars-token-value!!'), true);
  assert.equal(A.verifyWebhookSecret('wrong-secret', 'my-secret-32-chars-token-value!!'), false);
  assert.equal(A.verifyWebhookSecret('', 'my-secret-32-chars-token-value!!'), false);
  assert.equal(A.verifyWebhookSecret('abc', ''), false);
});

test('escapeHtml escapes the characters Telegram HTML mode cares about', () => {
  assert.equal(A.escapeHtml('<b>"a" & b</b>'), '&lt;b&gt;&quot;a&quot; &amp; b&lt;/b&gt;');
  assert.equal(A.escapeHtml(null), '');
});

test('sendMessage and answerCallbackQuery post JSON to the Bot API', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 1 } }) };
  };
  const tg = A.createTelegramApi('123:T', fetchImpl);
  await tg.sendMessage(7, '<b>hi</b>', { inline_keyboard: [] });
  await tg.answerCallbackQuery('cb1', 'done');
  assert.equal(calls[0].url, 'https://api.telegram.org/bot123:T/sendMessage');
  assert.equal(calls[0].body.chat_id, 7);
  assert.equal(calls[0].body.parse_mode, 'HTML');
  assert.equal(calls[1].url, 'https://api.telegram.org/bot123:T/answerCallbackQuery');
  assert.equal(calls[1].body.text, 'done');
});

test('a Bot API error surfaces as an exception', async () => {
  const fetchImpl = async () => ({ ok: false, status: 400, json: async () => ({ ok: false, description: 'nope' }) });
  await assert.rejects(A.createTelegramApi('1:T', fetchImpl).sendMessage(1, 'x'), /nope/);
});
