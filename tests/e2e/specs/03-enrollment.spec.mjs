import { auth, call, createOffering, createStudent, createTeacher, createUser, db, idToken, monthKey, phone, poll, Timestamp, uniq, verificationCode } from '../support/backend.mjs';
import { APPS, PASSWORD, PREFIX } from '../support/env.mjs';
import { accountSignUp, expect, loginStaff, portalLogin, test } from '../support/ui.mjs';

/** Signs up inside the student dialog with email + password and confirms the address through the emailed code. */
async function studentSignUp(page, name) {
  const email = `${PREFIX}student_${uniq()}@nexora.test`;
  await page.getByRole('button', { name: 'أو استخدم البريد الإلكتروني وكلمة المرور' }).click();
  const toggle = page.getByRole('button', { name: /إنشاء حساب|حساب جديد|سجّل الآن|أنشئ/ }).last();
  await toggle.click();
  await page.getByPlaceholder('name@example.com').fill(email);
  await page.getByPlaceholder(/كلمة المرور/).fill(PASSWORD);
  await page.getByRole('button', { name: 'إنشاء حساب جديد', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'فعّل بريدك الإلكتروني' })).toBeVisible({ timeout: 30_000 });
  const unverified = await idToken(email);
  const link = await page.context().newPage();
  await link.goto(`${APPS.student}/verify-email?oobCode=${encodeURIComponent(await verificationCode(email))}&aud=student`);
  await expect(link.getByText('تم تفعيل بريدك الإلكتروني')).toBeVisible();
  await link.close();
  const go = page.getByRole('button', { name: 'تم التفعيل — متابعة' });
  if (await go.isVisible().catch(() => false)) await go.click().catch(() => undefined);
  const save = page.getByRole('button', { name: 'حفظ البيانات والمتابعة' });
  await expect(save).toBeVisible({ timeout: 30_000 });
  const form = page.locator('form').filter({ has: save });
  await form.locator('input').first().fill(name);
  await form.getByPlaceholder('01xxxxxxxxx').nth(0).fill(phone());
  await form.getByPlaceholder('01xxxxxxxxx').nth(1).fill(phone());
  await save.click();
  return { email, uid: (await auth.getUserByEmail(email)).uid, unverified };
}

test.describe('3. Enrollment', () => {
  test('3.1 directory path: browse, sign up, request, teacher accepts, records are created', async ({ open }) => {
    const teacher = await createTeacher({ published: true });
    const off = await createOffering(teacher);
    const name = `${PREFIX}سارة ${uniq()}`;
    const page = await open('student', '/explore');
    await page.getByText(teacher.name).first().click({ timeout: 30_000 });
    if (!page.url().includes('/teacher/')) await page.goto(`${APPS.student}/teacher/${teacher.uid}`);
    await page.getByRole('button', { name: 'احجز مكانك الآن' }).click();
    const student = await studentSignUp(page, name);
    expect((await call('submitEnrollmentRequest', { offeringId: off.id, studentName: name, studentPhone: phone() }, student.unverified)).message).toContain('فعّل بريدك');

    const confirm = page.getByRole('heading', { name: 'تأكيد طلب الاشتراك' });
    if (!(await confirm.isVisible().catch(() => false))) await page.getByRole('button', { name: 'احجز مكانك الآن' }).click({ timeout: 5000 }).catch(() => undefined);
    await expect(confirm).toBeVisible();
    const form = page.locator('form').filter({ has: page.locator('select') });
    await form.locator('select').first().selectOption('INSTAPAY');
    await form.getByPlaceholder(/رقم العملية/).fill('E2E-REF-1');
    await form.getByRole('button', { name: 'إرسال طلب الاشتراك' }).click();
    const req = await poll(async () => (await db.collection('enrollment_requests').where('studentUid', '==', student.uid).get()).docs[0], { timeout: 30_000, what: 'enrollment request' });
    expect(req.data()).toMatchObject({ status: 'PENDING', paymentMethod: 'INSTAPAY', paymentRef: 'E2E-REF-1', teacherPrice: 300, platformFee: 10, totalAmount: 310 });

    await test.step('the teacher accepts from the workspace', async () => {
      const t = await open('teacher', '/?login=1');
      await loginStaff(t, teacher.email);
      await t.goto(`${APPS.teacher}/marketplace`);
      await expect(t.getByText('مرجع الدفع: E2E-REF-1')).toBeVisible({ timeout: 30_000 });
      await t.getByRole('button', { name: 'قبول وربط الطالب' }).first().click();
      const ok = t.getByRole('button', { name: /^(تأكيد|قبول)/ }).last();
      await ok.click();
      await poll(async () => (await req.ref.get()).data().status === 'APPROVED', { timeout: 30_000, what: 'approved request' });
    });
    const r = (await req.ref.get()).data();
    const s = (await db.doc(`students/${r.createdStudentId}`).get()).data();
    expect(s).toMatchObject({ teacherId: teacher.uid, studentUid: student.uid, fullName: name, monthlyFee: 300, status: 'ACTIVE' });
    expect(s.joinCode).toMatch(/^STU-/);
    expect(s.guardianCode).toMatch(/^PAR-/);
    expect((await db.doc(`student_codes/${s.joinCode}`).get()).data()?.studentId).toBe(r.createdStudentId);
    expect((await db.doc(`subscriptions/${r.createdStudentId}_${monthKey()}`).get()).exists, 'monthly subscription record').toBe(true);
    expect((await db.doc(`public_offerings/${off.id}`).get()).data().seatsTaken).toBe(1);
  });

  test('3.2 the monthly record of an accepted student carries the amount that every screen reads', async () => {
    const teacher = await createTeacher({ published: true });
    const off = await createOffering(teacher);
    const st = await createUser('student');
    const token = await idToken(st.email);
    const r = await call('submitEnrollmentRequest', { offeringId: off.id, studentName: `${PREFIX}طالب`, studentPhone: phone(), paymentMethod: 'CASH_AT_CENTER' }, token);
    const a = await call('approveEnrollmentRequest', { requestId: r.data.requestId, markPaidNow: true }, await idToken(teacher.email));
    expect(a.ok, a.message).toBe(true);
    const sub = (await db.doc(`subscriptions/${a.data.studentId}_${monthKey()}`).get()).data();
    expect(sub).toMatchObject({ status: 'PAID' });
    // The teacher app, the portal card and the reports all read `amount` / `paidAmount`.
    expect({ amount: sub.amount, paidAmount: sub.paidAmount }).toEqual({ amount: 300, paidAmount: 300 });
  });

  test('3.3 server guards: duplicate, full, closed, hidden, signed-out and price tampering', async () => {
    const teacher = await createTeacher({ published: true });
    const st = await createUser('student');
    const token = await idToken(st.email);
    const body = (offeringId, extra = {}) => ({ offeringId, studentName: `${PREFIX}طالب`, studentPhone: phone(), paymentMethod: 'CASH_AT_CENTER', ...extra });
    const open_ = await createOffering(teacher);
    const full = await createOffering(teacher, { seatsTotal: 2, seatsTaken: 2 });
    const closed = await createOffering(teacher, { isOpenForEnrollment: false });
    const hidden = await createOffering(teacher, { teacherPublished: false });

    const first = await call('submitEnrollmentRequest', body(open_.id, { teacherPrice: 1, platformFee: 0, totalAmount: 1 }), token);
    expect(first.data).toMatchObject({ status: 'PENDING', teacherPrice: 300, platformFee: 10, totalAmount: 310 });
    expect(await call('submitEnrollmentRequest', body(open_.id), token)).toMatchObject({ ok: false, code: 'ALREADY_EXISTS' });
    expect(await call('submitEnrollmentRequest', body(full.id), token)).toMatchObject({ ok: false, code: 'RESOURCE_EXHAUSTED' });
    expect(await call('submitEnrollmentRequest', body(closed.id), token)).toMatchObject({ ok: false, code: 'FAILED_PRECONDITION' });
    expect(await call('submitEnrollmentRequest', body(hidden.id), token)).toMatchObject({ ok: false, code: 'FAILED_PRECONDITION' });
    expect(await call('submitEnrollmentRequest', body(open_.id))).toMatchObject({ ok: false, code: 'UNAUTHENTICATED' });
    expect(await call('approveEnrollmentRequest', { requestId: first.data.requestId }, token), 'a student cannot accept their own request').toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
    const other = await createTeacher();
    expect(await call('approveEnrollmentRequest', { requestId: first.data.requestId }, await idToken(other.email)), 'another teacher cannot accept it').toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
  });

  test('3.4 the last seat cannot be sold twice', async () => {
    const teacher = await createTeacher({ published: true });
    const off = await createOffering(teacher, { seatsTotal: 1 });
    const ids = [];
    for (let i = 0; i < 2; i++) {
      const st = await createUser('student');
      ids.push((await call('submitEnrollmentRequest', { offeringId: off.id, studentName: `${PREFIX}طالب ${i}`, studentPhone: phone() }, await idToken(st.email))).data.requestId);
    }
    const token = await idToken(teacher.email);
    const res = await Promise.all(ids.map((requestId) => call('approveEnrollmentRequest', { requestId }, token)));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    expect((await db.doc(`public_offerings/${off.id}`).get()).data().seatsTaken).toBe(1);
  });

  test('3.5 invite path: one-time link attaches the account, then refuses anyone else and expires', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher);
    const tt = await idToken(teacher.email);
    const inv = await call('createStudentInviteLink', { studentId: student.id }, tt);
    expect(inv.ok, inv.message).toBe(true);
    const days = (Date.parse(inv.data.expiresAt) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);

    const page = await open('student', `/portal?invite=${inv.data.token}`);
    await expect(page).toHaveURL(/\/invite\?token=/);
    const acc = await accountSignUp(page);
    await page.getByRole('button', { name: 'تأكيد وربط الحساب' }).click();
    await expect(page.getByText('تم ربط حسابك بنجاح')).toBeVisible({ timeout: 30_000 });
    expect((await db.doc(`students/${student.id}`).get()).data().studentUid).toBe(acc.uid);

    const stranger = await createUser('stranger');
    expect(await call('redeemStudentInviteLink', { token: inv.data.token }, await idToken(stranger.email))).toMatchObject({ ok: false, code: 'FAILED_PRECONDITION' });
    const other = await createStudent(teacher);
    const inv2 = await call('createStudentInviteLink', { studentId: other.id }, tt);
    const linkDoc = (await db.collection('portal_magic_links').where('studentId', '==', other.id).get()).docs[0];
    await linkDoc.ref.update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    expect((await call('redeemStudentInviteLink', { token: inv2.data.token }, await idToken(stranger.email))).message).toContain('انتهت صلاحية');
    expect(await call('createStudentInviteLink', { studentId: other.id }, await idToken(stranger.email))).toMatchObject({ ok: false, code: 'PERMISSION_DENIED' });
  });

  test('3.6 passwordless portal login needs the right code AND the right phone', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher);
    const page = await open('student', '/portal');
    await portalLogin(page, student.joinCode, phone());
    await expect(page.getByRole('heading', { name: student.fullName })).toHaveCount(0);
    await expect(page.getByRole('alert').first()).toBeVisible();
    await portalLogin(page, student.joinCode, student.phone);
    await expect(page.getByRole('heading', { name: student.fullName })).toBeVisible({ timeout: 30_000 });
    expect((await call('lookupStudentPortal', { code: student.joinCode, phone: phone() })).ok).toBe(false);
  });
});
