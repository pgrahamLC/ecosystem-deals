// node --test assets/dev-model.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
globalThis.window = globalThis;
require(path.join(__dirname, 'dev-model.js'));
const D = globalThis.DevModel;
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, (msg || '') + ' ' + a + ' vs ' + b);
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('every timing curve spreads exactly the amount, inside its months', () => {
  for (const curve of ['single', 'straight', 's', 'growing', 'split']) {
    const a = D.spread(120000, {curve, start: 3, end: 14}, 30);
    close(sum(a), 120000, 1e-6, curve);
    assert.equal(a.slice(0, 3).every((v) => v === 0), true, curve + ' before start');
    assert.equal(a.slice(15).every((v) => v === 0), true, curve + ' after end');
  }
});

test('the S-curve is slow, then fast, then slow, and symmetric', () => {
  const a = D.spread(1200000, {curve: 's', start: 13, end: 24}, 40).slice(13, 25);
  assert.ok(a[0] < a[2] && a[2] < a[5], 'rises to the middle');
  assert.ok(a[11] < a[9] && a[9] < a[6], 'falls after the middle');
  close(a[0], a[11], 1e-6, 'symmetric');
  const cum = (k) => sum(a.slice(0, k));
  assert.ok(cum(4) < 0.25 * 1200000 && cum(8) > 0.75 * 1200000, 'cumulative spend is an S');
});

test('a very wide S-curve is a straight line', () => {
  const a = D.spread(1200, {curve: 's', start: 0, end: 11, sd: 1e11}, 12);
  a.forEach((v) => close(v, 100, 1e-9));
});

test('normal distribution matches known values', () => {
  close(D.normCdf(0, 0, 1), 0.5, 1e-15);
  close(D.normCdf(1.96, 0, 1), 0.9750021048517795, 1e-13);
  close(D.normCdf(-3.5, 0, 1), 0.00023262907903552502, 1e-15);
  close(D.normCdf(5, 0, 1), 0.9999997133484281, 1e-15);
});

test('stamp duty on land at non-residential and residential rates', () => {
  assert.equal(D.sdlt(500000, 'nonresidential'), 14500);
  assert.equal(D.sdlt(150000, 'nonresidential'), 0);
  assert.equal(D.sdlt(200000, 'nonresidential'), 1000);
  assert.equal(D.sdlt(300000, 'residential'), 5000);
  assert.equal(D.sdlt(300000, 'none'), 0);
});

test('XIRR matches Excel on a dated cash flow', () => {
  const flows = new Array(13).fill(0); flows[0] = -1000; flows[12] = 1100;
  const dates = flows.map((_, m) => D.monthDate('2027-01-01', m));
  close(D.xirr(flows, dates), 0.1, 1e-6);
  assert.equal(D.xirr([100, 200], dates.slice(0, 2)), null);
});

test('a scheme: costs, sales, unlevered and levered cash flow tie out', () => {
  const r = D.run(D.example());
  const R = r.returns;
  close(sum(r.costPre), R.totalPre, 1e-6);
  close(R.unleveredProfit, R.netProceeds - R.totalPre, 1e-4, 'unlevered profit is proceeds less costs');
  close(R.leveredProfit, R.unleveredProfit - R.finance, 1e-4, 'levered = unlevered - finance');
  for (const t of r.tranches) { assert.ok(sum(t.drawn) <= t.facility + 1e-6, t.name); close(t.balance[r.n - 1], 0, 1e-6, t.name); }
  for (let m = 0; m < r.n; m++) { const drawn = sum(r.tranches.map((t) => t.drawn[m])); assert.ok(drawn <= r.costAll[m] + 1e-6, 'month ' + m); }
  assert.ok(R.leveredIrr > R.unleveredIrr, 'borrowing at these rates lifts the equity return');
  assert.equal(r.lines.find((l) => l.key === 'hard').timing.curve, 's', 'build cost is on an S-curve by default');
  assert.equal(r.warnings.length, 0, r.warnings.join(' | '));
});

test('equity pays first up to its cap, then the loans in order', () => {
  const r = D.run(D.example());
  const firstDraw = r.tranches.map((t) => t.drawn.findIndex((v) => v > 0));
  assert.ok(firstDraw[1] === -1 || firstDraw[1] >= firstDraw[0], 'senior 2 after senior 1');
  assert.ok(firstDraw[2] === -1 || firstDraw[2] >= Math.max(firstDraw[0], firstDraw[1]), 'mezzanine last');
  // Equity's first share goes in before any loan draws; here the land in month 0 costs more than that share.
  close(sum(r.equityIn.slice(0, firstDraw[0] + 1)), r.equityFirst, 1, 'equity funds up to its cap first');
  assert.ok(r.costAll[firstDraw[0]] > r.equityFirst);
});

test('loans not repaid by sales are flagged and taken from the investors', () => {
  const s = D.example();
  s.units.forEach((u) => { u.psf = 50; u.rentPcm = 100; });
  const r = D.run(s);
  assert.ok(r.warnings.some((w) => /still owed/.test(w)));
  for (const t of r.tranches) close(t.balance[r.n - 1], 0, 1e-6);
});

test('cost overrides replace the calculated amount and keep it for reference', () => {
  const s = D.example(); s.overrides = {maintenance: 9999};
  const l = D.run(s).lines.find((x) => x.key === 'maintenance');
  assert.equal(l.amount, 9999); assert.equal(l.overridden, true); assert.ok(l.calculated > 0);
});

test('waterfall shares out the whole levered cash flow', () => {
  const r = D.run(D.example());
  const w = D.waterfall(r);
  close(w.lp.profit + w.gp.profit, r.returns.leveredProfit, 1e-4);
  assert.ok(w.gp.irr > w.lp.irr, 'the sponsor promote lifts the GP return above the LP');
});

test('residual land value hits the target profit on sales', () => {
  const s = D.example();
  const rl = D.residualLand(s, 17.5);
  assert.equal(rl.achievable, true);
  const t = D.normalise(s); t.land.price = rl.price;
  const R = D.run(t).returns;
  close(R.leveredProfit / R.gdv, 0.175, 0.0005);
});

test('scenarios and sensitivity move the profit the right way', () => {
  const s = D.example();
  const base = D.run(s).returns.leveredProfit;
  assert.ok(D.run(s, {scenario: 'upside'}).returns.leveredProfit > base);
  assert.ok(D.run(s, {scenario: 'downside'}).returns.leveredProfit < base);
  const g = D.sensitivity(s);
  close(g.rows[2].cells[2].profit, base, 1e-6);
  assert.ok(g.rows[4].cells[2].profit > base && g.rows[2].cells[4].profit < base);
});

test('forward-funded homes are paid at the milestones; Section 106 is a planning cost', () => {
  const s = D.example();
  s.units.push({plot: 7, type: 'Affordable home', sqm: 80, tenure: 'ff', value: 200000}, {plot: 8, type: 'Affordable home', sqm: 80, tenure: 'ff', value: 200000});
  s.forwardFunding = {milestones: [{label: 'Start on site', month: 13, pct: 25}, {label: 'Roof on', month: 20, pct: 50}, {label: 'Handover', month: 24, pct: 25}]};
  s.s106 = {amount: 50000, start: 13, end: 13, curve: 'single'};
  const r = D.run(s);
  close(r.forward[13], 100000, 1e-6); close(r.forward[20], 200000, 1e-6); close(r.forward[24], 100000, 1e-6);
  close(sum(r.forward), 400000, 1e-6);
  assert.ok(r.returns.gdv >= 400000 + sum(r.sales));
  const l = r.lines.find((x) => x.key === 's106');
  assert.equal(l.amount, 50000); assert.equal(l.monthly[13], 50000); assert.equal(l.group, 'Planning');
  // Forward-funded homes still cost money to build.
  assert.ok(r.totals.sqm >= 160 + 549);
  s.forwardFunding.milestones[2].pct = 10;
  assert.ok(D.run(s).warnings.some((w) => /add up to 85%/.test(w)));
  s.forwardFunding.milestones = [];
  assert.ok(D.run(s).warnings.some((w) => /no payment milestones/.test(w)));
});

test('forward funding levers: price, first payment share, timing and loan rate', () => {
  const s = D.exampleForward();
  const base = D.run(s);
  const ffBase = sum(base.forward);
  assert.equal(base.totals.forwardFunded, 4);
  assert.equal(base.warnings.length, 0);
  close(base.forward[13], ffBase * 0.2, 1e-6); close(base.forward[19], ffBase * 0.4, 1e-6); close(base.forward[24], ffBase * 0.4, 1e-6);
  // Price: only the forward-funded homes move.
  const up = D.run(Object.assign({}, s, {adjust: {ffPct: 10}}));
  close(sum(up.forward), ffBase * 1.1, 1e-6);
  close(up.returns.gdv - base.returns.gdv, ffBase * 0.1, 1e-6);
  // First payment share: the later payments scale so the whole price is still paid.
  const front = D.run(Object.assign({}, s, {adjust: {ffFirstPct: 50}}));
  close(front.forward[13], ffBase * 0.5, 1e-6); close(front.forward[19], ffBase * 0.25, 1e-6); close(front.forward[24], ffBase * 0.25, 1e-6);
  close(sum(front.forward), ffBase, 1e-6);
  assert.ok(front.returns.peakEquity < base.returns.peakEquity, 'more money up front means less equity in at the peak');
  // Timing: every payment moves by the same number of months and the cash flow stretches to hold it.
  const late = D.run(Object.assign({}, s, {adjust: {ffShift: 3}}));
  close(late.forward[16], ffBase * 0.2, 1e-6); close(late.forward[27], ffBase * 0.4, 1e-6);
  close(sum(late.forward), ffBase, 1e-6);
  assert.ok(late.returns.finance > base.returns.finance);
  // Loan rates: more points, more interest; the entered figures are untouched at zero.
  const dear = D.run(Object.assign({}, s, {adjust: {ratePts: 2}}));
  assert.ok(dear.returns.finance > base.returns.finance);
  assert.ok(dear.returns.leveredProfit < base.returns.leveredProfit);
  close(D.run(Object.assign({}, s, {adjust: {ffPct: 0, ffShift: 0, ffFirstPct: null, ratePts: 0}})).returns.leveredProfit, base.returns.leveredProfit, 1e-6);
});
