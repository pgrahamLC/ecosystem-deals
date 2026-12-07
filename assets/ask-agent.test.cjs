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
  assert.ok(all.underwritten_in_scope > 50, JSON.stringify(all).slice(0, 400));
  const pass = run('find_properties', {});
  assert.equal(pass.status, 'pass');
  for (const p of pass.properties) { assert.equal(p.ready_to_recommend, true); assert.equal(p.not_ready_because, undefined); assert.equal(p.bedrooms_assumed, undefined); assert.equal(p.figures_checked_on_auction_page, true); assert.match(p.verdict_at_guide, /Clears|Passes/); assert.ok(p.max_bid >= p.guide_price * 0.99); assert.ok(p.best_contract); }
  const check = run('find_properties', {status: 'check_first', limit: 5});
  for (const p of check.properties) { assert.equal(p.ready_to_recommend, false); assert.ok(p.not_ready_because.length); for (const k of p.not_ready_because) assert.ok(check.not_ready_meanings[k], k); }
  // 131 Priory Road was once held at a £18,000 guide with no bedrooms; its lot page says £130,000+, 5-bed end terrace.
  // The lot leaves the live list once it sells, so its figures are only checked while it is still for sale.
  if (ectx.files.lots.some((l) => /^131 Priory Road/.test(l.address || ''))) {
    const priory = run('get_property', {query: '131 Priory Road L4'});
    assert.equal(priory.found, true);
    assert.equal(priory.guide_price, 130000);
    assert.equal(priory.bedrooms_assumed, undefined);
    assert.equal(priory.figures_checked_on_auction_page, true);
    assert.equal(priory.ready_to_recommend, false);
    assert.ok(priory.max_bid < priory.guide_price, 'fails at its real guide');
    assert.match(priory.distress_signal, /None recorded/);
  }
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

test('list_contracts carries the tender market from BiP Tracker and the official notices together', () => {
  // A small official feed that pairs with the first BiP Tracker notice on file.
  const first = ectx.bip.notices[0];
  const feed = {fetched: '2026-12-07', notices: [
    {id: '300001-2026', ocid: 'ocds-h6vhtk-0000zz', source: 'Find a Tender', kind: first.kind === 'pre-market' ? 'pre-market' : 'open', title: first.title, buyer: first.buyer, deadline: first.deadline, published: first.published, url: 'https://fts.example/300001',
      region: first.region, detail: {starts: '2027-04-01', term_years: 5, max_term_years: 10, procedure: 'Open procedure'}},
    {id: '300002-2026', ocid: 'ocds-h6vhtk-0000yy', source: 'Find a Tender', kind: 'award', title: 'A refuge service somewhere', buyer: 'X Council', value: 100000, published: '2026-12-01', url: 'https://fts.example/300002', region: 'UKD', suppliers: ['Winner Ltd']}]};
  const withFeed = Object.assign({}, ectx, {official: feed});
  const out = JSON.parse(A.runTool('list_contracts', {}, withFeed).content);
  const m = out.tender_market;
  assert.ok(m, 'the tender market is in the answer');
  assert.equal(m.notices_on_both_sources, 1);
  assert.equal(m.awards_last_four_months, 1);
  assert.equal(m.who_is_winning[0].name, 'Winner Ltd');
  assert.ok(Array.isArray(m.what_it_says) && m.what_it_says.length >= 1);
  const paired = m.live_notices.find((n) => n.title === first.title);
  if (paired) { assert.match(paired.stated_in_the_official_notice, /^5 years from Apr 2027, up to 10 with extensions · Open procedure$/); assert.equal(paired.links.length, 2); }
  // Without the official feed the market is still worked from BiP Tracker alone.
  assert.equal(run('list_contracts', {}).tender_market.notices_on_both_sources, 0);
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
  assert.equal(loop.steps.length, A.MAX_STEPS);
});

test('new look-ups: simulation, comparison, the shortlist when nothing passes', () => {
  const shortlist = run('find_properties', {status: 'check_first', limit: 5});
  assert.ok(shortlist.matching > 0);
  for (const p of shortlist.properties) assert.ok(p.not_ready_because && p.not_ready_because.length, 'each check-first row says why');
  const first = shortlist.properties[0], second = shortlist.properties[1];
  const sim = run('simulate_property', {query: first.address.split(',')[0] + ' ' + first.postcode});
  assert.equal(sim.found, true);
  assert.equal(sim.runs, 300);
  assert.ok(sim.chance_no_hurdle_fails_at_guide_pct >= 0 && sim.chance_no_hurdle_fails_at_guide_pct <= 100);
  assert.ok(Array.isArray(sim.what_moves_it_most));
  const cmp = run('compare_properties', {queries: [first.address.split(',')[0] + ' ' + first.postcode, second.address.split(',')[0] + ' ' + second.postcode]});
  assert.equal(cmp.properties.length, 2);
  assert.ok(cmp.properties.every((p) => p.found && p.passes_in_pct_of_300_simulations != null));
  assert.equal(run('compare_properties', {queries: ['one']})._error, true);
  assert.equal(run('sold_prices', {postcode: 'EH1 1AA'}).found, false);
  assert.match(run('sold_prices', {postcode: 'EH1 1AA'}).note, /Scotland/);
  const district = run('sold_prices', {postcode: 'M14 5AA'});
  assert.ok(district.median_all > 0 || district.median > 0);
});

test('actions say when they cannot run, and never claim to have acted', async () => {
  for (const name of ['build_deal', 'switch_deal_scenario', 'export_deal']) {
    const r = run(name, {annual_rent: 10000, price: 100000, scenario_id: 'x'});
    assert.equal(r.done, false, name);
  }
  const store = {};
  globalThis.localStorage = {getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }};
  const first = run('find_properties', {status: 'check_first', limit: 1}).properties[0];
  const q = first.address.split(',')[0] + ' ' + first.postcode;
  const added = run('add_to_ic_note', {query: q});
  assert.equal(added.done, true);
  assert.equal(JSON.parse(store['lc-engine-note']).length, 1);
  assert.match(run('add_to_ic_note', {query: q}).what_changed, /Already/);
  const fig = run('set_property_figures', {query: q, rent_per_year: 3000});
  assert.equal(fig.done, true);
  assert.equal(fig.result_with_your_figures.rent_to_us_per_year, 3000);
  assert.equal(run('set_property_figures', {query: q}).done, false);
  const lenders = await A.runTool('find_lenders', {}, ectx);
  assert.equal(JSON.parse(lenders.content).loaded, false);
  delete globalThis.localStorage;
});

test('the loop: reports actions taken, runs async tools, and stops when asked', async () => {
  globalThis.LCLenders = {ensure: async () => ({rows: [{key: 'Hope', name: 'Hope Capital', kind: 'bridging', borrowers: 2, homes: 9, loans: 3, overdue: 1, oldestMonths: 20, insolvent: 0, owners: []}], totals: {borrowers: 2, overdue: 1}})};
  let calls = 0;
  const replies = [
    {stop_reason: 'tool_use', content: [{type: 'tool_use', id: 'l', name: 'find_lenders', input: {}}, {type: 'tool_use', id: 'o', name: 'open_screen', input: {screen: 'nowhere'}}]},
    {stop_reason: 'end_turn', content: [{type: 'text', text: 'Hope Capital has 1 overdue bridging loan.'}]}
  ];
  const out = await A.create().ask('who lends?', {post: async (m) => { const r = replies[calls++]; if (calls === 2) { const res = m[m.length - 1].content; assert.equal(res.length, 2); assert.match(res[0].content, /Hope Capital/); } return r; }, ectx: async () => ectx});
  assert.match(out.text, /Hope Capital/);
  assert.deepEqual(out.actions, []);           // an open_screen that failed is not reported as done
  delete globalThis.LCLenders;
  let n = 0;
  const stopped = await A.create().ask('long job', {post: async () => ({stop_reason: 'tool_use', content: [{type: 'tool_use', id: 'h' + n, name: 'get_hurdles', input: {}}]}), ectx: async () => ectx, shouldStop: () => ++n >= 2});
  assert.equal(stopped.stop, 'stopped');
  assert.equal(stopped.steps.length, 2);
});
