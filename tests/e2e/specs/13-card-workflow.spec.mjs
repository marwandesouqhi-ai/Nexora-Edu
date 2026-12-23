import { mkdirSync } from 'node:fs';
import { copyFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { attendancePath, call, createStudent, createTeacher, createUser, dayKey, db, FieldValue, idToken, monthKey, phone, poll, uniq } from '../support/backend.mjs';
import { chargeRef, good, link, openStudent, recordsOf, ref, signedIn, teacherPage, waitCharge } from '../support/enrollment.mjs';
import { APPS, PREFIX } from '../support/env.mjs';
import { cardFace, expect, nav, test } from '../support/ui.mjs';

const shots = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../reports/card');
mkdirSync(shots, { recursive: true });
const cardOf = (s) => poll(async () => (await ref(s).get()).data()?.cardId, { timeout: 90_000, what: 'the card number' });
const decode = (png) => jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
/** pixels per metre written inside the PNG, which is what a printing program uses for the real size */
const density = (buf) => { const at = buf.indexOf('pHYs'); return at < 0 ? 0 : buf.readUInt32BE(at + 4); };
async function scan(page, text) {
  await page.getByPlaceholder('أو الصق كود البطاقة هنا').fill(text);
  await page.getByRole('button', { name: 'تحقق' }).click();
}

test.describe('13. One card and the daily work', () => {
  test.describe.configure({ timeout: 240_000 });

  test('K, L, M. both faces download at card size, the QR reads, and printing uses 85.6 x 54 mm', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher);
    await ref(s).update({ fullName: 'عبدالرحمن محمد عبدالفتاح إبراهيم السيد عبدالمنعم', gradeLevel: 'الصف الثالث الثانوي علمي رياضة' });
    const number = await cardOf(s);
    const page = await teacherPage(open, teacher);
    await page.reload();
    const front = await cardFace(page, 'الوجه');
    const back = await cardFace(page, 'الظهر');
    expect(front.name).toContain('Front');
    expect(back.name).toContain('Back');
    for (const [file, side] of [[front, 'front'], [back, 'back']]) {
      const buf = await readFile(file.path);
      const png = PNG.sync.read(buf);
      expect(png.width / png.height).toBeCloseTo(85.6 / 54, 2);
      expect(png.width, '300 DPI or better').toBeGreaterThanOrEqual(1011);
      const mm = (png.width / density(buf)) * 1000;
      expect(Math.abs(mm - 85.6), `printed width is ${mm} mm`).toBeLessThan(0.3);
      if (side === 'front') expect(decode(png)).toBe(number);
      await copyFile(file.path, path.join(shots, `${side}.png`));
    }
    // the print window would block the browser, so keep the page it was about to print instead
    await page.evaluate(() => {
      window.__html = '';
      const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
      Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', { ...d, get() { const w = d.get.call(this); if (w) w.print = () => { window.__html = w.document.documentElement.outerHTML; }; return w; } });
    });
    await page.getByRole('button', { name: /^بطاقة / }).filter({ visible: true }).first().click();
    const dialog = page.getByRole('dialog', { name: /^بطاقة / });
    await dialog.screenshot({ path: path.join(shots, 'modal-desktop.png') });
    await dialog.getByRole('button', { name: 'طابعة كروت' }).click();
    const html = await poll(() => page.evaluate(() => window.__html), { what: 'the print page' });
    expect(html).toContain('85.6mm');
    expect(html).toContain('54mm');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(shots, 'modal-mobile.png') });
  });

  test('one card with eleven teachers, all shown to the student', async ({ open }) => {
    const account = await createUser('student');
    const sides = [];
    for (let i = 0; i < 11; i++) {
      const teacher = await createTeacher();
      const s = await createStudent(teacher, { fee: 300 + i });
      await link(teacher, s, account);
      sides.push({ teacher, s });
    }
    const first = await cardOf(sides[0].s);
    await poll(async () => (await Promise.all(sides.map((x) => ref(x.s).get()))).every((d) => d.data().cardId === first), { timeout: 120_000, what: 'one number on all eleven records' });
    const student = await signedIn(open, account);
    for (const x of sides) await expect(student.getByText(x.teacher.name).first()).toBeVisible({ timeout: 90_000 });
    await expect(student.getByRole('region', { name: 'بطاقة حضور الطالب' })).toHaveCount(1);
    await expect(student.getByText('بطاقة واحدة لكل المدرسين (11)')).toBeVisible();
    await student.screenshot({ path: path.join(shots, 'student-home.png'), fullPage: true });
  });

  test('stopping with one teacher keeps this month\'s charge, and the same card still works with the other', async ({ open }) => {
    const account = await createUser('student');
    const [a, b] = [{ teacher: await createTeacher() }, { teacher: await createTeacher() }];
    for (const x of [a, b]) { x.s = await createStudent(x.teacher, { fee: 300 }); await link(x.teacher, x.s, account); }
    const first = await cardOf(a.s);
    await poll(async () => (await ref(b.s).get()).data().cardId === first, { timeout: 90_000, what: 'the same number with both' });
    await waitCharge(a.s);
    const page = await teacherPage(open, a.teacher);
    await openStudent(page, a.s);
    await page.getByRole('button', { name: 'إيقاف الطالب (ساب المدرس)' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('alertdialog').or(page.getByRole('dialog')).filter({ hasText: 'اشتراك الشهر الحالي بيفضل زي ما هو' })).toBeVisible();
    await page.getByRole('button', { name: 'إيقاف الطالب', exact: true }).last().click();
    await poll(async () => (await ref(a.s).get()).data().status === 'INACTIVE', { timeout: 60_000, what: 'stopped' });
    expect((await chargeRef(a.s).get()).data()).toMatchObject({ status: 'UNPAID', amount: 300 });
    await page.goto(`${APPS.teacher}/attendance`);
    await page.getByRole('button', { name: 'قراءة QR بالكاميرا' }).click();
    await scan(page, first);
    await expect(page.getByText(/موقوف عندك/)).toBeVisible();

    const other = await teacherPage(open, b.teacher);
    await other.goto(`${APPS.teacher}/attendance`);
    await other.getByRole('button', { name: 'قراءة QR بالكاميرا' }).click();
    await scan(other, first);
    await expect(other.getByText(`تم تسجيل حضور ${b.s.fullName} بنجاح`)).toBeVisible();
    expect((await db.doc(attendancePath(b.s)).get()).data().status).toBe('PRESENT');
  });

  test('import preview tells new, known, stopped and possible duplicates apart, and adds no second file or charge', async ({ open }) => {
    const teacher = await createTeacher();
    const known = await createStudent(teacher, { group: 'السبت' });
    await waitCharge(known);
    const page = await teacherPage(open, teacher);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('الطلاب');
    ws.addRow(['اسم الطالب', 'الصف', 'المجموعة', 'هاتف الطالب', 'هاتف ولي الأمر', 'المصروفات الشهرية', 'ملاحظات']);
    const fresh = `${PREFIX}جديد ${uniq()}`;
    ws.addRow([fresh, 'تالتة ثانوي', 'السبت', phone(), phone(), 300, '']);
    ws.addRow([known.fullName, 'تالتة ثانوي', 'الأحد', known.phone, known.guardianPhone, 300, '']);
    ws.addRow([known.fullName, 'تالتة ثانوي', 'السبت', phone(), phone(), 300, '']);
    await page.getByRole('button', { name: 'استيراد من Excel' }).click();
    const dialog = page.getByRole('dialog', { name: 'استيراد الطلاب من Excel' });
    await dialog.locator('input[type=file]').setInputFiles({ name: 's.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(await wb.xlsx.writeBuffer()) });
    await expect(dialog.getByText('جديد: 1')).toBeVisible();
    await expect(dialog.getByText('موجود: هيتضاف للمجموعة: 1')).toBeVisible();
    await expect(dialog.getByText('احتمال تكرار: 1')).toBeVisible();
    await dialog.screenshot({ path: path.join(shots, 'import-preview.png') });
    await dialog.getByRole('button', { name: 'إضافة 2 طالب' }).click();
    await expect(dialog.getByText(/تمت إضافة 1 طالب، و1 اتضافوا/)).toBeVisible({ timeout: 60_000 });
    await expect(dialog.getByRole('button', { name: /طباعة بطاقاتهم كلها/ })).toBeVisible();
    const list = await recordsOf(teacher);
    expect(list).toHaveLength(2);
    expect(list.find((x) => x.id === known.id).groupNames.sort()).toEqual(['الأحد', 'السبت']);
    expect((await db.collection('subscriptions').where('studentId', '==', known.id).get()).size).toBe(1);
  });

  test('a known student joins another group from "add student" without a new file', async ({ open }) => {
    const teacher = await createTeacher();
    const s = await createStudent(teacher);
    const page = await teacherPage(open, teacher);
    await page.getByRole('button', { name: 'إضافة طالب جديد' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'إضافة طالب', exact: true });
    await dialog.getByRole('button', { name: /^طالب موجود عندي/ }).click();
    await dialog.getByRole('searchbox').fill(s.fullName);
    await dialog.getByRole('button', { name: new RegExp(s.fullName) }).click();
    await expect(page.getByRole('dialog').filter({ hasText: s.groupName }).last()).toBeVisible();
    await expect(page.locator('#stu-field-fullName')).toHaveCount(0);
  });

  test('today: the class shows on the dashboard and the attendance page, a cancelled class reaches the student, and money and activity are listed', async ({ open }) => {
    const teacher = await createTeacher();
    const account = await createUser('student');
    const s = await createStudent(teacher, { fee: 500 });
    await waitCharge(s);
    await link(teacher, s, account);
    const token = await idToken(teacher.email);
    const day = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][new Date(`${dayKey()}T12:00:00Z`).getUTCDay()];
    const slot = await db.collection('class_schedules').add({ teacherId: teacher.uid, groupName: s.groupName, dayOfWeek: day, startTime: '11:50 م', endTime: '11:58 م', location: 'قاعة 1', createdAt: FieldValue.serverTimestamp() });
    good(await call('payCharge', { studentId: s.id, monthKey: monthKey(), amount: 500, method: 'CASH' }, token));

    const page = await teacherPage(open, teacher);
    await nav(page, 'لوحة التحكم').catch(() => undefined);
    await page.goto(`${APPS.teacher}/dashboard`);
    const classes = page.getByRole('region', { name: 'حصص اليوم' });
    await expect(classes).toContainText(s.groupName, { timeout: 30_000 });
    await expect(page.getByRole('region', { name: 'تحصيل اليوم' })).toContainText('500', { timeout: 30_000 });
    await page.screenshot({ path: path.join(shots, 'dashboard-desktop.png'), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: path.join(shots, 'dashboard-mobile.png'), fullPage: true });
    await page.setViewportSize({ width: 1440, height: 950 });
    await classes.getByRole('button', { name: new RegExp(s.groupName) }).click();
    await expect(page.getByRole('group', { name: 'حصص اليوم' })).toContainText('لسه ما اتسجلتش');
    await page.screenshot({ path: path.join(shots, 'attendance.png') });

    good(await call('cancelSession', { teacherId: teacher.uid, scheduleId: slot.id, dateKey: dayKey(), note: 'المدرس تعبان' }, token));
    const student = await signedIn(open, account);
    await expect(student.getByRole('region', { name: 'حصص النهارده' })).toContainText('اتلغت', { timeout: 90_000 });
    await expect(student.getByRole('region', { name: 'آخر الأخبار' })).toContainText('اتلغت حصة');
    await student.getByRole('region', { name: 'آخر الأخبار' }).getByRole('button', { name: 'إخفاء' }).click();
    await expect(student.getByText('اتلغت حصة')).toHaveCount(0);

    await page.goto(`${APPS.teacher}/subscriptions?filter=today`);
    await expect(page.getByRole('region', { name: 'كشف تحصيل اليوم' })).toContainText(s.fullName, { timeout: 30_000 });
    await page.screenshot({ path: path.join(shots, 'collection.png') });
    await page.goto(`${APPS.teacher}/activity`);
    await expect(page.getByText(s.fullName).first()).toBeVisible({ timeout: 60_000 });
    await page.screenshot({ path: path.join(shots, 'activity.png') });
  });
});
