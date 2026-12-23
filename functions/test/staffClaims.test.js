'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../staffClaims');

const fakeAuth = (customClaims) => {
  const calls = [];
  return { calls, getUser: async () => ({ customClaims }), setCustomUserClaims: async (uid, c) => calls.push([uid, c]) };
};

test('claims follow the permissions, and an inactive or QR-only assistant gets none', () => {
  assert.deepEqual(S.claimsFor({ active: true, teacherId: 'T', canManageExams: true }), { staffOf: 'T', staffExams: true, staffMaterials: false });
  assert.deepEqual(S.claimsFor({ active: true, teacherId: 'T', canManageStudents: true }), { staffOf: 'T', staffExams: false, staffMaterials: true });
  assert.deepEqual(S.claimsFor({ active: true, teacherId: 'T', canScanQr: true }), {});
  assert.deepEqual(S.claimsFor({ active: false, teacherId: 'T', canManageExams: true }), {});
  assert.deepEqual(S.claimsFor(null), {});
});

test('unchanged claims are not written, removed access clears them, other claims stay', async () => {
  const same = fakeAuth({ staffOf: 'T', staffExams: true, staffMaterials: false });
  await S.applyStaffClaims(same, 'A', { active: true, teacherId: 'T', canManageExams: true });
  assert.equal(same.calls.length, 0);
  const gone = fakeAuth({ staffOf: 'T', staffExams: true, staffMaterials: false, other: 1 });
  await S.applyStaffClaims(gone, 'A', null);
  assert.deepEqual(gone.calls, [['A', { other: 1 }]]);
});
