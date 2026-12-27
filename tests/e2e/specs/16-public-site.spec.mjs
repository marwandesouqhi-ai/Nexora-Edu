// The public pages: theme, prices in the directory, test groups, portal tabs and the contact form.
import { signedIn } from '../support/enrollment.mjs';
import { expect, test } from '../support/ui.mjs';
import { APPS, PASSWORD, PREFIX } from '../support/env.mjs';
import { createOffering, createTeacher, createUser, db, phone, poll, uniq } from '../support/backend.mjs';

test.describe('16. Public site', () => {
  test('16.1 the directory shows the lowest open price, the same as the teacher page, and hides test groups', async ({ open }) => {
    const teacher = await createTeacher({ published: true }); // the typed profile fee is 300
    await db.doc(`public_teachers/${teacher.uid}`).update({ serviceModes: ['ONLINE', 'OFFLINE'], onlinePlatform: 'Zoom / بث مباشر', subjects: ['اللغة الانجليزية'] });
    await createOffering(teacher, { deliveryMode: 'HYBRID', price: 250, onlinePrice: 250, offlinePrice: 320, locationLabel: 'سنتر / Jitsi' });
    await createOffering(teacher, { title: `${PREFIX}مجموعة (تجريبي)`, price: 100 });
    await createOffering(teacher, { price: 90, isOpenForEnrollment: false });
    const page = await open('student', '/explore');
    const card = page.locator('article').filter({ hasText: teacher.name });
    await expect(card).toContainText('يبدأ من 250 ج.م', { timeout: 30_000 }); // the test settings still hold an old fee, and it is never added
    await expect(card).toContainText('اللغة الإنجليزية');
    await card.getByRole('link', { name: 'عرض المجموعات والاشتراك' }).click();
    await expect(page.getByText('أونلاين: 250')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('سنتر: 320')).toBeVisible();
    await expect(page.getByText('أونلاين (Jitsi)')).toBeVisible();
    await expect(page.getByText('(تجريبي)')).toHaveCount(0);
  });

  test('16.2 light is the default whatever the device prefers, and a chosen dark stays', async ({ open }) => {
    const page = await open('student', '/pricing');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.reload();
    const html = page.locator('html');
    await expect(page.getByRole('heading', { name: 'الأسعار ونظام الدفع' })).toBeVisible();
    await expect(html).not.toHaveClass(/dark/);
    await page.getByRole('button', { name: 'التبديل للوضع الداكن' }).click();
    await page.getByRole('navigation', { name: 'التنقل الرئيسي' }).getByRole('link', { name: 'دليل المدرسين' }).click();
    await expect(page).toHaveTitle('دليل المدرسين في مصر | Nexora Edu');
    await expect(html).toHaveClass(/dark/);
    await page.reload();
    await expect(html).toHaveClass(/dark/);
  });

  test('16.3 the portal opens on the tab in the address, and an account sign-in continues on the account page', async ({ open }) => {
    const account = await createUser('student');
    const page = await open('student', '/portal?tab=code');
    await expect(page.getByRole('button', { name: 'عرض بيانات الطالب' })).toBeVisible();
    await page.getByRole('tab', { name: 'دخول بحسابي' }).click();
    await expect(page).toHaveURL(/tab=account/);
    await page.locator('input[type=email]').fill(account.email);
    await page.locator('#account-password').fill(PASSWORD);
    await page.getByRole('button', { name: 'تسجيل الدخول', exact: true }).click();
    await page.waitForURL(`${APPS.student}/account`, { timeout: 30_000 });
    await page.goto(`${APPS.student}/portal?tab=account`);
    await expect(page.getByRole('link', { name: 'افتح حسابي' })).toBeVisible({ timeout: 30_000 });
  });

  test('16.4 a contact message is checked, then reaches the support tickets', async ({ open }) => {
    const page = await open('student', '/contact');
    const send = page.getByRole('button', { name: 'إرسال الرسالة' });
    await send.click();
    await expect(page.getByText('اكتب رقم موبايل مصري صحيح من 11 رقماً.')).toBeVisible();
    const name = `${PREFIX}زائر ${uniq()}`;
    await page.getByLabel('الاسم').fill(name);
    await page.getByLabel('الهاتف / واتساب').fill(phone());
    await page.getByLabel('أنا', { exact: true }).selectOption('parent');
    await page.getByLabel('الرسالة', { exact: true }).fill('محتاج أعرف طريقة متابعة ابني على المنصة');
    await send.click();
    await expect(page.getByRole('status')).toContainText('وصلتنا رسالتك', { timeout: 30_000 });
    const ticket = await poll(async () => (await db.collection('support_tickets').where('reporterName', '==', name).get()).docs[0], { what: 'contact ticket' });
    expect(ticket.data()).toMatchObject({ status: 'OPEN', reporterRole: 'GUARDIAN', reporterUid: 'contact-form' });
  });

  test('16.5 the teachers page: feature tabs, fee calculator, one open answer and the phone button bar', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    await page.goto(`${APPS.teacher}/for-teachers`);
    const bar = page.locator('[data-sticky-cta]');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(bar).toHaveCount(0);

    await page.getByRole('tab', { name: 'المدفوعات والمساعدين' }).click();
    await expect(page.getByRole('heading', { name: 'الدعم الفني والتقارير' })).toBeVisible();
    await page.getByLabel('عدد طلابك النشطين').first().fill('120');
    await expect(page.getByText('1,200 ج.م')).toBeVisible();
    await expect(bar).toBeVisible();

    await page.getByRole('button', { name: 'كروت الـ QR بتتطبع إزاي؟' }).click();
    await expect(page.locator('#faq [aria-expanded=true]')).toHaveCount(1);
    await page.getByRole('contentinfo').scrollIntoViewIfNeeded();
    await expect(bar).toHaveCount(0);

    await page.getByRole('button', { name: 'فتح القائمة' }).click();
    const menu = page.getByRole('dialog', { name: 'قائمة الموقع' });
    await expect(menu.getByRole('link', { name: 'دخول' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await context.close();
  });

  test('16.6 a signed-in student who presses the booking button the moment it appears never sees the sign-in dialog', async ({ open }) => {
    const teacher = await createTeacher({ published: true });
    await createOffering(teacher);
    const student = await createUser('student');
    await db.doc(`users/${student.uid}`).set({ displayName: `${PREFIX}طالب ${uniq()}`, phone: phone(), gradeLevel: 'تالتة ثانوي' }, { merge: true });
    const page = await signedIn(open, student);
    // presses the button as soon as it is drawn, before the student's profile has arrived, and notes any sign-in dialog
    await page.addInitScript(() => {
      window.__pressed = false;
      window.__askedToSignIn = false;
      new MutationObserver(() => {
        if (document.body?.innerText.includes('سجّل دخولك لإرسال طلب الاشتراك')) window.__askedToSignIn = true;
        const book = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('احجز مكانك الآن'));
        if (book && !window.__pressed) { window.__pressed = true; book.click(); }
      }).observe(document, { childList: true, subtree: true });
    });
    const asked = [];
    for (let i = 0; i < 5; i++) {
      await page.goto(`${APPS.student}/teacher/${teacher.uid}`);
      await expect(page.getByRole('heading', { name: 'تأكيد طلب الاشتراك' })).toBeVisible({ timeout: 30_000 });
      asked.push(await page.evaluate(() => window.__askedToSignIn));
    }
    expect(asked).toEqual([false, false, false, false, false]);
  });

  test('16.7 a visitor gets the sign-in dialog, the fee is a monthly bill, and the policy covers the device log', async ({ open }) => {
    const teacher = await createTeacher({ published: true });
    await createOffering(teacher);
    const page = await open('student', `/teacher/${teacher.uid}`);
    await page.getByRole('button', { name: 'احجز مكانك الآن' }).click({ timeout: 30_000 });
    await expect(page.getByRole('heading', { name: 'سجّل دخولك لإرسال طلب الاشتراك' })).toBeVisible();
    for (const path of ['/pricing', '/terms']) {
      await page.goto(`${APPS.student}${path}`);
      await expect(page.getByText(/كشف شهري/).first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(/من مستحقاته|بعد خصم رسوم/)).toHaveCount(0);
    }
    await expect(page.getByText(/للمدرس مباشرة/).first()).toBeVisible(); // still on the terms page
    await expect(page.getByText(/نيابةً عن المدرسين/)).toHaveCount(0);
    for (const app of [APPS.student, APPS.teacher]) {
      await page.goto(`${app}/privacy`);
      await expect(page.getByText(/سجل الأجهزة وتسجيل الدخول/).first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(/ولا تمر الأموال عبر المنصة/)).toBeVisible();
      await expect(page.getByText(/Kashier|EasyKash|سحب الأرباح/)).toHaveCount(0);
      await page.getByRole('button', { name: 'English' }).click();
      await expect(page.getByText(/the money never passes through the platform/)).toBeVisible();
      await expect(page.getByText(/Kashier|EasyKash|payout/)).toHaveCount(0);
    }
    await page.goto(`${APPS.student}/refund`);
    await expect(page.getByText(/يرد المدرس المبلغ بنفسه/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/لنفس وسيلة الدفع/)).toHaveCount(0);
    await page.goto(`${APPS.teacher}/for-teachers`);
    await expect(page.getByText(/بكشف شهري/).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/من مستحقاتك/)).toHaveCount(0);
  });
});
