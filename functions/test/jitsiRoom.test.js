'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const JITSI = require('../jitsiRoom');

const decode = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
const keys = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const privateKey = keys.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
const publicKey = keys.publicKey.export({ type: 'pkcs1', format: 'pem' }).toString();

const jwtConfig = { domain: 'meet.nexoraedu.app', appId: 'vpaas-magic-cookie-abc', kid: 'nexora-key', privateKey, jwt: true, custom: true };

test('the room name is stable per lesson and does not reveal its id', () => {
  const a = JITSI.roomNameFor('lesson_abc123');
  assert.equal(a, JITSI.roomNameFor('lesson_abc123'));
  assert.notEqual(a, JITSI.roomNameFor('lesson_abc124'));
  assert.ok(!a.includes('lesson_abc123'));
  assert.match(a, /^NexoraEdu-[0-9a-f]{18}$/);
  assert.throws(() => JITSI.roomNameFor(''), (e) => e.code === 'invalid-argument');
});

test('the teacher token says moderator, the student token does not', () => {
  const lesson = { id: 'l1', title: 'فيزياء' };
  const teacher = JITSI.describeRoom(lesson, { role: 'TEACHER', displayName: 'أ. أحمد', config: jwtConfig });
  const student = JITSI.describeRoom(lesson, { role: 'STUDENT', displayName: 'طالب', config: jwtConfig });

  assert.equal(teacher.enforced, true);
  assert.equal(decode(teacher.token).context.user.moderator, true);
  assert.equal(decode(student.token).context.user.moderator, false);
  assert.equal(decode(student.token).room, teacher.roomName);
  assert.equal(decode(teacher.token).sub, 'vpaas-magic-cookie-abc');
});

test('the token is signed by the platform key, so the browser cannot promote itself', () => {
  const room = JITSI.describeRoom({ id: 'l1', title: 'حصة' }, { role: 'STUDENT', displayName: 'طالب', config: jwtConfig });
  const [h, p, sig] = room.token.split('.');
  const ok = crypto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), publicKey, Buffer.from(sig, 'base64url'));
  assert.equal(ok, true);
  const tampered = Buffer.from(JSON.stringify({ ...decode(room.token), context: { user: { moderator: true } } })).toString('base64url');
  assert.equal(crypto.verify('RSA-SHA256', Buffer.from(`${h}.${tampered}`), publicKey, Buffer.from(sig, 'base64url')), false);
});

test('with nothing configured there is no token: the plain meet.jit.si room', () => {
  const config = JITSI.configFromEnv({});
  assert.equal(config.domain, 'meet.jit.si');
  assert.equal(config.jwt, false);
  const room = JITSI.describeRoom({ id: 'l1', title: 'حصة' }, { role: 'TEACHER', displayName: 'أ. أحمد', config });
  assert.equal(room.token, null);
  assert.equal(room.enforced, false);
  assert.equal(room.moderator, true);
});

test('a self-hosted domain without JWT keeps its own address', () => {
  const config = JITSI.configFromEnv({ JITSI_DOMAIN: 'Meet.NexoraEdu.app' });
  assert.equal(config.domain, 'meet.nexoraedu.app');
  assert.equal(config.custom, true);
  assert.equal(config.jwt, false);
});

test('the toolbar keeps what a lesson needs and the teacher gets the room controls', () => {
  const teacher = JITSI.interfaceConfig('TEACHER');
  const student = JITSI.interfaceConfig('STUDENT');
  assert.ok(teacher.TOOLBAR_BUTTONS.includes('mute-everyone'));
  assert.ok(!student.TOOLBAR_BUTTONS.includes('mute-everyone'));
  assert.ok(student.TOOLBAR_BUTTONS.includes('raisehand'));
  assert.equal(teacher.SHOW_JITSI_WATERMARK, false);
});

test('only the teacher and a permitted assistant of that teacher may run the room', () => {
  const lesson = { teacherId: 'teacher1' };
  const assistant = (patch = {}) => ({ active: true, teacherId: 'teacher1', canManageLessons: true, ...patch });

  assert.equal(JITSI.resolveRoomRole({ uid: 'teacher1', lesson }), 'TEACHER');
  assert.equal(JITSI.resolveRoomRole({ uid: 'assist1', lesson, staff: assistant() }), 'ASSISTANT');
  assert.equal(JITSI.canModerateRoom('ASSISTANT'), true);
  // an assistant whose permission does not cover the online classes
  assert.equal(JITSI.resolveRoomRole({ uid: 'assist2', lesson, staff: assistant({ canManageLessons: false }) }), 'NONE');
  // a stopped assistant
  assert.equal(JITSI.resolveRoomRole({ uid: 'assist3', lesson, staff: assistant({ active: false }) }), 'NONE');
  // an assistant of another teacher
  assert.equal(JITSI.resolveRoomRole({ uid: 'assist4', lesson, staff: assistant({ teacherId: 'teacher2' }) }), 'NONE');
  // a student, a guardian, a signed-out visitor
  assert.equal(JITSI.resolveRoomRole({ uid: 'student1', lesson }), 'NONE');
  assert.equal(JITSI.resolveRoomRole({ uid: '', lesson }), 'NONE');
  assert.equal(JITSI.canModerateRoom('NONE'), false);
  // the platform owner keeps the override the rules already give them
  assert.equal(JITSI.resolveRoomRole({ uid: 'owner', lesson, isOwner: true }), 'OWNER');
});
