'use strict';
const { initializeApp } = require('firebase-admin/app');
const PLAN = require('./plan');
const PLANS = require('./teacherPlans');
const { getFirestore, FieldValue, Timestamp } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const { onDocumentWritten, onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const { setGlobalOptions } = require('firebase-functions/v2');
const { onCall: rawOnCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineString, defineSecret } = require('firebase-functions/params');
const INBOX = require('./inbox');
const U = require('./usage');
const P = require('./portal');
const ENR = require('./enrollment');
const DASH = require('./dashboards');
const ACT = require('./activity');
const SESS = require('./sessions');
const B = require('./broadcast');
const T = require('./telegramApi');
const A = require('./adminTelegramBot');
const { allowAlert } = require('./alertThrottle');
const AUTO = require('./automations');
const RL = require('./rateLimit');
const { appCheckAllows } = require('./appCheckGate');
const REC = require('./recordSync');
const AE = require('./authEmails');
const ACTIVE = require('./activeStudents');
const PAID = require('./manualPayments');
const BILL = require('./billing');
const PRES = require('./lessonPresence');

const DATABASE_ID = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
const REGION = 'europe-west2'; // same location as the Firestore database
// Optional: BigQuery billing-export table (project.dataset.table) to show the REAL invoice instead of an estimate.
const BILLING_EXPORT_TABLE = defineString('BILLING_EXPORT_TABLE', { default: '' });

setGlobalOptions({ region: REGION, maxInstances: 10 });
initializeApp();
const db = getFirestore(DATABASE_ID);

/**
 * Every callable passes here first: a flood is refused before the function does any work, without touching the
 * database. The visitor limit is wide because a whole center, or a mobile network, can share one address.
 */
const CALLS_PER_ACCOUNT = 120;
const CALLS_PER_ADDRESS = 600;
function onCall(options, handler) {
  return rawOnCall(options, (request) => {
    const uid = request.auth?.uid;
    const wait = uid ? RL.takeLocal(`uid:${uid}`, CALLS_PER_ACCOUNT) : RL.takeLocal(`ip:${RL.clientIp(request.rawRequest)}`, CALLS_PER_ADDRESS);
    if (wait) throw new HttpsError('resource-exhausted', 'محاولات كثيرة، انتظر قليلاً');
    if (!appCheckAllows(request, process.env.K_SERVICE)) throw new HttpsError('unauthenticated', 'تعذر التحقق من الموقع. حدّث الصفحة وجرّب تاني.');
    return handler(request);
  });
}

const opts = (document) => ({ document, database: DATABASE_ID, region: REGION });

async function bumpTelemetry(teacherId, extra = {}) {
  if (!teacherId || typeof teacherId !== 'string') return;
  try {
    await db.collection('workspace_summaries').doc(teacherId).set(
      {
        teacherId,
        functionsCount: FieldValue.increment(1),
        ...extra,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  } catch {
    // Best-effort telemetry must never fail the primary trigger
  }
}

/** Owner broadcast -> Web Push to teachers / assistants (works even when the web app is closed). */
exports.broadcastOnMessageCreated = onDocumentCreated(
  { document: 'broadcast_messages/{messageId}', database: DATABASE_ID, region: REGION, timeoutSeconds: 300 },
  async (event) => {
    await B.handleBroadcast(db, event.data);
    const d = event.data?.data?.();
    if (d?.audience?.type === 'teacher' && d?.audience?.teacherUid) {
      await bumpTelemetry(d.audience.teacherUid);
    }
  }
);

/** Student created / edited (incl. phone change) / deleted. */
exports.portalOnStudentWritten = onDocumentWritten(opts('students/{studentId}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const studentId = event.params.studentId;
  // groups, memberships and this month's charge first: the cards below read them
  await ENR.reconcileStudent(db, studentId, before, after);
  await Promise.all([P.syncStudent(db, studentId, before, after), DASH.syncDashboard(db, studentId, before, after), ACT.followStudent(db, studentId, before, after)]);
  await bumpTelemetry((after || before)?.teacherId);
});

/** Attendance written by Android or web. */
exports.portalOnAttendanceWritten = onDocumentWritten(opts('attendance/{id}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = after || before;
  if (!ref) return;
  if ((await REC.followRecord(db, 'attendance', event.params.id, before, after)).skipped) return;
  await ACT.followAttendance(db, before, after);
  await ACTIVE.followAttendance(db, after);
  await bumpTelemetry(ref.teacherId);
});

/** Monthly subscription payment written by Android or web. */
exports.portalOnSubscriptionWritten = onDocumentWritten(opts('subscriptions/{id}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = after || before;
  if (!ref) return;
  if ((await REC.followRecord(db, 'subscriptions', event.params.id, before, after)).skipped) return;
  await bumpTelemetry(ref.teacherId);
});

/** Exam grade written by Android or web. */
exports.portalOnExamWritten = onDocumentWritten(opts('exam_results/{id}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const ref = after || before;
  if (!ref) return;
  if ((await REC.followRecord(db, 'exam_results', event.params.id, before, after)).skipped) return;
  await ACT.followExam(db, before, after);
  // an online exam counted when the student started it
  if (!event.params.id.startsWith('attempt_')) await ACTIVE.followExam(db, before, after);
  await bumpTelemetry(ref.teacherId);
});

const ALLOWED_ADMIN_ORIGINS = [
  'https://platform-admin.nexoraedu.app',
  'https://nexora-edu-admin.web.app',
  'https://nexora-edu-admin.firebaseapp.com',
  'http://localhost:5174',
  'http://127.0.0.1:5174',
];

/** Refuses the call once `key` passed `max` calls in the window. A limiter failure never blocks a real user. */
async function rateLimit(key, max, windowMs = 60_000) {
  const wait = await RL.take(db, key, max, windowMs).catch((e) => {
    console.error('rate limit check failed:', e?.code || 'unknown');
    return 0;
  });
  if (wait) throw new HttpsError('resource-exhausted', 'محاولات كثيرة، انتظر قليلاً');
}
/** Same for HTTP endpoints: false when over the limit. */
const withinLimit = (key, max) => rateLimit(key, max).then(() => true, () => false);

// ---- Online exams (student web portal: Firebase Auth session `request.auth.uid`, or legacy STUDENT code + phone, see onlineExam.js) ----
const EXAM = require('./onlineExam');
const PORTAL_ORIGINS = [
  'https://nexoraedu.app',
  'https://www.nexoraedu.app',
  'https://teachers.nexoraedu.app',
  'https://nexora-edu-app.web.app',
  'https://nexora-edu-app.firebaseapp.com',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:5175',
  'http://127.0.0.1:5175',
];
/** 60 calls a minute per student (account, or code on the older code + phone portal). */
const examRateLimit = (key) => rateLimit(`exam:${key}`, 60);
/** The code is typed by the caller, so a visitor is also counted by address: changing the code does not reset the count. */
async function studentRateLimit(request, prefix = '') {
  const uid = request.auth?.uid;
  if (!uid) await rateLimit(`student-ip:${RL.clientIp(request.rawRequest)}`, CALLS_PER_ADDRESS);
  await examRateLimit(prefix + (uid || String(request.data?.code ?? '').trim().toUpperCase().slice(0, 40) || 'anon'));
}
function examCall(handler) {
  return onCall({ region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS }, async (request) => {
    await studentRateLimit(request);
    try {
      return await handler(request);
    } catch (e) {
      if (e instanceof EXAM.ExamError) throw new HttpsError(e.code, e.message);
      throw e;
    }
  });
}

/** The code and phone are typed by a visitor, so every call that checks them shares one count: guessing is limited. */
async function codeRateLimit(request) {
  await rateLimit(`portal-ip:${RL.clientIp(request.rawRequest)}`, 60);
  await rateLimit(`portal-code:${String(request.data?.code ?? '').trim().toUpperCase().slice(0, 40)}`, 12);
}

const DEV = require('./deviceSessions');
exports.lookupStudentPortal = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    const code = typeof request.data?.code === 'string' ? request.data.code.trim().toUpperCase() : '';
    const phone = typeof request.data?.phone === 'string' ? request.data.phone : '';
    await codeRateLimit(request);
    // the page tries again by itself after a passing failure and says what the first one was
    const failed = String(request.data?.retryOf ?? '').replace(/[^a-z/-]/gi, '').slice(0, 40);
    if (failed) console.warn('lookupStudentPortal tried again after:', failed);
    try {
      const card = await P.lookupStudentPortal(db, code, phone);
      if (!card) throw new HttpsError('not-found', 'البيانات غير مطابقة');
      await DEV.logCodeEntry(db, card, code, DEV.originOf(request.rawRequest));
      return card;
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      console.error('lookupStudentPortal failed:', e?.message || 'unknown');
      throw new HttpsError('internal', 'تعذر إكمال التحقق');
    }
  }
);

exports.listStudentExams = examCall((r) => EXAM.listStudentExams(db, r.data, Date.now(), r.auth?.uid || null));
exports.startExamAttempt = examCall((r) => EXAM.startExamAttempt(db, r.data, Date.now(), r.auth?.uid || null));
exports.logExamViolation = examCall((r) => EXAM.logExamViolation(db, r.data, Date.now(), r.auth?.uid || null));
exports.saveExamAnswers = examCall((r) => EXAM.saveExamAnswers(db, r.data, Date.now(), r.auth?.uid || null));
exports.submitExamAttempt = examCall((r) => EXAM.submitExamAttempt(db, r.data, Date.now(), r.auth?.uid || null));
exports.approveExamAttempt = onCall({ region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'sign in required');
  try {
    return await EXAM.approveExamAttempt(db, request.auth.uid, request.data);
  } catch (e) {
    if (e instanceof EXAM.ExamError) throw new HttpsError(e.code, e.message);
    throw e;
  }
});
exports.publishExamResults = onCall({ region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'sign in required');
  try {
    return await EXAM.publishExamResults(db, request.auth.uid, request.data);
  } catch (e) {
    if (e instanceof EXAM.ExamError) throw new HttpsError(e.code, e.message);
    throw e;
  }
});
exports.reopenExamAttempt = onCall({ region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'sign in required');
  try {
    return await EXAM.reopenExamAttempt(db, request.auth.uid, request.data);
  } catch (e) {
    if (e instanceof EXAM.ExamError) throw new HttpsError(e.code, e.message);
    throw e;
  }
});

const STAFF = require('./staffClaims');
/** Assistant permissions changed: keep the file permissions in their sign-in token in step (used by storage.rules). */
exports.staffClaimsOnWritten = onDocumentWritten(opts('staff_access/{uid}'), async (event) => {
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  await STAFF.applyStaffClaims(getAuth(), event.params.uid, after);
});
/** Called by the app only after an upload was refused: covers accounts older than the trigger above. */
exports.refreshStaffClaims = onCall({ region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً.');
  const snap = await db.collection('staff_access').doc(uid).get();
  return STAFF.applyStaffClaims(getAuth(), uid, snap.exists ? snap.data() : null);
});

const GFORMS = require('./googleForms');
/** Teacher / active assistant imports questions from a Google Form (short-lived OAuth token, never stored). */
exports.importGoogleFormQuestions = onCall({ region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً.');
  try {
    return await GFORMS.importGoogleFormQuestions(db, request.auth.uid, request.data);
  } catch (e) {
    if (e instanceof GFORMS.GoogleFormError) throw new HttpsError(e.code, e.message);
    console.error('importGoogleFormQuestions failed:', e?.message || 'unknown');
    throw new HttpsError('internal', 'تعذر استيراد الأسئلة من Google Forms.');
  }
});

const checkUsageRateLimit = (uid) => withinLimit(`admin:${uid}`, 10);

/** Owner-only: Firestore usage (Cloud Monitoring) + cost estimate / real bill (BigQuery export, if configured). */
exports.platformUsage = onCall({ region: REGION, timeoutSeconds: 60, cors: ALLOWED_ADMIN_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError('permission-denied', 'owner only');
  }
  if (!(await checkUsageRateLimit(uid))) {
    throw new HttpsError('resource-exhausted', 'rate limit exceeded');
  }
  const [ownerSnap, userSnap, teamSnap] = await Promise.all([
    db.collection('platform_owners').doc(uid).get(),
    db.collection('users').doc(uid).get(),
    db.collection('admin_team').doc(uid).get(),
  ]);
  const isOwner = ownerSnap.exists || userSnap.data()?.accountMode === 'PLATFORM_OWNER';
  const isStatusStaff =
    teamSnap.exists &&
    teamSnap.data()?.active === true &&
    teamSnap.data()?.permissions?.canViewStatus === true;
  if (!isOwner && !isStatusStaff) {
    throw new HttpsError('permission-denied', 'owner only');
  }
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  try {
    return await U.collectUsage({
      request: U.googleRequest(),
      project,
      databaseId: DATABASE_ID,
      rates: request.data?.rates,
      billingTable: BILLING_EXPORT_TABLE.value(),
    });
  } catch (e) {
    const status = e?.response?.status || e?.code;
    const msg = e?.response?.data?.error?.message || e?.message || 'failed';
    throw new HttpsError(status === 403 || status === 401 ? 'permission-denied' : 'internal', String(msg).slice(0, 300));
  }
});

// Owner switch for the event-driven alerts (platform_automations/{planAlerts|supportAlerts}).
// A missing doc means ON, so behaviour is unchanged until the owner turns one off. Cached briefly to save reads.
const alertSwitchCache = new Map();
const alertEnabled = async (id) => {
  const hit = alertSwitchCache.get(id);
  if (hit && Date.now() - hit.at < 60_000) return hit.on;
  let on = true;
  try {
    const snap = await db.collection('platform_automations').doc(id).get();
    on = !(snap.exists && snap.data().enabled === false);
  } catch {
    on = true;
  }
  alertSwitchCache.set(id, { on, at: Date.now() });
  return on;
};

const adminAlertOpts = (document) => ({
  document,
  database: DATABASE_ID,
  region: REGION,
  secrets: ['ADMIN_TELEGRAM_BOT_TOKEN', 'ADMIN_TELEGRAM_CHAT_ID'],
});

const getAdminConfig = () => ({
  botToken: (process.env.ADMIN_TELEGRAM_BOT_TOKEN || '').trim(),
  allowedChatIds: A.parseAllowedChatIds(process.env.ADMIN_TELEGRAM_CHAT_ID || ''),
});

exports.adminAlertOnSupportTicket = onDocumentCreated(adminAlertOpts('support_tickets/{ticketId}'), async (event) => {
  try {
    const d = event.data?.data?.();
    if (!d) return;
    if (!(await alertEnabled('supportAlerts'))) return;
    if (!(await allowAlert(db, 'support', d.reporterUid))) return;
    await A.notifySupportTicket(d, getAdminConfig());
  } catch (err) {
    console.error('adminAlertOnSupportTicket error:', err?.message || 'unknown');
  }
});

exports.adminAlertOnSecurityLog = onDocumentCreated(adminAlertOpts('security_logs/{logId}'), async (event) => {
  try {
    const d = event.data?.data?.();
    if (!d) return;
    // only these severities are sent, so only they count against the cap
    if (d.severity !== 'HIGH' && d.severity !== 'CRITICAL') return;
    if (!(await allowAlert(db, 'security', d.actorUid))) return;
    await A.notifySecurityLog(d, getAdminConfig());
  } catch (err) {
    console.error('adminAlertOnSecurityLog error:', err?.message || 'unknown');
  }
});

exports.adminAlertOnNewTeacher = onDocumentCreated(adminAlertOpts('teacher_workspaces/{workspaceCode}'), async (event) => {
  try {
    const d = event.data?.data?.();
    if (!d) return;
    if (!(await allowAlert(db, 'teacher', d.ownerUid || d.createdByUid))) return;
    await A.notifyNewTeacher(d, getAdminConfig());
  } catch (err) {
    console.error('adminAlertOnNewTeacher error:', err?.message || 'unknown');
  }
});

exports.adminAlertOnPayoutRequest = onDocumentCreated(adminAlertOpts('payout_requests/{requestId}'), async (event) => {
  try {
    const d = event.data?.data?.();
    if (!d) return;
    if (!(await alertEnabled('marketplaceAlerts'))) return;
    if (!(await allowAlert(db, 'payout', d.teacherId))) return;
    await A.broadcastToAdmins({ ...getAdminConfig(), htmlText: AUTO.formatPayoutRequestAlert(d) });
  } catch (err) {
    console.error('adminAlertOnPayoutRequest error:', err?.message || 'unknown');
  }
});

exports.adminAlertOnCommissionCap = onDocumentUpdated(adminAlertOpts('public_teachers/{teacherId}'), async (event) => {
  try {
    const before = event.data?.before?.data?.();
    const after = event.data?.after?.data?.();
    if (!before || !after) return;
    const beforeDue = Number(before.offlineCommissionDue ?? 0);
    const afterDue = Number(after.offlineCommissionDue ?? 0);
    const cap = Number(after.offlineCommissionLimit ?? 300);
    let reason = null;
    if (before.commissionSuspended !== true && after.commissionSuspended === true) {
      reason = 'suspended';
    } else if (cap > 0 && beforeDue < cap * 0.8 && afterDue >= cap * 0.8 && after.commissionSuspended !== true) {
      reason = 'near_cap';
    }
    if (!reason) return;
    if (!(await alertEnabled('marketplaceAlerts'))) return;
    if (!(await allowAlert(db, 'commission', event.params.teacherId))) return;
    await A.broadcastToAdmins({
      ...getAdminConfig(),
      htmlText: AUTO.formatCommissionCapAlert({ ...after, teacherId: event.params.teacherId }, reason),
    });
  } catch (err) {
    console.error('adminAlertOnCommissionCap error:', err?.message || 'unknown');
  }
});

/** Super Admin Telegram Bot webhook: locked to ADMIN_TELEGRAM_CHAT_ID allowlist + ADMIN_TELEGRAM_WEBHOOK_SECRET. */
exports.adminTelegramWebhook = onRequest(
  {
    region: REGION,
    maxInstances: 10,
    secrets: ['ADMIN_TELEGRAM_BOT_TOKEN', 'ADMIN_TELEGRAM_CHAT_ID', 'ADMIN_TELEGRAM_WEBHOOK_SECRET'],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).send('Method Not Allowed');
      return;
    }
    const expectedSecret = (process.env.ADMIN_TELEGRAM_WEBHOOK_SECRET || '').trim();
    const receivedSecret = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    if (!T.verifyWebhookSecret(receivedSecret, expectedSecret)) {
      res.status(403).send('Forbidden');
      return;
    }
    const { botToken, allowedChatIds } = getAdminConfig();
    if (!botToken || allowedChatIds.size === 0) {
      res.status(500).send('Admin bot not configured');
      return;
    }
    try {
      const handler = A.createAdminBotHandler({ db, botToken, allowedChatIds });
      await handler.handleUpdate(req.body);
    } catch (err) {
      console.error('adminTelegramWebhook error:', err?.message || 'unknown');
    }
    res.status(200).json({ ok: true });
  }
);

// ---- Owner-controlled automations (settings live in platform_automations/{id}) ----
const autoDeps = () => {
  const project = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  const cfg = getAdminConfig();
  return {
    db,
    project,
    databaseId: DATABASE_ID,
    request: U.googleRequest(),
    usage: () =>
      U.collectUsage({ request: U.googleRequest(), project, databaseId: DATABASE_ID, billingTable: BILLING_EXPORT_TABLE.value() }),
    notify: (htmlText) => A.broadcastToAdmins({ ...cfg, htmlText }),
  };
};

/** Hourly: runs every automation whose switch is on and whose interval has passed. */
exports.automationsTick = onSchedule(
  { schedule: 'every 60 minutes', timeZone: 'Africa/Cairo', region: REGION, timeoutSeconds: 300, secrets: ['ADMIN_TELEGRAM_BOT_TOKEN', 'ADMIN_TELEGRAM_CHAT_ID'] },
  async () => {
    await AUTO.runDue(autoDeps());
  }
);

/** Owner or team member with canManageAutomations: run one automation now, whether or not its switch is on. */
exports.runAutomation = onCall(
  { region: REGION, timeoutSeconds: 120, cors: ALLOWED_ADMIN_ORIGINS, secrets: ['ADMIN_TELEGRAM_BOT_TOKEN', 'ADMIN_TELEGRAM_CHAT_ID'] },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('permission-denied', 'owner only');
    if (!(await checkUsageRateLimit(uid))) throw new HttpsError('resource-exhausted', 'rate limit exceeded');
    const [ownerSnap, userSnap, teamSnap] = await Promise.all([
      db.collection('platform_owners').doc(uid).get(),
      db.collection('users').doc(uid).get(),
      db.collection('admin_team').doc(uid).get(),
    ]);
    const isOwner = ownerSnap.exists || userSnap.data()?.accountMode === 'PLATFORM_OWNER';
    const isAutomationStaff = teamSnap.exists && teamSnap.data()?.active === true && teamSnap.data()?.permissions?.canManageAutomations === true;
    if (!isOwner && !isAutomationStaff) throw new HttpsError('permission-denied', 'owner only');
    const id = String(request.data?.id || '');
    if (!AUTO.IDS.includes(id)) throw new HttpsError('invalid-argument', 'unknown automation');
    // the backup runner applies the switch, so it must not be forced on when the switch is off
    const result = await AUTO.runOne(id, autoDeps(), { force: true });
    return { id, status: result.lastStatus, message: result.lastMessage, delivery: result.lastDelivery };
  }
);

// ---------------------------------------------------------------------------------------------
// Support inbox (admin web). Mail sent to the support address is pulled over IMAP; replies go out
// in the team's own mail program (this server sends no email). Needs the secret SUPPORT_IMAP_PASSWORD (a Gmail App Password).
// ---------------------------------------------------------------------------------------------

/** Every 10 minutes: pull new mail from the support mailbox into inbox_threads. */
exports.inboxSync = onSchedule(
  { schedule: 'every 10 minutes', region: REGION, timeoutSeconds: 120, memory: '512MiB', maxInstances: 1, secrets: ['SUPPORT_IMAP_PASSWORD'] },
  async () => {
    const { ImapFlow } = require('imapflow');
    const { simpleParser } = require('mailparser');
    const pass = (process.env.SUPPORT_IMAP_PASSWORD || '').replace(/\s+/g, '');
    if (!pass) throw new Error('SUPPORT_IMAP_PASSWORD is not set');
    const result = await INBOX.syncMailbox({
      db,
      fb: { FieldValue, Timestamp },
      createClient: () =>
        new ImapFlow({
          host: 'imap.gmail.com',
          port: 993,
          secure: true,
          auth: { user: INBOX.SUPPORT_ADDRESS, pass },
          logger: false,
        }),
      parse: (source) => simpleParser(source),
    });
    if (result.stored || result.failed) console.log('inboxSync', JSON.stringify(result));
  }
);

// ---- WhatsApp Cloud API (admin platform only; logic in whatsapp.js) ----
const WA = require('./whatsapp');
const ADMIN_CLAIMS = require('./adminClaims');
const WHATSAPP_TOKEN = defineSecret('WHATSAPP_TOKEN');
const WHATSAPP_VERIFY_TOKEN = defineSecret('WHATSAPP_VERIFY_TOKEN');
const WHATSAPP_PHONE_NUMBER_ID = defineSecret('WHATSAPP_PHONE_NUMBER_ID');
const WHATSAPP_APP_SECRET = defineSecret('WHATSAPP_APP_SECRET');
const waFb = { FieldValue, Timestamp };
const secretValue = (s) => String(s.value() || '').trim();

/** Meta calls this: GET once to verify the address, then a signed POST for every message and delivery state. */
exports.whatsappWebhook = onRequest(
  { region: REGION, timeoutSeconds: 60, secrets: [WHATSAPP_VERIFY_TOKEN, WHATSAPP_APP_SECRET, WHATSAPP_PHONE_NUMBER_ID] },
  async (req, res) => {
    if (req.method === 'GET') {
      const challenge = WA.verifyChallenge(req.query, secretValue(WHATSAPP_VERIFY_TOKEN));
      if (challenge === null) return void res.status(403).type('text/plain').send('Forbidden');
      await WA.markVerified(db, waFb).catch(() => {});
      return void res.status(200).type('text/plain').send(challenge);
    }
    if (req.method !== 'POST') return void res.status(405).type('text/plain').send('Method Not Allowed');
    if (!WA.verifySignature(req.rawBody, req.get('x-hub-signature-256'), secretValue(WHATSAPP_APP_SECRET))) {
      return void res.status(401).type('text/plain').send('Bad signature');
    }
    try {
      // Only small Firestore writes happen here; files are fetched by whatsappMediaOnCreated.
      await WA.handleWebhook(db, waFb, req.body, secretValue(WHATSAPP_PHONE_NUMBER_ID));
      res.status(200).send('OK');
    } catch (e) {
      console.error('whatsappWebhook failed:', e?.code || e?.name || 'unknown');
      res.status(500).send('Retry'); // Meta delivers it again; stored messages are not duplicated
    }
  }
);

/** A received message with a file: copy the file to Cloud Storage. */
exports.whatsappMediaOnCreated = onDocumentCreated(
  { ...opts('whatsapp_conversations/{phone}/messages/{messageId}'), timeoutSeconds: 300, memory: '512MiB', secrets: [WHATSAPP_TOKEN] },
  async (event) => {
    const message = event.data?.data();
    if (message?.mediaStatus !== 'pending' || !message.mediaId) return;
    const { getStorage } = require('firebase-admin/storage');
    await WA.saveMedia({ bucket: getStorage().bucket(), token: secretValue(WHATSAPP_TOKEN), ref: event.data.ref, phone: event.params.phone, message });
  }
);

/** The owner, or an active team member with the support permission. */
async function whatsappAgent(request) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً.');
  const agent = await INBOX.inboxActor(db, uid, [WA.SEND_PERMISSION]);
  if (!agent) throw new HttpsError('permission-denied', 'ليس لديك صلاحية لدردشات واتساب.');
  return agent;
}

exports.sendWhatsappMessage = onCall(
  { region: REGION, timeoutSeconds: 60, cors: ALLOWED_ADMIN_ORIGINS, secrets: [WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID] },
  async (request) => {
    const agent = await whatsappAgent(request);
    await rateLimit(`wa-send:${agent.uid}`, 20);
    try {
      return await WA.sendMessage(db, waFb, {
        data: request.data,
        uid: agent.uid,
        token: secretValue(WHATSAPP_TOKEN),
        phoneNumberId: secretValue(WHATSAPP_PHONE_NUMBER_ID),
      });
    } catch (e) {
      if (e instanceof WA.WhatsappError) throw new HttpsError(e.code, e.message, { graphCode: e.graphCode });
      console.error('sendWhatsappMessage failed:', e?.code || e?.name || 'unknown');
      throw new HttpsError('internal', 'تعذر إرسال الرسالة.');
    }
  }
);

/** Connection status and approved templates. Also gives this admin the token claim that opens whatsapp_media files. */
exports.getWhatsappStatus = onCall(
  { region: REGION, timeoutSeconds: 60, cors: ALLOWED_ADMIN_ORIGINS, secrets: [WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID] },
  async (request) => {
    const agent = await whatsappAgent(request);
    await rateLimit(`wa-status:${agent.uid}`, 15);
    const [status, claimsChanged] = await Promise.all([
      WA.readStatus(db, { token: secretValue(WHATSAPP_TOKEN), phoneNumberId: secretValue(WHATSAPP_PHONE_NUMBER_ID), fresh: request.data?.fresh === true }),
      WA.applyInboxClaim(getAuth(), agent.uid, true),
    ]);
    return { ...status, claimsChanged };
  }
);

/**
 * Team member saved, stopped or deleted: their file rights in the sign-in token follow (used by storage.rules).
 * One after the other in one function: both rewrite the same claims, so two triggers could undo each other.
 */
exports.whatsappAccessOnTeamWritten = onDocumentWritten(opts('admin_team/{uid}'), async (event) => {
  if (!(await INBOX.inboxActor(db, event.params.uid, [WA.SEND_PERMISSION]))) await WA.applyInboxClaim(getAuth(), event.params.uid, false);
  await ADMIN_CLAIMS.syncAdminClaims(db, getAuth(), event.params.uid);
});
exports.adminClaimsOnOwnerWritten = onDocumentWritten(opts('platform_owners/{uid}'), async (event) => {
  await ADMIN_CLAIMS.syncAdminClaims(db, getAuth(), event.params.uid);
});

// ---- Email verification for first-time sign-ups (teachers and students who register with email + password) ----
/** Students must confirm their address before they can enroll or claim an invite (Google accounts arrive verified). */
function requireVerifiedEmail(request) {
  if (AE.isEmailVerified(request.auth?.token)) return;
  throw new HttpsError(
    'failed-precondition',
    'فعّل بريدك الإلكتروني أولاً: افتح الرسالة التي وصلتك واضغط على رابط التفعيل.',
    { reason: 'email-not-verified' }
  );
}

/**
 * A turn to send one of the two Firebase emails (functions/authEmails.js): the site sends it with the Firebase SDK after this.
 * Asked by signed-out visitors too, so the answer is the same whether or not the address has an account.
 */
exports.claimAuthEmail = onCall(
  { region: REGION, timeoutSeconds: 15, cors: Array.from(new Set([...PORTAL_ORIGINS, ...ALLOWED_ADMIN_ORIGINS])) },
  async (request) => {
    await rateLimit(`auth-email-ip:${RL.clientIp(request.rawRequest)}`, 10);
    try {
      const turn = await AE.claimAuthEmail(db, getAuth(), { auth: request.auth, data: request.data || {} });
      if (!turn.alreadyVerified) {
        const portal = ['teacher', 'admin'].includes(request.data?.portal) ? request.data.portal : 'student';
        // a reset is asked for by someone signed out: what they typed is not written down
        if (request.data.type === 'verify') await DEV.logEvent(db, 'EMAIL_VERIFICATION_SENT', { uid: request.auth.uid, email: request.auth.token?.email, name: request.auth.token?.name, portal }, DEV.originOf(request.rawRequest));
        else await DEV.logEvent(db, 'PASSWORD_RESET_REQUESTED', { portal }, DEV.originOf(request.rawRequest));
      }
      return turn;
    } catch (e) {
      const known = new Set(['unauthenticated', 'invalid-argument', 'failed-precondition', 'resource-exhausted']);
      if (e?.code && known.has(e.code)) throw new HttpsError(e.code, e.message, e.details);
      console.error('claimAuthEmail error:', e?.message || 'unknown');
      throw new HttpsError('internal', 'تعذر الإرسال دلوقتي. جرّب تاني بعد شوية.');
    }
  }
);

/** The admin and teacher sites report a refused sign-in here: nobody is signed in, so they cannot write the log themselves. */
exports.reportLoginFailure = onCall(
  { region: REGION, timeoutSeconds: 15, cors: Array.from(new Set([...PORTAL_ORIGINS, ...ALLOWED_ADMIN_ORIGINS])) },
  async (request) => {
    await rateLimit(`login-fail-ip:${RL.clientIp(request.rawRequest)}`, 10);
    await rateLimit('login-fail-all', 200, 60 * 60_000); // nobody can fill the log
    const d = request.data || {};
    await DEV.logEvent(db, 'LOGIN_FAILED', { email: String(d.email || '').trim().toLowerCase().slice(0, 120), portal: d.portal }, DEV.originOf(request.rawRequest));
    return require('./authFailures').recordLoginFailure(db, d);
  }
);

/** What a signed-in browser reports for the security log; browsers cannot write the log themselves (functions/securityEvents.js). */
exports.reportSecurityEvent = onCall(
  { region: REGION, timeoutSeconds: 15, cors: Array.from(new Set([...PORTAL_ORIGINS, ...ALLOWED_ADMIN_ORIGINS])) },
  async (request) => {
    if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً.');
    await rateLimit(`sec-event:${request.auth.uid}`, 15, 10 * 60_000);
    await rateLimit('sec-event-all', 300, 60 * 60_000); // nobody can fill the log
    return require('./securityEvents').recordSecurityEvent(db, request.auth, request.data);
  }
);

/** After a temporary password was really changed: the account opens (functions/passwordChange.js). */
exports.confirmPasswordChanged = onCall(
  { region: REGION, timeoutSeconds: 15, cors: Array.from(new Set([...PORTAL_ORIGINS, ...ALLOWED_ADMIN_ORIGINS])) },
  async (request) => {
    try {
      return await require('./passwordChange').confirmPasswordChanged(db, getAuth(), request.auth?.uid);
    } catch (e) {
      if (['unauthenticated', 'not-found', 'failed-precondition'].includes(e?.code)) throw new HttpsError(e.code, e.message);
      console.error('confirmPasswordChanged error:', e?.code || 'unknown');
      throw new HttpsError('internal', 'كلمة المرور اتغيرت، بس تعذر فتح الحساب. جرّب تاني.');
    }
  }
);

/** The contact page of the student site: open to visitors, so it is limited per address and overall. */
exports.submitContactMessage = onCall(
  { region: REGION, timeoutSeconds: 15, cors: PORTAL_ORIGINS },
  async (request) => {
    await rateLimit(`contact-ip:${RL.clientIp(request.rawRequest)}`, 5, 60 * 60_000);
    await rateLimit('contact-all', 100, 60 * 60_000);
    try {
      return await require('./contact').createContactTicket(db, request.data || {});
    } catch (e) {
      if (e?.code === 'invalid-argument') throw new HttpsError('invalid-argument', e.message);
      console.error('submitContactMessage error:', e?.message || 'unknown');
      throw new HttpsError('internal', 'تعذر إرسال الرسالة حالياً.');
    }
  }
);

// ---- Marketplace (Web-First teacher directory, enrollment requests, flexible fee & payment gateway hook) ----
const MKT = require('./marketplace');
const PAY = require('./payments/provider');
const MARKETPLACE_ORIGINS = Array.from(new Set([...PORTAL_ORIGINS, ...ALLOWED_ADMIN_ORIGINS]));

function mapMktError(err) {
  const allowed = new Set([
    'unauthenticated',
    'permission-denied',
    'invalid-argument',
    'not-found',
    'already-exists',
    'failed-precondition',
    'resource-exhausted',
  ]);
  if (err?.code && allowed.has(err.code)) {
    return new HttpsError(err.code, err.message);
  }
  console.error('marketplace error', redactForLog(err?.code), redactForLog(err?.stack || err?.message));
  return new HttpsError('internal', 'حدث خطأ غير متوقع، حاول مرة أخرى');
}

/** Keeps public_offerings.teacherPublished synchronized whenever a teacher profile status changes. */
exports.marketplaceOnTeacherWritten = onDocumentWritten(opts('public_teachers/{teacherId}'), async (event) => {
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  const listingStatus = after ? after.listingStatus : 'HIDDEN';
  await MKT.syncTeacherOfferingsVisibility(db, { FieldValue }, event.params.teacherId, listingStatus);
});

/** Student submits a subscription request for a published offering (server computes fee & prevents spoofing). */
exports.submitEnrollmentRequest = onCall(
  { region: REGION, timeoutSeconds: 30, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    requireVerifiedEmail(request);
    await rateLimit(`enroll:${uid}`, 15, 60 * 60_000); // each request alerts a teacher
    try {
      return await MKT.submitEnrollmentRequest(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Student cancels their own pending enrollment request. */
exports.cancelEnrollmentRequest = onCall(
  { region: REGION, timeoutSeconds: 30, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await MKT.cancelEnrollmentRequest(db, { FieldValue }, uid, request.data?.requestId);
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Teacher / authorized assistant / owner approves a request & auto-onboards the student atomically. */
exports.approveEnrollmentRequest = onCall(
  { region: REGION, timeoutSeconds: 60, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await MKT.approveEnrollmentRequest(db, { FieldValue }, uid, request.data?.requestId, {
        teacherReply: request.data?.teacherReply,
        markPaidNow: request.data?.markPaidNow === true,
        monthKey: request.data?.monthKey,
        linkStudentId: request.data?.linkStudentId,
      });
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Teacher / authorized assistant / owner rejects a pending enrollment request. */
exports.rejectEnrollmentRequest = onCall(
  { region: REGION, timeoutSeconds: 30, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await MKT.rejectEnrollmentRequest(
        db,
        { FieldValue },
        uid,
        request.data?.requestId,
        request.data?.reason
      );
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Owner / billing admin updates commission collection status (UNPAID / COLLECTED / WAIVED). */
exports.updateEnrollmentCommission = onCall(
  { region: REGION, timeoutSeconds: 30, cors: ALLOWED_ADMIN_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await MKT.updateCommissionStatus(
        db,
        { FieldValue },
        uid,
        request.data?.requestId,
        request.data?.status
      );
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Teacher requests a payout of their available online Marketplace balance (atomic transaction). */
exports.requestTeacherPayout = onCall(
  { region: REGION, timeoutSeconds: 30, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await MKT.requestTeacherPayout(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Owner / billing admin marks a PENDING teacher payout as PAID or REJECTED. */
exports.processTeacherPayout = onCall(
  { region: REGION, timeoutSeconds: 30, cors: ALLOWED_ADMIN_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await MKT.processTeacherPayout(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** The JSON object of a webhook call; throws for anything else (null, a list, plain text). */
function webhookObject(body, rawBody) {
  const v = body && typeof body === 'object' ? body : JSON.parse(rawBody);
  if (!v || typeof v !== 'object' || Array.isArray(v) || Buffer.isBuffer(v)) throw new Error('not an object');
  return v;
}

const checkWebhookRateLimit = (req) => withinLimit(`webhook:${RL.clientIp(req)}`, 120);

/**
 * Payment gateway webhook (Paymob / Fawry / Kashier).
 * Enforces: POST-only, rate limit, constant-time HMAC signature verification,
 * exact amount/currency match, idempotency, and immutable `/payment_transactions` ledger.
 */
exports.marketplacePaymentWebhook = onRequest({ region: REGION, timeoutSeconds: 30 }, async (req, res) => {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
    return;
  }
  if (!(await checkWebhookRateLimit(req))) {
    res.status(429).json({ ok: false, error: 'RATE_LIMITED' });
    return;
  }
  const providerName = String(req.query?.provider || req.headers['x-payment-provider'] || 'MANUAL').toUpperCase();
  const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
  const verification = PAY.verifyWebhookSignature({
    providerName,
    headers: req.headers,
    rawBody,
  });
  if (!verification.valid) {
    const code = verification.reason === 'GATEWAY_NOT_CONFIGURED' ? 503 : 401;
    res.status(code).json({ ok: false, error: verification.reason });
    return;
  }
  let payload;
  try {
    payload = webhookObject(req.body, rawBody);
  } catch {
    res.status(400).json({ ok: false, error: 'INVALID_JSON' });
    return;
  }
  try {
    const result = await PAY.processVerifiedPaymentEvent(db, { FieldValue }, {
      provider: verification.provider,
      requestId: payload.merchantOrderId || payload.requestId,
      externalTxId: payload.transactionId || payload.externalTxId || payload.id,
      paidAmount: payload.amount ?? payload.paidAmount,
      currency: payload.currency || 'EGP',
      status: payload.status || (payload.success === true ? 'PAID' : 'FAILED'),
    });
    res.status(result.httpStatus || 200).json(result);
  } catch (e) {
    console.error('payment webhook error', redactForLog(e?.message));
    res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
  }
});

// ---- Online Lessons Phase 1 (YouTube / Jitsi / Zoom / Google Meet with gate + idempotent auto-attendance) ----
const LESSONS = require('./lessons');

/** Lists published lessons for a verified student's group WITHOUT exposing secret lesson URLs. */
exports.listStudentLessons = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    await studentRateLimit(request, 'lessons_list_');
    try {
      return await LESSONS.listStudentLessons(db, request.data || {}, Date.now(), request.auth?.uid || null);
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Verifies group, subscription, and LIVE timing window, logs idempotent attendance, then returns access URL/ID. */
exports.getLessonAccess = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    await studentRateLimit(request, 'lessons_access_');
    try {
      const access = await LESSONS.getLessonAccess(db, { FieldValue }, request.data || {}, Date.now(), request.auth?.uid || null);
      const { teacherId, studentId, studentName, lessonId, type } = access;
      await ACTIVE.track(db, { teacherId, studentId, studentName, type: type === 'LIVE' ? 'ONLINE_JOIN' : 'LESSON_VIEW', refId: lessonId });
      return access;
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** The open class page reports once a minute, and sends the check code. The ticket from getLessonAccess identifies it. */
const presenceCall = (handler) =>
  onCall({ region: REGION, timeoutSeconds: 20, cors: PORTAL_ORIGINS }, async (request) => {
    try {
      return await handler(request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  });
exports.lessonHeartbeat = presenceCall((data) => PRES.lessonHeartbeat(db, data));
exports.submitLessonCode = presenceCall((data) => PRES.submitLessonCode(db, data));

/** Registers a verified student's FCM Web Push token strictly scoped to their teacherId + groupName. */
exports.registerStudentPushToken = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    await studentRateLimit(request, 'lessons_push_');
    try {
      return await LESSONS.registerStudentPushToken(db, { FieldValue }, request.data || {}, request.auth?.uid || null);
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

// Group messages: shown on the student and parent pages, and sent to the devices that allowed notifications (functions/groupMessages.js)
const GROUP_MSG = require('./groupMessages');
exports.registerAccountPush = onCall({ region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  await rateLimit(`account-push:${uid}`, 20);
  try {
    return await GROUP_MSG.registerAccountPush(db, { FieldValue }, uid, request.data || {});
  } catch (e) {
    throw mapMktError(e);
  }
});
exports.groupMessageOnCreated = onDocumentCreated(opts('group_announcements/{messageId}'), async (event) => {
  if (!event.data) return;
  const { getMessaging } = require('firebase-admin/messaging');
  const r = await GROUP_MSG.notifyGroupMessage(db, { messaging: getMessaging() }, event.params.messageId, event.data.data());
  console.log('group message', event.params.messageId, JSON.stringify(r));
  // the portal card is written by the server, so a message shows on it without waiting for the teacher to open the app
  const message = event.data.data() || {};
  try {
    const cards = await P.refreshGroupCards(db, message.teacherId, message.groupName);
    console.log('portal cards after message', event.params.messageId, JSON.stringify(cards));
  } catch (e) {
    console.error('portal card refresh failed', event.params.messageId, e?.message);
  }
});

/** Teacher / authorized assistant / owner manually sends a live-lesson Web Push reminder to subscribed group students. */
exports.notifyLessonLive = onCall(
  { region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    const lessonId = String(request.data?.lessonId || '').trim();
    if (!lessonId) throw new HttpsError('invalid-argument', 'معرّف الحصة مطلوب');
    const lessonSnap = await db.collection('online_lessons').doc(lessonId).get();
    if (!lessonSnap.exists) throw new HttpsError('not-found', 'الحصة غير موجودة');
    const lesson = lessonSnap.data() || {};
    const [ownerSnap, staffSnap] = await Promise.all([
      db.collection('platform_owners').doc(uid).get(),
      db.collection('staff_access').doc(uid).get(),
    ]);
    const isOwner = ownerSnap.exists;
    const isTeacher = lesson.teacherId === uid;
    const isAuthorizedAssistant =
      staffSnap.exists &&
      staffSnap.data()?.active === true &&
      staffSnap.data()?.teacherId === lesson.teacherId &&
      require('./enrollment').managesLessons(staffSnap.data());
    if (!isOwner && !isTeacher && !isAuthorizedAssistant) {
      throw new HttpsError('permission-denied', 'غير مصرح لك بإرسال إشعار لهذه الحصة');
    }
    const locked = await PLAN.lockFor(db, lesson.teacherId);
    if (locked) throw new HttpsError('failed-precondition', locked);
    await rateLimit(`live-push:${lessonId}`, 3, 10 * 60_000); // each call reaches every phone in the group
    const { getMessaging } = require('firebase-admin/messaging');
    return LESSONS.sendLiveLessonNotifications(
      db,
      { FieldValue, messaging: getMessaging() },
      lessonId,
      lesson,
      { force: true }
    );
  }
);

/** Automatically sends scoped Web Push when a LIVE lesson is newly published (idempotent via liveNotifiedAt). */
exports.lessonOnWritten = onDocumentWritten(opts('online_lessons/{lessonId}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  if (!after || after.type !== 'LIVE' || after.isPublished !== true) return;
  const newlyPublished = !before || before.isPublished !== true;
  if (!newlyPublished || after.liveNotifiedAt) return;
  const { getMessaging } = require('firebase-admin/messaging');
  await LESSONS.sendLiveLessonNotifications(
    db,
    { FieldValue, messaging: getMessaging() },
    event.params.lessonId,
    after,
    { force: false }
  );
});

// ---- Jitsi rooms: the teacher runs their own room, students join as participants (docs/jitsi-rooms.md) ----
/**
 * May this signed-in person run the room for this teacher? The teacher screen shows «ابدأ البث» only when
 * the answer is yes. It is a convenience for the UI; `getTeacherLessonRoom` decides again on every call.
 */
exports.lessonRoomPermission = onCall({ region: REGION, timeoutSeconds: 20, cors: PORTAL_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  const lessonId = String(request.data?.lessonId || '').trim();
  const teacherId = String(request.data?.teacherId || '').trim();
  let lesson = { teacherId };
  if (lessonId) {
    const snap = await db.collection('online_lessons').doc(lessonId).get();
    if (!snap.exists) throw new HttpsError('not-found', 'الحصة غير موجودة');
    lesson = snap.data() || {};
  }
  if (!lesson.teacherId) throw new HttpsError('invalid-argument', 'المدرس مطلوب');
  const [staffSnap, ownerSnap] = await Promise.all([
    db.collection('staff_access').doc(uid).get(),
    db.collection('platform_owners').doc(uid).get(),
  ]);
  const role = JITSI.resolveRoomRole({
    uid,
    lesson,
    staff: staffSnap.exists ? staffSnap.data() : null,
    isOwner: ownerSnap.exists,
  });
  return { role, canModerate: JITSI.canModerateRoom(role) };
});

const JITSI = require('./jitsiRoom');

/**
 * The teacher's own room, with a moderator token when the platform signs them. The role is decided here,
 * from the lesson document, never by the browser: a student calling this gets permission-denied.
 */
exports.getTeacherLessonRoom = onCall({ region: REGION, timeoutSeconds: 20, cors: PORTAL_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  const lessonId = String(request.data?.lessonId || '').trim();
  if (!lessonId) throw new HttpsError('invalid-argument', 'معرّف الحصة مطلوب');
  await rateLimit(`lesson-room:${uid}`, 60);
  const snap = await db.collection('online_lessons').doc(lessonId).get();
  if (!snap.exists) throw new HttpsError('not-found', 'الحصة غير موجودة');
  const lesson = snap.data() || {};
  const [staffSnap, ownerSnap] = await Promise.all([
    db.collection('staff_access').doc(uid).get(),
    db.collection('platform_owners').doc(uid).get(),
  ]);
  const staff = staffSnap.exists ? staffSnap.data() : null;
  const role = JITSI.resolveRoomRole({ uid, lesson, staff, isOwner: ownerSnap.exists });
  if (!JITSI.canModerateRoom(role)) {
    throw new HttpsError('permission-denied', 'غير مصرح لك بإدارة غرفة هذه الحصة');
  }
  const locked = await PLAN.lockFor(db, lesson.teacherId);
  if (locked) throw new HttpsError('failed-precondition', locked);
  const profile = await db.collection('users').doc(lesson.teacherId).get().catch(() => null);
  const teacherName = profile?.exists ? String(profile.data()?.displayName || profile.data()?.name || '') : '';
  const room = JITSI.describeRoom(
    { id: lessonId, title: lesson.title },
    { role: 'TEACHER', displayName: teacherName || 'المدرس' }
  );
  return { ...room, lessonId, role, interface: JITSI.interfaceConfig('TEACHER') };
});

// ---- Google Meet for online lessons: one platform account, no teacher Google login (docs/google-meet-setup.md) ----
const MEET = require('./googleMeet');

const MEET_PROJECT = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'gen-lang-client-0125290990';
/** Google redirects the owner's browser here; the address must match the OAuth client exactly. */
const MEET_CALLBACK_URL = `https://${REGION}-${MEET_PROJECT}.cloudfunctions.net/meetOAuthCallback`;
const MEET_STAFF_ORIGINS = Array.from(new Set([...PORTAL_ORIGINS, ...ALLOWED_ADMIN_ORIGINS]));
const MEET_FAIL = {
  MEET_NOT_CONFIGURED: 'إعدادات جوجل ميت مش متسجلة على السيرفر بعد.',
  STATE_INVALID: 'الرابط انتهت صلاحيته أو مش من عندنا. ابدأ الربط من لوحة الإدارة من جديد.',
  NOT_OWNER: 'مالك المنصة فقط يقدر يربط الحساب.',
  NO_CODE: 'جوجل مرجّعش كود الموافقة. جرّب تاني.',
};

/** Service-account HTTP for Secret Manager: the same `request(url, {method, data})` shape usage.js uses. */
function meetServiceAccountRequest() {
  const { GoogleAuth } = require('google-auth-library');
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  return async (url, opts = {}) => {
    const client = await auth.getClient();
    const res = await client.request({ url, method: opts.method || 'GET', data: opts.data });
    return res.data;
  };
}

const meetService = MEET.createMeetService({
  secrets: MEET.createSecretStore({ projectId: MEET_PROJECT, request: meetServiceAccountRequest() }),
});

/** Is the platform's Meet account ready? Any signed-in staff member may ask; the account email is owner-only. */
exports.meetStatus = onCall({ region: REGION, timeoutSeconds: 20, cors: MEET_STAFF_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  try {
    const status = await MEET.meetStatus(db, meetService);
    const owner = await MEET.isPlatformOwner(db, uid);
    return {
      available: status.available,
      configured: status.configured,
      connected: status.connected,
      accountEmail: owner ? status.accountEmail : '',
      connectedAtMs: status.connectedAtMs,
      lastCheckedMs: status.lastCheckedMs,
      lastError: status.lastError,
      linkSource: status.linkSource,
    };
  } catch (e) {
    throw mapMktError(e);
  }
});

/** Creates the room and then the lesson: a lesson never exists without its link. Nothing is written if Google refuses. */
exports.createMeetLesson = onCall({ region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  await rateLimit(`meet-lesson:${uid}`, 20);
  try {
    return await MEET.createMeetLesson(db, { FieldValue, Timestamp }, meetService, request.data || {}, uid);
  } catch (e) {
    throw mapMktError(e);
  }
});

/** Adds a room to a lesson that has none (created before the account was connected, or a create that failed). */
exports.attachMeetLink = onCall({ region: REGION, timeoutSeconds: 60, cors: PORTAL_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  await rateLimit(`meet-attach:${uid}`, 20);
  try {
    return await MEET.attachMeetLink(db, { FieldValue }, meetService, request.data?.lessonId, uid, {
      force: request.data?.force === true,
    });
  } catch (e) {
    throw mapMktError(e);
  }
});

/** Owner: the consent link for the platform account. The state is signed, so only this start can finish. */
exports.meetOAuthStart = onCall({ region: REGION, timeoutSeconds: 20, cors: ALLOWED_ADMIN_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  await rateLimit(`meet-oauth-start:${uid}`, 10);
  try {
    return await MEET.startConnect({ db, meet: meetService, uid, redirectUri: MEET_CALLBACK_URL });
  } catch (e) {
    throw mapMktError(e);
  }
});

/** Google redirects the browser here once. The refresh token goes to Secret Manager, never to Firestore. */
exports.meetOAuthCallback = onRequest({ region: REGION, timeoutSeconds: 60 }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.status(405).type('html').send(MEET.renderResultPage({ ok: false, message: 'الطريقة غير مدعومة.' }));
    return;
  }
  const wait = await RL.take(db, `meet-oauth-cb:${RL.clientIp(req)}`, 30, 60_000).catch(() => 0);
  if (wait) {
    res.status(429).type('html').send(MEET.renderResultPage({ ok: false, message: 'محاولات كثيرة، جرّب بعد دقيقة.' }));
    return;
  }
  if (req.query.error) {
    res.status(400).type('html').send(
      MEET.renderResultPage({ ok: false, message: 'جوجل رفض الموافقة.', detail: String(req.query.error) })
    );
    return;
  }
  try {
    const result = await MEET.finishConnect({
      db,
      FieldValue,
      meet: meetService,
      code: String(req.query.code || ''),
      state: String(req.query.state || ''),
      redirectUri: MEET_CALLBACK_URL,
    });
    if (!result.ok) {
      res.status(400).type('html').send(MEET.renderResultPage({ ok: false, message: MEET_FAIL[result.error] || 'تعذر إتمام الربط.' }));
      return;
    }
    res.status(200).type('html').send(
      MEET.renderResultPage({
        ok: true,
        message: `الحساب ${result.email || ''} اتسجل. ارجع للوحة الإدارة واضغط «اختبر الاتصال» علشان نتأكد إن إنشاء الاجتماعات شغال.`,
      })
    );
  } catch (e) {
    console.error('meet oauth callback failed', redactForLog(e?.code || ''), redactForLog(e?.message || ''));
    res.status(500).type('html').send(MEET.renderResultPage({ ok: false, message: 'حصل خطأ أثناء الربط. جرّب تاني من لوحة الإدارة.' }));
  }
});

/** Owner: one real room, now. This is what makes "connected" mean "it works". */
exports.meetTestConnection = onCall({ region: REGION, timeoutSeconds: 60, cors: ALLOWED_ADMIN_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  if (!(await MEET.isPlatformOwner(db, uid))) throw new HttpsError('permission-denied', 'مالك المنصة فقط');
  await rateLimit(`meet-test:${uid}`, 10);
  try {
    return await MEET.testConnection({ db, FieldValue, meet: meetService });
  } catch (e) {
    await MEET.writeMeetAccount(db, { FieldValue }, { lastCheckedAt: new Date(), lastError: String(e?.message || '').slice(0, 300) }).catch(() => {});
    throw mapMktError(e);
  }
});

/** Owner: forget the stored refresh token (the Google grant itself stays until it is removed in the account). */
exports.meetDisconnect = onCall({ region: REGION, timeoutSeconds: 20, cors: ALLOWED_ADMIN_ORIGINS }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
  if (!(await MEET.isPlatformOwner(db, uid))) throw new HttpsError('permission-denied', 'مالك المنصة فقط');
  await rateLimit(`meet-off:${uid}`, 10);
  try {
    return await MEET.disconnect({ db, FieldValue, meet: meetService });
  } catch (e) {
    throw mapMktError(e);
  }
});

// ---- Hosted Checkout Payments & Monthly Subscriptions (EasyKash / Kashier) ----
const HOSTED = require('./payments/hostedCheckout');

/** Callable: verifies student & reads the group's price server-side, returns Hosted Checkout URL. */
exports.createPaymentSession = onCall(
  {
    region: REGION,
    timeoutSeconds: 30,
    cors: MARKETPLACE_ORIGINS,
    secrets: ['EASYKASH_API_KEY', 'EASYKASH_HMAC_SECRET', 'KASHIER_MERCHANT_ID', 'KASHIER_API_KEY'],
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await HOSTED.createPaymentSession(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** HTTP Webhook: verifies HMAC signature, atomically updates enrollment/dates/seats/wallet & creates immutable tx. */
exports.paymentWebhook = onRequest(
  {
    region: REGION,
    timeoutSeconds: 30,
    secrets: ['EASYKASH_API_KEY', 'EASYKASH_HMAC_SECRET', 'KASHIER_MERCHANT_ID', 'KASHIER_API_KEY'],
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
      return;
    }
    if (!(await checkWebhookRateLimit(req))) {
      res.status(429).json({ ok: false, error: 'RATE_LIMITED' });
      return;
    }
    const gatewayName = String(req.query?.gateway || req.headers['x-payment-gateway'] || '').trim();
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    const sig = HOSTED.verifyHostedWebhookSignature({
      gatewayName,
      headers: req.headers,
      rawBody,
    });
    if (!sig.valid) {
      const code = sig.reason === 'GATEWAY_NOT_CONFIGURED' ? 503 : 401;
      res.status(code).json({ ok: false, error: sig.reason });
      return;
    }
    let payload;
    try {
      payload = webhookObject(req.body, rawBody);
    } catch {
      res.status(400).json({ ok: false, error: 'INVALID_JSON' });
      return;
    }
    try {
      const result = await HOSTED.processHostedPaymentWebhook(db, { FieldValue, Timestamp }, {
        gatewayName: sig.gatewayName,
        referenceId: payload.referenceId || payload.merchantOrderId || payload.orderId,
        enrollmentId: payload.enrollmentId || payload.metadata?.enrollmentId,
        status: payload.status || (payload.success === true ? 'paid' : 'failed'),
        currency: payload.currency,
        paidAmount: payload.totalPaid ?? payload.amount ?? payload.paidAmount,
        externalTransactionId: payload.transactionId || payload.id,
        paidAt: payload.paidAt ? new Date(payload.paidAt) : new Date(),
      });
      res.status(result.httpStatus || 200).json(result);
    } catch (e) {
      console.error('paymentWebhook error', redactForLog(e?.message));
      res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  }
);

/** Scheduled daily at 00:00 Cairo time: marks paid enrollments past `endDate` as `expired`. */
exports.checkExpiredSubscriptions = onSchedule(
  { schedule: '0 0 * * *', timeZone: 'Africa/Cairo', region: REGION, timeoutSeconds: 300 },
  async () => {
    const res = await HOSTED.expireDueSubscriptions(db, { FieldValue, Timestamp }, new Date());
    console.log('checkExpiredSubscriptions', JSON.stringify(res));
  }
);

// ---- Teacher Wallet & Admin Payout Settlement ----
const WALLET = require('./payments/wallet');

// ---- Dedicated EasyKash Zero-Trust Checkout (/checkout) ----
const EASYKASH = require('./payments/easykash');
const { redactForLog } = require('./payments/cryptoUtils');

/**
 * Callable: Zero-Trust EasyKash checkout (server price, AES-256-GCM phone encryption, rate limit).
 * Not bound to Secret Manager yet: a deploy fails when a bound secret does not exist. docs/security-rollout.md has the
 * commands; after them add `secrets: ['EASYKASH_API_KEY', 'DATA_ENCRYPTION_KEY']` here. Refuses every call until then.
 */
exports.createEasyKashPayment = onCall(
  {
    region: REGION,
    timeoutSeconds: 30,
    cors: MARKETPLACE_ORIGINS,
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً.');
    try {
      return await EASYKASH.createEasyKashPayment(db, uid, request.data || {}, {
        apiKey: (process.env.EASYKASH_API_KEY || '').trim(),
        encryptionKey: (process.env.DATA_ENCRYPTION_KEY || '').trim(),
      });
    } catch (e) {
      if (e instanceof EASYKASH.EasyKashError) {
        throw new HttpsError(e.code, e.message);
      }
      console.error('createEasyKashPayment error:', redactForLog(e?.message));
      throw new HttpsError('internal', 'تعذر إنشاء طلب الدفع حالياً. حاول مرة أخرى.');
    }
  }
);

/**
 * HTTP Webhook: verifies HMAC-SHA256 with timingSafeEqual, creates immutable receipt & activates enrollment.
 * Not bound yet, like createEasyKashPayment: add `secrets: ['EASYKASH_SECRET_KEY']` once it exists. Answers 503 until then.
 */
exports.easyKashWebhook = onRequest(
  {
    region: REGION,
    timeoutSeconds: 30,
  },
  async (req, res) => {
    if (req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
      return;
    }
    if (!(await checkWebhookRateLimit(req))) {
      res.status(429).json({ ok: false, error: 'RATE_LIMITED' });
      return;
    }
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {});
    let body;
    try {
      body = webhookObject(req.body, rawBody);
    } catch {
      res.status(400).json({ ok: false, error: 'INVALID_JSON' });
      return;
    }
    try {
      const result = await EASYKASH.processEasyKashWebhook(db, { FieldValue }, {
        rawBody,
        headers: req.headers,
        body,
        secret: (process.env.EASYKASH_SECRET_KEY || '').trim(),
      });
      res.status(result.httpStatus || 200).json(result);
    } catch (e) {
      console.error('easyKashWebhook error:', redactForLog(e?.message));
      res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
    }
  }
);

/** Teacher requests payout of their available walletBalance (atomic transaction). */
exports.requestWalletPayout = onCall(
  { region: REGION, timeoutSeconds: 30, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await WALLET.requestWalletPayout(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Owner / billing admin confirms transfer and settles a teacher payout atomically. */
exports.settleTeacherPayout = onCall(
  { region: REGION, timeoutSeconds: 60, cors: ALLOWED_ADMIN_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await WALLET.settleTeacherPayout(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

// ---- Teacher Ratings & Reviews (`teachers/{teacherId}/reviews/{studentId}`) ----
const REVIEWS = require('./reviews');

/** Callable: subscribed student (paid or expired) creates/updates their single review for a teacher. */
exports.submitTeacherReview = onCall(
  { region: REGION, timeoutSeconds: 30, cors: MARKETPLACE_ORIGINS },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً');
    try {
      return await REVIEWS.submitTeacherReview(db, { FieldValue }, uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Trigger: atomically updates `averageRating`, `ratingsCount`, and `ratingsSum` on teachers & public_teachers. */
exports.onReviewWritten = onDocumentWritten(opts('teachers/{teacherId}/reviews/{studentId}'), async (event) => {
  const before = event.data?.before?.exists ? event.data.before.data() : null;
  const after = event.data?.after?.exists ? event.data.after.data() : null;
  await REVIEWS.applyReviewAggregate(db, { FieldValue }, event.params.teacherId, before, after);
});

// ---- Student One-Time Invite Links & Parent View-Only Magic Links ----
const MAGIC = require('./magicLinks');

/** A callable that maps module errors to their Arabic message. */
function accountCall(handler) {
  return onCall({ region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS }, async (request) => {
    if (request.auth?.uid) await examRateLimit(`account_${request.auth.uid}`);
    try {
      return await handler(request.auth?.uid, request.data || {}, request);
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      throw mapMktError(e);
    }
  });
}

// New teachers and their plans (teacherPlans.js): the server sets the trial, confirms, suspends and records payments.
exports.createTeacherWorkspace = accountCall((uid, data, request) => PLANS.createTeacherWorkspace(db, request.auth, data));
exports.verifyTeacher = accountCall((uid, data) => PLANS.verifyTeacher(db, uid, data));
exports.recordPlanPayment = accountCall((uid, data) => PLANS.recordPlanPayment(db, uid, data));

exports.createStudentInviteLink = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    try {
      return await MAGIC.createStudentInviteLink(db, { Timestamp }, request.auth?.uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

exports.redeemStudentInviteLink = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    if (request.auth?.uid) requireVerifiedEmail(request);
    try {
      return await MAGIC.redeemStudentInviteLink(db, { Timestamp }, request.auth?.uid, request.data || {}, request.auth?.token);
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

/** Parent invitation: the same one-time link, redeemed by a parent account. */
exports.createGuardianInviteLink = accountCall((uid, data) => MAGIC.createGuardianInviteLink(db, { Timestamp }, uid, data));
exports.redeemGuardianInviteLink = accountCall((uid, data, request) => {
  if (uid) requireVerifiedEmail(request);
  return MAGIC.redeemGuardianInviteLink(db, { Timestamp }, uid, data, request.auth?.token);
});
exports.unlinkStudentAccount = accountCall((uid, data) => MAGIC.unlinkAccount(db, { Timestamp }, uid, data));
/** Public: the holder of an invitation sees who invited whom before signing in. */
exports.previewInvite = accountCall(async (uid, data, request) => {
  await rateLimit(`invite-ip:${RL.clientIp(request.rawRequest)}`, 40);
  return MAGIC.previewInvite(db, uid, data);
});

// ---- Groups, monthly charges, full payments and the linked-account portal ----
exports.createGroup = accountCall((uid, data) => ENR.createGroup(db, uid, data));
exports.addStudentToGroup = accountCall((uid, data) => ENR.addStudentToGroup(db, uid, data));
exports.removeStudentFromGroup = accountCall((uid, data) => ENR.removeStudentFromGroup(db, uid, data));
exports.transferStudentGroup = accountCall((uid, data) => ENR.transferStudentGroup(db, uid, data));
exports.setStudentStatus = accountCall((uid, data) => ENR.setStudentStatus(db, uid, data));
exports.cancelSession = accountCall((uid, data) => SESS.cancelSession(db, uid, data));
exports.addExtraSession = accountCall((uid, data) => SESS.addExtraSession(db, uid, data));
exports.undoSessionChange = accountCall((uid, data) => SESS.undoSessionChange(db, uid, data));
exports.setMonthlyFee = accountCall((uid, data) => ENR.setMonthlyFee(db, uid, data));
exports.setChargeDiscount = accountCall((uid, data) => ENR.setChargeDiscount(db, uid, data));
exports.payCharge = accountCall((uid, data) => ENR.payCharge(db, uid, data));
exports.cancelPayment = accountCall((uid, data) => ENR.cancelPayment(db, uid, data));
exports.attendanceRoster = accountCall((uid, data) => require('./attendanceRoster').attendanceRoster(db, uid, data));
exports.getStudentAgenda = accountCall((uid, data) => DASH.getStudentAgenda(db, uid, data));

exports.removeStudent = accountCall((uid, data) => ENR.removeStudent(db, uid, data));
exports.generateLessonCode = accountCall((uid, data) => PRES.generateLessonCode(db, uid, data));
exports.overrideLessonAttendance = accountCall((uid, data) => PRES.overrideLessonAttendance(db, uid, data));

// ---- Direct payments to the teacher (receipt pictures), active students and the platform's monthly invoice ----
const pushDeps = () => ({ messaging: require('firebase-admin/messaging').getMessaging() });
exports.savePaymentSettings = accountCall((uid, data) => PAID.savePaymentSettings(db, uid, data));
exports.submitManualPayment = accountCall((uid, data) =>
  PAID.submitManualPayment(db, { ...pushDeps(), bucket: require('firebase-admin/storage').getStorage().bucket() }, uid, data)
);
/** Paying without an account, from the page opened with the student's code. */
const codeCall = (handler) => accountCall(async (_uid, data, request) => {
  await codeRateLimit(request);
  return handler(data);
});
exports.portalPaymentMethods = codeCall((data) => PAID.portalPaymentMethods(db, data));
exports.submitPortalReceipt = codeCall((data) =>
  PAID.submitPortalReceipt(db, { ...pushDeps(), bucket: require('firebase-admin/storage').getStorage().bucket() }, data)
);
exports.reviewManualPayment = accountCall((uid, data) => PAID.reviewManualPayment(db, uid, data));
exports.openBillingDispute = accountCall((uid, data) => BILL.openBillingDispute(db, uid, data));

/** The same for the admin site. */
const adminCall = (handler) =>
  onCall({ region: REGION, timeoutSeconds: 30, cors: ALLOWED_ADMIN_ORIGINS }, async (request) => {
    try {
      return await handler(request.auth?.uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  });
// Signed-in devices and the sign-in log (functions/deviceSessions.js)
exports.trackDeviceSession = onCall({ region: REGION, timeoutSeconds: 15, cors: MARKETPLACE_ORIGINS }, async (request) => {
  try {
    return await DEV.trackSession(db, request.auth, request.data || {}, request.rawRequest);
  } catch (e) {
    throw mapMktError(e);
  }
});
/** Gives the caller the file rights they already have: for owner and team accounts older than the triggers. */
exports.refreshAdminClaims = adminCall((uid) => {
  if (!uid) throw new HttpsError('unauthenticated', 'سجّل الدخول أولاً.');
  return ADMIN_CLAIMS.syncAdminClaims(db, getAuth(), uid);
});
/** Removes a team member with their sign-in account, so the same email can be added again later. */
exports.removeTeamMember = adminCall((uid, data) => ADMIN_CLAIMS.removeTeamMember(db, getAuth(), uid, data));
exports.endDeviceSession = adminCall((uid, data) => DEV.endSession(db, uid, data));
exports.endAccountSessions = adminCall((uid, data) => DEV.endAllSessions(db, getAuth(), uid, data));

// Storage sizes and cleanup, for the owner only (functions/storageCleanup.js). Reading a long file list takes a while.
const CLEAN = require('./storageCleanup');
const storageCall = (handler) =>
  onCall({ region: REGION, timeoutSeconds: 180, memory: '512MiB', cors: ALLOWED_ADMIN_ORIGINS }, async (request) => {
    try {
      return await handler(require('firebase-admin/storage').getStorage().bucket(), request.auth?.uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  });
exports.storageReport = storageCall((bucket, uid) => CLEAN.storageReport(db, bucket, uid));
exports.cleanStorage = storageCall((bucket, uid, data) => CLEAN.cleanStorage(db, bucket, uid, data));

exports.resolveBillingDispute = adminCall((uid, data) => BILL.resolveBillingDispute(db, uid, data));
exports.markInvoicePaid = adminCall((uid, data) => BILL.markInvoicePaid(db, uid, data));
exports.markBillingAlertSeen = adminCall((uid, data) => BILL.markBillingAlertSeen(db, uid, data));

/** Reminds about receipts waiting 12 hours, and confirms the ones the teacher left past the review window. */
exports.manualPaymentsTick = onSchedule(
  { schedule: '20 * * * *', timeZone: 'Africa/Cairo', region: REGION, timeoutSeconds: 300 },
  async () => {
    const r = await PAID.manualPaymentsTick(db, { ...pushDeps(), bucket: require('firebase-admin/storage').getStorage().bucket() });
    if (r.autoConfirmed || r.reminded || r.imagesDeleted || r.failed) console.log('manualPaymentsTick', JSON.stringify(r));
  }
);

/** 03:00 Cairo on the 1st: closes last month's active students and issues the platform's invoices. */
exports.closeBillingMonth = onSchedule(
  { schedule: '0 3 1 * *', timeZone: 'Africa/Cairo', region: REGION, timeoutSeconds: 540, memory: '512MiB', retryCount: 3 },
  async () => {
    console.log('closeBillingMonth', JSON.stringify(await BILL.closeMonth(db, pushDeps())));
  }
);

/** 00:15 Cairo on the 1st: one unpaid charge per active student of each teacher, whatever the number of groups. */
exports.issueMonthlyCharges = onSchedule(
  { schedule: '15 0 1 * *', timeZone: 'Africa/Cairo', region: REGION, timeoutSeconds: 540, memory: '512MiB', retryCount: 3 },
  async () => {
    console.log('issueMonthlyCharges', JSON.stringify(await ENR.issueMonthlyCharges(db)));
  }
);

exports.createParentMagicLink = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    try {
      return await MAGIC.createParentMagicLink(db, { Timestamp }, request.auth?.uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

exports.revokeParentMagicLink = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    try {
      return await MAGIC.revokeParentMagicLink(db, { Timestamp }, request.auth?.uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

exports.resolveParentMagicLink = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    const token = String(request.data?.token || '').trim();
    await rateLimit(`parent-ip:${RL.clientIp(request.rawRequest)}`, 60);
    await examRateLimit(`parent:${token.slice(0, 16)}`);
    const card = await MAGIC.resolveParentMagicLink(db, { token });
    if (!card) {
      throw new HttpsError('not-found', 'رابط المتابعة غير صالح أو تم إيقافه');
    }
    return card;
  }
);

// ---- Teacher Referral Program (+10 free-commission credits for both teachers) ----
const REFERRALS = require('./referrals');

exports.getMyReferralSummary = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    try {
      const origin = request.rawRequest?.headers?.origin || 'https://nexoraedu.app';
      return await REFERRALS.getOrCreateReferralSummary(db, { Timestamp }, request.auth?.uid, origin);
    } catch (e) {
      throw mapMktError(e);
    }
  }
);

exports.claimTeacherReferral = onCall(
  { region: REGION, timeoutSeconds: 30, cors: PORTAL_ORIGINS },
  async (request) => {
    try {
      return await REFERRALS.claimTeacherReferral(db, { FieldValue, Timestamp }, request.auth?.uid, request.data || {});
    } catch (e) {
      throw mapMktError(e);
    }
  }
);
