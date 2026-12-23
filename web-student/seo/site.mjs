import fs from 'node:fs';
import path from 'node:path';
import { stages, subjects, matchesStage, matchesSubject, subjectPath, explorePath } from './arabic-catalog.mjs';

const origin = 'https://nexoraedu.app';
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const link = (href, label) => '<a href="' + esc(href) + '">' + esc(label) + '</a>';
const list = items => '<ul>' + items.map(x => '<li>' + x + '</li>').join('') + '</ul>';
const stagePath = s => '/stages/' + s.id + '/';
const govNames = [
  ['cairo','القاهرة'],['giza','الجيزة'],['alexandria','الإسكندرية'],['qalyubia','القليوبية'],
  ['dakahlia','الدقهلية'],['sharqia','الشرقية'],['gharbia','الغربية'],['menoufia','المنوفية'],
  ['beheira','البحيرة'],['kafr-el-sheikh','كفر الشيخ'],['damietta','دمياط'],['port-said','بورسعيد'],
  ['ismailia','الإسماعيلية'],['suez','السويس'],['fayoum','الفيوم'],['beni-suef','بني سويف'],
  ['minya','المنيا'],['asyut','أسيوط'],['sohag','سوهاج'],['qena','قنا'],['luxor','الأقصر'],
  ['aswan','أسوان'],['red-sea','البحر الأحمر'],['matrouh','مطروح'],['new-valley','الوادي الجديد'],
  ['north-sinai','شمال سيناء'],['south-sinai','جنوب سيناء'],
];

function documentPage(url, title, description, body) {
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>' + esc(title) + ' | NexoraEdu</title><meta name="description" content="' + esc(description) + '">' +
    '<link rel="canonical" href="' + origin + esc(url) + '"><link rel="icon" href="/favicon-96.png" sizes="96x96" type="image/png">' +
    '<style>body{margin:0;background:#f5f8ff;color:#172554;font:17px/1.8 system-ui,Arial,sans-serif}header,main,footer{max-width:960px;margin:auto;padding:20px}header,footer{display:flex;gap:18px;align-items:center;flex-wrap:wrap}header img{width:40px;height:40px}a{color:#1747c7;text-underline-offset:3px}a:focus-visible{outline:3px solid #0d9488;outline-offset:3px}main{background:white;border-radius:18px;box-sizing:border-box}h1{font-size:clamp(26px,5vw,42px);line-height:1.4}h2{font-size:24px;margin-top:28px}ul{padding-inline-start:24px}li{margin:6px 0}.links{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px}.cta{display:inline-block;background:#2447d8;color:white;padding:8px 18px;border-radius:10px;text-decoration:none}.crumb{font-size:14px;color:#475569}.note{color:#475569}</style>' +
    '</head><body><header><a href="/"><img src="/icon-192.png" alt="NexoraEdu" width="40" height="40"></a>' +
    '<nav aria-label="التنقل الرئيسي">' + link('/subjects/', 'المواد') + ' · ' + link('/stages/', 'المراحل') + ' · ' + link('/explore', 'دليل المدرسين') + '</nav></header>' +
    '<main>' + body + '</main><footer>' + link('/', 'الرئيسية') + ' · ' + link('/subjects/', 'دليل المواد') + '</footer></body></html>';
}
const crumbs = items => '<nav class="crumb" aria-label="مسار الصفحة">' + items.map(([url, label]) => link(url, label)).join(' ‹ ') + '</nav>';
const grid = items => '<ul class="links">' + items.map(x => '<li>' + x + '</li>').join('') + '</ul>';
const cta = (url, label) => '<p><a class="cta" href="' + esc(url) + '">' + esc(label) + '</a></p>';
const stageSubjects = stage => subjects.filter(s => s.stages.includes(stage.id));

export function createSeoSite(root) {
  // Only approved, public profiles from an explicitly supplied snapshot are rendered.
  const snapshot = process.env.NEXORA_PUBLIC_TEACHERS_FILE;
  const raw = snapshot ? JSON.parse(fs.readFileSync(path.resolve(root, snapshot), 'utf8')) : [];
  if (!Array.isArray(raw)) throw new Error('Public teacher snapshot must be an array');
  const teachers = raw.filter(t => t && t.approvalStatus === 'approved' && t.isPubliclyVisible === true &&
    t.listingStatus === 'PUBLISHED' && t.commissionSuspended !== true &&
    /^[A-Za-z0-9_-]{1,128}$/.test(t.teacherId || '') && typeof t.displayName === 'string' &&
    Array.isArray(t.subjects) && Array.isArray(t.gradeLevels));
  const pages = new Map();
  const add = (url, title, desc, body) => pages.set(url, documentPage(url, title, desc, body));
  const stageLinks = grid(stages.map(s => link(stagePath(s), s.name)));
  const subjectLinks = grid(subjects.map(s => link(subjectPath(s), s.name)));
  add('/subjects/', 'دليل المواد الدراسية', 'اختر المادة والمرحلة للوصول إلى دليل المدرسين في مصر.',
    crumbs([['/','الرئيسية']]) + '<h1>دليل المواد الدراسية</h1><p>اختار المادة اللي بتدور عليها، وبعدها المرحلة الدراسية لمقارنة خيارات الشرح.</p>' +
    subjectLinks + '<h2>تصفح حسب المرحلة</h2>' + stageLinks);
  add('/stages/', 'دليل المراحل الدراسية', 'تصفح المواد والمدرسين حسب المرحلة والصف الدراسي.',
    crumbs([['/','الرئيسية']]) + '<h1>المراحل الدراسية</h1><p>ابدأ بمرحلة الطالب للوصول إلى المواد المناسبة.</p>' + stageLinks);
  for (const stage of stages) {
    add(stagePath(stage), stage.name + ' والمواد الدراسية', 'دليل المواد والمدرسين لمرحلة ' + stage.name + '.',
      crumbs([['/','الرئيسية'],['/stages/','المراحل']]) + '<h1>' + esc(stage.name) + '</h1><p>' + esc(stage.focus) + '</p>' +
      '<h2>الصفوف والتخصصات</h2>' + list(stage.grades.map(esc)) + '<h2>المواد المتاحة للتصفح</h2>' +
      grid(stageSubjects(stage).map(s => link(subjectPath(s, stage), s.name))) +
      cta(explorePath(null, stage), 'افتح دليل المدرسين لهذه المرحلة'));
  }
  for (const subject of subjects) {
    const relevant = stages.filter(s => subject.stages.includes(s.id));
    add(subjectPath(subject), 'مدرسين ' + subject.name + ' في مصر', 'تصفح خيارات شرح ' + subject.name + ' حسب المرحلة.',
      crumbs([['/','الرئيسية'],['/subjects/','المواد']]) + '<h1>مدرسين ' + esc(subject.name) + '</h1>' +
      '<p>' + esc(subject.tip) + '</p><h2>اختار المرحلة</h2>' +
      grid(relevant.map(s => link(subjectPath(subject, s), s.name))) + cta(explorePath(subject), 'تصفح دليل المدرسين'));
    for (const stage of relevant) {
      const matching = teachers.filter(t => t.subjects.some(v => matchesSubject(v, subject.id)) &&
        t.gradeLevels.some(v => matchesStage(v, stage.id)));
      const title = 'مدرس ' + subject.name + ' ل' + (stage.name.startsWith('ال') ? stage.name.slice(1) : stage.name);
      const grades = stage.grades.map(g => esc(subject.name + ' ' + g));
      add(subjectPath(subject, stage), title, 'دليل شرح ' + subject.name + ' لطلاب ' + stage.name + ' وخيارات اختيار المدرس.',
        crumbs([['/','الرئيسية'],['/subjects/','المواد'],[subjectPath(subject),subject.name]]) +
        '<h1>' + esc(title) + '</h1><p>' + esc(stage.focus) + ' ' + esc(subject.tip) + '</p>' +
        '<h2>الصفوف التي تقدر تبحث عنها</h2>' + list(grades) +
        '<h2>قبل حجز درس ' + esc(subject.name) + '</h2><p>حدد الصف والمنطقة وطريقة الدراسة المناسبة. قارن المواعيد والسعر ومكان المجموعة في ملف المدرس قبل إرسال طلب الاشتراك.</p>' +
        (matching.length ? '<h2>مدرسون منشورون في الدليل</h2>' + list(matching.map(t => link('/directory/teacher/' + t.teacherId + '/', t.displayName))) : '') +
        (matching.some(t => t.serviceModes?.includes('OFFLINE')) ? '<h2>التصفح حسب المحافظة</h2>' +
          grid(govNames.filter(([, gov]) => matching.some(t => t.governorate === gov && t.serviceModes?.includes('OFFLINE')))
            .map(([slug, gov]) => link(subjectPath(subject, stage) + slug + '/', gov))) : '') +
        cta(explorePath(subject, stage), 'ابحث عن مدرس ' + subject.name) +
        '<h2>مواد ومراحل مرتبطة</h2>' + grid(relevant.filter(s => s.id !== stage.id).map(s => link(subjectPath(subject, s), subject.name + ' — ' + s.name))) +
        grid(stageSubjects(stage).filter(s => s.id !== subject.id).map(s => link(subjectPath(s, stage), s.name))));
      for (const [slug, gov] of govNames) {
        const local = matching.filter(t => t.governorate === gov && t.serviceModes?.includes('OFFLINE'));
        if (!local.length) continue;
        const url = subjectPath(subject, stage) + slug + '/';
        add(url, title + ' في ' + gov, 'مدرسو ' + subject.name + ' لمرحلة ' + stage.name + ' في ' + gov + '.',
          crumbs([['/','الرئيسية'],[subjectPath(subject, stage),title]]) +
          '<h1>' + esc(title + ' في ' + gov) + '</h1><p>' + esc(subject.tip) + '</p><h2>مدرسون حضوريون</h2>' +
          list(local.map(t => link('/directory/teacher/' + t.teacherId + '/', t.displayName))) +
          cta(explorePath(subject, stage, gov), 'افتح الدليل في ' + gov));
      }
    }
  }
  for (const [slug, gov] of govNames) {
    const local = teachers.filter(t => t.governorate === gov && t.serviceModes?.includes('OFFLINE'));
    if (!local.length) continue;
    add('/locations/' + slug + '/', 'مدرسين وسناتر في ' + gov, 'تصفح المدرسين الحضوريين في ' + gov + '.',
      crumbs([['/','الرئيسية']]) + '<h1>مدرسين حضوريين في ' + esc(gov) + '</h1>' +
      list(local.map(t => link('/directory/teacher/' + t.teacherId + '/', t.displayName))) +
      cta(explorePath(null, null, gov), 'تصفح الدليل في ' + gov));
  }
  for (const t of teachers) {
    const name = t.displayName;
    const body = crumbs([['/','الرئيسية'],['/explore','دليل المدرسين']]) +
      '<h1>' + esc(name) + '</h1><p>' + esc(t.bio || 'ملف مدرس في دليل NexoraEdu') + '</p>' +
      '<h2>المواد والمرحلة</h2>' + list(t.subjects.map(esc)) + list(t.gradeLevels.map(esc)) +
      (t.governorate ? '<p>المحافظة ' + esc(t.governorate) + '</p>' : '') +
      cta('/teacher/' + t.teacherId, 'عرض المجموعات وطلب الاشتراك');
    add('/directory/teacher/' + t.teacherId + '/', name + ' | دليل المدرسين', t.bio || 'ملف ' + name + ' في دليل NexoraEdu.', body);
  }
  const urls = ['/', '/explore', '/pricing', '/terms', '/refund', '/contact', '/privacy', ...pages.keys()];
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map(u => '<url><loc>' + origin + esc(u) + '</loc></url>').join('') + '</urlset>\n';
  return { pages, sitemap };
}

export function seoPlugin(root) {
  let site;
  let outputDirectory;
  let isBuild = false;
  const getSite = () => site ??= createSeoSite(root);
  return {
    name: 'nexora-arabic-seo',
    configResolved(config) {
      isBuild = config.command === 'build';
      outputDirectory = path.resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url || '/', 'http://localhost').pathname;
        const current = getSite();
        const html = current.pages.get(pathname);
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (pathname === '/sitemap.xml') {
          res.setHeader('Content-Type', 'application/xml; charset=utf-8'); return res.end(req.method === 'HEAD' ? '' : current.sitemap);
        }
        if (html) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(req.method === 'HEAD' ? '' : html);
        }
        if (current.pages.has(pathname + '/')) { res.statusCode = 301; res.setHeader('Location', pathname + '/' + (req.url.includes('?') ? '?' + req.url.split('?')[1] : '')); return res.end(); }
        next();
      });
    },
    closeBundle() {
      if (!isBuild) return;
      const out = outputDirectory;
      for (const [url, html] of getSite().pages) {
        const dir = path.join(out, ...url.split('/').filter(Boolean));
        fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'index.html'), html);
      }
      fs.writeFileSync(path.join(out, 'sitemap.xml'), getSite().sitemap);
    },
  };
}
