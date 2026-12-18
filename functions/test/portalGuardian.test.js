'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const P = require('../portal');

const base = { teacherId: 'T1', joinCode: 'STU-ABCDE', guardianCode: 'PAR-FGHIJ', phone: '01000000001', guardianPhone: '01200000002' };

test('a card is reachable under the student code and the guardian code with either phone', async () => {
  const ids = await P.proofIdsFor(null, base);
  assert.equal(ids.length, 4);
  for (const code of ['STU-ABCDE', 'PAR-FGHIJ']) {
    for (const phone of ['01000000001', '01200000002']) assert.ok(ids.includes(P.proofId(code, phone)), `${code} + ${phone}`);
  }
});

test('students without a guardian code keep only the student-code ids', async () => {
  const ids = await P.proofIdsFor(null, { ...base, guardianCode: undefined });
  assert.equal(ids.length, 2);
  assert.ok(!ids.includes(P.proofId('PAR-FGHIJ', '01000000001')));
});

test('the guardian code alone cannot open another student card (id also depends on the phone)', async () => {
  const ids = await P.proofIdsFor(null, base);
  assert.ok(!ids.includes(P.proofId('PAR-FGHIJ', '01999999999')));
});
