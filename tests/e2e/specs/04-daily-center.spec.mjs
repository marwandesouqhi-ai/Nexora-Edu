import { readFile } from 'node:fs/promises';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { attendancePath, call, createOffering, createOwner, createStudent, createTeacher, createUser, dayKey, db, FieldValue, groupId, idToken, monthKey, phone, poll, portalCard, rules, setSubscription, Timestamp, uniq } from '../support/backend.mjs';
import { PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, portalLogin, recordPayloads, test } from '../support/ui.mjs';

/** The smallest block that holds both this student's name and the given button. */
const rowOf = (page, name, button) => page.locator('div').filter({ hasText: name }).filter({ has: page.getByRole('button', button) }).last();

/** The portal card keys a day by date and group. */
const attendanceKey = (s) => attendancePath(s).slice(`attendance/${s.id}_`.length);

test.describe('4. Daily center operations', () => {
  test('4.1 attendance from the list (present, late, absent, excused) reaches student and parent', async ({ open }) => {
    const teacher = await createTeacher();
    const cases = [];
    for (const [label, status] of [['حاضر', 'PRESENT'], ['متأخر', 'LATE'], ['غائب', 'ABSENT'], ['بعذر', 'EXCUSED']]) cases.push({ label, status, s: await createStudent(teacher) });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'كشف الحضور السريع');
    const day = dayKey();
    for (const c of cases) {
      await rowOf(page, c.s.fullName, { name: 'بعذر', exact: true }).getByRole('button', { name: c.label, exact: true }).click();
      await poll(async () => (await db.doc(attendancePath(c.s, day)).get()).data()?.status === c.status, { what: `${c.status} saved` });
    }
    for (const c of cases) {
      await poll(async () => (await portalCard(c.s.joinCode, c.s.phone))?.attendance?.[attendanceKey(c.s)]?.status === c.status, { what: `student portal ${c.status}` });
      expect((await portalCard(c.s.guardianCode, c.s.guardianPhone)).attendance[attendanceKey(c.s)].status).toBe(c.status);
    }
    const session = (await db.doc(`attendance_sessions/${teacher.uid}_${day}`).get()).data();
    expect(Object.keys(session.entries)).toHaveLength(4);
  });

  test('4.2 QR card: the printed card scans, a repeat scan adds nothing, a foreign card is refused', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher);
    const foreign = await createStudent(await createTeacher());
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الطلاب والمجموعات');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTitle('تحميل بطاقة QR PNG').filter({ visible: true }).first().click()]);
    const png = PNG.sync.read(await readFile(await dl.path()));
    const payload = jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
    expect(payload, 'the downloaded card must decode').toMatch(/^FASLY_QR\|/);
    expect(payload).not.toContain(student.phone);

    await nav(page, 'كشف الحضور السريع');
    await page.getByRole('button', { name: 'قراءة QR بالكاميرا' }).click();
    const scan = async (text) => {
      await page.getByPlaceholder('أو الصق كود البطاقة هنا').fill(text);
      await page.getByRole('button', { name: 'تحقق' }).click();
    };
    await scan(payload);
    await expect(page.getByText(`تم تسجيل حضور ${student.fullName} بنجاح`)).toBeVisible();
    const first = (await db.doc(attendancePath(student)).get()).data();
    expect(first.status).toBe('PRESENT');
    await page.waitForTimeout(3500);
    await scan(payload);
    await expect(page.getByText(`حضور ${student.fullName} مسجّل بالفعل`)).toBeVisible();
    expect((await db.doc(attendancePath(student)).get()).data().checkOutTime ?? null).toBeNull();
    await scan(`FASLY_QR|v1|sid=${foreign.id}|tid=${foreign.teacherId}`);
    await expect(page.getByText(/مرفوض: هذا الطالب يتبع/)).toBeVisible();
    await scan('hello');
    await expect(page.getByText('صيغة QR غير صالحة لتطبيق NexoraEDU')).toBeVisible();
    expect((await db.collection('attendance').where('teacherId', '==', teacher.uid).get()).size).toBe(1);
  });

  test('4.3 a full payment after a discount shows on student and parent portals, and there is no partial amount to type', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher, { fee: 500 });
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الفلوس');
    const btn = { name: 'تسجيل الدفع' };
    await rowOf(page, student.fullName, btn).getByRole('button', btn).click();
    const dialog = page.getByRole('dialog', { name: 'تسجيل دفع اشتراك' });
    await expect(dialog.locator('input[type=number]'), 'no field for the paid amount').toHaveCount(0);
    await dialog.locator('#pay-discount').fill('100');
    await dialog.locator('#pay-discount-reason').fill('خصم أخوات');
    const portal = await open('student', '/portal');
    await portalLogin(portal, student.joinCode, student.phone);
    await expect(portal.getByText(/لم يُسدد بعد \(500/)).toBeVisible({ timeout: 30_000 });

    await dialog.getByRole('button', { name: /تأكيد استلام 400.*بالكامل/ }).click();
    const doc = db.doc(`subscriptions/${student.id}_${monthKey()}`);
    await poll(async () => (await doc.get()).data()?.status === 'PAID', { what: 'full payment' });
    expect((await doc.get()).data()).toMatchObject({ originalAmount: 500, discount: 100, amount: 400, paidAmount: 400 });
    await poll(async () => (await portalCard(student.guardianCode, student.guardianPhone))?.subs?.[monthKey()]?.status === 'PAID', { what: 'parent card paid' });
    const parent = await open('student', '/portal');
    await portalLogin(parent, student.guardianCode, student.guardianPhone);
    await expect(parent.getByText('مدفوع بالكامل')).toBeVisible({ timeout: 30_000 });
  });

  test('4.4 a paper-exam grade appears on the student card, and impossible grades are refused', async ({ open }) => {
    const teacher = await createTeacher();
    const student = await createStudent(teacher);
    const page = await open('teacher', '/?login=1');
    await loginStaff(page, teacher.email);
    await nav(page, 'الامتحانات والجدول');
    const title = `${PREFIX}ورقي ${uniq()}`;
    const form = page.locator('form').filter({ has: page.getByPlaceholder('اسم الامتحان') });
    await form.locator('select').first().selectOption({ label: student.fullName });
    await form.getByPlaceholder('اسم الامتحان').fill(title);
    await form.getByPlaceholder('الدرجة', { exact: true }).fill('60');
    await form.getByPlaceholder('100').fill('50');
    await form.getByRole('button', { name: 'رصد الدرجة' }).click();
    await expect(form.getByText('الدرجة يجب أن تكون بين 0 و 50.')).toBeVisible();
    await form.getByPlaceholder('الدرجة', { exact: true }).fill('45');
    await form.getByRole('button', { name: 'رصد الدرجة' }).click();
    await poll(async () => Object.values((await portalCard(student.joinCode, student.phone))?.exams ?? {}).some((e) => e.title === title && e.score === 45 && e.max === 50), { what: 'grade on card' });
    const portal = await open('student', '/portal');
    await portalLogin(portal, student.joinCode, student.phone);
    await expect(portal.getByText(title)).toBeVisible({ timeout: 30_000 });
  });
});

/** One student account (one UID, one QR) accepted by two teachers through the real request + approval functions. */
async function sharedStudent() {
  const account = await createUser('student');
  const token = await idToken(account.email);
  const fullName = `${PREFIX}طالب مشترك ${uniq()}`;
  const sides = [];
  for (const [key, paid] of [['A', 300], ['B', 0]]) {
    const teacher = await createTeacher({ published: true });
    const group = `${PREFIX}مجموعة ${key} ${uniq()}`;
    const off = await createOffering(teacher, { linkedGroupName: group });
    const studentPhone = phone();
    const req = await call('submitEnrollmentRequest', { offeringId: off.id, studentName: fullName, studentPhone, paymentMethod: 'CASH_AT_CENTER' }, token);
    expect(req.ok, req.message).toBe(true);
    const ok = await call('approveEnrollmentRequest', { requestId: req.data.requestId }, await idToken(teacher.email));
    expect(ok.ok, ok.message).toBe(true);
    const id = ok.data.studentId;
    const s = (await db.doc(`students/${id}`).get()).data();
    await setSubscription({ ...s, id }, paid);
    const examTitle = `${PREFIX}ورقي ${key} ${uniq()}`;
    await db.collection('exam_results').add({ teacherId: teacher.uid, studentId: id, studentName: fullName, groupName: group, studentUid: account.uid, guardianUid: null, examTitle,
      score: key === 'A' ? 41 : 17, maxScore: 50, examDateLabel: dayKey(), createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    sides.push({ key, teacher, group, id, examTitle, requestId: req.data.requestId, joinCode: s.joinCode, guardianCode: s.guardianCode, studentPhone });
  }
  return { account, token, fullName, A: sides[0], B: sides[1] };
}
/** Everything that identifies one teacher's file of the student. */
const marks = (side) => [side.teacher.uid, side.teacher.name, side.group, side.id, side.examTitle, side.joinCode, side.guardianCode];

test.describe('4b. One student, two teachers', () => {
  test('4.5 the same QR card scanned by each teacher shows only that teacher\'s group, payment, grade and attendance', async ({ open }) => {
    test.setTimeout(180_000);
    const { account, fullName, A, B } = await sharedStudent();
    expect(A.id).not.toBe(B.id);
    const cards = [];
    for (const [me, other, badge] of [[A, B, '^مدفوع$'], [B, A, '^غير مدفوع$']]) {
      const page = await open('teacher', '/?login=1');
      const seen = recordPayloads(page);
      await loginStaff(page, me.teacher.email);
      await nav(page, 'الطلاب والمجموعات');
      const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTitle('تحميل بطاقة QR PNG').filter({ visible: true }).first().click()]);
      const png = PNG.sync.read(await readFile(await dl.path()));
      cards.push(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data);
      await nav(page, 'كشف الحضور السريع');
      await page.getByRole('button', { name: 'قراءة QR بالكاميرا' }).click();
      await page.getByPlaceholder('أو الصق كود البطاقة هنا').fill(`FASLY_QR|v2|uid=${account.uid}`);
      await page.getByRole('button', { name: 'تحقق' }).click();
      await expect(page.getByText(`تم تسجيل حضور ${fullName} بنجاح`)).toBeVisible();
      expect((await db.doc(attendancePath({ id: me.id, teacherId: me.teacher.uid, groupName: me.group })).get()).data()).toMatchObject({ teacherId: me.teacher.uid, status: 'PRESENT', groupName: me.group });
      const session = (await db.doc(`attendance_sessions/${me.teacher.uid}_${dayKey()}`).get()).data();
      expect(Object.keys(session.entries)).toEqual([`${me.id}_${groupId(me.teacher.uid, me.group)}`]);
      if (me === A) expect((await db.doc(attendancePath({ id: B.id, teacherId: B.teacher.uid, groupName: B.group })).get()).exists, 'teacher A\'s scan must not mark attendance with teacher B').toBe(false);

      const screens = [];
      await page.goto(page.url().replace(/#.*$/, ''));
      await nav(page, 'كشف الحضور السريع');
      await expect(page.getByText(me.group).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
      screens.push(await page.locator('body').innerText());
      await nav(page, 'الفلوس');
      await expect(page.locator('main, body').last().getByText(new RegExp(badge)).first()).toBeVisible();
      screens.push(await page.locator('body').innerText());
      await nav(page, 'الامتحانات والجدول');
      await expect(page.getByText(me.examTitle).first()).toBeVisible({ timeout: 30_000 });
      screens.push(await page.locator('body').innerText());
      const text = screens.join('\n');
      const wire = (await seen.all()).map((e) => e.body).join('\n');
      expect(wire, 'the recorder must have caught the database traffic').toContain(me.group);
      for (const m of marks(other)) {
        expect(text, `teacher ${me.key} sees ${m} on screen`).not.toContain(m);
        expect(wire, `teacher ${me.key} was sent ${m}`).not.toContain(m);
      }
    }
    expect(cards[0], 'both teachers print the same card').toBe(`FASLY_QR|v2|uid=${account.uid}`);
    expect(cards[1]).toBe(cards[0]);
  });

  test('4.6 the database and the functions keep the two files apart', async () => {
    const { account, token, A, B } = await sharedStudent();
    const day = dayKey();
    for (const s of [A, B]) await db.doc(`attendance/${s.id}_${day}`).set({ teacherId: s.teacher.uid, studentId: s.id, studentUid: account.uid, dateKey: day, status: 'PRESENT', groupName: s.group });
    for (const [me, other] of [[A, B], [B, A]]) {
      const t = await idToken(me.teacher.email);
      for (const p of [`students/${other.id}`, `subscriptions/${other.id}_${monthKey()}`, `attendance/${other.id}_${day}`, `enrollment_requests/${other.requestId}`]) {
        const r = await rules.get(p, t);
        expect(r.status, `teacher ${me.key} reads ${p}`).toBe(403);
      }
      // the tempting query: "everything of this student account", across teachers
      for (const c of ['students', 'subscriptions', 'attendance', 'exam_results']) {
        expect((await rules.query(c, [['studentUid', account.uid]], t)).status, `teacher ${me.key} lists ${c} by account`).toBe(403);
        const own = await rules.query(c, [['teacherId', me.teacher.uid]], t);
        expect(own.status, c).toBe(200);
        for (const m of marks(other)) expect(own.body, c).not.toContain(m);
      }
      expect((await rules.patch(`attendance/${other.id}_${day}`, { status: 'ABSENT' }, t)).status, 'change the other attendance').toBe(403);
      expect((await rules.patch(`subscriptions/${other.id}_${monthKey()}`, { paidAmount: 1 }, t)).status, 'change the other payment').toBe(403);
      expect((await call('createParentMagicLink', { studentId: other.id }, t)).ok, 'parent link for the other file').toBe(false);
      const card = await poll(async () => { const r = await portalCard(me.joinCode, me.studentPhone); return r && Object.keys(r.exams ?? {}).length ? r : null; }, { every: 6000, timeout: 45_000, what: 'portal card' });
      for (const m of marks(other)) expect(JSON.stringify(card), 'portal card').not.toContain(m);
      const lessons = await call('listStudentExams', { useSession: true, studentId: me.id, teacherId: me.teacher.uid, code: me.joinCode }, token);
      expect(lessons.ok, lessons.message).toBe(true);
      for (const m of marks(other)) expect(lessons.raw).not.toContain(m);
    }
  });

  test('4.7 billing counts the shared student once for EACH teacher', async ({ open }) => {
    const { A, B } = await sharedStudent();
    const extra = await createStudent(A.teacher);
    const day = dayKey();
    // B's file is unpaid, so there it is the attendance that makes the student active
    for (const [t, id] of [[A.teacher, A.id], [A.teacher, extra.id], [B.teacher, B.id]]) await db.doc(`attendance/${id}_${day}`).set({ teacherId: t.uid, studentId: id, dateKey: day, status: 'PRESENT' });
    for (const t of [A.teacher, B.teacher]) await db.doc(`teacher_workspaces/${t.workspaceCode}`).update({ createdAt: Timestamp.fromMillis(Date.now() - 120 * 86_400_000) });
    const owner = await createOwner();
    const page = await open('admin', '/');
    await loginStaff(page, owner.email);
    await page.getByRole('button', { name: 'مستحقات المدرسين' }).first().click();
    await page.getByRole('button', { name: /^(احسب|إعادة الحساب)$/ }).click();
    const cells = async (t) => (await page.locator('tr').filter({ hasText: t.name }).locator('td').allInnerTexts()).slice(1).map((x) => Number(x.replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9]/g, '')));
    await expect.poll(() => cells(A.teacher), { timeout: 30_000 }).toEqual([2, 20]);
    expect(await cells(B.teacher)).toEqual([1, 10]);
    // directory commission: one unpaid commission per enrollment, never merged by account
    for (const s of [A, B]) expect((await db.doc(`enrollment_requests/${s.requestId}`).get()).data()).toMatchObject({ teacherId: s.teacher.uid, status: 'APPROVED', platformFee: 10, commissionStatus: 'UNPAID' });
  });
});
