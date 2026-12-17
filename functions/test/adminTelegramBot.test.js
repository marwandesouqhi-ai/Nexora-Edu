'use strict';

const { test, before } = require('node:test');
const assert = require('node:assert');
const { initializeApp, getApps, getApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const A = require('../adminTelegramBot');

const DB_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
let db;

function makeMockFetch(sent) {
  return async (url, init) => {
    const method = url.split('/').pop();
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

test('parseAllowedChatIds handles single, comma/space lists, negative group IDs, and ignores invalid values', () => {
  assert.deepEqual([...A.parseAllowedChatIds('111111')], ['111111']);
  assert.deepEqual([...A.parseAllowedChatIds('111111, -100123456789  222222')], ['111111', '-100123456789', '222222']);
  assert.deepEqual([...A.parseAllowedChatIds('abc, 123abc, , 987654')], ['987654']);
  assert.equal(A.parseAllowedChatIds('').size, 0);
});

test('alert senders format plan requests, support tickets, new teachers, and filter security severity', async () => {
  const sent = [];
  const opts = {
    botToken: '999:ADMIN',
    allowedChatIds: A.parseAllowedChatIds('111111'),
    fetchImpl: makeMockFetch(sent),
  };

  await A.notifyPlanRequest(
    {
      teacherName: 'أ. طارق',
      workspaceCode: 'TCH-001',
      planName: 'Pro',
      amount: 250,
      currency: 'ج.م',
      method: 'INSTAPAY',
      reference: 'IP-8899',
      proofImage: 'data:image/png;base64,AAA',
    },
    opts
  );
  assert.ok(sent.at(-1).body.text.includes('أ. طارق'));
  assert.ok(sent.at(-1).body.text.includes('IP-8899'));
  assert.ok(sent.at(-1).body.text.includes('مرفق صورة إيصال'));
  assert.equal(sent.at(-1).body.reply_markup.inline_keyboard[0][0].url, A.ADMIN_PANEL_URL);

  await A.notifySupportTicket(
    {
      reporterName: 'أ. سلمى',
      reporterRole: 'TEACHER',
      reporterEmail: 'salma@example.com',
      reporterUid: 'uid-salma-1',
      affiliatedTeacherName: 'أ. هدى',
      affiliatedTeacherId: 'TCH-9',
      category: 'BILLING',
      subject: 'استفسار تفعيل الباقة',
      description: 'تم التحويل من 10 دقائق',
    },
    opts
  );
  assert.ok(sent.at(-1).body.text.includes('استفسار تفعيل الباقة'));
  assert.ok(sent.at(-1).body.text.includes('salma@example.com'));
  assert.ok(sent.at(-1).body.text.includes('uid-salma-1'));
  assert.ok(sent.at(-1).body.text.includes('TCH-9'));

  await A.notifyNewTeacher(
    {
      teacherName: 'أ. عمر',
      subject: 'أحياء',
      educationalStage: 'ثانوي',
      teacherPhone: '01000001111',
      planName: 'Starter',
      workspaceCode: 'TCH-NEW',
    },
    opts
  );
  assert.ok(sent.at(-1).body.text.includes('TCH-NEW'));

  const lowRes = await A.notifySecurityLog({ severity: 'LOW', eventType: 'LOGIN_FAILED' }, opts);
  assert.equal(lowRes.skipped, true);
  const medRes = await A.notifySecurityLog({ severity: 'MEDIUM', eventType: 'OPERATION_FAILED' }, opts);
  assert.equal(medRes.skipped, true);

  await A.notifySecurityLog(
    {
      severity: 'CRITICAL',
      eventType: 'PRIVILEGE_ESCALATION_ATTEMPT',
      portal: 'teacher',
      action: 'تعديل الصلاحية',
      details: 'محاولة غير مصرح بها',
      actorEmail: 'attacker@example.com',
      path: '/teacher',
    },
    opts
  );
  assert.ok(sent.at(-1).body.text.includes('🔴 CRITICAL'));
  assert.ok(sent.at(-1).body.text.includes('PRIVILEGE_ESCALATION_ATTEMPT'));
});

test('createAdminBotHandler enforces allowlist strictly and serves stats/requests/tickets/security for admin', async () => {
  await db.collection('teacher_workspaces').doc('WS_ADM_1').set({
    teacherName: 'أ. خالد',
    subject: 'رياضيات',
    planId: 'pro-monthly',
  });
  await db.collection('plan_requests').doc('REQ_ADM_1').set({
    teacherId: 'T_ADM_1',
    teacherName: 'أ. خالد',
    planId: 'pro-monthly',
    planName: 'Pro (شهري)',
    amount: 250,
    currency: 'ج.م',
    method: 'VODAFONE_CASH',
    reference: 'VF-7788',
    status: 'PENDING',
    createdAt: 1700000001000,
  });
  await db.collection('support_tickets').doc('TCK_ADM_1').set({
    reporterName: 'أ. ندى',
    category: 'TECHNICAL',
    subject: 'مشكلة في طباعة الكارت',
    status: 'OPEN',
    createdAt: 1700000002000,
  });
  await db.collection('security_logs').doc('SEC_ADM_HIGH').set({
    severity: 'HIGH',
    eventType: 'UNAUTHORIZED_ADMIN_ACCESS',
    action: 'دخول مرفوض',
    details: 'حساب غير مصرح حاول فتح لوحة الإدارة',
    resolved: false,
    createdAt: 1700000003000,
  });
  await db.collection('security_logs').doc('SEC_ADM_LOW').set({
    severity: 'LOW',
    eventType: 'PORTAL_LOOKUP_FAILED',
    action: 'كود خطأ',
    details: 'غير مهم',
    resolved: false,
    createdAt: 1700000004000,
  });

  const sent = [];
  const handler = A.createAdminBotHandler({
    db,
    botToken: '999:ADMIN',
    allowedChatIds: A.parseAllowedChatIds('111111'),
    fetchImpl: makeMockFetch(sent),
  });

  // Unauthorized user blocked across all commands and callbacks with zero data leak
  for (const text of ['/stats', '/requests', '/tickets', '/security']) {
    await handler.handleUpdate({ message: { chat: { id: 999999 }, from: { id: 999999 }, text } });
    const reply = sent.at(-1).body.text;
    assert.ok(reply.includes('مخصص لإدارة'));
    assert.equal(reply.includes('VF-7788'), false);
    assert.equal(reply.includes('مشكلة في طباعة الكارت'), false);
    assert.equal(reply.includes('UNAUTHORIZED_ADMIN_ACCESS'), false);
  }
  await handler.handleUpdate({
    callback_query: { id: 'cb_unauth', message: { chat: { id: 999999 } }, from: { id: 999999 }, data: 'admin_stats' },
  });
  assert.equal(sent.at(-1).method, 'answerCallbackQuery');
  assert.ok(sent.at(-1).body.text.includes('غير مصرح'));

  // Authorized admin chat gets exact stats, requests, tickets, and high/critical security alerts
  await handler.handleUpdate({ message: { chat: { id: 111111 }, from: { id: 111111 }, text: '/stats' } });
  const statsMsg = sent.at(-1).body.text;
  assert.ok(statsMsg.includes('إجمالي المدرسين'));
  assert.ok(statsMsg.includes('طلبات ترقية قيد المراجعة'));
  assert.ok(statsMsg.includes('تنبيهات أمنية عالية غير محلولة:</b> 1'));

  await handler.handleUpdate({ message: { chat: { id: 111111 }, from: { id: 111111 }, text: '/requests' } });
  assert.ok(sent.at(-1).body.text.includes('VF-7788'));

  await handler.handleUpdate({ message: { chat: { id: 111111 }, from: { id: 111111 }, text: '/tickets' } });
  assert.ok(sent.at(-1).body.text.includes('مشكلة في طباعة الكارت'));

  await handler.handleUpdate({ message: { chat: { id: 111111 }, from: { id: 111111 }, text: '/security' } });
  const secMsg = sent.at(-1).body.text;
  assert.ok(secMsg.includes('UNAUTHORIZED_ADMIN_ACCESS'));
  assert.equal(secMsg.includes('PORTAL_LOOKUP_FAILED'), false);
});
