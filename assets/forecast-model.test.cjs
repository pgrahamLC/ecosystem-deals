// node --test assets/forecast-model.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('./forecast-model.js');
const M = globalThis.ForecastModel;
const root = path.join(__dirname, '..');
const F = JSON.parse(fs.readFileSync(path.join(root, 'data/market/forecasts.json'), 'utf8'));
const HPI = JSON.parse(fs.readFileSync(path.join(root, 'data/valuation/hpi.json'), 'utf8'));
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, a + ' vs ' + b);

test('every forecast source has a name, a publication date and a link', () => {
  F.prices.concat(F.rents).forEach((s) => {
    assert.ok(s.name && s.title, s.key);
    assert.match(s.published, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(s.url, /^https:\/\//);
  });
  assert.deepEqual(F.horizon, [2027, 2028, 2029, 2030, 2031]);
});

test('Savills annual figures compound to the five-year totals it published (rounding to 0.1pp)', () => {
  const s = F.prices.find((p) => p.key === 'savills');
  Object.keys(s.five_year).forEach((r) => near(M.compound(s.annual[r]) * 100, s.five_year[r], 0.1));
  const sr = F.rents.find((p) => p.key === 'savills');
  near(M.compound(sr.annual.UK) * 100, sr.five_year.UK, 0.1);
});

test('a one-year figure plus a five-year total is spread to compound exactly to the total', () => {
  const g = M.spread(1, 14.2, 5);
  assert.equal(g[0], 1);
  near(M.compound(g) * 100, 14.2, 1e-9);
});

test('postcode areas map to regions; Scotland and unmapped areas are refused with a reason', () => {
  assert.equal(M.regionOf(F, 'M'), 'North West');
  assert.equal(M.regionOf(F, 'B'), 'West Midlands');
  assert.equal(M.regionOf(F, 'BS'), 'South West');
  assert.equal(M.areaOf('m14 5ab'), 'M');
  Object.keys(HPI.index).forEach((a) => assert.ok(M.regionOf(F, a), a + ' has no region'));
  const sc = M.priceForecast(F, HPI, {area: 'EH', type: 'F', start: 200000});
  assert.equal(sc.ok, false);
  assert.match(sc.reason, /England/);
  assert.equal(M.priceForecast(F, HPI, {area: 'CB', type: 'F', start: 1}).ok, false);
  assert.equal(M.regionOf(F, 'TS'), 'North East');
});

test('UK-only forecasts take the Savills regional differential; JLL North West uses its own regional figures', () => {
  const nw = M.pricePaths(F, 'North West');
  const kf = nw.find((p) => p.key === 'knightfrank'), obr = nw.find((p) => p.key === 'obr'), jll = nw.find((p) => p.key === 'jll');
  near(obr.growth[0], 2.5 + (1.0 - -1.5));
  near(kf.growth[0], 1 + 2.5);
  near(jll.cumulative * 100, 19.3, 1e-9);
  assert.match(jll.basis, /^regional/);
});

test('price forecast: base is the average of the sources, the band contains every source and widens over time', () => {
  const f = M.priceForecast(F, HPI, {area: 'M', type: 'F', start: 200000});
  assert.equal(f.ok, true);
  assert.equal(f.estimate, true);
  assert.equal(f.years.length, 5);
  const paths = M.pricePaths(F, 'North West');
  near(f.growth.base[0], paths.reduce((t, p) => t + p.growth[0], 0) / paths.length);
  let idx = paths.map(() => 200000);
  f.years.forEach((y, i) => {
    idx = idx.map((v, k) => v * (1 + paths[k].growth[i] / 100));
    idx.forEach((v) => { assert.ok(v >= f.low[i] - 1e-6 && v <= f.high[i] + 1e-6); });
    assert.ok(f.low[i] < f.base[i] && f.base[i] < f.high[i]);
    if (i) assert.ok(f.high[i] - f.low[i] > f.high[i - 1] - f.low[i - 1]);
  });
  assert.ok(f.volatility.sd > 0 && f.volatility.sd < 0.2);
  assert.equal(f.sources.length, 4);
});

test('roll-forward turns a full-year median into a latest-quarter level using the area index', () => {
  const r = M.rollForward(HPI, 'BS', 'H', 2025);
  assert.ok(r && r.factor > 0.85 && r.factor < 1.15);
  assert.equal(r.to, '2026 Q4');
  assert.equal(M.rollForward(HPI, 'BS', 'H', 1990), null);
});

test('rent forecast uses JLL Manchester for M postcodes and UK elsewhere; band is the published range', () => {
  const m = M.rentForecast(F, {area: 'M', start: 1000});
  const b = M.rentForecast(F, {area: 'BS', start: 1000});
  assert.equal(m.place, 'Manchester');
  assert.equal(b.place, 'UK');
  near(b.cumulative.low * 100, 15.1, 0.05);
  near(b.cumulative.high * 100, 18.2, 1e-6);
  near(m.cumulative.high * 100, 22.3, 1e-6);
});

test('area table covers every Land Registry area with houses and flats', () => {
  const t = M.areaTable(F, HPI);
  assert.equal(t.length, Object.keys(HPI.index).length);
  t.forEach((r) => { assert.ok(r.H && r.H.f.ok, r.area); });
});
