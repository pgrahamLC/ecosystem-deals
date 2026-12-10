import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

await import('./gates-model.js');
const G = globalThis.GatesModel;
const config = JSON.parse(readFileSync(new URL('../data/market-entry/gates.json', import.meta.url)));
const t = G.thresholds(config);
assert.equal(Math.round(t.unleveredIrr * 1000), 105);
assert.equal(Math.round(t.yoc * 1000), 60); // the exit yield: the plan wording, as in the appraisal tool
assert.equal(Math.round(t.leveredIrr * 1000), 150);
assert.equal(Math.round(t.postTaxIrr * 1000), 95);
assert.equal(Math.round(t.profitOnCost * 1000), 200); // provisional 20%, as in the appraisal tool
assert.equal(t.multiple, 1.5);

const evidence = {attribution: true, bridge: true, fees: true, term: true};
const metrics = {
  noi: 40000,
  annualRent: 50000,
  annualOpex: 10000,
  fees: 30000,
  allIn: 1100000,
  price: 1000000,
  debt: 550000,
  interestRate: 0.065,
  annualInterest: 35750,
  yieldOnCost: 40000 / 1100000,
  profitOnCost: 0.04,
  unleveredIrr: 0.08,
  leveredIrr: 0.11,
  postTaxIrr: 0.07,
  leveredMultiple: 1.2,
  peakEquity: 500000,
  cheque: 2000000,
  paybackYears: 4,
  holdYears: 3,
  cashOnCash: 0.02,
  ltv: 0.55,
  ltc: 0.5,
  dscr: 40000 / 35750,
  breakEvenUnlev: 0.062,
  breakEvenLev: 0.061,
  downside: {multiple: 0.9, dscr: 0.8, unleveredIrr: -0.02, ltv: 0.55},
  operatorCover: null
};
const result = G.score(metrics, evidence, config);
assert.equal(result.verdict, 'FAIL');
assert.equal(result.gates.length, 14);
assert.equal(result.gates.filter((row) => row.status === 'pass').length < 14, true);
assert.equal(result.gates[8].status, 'fail');
assert.equal(result.gates[2].status, 'fail');
assert.equal(result.takeaway || G.takeaway(result).includes(';'), false);
assert.equal(G.takeaway(result).includes('\u2014'), false);
assert.equal(G.lotScreen({guide_price: 100000, title: 'House'}, config).tag, 'untested');
assert.equal(G.lotScreen({guide_price: 100000, title: 'Let at £2,000 pa'}, config).tag, 'out');
assert.equal(G.lotScreen({guide_price: 100000, title: 'Let at £12,000 pa'}, config).reason.includes('not a pass'), true);

const copy = JSON.stringify(result.gates.map((row) => row.name + row.thresholdText + row.calc));
assert.equal(copy.includes(';'), false);
assert.equal(copy.includes('\u2014'), false);
// Appraisal tool definitions.
const tool = G.score(Object.assign({}, metrics, {exitValue: 1300000, allIn: 1000000, debt: 500000, noi: 60000, annualInterest: 32500, yieldOnCost: 0.06, interestRate: 0.065, ltv: 0.5}), evidence, config);
assert.equal(tool.gates[2].valueText.endsWith('30.0%'), true, 'profit on cost is (exit value - all-in) / all-in');
assert.equal(tool.gates[5].valueText.includes('5.5%'), true, 'cash on cash is on the equity left in');
assert.equal(tool.gates[6].status, 'fail', 'yield on cost 6.0% is not above the 6.5% loan rate');
const lowExit = G.score(Object.assign({}, metrics, {exitValue: 700000, debt: 550000, ltv: 0.5}), evidence, config);
assert.equal(lowExit.gates[7].status, 'fail', 'LTV is tested at sale too: 550k over 700k is 79%');
console.log('gates model tests passed');
console.log(G.takeaway(result));
console.log('cleared', result.cleared, 'fails', result.fails, 'binding', result.binding.n, result.binding.name);

// Hurdles 1, 5, 9 and 14 follow the appraisal tool: worked out from the numbers, with no evidence tick.
{
  const good = Object.assign({}, metrics, {noi: 90000, annualRent: 110000, annualOpex: 20000, yieldOnCost: 90000 / 1100000, profitOnCost: 0.3, exitValue: 1500000,
    unleveredIrr: 0.15, leveredIrr: 0.22, postTaxIrr: 0.16, leveredMultiple: 1.9, cashOnCash: 0.1, dscr: 90000 / 35750, incomeReturn: 270000, unleveredProfit: 600000,
    downside: {multiple: 1.3, dscr: 2, unleveredIrr: 0.08, ltv: 0.55}, leaseRemaining: 20, vpValue: 0});
  const at = (m, ev) => { const r = G.score(m, ev || {}, config); return (n) => r.gates[n - 1]; };
  const plain = at(good);
  assert.equal(plain(1).status, 'pass');
  assert.match(plain(1).valueText, /^Income 45%, capital 55% of unlevered profit\. Shown$/);
  assert.equal(at(Object.assign({}, good, {incomeReturn: null}))(1).status, 'amber');
  [2, 3, 4].forEach((n) => assert.equal(plain(n).status, 'pass', 'hurdle ' + n));
  assert.equal(plain(5).status, 'pass');
  assert.equal(at(Object.assign({}, good, {unleveredIrr: 0.05}))(5).status, 'fail');
  assert.equal(at(Object.assign({}, good, {unleveredIrr: null}))(5).status, 'amber');
  assert.equal(plain(9).status, 'pass');
  assert.equal(at(Object.assign({}, good, {dscr: 1.1}))(9).status, 'fail');
  // 14, operator lease: long lease passes; a short lease passes only with a vacant possession value; no lease length is no data.
  assert.equal(plain(14).status, 'pass');
  assert.equal(at(Object.assign({}, good, {leaseRemaining: 8}))(14).status, 'amber');
  assert.equal(at(Object.assign({}, good, {leaseRemaining: 8, vpValue: 900000}))(14).status, 'pass');
  assert.equal(at(Object.assign({}, good, {leaseRemaining: null}))(14).status, 'amber');
  // 14, direct let: still needs the valuation evidence on file.
  const direct = Object.assign({}, good, {directLet: true, leaseRemaining: null});
  assert.equal(at(direct)(14).status, 'amber');
  assert.equal(at(direct, {term: true})(14).status, 'pass');
}

// The Model's sub-operator tick passes headOperator: true. Hurdle 13 is not applicable; nothing else moves.
{
  const ticked = G.score(Object.assign({}, metrics, {operatorCover: 1.1, headOperator: true}), evidence, config);
  const plain = G.score(Object.assign({}, metrics, {operatorCover: 1.1}), evidence, config);
  assert.equal(plain.gates[12].status, 'fail');
  assert.equal(ticked.gates[12].status, 'pass');
  assert.equal(ticked.gates[12].notApplicable, true);
  assert.match(ticked.gates[12].valueText, /a head operator/);
  assert.deepEqual(ticked.gates.filter((g) => g.n !== 13).map((g) => g.status), plain.gates.filter((g) => g.n !== 13).map((g) => g.status));
}
