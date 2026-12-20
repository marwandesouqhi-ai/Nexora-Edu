import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'msedge', headless: true });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar-EG' })).newPage();
await p.goto('http://localhost:5173');
await p.getByPlaceholder('البريد الإلكتروني').fill('teacher@demo.test');
await p.getByPlaceholder('كلمة المرور').fill('Demo@123456');
await p.locator('button[type=submit]').click();
await p.waitForSelector('text=إجمالي الطلاب النشطين', { timeout: 20000 });
await p.waitForTimeout(1500);
for (const [tab, f] of [['الطلاب والتحضير','a'],['الاشتراكات والمالية','b'],['الامتحانات والأداء','c']]) {
  await p.getByRole('button', { name: tab }).first().click(); await p.waitForTimeout(1500);
  await p.screenshot({ path: `e4-${f}.png` });
}
await b.close();
