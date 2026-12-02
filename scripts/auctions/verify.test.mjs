import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFacts, applyFacts, verifyLots, applyOverrides } from './verify.mjs';

const priory = `<html><body><h1>131 Priory Road, Liverpool, Merseyside, L4 2SG</h1><p>Lot 65 Guide Price: &pound;130,000+* Auction Date : Thursday 10th December 2026</p>
<p>A substantial double fronted 5 bedroom end terrace property benefitting from double glazing. Five bedrooms, W.C. EPC Rating D Council Tax Band B Tenure Freehold. Deposit £1,500</p></body></html>`;

test('the lot page facts are read from labelled phrases only', () => {
  const f = extractFacts(priory, '131 Priory Road, Liverpool, Merseyside, L4 2SG');
  assert.deepEqual([f.guide, f.guideText, f.beds, f.type, f.tenure, f.auctionDate, f.units], [130000, '£130,000+', 5, 'end terrace', 'freehold', '2026-12-10', null]);
  const block = extractFacts('<p>Guide Price £600,000 plus. A block of six self-contained flats. Leasehold.</p>');
  assert.deepEqual([block.guide, block.units, block.beds], [600000, 6, null]);
  const none = extractFacts('<p>Call for price. Deposit £5,000.</p>');
  assert.equal(none.guide, null);
  assert.equal(extractFacts('<p>Guide: £95k</p>').guide, 95000);
});

test('a wrong catalogue guide is corrected and recorded, and the size and date are filled in', () => {
  const lot = {address: '131 Priory Road', guide_price: 18000, guide_price_text: '£18,000+', property_type: 'Unclassified', status: 'upcoming', auction_date: null};
  const changed = applyFacts(lot, extractFacts(priory, lot.address), '2026-12-02');
  assert.equal(lot.guide_price, 130000);
  assert.equal(lot.guide_corrected_from, 18000);
  assert.equal(lot.bedrooms, 5);
  assert.equal(lot.auction_date, '2026-12-10');
  assert.match(lot.property_type, /5 bedroom end terrace/);
  assert.equal(changed.length, 3);
  const same = {guide_price: 130000, property_type: '5 bedroom end terrace', auction_date: '2026-12-10', status: 'upcoming'};
  assert.deepEqual(applyFacts(same, extractFacts(priory, '131 Priory Road'), '2026-12-02'), []);
});

test('verification skips what it should and marks unreadable pages', async () => {
  const lots = [
    {address: '131 Priory Road, Liverpool', source_url: 'https://x.test/1', status: 'upcoming', guide_price: 18000},
    {address: 'b', source_url: 'https://x.test/2', status: 'upcoming'},
    {address: 'c', source_url: 'https://y.test/3', status: 'upcoming'},
    {address: 'd', source_url: 'https://x.test/4', status: 'sold'},
    {address: 'e', source_url: 'https://x.test/5', status: 'upcoming', residential_subtype: 'Commercial'}
  ];
  const get = async (url) => { if (url.endsWith('/2')) throw Object.assign(new Error('blocked'), {code: 'ROBOTS_DISALLOW'}); return priory; };
  const r = await verifyLots(lots, {get, today: '2026-12-02', skip: (l) => l.source_url.startsWith('https://y.test')});
  assert.deepEqual([r.checked, r.corrected, r.unreadable, r.skipped], [1, 1, 1, 1]);
  assert.equal(lots[0].guide_price, 130000);
  assert.equal(lots[1].page_checked.unreadable, 'ROBOTS_DISALLOW');
  assert.equal(lots[3].page_checked, undefined);
});

test('another lot on the same page cannot supply the guide or the bedrooms', () => {
  const page = '<p>Similar lots: 9 Elm Street, guide price £45,000, 2 bedroom flat.</p><h1>14 Oak Avenue, Bolton BL1 4AA</h1><p>Guide Price £92,000+ A 3 bedroom semi-detached house. Freehold.</p>';
  const f = extractFacts(page, '14 Oak Avenue, Bolton');
  assert.deepEqual([f.scoped, f.guide, f.beds, f.type], [true, 92000, 3, 'semi-detached']);
  const lost = extractFacts(page, '77 Nowhere Lane, Bolton');
  assert.deepEqual([lost.scoped, lost.ambiguous, lost.guide], [false, true, null]);
});

test('a page without this lot\'s address changes nothing and is marked unverified', async () => {
  const lots = [{address: '77 Nowhere Lane, Bolton', source_url: 'https://x.test/9', status: 'upcoming', guide_price: 50000}];
  const r = await verifyLots(lots, {get: async () => priory, today: '2026-12-02'});
  assert.equal(lots[0].guide_price, 50000);
  assert.match(lots[0].page_checked.unverified, /not found/);
  assert.equal(r.address_not_on_page, 1);
});

test('Auction House pages: "Guide Price*:" with the guide just before the address, and ranges kept as ranges', () => {
  const ah = '<div id="lotnav"><ul><li>For Sale By Auction</li><li>Guide Price*: £150,000</li></ul><p><b>1 High Street, Manchester, M1 1AA</b></p><p>A 2 bedroom terraced house.</p></div>';
  const f = extractFacts(ah, '1 High Street, Manchester, M1 1AA');
  assert.deepEqual([f.guide, f.guideOnPage, f.beds, f.type, f.ambiguous], [150000, true, 2, 'terraced', false]);
  assert.equal(extractFacts('<p>1 High Street</p><span>Guide Price* £85,000+</span>', '1 High Street').guideText, '£85,000+');
  const r = extractFacts('<p>1 High Street</p> *Guide £60,000 - £70,000', '1 High Street');
  assert.deepEqual([r.guide, r.guideRange, r.guideOnPage], [null, '£60,000 to £70,000', true]);
  const lot = {guide_price: 60000, guide_price_text: '£60,000', status: 'upcoming'};
  const ch = applyFacts(lot, r, '2026-12-02');
  assert.equal(lot.guide_price, null); assert.equal(lot.guide_price_text, '£60,000 to £70,000'); assert.match(ch[0], /to the range/);
});

test('another lot listed on the same page loses to the guide nearest this lot; a close call is ambiguous', () => {
  const page = '<p>Similar: 9 Elm Road, guide price £45,000, 2 bed flat</p>' + 'x'.repeat(900) + '<li>Guide Price*: £150,000</li><p>1 High Street, Manchester</p><p>3 bedroom terrace</p>';
  const f = extractFacts(page, '1 High Street, Manchester');
  assert.deepEqual([f.guide, f.beds, f.ambiguous], [150000, 3, false]);
  const after = '<p>9 Elm Road guide price £45,000</p><p>1 High Street</p><p>Guide price £150,000</p>';
  assert.equal(extractFacts(after, '1 High Street').guide, 150000);
  const close = '<p>1 High Street</p><p>Guide price £150,000 or lot 2 guide price £45,000</p>';
  assert.equal(extractFacts(close, '1 High Street').ambiguous, true);
});

test('a hand-checked correction wins over the catalogue on every run', () => {
  const lots = [{address: '131 Priory Road, Liverpool', postcode: 'L4 2SG', guide_price: 18000, property_type: 'Unclassified'}, {address: '131 Priory Road, Bootle', postcode: 'L20 1AA', guide_price: 99000}];
  const file = {overrides: [{address_starts: '131 Priory Road', postcode: 'L4 2SG', set: {guide_price: 130000, bedrooms: 5}, checked: '2026-12-02'}]};
  assert.equal(applyOverrides(lots, file, '2026-12-03'), 1);
  assert.deepEqual([lots[0].guide_price, lots[0].bedrooms, lots[0].page_checked.by_hand, lots[0].page_checked.verified], [130000, 5, true, true]);
  assert.equal(lots[1].guide_price, 99000, 'a different postcode is left alone');
});
