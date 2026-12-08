// node --test platform/platform-model.test.cjs
// The platform must reconcile with the approved Acquisitions model: same inputs, same answers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'assets/rent-gap.js', 'plan2/match-model.js', 'engine/engine-model.js', 'platform/platform-model.js'].forEach((f) => require(path.join(ROOT, f)));
const E = globalThis.EngineModel, P = globalThis.PlatformModel;
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const gates = read('data/market-entry/gates.json'), rents = read('data/rent-scenarios.json'), prices = read('prices.json'), asm = read('data/platform/assumptions.json');
const ctx = {gates, rents, prices, assumptions: {}};
const flat = (over) => Object.assign({id: 'lot:3:t1', channel: 'auction', live: true, address: '2 bed flat, Liverpool L4 3RT', postcode: 'L4 3RT', city: 'Liverpool', town: 'Liverpool', region: 'NW', guide: 40000, guideBasis: 'guide', form: 'flat', beds: 2, checked: true}, over || {});
const contract = {req: {name: 'Liverpool TA leasing', holders: [], termYears: 10, termText: '10 years', sources: []}, stage: {label: 'Open to join', bucket: 'current'}, fw: {}, evidence: {score: 2}};

test('deal key drops the row number so it survives a refresh', () => {
  assert.equal(P.dealKey({id: 'lot:12:lot-abc'}), 'lot:lot-abc');
  assert.equal(P.dealKey({id: 'agent:xyz'}), 'agent:xyz');
});

test('base scenario reproduces the engine underwrite exactly', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  assert.equal(u.ok, true);
  const s = P.runScenario(u, gates, {}, {});
  assert.equal(s.irrLev, u.run.result.leveredIrr);
  assert.equal(s.irrUnlev, u.run.result.unleveredIrr);
  assert.equal(s.multiple, u.run.result.multiple);
  assert.equal(s.equity, u.run.result.equity);
  assert.equal(s.cleared, u.cleared);
  assert.ok(Math.abs(s.netYield - u.netYield) < 1e-12);
});

test('levers move returns in the expected direction', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  const base = P.runScenario(u, gates, {}, {});
  assert.ok(P.runScenario(u, gates, {rentPct: 90}, {}).irrLev < base.irrLev, 'less rent, lower IRR');
  assert.ok(P.runScenario(u, gates, {price: u.price * 1.2}, {}).irrLev < base.irrLev, 'higher price, lower IRR');
  assert.ok(P.runScenario(u, gates, {exitYieldPct: base.levers.exitYieldPct + 1}, {}).irrLev < base.irrLev, 'wider exit, lower IRR');
  assert.ok(P.runScenario(u, gates, {voidPct: 10}, {}).noi < base.noi, 'more voids, lower NOI');
  assert.ok(P.runScenario(u, gates, {epc: 10000}, {}).allIn > base.allIn, 'EPC capex adds to cost');
});

test('lease length feeds hurdle 14 through the approved gates model', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  const g14 = (s) => s.gates.gates.find((g) => g.n === 14).status;
  assert.equal(g14(P.runScenario(u, gates, {}, {})), 'amber', 'no lease entered is no data');
  assert.equal(g14(P.runScenario(u, gates, {leaseYears: 20}, {})), 'pass');
});

test('downside follows gate 12 (rent cut and exit yield out from gates.json)', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  const set = P.scenarioSet(u, gates, asm, {}, {});
  assert.deepEqual(set.map((s) => s.key), ['downside', 'base', 'upside']);
  assert.ok(Math.abs(set[0].run.rent - u.rent * (1 - gates.downsideRentCut)) < 1e-6);
  assert.ok(Math.abs(set[0].run.exitYield - (u.assumptions.exitYieldPct / 100 + gates.spreadsBp.downsideExit / 10000)) < 1e-9);
  assert.match(set[2].basis, /not IC-approved/);
});

test('recommendation rules', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  E.addCeiling(u, {gates}, {});
  if (u.verdict.key === 'clear') {
    const r = P.recommend(u, [contract], asm);
    assert.ok(['proceed', 'conditional'].includes(r.key));
    assert.equal(P.recommend(u, [], asm).key, 'conditional', 'no live contract is a condition');
  }
  const none = E.underwrite(flat({guide: null, postcode: 'ZZ1 1ZZ', city: 'Nowhere', town: 'Nowhere'}), ctx, null, {});
  assert.equal(P.recommend(none, [], asm).key, 'na');
  // Failing at the guide: Hold inside the band, Decline outside.
  const fake = {ok: true, verdict: {key: 'fail', why: 'Fails gate 3.'}, price: 100000};
  assert.equal(P.recommend(Object.assign({ceiling: 90000}, fake), [], asm).key, 'hold');
  assert.equal(P.recommend(Object.assign({ceiling: 50000}, fake), [], asm).key, 'decline');
  assert.equal(P.recommend(Object.assign({ceiling: null}, fake), [], asm).key, 'decline');
});

test('stages up to partner validation come from the model; register overrides them', () => {
  const row = {site: flat(), uw: E.underwrite(flat(), ctx, null, {}), contracts: []};
  E.addCeiling(row.uw, {gates}, {});
  const d = P.toDeal(row, asm, {});
  assert.ok(['sourced', 'screening', 'underwriting', 'partner', 'passed'].includes(d.autoStage));
  const o = P.applyRegister(d, {stage: 'dd', owner: 'PG'});
  assert.equal(o.stage, 'dd'); assert.equal(o.stageManual, true); assert.equal(o.owner, 'PG');
  assert.equal(P.applyRegister(d, {}).owner, null, 'no owner is invented');
});

test('weighted pipeline uses the stated stage probabilities', () => {
  const mk = (stage, asking) => ({stage, asking, equity: 1, rec: {key: 'conditional'}, netYield: 0.1, irrLev: 0.2, decision: null});
  const k = P.kpis([mk('underwriting', 100000), mk('partner', 200000), mk('passed', 500000)], asm, '2026-12-08');
  assert.equal(k.active, 2);
  assert.equal(k.pipelineValue, 300000);
  assert.ok(Math.abs(k.weighted - (100000 * asm.stageProbability.underwriting + 200000 * asm.stageProbability.partner)) < 1e-6);
});

test('readiness: nothing not on file is marked ready', () => {
  const row = {site: flat(), uw: E.underwrite(flat(), ctx, null, {}), contracts: [contract]};
  const d = P.applyRegister(P.toDeal(row, asm, {}), {});
  const r = P.readiness(d, gates, {});
  assert.ok(r.score >= 0 && r.score <= 100);
  ['structure', 'pm', 'fm', 'legal', 'mobilisation'].forEach((k) => assert.equal(r.rows.find((x) => x.key === k).status, 'unknown'));
  assert.equal(r.rows.find((x) => x.key === 'term').status, 'ready', '10-year contract term on file');
  const set = P.readiness(d, gates, {readiness: {legal: {status: 'ready', owner: 'Solicitor'}}});
  assert.ok(set.score > r.score);
  assert.equal(set.rows.find((x) => x.key === 'legal').owner, 'Solicitor');
});

test('distress signals carry a source and date and are classified', () => {
  const files = {lots: {lots: [
    {id: 'a', address: '1 Test St', postcode: 'M1 1AA', city: 'Manchester', status: 'upcoming', sale_tag: 'Receiver', sale_tag_evidence: 'On the instructions of the Joint LPA Receivers', auction_date: '2026-12-15', source: 'Auction House', source_url: 'https://example.org/lot/a'},
    {id: 'b', address: '2 Test St', postcode: 'M1 1AB', city: 'Manchester', status: 'upcoming', sale_tag: 'Receiver', sale_tag_evidence: 'LPA Receivers', auction_date: '2027-03-01', source: 'X', source_url: 'https://example.org/lot/b'},
    {id: 'c', address: '3 Test St', status: 'upcoming', sale_tag: 'Auction', sale_tag_evidence: 'Vacant'}]},
    preDistress: {updated: '2026-11-30', owners: {'01': {name: 'A LTD', score: 4, signals: 'Accounts not filed (overdue)', evidence: 'x', lenders: 'Bank A; Bank B'}, '02': {name: 'B LTD', score: 3, signals: 'Strike-off notice (GAZ1)', evidence: 'y', lenders: 'Bank A'}, '03': {name: 'C LTD', score: 1.5, signals: 'Director resigned'}}, sites: []}};
  const s = P.distressSignals(files, '2026-12-08', asm);
  assert.equal(s.length, 4, 'two receiver sales and two pressured landlords; the weak score is left out');
  assert.equal(s.find((x) => x.id === 'lot:a').cls, 4, 'sale within 30 days is acute');
  assert.equal(s.find((x) => x.id === 'lot:b').cls, 3);
  assert.equal(s.find((x) => x.id === 'co:01').cls, 2);
  assert.equal(s.find((x) => x.id === 'co:02').cls, 1);
  s.forEach((x) => { assert.ok(x.source); assert.ok(x.date); assert.ok(x.reliability); });
  assert.ok(s.filter((x) => x.id.startsWith('co:')).every((x) => x.status === 'Unverified'));
  assert.deepEqual(P.lenderExposure(files.preDistress)[0], {lender: 'Bank A', landlords: 2, emerging: 1});
});

test('csv escapes commas, quotes and new lines', () => {
  assert.equal(P.csv([['a,b', 'say "hi"', 'x\ny', 3]]), '"a,b","say ""hi""","x\ny",3');
});

test('a full build on the repo data reconciles deal by deal', () => {
  const data = {frameworks: E.applyCoverage(read('frameworks.json'), read('data/contract-coverage.json')), partners: read('partners.json'), presence: read('presence.json'), offers: read('provider_offers.json'), lots: read('data/auctions/lots.json'), blocks: read('blocks_for_sale.json'), gates, rents, prices};
  const R = E.build(data, {skipCeiling: true, today: '2026-12-08'});
  const deals = R.sites.map((row) => P.applyRegister(P.toDeal(row, asm, {}), {}));
  assert.equal(deals.length, R.sites.length);
  deals.filter((d) => d.uw.ok).slice(0, 40).forEach((d) => {
    assert.equal(d.irrLev, d.uw.run.result.leveredIrr);
    assert.equal(d.equity, d.uw.run.result.equity);
    assert.equal(P.runScenario(d.uw, gates, {}, {}).irrLev, d.irrLev);
  });
  assert.ok(new Set(deals.map((d) => d.id)).size >= deals.length - 5, 'deal keys are near-unique');
});
