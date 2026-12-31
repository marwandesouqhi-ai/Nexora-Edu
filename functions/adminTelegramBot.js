'use strict';

const { escapeHtml, verifyWebhookSecret, createTelegramApi } = require('./telegramApi');

const ADMIN_PANEL_URL = 'https://platform-admin.nexoraedu.app';

const METHOD_AR = {
  INSTAPAY: 'إنستا باي',
  VODAFONE_CASH: 'فودافون كاش',
  GATEWAY: 'بوابة دفع',
  OTHER: 'أخرى',
};

const ADMIN_PANEL_KEYBOARD = {
  inline_keyboard: [[{ text: '🔗 فتح لوحة الإدارة', url: ADMIN_PANEL_URL }]],
};

const ADMIN_MENU_KEYBOARD = {
  inline_keyboard: [
    [
      { text: '📊 ملخص المنصة', callback_data: 'admin_stats' },
    ],
    [
      { text: '🎫 تذاكر الدعم', callback_data: 'admin_tickets' },
      { text: '🛡️ التنبيهات الأمنية', callback_data: 'admin_security' },
    ],
    [{ text: '🔗 فتح لوحة الإدارة', url: ADMIN_PANEL_URL }],
  ],
};

function parseAllowedChatIds(raw) {
  const out = new Set();
  if (!raw || typeof raw !== 'string') return out;
  for (const part of raw.split(/[\s,]+/)) {
    const clean = part.trim();
    if (/^-?\d+$/.test(clean)) {
      out.add(clean);
    }
  }
  return out;
}

function truncateText(text, maxLen = 350) {
  const clean = String(text ?? '').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function toMillis(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  if (typeof ts._seconds === 'number') return ts._seconds * 1000;
  if (typeof ts.seconds === 'number') return ts.seconds * 1000;
  if (typeof ts === 'number') return ts;
  return 0;
}

async function broadcastToAdmins({ botToken, allowedChatIds, htmlText, replyMarkup = ADMIN_PANEL_KEYBOARD, fetchImpl = fetch }) {
  const token = String(botToken || '').trim();
  const targets = allowedChatIds instanceof Set ? Array.from(allowedChatIds) : Array.from(parseAllowedChatIds(String(allowedChatIds || '')));
  if (!token || targets.length === 0) {
    return { skipped: true, sent: 0, failed: 0 };
  }
  const tg = createTelegramApi(token, fetchImpl);
  const results = await Promise.allSettled(
    targets.map((chatId) => tg.sendMessage(chatId, htmlText, replyMarkup))
  );
  let sent = 0;
  let failed = 0;
  for (const r of results) {
    if (r.status === 'fulfilled') sent += 1;
    else failed += 1;
  }
  return { skipped: false, sent, failed };
}

async function notifySupportTicket(data, opts) {
  if (!data || typeof data !== 'object') return { skipped: true, sent: 0, failed: 0 };
  const lines = [
    '🎫 <b>تذكرة دعم فني جديدة — NexoraEdu</b>',
    '',
    `👤 <b>المرسل:</b> ${escapeHtml(data.reporterName || 'غير محدد')} (${escapeHtml(data.reporterRole || '-')})`,
    data.reporterEmail ? `📧 <b>البريد:</b> ${escapeHtml(data.reporterEmail)}` : '',
    data.reporterUid ? `🆔 <b>UID:</b> <code>${escapeHtml(data.reporterUid)}</code>` : '',
    data.affiliatedTeacherName || data.affiliatedTeacherId
      ? `👨‍🏫 <b>تابع للمدرس:</b> ${escapeHtml(data.affiliatedTeacherName || '-')}${data.affiliatedTeacherId ? ` (<code>${escapeHtml(data.affiliatedTeacherId)}</code>)` : ''}`
      : '',
    data.category ? `📂 <b>التصنيف:</b> ${escapeHtml(data.category)}` : '',
    `📌 <b>العنوان:</b> ${escapeHtml(data.subject || 'بدون عنوان')}`,
    data.description ? `📝 <b>التفاصيل:</b>\n${escapeHtml(truncateText(data.description, 350))}` : '',
  ].filter(Boolean);

  return broadcastToAdmins({ ...opts, htmlText: lines.join('\n') });
}

async function notifySecurityLog(data, opts) {
  if (!data || typeof data !== 'object') return { skipped: true, sent: 0, failed: 0 };
  if (data.severity !== 'HIGH' && data.severity !== 'CRITICAL') {
    return { skipped: true, sent: 0, failed: 0 };
  }
  const badge = data.severity === 'CRITICAL' ? '🔴 CRITICAL' : '🟠 HIGH';
  const actor = data.actorName || data.actorEmail || data.actorUid || 'غير معروف';
  const lines = [
    `🛡️ <b>تنبيه أمني [${badge}] — NexoraEdu</b>`,
    '',
    `⚡ <b>الحدث:</b> <code>${escapeHtml(data.eventType || 'UNKNOWN')}</code>`,
    data.portal ? `🌐 <b>البوابة:</b> ${escapeHtml(data.portal)}` : '',
    `🔨 <b>الإجراء:</b> ${escapeHtml(data.action || '-')}`,
    data.details ? `📋 <b>التفاصيل:</b> ${escapeHtml(truncateText(data.details, 350))}` : '',
    `👤 <b>المستخدم:</b> ${escapeHtml(actor)}`,
    data.path ? `📍 <b>المسار:</b> <code>${escapeHtml(data.path)}</code>` : '',
  ].filter(Boolean);

  return broadcastToAdmins({ ...opts, htmlText: lines.join('\n') });
}

async function notifyNewTeacher(data, opts) {
  if (!data || typeof data !== 'object') return { skipped: true, sent: 0, failed: 0 };
  const lines = [
    '🎉 <b>مدرس جديد انضم للمنصة — NexoraEdu</b>',
    '',
    `👨‍🏫 <b>الاسم:</b> ${escapeHtml(data.teacherName || 'غير محدد')}`,
    data.subject ? `📚 <b>المادة:</b> ${escapeHtml(data.subject)}` : '',
    data.educationalStage ? `🎓 <b>المرحلة:</b> ${escapeHtml(data.educationalStage)}` : '',
    data.teacherPhone ? `📱 <b>الهاتف:</b> ${escapeHtml(data.teacherPhone)}` : '',
    data.workspaceCode ? `🏷️ <b>كود المساحة:</b> <code>${escapeHtml(data.workspaceCode)}</code>` : '',
    data.verified === false ? '📞 <b>محتاج مكالمة ترحيب وتأكيد</b>' : '',
  ].filter(Boolean);

  return broadcastToAdmins({ ...opts, htmlText: lines.join('\n') });
}

function createAdminBotHandler({ db, botToken, allowedChatIds, fetchImpl = fetch }) {
  const tg = createTelegramApi(botToken, fetchImpl);
  const allowSet =
    allowedChatIds instanceof Set ? allowedChatIds : parseAllowedChatIds(String(allowedChatIds || ''));

  async function renderStats() {
    const [teachersAgg, ticketsAgg, secSnap] = await Promise.all([
      db.collection('teacher_workspaces').count().get(),
      db.collection('support_tickets').where('status', '==', 'OPEN').count().get(),
      db.collection('security_logs').where('resolved', '==', false).limit(100).get(),
    ]);
    let highSecCount = 0;
    for (const d of secSnap.docs) {
      const sev = d.data()?.severity;
      if (sev === 'HIGH' || sev === 'CRITICAL') highSecCount += 1;
    }

    return [
      '📊 <b>ملخص منصة NexoraEdu المباشر</b>',
      '',
      `👨‍🏫 <b>إجمالي المدرسين:</b> ${teachersAgg.data().count}`,
      `🎫 <b>تذاكر دعم مفتوحة:</b> ${ticketsAgg.data().count}`,
      `🛡️ <b>تنبيهات أمنية عالية غير محلولة:</b> ${highSecCount}`,
    ].join('\n');
  }

  async function renderOpenTickets() {
    const snap = await db.collection('support_tickets').where('status', '==', 'OPEN').limit(10).get();
    const docs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .slice(0, 5);

    if (!docs.length) {
      return '🎫 <b>لا توجد تذاكر دعم مفتوحة حالياً.</b>';
    }
    const items = docs.map(
      (t, i) =>
        `<b>${i + 1}) ${escapeHtml(t.subject || 'بدون عنوان')}</b>\n` +
        `• المرسل: ${escapeHtml(t.reporterName || '-')}\n` +
        `• التصنيف: ${escapeHtml(t.category || '-')}`
    );
    return `🎫 <b>أحدث تذاكر الدعم المفتوحة (${docs.length})</b>\n\n${items.join('\n\n')}`;
  }

  async function renderSecurityAlerts() {
    const snap = await db.collection('security_logs').where('resolved', '==', false).limit(30).get();
    const docs = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((l) => l.severity === 'HIGH' || l.severity === 'CRITICAL')
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .slice(0, 5);

    if (!docs.length) {
      return '🛡️ <b>لا توجد تنبيهات أمنية عالية أو حرجة غير محلولة.</b>';
    }
    const items = docs.map((l, i) => {
      const icon = l.severity === 'CRITICAL' ? '🔴' : '🟠';
      return (
        `<b>${i + 1}) ${icon} ${escapeHtml(l.severity)} — ${escapeHtml(l.eventType || '-')}</b>\n` +
        `• الإجراء: ${escapeHtml(l.action || '-')}\n` +
        `• التفاصيل: ${escapeHtml(truncateText(l.details || '-', 180))}`
      );
    });
    return `🛡️ <b>أحدث التنبيهات الأمنية (${docs.length})</b>\n\n${items.join('\n\n')}`;
  }

  async function dispatchCommand(chatId, key) {
    if (key === '/stats' || key === 'admin_stats') {
      await tg.sendMessage(chatId, await renderStats(), ADMIN_MENU_KEYBOARD);
      return;
    }
    if (key === '/tickets' || key === 'admin_tickets') {
      await tg.sendMessage(chatId, await renderOpenTickets(), ADMIN_MENU_KEYBOARD);
      return;
    }
    if (key === '/security' || key === 'admin_security') {
      await tg.sendMessage(chatId, await renderSecurityAlerts(), ADMIN_MENU_KEYBOARD);
      return;
    }
    await tg.sendMessage(
      chatId,
      '🛡️ <b>مرحباً بك في بوت إدارة NexoraEdu</b>\n\n' +
        'الأوامر المتاحة:\n' +
        '• /stats — ملخص المنصة المباشر\n' +
        '• /tickets — تذاكر الدعم المفتوحة\n' +
        '• /security — التنبيهات الأمنية الحرجة والعالية',
      ADMIN_MENU_KEYBOARD
    );
  }

  async function handleUpdate(update) {
    if (!update || typeof update !== 'object') return;

    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId = cb.message?.chat?.id ?? cb.from?.id;
      if (chatId == null || !allowSet.has(String(chatId))) {
        await tg.answerCallbackQuery(cb.id, '⛔ غير مصرح لك.').catch(() => {});
        return;
      }
      await tg.answerCallbackQuery(cb.id).catch(() => {});
      await dispatchCommand(String(chatId), String(cb.data || 'menu'));
      return;
    }

    const msg = update.message;
    if (!msg || !msg.chat || msg.chat.id == null) return;
    const chatId = String(msg.chat.id);
    if (!allowSet.has(chatId)) {
      await tg.sendMessage(chatId, '⛔ هذا البوت مخصص لإدارة منصة NexoraEdu فقط.');
      return;
    }

    const text = typeof msg.text === 'string' ? msg.text.trim() : '';
    const cmd = text.split(/\s+/)[0]?.split('@')[0]?.toLowerCase() || '/start';
    await dispatchCommand(chatId, cmd);
  }

  return { handleUpdate };
}

module.exports = {
  ADMIN_PANEL_URL,
  METHOD_AR,
  parseAllowedChatIds,
  broadcastToAdmins,
  notifySupportTicket,
  notifySecurityLog,
  notifyNewTeacher,
  createAdminBotHandler,
  verifyWebhookSecret,
};
