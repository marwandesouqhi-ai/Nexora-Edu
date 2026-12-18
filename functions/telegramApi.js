'use strict';

// Small Telegram helpers shared by the admin bot (adminTelegramBot.js) and the owner automations.
const nodeCrypto = require('node:crypto');

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Constant-time check of the `X-Telegram-Bot-Api-Secret-Token` header against the configured secret. */
function verifyWebhookSecret(receivedHeader, expectedSecret) {
  const rec = String(receivedHeader || '').trim();
  const exp = String(expectedSecret || '').trim();
  if (!rec || !exp) return false;
  const recBuf = Buffer.from(rec, 'utf8');
  const expBuf = Buffer.from(exp, 'utf8');
  if (recBuf.length !== expBuf.length) return false;
  return nodeCrypto.timingSafeEqual(recBuf, expBuf);
}

function createTelegramApi(botToken, fetchImpl = fetch) {
  const baseUrl = `https://api.telegram.org/bot${botToken}`;

  async function callJson(method, payload) {
    const res = await fetchImpl(`${baseUrl}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(`Telegram ${method} failed: ${data.description || res.status}`);
    }
    return data.result;
  }

  return {
    sendMessage(chatId, htmlText, replyMarkup = undefined) {
      const payload = {
        chat_id: chatId,
        text: htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      };
      if (replyMarkup) payload.reply_markup = replyMarkup;
      return callJson('sendMessage', payload);
    },

    answerCallbackQuery(callbackQueryId, text = undefined) {
      return callJson('answerCallbackQuery', {
        callback_query_id: callbackQueryId,
        ...(text ? { text, show_alert: false } : {}),
      });
    },
  };
}

module.exports = { escapeHtml, verifyWebhookSecret, createTelegramApi };
