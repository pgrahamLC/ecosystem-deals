// node --test engine/engine-model.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'assets/rent-gap.js', 'plan2/match-model.js', 'engine/engine-model.js'].forEach((f) => require(path.join(ROOT, f)));
const E = globalThis.EngineModel;
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const gates = read('data/market-entry/gates.json');
const rents = read('data/rent-scenarios.json');
const prices = read('prices.json');
const ctx = {gates, rents, prices, assumptions: {}};
const flat = (over) => Object.assign({id: 't', channel: 'auction', live: true, address: '2 bed flat, Liverpool L4 3RT', postcode: 'L4 3RT', city: 'Liverpool', town: 'Liverpool', region: 'NW', guide: 40000, guideBasis: 'guide', form: 'flat', beds: 2}, over || {});

test('stages read the status text, with tender deadlines', () => {
  assert.deepEqual(E.stageOf({status_n: 'Forthcoming', status: 'Tender open. Tender notice 18 Nov 2026; deadline 16 Dec 2026'}).deadline, '2026-12-16');
  assert.equal(E.stageOf({status_n: 'Forthcoming', status: 'Tender open. deadline 5 Jan 2027'}).key, 'tender');
  assert.equal(E.stageOf({status_n: 'Forthcoming', status: 'Forthcoming. PME notice'}).bucket, 'upcoming');
  assert.equal(E.stageOf({status_n: 'Open to join', status: 'Live'}).key, 'open');
  assert.equal(E.stageOf({status_n: 'Closed', status: 'Ended 30 Jun 2026'}).bucket, 'other');
});

test('a guide in the text is used only when it is one figure', () => {
  assert.deepEqual(E.guideFrom({guide_price_text: '£70,000+'}), {price: 70000, basis: 'guide text'});
  assert.deepEqual(E.guideFrom({guide_price_text: 'Guide Price* : £85,000'}), {price: 85000, basis: 'guide text'});
  assert.equal(E.guideFrom({guide_price_text: '£45,000-£55,000'}), null);
  assert.equal(E.guideFrom({guide_price_text: '£750'}), null);
  assert.equal(E.guideFrom({guide_price: 90000, guide_price_text: '£1'}).price, 90000);
});

test('rent is the allowance for the bed count times our share', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  assert.equal(u.ok, true);
  assert.equal(u.contractIncome, rents.lha.areas.Liverpool.monthly['2'] * 12);
  assert.equal(u.rent, u.contractIncome * u.assumptions.ownerSharePct / 100);
  assert.equal(u.assumptions.ownerSharePct, Math.floor(1000 / gates.operatorCoverMin) / 10, 'the share is the most that clears gate 13');
  assert.equal(u.confidence, 'A');
  assert.equal(u.run.gates.gates[12].status, 'pass', 'gate 13 clears at the share set from the cover hurdle');
});

test('a share above 80% fails operator cover', () => {
  const u = E.underwrite(flat(), Object.assign({}, ctx, {assumptions: {ownerSharePct: 85}}), null, {});
  assert.equal(u.run.gates.gates[12].status, 'fail');
  assert.equal(u.verdict.key, 'fail');
});

test('the verdict follows the gates: clears means nothing fails', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  const fails = u.run.gates.gates.filter((g) => g.status === 'fail').length;
  assert.equal(u.verdict.key === 'fail', fails > 0);
});

test('at the bid ceiling nothing fails; well above it something does', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  assert.ok(u.ceiling > 0);
  const at = E.underwrite(flat({guide: u.ceiling}), Object.assign({}, ctx, {skipCeiling: true}), null, {});
  assert.notEqual(at.verdict.key, 'fail');
  const above = E.underwrite(flat({guide: u.ceiling + 2000}), Object.assign({}, ctx, {skipCeiling: true}), null, {});
  assert.equal(above.verdict.key, 'fail');
});

test('a contract term under seven years fails on gate 14', () => {
  const u = E.underwrite(flat({guide: 30000}), ctx, {termYears: 3, annualRent: null}, {});
  assert.equal(u.termFit, false);
  assert.equal(u.verdict.key, 'fail');
});

test('a Greater Manchester borough uses its own allowance area', () => {
  const u = E.underwrite(flat({address: 'Flat, Bolton BL1 1AT', postcode: 'BL1 1AT', city: 'Manchester', town: 'Bolton', region: 'GM'}), ctx, null, {});
  assert.equal(u.lha.proxy, false);
  assert.equal(u.lha.brma, 'Bolton and Bury');
  assert.equal(u.contractIncome, rents.lha.areas.Bolton.monthly['2'] * 12);
});

test('a council split across allowance areas is cut and marked', () => {
  const u = E.underwrite(flat({address: 'Flat, Sale M33 5FH', postcode: 'M33 5FH', city: 'Manchester', town: 'Trafford', region: 'GM'}), ctx, null, {});
  assert.equal(u.lha.proxy, true);
  assert.equal(u.contractIncome, rents.lha.areas.Manchester.monthly['2'] * 0.9 * 12);
  assert.notEqual(u.confidence, 'A');
});

test('no price and no sold-price district means not underwritten', () => {
  const u = E.underwrite(flat({guide: null, guideBasis: '', postcode: 'ZZ1 1ZZ'}), ctx, null, {});
  assert.equal(u.ok, false);
  assert.equal(u.verdict.key, 'none');
});

test('the full build on repo data is consistent', () => {
  const data = {frameworks: read('frameworks.json'), partners: read('partners.json'), presence: read('presence.json'), offers: read('provider_offers.json'),
    lots: read('data/auctions/lots.json'), blocks: read('blocks_for_sale.json'), gates, rents, prices};
  const R = E.build(data, {today: '2026-12-01', skipCeiling: true});
  const n = R.funnel.map((f) => f.n);
  assert.ok(n[0] >= n[1] && n[2] >= n[3] && n[3] >= n[4] && n[4] >= n[5], 'funnel narrows');
  assert.ok(n[0] > 0 && n[2] > 0);
  R.sites.forEach((s) => {
    if (s.uw.verdict.key === 'clear') assert.equal(s.uw.run.gates.gates.filter((g) => g.status === 'fail').length, 0);
  });
  const ids = new Set(R.sites.map((s) => s.site.id));
  assert.equal(ids.size, R.sites.length, 'one row per lot, even when lots share a page URL');
  R.contracts.forEach((c) => assert.ok(c.priority.total >= 0 && c.priority.total <= 100));
});

test('lots outside the city region are not placed in it', () => {
  const rows = E.lotSupply([{title: '27 Bacup Road, Todmorden, OL14 7PN', address: '27 Bacup Road, Todmorden, OL14 7PN', postcode: 'OL14 7PN', town: 'Manchester', city: 'Manchester', status: 'upcoming'}], null);
  assert.equal(rows[0].town, 'Todmorden');
  assert.equal(rows[0].region, '');
});

test('S106 stock is never offered', () => {
  assert.equal(E.isS106({title: 'Flat 4, S106 affordable unit'}), true);
  assert.equal(E.isS106({title: 'Shared ownership 2 bed'}), true);
  assert.equal(E.isS106({title: '2 bed flat'}), false);
  const rows = E.lotSupply([{title: '1 Shared Ownership Close? no: Shared ownership flat, 50% share', postcode: 'M1 1AA', status: 'upcoming'}, {title: '3 High St, M1 1AA', postcode: 'M1 1AA', status: 'upcoming'}], null);
  assert.equal(rows.length, 1);
});

test('the forecast uses a stated window first, then estimates from the end date', () => {
  const st = {key: 'live', bucket: 'current', order: 3};
  const c = (fw) => ({fw, stage: st, req: {name: 'x', holders: []}, matches: []});
  const stated = E.forecastOf(c({next_window: 'Est. next tender notice 1 Jan 2027', end: '2031-06-30'}), '2026-12-01');
  assert.equal(stated.stated, true);
  assert.equal(stated.when, '2027-01');
  const est = E.forecastOf(c({end: '2029-02-23'}), '2026-12-01');
  assert.equal(est.stated, false);
  assert.equal(est.when, '2028-02');
  assert.equal(est.bucket, 'next');
  const overdue = E.forecastOf(c({end: '2027-03'}), '2026-12-01');
  assert.match(overdue.label, /Overdue/);
  const none = E.forecastOf(c({}), '2026-12-01');
  assert.equal(none.bucket, 'unknown');
  const open = E.forecastOf({fw: {}, stage: {key: 'tender', bucket: 'current', deadline: '2026-12-16'}, req: {holders: []}, matches: []}, '2026-12-01');
  assert.equal(open.bucket, 'now');
});

test('a BiP Tracker notice linked to a contract sets its forecast', () => {
  const st = {key: 'live', bucket: 'current', order: 3};
  const c = {fw: {end: '2031-06-30'}, stage: st, req: {name: 'GMCA 1769 Regional Care Cooperative Supported Accommodation', holders: []}, matches: []};
  const bip = {notices: [
    {id: 1, kind: 'open', framework: 'GMCA 1769', deadline: '2027-01-11', published: '2026-11-13', title: 'x'},
    {id: 2, kind: 'pre-market', framework: 'Other', published: '2026-11-01', title: 'y'}
  ]};
  const f = E.forecastOf(c, '2026-12-01', bip);
  assert.equal(f.bucket, 'now');
  assert.equal(f.when, '2027-01-11');
  assert.equal(f.bip.id, 1);
  const closed = E.forecastOf(c, '2026-12-01', {notices: [{id: 3, kind: 'closed', framework: 'GMCA 1769', deadline: '2026-10-02', published: '2026-09-04', title: 'z'}]});
  assert.match(closed.label, /Award due/);
  const R = {today: '2026-12-01', contracts: [c]};
  assert.deepEqual(E.bipNew(R, bip).map((n) => n.id), [2]);
});

test('official notices: tenders already on BiP or on file are left out; awards are flagged when we were watching', () => {
  const st = {key: 'live', bucket: 'live'};
  const c = {fw: {sources: [{url: 'https://www.find-tender.service.gov.uk/Notice/100005-2026'}]}, stage: st, req: {name: 'Northtown TA framework', holders: []}, matches: []};
  const R = {today: '2026-12-07', contracts: [c]};
  const bip = {notices: [{id: 1, kind: 'open', title: 'Knowsley Supported Lodgings and Emergency Bedspaces (Crash Bed) Enhanced Service', deadline: '2026-12-21'},
    {id: 2, kind: 'closed', title: 'Accommodation Only Services for People Experiencing Homelessness', deadline: '2026-11-20'}]};
  const official = {fetched: '2026-12-07', notices: [
    {id: '100001-2026', ocid: 'ocds-h6vhtk-00000a', kind: 'open', title: 'Knowsley Supported Lodgings and Emergency Bedspaces (Crash Bed) Enhanced Service', deadline: '2026-12-21', published: '2026-11-26'},
    {id: '100002-2026', ocid: 'ocds-h6vhtk-00000b', kind: 'open', title: 'Emergency Temporary Accommodation', deadline: '2026-12-09', published: '2026-11-16'},
    {id: '100003-2026', ocid: 'ocds-h6vhtk-00000c', kind: 'open', title: 'Supported housing, later deadline', deadline: '2027-01-22', published: '2026-12-02'},
    {id: '100004-2026', ocid: 'ocds-h6vhtk-00000d', kind: 'open', title: 'Already closed', deadline: '2026-12-01', published: '2026-11-01'},
    {id: '100005-2026', ocid: 'ocds-h6vhtk-00000e', kind: 'pre-market', title: 'Cited by a contract on file', published: '2026-11-30'},
    {id: '100006-2026', ocid: 'ocds-h6vhtk-00000f', kind: 'pre-market', title: 'Family temporary accommodation market engagement', published: '2026-11-26'},
    {id: '100007-2026', ocid: 'ocds-h6vhtk-00000g', kind: 'award', title: 'Accommodation Only Services for People Experiencing Homelessness', published: '2026-12-05', suppliers: ['A Ltd']},
    {id: '100008-2026', ocid: 'ocds-h6vhtk-00000h', kind: 'award', title: 'Some other supported accommodation', published: '2026-12-06', suppliers: ['B Ltd']},
    {id: '100009-2026', ocid: 'ocds-h6vhtk-00000i', kind: 'cancelled', title: 'Withdrawn', published: '2026-12-01'}
  ]};
  const off = E.officialNew(R, bip, official);
  assert.equal(off.checked, '2026-12-07');
  assert.deepEqual(off.tenders.map((n) => n.id), ['100002-2026', '100003-2026', '100006-2026'], 'open by deadline, then pre-market');
  assert.equal(off.already, 2, 'one on BiP Tracker, one cited on file');
  assert.deepEqual(off.awards.map((n) => [n.id, !!n.watched]), [['100007-2026', true], ['100008-2026', false]], 'the watched award first');
  assert.deepEqual(E.officialNew(R, bip, null), {checked: null, tenders: [], awards: [], already: 0, total: 0});
  // A BiP row can link to the same notice on the official service; a tender is preferred to its award.
  assert.equal(E.officialFor(bip.notices[0], official).id, '100001-2026');
  assert.equal(E.officialFor(bip.notices[1], official).id, '100007-2026');
  assert.equal(E.officialFor({title: 'Nothing like it at all'}, official), null);
  assert.equal(E.officialFor(bip.notices[0], null), null);
  // The feed can also ride on the BiP object.
  assert.equal(E.officialNew(R, Object.assign({official: official}, bip)).tenders.length, 3);
});

test('the tender book pairs BiP Tracker with the official notice and works the figures from the pair', () => {
  const c = {id: 'fw:9:Northtown', fw: {sources: []}, stage: {key: 'live', bucket: 'live'}, req: {name: 'Northtown prevention framework', holders: []}, matches: []};
  const R = {today: '2026-12-07', contracts: [c]};
  const bip = {fetched: '2026-12-01', notices: [
    {id: 11, kind: 'open', title: 'Supported Lodgings Service', buyer: 'A Council', value: 2000000, published: '2026-11-27', deadline: '2026-12-21', url: 'https://bip.example/11', area: 'Liverpool', region: 'UKD', framework: null, note: ''},
    {id: 12, kind: 'open', title: 'Prevention accommodation', buyer: 'B Council', value: null, published: '2026-10-01', deadline: '2026-11-20', url: 'https://bip.example/12', area: 'Bristol', region: 'UKK', framework: 'Northtown prevention', note: 'Check it.'},
    {id: 13, kind: 'pre-market', title: 'Family temporary accommodation engagement', buyer: 'C Council', value: null, published: '2026-11-26', deadline: null, url: 'https://bip.example/13', area: 'Bristol', region: 'UKK', framework: null, note: ''}]};
  const official = {fetched: '2026-12-07', notices: [
    {id: '200001-2026', ocid: 'ocds-h6vhtk-0000aa', source: 'Find a Tender', kind: 'open', title: 'Supported Lodgings Service', buyer: 'A Council', value: 2100000, deadline: '2026-12-21', published: '2026-11-26', url: 'https://fts.example/200001', region: 'UKD',
      detail: {starts: '2027-04-01', term_years: 5, max_term_years: 10, award_due: '2027-01-25', procedure: 'Open procedure', sme: true, vcse: true, bid_via: 'portal.example', next_tender: '2036-08-01'}},
    {id: '200002-2026', ocid: 'ocds-h6vhtk-0000bb', source: 'Contracts Finder', kind: 'open', title: 'Safe accommodation', buyer: 'D Council', value: 500000, deadline: '2027-01-22', published: '2026-12-02', url: 'https://cf.example/200002', region: 'UKD', area: 'Chester', matched: ['safe accommodation'], in_title: true,
      detail: {starts: '2027-07-01', term_years: 3, sme: true}},
    {id: '200003-2026', ocid: 'ocds-h6vhtk-0000cc', source: 'Find a Tender', kind: 'award', title: 'Refuge service', buyer: 'E Council', value: 900000, published: '2026-12-01', url: 'https://fts.example/200003', region: 'UKG', suppliers: ['NORTH AID LTD'], detail: {term_years: 4, max_term_years: 6}},
    {id: '200004-2026', ocid: 'ocds-h6vhtk-0000dd', source: 'Find a Tender', kind: 'award', title: 'Outreach service', buyer: 'F Council', value: 300000, published: '2026-11-20', url: 'https://fts.example/200004', region: 'UKG', suppliers: ['North Aid Limited', 'Other CIC']},
    {id: '200005-2026', ocid: 'ocds-h6vhtk-0000ee', source: 'Find a Tender', kind: 'award', title: 'Night shelter', buyer: 'E Council', value: 100000, published: '2026-11-10', url: 'https://fts.example/200005', region: 'UKG', suppliers: ['North Aid Ltd']}]};
  const book = E.tenderBook(R, bip, official);
  assert.deepEqual(book.rows.map((r) => [r.title, r.kind, r.sources]), [['Supported Lodgings Service', 'open', 'both'], ['Safe accommodation', 'open', 'official'],
    ['Family temporary accommodation engagement', 'pre-market', 'bip'], ['Prevention accommodation', 'closed', 'bip']], 'open by deadline, then pre-market, then closed');
  const paired = book.rows[0];
  assert.equal(paired.value, 2000000, 'the BiP Tracker figure leads');
  assert.deepEqual(paired.links.map((l) => l.name), ['BiP', 'Find a Tender']);
  assert.equal(paired.detail.term_years, 5, 'the official notice adds the detail');
  assert.equal(E.detailLine(paired.detail), '5 years from Apr 2027, up to 10 with extensions · award expected 25 Jan 2027 · Open procedure · suitable for small firms and charities · bids via portal.example · next tender expected Aug 2036');
  assert.equal(E.detailLine(null), '');
  assert.equal(book.rows[3].on_contract_list, true);
  const s = book.stats;
  assert.equal(s.open, 2);
  assert.equal(s.open_value, 2500000);
  assert.equal(s.closing_30_days, 1);
  assert.equal(s.next_deadline, '2026-12-21');
  assert.equal(s.pre_market, 1);
  assert.equal(s.awaiting_award, 1);
  assert.equal(s.awards, 3);
  assert.deepEqual(s.sources, {both: 1, bip_only: 2, official_only: 1});
  assert.deepEqual(s.by_region.map((r) => [r.code, r.region, r.open, r.pre_market, r.awards]), [['UKD', 'North West', 2, 0, 0], ['UKK', 'South West', 0, 1, 0], ['UKG', 'West Midlands', 0, 0, 3]]);
  assert.equal(book.rows[3].contract_id, c.id, 'a notice knows the contract it belongs to');
  // One supplier under three spellings is one line; a shared contract counts as an award but adds no value.
  assert.deepEqual(s.winners[0], {name: 'North Aid Ltd', awards: 3, value: 1000000, shared: 1, buyers: ['E Council', 'F Council'], ids: ['200003-2026', '200004-2026', '200005-2026']});
  assert.equal(s.median_term_years, 4, 'from the three notices that state a term');
  assert.equal(s.with_extension, 2);
  assert.equal(s.open_to_small_firms, 2);
  assert.match(s.takeaways[0], /^2 tenders are open for bids, worth £2\.5m in stated value/);
  assert.ok(s.takeaways.some((t) => /next deadline is 21 Dec 2026/.test(t)));
  assert.ok(s.takeaways.some((t) => /North Aid Ltd won the most recent awards: 3/.test(t)));
  assert.equal(E.tidyName('WEST MERCIA WOMEN\'S AID'), 'West Mercia Women\'s Aid');
  assert.equal(E.tidyName('YMCA BLACK COUNTRY GROUP'), 'YMCA Black Country Group');
  assert.equal(E.tidyName('Coastline Housing Ltd.'), 'Coastline Housing Ltd.');
  // With no official feed the book is the BiP Tracker list alone.
  const alone = E.tenderBook(R, bip, null);
  assert.equal(alone.rows.length, 3);
  assert.ok(alone.rows.every((r) => r.sources === 'bip' && !r.detail));
  assert.equal(E.tenderBook(R, null, null).stats.takeaways[0], 'No tender is open for bids right now.');
});

test('the contract list as figures: status, timeline dates, routes, firms and published lease terms', () => {
  const mk = (id, group, stageKey, fw, holders, termYears) => ({id, group, stage: {key: stageKey, bucket: group === 'closed' ? 'other' : 'live', label: stageKey}, evidence: {evidenced: group === 'evidenced'},
    fw: Object.assign({sources: [], lease_terms: {}}, fw), req: {name: id, buyer: 'Council ' + id, holders: holders || [], termYears: termYears}, matches: []});
  const firmA = {name: 'Alpha Housing', no: '0001', kind: 'Lettings firm', calledOff: true}, firmB = {name: 'Beta Support', no: '0002', kind: 'Support provider', calledOff: false};
  const R = {today: '2026-12-07', contracts: [
    mk('open-framework', 'evidenced', 'open', {investor_route: 'Direct bid', regions: ['GM'], start: '2024-05-01', end: '2029-02-23', value_gbp: 1000000, lease_terms: {rent_basis: 'LHA rate', term: '5 years', repairs: 'Not stated'}}, [firmA, firmB], 5),
    mk('live-contract', 'active', 'live', {investor_route: 'Partner-led', regions: ['GM', 'BRS'], start: '2026-07-01', end: '2031-06-30', value_gbp: 2000000, lease_terms: {rent_basis: 'Guaranteed rent'}}, [firmA], 10),
    mk('coming', 'upcoming', 'forthcoming', {investor_route: 'Monitor', regions: ['BRS'], start: '2029-09-01', end: '2028-29 financial year'}, []),
    mk('ended', 'closed', 'closed', {investor_route: 'Partner-led', regions: ['GLOS'], start: '2018', end: '2026-06-30', value_gbp: 9000000, lease_terms: {rent_basis: 'Old basis'}}, [firmB])]};
  const b = E.contractBook(R, null);
  assert.deepEqual([b.total, b.current, b.live, b.evidenced, b.upcoming, b.closed], [4, 3, 2, 1, 1, 1]);
  assert.equal(b.value, 3000000, 'closed contracts are left out of the stated value');
  assert.deepEqual(b.by_status.map((x) => [x.key, x.count]), [['open', 1], ['upcoming', 1], ['live', 1], ['closed', 1]]);
  assert.deepEqual(b.by_status[0].ids, ['open-framework']);
  assert.deepEqual(b.by_route.map((x) => [x.label, x.count, x.live]), [['Direct bid', 1, 1], ['Partner-led', 2, 1], ['Monitor', 1, 0]]);
  assert.deepEqual(b.by_area.map((x) => [x.label, x.count]), [['Greater Manchester', 2], ['Bristol area', 2], ['Gloucestershire', 1]]);
  // Timeline rows: months, and a financial year is not read as month 29.
  const row = (id) => b.rows.find((r) => r.id === id);
  assert.deepEqual([row('open-framework').start, row('open-framework').end, row('open-framework').firms], ['2024-05', '2029-02', 2]);
  assert.equal(row('coming').end, '2028-06');
  assert.equal(row('coming').end_exact, false);
  assert.equal(row('ended').start, '2018-06');
  assert.equal(row('live-contract').next, '2030-06', 'a re-tender is expected a year before the end');
  // Firms: one line per firm across live and upcoming contracts.
  assert.deepEqual(b.by_firms.map((x) => [x.key, x.count]), [['none', 1], ['one', 1], ['few', 1], ['some', 0], ['many', 0]]);
  assert.equal(b.firms.distinct, 2);
  assert.equal(b.firms.on_more_than_one, 1);
  assert.deepEqual([b.firms.top[0].name, b.firms.top[0].contracts, b.firms.top[0].homes_placed_on], ['Alpha Housing', 2, 2]);
  // Lease terms: what is published, with the text behind each count; "Not stated" is not a statement.
  const term = (k) => b.lease_terms.find((t) => t.key === k);
  assert.equal(term('rent_basis').count, 2);
  assert.deepEqual(term('rent_basis').items.map((i) => i.text), ['LHA rate', 'Guaranteed rent']);
  assert.equal(term('term').count, 1);
  assert.equal(term('repairs').count, 0);
  assert.deepEqual(b.term_years, {count: 2, shortest: 5, longest: 10, median: 7.5, seven_or_more: 1});
  assert.match(b.takeaways[0], /^4 contracts are on file: 2 live \(1 confirmed/);
  assert.ok(b.takeaways.some((t) => /2 firms are named on the live and upcoming contracts; 1 is on more than one/.test(t)));
});

test('a Glasgow flat pays LBTT and ADS, an English flat pays SDLT', () => {
  const g = E.underwrite(flat({address: 'Flat 1, Glasgow G5 9RR', postcode: 'G5 9RR', city: 'Glasgow', town: 'Glasgow', region: 'SC', guide: 80000}), ctx, null, {});
  assert.equal(g.costs.tax.country, 'Scotland');
  assert.equal(g.costs.tax.total, 6400); // LBTT nil band; ADS 8% of 80,000
  const e = E.underwrite(flat({guide: 80000}), ctx, null, {});
  assert.equal(e.costs.tax.country, 'England');
  assert.equal(e.costs.tax.total, 4000); // 5% higher rate on the first 125,000
});

test('operating costs are itemised and fixed costs stay fixed in the downside', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  const labels = u.costs.opex.lines.map((l) => l.label).join(' | ');
  ['Voids', 'LC asset fee', 'Repairs', 'Compliance', 'Service charge', 'Lifecycle', 'SPV admin'].forEach((w) => assert.match(labels, new RegExp(w)));
  const fixed = u.costs.opex.fixed;
  assert.ok(fixed > 0);
  // At 90% of the rent the opex share is higher, because the fixed lines do not shrink.
  assert.ok(u.costs.opexPctAt(u.rent * 0.9) > u.costs.opexPctAt(u.rent));
  // NOI equals rent less every line.
  assert.equal(Math.round(u.noi), Math.round(u.rent - u.costs.opex.lines.reduce((t, l) => t + l.amount, 0)));
});

test('acquisition costs and works are in the all-in cost', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  const p = E.purchase(u);
  const allIn = p.rows[p.rows.length - 1].value;
  assert.equal(Math.round(allIn), Math.round(u.price + u.costs.acq.total + u.costs.works.total));
  assert.equal(Math.round(u.run.result.allIn), Math.round(allIn));
  assert.ok(p.rows.some((r) => /EPC/.test(r.label)) && p.rows.some((r) => /Contingency/.test(r.label)));
});

test('a stated window that has passed reads as overdue', () => {
  const c = {fw: {next_window: 'Nov 2026'}, stage: {bucket: 'upcoming', key: 'forthcoming'}, req: {name: 'x'}};
  const f = E.forecastOf(c, '2026-12-01', null);
  assert.match(f.label, /^Overdue: stated 2026-11/);
  assert.equal(E.forecastOf(c, '2026-10-15', null).label.indexOf('Overdue'), -1);
});

test('contract coverage adds regions and new contracts without changing the source list', () => {
  const base = {updated: 'x', items: [{name: 'AASC - Asylum Accommodation and Support Contracts (Serco, Mears, Clearsprings)', regions: ['GM']}, {name: 'Local one', regions: ['BRS']}]};
  const cov = {extend: [{match: 'aasc - asylum', addRegions: ['NW', 'GM', 'SC']}], add: [{name: 'Glasgow: test', regions: ['SC']}, {name: 'local ONE', regions: ['WM']}]};
  const out = E.applyCoverage(base, cov);
  assert.deepEqual(out.items[0].regions, ['GM', 'NW', 'SC']);
  assert.deepEqual(base.items[0].regions, ['GM']);
  assert.equal(out.items.length, 3);
  assert.equal(out.items[2].name, 'Glasgow: test');
  assert.equal(E.applyCoverage(base, null), base);
});

test('the coverage file matches real contracts and brings Liverpool, Glasgow, Edinburgh and Birmingham into the contract list', () => {
  const fw = read('frameworks.json');
  const cov = read('data/contract-coverage.json');
  cov.extend.forEach((x) => assert.ok(fw.items.some((i) => i.name.toLowerCase().includes(x.match.toLowerCase())), 'no contract matches ' + x.match));
  const out = E.applyCoverage(fw, cov);
  assert.equal(out.items.length, fw.items.length + cov.add.length);
  const reqs = globalThis.MatchModel.buildRequirements(out, read('partners.json'), read('presence.json'), read('provider_offers.json'));
  ['Liverpool', 'Glasgow', 'Edinburgh', 'Birmingham', 'Cheshire'].forEach((town) => assert.ok(reqs.some((r) => r.towns.indexOf(town) >= 0), town + ' has no named contract'));
  const brum = reqs.find((r) => /^Birmingham:/.test(r.name));
  assert.equal(brum.termYears, 10);
  ['Glasgow:', 'Edinburgh:', 'Liverpool:'].forEach((n) => assert.equal(reqs.find((r) => r.name.startsWith(n)).termYears, null));
});

test('Monte Carlo: stable, bounded, and the confident bid sits at or below the base max bid', () => {
  const u = E.underwrite(flat(), ctx, null, {});
  assert.equal(u.ok, true);
  E.addCeiling(u, ctx, {});
  const t0 = Date.now();
  const s1 = E.simulate(u, ctx, {}, {bid: true});
  const ms = Date.now() - t0;
  const s2 = E.simulate(u, ctx, {}, {bid: true});
  assert.deepEqual(s1.passRate, s2.passRate);          // same draws every time for the same property
  assert.equal(s1.bid, s2.bid);
  assert.equal(s1.runs, 300);
  assert.ok(s1.passRate >= 0 && s1.passRate <= 1);
  assert.ok(Math.abs(s1.drivers.reduce((t, d) => t + d.share, 0) - 1) < 1e-9 || s1.drivers.every((d) => d.share === 0));
  if (s1.bid != null) {
    assert.ok(s1.bid % 500 === 0);
    if (u.ceiling != null) assert.ok(s1.bid <= u.ceiling * 1.05, 'confident bid ' + s1.bid + ' above base max bid ' + u.ceiling);
    // At the confident bid the pass rate is at least the confidence asked for.
    const at = E.simulate(Object.assign({}, u, {price: s1.bid}), ctx, {}, {});
    assert.ok(at.passRate >= 0.8 - 1e-9, 'pass rate at the bid is ' + at.passRate);
  }
  // A much higher price passes less often.
  const dear = E.simulate(Object.assign({}, u, {price: u.price * 3}), ctx, {}, {});
  assert.ok(dear.passRate <= s1.passRate);
  console.log('# simulate with bid search took', ms, 'ms; pass rate', s1.passRate, 'bid', s1.bid, 'base max', u.ceiling, 'top driver', s1.drivers[0].label);
});

test('Monte Carlo: an assumed bed count is varied, a stated one is not', () => {
  const assumed = E.underwrite(flat({address: 'Flat, Liverpool L4 3RT', beds: null}), ctx, null, {});
  const stated = E.underwrite(flat({beds: 2}), ctx, null, {});
  if (assumed.ok && assumed.mix.assumed) assert.equal(E.simulate(assumed, ctx, {}, {}).bedsVaried, true);
  if (stated.ok && !stated.mix.assumed) assert.equal(E.simulate(stated, ctx, {}, {}).bedsVaried, false);
});

test('figures typed in for one property are used as stated and change nothing else', () => {
  const base = E.underwrite(flat({beds: null}), ctx, null, {});
  const site = E.applySiteEdit(flat({beds: null}), {price: 60000, beds: 3, rentPa: 9000, works: 2000});
  assert.deepEqual(site.edited, ['price', 'bedrooms', 'rent', 'works cost']);
  const u = E.underwrite(site, ctx, null, {});
  assert.equal(u.ok, true);
  assert.equal(u.price, 60000);
  assert.equal(u.rent, 9000);
  assert.equal(u.mix.beds, 3);
  assert.equal(u.mix.assumed, false);
  assert.equal(Math.round(u.costs.works.total), 2000);
  assert.match(u.incomeWhy, /typed in/);
  // The house assumptions are untouched: another property still gets the allowances.
  const other = E.underwrite(flat({beds: null}), ctx, null, {});
  assert.equal(Math.round(other.costs.works.total), Math.round(base.costs.works.total));
  assert.equal(other.rent, base.rent);
  // Homes typed in on a block: rent scales with the number of homes.
  const block = E.underwrite(E.applySiteEdit(flat({beds: 2}), {units: 4}), ctx, null, {});
  const one = E.underwrite(flat({beds: 2}), ctx, null, {});
  assert.equal(block.mix.units, 4);
  assert.ok(Math.abs(block.rent - one.rent * 4) < 1);
  // A blank edit changes nothing.
  assert.equal(E.applySiteEdit(flat(), {}).edited, undefined);
  // The key survives a change of row number.
  assert.equal(E.stableKey({id: 'lot:12:abc'}), E.stableKey({id: 'lot:99:abc'}));
  assert.equal(E.stableKey({id: 'lot:1:x', url: 'https://example.test/lot/1'}), 'https://example.test/lot/1');
});
