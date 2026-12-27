import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { createSeoSite, routePage } from './site.mjs';
import { pageMeta } from './page-meta.mjs';
import { isTestRecord, tidyArabic } from './public-text.mjs';
import { matchesStage, matchesSubject, subjects, stages } from './arabic-catalog.mjs';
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
      assert.ok(sitemap.includes('https://nexoraedu.app' + url + '</loc>'));
      assert.ok(html.includes('rel="canonical" href="https://nexoraedu.app' + url + '"'));
      for (const match of html.matchAll(/href="(\/(?:subjects|stages)\/[^"]*)"/g)) {
        assert.ok(pages.has(match[1]), 'Missing page ' + match[1]);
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
  assert.equal(subjects.length, 20);
  assert.equal(stages.length, 2);
});
test('every class and branch lists its own subjects', () => {
  const { pages } = createSeoSite(root);
  const classes = stages.flatMap(s => s.classes);
  assert.equal(classes.length, 9);
  const ids = new Set(subjects.map(s => s.id));
  for (const c of classes) {
    for (const id of ['arabic', 'english', 'french', 'german', 'italian', 'spanish']) assert.ok(c.subjects.includes(id), c.name + ' ' + id);
    for (const id of c.subjects) assert.ok(ids.has(id), id);
    assert.ok(pages.get('/subjects/').includes(c.name));
  }
  for (const s of subjects) assert.ok(s.stages.length, s.id + ' belongs to no class');
  const literary = classes.find(c => c.name === 'الصف الثالث الثانوي (أدبي)').subjects.slice(-3);
  assert.deepEqual(literary, ['history', 'political-geography', 'statistics']);
  assert.equal(pages.has('/subjects/science/secondary/'), false);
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
