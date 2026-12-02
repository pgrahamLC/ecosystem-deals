// node --test assets/ask-agent.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'assets/rent-gap.js', 'plan2/match-model.js', 'engine/engine-model.js',
  'assets/lead-fit.js', 'assets/ask-model.js', 'assets/ask-agent.js'].forEach((f) => require(path.join(ROOT, f)));
const E = globalThis.EngineModel, A = globalThis.AskAgent, F = globalThis.LCLeadFit;
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const book = read('data/auctions/lots.json');
const data = {frameworks: read('frameworks.json'), partners: read('partners.json'), presence: read('presence.json'), offers: read('provider_offers.json'),
  lots: book, blocks: read('blocks_for_sale.json'), gates: read('data/market-entry/gates.json'), rents: read('data/rent-scenarios.json'), prices: read('prices.json')};
const R = E.build(data, {skipCeiling: true, today: '2026-12-02'});
const ctx = {gates: data.gates, rents: data.rents, prices: data.prices, assumptions: {}};
R.sites.forEach((s) => { if (s.uw.ok && s.contracts.length) E.addCeiling(s.uw, ctx, {}); });
const ectx = {R, ctx, bip: read('data/tenders/bip.json'), fitPrep: F.prepare(data),
  owners: [{name: 'TEST RECEIVED LTD', company_no: '1', titles: 5, districts: 'City Of Bristol 5', A: {level: 'd', ongoing: [{name: 'Lender-appointed receiver', start: {date: '2026-11-17', code: 'RM01'}}]}}],
  files: {lots: book.lots.filter((l) => /upcoming|available/.test(l.status) && !l.stale), rentGap: globalThis.lcRentGap && globalThis.lcRentGap.build ? globalThis.lcRentGap.build(data.rents) : null, prices: data.prices, contracts: [], demand: read('demand.json')}};
const run = (name, input) => { const r = A.runTool(name, input, ectx); return Object.assign(JSON.parse(r.content), r.is_error ? {_error: true} : {}); };

test('find_properties returns engine figures and respects the filters', () => {
  const all = run('find_properties', {status: 'all', limit: 25});
  assert.ok(all.underwritten_in_scope > 50);
  const pass = run('find_properties', {});
  assert.equal(pass.status, 'pass');
  for (const p of pass.properties) { assert.match(p.verdict_at_guide, /Clears|Passes/); assert.ok(p.max_bid >= p.guide_price * 0.99); assert.ok(p.best_contract); }
  const cheap = run('find_properties', {status: 'all', max_price: 60000, area: 'Salford'});
  assert.equal(cheap.area, 'Manchester');
  for (const p of cheap.properties) assert.ok(p.guide_price <= 60000);
});

test('get_property finds a property by street and gives costs and hurdles', () => {
  const first = run('find_properties', {status: 'all', limit: 1}).properties[0];
  const got = run('get_property', {query: first.address.split(',')[0] + ' ' + first.postcode});
  assert.equal(got.found, true);
  assert.equal(got.guide_price, first.guide_price);
  assert.ok(got.purchase_costs.length >= 4);
  assert.equal(run('get_property', {query: 'zzzz nowhere'}).found, false);
});

test('list_contracts filters by area and timing', () => {
  const now = run('list_contracts', {area: 'Bristol', when: 'open_now'});
  assert.ok(now.count > 0);
  for (const c of now.contracts) { assert.equal(c.when, 'open_now'); assert.ok(c.name && c.stage); }
  assert.ok(run('list_contracts', {}).count >= now.count);
});

test('find_distressed_owners gives the signs with dates', () => {
  const a = run('find_distressed_owners', {area: 'Bristol', process: 'receiver'});
  assert.equal(a.count, 1);
  assert.match(a.owners[0].signs[0], /receiver since 2026-11-17 \(RM01\)/);
  assert.equal(run('find_distressed_owners', {area: 'Glasgow'}).count, 0);
  assert.equal(JSON.parse(A.runTool('find_distressed_owners', {}, {}).content).loaded, false);
});

test('underwrite runs a hypothetical purchase, with country tax', () => {
  const eng = run('underwrite', {postcode: 'M6 5FW', price: 60000, beds: 2, home_type: 'flat'});
  assert.equal(eng.underwritten, true);
  assert.equal(eng.purchase_tax.country, 'England');
  assert.equal(eng.purchase_tax.amount, 3000);
  assert.ok(eng.max_bid > 0);
  const withRent = run('underwrite', {postcode: 'M6 5FW', price: 60000, beds: 2, home_type: 'flat', annual_rent: 9000});
  assert.equal(withRent.rent_to_us_per_year, 9000);
  assert.ok(run('underwrite', {postcode: 'M6 5FW'})._error);
});

test('lead_offer gives contracts and a max offer for an off-market site', () => {
  const r = run('lead_offer', {address: 'New Bond House Bond Street', postcode: 'BS2 9AG', homes: 66});
  assert.equal(r.underwritten, true);
  assert.equal(r.homes, 66);
  assert.ok(r.contracts_total > 0 && r.max_offer_that_passes > 0);
});

test('deal tools say so when no deal is open; unknown tools are errors, not crashes', () => {
  assert.equal(run('get_open_deal', {}).open, false);
  assert.equal(run('test_open_deal', {price: 1}).open, false);
  assert.ok(run('no_such_tool', {})._error);
  assert.ok(run('market_lookup', {topic: 'lots', area: 'Manchester'}).answer.length > 20);
});

test('the loop: runs tools the model asks for, returns all results in one message, and answers', async () => {
  const sent = [];
  const replies = [
    {stop_reason: 'tool_use', content: [{type: 'thinking', thinking: '', signature: 's1'}, {type: 'tool_use', id: 't1', name: 'find_properties', input: {area: 'Bristol'}}, {type: 'tool_use', id: 't2', name: 'list_contracts', input: {area: 'Bristol', when: 'open_now'}}]},
    {stop_reason: 'end_turn', content: [{type: 'text', text: 'Two pass in Bristol.'}]}
  ];
  const agent = A.create();
  const labels = [];
  const out = await agent.ask('What should we buy in Bristol?', {post: async (m) => { sent.push(JSON.parse(JSON.stringify(m))); return replies[sent.length - 1]; }, ectx: async () => ectx, onStep: (l) => labels.push(l)});
  assert.equal(out.text, 'Two pass in Bristol.');
  assert.deepEqual(out.steps, ['find_properties', 'list_contracts']);
  assert.deepEqual(labels, ['the buy list', 'contracts']);
  assert.match(sent[0][0].content, /^Today is \d{4}-\d{2}-\d{2}\. What should we buy in Bristol\?$/);
  const second = sent[1];
  assert.deepEqual(second[1].content, replies[0].content);            // assistant turn returned exactly as received
  assert.equal(second[2].role, 'user');
  assert.deepEqual(second[2].content.map((b) => [b.type, b.tool_use_id]), [['tool_result', 't1'], ['tool_result', 't2']]);
  assert.ok(JSON.parse(second[2].content[0].content).underwritten_in_scope > 0);
  // a follow-up keeps the history and does not repeat the date
  await agent.ask('And Manchester?', {post: async (m) => { sent.push(JSON.parse(JSON.stringify(m))); return {stop_reason: 'end_turn', content: [{type: 'text', text: 'ok'}]}; }, ectx: async () => ectx});
  assert.equal(sent[2].length, 5);
  assert.equal(sent[2][4].content, 'And Manchester?');
});

test('the loop: a failed call drops the whole turn, a refusal is reported, and the step limit holds', async () => {
  const agent = A.create();
  await assert.rejects(agent.ask('x', {post: async () => { throw new Error('down'); }}), /down/);
  assert.equal(agent.size(), 0);
  const refused = await agent.ask('x', {post: async () => ({stop_reason: 'refusal', content: []})});
  assert.equal(refused.stop, 'refusal');
  const loop = await A.create().ask('x', {post: async () => ({stop_reason: 'tool_use', content: [{type: 'tool_use', id: 'a', name: 'get_hurdles', input: {}}]}), ectx: async () => ectx});
  assert.equal(loop.stop, 'step_limit');
  assert.equal(loop.steps.length, 8);
});
