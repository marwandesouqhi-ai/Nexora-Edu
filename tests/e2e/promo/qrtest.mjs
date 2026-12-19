import { chromium } from 'playwright';
import ffmpegPath from 'ffmpeg-static';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
const OUT='C:/Users/marwa/AppData/Local/Temp/claude/s/141527021253/scratchpad/promo-out/';
const feed=OUT+'feed2.mjpeg';
const r=spawnSync(ffmpegPath,['-y','-loop','1','-i',OUT+'card.png','-t','30','-r','15','-vf','crop=iw*0.7:ih*0.5:iw*0.15:ih*0.36,scale=-2:560,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0xffffff','-c:v','mjpeg','-q:v','3','-pix_fmt','yuvj420p','-f','mjpeg',feed],{encoding:'utf8'});
if(r.status!==0) throw new Error(r.stderr.slice(-500));
const b=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+feed]});
const p=await (await b.newContext({permissions:['camera'],viewport:{width:1280,height:720},locale:'ar-EG'})).newPage();
await p.goto('http://localhost:5173',{waitUntil:'commit'});
await p.getByPlaceholder('البريد الإلكتروني').fill('teacher@demo.test',{timeout:60000});
await p.getByPlaceholder('كلمة المرور').fill('Demo@123456');
await p.locator('button[type=submit]').click();
await p.waitForSelector('text=حضور اليوم',{timeout:60000});
await p.getByRole('button',{name:'مسح QR'}).first().click();
for(let i=1;i<=3;i++){await p.waitForTimeout(2500);await p.screenshot({path:OUT+`qrt${i}.png`});}
console.log((await p.innerText('body')).replace(/\n+/g,' | ').slice(0,300));
await b.close();
