'use strict';

/**
 * Owner-controlled automations. Each one has a settings document in platform_automations/{id}
 * (enabled, intervalHours, config) that only the platform owner can edit from the admin panel.
 * This module only reads those settings and writes back the result of each run.
 *
 * Nothing runs until the owner turns it on, except the backup reconcile that keeps the Firestore
 * backup schedule in line with its switch.
 */

const { escapeHtml } = require('./telegramApi');
const EXAM = require('./onlineExam');
const { allDocs } = require('./paging');

// A run must always settle: the admin panel's "run now" waits on it, and a run that never records leaves the panel
// spinning. The budget stays under the callable's 120s timeout so the result is written before the client gives up.
const RUN_BUDGET_MS = 90 * 1000;
const NOTIFY_BUDGET_MS = 15 * 1000;
function withTimeout(promise, ms, message) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const DEFAULTS = {
  security: { enabled: false, intervalHours: 24, config: { failedLoginsPerDay: 30, notifyWhenQuiet: false } },
  backup: { enabled: false, intervalHours: 24, config: { retentionDays: 7 } },
  monitoring: { enabled: false, intervalHours: 6, config: { readsPerDay: 40000, writesPerDay: 16000, cooldownHours: 12 } },
  digest: { enabled: false, intervalHours: 24, config: { lookbackDays: 7, expiringWithinDays: 7 } },
  planExpiry: { enabled: false, intervalHours: 24, config: { remindWithinDays: 7, graceDays: 3, autoDowngrade: false } },
  examAutoFinalize: { enabled: false, intervalHours: 1, config: { autoPublishAfterClose: true, lookbackDays: 7 } },
};
const IDS = Object.keys(DEFAULTS);
// Event-driven alerts: they only have an on/off switch and are never run by the scheduler or "run now".
const EVENT_IDS = ['planAlerts', 'supportAlerts', 'marketplaceAlerts'];

const num = (v, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const millis = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : typeof ts === 'number' ? ts : 0);

/** An automation is due when it is on and its interval has passed since the last run. */
function isDue(settings, now = Date.now()) {
  if (!settings || settings.enabled !== true) return false;
  const every = num(settings.intervalHours, 24, 1, 24 * 30) * HOUR;
  const last = millis(settings.lastRunAt);
  // a small slack so an hourly tick never misses a run by a few seconds
  return !last || now - last >= every - 5 * 60 * 1000;
}

async function runSecurity({ db, settings, now = Date.now() }) {
  const cfg = { ...DEFAULTS.security.config, ...(settings.config || {}) };
  const limit = num(cfg.failedLoginsPerDay, 30, 1, 100000);
  const since = new Date(now - DAY);
  const snap = await db.collection('security_logs').where('createdAt', '>=', since).limit(1000).get();
  const byType = {};
  let critical = 0;
  for (const d of snap.docs) {
    const x = d.data() || {};
    byType[x.eventType || 'UNKNOWN'] = (byType[x.eventType || 'UNKNOWN'] || 0) + 1;
    if (x.severity === 'CRITICAL' || x.eventType === 'PRIVILEGE_ESCALATION_ATTEMPT') critical += 1;
  }
  const failed = (byType.LOGIN_FAILED || 0) + (byType.LOGIN_RATE_LIMITED || 0);
  const findings = [];
  if (failed >= limit) findings.push(`محاولات دخول فاشلة: ${failed} في آخر 24 ساعة (الحد ${limit})`);
  if (critical > 0) findings.push(`أحداث حرجة أو محاولات رفع صلاحيات: ${critical}`);
  if ((byType.UNAUTHORIZED_ADMIN_ACCESS || 0) > 0) findings.push(`محاولات دخول غير مصرّح للوحة الإدارة: ${byType.UNAUTHORIZED_ADMIN_ACCESS}`);
  const truncated = snap.size >= 1000;
  const message = findings.length
    ? findings.join(' — ')
    : `لا توجد مؤشرات خطر. ${snap.size}${truncated ? '+' : ''} حدث في آخر 24 ساعة.`;
  return {
    status: findings.length ? 'alert' : 'ok',
    message,
    alert: findings.length
      ? ['🛡️ <b>فحص الأمان الدوري — NexoraEdu</b>', '', ...findings.map((f) => `• ${escapeHtml(f)}`)].join('\n')
      : cfg.notifyWhenQuiet === true
        ? '🛡️ <b>فحص الأمان الدوري</b>\nلا توجد مؤشرات خطر في آخر 24 ساعة.'
        : null,
  };
}

const TITLES = {
  security: 'فحص الأمان',
  backup: 'النسخ الاحتياطي',
  monitoring: 'مراقبة الاستهلاك',
  digest: 'الملخص الدوري',
  planExpiry: 'انتهاء الباقات',
  examAutoFinalize: 'إغلاق ونشر الامتحانات',
};

const backupBase = (project, databaseId) =>
  `https://firestore.googleapis.com/v1/projects/${project}/databases/${databaseId}/backupSchedules`;

/** Creates or removes the daily Firestore backup schedule so it matches the switch. */
async function runBackup({ settings, request, project, databaseId }) {
  const cfg = { ...DEFAULTS.backup.config, ...(settings.config || {}) };
  const retentionDays = num(cfg.retentionDays, 7, 1, 98);
  const listed = await request(backupBase(project, databaseId));
  const existing = (listed.backupSchedules || []).filter((s) => s.dailyRecurrence);
  if (settings.enabled === true) {
    const wanted = `${retentionDays * 86400}s`;
    const current = existing.find((s) => s.retention === wanted);
    if (current) return { status: 'ok', message: `جدول النسخ الاحتياطي اليومي يعمل، والاحتفاظ ${retentionDays} يوم.`, alert: null };
    for (const s of existing) await request(`https://firestore.googleapis.com/v1/${s.name}`, { method: 'DELETE' });
    await request(backupBase(project, databaseId), { method: 'POST', data: { retention: wanted, dailyRecurrence: {} } });
    return { status: 'ok', message: `تم إنشاء جدول نسخ احتياطي يومي بالاحتفاظ ${retentionDays} يوم.`, alert: null };
  }
  for (const s of existing) await request(`https://firestore.googleapis.com/v1/${s.name}`, { method: 'DELETE' });
  return {
    status: 'ok',
    message: existing.length ? 'تم إيقاف جدول النسخ الاحتياطي. النسخ الموجودة تنتهي بانتهاء مدة الاحتفاظ.' : 'النسخ الاحتياطي متوقف.',
    alert: null,
  };
}

async function runMonitoring({ settings, usage, now = Date.now() }) {
  const cfg = { ...DEFAULTS.monitoring.config, ...(settings.config || {}) };
  const readsMax = num(cfg.readsPerDay, 40000, 1);
  const writesMax = num(cfg.writesPerDay, 16000, 1);
  const { reads = 0, writes = 0 } = (await usage()).today || {};
  const over = [];
  if (reads >= readsMax) over.push(`القراءات اليوم ${reads.toLocaleString('en')} (الحد ${readsMax.toLocaleString('en')})`);
  if (writes >= writesMax) over.push(`الكتابات اليوم ${writes.toLocaleString('en')} (الحد ${writesMax.toLocaleString('en')})`);
  const message = over.length
    ? over.join(' — ')
    : `الاستهلاك طبيعي: ${reads.toLocaleString('en')} قراءة و${writes.toLocaleString('en')} كتابة اليوم.`;
  // do not repeat the same alert every few hours
  const cooldown = num(cfg.cooldownHours, 12, 1, 168) * HOUR;
  const recentlyAlerted = settings.lastAlertAt && now - millis(settings.lastAlertAt) < cooldown;
  return {
    status: over.length ? 'alert' : 'ok',
    message,
    alert:
      over.length && !recentlyAlerted
        ? ['📈 <b>تنبيه استهلاك Firestore — NexoraEdu</b>', '', ...over.map((o) => `• ${escapeHtml(o)}`)].join('\n')
        : null,
    alerted: over.length > 0 && !recentlyAlerted,
    // checked often so a breach is caught fast, but the plain status line goes out once a day
    statusEveryMs: 24 * HOUR,
  };
}

async function runDigest({ db, settings, now = Date.now() }) {
  const cfg = { ...DEFAULTS.digest.config, ...(settings.config || {}) };
  const lookback = num(cfg.lookbackDays, 7, 1, 90);
  const expiring = num(cfg.expiringWithinDays, 7, 1, 90);
  const from = new Date(now - lookback * DAY);
  const soon = new Date(now + expiring * DAY);
  const counted = (q) => q.count().get().then((s) => s.data().count);
  const [teachers, newTeachers, students, pending, tickets, expiringPlans] = await Promise.all([
    counted(db.collection('teacher_workspaces')),
    counted(db.collection('teacher_workspaces').where('createdAt', '>=', from)),
    counted(db.collection('students')),
    counted(db.collection('plan_requests').where('status', '==', 'PENDING')),
    counted(db.collection('support_tickets').where('status', '==', 'OPEN')),
    counted(db.collection('teacher_workspaces').where('planExpiresAt', '>=', new Date(now)).where('planExpiresAt', '<=', soon)),
  ]);
  const lines = [
    `🗞️ <b>ملخص المنصة — آخر ${lookback} يوم</b>`,
    '',
    `👨‍🏫 إجمالي المدرسين: ${teachers} (جدد: ${newTeachers})`,
    `🎓 إجمالي الطلاب: ${students}`,
    `💳 طلبات ترقية قيد المراجعة: ${pending}`,
    `🎫 تذاكر دعم مفتوحة: ${tickets}`,
    `⏳ باقات تنتهي خلال ${expiring} يوم: ${expiringPlans}`,
  ];
  return {
    status: 'ok',
    message: `مدرسين ${teachers} (+${newTeachers}) • طلاب ${students} • طلبات ${pending} • تذاكر ${tickets} • باقات تنتهي ${expiringPlans}`,
    alert: lines.join('\n'),
  };
}

async function runPlanExpiry({ db, settings, now = Date.now() }) {
  const cfg = { ...DEFAULTS.planExpiry.config, ...(settings.config || {}) };
  const remindDays = num(cfg.remindWithinDays, 7, 1, 60);
  const graceDays = num(cfg.graceDays, 3, 0, 30);
  const autoDowngrade = cfg.autoDowngrade === true;
  const horizon = new Date(now + remindDays * DAY);
  const snap = await db.collection('teacher_workspaces').where('planExpiresAt', '<=', horizon).limit(500).get();

  const expiringSoon = [];
  const inGrace = [];
  const pastGrace = [];

  for (const doc of snap.docs) {
    const d = doc.data() || {};
    const tier = String(d.planTier || 'FREE').toUpperCase();
    if (tier === 'FREE') continue;
    const expMs = millis(d.planExpiresAt);
    if (!expMs) continue;
    const label = escapeHtml(String(d.teacherName || d.ownerName || d.workspaceCode || doc.id || 'مدرس'));
    const entry = { doc, data: d, label, tier };
    if (expMs > now) {
      expiringSoon.push(entry);
    } else if (now - expMs < graceDays * DAY) {
      inGrace.push(entry);
    } else {
      pastGrace.push(entry);
    }
  }

  let downgraded = 0;
  if (autoDowngrade && pastGrace.length > 0) {
    for (const item of pastGrace) {
      if (item.doc.ref && typeof item.doc.ref.set === 'function') {
        await item.doc.ref.set({ planTier: 'FREE', planDowngradedAt: new Date(now), updatedAt: new Date(now) }, { merge: true });
        downgraded += 1;
      }
      if (item.data.ownerUid && typeof db.collection === 'function') {
        await db.collection('users').doc(item.data.ownerUid).set({ planTier: 'FREE', updatedAt: new Date(now) }, { merge: true });
      }
    }
  }

  const total = expiringSoon.length + inGrace.length + pastGrace.length;
  const message =
    total === 0
      ? `لا توجد باقات مدفوعة تنتهي خلال ${remindDays} يوم.`
      : `تنتهي قريبًا: ${expiringSoon.length} • في السماح: ${inGrace.length} • متجاوزة: ${pastGrace.length}${autoDowngrade ? ` (تم تحويل ${downgraded} لـ FREE)` : ''}`;

  const sample = (arr) => arr.slice(0, 8).map((x) => `${x.label} (${escapeHtml(x.tier)})`).join('، ');
  const alertLines = ['⏳ <b>متابعة انتهاء الباقات — NexoraEdu</b>', ''];
  if (expiringSoon.length) alertLines.push(`• تنتهي خلال ${remindDays} يوم (${expiringSoon.length}): ${sample(expiringSoon)}`);
  if (inGrace.length) alertLines.push(`• في فترة السماح (${inGrace.length}): ${sample(inGrace)}`);
  if (pastGrace.length) {
    alertLines.push(
      `• متجاوزة فترة السماح (${pastGrace.length})${autoDowngrade ? ` — تم التحويل لـ FREE: ${downgraded}` : ''}: ${sample(pastGrace)}`
    );
  }

  return {
    status: total > 0 ? 'alert' : 'ok',
    message,
    alert: total > 0 ? alertLines.join('\n') : null,
  };
}

function formatPayoutRequestAlert(d = {}) {
  const teacher = escapeHtml(String(d.teacherName || d.teacherId || 'مدرس'));
  const gross = Number(d.grossAmount ?? d.amount ?? 0).toFixed(2);
  const offset = Number(d.offlineOffsetAmount ?? 0);
  const net = Number(d.netAmount ?? d.amount ?? 0).toFixed(2);
  const method = escapeHtml(String(d.method || d.payoutMethod || 'غير محدد'));
  const lines = [
    '💸 <b>طلب سحب أرباح جديد — NexoraEdu</b>',
    '',
    `👨‍🏫 المدرس: ${teacher}`,
    `💰 المبلغ المطلوب: ${net} ج.م`,
  ];
  if (offset > 0) lines.push(`⚖️ خصم عمولة كاش تلقائي: ${offset.toFixed(2)} ج.م (من ${gross} ج.م)`);
  lines.push(`🏦 الوسيلة: ${method}`);
  return lines.join('\n');
}

function formatCommissionCapAlert(d = {}, reason = 'near_cap') {
  const teacher = escapeHtml(String(d.displayName || d.teacherName || d.teacherId || 'مدرس'));
  const due = Number(d.offlineCommissionDue ?? 0).toFixed(2);
  const cap = Number(d.offlineCommissionLimit ?? 300).toFixed(2);
  const header =
    reason === 'suspended'
      ? '⛔ <b>إيقاف مؤقت بسبب عمولة الكاش — NexoraEdu</b>'
      : '⚠️ <b>مدرس اقترب من حد عمولة الكاش — NexoraEdu</b>';
  return [
    header,
    '',
    `👨‍🏫 المدرس: ${teacher}`,
    `💵 المستحق الحالي: ${due} ج.م / الحد: ${cap} ج.م`,
    reason === 'suspended'
      ? 'تم إيقاف قبول اشتراكات جديدة وإخفاء المدرس مؤقتًا من الدليل حتى السداد.'
      : 'وصل المدرس إلى 80% أو أكثر من حد المديونية النقدية.',
  ].join('\n');
}

async function runExamAutoFinalize({ db, settings, now = Date.now() }) {
  const cfg = { ...DEFAULTS.examAutoFinalize.config, ...(settings.config || {}) };
  const autoPublish = cfg.autoPublishAfterClose !== false;
  const lookbackDays = num(cfg.lookbackDays, 7, 1, 60);
  const examCache = new Map();

  const getExam = async (examId) => {
    const id = String(examId || '');
    if (!id) return null;
    if (examCache.has(id)) return examCache.get(id);
    const s = await db.collection('generated_exams').doc(id).get();
    const data = s.exists ? s.data() : null;
    examCache.set(id, data);
    return data;
  };

  let closedAttempts = 0;
  let pendingEssay = 0;
  for (const doc of await allDocs(db.collection('exam_attempts').where('status', '==', 'in_progress'))) {
    const a = doc.data() || {};
    const expMs = millis(a.expiresAt);
    if (!expMs || now <= expMs + EXAM.GRACE_MS) continue;
    const exam = await getExam(a.examId);
    const finalized = await EXAM.finalizeAttempt(db, doc.ref, 'auto_timeout', a.answers || {}, now, exam);
    closedAttempts += 1;
    if (finalized && finalized.pendingManualGrading === true) pendingEssay += 1;
  }

  let publishedExams = 0;
  let publishedScores = 0;
  if (autoPublish) {
    const cutoff = now - lookbackDays * DAY;
    // only exams that ended inside the look-back window, all of them
    const ended = db.collection('generated_exams').where('endsAt', '>=', new Date(cutoff)).where('endsAt', '<=', new Date(now));
    for (const examDoc of await allDocs(ended)) {
      const exam = examDoc.data() || {};
      if (exam.published !== true) continue;
      if (EXAM.resultsMode(exam) !== 'after_close') continue;
      if (exam.autoPublishedAt) continue;
      const endsMs = millis(exam.endsAt);
      if (!endsMs || endsMs < cutoff) continue;

      const attempts = await allDocs(db.collection('exam_attempts').where('teacherId', '==', exam.teacherId).where('examId', '==', examDoc.id));
      const todo = attempts.filter((d) => {
        const ad = d.data() || {};
        return ad.status === 'submitted' && ad.pendingManualGrading !== true;
      });
      for (let i = 0; i < todo.length; i += 400) {
        const batch = db.batch();
        for (const d of todo.slice(i, i + 400)) {
          batch.set(db.collection('exam_results').doc(`attempt_${d.id}`), EXAM.resultDoc(d.data()));
        }
        await batch.commit();
      }
      if (examDoc.ref && typeof examDoc.ref.set === 'function') {
        await examDoc.ref.set({ autoPublishedAt: new Date(now) }, { merge: true });
      }
      if (todo.length > 0) {
        publishedExams += 1;
        publishedScores += todo.length;
      }
    }
  }

  const changed = closedAttempts > 0 || publishedScores > 0;
  const message = changed
    ? `تم إغلاق ${closedAttempts} محاولة منتهية${pendingEssay ? ` (منها ${pendingEssay} مقالي معلّق)` : ''} • نشر ${publishedScores} نتيجة في ${publishedExams} امتحان.`
    : 'لا توجد محاولات منتهية أو امتحانات جاهزة للنشر التلقائي.';

  const alert = changed
    ? [
        '🎓 <b>إغلاق ونشر الامتحانات — NexoraEdu</b>',
        '',
        `• محاولات تم إغلاقها تلقائيًا: ${closedAttempts}${pendingEssay ? ` (${pendingEssay} تنتظر تصحيح مقالي)` : ''}`,
        `• نتائج تم نشرها تلقائيًا: ${publishedScores} (${publishedExams} امتحان)`,
      ].join('\n')
    : null;

  return {
    status: 'ok',
    message,
    alert,
    statusEveryMs: 24 * HOUR,
  };
}

const RUNNERS = {
  security: runSecurity,
  backup: runBackup,
  monitoring: runMonitoring,
  digest: runDigest,
  planExpiry: runPlanExpiry,
  examAutoFinalize: runExamAutoFinalize,
};

/**
 * Runs one automation and records the outcome. `deps` carries db, a Telegram sender, the
 * Google API request function and the usage collector, so tests can pass fakes.
 */
async function runOne(id, deps, { force = false, now = Date.now() } = {}) {
  if (!IDS.includes(id)) throw new Error('unknown automation');
  const ref = deps.db.collection('platform_automations').doc(id);
  const snap = await ref.get();
  const stored = snap.exists ? snap.data() : {};
  const settings = { ...DEFAULTS[id], ...stored, config: { ...DEFAULTS[id].config, ...(stored.config || {}) } };
  if (!force) {
    // the backup schedule must also be removed after the switch is turned off
    const needed = id === 'backup' && settings.enabled !== true ? stored.backupActive === true : isDue(settings, now);
    if (!needed) return { skipped: true };
  }

  let outcome;
  try {
    // A stalled scan or a hung notification used to leave "run now" spinning forever and record nothing. Every run
    // now settles inside this budget, and a run that cannot finish is recorded as an error the panel can show.
    outcome = await withTimeout(
      RUNNERS[id]({ ...deps, settings, now }),
      RUN_BUDGET_MS,
      'التشغيل أخد وقت أطول من الحد المسموح ولم يكتمل'
    );
  } catch (e) {
    outcome = { status: 'error', message: String((e && e.message) || e).slice(0, 300), alert: null };
  }
  let delivered = null;
  // every run reports to the admin Telegram bot: a dedicated alert when there is one, a short status line otherwise
  const report =
    outcome.alert ||
    `${outcome.status === 'error' ? '❌' : '✅'} <b>${escapeHtml(TITLES[id])}</b>\n${escapeHtml(outcome.message || '')}`;
  const quiet =
    !outcome.alert && outcome.status !== 'error' && outcome.statusEveryMs && stored.lastReportAt && now - millis(stored.lastReportAt) < outcome.statusEveryMs;
  if (!quiet) {
    try {
      const r = await withTimeout(deps.notify(report), NOTIFY_BUDGET_MS, 'انتهى وقت إرسال التقرير');
      delivered = r && r.skipped ? 'no-telegram' : r && r.sent > 0 ? 'sent' : 'failed';
    } catch {
      delivered = 'failed';
    }
  }
  const update = {
    lastRunAt: new Date(now),
    lastStatus: outcome.status,
    lastMessage: String(outcome.message || '').slice(0, 400),
    lastDelivery: delivered,
    runCount: (Number(stored.runCount) || 0) + 1,
  };
  if (outcome.alerted) update.lastAlertAt = new Date(now);
  if (!quiet) update.lastReportAt = new Date(now);
  if (id === 'backup') update.backupActive = settings.enabled === true && outcome.status === 'ok';
  await ref.set(update, { merge: true });
  return { skipped: false, ...update, lastRunAt: now };
}

/** Hourly tick: runs whatever is due. */
async function runDue(deps, now = Date.now()) {
  const results = {};
  for (const id of IDS) {
    try {
      results[id] = await runOne(id, deps, { now });
    } catch (e) {
      results[id] = { error: String((e && e.message) || e).slice(0, 200) };
    }
  }
  return results;
}

module.exports = {
  DEFAULTS,
  IDS,
  EVENT_IDS,
  isDue,
  runOne,
  runDue,
  runSecurity,
  runBackup,
  runMonitoring,
  runDigest,
  runPlanExpiry,
  runExamAutoFinalize,
  formatPayoutRequestAlert,
  formatCommissionCapAlert,
};
