'use strict';

/**
 * Google Meet for online lessons.
 *
 * One platform Google account creates the meeting, so a teacher never signs in to Google and their own
 * name never appears in the room. The refresh token lives in Secret Manager (never in Firestore); only
 * metadata (which account, when) is written to `platform_settings/google_meet`.
 *
 * What is guaranteed and what is not:
 * - The LINK is gated by the platform: `online_lessons` is unreadable by students, and `getLessonAccess`
 *   hands the URL only to a verified student of that teacher, in that group, with a paid month.
 * - Meet itself does not limit who may join a space: anyone holding the link can join it. The gate is
 *   what keeps it from leaking, exactly as it does for a Jitsi room today.
 *
 * Two ways to get the link, in this order:
 * 1. Meet REST API `spaces.create` with `config.accessType = OPEN`, so students join without knocking.
 * 2. Calendar API: one event on the platform calendar with `conferenceData.createRequest`, and its
 *    `hangoutLink` is used. This path exists because the Meet REST API is reported to refuse free Gmail
 *    accounts; the calendar path is the one Google documents as working for every account type. A room
 *    made this way takes the account's default access type, which may make guests knock.
 *
 * HTTP and clock are injected (`request`, `fetchImpl`, `now`) so every rule here is unit-testable offline.
 */

const crypto = require('node:crypto');
const PLAN = require('./plan');

const MEET_SCOPE = 'https://www.googleapis.com/auth/meetings.space.created';
const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const OAUTH_SCOPES = [MEET_SCOPE, CALENDAR_SCOPE];
const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const SPACES_ENDPOINT = 'https://meet.googleapis.com/v2/spaces';
const CALENDAR_ENDPOINT = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const SECRET_MANAGER = 'https://secretmanager.googleapis.com/v1';

const SECRET_CLIENT_ID = 'GOOGLE_MEET_CLIENT_ID';
const SECRET_CLIENT_SECRET = 'GOOGLE_MEET_CLIENT_SECRET';
const SECRET_REFRESH_TOKEN = 'GOOGLE_MEET_REFRESH_TOKEN';

const SETTINGS_COLLECTION = 'platform_settings';
const SETTINGS_DOC = 'google_meet';

const STATE_TTL_MS = 10 * 60_000;
const TOKEN_SKEW_MS = 60_000;
const MEET_URI = /^https:\/\/meet\.google\.com\/[a-zA-Z0-9-]+$/;
/** The Meet API answers one of these when the account may not use it: then the calendar path is tried. */
const FALLBACK_STATUS = new Set([401, 403, 404]);

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function toMillis(val) {
  if (!val) return null;
  if (typeof val === 'number') return val;
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (val instanceof Date) return val.getTime();
  if (typeof val._seconds === 'number') return val._seconds * 1000;
  const parsed = Date.parse(String(val));
  return Number.isNaN(parsed) ? null : parsed;
}

const isStatus = (e, status) => e?.status === status || e?.response?.status === status || e?.code === status;

/** JSON body of a fetch Response, never throwing on an empty or non-JSON body. */
async function readJson(res) {
  const text = typeof res?.text === 'function' ? await res.text() : '';
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text.slice(0, 300) };
  }
}

// ---------------------------------------------------------------------------
// Secret Manager: the OAuth client pair and the refresh token
// ---------------------------------------------------------------------------

/**
 * Reads and writes the three Meet secrets.
 * `request(url, {method, data})` is the service-account HTTP call (injected; tests never touch Google).
 */
function createSecretStore({ projectId, request, log = console }) {
  const base = () => {
    if (!projectId) throw makeErr('failed-precondition', 'معرّف مشروع فايربيز غير معروف');
    return `${SECRET_MANAGER}/projects/${projectId}/secrets`;
  };

  async function read(name) {
    try {
      const body = await request(`${base()}/${encodeURIComponent(name)}/versions/latest:access`);
      const data = body?.payload?.data || '';
      return data ? Buffer.from(data, 'base64').toString('utf8') : '';
    } catch (e) {
      if (isStatus(e, 404)) return null;
      log.warn?.('meet secret read failed', name, e?.code || e?.message);
      throw makeErr('failed-precondition', 'تعذر قراءة إعدادات جوجل ميت من Secret Manager');
    }
  }

  async function write(name, value) {
    try {
      await request(`${base()}?secretId=${encodeURIComponent(name)}`, {
        method: 'POST',
        data: { replication: { automatic: {} } },
      });
    } catch (e) {
      // already exists: add a version to it instead
      if (!isStatus(e, 409)) {
        log.warn?.('meet secret create failed', name, e?.code || e?.message);
        throw makeErr('failed-precondition', 'تعذر حفظ توكن جوجل ميت في Secret Manager');
      }
    }
    await request(`${base()}/${encodeURIComponent(name)}:addVersion`, {
      method: 'POST',
      data: { payload: { data: Buffer.from(String(value), 'utf8').toString('base64') } },
    });
  }

  async function remove(name) {
    try {
      await request(`${base()}/${encodeURIComponent(name)}`, { method: 'DELETE' });
      return true;
    } catch (e) {
      if (isStatus(e, 404)) return false;
      log.warn?.('meet secret delete failed', name, e?.code || e?.message);
      throw makeErr('failed-precondition', 'تعذر مسح توكن جوجل ميت');
    }
  }

  return { read, write, remove };
}

// ---------------------------------------------------------------------------
// OAuth state: the connect link is short-lived and signed, so only the owner's own start can finish it
// ---------------------------------------------------------------------------

function signState(payload, key, now = Date.now) {
  const exp = Number(payload?.exp) || now() + STATE_TTL_MS;
  const body = Buffer.from(JSON.stringify({ ...payload, exp }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', String(key)).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyState(token, key, now = Date.now) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = crypto.createHmac('sha256', String(key)).update(body).digest('base64url');
  const a = Buffer.from(expected);
  const b = Buffer.from(sig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid) return null;
  if (!(Number(parsed.exp) > now())) return null;
  return parsed;
}

// ---------------------------------------------------------------------------
// The Google side: token exchange, spaces, calendar fallback
// ---------------------------------------------------------------------------

function createMeetService({ secrets, fetchImpl = globalThis.fetch, now = Date.now, log = console }) {
  let cached = { token: '', expiresAt: 0 };

  async function credentials() {
    const [id, secret] = await Promise.all([secrets.read(SECRET_CLIENT_ID), secrets.read(SECRET_CLIENT_SECRET)]);
    return { clientId: String(id || '').trim(), clientSecret: String(secret || '').trim() };
  }

  async function storedRefreshToken() {
    return String((await secrets.read(SECRET_REFRESH_TOKEN)) || '').trim();
  }

  async function postForm(params) {
    const res = await fetchImpl(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
    const body = await readJson(res);
    if (!res.ok) {
      const err = makeErr('failed-precondition', 'MEET_TOKEN_REJECTED: جوجل رفض توكن حساب ميت');
      err.status = res.status;
      err.detail = String(body?.error || body?.raw || '');
      throw err;
    }
    return body;
  }

  /** A user access token for the platform account, refreshed from the stored refresh token. */
  async function accessToken({ force = false } = {}) {
    if (!force && cached.token && cached.expiresAt - TOKEN_SKEW_MS > now()) return cached.token;
    const refreshToken = await storedRefreshToken();
    if (!refreshToken) throw makeErr('failed-precondition', 'MEET_NOT_CONNECTED: حساب جوجل ميت مش مربوط بالمنصة');
    const { clientId, clientSecret } = await credentials();
    if (!clientId || !clientSecret) throw makeErr('failed-precondition', 'MEET_NOT_CONFIGURED: إعدادات جوجل ميت مش مظبوطة');
    const body = await postForm({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const token = String(body.access_token || '');
    if (!token) throw makeErr('failed-precondition', 'MEET_TOKEN_REJECTED: جوجل مدّاش توكن جديد');
    const expiresIn = Math.max(30, Number(body.expires_in) || 3600);
    cached = { token, expiresAt: now() + expiresIn * 1000 };
    return token;
  }

  async function createSpaceViaMeetApi(token) {
    const call = async (payload) => {
      const res = await fetchImpl(SPACES_ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await readJson(res);
      if (!res.ok) {
        const err = makeErr('failed-precondition', 'MEET_API_REJECTED: جوجل ميت رفض إنشاء الاجتماع');
        err.status = res.status;
        err.detail = String(body?.error?.message || body?.error || body?.raw || '').slice(0, 300);
        throw err;
      }
      return body;
    };
    // OPEN: a student with the link joins without knocking. If the account refuses that setting, ask for
    // the account default rather than failing the whole lesson.
    let body;
    try {
      body = await call({ config: { accessType: 'OPEN' } });
    } catch (e) {
      if (!isStatus(e, 400)) throw e;
      body = await call({});
    }
    const meetingUri = String(body.meetingUri || '');
    if (!MEET_URI.test(meetingUri)) throw makeErr('failed-precondition', 'MEET_API_REJECTED: جوجل رجّع لينك غير صالح');
    return { spaceName: String(body.name || ''), meetingUri, meetingCode: String(body.meetingCode || '') };
  }

  /**
   * Calendar fallback: one event on the platform calendar carrying a Meet conference. The event is kept
   * (not deleted), so the room is never left dangling from a deleted event, and the lesson link is a room
   * that already exists when the student opens it.
   */
  async function createSpaceViaCalendar(token, { title, startsAtMs, durationMinutes }) {
    const startMs = Number(startsAtMs) > 0 ? Number(startsAtMs) : now() + 5 * 60_000;
    const minutes = Math.min(360, Math.max(5, Number(durationMinutes) || 60));
    const res = await fetchImpl(`${CALENDAR_ENDPOINT}?conferenceDataVersion=1`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        summary: title ? `حصة: ${String(title).slice(0, 120)}` : 'حصة أونلاين — NexoraEdu',
        description: 'اتعملت تلقائياً من منصة NexoraEdu لحصة أونلاين.',
        start: { dateTime: new Date(startMs).toISOString(), timeZone: 'Africa/Cairo' },
        end: { dateTime: new Date(startMs + minutes * 60_000).toISOString(), timeZone: 'Africa/Cairo' },
        conferenceData: {
          createRequest: {
            requestId: `nexoraedu-${startMs}-${crypto.randomUUID()}`,
            conferenceSolutionKey: { type: 'hangoutsMeet' },
          },
        },
      }),
    });
    const body = await readJson(res);
    if (!res.ok) {
      const err = makeErr('failed-precondition', 'MEET_CALENDAR_REJECTED: جوجل رفض إنشاء الاجتماع من التقويم');
      err.status = res.status;
      err.detail = String(body?.error?.message || body?.error || body?.raw || '').slice(0, 300);
      throw err;
    }
    const meetingUri = String(body.hangoutLink || body?.conferenceData?.entryPoints?.find((p) => p?.entryPointType === 'video')?.uri || '');
    if (!MEET_URI.test(meetingUri)) throw makeErr('failed-precondition', 'MEET_CALENDAR_REJECTED: مفيش لينك ميت في الحدث');
    return { spaceName: '', meetingUri, meetingCode: meetingUri.split('/').pop(), eventId: String(body.id || '') };
  }

  /** A new room for one lesson. Tries the Meet API first, the calendar second. */
  async function createSpace({ title = '', startsAtMs = null, durationMinutes = 60 } = {}) {
    const token = await accessToken();
    try {
      const space = await createSpaceViaMeetApi(token);
      return { ...space, source: 'MEET_API' };
    } catch (e) {
      if (!FALLBACK_STATUS.has(Number(e.status))) throw e;
      log.warn?.('meet spaces.create refused, using the calendar path:', e.status, e.detail || '');
      const space = await createSpaceViaCalendar(token, { title, startsAtMs, durationMinutes });
      return { ...space, source: 'CALENDAR' };
    }
  }

  async function connectUrl({ state, redirectUri }) {
    const { clientId } = await credentials();
    if (!clientId) throw makeErr('failed-precondition', 'MEET_NOT_CONFIGURED: مفتاح العميل (Client ID) مش متسجل');
    const url = new URL(AUTH_ENDPOINT);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', OAUTH_SCOPES.join(' '));
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'consent');
    url.searchParams.set('include_granted_scopes', 'true');
    url.searchParams.set('state', state);
    return url.toString();
  }

  async function exchangeCode({ code, redirectUri }) {
    const { clientId, clientSecret } = await credentials();
    if (!clientId || !clientSecret) throw makeErr('failed-precondition', 'MEET_NOT_CONFIGURED: إعدادات جوجل ميت مش مظبوطة');
    const body = await postForm({
      grant_type: 'authorization_code',
      code: String(code || ''),
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
    });
    const refreshToken = String(body.refresh_token || '');
    if (!refreshToken) {
      throw makeErr('failed-precondition', 'MEET_NO_REFRESH_TOKEN: جوجل مدّاش توكن دائم. شيل وصول التطبيق من حساب جوجل وجرّب تاني.');
    }
    return { refreshToken, accessToken: String(body.access_token || ''), idToken: String(body.id_token || '') };
  }

  /** The account email from the id_token Google returned, so the admin sees which account was connected. */
  function emailFromIdToken(idToken) {
    try {
      const payload = String(idToken || '').split('.')[1];
      if (!payload) return '';
      const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
      return String(claims?.email || '');
    } catch {
      return '';
    }
  }

  async function saveRefreshToken(token) {
    await secrets.write(SECRET_REFRESH_TOKEN, token);
    cached = { token: '', expiresAt: 0 };
  }

  async function disconnect() {
    cached = { token: '', expiresAt: 0 };
    return secrets.remove(SECRET_REFRESH_TOKEN);
  }

  async function configured() {
    const { clientId, clientSecret } = await credentials();
    return Boolean(clientId && clientSecret);
  }

  async function connected() {
    return Boolean(await storedRefreshToken());
  }

  return {
    accessToken,
    createSpace,
    connectUrl,
    exchangeCode,
    emailFromIdToken,
    saveRefreshToken,
    disconnect,
    configured,
    connected,
    clientSecret: async () => (await credentials()).clientSecret,
  };
}

// ---------------------------------------------------------------------------
// Firestore: metadata only, never a token
// ---------------------------------------------------------------------------

async function readMeetAccount(db) {
  const snap = await db.collection(SETTINGS_COLLECTION).doc(SETTINGS_DOC).get().catch(() => null);
  return snap?.exists ? snap.data() || {} : {};
}

async function writeMeetAccount(db, { FieldValue }, patch) {
  await db
    .collection(SETTINGS_COLLECTION)
    .doc(SETTINGS_DOC)
    .set({ ...patch, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

async function isPlatformOwner(db, uid) {
  if (!uid) return false;
  const snap = await db.collection('platform_owners').doc(uid).get().catch(() => null);
  return Boolean(snap?.exists);
}

/** What the admin and the teacher screens may know. No secret ever leaves here. */
async function meetStatus(db, meet) {
  const [account, configured, connected] = await Promise.all([readMeetAccount(db), meet.configured(), meet.connected()]);
  const ready = Boolean(configured && connected);
  return {
    available: ready,
    configured,
    connected,
    accountEmail: String(account.accountEmail || ''),
    connectedAtMs: toMillis(account.connectedAt),
    lastCheckedMs: toMillis(account.lastCheckedAt),
    lastError: String(account.lastError || ''),
    linkSource: String(account.linkSource || ''),
  };
}

// ---------------------------------------------------------------------------
// Connect / test / disconnect (platform owner only)
// ---------------------------------------------------------------------------

async function startConnect({ db, meet, uid, redirectUri, now = Date.now }) {
  if (!(await isPlatformOwner(db, uid))) throw makeErr('permission-denied', 'مالك المنصة فقط يقدر يربط حساب جوجل ميت');
  const key = await meet.clientSecret();
  if (!key) throw makeErr('failed-precondition', 'MEET_NOT_CONFIGURED: سر العميل (Client Secret) مش متسجل');
  const state = signState({ uid, purpose: 'meet' }, key, now);
  const url = await meet.connectUrl({ state, redirectUri });
  return { url };
}

/** Finishes the owner's connect: checks the signature, stores the refresh token, records which account. */
async function finishConnect({ db, FieldValue, meet, code, state, redirectUri, now = Date.now }) {
  const key = await meet.clientSecret();
  if (!key) return { ok: false, error: 'MEET_NOT_CONFIGURED' };
  const parsed = verifyState(state, key, now);
  if (!parsed || parsed.purpose !== 'meet') return { ok: false, error: 'STATE_INVALID' };
  if (!(await isPlatformOwner(db, parsed.uid))) return { ok: false, error: 'NOT_OWNER' };
  if (!code) return { ok: false, error: 'NO_CODE' };

  const tokens = await meet.exchangeCode({ code, redirectUri });
  await meet.saveRefreshToken(tokens.refreshToken);
  const accountEmail = meet.emailFromIdToken(tokens.idToken);
  await writeMeetAccount(db, { FieldValue }, {
    connected: true,
    accountEmail,
    connectedAt: new Date(now()),
    scopes: OAUTH_SCOPES,
    lastError: '',
  });
  return { ok: true, email: accountEmail };
}

/** A real room, created now, so "connected" means "it works" and not "a green row". */
async function testConnection({ db, FieldValue, meet, now = Date.now }) {
  const space = await meet.createSpace({ title: 'اختبار جوجل ميت', startsAtMs: now(), durationMinutes: 15 });
  await writeMeetAccount(db, { FieldValue }, {
    lastCheckedAt: new Date(now()),
    lastError: '',
    linkSource: space.source,
  });
  return { ok: true, meetingUri: space.meetingUri, source: space.source };
}

async function disconnect({ db, FieldValue, meet }) {
  const removed = await meet.disconnect();
  await writeMeetAccount(db, { FieldValue }, {
    connected: false,
    accountEmail: '',
    lastError: '',
    linkSource: '',
  });
  return { ok: true, removed };
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------

/** The same limits the client form and `online_lessons` rules use. */
function validateLessonInput(data = {}) {
  const title = String(data?.title || '').trim();
  if (!title || title.length > 140) throw makeErr('invalid-argument', 'عنوان الحصة مطلوب (حتى 140 حرفاً)');
  const groupId = String(data?.groupId || 'ALL').trim() || 'ALL';
  if (groupId.length > 120) throw makeErr('invalid-argument', 'اسم المجموعة طويل');
  const type = data?.type === 'RECORDED' ? 'RECORDED' : 'LIVE';
  const durationMinutes = Math.min(360, Math.max(5, Number(data?.durationMinutes) || 60));
  const notes = String(data?.notes || '').trim().slice(0, 1000);
  const startsAtMs = Number(data?.startsAtMs || 0);
  if (type === 'LIVE' && !(startsAtMs > 0)) throw makeErr('invalid-argument', 'حدد موعد بدء الحصة المباشرة');
  return {
    title,
    groupId,
    type,
    durationMinutes,
    notes,
    startsAtMs: startsAtMs > 0 ? startsAtMs : null,
    requiresActiveSubscription: data?.requiresActiveSubscription !== false,
    isPublished: data?.isPublished !== false,
  };
}

/**
 * Who the lesson belongs to: the caller, or the teacher of an active assistant who may manage lessons.
 * Mirrors `online_lessons` in firestore.rules so the server never writes a lesson the rules would refuse.
 */
async function resolveTeacherId(db, uid, requestedTeacherId) {
  if (!uid) throw makeErr('unauthenticated', 'سجّل الدخول أولاً');
  const wanted = String(requestedTeacherId || uid).trim();
  if (wanted === uid) return uid;
  const staffSnap = await db.collection('staff_access').doc(uid).get();
  const staff = staffSnap?.exists ? staffSnap.data() : null;
  const managesLessons = staff && staff.active === true && staff.teacherId === wanted &&
    (staff.canManageLessons ?? (staff.canManageStudents === true || staff.canSendGroupMessages === true)) === true;
  if (!managesLessons) throw makeErr('permission-denied', 'غير مصرح لك بإنشاء حصة لهذا المدرس');
  return wanted;
}

async function assertMayTouchLesson(db, uid, lesson) {
  if (lesson.teacherId === uid) return;
  if (await isPlatformOwner(db, uid)) return;
  const staffSnap = await db.collection('staff_access').doc(uid).get().catch(() => null);
  const staff = staffSnap?.exists ? staffSnap.data() : null;
  const managesLessons = staff && staff.active === true && staff.teacherId === lesson.teacherId &&
    (staff.canManageLessons ?? (staff.canManageStudents === true || staff.canSendGroupMessages === true)) === true;
  if (!managesLessons) throw makeErr('permission-denied', 'غير مصرح لك بتعديل هذه الحصة');
}

/**
 * Creates the room and then the lesson document, so a lesson never exists without its link.
 * Nothing is written when Google refuses: the teacher sees the reason and can use Jitsi instead.
 */
async function createMeetLesson(db, { FieldValue, Timestamp }, meet, data, uid) {
  const input = validateLessonInput(data);
  const teacherId = await resolveTeacherId(db, uid, data?.teacherId);
  await PLAN.assertOpen(db, teacherId, makeErr);
  const space = await meet.createSpace({
    title: input.title,
    startsAtMs: input.startsAtMs,
    durationMinutes: input.durationMinutes,
  });
  const ref = await db.collection('online_lessons').add({
    teacherId,
    title: input.title,
    groupId: input.groupId,
    type: input.type,
    provider: 'GOOGLE_MEET',
    url: space.meetingUri,
    startsAt: input.startsAtMs ? Timestamp.fromMillis(input.startsAtMs) : null,
    durationMinutes: input.durationMinutes,
    notes: input.notes,
    requiresActiveSubscription: input.requiresActiveSubscription,
    isPublished: input.isPublished,
    attendanceCount: 0,
    meetSpace: space.spaceName || '',
    meetLinkSource: space.source,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { lessonId: ref.id, url: space.meetingUri, meetingCode: space.meetingCode || '', source: space.source };
}

/** Adds a room to a lesson that has none (created before the account was connected, or a failed create). */
async function attachMeetLink(db, { FieldValue }, meet, lessonId, uid, { force = false } = {}) {
  const id = String(lessonId || '').trim();
  if (!id) throw makeErr('invalid-argument', 'معرّف الحصة مطلوب');
  const ref = db.collection('online_lessons').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw makeErr('not-found', 'الحصة غير موجودة');
  const lesson = snap.data() || {};
  await assertMayTouchLesson(db, uid, lesson);
  await PLAN.assertOpen(db, lesson.teacherId, makeErr);

  const current = String(lesson.url || '');
  if (!force && MEET_URI.test(current)) return { lessonId: id, url: current, source: String(lesson.meetLinkSource || '') };

  const space = await meet.createSpace({
    title: lesson.title || '',
    startsAtMs: toMillis(lesson.startsAt),
    durationMinutes: Number(lesson.durationMinutes || 60),
  });
  await ref.update({
    provider: 'GOOGLE_MEET',
    url: space.meetingUri,
    meetSpace: space.spaceName || '',
    meetLinkSource: space.source,
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { lessonId: id, url: space.meetingUri, source: space.source };
}

// ---------------------------------------------------------------------------
// The page Google lands on after the owner approves
// ---------------------------------------------------------------------------

const escapeHtml = (s) =>
  String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderResultPage({ ok, message, detail = '' }) {
  const title = ok ? 'تم ربط جوجل ميت' : 'تعذر ربط جوجل ميت';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B1120;color:#E5E7EB;font-family:system-ui,"Segoe UI",Tahoma,sans-serif;padding:24px}
.card{max-width:520px;background:#111827;border:1px solid #1F2937;border-radius:20px;padding:28px;text-align:center}
h1{font-size:20px;margin:0 0 12px;color:${ok ? '#34D399' : '#F87171'}}
p{margin:0 0 10px;line-height:1.7;font-size:14px;color:#CBD5E1}
small{color:#94A3B8}</style></head>
<body><div class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p>${detail ? `<small>${escapeHtml(detail)}</small>` : ''}<p style="margin-top:18px"><small>تقدر تقفل الصفحة دي وترجع للوحة الإدارة.</small></p></div></body></html>`;
}

module.exports = {
  OAUTH_SCOPES,
  MEET_SCOPE,
  CALENDAR_SCOPE,
  SECRET_CLIENT_ID,
  SECRET_CLIENT_SECRET,
  SECRET_REFRESH_TOKEN,
  SETTINGS_COLLECTION,
  SETTINGS_DOC,
  MEET_URI,
  createSecretStore,
  createMeetService,
  signState,
  verifyState,
  readMeetAccount,
  writeMeetAccount,
  isPlatformOwner,
  meetStatus,
  startConnect,
  finishConnect,
  testConnection,
  disconnect,
  validateLessonInput,
  resolveTeacherId,
  createMeetLesson,
  attachMeetLink,
  renderResultPage,
};
