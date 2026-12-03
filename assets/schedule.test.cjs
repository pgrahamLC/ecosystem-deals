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

test('LHA for a home: bedroom rate up to 4, by the room from 5, or as chosen', () => {
  const ref = {1: 400, 2: 500, 3: 600, 4: 800, SAR: 300};
  assert.strictEqual(S.lhaMonthly(ref, 3, 'auto'), 600);
  assert.strictEqual(S.lhaMonthly(ref, 6, 'auto'), 1800); // let by the room
  assert.strictEqual(S.lhaMonthly(ref, 6, 'beds'), 800); // capped at 4 bedrooms
  assert.strictEqual(S.lhaMonthly(ref, 3, 'rooms'), 900);
  assert.strictEqual(S.lhaMonthly(ref, '', 'auto'), null);
  assert.strictEqual(S.lhaMonthly(null, 3, 'auto'), null);
});

test('totals: LHA rent, contract rent and direct-let costs', () => {
  const ref = {1: 400, 2: 500, 3: 600, 4: 800, SAR: 300};
  const rows = [
    Object.assign(S.blankRow(), {label: 'A', beds: 3, rent: 7000, contract: 9000}),
    Object.assign(S.blankRow(), {label: 'B', beds: '', rent: 6000, contract: 8000, voidsPct: 10}),
    Object.assign(S.blankRow(), {label: 'Car park', rent: 500})
  ];
  const lha = S.totals(rows, 15, {rentFrom: 'lha', lhaRate: (b) => S.lhaMonthly(ref, b, 'auto'), defaultBeds: 2});
  assert.strictEqual(lha.rent, 600 * 12 + 500 * 12 + 500); // the car park keeps its typed rent
  assert.strictEqual(lha.lhaRent, 600 * 12 + 500 * 12);
  assert.strictEqual(lha.bedsDefaulted, 1);
  assert.strictEqual(lha.contract, 17000);
  const direct = S.totals(rows, 15, {direct: {mgmtPct: 10, voidsPct: 4, badDebtPct: 2, perHomeGbp: 600}});
  // A: 16% of 7000 + 600; B: own voids 10% + 12% of 6000 + 600; car park: 16% of 500, no home
  assert.strictEqual(direct.costsGbp, Math.round((7000 * 0.16 + 600 + 6000 * 0.22 + 600 + 500 * 0.16) * 100) / 100);
});

test('reads bedrooms from a rooms column and a contract rent paid to the operator', () => {
  const got = S.parse(['Address\tBeds\tRooms\tAsking Price\tLL PA Rent\tRent to Mack PA', '1 Test Road\t\t4\t100000\t9000\t11000'].join('\n'));
  assert.strictEqual(got.rows[0].beds, 4);
  assert.strictEqual(got.rows[0].rent, 9000);
  assert.strictEqual(got.rows[0].contract, 11000);
});
