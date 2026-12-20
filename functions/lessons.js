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

const LIVE_EARLY_MS = 15 * 60_000; // open 15 min before startsAt
const LIVE_GRACE_MS = 30 * 60_000; // keep open 30 min after durationMinutes

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function monthKeyOf(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function dateKeyOf(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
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

function groupMatches(lessonGroupId, studentGroupName) {
  const lg = String(lessonGroupId || '').trim();
  if (!lg || lg === 'ALL' || lg === 'الكل') return true;
  return lg === String(studentGroupName || '').trim();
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

async function hasCurrentSubscription(db, studentId, nowMs = Date.now()) {
  const mk = monthKeyOf(nowMs);
  const snap = await db.collection('subscriptions').doc(`${studentId}_${mk}`).get();
  if (!snap.exists) return false;
  return snap.data()?.status === 'PAID';
}

/**
 * Lists published lessons for the verified student's group WITHOUT ever returning the secret `url`.
 */
async function listStudentLessons(db, data, nowMs = Date.now()) {
  const verified = await verifyStudent(db, data);
  const { card, student } = verified;
  const studentId = card.studentId;
  const teacherId = card.teacherId;
  const studentGroup = student.groupName || '';

  const [hasSub, lessonsSnap, logsSnap] = await Promise.all([
    hasCurrentSubscription(db, studentId, nowMs),
    db.collection('online_lessons').where('teacherId', '==', teacherId).get(),
    db.collection('lesson_attendance_logs').where('studentId', '==', studentId).get().catch(() => ({ docs: [] })),
  ]);

  const joinedSet = new Set(logsSnap.docs.map((d) => d.data()?.lessonId).filter(Boolean));
  const lessons = [];

  for (const docSnap of lessonsSnap.docs) {
    const l = docSnap.data() || {};
    if (l.isPublished !== true) continue;
    if (!groupMatches(l.groupId, studentGroup)) continue;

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
      alreadyJoined: joinedSet.has(docSnap.id),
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
    groupName: studentGroup,
    hasActiveSubscription: hasSub,
    lessons,
  };
}

/**
 * Security gate before revealing a lesson's URL or YouTube/Jitsi embed target.
 * Verifies: student identity, group match, active subscription, LIVE time window,
 * then idempotently records attendance (`PRESENT`) and increments `attendanceCount` once.
 */
async function getLessonAccess(db, { FieldValue }, data, nowMs = Date.now()) {
  const lessonId = String(data?.lessonId || '').trim();
  if (!lessonId) throw makeErr('invalid-argument', 'معرّف الحصة مطلوب');

  const verified = await verifyStudent(db, data);
  const { card, student } = verified;
  const studentId = card.studentId;
  const teacherId = card.teacherId;
  const studentGroup = student.groupName || '';

  const lessonRef = db.collection('online_lessons').doc(lessonId);
  const lessonSnap = await lessonRef.get();
  if (!lessonSnap.exists) throw makeErr('not-found', 'الحصة غير موجودة');
  const lesson = lessonSnap.data() || {};

  if (lesson.teacherId !== teacherId || lesson.isPublished !== true) {
    throw makeErr('permission-denied', 'غير مصرح لك بالوصول لهذه الحصة');
  }
  if (!groupMatches(lesson.groupId, studentGroup)) {
    throw makeErr('permission-denied', 'هذه الحصة مخصصة لمجموعة أخرى');
  }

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

  const dateKey = dateKeyOf(nowMs);
  const logRef = db.collection('lesson_attendance_logs').doc(`${lessonId}_${studentId}`);
  const attRef = db.collection('attendance').doc(`${studentId}_${dateKey}`);

  // Idempotent auto-attendance inside a single Firestore transaction
  const attendanceResult = await db.runTransaction(async (tx) => {
    const [logSnap, attSnap] = await Promise.all([tx.get(logRef), tx.get(attRef)]);
    if (logSnap.exists) {
      return { newlyLogged: false };
    }

    tx.set(logRef, {
      teacherId,
      lessonId,
      lessonTitle: lesson.title || '',
      studentId,
      studentName: student.fullName || '',
      groupId: studentGroup,
      joinedAt: FieldValue.serverTimestamp(),
    });

    tx.update(lessonRef, {
      attendanceCount: FieldValue.increment(1),
      updatedAt: FieldValue.serverTimestamp(),
    });

    if (!attSnap.exists) {
      tx.set(attRef, {
        teacherId,
        studentId,
        studentName: student.fullName || '',
        groupName: studentGroup,
        studentUid: student.studentUid || null,
        guardianUid: student.guardianUid || null,
        dateKey,
        status: 'PRESENT',
        source: 'ONLINE_LESSON',
        lessonId,
        checkInTime: FieldValue.serverTimestamp(),
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    return { newlyLogged: true };
  });

  const provider = lesson.provider || 'EXTERNAL';
  const youtubeVideoId = provider === 'YOUTUBE' ? extractYoutubeVideoId(lesson.url) : null;
  const jitsiEmbedUrl = provider === 'JITSI' ? extractJitsiEmbedUrl(lesson.url) : null;

  return {
    lessonId,
    title: lesson.title || '',
    type: lesson.type || 'RECORDED',
    provider,
    url: lesson.url,
    youtubeVideoId,
    jitsiEmbedUrl,
    watermarkText: `${student.fullName || 'طالب'} • ${student.joinCode || ''}`.trim(),
    attendanceRecorded: true,
    newlyLogged: attendanceResult.newlyLogged,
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
  listStudentLessons,
  getLessonAccess,
};
