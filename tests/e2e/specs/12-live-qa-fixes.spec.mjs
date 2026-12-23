import { call, createOffering, createOwner, createStudent, createTeacher, createUser, db, FieldValue, groupId, poll, rules, idToken } from '../support/backend.mjs';
import { good, signedIn, teacherPage } from '../support/enrollment.mjs';
import { APPS, PASSWORD, PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

test.describe('12. Problems found on the live site', () => {
  test('schedule and homework: checks, instant list, edit, and delete only after a question', async ({ open }) => {
    const teacher = await createTeacher();
    const empty = `${PREFIX}فاضية`;
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    good(await call('createGroup', { teacherId: teacher.uid, name: empty }, await idToken(teacher.email)));
    await nav(page, 'الامتحانات والجدول');
    const rows = async (c) => (await db.collection(c).where('teacherId', '==', teacher.uid).get()).docs;

    await page.getByRole('button', { name: 'إضافة موعد' }).click();
    await page.getByLabel('اسم المجموعة', { exact: true }).fill(empty);
    await page.getByLabel('وقت البداية').fill('16:00');
    await page.getByLabel('وقت النهاية').fill('15:00');
    await page.getByRole('button', { name: 'حفظ الموعد' }).click();
    await expect(page.getByText('وقت النهاية لازم يكون بعد وقت البداية.')).toBeVisible();
    expect(await rows('class_schedules')).toHaveLength(0);
    await page.getByLabel('وقت النهاية').fill('17:30');
    await page.getByRole('button', { name: 'حفظ الموعد' }).click();
    await expect(page.getByText('04:00 م - 05:30 م').first()).toBeVisible();

    await page.getByRole('button', { name: `تعديل موعد ${empty}` }).click();
    await expect(page.getByLabel('وقت البداية')).toHaveValue('16:00');
    await expect(page.getByLabel('وقت النهاية')).toHaveValue('17:30');
    await page.getByLabel('وقت البداية').fill('10:15');
    await page.getByRole('button', { name: 'حفظ تعديل الموعد' }).click();
    await expect(page.getByText('10:15 ص - 05:30 م').first()).toBeVisible();
    expect(await rows('class_schedules')).toHaveLength(1);

    await page.getByRole('button', { name: 'حذف الموعد' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'إلغاء', exact: true }).click();
    expect(await rows('class_schedules')).toHaveLength(1);
    await page.getByRole('button', { name: 'حذف الموعد' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'حذف', exact: true }).click();
    await expect(page.getByText('10:15 ص - 05:30 م')).toHaveCount(0);
    await poll(async () => (await rows('class_schedules')).length === 0, { what: 'schedule deleted' });

    await page.getByRole('button', { name: 'إضافة', exact: true }).click();
    await page.getByLabel('عنوان المذكرة أو الواجب').fill('واجب الحركة');
    await page.getByLabel('النوع', { exact: true }).selectOption('HOMEWORK');
    await page.getByLabel('المجموعة', { exact: true }).fill(empty);
    await page.getByLabel('موعد التسليم').fill('2027-01-15');
    await page.getByRole('button', { name: 'حفظ المذكرة / الواجب' }).click();
    await expect(page.getByText('واجب الحركة')).toBeVisible();
    expect((await rows('study_materials'))[0].data().dueDateLabel).toBe('الجمعة 15/01/2027');
    await page.getByRole('button', { name: 'تعديل واجب الحركة' }).click();
    await expect(page.getByLabel('موعد التسليم')).toHaveValue('2027-01-15');
    await page.getByLabel('عنوان المذكرة أو الواجب').fill('واجب القوى');
    await page.getByRole('button', { name: 'حفظ التعديل' }).click();
    await expect(page.getByText('واجب القوى')).toBeVisible();
    await page.getByRole('button', { name: 'حذف المذكرة أو الواجب' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'حذف', exact: true }).click();
    await poll(async () => (await rows('study_materials')).length === 0, { what: 'homework deleted' });
  });

  test('a new empty group shows up although the dashboard was opened first', async ({ open }) => {
    const teacher = await createTeacher();
    await createStudent(teacher);
    const name = `${PREFIX}جديدة`;
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await expect(page.locator('aside, nav').first()).toBeVisible();
    await page.waitForTimeout(3000); // the dashboard loads the roster
    good(await call('createGroup', { teacherId: teacher.uid, name }, await idToken(teacher.email)));
    expect((await db.doc(`groups/${groupId(teacher.uid, name)}`).get()).exists).toBe(true);
    await nav(page, 'الطلاب والمجموعات');
    await expect(page.getByText(name).or(page.locator(`option[value="${name}"]`)).first()).toBeAttached({ timeout: 30_000 });
  });

  test('a hidden teacher disappears everywhere, is told so, and can ask to come back', async ({ open }) => {
    const owner = await createOwner();
    const teacher = await createTeacher({ published: true });
    const off = await createOffering(teacher);
    const ref = db.doc(`public_teachers/${teacher.uid}`);
    const direct = async () => (await rules.get(`public_teachers/${teacher.uid}`, null)).status;
    expect(await direct()).toBe(200);
    await ref.update({ listingStatus: 'HIDDEN' });
    expect(await direct(), 'not readable by the public').toBe(403);

    const visitor = await open('student', `/teacher/${teacher.uid}`);
    await expect(visitor.getByText(/غير متاح|غير موجود|لم يتم العثور|غير منشور/).first()).toBeVisible({ timeout: 30_000 });
    await expect(visitor.getByText(off.title)).toHaveCount(0);

    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await page.goto(`${APPS.teacher}/marketplace`);
    await expect(page.getByText(/صفحتك مخفية/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('حسابك معتمد ومتاح الآن للطلاب.')).toHaveCount(0);
    await page.getByRole('button', { name: 'طلب إعادة النشر في الدليل' }).click();
    await poll(async () => (await ref.get()).data().listingStatus === 'PENDING_REVIEW', { what: 'asked to return' });

    const admin = await open('admin', '/');
    await loginStaff(admin, owner.email);
    await admin.getByRole('button', { name: 'المدرسون والسناتر' }).first().click();
    await admin.getByRole('button', { name: 'الدليل والعمولات' }).or(admin.getByRole('tab', { name: 'الدليل والعمولات' })).first().click();
    const card = admin.locator('div').filter({ hasText: teacher.name }).filter({ has: admin.getByRole('button', { name: 'تمييز' }) }).last();
    await card.getByRole('button', { name: 'موافقة ونشر' }).click({ timeout: 30_000 });
    await poll(async () => (await ref.get()).data().listingStatus === 'PUBLISHED', { what: 'published again' });
    expect(await direct()).toBe(200);
  });

  test('"in person only" with a governorate does not show teachers of other governorates', async ({ open }) => {
    const [cairo, giza] = [await createTeacher({ published: true }), await createTeacher({ published: true })];
    await db.doc(`public_teachers/${giza.uid}`).update({ governorate: 'الجيزة', serviceModes: ['ONLINE', 'OFFLINE'] });
    const page = await open('student', '/explore');
    await page.getByLabel('المحافظة').selectOption('القاهرة');
    await expect(page.getByText(cairo.name).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(giza.name).first(), 'online teachers stay when any mode is accepted').toBeVisible();
    await page.getByLabel('نظام الدراسة').selectOption('OFFLINE');
    await expect(page.getByText(giza.name)).toHaveCount(0);
    await expect(page.getByText(cairo.name).first()).toBeVisible();
  });

  test('a signed-in student without a phone is asked for the phone, not to log in again', async ({ open }) => {
    const teacher = await createTeacher({ published: true });
    await createOffering(teacher);
    const account = await createUser('student');
    const page = await signedIn(open, account);
    await expect(page.getByRole('tab', { name: 'عندي حساب' })).toHaveCount(0, { timeout: 30_000 });
    await page.goto(`${APPS.student}/teacher/${teacher.uid}`);
    await page.getByRole('button', { name: 'احجز مكانك الآن' }).click({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'حفظ البيانات والمتابعة' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('المتابعة بحساب Google')).toHaveCount(0);
  });

  test('the online lesson attendance list shows who entered', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher);
    const ref = db.collection('online_lessons').doc();
    await ref.set({ teacherId: teacher.uid, title: 'حصة الاختبار', groupId: s.groupName, provider: 'JITSI', isPublished: true, attendanceCount: 1, scheduledStart: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await db.doc(`lesson_attendance_logs/${ref.id}_${s.id}`).set({ teacherId: teacher.uid, lessonId: ref.id, lessonTitle: 'حصة الاختبار', studentId: s.id, studentName: s.fullName, joinedAt: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp() });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await page.goto(`${APPS.teacher}/lessons`);
    await page.getByRole('button', { name: /الحضور التلقائي/ }).click({ timeout: 30_000 });
    await expect(page.getByText(s.fullName).first()).toBeVisible();
  });

  test('every password box has a button that shows and hides it', async ({ open }) => {
    for (const [app, path, id] of [['teacher', '/?login=1', '#auth-password'], ['admin', '/', '#auth-password'], ['student', '/account', '#account-password']]) {
      const page = await open(app, path);
      const box = page.locator(id);
      await box.fill(PASSWORD);
      await expect(box).toHaveAttribute('type', 'password');
      await page.getByRole('button', { name: 'إظهار كلمة المرور' }).click();
      await expect(box).toHaveAttribute('type', 'text');
      await expect(box).toHaveValue(PASSWORD);
      await page.getByRole('button', { name: 'إخفاء كلمة المرور' }).click();
      await expect(box).toHaveAttribute('type', 'password');
    }
  });
});
