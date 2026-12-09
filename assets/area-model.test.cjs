// node --test assets/area-model.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('./area-model.js');
require('./forecast-model.js');
const M = globalThis.AreaModel, FM = globalThis.ForecastModel;
const root = path.join(__dirname, '..');
const dir = path.join(root, 'data/market/areas');
const index = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8'));
const load = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
const F = JSON.parse(fs.readFileSync(path.join(root, 'data/market/forecasts.json'), 'utf8'));
const T = load('teesside.json');
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);

test('every area in the index has a file that passes validation', () => {
  assert.ok(index.areas.length >= 1);
  index.areas.forEach((m) => {
    const a = load(m.file);
    assert.equal(a.key, m.key);
    assert.deepEqual(M.validate(a), [], m.key);
  });
});

test('every source has an https link, a date and a period; every block points at a known source', () => {
  Object.entries(T.sources).forEach(([id, s]) => {
    assert.match(s.url, /^https:\/\//, id);
    assert.ok(s.published || s.retrieved, id + ' has no date');
    assert.ok(s.period, id + ' has no period');
  });
  const broken = JSON.parse(JSON.stringify(T));
  broken.demand.asylum.source = 'nowhere';
  assert.ok(M.validate(broken).some((p) => /asylum/.test(p)));
  const undated = JSON.parse(JSON.stringify(T));
  delete undated.sources.hclic.published; delete undated.sources.hclic.retrieved;
  assert.ok(M.validate(undated).some((p) => /hclic has no date/.test(p)));
});

test('area files hold no deal-level data (the repo is public)', () => {
  const bad = JSON.parse(JSON.stringify(T));
  bad.prices.districts.rows[0].address = '1 Example Street';
  assert.ok(M.validate(bad).some((p) => /Deal-level key "address"/.test(p)));
  const text = JSON.stringify(T);
  assert.doesNotMatch(text, /Mears rent|Unit Mix|asking price total|B save|deal file/i);
  // No full postcodes (outward + inward code) anywhere: districts only.
  assert.doesNotMatch(text.replace(/https?:\/\/[^"]+/g, ''), /\b[A-Z]{1,2}\d{1,2}[A-Z]? \d[A-Z]{2}\b/);
});

test('Teesside covers the four councils and the brief sections', () => {
  assert.deepEqual(M.councilNames(T).slice().sort(), ['Hartlepool', 'Middlesbrough', 'Redcar and Cleveland', 'Stockton-on-Tees']);
  ['prices', 'rents', 'yields', 'demand', 'supply', 'contracts', 'gaps'].forEach((k) => assert.ok(T[k], k));
  ['homelessness', 'asylum', 'waiting_list', 'population', 'deprivation'].forEach((k) => assert.ok(T.demand[k], k));
  ['rp_stock', 'council_stock', 'programmes'].forEach((k) => assert.ok(T.supply[k], k));
  assert.equal(T.contracts.frameworks_region, 'TEES');
  assert.equal(T.rents.lha.monthly['3'], 550);
});

test('price trend by type and districts read straight from the file', () => {
  const t = M.priceTrend(T);
  assert.equal(t.latest12.all, 170000);
  assert.equal(t.years[0].year, 2021);
  near(t.all.change, 170000 / 148275 - 1);
  const terr = t.byType.find((b) => b.type === 'T');
  near(terr.change, 105000 / 88000 - 1);
  const mb = M.priceTrend(T, 'Middlesbrough');
  assert.equal(mb.latest12.T[1], 93000);
  const ds = M.districts(T, 'T');
  const ts1 = ds.find((d) => d.district === 'TS1');
  assert.equal(ts1.median, 73033);
  near(ts1.change, 73033 / 74000 - 1);
  // Fewer than 10 sales in either window: no change is shown.
  const flats = M.districts(T, 'F').find((d) => d.district === 'TS1');
  assert.equal(flats.change, null);
  assert.equal(flats.thin, true);
});

test('gross yields and LHA ratios are arithmetic on figures in the file', () => {
  const y = M.grossYields(T).find((r) => r.council === 'Middlesbrough');
  near(y.terracedLha, 550 * 12 / 93000);
  near(y.terracedMarket, 754 * 12 / 93000);
  near(y.flatLha, 410 * 12 / 81500);
  const r = M.lhaVsMarket(T).find((x) => x.council === 'Hartlepool');
  near(r.beds[2].ratio, 550 / 619);
  assert.equal(M.grossYields(T).length, 4);
});

test('demand and supply totals report how many councils published', () => {
  const h = M.homelessness(T);
  assert.equal(h.ta.total, 91 + 44 + 19);
  assert.equal(h.ta.reported, 3);
  assert.deepEqual(h.missing, ['Redcar and Cleveland']);
  const as = M.asylum(T);
  assert.equal(as.quarter, '30 Sep 2026');
  assert.equal(as.total, 700 + 245 + 827 + 406);
  near(as.change, (700 + 245 + 827 + 406) / (673 + 254 + 805 + 431) - 1);
  assert.equal(M.waitingList(T).total, 2878 + 2267 + 2961 + 2650);
  const rp = M.rpStock(T);
  assert.equal(rp.total, 15285 + 13009 + 14206 + 10115);
  assert.equal(rp.yearChange, (15285 - 14953) + (13009 - 12917) + (14206 - 14172) + (10115 - 10123));
  near(M.population(T).change, (152795 + 139541 + 207158 + 99656) / (142459 + 136571 + 196388 + 92202) - 1);
});

test('frameworks come from the weekly sweep register, filtered to the area region code', () => {
  const reg = {items: [{name: 'A', regions: ['TEES']}, {name: 'B', regions: ['GM']}, {name: 'C', regions: ['National', 'TEES']}]};
  assert.deepEqual(M.frameworks(T, reg).map((x) => x.name), ['A', 'C']);
  assert.deepEqual(M.frameworks(T, null), []);
});

test('the outlook uses the North East forecasts now in forecasts.json', () => {
  assert.equal(FM.regionOf(F, 'TS'), 'North East');
  const o = M.outlook(T, FM, F, {index: {}});
  assert.equal(o.ok, true);
  assert.equal(o.price.region, 'North East');
  assert.equal(o.price.start, 170000);
  assert.ok(o.price.sources.some((s) => s.name === 'Savills' && /regional/.test(s.basis)));
  assert.ok(o.price.sources.filter((s) => s.name !== 'Savills').every((s) => /Savills regional differential/.test(s.basis)));
  assert.equal(o.councils.length, 4);
  assert.ok(o.councils.every((c) => c.rent.ok));
});

test('contract analytics count each procurement once and split it by buyer, type and end year', () => {
  const reg = {items: [
    {name: 'Teesside temporary accommodation framework', buyer: 'Middlesbrough Council', regions: ['TEES'], value_gbp: 1000000, status: 'Open', sources: [{url: 'https://app.bipintelligence.com/ui/opportunities/notice/' + T.contracts.notices.rows[0].id}]},
    {name: 'Elsewhere framework', regions: ['GM']}
  ]};
  const ca = M.contractAnalytics(T, reg, '2026-12-09');
  const nA = T.contracts.awards.rows.length, nN = T.contracts.notices.rows.length;
  assert.equal(ca.totals.frameworks, 1);
  assert.equal(ca.totals.awards + ca.totals.notices + ca.merged.length, nA + nN);
  assert.ok(ca.merged.some((m) => m.id === T.contracts.notices.rows[0].id));
  assert.equal(ca.totals.items, ca.items.length);
  assert.equal(ca.byBuyer.reduce((s, g) => s + g.count, 0), ca.items.length);
  assert.equal(ca.byCategory.reduce((s, g) => s + g.count, 0), ca.items.length);
  const awarded = T.contracts.awards.rows.filter((r) => typeof r.value === 'number' && !ca.merged.some((m) => m.id === r.id)).reduce((s, r) => s + r.value, 0);
  assert.equal(ca.totals.awardedValue, awarded);
  assert.equal(ca.byBuyer[0].label, 'Middlesbrough');
  ca.pipeline.forEach((p, i) => { assert.ok(p.year >= 2026); if (i) assert.ok(p.year > ca.pipeline[i - 1].year); });
  ca.deadlines.forEach((d) => assert.ok(d.deadline >= '2026-12-09'));
  assert.equal(M.categoryOf('Temporary accommodation framework').key, 'ta');
  assert.equal(M.categoryOf('Asylum accommodation and support').key, 'asylum');
  assert.equal(M.firstDate('Deadline 13 Jan 2027'), '2027-01-13');
});

test('region analytics count the register by region code', () => {
  const reg = {items: [{name: 'A', regions: ['TEES'], value_gbp: 5}, {name: 'B', regions: ['GM', 'TEES']}, {name: 'C', regions: ['GM']}, {name: 'D', regions: ['GM']}]};
  const ra = M.regionAnalytics(reg);
  assert.deepEqual(ra.map((g) => [g.code, g.count]), [['GM', 3], ['TEES', 2]]);
  assert.equal(ra.find((g) => g.code === 'TEES').value, 5);
  assert.equal(ra.find((g) => g.code === 'TEES').name, 'Teesside');
  assert.deepEqual(M.regionAnalytics(null), []);
});
