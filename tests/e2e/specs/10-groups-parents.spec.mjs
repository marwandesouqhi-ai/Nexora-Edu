import { attendancePath, call, createStudent, createTeacher, createUser, dayKey, db, FieldValue, groupId, idToken, monthKey, poll, rules, uniq } from '../support/backend.mjs';
import { ref, recordsOf, good, waitCharge, teacherPage, openStudent, sentInvite, link, card, tab } from '../support/enrollment.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { accountSignUp, expect, test } from '../support/ui.mjs';

test.describe('10. Groups and parents', () => {
  test.describe.configure({ timeout: 240_000 });

  test('E + F. three groups under one teacher keep one fee of 500, then a paid student is moved with no new receipt', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher, { group: 'السبت', fee: 500 });
    await waitCharge(s);
    const charges = async () => (await db.collection('subscriptions').where('studentId', '==', s.id).get()).docs.map((d) => [d.id, d.data().amount, d.data().status, d.data().receiptNumber ?? null]);
    const page = await teacherPage(open, teacher);
    await openStudent(page, s);
    await page.getByRole('button', { name: 'المجموعات: إضافة أو نقل' }).click();
    const dialog = page.getByRole('dialog').filter({ hasText: 'مجموعات الطالب' });
    await dialog.getByLabel('المجموعة المضافة').fill('الثلاثاء');
    await expect(dialog.getByText('ثابت مهما كان عدد المجموعات')).toContainText('500');
    await expect(dialog.locator('input[type=number]'), 'no price to type for a group').toHaveCount(0);
    await dialog.getByRole('button', { name: 'إضافة للمجموعة' }).click();
    await poll(async () => (await ref(s).get()).data().groupNames?.length === 2, { timeout: 90_000, what: 'second group' });
    expect(await recordsOf(teacher), 'still one record').toHaveLength(1);
    const [sat, tue, thu] = ['السبت', 'الثلاثاء', 'الخميس'].map((g) => groupId(teacher.uid, g));
    const token = await idToken(teacher.email);
    good(await call('addStudentToGroup', { studentId: s.id, groupName: 'مراجعة' }, token));
    await new Promise((r) => setTimeout(r, 4000)); // the triggers have run: they must not add a charge either
    expect((await ref(s).get()).data().monthlyFee).toBe(500);
    expect(await charges()).toEqual([[`${s.id}_${monthKey()}`, 500, 'UNPAID', null]]);
    const { receiptNumber } = good(await call('payCharge', { studentId: s.id, monthKey: monthKey(), amount: 500, method: 'CASH' }, token));

    const old = attendancePath(s, dayKey(), 'السبت');
    await db.doc(old).set({ teacherId: teacher.uid, studentId: s.id, dateKey: dayKey(), status: 'PRESENT', groupName: 'السبت', groupId: sat, createdAt: FieldValue.serverTimestamp() });
    const grade = await db.collection('exam_results').add({ teacherId: teacher.uid, studentId: s.id, studentName: s.fullName, groupName: 'السبت', examTitle: 'قديم', score: 9, maxScore: 10, examDateLabel: dayKey(), createdAt: FieldValue.serverTimestamp() });

    if (!(await dialog.isVisible())) { await openStudent(page, s); await page.getByRole('button', { name: 'المجموعات: إضافة أو نقل' }).click(); }
    const row = dialog.getByRole('listitem').filter({ hasText: 'السبت' });
    await row.getByRole('button', { name: 'نقل', exact: true }).click();
    await row.getByLabel('النقل إلى مجموعة').fill('الخميس');
    await row.getByRole('button', { name: 'تأكيد النقل' }).click();
    await poll(async () => (await ref(s).get()).data().groupNames?.includes('الخميس'), { timeout: 90_000, what: 'transfer' });
    expect([...(await ref(s).get()).data().groupNames].sort()).toEqual(['الثلاثاء', 'الخميس', 'مراجعة'].sort());
    const member = async (g) => (await db.doc(`group_memberships/${s.id}_${g}`).get()).data()?.status;
    expect([await member(sat), await member(tue), await member(thu)]).toEqual(['ENDED', 'ACTIVE', 'ACTIVE']);
    expect((await db.doc(old).get()).data()).toMatchObject({ groupName: 'السبت', status: 'PRESENT' });
    expect((await grade.get()).data()).toMatchObject({ groupName: 'السبت', score: 9 });
    good(await call('removeStudentFromGroup', { studentId: s.id, groupId: tue }, token));
    await new Promise((r) => setTimeout(r, 4000));
    expect((await ref(s).get()).data()).toMatchObject({ groupNames: ['الخميس', 'مراجعة'], monthlyFee: 500 });
    expect(await charges(), 'still paid once, with the same receipt').toEqual([[`${s.id}_${monthKey()}`, 500, 'PAID', receiptNumber]]);
    expect((await db.collection('tuition_receipts').where('studentId', '==', s.id).get()).size).toBe(1);
  });

  test('G + H + J. a parent creates an account, links two children, sees both and can change nothing', async ({ open }) => {
    const [t1, t2] = [await createTeacher(), await createTeacher()];
    const ali = await createStudent(t1, { name: `${PREFIX}علي ${uniq()}`, group: 'السبت' });
    const mona = await createStudent(t2, { name: `${PREFIX}منى ${uniq()}`, group: 'الأحد' });
    const page = await teacherPage(open, t1);
    await openStudent(page, ali);
    const path = await sentInvite(page, 'دعوة ولي الأمر');
    const parent = await open('student', path);
    await expect(parent.getByRole('heading', { name: `متابعة ${ali.fullName}` })).toBeVisible({ timeout: 90_000 });
    const acc = await accountSignUp(parent);
    const confirm = parent.getByRole('button', { name: 'تأكيد إني ولي الأمر وربط الحساب' });
    await confirm.click();
    await expect(parent.getByText('تم ربط حسابك بنجاح')).toBeVisible({ timeout: 90_000 });
    expect((await ref(ali).get()).data().guardianUids).toEqual([acc.uid]);

    const { token } = good(await call('createGuardianInviteLink', { studentId: mona.id }, await idToken(t2.email)));
    await parent.goto(`${APPS.student}/invite?token=${token}`);
    await expect(parent.getByText('لا، ابن/بنت تاني')).toBeVisible({ timeout: 90_000 });
    await confirm.click();
    await expect(parent.getByText('تم ربط حسابك بنجاح')).toBeVisible({ timeout: 90_000 });
    for (const s of [ali, mona]) await poll(async () => (await db.doc(`student_dashboards/${s.id}`).get()).data()?.guardianUids?.includes(acc.uid), { timeout: 90_000, what: 'parent dashboards' });

    await parent.goto(`${APPS.student}/account`);
    await parent.getByRole('tab', { name: ali.fullName }).click({ timeout: 90_000 });
    await expect(card(parent, t1)).toContainText('السبت');
    await expect(card(parent, t2)).toHaveCount(0);
    await parent.getByRole('tab', { name: mona.fullName }).click();
    await expect(card(parent, t2)).toContainText('الأحد');
    for (const name of ['الحضور', 'الدرجات', 'الواجبات', 'الاشتراكات']) { await tab(parent, name); await expect(card(parent, t2)).toBeVisible(); }

    const pt = await idToken(acc.email);
    expect((await rules.get(`student_dashboards/${ali.id}`, pt)).status).toBe(200);
    for (const [p, change] of [[`student_dashboards/${ali.id}`, { studentName: 'x' }], [`subscriptions/${ali.id}_${monthKey()}`, { status: 'PAID' }], [`students/${ali.id}`, { monthlyFee: 1 }]]) expect((await rules.patch(p, change, pt)).status, p).toBe(403);
    expect((await call('payCharge', { studentId: ali.id, monthKey: monthKey(), amount: 300, method: 'CASH' }, pt)).ok).toBe(false);
  });

  test('H2. two teachers of the same child appear under one child when the parent says so', async () => {
    const [t1, t2] = [await createTeacher(), await createTeacher()];
    const parent = await createUser('parent');
    const [a, b] = [await createStudent(t1), await createStudent(t2)];
    const first = await link(t1, a, parent, true);
    const second = await link(t2, b, parent, true, first.childId);
    expect(second.childId).toBe(first.childId);
  });
});
