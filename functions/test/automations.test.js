'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../automations');

const stamp = (ms) => ({ toMillis: () => ms });
const NOW = Date.UTC(2026, 11, 17, 12);

function fakeDb(docs = {}, logs = []) {
  const written = {};
  return {
    written,
    collection(name) {
      if (name === 'platform_automations') {
        return {
          doc: (id) => ({
            get: async () => ({ exists: id in docs, data: () => docs[id] }),
            set: async (u) => { written[id] = { ...(written[id] || {}), ...u }; },
          }),
        };
      }
      const q = { where: () => q, limit: () => q, get: async () => ({ size: logs.length, docs: logs.map((l) => ({ data: () => l })) }), count: () => ({ get: async () => ({ data: () => ({ count: 4 }) }) }) };
      return q;
    },
  };
}

test('isDue: off never runs, on runs once its interval has passed', () => {
  assert.equal(A.isDue({ enabled: false }, NOW), false);
  assert.equal(A.isDue({ enabled: true, intervalHours: 24 }, NOW), true);
  assert.equal(A.isDue({ enabled: true, intervalHours: 24, lastRunAt: stamp(NOW - 3600_000) }, NOW), false);
  assert.equal(A.isDue({ enabled: true, intervalHours: 24, lastRunAt: stamp(NOW - 24 * 3600_000) }, NOW), true);
});

test('runDue skips everything that is switched off and sends nothing', async () => {
  let sent = 0;
  const db = fakeDb();
  const out = await A.runDue({ db, notify: async () => { sent++; }, request: async () => ({}), usage: async () => ({ today: {} }) }, NOW);
  assert.ok(Object.values(out).every((r) => r.skipped));
  assert.equal(sent, 0);
  assert.deepEqual(db.written, {});
});

test('security: failed logins over the limit raise an alert and are recorded', async () => {
  const logs = Array.from({ length: 31 }, () => ({ eventType: 'LOGIN_FAILED', severity: 'LOW' }));
  const db = fakeDb({ security: { enabled: true, intervalHours: 24 } }, logs);
  const msgs = [];
  const r = await A.runOne('security', { db, notify: async (m) => { msgs.push(m); return { sent: 1 }; } }, { now: NOW });
  assert.equal(r.lastStatus, 'alert');
  assert.equal(msgs.length, 1);
  assert.equal(db.written.security.lastDelivery, 'sent');
});

test('security: a quiet day still sends a status line', async () => {
  const db = fakeDb({ security: { enabled: true, intervalHours: 24 } }, [{ eventType: 'LOGIN_FAILED', severity: 'LOW' }]);
  let sent = 0;
  const r = await A.runOne('security', { db, notify: async () => { sent++; } }, { now: NOW });
  assert.equal(r.lastStatus, 'ok');
  assert.equal(sent, 1);
});

test('an error is reported to Telegram too', async () => {
  const db = fakeDb({ monitoring: { enabled: true, intervalHours: 6 } });
  const msgs = [];
  await A.runOne('monitoring', { db, usage: async () => { throw new Error('boom'); }, notify: async (m) => { msgs.push(m); return { sent: 1 }; } }, { force: true, now: NOW });
  assert.equal(msgs.length, 1);
  assert.match(msgs[0], /❌/);
});

test('monitoring: alerts over the threshold, then respects the cooldown', async () => {
  const usage = async () => ({ today: { reads: 45000, writes: 10 } });
  const db = fakeDb({ monitoring: { enabled: true, intervalHours: 6 } });
  let sent = 0;
  const notify = async () => { sent++; return { sent: 1 }; };
  const first = await A.runOne('monitoring', { db, usage, notify }, { force: true, now: NOW });
  assert.equal(first.lastStatus, 'alert');
  assert.equal(sent, 1);
  const db2 = fakeDb({ monitoring: { enabled: true, intervalHours: 6, lastAlertAt: stamp(NOW - 3600_000) } });
  await A.runOne('monitoring', { db: db2, usage, notify }, { force: true, now: NOW });
  assert.equal(sent, 2, 'inside the cooldown only a plain status line is sent');
});

test('backup: turning it on creates a daily schedule once; off removes it', async () => {
  const calls = [];
  let schedules = [];
  const request = async (url, opts = {}) => {
    calls.push(`${opts.method || 'GET'} ${url.split('/').slice(-1)[0]}`);
    if (opts.method === 'POST') { schedules = [{ name: 'projects/p/databases/d/backupSchedules/s1', retention: opts.data.retention, dailyRecurrence: {} }]; return {}; }
    if (opts.method === 'DELETE') { schedules = []; return {}; }
    return { backupSchedules: schedules };
  };
  const deps = (docs) => ({ db: fakeDb(docs), request, project: 'p', databaseId: 'd', notify: async () => ({}) });
  await A.runOne('backup', deps({ backup: { enabled: true, intervalHours: 24 } }), { force: true, now: NOW });
  assert.equal(schedules.length, 1);
  assert.equal(schedules[0].retention, '604800s');
  const before = calls.length;
  await A.runOne('backup', deps({ backup: { enabled: true, intervalHours: 24 } }), { force: true, now: NOW });
  assert.equal(calls.slice(before).filter((c) => c.startsWith('POST')).length, 0, 'second run creates nothing');
  await A.runOne('backup', deps({ backup: { enabled: false, intervalHours: 24 } }), { force: true, now: NOW });
  assert.equal(schedules.length, 0);
});

test('a failing runner is recorded as an error, never thrown', async () => {
  const db = fakeDb({ monitoring: { enabled: true, intervalHours: 6 } });
  const r = await A.runOne('monitoring', { db, usage: async () => { throw new Error('boom'); }, notify: async () => ({}) }, { force: true, now: NOW });
  assert.equal(r.lastStatus, 'error');
  assert.match(db.written.monitoring.lastMessage, /boom/);
});

test('digest builds a summary and sends it', async () => {
  const db = fakeDb({ digest: { enabled: true, intervalHours: 24 } });
  let text = '';
  const r = await A.runOne('digest', { db, notify: async (m) => { text = m; return { sent: 1 }; } }, { now: NOW });
  assert.equal(r.lastStatus, 'ok');
  assert.match(text, /ملخص المنصة/);
});

test('monitoring: quiet within 24h, but a breach is sent at once', async () => {
  let sent = 0;
  const notify = async () => { sent++; return { sent: 1 }; };
  const recent = { enabled: true, intervalHours: 1, lastReportAt: stamp(NOW - 3600_000) };
  await A.runOne('monitoring', { db: fakeDb({ monitoring: recent }), usage: async () => ({ today: { reads: 5, writes: 5 } }), notify }, { force: true, now: NOW });
  assert.equal(sent, 0, 'normal usage inside 24h stays silent');
  await A.runOne('monitoring', { db: fakeDb({ monitoring: recent }), usage: async () => ({ today: { reads: 99999, writes: 5 } }), notify }, { force: true, now: NOW });
  assert.equal(sent, 1, 'a breach is sent immediately');
  const old = { enabled: true, intervalHours: 1, lastReportAt: stamp(NOW - 25 * 3600_000) };
  await A.runOne('monitoring', { db: fakeDb({ monitoring: old }), usage: async () => ({ today: { reads: 5, writes: 5 } }), notify }, { force: true, now: NOW });
  assert.equal(sent, 2, 'the daily status line goes out after 24h');
});

test('planExpiry: buckets expiring, grace, and past-grace; respects autoDowngrade', async () => {
  const DAY = 24 * 3600_000;
  const makeDb = () => {
    const updates = {};
    const makeDoc = (id, data) => ({
      id,
      data: () => data,
      ref: { set: async (u) => { updates[`ws:${id}`] = u; } },
    });
    const docs = [
      makeDoc('soon', { teacherName: 'أحمد', ownerUid: 'u1', planTier: 'PRO', planExpiresAt: stamp(NOW + 3 * DAY) }),
      makeDoc('grace', { teacherName: 'سارة', ownerUid: 'u2', planTier: 'PRO', planExpiresAt: stamp(NOW - 1 * DAY) }),
      makeDoc('past', { teacherName: 'علي', ownerUid: 'u3', planTier: 'SCHOOL', planExpiresAt: stamp(NOW - 5 * DAY) }),
      makeDoc('free', { teacherName: 'مجاني', ownerUid: 'u4', planTier: 'FREE', planExpiresAt: stamp(NOW - 10 * DAY) }),
    ];
    return {
      updates,
      collection(name) {
        if (name === 'users') {
          return { doc: (uid) => ({ set: async (u) => { updates[`user:${uid}`] = u; } }) };
        }
        const q = { where: () => q, limit: () => q, get: async () => ({ size: docs.length, docs }) };
        return q;
      },
    };
  };

  const dbOff = makeDb();
  const rOff = await A.runPlanExpiry({
    db: dbOff,
    settings: { config: { remindWithinDays: 7, graceDays: 3, autoDowngrade: false } },
    now: NOW,
  });
  assert.equal(rOff.status, 'alert');
  assert.match(rOff.alert, /أحمد/);
  assert.match(rOff.alert, /سارة/);
  assert.match(rOff.alert, /علي/);
  assert.equal(Object.keys(dbOff.updates).length, 0, 'no downgrades when autoDowngrade is off');

  const dbOn = makeDb();
  const rOn = await A.runPlanExpiry({
    db: dbOn,
    settings: { config: { remindWithinDays: 7, graceDays: 3, autoDowngrade: true } },
    now: NOW,
  });
  assert.equal(rOn.status, 'alert');
  assert.equal(dbOn.updates['ws:past'].planTier, 'FREE');
  assert.equal(dbOn.updates['user:u3'].planTier, 'FREE');
  assert.equal(dbOn.updates['ws:grace'], undefined);
  assert.equal(dbOn.updates['ws:soon'], undefined);
});

test('marketplaceAlerts formatters escape HTML and include offset/cap details', () => {
  const payout = A.formatPayoutRequestAlert({
    teacherName: 'أ. <b>خالد</b>',
    grossAmount: 500,
    offlineOffsetAmount: 100,
    netAmount: 400,
    method: 'INSTAPAY',
  });
  assert.match(payout, /&lt;b&gt;خالد&lt;\/b&gt;/);
  assert.match(payout, /400\.00 ج\.م/);
  assert.match(payout, /100\.00 ج\.م/);

  const cap = A.formatCommissionCapAlert(
    { displayName: 'أ. منى', offlineCommissionDue: 250, offlineCommissionLimit: 300 },
    'near_cap'
  );
  assert.match(cap, /80%/);
  assert.match(cap, /250\.00 ج\.م/);

  const suspended = A.formatCommissionCapAlert(
    { displayName: 'أ. منى', offlineCommissionDue: 320, offlineCommissionLimit: 300 },
    'suspended'
  );
  assert.match(suspended, /إيقاف مؤقت/);
});

test('examAutoFinalize: closes expired attempts, skips active, publishes after_close graded scores only', async () => {
  const DAY = 24 * 3600_000;
  const attempts = {
    expired: {
      examId: 'ex1',
      teacherId: 't1',
      studentId: 's1',
      studentName: 'يوسف',
      groupName: 'أ',
      status: 'in_progress',
      expiresAt: stamp(NOW - 5 * 60_000),
      answers: { q1: 'A' },
      questions: [{ id: 'q1', type: 'mcq', options: ['A', 'B'], correctAnswer: 'A', points: 2 }],
    },
    active: {
      examId: 'ex1',
      teacherId: 't1',
      studentId: 's2',
      status: 'in_progress',
      expiresAt: stamp(NOW + 20 * 60_000),
      answers: {},
      questions: [],
    },
    graded: {
      examId: 'ex1',
      teacherId: 't1',
      studentId: 's3',
      studentName: 'نور',
      groupName: 'أ',
      status: 'submitted',
      pendingManualGrading: false,
      score: 4,
      maxScore: 4,
    },
    essay: {
      examId: 'ex1',
      teacherId: 't1',
      studentId: 's4',
      studentName: 'كريم',
      groupName: 'أ',
      status: 'submitted',
      pendingManualGrading: true,
      score: 2,
      maxScore: 5,
    },
  };
  const exams = {
    ex1: {
      teacherId: 't1',
      title: 'امتحان تجريبي',
      published: true,
      showResultsMode: 'after_close',
      endsAt: stamp(NOW - 60_000),
    },
  };
  const results = {};
  const examUpdates = {};
  const makeAttRef = (id) => ({
    id,
    firestore: db,
    _attId: id,
  });
  const db = {
    collection(name) {
      if (name === 'exam_attempts') {
        const filters = [];
        const q = {
          where: (f, _op, v) => { filters.push([f, v]); return q; },
          limit: () => q,
          get: async () => {
            const matched = Object.entries(attempts).filter(([, a]) => filters.every(([f, v]) => a[f] === v));
            return {
              size: matched.length,
              docs: matched.map(([id, a]) => ({ id, data: () => a, ref: makeAttRef(id) })),
            };
          },
        };
        return q;
      }
      if (name === 'generated_exams') {
        const q = {
          doc: (id) => ({
            id,
            get: async () => ({ exists: id in exams, data: () => exams[id] }),
            set: async (u) => { examUpdates[id] = { ...(examUpdates[id] || {}), ...u }; },
          }),
          where: () => q,
          limit: () => q,
          get: async () => ({
            size: 1,
            docs: [{ id: 'ex1', data: () => exams.ex1, ref: { set: async (u) => { examUpdates.ex1 = u; } } }],
          }),
        };
        return q;
      }
      if (name === 'exam_results') {
        return { doc: (id) => ({ _resId: id }) };
      }
      return {};
    },
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => ({ exists: ref._attId in attempts, data: () => attempts[ref._attId] }),
        update: (ref, patch) => { attempts[ref._attId] = { ...attempts[ref._attId], ...patch }; },
        set: (ref, doc) => { results[ref._resId] = doc; },
      };
      return fn(tx);
    },
    batch: () => {
      const ops = [];
      return {
        set: (ref, doc) => ops.push([ref._resId, doc]),
        commit: async () => { for (const [k, v] of ops) results[k] = v; },
      };
    },
  };

  const out = await A.runExamAutoFinalize({
    db,
    settings: { config: { autoPublishAfterClose: true, lookbackDays: 7 } },
    now: NOW,
  });

  assert.equal(out.status, 'ok');
  assert.equal(attempts.expired.status, 'submitted');
  assert.equal(attempts.expired.submitReason, 'auto_timeout');
  assert.equal(attempts.expired.score, 2);
  assert.equal(attempts.active.status, 'in_progress');
  assert.ok(results.attempt_expired, 'expired graded attempt published');
  assert.ok(results.attempt_graded, 'previously graded attempt published');
  assert.equal(results.attempt_essay, undefined, 'pending essay attempt must NOT be published');
  assert.ok(examUpdates.ex1 && examUpdates.ex1.autoPublishedAt, 'exam marked as autoPublishedAt');
  assert.ok(NOW - DAY < NOW); // sanity
});
