import { createRequire } from 'node:module';
import { call, createStudent, createTeacher, createUser, db, FieldValue, idToken, poll, uniq } from '../support/backend.mjs';
import { teacherPage } from '../support/enrollment.mjs';
import { PREFIX } from '../support/env.mjs';
import { accountSignIn, expect, nav, portalLogin, test } from '../support/ui.mjs';

const { notifyGroupMessage } = createRequire(import.meta.url)('../../../functions/groupMessages.js');

test('25. a message to a group reaches the student and the parent, and only them', async ({ open }) => {
  test.setTimeout(300_000);
  const teacher = await createTeacher();
  const [stu, par, other] = [await createUser('student'), await createUser('parent'), await createUser('student')];
  const s = await createStudent(teacher, { group: 'السبت', studentUid: stu.uid });
  const o = await createStudent(teacher, { group: 'الأحد', studentUid: other.uid });
  await db.doc(`students/${s.id}`).update({ guardianUid: par.uid, guardianUids: [par.uid], updatedAt: FieldValue.serverTimestamp() });
  await db.collection('guardian_students').add({ guardianUid: par.uid, studentId: s.id, childId: s.id, studentName: s.fullName, teacherId: teacher.uid, status: 'ACTIVE' });
  await poll(async () => (await db.doc(`student_dashboards/${s.id}`).get()).data()?.guardianUids?.includes(par.uid), { timeout: 90_000, what: 'dashboard' });

  // devices: the student's, the parent's and one of another group
  const device = async (u) => call('registerAccountPush', { deviceId: `device-${uniq()}`, token: `token-${u.uid}-0123456789` }, await idToken(u.email));
  for (const u of [stu, par, other]) expect((await device(u)).data).toMatchObject({ ok: true, records: 1 });
  expect((await call('registerAccountPush', { deviceId: 'device-x', token: 'x'.repeat(30) })).ok).toBe(false);

  const title = `ميعاد جديد ${uniq()}`;
  const page = await teacherPage(open, teacher);
  await nav(page, 'رسائل المجموعات');
  await page.getByLabel('المجموعة المستهدفة').selectOption('السبت');
  await page.getByLabel('عنوان الرسالة').fill(title);
  await page.getByLabel('نص الرسالة').fill('الحصة الساعة ستة');
  await page.getByRole('button', { name: 'إرسال فوري' }).click();
  const sent = await poll(async () => (await db.collection('group_announcements').where('teacherId', '==', teacher.uid).get()).docs[0], { timeout: 60_000, what: 'message' });

  // who gets the alert, with the real records and a stand-in for Google's sender
  const got = [];
  const messaging = { sendEachForMulticast: async (m) => { got.push(m); return { successCount: m.tokens.length, responses: m.tokens.map(() => ({ success: true })) }; } };
  expect(await notifyGroupMessage(db, { messaging }, sent.id, sent.data())).toEqual({ targeted: 2, sent: 2 });
  expect(got[0].tokens.sort()).toEqual([stu, par].map((u) => `token-${u.uid}-0123456789`).sort());
  expect(got[0].data.title).toContain(title);

  for (const [u, sees] of [[stu, true], [par, true], [other, false]]) {
    const account = await open('student', '/account');
    await accountSignIn(account, u.email);
    const box = account.getByRole('region', { name: 'رسايل المدرسين' });
    await expect(box).toBeVisible({ timeout: 90_000 });
    if (sees) await expect(box).toContainText(title, { timeout: 60_000 });
    else await expect(box).toContainText('مفيش رسايل', { timeout: 60_000 });
  }
  const byCode = await open('student', '/portal');
  await portalLogin(byCode, s.joinCode, s.phone);
  await expect(byCode.getByRole('region', { name: 'رسايل المدرس' })).toContainText(title, { timeout: 60_000 });
});
