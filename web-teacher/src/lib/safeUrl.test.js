import test from 'node:test';
import assert from 'node:assert/strict';
import { safeHttpsUrl } from './safeUrl.ts';

test('safeHttpsUrl accepts valid https URLs and normalizes them', () => {
  assert.equal(safeHttpsUrl('https://meet.jit.si/NexoraRoom123'), 'https://meet.jit.si/NexoraRoom123');
  assert.equal(safeHttpsUrl('  https://nexoraedu.app/portal?c=1  '), 'https://nexoraedu.app/portal?c=1');
});

test('safeHttpsUrl rejects unsafe schemes, credentials, and malformed URLs', () => {
  assert.equal(safeHttpsUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpsUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(safeHttpsUrl('http://example.com/lesson'), null);
  assert.equal(safeHttpsUrl('https://user:pass@example.com/lesson'), null);
  assert.equal(safeHttpsUrl('not-a-url'), null);
  assert.equal(safeHttpsUrl(''), null);
  assert.equal(safeHttpsUrl(null), null);
});
