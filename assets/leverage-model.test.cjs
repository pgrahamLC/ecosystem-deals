// node --test assets/leverage-model.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
globalThis.window = globalThis;
require('./leverage-model.js');
const L = globalThis.LeverageModel;
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + ' is not ' + b);

test('the all-in cost adds the margin and spreads the fee over the term', () => {
  near(L.allIn(0.05, 0.015, 0, 3), 0.065);
  near(L.allIn(0.05, 0.015, 0.015, 3), 0.07);
  assert.equal(L.allIn(null, 0.015, 0, 3), null);
});
test('a yield above the cost of debt lifts the return on equity; below it, borrowing costs', () => {
  const up = L.check({yieldOnCost: 0.08, ref: 0.05, margin: 0.015, ltv: 0.6});
  near(up.cashOnCash, (0.08 - 0.6 * 0.065) / 0.4);
  assert.ok(up.positive && up.cashOnCash > 0.08);
  const down = L.check({yieldOnCost: 0.06, ref: 0.05, margin: 0.015, ltv: 0.6});
  assert.ok(!down.positive && down.cashOnCash < 0.06);
});
test('cover, the stress test and the largest loan follow the hurdles given', () => {
  const r = L.check({yieldOnCost: 0.08, ref: 0.05, margin: 0.015, ltv: 0.6}, {coverMin: 1.25, stressBp: 100, ltvMax: 0.6, leverageMin: 0.065, cashOnCashMin: 0.07});
  near(r.cover, 0.08 / (0.6 * 0.065));
  near(r.stressCover, 0.08 / (0.6 * 0.075));
  near(r.maxLtvForCover, 0.08 / (0.065 * 1.25));
  near(r.rateRoomToCover, 0.08 / (0.6 * 1.25) - 0.065);
  assert.deepEqual(r.passes, {leverage: true, cashOnCash: true, cover: true, stressCover: true, ltv: true});
  assert.equal(L.check({yieldOnCost: 0.08, ref: 0.05, margin: 0.015, ltv: 0.7}, {ltvMax: 0.6}).passes.ltv, false);
});
test('a missing input gives no answer rather than a guess', () => {
  assert.equal(L.check({yieldOnCost: '', ref: 0.05, margin: 0.015, ltv: 0.6}), null);
  assert.equal(L.check({yieldOnCost: 0.08, ref: 0.05, margin: 0.015, ltv: 1}), null);
});
test('the grid moves the reference rate, not the margin', () => {
  const g = L.grid({yieldOnCost: 0.08, ref: 0.05, margin: 0.015}, [0.5, 0.6], [0, 0.01]);
  near(g[1].cells[1].cashOnCash, (0.08 - 0.6 * 0.075) / 0.4);
});
