// Shared by the direct payment and online class specs (19, 20).
import { call, createStudent, createTeacher, createUser, db, FieldValue, idToken, poll, setSubscription, Timestamp, uniq } from './backend.mjs';
import { good } from './enrollment.mjs';
import { PREFIX } from './env.mjs';

export const GROUP = `${PREFIX}أ`;
const METHODS = { instapay: 'teacher.e2e@instapay', wallets: [{ provider: 'VODAFONE_CASH', number: '01012345678', holder: 'أحمد سامي' }], monthlyPrice: 300, reviewWindowHours: 48 };

export async function setup({ methods = true } = {}) {
  const teacher = await createTeacher();
  const account = await createUser('student');
  const s = await createStudent(teacher, { group: GROUP, studentUid: account.uid });
  await setSubscription(s, 0);
  if (methods) good(await call('savePaymentSettings', METHODS, await idToken(teacher.email)));
  await poll(async () => Object.keys((await db.doc(`student_dashboards/${s.id}`).get()).data()?.charges ?? {}).length, { timeout: 60_000, what: 'the student page' });
  return { teacher, account, s };
}
export async function paidLesson(teacher, extra = {}) {
  const ref = db.collection('online_lessons').doc();
  await ref.set({
    teacherId: teacher.uid, title: `${PREFIX}حصة ${uniq()}`, groupId: GROUP, type: 'LIVE', provider: 'ZOOM', url: `https://zoom.us/j/${uniq()}`, startsAt: Timestamp.fromMillis(Date.now() - 20 * 60_000),
    durationMinutes: 60, notes: '', requiresActiveSubscription: true, isPublished: true, attendanceCount: 0, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...extra,
  });
  return { id: ref.id, ref };
}
