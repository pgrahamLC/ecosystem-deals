// node --test scripts/market/area-prices.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePpd, median, stats, windows, aggregate} from './area-prices.mjs';

const row = (price, date, type, council, cat = 'A', pc = 'TS1 1AA') =>
  `"id","${price}","${date}","${pc}","${type}","N","F","1","","STREET","","TOWN","${council}","${council}","${cat}","http://x"`;

test('reads the council from the district column, not the county (metropolitan boroughs)', () => {
  const line = '"id","200000","2026-02-01","M1 1AA","F","N","L","1","","STREET","","MANCHESTER","SALFORD","GREATER MANCHESTER","A","http://x"';
  assert.equal(parsePpd(line)[0].council, 'SALFORD');
});

test('parses Land Registry CSV rows', () => {
  const r = parsePpd(row(100000, '2026-01-05', 'T', 'MIDDLESBROUGH') + '\n' + row(0, 'bad', 'T', 'X'));
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], {price: 100000, date: '2026-01-05', postcode: 'TS1 1AA', type: 'T', council: 'MIDDLESBROUGH', category: 'A'});
});

test('median and stats by type', () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 3);
  assert.equal(median([]), null);
  const s = stats([{price: 1, type: 'T'}, {price: 3, type: 'T'}, {price: 10, type: 'F'}]);
  assert.equal(s.n, 3); assert.equal(s.all, 3); assert.deepEqual(s.T, [2, 2]); assert.deepEqual(s.D, [0, null]);
});

test('twelve-month windows end with the newest sale month', () => {
  assert.deepEqual(windows('2026-10-28'), {latest: ['2025-11-01', '2026-10-31'], prior: ['2024-11-01', '2025-10-31']});
});

test('districts go to their main council; other councils and category B are left out', () => {
  const mk = (n, price, date, council, cat) => Array.from({length: n}, () => parsePpd(row(price, date, 'T', council, cat))[0]);
  const by = {
    TS1: mk(12, 70000, '2026-03-01', 'MIDDLESBROUGH').concat(mk(12, 60000, '2025-03-01', 'MIDDLESBROUGH')).concat(mk(5, 900000, '2026-03-01', 'MIDDLESBROUGH', 'B')),
    TS9: mk(30, 300000, '2026-03-01', 'NORTH YORKSHIRE'),
    TS2: mk(2, 50000, '2026-03-01', 'STOCKTON-ON-TEES')
  };
  by.TS1.push(parsePpd(row(80000, '2026-10-28', 'T', 'MIDDLESBROUGH'))[0]);
  const out = aggregate(by, ['Middlesbrough', 'Stockton-on-Tees'], {fromYear: 2025});
  assert.equal(out.maxDate, '2026-10-28');
  assert.deepEqual(out.districts.map((d) => d.district), ['TS1']);
  const d = out.districts[0];
  assert.equal(d.council, 'Middlesbrough');
  assert.equal(d.latest.n, 13); assert.equal(d.latest.all, 70000);
  assert.equal(d.prior.n, 12); assert.equal(d.prior.all, 60000);
  assert.equal(out.area_by_year.find((r) => r.year === 2025).n, 12);
  assert.equal(out.latestLabel, '1 Nov 2025 to 28 Oct 2026');
  assert.ok(out.council_by_year.some((r) => r.council === 'Stockton-on-Tees' && r.year === 'Latest 12 months' && r.n === 2));
});
