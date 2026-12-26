import { attendancePath, dayKey, db, monthKey, poll, setSubscription } from '../support/backend.mjs';
import { paidLesson, setup } from '../support/direct-pay.mjs';
import { signedIn } from '../support/enrollment.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

test.describe('20. Online class', () => {
  test.describe.configure({ timeout: 300_000 });

  test('20.1 live class: join, minutes counted, code, override', async ({ open }) => {
    const { teacher, account, s } = await setup();
    await setSubscription(s, 300);
    const lesson = await paidLesson(teacher);
    const page = await signedIn(open, account);
    await page.getByRole('button', { name: 'ادخل الحصة' }).click({ timeout: 60_000 });
    const room = page.getByRole('dialog', { name: 'صفحة الحصة' });
    await expect(room.getByText('دخلت - حضورك لسه جزئي')).toBeVisible({ timeout: 60_000 });
    await expect(room.getByRole('link', { name: 'افتح البث' })).toHaveAttribute('href', /zoom\.us/);
    const log = db.doc(`lesson_attendance_logs/${lesson.id}_${s.id}`);
    expect((await log.get()).data().presence).toBe('PARTIAL');
    const classDay = dayKey(new Date((await log.get()).data().startMs)); // the day the class began, also when it runs past midnight
    await expect(room.getByText(/اتحسبلك 1 دقيقة/)).toBeVisible({ timeout: 90_000 });

    const desk = await open('teacher', '/?login=1');
    await loginStaff(desk, teacher.email);
    await nav(desk, 'الحصص الأونلاين');
    await desk.getByRole('button', { name: 'كود الحضور' }).click({ timeout: 30_000 });
    const shown = desk.getByRole('dialog', { name: /كود حضور/ }).getByText(/^\d{4}$/);
    const code = await shown.textContent({ timeout: 60_000 });
    await room.getByLabel('كود الحضور').fill(code === '1111' ? '2222' : '1111');
    await room.getByRole('button', { name: 'تأكيد' }).click();
    await expect(room.getByRole('alert')).toContainText('الكود غلط', { timeout: 60_000 });
    await room.getByLabel('كود الحضور').fill(code);
    await room.getByRole('button', { name: 'تأكيد' }).click();
    await expect(room.getByText('اتسجلت حاضر')).toBeVisible({ timeout: 60_000 });
    expect((await db.doc(attendancePath(s, classDay)).get()).data()?.status).toBe('PRESENT');

    await desk.keyboard.press('Escape');
    await desk.getByRole('button', { name: /الحضور التلقائي/ }).click();
    await desk.getByLabel(`حضور ${s.fullName}`).selectOption('ABSENT');
    await poll(async () => (await log.get()).data().presence === 'ABSENT', { timeout: 60_000, what: 'the teacher override' });
    expect((await db.doc(attendancePath(s, classDay)).get()).data()?.status).toBe('ABSENT');
    await poll(async () => (await db.doc(`student_activity/${teacher.uid}_${monthKey()}_${s.id}`).get()).data()?.reasons?.ONLINE_JOIN, { what: 'the activity' });
  });
});
