import { test } from 'node:test';
import assert from 'node:assert/strict';
import { escapeExamHtml, isSafeLogoDataUrl, isStorageImage } from './examPrint.ts';

test('exam printing escapes attacker-controlled HTML text', () => {
  assert.equal(
    escapeExamHtml(`</title><script>alert('x')</script>`),
    '&lt;/title&gt;&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;'
  );
});

test('exam printing accepts only strict raster image data URLs for logos', () => {
  assert.equal(isSafeLogoDataUrl('data:image/png;base64,aGVsbG8='), true);
  assert.equal(isSafeLogoDataUrl('data:image/png;base64,AAAA" onerror="alert(1)'), false);
  assert.equal(isSafeLogoDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
});

test('exam printing rejects unsafe image URL injection payloads', () => {
  assert.equal(isStorageImage('https://firebasestorage.googleapis.com/v0/b/demo/o/image.png?alt=media'), true);
  assert.equal(isStorageImage('https://firebasestorage.googleapis.com/\"><script>alert(1)</script>'), false);
  assert.equal(isStorageImage('javascript:alert(1)'), false);
});
