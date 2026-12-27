import ExcelJS from 'exceljs';
import { call, cardsReady, createExam, createStudent, createTeacher, createUser, db, idToken, poll, portalCard, rules, Timestamp, uniq } from '../support/backend.mjs';
import { PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, portalLogin, recordPayloads, test, writeQuestions } from '../support/ui.mjs';

const GROUP = `${PREFIX}أ`;
const KEY_FIELDS = /"(correctAnswer|acceptedAnswers|explanation|graded|answerKey)"/;
const who = (s) => ({ code: s.joinCode, phone: s.phone });

/** Leaves the exam page and comes back, the way a browser reports switching tabs. */
async function switchTab(page) {
  await page.evaluate(async () => {
    const set = (hidden) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set(true);
    await new Promise((r) => setTimeout(r, 300));
    set(false);
    window.dispatchEvent(new Event('focus'));
  });
  await page.waitForTimeout(1100);
}

async function openExam(page, student, title) {
  await portalLogin(page, student.joinCode, student.phone);
  await page.getByRole('button', { name: 'عرض الامتحانات المتاحة' }).click({ timeout: 60_000 });
  await expect(page.getByText(title)).toBeVisible();
  await page.getByRole('button', { name: 'بدء الامتحان' }).click();
  await page.getByRole('dialog', { name: 'قبل بدء الامتحان' }).getByRole('button').filter({ hasNotText: 'إلغاء' }).last().click();
  await expect(page.getByRole('button', { name: 'تسليم الامتحان' })).toBeVisible({ timeout: 30_000 });
}

test.describe('6. Online exam security', () => {
  test('6.1 full journey: teacher builds it, student solves it, no key leaks, grades stay hidden until published', async ({ open }) => {
    test.setTimeout(180_000);
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { group: GROUP });
    const id = uniq();
    const secret = { essay: `SECRET-ESSAY-${id}`, explain: `SECRET-EXPLAIN-${id}` };
    const title = `${PREFIX}امتحان ${id}`;
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الامتحانات والجدول');
    await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();

    await test.step('the teacher writes a choice question and an essay question', () => writeQuestions(page, id, secret));
    await test.step('generate and publish with hidden results', async () => {
      await page.getByRole('button', { name: 'توليد الامتحانات' }).click();
      await page.getByLabel('عنوان الامتحان').fill(title);
      const nums = page.locator('input[type=number]');
      for (const [i, v] of ['2', '0', '0', '30'].entries()) await nums.nth(i).fill(v);
      await page.getByRole('button', { name: 'توليد امتحان', exact: true }).click();
      await expect(page.getByText(title)).toBeVisible();
      await page.getByRole('button', { name: 'نشر أونلاين' }).click();
      await page.locator('select').filter({ has: page.locator('option[value=after_close]') }).selectOption('hidden');
      await page.getByRole('button', { name: 'نشر الامتحان', exact: true }).click();
      await expect(page.getByText('اختار المجموعة اللي هتشوف الامتحان الأول')).toBeVisible();
      await page.getByLabel('مين يشوف الامتحان؟').selectOption(GROUP);
      await page.getByRole('button', { name: 'نشر الامتحان', exact: true }).click();
      await poll(async () => (await db.collection('generated_exams').where('teacherId', '==', teacher.uid).get()).docs[0]?.data().published === true, { what: 'published exam' });
    });
    const exam = (await db.collection('generated_exams').where('teacherId', '==', teacher.uid).get()).docs[0];
    expect(exam.data()).toMatchObject({ showResultsMode: 'hidden', maxViolations: 3, antiCheatEnabled: true, group: GROUP });
    await expect(page.getByLabel('مين يشوف الامتحان؟')).toBeDisabled();

    const portal = await open('student', '/portal');
    const seen = recordPayloads(portal);
    await openExam(portal, student, title);
    await portal.getByText('نيوتن', { exact: true }).click();
    await portal.locator('textarea').fill('إجابتي على السؤال المقالي');
    await test.step('no response before or during the exam carries the key', async () => {
      const all = await seen.all();
      expect(all.some((e) => e.url.endsWith('/startExamAttempt'))).toBe(true);
      for (const e of all) {
        expect(e.body, `${e.url} leaked the model answer`).not.toContain(secret.essay);
        expect(e.body, `${e.url} leaked the explanation`).not.toContain(secret.explain);
        expect(e.body, `${e.url} leaked an answer field`).not.toMatch(KEY_FIELDS);
      }
      const html = await portal.content();
      expect(html).not.toContain(secret.essay);
      expect(await portal.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain('SECRET-');
    });
    await portal.getByRole('button', { name: 'تسليم الامتحان' }).click();
    await portal.getByRole('button', { name: 'تسليم', exact: true }).click();
    const attempt = db.doc(`exam_attempts/${exam.id}_${student.id}`);
    await poll(async () => (await attempt.get()).data()?.status === 'submitted', { what: 'submitted attempt' });
    expect((await attempt.get()).data()).toMatchObject({ submitReason: 'manual', score: 2, maxScore: 5, essayMax: 3, pendingManualGrading: true });

    const hidden = async (when) => {
      const view = await call('listStudentExams', who(student));
      expect(view.data.exams[0].result, when).toMatchObject({ score: null, maxScore: null, review: null });
      expect(view.raw).not.toMatch(KEY_FIELDS);
      for (const [c, p] of [[student.joinCode, student.phone], [student.guardianCode, student.guardianPhone]]) expect(JSON.stringify(await portalCard(c, p)), when).not.toContain(title);
      expect((await db.collection('exam_results').where('studentId', '==', student.id).get()).size, when).toBe(0);
    };
    await test.step('hidden after submitting, and still hidden after the teacher grades the essay', async () => {
      await hidden('after submit');
      expect((await seen.all()).some((e) => e.body.includes('SECRET-')), 'the key leaked with the result').toBe(false);
      await page.reload();
      await nav(page, 'الامتحانات والجدول');
      await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();
      await page.getByRole('button', { name: 'توليد الامتحانات' }).click();
      await page.getByRole('button', { name: /منشور/ }).click();
      await page.getByLabel(`درجة المقالي لـ ${student.fullName}`).fill('2.5');
      await page.getByRole('button', { name: 'اعتماد الدرجة' }).click();
      await poll(async () => (await attempt.get()).data().pendingManualGrading === false, { what: 'essay graded' });
      expect((await attempt.get()).data().score).toBe(4.5);
      await hidden('after grading');
    });
    await test.step('the teacher publishes: student and parent see the grade', async () => {
      await page.getByRole('button', { name: 'نشر الدرجات في سجل الامتحانات' }).click();
      const match = (e) => e.title === title && e.score === 4.5 && e.max === 5;
      await cardsReady(student.id, (c) => Object.values(c.exams ?? {}).some(match), 'published grade on the card');
      for (const [c, p] of [[student.joinCode, student.phone], [student.guardianCode, student.guardianPhone]]) {
        expect(Object.values((await portalCard(c, p)).exams).some(match)).toBe(true);
      }
    });
  });

  test('6.2 leaving the exam page three times submits it automatically', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { group: GROUP });
    const exam = await createExam(teacher);
    const portal = await open('student', '/portal');
    const seen = recordPayloads(portal);
    await openExam(portal, student, exam.title);
    await portal.getByText('نيوتن', { exact: true }).click();
    const ref = db.doc(`exam_attempts/${exam.id}_${student.id}`);
    const start = (await ref.get()).data().violationsCount;
    expect(start, 'nothing counted before leaving').toBe(0);
    for (let n = 1; n <= 2; n++) {
      await switchTab(portal);
      await poll(async () => (await ref.get()).data().violationsCount === n, { what: `${n} violations stored` });
      expect((await ref.get()).data().status).toBe('in_progress');
      await expect(portal.getByRole('alert').filter({ hasText: `متبقي ${3 - n} مخالفة` })).toBeVisible();
    }
    await switchTab(portal);
    await poll(async () => (await ref.get()).data().status === 'submitted', { what: 'automatic submission' });
    await expect(portal.getByRole('button', { name: 'تسليم الامتحان' })).toHaveCount(0);
    const a = (await ref.get()).data();
    expect(a.score, 'the chosen answer is kept and graded').toBe(2);
    expect({ reason: a.submitReason, flagged: a.flagged, count: a.violationsCount }).toEqual({ reason: 'auto_violations', flagged: true, count: 3 });
    expect((await seen.all()).some((e) => e.body.includes('SECRET-') || KEY_FIELDS.test(e.body))).toBe(false);
    expect(await call('startExamAttempt', { ...who(student), examId: exam.id }), 'cannot start again').toMatchObject({ ok: false });
  });

  test('6.3 the violation reason survives when the page also submits at the same moment', async () => {
    const teacher = await createTeacher();
    const exam = await createExam(teacher);
    const lost = [];
    for (let i = 0; i < 6; i++) {
      const s = await createStudent(teacher, { group: GROUP });
      const body = { ...who(s), examId: exam.id };
      await call('startExamAttempt', body);
      await call('logExamViolation', { ...body, type: 'tab_hidden', answers: {} });
      await call('logExamViolation', { ...body, type: 'tab_hidden', answers: {} });
      // OnlineExamRunner fires both requests together at the limit
      await Promise.all([call('logExamViolation', { ...body, type: 'tab_hidden', answers: {} }), call('submitExamAttempt', { ...body, answers: {}, reason: 'violations' })]);
      const a = (await db.doc(`exam_attempts/${exam.id}_${s.id}`).get()).data();
      expect(a.status).toBe('submitted');
      if (a.submitReason !== 'auto_violations' || !a.flagged) lost.push(`${a.submitReason}, flagged=${a.flagged}, violations=${a.violationsCount}`);
    }
    expect(lost, 'attempts saved as a normal submission').toEqual([]);
  });

  test('6.4 nobody but the teacher can read the key or write a grade', async () => {
    const teacher = await createTeacher();
    const exam = await createExam(teacher, { exam: { group: GROUP } });
    const account = await createUser('student');
    const s = await createStudent(teacher, { group: GROUP, studentUid: account.uid });
    const token = await idToken(account.email);
    const session = { useSession: true, studentId: s.id, teacherId: teacher.uid, code: s.joinCode, examId: exam.id };
    const started = await call('startExamAttempt', session, token);
    expect(started.ok, started.message).toBe(true);
    expect(started.raw).not.toMatch(KEY_FIELDS);
    expect(started.raw).not.toContain('SECRET-');
    const attempt = `exam_attempts/${exam.id}_${s.id}`;
    for (const t of [token, await idToken((await createTeacher()).email), null]) {
      for (const p of [`question_bank/${exam.mcq}`, `question_bank/${exam.essay}`, `generated_exams/${exam.id}`, attempt]) {
        const r = await rules.get(p, t);
        expect(r.status, p).toBe(403);
        expect(r.body).not.toContain('SECRET-');
      }
      expect((await rules.patch(attempt, { score: 5, status: 'submitted' }, t)).status).toBe(403);
      expect((await rules.patch(`exam_results/attempt_${uniq()}`, { teacherId: teacher.uid, studentId: s.id, score: 5 }, t)).status).toBe(403);
    }
    for (const fn of ['approveExamAttempt', 'publishExamResults']) expect((await call(fn, { attemptId: `${exam.id}_${s.id}`, examId: exam.id, essayScore: 3 }, token)).ok, fn).toBe(false);
    expect((await call('startExamAttempt', { code: s.guardianCode, phone: s.guardianPhone, examId: exam.id })).code, 'parent code').toBe('PERMISSION_DENIED');
    const other = await createStudent(teacher, { group: `${PREFIX}ب` });
    expect((await call('startExamAttempt', { ...who(other), examId: exam.id })).ok, 'another group').toBe(false);
    const foreign = await createStudent(await createTeacher(), { group: GROUP });
    expect((await call('startExamAttempt', { ...who(foreign), examId: exam.id })).ok, 'another teacher').toBe(false);
  });

  test('6.5 the server clock rules: no early start, no answers after the time is over', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const early = await createExam(teacher, { exam: { startsAt: Timestamp.fromMillis(Date.now() + 3_600_000) } });
    expect((await call('startExamAttempt', { ...who(s), examId: early.id })).message).toContain('لم يبدأ بعد');
    const exam = await createExam(teacher);
    const body = { ...who(s), examId: exam.id };
    await call('startExamAttempt', body);
    const ref = db.doc(`exam_attempts/${exam.id}_${s.id}`);
    await ref.update({ expiresAt: Timestamp.fromMillis(Date.now() - 5 * 60_000) });
    await call('submitExamAttempt', { ...body, answers: { [exam.mcq]: 'نيوتن' } });
    expect((await ref.get()).data()).toMatchObject({ status: 'submitted', submitReason: 'auto_timeout', score: 0 });
  });

  test('6.6 an exam imported from the Excel template sends no answers to the student', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher);
    const id = uniq();
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الامتحانات والجدول');
    await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();
    await page.getByRole('button', { name: /استيراد من Excel/ }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /تنزيل القالب/ }).click()]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(await dl.path());
    const ws = wb.worksheets[0];
    const rows = [[1, 'اختيار من متعدد', `وحدة القوة ${id}`, 'نيوتن', 'جول', 'وات', 'أمبير', 'أ', '', 2, `SECRET-EXPLAIN-${id}`], [2, 'أكمل', `وحدة الشغل ${id}`, '', '', '', '', `SECRET-WORD-${id}`, `SECRET-ALT-${id}`, 3, '']];
    rows.forEach((r, n) => r.forEach((v, c) => { ws.getCell(n + 5, c + 1).value = v; }));
    const title = `${PREFIX}مستورد ${id}`;
    await page.locator('input[type=file][accept=".xlsx"]').setInputFiles({ name: 'exam.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    await expect(page.getByText('سليم ✅ 2')).toBeVisible();
    await page.getByLabel('الموضوع / الدرس *').fill('الحركة');
    await page.getByRole('button', { name: 'حفظ + إنشاء امتحان جاهز' }).click();
    await page.getByLabel('عنوان الامتحان *').fill(title);
    await page.getByRole('button', { name: 'اعتماد وحفظ' }).click();
    const exam = await poll(async () => (await db.collection('generated_exams').where('teacherId', '==', teacher.uid).get()).docs[0], { what: 'imported exam' });
    await exam.ref.update({ published: true, showResultsMode: 'hidden', showCorrectAnswers: false });
    const portal = await open('student', '/portal');
    const seen = recordPayloads(portal);
    await openExam(portal, student, title);
    await expect(portal.getByText(`وحدة الشغل ${id}`)).toBeVisible();
    const all = await seen.all();
    expect(all.some((e) => e.url.endsWith('/startExamAttempt'))).toBe(true);
    for (const e of all) {
      expect(e.body, `${e.url} leaked an answer`).not.toContain('SECRET-');
      expect(e.body, `${e.url} leaked an answer field`).not.toMatch(KEY_FIELDS);
    }
  });

  test('6.7 the answer review is on the exam list: after the essay is graded, and after the exam closes', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { group: GROUP });
    const settings = { showCorrectAnswers: true, showResultsMode: 'immediate' };
    const graded = await createExam(teacher, { exam: settings });
    const closing = await createExam(teacher, { exam: { ...settings, showResultsMode: 'after_close', endsAt: Timestamp.fromMillis(Date.now() + 3_600_000) } });
    const teacherToken = await idToken(teacher.email);
    for (const e of [graded, closing]) {
      const body = { ...who(student), examId: e.id };
      expect((await call('startExamAttempt', body)).ok).toBe(true);
      expect((await call('submitExamAttempt', { ...body, answers: { [e.mcq]: 'جول', [e.essay]: 'إجابتي المقالية' } })).ok).toBe(true);
    }
    const portal = await open('student', '/portal');
    const list = async () => {
      await portal.getByRole('button', { name: 'عرض الامتحانات المتاحة' }).click({ timeout: 60_000 });
      await expect(portal.getByText(closing.title).last()).toBeVisible();
    };
    const review = portal.getByText('عرض إجاباتي والإجابات الصحيحة');
    await portalLogin(portal, student.joinCode, student.phone); // once: the tab keeps the login through the reloads below
    await list();
    await expect(review, 'nothing before the essay is graded').toHaveCount(0);
    for (const e of [graded, closing]) expect((await call('approveExamAttempt', { attemptId: `${e.id}_${student.id}`, essayScore: 2 }, teacherToken)).ok).toBe(true);
    await portal.reload();
    await list();
    await expect(review, 'only the exam whose results are out').toHaveCount(1);
    await review.click();
    await expect(portal.getByText('الإجابة الصحيحة: نيوتن')).toBeVisible();
    await expect(portal.getByText('إجابتي المقالية')).toBeVisible();
    await expect(portal.getByText('2 / 3')).toBeVisible();
    expect(await portal.content(), 'the model answer of the essay').not.toContain('SECRET-ESSAY');
    await db.doc(`generated_exams/${closing.id}`).update({ endsAt: Timestamp.fromMillis(Date.now() - 1000) });
    await portal.reload();
    await list();
    await expect(review).toHaveCount(2);
  });

  test('6.8 a browser that never answers the fullscreen request still starts the exam', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { group: GROUP });
    const exam = await createExam(teacher);
    const portal = await open('student', '/portal');
    await portal.addInitScript(() => { Element.prototype.requestFullscreen = () => new Promise(() => {}); });
    await portal.reload();
    await openExam(portal, student, exam.title);
    expect((await db.doc(`exam_attempts/${exam.id}_${student.id}`).get()).data()).toMatchObject({ status: 'in_progress', violationsCount: 0 });
  });

  test('6.9 the group list has older groups without a record, and a dialog covers the sidebar', async ({ open }) => {
    const teacher = await createTeacher();
    const names = ['أ', 'ب', 'ج'].map((x) => `${PREFIX}${x} ${uniq()}`);
    for (const group of names) await createStudent(teacher, { group });
    const records = () => db.collection('groups').where('teacherId', '==', teacher.uid).get();
    await poll(async () => (await records()).size === 3, { what: 'group records' });
    for (const d of (await records()).docs) if (d.data().name !== names[1]) await d.ref.delete(); // as in accounts older than group records
    // enough students to push the older groups off the first page of 25
    const batch = db.batch();
    for (let i = 0; i < 26; i++) batch.set(db.collection('students').doc(), { teacherId: teacher.uid, fullName: `!${PREFIX}${i}`, normalizedFullName: `!${PREFIX}${i}`, gradeLevel: 'تالتة ثانوي', groupName: names[1], monthlyFee: 0, currency: 'ج.م', status: 'ACTIVE', isDeleted: false });
    await batch.commit();
    const exam = await createExam(teacher, { exam: { published: false } });
    const page = await open('teacher', '/?login=1');
    await page.setViewportSize({ width: 1100, height: 800 });
    await loginStaff(page, teacher.email);
    await nav(page, 'الامتحانات والجدول');
    await page.getByRole('tab', { name: 'بنك الأسئلة والامتحان الذكي' }).click();
    await page.getByRole('button', { name: 'توليد الامتحانات' }).click();
    await expect(page.getByText(exam.title)).toBeVisible();
    await page.getByRole('button', { name: 'نشر أونلاين' }).click();
    const options = page.getByLabel('مين يشوف الامتحان؟').locator('option');
    for (const n of names) await expect(options.filter({ hasText: n })).toHaveCount(1);
    const covered = await page.evaluate(() => {
      const r = document.querySelector('aside').getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const shade = document.querySelector('[role=dialog]').parentElement.getBoundingClientRect();
      return { sidebar: r.width > 0, onTop: Boolean(top?.closest('aside')), wholeScreen: shade.top === 0 && shade.bottom === window.innerHeight };
    });
    expect(covered).toEqual({ sidebar: true, onTop: false, wholeScreen: true });
  });
});
