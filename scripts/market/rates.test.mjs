// node --test scripts/market/rates.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {isoDay, parseCsv, summarise, build, url, SERIES} from './rates.mjs';

const CSV = ['DATE,IUDBEDR,IUDSOIA,IUDSNZC,IUDMNZC,IUDLNZC',
  '02 Dec 2024,4.75,4.70,4.1,4.3,4.8', '03 Dec 2025,4,3.97,3.9,4.5,5.1', '04 Dec 2025,4,3.98,4.0,4.6,5.2',
  '03 Dec 2026,4,3.986,4.9036,5.235,5.7305', '04 Dec 2026,4,3.9865,4.844,5.1629,5.6515', '07 Dec 2026,4,,,,'].join('\n');

test('dates are read from the Bank\'s format', () => {
  assert.equal(isoDay('03 Jan 2006'), '2006-01-03');
  assert.equal(isoDay('3 January 2006'), null);
});
test('blank cells are kept as no figure, not zero', () => {
  const rows = parseCsv(CSV);
  assert.equal(rows.length, 6);
  assert.equal(rows[5].IUDBEDR, 4);
  assert.equal(rows[5].IUDMNZC, null);
});
test('the latest figure is the last day with a figure, and the year-ago figure is on or before that day a year earlier', () => {
  const s = summarise(parseCsv(CSV), 'IUDMNZC');
  assert.equal(s.latest, 5.163);
  assert.equal(s.latest_day, '2026-12-04');
  assert.equal(s.year_ago, 4.6);
  assert.equal(s.year_ago_day, '2025-12-04');
  assert.deepEqual(s.monthly[s.monthly.length - 1], ['2026-12', 5.199]);
  assert.equal(s.ten_year.high, 5.235);
});
test('the file names every series and a wrong reply is refused', () => {
  const out = build(CSV, '2026-12-08');
  assert.deepEqual(Object.keys(out.series), SERIES.map((s) => s.key));
  assert.equal(out.series.bank_rate.latest_day, '2026-12-07');
  assert.throws(() => build('<html>busy</html>', '2026-12-08'), /no DATE column/);
  assert.match(url('2026-12-08'), /Dateto=08\/Dec\/2026/);
});
