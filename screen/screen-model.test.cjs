const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'engine/engine-model.js', 'assets/pass-levers.js', 'screen/screen-model.js'].forEach((f) => require(path.join(ROOT, f)));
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

test('all gates clear at: no gate fails at the price, the rent or the exit yield found', () => {
  const ca = S.clearAt(base, cfg);
  assert.ok(ca.price != null && ca.rent != null);
  const none = (f) => S.screen(f, cfg, {skipCeiling: true}).failed === 0;
  assert.ok(none(Object.assign({}, base, {price: String(ca.price)})));
  assert.ok(none(Object.assign({}, base, {rent: String(ca.rent)})));
  assert.ok(!none(Object.assign({}, base, {rent: String(ca.rent - 200)})));
  if (ca.exitYield != null) assert.ok(none(Object.assign({}, base, {exitYieldPct: String(ca.exitYield * 100)})));
  else assert.ok(ca.exitBlockers.length > 0);
});

test('each gate gives the price at which it clears on its own, with levers', () => {
  const nd = S.needs(base, cfg);
  assert.equal(nd.length, 14);
  nd.forEach((x) => assert.ok(x.levers.length > 0));
  const g2 = nd[1];
  assert.ok(g2.price != null);
  const at = S.screen(Object.assign({}, base, {price: String(g2.price)}), cfg, {skipCeiling: true});
  assert.notEqual(at.cards[1].status, 'fail');
  assert.equal(nd[13].evidence.length > 0, true);
});

test('sensitivity grid: the asking cell matches the base run', () => {
  const g = S.grid(base, cfg, 'rent');
  const row = g.rows.find((r) => r.base);
  assert.equal(row.cells[2].fails, S.screen(base, cfg, {skipCeiling: true}).failed);
  const e = S.grid(base, cfg, 'exit');
  assert.equal(e.rows.find((r) => r.base).cells[2].fails, S.screen(base, cfg, {skipCeiling: true}).failed);
});

test('scenarios leave the base case alone and mark the market-linked ones', () => {
  const list = S.scenarios(base, cfg, {gilt5: 0.048, giltDay: 'x', bankRateNow: 0.04, bankRateFwd: 0.0425, bankRateSource: 's', marketExitYield: 0.0475, marketExitSource: 's'});
  assert.equal(list[0].key, 'base');
  assert.equal(list[0].failed, S.screen(base, cfg, {skipCeiling: true}).failed);
  assert.ok(list.find((s) => s.key === 'gilt5').timeSensitive);
  assert.ok(list.find((s) => s.key === 'exit3'));
  assert.equal(cfg.anchors.gilt, 0.05);
});

test('market references are dated and linked, and never in the gate settings', () => {
  const F = require(path.join(ROOT, 'data/market/forecasts.json'));
  F.references.items.forEach((r) => {
    assert.match(r.published, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(r.url, /^https:\/\//);
    assert.ok(r.gates.length);
  });
  assert.ok(!JSON.stringify(cfg).includes('Knight Frank'));
});

test('how to pass: every solved move clears its gate in a fresh run, and flags gates it breaks', () => {
  const f = Object.assign({}, base, {contractIncome: '19000'});
  const h = S.howToPass(f, cfg);
  assert.ok(h.failing.length > 0);
  const field = {price: 'price', rate: 'ratePct', ltv: 'ltvPct', exit: 'exitYieldPct', hold: 'holdYears', rent: 'rent', works: 'works'};
  h.gates.forEach((g) => g.options.forEach((o) => {
    const r = S.screen(Object.assign({}, f, {[field[o.key]]: String(o.value)}), cfg, {skipCeiling: true});
    assert.notEqual(r.cards[g.n - 1].status, 'fail', 'gate ' + g.n + ' via ' + o.key);
    const now = r.cards.filter((c) => c.status === 'fail').map((c) => c.n);
    assert.deepEqual(o.breaks, now.filter((n) => h.failing.indexOf(n) < 0));
  }));
  // Gate 13 fails at this contract income: the fix pays Mack more (a lower rent share).
  const g13 = h.gates.find((g) => g.n === 13);
  assert.ok(g13.options.some((o) => o.key === 'rent' && /pay Mack more/.test(o.text)));
});

test('how to pass: when no single move clears all, two moves together do', () => {
  const f = Object.assign({}, base, {contractIncome: '19000'});
  const h = S.howToPass(f, cfg);
  if (!h.all.length && h.pairs.length) {
    const x = h.pairs[0];
    const field = {price: 'price', rate: 'ratePct', ltv: 'ltvPct', exit: 'exitYieldPct', hold: 'holdYears', rent: 'rent', works: 'works'};
    const r = S.screen(Object.assign({}, f, {[field[x.first.key]]: String(x.first.value), [field[x.second.key]]: String(x.second.value)}), cfg, {skipCeiling: true});
    assert.equal(r.failed, 0);
  }
});

test('sub-operator: gate 13 is not applicable, counted cleared, and the head operator is the risk', () => {
  const r = S.screen(Object.assign({}, base, {structure: 'sub', headOperator: 'Mears', headOperatorEnd: 'Aug 2029', contractIncome: '15000'}), cfg, {skipCeiling: true});
  const g13 = r.cards.find((c) => c.n === 13);
  assert.equal(g13.status, 'pass');
  assert.equal(g13.label, 'Not applicable');
  assert.match(g13.value, /Mears/);
  const run = S.prepare(Object.assign({}, base, {structure: 'sub', headOperator: 'Mears', headOperatorEnd: 'Aug 2029'}), cfg);
  assert.equal(run.rent, 14000);
  const g = E.runGates(run.price, run.rent, run.a, cfg, {}, run.deal).gates.gates[12];
  assert.match(g.evidence, /Aug 2029/);
});

test('cards from a gate result the Model scored, with gate 13 blurred when Mack is paid by a head operator', () => {
  const run = S.prepare(base, cfg);
  const g = E.runGates(run.price, run.rent, run.a, cfg, {}, run.deal).gates;
  const plain = S.fromGates(g);
  assert.equal(plain.cards.length, 14);
  plain.cards.forEach((c, i) => assert.equal(c.value, g.gates[i].valueText));
  const head = S.fromGates(g, {headOperator: true});
  assert.equal(head.cards[12].label, 'Not applicable');
  assert.equal(head.cards[12].status, 'pass');
  assert.equal(head.cards[12].gap, '');
  const others = (r) => r.cards.filter((c) => c.n !== 13).map((c) => c.label);
  assert.deepEqual(others(head), others(plain));
  assert.equal(S.fromGates(null), null);
});
