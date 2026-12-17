// node --test scripts/tenders/official.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalise, merge, collect, readWindow, detailOf, refresh, singleUrl, mergeHistory, lotSuppliersOf, readMonths, tidyHistory, isTravel, regionOfCode, regionOfPostcode, regionOfName, kindOf, matchOf, urlOf, stillUseful } from './official.mjs';

const TODAY = '2026-12-07';
// A Find a Tender release, cut down to the fields the job reads.
const fts = (over) => Object.assign({
  id: '100001-2026', ocid: 'ocds-h6vhtk-000001', date: '2026-12-02T08:51:51Z', tag: ['tender'],
  parties: [{name: 'Northtown Council', roles: ['buyer'], address: {locality: 'Northtown', postalCode: 'M1 1AA', region: 'UKD33'}}],
  tender: {title: 'Temporary Accommodation Framework', description: 'Homes for households owed a duty.', status: 'active',
    value: {amountGross: 1200000, amount: 1000000, currency: 'GBP'}, tenderPeriod: {endDate: '2027-01-22T10:00:00Z'},
    items: [{id: '1', additionalClassifications: [{scheme: 'CPV', id: '85311000'}], deliveryAddresses: [{region: 'UKD33'}]}],
    documents: [{noticeType: 'UK4', url: 'https://www.find-tender.service.gov.uk/Notice/100001-2026'}]}
}, over || {});
const cf = (over) => Object.assign({
  id: 'eabe2e3c-b0c0-4265-97e3-d99aefe20023-921584', ocid: 'ocds-b5fd17-bae7171b-5588-464d-a306-03163aecf89b', date: '2026-11-16T10:00:00Z', tag: ['tender'],
  buyer: {id: 'GB-CFS-1', name: 'Westshire Council'},
  parties: [{id: 'GB-CFS-1', name: 'Westshire Council', roles: ['buyer'], address: {locality: 'Bristol', postalCode: 'BS1 5TR', countryName: 'GB'}}],
  tender: {title: 'Supported housing for young people', description: 'Lot 1.', classification: {scheme: 'CPV', id: '85311000'},
    items: [{id: '1', deliveryAddresses: [{postalCode: 'BS1 5TR'}, {region: 'South West', countryName: 'United Kingdom'}]}],
    value: {amount: 250000, currency: 'GBP'}, tenderPeriod: {endDate: '2026-12-20T12:00:00Z'}}
}, over || {});

test('a Find a Tender notice is read into the shape the site uses', () => {
  const n = normalise(fts(), 'fts', TODAY).notice;
  assert.equal(n.source, 'Find a Tender');
  assert.equal(n.kind, 'open');
  assert.equal(n.buyer, 'Northtown Council');
  assert.equal(n.value, 1000000, 'the figure before VAT');
  assert.equal(n.published, '2026-12-02');
  assert.equal(n.deadline, '2027-01-22');
  assert.equal(n.region, 'UKD');
  assert.equal(n.area, 'Northtown');
  assert.equal(n.url, 'https://www.find-tender.service.gov.uk/Notice/100001-2026');
  assert.deepEqual(n.matched, ['temporary accommodation']);
  assert.equal(n.in_title, true);
  assert.equal(n.notice_type, 'UK4');
});

test('a Contracts Finder notice links to its page by the id at the start of the release id', () => {
  const n = normalise(cf(), 'cf', TODAY).notice;
  assert.equal(n.source, 'Contracts Finder');
  assert.equal(n.url, 'https://www.contractsfinder.service.gov.uk/Notice/eabe2e3c-b0c0-4265-97e3-d99aefe20023');
  assert.equal(n.region, 'UKK');
  assert.equal(n.value, 250000);
  assert.equal(urlOf({id: '5-2026'}, 'fts'), 'https://www.find-tender.service.gov.uk/Notice/5-2026');
});

test('notices without our words, outside our regions, or for works and goods are left out with the reason', () => {
  assert.equal(normalise(fts({tender: Object.assign({}, fts().tender, {title: 'Highway resurfacing', description: 'Roads.'})}), 'fts', TODAY).skip, 'no keyword');
  const leeds = fts({parties: [{name: 'Leeds City Council', roles: ['buyer'], address: {postalCode: 'LS1 1UR', region: 'UKE42'}}]});
  leeds.tender = Object.assign({}, leeds.tender, {items: [{id: '1', deliveryAddresses: [{region: 'UKE42'}]}]});
  assert.equal(normalise(leeds, 'fts', TODAY).skip, 'outside our regions');
  const works = fts();
  works.tender = Object.assign({}, works.tender, {title: 'Temporary accommodation units', items: [{id: '1', additionalClassifications: [{scheme: 'CPV', id: '45000000'}], deliveryAddresses: [{region: 'UKD33'}]}]});
  assert.equal(normalise(works, 'fts', TODAY).skip, 'works or goods');
  const repairs = fts();
  repairs.tender = Object.assign({}, repairs.tender, {title: 'Repairs to temporary accommodation'});
  assert.equal(normalise(repairs, 'fts', TODAY).skip, 'works or goods');
  // A purchasing "system" is a framework, not software: it stays.
  const dps = fts();
  dps.tender = Object.assign({}, dps.tender, {title: 'Nightly paid temporary accommodation dynamic purchasing system'});
  assert.ok(normalise(dps, 'fts', TODAY).notice);
  assert.equal(normalise(fts({tag: ['implementation']}), 'fts', TODAY).skip, 'not a tender or award');
});

test('a stated region is trusted over the postcode, and a national buyer always counts', () => {
  // Flintshire has a Chester (CH) postcode but is in Wales.
  const wales = fts({parties: [{name: 'Flintshire County Council', roles: ['buyer'], address: {postalCode: 'CH5 3FF', region: 'UKL23'}}]});
  wales.tender = Object.assign({}, wales.tender, {items: []});
  assert.equal(normalise(wales, 'fts', TODAY).skip, 'outside our regions');
  const national = fts({parties: [{name: 'Home Office', roles: ['buyer'], address: {postalCode: 'SW1P 4DF', region: 'UKI32'}}]});
  national.tender = Object.assign({}, national.tender, {title: 'Asylum accommodation and support', items: []});
  assert.equal(normalise(national, 'fts', TODAY).notice.region, 'UK');
  const shout = fts({parties: [{name: 'Home Office', roles: ['buyer'], address: {locality: 'LONDON', postalCode: 'SW1P 4DF'}}]});
  assert.equal(normalise(shout, 'fts', TODAY).notice.area, 'London');
  assert.equal(regionOfCode('TLM82'), 'UKM');
  assert.equal(regionOfCode('UKE42'), null);
  assert.equal(regionOfPostcode('g2 4jr'), 'UKM');
  assert.equal(regionOfPostcode('SW1A 1AA'), null);
  assert.equal(regionOfName('West Midlands (England)'), 'UKG');
});

test('the kind follows the notice tags, and a passed deadline closes a tender', () => {
  assert.equal(kindOf({tag: ['planning']}), 'pre-market');
  assert.equal(kindOf({tag: ['planning', 'tender']}), 'open');
  assert.equal(kindOf({tag: ['tenderUpdate']}), 'open');
  assert.equal(kindOf({tag: ['award', 'contract']}), 'award');
  assert.equal(kindOf({tag: ['tenderCancellation']}), 'cancelled');
  assert.equal(kindOf({tag: ['contractTermination']}), 'other');
  const late = fts();
  late.tender = Object.assign({}, late.tender, {tenderPeriod: {endDate: '2026-11-30T12:00:00Z'}});
  assert.equal(normalise(late, 'fts', TODAY).notice.kind, 'closed');
});

test('an award carries who won and what it is worth', () => {
  const award = fts({id: '100009-2026', tag: ['award', 'contract'], awards: [{id: '1', status: 'active', date: '2026-11-18T00:00:00+00:00',
    value: {amountGross: 2851200, amount: 2376000, currency: 'GBP'}, suppliers: [{name: 'Homes Trust Ltd'}],
    items: [{id: '1', additionalClassifications: [{scheme: 'CPV', id: '85311000'}]}]}]});
  award.tender = {title: 'Homelessness supported accommodation services', description: 'Direct award.'};
  const n = normalise(award, 'fts', TODAY).notice;
  assert.equal(n.kind, 'award');
  assert.deepEqual(n.suppliers, ['Homes Trust Ltd']);
  assert.equal(n.value, 2376000);
  assert.equal(n.awarded, '2026-11-18');
  assert.deepEqual(n.cpv, ['85311000']);
});

test('the words we search for', () => {
  assert.deepEqual(matchOf('Temporary and Specialist Accommodation Open Framework'), ['temporary accommodation']);
  assert.deepEqual(matchOf('Housing-related support and move on accommodation'), ['move-on accommodation', 'housing related support']);
  assert.deepEqual(matchOf('Accommodation for people experiencing homelessness: private rented sector'), ['homeless accommodation']);
  assert.deepEqual(matchOf('Electric vehicle hire'), []);
});

test('merge keeps the newest notice for each procurement and drops what a person ruled out', () => {
  const tender = normalise(fts(), 'fts', TODAY).notice;
  const cancelled = normalise(fts({id: '100002-2026', date: '2026-12-02T14:00:00Z', tag: ['tenderCancellation']}), 'fts', TODAY).notice;
  // Withdrawn and published again under a new procurement id: one row, the live one.
  const again = normalise(fts({id: '100003-2026', ocid: 'ocds-h6vhtk-000002', date: '2026-12-02T15:00:00Z'}), 'fts', TODAY).notice;
  const out = merge([tender], [cancelled, again], TODAY, []);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, '100003-2026');
  assert.equal(out[0].first_seen, TODAY);
  // A cancellation with nothing replacing it is kept for a month so the feed can say it was withdrawn.
  const alone = merge([tender], [cancelled], TODAY, []);
  assert.equal(alone.length, 1);
  assert.equal(alone[0].kind, 'cancelled');
  // The first-seen date survives later runs.
  const later = merge([Object.assign({}, tender, {first_seen: '2026-12-03'})], [tender], TODAY, []);
  assert.equal(later[0].first_seen, '2026-12-03');
  assert.equal(merge([tender], [], TODAY, ['ocds-h6vhtk-000001']).length, 0);
  assert.equal(merge([tender], [], TODAY, ['100001-2026']).length, 0);
});

test('two awards with one title but different winners both stay', () => {
  const base = {source: 'Find a Tender', title: 'Supported accommodation services', buyer: 'Cornwall Council', kind: 'award', published: '2026-11-19', updated: '2026-11-19T10:00:00Z'};
  const out = merge([], [Object.assign({id: '1-2026', ocid: 'a', suppliers: ['One Ltd']}, base), Object.assign({id: '2-2026', ocid: 'b', suppliers: ['Two Ltd']}, base)], TODAY, []);
  assert.equal(out.length, 2);
});

test('old rows fall away', () => {
  assert.equal(stillUseful({kind: 'award', published: '2026-07-01'}, TODAY), false);
  assert.equal(stillUseful({kind: 'award', published: '2026-10-01'}, TODAY), true);
  assert.equal(stillUseful({kind: 'closed', deadline: '2026-08-01', published: '2026-07-01'}, TODAY), false);
  assert.equal(stillUseful({kind: 'open', deadline: '2027-01-22', published: '2026-12-02'}, TODAY), true);
  assert.equal(stillUseful({kind: 'cancelled', published: '2026-10-01'}, TODAY), false);
});

test('collect counts what was read, kept and left out', () => {
  const leeds = fts({id: '9-2026', ocid: 'x', parties: [{name: 'Leeds City Council', roles: ['buyer'], address: {region: 'UKE42'}}]});
  leeds.tender = Object.assign({}, leeds.tender, {items: []});
  const got = collect({fts: [fts(), leeds, fts({id: '8-2026', tender: {title: 'Road salt'}})], cf: [cf()]}, TODAY);
  assert.equal(got.notices.length, 2);
  assert.deepEqual(got.stats.fts, {read: 3, kept: 1, skipped: {'outside our regions': 1}});
  assert.equal(got.stats.cf.kept, 1);
});

test('readWindow follows the next link, retries a busy answer, carries on past a cap, and stops on a refusal', async () => {
  const calls = [];
  // Five notices, newest first. The service gives two pages of two and then stops, as Contracts Finder does at its cap.
  const all = ['e', 'd', 'c', 'b', 'a'].map((id, i) => ({id: id, date: '2026-12-0' + (5 - i) + 'T10:00:00Z'}));
  let busy = 1;
  const fake = async (url) => {
    calls.push(url);
    const u = new URL(url);
    if (u.searchParams.get('page') === '2' && busy-- > 0) return {ok: false, status: 503, headers: {get: () => '0'}};
    const upTo = Date.parse(u.searchParams.get('updatedTo') + 'Z');
    const rows = all.filter((r) => Date.parse(r.date) <= upTo);
    const page = Number(u.searchParams.get('page') || 1);
    const body = {releases: rows.slice((page - 1) * 2, page * 2), links: {}};
    if (page === 1 && rows.length > 2) { u.searchParams.set('page', '2'); body.links.next = u.toString(); }
    return {ok: true, status: 200, json: async () => body};
  };
  const got = await readWindow('fts', '2026-12-01T00:00:00', '2026-12-07T00:00:00', {fetch: fake, pause: 0});
  assert.deepEqual(got.releases.map((r) => r.id), ['e', 'd', 'c', 'b', 'a'], 'the fifth notice sits beyond the cap');
  assert.equal(got.complete, true);
  assert.match(calls[0], /ocdsReleasePackages\?limit=100&updatedFrom=2026-12-01T00%3A00%3A00&updatedTo=2026-12-07T00%3A00%3A00/);
  assert.ok(calls.some((c) => /updatedTo=2026-12-02T11%3A00%3A00/.test(c)), 'asks again up to the oldest notice it has, plus an hour');
  // The same five notices served oldest first, two pages at a time from the window start: the job moves the start on.
  const asc = all.slice().reverse();
  const fakeAsc = async (url) => {
    const u = new URL(url);
    const from = Date.parse(u.searchParams.get('updatedFrom') + 'Z');
    const rows = asc.filter((r) => Date.parse(r.date) >= from);
    const page = Number(u.searchParams.get('page') || 1);
    const body = {releases: rows.slice((page - 1) * 2, page * 2), links: {}};
    if (page === 1 && rows.length > 2) { u.searchParams.set('page', '2'); body.links.next = u.toString(); }
    return {ok: true, status: 200, json: async () => body};
  };
  const up = await readWindow('fts', '2026-12-01T00:00:00', '2026-12-07T00:00:00', {fetch: fakeAsc, pause: 0});
  assert.deepEqual(up.releases.map((r) => r.id).sort(), ['a', 'b', 'c', 'd', 'e'], 'oldest-first pages reach the end of the window too');
  assert.equal(up.complete, true);
  await assert.rejects(readWindow('cf', 'a', 'b', {fetch: async () => ({ok: false, status: 403, headers: {get: () => null}}), pause: 0}), /Contracts Finder answered 403/);
});

test('the detail a notice states is kept: term, extension, award date, procedure, who can bid and where', () => {
  const release = fts({tender: Object.assign({}, fts().tender, {
    description: 'Homes for households owed a duty. Questions to buyer@northtown.example or 0161 496 0000. A second sentence follows here.',
    lots: [{id: '1', contractPeriod: {startDate: '2027-04-01T00:00:00+01:00', endDate: '2032-03-31T23:59:59+01:00', maxExtentDate: '2037-03-31T23:59:59+01:00'},
      renewal: {description: 'Two extensions of up to 30 months each.'}, suitability: {sme: true, vcse: true}}],
    awardPeriod: {endDate: '2027-01-25T23:59:59Z'}, procurementMethodDetails: 'Open procedure',
    submissionMethodDetails: 'Bids through https://www.the-portal.example/tenders/123', recurrence: {dates: [{startDate: '2036-08-01T00:00:00+01:00'}]}})});
  const d = detailOf(release);
  assert.equal(d.starts, '2027-04-01');
  assert.equal(d.ends, '2032-03-31');
  assert.equal(d.term_years, 5);
  assert.equal(d.max_term_years, 10);
  assert.equal(d.award_due, '2027-01-25');
  assert.equal(d.procedure, 'Open procedure');
  assert.equal(d.sme, true);
  assert.equal(d.vcse, true);
  assert.equal(d.bid_via, 'the-portal.example', 'the host only, not the full link');
  assert.equal(d.next_tender, '2036-08-01');
  assert.equal(d.lots, undefined, 'one lot is not worth saying');
  assert.ok(!/@|0161/.test(d.summary), 'no email address or phone number in the summary');
  assert.deepEqual(normalise(release, 'fts', TODAY).notice.detail, d, 'and it rides on the notice');
});

test('a notice that states nothing extra gets no invented detail', () => {
  const d = detailOf(fts());
  assert.deepEqual(Object.keys(d), ['summary']);
  assert.deepEqual(detailOf({}), {});
});

test('each service has its own address for a single notice', () => {
  assert.equal(singleUrl({source: 'Find a Tender', id: '100001-2026'}), 'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages/100001-2026');
  assert.equal(singleUrl({source: 'Contracts Finder', id: 'eabe2e3c-b0c0-4265-97e3-d99aefe20023-921584'}), 'https://www.contractsfinder.service.gov.uk/Published/Notice/releases/eabe2e3c-b0c0-4265-97e3-d99aefe20023.json');
  assert.equal(singleUrl({source: 'Contracts Finder', id: 'not-a-guid'}), null);
});

test('a re-read fills in the detail and keeps a notice it cannot reach', async () => {
  const stored = [Object.assign(normalise(fts(), 'fts', TODAY).notice, {first_seen: '2026-11-01'}), {source: 'Find a Tender', id: '999999-2026', title: 'Gone', kind: 'open'}];
  delete stored[0].detail;
  const seen = [];
  const fake = async (url) => {
    seen.push(url);
    if (/999999/.test(url)) return {ok: false, status: 404, headers: {get: () => null}};
    return {ok: true, status: 200, json: async () => ({releases: [fts({tender: Object.assign({}, fts().tender, {procurementMethodDetails: 'Open procedure'})})]})};
  };
  const out = await refresh(stored, TODAY, {fetch: fake, pause: 0});
  assert.equal(seen.length, 2);
  assert.equal(out.updated, 1);
  assert.equal(out.notices.length, 2, 'the one that could not be read stays as it was');
  assert.equal(out.notices[0].detail.procedure, 'Open procedure');
  assert.equal(out.notices[0].first_seen, '2026-11-01', 'the first sighting is kept');
  assert.equal(out.notices[1].title, 'Gone');
});

test('Teesside is in: a TS postcode or a North East code counts', () => {
  assert.equal(regionOfPostcode('TS1 2AA'), 'UKC');
  assert.equal(regionOfCode('UKC11'), 'UKC');
  assert.equal(regionOfName('North East'), 'UKC');
});

test('every supplier is kept, with who won which lot', () => {
  const r = fts({tag: ['award'], awards: [
    {id: 'a1', status: 'active', relatedLots: ['1'], suppliers: [{name: 'Alpha Homes'}, {name: 'Beta Living'}]},
    {id: 'a2', status: 'active', relatedLots: ['2'], suppliers: [{name: 'Beta Living'}, {name: 'C1'}, {name: 'C2'}, {name: 'C3'}, {name: 'C4'}, {name: 'C5'}, {name: 'C6'}, {name: 'C7'}]}
  ]});
  r.tender = Object.assign({}, r.tender, {lots: [{id: '1', title: 'Families'}, {id: '2', title: 'Lot 2'}]});
  const n = normalise(r, 'fts', TODAY).notice;
  assert.equal(n.suppliers.length, 9);
  assert.deepEqual(n.lot_suppliers['Lot 1: Families'], ['Alpha Homes', 'Beta Living']);
  assert.equal(n.lot_suppliers['Lot 2'].length, 8);
  assert.equal(lotSuppliersOf({tender: {lots: [{id: '1'}]}}, []), null);
});

test('the wider words catch hostels, refuges, leasing and community accommodation', () => {
  assert.deepEqual(matchOf('Provision of Community Accommodation Services'), ['community accommodation']);
  assert.ok(matchOf('Lease and repair scheme').includes('leased accommodation'));
  assert.ok(matchOf('Domestic abuse refuge').includes('refuge'));
  assert.ok(matchOf('Young persons hostel').includes('hostel'));
});

test('the archive keeps every procurement whatever its age, and the newest notice fills in on top of the tender', () => {
  const tender = {id: 't1', ocid: 'o1', source: 'Find a Tender', kind: 'open', title: 'TA framework', published: '2021-03-01', updated: '2021-03-01T00:00:00Z', deadline: '2021-04-01', value: 5000000, detail: {lots: 3}};
  const award = {id: 'a1', ocid: 'o1', source: 'Find a Tender', kind: 'award', title: 'TA framework', published: '2021-09-01', updated: '2021-09-01T00:00:00Z', suppliers: ['X'], value: null, detail: {starts: '2021-10-01'}};
  const old = {id: 'z', ocid: 'o2', source: 'Contracts Finder', kind: 'award', title: 'Hostel', published: '2021-01-05'};
  const rows = mergeHistory([tender, old], [award]);
  assert.equal(rows.length, 2);
  const row = rows.find((r) => r.ocid === 'o1');
  assert.equal(row.kind, 'award');
  assert.equal(row.value, 5000000);
  assert.equal(row.deadline, '2021-04-01');
  assert.equal(row.first_published, '2021-03-01');
  assert.deepEqual(row.detail, {lots: 3, starts: '2021-10-01'});
  assert.deepEqual(row.kinds.sort(), ['award', 'open']);
});

test('Public Contracts Scotland is read a month and a notice type at a time, and a month that fails is noted', async () => {
  const calls = [];
  const fake = async (url) => {
    calls.push(url);
    if (/dateFrom=02-2025&noticeType=3&/.test(url)) return {ok: false, status: 404, headers: {get: () => null}};
    const m = /dateFrom=(\d\d-\d{4})&noticeType=(\d+)/.exec(url);
    return {ok: true, status: 200, json: async () => ({releases: m[2] === '2' ? [{id: 'p-' + m[1], date: '2025-01-10T00:00:00Z'}] : []})};
  };
  const got = await readMonths('pcs', '2025-01-01', '2025-02-28', {fetch: fake, pause: 0});
  assert.equal(calls.length, 14);
  assert.deepEqual(got.releases.map((r) => r.id), ['p-01-2025', 'p-02-2025']);
  assert.equal(got.complete, false);
  assert.deepEqual(got.missed, ['02-2025 type 3']);
  const n = normalise({id: 'JAN123', ocid: 'ocds-r6ebe6-1', date: '2025-01-10T00:00:00Z', tag: ['award'], parties: [{name: 'Fife Council', roles: ['buyer'], address: {postalCode: 'KY7 5LT'}}],
    tender: {title: 'Temporary accommodation framework', description: ''}, awards: [{status: 'active', suppliers: [{name: 'Guest House Ltd'}]}]}, 'pcs', TODAY).notice;
  assert.equal(n.source, 'Public Contracts Scotland');
  assert.equal(n.region, 'UKM');
  assert.match(n.url, /publiccontractsscotland\.gov\.uk/);
});

test('business travel is left out, hotel rooms for homeless households stay, and placeholder suppliers go', () => {
  assert.equal(isTravel('NEPO507 - Travel Management Services'), true);
  assert.equal(isTravel('Travel, Transport, Accommodation & Venue Solutions'), true);
  assert.equal(isTravel('First Stage Emergency Accommodation including a Travel Managed Service'), false);
  assert.equal(isTravel('GR/HLN Click Travel new contract for Temporary Accommodation 2024'), false);
  const r = fts({tag: ['award'], awards: [{status: 'active', suppliers: [{name: 'None awarded due to discontinuation of procedure'}, {name: 'Real Homes Ltd'}, {name: 'N/A'}]}]});
  assert.deepEqual(normalise(r, 'fts', TODAY).notice.suppliers, ['Real Homes Ltd']);
  const rows = tidyHistory([{id: '1', title: 'Corporate Travel Booking Services'}, {id: '2', title: 'TA', suppliers: ['Not awarded'], lot_suppliers: {'Lot 1': ['NO AWARD']}}]);
  assert.deepEqual(rows, [{id: '2', title: 'TA'}]);
});
