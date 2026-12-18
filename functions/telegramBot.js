'use strict';

const nodeCrypto = require('node:crypto');
const QRCode = require('qrcode');
const P = require('./portal');

const PORTAL_BASE_URL = 'https://nexora-edu-app.web.app/portal';
const SESSION_TTL_MS = 15 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_ATTEMPTS = 8;

const PHONE_CANDIDATE_RE =
  /(?:\+?\s*[0-9\u0660-\u0669\u06F0-\u06F9][0-9\u0660-\u0669\u06F0-\u06F9\s().-]{7,}[0-9\u0660-\u0669\u06F0-\u06F9])/g;

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CODE_RE = /(?:STU|PAR)-[A-Z0-9]{4,12}/i;

/** The teacher-issued code (STU-/PAR-) and/or a phone number, in any order. */
function extractCodeAndPhone(rawText) {
  const text = String(rawText || '').trim();
  const found = text.match(CODE_RE);
  const code = found ? found[0].toUpperCase() : null;
  // drop the code first so its digits are never read as part of a phone number
  const rest = found ? text.replace(found[0], ' ') : text;
  const phone = (rest.match(PHONE_CANDIDATE_RE) || []).find((c) => P.normalizePhone(c));
  return { code, phone: phone ? phone.trim() : null };
}

async function getWorkspaceKeyCached(db, teacherId, keyCache) {
  if (!teacherId) return null;
  if (keyCache.has(teacherId)) return keyCache.get(teacherId);
  const snap = await db.collection('workspace_keys').doc(teacherId).get();
  let keyBuf = null;
  if (snap.exists) {
    const buf = Buffer.from(String(snap.data().keyMaterial || '').trim(), 'base64');
    if (buf.length === 32) keyBuf = buf;
  }
  keyCache.set(teacherId, keyBuf);
  return keyBuf;
}

async function findMatchingStudents(db, rawCode, rawPhone) {
  const normPhone = P.normalizePhone(rawPhone);
  const code = String(rawCode || '').trim().toUpperCase();
  if (!normPhone || !CODE_RE.test(code)) return [];

  const field = code.startsWith('PAR-') ? 'guardianCode' : 'joinCode';
  const snap = await db.collection('students').where(field, '==', code).limit(5).get();

  const keyCache = new Map();
  const matches = [];

  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    if (!data || data.isDeleted === true || !data.joinCode) continue;

    const needsKey =
      data.encrypted === true ||
      String(data.phone || '').startsWith('enc:v1:') ||
      String(data.guardianPhone || '').startsWith('enc:v1:');
    const keyBuf = needsKey ? await getWorkspaceKeyCached(db, data.teacherId, keyCache) : null;

    const decPhone = P.decrypt(data.phone, keyBuf);
    const decGuardian = P.decrypt(data.guardianPhone, keyBuf);
    const phoneMatch =
      P.normalizePhone(decPhone) === normPhone || P.normalizePhone(decGuardian) === normPhone;
    if (!phoneMatch) continue;

    const cardId = P.proofId(data.joinCode, normPhone);
    if (cardId) {
      const cardRef = db.collection('portal_cards').doc(cardId);
      const cardSnap = await cardRef.get();
      if (!cardSnap.exists) {
        const card = await P.buildCard(db, docSnap.id, data);
        await cardRef.set(card);
      }
    }

    matches.push({
      studentId: docSnap.id,
      teacherId: data.teacherId || '',
      studentUid: data.studentUid ? String(data.studentUid).trim() : '',
      studentCode: data.joinCode,
      fullName: data.fullName || '',
      teacherName: data.teacherName || '',
      subject: data.subject || '',
      groupName: data.groupName || '',
      portalUrl: `${PORTAL_BASE_URL}?c=${encodeURIComponent(data.joinCode)}`,
    });
  }

  matches.sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar'));
  return matches;
}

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

    async sendPhoto(chatId, pngBuffer, captionHtml) {
      const form = new FormData();
      form.append('chat_id', String(chatId));
      form.append('photo', new Blob([pngBuffer], { type: 'image/png' }), 'nexora_qr.png');
      form.append('caption', captionHtml);
      form.append('parse_mode', 'HTML');
      const res = await fetchImpl(`${baseUrl}/sendPhoto`, { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(`Telegram sendPhoto failed: ${data.description || res.status}`);
      }
      return data.result;
    },

    answerCallbackQuery(callbackQueryId, text = undefined) {
      return callJson('answerCallbackQuery', {
        callback_query_id: callbackQueryId,
        ...(text ? { text, show_alert: false } : {}),
      });
    },
  };
}

/**
 * The attendance QR the teacher's scanner reads (same formats as the web student card).
 * v2 carries only the student's account id, so one card works with every teacher; a student whose
 * account is not linked yet gets the per-teacher v1 payload.
 */
function buildQrPayload(m) {
  if (m.studentUid) return `FASLY_QR|v2|uid=${m.studentUid}`;
  return `FASLY_QR|v1|sid=${m.studentId}|tid=${m.teacherId}|uid=PENDING|code=${m.studentCode}`;
}

function buildQrCaption(m) {
  if (m.studentUid) {
    return [
      '🎫 <b>بطاقة الحضور — NexoraEDU</b>',
      `👤 <b>الطالب:</b> ${escapeHtml(m.fullName)}`,
      '',
      '📲 أظهر هذا الـ QR للمدرس أو المساعد عند دخول الحصة لتسجيل حضورك. نفس البطاقة تصلح مع كل مدرسيك.',
    ].join('\n');
  }
  const head = [
    '🎫 <b>بطاقة الحضور — NexoraEDU</b>',
    `👤 <b>الطالب:</b> ${escapeHtml(m.fullName)}`,
    m.teacherName ? `👨‍🏫 <b>المدرس:</b> ${escapeHtml(m.teacherName)}` : null,
  ].filter(Boolean);
  return [
    ...head,
    '',
    '📲 أظهر هذا الـ QR للمساعد عند دخول الحصة لتسجيل حضورك.',
    'ℹ️ هذه البطاقة تعمل مع هذا المدرس فقط. سجّل حسابك في تطبيق الطالب لتحصل على بطاقة واحدة تصلح مع كل مدرسيك.',
  ].join('\n');
}

function formatMatchesHtml(matches) {
  const blocks = matches.map((m, idx) => {
    const header =
      matches.length > 1
        ? `<b>${idx + 1}) ${escapeHtml(m.fullName)}</b>`
        : `<b>الطالب:</b> ${escapeHtml(m.fullName)}`;
    const meta = [
      m.teacherName ? `👨‍🏫 <b>المدرس:</b> ${escapeHtml(m.teacherName)}` : '',
      m.subject ? `📚 <b>المادة:</b> ${escapeHtml(m.subject)}` : '',
      m.groupName ? `👥 <b>المجموعة:</b> ${escapeHtml(m.groupName)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    return [
      header,
      meta,
      `🆔 <b>كود الطالب:</b> <code>${escapeHtml(m.studentCode)}</code>`,
      `🔗 <b>رابط المنصة:</b>\n${escapeHtml(m.portalUrl)}`,
    ]
      .filter(Boolean)
      .join('\n');
  });

  return [
    '✅ <b>تم العثور على بيانات الطالب بنجاح</b>\n',
    blocks.join('\n\n──────────\n\n'),
    '\n\n💡 <i>عند فتح الرابط، أدخل رقم الهاتف المسجّل لعرض الحضور والدرجات والاشتراكات فوراً.</i>',
  ].join('');
}

function buildMatchesKeyboard(matches) {
  const rows = matches.slice(0, 5).map((m) => [
    {
      text:
        matches.length > 1
          ? `🔗 دخول منصة ${m.fullName}`
          : '🔗 الدخول للمنصة الآن',
      url: m.portalUrl,
    },
  ]);
  rows.push([{ text: '🔄 بحث جديد', callback_data: 'new_search' }]);
  return { inline_keyboard: rows };
}

const WELCOME_HTML =
  '👋 <b>أهلاً بك في بوابة الطلاب وأولياء الأمور — NexoraEDU</b>\n\n' +
  'أرسل <b>الكود الذي وصلك من المدرس</b> على واتساب:\n' +
  '<i>يبدأ بـ STU- (كود الطالب) أو PAR- (كود ولي الأمر)</i>\n\n' +
  'لم يصلك الكود؟ اطلبه من المدرس.';

const ASK_PHONE_KEYBOARD = {
  keyboard: [
    [{ text: '📱 مشاركة رقم هاتفي', request_contact: true }],
    [{ text: '🔄 تغيير الكود' }],
  ],
  resize_keyboard: true,
  one_time_keyboard: true,
};

function createBotHandler({ db, botToken, fetchImpl = fetch, nowFn = () => Date.now() }) {
  const tg = createTelegramApi(botToken, fetchImpl);

  async function saveSession(chatId, patch) {
    await db
      .collection('telegram_sessions')
      .doc(String(chatId))
      .set(patch, { merge: true });
  }

  async function consumeRateLimit(userKey, now) {
    const ref = db.collection('telegram_sessions').doc(String(userKey));
    const snap = await ref.get();
    const existing = snap.exists ? snap.data() : {};
    const cutoff = now - RATE_WINDOW_MS;
    const recent = Array.isArray(existing.attempts)
      ? existing.attempts.filter((ts) => typeof ts === 'number' && ts > cutoff)
      : [];

    if (recent.length >= RATE_MAX_ATTEMPTS) {
      await ref.set({ attempts: recent }, { merge: true });
      return false;
    }
    recent.push(now);
    await ref.set({ attempts: recent }, { merge: true });
    return true;
  }

  async function executeLookup(chatId, userKey, rawCode, rawPhone, now) {
    const allowed = await consumeRateLimit(userKey, now);
    await saveSession(chatId, {
      step: null,
      pendingCode: null,
      pendingPhone: null,
      updatedAtMs: now,
    });

    if (!allowed) {
      await tg.sendMessage(
        chatId,
        '⏳ <b>تم تجاوز الحد المسموح لمحاولات البحث.</b>\nيرجى الانتظار 10 دقائق ثم المحاولة مرة أخرى.',
        { remove_keyboard: true }
      );
      return;
    }

    const matches = await findMatchingStudents(db, rawCode, rawPhone);
    if (!matches.length) {
      await tg.sendMessage(
        chatId,
        '❌ <b>لم نتمكن من العثور على طالب مطابق لهذه البيانات.</b>\n\n' +
          'تأكد من <b>الكود الذي أرسله المدرس</b> و<b>رقم هاتف الطالب أو ولي الأمر</b> المسجّل لديه، أو تواصل مع المدرس لمراجعة بياناتك.',
        {
          inline_keyboard: [[{ text: '🔄 إعادة البحث', callback_data: 'new_search' }]],
        }
      );
      return;
    }

    await tg.sendMessage(chatId, formatMatchesHtml(matches), buildMatchesKeyboard(matches));
    await sendQrCards(chatId, matches);
  }

  /** One QR card per distinct student account (a student with several teachers gets it once). A failure here never hides the lookup result. */
  async function sendQrCards(chatId, matches) {
    const seen = new Set();
    for (const m of matches.slice(0, 5)) {
      const key = m.studentUid ? `uid:${m.studentUid}` : `sid:${m.studentId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const png = await QRCode.toBuffer(buildQrPayload(m), {
          type: 'png',
          width: 560,
          margin: 2,
          color: { dark: '#0F3D3E', light: '#FFFFFF' },
          errorCorrectionLevel: 'M',
        });
        await tg.sendPhoto(chatId, png, buildQrCaption(m));
      } catch (err) {
        console.error('telegram QR card failed:', err?.message || 'unknown');
      }
    }
  }

  async function promptForCode(chatId, now) {
    await saveSession(chatId, {
      step: 'awaiting_code',
      pendingCode: null,
      pendingPhone: null,
      updatedAtMs: now,
    });
    await tg.sendMessage(chatId, WELCOME_HTML, { remove_keyboard: true });
  }

  async function handleUpdate(update) {
    if (!update || typeof update !== 'object') return;
    const now = nowFn();

    if (update.callback_query) {
      const cb = update.callback_query;
      const chatType = cb.message?.chat?.type;
      if (chatType && chatType !== 'private') {
        await tg
          .answerCallbackQuery(cb.id, '🔒 لحماية خصوصية بياناتك، يرجى مراسلة البوت في محادثة خاصة فقط.')
          .catch(() => {});
        return;
      }
      const chatId = cb.message?.chat?.id ?? cb.from?.id;
      await tg.answerCallbackQuery(cb.id).catch(() => {});
      if (chatId && cb.data === 'new_search') {
        await promptForCode(chatId, now);
      }
      return;
    }

    const msg = update.message;
    if (!msg || !msg.chat || msg.chat.id == null) return;
    const chatId = msg.chat.id;
    const userKey = msg.from?.id ?? chatId;

    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const cmd = text.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() || '';

    if (msg.chat.type && msg.chat.type !== 'private') {
      if (cmd === '/start' || cmd === '/search') {
        await tg.sendMessage(
          chatId,
          '🔒 لحماية خصوصية بياناتك، يرجى مراسلة البوت في محادثة خاصة فقط.'
        );
      }
      return;
    }

    // the WhatsApp deep link arrives as "/start STU-XXXX": keep its code
    const deepLinkCode = cmd === '/start' ? extractCodeAndPhone(text).code : null;

    if (
      (cmd === '/start' && !deepLinkCode) ||
      cmd === '/search' ||
      text === '🔍 بحث جديد' ||
      text === '🔄 إعادة البحث' ||
      text === '🔄 تغيير الكود'
    ) {
      await promptForCode(chatId, now);
      return;
    }

    if (cmd === '/cancel' || text === 'إلغاء') {
      await saveSession(chatId, {
        step: null,
        pendingCode: null,
        pendingPhone: null,
        updatedAtMs: now,
      });
      await tg.sendMessage(
        chatId,
        'تم إلغاء البحث الحالي. يمكنك إرسال /start للبدء من جديد في أي وقت.',
        { remove_keyboard: true }
      );
      return;
    }

    const contactPhone = msg.contact?.phone_number ? String(msg.contact.phone_number).trim() : null;
    const parsed = contactPhone ? { code: null, phone: contactPhone } : extractCodeAndPhone(text);

    const sessionSnap = await db.collection('telegram_sessions').doc(String(chatId)).get();
    const session = sessionSnap.exists ? sessionSnap.data() : {};
    const isFresh =
      typeof session.updatedAtMs === 'number' && now - session.updatedAtMs <= SESSION_TTL_MS;

    const code = parsed.code || (isFresh ? session.pendingCode : null) || null;
    const phone = parsed.phone || (isFresh ? session.pendingPhone : null) || null;

    // only run a lookup when this message added something
    if ((parsed.code || parsed.phone) && code && phone) {
      await executeLookup(chatId, userKey, code, phone, now);
      return;
    }

    if (parsed.code) {
      await saveSession(chatId, {
        step: 'awaiting_phone',
        pendingCode: parsed.code,
        pendingPhone: null,
        updatedAtMs: now,
      });
      await tg.sendMessage(
        chatId,
        `🆔 <b>الكود:</b> <code>${escapeHtml(parsed.code)}</code>\n\nالآن أرسل <b>رقم هاتف الطالب أو ولي الأمر</b> المسجّل لدى المدرس:`,
        ASK_PHONE_KEYBOARD
      );
      return;
    }

    if (parsed.phone) {
      await saveSession(chatId, {
        step: 'awaiting_code',
        pendingCode: null,
        pendingPhone: parsed.phone,
        updatedAtMs: now,
      });
      await tg.sendMessage(
        chatId,
        '📱 تم استلام رقم الهاتف.\nالآن أرسل <b>الكود الذي وصلك من المدرس</b> (STU- أو PAR-):',
        { remove_keyboard: true }
      );
      return;
    }

    await promptForCode(chatId, now);
  }

  return { handleUpdate };
}

module.exports = {
  PORTAL_BASE_URL,
  SESSION_TTL_MS,
  RATE_WINDOW_MS,
  RATE_MAX_ATTEMPTS,
  escapeHtml,
  extractCodeAndPhone,
  findMatchingStudents,
  verifyWebhookSecret,
  createTelegramApi,
  createBotHandler,
  buildQrPayload,
};
