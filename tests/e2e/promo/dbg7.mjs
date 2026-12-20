import { launch, sleep } from './lib.mjs';
const OUT = 'C:/Users/marwa/AppData/Local/Temp/claude/s/141527021253/scratchpad/promo-out/';
const t = await launch('x', OUT); const p = t.page;
const pend = new Map();
p.on('request', q => pend.set(q, q.url())); p.on('requestfinished', q => pend.delete(q)); p.on('requestfailed', q => pend.delete(q));
p.on('console', m => { if (m.type()==='error') console.log('ERR', m.text().slice(0,150)); });
const t0 = Date.now();
try { await p.goto('http://localhost:5173', { waitUntil: 'commit', timeout: 25000 }); await p.getByPlaceholder('البريد الإلكتروني').waitFor({ timeout: 25000 }); console.log('OK', Date.now()-t0); }
catch (e) { console.log('FAIL', Date.now()-t0, [...pend.values()].map(u=>u.slice(0,100)).join('\n  ')); console.log((await p.innerText('body')).slice(0,200)); await p.screenshot({path: OUT+'dbg7.png'}); }
await t.browser.close();
