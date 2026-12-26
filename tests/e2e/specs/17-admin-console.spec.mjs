import { auth, createOwner, createStudent, createTeacher, db, poll } from '../support/backend.mjs';
import { expect, loginStaff, test } from '../support/ui.mjs';

test('17.1 the owner turns an automation on and the choice is stored', async ({ open }) => {
  const owner = await createOwner();
  const admin = await open('admin', '/');
  await loginStaff(admin, owner.email);
  await admin.getByRole('button', { name: 'الأوتوميشن' }).first().click();
  await admin.getByRole('button', { name: /^فحص الأمان/ }).first().click();
  const sw = admin.getByRole('switch', { name: 'تشغيل فحص الأمان' });
  const before = (await sw.getAttribute('aria-checked')) === 'true';
  await sw.click();
  await expect(sw).toHaveAttribute('aria-checked', String(!before));
  await poll(async () => (await db.doc('platform_automations/security').get()).data()?.enabled === !before, { what: 'the stored switch' });
});

test('17.2 the owner previews a teacher workspace without being able to change it', async ({ open }) => {
  const owner = await createOwner();
  const teacher = await createTeacher();
  const s = await createStudent(teacher);
  const admin = await open('admin', '/');
  await loginStaff(admin, owner.email);
  await admin.getByRole('button', { name: 'المدرسون والسناتر' }).first().click();
  const row = admin.locator('tr, li, article, div').filter({ hasText: teacher.name }).filter({ has: admin.getByRole('button', { name: 'معاينة' }) }).last();
  await row.getByRole('button', { name: 'معاينة' }).click({ timeout: 30_000 });
  await expect(admin.getByText('وضع المعاينة (للقراءة فقط')).toBeVisible({ timeout: 30_000 });
  await admin.getByRole('button', { name: 'كشف الحضور السريع' }).first().click();
  await expect(admin.getByText(s.fullName).first()).toBeVisible({ timeout: 30_000 });
  const present = admin.getByRole('button', { name: 'حاضر', exact: true });
  if (await present.count()) await present.first().click({ force: true }); // refused, or not offered at all
  await admin.waitForTimeout(2000);
  expect((await db.collection('attendance').where('teacherId', '==', teacher.uid).get()).size).toBe(0);
});

test('17.3 a new account needs a strong password, and old accounts keep working', async ({ open }) => {
  const HINT = '8 أحرف على الأقل، فيها حرف كبير وحرف صغير ورقم';
  await test.step('student', async () => {
    const page = await open('student', '/account');
    const email = `weak-${Date.now()}@example.com`;
    await page.getByRole('button', { name: /حساب جديد/ }).or(page.getByRole('tab', { name: /حساب جديد/ })).first().click();
    await page.getByLabel('الاسم', { exact: true }).fill('طالب تجربة');
    await page.locator('input[type=email]').fill(email);
    for (const weak of ['abc123', 'abcdefgh1', 'ABCDEFGH1', 'Abcdefghi']) {
      await page.locator('#account-password').fill(weak);
      await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
      await expect(page.getByRole('alert')).toContainText(HINT);
    }
    expect(await auth.getUserByEmail(email).catch(() => null)).toBeNull();
    await page.locator('#account-password').fill('Abcdefgh1');
    await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
    await poll(async () => Boolean(await auth.getUserByEmail(email).catch(() => null)), { timeout: 30_000, what: 'the new account' });
  });
  await test.step('an old account with a short password still signs in', async () => {
    const email = `old-${Date.now()}@example.com`;
    await auth.createUser({ email, password: 'abc123', emailVerified: true });
    const page = await open('student', '/account');
    await page.getByRole('button', { name: /عندي حساب/ }).or(page.getByRole('tab', { name: /عندي حساب/ })).first().click();
    await page.locator('input[type=email]').fill(email);
    await page.locator('#account-password').fill('abc123');
    await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).last().click();
    await expect(page.locator('#account-password')).toHaveCount(0, { timeout: 30_000 });
  });
});
