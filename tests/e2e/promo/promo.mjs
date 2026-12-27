// Full marketing walkthrough: teacher web -> student web -> guardian web, recorded as a "real user".
// Prereq: docker compose -f docker-compose.demo.yml up -d (fresh seed). Output: out/nexora-promo.mp4
import { launch, sleep, encode } from './lib.mjs';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs';

const BASE = 'http://localhost:5173';
const STUDENT_BASE = 'http://localhost:5175'; // web-student
import { fileURLToPath } from 'node:url';
// Outputs MUST live outside the repo: Tailwind/Vite in the container rescan the bind mount when big files appear.
const OUT = (process.env.PROMO_OUT || 'C:/Users/marwa/AppData/Local/Temp/claude/s/141527021253/scratchpad/promo-out') + '/';
fs.mkdirSync(OUT, { recursive: true });
const NAME = 'سيف الدين عادل';
const PHONE = '01055512345';
const GUARDIAN_PHONE = '01155512345';
const tab = (p, n) => p.getByRole('button', { name: n }).first();

const STAGE = process.argv[2] || 'all';
const CODES = OUT + 'codes.json';
let STU, PAR;
// ============================== ACT 1 — TEACHER ==============================
if (STAGE === 'act1') {
const t = await launch('teacher', OUT);
{
  const p = t.page;
  await t.open(BASE, p.getByPlaceholder('البريد الإلكتروني')); await sleep(1200);
  t.caption('المدرّس يدخل إلى لوحة التحكم الخاصة به — كل سنترك في مكان واحد');
  await t.type(p.getByPlaceholder('البريد الإلكتروني'), 'teacher@demo.test');
  await t.type(p.getByPlaceholder('كلمة المرور'), 'Demo@123456');
  await t.click(p.locator('button[type=submit]'));
  await p.waitForSelector('text=حضور اليوم', { timeout: 60000 });
  t.caption('نظرة فورية: عدد الطلاب، الحضور اليوم، التحصيل المالي ومؤشر أداء الامتحانات');
  await sleep(1200);
  await t.scroll(480, 1500); await sleep(700); await t.scroll(-480, 900);

  // add a student
  t.caption('إضافة طالب جديد في ثوانٍ: الاسم، رقم الطالب، رقم ولي الأمر، والمجموعة');
  await t.click(p.getByRole('button', { name: 'إضافة طالب' }));
  await sleep(500);
  await t.type(p.getByPlaceholder('مثال: أحمد خالد عبد الرحمن'), NAME);
  await t.type(p.getByPlaceholder('010XXXXXXXX'), PHONE, { delay: 40 });
  await t.type(p.getByPlaceholder('011XXXXXXXX'), GUARDIAN_PHONE, { delay: 40 });
  await t.type(p.getByPlaceholder('الصف الثالث الثانوي'), 'الصف الثالث الثانوي');
  await t.type(p.getByPlaceholder('جروب 1 - السبت 4م'), 'مجموعة السبت');
  await t.click(p.getByRole('button', { name: 'حفظ وإضافة الطالب' }));
  try { await p.waitForSelector('text=تم إنشاء حساب الطالب', { timeout: 40000 }); } catch (e) { await p.screenshot({ path: OUT + 'fail-save.png' }); console.log((await p.innerText('body')).slice(0, 600)); throw e; }
  const body = await p.innerText('body');
  STU = body.match(/STU-[A-Z0-9]+/)[0];
  PAR = body.match(/PAR-[A-Z0-9]+/)[0];
  fs.writeFileSync(CODES, JSON.stringify({ STU, PAR }));
  console.log('codes', STU, PAR);
  t.caption('المنصة تولّد كود الطالب وكود ولي الأمر تلقائيًا، وتبعتهم على واتساب بضغطة');
  await sleep(1500);
  await t.click(p.getByRole('button', { name: 'تم', exact: true }), { zoom: 1.4 });
  await sleep(600);

  // attendance
  t.caption('تسجيل الحضور والغياب بضغطة واحدة — أو بمسح كود QR من الكاميرا');
  await t.click(tab(p, 'الطلاب والتحضير'), { zoom: 1.4 });
  await sleep(1200);
  const attRow = p.locator('div').filter({ hasText: NAME }).filter({ has: p.getByRole('button', { name: 'حاضر', exact: true }) }).last();
  await t.click(attRow.getByRole('button', { name: 'حاضر', exact: true }), { zoom: 1.9 });
  await sleep(1200);

  // payment
  t.caption('متابعة الاشتراكات الشهرية وتسجيل الدفع: كاش أو محفظة إلكترونية');
  await t.click(tab(p, 'الاشتراكات والمالية'), { zoom: 1.4 });
  await sleep(1500);
  const payRow = p.locator('div').filter({ hasText: NAME }).filter({ has: p.getByRole('button', { name: 'تسجيل الدفع' }) }).last();
  await t.click(payRow.getByRole('button', { name: 'تسجيل الدفع' }), { zoom: 1.8 });
  await sleep(800);
  await t.select(p.locator('select').last(), 'محفظة إلكترونية');
  await t.click(p.getByRole('button', { name: 'تأكيد وحفظ الدفع' }), { zoom: 1.8 });
  await sleep(1800);

  // exam grade
  t.caption('رصد درجات الامتحانات وإرسال النتيجة لولي الأمر على واتساب');
  await t.click(tab(p, 'الامتحانات والأداء'), { zoom: 1.4 });
  await sleep(1500);
  const examSel = p.locator('select').filter({ hasText: NAME }).first();
  await t.select(examSel, NAME);
  await t.type(p.getByPlaceholder('اسم الامتحان'), 'امتحان الباب الأول');
  await t.type(p.getByPlaceholder('الدرجة'), '46', { delay: 80 });
  const maxField = p.getByPlaceholder('النهاية');
  await maxField.first().fill('');
  await t.type(maxField, '50', { delay: 80 });
  await t.click(p.getByRole('button', { name: 'رصد الدرجة' }), { zoom: 1.8 });
  await sleep(2000);

  // back home: show dashboard updated
  t.caption('وكل الأرقام والتقارير بتتحدّث لحظيًا — من غير ورق ولا إكسيل');
  await t.click(tab(p, 'الرئيسية'), { zoom: 1.4 });
  await sleep(1500);
  await t.scroll(500, 1500); await sleep(1000); await t.scroll(500, 1500); await sleep(1200);
}
await sleep(3500); // let portal cards sync
await t.finish(OUT + 'act1-teacher.mp4');
}

// ============================== ACT 2/3 — STUDENT & GUARDIAN ==============================
async function portalAct(file, code, phone, label, caps) {
  const r = await launch(label, OUT);
  const p = r.page;
  await r.open(STUDENT_BASE + '/portal', p.getByPlaceholder('STU-XXXXX')); await sleep(2000);
  r.caption(caps[0]);
  await r.type(p.getByPlaceholder('STU-XXXXX'), code, { delay: 55 });
  await r.type(p.getByPlaceholder('01XXXXXXXXX'), phone, { delay: 55 });
  await r.click(p.getByRole('button', { name: 'عرض بيانات الطالب' }), { zoom: 1.6 });
  await p.waitForSelector('text=سجل الحضور', { timeout: 30000 });
  r.caption(caps[1]);
  await sleep(1800);
  r.caption(caps[2]);
  await r.scroll(400, 1300); await sleep(1300);
  await r.scroll(400, 1300); await sleep(1300);
  await r.scroll(400, 1300); await sleep(1500);
  await r.scroll(-1200, 1800); await sleep(800);
  await r.finish(OUT + file);
}
if (STAGE === 'act2' || STAGE === 'act3') {
  ({ STU, PAR } = JSON.parse(fs.readFileSync(CODES, 'utf8')));
  if (STAGE === 'act2') await portalAct('act2-student.mp4', STU, PHONE, 'student', ['الطالب يدخل بوابته بكوده ورقم هاتفه — بدون كلمة سر أو تحميل تطبيق', 'بطاقة الطالب الشخصية بكود QR لتسجيل الحضور', 'حالة الاشتراك، سجل الحضور، ودرجات الامتحانات — محدّثة فورًا']);
  else await portalAct('act3-guardian.mp4', PAR, GUARDIAN_PHONE, 'guardian', ['ولي الأمر يتابع ابنه بكوده الخاص ورقم هاتفه', 'يطمّن على الحضور والغياب لحظة بلحظة', 'ويعرف المدفوعات والدرجات أول بأول — شفافية كاملة بينك وبين أولياء الأمور']);
}

// ============================== JOIN ==============================
if (STAGE === 'join') {
  const { chromium } = await import('playwright');
  const { renderCard } = await import('./lib.mjs');
  const logo = 'data:image/png;base64,' + fs.readFileSync(fileURLToPath(new URL('../../../web-teacher/public/icon-512.png', import.meta.url))).toString('base64');
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  await renderCard(b, { title: 'أدِر سنترك بالكامل من مكان واحد', sub: 'الحضور • الاشتراكات • الامتحانات • متابعة أولياء الأمور', logo }, OUT + 'intro.png');
  await renderCard(b, { title: 'جرّب Nexora Edu الآن', sub: 'منصة متكاملة للمدرسين والسناتر — حضور، اشتراكات، امتحانات أونلاين وبوابة للطالب وولي الأمر', logo }, OUT + 'outro.png');
  await b.close();
  const card = (png, out) => { const r = spawnSync(ffmpegPath, ['-y', '-loop', '1', '-framerate', '30', '-t', '3.6', '-i', png, '-vf', 'fps=30,fade=t=in:st=0:d=0.6,fade=t=out:st=3:d=0.6,format=yuv420p', '-c:v', 'libx264', '-crf', '17', out], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr.slice(-800)); };
  card(OUT + 'intro.png', OUT + 'intro.mp4'); card(OUT + 'outro.png', OUT + 'outro.mp4');
  const files = ['intro.mp4', 'act1-teacher.mp4', 'act1b-qr.mp4', 'act2-student.mp4', 'act3-guardian.mp4', 'outro.mp4'].map((f) => OUT + f);
  const dur = (f) => { const r = spawnSync(ffmpegPath, ['-i', f], { encoding: 'utf8' }); const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/); return +m[1] * 3600 + +m[2] * 60 + +m[3]; };
  const d = files.map(dur); const X = 0.7;
  const inputs = files.flatMap((f) => ['-i', f]);
  let fc = '', prev = '0:v', acc = d[0];
  for (let i = 1; i < files.length; i++) {
    const out = i === files.length - 1 ? 'v' : `x${i}`;
    fc += `[${prev}][${i}:v]xfade=transition=fade:duration=${X}:offset=${(acc - X).toFixed(2)}[${out}];`;
    prev = out; acc += d[i] - X;
  }
  fc = fc.replace(/;$/, '').replace(/\[v\]$/, '[vv];[vv]format=yuv420p[v]');
  const r = spawnSync(ffmpegPath, ['-y', ...inputs, '-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', OUT + 'nexora-promo.mp4'], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stderr.slice(-2000)); process.exit(1); }
  console.log('DONE', OUT + 'nexora-promo.mp4', d.map((x) => x.toFixed(1)));
}
