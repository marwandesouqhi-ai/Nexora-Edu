import ExcelJS from 'exceljs';
import { attendancePath, auth, call, createStudent, createTeacher, createUser, dayKey, db, FieldValue, groupId, idToken, monthKey, phone, poll, rules, uniq } from '../support/backend.mjs';
import { ref, recordsOf, good, waitCharge, teacherPage, openStudent, sentInvite, link, card, tab } from '../support/enrollment.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { accountSignIn, accountSignUp, expect, test } from '../support/ui.mjs';

test.describe('9. Students, invitations and several teachers', () => {
  test.describe.configure({ timeout: 240_000 });

  test('A. a student added by hand works without a platform account', async ({ open }) => {
    const teacher = await createTeacher();
    const page = await teacherPage(open, teacher);
    const name = `${PREFIX}يدوي ${uniq()}`;
    await page.getByRole('button', { name: 'إضافة طالب جديد' }).first().click();
    const kind = page.getByRole('dialog', { name: 'إضافة طالب', exact: true }).getByRole('button', { name: /^طالب جديد/ });
    await kind.or(page.locator('#stu-field-fullName')).first().waitFor();
    if (await kind.isVisible()) await kind.click();
    await page.locator('#stu-field-fullName').fill(name);
    await page.locator('#stu-field-phone').fill(phone());
    await page.locator('#stu-field-guardianPhone').fill(phone());
    await page.locator('#stu-field-gradeLevel').fill('تالتة ثانوي');
    await page.locator('#stu-field-groupName').fill(`${PREFIX}السبت`);
    await page.locator('#stu-field-monthlyFee').fill('500');
    await page.getByRole('button', { name: 'حفظ وإضافة الطالب' }).click();
    const s = await poll(async () => (await recordsOf(teacher)).find((x) => x.groupIds?.length), { timeout: 90_000, what: 'the new record with its group' });
    expect(s).toMatchObject({ fullName: name, monthlyFee: 500, groupNames: [`${PREFIX}السبت`], groupIds: [groupId(teacher.uid, `${PREFIX}السبت`)] });
    expect(s.studentUid ?? null).toBeNull();
    expect((await db.doc(`group_memberships/${s.id}_${s.groupIds[0]}`).get()).data()).toMatchObject({ status: 'ACTIVE', studentId: s.id });
    expect(await waitCharge(s)).toMatchObject({ status: 'UNPAID', amount: 500 });
    // attendance by QR, a full payment and a grade, all before any account exists
    await page.goto(`${APPS.teacher}/attendance`);
    await page.getByRole('button', { name: 'قراءة QR بالكاميرا' }).click();
    await page.getByPlaceholder('أو الصق كود البطاقة هنا').fill(`FASLY_QR|v1|sid=${s.id}|tid=${teacher.uid}`);
    await page.getByRole('button', { name: 'تحقق' }).click();
    await expect(page.getByText(`تم تسجيل حضور ${name} بنجاح`)).toBeVisible();
    good(await call('payCharge', { studentId: s.id, monthKey: monthKey(), amount: 500, method: 'CASH' }, await idToken(teacher.email)));
    expect((await db.doc(attendancePath({ ...s, groupName: s.groupNames[0] })).get()).data().status).toBe('PRESENT');
  });

  test('B. students imported from an Excel sheet get their groups and charges', async ({ open }) => {
    const teacher = await createTeacher();
    const page = await teacherPage(open, teacher);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('الطلاب');
    ws.addRow(['اسم الطالب', 'الصف', 'المجموعة', 'هاتف الطالب', 'هاتف ولي الأمر', 'المصروفات الشهرية', 'ملاحظات']);
    const names = [1, 2, 3].map((i) => `${PREFIX}اكسل ${i} ${uniq()}`);
    names.forEach((n, i) => ws.addRow([n, 'تالتة ثانوي', i < 2 ? 'السبت' : 'الأحد', phone(), phone(), 300, '']));
    await page.getByRole('button', { name: 'استيراد من Excel' }).click();
    const dialog = page.getByRole('dialog', { name: 'استيراد الطلاب من Excel' });
    await dialog.locator('input[type=file]').setInputFiles({ name: 's.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    await dialog.getByRole('button', { name: 'إضافة 3 طالب' }).click();
    const list = await poll(async () => { const r = (await recordsOf(teacher)).filter((x) => x.groupIds?.length); return r.length === 3 && r; }, { timeout: 90_000, what: 'three imported records' });
    expect(list.map((s) => s.fullName).sort()).toEqual([...names].sort());
    expect((await db.collection('groups').where('teacherId', '==', teacher.uid).get()).docs.map((d) => d.data().name).sort()).toEqual(['الأحد', 'السبت']);
    for (const s of list) expect(await waitCharge(s)).toMatchObject({ status: 'UNPAID', amount: 300 });
  });

  test('C. the student opens the invitation, creates an account and is linked to the same record', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher);
    const page = await teacherPage(open, teacher);
    await openStudent(page, s);
    const path = await sentInvite(page, 'إرسال دعوة للطالب');
    const student = await open('student', path);
    for (const text of [s.fullName, teacher.name, 'فيزياء', s.groupName]) await expect(student.getByText(text).first()).toBeVisible({ timeout: 90_000 });
    await expect(student.getByRole('button', { name: 'المتابعة بحساب Google' })).toBeVisible();
    await expect(student.getByRole('tab', { name: 'عندي حساب' })).toBeVisible();
    const acc = await accountSignUp(student);
    expect((await ref(s).get()).data().studentUid, 'nothing is linked before the confirmation').toBeNull();
    await student.getByRole('button', { name: 'تأكيد وربط الحساب' }).click();
    await expect(student.getByText('تم ربط حسابك بنجاح')).toBeVisible({ timeout: 90_000 });
    expect((await ref(s).get()).data().studentUid).toBe(acc.uid);
    expect(await recordsOf(teacher), 'no second record').toHaveLength(1);
    await poll(async () => (await db.doc(`student_dashboards/${s.id}`).get()).exists, { timeout: 90_000, what: 'dashboard' });
    await student.getByRole('link', { name: 'افتح حسابي' }).click();
    await expect(card(student, teacher)).toContainText(s.groupName, { timeout: 90_000 });
  });

  test('C2. the student continues with Google from the invitation', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher);
    const { token } = good(await call('createStudentInviteLink', { studentId: s.id }, await idToken(teacher.email)));
    const page = await open('student', `/invite?token=${token}`);
    // Firebase loads Google's public script before it opens the window; the window itself is the local emulator's.
    await page.context().route('https://apis.google.com/**', (r) => r.continue());
    await page.reload();
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'المتابعة بحساب Google' }).click()]);
    await popup.getByText('Add new account').click();
    const email = `${PREFIX}google_${uniq()}@nexora.test`;
    await popup.locator('#email-input').fill(email);
    await popup.locator('#display-name-input').fill('e2e google');
    await popup.locator('#sign-in').click();
    await page.getByRole('button', { name: 'تأكيد وربط الحساب' }).click({ timeout: 90_000 });
    await expect(page.getByText('تم ربط حسابك بنجاح')).toBeVisible({ timeout: 90_000 });
    expect((await ref(s).get()).data().studentUid).toBe((await auth.getUserByEmail(email)).uid);
  });

  test('C3. inside the Facebook app the student is told to open a real browser, and the owner can see it', async ({ open }) => {
    const page = await open('student', '/portal');
    await page.addInitScript(() => Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14; wv) Chrome/140.0 Mobile [FB_IAB/FB4A;FBAV/480.0;]' }));
    await page.reload();
    await page.getByRole('button', { name: 'دخول بحسابي' }).or(page.getByRole('tab', { name: 'دخول بحسابي' })).first().click();
    await page.getByRole('button', { name: 'المتابعة بحساب Google' }).click();
    await expect(page.getByRole('alert')).toContainText('افتح القايمة واختار «فتح في المتصفح»');
    await poll(async () => !(await db.collection('security_logs').where('errorCode', '==', 'app/in-app-browser').get()).empty, { timeout: 30_000, what: 'the logged reason' });
  });

  test('D + I. the same account joins a second teacher, and the student sees both, each on its own', async ({ open }) => {
    const [math, physics] = [await createTeacher(), await createTeacher()];
    const account = await createUser('student');
    // the same name and phone at both teachers must not join the files by itself
    const a = await createStudent(math, { name: `${PREFIX}أحمد`, group: 'رياضة السبت', fee: 500 });
    const b = await createStudent(physics, { name: `${PREFIX}أحمد`, group: 'فيزياء الأحد', fee: 300 });
    await ref(b).update({ phone: a.phone });
    await link(math, a, account);
    expect((await ref(b).get()).data().studentUid, 'never linked by name or phone').toBeNull();

    const { token } = good(await call('createStudentInviteLink', { studentId: b.id }, await idToken(physics.email)));
    const page = await open('student', `/invite?token=${token}`);
    await accountSignIn(page, account.email);
    await page.getByRole('button', { name: 'تأكيد وربط الحساب' }).click();
    await expect(page.getByText('تم ربط حسابك بنجاح')).toBeVisible({ timeout: 90_000 });
    expect((await ref(b).get()).data().studentUid).toBe(account.uid);
    await waitCharge(b);
    await db.collection('class_schedules').add({ teacherId: math.uid, groupName: 'رياضة السبت', dayOfWeek: 'SAT', startTime: '4:00 م', endTime: '6:00 م', createdAt: FieldValue.serverTimestamp() });
    await db.collection('study_materials').add({ teacherId: physics.uid, groupName: 'فيزياء الأحد', materialType: 'HOMEWORK', title: 'واجب الفصل الأول', description: 'صفحة 12', createdAt: FieldValue.serverTimestamp() });
    await db.collection('exam_results').add({ teacherId: math.uid, studentId: a.id, studentName: a.fullName, groupName: 'رياضة السبت', studentUid: account.uid, guardianUid: null, examTitle: 'امتحان الجبر', score: 18, maxScore: 20, examDateLabel: dayKey(), createdAt: FieldValue.serverTimestamp() });
    await poll(async () => {
      const [x, y] = await Promise.all([a, b].map(async (s) => (await db.doc(`student_dashboards/${s.id}`).get()).data()));
      return x && y && Object.keys(x.exams).length && Object.keys(x.charges).length && Object.keys(y.charges).length;
    }, { timeout: 90_000, what: 'both dashboards' });

    await page.goto(`${APPS.student}/account`);
    await expect(card(page, math)).toContainText('رياضة السبت', { timeout: 90_000 });
    await expect(card(page, physics)).toContainText('فيزياء الأحد');
    await expect(page.getByText('800 ج.م')).toBeVisible();
    await expect(page.getByRole('region', { name: 'الحصص الجاية' })).toContainText('4:00 م', { timeout: 90_000 });
    await tab(page, 'الدرجات');
    await expect(card(page, math)).toContainText('18 / 20');
    await expect(card(page, physics)).not.toContainText('امتحان الجبر');
    await tab(page, 'الواجبات');
    await expect(card(page, physics)).toContainText('واجب الفصل الأول');
    await expect(card(page, math)).not.toContainText('واجب الفصل الأول');
    await tab(page, 'الاشتراكات');
    await expect(card(page, math)).toContainText('500');
    await expect(card(page, physics)).toContainText('300');
    const t = await idToken(physics.email);
    expect((await rules.get(`students/${a.id}`, t)).status, 'one teacher cannot open the other file').toBe(403);
    expect((await rules.get(`student_dashboards/${a.id}`, t)).status).toBe(403);
  });
});
