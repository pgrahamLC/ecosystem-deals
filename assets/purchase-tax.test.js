import test from 'node:test';
import assert from 'node:assert/strict';

await import('./purchase-tax.js');
const T = globalThis.PurchaseTax;

test('country from the postcode', () => {
  assert.equal(T.countryOf('G5 9RR'), 'Scotland');
  assert.equal(T.countryOf('EH42 1UU'), 'Scotland');
  assert.equal(T.countryOf('GL50 1AA'), 'England');
  assert.equal(T.countryOf('M1 1AA'), 'England');
  assert.equal(T.countryOf('CF10 1AA'), 'Wales');
  assert.equal(T.countryOf('', 'Glasgow'), 'Scotland');
});

test('England: SDLT higher rates for a company', () => {
  // 125,000 x 5% + 75,000 x 7% = 6,250 + 5,250
  assert.equal(T.compute(200000, 1, 'England').total, 11500);
  // 125,000 x 5% + 125,000 x 7% + 250,000 x 10% = 6,250 + 8,750 + 25,000
  assert.equal(T.compute(500000, 1, 'England').total, 40000);
});

test('England: six or more dwellings use the lower non-residential rates', () => {
  const t = T.compute(1000000, 6, 'England');
  // 100,000 x 2% + 750,000 x 5% = 2,000 + 37,500
  assert.equal(t.total, 39500);
  assert.match(t.lines[0].label, /non-residential/);
  assert.ok(T.compute(1000000, 5, 'England').total > t.total);
});

test('England: non-UK surcharge when switched on', () => {
  assert.equal(T.compute(200000, 1, 'England', {nonUk: true}).total, 11500 + 4000);
});

test('Scotland: LBTT plus the 8% Additional Dwelling Supplement', () => {
  const t = T.compute(200000, 1, 'Scotland');
  // LBTT: 55,000 x 2% = 1,100. ADS: 200,000 x 8% = 16,000.
  assert.equal(t.total, 17100);
  assert.equal(t.lines.length, 2);
  // Below 40,000 there is no ADS and no LBTT.
  assert.equal(T.compute(35000, 1, 'Scotland').total, 0);
  // 145,000 x 0 + 105,000 x 2% + 75,000 x 5% + 75,000 x 10% = 2,100 + 3,750 + 7,500 ; ADS 32,000
  assert.equal(T.compute(400000, 1, 'Scotland').total, 13350 + 32000);
});

test('Scotland costs more than England at the same price for a company', () => {
  assert.ok(T.compute(90000, 1, 'Scotland').total > T.compute(90000, 1, 'England').total * 1.4);
});
