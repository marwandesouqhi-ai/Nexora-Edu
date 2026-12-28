// The security pass of 2026-12-27, from a real browser.
import { call, code, createAssistant, createTeacher, createUser, db, idToken, poll } from '../support/backend.mjs';
import { PASSWORD } from '../support/env.mjs';
import { expect, loginStaff, test } from '../support/ui.mjs';

test('29.1 a temporary password: the account cannot open itself, and opens after a real change', async ({ open }) => {
  const teacher = await createTeacher();
  const helper = await createAssistant(teacher, { canScanQr: true, assistantCode: code('AST') });
  await db.doc(`users/${helper.uid}`).update({ mustChangePassword: true });
  const flag = async () => (await db.doc(`users/${helper.uid}`).get()).data().mustChangePassword;
  const early = await call('confirmPasswordChanged', {}, await idToken(helper.email));
  expect(early.ok).toBe(false);
  expect(await flag()).toBe(true);
  const page = await open('teacher', '/?login=1');
  await loginStaff(page, helper.email);
  await expect(page.getByText('تعيين كلمة مرور جديدة (إلزامي)')).toBeVisible({ timeout: 30_000 });
  await page.locator('#force-current-pw').fill(PASSWORD);
  await page.locator('#force-new-pw').fill(`${PASSWORD}9`);
  await page.locator('#force-confirm-pw').fill(`${PASSWORD}9`);
  await page.getByRole('button', { name: 'حفظ كلمة المرور والدخول' }).click();
  await expect(page.getByRole('button', { name: 'كشف الحضور السريع' }).first()).toBeVisible({ timeout: 45_000 });
  expect(await flag()).toBe(false);
});

test('29.2 a student account on the admin site is logged by the server, and a made-up report keeps the real name', async ({ open }) => {
  const u = await createUser('student');
  await db.doc(`users/${u.uid}`).set({ userId: u.uid, displayName: 'e2e_test_طالب', email: u.email, accountMode: 'STUDENT', createdAt: new Date(), updatedAt: new Date() });
  const admin = await open('admin', '/');
  await admin.locator('#auth-email').fill(u.email);
  await admin.locator('#auth-password').fill(PASSWORD);
  await admin.locator('button[type=submit]').click();
  const logs = async () => (await db.collection('security_logs').where('actorUid', '==', u.uid).get()).docs.map((d) => d.data());
  const log = await poll(async () => (await logs()).find((l) => l.eventType === 'UNAUTHORIZED_ADMIN_ACCESS'), { timeout: 45_000, what: 'the logged visit' });
  expect(log).toMatchObject({ severity: 'HIGH', actorEmail: u.email, actorRole: 'STUDENT', portal: 'admin' });
  const token = await idToken(u.email);
  const spoof = await call('reportSecurityEvent', { eventType: 'PERMISSION_DENIED', severity: 'CRITICAL', actorEmail: 'someone@else.test', action: 'spoof', details: 'spoof' }, token);
  expect(spoof.ok).toBe(true);
  expect((await logs()).find((l) => l.action === 'spoof')).toMatchObject({ severity: 'MEDIUM', actorEmail: u.email });
  let refused = 0;
  for (let i = 0; i < 20; i++) if (!(await call('reportSecurityEvent', { eventType: 'PERMISSION_DENIED', action: `flood ${i}`, details: 'x' }, token)).ok) refused++;
  expect(refused).toBeGreaterThan(0);
  expect((await logs()).length).toBeLessThanOrEqual(15);
});

test('29.3 the pages run their own inline scripts and refuse any other', async ({ open }) => {
  for (const [app, path] of [['student', '/'], ['student', '/portal'], ['student', '/terms'], ['teacher', '/?login=1'], ['teacher', '/for-teachers'], ['admin', '/']]) {
    const page = await open(app, path);
    const refused = [];
    page.on('console', (m) => { if (/Content Security Policy|violates the following/i.test(m.text())) refused.push(m.text()); });
    await page.evaluate(() => localStorage.setItem('nexora_theme', 'dark')).catch(() => undefined);
    await page.goto(new URL(path, page.url()).href);
    await page.waitForLoadState('load');
    expect(refused, `${app} ${path}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.classList.contains('dark')), 'the page\'s own first script ran').toBe(true);
    await page.evaluate(() => {
      const s = document.createElement('script'); s.textContent = 'window.__injected = 1'; document.head.append(s);
      const d = document.createElement('div'); d.innerHTML = '<img src="data:x" onerror="window.__injected = 2">'; document.body.append(d);
    });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__injected), `${app} ${path}`).toBeUndefined();
    expect(refused.length).toBeGreaterThan(0);
  }
});
