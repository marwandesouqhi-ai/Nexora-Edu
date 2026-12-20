// QR attendance scene: the teacher scans a student's real card (fake camera feed built from the student's own portal card).
import { chromium } from 'playwright';
import ffmpegPath from 'ffmpeg-static';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { launch, sleep } from './lib.mjs';

const BASE = 'http://localhost:5173';
const OUT = (process.env.PROMO_OUT || 'C:/Users/marwa/AppData/Local/Temp/claude/s/141527021253/scratchpad/promo-out') + '/';
const CODE = 'STU-1004', PHONE = '01000001004';

// 1) grab the student's real QR card image from the portal
{
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  const p = await (await b.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar-EG' })).newPage();
  await p.goto(BASE + '/portal', { waitUntil: 'commit', timeout: 120000 });
  await p.getByPlaceholder('STU-XXXXX').fill(CODE, { timeout: 120000 });
  await p.getByPlaceholder('01XXXXXXXXX').fill(PHONE);
  await p.getByRole('button', { name: 'عرض بيانات الطالب' }).click();
  const img = p.locator('img[alt^="بطاقة QR"]');
  await img.waitFor({ timeout: 60000 });
  const src = await img.getAttribute('src');
  fs.writeFileSync(OUT + 'card.png', Buffer.from(src.split(',')[1], 'base64'));
  await b.close();
}
// 2) fake webcam feed: the card held up in front of the camera
const feed = OUT + 'feed.mjpeg';
const r0 = spawnSync(ffmpegPath, ['-y', '-loop', '1', '-i', OUT + 'card.png', '-t', '40', '-r', '15', '-vf', "scale=-2:660,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0x20242b", '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', '-f', 'mjpeg', feed], { encoding: 'utf8' });
if (r0.status !== 0) throw new Error(r0.stderr.slice(-800));

// 3) record
const t = await launch('qr', OUT, { fakeCam: feed });
const p = t.page;
await t.open(BASE, p.getByPlaceholder('البريد الإلكتروني'));
await sleep(800);
await t.type(p.getByPlaceholder('البريد الإلكتروني'), 'teacher@demo.test');
await t.type(p.getByPlaceholder('كلمة المرور'), 'Demo@123456');
await t.click(p.locator('button[type=submit]'));
await p.waitForSelector('text=حضور اليوم', { timeout: 60000 });
await sleep(1000);
t.caption('تسجيل الحضور بمسح كود QR — الطالب يعرض بطاقته والمنصة تسجّله فورًا');
await t.click(p.getByRole('button', { name: 'مسح QR' }).first());
await sleep(4200);
await p.screenshot({ path: OUT + 'qr-shot.png' });
t.caption('تم تسجيل الحضور فورًا — بدون ورق ولا مناداة بالأسماء');
console.log((await p.innerText('body')).slice(0, 400).replace(/\n+/g, ' | '));
await sleep(3500);
await t.finish(OUT + 'act1b-qr.mp4');
