import { call, createOffering, createOwner, createTeacher, createUser, db, idToken, phone, poll, rules } from '../support/backend.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { expect, loginStaff, test } from '../support/ui.mjs';

const SETTINGS = 'platform_settings/marketplace';
async function request(off, method = 'CASH_AT_CENTER') {
  const st = await createUser('student');
  return call('submitEnrollmentRequest', { offeringId: off.id, studentName: `${PREFIX}طالب`, studentPhone: phone(), paymentMethod: method }, await idToken(st.email));
}
/** A published teacher whose unpaid cash commission has just reached the 20 EGP limit (2 students x 10). */
async function atLimit() {
  const teacher = await createTeacher({ published: true });
  const off = await createOffering(teacher);
  const token = await idToken(teacher.email);
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await request(off)).data.requestId);
  for (const requestId of ids.slice(0, 2)) expect((await call('approveEnrollmentRequest', { requestId }, token)).ok).toBe(true);
  return { teacher, off, token, ids };
}
const suspended = async (t) => (await db.doc(`public_teachers/${t.uid}`).get()).data().commissionSuspended === true;

test.describe('8. Cash commission limit', () => {
  test.beforeAll(() => db.doc(SETTINGS).update({ offlineCommissionLimit: 20 }));
  test.afterAll(() => db.doc(SETTINGS).update({ offlineCommissionLimit: 500 }));

  test('8.1 at the limit: accepting stops and the teacher leaves the directory, until the admin collects', async ({ open }) => {
    const { teacher, token, ids } = await atLimit();
    expect(await suspended(teacher)).toBe(true);
    const third = await call('approveEnrollmentRequest', { requestId: ids[2] }, token);
    expect(third).toMatchObject({ ok: false, code: 'FAILED_PRECONDITION' });
    expect(third.message).toContain('تجاوزت مديونية عمولات');
    expect((await db.doc(`enrollment_requests/${ids[2]}`).get()).data().status).toBe('PENDING');

    const other = await createTeacher({ published: true });
    const visitor = await open('student', '/explore');
    await expect(visitor.getByText(other.name).first(), 'the directory itself is loaded').toBeVisible({ timeout: 30_000 });
    await expect(visitor.getByText(teacher.name)).toHaveCount(0);

    await test.step('the teacher cannot clear the debt or the suspension', async () => {
      expect((await call('updateEnrollmentCommission', { requestId: ids[0], status: 'COLLECTED' }, token)).code).toBe('PERMISSION_DENIED');
      expect((await rules.patch(`public_teachers/${teacher.uid}`, { commissionSuspended: false }, token)).status).toBe(403);
      expect((await rules.patch(`enrollment_requests/${ids[0]}`, { commissionStatus: 'COLLECTED' }, token)).status).toBe(403);
    });
    await test.step('the admin marks one commission as collected from the panel', async () => {
      const owner = await createOwner();
      const admin = await open('admin', '/');
      await loginStaff(admin, owner.email);
      await admin.getByRole('button', { name: 'المدرسون والسناتر' }).first().click();
      await admin.getByRole('button', { name: 'الدليل والعمولات' }).or(admin.getByRole('tab', { name: 'الدليل والعمولات' })).first().click();
      await admin.getByRole('button', { name: /الطلبات والعمولات/ }).click({ timeout: 30_000 });
      const row = admin.locator('tr').filter({ hasText: teacher.name }).filter({ hasText: 'مقبول' }).first();
      await row.getByRole('button', { name: 'تحصيل', exact: true }).first().click({ timeout: 30_000 });
      await poll(async () => !(await suspended(teacher)), { what: 'suspension lifted' });
    });
    expect((await call('approveEnrollmentRequest', { requestId: ids[2] }, token)).ok, 'accepting works again').toBe(true);
    expect(await suspended(teacher), 'the third student reaches the limit again').toBe(true);
  });

  test('8.2 waiving a commission also brings the teacher back', async ({ open }) => {
    const { teacher, ids } = await atLimit();
    const owner = await createOwner();
    expect((await call('updateEnrollmentCommission', { requestId: ids[0], status: 'WAIVED' }, await idToken(owner.email))).ok).toBe(true);
    expect(await suspended(teacher)).toBe(false);
    const visitor = await open('student', '/explore');
    await expect(visitor.getByText(teacher.name).first()).toBeVisible({ timeout: 30_000 });
  });

  test('8.3 a suspended teacher takes no new requests through a saved link', async ({ open }) => {
    const { teacher, off } = await atLimit();
    const r = await request(off);
    const visitor = await open('student', `/teacher/${teacher.uid}`);
    await visitor.waitForTimeout(2500);
    const bookable = await visitor.getByRole('button', { name: 'احجز مكانك الآن' }).count();
    expect({ serverAccepted: r.ok, bookButtons: bookable }).toEqual({ serverAccepted: false, bookButtons: 0 });
  });

  test('8.4 the bill screen says why requests stopped, and the old wallet screens are gone', async ({ open }) => {
    const { teacher } = await atLimit();
    const free = await createTeacher();
    const desk = await open('teacher', '/?login=1');
    await loginStaff(desk, teacher.email);
    await expect(desk.getByText('الطلاب النشطين الشهر ده:')).toBeVisible({ timeout: 60_000 });
    await desk.goto(`${APPS.teacher}/wallet`); // an old saved link
    const alert = desk.getByRole('alert').filter({ hasText: 'استقبال الطلبات الجديدة واقف' });
    await expect(alert).toContainText('20 ج.م من حد 20 ج.م', { timeout: 60_000 });
    await expect(desk.getByRole('tab', { name: 'رسوم المنصة' })).toHaveAttribute('aria-selected', 'true');
    for (const name of ['المحفظة والسحب', 'أرباح الدليل والتسويات', 'مدفوعات ومشتركو الدليل']) await expect(desk.getByRole('tab', { name })).toHaveCount(0);
    await desk.goto(`${APPS.teacher}/money/online-payments`);
    await expect(desk.getByRole('tab', { name: 'التحصيل من الطلاب' })).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 });
    await desk.context().close();

    const other = await open('teacher', '/?login=1');
    await loginStaff(other, free.email);
    await expect(other.getByText('الطلاب النشطين الشهر ده:')).toBeVisible({ timeout: 60_000 });
    await other.goto(`${APPS.teacher}/money/platform-bill`);
    await expect(other.getByText('لسه مفيش فواتير', { exact: false })).toBeVisible({ timeout: 60_000 });
    await other.waitForTimeout(2000);
    await expect(other.getByText(/عمولات قديمة/)).toHaveCount(0);
  });
});
