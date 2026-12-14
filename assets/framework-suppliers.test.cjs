// node --test assets/framework-suppliers.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('./framework-suppliers.js');
const M = globalThis.FrameworkSuppliers;
const reg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'frameworks.json'), 'utf8'));

test('names are taken as recorded; notes become gaps', () => {
  const p = M.parse({suppliers: ['Access2Homes', 'Mack Residential']});
  assert.deepEqual(p.names.map((n) => n.name), ['Access2Homes', 'Mack Residential']);
  assert.equal(p.state, 'listed');
  assert.equal(M.parse({suppliers: ['None yet']}).state, 'none');
  assert.equal(M.parse({suppliers: ['n/a']}).names.length, 0);
  assert.equal(M.parse({suppliers: ['Not yet procured', 'Award not yet published', 'None awarded due to discontinuation']}).state, 'none');
  assert.equal(M.parse({suppliers: []}).state, 'none');
  const u = M.parse({suppliers: ['Awardee list not verified. Incumbent firms likely: Mears, Serco - UNVERIFIED']});
  assert.equal(u.names.length, 0);
  assert.equal(u.gaps.length, 1);
});

test('partial lists, region prefixes, withdrawn and verify notes', () => {
  const p = M.parse({suppliers: ['UNITY HOUSING SUPPORT', '(6 suppliers in Lot 1; full list on FTS)']});
  assert.equal(p.state, 'partial');
  assert.equal(p.names.length, 1);
  const r = M.parse({suppliers: ['North West: Mears Ltd (verify current)', 'Elsewhere: Mears, Housing Action Management, Centennial Property']});
  assert.deepEqual(r.names.map((n) => n.name), ['Mears Ltd', 'Mears', 'Housing Action Management', 'Centennial Property']);
  assert.equal(r.names[0].note, 'verify current');
  assert.equal(r.names[0].area, 'North West');
  assert.equal(M.parse({suppliers: ['Serco (NW, MEE)']}).names[0].name, 'Serco (NW, MEE)');
  const w = M.parse({suppliers: ['Sanctuary', 'ARA (withdrew)']});
  assert.deepEqual(w.names.map((n) => n.name), ['Sanctuary']);
  assert.equal(w.gaps.length, 1);
});

test('the same firm under different spellings is one supplier', () => {
  assert.equal(M.keyOf('ACH'), M.keyOf('Ashley Community Housing (ACH)'));
  assert.equal(M.keyOf('Caring for Communities & People'), M.keyOf('Caring for Communities and People (CCP)'));
  assert.equal(M.keyOf('Mears Ltd'), M.keyOf('Mears'));
});

test('register roll-up counts each framework once per supplier', () => {
  const all = M.suppliers(reg);
  assert.ok(all.length > 50);
  const ach = all.find((s) => s.key === M.keyOf('Ashley Community Housing'));
  assert.ok(ach.count >= 4);
  ach.frameworks.forEach((f) => assert.equal(typeof reg.items[f.index].name, 'string'));
  const mears = all.find((s) => s.key === 'mears');
  assert.equal(new Set(mears.frameworks.map((f) => f.index)).size, mears.frameworks.length);
  // Unverified notes are not counted as suppliers.
  const fake = {items: [{name: 'X', regions: ['GM'], suppliers: ['Awardee list not verified: Acme - UNVERIFIED']}]};
  assert.deepEqual(M.suppliers(fake), []);
  const brs = M.suppliers(reg, (fw) => (fw.regions || []).includes('BRS'));
  assert.ok(brs.every((s) => s.frameworks.every((f) => f.regions.includes('BRS'))));
});
