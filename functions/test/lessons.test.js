'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const LESSONS = require('../lessons');
const { groupIdFor } = require('../enrollment');

function makePortalHash(code, phone) {
  const digits = String(phone).replace(/\D/g, '').slice(-10);
  return crypto.createHash('sha256').update(`nexora-portal:${code.toUpperCase()}:${digits}`).digest('hex');
}

function makeFakeDb(initial) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    collection: (col) => ({
      doc: (id) => {
        const path = `${col}/${id}`;
        return {
          path,
          get: async () => ({
            id,
            exists: store.has(path),
            data: () => store.get(path),
          }),
          update: async (patch) => {
            const cur = store.get(path) || {};
            store.set(path, { ...cur, ...patch });
          },
        };
      },
      where: (field, _op, val) => ({
        get: async () => ({
          docs: Array.from(store.entries())
            .filter(([k, v]) => k.startsWith(`${col}/`) && v[field] === val)
            .map(([k, v]) => ({ id: k.split('/')[1], data: () => v })),
        }),
      }),
    }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => ({ exists: store.has(ref.path), data: () => store.get(ref.path) }),
        set: (ref, data) => store.set(ref.path, data),
        update: (ref, patch) => {
          const cur = store.get(ref.path) || {};
          const next = { ...cur };
          for (const [k, v] of Object.entries(patch)) {
            next[k] = v && v.__inc ? (Number(cur[k] || 0) + v.__inc) : v;
          }
          store.set(ref.path, next);
        },
      };
      return fn(tx);
    },
  };
}

const fv = {
  serverTimestamp: () => 'TS',
  increment: (n) => ({ __inc: n }),
};

function seedStudent(extra = {}) {
  const code = 'STU-1001';
  const phone = '01000001001';
  const hash = makePortalHash(code, phone);
  return {
    [`portal_cards/${hash}`]: {
      kind: 'STUDENT',
      studentId: 'stu1',
      teacherId: 't1',
      studentCode: code,
      phoneHash: hash,
      studentName: 'أحمد علي',
    },
    'students/stu1': {
      teacherId: 't1',
      fullName: 'أحمد علي',
      groupName: 'جروب 1',
      joinCode: code,
      status: 'ACTIVE',
    },
    ...extra,
  };
}

test('extractYoutubeVideoId handles watch, youtu.be, live, embed and rejects invalid URLs', () => {
  assert.equal(LESSONS.extractYoutubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(LESSONS.extractYoutubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(LESSONS.extractYoutubeVideoId('https://www.youtube.com/live/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(LESSONS.extractYoutubeVideoId('http://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(LESSONS.extractYoutubeVideoId('javascript:alert(1)'), null);
});

test('extractJitsiEmbedUrl accepts meet.jit.si rooms and rejects arbitrary hosts', () => {
  const embed = LESSONS.extractJitsiEmbedUrl('https://meet.jit.si/NexoraPhysics2026');
  assert.ok(embed && embed.startsWith('https://meet.jit.si/NexoraPhysics2026#'));
  assert.equal(LESSONS.extractJitsiEmbedUrl('https://evil.example.com/room1'), null);
});

test('getLessonAccess rejects unpaid student when requiresActiveSubscription is true', async () => {
  const db = makeFakeDb(seedStudent({
    'online_lessons/les1': {
      teacherId: 't1',
      title: 'حصة فيزياء',
      groupId: 'جروب 1',
      type: 'RECORDED',
      provider: 'YOUTUBE',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      requiresActiveSubscription: true,
      isPublished: true,
      attendanceCount: 0,
    },
  }));
  await assert.rejects(
    () => LESSONS.getLessonAccess(db, { FieldValue: fv }, { code: 'STU-1001', phone: '01000001001', lessonId: 'les1' }),
    (err) => err.message.includes('SUBSCRIPTION_REQUIRED')
  );
});

test('getLessonAccess rejects student from a different group', async () => {
  const now = Date.now();
  const mk = new Date(now).toISOString().slice(0, 7);
  const db = makeFakeDb(seedStudent({
    [`subscriptions/stu1_${mk}`]: { status: 'PAID' },
    'online_lessons/les1': {
      teacherId: 't1',
      title: 'حصة مجموعة 2',
      groupId: 'جروب 2',
      type: 'RECORDED',
      provider: 'YOUTUBE',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      requiresActiveSubscription: true,
      isPublished: true,
      attendanceCount: 0,
    },
  }));
  await assert.rejects(
    () => LESSONS.getLessonAccess(db, { FieldValue: fv }, { code: 'STU-1001', phone: '01000001001', lessonId: 'les1' }, now),
    (err) => err.code === 'permission-denied'
  );
});

test('getLessonAccess blocks LIVE lesson more than 15 minutes before startsAt', async () => {
  const now = Date.now();
  const mk = new Date(now).toISOString().slice(0, 7);
  const db = makeFakeDb(seedStudent({
    [`subscriptions/stu1_${mk}`]: { status: 'PAID' },
    'online_lessons/les_live': {
      teacherId: 't1',
      title: 'بث مباشر',
      groupId: 'جروب 1',
      type: 'LIVE',
      provider: 'JITSI',
      url: 'https://meet.jit.si/NexoraLiveRoom1',
      startsAt: now + 45 * 60_000, // 45 min in the future
      durationMinutes: 60,
      requiresActiveSubscription: true,
      isPublished: true,
      attendanceCount: 0,
    },
  }));
  await assert.rejects(
    () => LESSONS.getLessonAccess(db, { FieldValue: fv }, { code: 'STU-1001', phone: '01000001001', lessonId: 'les_live' }, now),
    (err) => err.message.includes('LESSON_NOT_STARTED')
  );
});

test('getLessonAccess records attendance idempotently (once only) and returns safe YouTube ID', async () => {
  const now = Date.now();
  const mk = new Date(now).toISOString().slice(0, 7);
  const db = makeFakeDb(seedStudent({
    [`subscriptions/stu1_${mk}`]: { status: 'PAID' },
    'online_lessons/les_ok': {
      teacherId: 't1',
      title: 'مراجعة الفصل الأول',
      groupId: 'جروب 1',
      type: 'RECORDED',
      provider: 'YOUTUBE',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      requiresActiveSubscription: true,
      isPublished: true,
      attendanceCount: 0,
    },
  }));

  const first = await LESSONS.getLessonAccess(db, { FieldValue: fv }, { code: 'STU-1001', phone: '01000001001', lessonId: 'les_ok' }, now);
  assert.equal(first.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(first.newlyLogged, true);
  assert.equal(db.store.get('online_lessons/les_ok').attendanceCount, 1);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(now);
  const group = groupIdFor('t1', 'جروب 1');
  const own = db.store.get(`attendance/stu1_${day}_${group}`);
  const sheet = db.store.get(`attendance_sessions/t1_${day}`).entries[`stu1_${group}`];
  assert.equal(own.groupId, group);
  assert.equal(typeof own.checkInTime, 'string');
  assert.equal(sheet.status, 'PRESENT');
  assert.equal(sheet.checkInTime, own.checkInTime);

  const second = await LESSONS.getLessonAccess(db, { FieldValue: fv }, { code: 'STU-1001', phone: '01000001001', lessonId: 'les_ok' }, now);
  assert.equal(second.newlyLogged, false);
  assert.equal(db.store.get('online_lessons/les_ok').attendanceCount, 1);
});

test('listStudentLessons never leaks lesson url', async () => {
  const now = Date.now();
  const mk = new Date(now).toISOString().slice(0, 7);
  const db = makeFakeDb(seedStudent({
    [`subscriptions/stu1_${mk}`]: { status: 'PAID' },
    'online_lessons/les_secret': {
      teacherId: 't1',
      title: 'حصة سرية',
      groupId: 'جروب 1',
      type: 'RECORDED',
      provider: 'YOUTUBE',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      requiresActiveSubscription: true,
      isPublished: true,
    },
  }));

  const res = await LESSONS.listStudentLessons(db, { code: 'STU-1001', phone: '01000001001' }, now);
  assert.equal(res.lessons.length, 1);
  assert.equal(res.lessons[0].url, undefined);
  assert.equal(res.lessons[0].status, 'AVAILABLE');
});

test('sendLiveLessonNotifications isolates strictly by teacherId, groupId, and PAID subscription', async () => {
  const now = Date.now();
  const mk = new Date(now).toISOString().slice(0, 7);
  const db = makeFakeDb({
    'public_teachers/t1': { displayName: 'أستاذ أحمد' },
    'public_teachers/t2': { displayName: 'أستاذ محمد' },
    'online_lessons/l1': {
      teacherId: 't1',
      title: 'مراجعة جبر',
      groupId: 'جروب 1',
      type: 'LIVE',
      isPublished: true,
      requiresActiveSubscription: true,
    },
    'online_lessons/l2': {
      teacherId: 't2',
      title: 'مراجعة فيزياء',
      groupId: 'جروب أ',
      type: 'LIVE',
      isPublished: true,
      requiresActiveSubscription: true,
    },
    // Subscribed student of t1 / جروب 1 -> SHOULD receive l1 ONLY
    'student_push_tokens/s1_d1': { studentId: 's1', teacherId: 't1', groupName: 'جروب 1', token: 'tok_t1_paid_g1' },
    [`subscriptions/s1_${mk}`]: { status: 'PAID' },
    // Unpaid student of t1 / جروب 1 -> MUST NOT receive l1
    'student_push_tokens/s2_d1': { studentId: 's2', teacherId: 't1', groupName: 'جروب 1', token: 'tok_t1_unpaid_g1' },
    [`subscriptions/s2_${mk}`]: { status: 'UNPAID' },
    // Paid student of t1 / جروب 2 (different group) -> MUST NOT receive l1
    'student_push_tokens/s3_d1': { studentId: 's3', teacherId: 't1', groupName: 'جروب 2', token: 'tok_t1_paid_g2' },
    [`subscriptions/s3_${mk}`]: { status: 'PAID' },
    // Paid student of t2 / جروب أ (different teacher) -> SHOULD receive l2 ONLY
    'student_push_tokens/s4_d1': { studentId: 's4', teacherId: 't2', groupName: 'جروب أ', token: 'tok_t2_paid_ga' },
    [`subscriptions/s4_${mk}`]: { status: 'PAID' },
  });

  const sentBatches = [];
  const fakeMessaging = {
    async sendEachForMulticast(msg) {
      sentBatches.push(msg);
      return {
        successCount: msg.tokens.length,
        failureCount: 0,
        responses: msg.tokens.map(() => ({ success: true })),
      };
    },
  };

  const r1 = await LESSONS.sendLiveLessonNotifications(db, { FieldValue: fv, messaging: fakeMessaging }, 'l1', db.store.get('online_lessons/l1'), { nowMs: now });
  const r2 = await LESSONS.sendLiveLessonNotifications(db, { FieldValue: fv, messaging: fakeMessaging }, 'l2', db.store.get('online_lessons/l2'), { nowMs: now });

  assert.equal(r1.status, 'SENT');
  assert.equal(r1.targeted, 1);
  assert.deepEqual(sentBatches[0].tokens, ['tok_t1_paid_g1']);
  assert.equal(sentBatches[0].data.tag, 'lesson_t1_l1');

  assert.equal(r2.status, 'SENT');
  assert.equal(r2.targeted, 1);
  assert.deepEqual(sentBatches[1].tokens, ['tok_t2_paid_ga']);
  assert.equal(sentBatches[1].data.tag, 'lesson_t2_l2');

  // Re-sending without force must be skipped (idempotent liveNotifiedAt guard)
  const r1Again = await LESSONS.sendLiveLessonNotifications(db, { FieldValue: fv, messaging: fakeMessaging }, 'l1', db.store.get('online_lessons/l1'), { nowMs: now });
  assert.equal(r1Again.status, 'SKIPPED_ALREADY_NOTIFIED');
});
