'use strict';

/**
 * Owner-controlled automations. Each one has a settings document in platform_automations/{id}
 * (enabled, intervalHours, config) that only the platform owner can edit from the admin panel.
 * This module only reads those settings and writes back the result of each run.
 *
 * Nothing runs until the owner turns it on, except the backup reconcile that keeps the Firestore
 * backup schedule in line with its switch.
 */

const { escapeHtml } = require('./telegramBot');

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const DEFAULTS = {
  security: { enabled: false, intervalHours: 24, config: { failedLoginsPerDay: 30, notifyWhenQuiet: false } },
  backup: { enabled: false, intervalHours: 24, config: { retentionDays: 7 } },
  monitoring: { enabled: false, intervalHours: 6, config: { readsPerDay: 40000, writesPerDay: 16000, cooldownHours: 12 } },
  digest: { enabled: false, intervalHours: 24, config: { lookbackDays: 7, expiringWithinDays: 7 } },
};
const IDS = Object.keys(DEFAULTS);
// Event-driven alerts: they only have an on/off switch and are never run by the scheduler or "run now".
const EVENT_IDS = ['planAlerts', 'supportAlerts'];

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
      ? ['🛡️ <b>فحص الأمان الدوري — NexoraEDU</b>', '', ...findings.map((f) => `• ${escapeHtml(f)}`)].join('\n')
      : cfg.notifyWhenQuiet === true
        ? '🛡️ <b>فحص الأمان الدوري</b>\nلا توجد مؤشرات خطر في آخر 24 ساعة.'
        : null,
  };
}

const TITLES = { security: 'فحص الأمان', backup: 'النسخ الاحتياطي', monitoring: 'مراقبة الاستهلاك', digest: 'الملخص الدوري' };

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
        ? ['📈 <b>تنبيه استهلاك Firestore — NexoraEDU</b>', '', ...over.map((o) => `• ${escapeHtml(o)}`)].join('\n')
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

const RUNNERS = { security: runSecurity, backup: runBackup, monitoring: runMonitoring, digest: runDigest };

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
    outcome = await RUNNERS[id]({ ...deps, settings, now });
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
      const r = await deps.notify(report);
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

module.exports = { DEFAULTS, IDS, EVENT_IDS, isDue, runOne, runDue, runSecurity, runBackup, runMonitoring, runDigest };
