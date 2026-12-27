import fs from 'node:fs';
import path from 'node:path';
import { pageMeta, SITE_NAME, subjectsMeta } from './page-meta.mjs';
import { isTestRecord, tidyArabic } from './public-text.mjs';
import { allClasses, classesOf, classPath, classSections, classTeachersPath, isHiddenSubject, stages, subjectLabel, subjects, visibleSubjects, matchesStage, matchesSubject, subjectPath, explorePath } from './arabic-catalog.mjs';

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

const teachersUrl = 'https://teachers.nexoraedu.app/for-teachers';
const facebook = 'https://www.facebook.com/nexoraedu.eg/';

// Header, footer and colors mirror src/components/SiteHeader.tsx, SiteFooter.tsx and src/index.css.
const css = `
:root{color-scheme:light;--bg:#F8FAFC;--card:#FFFFFF;--soft:#EEF2FF;--line:rgba(15,23,42,.11);--text:#0F172A;--muted:#475569;--accent:#1D4ED8}
.dark{color-scheme:dark;--bg:#0B1120;--card:#0F172A;--soft:rgba(59,130,246,.14);--line:rgba(148,163,184,.18);--text:#F9FAFB;--muted:#A8B3C4;--accent:#60A5FA}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--text);font:400 16px/1.8 'IBM Plex Sans Arabic',system-ui,-apple-system,sans-serif}
button{font:inherit;color:inherit;background:none;cursor:pointer}
a{color:var(--accent);text-underline-offset:3px}
a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid #10B981;outline-offset:2px}
.wrap{max-width:1152px;margin:auto;padding:0 16px}
.top{position:sticky;top:0;z-index:10;background:var(--card);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:8px;height:64px}
.brand{display:flex;align-items:center;gap:10px;min-height:44px;color:var(--accent);font-weight:700;white-space:nowrap;text-decoration:none}
.brand img{border-radius:12px}
.gap{flex:1}
.nav{display:none;gap:4px;margin-inline-start:16px}
.nav a,.menu nav a{display:flex;align-items:center;min-height:44px;padding:0 12px;border-radius:12px;color:var(--text);font-size:14px;font-weight:700;text-decoration:none}
.nav a:hover,.menu nav a:hover{background:var(--soft);color:var(--accent)}
.cta{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 18px;border-radius:12px;background:#1D4ED8;color:#fff;font-size:14px;font-weight:700;text-decoration:none;white-space:nowrap}
.cta:hover{background:#1E40AF}
.icon{display:flex;align-items:center;justify-content:center;width:44px;height:44px;flex-shrink:0;border:1px solid var(--line);border-radius:12px;list-style:none;cursor:pointer}
.icon::-webkit-details-marker{display:none}
.sun,.dark .moon{display:none}.dark .sun{display:block}
.menu[open]>summary::before{content:'';position:fixed;inset:0;z-index:1;background:rgba(2,6,23,.5)}
.menu nav{position:fixed;inset-block:0;inset-inline-end:0;z-index:2;width:min(288px,85vw);overflow-y:auto;display:flex;flex-direction:column;gap:4px;padding:72px 16px 24px;background:var(--bg);box-shadow:0 0 40px rgba(2,6,23,.35)}
.menu[open]>summary svg{position:relative;z-index:3}
.menu nav .cta{color:#fff;justify-content:center;margin-top:4px}.menu nav .cta:hover{background:#1E40AF;color:#fff}
main{max-width:1152px;margin:auto;padding:32px 16px 48px}
h1{margin:12px 0;font-size:clamp(26px,5vw,40px);line-height:1.35;font-weight:700}
h2{margin:36px 0 12px;font-size:22px;line-height:1.4;font-weight:700}
h3{margin:0 0 10px;font-size:16px;font-weight:700}
p{color:var(--muted);max-width:75ch}
ul{padding-inline-start:24px}li{margin:6px 0}
.links{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px;padding:0;list-style:none}
.links li{margin:0}
.links a{display:flex;align-items:center;min-height:52px;height:100%;padding:8px 16px;border:1px solid var(--line);border-radius:16px;background:var(--card);color:var(--text);font-weight:600;text-decoration:none}
.links a:hover{border-color:var(--accent);color:var(--accent)}
.crumb{font-size:14px;color:var(--muted)}.crumb a{display:inline-flex;align-items:center;min-height:44px}
.foot{border-top:1px solid var(--line);background:var(--card);color:var(--muted);font-size:13px;font-weight:600}
.foot .wrap{display:grid;grid-template-columns:1fr 1fr;gap:20px 24px;padding-block:24px}
.foot a{display:flex;align-items:center;width:fit-content;min-height:44px;color:inherit;text-decoration:none}
.foot a:hover{color:var(--accent)}.foot .brand{color:var(--accent);font-size:16px}
.foot b{display:block;color:var(--accent);font-size:14px}
.about,.reach{grid-column:1/-1}.about p{margin:6px 0;max-width:320px;line-height:1.7}
.reach{display:grid;grid-template-columns:1fr 1fr;column-gap:24px;align-items:center}.reach b{grid-column:1/-1}
@media(min-width:640px){.wrap,main{padding-inline:24px}}
@media(max-width:1023px){.top .wrap>.cta{display:none}}
@media(min-width:1024px){.wrap,main{padding-inline:32px}.nav{display:flex}.menu{display:none}.foot .wrap{grid-template-columns:1.6fr 1fr 1fr 1.3fr;padding-block:40px}.about,.reach{grid-column:auto}.reach{display:block}.foot a{min-height:28px}}
`.replace(/\n/g, '');

const siteLinks = link('/explore', 'دليل المدرسين') + link(teachersUrl, 'للمدرسين') + link('/pricing', 'الأسعار') + link('/contact', 'تواصل معنا');
const portalButton = '<a class="cta" href="/portal">بوابة الطالب</a>';
const svg = (cls, path) => '<svg class="' + cls + '" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
const brand = '<a class="brand" href="/" aria-label="' + SITE_NAME + ' - الصفحة الرئيسية"><img src="/icon-192.png" alt="" width="36" height="36"><span dir="ltr">' + SITE_NAME + '</span></a>';
const header = '<header class="top"><div class="wrap">' + brand +
  '<nav class="nav" aria-label="التنقل الرئيسي">' + siteLinks + '</nav><span class="gap"></span>' +
  '<button type="button" class="icon" id="theme" aria-label="تبديل المظهر" title="تبديل المظهر">' +
  svg('moon', 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z') +
  svg('sun', 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4') + '</button>' + portalButton +
  '<details class="menu"><summary class="icon" aria-label="القائمة">' + svg('', 'M4 6h16M4 12h16M4 18h16') + '</summary>' +
  '<nav aria-label="قائمة الموبايل">' + siteLinks + portalButton + '</nav></details></div></header>';
const footer = '<footer class="foot"><div class="wrap"><div class="about">' + brand +
  '<p>دليل المدرسين والدروس الخصوصية في مصر، ومتابعة الحضور والدرجات في مكان واحد.</p><p>© 2026 <span dir="ltr">' + SITE_NAME + '</span></p></div>' +
  '<nav aria-label="تصفّح"><b>تصفّح</b>' + link('/explore', 'دليل المدرسين') + link('/subjects/', 'دليل المواد الدراسية') + link('/stages/', 'المراحل الدراسية') + link('/portal', 'بوابة الطالب') + link(teachersUrl, 'أنت مدرس؟ ابدأ من هنا') + '</nav>' +
  '<nav aria-label="معلومات وسياسات"><b>معلومات وسياسات</b>' + link('/pricing', 'الأسعار') + link('/terms', 'الشروط والأحكام') + link('/refund', 'سياسة الاسترجاع') + link('/privacy', 'سياسة الخصوصية') + link('/contact', 'تواصل معنا') + '</nav>' +
  '<nav class="reach" aria-label="التواصل"><b>التواصل</b><a href="tel:+201006836041"><span dir="ltr">01006836041</span></a>' +
  '<a href="https://wa.me/201006836041" target="_blank" rel="noopener noreferrer">واتساب&nbsp;<span dir="ltr">01006836041</span></a>' +
  '<a href="mailto:support@nexoraedu.app"><span dir="ltr">support@nexoraedu.app</span></a>' +
  '<a href="' + facebook + '" target="_blank" rel="noopener noreferrer">صفحتنا على فيسبوك</a><span>الزقازيق، محافظة الشرقية، مصر</span></nav></div></footer>';
// Same key and default as src/hooks/useDarkMode.ts: light unless the visitor chose dark.
const themeScript = '<script>(function(){var d=false;try{d=localStorage.getItem("nexora_theme")==="dark"}catch(e){}document.documentElement.classList.toggle("dark",d);document.querySelector("meta[name=theme-color]").content=d?"#0B1120":"#F8FAFC"})()</script>';
const toggleScript = '<script>document.getElementById("theme").onclick=function(){var d=document.documentElement.classList.toggle("dark");document.querySelector("meta[name=theme-color]").content=d?"#0B1120":"#F8FAFC";try{localStorage.setItem("nexora_theme",d?"dark":"light")}catch(e){}};document.onkeydown=function(e){if(e.key==="Escape")document.querySelector(".menu").open=false}</script>';

function documentPage(url, title, description, body, hidden) {
  const fullTitle = esc(title + ' | ' + SITE_NAME);
  return '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#F8FAFC">' +
    '<title>' + fullTitle + '</title><meta name="description" content="' + esc(description) + '">' +
    (hidden ? '<meta name="robots" content="noindex">' : '') +
    '<link rel="canonical" href="' + origin + esc(url) + '"><link rel="icon" href="/favicon-96.png" sizes="96x96" type="image/png">' +
    '<meta property="og:title" content="' + fullTitle + '"><meta property="og:description" content="' + esc(description) + '"><meta property="og:url" content="' + origin + esc(url) + '"><meta property="og:image" content="' + origin + '/og-image.png">' +
    '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>' +
    '<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&amp;display=swap" rel="stylesheet">' +
    themeScript + '<style>' + css + '</style></head><body>' + header + '<main>' + body + '</main>' + footer + toggleScript + '</body></html>';
}
const crumbs = items => '<nav class="crumb" aria-label="مسار الصفحة">' + items.map(([url, label]) => link(url, label)).join(' ‹ ') + '</nav>';
const grid = items => '<ul class="links">' + items.map(x => '<li>' + x + '</li>').join('') + '</ul>';
const cta = (url, label) => '<p><a class="cta" href="' + esc(url) + '">' + esc(label) + '</a></p>';
const stageSubjects = stage => visibleSubjects.filter(s => s.stages.includes(stage.id));
const classLinks = stage => grid(stage.classes.map(c => link(classPath(c), c.name)));

export function createSeoSite(root) {
  // Only approved, public profiles from an explicitly supplied snapshot are rendered.
  const snapshot = process.env.NEXORA_PUBLIC_TEACHERS_FILE;
  const raw = snapshot ? JSON.parse(fs.readFileSync(path.resolve(root, snapshot), 'utf8')) : [];
  if (!Array.isArray(raw)) throw new Error('Public teacher snapshot must be an array');
  const teachers = raw.filter(t => t && !isTestRecord(t) && t.approvalStatus === 'approved' && t.isPubliclyVisible === true &&
    t.listingStatus === 'PUBLISHED' && t.commissionSuspended !== true &&
    /^[A-Za-z0-9_-]{1,128}$/.test(t.teacherId || '') && typeof t.displayName === 'string' &&
    Array.isArray(t.subjects) && Array.isArray(t.gradeLevels)).map(t => ({ ...t, subjects: t.subjects.map(tidyArabic) }));
  const pages = new Map();
  // pages of a hidden language keep working for old links, but nothing leads to them
  const unlisted = new Set();
  const add = (url, title, desc, body, hidden) => { pages.set(url, documentPage(url, title, desc, body, hidden)); if (hidden) unlisted.add(url); };
  const stageLinks = grid(stages.map(s => link(stagePath(s), s.name)));
  add('/stages/', 'دليل المراحل الدراسية', 'تصفح المواد والمدرسين حسب المرحلة والصف الدراسي.',
    crumbs([['/','الرئيسية']]) + '<h1>المراحل الدراسية</h1><p>ابدأ بمرحلة الطالب للوصول إلى مواد صفه وشعبته.</p>' + stageLinks + stages.map(s => '<h2>' + esc(s.name) + '</h2>' + classLinks(s)).join(''));
  for (const stage of stages) {
    add(stagePath(stage), stage.name + ' والمواد الدراسية', 'دليل المواد والمدرسين لمرحلة ' + stage.name + '.',
      crumbs([['/','الرئيسية'],['/stages/','المراحل']]) + '<h1>' + esc(stage.name) + '</h1><p>' + esc(stage.focus) + '</p>' +
      '<h2>اختار صفك وشوف مواده</h2>' + classLinks(stage) + '<h2>مواد المرحلة</h2>' + grid(stageSubjects(stage).map(s => link(subjectPath(s, stage), s.name))) +
      cta(explorePath(null, stage), 'افتح دليل المدرسين لهذه المرحلة'));
  }
  for (const subject of subjects) {
    const relevant = stages.filter(s => subject.stages.includes(s.id));
    add(subjectPath(subject), 'مدرسين ' + subject.name + ' في مصر', 'تصفح خيارات شرح ' + subject.name + ' حسب المرحلة.',
      crumbs([['/','الرئيسية'],['/subjects/','المواد']]) + '<h1>مدرسين ' + esc(subject.name) + '</h1>' +
      '<p>' + esc(subject.tip) + '</p><h2>اختار المرحلة</h2>' +
      grid(relevant.map(s => link(subjectPath(subject, s), s.name))) + cta(explorePath(subject), 'تصفح دليل المدرسين'), isHiddenSubject(subject.id));
    for (const stage of relevant) {
      const matching = teachers.filter(t => t.subjects.some(v => matchesSubject(v, subject.id)) &&
        t.gradeLevels.some(v => matchesStage(v, stage.id)));
      const title = 'مدرس ' + subject.name + ' ل' + (stage.name.startsWith('ال') ? stage.name.slice(1) : stage.name);
      const taught = classesOf(subject).filter(c => stage.classes.includes(c));
      add(subjectPath(subject, stage), title, 'دليل شرح ' + subject.name + ' لطلاب ' + stage.name + ' وخيارات اختيار المدرس.',
        crumbs([['/','الرئيسية'],['/subjects/','المواد'],[subjectPath(subject),subject.name]]) +
        '<h1>' + esc(title) + '</h1><p>' + esc(stage.focus) + ' ' + esc(subject.tip) + '</p>' +
        '<h2>الصفوف والشعب التي تدرس المادة</h2>' + grid(taught.map(c => link(classTeachersPath(subject, c), c.name))) +
        '<h2>قبل حجز درس ' + esc(subject.name) + '</h2><p>حدد الصف والمنطقة وطريقة الدراسة المناسبة. قارن المواعيد والسعر ومكان المجموعة في ملف المدرس قبل إرسال طلب الاشتراك.</p>' +
        (matching.length ? '<h2>مدرسون منشورون في الدليل</h2>' + list(matching.map(t => link('/directory/teacher/' + t.teacherId + '/', t.displayName))) : '') +
        (matching.some(t => t.serviceModes?.includes('OFFLINE')) ? '<h2>التصفح حسب المحافظة</h2>' +
          grid(govNames.filter(([, gov]) => matching.some(t => t.governorate === gov && t.serviceModes?.includes('OFFLINE')))
            .map(([slug, gov]) => link(subjectPath(subject, stage) + slug + '/', gov))) : '') +
        cta(explorePath(subject, stage), 'ابحث عن مدرس ' + subject.name) +
        '<h2>مواد ومراحل مرتبطة</h2>' + grid(relevant.filter(s => s.id !== stage.id).map(s => link(subjectPath(subject, s), subject.name + ' — ' + s.name))) +
        grid(stageSubjects(stage).filter(s => s.id !== subject.id).map(s => link(subjectPath(s, stage), s.name))), isHiddenSubject(subject.id));
      for (const [slug, gov] of govNames) {
        const local = matching.filter(t => t.governorate === gov && t.serviceModes?.includes('OFFLINE'));
        if (!local.length) continue;
        const url = subjectPath(subject, stage) + slug + '/';
        add(url, title + ' في ' + gov, 'مدرسو ' + subject.name + ' لمرحلة ' + stage.name + ' في ' + gov + '.',
          crumbs([['/','الرئيسية'],[subjectPath(subject, stage),title]]) +
          '<h1>' + esc(title + ' في ' + gov) + '</h1><p>' + esc(subject.tip) + '</p><h2>مدرسون حضوريون</h2>' +
          list(local.map(t => link('/directory/teacher/' + t.teacherId + '/', t.displayName))) +
          cta(explorePath(subject, stage, gov), 'افتح الدليل في ' + gov), isHiddenSubject(subject.id));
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
      '<h1>' + esc(name) + '</h1><p>' + esc(t.bio || 'ملف مدرس في دليل Nexora Edu') + '</p>' +
      '<h2>المواد والمرحلة</h2>' + list(t.subjects.map(esc)) + list(t.gradeLevels.map(esc)) +
      (t.governorate ? '<p>المحافظة ' + esc(t.governorate) + '</p>' : '') +
      cta('/teacher/' + t.teacherId, 'عرض المجموعات وطلب الاشتراك');
    add('/directory/teacher/' + t.teacherId + '/', name + ' | دليل المدرسين', t.bio || 'ملف ' + name + ' في دليل Nexora Edu.', body);
  }
  const urls = ['/', '/explore', '/pricing', '/terms', '/refund', '/contact', '/privacy', ...guidePages().keys(), ...[...pages.keys()].filter(u => !unlisted.has(u))];
  const sitemap = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    urls.map(u => '<url><loc>' + origin + esc(u) + '</loc></url>').join('') + '</urlset>\n';
  return { pages, sitemap };
}

/** The app page with the title, description and address of one route, for search engines and link previews that run no script. */
export const routePage = (indexHtml, route) => describe(indexHtml, route, pageMeta[route]);

function describe(indexHtml, route, { title, description }) {
  const url = origin + route;
  const set = (html, pattern, value) => {
    if (!pattern.test(html)) throw new Error('index.html has no ' + pattern);
    return html.replace(pattern, (_, before, after) => before + esc(value) + after);
  };
  let html = set(indexHtml, /(<title>)[^<]*(<\/title>)/, title);
  for (const name of ['name="description"', 'property="og:description"']) html = set(html, new RegExp('(<meta ' + name + ' content=")[^"]*(")'), description);
  html = set(html, /(<meta property="og:title" content=")[^"]*(")/, title);
  html = set(html, /(<meta property="og:url" content=")[^"]*(")/, url);
  return set(html, /(<link rel="canonical" href=")[^"]*(")/, url);
}

/** The addresses of the subject guide (src/marketplace/SubjectsPage.tsx), each with the class it opens on. */
export const guidePages = () => new Map([['/subjects/', undefined], ...allClasses.map(c => [classPath(c), c])]);

/** The app page of one address of the guide: its own title, and the subjects as real links in the HTML until the app starts. */
export function guidePage(indexHtml, url, c) {
  const card = 'flex items-center min-h-16 p-3 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] text-sm font-bold leading-snug';
  const cards = items => '<ul class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">' + items.map(([href, label]) => '<li class="min-w-0"><a class="' + card + '" href="' + esc(href) + '">' + esc(label) + '</a></li>').join('') + '</ul>';
  const part = (title, items) => '<div>' + (title ? '<h3 class="text-sm font-bold text-[var(--text-muted)] mb-2">' + esc(title) + '</h3>' : '') + cards(items) + '</div>';
  const body = '<div data-guide dir="rtl" class="min-h-screen text-[var(--text-main)]"><header class="border-b border-[var(--glass-border)] bg-[var(--glass-bg-strong)]"><div class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center">' +
    '<a href="/" class="inline-flex items-center gap-2.5 font-bold text-[#1D4ED8] dark:text-[#60A5FA]"><img src="/icon-192.png" alt="" width="36" height="36" class="rounded-xl"><span dir="ltr">' + SITE_NAME + '</span></a></div></header>' +
    '<main class="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 space-y-6"><div><h1 class="text-2xl sm:text-3xl font-black">دليل المواد الدراسية</h1>' +
    '<p class="text-sm text-[var(--text-muted)] mt-2">اختار صفك، وشوف موادك ومدرسين كل مادة.</p></div>' +
    (c ? '<h2 class="text-xl font-black">مواد ' + esc(c.value) + '</h2>' + classSections(c).map(x => part(x.title, x.subjects.map(s => [classTeachersPath(s, c), subjectLabel(s, c)]))).join('')
      : stages.map(s => part(s.name, s.classes.map(x => [classPath(x), x.value]))).join('')) + '</main></div>';
  const html = describe(indexHtml, url, subjectsMeta(c));
  const start = html.indexOf('<div id="root">');
  const end = html.indexOf('</noscript>');
  if (start < 0 || end < start) throw new Error('index.html has no #root followed by <noscript>');
  return html.slice(0, start) + '<div id="root">' + body + '</div>' + html.slice(end + '</noscript>'.length);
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
      // firebase.json serves /pricing from /pricing.html and so on
      const indexHtml = fs.readFileSync(path.join(out, 'index.html'), 'utf8');
      for (const route of Object.keys(pageMeta).filter(r => r !== '/')) fs.writeFileSync(path.join(out, route.slice(1) + '.html'), routePage(indexHtml, route));
      for (const [url, c] of guidePages()) {
        const dir = path.join(out, ...url.split('/').filter(Boolean));
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'index.html'), guidePage(indexHtml, url, c));
      }
      fs.writeFileSync(path.join(out, 'sitemap.xml'), getSite().sitemap);
    },
  };
}
