import path from 'node:path';
import { auth, call, createOwner, createUser, db, emailLink, phone, poll, sentEmails, uniq } from '../support/backend.mjs';
import { APPS, PASSWORD, PREFIX } from '../support/env.mjs';
import { accountSignIn, accountSignUp, confirmEmail, expect, loginStaff, test } from '../support/ui.mjs';

const NEXT = 'E2e-New!2468';
const shots = path.resolve('reports');
/** The emulator lists an email until its link is used. */
const kinds = async (email) => (await sentEmails(email)).map((m) => m.requestType);
const profile = async (uid) => (await db.doc(`users/${uid}`).get()).data();
const shot = (page, name) => page.screenshot({ path: path.join(shots, `23-${name}.png`), fullPage: true });

/** Google's window, played by the Auth emulator. */
async function google(page, email, name) {
  await page.context().route('https://apis.google.com/**', (r) => r.continue());
  await page.reload();
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /بحساب جوجل/ }).click()]);
  await popup.getByText('Add new account').click();
  await popup.locator('#email-input').fill(email);
  await popup.locator('#display-name-input').fill(name);
  await popup.locator('#sign-in').click();
}

test('23.1 student: sign up, one email, welcome once, sign in again without an email', async ({ open }) => {
  test.setTimeout(240_000);
  const page = await open('student', '/account');
  await page.getByRole('tab', { name: 'حساب جديد' }).click();
  const rules = page.getByRole('list', { name: 'شروط كلمة المرور' });
  await page.getByLabel('كلمة المرور', { exact: true }).fill('abc');
  await expect(rules.getByRole('listitem').filter({ hasText: 'تم' })).toHaveCount(1);
  expect(await page.getByLabel('كلمة المرور', { exact: true }).getAttribute('autocomplete')).toBe('new-password');
  await shot(page, 'student-signup');
  const { email, uid } = await accountSignUp(page, 'أ. مروان <b>أحمد</b>');
  const welcome = page.getByRole('region', { name: 'الترحيب' });
  await expect(welcome).toContainText('أهلًا يا مروان، نورت Nexora Edu', { timeout: 60_000 });
  await expect(welcome).toContainText('InstaPay');
  await shot(page, 'student-welcome');

  await welcome.getByRole('button', { name: 'تمام' }).click();
  await page.reload();
  await expect(page.getByText('حسابك جاهز، ولسه مش مربوط بمدرس')).toBeVisible({ timeout: 60_000 });
  await expect(welcome).toHaveCount(0);
  await page.getByRole('button', { name: 'عرض الترحيب تاني' }).click();
  await expect(welcome).toBeVisible();

  await page.getByRole('button', { name: 'تسجيل الخروج' }).first().click();
  await page.getByRole('tab', { name: 'عندي حساب' }).click();
  expect(await page.getByLabel('كلمة المرور', { exact: true }).getAttribute('autocomplete')).toBe('current-password');
  expect(await page.getByLabel('البريد الإلكتروني').getAttribute('autocomplete')).toBe('username');
  await accountSignIn(page, email);
  await expect(page.getByText('حسابك جاهز، ولسه مش مربوط بمدرس')).toBeVisible({ timeout: 60_000 });
  expect(await kinds(email), 'the one email was used, and signing in sends nothing').toEqual([]);
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('firebase:authUser'))), 'the session is kept in local storage').toBe(true);
  const log = (await db.collection('auth_email_log').where('uid', '==', uid).get()).docs.map((d) => d.data());
  expect(log).toHaveLength(1);
  expect(JSON.stringify(log)).not.toContain(email);
});

test('23.2 forgot password: same answer for everybody, new password from our page, then sign in', async ({ open }) => {
  test.setTimeout(240_000);
  const account = await createUser('student');
  const page = await open('student', '/reset');
  const nobody = `nobody_${uniq()}@nexora.test`;
  const said = [];
  for (const email of [account.email, nobody]) {
    await page.goto(`${APPS.student}/reset`);
    await page.getByLabel('البريد الإلكتروني').fill(email);
    await page.getByRole('button', { name: 'ابعت الرابط' }).click();
    said.push(await page.getByRole('status').innerText({ timeout: 30_000 }));
  }
  expect(said[0]).toBe(said[1]);
  await expect(page.getByRole('button', { name: /ابعت الرابط تاني بعد \d+ ثانية/ })).toBeDisabled();
  expect(await kinds(account.email)).toEqual(['PASSWORD_RESET']);
  expect(await kinds(nobody)).toEqual([]);
  const again = await call('claimAuthEmail', { type: 'reset', email: account.email });
  expect(again.message, 'the server keeps the minute').toContain('ثانية');

  const link = await emailLink(account.email, 'PASSWORD_RESET');
  await page.goto(APPS.student + link);
  await page.getByLabel('كلمة المرور الجديدة').fill('short');
  await page.getByLabel('اكتبها تاني').fill('short');
  await page.getByRole('button', { name: 'احفظ كلمة المرور' }).click();
  await expect(page.getByRole('alert')).toContainText('8 أحرف');
  await shot(page, 'new-password');
  await page.getByLabel('كلمة المرور الجديدة').fill(NEXT);
  await page.getByLabel('اكتبها تاني').fill(NEXT);
  await page.getByRole('button', { name: 'احفظ كلمة المرور' }).click();
  await expect(page.getByRole('heading', { name: 'كلمة المرور اتغيّرت' })).toBeVisible({ timeout: 30_000 });
  await page.goto(APPS.student + link);
  await expect(page.getByRole('heading', { name: 'الرابط اتستخدم قبل كده' })).toBeVisible({ timeout: 30_000 });
  await shot(page, 'used-link');

  await page.getByRole('link', { name: 'رجوع لحسابك' }).click();
  await page.getByRole('tab', { name: 'عندي حساب' }).click();
  await page.getByLabel('البريد الإلكتروني').fill(account.email);
  const password = page.getByLabel('كلمة المرور', { exact: true });
  await password.fill(PASSWORD);
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('البريد الإلكتروني أو كلمة المرور غير صحيحة');
  await password.fill(NEXT);
  await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
  await expect(page.getByText('حسابك جاهز، ولسه مش مربوط بمدرس')).toBeVisible({ timeout: 60_000 });
});

test('23.3 the link page: never leaves our sites, and says what is wrong', async ({ open }) => {
  const page = await open('student', '/auth/action?next=https://evil.example');
  const back = page.getByRole('link', { name: 'رجوع لحسابك' });
  await expect(back).toHaveAttribute('href', `${APPS.student}/account`);
  for (const [next, app] of [['teacher', 'teacher'], ['admin', 'admin'], ['constructor', 'student']]) {
    await page.goto(`${APPS.student}/auth/action?next=${next}`);
    expect(await back.getAttribute('href')).toContain(APPS[app]);
  }
  await page.goto(`${APPS.student}/auth/action?mode=signIn&oobCode=x`);
  await expect(page.getByRole('heading', { name: 'الرابط ده مش مدعوم' })).toBeVisible();
  await page.goto(`${APPS.teacher}/verify-email?oobCode=x&aud=teacher`);
  await expect(page).toHaveURL(/^http:\/\/localhost:5185\/auth\/action\?.*mode=verifyEmail.*next=teacher/);
  await expect(page.getByRole('heading', { name: 'الرابط اتستخدم قبل كده' })).toBeVisible({ timeout: 30_000 });

  // an address that was changed can be taken back
  const old = await createUser('student');
  const changed = `${PREFIX}new_${uniq()}@nexora.test`;
  const api = (method, body) => fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:${method}?key=x`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const { idToken } = await api('signInWithPassword', { email: old.email, password: PASSWORD, returnSecureToken: true });
  await api('update', { idToken, email: changed });
  const recover = await sentEmails(old.email);
  if (recover.length) {
    await page.goto(APPS.student + (await emailLink(old.email, 'RECOVER_EMAIL')));
    await expect(page.getByRole('heading', { name: 'رجّعنا إيميلك القديم' })).toBeVisible({ timeout: 30_000 });
    expect((await auth.getUser(old.uid)).email).toBe(old.email);
  }
  test.info().annotations.push({ type: 'recoverEmail', description: recover.length ? 'tried' : 'the emulator sent no link' });
});

test('23.4 teacher: sign up by email, verify, welcome with three steps', async ({ open }) => {
  test.setTimeout(240_000);
  const email = `${PREFIX}t_${uniq()}@nexora.test`;
  const page = await open('teacher', '/signup');
  await page.locator('#signup-fullname').fill('مستر أحمد علي');
  await page.locator('#signup-subject').fill('فيزياء');
  await page.locator('#signup-stage').fill('الثانوية');
  await page.locator('#signup-phone').fill(phone());
  await page.locator('#auth-email').fill(email);
  await page.locator('#auth-password').fill(PASSWORD);
  await page.locator('button[type=submit]').click();
  await expect(page.getByText('مش لاقي الإيميل؟ بص في Spam', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /ابعت الرابط تاني بعد \d+ ثانية/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: /غيّرت الإيميل؟/ })).toBeVisible();
  await shot(page, 'teacher-verify');
  await confirmEmail(page, email);
  const welcome = page.getByRole('region', { name: 'الترحيب' });
  await expect(welcome).toContainText('أهلًا يا أحمد، نورت Nexora Edu', { timeout: 60_000 });
  await expect(welcome).toContainText('0 من 3');
  await expect(welcome.getByRole('link', { name: 'اعرف أكتر عن المنصة' })).toHaveAttribute('href', '/for-teachers');
  await shot(page, 'teacher-welcome');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.evaluate(() => document.documentElement.classList.add('dark'));
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'no sideways scroll on a phone').toBeLessThanOrEqual(0);
  await shot(page, 'teacher-welcome-phone-dark');
  await page.setViewportSize({ width: 1440, height: 950 });

  const { uid } = await auth.getUserByEmail(email);
  await db.doc(`teacher_payment_settings/${uid}`).set({ instapay: 'ahmed@instapay', wallets: [], monthlyPrice: 0, reviewWindowHours: 48 });
  await welcome.getByRole('button', { name: 'ضيف طريقة' }).click();
  await expect(page).toHaveURL(/payment-methods/);
  await page.reload();
  await page.goto(`${APPS.teacher}/dashboard`);
  await expect(welcome).toContainText('1 من 3', { timeout: 60_000 });
  await welcome.getByRole('button', { name: 'مجموعة جديدة' }).click();
  await expect(page.getByRole('dialog').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await welcome.getByRole('button', { name: 'إغلاق الترحيب' }).click();
  await poll(async () => (await profile(uid)).welcomeSeenAt, { timeout: 30_000, what: 'welcomeSeenAt' });
  await page.evaluate(() => localStorage.removeItem(Object.keys(localStorage).find((k) => k.startsWith('nexora_welcome_seen_'))));
  await page.reload();
  await expect(page.locator('aside').first()).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await expect(welcome, 'remembered on the profile').toHaveCount(0);
  await page.goto(`${APPS.teacher}/settings`);
  await page.getByRole('button', { name: 'عرض الترحيب تاني' }).click();
  await expect(welcome).toBeVisible();
  expect(await kinds(email)).toEqual([]);
  expect((await db.collection('auth_email_log').where('uid', '==', uid).get()).size, 'one email in all').toBe(1);
});

test('23.5 Google: a new teacher and a new student are ready without any email', async ({ open }) => {
  test.setTimeout(240_000);
  const teacher = `${PREFIX}gt_${uniq()}@nexora.test`;
  const page = await open('teacher', '/signup');
  await google(page, teacher, 'Mona Adel');
  await expect(page.getByRole('heading', { name: 'كمّل بيانات حساب المدرس' })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('#signup-fullname')).toHaveValue('Mona Adel');
  await expect(page.locator('#auth-password')).toHaveCount(0);
  await shot(page, 'teacher-google');
  const submit = page.locator('button[type=submit]');
  const stillAsking = async (message) => { await submit.click(); await expect(page.getByText(message)).toBeVisible(); };
  await page.locator('#signup-fullname').fill('');
  await stillAsking('يرجى إدخال اسم المدرس');
  await page.locator('#signup-fullname').fill('Mona Adel');
  await stillAsking('يرجى إدخال المادة الدراسية.');
  await page.locator('#signup-subject').fill('كيمياء');
  await page.locator('#signup-stage').fill('الثانوية');
  await stillAsking('يرجى إدخال رقم الموبايل / واتساب.');
  await page.locator('#signup-phone').fill('12345');
  await stillAsking('اكتب رقم موبايل مصري صحيح');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'كمّل بيانات حساب المدرس' }), 'closing the page does not skip the form').toBeVisible({ timeout: 60_000 });
  await page.locator('#signup-subject').fill('كيمياء');
  await page.locator('#signup-stage').fill('الثانوية');
  await page.locator('#signup-phone').fill(phone());
  await submit.click();
  await expect(page.getByRole('region', { name: 'الترحيب' })).toContainText('أهلًا يا Mona', { timeout: 60_000 });
  const user = await auth.getUserByEmail(teacher);
  expect(await profile(user.uid)).toMatchObject({ accountMode: 'TEACHER', subject: 'كيمياء', displayName: 'Mona Adel' });
  expect(await kinds(teacher)).toEqual([]);

  const student = `${PREFIX}gs_${uniq()}@nexora.test`;
  const sp = await open('student', '/account');
  await google(sp, student, '');
  await expect(sp.getByRole('region', { name: 'الترحيب' })).toContainText(`أهلًا يا ${student.split('@')[0].slice(0, 30)}`, { timeout: 60_000 });
  expect(await kinds(student)).toEqual([]);
});

test('23.6 admin: reset link, and the daily number of emails', async ({ open }) => {
  const owner = await createOwner();
  const page = await open('admin', '/');
  await page.locator('#auth-email').fill(owner.email);
  await page.getByRole('button', { name: 'نسيت الباسورد؟' }).click();
  await expect(page.getByRole('status')).toContainText('لو الإيميل ده مسجّل عندنا', { timeout: 30_000 });
  expect(await emailLink(owner.email, 'PASSWORD_RESET')).toContain(encodeURIComponent('next=admin'));
  await loginStaff(page, owner.email);
  await page.getByRole('button', { name: 'الأجهزة وسجل الدخول' }).first().click();
  await shot(page, 'admin-devices');
  await page.getByRole('tab', { name: /رسايل الحسابات/ }).click();
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  await expect(page.getByRole('row').filter({ hasText: today })).toBeVisible({ timeout: 30_000 });
  await shot(page, 'admin-emails');
  for (const gone of ['sendVerificationEmail', 'requestPasswordReset', 'inboxReply']) {
    const r = await fetch(`http://127.0.0.1:5001/demo-nexora/europe-west2/${gone}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"data":{}}' });
    expect(r.status, gone).toBe(404);
  }
  expect((await db.collection('mail').get()).size).toBe(0);
});
