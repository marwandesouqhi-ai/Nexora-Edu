import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createSeoSite } from './site.mjs';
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
  assert.ok(subjects.length >= 30 && stages.length === 7);
});
