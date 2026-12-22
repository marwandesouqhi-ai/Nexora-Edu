import { chromium } from 'playwright';
for (const u of ['http://127.0.0.1:5175/portal', 'http://localhost:5175/portal', 'http://localhost:5174/']) {
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await b.newPage(); const t0 = Date.now();
  try { await p.goto(u, { waitUntil: 'commit', timeout: 20000 }); console.log('OK', u, Date.now() - t0); } catch (e) { console.log('FAIL', u, Date.now() - t0); }
  await b.close();
}
