import { attendancePath, auth, call, createAssistant, createExam, createStudent, createTeacher, dayKey, db, idToken, monthKey, poll, portalCard, rules, Timestamp, uniq } from '../support/backend.mjs';
import { APPS, EMU, PASSWORD, PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, portalLogin, test, writeQuestions } from '../support/ui.mjs';

const GROUP = `${PREFIX}أ`;
const BUCKET = 'demo-nexora.appspot.com';

const at = () => new Date(Date.now() - 2000);
const question = (t) => ({ teacherId: t.uid, subject: 'فيزياء', topic: 'e2e', group: null, type: 'mcq', difficulty: 'easy', prompt: 'سؤال', options: ['أ', 'ب'], correctAnswer: 'أ', explanation: null, points: 1, createdAt: at(), updatedAt: at() });
const newExam = (t, q) => ({ teacherId: t.uid, title: `${PREFIX}امتحان`, subject: 'فيزياء', group: null, questionIds: [q], totalPoints: 1, durationMinutes: 30, createdAt: at() });

test.describe('7. Assistant and parent access', () => {
  test('7.1 the teacher creates a QR-only assistant, who scans but sees no money, exams or staff screens', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { group: GROUP });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'إدارة المساعدين');
    const email = `${PREFIX}assistant_${uniq()}@nexora.test`;
    await page.locator('#assistant-username').fill(`${PREFIX}مساعد`);
    await page.locator('#assistant-email').fill(email);
    await page.locator('#assistant-password').fill(PASSWORD);
    const form = page.locator('form').filter({ has: page.locator('#assistant-email') });
    for (const label of ['إدارة الطلاب', 'تحصيل الاشتراكات', 'إرسال رسائل للمجموعات', 'إدارة الامتحانات والجدول والدرجات', 'إدارة الحصص الأونلاين', 'متابعة طلبات الاشتراك']) await form.getByLabel(label).uncheck();
    await form.getByLabel('مسح QR وتسجيل الحضور').check();
    await form.getByRole('button', { name: 'إنشاء حساب المساعد' }).click();
    await expect(page.getByText('تم إنشاء حساب المساعد بنجاح')).toBeVisible({ timeout: 30_000 });
    const { uid } = await auth.getUserByEmail(email);
    expect((await db.doc(`staff_access/${uid}`).get()).data()).toMatchObject({ teacherId: teacher.uid, active: true, canScanQr: true, canManageStudents: false, canManageSubscriptions: false, canManageExams: false });

    const staff = await open('teacher', '/?login=1');
    await loginStaff(staff, email);
    await test.step('the temporary password must be replaced first', async () => {
      await expect(staff.getByText('تعيين كلمة مرور جديدة (إلزامي)')).toBeVisible({ timeout: 30_000 });
      await staff.locator('#force-current-pw').fill(PASSWORD);
      await staff.locator('#force-new-pw').fill(`${PASSWORD}9`);
      await staff.locator('#force-confirm-pw').fill(`${PASSWORD}9`);
      await staff.getByRole('button', { name: 'حفظ كلمة المرور والدخول' }).click();
    });
    await expect(staff.getByRole('button', { name: 'كشف الحضور السريع' }).first()).toBeVisible({ timeout: 30_000 });
    for (const label of ['الفلوس', 'الامتحانات والجدول', 'إدارة المساعدين', 'رسائل المجموعات', 'الحصص الأونلاين', 'صفحتي العامة والطلبات']) await expect(staff.getByRole('button', { name: label, exact: true })).toHaveCount(0);
    await nav(staff, 'كشف الحضور السريع');
    await staff.getByRole('button', { name: 'قراءة QR بالكاميرا' }).click();
    // no camera here: wait for its message first, or it replaces the scan result when the camera is slow to fail
    await expect(staff.getByText(/تعذر فتح الكاميرا/)).toBeVisible();
    await staff.getByPlaceholder('أو الصق كود البطاقة هنا').fill(`FASLY_QR|v1|sid=${student.id}|tid=${teacher.uid}`);
    await staff.getByRole('button', { name: 'تحقق' }).click();
    await expect(staff.getByText(`تم تسجيل حضور ${student.fullName} بنجاح`)).toBeVisible();
    expect((await db.doc(attendancePath(student)).get()).data()).toMatchObject({ status: 'PRESENT', recordedBy: 'ASSISTANT' });
  });

  test('7.2 the database refuses a QR-only assistant on money, settings, students and staff', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 0 });
    const token = await idToken((await createAssistant(teacher, { canScanQr: true })).email);
    const sub = `subscriptions/${s.id}_${monthKey()}`;
    expect((await rules.get(sub, token)).status, 'read payments').toBe(403);
    expect((await rules.patch(sub, { paidAmount: 300, status: 'PAID' }, token)).status, 'write payments').toBe(403);
    expect((await rules.patch(`students/${s.id}`, { monthlyFee: 1 }, token)).status, 'edit a student').toBe(403);
    expect((await rules.patch(`teacher_workspaces/${teacher.workspaceCode}`, { teacherName: 'x' }, token)).status, 'workspace settings').toBe(403);
    expect((await rules.patch(`public_teachers/${teacher.uid}`, { bio: 'x' }, token)).status, 'public page').toBe(403);
    const staff = await createAssistant(teacher, { canScanQr: true });
    expect((await rules.patch(`staff_access/${staff.uid}`, { canManageSubscriptions: true }, await idToken(staff.email))).status, 'raise own permissions').toBe(403);
    expect((await call('createParentMagicLink', { studentId: s.id }, token)).code).toBe('PERMISSION_DENIED');
  });

  test('7.3 a QR-only assistant cannot read exam answers', async () => {
    const teacher = await createTeacher();
    const exam = await createExam(teacher);
    const token = await idToken((await createAssistant(teacher, { canScanQr: true })).email);
    const opened = [];
    for (const p of [`question_bank/${exam.mcq}`, `question_bank/${exam.essay}`, `generated_exams/${exam.id}`]) if ((await rules.get(p, token)).status !== 403) opened.push(p.split('/')[0]);
    expect(opened, 'collections a QR-only assistant could read').toEqual([]);
  });

  test('7.4 a QR-only assistant cannot grade or publish exams', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const exam = await createExam(teacher);
    await call('startExamAttempt', { code: s.joinCode, phone: s.phone, examId: exam.id });
    await call('submitExamAttempt', { code: s.joinCode, phone: s.phone, examId: exam.id, answers: {} });
    const token = await idToken((await createAssistant(teacher, { canScanQr: true })).email);
    const allowed = [];
    if ((await call('approveExamAttempt', { attemptId: `${exam.id}_${s.id}`, essayScore: 3 }, token)).ok) allowed.push('approveExamAttempt');
    if ((await call('publishExamResults', { examId: exam.id }, token)).ok) allowed.push('publishExamResults');
    expect(allowed, 'exam actions a QR-only assistant could run').toEqual([]);
  });

  test('7.5 parent link: read-only, 180 days, and dead the moment it is revoked', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 0 });
    const tt = await idToken(teacher.email);
    const link = await call('createParentMagicLink', { studentId: s.id }, tt);
    const days = (Date.parse(link.data.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(179.9);
    expect(days).toBeLessThanOrEqual(180);
    const page = await open('student', `/portal?parent=${link.data.token}`);
    await expect(page.getByText('وضع متابعة ولي الأمر (للقراءة فقط)')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: s.fullName })).toBeVisible();
    await expect(page.getByText(/لم يُسدد بعد/)).toBeVisible();
    await expect(page.getByText('الامتحانات الأونلاين متاحة من حساب الطالب فقط')).toBeVisible();
    await expect(page.getByRole('button', { name: /عرض الامتحانات المتاحة|بدء الامتحان/ })).toHaveCount(0);
    const card = await call('resolveParentMagicLink', { token: link.data.token });
    expect(card.raw).not.toContain(s.phone);
    expect(card.raw).not.toContain(s.guardianPhone);

    await call('revokeParentMagicLink', { studentId: s.id }, tt);
    expect((await call('resolveParentMagicLink', { token: link.data.token })).ok).toBe(false);
    await page.goto(`${APPS.student}/portal?parent=${link.data.token}`);
    await expect(page.getByText('رابط المتابعة غير صالح أو تم إيقافه من المدرس.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: s.fullName })).toHaveCount(0);

    const next = await call('createParentMagicLink', { studentId: s.id }, tt);
    const doc = (await db.collection('portal_magic_links').where('studentId', '==', s.id).get()).docs.find((d) => !d.data().revokedAt);
    await doc.ref.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    expect((await call('resolveParentMagicLink', { token: next.data.token })).ok, 'expired link').toBe(false);
    expect((await call('resolveParentMagicLink', { token: `${next.data.token.slice(0, -2)}zz` })).ok, 'altered link').toBe(false);
  });

  test('7.6 the teacher has a button to stop a parent link', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const link = await call('createParentMagicLink', { studentId: s.id }, await idToken(teacher.email));
    expect((await call('resolveParentMagicLink', { token: link.data.token })).ok, 'the link opens first').toBe(true);
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الطلاب والمجموعات');
    await page.getByRole('button', { name: `المزيد عن ${s.fullName}` }).filter({ visible: true }).click();
    await expect(page.getByRole('button', { name: /رابط ولي الأمر/ }).first()).toBeVisible();
    const stop = page.getByRole('button', { name: /(إيقاف|إلغاء|تعطيل).*(رابط|ولي)/ });
    await expect(stop).toHaveCount(1);
    await stop.click();
    await page.getByRole('button', { name: 'إيقاف الرابط', exact: true }).click();
    await expect(page.getByText('تم إيقاف رابط ولي الأمر')).toBeVisible();
    expect((await call('resolveParentMagicLink', { token: link.data.token })).ok, 'the stopped link').toBe(false);
  });

  test('7.7 a parent signs in with the parent code and phone, and cannot start an exam, enter a lesson or write', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 300 });
    const exam = await createExam(teacher);
    const page = await open('student', '/portal');
    await portalLogin(page, s.guardianCode, s.guardianPhone);
    await expect(page.getByRole('heading', { name: s.fullName })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('مدفوع بالكامل')).toBeVisible();
    const id = { code: s.guardianCode, phone: s.guardianPhone };
    for (const [fn, extra] of [['listStudentExams', {}], ['startExamAttempt', { examId: exam.id }], ['submitExamAttempt', { examId: exam.id, answers: {} }], ['listStudentLessons', {}], ['getLessonAccess', { lessonId: 'x' }]]) {
      expect((await call(fn, { ...id, ...extra })).ok, fn).toBe(false);
    }
    expect((await rules.patch(`subscriptions/${s.id}_${monthKey()}`, { paidAmount: 1 }, null)).status).toBe(403);
    expect((await rules.patch(`students/${s.id}`, { fullName: 'x' }, null)).status).toBe(403);
    expect((await rules.query('portal_cards', [['teacherId', teacher.uid]], null)).status, 'listing cards').toBe(403);
  });

  test('7.8 typing the address of a closed screen does not open it for a QR-only assistant', async ({ open }) => {
    const teacher = await createTeacher();
    const assistant = await createAssistant(teacher, { canScanQr: true });
    const staff = await open('teacher', '/?login=1');
    await loginStaff(staff, assistant.email);
    await expect(staff.getByRole('button', { name: 'كشف الحضور السريع' }).first()).toBeVisible({ timeout: 30_000 });
    const opened = [];
    for (const [path, inside] of [['/subscriptions', /تسجيل الدفع|تعديل الدفع/], ['/exams', /بنك الأسئلة/], ['/assistants', /إضافة مساعد جديد/], ['/lessons', /إضافة حصة أونلاين/], ['/marketplace', /صفحتي العامة وطلبات الاشتراك/]]) {
      await staff.goto(`${APPS.teacher}${path}`);
      await expect(staff.getByRole('button', { name: 'كشف الحضور السريع' }).first()).toBeVisible({ timeout: 30_000 });
      await staff.waitForTimeout(2500);
      if (await staff.getByText(inside).count()) opened.push(path);
    }
    expect(opened, 'closed screens that opened').toEqual([]);
  });

  test('7.9 an assistant WITH the exams permission creates and publishes an exam and opens the submissions', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const old = await createExam(teacher);
    await call('startExamAttempt', { code: s.joinCode, phone: s.phone, examId: old.id });
    await call('submitExamAttempt', { code: s.joinCode, phone: s.phone, examId: old.id, answers: {} });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, (await createAssistant(teacher, { canManageExams: true })).email);
    await nav(page, 'الامتحانات والجدول');
    await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();
    await test.step('views the submissions', async () => {
      await page.getByRole('button', { name: 'توليد الامتحانات' }).click();
      await page.getByRole('button', { name: /منشور/ }).click();
      await expect(page.getByText('المحاولات (1)')).toBeVisible();
      await expect(page.getByText(s.fullName)).toBeVisible();
      await page.keyboard.press('Escape');
    });
    await page.goto(`${APPS.teacher}/exams`);
    await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /بنك الأسئلة \(/ })).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await page.getByRole('button', { name: /إضافة سؤال|سؤال جديد/ }).count(), 'the "add question" button must be there').toBeGreaterThan(0);
    const id = uniq();
    await writeQuestions(page, id, { essay: `E-${id}`, explain: `X-${id}` });
    await poll(async () => (await db.collection('question_bank').where('teacherId', '==', teacher.uid).get()).size === 4, { what: 'questions saved by the assistant' });
  });

  test('7.10 the server lets the exams assistant build and grade, and refuses money and settings', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 0 });
    const exam = await createExam(teacher);
    await call('startExamAttempt', { code: s.joinCode, phone: s.phone, examId: exam.id });
    await call('submitExamAttempt', { code: s.joinCode, phone: s.phone, examId: exam.id, answers: {} });
    const token = await idToken((await createAssistant(teacher, { canManageExams: true })).email);
    const q = `question_bank/e2e_${uniq()}`;
    expect((await rules.patch(q, question(teacher), token)).status, 'create a question').toBe(200);
    expect((await rules.patch(`generated_exams/e2e_${uniq()}`, newExam(teacher, q.split('/')[1]), token)).status, 'create an exam').toBe(200);
    expect((await rules.get(`exam_attempts/${exam.id}_${s.id}`, token)).status, 'open a submission').toBe(200);
    expect((await call('approveExamAttempt', { attemptId: `${exam.id}_${s.id}`, essayScore: 1 }, token)).ok, 'grade an essay').toBe(true);
    const sub = `subscriptions/${s.id}_${monthKey()}`;
    expect((await rules.get(sub, token)).status, 'read payments').toBe(403);
    expect((await rules.patch(sub, { paidAmount: 300 }, token)).status, 'write payments').toBe(403);
    expect((await rules.patch(`teacher_workspaces/${teacher.workspaceCode}`, { teacherName: 'x' }, token)).status, 'workspace settings').toBe(403);
    expect((await rules.patch(`public_teachers/${teacher.uid}`, { bio: 'x' }, token)).status, 'public page').toBe(403);
  });

  for (const [n, label, perms] of [['7.11', 'QR only', { canScanQr: true }], ['7.12', 'students', { canManageStudents: true }], ['7.13', 'group messages', { canSendGroupMessages: true }]]) {
    test(`${n} an assistant WITHOUT the exams permission (${label}) cannot create, edit or delete exams`, async () => {
      const teacher = await createTeacher();
      const exam = await createExam(teacher);
      const token = await idToken((await createAssistant(teacher, perms)).email);
      const allowed = [];
      if ((await rules.patch(`question_bank/e2e_${uniq()}`, question(teacher), token)).status !== 403) allowed.push('create a question');
      if ((await rules.patch(`generated_exams/e2e_${uniq()}`, newExam(teacher, exam.mcq), token)).status !== 403) allowed.push('create an exam');
      if ((await rules.patch(`question_bank/${exam.mcq}`, { correctAnswer: 'جول' }, token)).status !== 403) allowed.push('change a correct answer');
      if ((await rules.patch(`generated_exams/${exam.id}`, { published: false }, token)).status !== 403) allowed.push('unpublish an exam');
      expect(allowed, 'exam changes the database accepted').toEqual([]);
    });
  }

  test('7.14 the exams permission also covers recording a paper grade, as its label says', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const grade = { teacherId: teacher.uid, studentId: s.id, studentName: s.fullName, groupName: GROUP, examTitle: `${PREFIX}ورقي`, score: 5, maxScore: 10, examDateLabel: dayKey(), createdAt: new Date(Date.now() - 2000), updatedAt: new Date(Date.now() - 2000) };
    const edit = async (t) => {
      const ref = db.collection('exam_results').doc();
      await ref.set(grade);
      return (await rules.patch(`exam_results/${ref.id}`, { score: 6 }, t)).status;
    };
    expect(await edit(await idToken(teacher.email)), 'the teacher').toBe(200);
    expect(await edit(await idToken((await createAssistant(teacher, { canManageExams: true })).email)), 'the exams assistant').toBe(200);
  });

  test('7.15 the exams assistant records a paper grade and a schedule slot from the screen, and the student sees the grade', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, (await createAssistant(teacher, { canManageExams: true })).email);
    await nav(page, 'الامتحانات والجدول');
    const title = `${PREFIX}ورقي ${uniq()}`;
    const form = page.locator('form').filter({ has: page.getByPlaceholder('اسم الامتحان') });
    await form.locator('select').first().selectOption({ label: s.fullName });
    await form.getByPlaceholder('اسم الامتحان').fill(title);
    await form.getByPlaceholder('الدرجة', { exact: true }).fill('45');
    await form.getByPlaceholder('100').fill('50');
    await form.getByRole('button', { name: 'رصد الدرجة' }).click();
    await poll(async () => Object.values((await portalCard(s.joinCode, s.phone))?.exams ?? {}).some((e) => e.title === title && e.score === 45), { what: 'grade on the card' });
    await page.getByRole('button', { name: 'إضافة موعد' }).click();
    const slot = page.locator('form').filter({ has: page.locator('input[list="sched-groups-list"]') });
    await slot.locator('input[list="sched-groups-list"]').fill(GROUP);
    await slot.locator('button[type="submit"]').click();
    await poll(async () => (await db.collection('class_schedules').where('teacherId', '==', teacher.uid).get()).size === 1, { what: 'schedule slot saved' });
  });

  test('7.16 exam sheet files: the teacher and the exams assistant upload them, other assistants do not', async () => {
    const teacher = await createTeacher();
    const upload = async (token) => {
      const name = `exam_files/${teacher.uid}/e1/p_${uniq()}.pdf`;
      const body = `--e2e\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${JSON.stringify({ name, contentType: 'application/pdf' })}\r\n--e2e\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4 e2e\r\n--e2e--`;
      return (await fetch(`http://${EMU.storage}/v0/b/${BUCKET}/o?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { Authorization: `Firebase ${token}`, 'X-Goog-Upload-Protocol': 'multipart', 'Content-Type': 'multipart/related; boundary=e2e' }, body })).status;
    };
    expect(await upload(await idToken(teacher.email)), 'the teacher').toBe(200);
    for (const perms of [{ canScanQr: true }, { canManageStudents: true }]) {
      const a = await createAssistant(teacher, perms);
      await call('refreshStaffClaims', {}, await idToken(a.email)); // permissions are settled: a refusal is not just a late token
      expect(await upload(await idToken(a.email)), JSON.stringify(perms)).toBe(403);
    }
    const claims = async (uid) => (await auth.getUser(uid)).customClaims ?? {};
    const exams = await createAssistant(teacher, { canManageExams: true });
    await poll(async () => (await claims(exams.uid)).staffExams === true, { what: 'the permission reaches the account by itself' });
    expect(await upload(await idToken(exams.email)), 'the exams assistant').toBe(200);
    const other = await createTeacher();
    const otherAssistant = await createAssistant(other, { canManageExams: true });
    await call('refreshStaffClaims', {}, await idToken(otherAssistant.email));
    expect(await upload(await idToken(otherAssistant.email)), "another teacher's assistant").toBe(403);
    await db.doc(`staff_access/${exams.uid}`).update({ active: false });
    await poll(async () => (await claims(exams.uid)).staffOf === undefined, { what: 'stopping the assistant clears the permission' });
    expect(await upload(await idToken(exams.email)), 'the stopped assistant').toBe(403);
  });

  test('7.17 an assistant who gets the permission while signed in uploads a file without signing in again', async ({ open }) => {
    const teacher = await createTeacher();
    await createStudent(teacher, { group: GROUP });
    const a = await createAssistant(teacher, { canScanQr: true });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, a.email);
    await expect(page.getByRole('button', { name: 'كشف الحضور السريع' }).first()).toBeVisible({ timeout: 30_000 });
    await db.doc(`staff_access/${a.uid}`).update({ canManageExams: true, canManageStudents: true });
    await nav(page, 'الامتحانات والجدول');
    await page.locator('div').filter({ has: page.getByRole('heading', { name: /المذكرات والواجبات/ }) }).last().getByRole('button', { name: 'إضافة' }).click();
    const title = `${PREFIX}مذكرة ${uniq()}`;
    await page.getByLabel('عنوان المذكرة أو الواجب').fill(title);
    await page.getByLabel('المجموعة', { exact: true }).last().fill(GROUP);
    const uploaded = page.waitForResponse((r) => r.request().method() === 'POST' && r.status() === 200 && decodeURIComponent(r.url()).includes(`materials/${teacher.uid}/`), { timeout: 30_000 });
    await page.locator('form input[type=file][accept*=".pdf"]').setInputFiles({ name: 'sheet.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n') });
    await page.locator('form').filter({ has: page.getByLabel('عنوان المذكرة أو الواجب') }).locator('button[type=submit]').click();
    const saved = await poll(async () => (await db.collection('study_materials').where('teacherId', '==', teacher.uid).get()).docs[0]?.data(), { timeout: 30_000, what: 'the saved material' });
    expect(saved.title).toBe(title);
    // The storage emulator only gives http links and the app keeps https links, so check the upload itself.
    // The first try is refused with the old token; the app refreshes the permission and sends the file again.
    await uploaded;
  });
});
