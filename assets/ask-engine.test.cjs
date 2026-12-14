// node --test assets/ask-engine.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'plan2/match-model.js', 'engine/engine-model.js', 'assets/ask-engine.js'].forEach((f) => require(path.join(ROOT, f)));
const E = globalThis.EngineModel, A = globalThis.AskDealsEngine;
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const book = read('data/auctions/lots.json');
const R = E.build({frameworks: read('frameworks.json'), partners: read('partners.json'), presence: read('presence.json'), offers: read('provider_offers.json'),
  lots: book, blocks: read('blocks_for_sale.json'), gates: read('data/market-entry/gates.json'), rents: read('data/rent-scenarios.json'), prices: read('prices.json')}, {skipCeiling: true, today: '2026-12-02'});
R.sites.forEach((s) => { if (s.uw.ok && s.contracts.length) E.addCeiling(s.uw, {gates: read('data/market-entry/gates.json')}, {}); });
const owners = [{name: 'TEST RECEIVED LTD', titles: 5, districts: 'City Of Bristol 5', A: {level: 'd', ongoing: [{name: 'Lender-appointed receiver', start: {date: '2026-11-17', code: 'RM01'}}]}},
  {name: 'TEST ADMIN LTD', titles: 3, districts: 'Manchester 3', A: {level: 'd', ongoing: [{name: 'Administration', start: {date: '2026-10-01', code: 'AM01'}}]}}];
const e = {R, bip: read('data/tenders/bip.json'), owners, preModel: read('pre_distress.json').model, lots: book.lots};

test('what should we buy: lists passes with a max bid and a contract', () => {
  const r = A.answer('What should we buy?', e);
  assert.deepEqual(r.trace, ['buy_list']);
  assert.match(r.text, /worth bidding on|no property .*I can recommend/);
  if (/Most we should pay/.test(r.text)) assert.match(r.text, /Who would rent it/);
});

test('a property with an unchecked, suspicious or guessed figure is never recommended, and says why in plain words', () => {
  const contract = {req: {name: 'FACT - Future Asylum Contracts Transformation'}, matches: []};
  const site = (over, uw) => ({site: Object.assign({id: over.address, channel: 'auction', town: 'Liverpool', city: 'Liverpool', form: 'house', checked: true}, over),
    uw: Object.assign({ok: true, verdict: {key: 'clear', label: 'Clears the numbers'}, price: 90000, ceiling: 120000, netYield: 0.09, headroom: 0.2, mix: {units: 1, beds: 3, assumed: false}}, uw || {}), contracts: [contract]});
  const priory = site({address: '131 Priory Road, Liverpool L4 2SG', form: 'unknown', checked: false, uncheckedWhy: 'not checked'},
    {price: 18000, ceiling: 33000, netYield: 0.122, priceFlag: 'Guide is 14% of the area median. Check tenure.', mix: {units: 1, beds: 2, assumed: true, why: '2-bed assumed.'}});
  const good = site({address: '9 Good Street, Liverpool L4 1AA', band: 'B', bandWhy: 'The listing records a receiver or mortgagee sale'});
  const r = A.answer('What should we buy?', {R: {sites: [priory, good]}, owners: [], lots: []});
  const [recommended, rest] = r.text.split('more look good on paper');
  assert.match(recommended, /1 property look worth bidding on/);
  assert.match(recommended, /9 Good Street/);
  assert.doesNotMatch(recommended, /Priory Road/);
  assert.match(recommended, /a 3-bedroom house/);
  assert.match(recommended, /Most we should pay: £120,000\. This is for buying the property/);
  assert.match(recommended, /Is the seller in trouble\? Yes: The listing records a receiver/);
  assert.match(rest, /Priory Road/);
  assert.match(rest, /not been checked on the auctioneer's own page/);
  assert.match(rest, /far below what homes usually sell for/);
  assert.match(rest, /bedrooms is not stated/);
  const none = A.answer('What should we buy?', {R: {sites: [priory]}, owners: [], lots: []});
  assert.match(none.text, /no property I can recommend/);
});

test('which properties pass the hurdles goes to the buy list, not the hurdle list', () => {
  assert.deepEqual(A.answer('Which properties pass the hurdles?', e).trace, ['buy_list']);
});

test('max bid for a named street', () => {
  // A flat number such as "0/2" is not a street name, so take the first site whose first address line names a street.
  const s = R.sites.find((x) => x.uw.ok && x.uw.ceiling && /[a-z]{3}/i.test(String(x.site.address).split(',')[0]));
  const street = String(s.site.address).split(',')[0];
  const r = A.answer('What is the max bid for ' + street + '?', e);
  assert.deepEqual(r.trace, ['one_property']);
  assert.match(r.text, /Max bid: /);
});

test('contract forecast and area contracts', () => {
  assert.deepEqual(A.answer('Which contracts open in the next 6 months?', e).trace, ['contract_forecast']);
  const m = A.answer('Which contracts are on file for Manchester?', e);
  assert.deepEqual(m.trace, ['contracts']);
  assert.doesNotMatch(m.text, /Bristol Respite/);
});

test('distressed owners filter by area and process', () => {
  const r = A.answer('Who is in receivership in Bristol?', e);
  assert.match(r.text, /TEST RECEIVED LTD/);
  assert.doesNotMatch(r.text, /TEST ADMIN LTD/);
  assert.match(A.answer('Which companies are in administration?', e).text, /TEST ADMIN LTD/);
});

test('signs of distress and S106 answer without the engine', () => {
  assert.deepEqual(A.answer('What are the signs of distress?', {preModel: e.preModel}).trace, ['distress_signals']);
  assert.match(A.answer('Is anything S106?', e).text, /not for us/);
});

test('other questions fall through to the file answers', () => {
  assert.equal(A.answer('How many current lots in Manchester?', e), null);
});

test('definitions, evidence and scenarios', () => {
  assert.match(A.answer('What does median guide mean?', e).text, /middle published auction guide/);
  assert.deepEqual(A.answer('What is yield on cost?', e).trace, ['define']);
  globalThis.lcGates = {need: {14: 'A signed lease.'}, plain: {14: ['Years left on the lease']}, loaded: () => null};
  assert.match(A.answer('What evidence do we need for the hurdles?', e).text, /14 · Years left on the lease: A signed lease/);
  assert.match(A.answer('Does this deal pass?', e).text, /No deal is open/);
  delete globalThis.lcGates;
});

test('a hurdle asked by number gets that hurdle, its bar and what fixes it', () => {
  const site = {uw: {ok: true, run: {gates: {gates: [{n: 13, thresholdText: '1.25x contract income over the rent'}]}}}};
  globalThis.lcGates = {plain: {13: ['Tenant income versus rent', 'Official name: Operator rent cover.']}, need: {13: 'The tenant contract income.'}};
  const r = A.answer('What does hurdle 13 need?', {R: {sites: [site]}});
  assert.deepEqual(r.trace, ['one_hurdle']);
  assert.match(r.text, /Hurdle 13 · Tenant income versus rent/);
  assert.match(r.text, /To pass: 1\.25x/);
  assert.match(r.text, /Evidence that closes it: The tenant contract income/);
  const numbers = A.answer('explain gate 2', {R: {sites: [site]}});
  assert.match(numbers.text, /tested on the numbers/);
  assert.notDeepEqual(A.answer('hurdle 15', {R: {sites: []}}) && A.answer('hurdle 15', {R: {sites: []}}).trace, ['one_hurdle']);
  delete globalThis.lcGates;
});

test('"who has to sell" goes to the insolvency answer', () => {
  const r = A.answer('Who has to sell in Manchester?', {R: {}, owners: []});
  assert.deepEqual(r.trace, ['distressed_owners']);
  assert.deepEqual(A.answer('which owners need to sell', {R: {}, owners: []}).trace, ['distressed_owners']);
});
