'use strict';

/**
 * Online Lessons Phase 1 — Backend Gate & Idempotent Auto-Attendance.
 *
 * Supports 4 zero-cost providers:
 * - YOUTUBE (embedded youtube-nocookie iframe — Live Unlisted & Recorded + watermark)
 * - JITSI (embedded meet.jit.si iframe — interactive live with zero app install)
 * - ZOOM (secure external link after gate & auto-attendance)
 * - GOOGLE_MEET (secure external link after gate & auto-attendance)
 * - EXTERNAL (fallback https:// link)
 */

const { verifyStudent } = require('./onlineExam');
const PLAN = require('./plan');
const ENR = require('./enrollment');
const PRES = require('./lessonPresence');
const JITSI = require('./jitsiRoom');

const LIVE_EARLY_MS = 15 * 60_000; // open 15 min before startsAt
const LIVE_GRACE_MS = 30 * 60_000; // keep open 30 min after durationMinutes

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function monthKeyOf(ms = Date.now()) {
  return dateKeyOf(ms).slice(0, 7);
}

function dateKeyOf(ms = Date.now()) {
  // the Cairo day, like the teacher's sheet: a lesson after midnight belongs to the new day
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(ms));
}

function timeLabelOf(ms = Date.now()) {
  return new Date(ms).toLocaleTimeString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', hour: '2-digit', minute: '2-digit' });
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

function isSafeHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    return u.protocol === 'https:';
  } catch {
    return false;
  }
}

/** Extracts a safe 11-char YouTube video ID from watch/youtu.be/embed/live/shorts URLs. */
function extractYoutubeVideoId(rawUrl) {
  if (!isSafeHttpsUrl(rawUrl)) return null;
  try {
    const u = new URL(String(rawUrl).trim());
    const host = u.hostname.replace(/^www\./, '').toLowerCase();
    let candidate = '';
    if (host === 'youtu.be') {
      candidate = u.pathname.replace(/^\//, '').split('/')[0];
    } else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname === '/watch') {
        candidate = u.searchParams.get('v') || '';
      } else {
        const parts = u.pathname.split('/').filter(Boolean);
        if (['embed', 'live', 'shorts', 'v'].includes(parts[0]) && parts[1]) {
          candidate = parts[1];
        }
      }
    }
    return /^[a-zA-Z0-9_-]{11}$/.test(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

/** Extracts a clean Jitsi room path for meet.jit.si embedding. */
function extractJitsiEmbedUrl(rawUrl) {
  if (!isSafeHttpsUrl(rawUrl)) return null;
  try {
    const u = new URL(String(rawUrl).trim());
    if (u.hostname.toLowerCase() !== 'meet.jit.si') return null;
    const room = u.pathname.replace(/^\/+/, '').split('/')[0];
    if (!room || !/^[a-zA-Z0-9_-]{3,120}$/.test(room)) return null;
    return `https://meet.jit.si/${room}#config.prejoinPageEnabled=true&config.disableDeepLinking=true`;
  } catch {
    return null;
  }
}

const isForAll = (lessonGroupId) => ['', 'ALL', 'الكل'].includes(String(lessonGroupId || '').trim());

/** `studentGroups` is one group name or the list of the student's groups with this teacher. */
function groupMatches(lessonGroupId, studentGroups) {
  if (isForAll(lessonGroupId)) return true;
  return [].concat(studentGroups || []).some((g) => String(g).trim() === String(lessonGroupId).trim());
}

function computeLessonStatus(lesson, hasActiveSub, nowMs = Date.now()) {
  if (lesson.requiresActiveSubscription && !hasActiveSub) return 'LOCKED';
  if (lesson.type !== 'LIVE') return 'AVAILABLE';
  const startMs = toMillis(lesson.startsAt);
  if (!startMs) return 'AVAILABLE';
  const durationMs = Math.max(5, Number(lesson.durationMinutes || 60)) * 60_000;
  if (nowMs < startMs - LIVE_EARLY_MS) return 'UPCOMING';
  if (nowMs > startMs + durationMs + LIVE_GRACE_MS) return 'ENDED';
  return 'LIVE_NOW';
}

/** Is this month paid to this teacher, or is a receipt for it under review? One answer for all the student's groups. */
async function hasCurrentSubscription(db, studentId, nowMs = Date.now()) {
  return ENR.hasAccessFor(db, studentId, monthKeyOf(nowMs));
}

/**
 * Lists published lessons for the verified student's group WITHOUT ever returning the secret `url`.
 */
async function listStudentLessons(db, data, nowMs = Date.now(), callerUid = null) {
  const verified = await verifyStudent(db, data, callerUid);
  const { card, student } = verified;
  const studentId = card.studentId;
  const teacherId = card.teacherId;
  const groups = ENR.groupNamesOf(student);

  const [hasSub, lessonsSnap, logsSnap] = await Promise.all([
    hasCurrentSubscription(db, studentId, nowMs),
    db.collection('online_lessons').where('teacherId', '==', teacherId).get(),
    db.collection('lesson_attendance_logs').where('studentId', '==', studentId).get().catch(() => ({ docs: [] })),
  ]);

  const joined = new Map(logsSnap.docs.map((d) => [d.data()?.lessonId, d.data()]));
  const lessons = [];

  for (const docSnap of lessonsSnap.docs) {
    const l = docSnap.data() || {};
    if (l.isPublished !== true) continue;
    if (!groupMatches(l.groupId, groups)) continue;

    const status = computeLessonStatus(l, hasSub, nowMs);
    lessons.push({
      id: docSnap.id,
      title: l.title || '',
      groupId: l.groupId || 'ALL',
      type: l.type || 'RECORDED',
      provider: l.provider || 'EXTERNAL',
      startsAtMs: toMillis(l.startsAt),
      durationMinutes: Number(l.durationMinutes || 60),
      notes: l.notes || '',
      requiresActiveSubscription: l.requiresActiveSubscription !== false,
      status,
      alreadyJoined: joined.has(docSnap.id),
      // live lessons only: PARTIAL until 70% of the class or the check code. Logs older than that rule have none.
      presence: joined.get(docSnap.id)?.presence ?? null,
      minutes: joined.get(docSnap.id)?.minutes ?? null,
      // SECURITY: `url` is intentionally NEVER included in listStudentLessons
    });
  }

  lessons.sort((a, b) => {
    if (a.status === 'LIVE_NOW' && b.status !== 'LIVE_NOW') return -1;
    if (b.status === 'LIVE_NOW' && a.status !== 'LIVE_NOW') return 1;
    return (b.startsAtMs || 0) - (a.startsAtMs || 0);
  });

  return {
    studentName: student.fullName || '',
    joinCode: student.joinCode || '',
    groupName: groups.join('، '),
    hasActiveSubscription: hasSub,
    lessons,
  };
}

/**
 * Security gate before revealing a lesson's URL or YouTube/Jitsi embed target.
 * Verifies: student identity, group match, active subscription, LIVE time window,
 * then records the entry and increments `attendanceCount` once.
 *
 * RECORDED: opening it marks the student PRESENT (long-standing behaviour) and also counts a view in `lesson_views`.
 *   To stop views from counting as attendance, change `countsAsAttendance` below to `false`.
 * LIVE: joining is only "partial"; lessonPresence.js marks PRESENT by minutes or by the check code.
 */
async function getLessonAccess(db, { FieldValue }, data, nowMs = Date.now(), callerUid = null) {
  const lessonId = String(data?.lessonId || '').trim();
  if (!lessonId) throw makeErr('invalid-argument', 'معرّف الحصة مطلوب');

  const verified = await verifyStudent(db, data, callerUid);
  const { card, student } = verified;
  const studentId = card.studentId;
  const teacherId = card.teacherId;
  const groups = ENR.groupsOf(student);
  if (await PLAN.lockFor(db, teacherId, nowMs)) throw makeErr('failed-precondition', 'الحصة مش متاحة دلوقتي. كلّم المدرس');

  const lessonRef = db.collection('online_lessons').doc(lessonId);
  const lessonSnap = await lessonRef.get();
  if (!lessonSnap.exists) throw makeErr('not-found', 'الحصة غير موجودة');
  const lesson = lessonSnap.data() || {};

  if (lesson.teacherId !== teacherId || lesson.isPublished !== true) {
    throw makeErr('permission-denied', 'غير مصرح لك بالوصول لهذه الحصة');
  }
  if (!groupMatches(lesson.groupId, groups.map((g) => g.name))) {
    throw makeErr('permission-denied', 'هذه الحصة مخصصة لمجموعة أخرى');
  }

  // attendance belongs to the group the lesson was given to
  const group = groups.find((g) => g.name === String(lesson.groupId || '').trim()) || groups[0] || { id: null, name: student.groupName || '' };
  const studentGroup = group.name;
  const hasSub = await hasCurrentSubscription(db, studentId, nowMs);
  const status = computeLessonStatus(lesson, hasSub, nowMs);

  if (status === 'LOCKED') {
    throw makeErr('failed-precondition', 'SUBSCRIPTION_REQUIRED: هذه الحصة تتطلب اشتراكاً فعالاً للشهر الحالي');
  }
  if (status === 'UPCOMING') {
    throw makeErr('failed-precondition', 'LESSON_NOT_STARTED: يفتح الدخول قبل موعد الحصة بـ 15 دقيقة');
  }
  if (status === 'ENDED') {
    throw makeErr('failed-precondition', 'LESSON_ENDED: انتهى وقت البث المباشر لهذه الحصة');
  }
  if (!isSafeHttpsUrl(lesson.url)) {
    throw makeErr('failed-precondition', 'رابط الحصة غير صالح حالياً');
  }

  const live = lesson.type === 'LIVE';
  const countsAsAttendance = !live;
  const dateKey = dateKeyOf(nowMs);
  const logRef = PRES.logRef(db, lessonId, studentId);
  const viewRef = PRES.viewRef(db, lessonId, studentId);
  const attRef = db.collection('attendance').doc(ENR.attendanceId(studentId, dateKey, group.id));
  const { ticket, ticketHash } = PRES.newTicket();
  const at = FieldValue.serverTimestamp();
  const klass = { startMs: toMillis(lesson.startsAt) || nowMs, durationMs: Math.max(5, Number(lesson.durationMinutes || 60)) * 60_000 };

  const attendanceResult = await db.runTransaction(async (tx) => {
    const [logSnap, attSnap, viewSnap] = await Promise.all([tx.get(logRef), tx.get(attRef), live ? null : tx.get(viewRef)]);
    const log = logSnap.exists ? logSnap.data() : null;

    if (!live) {
      if (viewSnap.exists) {
        tx.update(viewRef, { views: FieldValue.increment(1), ticketHash, lastBeatMs: nowMs, lastViewAt: at });
      } else {
        tx.set(viewRef, {
          teacherId, lessonId, lessonTitle: lesson.title || '', studentId, studentName: student.fullName || '', groupId: studentGroup,
          views: 1, watchedMs: 0, watchedMinutes: 0, ticketHash, lastBeatMs: nowMs, firstViewAt: at, lastViewAt: at,
        });
      }
    }
    if (log) {
      // a new ticket for this page; time already counted stays. Entries older than the 70% rule were PRESENT on joining.
      if (live) {
        tx.update(logRef, {
          ticketHash,
          lastBeatMs: nowMs,
          ...(log.presence ? {} : { presence: 'PRESENT', presentMs: 0, minutes: 0 }),
          ...(log.startMs && !lesson.startsAt ? {} : klass),
        });
      }
      return { newlyLogged: false, presence: live ? log.presence || 'PRESENT' : 'PRESENT', minutes: log.minutes || 0 };
    }

    tx.set(logRef, {
      teacherId,
      lessonId,
      lessonTitle: lesson.title || '',
      studentId,
      studentName: student.fullName || '',
      groupId: studentGroup,
      joinedAt: at,
      ...(live ? { groupKey: group.id, ...klass, presence: 'PARTIAL', presentMs: 0, minutes: 0, codeOk: false, ticketHash, lastBeatMs: nowMs } : {}),
    });

    tx.update(lessonRef, {
      attendanceCount: FieldValue.increment(1),
      updatedAt: at,
    });

    if (countsAsAttendance && !attSnap.exists) {
      PRES.writeAttendance(tx, db, { teacherId, studentId, student, group, lessonId, dateKey, timeLabel: timeLabelOf(nowMs), nowMs, status: 'PRESENT', role: 'STUDENT' });
    }

    return { newlyLogged: true, presence: live ? 'PARTIAL' : 'PRESENT', minutes: 0 };
  });

  const provider = lesson.provider || 'EXTERNAL';
  const youtubeVideoId = provider === 'YOUTUBE' ? extractYoutubeVideoId(lesson.url) : null;
  const jitsiEmbedUrl = provider === 'JITSI' ? extractJitsiEmbedUrl(lesson.url) : null;
  // The branded room: same room name for the lesson, a plain participant token when the server signs them.
  const jitsiRoom = provider === 'JITSI'
    ? JITSI.describeRoom({ id: lessonId, title: lesson.title }, { role: 'STUDENT', displayName: student.fullName || 'طالب' })
    : null;

  return {
    lessonId,
    title: lesson.title || '',
    type: lesson.type || 'RECORDED',
    provider,
    url: lesson.url,
    youtubeVideoId,
    jitsiEmbedUrl,
    jitsiRoom,
    watermarkText: `${student.fullName || 'طالب'} • ${student.joinCode || ''}`.trim(),
    attendanceRecorded: attendanceResult.presence === 'PRESENT',
    newlyLogged: attendanceResult.newlyLogged,
    // for the once-a-minute report of the open page (lessonHeartbeat)
    studentId,
    teacherId,
    studentName: student.fullName || '',
    ticket,
    presence: attendanceResult.presence,
    minutes: attendanceResult.minutes,
    beatEveryMs: PRES.BEAT_MS,
  };
}

const DEAD_PUSH_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

/**
 * Registers an FCM Web Push token for a verified student.
 * Strictly binds the token to `{ studentId, teacherId, groupName }` so live-lesson
 * notifications NEVER leak to students of other teachers or groups.
 */
async function registerStudentPushToken(db, { FieldValue }, data, callerUid = null) {
  const token = String(data?.token || '').trim();
  const deviceId = String(data?.deviceId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  if (!token || token.length < 20 || token.length > 4096) {
    throw makeErr('invalid-argument', 'رمز الإشعار غير صالح');
  }
  if (!deviceId || deviceId.length < 6) {
    throw makeErr('invalid-argument', 'معرّف الجهاز غير صالح');
  }

  const verified = await verifyStudent(db, data, callerUid);
  const { card, student } = verified;
  const studentId = card.studentId;
  const teacherId = card.teacherId;
  const groupNames = ENR.groupNamesOf(student);
  const docId = `${studentId}_${deviceId}`;

  await db.collection('student_push_tokens').doc(docId).set({
    studentId,
    teacherId,
    groupName: groupNames[0] || '',
    groupNames,
    joinCode: student.joinCode || '',
    token,
    // a signed-in student: signing out on this device stops its alerts (groupMessages.js)
    ...(callerUid && student.studentUid === callerUid ? { uid: callerUid, role: 'STUDENT', deviceId } : {}),
    updatedAt: FieldValue.serverTimestamp(),
  });

  return { ok: true, docId };
}

/**
 * Sends Web Push notifications (works even when the app is closed) STRICTLY to:
 * 1) Students belonging to `lesson.teacherId`
 * 2) Matching `lesson.groupId` (or 'ALL'/'الكل' within that teacher)
 * 3) With an active PAID subscription for the current month when `requiresActiveSubscription !== false`
 *
 * Unique `tag: lesson_${teacherId}_${lessonId}` prevents collisions when multiple teachers are live.
 */
async function sendLiveLessonNotifications(
  db,
  { FieldValue, messaging },
  lessonId,
  lesson,
  { nowMs = Date.now(), force = false } = {}
) {
  if (!lesson || lesson.isPublished !== true) {
    return { status: 'SKIPPED_UNPUBLISHED', sent: 0, targeted: 0 };
  }
  if (!lesson.teacherId) {
    return { status: 'SKIPPED_NO_TEACHER', sent: 0, targeted: 0 };
  }
  if (!force && lesson.liveNotifiedAt) {
    return { status: 'SKIPPED_ALREADY_NOTIFIED', sent: 0, targeted: 0 };
  }

  const teacherId = String(lesson.teacherId);
  const tokensSnap = await db
    .collection('student_push_tokens')
    .where('teacherId', '==', teacherId)
    .get();

  // parents get the group messages, not the live-lesson alerts
  const mine = tokensSnap.docs.filter((d) => d.data()?.role !== 'GUARDIAN' && d.data()?.studentId);
  // the student records decide who is in the group now, not the groups saved with the device
  const ids = [...new Set(mine.map((d) => d.data().studentId))];
  const students = new Map();
  for (let i = 0; i < ids.length; i += 300) {
    (await db.getAll(...ids.slice(i, i + 300).map((x) => db.collection('students').doc(x)))).forEach((d) => d.exists && students.set(d.id, d.data()));
  }
  const matchingDocs = mine.filter((d) => {
    const s = students.get(d.data().studentId);
    if (!s || s.isDeleted === true || s.status === 'INACTIVE' || s.teacherId !== teacherId) return false;
    if (d.data().uid && s.studentUid !== d.data().uid) return false;
    return groupMatches(lesson.groupId, ENR.groupNamesOf(s));
  });
  if (matchingDocs.length === 0) {
    return { status: 'NO_RECIPIENTS', sent: 0, targeted: 0 };
  }

  const requiresSub = lesson.requiresActiveSubscription !== false;
  const subCache = new Map();
  const tokenToRef = new Map();
  const signedIn = new Set(); // these open their account, the others the code page

  for (const docSnap of matchingDocs) {
    const tData = docSnap.data() || {};
    const sid = tData.studentId;
    const tok = tData.token;
    if (!sid || !tok || typeof tok !== 'string') continue;

    if (requiresSub) {
      let hasSub = subCache.get(sid);
      if (hasSub === undefined) {
        hasSub = await hasCurrentSubscription(db, sid, nowMs);
        subCache.set(sid, hasSub);
      }
      if (!hasSub) continue; // STRICT: unsubscribed/unpaid students NEVER receive the notification
    }

    tokenToRef.set(tok, docSnap.ref);
    if (tData.uid) signedIn.add(tok);
  }

  const tokens = Array.from(tokenToRef.keys());
  if (tokens.length === 0) {
    return { status: 'NO_SUBSCRIBED_RECIPIENTS', sent: 0, targeted: 0 };
  }

  const teacherSnap = await db.collection('public_teachers').doc(teacherId).get().catch(() => null);
  const teacherName = teacherSnap?.exists ? String(teacherSnap.data()?.displayName || '').trim() : '';
  const isLive = lesson.type === 'LIVE';
  // published ahead of its time: say when it is, not that it is on now
  const upcoming = isLive && computeLessonStatus(lesson, true, nowMs) === 'UPCOMING';
  const title = upcoming
    ? `حصة أونلاين جديدة${teacherName ? ` — ${teacherName}` : ''}`
    : isLive
    ? `بث مباشر الآن${teacherName ? ` — ${teacherName}` : ''}`
    : `حصة جديدة متاحة${teacherName ? ` — ${teacherName}` : ''}`;
  const when = upcoming ? new Intl.DateTimeFormat('ar-EG', { timeZone: 'Africa/Cairo', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }).format(toMillis(lesson.startsAt)) : '';
  const body = `${String(lesson.title || 'حصة أونلاين').slice(0, 120)} — ${upcoming ? when : 'اضغط للدخول المباشر'}`;
  const tag = `lesson_${teacherId}_${lessonId}`;
  const dataPayload = {
    title,
    body,
    tag,
    url: `/portal?lessonId=${encodeURIComponent(lessonId)}`,
    teacherId,
    lessonId,
  };

  let sent = 0;
  let failed = 0;
  const deadTokens = [];

  const parts = [];
  for (const [list, url] of [[tokens.filter((t) => signedIn.has(t)), '/account'], [tokens.filter((t) => !signedIn.has(t)), dataPayload.url]]) {
    for (let i = 0; i < list.length; i += 500) parts.push([list.slice(i, i + 500), url]);
  }
  for (const [part, url] of parts) {
    const res = await messaging.sendEachForMulticast({
      tokens: part,
      data: { ...dataPayload, url },
      webpush: { headers: { Urgency: 'high', TTL: '3600' } },
      android: { priority: 'high', ttl: 3_600_000 }, // the app: a phone that sleeps gets it at once
    });
    sent += res.successCount;
    failed += res.failureCount;
    res.responses.forEach((r, idx) => {
      if (!r.success && r.error && DEAD_PUSH_CODES.has(r.error.code)) {
        deadTokens.push(part[idx]);
      }
    });
  }

  for (let i = 0; i < deadTokens.length; i += 400) {
    const batch = db.batch();
    for (const deadTok of deadTokens.slice(i, i + 400)) {
      const ref = tokenToRef.get(deadTok);
      if (ref) batch.delete(ref);
    }
    await batch.commit();
  }

  // an announcement ahead of time leaves the "on now" alert still to be sent
  if (!upcoming) await db
    .collection('online_lessons')
    .doc(lessonId)
    .update({
      liveNotifiedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    })
    .catch(() => {});

  return {
    status: sent > 0 ? 'SENT' : 'FAILED',
    targeted: tokens.length,
    sent,
    failed,
    pruned: deadTokens.length,
    tag,
  };
}

module.exports = {
  LIVE_EARLY_MS,
  LIVE_GRACE_MS,
  isSafeHttpsUrl,
  extractYoutubeVideoId,
  extractJitsiEmbedUrl,
  groupMatches,
  computeLessonStatus,
  hasCurrentSubscription,
  listStudentLessons,
  getLessonAccess,
  registerStudentPushToken,
  sendLiveLessonNotifications,
};
