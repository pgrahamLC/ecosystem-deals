// node --test scripts/briefing/weekly.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { plain, written, facts, MODEL } from './weekly.mjs';
import { createRequire } from 'node:module';

const sample = {
  today: '2026-12-07', data_dates: {},
  buy: {underwritten: 300, pass_clean: 0, clear_but_check_price: 4, pass_at_lower_bid: 2, top_pass: [],
    top_check: [{address: '1 Test Road', town: 'Bristol', guide: 50000, max_bid: 80000, passes_in_pct: 90, why_check: 'guide far below the district median'}], top_lower: [],
    new_on_shortlist_since_last_week: [{address: 'x'}]},
  contracts: {closing_within_45_days: [{name: 'Bristol Rooms', when: 'Closes 16 Dec'}], opening_next_6_months: [], new_tenders_not_on_file: 0},
  distress: {new_insolvency_events: []}, seen: {shortlist: ['a']}
};

test('an unchecked property is never called a lead: it is named only as something to check', () => {
  const p = plain(sample);
  assert.match(p.headline, /Nothing is ready to recommend yet; 4 look good on paper but have figures still to check, 2 would work at a lower bid/);
  const all = p.points.join(' ');
  assert.doesNotMatch(all, /Strongest lead/);
  assert.match(all, /Worth checking, not yet a lead: 1 Test Road, Bristol \(guide £50,000\)\. Check first: guide far below the district median/);
  assert.match(all, /1 new on the shortlist/);
  assert.match(all, /Bristol Rooms/);
  assert.match(p.action, /Before any further work on 1 Test Road, check it on the auctioneer's page\. Outstanding: guide far below the district median/);
  assert.doesNotMatch(p.action, /bidding/);
});

test('a property with every figure checked is the strongest lead', () => {
  const ready = JSON.parse(JSON.stringify(sample));
  ready.buy.pass_clean = 1;
  ready.buy.top_pass = [{address: '9 Good Street', town: 'Bolton', guide: 90000, max_bid: 120000, passes_in_pct: 95, why_check: null}];
  const p = plain(ready);
  assert.match(p.headline, /1 property is ready to recommend/);
  assert.match(p.points[0], /Strongest lead: 9 Good Street, Bolton, guide £90,000, most to pay £120,000, passes in 95%/);
  assert.match(p.action, /legal pack for 9 Good Street/);
});

test('the written briefing asks for structured output on the right model and drops internal fields', async () => {
  let sent = null;
  const client = {beta: {messages: {create: async (params) => { sent = params; return {model: MODEL, stop_reason: 'end_turn', content: [{type: 'text', text: JSON.stringify({headline: 'H', points: ['a', 'b'], action: 'Do X'})}]}; }}}};
  const w = await written(sample, client);
  assert.deepEqual([w.headline, w.points, w.action], ['H', ['a', 'b'], 'Do X']);
  assert.equal(sent.model, 'claude-opus-5-5');
  assert.equal(sent.output_config.format.type, 'json_schema');
  assert.equal(sent.fallbacks, 'default');
  assert.ok(!sent.messages[0].content.includes('"seen"'));
  const refuse = {beta: {messages: {create: async () => ({stop_reason: 'refusal', content: []})}}};
  await assert.rejects(written(sample, refuse), /declined/);
});

test('the facts come from the real engine and data', () => {
  globalThis.window = globalThis;
  const require = createRequire(import.meta.url);
  ['../../assets/purchase-tax.js', '../../assets/quick-model.js', '../../assets/gates-model.js', '../../assets/rent-gap.js', '../../plan2/match-model.js', '../../engine/engine-model.js'].forEach((f) => require(f));
  const f = facts({E: globalThis.EngineModel, today: '2026-12-02', previous: {seen: {shortlist: []}}});
  assert.ok(f.buy.underwritten > 100);
  assert.equal(typeof f.buy.clear_but_check_price, 'number');
  assert.ok(Array.isArray(f.buy.new_on_shortlist_since_last_week));
  assert.ok(Array.isArray(f.contracts.closing_within_45_days));
  for (const r of f.buy.top_check) assert.ok(r.why_check && r.passes_in_pct != null);
});
