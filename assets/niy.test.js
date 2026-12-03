import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

// House rule: every entry price and every sale price capitalises NOI (rent after voids and running costs) at a net
// initial yield. Nothing is priced off gross rent.
await import('./gates-model.js');
await import('./quick-model.js');
const Q = globalThis.QuickModel;
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= (tolerance || 1e-6), actual + ' is not ' + expected);
const base = {basis: 'price', price: 1000000, rent1: 100000, opexPct: 20, growthPct: 0, costsPct: 5, ltvPct: 0, ratePct: 0, entryMonth: '2027-01', exitMonth: '2030-01', exitYieldPct: 8, saleCostsPct: 0};

test('the sale price is NOI over the exit NIY, so it moves with costs when the rent does not', () => {
  const lean = Q.compute(base);
  const heavy = Q.compute(Object.assign({}, base, {opexPct: 40}));
  near(lean.exitValue, lean.exitNoi / 0.08, 1e-6);
  near(heavy.exitValue, heavy.exitNoi / 0.08, 1e-6);
  near(lean.exitNoi, 80000, 1e-6);
  near(heavy.exitNoi, 60000, 1e-6);
  // Same gross rent, lower NOI: a gross yield would leave the sale price where it was.
  near(heavy.exitValue / lean.exitValue, 0.75, 1e-9);
});

test('the entry NIY is year one NOI over the price plus purchase costs', () => {
  const out = Q.compute(base);
  near(out.niy, 80000 / 1050000, 1e-9);
  assert.ok(out.niy < 100000 / 1000000, 'the entry yield is below the gross yield');
});

test('the Model works both prices back from NOI', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const gates = readFileSync(new URL('./gates.js', import.meta.url), 'utf8');
  // Exit: NOI at exit over the exit NIY, less buyer's costs.
  assert.ok(page.includes('exitNoi=scheduledYear(exitPower)*(1-num(s.opexMargin)/100),exitValue=exitNoi/(num(s.exitYield)/100)/(1+num(s.exitPurchaserPct)/100)'));
  // Entry from a target yield: the bid is worked back from NOI, not from rent.
  assert.ok(page.includes('const noi=modelRent-annualOpex,bid=UW.bid(noi,num(s.entryYield)/100'));
  // Entry in the deal file: the price an entry NIY implies, and the NIY a typed price implies, both on rent after costs.
  assert.ok(gates.includes('modelledRent * (1 - marginAt(price) / 100) / (target * (1 + purchaserIn))'));
  assert.ok(gates.includes('100 * modelledRent * (1 - s.opexMargin / 100) / (s.price * (1 + purchaserIn))'));
});
