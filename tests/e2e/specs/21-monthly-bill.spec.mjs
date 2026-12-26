import { call, createOwner, createStudent, createTeacher, db, idToken, monthKey, poll, rules, runJob, Timestamp } from '../support/backend.mjs';
import { GROUP, paidLesson } from '../support/direct-pay.mjs';
import { good } from '../support/enrollment.mjs';
import { expect, loginStaff, test } from '../support/ui.mjs';

const HOUR = 3_600_000;

test.describe('21. The monthly bill for active students', () => {
  test.describe.configure({ timeout: 300_000 });

  test('21.1 month end: list, invoice, dispute, alert, paid', async ({ open }) => {
    const teacher = await createTeacher();
    await db.doc(`teacher_workspaces/${teacher.workspaceCode}`).update({ createdAt: Timestamp.fromMillis(Date.now() - 90 * 24 * HOUR) });
    const students = [];
    for (let i = 0; i < 6; i++) students.push(await createStudent(teacher, { group: GROUP }));
    const lesson = await paidLesson(teacher, { requiresActiveSubscription: false });
    for (const s of students) good(await call('getLessonAccess', { code: s.joinCode, phone: s.phone, lessonId: lesson.id }));
    const live = db.doc(`active_counts/${teacher.uid}_${monthKey()}`);
    await poll(async () => (await live.get()).data()?.activeCount === 6, { timeout: 60_000, what: 'six active students' });

    const desk = await open('teacher', '/?login=1');
    await loginStaff(desk, teacher.email);
    await expect(desk.getByText('الطلاب النشطين الشهر ده:')).toBeVisible({ timeout: 60_000 });
    await test.step('a deleted student stays counted', async () => {
      good(await call('removeStudent', { studentId: students[5].id }, await idToken(teacher.email)));
      expect((await live.get()).data().activeCount).toBe(6);
    });
    runJob('billing', 'closeMonth', Date.now(), monthKey());
    const invoice = db.doc(`billing_invoices/${teacher.uid}_${monthKey()}`);
    expect((await invoice.get()).data()).toMatchObject({ activeCount: 6, amount: 60, status: 'OPEN' });

    await desk.getByRole('button', { name: 'التفاصيل' }).click();
    await desk.getByRole('button', { name: /6 طالب × 10/ }).click({ timeout: 30_000 });
    await desk.getByRole('listitem').filter({ hasText: students[0].fullName }).last().getByRole('button', { name: 'اعتراض' }).click({ timeout: 30_000 });
    const d = desk.getByRole('dialog', { name: /اعتراض على احتساب/ });
    await d.getByLabel('سبب الاعتراض').fill('الطالب ساب من أول الشهر');
    await d.getByRole('button', { name: 'إرسال الاعتراض' }).click();
    await expect(desk.getByText('اعتراض قيد المراجعة')).toBeVisible({ timeout: 60_000 });

    await desk.context().close(); // the emulators and three open sites do not fit in 8 GB together
    const owner = await createOwner();
    const admin = await open('admin', '/');
    await loginStaff(admin, owner.email);
    await admin.getByRole('button', { name: 'مستحقات المدرسين' }).first().click();
    const alerts = admin.getByRole('region', { name: 'تنبيهات' }).getByRole('listitem').filter({ hasText: teacher.name });
    await expect(alerts.filter({ hasText: 'النشاط أعلى بكتير من المدفوعات' })).toHaveCount(1, { timeout: 60_000 });
    await expect(alerts.filter({ hasText: 'نشاط من غير طرق استلام دفع' })).toHaveCount(1);
    await admin.getByRole('region', { name: 'اعتراضات' }).getByRole('listitem').filter({ hasText: teacher.name }).getByRole('button', { name: 'قبول' }).click();
    const confirm = admin.getByRole('dialog', { name: 'قبول الاعتراض' });
    await confirm.locator('input').fill('اتأكدنا إنه ساب');
    await confirm.getByRole('button', { name: 'قبول', exact: true }).click();
    await poll(async () => (await invoice.get()).data().amount === 50, { timeout: 60_000, what: 'the smaller invoice' });
    await alerts.first().getByRole('button', { name: teacher.name }).click();
    const detail = admin.getByRole('dialog', { name: teacher.name });
    await expect(detail.getByText('اعتراض مقبول: اتأكدنا إنه ساب')).toBeVisible({ timeout: 60_000 });
    await detail.getByRole('button', { name: /تسجيل دفع/ }).click();
    await admin.getByRole('button', { name: 'اتدفعت', exact: true }).click();
    await poll(async () => (await invoice.get()).data().status === 'PAID', { timeout: 60_000, what: 'the paid invoice' });
    expect((await db.doc(`platform_payments/inv_${teacher.uid}_${monthKey()}`).get()).data().amount).toBe(50);
    expect((await db.doc(`billing_snapshots/${teacher.uid}_${monthKey()}`).get()).data().students, 'the list itself never changes').toHaveLength(6);
    expect((await rules.patch(`billing_invoices/${teacher.uid}_${monthKey()}`, { amount: 0 }, await idToken(teacher.email))).status).toBe(403);
  });
});
