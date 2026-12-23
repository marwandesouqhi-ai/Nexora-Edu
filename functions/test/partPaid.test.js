'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { settlePartPaid } = require('../enrollment');

test('a charge part-paid before full payment became the rule asks only for the rest', () => {
  const c = settlePartPaid({ status: 'PARTIAL', amount: 350, paidAmount: 200 });
  assert.deepEqual([c.status, c.originalAmount, c.discount, c.amount, c.priorPaid, c.paidAmount], ['UNPAID', 350, 200, 150, 200, 200]);
  assert.deepEqual(settlePartPaid(c), c);
});

test('other charges are left as they are', () => {
  const paid = { status: 'PAID', amount: 300, paidAmount: 300 };
  assert.equal(settlePartPaid(paid), paid);
});
