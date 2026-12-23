import ExcelJS from 'exceljs';
import { auth, createTeacher, db, phone, poll, rules, idToken, uniq, verificationCode } from '../support/backend.mjs';
import { APPS, PASSWORD, PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

const HEADERS = ['اسم الطالب', 'الصف', 'المجموعة', 'هاتف الطالب', 'هاتف ولي الأمر', 'المصروفات الشهرية', 'ملاحظات'];
async function xlsx(rows, { headers = HEADERS, sheet = 'الطلاب' } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(headers);
  rows.forEach((r) => ws.addRow(r));
  return { name: 'students.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) };
}
const row = (over = {}) => Object.values({ name: `${PREFIX}مستورد ${uniq()}`, grade: 'تالتة ثانوي', group: `${PREFIX}استيراد`, phone: phone(), guardian: '', fee: 250, notes: '', ...over });

test.describe('1. Teacher onboarding', () => {
  test('1.1 sign-up is blocked until the email is confirmed, then opens the workspace', async ({ open }) => {
    const email = `${PREFIX}signup_${uniq()}@nexora.test`;
    const page = await open('teacher', '/signup');
    await page.locator('#signup-fullname').fill(`${PREFIX}مدرس جديد`);
    await page.locator('#signup-subject').fill('فيزياء');
    await page.locator('#signup-stage').fill('الثانوية');
    await page.locator('#signup-phone').fill(phone());
    await page.locator('#auth-email').fill(email);
    await page.locator('#auth-password').fill(PASSWORD);
    await page.locator('button[type=submit]').click();
    await expect(page.getByRole('heading', { name: 'فعّل بريدك الإلكتروني' })).toBeVisible({ timeout: 30_000 });

    const { uid } = await auth.getUserByEmail(email);
    await test.step('no workspace exists and the rules refuse to create one', async () => {
      expect((await db.doc(`users/${uid}`).get()).exists).toBe(false);
      const r = await rules.patch(`users/${uid}`, { userId: uid, displayName: 'x', email, accountMode: 'TEACHER', webPortalAllowed: true }, await idToken(email));
      expect(r.status).toBe(403);
    });
    await test.step('pressing continue early, or reloading, keeps the gate closed', async () => {
      await page.getByRole('button', { name: 'تم التفعيل — متابعة' }).click();
      await expect(page.getByText('لم يصلنا التفعيل بعد')).toBeVisible();
      await page.goto(`${APPS.teacher}/dashboard`);
      await expect(page.getByRole('heading', { name: 'فعّل بريدك الإلكتروني' })).toBeVisible({ timeout: 30_000 });
    });
    await test.step('the emailed link confirms the address and the workspace opens', async () => {
      const link = await page.context().newPage();
      await link.goto(`${APPS.teacher}/verify-email?oobCode=${encodeURIComponent(await verificationCode(email))}&aud=teacher`);
      await expect(link.getByText('تم تفعيل بريدك الإلكتروني')).toBeVisible();
      await link.close();
      const go = page.getByRole('button', { name: 'تم التفعيل — متابعة' });
      if (await go.isVisible().catch(() => false)) await go.click().catch(() => undefined);
      await expect(page.getByRole('button', { name: 'الطلاب والمجموعات' }).first()).toBeVisible({ timeout: 30_000 });
      const user = (await db.doc(`users/${uid}`).get()).data();
      expect(user.accountMode).toBe('TEACHER');
      expect((await db.doc(`teacher_workspaces/${user.workspaceCode}`).get()).data()).toMatchObject({ ownerUid: uid, status: 'ACTIVE', studentsCount: 0 });
    });
  });

  test('1.2 a new group and its first student get unique codes, a QR card and encrypted phones', async ({ open }) => {
    const teacher = await createTeacher();
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الطلاب والمجموعات');
    await page.getByRole('button', { name: '+ مجموعة جديدة' }).first().click();
    const name = `${PREFIX}طالب ${uniq()}`;
    const ph = phone();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#stu-field-fullName').fill(name);
    await dialog.locator('#stu-field-phone').fill(ph);
    await dialog.locator('#stu-field-guardianPhone').fill(phone());
    await dialog.locator('#stu-field-gradeLevel').fill('تالتة ثانوي');
    await dialog.locator('#stu-field-groupName').fill(`${PREFIX}السبت`);
    await dialog.locator('#stu-field-monthlyFee').fill('350');
    await dialog.getByRole('button', { name: 'حفظ وإضافة الطالب' }).click();
    const ready = page.getByRole('dialog', { name: 'تم إنشاء حساب الطالب' });
    await expect(ready).toBeVisible({ timeout: 30_000 });
    await expect(ready.getByText(/^STU-[A-Z0-9]+$/)).toBeVisible();
    await expect(ready.getByText(/^PAR-[A-Z0-9]+$/)).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), (async () => { await ready.getByRole('button', { name: 'بطاقة الحضور' }).click(); await page.getByRole('button', { name: 'تنزيل الوجه' }).click(); })()]);
    expect(download.suggestedFilename()).toMatch(/\.png$/);

    const doc = (await db.collection('students').where('teacherId', '==', teacher.uid).get()).docs[0];
    const s = doc.data();
    expect(s).toMatchObject({ fullName: name, groupName: `${PREFIX}السبت`, monthlyFee: 350, status: 'ACTIVE' });
    expect(JSON.stringify(s), 'phones must not be stored in clear text').not.toContain(ph);
    expect((await db.doc(`student_codes/${s.joinCode}`).get()).data()?.studentId).toBe(doc.id);
    expect((await db.doc(`guardian_codes/${s.guardianCode}`).get()).data()?.studentId).toBe(doc.id);
    await poll(async () => (await db.doc(`teacher_workspaces/${teacher.workspaceCode}`).get()).data().studentsCount === 1, { what: 'studentsCount = 1' });
  });

  test('1.3 Excel import: bad files are refused, a good file is saved', async ({ open }) => {
    const teacher = await createTeacher();
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الطلاب والمجموعات');
    await page.getByRole('button', { name: 'استيراد من Excel' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'استيراد الطلاب من Excel' });
    const upload = async (file) => dialog.locator('input[type=file]').setInputFiles(file);

    await test.step('the template downloads', async () => {
      const [d] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: /حمّل القالب/ }).click()]);
      expect(d.suggestedFilename()).toBe('NexoraEDU_students_template.xlsx');
    });
    await test.step('missing required fields are listed row by row', async () => {
      await upload(await xlsx([row(), row({ name: '' }), row({ grade: '' }), row({ group: '' }), row({ phone: '' })]));
      for (const m of ['صف 3: اسم الطالب مطلوب', 'صف 4: الصف مطلوب', 'صف 5: المجموعة مطلوب', 'صف 6: اكتب هاتف الطالب أو ولي الأمر']) await expect(dialog.getByText(m)).toBeVisible();
      await expect(dialog.getByRole('button', { name: 'صحّح الأخطاء وارفع الملف من جديد' })).toBeDisabled();
    });
    await test.step('formulas are refused', async () => {
      await upload(await xlsx([row({ name: { formula: '1+1', result: 2 } })]));
      await expect(dialog.getByText(/صف 2: .*معادلة/)).toBeVisible();
      await upload(await xlsx([row({ name: '=HYPERLINK("http://x")' })]));
      await expect(dialog.getByText(/صف 2: .*رموز غير مسموحة/)).toBeVisible();
    });
    await test.step('more than 300 students, over 1 MB, wrong type and wrong headers are refused', async () => {
      await upload(await xlsx(Array.from({ length: 301 }, () => row())));
      await expect(dialog.getByRole('status')).toContainText('الحد الأقصى 300 طالب');
      await upload({ name: 'big.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.alloc(1024 * 1024 + 1) });
      await expect(dialog.getByRole('status')).toContainText('أكبر من 1 ميجابايت');
      await upload({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a') });
      await expect(dialog.getByRole('status')).toContainText('.xlsx فقط');
      await upload(await xlsx([row()], { headers: ['name', ...HEADERS.slice(1)] }));
      await expect(dialog.getByRole('status')).toContainText('لا يطابق القالب');
    });
    expect((await db.collection('students').where('teacherId', '==', teacher.uid).get()).size, 'refused files must not save anyone').toBe(0);
    await test.step('a valid file saves every row with its own codes', async () => {
      await upload(await xlsx([row(), row(), row()]));
      await dialog.getByRole('button', { name: 'إضافة 3 طالب' }).click();
      const docs = await poll(async () => {
        const s = await db.collection('students').where('teacherId', '==', teacher.uid).get();
        return s.size === 3 ? s.docs.map((d) => d.data()) : null;
      }, { timeout: 40_000, what: '3 imported students' });
      expect(new Set(docs.map((d) => d.joinCode)).size).toBe(3);
      expect(docs.every((d) => d.monthlyFee === 250 && /^PAR-/.test(d.guardianCode))).toBe(true);
    });
  });

  test('1.4 a profile sent for review stays out of the public directory', async ({ open }) => {
    const teacher = await createTeacher();
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'صفحتي العامة والطلبات');
    await test.step('offer a group with a schedule, a monthly price and seats', async () => {
      await page.getByRole('button', { name: /المجموعات المعروضة للطلاب/ }).click();
      await page.getByRole('button', { name: 'إضافة مجموعة للعرض' }).click();
      const f = page.locator('form').filter({ has: page.getByPlaceholder(/عنوان العرض/) });
      await f.getByPlaceholder(/عنوان العرض/).fill(`${PREFIX}عرض السبت`);
      await f.getByPlaceholder('المادة', { exact: true }).fill('فيزياء');
      await f.getByLabel('سعر اشتراك الحضور في السنتر').fill('300');
      await f.getByPlaceholder(/عدد المقاعد/).fill('25');
      await f.getByPlaceholder(/المواعيد/).fill('السبت والثلاثاء 4 عصراً');
      const group = f.getByPlaceholder('اسم المجموعة الجديدة عند قبول الطالب');
      if (await group.count()) await group.fill(`${PREFIX}السبت`);
      await f.getByRole('button', { name: 'حفظ العرض' }).click();
      const off = await poll(async () => (await db.collection('public_offerings').where('teacherId', '==', teacher.uid).get()).docs[0]?.data(), { what: 'saved offering' });
      expect(off).toMatchObject({ price: 300, seatsTotal: 25, billingCycle: 'MONTHLY', scheduleSummary: 'السبت والثلاثاء 4 عصراً', teacherPublished: false });
    });
    await test.step('send for review', async () => {
      await page.getByRole('button', { name: 'إعدادات الظهور في الدليل' }).click();
      await page.getByPlaceholder('01012345678').fill(phone());
      await page.getByPlaceholder('مثال: فيزياء، رياضيات').fill('فيزياء');
      await page.getByRole('button', { name: /إرسال لموافقة الإدارة/ }).click();
      await poll(async () => (await db.doc(`public_teachers/${teacher.uid}`).get()).data()?.approvalStatus === 'pending', { what: 'pending profile' });
    });
    await test.step('invisible to visitors, and the teacher cannot approve themself', async () => {
      const visitor = await open('student', '/explore');
      await expect(visitor.getByRole('heading').first()).toBeVisible();
      await visitor.waitForTimeout(1500);
      await expect(visitor.getByText(teacher.name)).toHaveCount(0);
      expect((await rules.get(`public_teachers/${teacher.uid}`, null)).status).toBe(403);
      const token = await idToken(teacher.email);
      expect((await rules.patch(`public_teachers/${teacher.uid}`, { listingStatus: 'PUBLISHED', approvalStatus: 'approved', isPubliclyVisible: true }, token)).status).toBe(403);
      expect((await rules.patch(`public_teachers/${teacher.uid}`, { verified: true }, token)).status).toBe(403);
    });
  });
});
