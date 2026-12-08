const test = require('node:test');
const assert = require('node:assert');
globalThis.window = globalThis;
require('./quick-model.js');
require('./deal-story.js');
const Q = globalThis.QuickModel;
const S = globalThis.DealStory;

const BASE = {route: 'Council lease', basis: 'price', price: '1000000', rent1: '80000', opexPct: '10', growthPct: '2', costsPct: '6.8', ltvPct: '50', ratePct: '6.5', loanType: 'io',
  entryMonth: '2027-01', exitMonth: '2032-01', exitYieldPct: '6', saleCostsPct: '3'};
const run = (extra) => Q.compute(Object.assign({}, BASE, extra || {}));
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= (tol || 0.01), a + ' is not ' + b);

test('lease profile: yearly growth gives one step a year and the right rent at sale', () => {
  const out = run();
  assert.ok(out.ok);
  const p = S.lease(out, {leaseYears: 25, leaseMin: 15});
  assert.equal(p.months, 60);
  assert.equal(p.steps.length, 5);
  assert.equal(p.events.length, 4);
  near(p.startRentPa, 80000);
  near(p.exitRentPa, 80000 * Math.pow(1.02, 4), 0.5);
  near(p.events[0].changePct, 2, 1e-6);
  assert.equal(p.leftAtSale, 20);
  assert.equal(p.meetsMin, true);
});

test('lease profile: rent-free months and a short lease are reported', () => {
  const out = run({rentFreeMonths: '6', growthPct: '0'});
  const p = S.lease(out, {leaseYears: 12, leaseMin: 15});
  assert.equal(p.rentFreeMonths, 6);
  assert.equal(p.events[0].kind, 'rentStarts');
  assert.equal(p.events[0].month, 7);
  assert.equal(p.leftAtSale, 7);
  assert.equal(p.meetsMin, false);
  assert.equal(S.lease(out, {}).leftAtSale, null);
});

test('rental income: years add up to the model rows', () => {
  const out = run();
  const data = S.income(out);
  assert.equal(data.years.length, 5);
  near(data.total.rent, out.rows.reduce((s, r) => s + r.rent, 0));
  near(data.total.noi, out.rows.reduce((s, r) => s + r.noi, 0));
  near(data.years[0].rent, 80000);
  near(data.years[0].noi, 72000);
  near(data.years[0].afterDebt, 72000 - 500000 * 0.065);
  near(data.margin, 0.9, 1e-9);
});

test('where the value comes from: the steps add up to the model profit', () => {
  [{}, {ltvPct: '0'}, {capexAmount: '50000'}, {rentFreeMonths: '6'}, {exitYieldPct: '9'}, {reviewType: 'fixed', reviewEvery: '5', reviewUpliftPct: '10', exitMonth: '2039-01'}, {loanType: 'amort', termYears: '25'}, {acqFeePct: '1', acqExitFeePct: '1'}].forEach((extra) => {
    const out = run(extra);
    assert.ok(out.ok, JSON.stringify(extra));
    const v = S.value(out);
    const moves = v.items.filter((item) => !item.total);
    const unleveredIndex = v.items.findIndex((item) => item.key === 'unlevered');
    const before = v.items.slice(0, unleveredIndex).reduce((s, item) => s + item.value, 0);
    near(before, v.unlevered, 0.5);
    near(v.unlevered, out.profitOnCost * out.allIn, 1);
    near(moves.reduce((s, item) => s + item.value, 0), v.levered, 1);
    if (v.geared) near(v.levered, out.profit, 0.01);
    if (v.growth != null) near(v.growth + v.shift, out.exitValue - out.price, 0.5);
  });
});

test('where the value comes from: a softer exit yield shows as a loss', () => {
  const v = S.value(run({exitYieldPct: '9'}));
  assert.ok(v.shift < 0);
  assert.equal(v.incomeShare, null);
  const tight = S.value(run({exitYieldPct: '5'}));
  assert.ok(tight.shift > 0);
  assert.ok(tight.incomeShare > 0 && tight.incomeShare < 1);
});

test('html draws three cards and nothing for a result that is not ready', () => {
  const out = run();
  const html = S.html(BASE, out, {leaseYears: 25, leaseMin: 15});
  assert.equal((html.match(/class="ds-card/g) || []).length, 3);
  assert.ok(html.includes('Lease profile') && html.includes('Rental income') && html.includes('Where the value comes from'));
  assert.equal(S.html(BASE, {ok: false}), '');
});

test('the main model schedule reads into the same shape and still adds up', () => {
  // Three years, costs as negative numbers, sale and loan repaid in the last month: the shape UW.compute returns.
  const schedule = [{m: 0, date: '2026-12-01', deposit: -100000, balance: -900000, tax: -40000, fees: -25000, capex: -10000, rent: 0, opex: 0, noi: 0, soSale: 0, exitSale: 0, saleCosts: 0, exitCosts: 0, interest: 0}];
  for (let m = 1; m <= 36; m++) schedule.push({m, date: (2027 + Math.floor((m - 1) / 12)) + '-' + String(((m - 1) % 12) + 1).padStart(2, '0') + '-01', deposit: 0, balance: 0, tax: 0, fees: 0, capex: 0,
    rent: 6000, opex: -900, noi: 5100, soSale: m === 2 ? 20000 : 0, exitSale: m === 36 ? 1020000 : 0, saleCosts: m === 36 ? -20400 : 0, exitCosts: 0, interest: -2700});
  const noiTotal = 5100 * 36;
  const unlevered = noiTotal + 20000 + 1020000 - 20400 - 1000000 - 65000 - 10000;
  const levered = unlevered - 2700 * 36 - 5000;
  const out = S.fromSchedule({errors: [], schedule, noi: 61200, exitNoi: 61200, debt: 500000, levered: {profit: levered}}, {entryYieldPct: 6, exitYieldPct: 6, purchaserPct: 0});
  assert.ok(out.ok);
  assert.equal(out.rows.length, 36);
  assert.equal(out.rows[0].label, 'Jan 2027');
  near(out.price, 1000000);
  near(out.purchaseCosts, 65000);
  near(out.totalCapex, 10000);
  near(out.saleCosts, 20400);
  assert.equal(out.exitBasis, 'yield');
  const v = S.value(out);
  near(v.unlevered, unlevered);
  near(v.items.filter((item) => !item.total).reduce((s, item) => s + item.value, 0), levered);
  assert.ok(v.items.some((item) => item.label === 'Shared ownership sales' && item.value === 20000));
  near(S.income(out).years[0].afterDebt, (5100 - 2700) * 12);
  // A sale that is not the exit income at the exit yield is shown as one change in value.
  const capped = S.fromSchedule({errors: [], schedule, noi: 61200, exitNoi: 61200, debt: 0, levered: {profit: unlevered}}, {entryYieldPct: 6, exitYieldPct: 5, purchaserPct: 0});
  assert.equal(capped.exitBasis, 'value');
  assert.ok(S.value(capped).items.some((item) => item.key === 'change'));
  assert.equal(S.fromSchedule({errors: ['x'], schedule}).ok, false);
});
