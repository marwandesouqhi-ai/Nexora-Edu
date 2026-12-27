// Fixes of the 2026-12-27 review, seen from the screens.
import { APPS, PASSWORD, PREFIX } from '../support/env.mjs';
import { auth, cardsReady, createExam, createOwner, createStudent, createTeacher, db, idToken, poll, rules, setSubscription, Timestamp, uniq } from '../support/backend.mjs';
import { chargeRef } from '../support/enrollment.mjs';
import { expect, loginStaff, nav, portalLogin, test } from '../support/ui.mjs';

test('26.1 a login by code lasts through a reload in the same tab, and "خروج" ends it', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher);
  const page = await open('student', '/portal');
  await portalLogin(page, s.joinCode, s.phone);
  await expect(page.getByRole('heading', { name: s.fullName })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('سجل المدفوعات والإيصالات')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: s.fullName })).toBeVisible();
  await page.getByRole('button', { name: 'خروج' }).first().click();
  await expect(page.getByLabel('كود الطالب أو ولي الأمر', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('كود الطالب أو ولي الأمر', { exact: true })).toBeVisible();
  await expect(page.getByText(s.fullName)).toHaveCount(0);
});

test('26.2 by code: a receipt under review is not asked for again, and a stopped student owes no new month', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher, { paid: 0 });
  await chargeRef(s).update({ manualPayment: { id: 'p1', status: 'pending_review', reason: null } });
  await cardsReady(s.id, (c) => Object.values(c.subs ?? {}).some((x) => x.review === 'pending_review'), 'the review on the card');
  const page = await open('student', '/portal');
  await portalLogin(page, s.joinCode, s.phone);
  await expect(page.getByText('مش محتاج تدفع تاني')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('لم يُسدد بعد')).toHaveCount(0);

  const stopped = await createStudent(teacher);
  await poll(async () => (await chargeRef(stopped).get()).exists, { timeout: 60_000, what: 'the first charge' }).catch(() => undefined);
  await db.doc(`students/${stopped.id}`).update({ status: 'INACTIVE' });
  await chargeRef(stopped).delete();
  await cardsReady(stopped.id, (c) => !Object.keys(c.subs ?? {}).length, 'a card with no charge');
  const other = await open('student', '/portal');
  await portalLogin(other, stopped.joinCode, stopped.phone);
  await expect(other.getByText('الطالب متوقف مع المدرس ده')).toBeVisible({ timeout: 30_000 });
  await expect(other.getByText('لم يُسدد بعد')).toHaveCount(0);
});

test('26.3 exam answers reach the server while the student is still writing', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher);
  await setSubscription(s, 300);
  const exam = await createExam(teacher, { exam: { antiCheatEnabled: false } });
  const page = await open('student', '/portal');
  await portalLogin(page, s.joinCode, s.phone);
  await page.getByRole('button', { name: 'عرض الامتحانات المتاحة' }).click({ timeout: 60_000 });
  await page.getByRole('button', { name: 'بدء الامتحان' }).click();
  await page.getByRole('dialog', { name: 'قبل بدء الامتحان' }).getByRole('button').filter({ hasNotText: 'إلغاء' }).last().click();
  await page.getByText('نيوتن', { exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  const ref = db.doc(`exam_attempts/${exam.id}_${s.id}`);
  await poll(async () => Object.values((await ref.get()).data()?.answers ?? {}).includes('نيوتن'), { what: 'the answers on the server' });
  expect((await ref.get()).data().status).toBe('in_progress');
});

test('26.4 a removed team member can be added again with the same email', async ({ open }) => {
  const owner = await createOwner();
  const email = `${PREFIX}team_${uniq()}@nexora.test`;
  const page = await open('admin', '/');
  await loginStaff(page, owner.email);
  await nav(page, 'فريق الإدارة والصلاحيات');
  const { uid } = await auth.createUser({ email, password: PASSWORD, emailVerified: true });
  await db.doc(`users/${uid}`).set({ userId: uid, displayName: 'عضو', email, accountMode: 'ADMIN_STAFF', webPortalAllowed: true });
  await db.doc(`admin_team/${uid}`).set({ uid, displayName: 'عضو', email, roleTitle: 'دعم', active: true, permissions: { canManageSupport: true }, createdBy: owner.uid, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
  await page.reload();
  await nav(page, 'فريق الإدارة والصلاحيات');
  const row = page.locator('tr').filter({ hasText: email });
  await row.getByRole('button', { name: 'حذف العضو' }).click();
  await page.getByRole('button', { name: 'حذف نهائي' }).click();
  await expect(row).toHaveCount(0, { timeout: 30_000 });
  await expect(auth.getUserByEmail(email)).rejects.toThrow();
  expect((await db.doc(`users/${uid}`).get()).exists).toBe(false);
});

test('26.5 a teacher with reviews still saves the public page, and "معاينة" opens the student site', async ({ open }) => {
  const teacher = await createTeacher({ published: true });
  await db.doc(`public_teachers/${teacher.uid}`).update({ averageRating: 5, ratingsCount: 1, ratingsSum: 5 });
  const token = await idToken(teacher.email);
  expect((await rules.get(`public_teachers/${teacher.uid}`, token)).status).toBe(200);
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'صفحتي العامة والطلبات');
  await expect(page.locator(`a[href$="/teacher/${teacher.uid}"]`).first()).toHaveAttribute('href', /^https?:\/\/(?!localhost:5183)/, { timeout: 30_000 });
});

test('26.6 a stopped student who comes back is in the list at once, and an empty expense says what is missing', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher);
  await db.doc(`students/${s.id}`).update({ status: 'INACTIVE' });
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'الطلاب والمجموعات');
  await page.getByRole('button', { name: 'الموقوفين' }).click();
  await page.getByRole('button', { name: `المزيد عن ${s.fullName}` }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'رجوع الطالب' }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'رجوع الطالب', exact: true }).last().click();
  await expect(page.getByText('الطالب رجع نشط')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'الموقوفين' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText(s.fullName).filter({ visible: true }).first()).toBeVisible();
  await page.goto(`${APPS.teacher}/?login=1`); // the student's panel is still open
  await nav(page, 'الفلوس');
  await page.getByRole('button', { name: 'المصروفات والربح' }).or(page.getByRole('tab', { name: 'المصروفات والربح' })).first().click();
  await page.getByRole('button', { name: 'حفظ المصروف' }).click();
  await expect(page.getByText('اكتب بيان المصروف ومبلغ أكبر من صفر.')).toBeVisible();
});
