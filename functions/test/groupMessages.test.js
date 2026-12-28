'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../groupMessages');

function makeDb(initial) {
  const store = new Map(Object.entries(initial));
  const ref = (path) => ({
    path,
    id: path.split('/')[1],
    get: async () => snap(path),
    set: async (v) => void store.set(path, v),
    delete: async () => void store.delete(path),
  });
  const snap = (path) => ({ id: path.split('/')[1], ref: ref(path), exists: store.has(path), data: () => store.get(path) });
  const query = (col, tests = [], order = null, max = Infinity) => ({
    where: (f, op, v) => query(col, [...tests, (d) => (op === '==' ? d[f] === v : op === 'in' ? v.includes(d[f]) : (d[f] || []).includes(v))], order, max),
    orderBy: (f) => query(col, tests, f, max),
    limit: (n) => query(col, tests, order, n),
    get: async () => {
      let docs = [...store.keys()].filter((k) => k.startsWith(`${col}/`) && tests.every((t) => t(store.get(k)))).map(snap);
      if (order) docs.sort((a, b) => b.data()[order].toMillis() - a.data()[order].toMillis());
      docs = docs.slice(0, max);
      return { docs, empty: !docs.length };
    },
  });
  return { store, collection: (col) => ({ ...query(col), doc: (id) => ref(`${col}/${id}`) }), getAll: async (...refs) => refs.map((r) => snap(r.path)) };
}
const fv = { FieldValue: { serverTimestamp: () => 'TS' } };
const at = (ms) => ({ toMillis: () => ms });
const token = (name) => `${name}-`.padEnd(30, 'x');
function fakeMessaging(fail = {}) {
  const batches = [];
  return {
    batches,
    sendEachForMulticast: async (m) => {
      batches.push(m);
      const responses = m.tokens.map((t) => (fail[t] ? { success: false, error: { code: fail[t] } } : { success: true }));
      return { responses, successCount: responses.filter((r) => r.success).length };
    },
  };
}
const student = (over = {}) => ({ teacherId: 't1', groupNames: ['A'], studentUid: 'u1', guardianUids: ['p1'], ...over });

test('messages: only my groups and "all", newest first, one month back', async () => {
  const now = Date.now();
  const m = (groupName, ago, teacherId = 't1') => ({ teacherId, groupName, title: `${groupName}${ago}`, body: 'b', senderName: 'S', recipientUids: ['secret'], createdAt: at(now - ago * 86_400_000) });
  const db = makeDb({ 'group_announcements/1': m('A', 2), 'group_announcements/2': m('الكل', 1), 'group_announcements/3': m('B', 1), 'group_announcements/4': m('A', 40), 'group_announcements/5': m('A', 1, 't2') });
  const list = await G.messagesFor(db, student());
  assert.deepEqual(list.map((x) => x.id), ['2', '1']);
  assert.equal('recipientUids' in list[0], false);
  assert.deepEqual(await G.messagesFor(db, student({ status: 'INACTIVE' })), []);
});

test('push: the student and the parent of the group only, one alert per device, dead devices dropped', async () => {
  const t = (studentId, name, over = {}) => ({ teacherId: 't1', studentId, token: token(name), ...over });
  const db = makeDb({
    'students/s1': student(),
    'students/s2': student({ studentUid: 'u2', groupNames: ['A'] }), // a sibling, same parent
    'students/s3': student({ studentUid: 'u3', groupNames: ['B'], guardianUids: [] }),
    'students/s4': student({ studentUid: 'u4', status: 'INACTIVE' }),
    'students/s5': student({ studentUid: 'u5', guardianUids: [] }),
    'student_push_tokens/s1_d1': t('s1', 'student', { uid: 'u1', role: 'STUDENT' }),
    'student_push_tokens/s1_g_d2': t('s1', 'parent', { uid: 'p1', role: 'GUARDIAN' }),
    'student_push_tokens/s2_g_d2': t('s2', 'parent', { uid: 'p1', role: 'GUARDIAN' }),
    'student_push_tokens/s3_d3': t('s3', 'other-group', { uid: 'u3', role: 'STUDENT' }),
    'student_push_tokens/s4_d4': t('s4', 'stopped', { uid: 'u4', role: 'STUDENT' }),
    'student_push_tokens/s5_g_d5': t('s5', 'unlinked-parent', { uid: 'p9', role: 'GUARDIAN' }),
    'student_push_tokens/s5_d6': t('s5', 'by-code'),
    'student_push_tokens/s2_d7': t('s2', 'dead', { uid: 'u2', role: 'STUDENT' }),
  });
  const messaging = fakeMessaging({ [token('dead')]: 'messaging/registration-token-not-registered' });
  const r = await G.notifyGroupMessage(db, { messaging }, 'm1', { teacherId: 't1', groupName: 'A', title: 'ميعاد', body: 'سطر\nتاني', senderName: 'أ. منى' });
  assert.deepEqual(messaging.batches.map((b) => [b.data.url, [...b.tokens].sort()]), [
    ['/account', [token('student'), token('parent'), token('dead')].sort()],
    ['/portal', [token('by-code')]],
  ]);
  assert.deepEqual(messaging.batches[0].data, { title: 'أ. منى: ميعاد', body: 'سطر تاني', url: '/account', messageId: 'group_m1', teacherId: 't1' });
  assert.equal(messaging.batches[0].android.priority, 'high', 'a sleeping phone gets it at once');
  assert.deepEqual(r, { targeted: 4, sent: 3 });
  assert.equal(db.store.has('student_push_tokens/s2_d7'), false);

  const all = fakeMessaging();
  await G.notifyGroupMessage(db, { messaging: all }, 'm2', { teacherId: 't1', groupName: 'الكل', title: 'x' });
  assert.equal(all.batches.flatMap((b) => b.tokens).includes(token('other-group')), true);
  assert.equal(all.batches.flatMap((b) => b.tokens).includes(token('stopped')), false);
});

test('register: one entry per linked record; a changed list and "off" clean up this device only', async () => {
  const db = makeDb({
    'student_dashboards/s1': { teacherId: 't1', studentUid: 'u1', groups: [{ name: 'A' }], studentCode: 'STU-1' },
    'student_dashboards/s2': { teacherId: 't2', studentUid: 'x', guardianUids: ['u1'], groups: [] },
    'student_push_tokens/s9_device1': { uid: 'u1', deviceId: 'device1' },
    'student_push_tokens/s1_device2': { uid: 'u1', deviceId: 'device2' },
    'student_push_tokens/s1_device3': { uid: 'someone', deviceId: 'device1' },
    'student_push_tokens/s7_device1': { uid: 'before-me', deviceId: 'device1', token: token('t') }, // the account that used this phone before
  });
  const keys = () => [...db.store.keys()].filter((k) => k.startsWith('student_push')).sort();
  assert.deepEqual(await G.registerAccountPush(db, fv, 'u1', { deviceId: 'device1', token: token('t') }), { ok: true, records: 2 });
  assert.deepEqual(keys(), ['student_push_tokens/s1_device1', 'student_push_tokens/s1_device2', 'student_push_tokens/s1_device3', 'student_push_tokens/s2_g_device1']);
  assert.equal(db.store.get('student_push_tokens/s2_g_device1').role, 'GUARDIAN');
  await G.registerAccountPush(db, fv, 'u1', { deviceId: 'device1', off: true });
  assert.deepEqual(keys(), ['student_push_tokens/s1_device2', 'student_push_tokens/s1_device3']);
  await assert.rejects(G.registerAccountPush(db, fv, null, {}), { code: 'unauthenticated' });
  await assert.rejects(G.registerAccountPush(db, fv, 'u1', { deviceId: 'device1', token: 'short' }), { code: 'invalid-argument' });
});
