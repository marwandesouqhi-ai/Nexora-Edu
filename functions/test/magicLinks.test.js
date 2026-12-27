'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const MAGIC = require('../magicLinks');

const Timestamp = {
  fromMillis: (ms) => ({ toMillis: () => ms, _ms: ms }),
};

const clone = (v) => (v && typeof v === 'object' ? (Array.isArray(v) ? v.map(clone) : Object.fromEntries(Object.entries(v).map(([k, val]) => [k, clone(val)]))) : v);

function makeFakeDb(seed = {}) {
  const store = new Map();
  for (const [col, docs] of Object.entries(seed)) {
    for (const [id, data] of Object.entries(docs)) {
      store.set(`${col}/${id}`, clone(data));
    }
  }
  const makeSnap = (path) => ({
    ref: { _path: path },
    exists: store.has(path),
    id: path.split('/').pop(),
    data: () => (store.has(path) ? clone(store.get(path)) : undefined),
  });
  const docRef = (col, id) => ({
    _path: `${col}/${id}`,
    get: async () => makeSnap(`${col}/${id}`),
    set: async (data, opts) => {
      const p = `${col}/${id}`;
      store.set(p, opts?.merge ? { ...(store.get(p) || {}), ...clone(data) } : clone(data));
    },
  });
  const queryOf = (col, filters = []) => ({
    where: (k, op, v) => queryOf(col, [...filters, [k, op, v]]),
    orderBy: () => queryOf(col, filters),
    limit: () => queryOf(col, filters),
    select: () => queryOf(col, filters),
    get: async () => {
      const docs = [];
      for (const [p, d] of store.entries()) {
        if (!p.startsWith(`${col}/`)) continue;
        if (filters.every(([k, op, v]) => op === '==' && d[k] === v)) {
          docs.push({ id: p.split('/')[1], data: () => clone(d) });
        }
      }
      return { docs, forEach: (fn) => docs.forEach(fn) };
    },
  });
  return {
    _store: store,
    collection: (col) => ({
      doc: (id) => docRef(col, id),
      where: (k, op, v) => queryOf(col, [[k, op, v]]),
    }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => (ref._path ? makeSnap(ref._path) : ref.get()),
        set: (ref, data, opts) => {
          const p = ref._path;
          store.set(p, opts?.merge ? { ...(store.get(p) || {}), ...clone(data) } : clone(data));
        },
      };
      return fn(tx);
    },
  };
}

describe('magicLinks', () => {
  it('stores only SHA-256 hash and redeems student invite once', async () => {
    const db = makeFakeDb({
      students: {
        stu1: { teacherId: 't1', fullName: 'أحمد علي', joinCode: 'STU-111', groupName: 'جروب 1', isDeleted: false },
      },
    });
    const { token } = await MAGIC.createStudentInviteLink(db, { Timestamp }, 't1', { studentId: 'stu1' });
    assert.ok(token.length >= 24);
    // Raw token must NOT be stored as a document key
    assert.equal(db._store.has(`portal_magic_links/${token}`), false);
    const hash = MAGIC.hashToken(token);
    assert.equal(db._store.has(`portal_magic_links/${hash}`), true);

    const res = await MAGIC.redeemStudentInviteLink(db, { Timestamp }, 'uid-student-a', { token });
    assert.equal(res.ok, true);
    assert.equal(res.teacherId, 't1');
    assert.equal(db._store.get('students/stu1').studentUid, 'uid-student-a');

    // Another account cannot reuse the same invite token
    await assert.rejects(
      () => MAGIC.redeemStudentInviteLink(db, { Timestamp }, 'uid-student-b', { token }),
      /تم استخدام رابط الدعوة|مربوط بالفعل/
    );
  });

  it('prevents teacher B from issuing invite or parent links for teacher A student', async () => {
    const db = makeFakeDb({
      students: {
        stu1: { teacherId: 't1', fullName: 'سارة', joinCode: 'STU-222', isDeleted: false },
      },
    });
    await assert.rejects(
      () => MAGIC.createStudentInviteLink(db, { Timestamp }, 't2', { studentId: 'stu1' }),
      /غير مصرح/
    );
    await assert.rejects(
      () => MAGIC.createParentMagicLink(db, { Timestamp }, 't2', { studentId: 'stu1' }),
      /غير مصرح/
    );
  });

  it('creates, resolves view-only parent card without studentUid/phones, and revokes', async () => {
    const db = makeFakeDb({
      students: {
        stu1: {
          teacherId: 't1',
          teacherName: 'أ. كريم',
          fullName: 'عمر حسن',
          joinCode: 'STU-333',
          groupName: 'مجموعة أ',
          gradeLevel: 'تالتة ثانوي',
          phone: 'enc:v1:secret',
          guardianPhone: 'enc:v1:secret2',
          studentUid: 'uid-omar',
          monthlyFee: 300,
          isDeleted: false,
        },
      },
      subscriptions: {
        sub1: { teacherId: 't1', studentId: 'stu1', monthKey: '2026-12', amount: 300, paidAmount: 300, status: 'PAID' },
      },
    });

    const { token } = await MAGIC.createParentMagicLink(db, { Timestamp }, 't1', { studentId: 'stu1' });
    const card = await MAGIC.resolveParentMagicLink(db, { token });
    assert.ok(card);
    assert.equal(card.studentName, 'عمر حسن');
    assert.equal(card.readOnly, true);
    assert.equal(card.role, 'PARENT');
    assert.equal(card.studentUid, undefined);
    assert.equal(card.studentCode, '');
    assert.equal(card.phone, undefined);
    assert.equal(card.guardianPhone, undefined);
    assert.equal(card.subs['2026-12'].status, 'PAID');
    assert.equal(card.active, true);

    await MAGIC.revokeParentMagicLink(db, { Timestamp }, 't1', { studentId: 'stu1' });
    const afterRevoke = await MAGIC.resolveParentMagicLink(db, { token });
    assert.equal(afterRevoke, null);
  });
});
