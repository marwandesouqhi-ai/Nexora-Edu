import { test as base, expect } from '@playwright/test';
import { auth, emailLink, uniq } from './backend.mjs';
import { APPS, PASSWORD, PREFIX } from './env.mjs';

const LOCAL = new Set(['localhost', '127.0.0.1']);

/** Every page is boxed in: nothing outside this machine is reachable, and the Google usage report is never requested. */
export async function sandbox(context) {
  await context.route((url) => /^https?:$/.test(url.protocol) && (!LOCAL.has(url.hostname) || url.pathname.endsWith('/platformUsage')), (r) => r.abort());
}

/** Runs in the page: Firestore keeps its responses open, so Playwright never sees their body. Report each piece as it arrives. */
function tapStreams() {
  const wanted = (u) => /google\.firestore|:8086\//.test(String(u));
  const send = (url, text) => { if (text) void window.__e2eWire(String(url), text).catch(() => undefined); };
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    if (wanted(url)) {
      let at = 0;
      const read = () => { try { const t = this.responseText; send(url, t.slice(at)); at = t.length; } catch { /* not a text response */ } };
      this.addEventListener('progress', read);
      this.addEventListener('loadend', read);
    }
    return open.call(this, method, url, ...rest);
  };
  const real = window.fetch;
  window.fetch = async (...args) => {
    const res = await real(...args);
    const url = args[0]?.url ?? args[0];
    if (wanted(url) && res.body) {
      const reader = res.clone().body.getReader();
      const dec = new TextDecoder();
      void (async () => { for (;;) { const { done, value } = await reader.read(); if (done) return; send(url, dec.decode(value, { stream: true })); } })().catch(() => undefined);
    }
    return res;
  };
}

/** Collects every response body (Firestore channels, functions, REST) a page receives. */
export function recordPayloads(page) {
  const jobs = [];
  const entries = [];
  page.on('response', (res) => {
    const url = res.url();
    if (/\/(src|node_modules|@vite|@fs|\.vite)\//.test(url) || /\.(js|css|svg|png|woff2?|tsx?)(\?|$)/.test(url)) return;
    jobs.push(res.text().then((body) => entries.push({ url, body })).catch(() => undefined));
  });
  return {
    entries,
    async all() { await Promise.race([Promise.allSettled(jobs), new Promise((r) => setTimeout(r, 1500))]); return [...entries, ...(page.wire ?? [])]; },
  };
}

export const test = base.extend({
  /** open(app, path) gives a page in its own browser profile, so several people can be signed in at once. */
  open: async ({ browser }, use, info) => {
    const contexts = [];
    await use(async (app, path = '/', options = {}) => {
      const context = await browser.newContext({ viewport: { width: 1440, height: 950 }, locale: 'ar-EG', timezoneId: 'Africa/Cairo', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'], ...options });
      await sandbox(context);
      await context.exposeBinding('__e2eWire', ({ page: p }, url, body) => { (p.wire ??= []).push({ url, body }); });
      await context.addInitScript(tapStreams);
      contexts.push(context);
      const page = await context.newPage();
      page.setDefaultTimeout(15_000);
      page.consoleErrors = [];
      page.on('pageerror', (e) => page.consoleErrors.push(e.message));
      await page.goto(`${APPS[app]}${path}`);
      return page;
    });
    for (const [i, c] of contexts.entries()) {
      if (info.status !== info.expectedStatus) for (const [j, p] of c.pages().entries()) await info.attach(`page-${i}-${j}`, { body: await p.screenshot().catch(() => Buffer.alloc(0)), contentType: 'image/png' });
      await c.close().catch(() => undefined);
    }
  },
});
export { expect };

export async function loginStaff(page, email) {
  if (!page.url().includes('login') && page.url().startsWith(APPS.teacher)) await page.goto(`${APPS.teacher}/?login=1`);
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-password').fill(PASSWORD);
  await page.locator('button[type=submit]').click();
  await expect(page.locator('#auth-email')).toHaveCount(0, { timeout: 30_000 });
}

/** Opens a section from the side menu of the teacher or admin app. */
export async function nav(page, label) {
  await page.locator('aside, nav').getByRole('button', { name: label, exact: false }).first().click();
}

/** Opens the link of the confirmation email in another tab; the first page then continues by itself. */
export async function confirmEmail(page, email) {
  await expect(page.getByRole('heading', { name: 'بعتنالك رابط على إيميلك' })).toBeVisible({ timeout: 30_000 });
  const link = await page.context().newPage();
  await link.goto(APPS.student + (await emailLink(email)));
  await expect(link.getByRole('heading', { name: 'إيميلك اتفعّل' })).toBeVisible({ timeout: 30_000 });
  await link.close();
  await page.bringToFront();
  await expect(page.getByRole('heading', { name: 'بعتنالك رابط على إيميلك' })).toHaveCount(0, { timeout: 30_000 });
}

/** New account from the invitation or account page: email, password, then the emailed confirmation link. */
export async function accountSignUp(page, name = `${PREFIX}حساب`) {
  const email = `${PREFIX}acc_${uniq()}@nexora.test`;
  await page.getByRole('tab', { name: 'حساب جديد' }).click();
  await page.getByLabel('الاسم', { exact: true }).fill(name);
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'إنشاء الحساب' }).click();
  await confirmEmail(page, email);
  return { email, uid: (await auth.getUserByEmail(email)).uid };
}

/** Logs in with an account that already exists. */
export async function accountSignIn(page, email) {
  await page.getByRole('tab', { name: 'عندي حساب' }).click();
  await page.getByLabel('البريد الإلكتروني').fill(email);
  await page.getByLabel('كلمة المرور', { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
}

/** Opens a student's card in the teacher app, downloads one face and closes it. Returns { path, name }. */
export async function cardFace(page, side = 'الوجه') {
  const dialog = page.getByRole('dialog', { name: /^بطاقة / });
  if (!(await dialog.isVisible())) await page.getByRole('button', { name: /^بطاقة / }).filter({ visible: true }).first().click();
  const [dl] = await Promise.all([page.waitForEvent('download'), dialog.getByRole('button', { name: `تنزيل ${side}` }).click()]);
  const file = { path: await dl.path(), name: dl.suggestedFilename() };
  await dialog.getByRole('button', { name: 'إغلاق' }).click();
  return file;
}

export async function portalLogin(page, code, phone) {
  await page.getByLabel('كود الطالب أو ولي الأمر', { exact: true }).fill(code);
  await page.getByLabel('رقم هاتف الطالب أو ولي الأمر').fill(phone);
  await page.getByRole('button', { name: 'عرض بيانات الطالب' }).click();
}

/** Writes one choice question and one essay question in the question bank, through the screen. */
export async function writeQuestions(page, id, secret) {
  const field = (d, label) => d.locator('label, div').filter({ has: page.getByText(label, { exact: true }) }).last().locator('input, textarea, select').first();
  const add = async (type, fill) => {
    await page.getByRole('button', { name: /إضافة سؤال|سؤال جديد/ }).first().click();
    const d = page.getByRole('dialog', { name: 'إضافة سؤال' }).or(page.locator('div.fixed').filter({ hasText: 'إضافة سؤال' })).last();
    await field(d, 'النوع').selectOption(type);
    await field(d, 'الصعوبة').selectOption('easy');
    await field(d, 'الموضوع / الدرس').fill('الحركة');
    await field(d, 'شرح الإجابة (اختياري)').fill(secret.explain);
    await fill(d, field);
    await d.getByRole('button', { name: 'حفظ السؤال' }).click();
    await expect(d.getByRole('button', { name: 'حفظ السؤال' })).toHaveCount(0);
  };
  await add('mcq', async (d, field) => {
    await field(d, 'نص السؤال').fill(`وحدة القوة هي ${id}`);
    await field(d, 'الدرجة').fill('2');
    for (const [i, o] of ['نيوتن', 'جول', 'وات', 'أمبير'].entries()) await d.getByPlaceholder(`الاختيار ${i + 1}`, { exact: true }).fill(o);
    await d.getByLabel('الاختيار 1 هو الصحيح').check();
  });
  await add('essay', async (d, field) => {
    await field(d, 'نص السؤال').fill(`اشرح قانون نيوتن ${id}`);
    await field(d, 'الدرجة').fill('3');
    await field(d, 'الإجابة النموذجية').fill(secret.essay);
  });
}
