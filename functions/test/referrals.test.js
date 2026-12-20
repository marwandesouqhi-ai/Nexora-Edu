'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const REF = require('../referrals');

const Timestamp = { fromMillis: (ms) => ({ _ms: ms }) };
const FieldValue = { increment: (n) => ({ __inc: n }) };

function makeFakeDb() {
  const store = new Map();
  const apply = (cur, data, merge) => {
    const base = merge ? { ...(cur || {}) } : {};
    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && '__inc' in v) {
        base[k] = (Number(base[k]) || 0) + v.__inc;
      } else {
        base[k] = v;
      }
    }
    return base;
  };
  const docRef = (col, id) => ({
    _path: `${col}/${id}`,
    get: async () => ({
      exists: store.has(`${col}/${id}`),
      data: () => (store.has(`${col}/${id}`) ? { ...store.get(`${col}/${id}`) } : undefined),
    }),
  });
  return {
    _store: store,
    collection: (col) => ({ doc: (id) => docRef(col, id) }),
    runTransaction: async (fn) => {
      const tx = {
        get: async (ref) => ({
          exists: store.has(ref._path),
          data: () => (store.has(ref._path) ? { ...store.get(ref._path) } : undefined),
        }),
        set: (ref, data, opts) => {
          store.set(ref._path, apply(store.get(ref._path), data, opts?.merge));
        },
      };
      return fn(tx);
    },
  };
}

describe('teacher referrals', () => {
  it('generates referral code and rewards BOTH teachers once', async () => {
    const db = makeFakeDb();
    const sA = await REF.getOrCreateReferralSummary(db, { Timestamp }, 'teacherAlpha');
    assert.match(sA.referralCode, /^REF-/);
    assert.equal(sA.referredCount, 0);

    const claim = await REF.claimTeacherReferral(db, { FieldValue, Timestamp }, 'teacherBeta', {
      referralCode: sA.referralCode,
    });
    assert.equal(claim.ok, true);
    assert.equal(claim.creditsAwarded, 10);

    assert.equal(db._store.get('teacher_referrals/teacherAlpha').referredCount, 1);
    assert.equal(db._store.get('teacher_referrals/teacherAlpha').freeStudentCredits, 10);
    assert.equal(db._store.get('teacher_referrals/teacherBeta').freeStudentCredits, 10);

    // Double claim is ignored idempotently
    const second = await REF.claimTeacherReferral(db, { FieldValue, Timestamp }, 'teacherBeta', {
      referralCode: sA.referralCode,
    });
    assert.equal(second.alreadyClaimed, true);
    assert.equal(db._store.get('teacher_referrals/teacherAlpha').referredCount, 1);
  });

  it('blocks self-referral', async () => {
    const db = makeFakeDb();
    const sA = await REF.getOrCreateReferralSummary(db, { Timestamp }, 'teacherSelf');
    await assert.rejects(
      () => REF.claimTeacherReferral(db, { FieldValue, Timestamp }, 'teacherSelf', { referralCode: sA.referralCode }),
      /الخاص بك/
    );
  });
});
