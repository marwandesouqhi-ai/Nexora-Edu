import { launch, sleep } from './lib.mjs';
for (let k = 0; k < 4; k++) {
  const r = await launch('s', './out-test'); const p = r.page;
  const pend = new Map();
  p.on('request', q => pend.set(q, q.url()));
  p.on('requestfinished', q => pend.delete(q));
  p.on('requestfailed', q => pend.delete(q));
  const t0 = Date.now();
  await p.goto('http://localhost:5173/portal', { waitUntil: 'commit' });
  let ok = true;
  try { await p.getByPlaceholder('STU-XXXXX').waitFor({ timeout: 20000 }); } catch { ok = false; }
  console.log(k, ok, Date.now() - t0, ok ? '' : [...pend.values()].map(u => u.slice(0, 90)).join('\n  '));
  await r.browser.close();
}
