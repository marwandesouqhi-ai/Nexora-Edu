'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../adminClaims');

const fakeDb = (docs) => ({
  collection: (c) => ({ doc: (id) => ({ get: async () => ({ exists: `${c}/${id}` in docs, data: () => docs[`${c}/${id}`] }) }) }),
});
const fakeAuth = (customClaims) => {
  const calls = [];
  return { calls, getUser: async () => ({ customClaims }), setCustomUserClaims: async (uid, c) => calls.push([uid, c]) };
};

test('each right follows its own permission, and a stopped member gets none', () => {
  const member = (permissions, active = true) => A.adminClaimsFor(false, { active, permissions });
  assert.deepEqual(A.adminClaimsFor(true, null), { adminOwner: true });
  assert.deepEqual(member({ canInspectWorkspaces: true }), { adminInspect: true });
  assert.deepEqual(member({ canManageAds: true }), { adminAds: true });
  assert.deepEqual(member({ canManageSupport: true, canManageBilling: true }), {});
  assert.deepEqual(member({ canInspectWorkspaces: true, canManageAds: true }, false), {});
  assert.deepEqual(member(undefined), {});
  assert.deepEqual(A.adminClaimsFor(false, null), {});
});

test('claims are written only when they change, and the others stay', async () => {
  const db = fakeDb({ 'platform_owners/OWN': {}, 'admin_team/ADS': { active: true, permissions: { canManageAds: true } } });
  const owner = fakeAuth({ waInbox: true });
  assert.deepEqual(await A.syncAdminClaims(db, owner, 'OWN'), { changed: true });
  assert.deepEqual(owner.calls, [['OWN', { waInbox: true, adminOwner: true }]]);
  const same = fakeAuth({ adminAds: true });
  assert.deepEqual(await A.syncAdminClaims(db, same, 'ADS'), { changed: false });
  assert.equal(same.calls.length, 0);
  // no longer owner or member
  const gone = fakeAuth({ adminOwner: true, adminInspect: true, waInbox: true });
  await A.syncAdminClaims(db, gone, 'EX');
  assert.deepEqual(gone.calls, [['EX', { waInbox: true }]]);
});

test('a team record without an account is skipped', async () => {
  const auth = { getUser: async () => { throw Object.assign(new Error('x'), { code: 'auth/user-not-found' }); } };
  assert.deepEqual(await A.syncAdminClaims(fakeDb({}), auth, 'NONE'), { changed: false });
});

test('removing a team member: owner only, with the sign-in account, and never another kind of account', async () => {
  const docs = {
    'platform_owners/OWN': {}, 'platform_owners/OWN2': {},
    'admin_team/M': { active: true }, 'users/M': { accountMode: 'ADMIN_STAFF' },
    'admin_team/T': { active: true }, 'users/T': { accountMode: 'TEACHER' },
  };
  const db = {
    collection: (c) => ({ doc: (id) => ({ path: `${c}/${id}`, get: async () => ({ exists: `${c}/${id}` in docs, data: () => docs[`${c}/${id}`] }) }) }),
    batch: () => ({ delete: (r) => delete docs[r.path], commit: async () => undefined }),
  };
  const removed = [];
  const auth = { deleteUser: async (uid) => removed.push(uid) };
  const go = (actor, uid) => A.removeTeamMember(db, auth, actor, { uid });
  await assert.rejects(go(null, 'M'), { code: 'unauthenticated' });
  await assert.rejects(go('T', 'M'), { code: 'permission-denied' });
  await assert.rejects(go('OWN', 'OWN'), { code: 'failed-precondition' });
  await assert.rejects(go('OWN', 'OWN2'), { code: 'failed-precondition' });
  await assert.rejects(go('OWN', 'NOBODY'), { code: 'not-found' });
  assert.deepEqual(removed, []);
  await go('OWN', 'M');
  await go('OWN', 'T');
  assert.deepEqual(removed, ['M']);
  assert.deepEqual(Object.keys(docs).sort(), ['platform_owners/OWN', 'platform_owners/OWN2', 'users/T']);
});
