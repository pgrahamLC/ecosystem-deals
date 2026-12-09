const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'engine/engine-model.js', 'screen/screen-model.js'].forEach((f) => require(path.join(ROOT, f)));
const cfg = require(path.join(ROOT, 'data/market-entry/gates.json'));
const S = globalThis.ScreenModel, E = globalThis.EngineModel;
// Illustrative figures only: not a real deal.
const base = {form: 'house', homes: '1', country: 'England', channel: 'auction', price: '150000', rent: '14000'};

test('asks for price and rent before screening', () => {
  const r = S.screen({}, cfg);
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['purchase price', 'stabilised rent']);
  assert.deepEqual(S.screen(Object.assign({}, base, {exitMode: 'value'}), cfg).missing, ['exit value']);
});

test('gives 14 cards that match the engine run exactly', () => {
  const r = S.screen(base, cfg, {skipCeiling: true});
  assert.equal(r.ok, true);
  assert.equal(r.cards.length, 14);
  const p = S.prepare(base, cfg);
  const run = E.runGates(p.price, p.rent, p.a, cfg, {}, p.deal);
  run.gates.gates.forEach((g, i) => {
    assert.equal(r.cards[i].n, g.n);
    assert.equal(r.cards[i].value, g.valueText);
    assert.equal(r.cards[i].threshold, g.thresholdText);
  });
  assert.equal(r.figures.yieldOnCost, run.metrics.yieldOnCost);
  assert.equal(r.passed + r.failed + r.evidence + r.open, 14);
});

test('the same deal as the engine with default inputs reconciles to the engine assumptions', () => {
  const p = S.prepare(base, cfg);
  const a = E.config(cfg, {nonUk: false});
  assert.equal(p.a.ltvPct, a.ltvPct);
  assert.equal(p.a.exitYieldPct, a.exitYieldPct);
  assert.equal(p.a.ownerSharePct, a.ownerSharePct);
});

test('gates 6 and 14 wait on evidence until it is entered', () => {
  const r = S.screen(base, cfg, {skipCeiling: true});
  const g14 = r.cards.find((c) => c.n === 14);
  assert.equal(g14.status, 'evidence');
  assert.equal(g14.label, 'Awaiting evidence');
  assert.notEqual(r.cards.find((c) => c.n === 6).status, 'open');
  const r2 = S.screen(Object.assign({}, base, {leaseYears: '20'}), cfg, {skipCeiling: true});
  assert.equal(r2.cards.find((c) => c.n === 14).status, 'pass');
});

test('typed works replace the house allowances', () => {
  const r = S.screen(Object.assign({}, base, {works: '40000'}), cfg, {skipCeiling: true});
  assert.equal(Math.round(r.figures.works), 40000);
  assert.ok(r.worksTyped);
});

test('a lease-up keeps the yield on stabilised NOI but lowers the IRR', () => {
  const a = S.screen(base, cfg, {skipCeiling: true});
  const b = S.screen(Object.assign({}, base, {leaseUpMonths: '6'}), cfg, {skipCeiling: true});
  assert.ok(Math.abs(a.figures.noi - b.figures.noi) < 1);
  assert.ok(Math.abs(a.figures.yieldOnCost - b.figures.yieldOnCost) < 1e-9);
  assert.ok(b.figures.leveredIrr < a.figures.leveredIrr);
});

test('an ARV or VP exit sells at the stated value', () => {
  const r = S.screen(Object.assign({}, base, {exitMode: 'value', exitValue: '240000'}), cfg, {skipCeiling: true});
  assert.ok(Math.abs(r.figures.exitValue - 240000) < 1);
});

test('operator contract income sets the rent share for gate 13', () => {
  const r = S.screen(Object.assign({}, base, {contractIncome: '17500'}), cfg, {skipCeiling: true});
  const g13 = r.cards.find((c) => c.n === 13);
  assert.equal(g13.status, 'fail');
  assert.equal(g13.value, '1.25x');
});

test('the price that clears is the engine bid ceiling and no gate fails there', () => {
  const r = S.screen(base, cfg);
  const p = S.prepare(base, cfg);
  assert.equal(r.ceiling, E.bidCeiling(p.rent, p.a, cfg, {}, p.deal));
  if (r.ceiling != null) {
    const at = S.screen(Object.assign({}, base, {price: String(r.ceiling)}), cfg, {skipCeiling: true});
    assert.equal(at.failed, 0);
  }
});

test('a gap is hidden when it contradicts the status', () => {
  assert.equal(S.gapText({status: 'fail', headroom: 1.1, unit: 'x'}), '');
  assert.equal(S.gapText({status: 'fail', headroom: -49, unit: 'bp'}), '-49bp');
  assert.equal(S.gapText({status: 'pass', headroom: 0.15, unit: 'x'}), '+0.15x');
});
