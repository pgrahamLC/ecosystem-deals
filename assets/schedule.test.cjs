// Property schedule: parsing a paste from a spreadsheet and the totals the model runs on. Made-up homes only.
const test = require('node:test');
const assert = require('node:assert');
require('./schedule.js');
const S = globalThis.DealSchedule;

const PASTE = [
  'Ref\tAddress\tPostcode\tUnits\tAsking Price\tRefurb\tRent pcm\tVoids %\tLandlord costs\tVacant possession\tRenewal',
  '1\t1 Example Road\tAB1 2CD\t1\t£100,000\t£5,000\t£800\t5\t15\t£120,000\t01/03/2027',
  '2\t2 Sample Street\tAB1 3EF\t2\t£150,000\t\t£1,000\t\t\t£170,000\t15/09/2026',
  '3\tCar park, Sample Street\tAB1 3EF\t\t\t\t£50\t\t\t\t',
  '\tTotal\t\t3\t£250,000'
].join('\n');

test('reads a pasted schedule by its header names and stops at the totals line', () => {
  const got = S.parse(PASTE);
  assert.strictEqual(got.rows.length, 3);
  assert.strictEqual(got.rows[0].label, '1 Example Road, AB1 2CD');
  assert.strictEqual(got.rows[0].price, 100000);
  assert.strictEqual(got.rows[0].rent, 9600); // £800 a month as a year
  assert.strictEqual(got.rows[0].works, 5000);
  assert.strictEqual(got.rows[0].costsPct, 15);
  assert.strictEqual(got.rows[1].vp, 170000);
  assert.match(got.notes.join(' '), /rent a month/);
});

test('totals use ticked rows, the running costs fallback and leave a car park out of the home count', () => {
  const rows = S.parse(PASTE).rows;
  const t = S.totals(rows, 20);
  assert.strictEqual(t.units, 3);
  assert.strictEqual(t.price, 250000);
  assert.strictEqual(t.rent, 9600 + 12000 + 600);
  assert.strictEqual(t.works, 5000);
  // First home: 5% voids + 15% costs of its rent. The rest: no voids typed, 20% (the fallback) costs.
  assert.strictEqual(t.costsGbp, 9600 * 0.2 + 12600 * 0.2);
  assert.strictEqual(t.vp, null); // the car park has no value, so there is no total
  assert.strictEqual(t.earliestRenewal, '15/09/2026');
  rows[1].on = false;
  const off = S.totals(rows, 20);
  assert.strictEqual(off.units, 1);
  assert.strictEqual(off.price, 100000);
});

test('flags rows that look wrong', () => {
  assert.ok(S.flags({label: 'x', price: '', rent: 1000}).length);
  assert.ok(S.flags({label: 'x', price: 10000, rent: 100, vp: 100000}).some((f) => /price/.test(f)));
  assert.deepStrictEqual(S.flags({label: 'x', price: 100000, rent: 7000, vp: 110000}), []);
});

test('a paste with no header is read in the schedule order', () => {
  const got = S.parse('3 Test Lane\t1\t90000\t0\t7200');
  assert.strictEqual(got.rows.length, 1);
  assert.strictEqual(got.rows[0].price, 90000);
  assert.strictEqual(got.rows[0].rent, 7200);
});
