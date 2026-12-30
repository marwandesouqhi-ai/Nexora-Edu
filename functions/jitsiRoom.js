'use strict';

/**
 * Jitsi rooms for online lessons: one room per lesson, and a teacher who can actually run it.
 *
 * Two deployments are supported by the same code, chosen by what is configured:
 * 1. meet.jit.si (nothing configured). Free, no account for students. The person who starts the room must
 *    sign in to Jitsi once, and that account is what makes them moderator; meetings are capped at 95
 *    minutes. Whoever arrives first is moderator, so the room must be started by the teacher.
 * 2. A server the platform controls (self-hosted Jitsi, or JaaS): set JITSI_DOMAIN, and when JWT auth is on
 *    also JITSI_APP_ID, JITSI_KID and JITSI_PRIVATE_KEY (the PEM). The platform then signs a token per
 *    person: moderator for the teacher, plain participant for a student. That is what makes "only the
 *    teacher can mute, remove or lock" true regardless of who opens the room first, and it has no time cap.
 *
 * Nothing here needs a monthly account. What it does need is stated in docs/jitsi-rooms.md.
 */

const crypto = require('node:crypto');

const DEFAULT_DOMAIN = 'meet.jit.si';
const ROOM_PREFIX = 'NexoraEdu';
const TOKEN_TTL_SECONDS = 6 * 60 * 60;

function makeErr(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

/** Deterministic, unguessable room name for a lesson: the id is hashed, so the name cannot be walked. */
function roomNameFor(lessonId) {
  const id = String(lessonId || '').trim();
  if (!id) throw makeErr('invalid-argument', 'معرّف الحصة مطلوب');
  const digest = crypto.createHash('sha256').update(`nexoraedu:jitsi:${id}`).digest('hex').slice(0, 18);
  return `${ROOM_PREFIX}-${digest}`;
}

function configFromEnv(env = process.env) {
  const domain = String(env.JITSI_DOMAIN || DEFAULT_DOMAIN).trim().toLowerCase();
  const appId = String(env.JITSI_APP_ID || '').trim();
  const kid = String(env.JITSI_KID || '').trim();
  const privateKey = String(env.JITSI_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const jwt = Boolean(appId && kid && privateKey);
  return { domain, appId, kid, privateKey, jwt, custom: domain !== DEFAULT_DOMAIN };
}

const b64url = (input) => Buffer.from(input).toString('base64url');

/** HS256/RS256 JWT for one participant. Moderator is decided here, on the server, never by the browser. */
function signToken({ appId, kid, privateKey, room, name, email, moderator, now = Date.now, ttlSeconds = TOKEN_TTL_SECONDS }) {
  if (!appId || !kid || !privateKey) throw makeErr('failed-precondition', 'JITSI_NOT_CONFIGURED: مفاتيح JWT مش متسجلة');
  const issuedAt = Math.floor(now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const payload = {
    aud: 'jitsi',
    iss: 'chat',
    sub: appId,
    room: String(room),
    iat: issuedAt,
    nbf: issuedAt - 10,
    exp: issuedAt + ttlSeconds,
    context: {
      user: {
        name: String(name || '').slice(0, 80) || 'ضيف',
        ...(email ? { email: String(email) } : {}),
        moderator: moderator === true,
      },
      features: moderator === true ? { livestreaming: false, recording: false, transcription: false } : {},
    },
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = crypto.sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url');
  return `${unsigned}.${signature}`;
}

/**
 * What a browser needs to open the room. `role` decides the token: 'TEACHER' is moderator, 'STUDENT' is not.
 * Without JWT configuration there is no token and the room is a plain link, which is the meet.jit.si case.
 */
function describeRoom(lesson, { role, displayName, email, config = configFromEnv(), now = Date.now } = {}) {
  const room = roomNameFor(lesson?.id);
  const moderator = role === 'TEACHER';
  const token = config.jwt
    ? signToken({
        appId: config.appId,
        kid: config.kid,
        privateKey: config.privateKey,
        room,
        name: displayName,
        email,
        moderator,
        now,
      })
    : null;
  return {
    domain: config.domain,
    roomName: room,
    moderator,
    token,
    /** true when the server, not the browser, decides who moderates. */
    enforced: Boolean(config.jwt),
    subject: String(lesson?.title || 'حصة أونلاين').slice(0, 120),
  };
}

/**
 * Who may run this lesson's room. The lesson document and `staff_access` decide, never the browser:
 * the teacher always may; an active assistant of that teacher may when their permissions include managing
 * lessons (the same predicate `online_lessons` in firestore.rules uses); a platform owner may; anyone else
 * (a student, a guardian, an assistant of another teacher, a stopped assistant) gets NONE.
 */
function resolveRoomRole({ uid, lesson, staff, isOwner = false }) {
  if (!uid || !lesson || !lesson.teacherId) return 'NONE';
  if (lesson.teacherId === uid) return 'TEACHER';
  const manages = staff && staff.active === true && staff.teacherId === lesson.teacherId &&
    (staff.canManageLessons ?? (staff.canManageStudents === true || staff.canSendGroupMessages === true)) === true;
  if (manages) return 'ASSISTANT';
  if (isOwner === true) return 'OWNER';
  return 'NONE';
}

const canModerateRoom = (role) => role === 'TEACHER' || role === 'ASSISTANT' || role === 'OWNER';

/** The same trimming for both sides: a lesson needs audio, video, screen share, chat and hands. */
const TOOLBAR_BUTTONS = [
  'microphone',
  'camera',
  'desktop',
  'chat',
  'raisehand',
  'participants-pane',
  'tileview',
  'fullscreen',
  'settings',
  'hangup',
];

/** Interface options shared by the teacher and the student screen. */
function interfaceConfig(role) {
  return {
    TOOLBAR_BUTTONS: role === 'TEACHER' ? [...TOOLBAR_BUTTONS, 'security', 'mute-everyone'] : TOOLBAR_BUTTONS,
    DISABLE_JOIN_LEAVE_NOTIFICATIONS: true,
    MOBILE_APP_PROMO: false,
    SHOW_JITSI_WATERMARK: false,
    DEFAULT_BACKGROUND: '#0B1120',
    DEFAULT_LOCAL_DISPLAY_NAME: 'طالب',
  };
}

module.exports = {
  DEFAULT_DOMAIN,
  ROOM_PREFIX,
  TOKEN_TTL_SECONDS,
  TOOLBAR_BUTTONS,
  roomNameFor,
  configFromEnv,
  signToken,
  describeRoom,
  interfaceConfig,
  resolveRoomRole,
  canModerateRoom,
};
