// node --test assets/lenders-model.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
require('./lenders-model.js');
const L = globalThis.LendersModel;

test('numbered and regional lender companies share one family name', () => {
  assert.equal(L.familyOf('Hope Capital 2 Limited'), L.familyOf('Hope Capital 3 Limited'));
  assert.equal(L.familyOf('Simple Bridging Cf LTD'), L.familyOf('Simple Bridging Sh LTD'));
  assert.equal(L.familyOf('Jasbec Bridging SPV2 LTD'), L.familyOf('Jasbec Bridging LTD'));
  assert.equal(L.familyOf('Octane Property Finance 4 Limited'), 'Octane Property Finance');
  assert.notEqual(L.familyOf('West Bridging LTD'), L.familyOf('Tyne Bridging Finance Limited'));
  assert.equal(L.familyOf(''), '');
});

test('loan age is counted in whole months', () => {
  assert.equal(L.monthsBetween('2025-12-02', '2026-12-02'), 12);
  assert.equal(L.monthsBetween('2025-12-03', '2026-12-02'), 11);
  assert.equal(L.monthsBetween('', '2026-12-02'), null);
});

test('lenders are grouped, private individuals are not named, satisfied loans are ignored', () => {
  const owners = {a: {titles: 10, distress_class: 'distressed'}, b: {titles: 4, distress_class: 'strained'}, c: {titles: 2, receiver: 'RM01'}};
  const charges = [
    {owner_key: 'a', lender: 'Hope Capital 2 Limited', created_on: '2025-01-10', status: 'outstanding', flags: 'specialist lender; bridging loan >15 months (overdue?)'},
    {owner_key: 'b', lender: 'Hope Capital 3 Limited', created_on: '2026-09-01', status: 'outstanding', flags: 'specialist lender; bridging loan'},
    {owner_key: 'b', lender: 'Hope Capital 3 Limited', created_on: '2026-09-01', status: 'satisfied', flags: 'specialist lender; bridging loan'},
    {owner_key: 'c', lender: 'Jane Example', created_on: '2024-05-01', status: 'outstanding', flags: 'private individual lender'},
    {owner_key: 'a', lender: 'John Example', created_on: '2024-05-01', status: 'outstanding', flags: 'private individual lender'},
    {owner_key: 'b', lender: 'Second Co Limited', created_on: '2026-01-01', status: 'outstanding', flags: 'specialist lender; second-charge secured loan'},
    {owner_key: 'b', lender: 'High Street Bank PLC', created_on: '2020-01-01', status: 'outstanding', flags: ''}
  ];
  const out = L.summarise(charges, owners, '2026-12-02');
  const hope = out.rows.find((r) => r.name === 'Hope Capital');
  assert.deepEqual([hope.loans, hope.bridging, hope.overdue, hope.borrowers, hope.homes, hope.insolvent, hope.oldestMonths], [2, 2, 1, 2, 14, 1, 22]);
  const priv = out.rows.find((r) => r.kind === 'private');
  assert.equal(priv.name, 'Private individuals');
  assert.equal(priv.lenderCount, 2);
  assert.equal(priv.borrowers, 2);
  assert.ok(!JSON.stringify(out).includes('Example'));
  assert.equal(out.rows.find((r) => r.name === 'Second Co').second, 1);
  assert.ok(!out.rows.some((r) => /High Street/.test(r.name)));
  assert.equal(out.rows[0].name, 'Hope Capital');          // most overdue bridging first
  assert.deepEqual(out.totals, {lenders: 2, borrowers: 3, loans: 5, overdue: 1});
});
