import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

await import('./buy-box.js');
const Box = globalThis.BuyBox;
const book = JSON.parse(readFileSync(new URL('../data/market-entry/buy-box.json', import.meta.url)));
Box.use(book);

const areas = ['Manchester', 'Glasgow', 'Edinburgh', 'Bristol', 'Cheltenham', 'Liverpool', 'Cheshire', 'Birmingham'];
areas.forEach((area) => {
  const rule = Box.ruleFor(area);
  const copy = JSON.stringify(rule);
  assert.equal(copy.includes(';'), false, area);
  assert.equal(copy.includes('\u2014'), false, area);
  assert.equal(copy.toLowerCase().includes('outlook'), false);
  assert.equal(copy.includes('@'), false);
});

assert.equal(Box.ruleFor('Edinburgh').status, 'Evidenced');
assert.equal(Box.ukDate('2026-11-04'), '4 Nov 2026');
assert.equal(Box.ruleFor('Manchester').status, 'Partially evidenced');
assert.equal(Box.ruleFor('Manchester').districts.includes('M14'), true);
assert.equal(Box.ruleFor('Manchester').partDistricts.includes('M4'), true);
assert.equal(Box.ruleFor('Birmingham').note.includes('30 Nov 2026'), true);
assert.equal(Box.ruleFor('Glasgow').priority, true);
assert.equal(Box.ruleFor('Glasgow').pipelineTarget, 25);
assert.equal(Box.ruleFor('Glasgow').qualifyingLease, false);
assert.equal(Box.ruleFor('Manchester').qualifyingLease, true);
assert.equal(Box.ruleFor('Manchester').lease.length, '10 years and a day');
assert.equal(Box.ruleFor('Bristol').requireAccessible, true);

const ediMatch = Box.classify('Edinburgh', {title: '1 bedroom flat', address: '10 Leith Walk', lot_type: 'Flat'});
assert.equal(ediMatch.tag, 'partial');
assert.equal(ediMatch.reason.includes('Lease length is not on file'), true);
const ediLower = Box.classify('Edinburgh', {title: '2 bedroom flat', address: '12 Leith Walk', lot_type: 'Flat'});
assert.equal(ediLower.tag, 'partial');
const ediHmo = Box.classify('Edinburgh', {title: '6 bedroom HMO', address: '4 Marchmont', lot_type: 'HMO'});
assert.equal(ediHmo.tag, 'no');
const ediSupported = Box.classify('Edinburgh', {title: '14 bedroom HMO', address: '1 Gorgie', lot_type: 'HMO'});
assert.equal(ediSupported.tag, 'partial');
const ediOut = Box.classify('Edinburgh', {title: '3 bedroom house', address: '1 High Street, East Lothian', lot_type: 'House'});
assert.equal(ediOut.tag, 'no');
const ediReserved = Box.classify('Edinburgh', {title: '3 bedroom house. Reserved matters have been discharged.', address: '8 Clerk Street', lot_type: 'House'});
assert.equal(ediReserved.tag, 'partial');

const manPartial = Box.classify('Manchester', {title: '3 bedroom house', address: '1 Oldham Road', lot_type: 'House'});
assert.equal(manPartial.tag, 'partial');
const manMatch = Box.classify('Manchester', {title: '4 bedroom house', address: '2 Oldham Road', postcode: 'M14 5AA', lot_type: 'House'});
assert.equal(manMatch.tag, 'match');
const manPart = Box.classify('Manchester', {title: '2 bedroom flat', address: '3 Street', postcode: 'M4 1AA', lot_type: 'Flat'});
assert.equal(manPart.tag, 'partial');
const manNo = Box.classify('Manchester', {title: '3 bedroom house', address: 'Altrincham', postcode: 'WA14 1AA', lot_type: 'House'});
assert.equal(manNo.tag, 'no');
const manBlank = Box.classify('Manchester', {title: 'House', address: '4 Oldham Road', lot_type: 'House'});
assert.equal(manBlank.tag, 'partial');

const html = Box.cardHtml('Edinburgh', {match: 2, partial: 1, no: 4});
assert.equal(html.includes('Evidenced'), true);
assert.equal(html.includes('Edinburgh TA RFI'), true);
assert.equal(html.includes('4 Nov 2026'), true);
assert.equal(html.includes('Not specified'), true);
assert.equal(html.includes(';'), false);
assert.equal(html.includes('\u2014'), false);
assert.equal(Box.cardHtml('Manchester', {match: 0, partial: 0, no: 0}).includes('Partially evidenced'), true);
assert.equal(Box.cardHtml('Manchester', {match: 0, partial: 0, no: 0}).includes('£'), false);
assert.equal(Box.cardHtml('Manchester', {match: 0, partial: 0, no: 0}).includes('The lease'), true);
assert.equal(Box.cardHtml('Manchester', {match: 0, partial: 0, no: 0}).includes('The homes'), true);
assert.equal(Box.cardHtml('Manchester', {match: 0, partial: 0, no: 0}).includes('Break option can cut below the 7 year gate 14 base'), true);
const manZone = Box.classify('Manchester', {title: '4 bedroom house', address: '2 Oldham Road', postcode: 'M14 5AA', lot_type: 'House'});
assert.equal(manZone.zone, 'South or central');
const manNorth = Box.classify('Manchester', {title: '3 bedroom house', postcode: 'M9 4LQ', lot_type: 'House'});
assert.equal(manNorth.tag, 'match');
assert.equal(manNorth.zone, 'North');
const glasHome = Box.classify('Glasgow', {title: '2 bedroom flat', lot_type: 'Flat'});
assert.equal(glasHome.tag, 'partial');
assert.equal(glasHome.pipeline, true);
const glasNo = Box.classify('Glasgow', {title: 'Shop', lot_type: 'Commercial'});
assert.equal(glasNo.tag, 'no');
const brisNo = Box.classify('Bristol', {title: '3 bedroom house', lot_type: 'House'});
assert.equal(brisNo.tag, 'no');
const brisYes = Box.classify('Bristol', {title: '2 bedroom adapted flat', lot_type: 'Flat'});
assert.equal(brisYes.tag, 'partial');
assert.equal(brisYes.accessible, true);
const card = Box.cardHtml('Glasgow', {match: 0, partial: 1, no: 2});
assert.equal(card.includes('Priority area'), true);
assert.equal(card.includes(';'), false);
assert.equal(card.includes('\u2014'), false);
assert.equal(card.includes('£'), false);

console.log('buy box tests passed');

assert.equal(Box.ruleFor('Liverpool').status, 'Market engagement on file');
assert.equal(Box.ruleFor('Cheshire').status, 'Market engagement on file');
assert.equal(Box.ruleFor('Cheltenham').status, 'No RFI yet');
assert.equal(Box.rfisFor('Bristol').length, 3);
assert.equal(Box.rfisFor('Bristol')[0].council, 'South Gloucestershire Council');
assert.equal(Box.rfisFor('Liverpool').every((row) => row.noticeUrl.startsWith('https://')), true);
assert.equal(JSON.stringify(book.rfis).includes('@'), false);
assert.equal(Box.cardHtml('Glasgow', {}).includes('Published RFIs and market engagement (1)'), true);
assert.equal(Box.cardHtml('Manchester', {}).includes('Published RFIs'), false);

const fw = book.frameworks;
const register = JSON.parse(readFileSync(new URL('../frameworks.json', import.meta.url))).items;
fw.items.forEach((row, i) => {
  assert.equal(row.index, i);
  if (register[i]) assert.equal(row.name, register[i].name);
  const copy = JSON.stringify(row);
  assert.equal(copy.includes(';'), false, row.name);
  assert.equal(copy.includes('—'), false, row.name);
  assert.equal(copy.includes('@'), false, row.name);
  if (row.gap) assert.equal(Object.keys(row.criteria).length, 0, row.name);
  else assert.equal(Object.keys(row.criteria).length > 0, true, row.name);
  Object.keys(row.criteria).forEach((key) => {
    const src = row.sources[key];
    assert.ok(fw.labels[key], key);
    assert.ok(src && src.source, row.name + ' ' + key);
    assert.ok(['sourced', 'inferred'].includes(src.basis), row.name + ' ' + key);
    if (src.basis === 'inferred') assert.ok(src.reason, row.name + ' ' + key);
  });
});
assert.equal(Box.frameworksFor('Bristol').some((row) => row.name.startsWith('Supported Temporary Accommodation Framework')), true);
assert.equal(Box.frameworksFor('Manchester').every((row) => row.regions.includes('GM')), true);
assert.equal(Box.cardHtml('Liverpool', {}).includes('Framework buy boxes'), true);
assert.equal(Box.cardHtml('Liverpool', {}).includes('<i>'), false);
