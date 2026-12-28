// The screen review of 2026-12-27: sizes, dark mode, keyboard, lists that did not load, and search.
import { code, createAssistant, createOwner, createTeacher, db, poll, Timestamp, uniq } from '../support/backend.mjs';
import { PREFIX } from '../support/env.mjs';
import { expect, loginStaff, nav, test } from '../support/ui.mjs';

const PHONE = { viewport: { width: 360, height: 800 } };
const scheme = (page) => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
const sideways = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
/** Visible links and buttons a finger can miss, without the ones inside a sentence. */
const small = (page) => page.evaluate(() => [...document.querySelectorAll('a,button')].filter((e) => {
  const r = e.getBoundingClientRect();
  return r.width && r.height && getComputedStyle(e).visibility !== 'hidden' && !e.closest('p') && (r.width < 43.5 || r.height < 43.5);
}).map((e) => `${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30)} ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));

for (const [name, app, path] of [['teacher login', 'teacher', '/?login=1'], ['for teachers', 'teacher', '/for-teachers'], ['admin login', 'admin', '/'], ['student home', 'student', '/'], ['student code login', 'student', '/portal?tab=code']]) {
  test(`28.1 phone, ${name}: everything is big enough to touch and nothing scrolls sideways`, async ({ open }) => {
    const page = await open(app, path, PHONE);
    await expect(page.locator('button').first()).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState('networkidle').catch(() => undefined);
    expect(await small(page)).toEqual([]);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(page.consoleErrors).toEqual([]);
  });
}

test('28.2 the browser draws its own parts in the colours of the page', async ({ open }) => {
  for (const [app, path] of [['teacher', '/?login=1'], ['admin', '/']]) {
    const page = await open(app, path);
    await page.getByRole('button', { name: 'الوضع الداكن' }).click();
    expect(await scheme(page)).toBe('dark');
    await page.getByRole('button', { name: 'الوضع الفاتح' }).click();
    expect(await scheme(page)).toBe('light');
  }
});

test('28.3 phone: a long centre name fits the bar, and Escape closes the menu', async ({ open }) => {
  const teacher = await createTeacher();
  const ws = await db.collection('teacher_workspaces').where('ownerUid', '==', teacher.uid).get();
  await ws.docs[0].ref.update({ branding: { centerName: 'سنتر النور التعليمي للثانوية العامة' } });
  const page = await open('teacher', '/?login=1', PHONE);
  await loginStaff(page, teacher.email);
  const bar = page.locator('header div.rounded-full').filter({ visible: true }).first();
  await expect(bar).toContainText('سنتر النور', { timeout: 30_000 });
  expect(await bar.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'المزيد', exact: true }).click();
  const menu = page.getByRole('dialog', { name: 'القائمة' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
});

test('28.4 lists that did not load say so, and load again on demand', async ({ open }) => {
  const teacher = await createTeacher();
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await expect(page.getByText(/أهلاً، /).first()).toBeVisible({ timeout: 30_000 });
  const firestore = /127\.0\.0\.1:8086|localhost:8086/;
  await page.route(firestore, (r) => r.abort());
  await nav(page, 'الامتحانات والجدول');
  const alert = page.getByRole('alert').filter({ hasText: 'تعذر تحميل: ' });
  await expect(alert).toContainText('المذكرات والواجبات', { timeout: 90_000 });
  await expect(page.getByText('لا توجد مذكرات أو واجبات بعد.')).toHaveCount(0);
  await page.unroute(firestore);
  await expect(async () => {
    const retry = alert.getByRole('button', { name: 'إعادة المحاولة' });
    if (await retry.count()) await retry.click();
    await expect(page.getByText('لا توجد مذكرات أو واجبات بعد.')).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout: 90_000 });
  await expect(alert).toHaveCount(0, { timeout: 30_000 });
});

test('28.5 an assistant is stopped only after a confirmation, and started again at once', async ({ open }) => {
  const teacher = await createTeacher();
  const helper = await createAssistant(teacher, { assistantCode: code('AST') }); // every real assistant has a code, and the rules ask for it
  const active = async () => (await db.doc(`staff_access/${helper.uid}`).get()).data().active;
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, teacher.email);
  await nav(page, 'إدارة المساعدين');
  await page.getByRole('button', { name: 'نشط', exact: true }).click({ timeout: 30_000 });
  const ask = page.getByRole('dialog', { name: 'إيقاف حساب المساعد' });
  await ask.getByRole('button', { name: 'إلغاء' }).click();
  expect(await active()).toBe(true);
  await page.getByRole('button', { name: 'نشط', exact: true }).click();
  await ask.getByRole('button', { name: 'إيقاف الحساب' }).click();
  await poll(async () => (await active()) === false, { what: 'the assistant is stopped' });
  await page.getByRole('button', { name: 'موقوف', exact: true }).click({ timeout: 30_000 });
  await poll(async () => (await active()) === true, { what: 'the assistant works again' });
});

test('28.6 admin: search reads ي and ى as one letter, and an ad that cannot be switched says so', async ({ open }) => {
  const owner = await createOwner();
  const teacher = await createTeacher({ name: `${PREFIX}سلمى ${uniq()}` });
  const title = `${PREFIX}إعلان ${uniq()}`;
  const ad = await db.collection('platform_ads').add({ title, isActive: true, imageUrl: '', targetUrl: 'https://example.com', placement: 'ALL', impressions: 0, clicks: 0, createdAt: Timestamp.now(), updatedAt: Timestamp.now() });
  const admin = await open('admin', '/');
  await loginStaff(admin, owner.email);
  await admin.getByRole('button', { name: 'المدرسون والسناتر' }).first().click();
  await admin.getByLabel('ابحث عن مدرس أو سنتر أو كود').fill(teacher.name.replace('سلمى', 'سلمي'));
  await expect(admin.getByText(teacher.name).first()).toBeVisible({ timeout: 30_000 });
  await admin.getByLabel('ابحث عن مدرس أو سنتر أو كود').fill('');
  await admin.getByRole('button', { name: /الإعلانات/ }).first().click();
  const pause = admin.getByRole('button', { name: `إيقاف الحملة ${title} مؤقتاً` });
  await expect(pause).toBeVisible({ timeout: 30_000 });
  await ad.delete();
  await pause.click();
  await expect(admin.getByText(/تعذر إيقاف الإعلان/)).toBeVisible({ timeout: 30_000 });
});

test('28.7 the directory search reads ي and ى as one letter', async ({ open }) => {
  const teacher = await createTeacher({ name: `${PREFIX}سلمى ${uniq()}`, published: true });
  const page = await open('student', '/explore');
  await page.getByPlaceholder(/ابحث/).first().fill(teacher.name.replace('سلمى', 'سلمي'));
  await expect(page.getByText(teacher.name).first()).toBeVisible({ timeout: 30_000 });
});
