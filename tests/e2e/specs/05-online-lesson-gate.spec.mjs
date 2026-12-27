import { attendancePath, call, createStudent, createTeacher, dayKey, db, FieldValue, idToken, poll, portalCard, rules, setSubscription, Timestamp, createUser, uniq } from '../support/backend.mjs';
import { PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, portalLogin, recordPayloads, test } from '../support/ui.mjs';

const GROUP = `${PREFIX}أ`;
const MIN = 60_000;
const RECORDED = { type: 'RECORDED', provider: 'YOUTUBE', url: 'https://youtu.be/dQw4w9WgXcQ', startsAt: null };
async function createLesson(teacher, { startsInMin = 5, duration = 60, ...extra } = {}) {
  const room = `e2e-${uniq()}`;
  const ref = db.collection('online_lessons').doc();
  await ref.set({
    teacherId: teacher.uid, title: `${PREFIX}حصة ${uniq()}`, groupId: GROUP, type: 'LIVE', provider: 'JITSI', url: `https://meet.jit.si/${room}`, startsAt: Timestamp.fromMillis(Date.now() + startsInMin * MIN),
    durationMinutes: duration, notes: '', requiresActiveSubscription: true, isPublished: true, attendanceCount: 0, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...extra,
  });
  return { id: ref.id, ref, room, title: (await ref.get()).data().title };
}
const enter = (s, lessonId) => call('getLessonAccess', { code: s.joinCode, phone: s.phone, lessonId });

test.describe('5. Online lesson gate', () => {
  test('5.1 the teacher publishes a paid lesson; a paid student enters once, and joining alone is partial', async ({ open }) => {
    test.setTimeout(180_000);
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { group: GROUP, paid: 300 });
    const room = `e2e-${uniq()}`;
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الحصص الأونلاين');
    await page.getByRole('button', { name: 'إضافة حصة أونلاين' }).first().click();
    const form = page.locator('form').filter({ has: page.getByPlaceholder(/مراجعة الفصل الأول/) });
    const title = `${PREFIX}حصة ${uniq()}`;
    await form.getByPlaceholder(/مراجعة الفصل الأول/).fill(title);
    await form.locator('select').first().selectOption(GROUP);
    await form.locator('input[dir=ltr]').first().fill(`https://meet.jit.si/${room}`);
    const local = await page.evaluate(() => { const d = new Date(Date.now() + 10 * 60000); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); });
    await form.locator('input[type=datetime-local]').fill(local);
    await form.getByLabel('يتطلب اشتراكاً فعالاً للشهر الحالي').check();
    await form.getByLabel('نشر للطلاب فوراً').check();
    await form.getByRole('button', { name: 'حفظ الحصة' }).click();
    const lesson = await poll(async () => (await db.collection('online_lessons').where('teacherId', '==', teacher.uid).get()).docs[0], { what: 'saved lesson' });
    expect(lesson.data()).toMatchObject({ isPublished: true, requiresActiveSubscription: true, groupId: GROUP, type: 'LIVE' });

    const portal = await open('student', '/portal');
    const seen = recordPayloads(portal);
    await portalLogin(portal, student.joinCode, student.phone);
    await expect(portal.getByText(title)).toBeVisible({ timeout: 60_000 });
    const before = await seen.all();
    expect(before.some((e) => e.url.endsWith('/listStudentLessons'))).toBe(true);
    expect(before.filter((e) => e.body.includes(room)).map((e) => e.url), 'the lesson link must not be sent before the server check').toEqual([]);
    expect(await portal.content()).not.toContain(room);

    await portal.getByRole('button', { name: 'ادخل الحصة' }).click();
    await expect(portal.locator(`iframe[src*="${room}"]`)).toHaveCount(1);
    const log = db.doc(`lesson_attendance_logs/${lesson.id}_${student.id}`);
    expect((await log.get()).exists).toBe(true);
    await test.step('refreshing and entering again does not add a second record', async () => {
      await portal.reload();
      await expect(portal.getByLabel('كود الطالب أو ولي الأمر', { exact: true }), 'the code is kept for the tab').toHaveCount(0);
      await portal.getByRole('button', { name: 'ادخل الحصة' }).click({ timeout: 60_000 });
      await expect(portal.locator(`iframe[src*="${room}"]`)).toHaveCount(1);
      await Promise.all([enter(student, lesson.id), enter(student, lesson.id), enter(student, lesson.id)]);
      expect((await db.collection('lesson_attendance_logs').where('lessonId', '==', lesson.id).get()).size).toBe(1);
      expect((await db.collection('attendance').where('studentId', '==', student.id).get()).size, 'joining alone is not attendance').toBe(0);
      expect((await log.get()).data().presence).toBe('PARTIAL');
      expect((await lesson.ref.get()).data().attendanceCount).toBe(1);
    });
  });

  test('5.2 blocked: another group, unpaid, partly paid, another teacher, wrong phone, unpublished', async ({ open }) => {
    const teacher = await createTeacher();
    const lesson = await createLesson(teacher);
    const refused = async (s, why, code) => {
      const r = await enter(s, lesson.id);
      expect(r, why).toMatchObject({ ok: false, code });
      expect(r.raw, `${why}: the link leaked in the refusal`).not.toContain(lesson.room);
      const list = await call('listStudentLessons', { code: s.joinCode, phone: s.phone });
      expect(list.raw, `${why}: the link leaked in the list`).not.toContain(lesson.room);
      return list.data?.lessons ?? [];
    };
    const otherGroup = await createStudent(teacher, { group: `${PREFIX}ب`, paid: 300 });
    expect((await refused(otherGroup, 'another group', 'PERMISSION_DENIED')).map((l) => l.id)).not.toContain(lesson.id);
    const unpaid = await createStudent(teacher, { group: GROUP });
    expect((await refused(unpaid, 'unpaid', 'FAILED_PRECONDITION'))[0]).toMatchObject({ status: 'LOCKED' });
    await refused(await createStudent(await createTeacher(), { group: GROUP, paid: 300 }), 'another teacher', 'PERMISSION_DENIED');
    const paid = await createStudent(teacher, { group: GROUP, paid: 300 });
    expect((await enter({ ...paid, phone: '01099999999' }, lesson.id)).ok).toBe(false);
    await lesson.ref.update({ isPublished: false });
    await refused(paid, 'unpublished', 'PERMISSION_DENIED');
    await lesson.ref.update({ isPublished: true });
    expect((await db.collection('lesson_attendance_logs').where('lessonId', '==', lesson.id).get()).size, 'refused students must not be marked present').toBe(0);

    const portal = await open('student', '/portal');
    await portalLogin(portal, unpaid.joinCode, unpaid.phone);
    await expect(portal.getByText(/مقفلة — محتاجة اشتراك/)).toBeVisible({ timeout: 30_000 });
    await expect(portal.getByRole('button', { name: 'مقفلة', exact: true })).toBeDisabled();

    const account = await createUser('student');
    await db.doc(`students/${paid.id}`).update({ studentUid: account.uid });
    const token = await idToken(account.email);
    expect((await rules.get(`online_lessons/${lesson.id}`, token)).status, 'direct database read').toBe(403);
    expect((await rules.query('online_lessons', [['teacherId', teacher.uid]], token)).status).toBe(403);
    expect((await rules.get(`online_lessons/${lesson.id}`, null)).status).toBe(403);
  });

  test('5.3 the door opens 15 minutes before and closes 30 minutes after', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 300 });
    const at = async (startsInMin) => enter(s, (await createLesson(teacher, { startsInMin, duration: 60 })).id);
    expect((await at(17)).message).toContain('LESSON_NOT_STARTED');
    expect((await at(14)).ok).toBe(true);
    expect((await at(-88)).ok).toBe(true);
    expect((await at(-92)).message).toContain('LESSON_ENDED');
  });

  test('5.4 paying opens the lesson immediately', async () => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP });
    const lesson = await createLesson(teacher);
    expect((await enter(s, lesson.id)).message).toContain('SUBSCRIPTION_REQUIRED');
    await setSubscription(s, 300);
    const r = await enter(s, lesson.id);
    expect(r.ok).toBe(true);
    expect(r.data.url).toContain(lesson.room);
  });

  test('5.5 automatic lesson attendance reads correctly on the student portal', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 300 });
    expect((await enter(s, (await createLesson(teacher, RECORDED)).id)).ok).toBe(true);
    const att = await poll(async () => Object.values((await portalCard(s.joinCode, s.phone))?.attendance ?? {})[0], { what: 'attendance on the card' });
    expect(att.status).toBe('PRESENT');
    const portal = await open('student', '/portal');
    await portalLogin(portal, s.joinCode, s.phone);
    await expect(portal.getByText('حاضر', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
    await expect(portal.getByText('[object Object]'), 'the entry time must be readable').toHaveCount(0);
  });

  test("5.6 automatic lesson attendance shows in the teacher's own attendance sheet", async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: GROUP, paid: 300 });
    expect((await enter(s, (await createLesson(teacher, RECORDED)).id)).ok).toBe(true);
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'كشف الحضور السريع');
    await expect(page.getByText(s.fullName).first()).toBeVisible({ timeout: 30_000 });
    expect((await db.doc(attendancePath(s)).get()).data()?.status).toBe('PRESENT');
    await expect(page.getByText('حاضر: 1')).toBeVisible();
  });
});
