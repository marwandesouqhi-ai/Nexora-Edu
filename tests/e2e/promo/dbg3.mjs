import { launch, sleep } from './lib.mjs';
const t = await launch('x', './out-test'); const p = t.page;
p.on('console', m => console.log('console', m.text().slice(0,150)));
p.on('requestfailed', r => console.log('failed', r.url().slice(0,100)));
const t0 = Date.now();
try { await p.goto('http://localhost:5175/portal', { waitUntil: 'commit', timeout: 15000 }); console.log('commit', Date.now()-t0); await sleep(4000); console.log((await p.innerText('body')).slice(0,100)); } catch(e) { console.log('ERR', e.message.slice(0,200)); }
await t.browser.close();
