// Student support tickets: what the form sends is accepted, nobody writes as somebody else, and each student reads only their own.
const { test, before, after } = require('node:test');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { initializeTestEnvironment, assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const { serverTimestamp } = require('firebase/firestore');

const DB = 'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';
let env;
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ticket-rules', firestore: { rules: readFileSync(path.join(__dirname, '../../firestore.rules'), 'utf8') } });
});
after(() => env.cleanup());
const as = (uid) => env.authenticatedContext(uid, { email: `${uid}@example.com`, email_verified: true }).firestore(DB);
const IMG = 'data:image/webp;base64,';

// the same fields as web-student/src/portal/StudentSupportSection.tsx
const ticket = (uid, extra = {}) => ({
  reporterUid: uid, reporterName: 'طالب', reporterEmail: `${uid}@example.com`, reporterRole: 'STUDENT',
  affiliatedTeacherId: null, affiliatedTeacherName: null, affiliatedStudentName: 'طالب', affiliatedGroupName: null,
  senderRole: 'student', senderId: uid, studentUid: uid, senderName: 'طالب', whatsappPhone: null, phone: null, parentPhone: null,
  teacherId: null, teacherName: null, studentCode: null, attachmentDataUrl: null, attachmentName: null,
  category: 'TECHNICAL', subject: 'مشكلة', description: 'تفاصيل المشكلة', status: 'OPEN',
  createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...extra,
});

test('a student sends the form, linked or not, with or without a picture', async () => {
  await assertSucceeds(as('S1').doc('support_tickets/t1').set(ticket('S1')));
  await assertSucceeds(as('S1').doc('support_tickets/t2').set(ticket('S1', { teacherId: 'T1', affiliatedTeacherId: 'T1', attachmentName: 'a.png', attachmentDataUrl: IMG + 'A'.repeat(199_000) })));
});

test('the teacher form still works', async () => {
  const { studentUid, parentPhone, studentCode, attachmentDataUrl, attachmentName, affiliatedStudentName, affiliatedGroupName, ...t } = ticket('T1', { reporterRole: 'TEACHER', senderRole: 'teacher' });
  await assertSucceeds(as('T1').doc('support_tickets/t3').set(t));
});

test('no writing as somebody else, no unknown fields, no bad pictures, no ready-made reply', async () => {
  const bad = [
    ticket('S2'),
    ticket('S1', { studentUid: 'S2' }),
    ticket('S1', { senderId: 'S2' }),
    ticket('S1', { senderRole: 'admin' }),
    ticket('S1', { isAdmin: true }),
    ticket('S1', { ownerReply: 'x' }),
    ticket('S1', { status: 'RESOLVED' }),
    ticket('S1', { attachmentDataUrl: 'https://example.com/a.png' }),
    ticket('S1', { attachmentDataUrl: 'data:image/svg+xml;base64,AAAA' }),
    ticket('S1', { attachmentDataUrl: IMG + 'AA"onerror=x' }),
    ticket('S1', { attachmentDataUrl: IMG + 'A'.repeat(250_001) }),
  ];
  for (const [i, b] of bad.entries()) await assertFails(as('S1').doc(`support_tickets/bad${i}`).set(b));
  await assertFails(env.unauthenticatedContext().firestore(DB).doc('support_tickets/anon').set(ticket('S1')));
});

test('a student reads only their own tickets and cannot change them', async () => {
  await assertSucceeds(as('S1').doc('support_tickets/t1').get());
  await assertSucceeds(as('S1').collection('support_tickets').where('reporterUid', '==', 'S1').limit(30).get());
  await assertFails(as('S2').doc('support_tickets/t1').get());
  await assertFails(as('S2').collection('support_tickets').where('reporterUid', '==', 'S1').get());
  await assertFails(as('S2').collection('support_tickets').limit(5).get());
  await assertFails(as('T1').doc('support_tickets/t2').get());
  await assertFails(as('S1').doc('support_tickets/t1').update({ status: 'RESOLVED', updatedAt: serverTimestamp() }));
  await assertFails(as('S1').doc('support_tickets/t1').delete());
});
