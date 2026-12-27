import { call, createOffering, createStudent, createTeacher, createUser, db, idToken, monthKey, phone, poll, rules } from '../support/backend.mjs';
import { ref, chargeRef, recordsOf, good, waitCharge, link, openStudent, signedIn, tab, teacherPage } from '../support/enrollment.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

test.describe('11. Full payments and marketplace approval', () => {
  test.describe.configure({ timeout: 240_000 });

  test('K + L + M + N + O. discount, full payment, receipt, cancellation, and no partial payment anywhere', async ({ open }) => {
    const teacher = await createTeacher();
    const account = await createUser('student');
    const s = await createStudent(teacher, { fee: 500 });
    await waitCharge(s);
    await link(teacher, s, account);
    const token = await idToken(teacher.email);
    const student = await signedIn(open, account);
    await expect(student.getByText('500 ج.م').first(), 'L: the unpaid charge is outstanding').toBeVisible({ timeout: 90_000 });

    for (const amount of [200, 499, 501, 0]) expect(await call('payCharge', { studentId: s.id, monthKey: monthKey(), amount, method: 'CASH' }, token), `O: ${amount} of 500`).toMatchObject({ ok: false, code: 'INVALID_ARGUMENT' });
    expect((await rules.patch(`subscriptions/${s.id}_${monthKey()}`, { paidAmount: 200, status: 'PARTIAL' }, token)).status, 'O: not through the database either').toBe(403);
    expect((await chargeRef(s).get()).data()).toMatchObject({ status: 'UNPAID', paidAmount: 0 });

    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'المدفوعات');
    await page.getByRole('button', { name: 'تسجيل الدفع' }).filter({ visible: true }).first().click();
    const dialog = page.getByRole('dialog', { name: 'تسجيل دفع اشتراك' });
    await dialog.locator('#pay-discount').fill('100');
    await dialog.locator('#pay-discount-reason').fill('خصم أخوات');
    await dialog.getByRole('button', { name: 'حفظ الخصم بس، والدفع بعدين' }).click();
    await poll(async () => (await chargeRef(s).get()).data().amount === 400, { what: 'M: the discount changes the final charge' });
    expect((await chargeRef(s).get()).data()).toMatchObject({ originalAmount: 500, discount: 100, status: 'UNPAID' });
    expect((await call('payCharge', { studentId: s.id, monthKey: monthKey(), amount: 500, method: 'CASH' }, token)).ok, 'the old amount is no longer accepted').toBe(false);

    if (!(await dialog.isVisible())) await page.getByRole('button', { name: 'تسجيل الدفع' }).filter({ visible: true }).first().click();
    await dialog.getByRole('button', { name: /تأكيد استلام 400.*بالكامل/ }).click();
    const paid = await poll(async () => { const c = (await chargeRef(s).get()).data(); return c.status === 'PAID' && c; }, { timeout: 90_000, what: 'K: full payment' });
    expect(paid).toMatchObject({ amount: 400, paidAmount: 400 });
    expect((await db.doc(`tuition_receipts/${paid.receiptNumber}`).get()).data()).toMatchObject({ amount: 400, originalAmount: 500, discount: 100, paymentId: paid.paymentId });
    await poll(async () => Object.values((await db.doc(`student_dashboards/${s.id}`).get()).data().charges)[0].status === 'PAID', { timeout: 90_000, what: 'dashboard paid' });
    await student.getByRole('button', { name: 'تحديث البيانات' }).click();
    await tab(student, 'الاشتراكات');
    await expect(student.getByText(paid.receiptNumber)).toBeVisible({ timeout: 90_000 });
    await expect(student.getByRole('button', { name: /طباعة إيصال/ })).toBeVisible();

    const receipt = page.getByRole('dialog', { name: 'إيصال الدفع' });
    if (!(await receipt.isVisible())) await page.getByRole('button', { name: 'الإيصال', exact: true }).filter({ visible: true }).first().click();
    await expect(receipt.getByRole('button', { name: 'طباعة الإيصال' })).toBeVisible();
    await receipt.getByRole('button', { name: /إلغاء الدفعة/ }).click();
    await expect(receipt.getByRole('button', { name: 'تأكيد إلغاء الدفعة' }), 'a reason is required').toBeDisabled();
    await receipt.locator('#pay-cancel-reason').fill('اتسجلت على طالب غلط');
    await receipt.getByRole('button', { name: 'تأكيد إلغاء الدفعة' }).click();
    await poll(async () => (await chargeRef(s).get()).data().status === 'UNPAID', { timeout: 90_000, what: 'N: unpaid again' });
    expect((await chargeRef(s).get()).data()).toMatchObject({ paidAmount: 0, amount: 400 });
    expect((await db.doc(`tuition_payments/${paid.paymentId}`).get()).data()).toMatchObject({ status: 'CANCELLED', cancelReason: 'اتسجلت على طالب غلط' });
    await expect(dialog, 'the window goes back to collecting this month').toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.getByRole('button', { name: 'دفعات ملغية' }).click();
    await expect(page.getByText('سبب الإلغاء: اتسجلت على طالب غلط')).toBeVisible({ timeout: 30_000 });
  });

  test('Q. one row of 500 for a student of two groups, and the fee changes only from its own window', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: 'السبت', fee: 500 });
    await waitCharge(s);
    good(await call('addStudentToGroup', { studentId: s.id, groupName: 'الثلاثاء' }, await idToken(teacher.email)));
    const page = await teacherPage(open, teacher);
    await openStudent(page, s);
    await page.getByRole('button', { name: 'تغيير قيمة الاشتراك' }).click();
    const dialog = page.getByRole('dialog', { name: 'تغيير قيمة الاشتراك' });
    await dialog.locator('#fee-value').fill('600');
    await dialog.getByRole('button', { name: 'حفظ القيمة الجديدة' }).click();
    await poll(async () => (await chargeRef(s).get()).data().amount === 600, { timeout: 90_000, what: 'the unpaid month follows the new fee' });
    expect((await ref(s).get()).data().monthlyFee).toBe(600);
    await expect(dialog).toHaveCount(0);
    await page.goto(`${APPS.teacher}/subscriptions`);
    await expect(page.getByRole('button', { name: 'تسجيل الدفع' }).filter({ visible: true }), 'one row').toHaveCount(1, { timeout: 90_000 });
    await expect(page.getByText(/السبت، الثلاثاء.*600/).filter({ visible: true }).first()).toBeVisible();
    expect((await db.collection('subscriptions').where('studentId', '==', s.id).get()).size).toBe(1);
  });

  test('L2. an unpaid past month is listed as overdue', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { fee: 300 });
    await waitCharge(s);
    const past = '2026-01';
    await chargeRef(s, past).set({ ...(await chargeRef(s).get()).data(), monthKey: past, monthLabel: 'يناير 2026' });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'المدفوعات');
    await page.locator('select').filter({ has: page.locator('option[value=OVERDUE]') }).selectOption('OVERDUE').catch(() => page.getByRole('button', { name: 'متأخرات شهور فاتت' }).click());
    await expect(page.getByText(/يناير 2026/).filter({ visible: true }).first()).toBeVisible({ timeout: 90_000 });
  });

  test('R. a student of the teacher sees that another group is free before sending', async ({ open }) => {
    const teacher = await createTeacher({ published: true });
    const account = await createUser('student');
    const s = await createStudent(teacher, { group: 'السبت', fee: 500 });
    await link(teacher, s, account);
    await poll(async () => (await db.doc(`student_dashboards/${s.id}`).get()).exists, { timeout: 90_000, what: 'the student dashboard' });
    await db.doc(`users/${account.uid}`).set({ displayName: s.fullName, phone: phone() }, { merge: true });
    await createOffering(teacher, { linkedGroupName: 'الثلاثاء' });
    const page = await signedIn(open, account);
    await page.goto(`${APPS.student}/teacher/${teacher.uid}`);
    await page.getByRole('button', { name: 'احجز مكانك الآن' }).first().click({ timeout: 90_000 });
    await expect(page.getByRole('status').filter({ hasText: 'أنت مشترك بالفعل' })).toContainText('500', { timeout: 60_000 });
    await expect(page.getByText('طريقة الدفع المفضلة')).toHaveCount(0);
    await page.getByRole('button', { name: 'إرسال طلب الاشتراك' }).click();
    await expect(page.getByText('من غير زيادة. يمكنك متابعة الحالة')).toBeVisible({ timeout: 90_000 });
  });

  test('P. a marketplace approval reuses the account and the record instead of enrolling twice', async () => {
    const teacher = await createTeacher({ published: true });
    const token = await idToken(teacher.email);
    const account = await createUser('student');
    const s = await createStudent(teacher, { group: 'السبت' });
    await link(teacher, s, account);
    const request = async (group) => {
      const off = await createOffering(teacher, { linkedGroupName: group });
      const r = good(await call('submitEnrollmentRequest', { offeringId: off.id, studentName: s.fullName, studentPhone: phone(), paymentMethod: 'CASH_AT_CENTER' }, await idToken(account.email)));
      expect(r).toMatchObject({ forExistingStudent: true, totalAmount: 0, platformFee: 0 });
      const done = good(await call('approveEnrollmentRequest', { requestId: r.requestId }, token));
      expect((await db.doc(`enrollment_requests/${r.requestId}`).get()).data()).toMatchObject({ status: 'APPROVED', platformFee: 0, commissionStatus: 'WAIVED' });
      return done;
    };
    expect(await request('الثلاثاء')).toMatchObject({ studentId: s.id, reusedRecord: true, alreadyInGroup: false });
    expect(await request('السبت'), 'a group the student is already in').toMatchObject({ studentId: s.id, alreadyInGroup: true });
    expect(await recordsOf(teacher)).toHaveLength(1);
    expect([...(await ref(s).get()).data().groupNames].sort()).toEqual(['الثلاثاء', 'السبت'].sort());
    const month = (await db.collection('subscriptions').where('studentId', '==', s.id).get()).docs.map((d) => d.id).sort();
    expect(month, 'one charge for both groups').toEqual([`${s.id}_${monthKey()}`]);
    expect((await ref(s).get()).data().monthlyFee).toBe(s.monthlyFee);
    // a brand-new student goes through the same enrollment: one record, one group, one charge
    const fresh = await createUser('student');
    const off = await createOffering(teacher, { linkedGroupName: 'الخميس' });
    const r = good(await call('submitEnrollmentRequest', { offeringId: off.id, studentName: `${PREFIX}جديد`, studentPhone: phone() }, await idToken(fresh.email)));
    const done = good(await call('approveEnrollmentRequest', { requestId: r.requestId }, token));
    expect((await db.doc(`students/${done.studentId}`).get()).data()).toMatchObject({ studentUid: fresh.uid, groupNames: ['الخميس'] });
  });
});
