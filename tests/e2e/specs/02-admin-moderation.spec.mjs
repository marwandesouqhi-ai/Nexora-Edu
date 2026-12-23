import { auth, createOffering, createOwner, createTeacher, db, idToken, poll, rules } from '../support/backend.mjs';
import { PASSWORD } from '../support/env.mjs';
import { expect, loginStaff, test } from '../support/ui.mjs';

test('2.1 admin returns a profile with a reason, the teacher resubmits, admin approves, and it becomes public', async ({ open }) => {
  const owner = await createOwner();
  const teacher = await createTeacher({ published: true });
  const ref = db.doc(`public_teachers/${teacher.uid}`);
  await ref.update({ approvalStatus: 'pending', isPubliclyVisible: false, listingStatus: 'PENDING_REVIEW', verified: false });
  await createOffering(teacher, { teacherPublished: false });

  const admin = await open('admin', '/');
  await loginStaff(admin, owner.email);
  await admin.getByRole('button', { name: 'المدرسون والسناتر' }).first().click();
  await admin.getByRole('button', { name: 'الدليل والعمولات' }).or(admin.getByRole('tab', { name: 'الدليل والعمولات' })).first().click();
  const card = admin.locator('div').filter({ hasText: teacher.name }).filter({ has: admin.getByRole('button', { name: 'تمييز' }) }).last();
  await expect(card).toBeVisible({ timeout: 30_000 });

  const reason = 'الرجاء إضافة صورة وسعر واضح';
  await test.step('reject with a written reason', async () => {
    await card.getByRole('button', { name: 'رفض / طلب تعديل' }).click();
    await admin.locator('textarea').last().fill(reason);
    await admin.getByRole('button', { name: 'تأكيد الرفض' }).click();
    await poll(async () => (await ref.get()).data().approvalStatus === 'rejected', { what: 'rejected status' });
    expect((await ref.get()).data()).toMatchObject({ rejectionReason: reason, isPubliclyVisible: false });
  });
  await test.step('the teacher reads the reason and sends it again', async () => {
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await page.goto(new URL('/marketplace', page.url()).href);
    await expect(page.getByText(`سبب الرفض: ${reason}`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'طلب مراجعة ونشر الحساب للطلاب' }).click();
    await poll(async () => (await ref.get()).data().approvalStatus === 'pending', { what: 'resubmitted' });
  });
  await test.step('approve', async () => {
    await admin.reload();
    await card.getByRole('button', { name: 'موافقة ونشر' }).click({ timeout: 30_000 });
    await poll(async () => (await ref.get()).data().listingStatus === 'PUBLISHED', { what: 'published status' });
    expect((await ref.get()).data()).toMatchObject({ approvalStatus: 'approved', isPubliclyVisible: true, verified: true });
    await poll(async () => (await db.collection('public_offerings').where('teacherId', '==', teacher.uid).get()).docs[0].data().teacherPublished === true, { timeout: 30_000, what: 'offerings published by the trigger' });
  });
  await test.step('visible to anyone in the directory', async () => {
    const visitor = await open('student', '/explore');
    await expect(visitor.getByText(teacher.name).first()).toBeVisible({ timeout: 30_000 });
  });
});

test('2.2 a teacher account cannot use the admin app or its data', async ({ open }) => {
  const teacher = await createTeacher();
  const page = await open('admin', '/');
  await page.locator('#auth-email').fill(teacher.email);
  await page.locator('#auth-password').fill(PASSWORD);
  await page.locator('button[type=submit]').click();
  await expect(page.getByText('الدخول محظور على لوحة الإدارة')).toBeVisible({ timeout: 30_000 });
  const token = await idToken(teacher.email);
  expect((await rules.patch('platform_settings/marketplace', { platformFeePerStudent: 0 }, token)).status).toBe(403);
  expect((await rules.patch(`platform_owners/${teacher.uid}`, { uid: teacher.uid }, token)).status).toBe(403);
  expect((await auth.getUser(teacher.uid)).customClaims ?? {}).toEqual({});
});
