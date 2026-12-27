// Three promo videos: teacher / student / guardian. Run one stage per process:
//   node videos.mjs teacher-a | teacher-b | student | guardian | join-teacher | join-student | join-guardian
// Prereq: demo stack up with a FRESH seed (docker compose -f docker-compose.demo.yml up -d).
import { launch, sleep, renderCard } from './lib.mjs';
import { spawnSync } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const BASE = 'http://127.0.0.1:5173';
const STUDENT_BASE = 'http://127.0.0.1:5175'; // web-student
const OUT = (process.env.PROMO_OUT || 'D:/My Projects/Nexora-Edu/promo-videos/latest') + '/';
fs.mkdirSync(OUT, { recursive: true });
const STAGE = process.argv[2];
const tab = (p, n) => p.getByRole('button', { name: n }).first();
const shot = (p, n) => p.screenshot({ path: OUT + 'fail-' + n + '.png' }).catch(() => {});
/** Run a scene; a failing scene is logged (with a screenshot) and the recording continues. */
const scene = async (p, name, fn) => { try { await fn(); } catch (e) { console.log('SCENE FAILED:', name, String(e.message).split('\n')[0]); await shot(p, name); } };

// ============================ TEACHER A: account, students, assistants ============================
if (STAGE === 'teacher-a') {
  const t = await launch('ta', OUT);
  const p = t.page;
  await t.open(BASE, p.getByPlaceholder('البريد الإلكتروني')); await sleep(1500);
  t.caption('الخطوة ١: أنشئ حساب المدرّس المجاني في أقل من دقيقة — بدون بطاقة بنكية');
  await t.click(p.getByRole('button', { name: 'إنشاء حساب جديد' }));
  const f = p.locator('form input:visible');
  await t.type(f.nth(0), 'أ. سارة علي');
  await t.type(f.nth(1), 'كيمياء');
  await t.type(f.nth(2), 'الثانوية العامة');
  await t.type(f.nth(3), '01022233344', { delay: 40 });
  await t.type(f.nth(4), `sara.${Date.now() % 1000000}@demo.test`, { delay: 35 });
  await t.type(f.nth(5), 'Demo@123456', { delay: 40 });
  await t.click(p.getByRole('button', { name: /إنشاء حساب معلم مجاني/ }));
  await p.waitForSelector('text=حضور اليوم المباشر', { timeout: 60000 });
  t.caption('تم إنشاء حسابك — لوحة التحكم جاهزة، وكل شيء يبدأ من هنا');
  await sleep(2500);

  await scene(p, 'add-students', async () => {
    t.caption('الخطوة ٢: أضف طلابك — الاسم وأرقام الطالب وولي الأمر والمجموعة');
    const students = [
      ['يوسف أحمد منصور', '01066610001', '01166610001', 'مجموعة الأحد'],
      ['ملك محمود فؤاد', '01066610002', '01166610002', 'مجموعة الأحد'],
    ];
    for (let i = 0; i < students.length; i++) {
      const [name, ph, gph, grp] = students[i];
      await t.click(p.getByRole('button', { name: 'إضافة طالب' }).first());
      await sleep(500);
      await t.type(p.getByPlaceholder('مثال: أحمد خالد عبد الرحمن'), name);
      await t.type(p.getByPlaceholder('010XXXXXXXX'), ph, { delay: 35 });
      await t.type(p.getByPlaceholder('011XXXXXXXX'), gph, { delay: 35 });
      await t.type(p.getByPlaceholder('الصف الثالث الثانوي'), 'الصف الثالث الثانوي', { delay: 30 });
      await t.type(p.getByPlaceholder('جروب 1 - السبت 4م'), grp, { delay: 30 });
      await t.click(p.getByRole('button', { name: 'حفظ وإضافة الطالب' }));
      await p.waitForSelector('text=تم إنشاء حساب الطالب', { timeout: 40000 });
      if (i === 0) t.caption('المنصة تولّد كود الطالب وكود ولي الأمر تلقائيًا — وتبعتهم لهم على واتساب');
      await sleep(i === 0 ? 3200 : 1500);
      await t.click(p.getByRole('button', { name: 'تم', exact: true }), { zoom: 1.3 });
      await sleep(500);
    }
    t.caption('ممكن كمان تستورد قائمة طلابك كاملة من ملف Excel بضغطة واحدة');
    await t.click(tab(p, 'الطلاب والمجموعات'), { zoom: 1.3 });
    await sleep(2600);
  });

  await scene(p, 'assistant', async () => {
    t.caption('الخطوة ٣: أضف مساعدين لسنترك وحدّد صلاحيات كل واحد منهم');
    await t.click(p.getByRole('button', { name: 'إدارة المساعدين' }), { zoom: 1.3 });
    await sleep(900);
    await t.type(p.getByPlaceholder('مثال: أحمد محمود'), 'منى حسين');
    await t.type(p.getByPlaceholder('assistant@example.com'), `mona.${Date.now() % 100000}@demo.test`, { delay: 35 });
    await t.click(p.getByRole('button', { name: 'توليد تلقائي' }));
    await t.type(p.getByPlaceholder('01XXXXXXXXX'), '01033344455', { delay: 40 });
    t.caption('تحكّم كامل: مسح QR، إدارة الطلاب، تحصيل الاشتراكات، أو رسائل المجموعات');
    const checks = p.locator('input[type=checkbox]:visible');
    const n = await checks.count();
    for (let i = 0; i < Math.min(n, 3); i++) { await t.click(checks.nth(i), { zoom: 1.5 }); }
    await t.click(p.getByRole('button', { name: 'إنشاء حساب المساعد' }), { zoom: 1.5 });
    await sleep(3200);
  });

  await scene(p, 'settings', async () => {
    t.caption('صفحة الإعدادات: تحكّم في الثيم (داكن / فاتح / حسب الجهاز) وتخصيص الهوية');
    await t.click(tab(p, 'الإعدادات'), { zoom: 1.3 });
    await sleep(1600);
    await t.click(p.getByRole('button', { name: 'فاتح' }), { zoom: 1.4 });
    await sleep(1600);
    await t.click(p.getByRole('button', { name: 'داكن' }), { zoom: 1.4 });
    await sleep(1400);
  });
  await t.finish(OUT + 'v1-teacher-a.mp4');
}

// ============================ TEACHER B: attendance, QR, exams, collection, messages ============================
if (STAGE === 'teacher-b') {
  // Real QR card of a seeded student -> fake webcam feed.
  const { chromium } = await import('playwright');
  const b0 = await chromium.launch({ channel: 'msedge', headless: true });
  const p0 = await (await b0.newContext({ viewport: { width: 1280, height: 720 }, locale: 'ar-EG' })).newPage();
  await p0.goto(STUDENT_BASE + '/portal', { waitUntil: 'commit', timeout: 60000 });
  await p0.getByPlaceholder('STU-XXXXX').fill('STU-1012', { timeout: 60000 });
  await p0.getByPlaceholder('01XXXXXXXXX').fill('01000001012');
  await p0.getByRole('button', { name: 'عرض بيانات الطالب' }).click();
  const img = p0.locator('img[alt^="بطاقة QR"]'); await img.waitFor({ timeout: 60000 });
  fs.writeFileSync(OUT + 'card.png', Buffer.from((await img.getAttribute('src')).split(',')[1], 'base64'));
  await b0.close();
  const feed = OUT + 'feed.mjpeg';
  const r0 = spawnSync(ffmpegPath, ['-y', '-loop', '1', '-i', OUT + 'card.png', '-t', '60', '-r', '15', '-vf', 'crop=iw*0.7:ih*0.5:iw*0.15:ih*0.36,scale=-2:560,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=0xffffff', '-c:v', 'mjpeg', '-q:v', '3', '-pix_fmt', 'yuvj420p', '-f', 'mjpeg', feed], { encoding: 'utf8' });
  if (r0.status !== 0) throw new Error(r0.stderr.slice(-600));

  const t = await launch('tb', OUT, { fakeCam: feed });
  const p = t.page;
  p.on('dialog', (d) => d.accept());
  await t.open(BASE, p.getByPlaceholder('البريد الإلكتروني')); await sleep(1000);
  t.caption('بعد فترة استخدام: لوحة مدرّس ببياناته الكاملة — دخول بحسابك في ثوانٍ');
  await t.type(p.getByPlaceholder('البريد الإلكتروني'), 'teacher@demo.test');
  await t.type(p.getByPlaceholder('كلمة المرور'), 'Demo@123456');
  await t.click(p.locator('button[type=submit]'));
  await p.waitForSelector('text=حضور اليوم المباشر', { timeout: 60000 });
  await sleep(1800);

  await scene(p, 'attendance', async () => {
    t.caption('الحضور اليدوي: حاضر، متأخر، غائب أو بعذر — بضغطة واحدة لكل طالب');
    await t.click(tab(p, 'كشف الحضور السريع'), { zoom: 1.3 });
    await sleep(1500);
    await t.click(p.getByRole('button', { name: 'حاضر', exact: true }).first(), { zoom: 1.8 });
    await sleep(500);
    await t.click(p.getByRole('button', { name: 'متأخر', exact: true }).nth(1), { zoom: 1.8 });
    await sleep(500);
    await t.click(p.getByRole('button', { name: 'غائب', exact: true }).nth(2), { zoom: 1.8 });
    await sleep(1500);
  });

  await scene(p, 'qr', async () => {
    t.caption('أو سجّل الحضور بمسح كود QR من بطاقة الطالب — أسرع وبدون أخطاء');
    await t.click(p.getByRole('button', { name: 'مسح QR' }).first());
    await sleep(4500);
    t.caption('تم التعرّف على الطالب وتسجيل حضوره فورًا — وولي الأمر يتم إشعاره');
    await sleep(3200);
    await p.mouse.click(446, 167); await sleep(700);
    await p.keyboard.press('Escape'); await sleep(500);
  });

  const EXAM = 'امتحان الباب الثاني';
  await scene(p, 'exam', async () => {
    t.caption('إنشاء امتحان في ثوانٍ: اختر مجموعتك والباب وعدد الأسئلة من بنك الأسئلة');
    await t.click(tab(p, 'الامتحانات والجدول'), { zoom: 1.3 });
    await sleep(1200);
    await t.click(p.getByRole('button', { name: /بنك الأسئلة والامتحانات الذكي/ }).first(), { zoom: 1.3 });
    await sleep(900);
    await t.click(p.getByRole('button', { name: 'توليد الامتحانات' }), { zoom: 1.4 });
    await sleep(700);
    await t.type(p.getByPlaceholder('عنوان الامتحان'), EXAM);
    await t.click(p.getByRole('button', { name: 'توليد امتحان' }), { zoom: 1.6 });
    await sleep(2200);
    t.caption('انشره أونلاين للطلاب مع الحماية من الغش وتحديد الوقت');
    const card = p.locator('div').filter({ hasText: EXAM }).filter({ has: p.getByRole('button', { name: 'نشر أونلاين' }) }).last();
    await t.click(card.getByRole('button', { name: 'نشر أونلاين' }), { zoom: 1.5 });
    await sleep(1200);
    await t.click(p.getByRole('button', { name: 'نشر الامتحان', exact: true }), { zoom: 1.6 });
    await sleep(2600);
    await p.mouse.click(290, 133);
    await sleep(700);
  });

  await scene(p, 'collect', async () => {
    t.caption('تحصيل الاشتراكات: اعرف مين دفع ومين متأخر وسجّل الدفع كاش أو محفظة');
    await t.click(tab(p, 'الاشتراكات والمدفوعات'), { zoom: 1.3 });
    await sleep(1800);
    await t.click(p.getByRole('button', { name: 'تسجيل الدفع' }).first(), { zoom: 1.7 });
    await sleep(800);
    await t.select(p.locator('select').last(), 'محفظة إلكترونية');
    await t.click(p.getByRole('button', { name: 'تأكيد وحفظ الدفع' }), { zoom: 1.7 });
    await sleep(2200);
  });

  await scene(p, 'messages', async () => {
    t.caption('أرسل رسائل وإعلانات لمجموعاتك — واتساب وإشعارات داخل المنصة');
    await t.click(tab(p, 'رسائل المجموعات'), { zoom: 1.3 });
    await sleep(1300);
    await t.type(p.getByPlaceholder('عنوان الإعلان'), 'موعد حصة المراجعة');
    await t.type(p.getByPlaceholder('نص الرسالة...'), 'حصة المراجعة النهائية يوم السبت الساعة ٤ م — برجاء الالتزام بالموعد وإحضار الأدوات.', { delay: 28 });
    await t.click(p.getByRole('button', { name: 'إرسال فوري' }), { zoom: 1.6 });
    await sleep(2800);
    t.caption('وكل ده من مكان واحد — راجع لوحة الإحصائيات لحظة بلحظة');
    await t.click(tab(p, 'لوحة التحكم'), { zoom: 1.3 });
    await sleep(1500); await t.scroll(500, 1400); await sleep(1500);
  });
  await t.finish(OUT + 'v1-teacher-b.mp4');
}

// ============================ STUDENT ============================
const portalLogin = async (r, p, code, phone, who) => {
  await r.open(STUDENT_BASE + '/portal', p.getByPlaceholder('STU-XXXXX')); await sleep(1800);
  await r.type(p.getByPlaceholder('STU-XXXXX'), code, { delay: 55 });
  await r.type(p.getByPlaceholder('01XXXXXXXXX'), phone, { delay: 55 });
  await r.click(p.getByRole('button', { name: 'عرض بيانات الطالب' }), { zoom: 1.6 });
  await p.waitForSelector('text=سجل الحضور', { timeout: 40000 });
};

if (STAGE === 'student') {
  const r = await launch('st', OUT);
  const p = r.page;
  p.on('dialog', (d) => d.accept());
  r.caption('الطالب يفتح بوابته من أي موبايل: كوده + رقم هاتفه — من غير كلمة سر ولا تحميل');
  await portalLogin(r, p, 'STU-1015', '01000001015');
  r.caption('بطاقة الطالب: بياناته، مدرّسه، موعد مجموعته وكود QR الخاص به للحضور');
  await sleep(3200);
  await scene(p, 'student-subs', async () => {
    r.caption('اشتراكاته: المدفوع والمتأخر والمبلغ المستحق شهرًا بشهر');
    await r.scroll(420, 1400); await sleep(2600);
    r.caption('سجل حضوره وغيابه ونسبة الالتزام بكل حصة');
    await r.scroll(420, 1400); await sleep(2600);
  });
  await scene(p, 'student-grades', async () => {
    r.caption('درجات امتحاناته بالترتيب: كل امتحان ودرجته من إجمالي الدرجة');
    await p.locator('text=درجات الامتحانات').first().scrollIntoViewIfNeeded();
    await sleep(2600);
  });
  await scene(p, 'student-exam', async () => {
    r.caption('وهنا الامتحانات الأونلاين اللي نشرها المدرّس — اضغط «بدء الامتحان»');
    await p.locator('text=الامتحانات الأونلاين').first().scrollIntoViewIfNeeded();
    await sleep(1200);
    await r.click(p.getByRole('button', { name: 'عرض الامتحانات المتاحة' }), { zoom: 1.5 });
    await sleep(600);
    await r.type(p.locator('input[placeholder="01XXXXXXXXX"]:visible').first(), '01000001015', { delay: 50 });
    await r.click(p.getByRole('button', { name: 'متابعة' }), { zoom: 1.5 });
    await p.waitForSelector('text=بدء الامتحان', { timeout: 30000 });
    await sleep(1200);
    await r.click(p.getByRole('button', { name: 'بدء الامتحان' }).first(), { zoom: 1.5 });
    await sleep(1200);
    r.caption('تعليمات الامتحان وقواعد الحماية من الغش قبل البدء');
    await sleep(3200);
    await r.click(p.getByRole('button', { name: 'أوافق وابدأ' }), { zoom: 1.5 });
    await p.waitForSelector('text=تسليم الامتحان', { timeout: 30000 });
    await sleep(1200);
    r.caption('الطالب يجاوب على أسئلة الاختيار من متعدد وصح/خطأ والإجابات القصيرة — والوقت محسوب');
    // tag answerable controls in page order
    const plan = await p.evaluate(() => {
      const items = [];
      const seen = new Set();
      document.querySelectorAll('input[type=radio]').forEach((rd) => {
        if (seen.has(rd.name)) return; seen.add(rd.name);
        const opts = [...document.querySelectorAll(`input[type=radio][name="${CSS.escape(rd.name)}"]`)];
        items.push({ el: opts[Math.min(1, opts.length - 1)].closest('label') || opts[1], kind: 'click' });
      });
      document.querySelectorAll('input[placeholder="اكتب إجابتك"]').forEach((e) => items.push({ el: e, kind: 'fill' }));
      document.querySelectorAll('textarea').forEach((e) => items.push({ el: e, kind: 'fill' }));
      const tf = [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'صح');
      tf.forEach((b) => items.push({ el: b, kind: 'click' }));
      items.forEach((it) => (it.top = it.el.getBoundingClientRect().top + scrollY));
      items.sort((a, b) => a.top - b.top);
      items.forEach((it, i) => it.el.setAttribute('data-pr', String(i)));
      return items.map((it) => it.kind);
    });
    for (let i = 0; i < plan.length; i++) {
      const loc = p.locator(`[data-pr="${i}"]`);
      if (plan[i] === 'fill') await r.type(loc, 'الإجابة الصحيحة', { zoom: 1, delay: 40 });
      else await r.click(loc, { zoom: 1, hold: 90 });
    }
    await sleep(800);
    r.caption('بعد التسليم تظهر درجته فورًا مع الإجابات الصحيحة والشرح');
    await r.click(p.getByRole('button', { name: 'تسليم الامتحان' }).last(), { zoom: 1.5 });
    await p.waitForSelector('text=رجوع', { timeout: 30000 });
    await sleep(3500);
    await r.scroll(500, 1500); await sleep(2200);
    await r.scroll(-1200, 1000);
    await r.click(p.getByRole('button', { name: 'رجوع' }).last(), { zoom: 1.4 });
    await sleep(2200);
  });
  await scene(p, 'student-more-teacher', async () => {
    r.caption('لو عند أكتر من مدرّس؟ يضيف كود كل مدرّس ويتنقل بينهم من نفس الشاشة');
    await r.scroll(-2000, 1200);
    await r.click(p.getByRole('button', { name: 'طالب آخر' }), { zoom: 1.5 });
    await sleep(500);
    await r.type(p.getByPlaceholder('STU-XXXXX'), 'STU-2003', { delay: 55 });
    await r.type(p.getByPlaceholder('01XXXXXXXXX'), '01000002003', { delay: 55 });
    await r.click(p.getByRole('button', { name: 'عرض بيانات الطالب' }), { zoom: 1.6 });
    await p.waitForSelector('text=سجل الحضور', { timeout: 40000 });
    await sleep(2800);
    r.caption('ده المدرّس التاني بنفس الطريقة — اشتراكاته وحضوره ودرجاته');
    await r.scroll(420, 1400); await sleep(2200);
    await r.scroll(-2000, 1200); await sleep(600);
  });
  await r.finish(OUT + 'v2-student.mp4');
}

// ============================ GUARDIAN ============================
if (STAGE === 'guardian') {
  const r = await launch('gd', OUT);
  const p = r.page;
  r.caption('ولي الأمر يدخل بالكود الخاص به (PAR) ورقم هاتفه — يتابع ابنه من غير ما يسأل حد');
  await portalLogin(r, p, 'PAR-1020', '01110001020');
  r.caption('بيانات الابن: المدرّس والمجموعة وموعد الحصة');
  await sleep(3200);
  await scene(p, 'guardian-subs', async () => {
    r.caption('الاشتراكات: اللي اتدفع واللي متأخر والمبلغ المستحق شهرًا بشهر');
    await r.scroll(420, 1400); await sleep(2800);
  });
  await scene(p, 'guardian-att', async () => {
    r.caption('الحضور والغياب بتاريخ كل حصة، ونسبة الالتزام الشهرية');
    await r.scroll(420, 1400); await sleep(3000);
  });
  await scene(p, 'guardian-grades', async () => {
    r.caption('درجات امتحانات ابنه أول بأول — بما فيها الامتحانات الأونلاين');
    await p.locator('text=درجات الامتحانات').first().scrollIntoViewIfNeeded();
    await sleep(3200);
  });
  await scene(p, 'guardian-second', async () => {
    r.caption('عنده أكتر من ابن؟ يضيف كود كل ابن ويتنقل بينهم بسهولة');
    await r.scroll(-3000, 1200);
    await r.click(p.getByRole('button', { name: 'طالب آخر' }), { zoom: 1.5 });
    await sleep(500);
    await r.type(p.getByPlaceholder('STU-XXXXX'), 'PAR-1021', { delay: 55 });
    await r.type(p.getByPlaceholder('01XXXXXXXXX'), '01110001021', { delay: 55 });
    await r.click(p.getByRole('button', { name: 'عرض بيانات الطالب' }), { zoom: 1.6 });
    await p.waitForSelector('text=سجل الحضور', { timeout: 40000 });
    await sleep(3000);
    r.caption('نفس المتابعة الكاملة للابن التاني: اشتراكاته وحضوره ودرجاته');
    await r.scroll(420, 1400); await sleep(2200);
    await r.scroll(420, 1400); await sleep(2400);
  });
  await r.finish(OUT + 'v3-guardian.mp4');
}

// ============================ JOIN ============================
if (STAGE.startsWith('join-')) {
  const kind = STAGE.slice(5);
  const CFG = {
    teacher: { files: ['v1-teacher-a.mp4', 'v1-teacher-b.mp4'], out: 'nexora-teachers.mp4', intro: ['دليلك الكامل لإدارة سنترك مع Nexora Edu', 'من إنشاء الحساب وإضافة الطلاب والمساعدين… إلى الحضور بـQR والامتحانات وتحصيل الاشتراكات والرسائل'], outro: ['ابدأ مجانًا الآن مع Nexora Edu', 'منصة متكاملة للمدرسين والسناتر'] },
    student: { files: ['v2-student.mp4'], out: 'nexora-students.mp4', intro: ['بوابة الطالب في Nexora Edu', 'اشتراكاتك وحضورك وامتحاناتك ودرجاتك في مكان واحد — بكودك فقط'], outro: ['كل ما يخص دراستك… في جيبك', 'اطلب الكود من مدرّسك وادخل بوابتك الآن'] },
    guardian: { files: ['v3-guardian.mp4'], out: 'nexora-guardians.mp4', intro: ['بوابة ولي الأمر في Nexora Edu', 'تابع حضور أبنائك واشتراكاتهم ودرجاتهم لحظة بلحظة'], outro: ['اطمئن على أبنائك في أي وقت', 'اطلب كود ولي الأمر من مدرّس ابنك وادخل الآن'] },
  }[kind];
  const { chromium } = await import('playwright');
  const logo = 'data:image/png;base64,' + fs.readFileSync(fileURLToPath(new URL('../../../web-teacher/public/icon-512.png', import.meta.url))).toString('base64');
  const b = await chromium.launch({ channel: 'msedge', headless: true });
  await renderCard(b, { title: CFG.intro[0], sub: CFG.intro[1], logo }, OUT + `${kind}-intro.png`);
  await renderCard(b, { title: CFG.outro[0], sub: CFG.outro[1], logo }, OUT + `${kind}-outro.png`);
  await b.close();
  const card = (png, out) => { const r = spawnSync(ffmpegPath, ['-y', '-loop', '1', '-framerate', '30', '-t', '3.6', '-i', png, '-vf', 'fps=30,fade=t=in:st=0:d=0.6,fade=t=out:st=3:d=0.6,format=yuv420p', '-c:v', 'libx264', '-crf', '17', out], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr.slice(-800)); };
  card(OUT + `${kind}-intro.png`, OUT + `${kind}-intro.mp4`); card(OUT + `${kind}-outro.png`, OUT + `${kind}-outro.mp4`);
  const files = [`${kind}-intro.mp4`, ...CFG.files, `${kind}-outro.mp4`].map((f) => OUT + f);
  const dur = (f) => { const r = spawnSync(ffmpegPath, ['-i', f], { encoding: 'utf8' }); const m = r.stderr.match(/Duration: (\d+):(\d+):([\d.]+)/); return +m[1] * 3600 + +m[2] * 60 + +m[3]; };
  const d = files.map(dur); const X = 0.7;
  const inputs = files.flatMap((f) => ['-i', f]);
  let fc = '', prev = '0:v', acc = d[0];
  for (let i = 1; i < files.length; i++) {
    const out = i === files.length - 1 ? 'vv' : `x${i}`;
    fc += `[${prev}][${i}:v]xfade=transition=fade:duration=${X}:offset=${(acc - X).toFixed(2)}[${out}];`;
    prev = out; acc += d[i] - X;
  }
  fc += '[vv]format=yuv420p[v]';
  const r = spawnSync(ffmpegPath, ['-y', ...inputs, '-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-movflags', '+faststart', OUT + CFG.out], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stderr.slice(-2000)); process.exit(1); }
  console.log('DONE', OUT + CFG.out, d.map((x) => x.toFixed(1)).join(' '));
}
