import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getStorage } from 'firebase-admin/storage';
import { auth, call, code, createUser, db, FieldValue, idToken, poll, rules, runJob, uniq } from '../support/backend.mjs';
import { chargeRef, signedIn, tab } from '../support/enrollment.mjs';
import { APPS, PROJECT_ID as PROJECT } from '../support/env.mjs';
import { paidLesson, setup } from '../support/direct-pay.mjs';
import { accountSignIn, expect, loginStaff, nav, test } from '../support/ui.mjs';

const files = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'support', 'files');
const JPG = path.join(files, 'receipt.jpg'); // 900x1600 with EXIF inside (maker SECRETPHONE)
const HEIC = path.join(files, 'receipt.heic');
const HOUR = 3_600_000;
const bucket = getStorage().bucket(`${PROJECT}.appspot.com`);

const receiptsOf = async (s) => (await db.collection('manual_payments').where('studentId', '==', s.id).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
const enter = async (s, account, lessonId) => call('getLessonAccess', { useSession: true, studentId: s.id, teacherId: s.teacherId, lessonId }, await idToken(account.email));
/** Fills and sends the receipt from the student's page. */
async function sendReceipt(page, { file = JPG, reference, button = 'ادفع' }) {
  await tab(page, 'الاشتراكات');
  await page.getByRole('button', { name: button, exact: true }).click({ timeout: 60_000 });
  const d = page.getByRole('dialog', { name: /دفع اشتراك/ });
  await d.getByRole('radio', { name: /فودافون كاش/ }).check();
  await d.getByLabel('رقم العملية').fill(reference);
  await d.getByLabel('صورة الإيصال').first().setInputFiles(file);
  await expect(d.getByAltText('معاينة الإيصال')).toBeVisible({ timeout: 60_000 });
  await d.getByRole('button', { name: 'إرسال الإيصال للمراجعة' }).click();
  await expect(d.getByText('إيصالك وصل للمدرس')).toBeVisible({ timeout: 60_000 });
  await d.getByRole('button', { name: 'تمام' }).click();
}

test.describe('19. Paying the teacher directly', () => {
  test.describe.configure({ timeout: 300_000 });

  test('19.1 methods, receipt picture, access at once, then accepted', async ({ open }) => {
    const { teacher, account, s } = await setup({ methods: false });
    const lesson = await paidLesson(teacher);
    const desk = await open('teacher', '/?login=1');
    await loginStaff(desk, teacher.email);
    await test.step('the teacher adds the ways to pay', async () => {
      await nav(desk, 'المدفوعات');
      await desk.getByRole('tab', { name: 'طرق استلام الدفع' }).click();
      await desk.getByRole('button', { name: 'حفظ', exact: true }).click({ timeout: 30_000 });
      await expect(desk.getByRole('alert')).toContainText('طريقة استلام واحدة على الأقل');
      await desk.getByRole('button', { name: 'إضافة محفظة' }).click();
      await desk.getByLabel('رقم المحفظة 1').fill('0123');
      await desk.getByRole('button', { name: 'حفظ', exact: true }).click();
      await expect(desk.getByRole('alert')).toContainText('11 رقم');
      await desk.getByLabel('رقم المحفظة 1').fill('01012345678');
      await desk.getByLabel('اسم صاحب المحفظة 1').fill('أحمد سامي');
      await desk.getByLabel(/سعر الاشتراك الشهري/).fill('300');
      await desk.getByRole('button', { name: 'حفظ', exact: true }).click();
      await expect(desk.getByText('تم حفظ طرق استلام الدفع')).toBeVisible({ timeout: 60_000 });
      expect((await db.doc(`teacher_payment_settings/${teacher.uid}`).get()).data()).toMatchObject({ monthlyPrice: 300, reviewWindowHours: 48, wallets: [{ provider: 'VODAFONE_CASH', number: '01012345678' }] });
    });
    expect((await enter(s, account, lesson.id)).message).toContain('SUBSCRIPTION_REQUIRED');

    const page = await signedIn(open, account);
    await test.step('a PDF is refused in Arabic', async () => {
      await tab(page, 'الاشتراكات');
      await page.getByRole('button', { name: 'ادفع', exact: true }).click({ timeout: 60_000 });
      const d = page.getByRole('dialog', { name: /دفع اشتراك/ });
      await d.getByLabel('صورة الإيصال').first().setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('%PDF-1.7 not a picture at all') });
      await expect(d.getByRole('alert')).toContainText('مش صورة مقبولة');
      await d.getByRole('button', { name: 'إغلاق' }).click();
    });
    await sendReceipt(page, { reference: `REF ${uniq()}` });
    const [p] = await receiptsOf(s);
    expect(p).toMatchObject({ status: 'pending_review', amount: 300, method: 'VODAFONE_CASH', teacherId: teacher.uid });
    const [stored] = await bucket.file(p.receiptPath).download();
    expect(stored.toString('latin1', 0, 4) + stored.toString('latin1', 8, 12)).toBe('RIFFWEBP');
    expect(stored.length).toBeLessThan(300 * 1024);
    expect(readFileSync(JPG).includes('SECRETPHONE'), 'the original carries the phone maker').toBe(true);
    expect(stored.includes('SECRETPHONE') || stored.includes('EXIF')).toBe(false);
    await expect(page.getByText('دفعتك قيد المراجعة')).toBeVisible({ timeout: 60_000 });
    expect((await enter(s, account, lesson.id)).ok, 'access before the teacher answers').toBe(true);
    expect((await db.collection('mail').get()).docs.filter((x) => JSON.stringify(x.data()).includes(s.fullName)).length, 'no names in mail').toBe(0);

    await test.step('the teacher sees and accepts it', async () => {
      await desk.reload();
      const item = desk.locator('aside').getByRole('button', { name: 'مراجعة المدفوعات' });
      await expect(item).toContainText('1', { timeout: 60_000 });
      await item.click();
      const card = desk.getByRole('listitem').filter({ hasText: s.fullName });
      await expect(card).toContainText(p.reference, { timeout: 30_000 });
      await card.getByRole('button', { name: 'تكبير صورة الإيصال' }).click({ timeout: 30_000 });
      await expect(desk.getByAltText('إيصال التحويل بالحجم الكامل')).toBeVisible();
      await desk.getByRole('button', { name: 'إغلاق الصورة' }).click();
      await card.getByRole('button', { name: 'قبول' }).click();
      await expect(desk.getByText('تم قبول الإيصال وتسجيل الدفعة')).toBeVisible({ timeout: 60_000 });
    });
    expect((await chargeRef(s).get()).data()).toMatchObject({ status: 'PAID', paymentMethod: 'WALLET' });
    await poll(async () => Object.values((await db.doc(`student_dashboards/${s.id}`).get()).data().charges)[0].status === 'PAID', { timeout: 60_000, what: 'the student page' });
    await page.getByRole('button', { name: 'تحديث البيانات' }).click();
    await expect(page.getByText('دفعتك قيد المراجعة')).toHaveCount(0, { timeout: 30_000 });
    expect(page.consoleErrors).toEqual([]);
  });

  test('19.2 rejected with a reason, sent again, reminded, confirmed by time, then rejected later', async ({ open }) => {
    const { teacher, account, s } = await setup();
    const lesson = await paidLesson(teacher);
    const page = await signedIn(open, account);
    const reference = `AB${uniq()}`;
    await sendReceipt(page, { reference });
    const desk = await open('teacher', '/?login=1');
    await loginStaff(desk, teacher.email);
    await desk.goto(`${APPS.teacher}/payment-review`);
    const reject = async (reason) => {
      const card = desk.getByRole('listitem').filter({ hasText: s.fullName }).first();
      await card.getByRole('button', { name: 'رفض', exact: true }).click({ timeout: 60_000 });
      const d = desk.getByRole('dialog', { name: /رفض إيصال/ });
      await expect(d.getByRole('button', { name: 'رفض الإيصال' }), 'a reason is required').toBeDisabled();
      await d.getByLabel(reason).check();
      await d.getByRole('button', { name: 'رفض الإيصال' }).click();
      await expect(d).toHaveCount(0, { timeout: 60_000 });
    };
    await reject('المبلغ لم يصل');
    expect((await enter(s, account, lesson.id)).message).toContain('SUBSCRIPTION_REQUIRED');
    await poll(async () => Object.values((await db.doc(`student_dashboards/${s.id}`).get()).data().charges)[0].review?.status === 'rejected', { timeout: 60_000, what: 'the reason on the student page' });
    await page.getByRole('button', { name: 'تحديث البيانات' }).click();
    await expect(page.getByText(/الإيصال مرفوض: المبلغ لم يصل/)).toBeVisible({ timeout: 30_000 });
    await sendReceipt(page, { reference, button: 'إيصال جديد' });
    expect((await enter(s, account, lesson.id)).ok).toBe(true);

    const waiting = (await receiptsOf(s)).find((p) => p.status === 'pending_review');
    expect(waiting).toMatchObject({ imageReused: true, afterRejection: true });
    runJob('manualPayments', 'manualPaymentsTick', Date.now() + 13 * HOUR);
    runJob('manualPayments', 'manualPaymentsTick', Date.now() + 14 * HOUR);
    const notes = async () => (await db.collection('staff_notifications').where('teacherId', '==', teacher.uid).get()).docs.map((d) => d.data().title);
    expect((await notes()).filter((t) => t === 'إيصالات مستنية مراجعتك')).toHaveLength(1);
    runJob('manualPayments', 'manualPaymentsTick', Date.now() + 49 * HOUR);
    expect((await db.doc(`manual_payments/${waiting.id}`).get()).data()).toMatchObject({ status: 'auto_confirmed', needsReview: true });
    expect((await chargeRef(s).get()).data().status).toBe('PAID');
    expect((await enter(s, account, lesson.id)).ok).toBe(true);
    await desk.reload();
    await expect(desk.getByText('تأكدت تلقائيًا - راجعها')).toBeVisible({ timeout: 60_000 });
    await reject('إيصال قديم أو مستخدم من قبل');
    expect((await chargeRef(s).get()).data().status).toBe('UNPAID');
    expect((await enter(s, account, lesson.id)).ok).toBe(false);
    const events = (await db.collection(`manual_payments/${waiting.id}/events`).orderBy('at').get()).docs.map((d) => d.data().to);
    expect(events).toEqual(['pending_review', 'auto_confirmed', 'rejected']);
  });

  test('19.3 an iPhone picture, and a browser that cannot write WebP', async ({ open }) => {
    const a = await setup();
    const page = await signedIn(open, a.account);
    await sendReceipt(page, { file: HEIC, reference: `HE${uniq()}` });
    const b = await setup();
    const safari = await open('student', '/');
    await safari.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob = function (done, _type, q) { return real.call(this, done, 'image/png', q); };
    });
    await safari.goto(`${APPS.student}/account`);
    await accountSignIn(safari, b.account.email);
    await sendReceipt(safari, { reference: `SA${uniq()}` });
    for (const { s } of [a, b]) {
      const [p] = await receiptsOf(s);
      const [stored] = await bucket.file(p.receiptPath).download();
      expect(stored.toString('latin1', 8, 12)).toBe('WEBP');
      expect(stored.length).toBeLessThan(300 * 1024);
      expect(stored.length, 'a real picture, not an empty one').toBeGreaterThan(3000);
      expect(stored.includes('SECRETPHONE')).toBe(false);
    }
  });

  test('19.4 the screen and the server open only for an assistant with the permission', async ({ open }) => {
    const { teacher, account, s } = await setup();
    const page = await signedIn(open, account);
    await sendReceipt(page, { reference: `AS${uniq()}` });
    const [p] = await receiptsOf(s);
    const helper = await createUser('assistant');
    const staff = db.doc(`staff_access/${helper.uid}`);
    await staff.set({ assistantUid: helper.uid, teacherId: teacher.uid, teacherName: teacher.name, assistantName: 'مساعد', assistantEmail: helper.email, assistantCode: code('AST'), active: true, canScanQr: true, canManageStudents: true, canManageSubscriptions: true, canSendGroupMessages: false, canManageExams: false, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await db.doc(`users/${helper.uid}`).set({ userId: helper.uid, displayName: 'مساعد', accountMode: 'ASSISTANT', webPortalAllowed: true, assignedTeacherId: teacher.uid, assignedTeacherName: teacher.name, createdAt: FieldValue.serverTimestamp() });
    expect((await call('reviewManualPayment', { paymentId: p.id, action: 'CONFIRM' }, await idToken(helper.email))).code).toBe('PERMISSION_DENIED');
    expect((await rules.get(`manual_payments/${p.id}`, await idToken(helper.email))).status).toBe(403);
    const desk = await open('teacher', '/?login=1');
    await loginStaff(desk, helper.email);
    await expect(desk.locator('aside').getByRole('button', { name: 'المدفوعات' })).toBeVisible({ timeout: 60_000 });
    await expect(desk.locator('aside').getByRole('button', { name: 'مراجعة المدفوعات' })).toHaveCount(0);

    await test.step('the teacher turns the permission on from the screen', async () => {
      const own = await open('teacher', '/?login=1');
      await loginStaff(own, teacher.email);
      await nav(own, 'إدارة المساعدين');
      await own.locator('main').getByRole('button', { name: 'مراجعة المدفوعات', pressed: false }).click({ timeout: 30_000 });
      await poll(async () => (await staff.get()).data().canReviewPayments === true, { timeout: 30_000, what: 'the stored permission' });
    });
    await poll(async () => (await auth.getUser(helper.uid)).customClaims?.staffPayments === true, { timeout: 60_000, what: 'the sign-in right' });
    const again = await open('teacher', '/?login=1');
    await loginStaff(again, helper.email);
    await again.locator('aside').getByRole('button', { name: 'مراجعة المدفوعات' }).click({ timeout: 60_000 });
    const card = again.getByRole('listitem').filter({ hasText: s.fullName });
    await expect(card.getByAltText('إيصال التحويل')).toBeVisible({ timeout: 60_000 });
    await card.getByRole('button', { name: 'قبول' }).click();
    await expect(again.getByText('تم قبول الإيصال وتسجيل الدفعة')).toBeVisible({ timeout: 60_000 });
    expect((await db.doc(`manual_payments/${p.id}`).get()).data()).toMatchObject({ status: 'confirmed', reviewedByRole: 'ASSISTANT', reviewedBy: helper.uid });
  });
});
