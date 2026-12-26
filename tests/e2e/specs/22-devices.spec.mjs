import { createOwner, createStudent, createTeacher, createUser, db, poll } from '../support/backend.mjs';
import { signedIn } from '../support/enrollment.mjs';
import { APPS } from '../support/env.mjs';
import { expect, loginStaff, portalLogin, test } from '../support/ui.mjs';

const sessions = async (uid) => (await db.collection('device_sessions').where('uid', '==', uid).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const types = async (uid) => (await db.collection('login_events').where('uid', '==', uid).get()).docs.map((d) => d.data().type).sort();
const reported = (uid) => poll(async () => (await sessions(uid))[0], { timeout: 60_000, what: 'the signed-in device' });

test('22. devices and the sign-in log: listed for every site, stopped from the admin site', async ({ open }) => {
  test.setTimeout(300_000);
  const teacher = await createTeacher();
  const account = await createUser('student');
  const s = await createStudent(teacher, { studentUid: account.uid });
  const owner = await createOwner();

  const student = await signedIn(open, account);
  await reported(account.uid);
  const desk = await open('teacher', '/?login=1');
  await loginStaff(desk, teacher.email);
  expect(await reported(teacher.uid)).toMatchObject({ portal: 'teacher', role: 'TEACHER', name: teacher.name, device: 'Desktop', timezone: 'Africa/Cairo', active: true });
  await test.step('opening the page again is the same device, and not a new sign-in', async () => {
    await desk.reload();
    await expect(desk.locator('aside').first()).toBeVisible({ timeout: 60_000 });
    await desk.waitForTimeout(2000);
    expect(await sessions(teacher.uid)).toHaveLength(1);
    expect(await types(teacher.uid)).toEqual(['LOGIN']);
  });
  const visitor = await open('student', '/portal');
  await portalLogin(visitor, s.joinCode, s.phone);
  await poll(async () => !(await db.collection('login_events').where('type', '==', 'CODE_LOGIN').get()).empty, { timeout: 60_000, what: 'the entry with a code' });
  await visitor.context().close();

  const admin = await open('admin', '/');
  await loginStaff(admin, owner.email);
  await reported(owner.uid);
  await admin.getByRole('button', { name: 'الأجهزة وسجل الدخول' }).first().click();
  const row = (text) => admin.getByRole('row').filter({ hasText: text });
  await expect(row(owner.email).getByText('الجهاز ده')).toBeVisible({ timeout: 60_000 });
  await expect(row(teacher.name)).toContainText('موقع المدرسين');
  await expect(row(account.email)).toContainText('موقع الطلاب');

  await test.step('stopping one device signs it out at once', async () => {
    await row(teacher.name).getByRole('button', { name: 'تسجيل خروج' }).click();
    await admin.getByRole('dialog', { name: 'تسجيل خروج الجهاز' }).getByRole('button', { name: 'تسجيل خروج', exact: true }).click();
    await expect(row(teacher.name)).toHaveCount(0, { timeout: 60_000 });
    await expect(desk.locator('aside')).toHaveCount(0, { timeout: 30_000 });
  });
  await test.step('the same person can sign in again', async () => {
    await desk.goto(`${APPS.teacher}/?login=1`);
    await loginStaff(desk, teacher.email);
    await poll(async () => (await sessions(teacher.uid))[0].active === true, { timeout: 60_000, what: 'the new sign-in' });
    await desk.waitForTimeout(2000);
    await expect(desk.locator('aside').first()).toBeVisible();
    await desk.context().close();
  });
  await test.step('stopping every device of an account', async () => {
    await row(account.email).getByRole('button', { name: 'كل أجهزته' }).click();
    await admin.getByRole('dialog', { name: 'تسجيل خروج من كل الأجهزة' }).getByRole('button', { name: 'تسجيل خروج', exact: true }).click();
    await expect(student.getByRole('tab', { name: 'عندي حساب' })).toBeVisible({ timeout: 60_000 });
  });
  await admin.getByRole('tab', { name: /سجل الدخول/ }).click();
  await expect(row('أوقفته الإدارة').filter({ hasText: teacher.name })).toHaveCount(1, { timeout: 60_000 });
  await expect(row('أوقفت الإدارة كل الأجهزة').filter({ hasText: account.email })).toHaveCount(1);
  await expect(row('دخول بالكود').filter({ hasText: s.fullName })).toHaveCount(1);
  await admin.getByLabel('بحث بالـ IP أو البريد').fill(teacher.email);
  await admin.getByRole('button', { name: 'بحث', exact: true }).click();
  await expect(row('تسجيل دخول').filter({ hasText: teacher.name })).toHaveCount(2, { timeout: 30_000 });
  await expect(row(account.email)).toHaveCount(0);
  await admin.screenshot({ path: 'reports/devices-log.png' });
  await admin.getByRole('tab', { name: /الأجهزة المسجلة/ }).click();
  await admin.getByLabel('بحث بالـ IP أو البريد').fill('');
  await expect(row(owner.email)).toHaveCount(1, { timeout: 30_000 });
  await admin.screenshot({ path: 'reports/devices.png' });

  await test.step('signing out by hand is written too', async () => {
    await admin.getByRole('button', { name: 'تسجيل الخروج' }).first().click();
    await poll(async () => (await types(owner.uid)).includes('LOGOUT'), { timeout: 30_000, what: 'the sign-out line' });
  });
});
