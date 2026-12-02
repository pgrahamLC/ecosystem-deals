import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

await import('./timeline.js');
const T = globalThis.Timeline;
const book = JSON.parse(readFileSync(new URL('../data/market-entry/requirements.json', import.meta.url)));
const frameworks = JSON.parse(readFileSync(new URL('../frameworks.json', import.meta.url)));
T.use(book, frameworks);
const today = '2026-11-18';
const all = T.build({today});
const text = JSON.stringify(all.rows);
assert.equal(text.includes(';'), false);
assert.equal(text.includes('\u2014'), false);
assert.equal(text.includes('£'), false);
assert.equal(text.includes('@'), false);
const glasgow = all.rows.find((row) => row.id === 'glasgow-prsa');
assert.equal(glasgow.tone, 'bidding');
assert.equal(glasgow.start, '2027-04-01');
assert.equal(glasgow.award, '2027-03-01');
assert.ok(all.opening >= 1);
const manchester = all.rows.find((row) => row.id === 'mcc');
assert.equal(manchester.tone, 'live');
assert.equal(manchester.start, '2024-03-01');
assert.equal(manchester.end, null);
const cas = all.rows.find((row) => row.id === 'national-cas');
// National CAS is linked to the MoJ CAS framework, so it takes that framework's start and the framework has no second row.
assert.equal(cas.start, '2026-11-02');
assert.equal(all.rows.some((row) => /MoJ Community Accommodation Service/.test(row.name)), false);
assert.equal(all.rows.some((row) => /^AASC/.test(row.name)), false);
assert.equal(cas.tone, 'bidding');
const html = T.html({today, area: 'Glasgow'});
assert.equal(html.includes('open for homes now'), true);
assert.equal(html.includes('Glasgow PRSA'), true);
// Undated contracts are listed below the chart, not drawn as full-width bars.
assert.equal(html.includes('No dates on file yet') || !T.build({today, area: 'Glasgow'}).rows.some((r) => !r.start && !r.end), true);
const visible = html.replace(/ style="[^"]*"/g, '');
assert.equal(visible.includes('£'), false);
assert.equal(visible.includes('@'), false);
assert.equal(visible.includes(';'), false);
const man = T.build({today, area: 'Manchester'});
assert.equal(man.rows.some((row) => row.id === 'mcc'), true);
assert.equal(man.rows.some((row) => row.id === 'bristol'), false);
assert.equal(man.rows.some((row) => /Manchester long-term TA leasing/.test(row.name)), false);
const detail = T.detail('mcc', today);
assert.equal(detail.includes('What they are looking for'), true);
assert.equal(detail.includes('How we get in'), true);
assert.equal(detail.includes('10 years and a day'), true);
assert.equal(detail.includes('£'), false);
// BiP notice terms (1 Dec 2026): Glasgow links to its framework record instead of adding a second row.
assert.equal(all.rows.some((row) => /^Glasgow Accommodation Only Services/.test(row.name)), false);
const gDetail = T.detail('glasgow-prsa', today);
assert.equal(gDetail.includes('What the notice says'), true);
assert.equal(gDetail.includes('250 furnished homes'), true);
assert.equal(gDetail.includes('council is the leaseholder'), true);
// New region codes put Cheshire, Glasgow and other forecast areas on the timeline.
const cheshire = all.rows.find((row) => /^Cheshire East Supported Accommodation and HMO/.test(row.name));
assert.deepEqual(cheshire.areas, ['Cheshire']);
const rochdale = all.rows.find((row) => /^Rochdale Open Framework/.test(row.name));
const rDetail = T.detail(rochdale.id, today);
assert.equal(rDetail.includes('Lot 3 Private rented accommodation access'), true);
assert.equal(rDetail.includes('Tenders due 5 Jan 2027 12:00'), true);
for (const html of [gDetail, rDetail]) { assert.equal(html.includes('£'), false); assert.equal(html.includes('@'), false); }
const plain = all.rows.find((row) => row.fw && !row.fw.notice_terms);
if (plain) assert.equal(T.detail(plain.id, today).includes('What the notice says'), false);
const leased = all.rows.find((row) => row.fw && row.fw.lease_detail);
if (leased) {
  const lDetail = T.detail(leased.id, today);
  assert.equal(lDetail.includes('Lease and rent in the notice'), true);
  assert.equal(lDetail.includes('£'), false);
  assert.equal(lDetail.includes('Not stated</li>') && !/Lease type:<\/b> Not stated/.test(lDetail), false);
}
const withProp = all.rows.find((row) => row.fw && row.fw.property_req);
if (withProp) {
  const pDetail = T.detail(withProp.id, today);
  assert.equal(pDetail.includes('Property in the notice'), true);
  assert.equal(pDetail.includes('£'), false);
}
console.log('timeline tests passed', all.openNow, all.opening, all.rows.length);
