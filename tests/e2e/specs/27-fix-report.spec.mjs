// The fix report of 2026-12-26, seen from the screens.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { call, cardsReady, createOffering, createStudent, createTeacher, createUser, db, idToken, poll, uniq } from '../support/backend.mjs';
import { chargeRef, good, signedIn } from '../support/enrollment.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, portalLogin, test, writeQuestions } from '../support/ui.mjs';

const JPG = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'support', 'files', 'receipt.jpg');
const METHODS = { instapay: 'teacher.e2e@instapay', wallets: [{ provider: 'VODAFONE_CASH', number: '01012345678', holder: 'أحمد سامي' }], monthlyPrice: 300, reviewWindowHours: 48 };

test('27.1 by code: the student sends a receipt, the teacher accepts it, and the month is in the payment history', async ({ open }) => {
  const teacher = await createTeacher();
  const token = await idToken(teacher.email);
  good(await call('savePaymentSettings', METHODS, token));
  const s = await createStudent(teacher, { paid: 0 });
  const page = await open('student', '/portal');
  await portalLogin(page, s.joinCode, s.phone);
  await page.getByRole('button', { name: /^ادفع وارفع إيصال/ }).first().click({ timeout: 30_000 });
  const d = page.getByRole('dialog', { name: /دفع اشتراك/ });
  await d.getByRole('radio', { name: /فودافون كاش/ }).check();
  await d.getByLabel('رقم العملية').fill(`REF ${uniq()}`);
  await d.getByLabel('صورة الإيصال').first().setInputFiles(JPG);
  await expect(d.getByAltText('معاينة الإيصال')).toBeVisible({ timeout: 60_000 });
  await d.getByRole('button', { name: 'إرسال الإيصال للمراجعة' }).click();
  await expect(d.getByText('إيصالك وصل للمدرس')).toBeVisible({ timeout: 60_000 });
  await d.getByRole('button', { name: 'تمام' }).click();
  await expect(page.getByText('مش محتاج تدفع تاني')).toBeVisible({ timeout: 60_000 });
  const [sent] = (await db.collection('manual_payments').where('studentId', '==', s.id).get()).docs;
  expect(sent.data()).toMatchObject({ status: 'pending_review', amount: 300, studentUid: null, teacherId: teacher.uid });
  good(await call('reviewManualPayment', { paymentId: sent.id, action: 'CONFIRM' }, token));
  const paid = await poll(async () => { const c = (await chargeRef(s).get()).data(); return c?.status === 'PAID' && c; }, { what: 'the month is paid' });
  await cardsReady(s.id, (c) => Object.values(c.subs ?? {}).some((x) => x.status === 'PAID'), 'the paid month on the card');
  await page.reload();
  const history = page.getByRole('region', { name: 'سجل المدفوعات' });
  await expect(history).toContainText('300', { timeout: 30_000 });
  if (paid.receiptNumber) await expect(history).toContainText(paid.receiptNumber);
  await expect(page.getByRole('button', { name: /^ادفع وارفع إيصال/ })).toHaveCount(0);
});

test('27.2 a parent by code sees the record without the student code, the card or a pay button', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher, { paid: 0 });
  const page = await open('student', '/portal');
  await portalLogin(page, s.guardianCode, s.guardianPhone);
  await expect(page.getByRole('heading', { name: s.fullName })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/ولي الأمر/).first()).toBeVisible();
  await expect(page.getByText(s.joinCode)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^ادفع وارفع إيصال/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /عرض الامتحانات المتاحة|بدء الامتحان/ })).toHaveCount(0);
});

test('27.3 a lost connection during the login is called a connection problem, and one lost try is repeated by itself', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher);
  const page = await open('student', '/portal');
  let calls = 0;
  await page.route(/lookupStudentPortal/, (r) => (r.request().method() === 'POST' && ++calls === 1 ? r.abort() : r.continue()));
  await portalLogin(page, s.joinCode, s.phone);
  await expect(page.getByRole('heading', { name: s.fullName })).toBeVisible({ timeout: 30_000 });
  expect(calls).toBe(2);
  await page.unroute(/lookupStudentPortal/);
  await page.getByRole('button', { name: 'خروج' }).first().click();
  await page.route(/lookupStudentPortal|favicon\.ico/, (r) => r.abort());
  await portalLogin(page, s.joinCode, s.phone);
  await expect(page.getByRole('alert')).toContainText('الإنترنت', { timeout: 30_000 });
  await expect(page.getByRole('alert')).not.toContainText('الكود أو');
});

test('27.4 the paper grade and the exam generator say what is missing', async ({ open }) => {
  const teacher = await createTeacher();
  const s = await createStudent(teacher);
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'الامتحانات والجدول');
  const form = page.locator('form').filter({ has: page.getByLabel('اسم الامتحان') });
  await form.locator('select').first().selectOption({ label: s.fullName });
  await form.getByPlaceholder('الدرجة', { exact: true }).fill('5');
  await form.getByRole('button', { name: 'رصد الدرجة' }).click();
  await expect(form.getByRole('alert')).toHaveText('اكتب اسم الامتحان.');
  await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();
  await writeQuestions(page, uniq(), { essay: 'مقالي', explain: 'شرح' });
  await page.getByRole('button', { name: 'توليد الامتحانات' }).click();
  const make = page.getByRole('button', { name: 'توليد امتحان', exact: true });
  await make.click();
  await expect(page.getByRole('alert')).toHaveText('اكتب عنوان الامتحان.');
  const title = `${PREFIX}امتحان ${uniq()}`;
  await page.getByLabel('عنوان الامتحان').fill(title);
  await make.click(); // 3 + 4 + 3 are asked for by default
  await expect(page.getByRole('alert')).toContainText('والمتاح 2');
  await page.getByRole('button', { name: 'ولّد بـ 2 سؤال' }).click();
  const exam = await poll(async () => (await db.collection('generated_exams').where('teacherId', '==', teacher.uid).get()).docs[0]?.data(), { what: 'the generated exam' });
  expect(exam.questionIds).toHaveLength(2);
});

test('27.5 a teacher who is not published is told that the offer waits for approval', async ({ open }) => {
  const teacher = await createTeacher();
  await createOffering(teacher, { teacherPublished: false });
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'صفحتي العامة والطلبات');
  await page.getByText(/المجموعات المعروضة للطلاب/).first().click({ timeout: 30_000 });
  await expect(page.getByRole('status').filter({ hasText: 'مش ظاهرة للطلاب' })).toBeVisible({ timeout: 30_000 });
});

test('27.6 the attendance sheet of thirty students is ready within three seconds of opening it', async ({ open }) => {
  const teacher = await createTeacher();
  const first = await createStudent(teacher);
  const batch = db.batch();
  for (let i = 0; i < 29; i++) {
    const { id: _id, ...base } = first;
    batch.set(db.collection('students').doc(), { ...base, fullName: `${PREFIX}طالب ${i} ${uniq()}`, joinCode: `STU-${uniq().toUpperCase()}`, guardianCode: `PAR-${uniq().toUpperCase()}`, createdAt: new Date(), updatedAt: new Date() });
  }
  await batch.commit();
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  const started = Date.now();
  await nav(page, 'كشف الحضور السريع');
  await expect(page.getByText(/إجمالي الطلاب: 30/)).toBeVisible({ timeout: 30_000 });
  const took = Date.now() - started;
  test.info().annotations.push({ type: 'ms', description: String(took) });
  console.log(`attendance sheet: ${took} ms`);
  expect(took).toBeLessThan(3000);
});

test('27.7 a signed-in student sees the month the teacher recorded, with the total, in the payment history', async ({ open }) => {
  const teacher = await createTeacher();
  const account = await createUser('student');
  const s = await createStudent(teacher, { studentUid: account.uid, paid: 300 });
  await chargeRef(s).update({ receiptNumber: 'R-E2E-2026-00001' });
  await poll(async () => Object.values((await db.doc(`student_dashboards/${s.id}`).get()).data()?.charges ?? {}).some((c) => c.status === 'PAID' && c.receiptNumber), { timeout: 60_000, what: 'the paid month on the student page' });
  const page = await signedIn(open, account);
  await page.goto(`${APPS.student}/payments-history`);
  await expect(page.getByText('R-E2E-2026-00001')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('المدفوع 300 من 300 ج.م')).toContainText('(100%)');
  await expect(page.getByRole('button', { name: 'طباعة الإيصال' })).toBeVisible();
});
