// node --test assets/rent-card.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require(path.join(__dirname, 'rent-card.js'));
const C = globalThis.RentCard;
const card = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/rents/landlord-rent-card.json'), 'utf8'));
const deal = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data/deals/nim-example.json'), 'utf8'));

test('in and out of borough from the postcode district', () => {
  assert.equal(C.boroughOf(card, 'M18 7AJ').side, 'in');
  assert.deepEqual(C.boroughOf(card, 'M7 3TD'), {side: 'out', check: false, council: 'Salford'});
  assert.equal(C.boroughOf(card, 'OL4 1PB').side, 'out');
  assert.equal(C.boroughOf(card, 'SK4').side, 'out');
  assert.equal(C.boroughOf(card, 'M16 0AA').check, true);
  assert.equal(C.boroughOf(card, 'BS2 9AG').side, '');
});

test('brackets match the matrix', () => {
  assert.deepEqual(C.bracket(card, 'mcc-in', 3), {lower: 700, upper: 900, scheme: 'MCC in borough'});
  assert.deepEqual(C.bracket(card, 'mcc-out', 3), {lower: 750, upper: 825, scheme: 'MCC out of borough'});
  assert.deepEqual(C.bracket(card, 'dh-in', 4), {lower: 850, upper: 1100, scheme: 'DH (in-borough areas only)'});
  assert.equal(C.bracket(card, 'mcc-in', 1), null);
  assert.equal(C.bracketFor(card, {district: 'OL4', beds: 12}), null);
});

test('the NIM example: today matches the stated rent, and every scheme home sits inside its bracket', () => {
  const t = C.table(card, deal.homes);
  assert.equal(t.rows.length, 6);
  assert.equal(t.totals.todayPa, 76952);
  assert.equal(t.totals.lowerPa, 75803);
  assert.equal(t.totals.upperPa, 80903);
  assert.equal(t.totals.screenPa, 113527);
  for (const r of t.rows.filter((x) => x.bracket)) assert.equal(r.position, 'inside bracket');
  assert.equal(t.rows.filter((x) => !x.bracket).length, 1);
});

test('the published example carries no street address, vendor or person', () => {
  const text = JSON.stringify(deal);
  assert.doesNotMatch(text, /tain/i);
  assert.doesNotMatch(text, /street|road|close|court|\b[A-Z]{1,2}\d{1,2}\s\d[A-Z]{2}\b/i);
  assert.doesNotMatch(text, /hemming|husband|gaskell|morgan|kelan/i);
});
