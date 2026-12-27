import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createSeoSite, guidePage, guidePages, routePage } from './site.mjs';
import { pageMeta, subjectsMeta } from './page-meta.mjs';
import { isTestRecord, tidyArabic } from './public-text.mjs';
import { allClasses, classesOfGrade, classSections, gradeOptions, gradesOverlap, matchesStage, matchesSubject, searchSubjects, subjectLabel, subjects, stages } from './arabic-catalog.mjs';
import { searchIntents } from './search-intents.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
test('Arabic aliases and stages match common profile labels', () => {
  assert.equal(matchesSubject('رياضة', 'math'), true);
  assert.equal(matchesSubject('إنجليزي', 'english'), true);
  assert.equal(matchesStage('تالتة ثانوي', 'secondary'), true);
  assert.equal(matchesStage('تالتة إعدادي', 'secondary'), false);
});
test('generated pages have distinct URLs and valid internal catalog links', () => {
  const previous = process.env.NEXORA_PUBLIC_TEACHERS_FILE;
  delete process.env.NEXORA_PUBLIC_TEACHERS_FILE;
  try {
    const { pages, sitemap } = createSeoSite(root);
    assert.ok(pages.has('/subjects/math/secondary/'));
    assert.equal(pages.has('/locations/cairo/'), false);
    for (const [url, html] of pages) {
      assert.equal(sitemap.includes('https://nexoraedu.app' + url + '</loc>'), !/\/(german|italian|spanish)\//.test(url), url);
      assert.ok(html.includes('rel="canonical" href="https://nexoraedu.app' + url + '"'));
      for (const match of html.matchAll(/href="(\/(?:subjects|stages)\/[^"]*)"/g)) {
        assert.ok(pages.has(match[1]) || guidePages().has(match[1]), 'Missing page ' + match[1]);
      }
    }
  } finally {
    if (previous === undefined) delete process.env.NEXORA_PUBLIC_TEACHERS_FILE;
    else process.env.NEXORA_PUBLIC_TEACHERS_FILE = previous;
  }
});
test('location and teacher pages require published public profiles', () => {
  const previous = process.env.NEXORA_PUBLIC_TEACHERS_FILE;
  process.env.NEXORA_PUBLIC_TEACHERS_FILE = 'seo/fixtures/public-teachers.json';
  try {
    const { pages, sitemap } = createSeoSite(root);
    assert.ok(pages.has('/subjects/math/secondary/cairo/'));
    assert.ok(pages.has('/directory/teacher/example-math/'));
    assert.equal(pages.has('/locations/giza/'), false);
    assert.equal(sitemap.includes('example-draft'), false);
  } finally {
    if (previous === undefined) delete process.env.NEXORA_PUBLIC_TEACHERS_FILE;
    else process.env.NEXORA_PUBLIC_TEACHERS_FILE = previous;
  }
});
test('planning queries resolve to canonical catalog pages', () => {
  const { pages } = createSeoSite(root);
  let count = 0;
  for (const row of searchIntents()) {
    assert.ok(pages.has(row.destination));
    count++;
  }
  assert.ok(count > 1000);
  assert.equal(subjects.length, 24);
  assert.equal(stages.length, 2);
});
const shown = (c) => classSections(c).map((p) => (p.title ? p.title + ': ' : '') + p.subjects.map((x) => subjectLabel(x, c)).join('، ')).join(' | ');
test('every class, branch and track shows exactly the subjects the owner listed', () => {
  const shared = 'المواد المشتركة: عربي، إنجليزي، تاريخ، فرنسي (لغة تانية) | اختار مادة واحدة: ';
  const prep = 'عربي، إنجليزي، رياضيات، علوم، دراسات اجتماعية، فرنسي (لغة تانية)';
  assert.deepEqual(Object.fromEntries(allClasses.map((c) => [c.id, shown(c)])), {
    'prep-1': prep, 'prep-2': prep, 'prep-3': prep,
    'sec-1': 'عربي، إنجليزي، رياضيات، علوم متكاملة، تاريخ، فلسفة ومنطق، فرنسي (لغة تانية)',
    'sec-2-science': 'عربي، إنجليزي، رياضيات، فيزياء، كيمياء، تاريخ، فرنسي (لغة تانية)',
    'sec-2-literary': 'عربي، إنجليزي، رياضيات عامة، تاريخ، جغرافيا، علم نفس واجتماع، فرنسي (لغة تانية)',
    'sec-3-science': 'عربي، إنجليزي، فيزياء، كيمياء، أحياء، فرنسي (لغة تانية)',
    'sec-3-math': 'عربي، إنجليزي، رياضيات، فيزياء، كيمياء، فرنسي (لغة تانية)',
    'sec-3-literary': 'عربي، إنجليزي، تاريخ، جغرافيا سياسية، إحصاء، فرنسي (لغة تانية)',
    'bac-2-medicine': shared + 'فيزياء، رياضيات',
    'bac-2-engineering': shared + 'كيمياء، برمجة وذكاء اصطناعي',
    'bac-2-business': shared + 'محاسبة، إدارة أعمال',
    'bac-2-arts': 'المواد المشتركة: عربي، إنجليزي، تاريخ | اختار مادة واحدة: علم نفس، لغة أجنبية تانية (فرنسي)',
    'bac-3-medicine': 'المواد التخصصية: أحياء (متقدم)، كيمياء (متقدم)',
    'bac-3-engineering': 'المواد التخصصية: رياضيات (متقدم)، فيزياء (متقدم)',
    'bac-3-business': 'المواد التخصصية: اقتصاد (متقدم)، رياضيات',
    'bac-3-arts': 'المواد التخصصية: جغرافيا (متقدم)، إحصاء',
  });
  const { pages } = createSeoSite(root);
  assert.equal(pages.has('/subjects/science/secondary/'), false);
  assert.ok(pages.has('/subjects/german/secondary/'), 'an old link of a hidden language still opens');
});
test('a grade saved before the systems means the general one, and every grade fits what is stored', () => {
  assert.deepEqual(classesOfGrade('تالتة ثانوي').map((c) => c.id), ['sec-3-science', 'sec-3-math', 'sec-3-literary']);
  assert.deepEqual(classesOfGrade('الصف الثاني الثانوي').map((c) => c.id), ['sec-2-science', 'sec-2-literary']);
  assert.equal(gradesOverlap('تالتة ثانوي', 'تالتة ثانوي (علمي رياضة)'), true);
  assert.equal(gradesOverlap('تالتة ثانوي', 'تالتة ثانوي (بكالوريا - الأعمال)'), false);
  assert.equal(gradesOverlap('تالتة ثانوي (أدبي)', 'تانية ثانوي (أدبي)'), false);
  for (const c of allClasses) assert.deepEqual([classesOfGrade(c.value), classesOfGrade(c.name), matchesStage(c.value, c.id.startsWith('prep') ? 'preparatory' : 'secondary')], [[c], [c], true]);
  const values = gradeOptions.flatMap((g) => g.options.map((o) => o.value));
  for (const old of ['أولى إعدادي', 'تانية إعدادي', 'تالتة إعدادي', 'أولى ثانوي', 'تانية ثانوي', 'تالتة ثانوي']) assert.ok(values.includes(old), old);
  assert.ok(values.length <= 20, 'firestore.rules allow 20 grades in a teacher profile');
  for (const v of [...values, ...allClasses.map((c) => c.name)]) assert.ok(v.length <= 60, v);
});
test('search ignores spelling differences, knows everyday names and leaves the hidden languages out', () => {
  const first = (q) => searchSubjects(q)[0]?.id;
  for (const [q, id] of [['فيزيا', 'physics'], ['كيميا', 'chemistry'], ['فرنساوي', 'french'], ['عربي', 'arabic'], ['انجليزي', 'english'], ['ماث', 'math'],
    ['الاحياء', 'biology'], ['أَحْيَاء', 'biology'], ['جغرافيه', 'geography'], ['ادارة الاعمال', 'business-administration'], ['الفلسفه', 'philosophy'], ['برمجه', 'programming-ai'], ['اقتصاد', 'economics']]) assert.equal(first(q), id, q);
  for (const q of ['ألماني', 'ايطالي', 'إسباني', 'German', 'جيولوجيا', 'ا', '']) assert.deepEqual(searchSubjects(q), [], q);
});
test('each class has its own page with its title and real links to the teachers of its subjects', () => {
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const { sitemap } = createSeoSite(root);
  assert.equal(new Set([...guidePages().values()].map((c) => subjectsMeta(c).title)).size, allClasses.length + 1);
  for (const [url, c] of guidePages()) {
    const html = guidePage(index, url, c);
    assert.ok(sitemap.includes('https://nexoraedu.app' + url + '</loc>'));
    assert.ok(html.includes('rel="canonical" href="https://nexoraedu.app' + url + '"'));
    assert.ok(html.includes('<title>' + subjectsMeta(c).title + '</title>'));
    assert.equal(html.includes('class="nx-boot"'), false, 'the loading picture would cover the text');
    if (c) for (const s of classSections(c).flatMap((p) => p.subjects)) assert.ok(html.includes('href="/explore?topic=' + s.id + '&amp;class=' + c.id + '"'), url + s.id);
    else for (const x of allClasses) assert.ok(html.includes('href="/subjects/class/' + x.id + '/"'));
  }
});
test('static pages carry the brand font, the light default theme and the shared header', () => {
  for (const [url, html] of createSeoSite(root).pages) {
    for (const part of ['family=IBM+Plex+Sans+Arabic', 'lang="ar" dir="rtl"', 'nexora_theme', '<header class="top">', '<footer class="foot">', '| Nexora Edu</title>']) assert.ok(html.includes(part), url + ' ' + part);
    assert.equal(/NexoraE/.test(html), false, url);
  }
});
test('every public page has its own title and description', () => {
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const metas = Object.values(pageMeta);
  assert.equal(new Set(metas.map(m => m.title)).size, metas.length);
  assert.equal(new Set(metas.map(m => m.description)).size, metas.length);
  for (const route of Object.keys(pageMeta)) {
    const html = routePage(index, route);
    assert.ok(html.includes('<title>' + pageMeta[route].title + '</title>'));
    assert.ok(html.includes('rel="canonical" href="https://nexoraedu.app' + route + '"'));
  }
  assert.ok(index.includes('<title>' + pageMeta['/'].title + '</title>'));
});
test('test records are recognised by flag or mark, not by ordinary words', () => {
  assert.equal(isTestRecord({ title: 'جروب الاثنين والخميس (تجريبي)' }), true);
  assert.equal(isTestRecord({ displayName: '[تجريبي] مدرس' }), true);
  assert.equal(isTestRecord({ title: 'x', isDemo: true }), true);
  assert.equal(isTestRecord({ title: 'مراجعة وامتحانات تجريبية' }), false);
  assert.equal(isTestRecord({ title: 'Testing (grade 3)' }), false);
  assert.equal(tidyArabic('اللغة الانجليزية'), 'اللغة الإنجليزية');
  assert.equal(tidyArabic('اللغة الإنجليزية'), 'اللغة الإنجليزية');
});
