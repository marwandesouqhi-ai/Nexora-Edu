import { launch, sleep } from './lib.mjs';
const r = await launch('student', './out-test'); const p = r.page;
const t0 = Date.now();
p.on('console', m => console.log('console', Date.now()-t0, m.text().slice(0,120)));
try {
await p.goto('http://localhost:5175/portal', { waitUntil: 'domcontentloaded', timeout: 40000 }); console.log('loaded', Date.now()-t0);
await sleep(2500);
await r.type(p.getByPlaceholder('STU-XXXXX'), 'STU-1001', { delay: 90 });
await r.type(p.getByPlaceholder('01XXXXXXXXX'), '01000001001', { delay: 90 });
await r.click(p.getByRole('button', { name: 'عرض بيانات الطالب' }), { zoom: 1.6 });
await p.waitForSelector('text=سجل الحضور', { timeout: 30000 }); console.log('card', Date.now()-t0);
} catch(e) { console.log('ERR', e.message.slice(0,300)); await p.screenshot({path:'dbg4.png'}); }
await r.browser.close();
