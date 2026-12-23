import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOwner, createStudent, createTeacher, createUser, db, poll, uniq } from '../support/backend.mjs';
import { link, signedIn, teacherPage } from '../support/enrollment.mjs';
import { APPS, PASSWORD } from '../support/env.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

const shots = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../reports/support');
mkdirSync(shots, { recursive: true });
const NEXT = `${PASSWORD}-new`;

async function changePassword(page, prefix) {
  const save = page.getByRole('button', { name: 'تحديث كلمة المرور' });
  await page.locator(`#${prefix}-cur-pw`).fill('wrong-password');
  await page.locator(`#${prefix}-new-pw`).fill(NEXT);
  await page.locator(`#${prefix}-confirm-pw`).fill(NEXT);
  await save.click();
  await expect(page.getByText('كلمة المرور الحالية غير صحيحة.').first()).toBeVisible();
  await page.locator(`#${prefix}-cur-pw`).fill(PASSWORD);
  await save.click();
  await expect(page.getByText('تم تحديث كلمة المرور بنجاح.').first()).toBeVisible();
}
const signsIn = async (email, password) =>
  (await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  })).ok;

test.describe('14. Support tickets and passwords', () => {
  test.describe.configure({ timeout: 180_000 });

  test('a student with no teacher sends a ticket with a picture, the owner answers, and the student reads the answer', async ({ open }) => {
    const account = await createUser('student');
    const page = await signedIn(open, account);
    const subject = `مشكلة ${uniq()}`;
    await page.getByLabel('عنوان المشكلة').fill(subject);
    await page.getByLabel('تفاصيل المشكلة أو الشكوى').fill('الصفحة لا تفتح عندي');
    await page.locator('input[type=file]').setInputFiles(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/images/student-card-front.png'));
    await expect(page.getByText('تم تجهيز الصورة للإرسال')).toBeVisible();
    await page.getByRole('button', { name: 'إرسال طلب الدعم' }).click();
    await expect(page.getByText(/تم إرسال طلبك بنجاح/)).toBeVisible();
    await page.screenshot({ path: path.join(shots, 'student.png'), fullPage: true });
    const saved = await poll(async () => (await db.collection('support_tickets').where('reporterUid', '==', account.uid).get()).docs[0]?.data(), { what: 'the ticket' });
    expect(saved.attachmentDataUrl.length).toBeLessThanOrEqual(200_000);

    const owner = await createOwner();
    const admin = await open('admin');
    await loginStaff(admin, owner.email);
    await nav(admin, 'الدعم والبريد');
    const row = admin.getByRole('article').filter({ hasText: subject });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row.getByRole('button', { name: 'مراسلة عبر واتساب' })).toBeDisabled();
    await admin.screenshot({ path: path.join(shots, 'admin.png'), fullPage: true });
    await row.getByRole('button', { name: 'رد وتحديث الحالة' }).click();
    await admin.getByRole('dialog').locator('textarea').fill('تم الحل، جرّب تاني');
    await admin.getByRole('dialog').locator('button').filter({ hasText: /حفظ|إرسال/ }).last().click();
    await poll(async () => (await db.collection('support_tickets').where('reporterUid', '==', account.uid).get()).docs[0]?.data().ownerReply, { what: 'the reply' });
    await nav(admin, 'الدعم عبر واتساب');
    await expect(admin.getByRole('heading', { name: 'الدعم عبر واتساب' })).toBeVisible();

    await page.reload();
    await expect(page.getByText('تم الحل، جرّب تاني')).toBeVisible({ timeout: 30_000 });
  });

  test('the student, the teacher and the owner each change their password from inside the app', async ({ open }) => {
    const account = await createUser('student');
    const page = await signedIn(open, account);
    const teacher = await createTeacher();
    await link(teacher, await createStudent(teacher), account);
    await page.reload();
    await page.getByRole('tab', { name: 'الأمان' }).click({ timeout: 60_000 });
    await changePassword(page, 'stu');

    const tp = await teacherPage(open, teacher);
    await tp.goto(`${APPS.teacher}/settings`);
    await changePassword(tp, 'tch');
    await tp.screenshot({ path: path.join(shots, 'teacher-password.png'), fullPage: true });

    const owner = await createOwner();
    const admin = await open('admin');
    await loginStaff(admin, owner.email);
    await nav(admin, 'الأمان وتغيير كلمة المرور');
    await changePassword(admin, 'adm');
    for (const u of [account, teacher, owner]) {
      expect(await signsIn(u.email, NEXT), 'the new password works').toBe(true);
      expect(await signsIn(u.email, PASSWORD), 'the old one does not').toBe(false);
    }
    expect((await db.collection('mail').where('to', 'in', [account.email, teacher.email, owner.email]).get()).size, 'no email was sent').toBe(0);
  });

  test('the reset page opens from its three addresses and says the same for a known and an unknown email', async ({ open }) => {
    const account = await createUser('student');
    for (const app of ['student', 'teacher']) {
      const page = await open(app, '/reset');
      for (const p of ['/reset', '/reset-password', '/reset/confirm', '/reset-password?oobCode=bad']) {
        await page.goto(`${APPS[app]}${p}`);
        await expect(page.getByText('الصفحة غير موجودة')).toHaveCount(0);
        await expect(page.getByText(/كلمة المرور|الرابط/).first()).toBeVisible();
      }
    }
    const said = [];
    for (const email of [account.email, `nobody-${uniq()}@example.com`]) {
      const page = await open('student', '/reset-password');
      await page.locator('input[type=email]').fill(email);
      await page.locator('button[type=submit]').click();
      const line = page.getByText(/إذا كان هذا البريد مسجّل/).first();
      await expect(line).toBeVisible({ timeout: 30_000 });
      said.push(await line.innerText());
    }
    expect(said[0]).toBe(said[1]);
  });
});
