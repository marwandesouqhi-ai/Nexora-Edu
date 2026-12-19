import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'msedge', headless: true });
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar-EG' })).newPage();
await p.goto('http://localhost:5173');
await p.getByPlaceholder('البريد الإلكتروني').fill('teacher@demo.test');
await p.getByPlaceholder('كلمة المرور').fill('Demo@123456');
await p.locator('button[type=submit]').click();
await p.waitForSelector('text=إجمالي الطلاب النشطين', { timeout: 20000 });
const dump = async (label) => {
  const t = await p.$$eval('button,a,[role=tab],input,select,textarea', (els) => els.filter(e => e.offsetParent).map(e => `${e.tagName}${e.type?'['+e.type+']':''}:${(e.innerText||e.placeholder||e.getAttribute('aria-label')||'').trim().replace(/\s+/g,' ').slice(0,40)}`));
  console.log('=== ' + label + '\n' + [...new Set(t)].join(' | '));
};
await dump('home');
for (const tab of ['الطلاب والتحضير', 'الاشتراكات والمالية', 'الامتحانات والأداء', 'المزيد']) {
  await p.getByRole('button', { name: tab }).first().click().catch(()=>p.getByText(tab).first().click());
  await p.waitForTimeout(1500);
  await dump(tab);
}
await p.keyboard.press('Escape'); await p.mouse.click(600,500); await p.getByRole('button',{name:'الرئيسية'}).first().click(); await p.getByRole('button',{name:'إضافة طالب'}).click(); await p.waitForTimeout(1000); await dump('addStudent'); await b.close();
