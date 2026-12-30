'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const MEET = require('../googleMeet');

const FieldValue = { serverTimestamp: () => 'SERVER_TS' };
const Timestamp = { fromMillis: (ms) => ({ ms, toMillis: () => ms }) };

/** A Firestore stand-in with just the calls the Meet module makes. */
function makeFakeDb(initial = {}) {
  const store = new Map(Object.entries(initial));
  let seq = 0;
  const docApi = (path) => ({
    path,
    get: async () => ({ id: path.split('/').pop(), exists: store.has(path), data: () => store.get(path) }),
    set: async (data, opts) => {
      const cur = opts?.merge ? store.get(path) || {} : {};
      store.set(path, { ...cur, ...data });
    },
    update: async (patch) => store.set(path, { ...(store.get(path) || {}), ...patch }),
  });
  return {
    store,
    doc: (path) => docApi(path),
    collection: (col) => ({
      doc: (id) => docApi(`${col}/${id}`),
      add: async (data) => {
        seq += 1;
        const id = `lesson_${seq}`;
        store.set(`${col}/${id}`, data);
        return { id };
      },
    }),
  };
}

function makeSecrets(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    read: async (name) => (store.has(name) ? store.get(name) : null),
    write: async (name, value) => void store.set(name, value),
    remove: async (name) => store.delete(name),
  };
}

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) });

/** Answers by URL and records every call, so a test can assert what was sent and how often. */
function makeFetch(routes) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? String(init.body) : '' });
    for (const [match, answer] of routes) {
      if (String(url).includes(match)) return typeof answer === 'function' ? answer({ url, init }) : answer;
    }
    throw new Error(`unexpected request to ${url}`);
  };
  return { fetchImpl, calls };
}

const connectedSecrets = () =>
  makeSecrets({
    GOOGLE_MEET_CLIENT_ID: 'client-id.apps.googleusercontent.com',
    GOOGLE_MEET_CLIENT_SECRET: 'client-secret',
    GOOGLE_MEET_REFRESH_TOKEN: 'refresh-token',
  });

const tokenRoute = () => ['oauth2.googleapis.com/token', json({ access_token: 'ya29.test', expires_in: 3600 })];

test('createSpace asks the Meet API for an open space and returns its link', async () => {
  const secrets = connectedSecrets();
  const { fetchImpl, calls } = makeFetch([
    tokenRoute(),
    ['meet.googleapis.com/v2/spaces', json({ name: 'spaces/abc', meetingUri: 'https://meet.google.com/abc-defg-hij', meetingCode: 'abc-defg-hij' })],
  ]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });

  const space = await meet.createSpace({ title: 'مراجعة', startsAtMs: 1_700_000_000_000 });

  assert.equal(space.meetingUri, 'https://meet.google.com/abc-defg-hij');
  assert.equal(space.source, 'MEET_API');
  const spacesCall = calls.find((c) => c.url.includes('meet.googleapis.com'));
  assert.equal(spacesCall.init.headers.Authorization, 'Bearer ya29.test');
  assert.equal(JSON.parse(spacesCall.body).config.accessType, 'OPEN');
});

test('a Meet API refusal falls back to a calendar event that carries the conference', async () => {
  const secrets = connectedSecrets();
  const { fetchImpl, calls } = makeFetch([
    tokenRoute(),
    ['meet.googleapis.com/v2/spaces', json({ error: { message: 'The caller does not have permission' } }, 403)],
    ['calendar/v3/calendars/primary/events', json({ id: 'evt_1', hangoutLink: 'https://meet.google.com/xyz-abcd-efg' })],
  ]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });

  const space = await meet.createSpace({ title: 'حصة', startsAtMs: 1_700_000_000_000, durationMinutes: 90 });

  assert.equal(space.meetingUri, 'https://meet.google.com/xyz-abcd-efg');
  assert.equal(space.source, 'CALENDAR');
  const calCall = calls.find((c) => c.url.includes('calendar/v3'));
  assert.ok(calCall.url.includes('conferenceDataVersion=1'));
  const body = JSON.parse(calCall.body);
  assert.equal(body.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.equal(new Date(body.end.dateTime) - new Date(body.start.dateTime), 90 * 60_000);
});

test('nothing is called when the platform account was never connected', async () => {
  const secrets = makeSecrets({ GOOGLE_MEET_CLIENT_ID: 'id', GOOGLE_MEET_CLIENT_SECRET: 'secret' });
  const { fetchImpl, calls } = makeFetch([tokenRoute()]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });

  await assert.rejects(() => meet.createSpace({ title: 'x' }), (e) => e.code === 'failed-precondition' && /MEET_NOT_CONNECTED/.test(e.message));
  assert.equal(calls.length, 0);
});

test('the access token is reused until it is about to expire', async () => {
  const secrets = connectedSecrets();
  let clock = 1_700_000_000_000;
  const { fetchImpl, calls } = makeFetch([
    tokenRoute(),
    ['meet.googleapis.com/v2/spaces', json({ name: 'spaces/a', meetingUri: 'https://meet.google.com/aaa-bbbb-ccc' })],
  ]);
  const meet = MEET.createMeetService({ secrets, fetchImpl, now: () => clock });

  await meet.createSpace({ title: 'one' });
  await meet.createSpace({ title: 'two' });
  assert.equal(calls.filter((c) => c.url.includes('oauth2.googleapis.com/token')).length, 1);

  clock += 3_600_000;
  await meet.createSpace({ title: 'three' });
  assert.equal(calls.filter((c) => c.url.includes('oauth2.googleapis.com/token')).length, 2);
});

test('the connect state is signed and expires', () => {
  const now = 1_700_000_000_000;
  const token = MEET.signState({ uid: 'owner1', purpose: 'meet' }, 'client-secret', () => now);

  assert.equal(MEET.verifyState(token, 'client-secret', () => now + 1000).uid, 'owner1');
  assert.equal(MEET.verifyState(token, 'another-secret', () => now + 1000), null);
  assert.equal(MEET.verifyState(token, 'client-secret', () => now + 11 * 60_000), null);
  const [body, sig] = token.split('.');
  assert.equal(MEET.verifyState(`${body}.${sig.slice(0, -2)}AA`, 'client-secret', () => now + 1000), null);
});

test('lesson input keeps the same limits the rules use', () => {
  assert.throws(() => MEET.validateLessonInput({ title: '', startsAtMs: 1 }), (e) => e.code === 'invalid-argument');
  assert.throws(() => MEET.validateLessonInput({ title: 'حصة', type: 'LIVE' }), (e) => e.code === 'invalid-argument');
  const ok = MEET.validateLessonInput({ title: 'حصة', type: 'LIVE', startsAtMs: 1_700_000_000_000, durationMinutes: 999 });
  assert.equal(ok.durationMinutes, 360);
  assert.equal(ok.isPublished, true);
  assert.equal(ok.requiresActiveSubscription, true);
});

test('createMeetLesson writes the lesson with the room on it', async () => {
  const db = makeFakeDb();
  const secrets = connectedSecrets();
  const { fetchImpl } = makeFetch([
    tokenRoute(),
    ['meet.googleapis.com/v2/spaces', json({ name: 'spaces/abc', meetingUri: 'https://meet.google.com/abc-defg-hij' })],
  ]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });

  const out = await MEET.createMeetLesson(
    db,
    { FieldValue, Timestamp },
    meet,
    { title: 'فيزياء', groupId: 'مجموعة أ', type: 'LIVE', startsAtMs: 1_700_000_000_000, durationMinutes: 60 },
    'teacher1'
  );

  assert.equal(out.url, 'https://meet.google.com/abc-defg-hij');
  const lesson = db.store.get(`online_lessons/${out.lessonId}`);
  assert.equal(lesson.teacherId, 'teacher1');
  assert.equal(lesson.provider, 'GOOGLE_MEET');
  assert.equal(lesson.url, 'https://meet.google.com/abc-defg-hij');
  assert.equal(lesson.groupId, 'مجموعة أ');
  assert.equal(lesson.meetLinkSource, 'MEET_API');
  assert.equal(lesson.attendanceCount, 0);
});

test('createMeetLesson writes nothing when Google refuses', async () => {
  const db = makeFakeDb();
  const secrets = connectedSecrets();
  const { fetchImpl } = makeFetch([
    tokenRoute(),
    ['meet.googleapis.com/v2/spaces', json({ error: { message: 'boom' } }, 500)],
  ]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });

  await assert.rejects(
    () => MEET.createMeetLesson(db, { FieldValue, Timestamp }, meet, { title: 'فيزياء', type: 'LIVE', startsAtMs: 1_700_000_000_000 }, 'teacher1'),
    (e) => e.code === 'failed-precondition'
  );
  assert.equal([...db.store.keys()].filter((k) => k.startsWith('online_lessons/')).length, 0);
});

test('an assistant may create a lesson only for the teacher they work for', async () => {
  const db = makeFakeDb({
    'staff_access/assist1': { active: true, teacherId: 'teacher1', canManageLessons: true },
    'staff_access/assist2': { active: true, teacherId: 'teacher1', canManageLessons: false, canManageStudents: false, canSendGroupMessages: false },
  });
  const { fetchImpl } = makeFetch([tokenRoute(), ['meet.googleapis.com/v2/spaces', json({ meetingUri: 'https://meet.google.com/aaa-bbbb-ccc' })]]);
  const meet = MEET.createMeetService({ secrets: connectedSecrets(), fetchImpl });
  const data = { title: 'حصة', type: 'LIVE', startsAtMs: 1_700_000_000_000, teacherId: 'teacher1' };

  const ok = await MEET.createMeetLesson(db, { FieldValue, Timestamp }, meet, data, 'assist1');
  assert.equal(db.store.get(`online_lessons/${ok.lessonId}`).teacherId, 'teacher1');

  await assert.rejects(() => MEET.createMeetLesson(db, { FieldValue, Timestamp }, meet, data, 'assist2'), (e) => e.code === 'permission-denied');
  await assert.rejects(
    () => MEET.createMeetLesson(db, { FieldValue, Timestamp }, meet, { ...data, teacherId: 'teacher2' }, 'assist1'),
    (e) => e.code === 'permission-denied'
  );
});

test('attachMeetLink keeps an existing room and refuses another teacher lesson', async () => {
  const db = makeFakeDb({
    'online_lessons/l1': { teacherId: 'teacher1', title: 'حصة', provider: 'GOOGLE_MEET', url: 'https://meet.google.com/abc-defg-hij' },
    'online_lessons/l2': { teacherId: 'teacher2', title: 'حصة', provider: 'JITSI', url: 'https://meet.jit.si/room' },
  });
  const { fetchImpl, calls } = makeFetch([
    tokenRoute(),
    ['meet.googleapis.com/v2/spaces', json({ meetingUri: 'https://meet.google.com/new-room-abc' })],
  ]);
  const meet = MEET.createMeetService({ secrets: connectedSecrets(), fetchImpl });

  const kept = await MEET.attachMeetLink(db, { FieldValue }, meet, 'l1', 'teacher1');
  assert.equal(kept.url, 'https://meet.google.com/abc-defg-hij');
  assert.equal(calls.filter((c) => c.url.includes('meet.googleapis.com')).length, 0);

  await assert.rejects(() => MEET.attachMeetLink(db, { FieldValue }, meet, 'l2', 'teacher1'), (e) => e.code === 'permission-denied');
  assert.equal(db.store.get('online_lessons/l2').url, 'https://meet.jit.si/room');

  const replaced = await MEET.attachMeetLink(db, { FieldValue }, meet, 'l2', 'teacher2');
  assert.equal(replaced.url, 'https://meet.google.com/new-room-abc');
  assert.equal(db.store.get('online_lessons/l2').provider, 'GOOGLE_MEET');
});

test('finishing the connect stores the refresh token in Secret Manager and the account in Firestore', async () => {
  const db = makeFakeDb({ 'platform_owners/owner1': { active: true } });
  const secrets = makeSecrets({ GOOGLE_MEET_CLIENT_ID: 'id', GOOGLE_MEET_CLIENT_SECRET: 'secret' });
  const idToken = `x.${Buffer.from(JSON.stringify({ email: 'meetings@nexoraedu.app' })).toString('base64url')}.y`;
  const { fetchImpl } = makeFetch([
    ['oauth2.googleapis.com/token', json({ access_token: 'ya29', refresh_token: 'refresh-new', id_token: idToken })],
  ]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });
  const now = 1_700_000_000_000;
  const state = MEET.signState({ uid: 'owner1', purpose: 'meet' }, 'secret', () => now);

  const result = await MEET.finishConnect({ db, FieldValue, meet, code: 'code1', state, redirectUri: 'https://cb.example', now: () => now });

  assert.equal(result.ok, true);
  assert.equal(result.email, 'meetings@nexoraedu.app');
  assert.equal(secrets.store.get('GOOGLE_MEET_REFRESH_TOKEN'), 'refresh-new');
  const account = db.store.get('platform_settings/google_meet');
  assert.equal(account.connected, true);
  assert.equal(account.accountEmail, 'meetings@nexoraedu.app');
  assert.equal(account.refreshToken, undefined);
});

test('finishing the connect refuses a state signed for someone else or tampered with', async () => {
  const db = makeFakeDb({ 'platform_owners/owner1': { active: true } });
  const secrets = makeSecrets({ GOOGLE_MEET_CLIENT_ID: 'id', GOOGLE_MEET_CLIENT_SECRET: 'secret' });
  const { fetchImpl, calls } = makeFetch([['oauth2.googleapis.com/token', json({ access_token: 'a', refresh_token: 'b' })]]);
  const meet = MEET.createMeetService({ secrets, fetchImpl });
  const now = 1_700_000_000_000;

  const outsider = MEET.signState({ uid: 'someone-else', purpose: 'meet' }, 'secret', () => now);
  const bad = await MEET.finishConnect({ db, FieldValue, meet, code: 'c', state: outsider, redirectUri: 'https://cb.example', now: () => now });
  assert.deepEqual(bad, { ok: false, error: 'NOT_OWNER' });

  const wrongKey = MEET.signState({ uid: 'owner1', purpose: 'meet' }, 'other', () => now);
  const tampered = await MEET.finishConnect({ db, FieldValue, meet, code: 'c', state: wrongKey, redirectUri: 'https://cb.example', now: () => now });
  assert.deepEqual(tampered, { ok: false, error: 'STATE_INVALID' });
  assert.equal(calls.length, 0);
  assert.equal(secrets.store.has('GOOGLE_MEET_REFRESH_TOKEN'), false);
});

test('status separates "not configured", "not connected" and "ready"', async () => {
  const empty = makeSecrets({});
  const meetA = MEET.createMeetService({ secrets: empty, fetchImpl: async () => json({}) });
  assert.deepEqual(await MEET.meetStatus(makeFakeDb(), meetA), {
    available: false,
    configured: false,
    connected: false,
    accountEmail: '',
    connectedAtMs: null,
    lastCheckedMs: null,
    lastError: '',
    linkSource: '',
  });

  const half = makeSecrets({ GOOGLE_MEET_CLIENT_ID: 'id', GOOGLE_MEET_CLIENT_SECRET: 'secret' });
  const meetB = MEET.createMeetService({ secrets: half, fetchImpl: async () => json({}) });
  const statusB = await MEET.meetStatus(makeFakeDb(), meetB);
  assert.equal(statusB.configured, true);
  assert.equal(statusB.available, false);

  const db = makeFakeDb({ 'platform_settings/google_meet': { connected: true, accountEmail: 'a@b.c', linkSource: 'CALENDAR' } });
  const meetC = MEET.createMeetService({ secrets: connectedSecrets(), fetchImpl: async () => json({}) });
  const statusC = await MEET.meetStatus(db, meetC);
  assert.equal(statusC.available, true);
  assert.equal(statusC.accountEmail, 'a@b.c');
  assert.equal(statusC.linkSource, 'CALENDAR');
});

test('the page Google lands on escapes whatever came back', () => {
  const html = MEET.renderResultPage({ ok: true, message: '<script>alert(1)</script>', detail: 'a"b' });
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('&quot;'));
});
