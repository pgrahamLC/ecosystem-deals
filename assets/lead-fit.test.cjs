// node --test assets/lead-fit.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..');
globalThis.window = globalThis;
['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'plan2/match-model.js', 'engine/engine-model.js', 'assets/lead-fit.js'].forEach((f) => require(path.join(ROOT, f)));
const F = globalThis.LCLeadFit;
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const P = F.prepare({frameworks: read('frameworks.json'), partners: read('partners.json'), presence: read('presence.json'), offers: read('provider_offers.json'),
  gates: read('data/market-entry/gates.json'), rents: read('data/rent-scenarios.json'), prices: read('prices.json')});

test('a block of flats in Manchester: contracts listed and a max offer for the whole block', () => {
  const r = F.compute({addr: 'Victoria Mill, Manchester', pc: 'M40 7LS', city: 'Manchester', n: 6}, P);
  assert.equal(r.site.form, 'flat');
  assert.equal(r.units, 6);
  assert.ok(r.contracts.length > 0, 'expected at least one live contract in Manchester');
  assert.ok(r.contracts.every((c) => c.name && c.stage));
  assert.ok(r.ok);
  assert.ok(r.value > 0 && r.maxOffer > 0);
  assert.ok(Math.abs(r.perHome * 6 - r.maxOffer) < 1);
});

test('land and commercial are not underwritten', () => {
  assert.match(F.compute({addr: 'Land adjoining 6 Redgrove Cottages, Cheltenham', pc: 'GL51 6SH', city: 'Cheltenham', n: 1}, P).skip, /Land/);
  assert.match(F.compute({addr: '77-79 Yardley Road', pc: 'B27 6LL', city: 'Birmingham', n: 1, commercial: true}, P).skip, /Commercial/);
});

test('the card says what is missing rather than inventing a figure', () => {
  const r = F.compute({addr: '1 High Street, Nowhere', pc: 'ZZ1 1ZZ', city: '', n: 1}, P);
  if (!r.ok) assert.ok(r.missing.length > 0);
  assert.match(F.html(r), /Contracts it could serve|Not underwritten|No live contract/);
});

test('a named building with many homes is flats, not a house', () => {
  assert.equal(F.supplyOf({addr: 'New Bond House Bond Street City Centre', pc: 'BS2 9AG', city: 'Bristol', n: 66}).form, 'flat');
  assert.equal(F.supplyOf({addr: 'Marshall House, Bristol', pc: 'BS2 9AG', n: 1}).form, 'unknown');
  assert.equal(F.supplyOf({addr: 'Anns Cottage, Tewkesbury', pc: 'GL20 5LB', n: 1}).form, 'house');
});
