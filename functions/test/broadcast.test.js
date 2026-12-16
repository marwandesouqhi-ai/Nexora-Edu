'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../broadcast');

test('chunk splits lists by size', () => {
  assert.deepEqual(B.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(B.chunk([], 3), []);
});

test('sanitizeText collapses whitespace and truncates', () => {
  assert.equal(B.sanitizeText('  hello \n  world  ', 50), 'hello world');
  assert.equal(B.sanitizeText('abcdef', 3), 'abc');
  assert.equal(B.sanitizeText(null, 10), '');
});

test('safeUrl only allows https or same-site paths', () => {
  assert.equal(B.safeUrl('https://nexora-edu-app.web.app/x'), 'https://nexora-edu-app.web.app/x');
  assert.equal(B.safeUrl('/portal'), '/portal');
  assert.equal(B.safeUrl('//evil.com'), '/');
  assert.equal(B.safeUrl('javascript:alert(1)'), '/');
  assert.equal(B.safeUrl('http://insecure.com'), '/');
  assert.equal(B.safeUrl(''), '/');
});

test('isValidAudience validates every audience type', () => {
  assert.equal(B.isValidAudience({ type: 'all' }), true);
  assert.equal(B.isValidAudience({ type: 'teachers' }), true);
  assert.equal(B.isValidAudience({ type: 'assistants' }), true);
  assert.equal(B.isValidAudience({ type: 'teacher', teacherUid: 'abc' }), true);
  assert.equal(B.isValidAudience({ type: 'teacher' }), false);
  assert.equal(B.isValidAudience({ type: 'plan', planId: 'pro-monthly' }), true);
  assert.equal(B.isValidAudience({ type: 'plan', planId: '' }), false);
  assert.equal(B.isValidAudience({ type: 'everyone' }), false);
  assert.equal(B.isValidAudience(null), false);
});

function fakeSnap(data, id = 'M1') {
  const updates = [];
  return {
    id,
    exists: true,
    data: () => data,
    ref: { update: async (u) => updates.push(u) },
    updates,
  };
}

function fakeDb(tokenDocs) {
  const deleted = [];
  const query = {
    where: () => query,
    limit: () => query,
    get: async () => ({
      forEach: (fn) => tokenDocs.forEach((d) => fn({ get: (k) => d[k], ref: { id: d.token } })),
    }),
  };
  return {
    deleted,
    collection: () => query,
    batch: () => ({ delete: (ref) => deleted.push(ref.id), commit: async () => undefined }),
  };
}

test('handleBroadcast sends to resolved tokens and prunes dead ones', async () => {
  const snap = fakeSnap({ status: 'PENDING', title: 'مرحبا', body: 'رسالة', audience: { type: 'all' } });
  const db = fakeDb([{ token: 'good' }, { token: 'dead' }]);
  const messaging = {
    sendEachForMulticast: async ({ tokens }) => ({
      successCount: 1,
      failureCount: 1,
      responses: tokens.map((t) =>
        t === 'dead'
          ? { success: false, error: { code: 'messaging/registration-token-not-registered' } }
          : { success: true }
      ),
    }),
  };
  const res = await B.handleBroadcast(db, snap, messaging);
  assert.equal(res.status, 'SENT');
  assert.deepEqual(db.deleted, ['dead']);
  const last = snap.updates.at(-1);
  assert.equal(last.sentCount, 1);
  assert.equal(last.failedCount, 1);
  assert.equal(last.recipientsCount, 2);
});

test('handleBroadcast reports NO_RECIPIENTS and rejects invalid messages', async () => {
  const empty = fakeSnap({ status: 'PENDING', title: 'x', body: 'y', audience: { type: 'teachers' } });
  const r1 = await B.handleBroadcast(fakeDb([]), empty, { sendEachForMulticast: async () => assert.fail('no send') });
  assert.equal(r1.status, 'NO_RECIPIENTS');

  const bad = fakeSnap({ status: 'PENDING', title: '', body: 'y', audience: { type: 'all' } });
  const r2 = await B.handleBroadcast(fakeDb([]), bad, {});
  assert.equal(r2.status, 'FAILED');

  const done = fakeSnap({ status: 'SENT', title: 'x', body: 'y', audience: { type: 'all' } });
  const r3 = await B.handleBroadcast(fakeDb([]), done, {});
  assert.equal(r3.status, 'IGNORED');
});
