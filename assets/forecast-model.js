/* Five-year price and rent outlook. Pure functions, no DOM.
   Inputs: data/market/forecasts.json (published third-party forecasts, each with its source and date) and
   data/valuation/hpi.json (HM Land Registry quarterly index by postcode area, flats F and houses H).
   Output: base, downside and upside paths for 2027-2031. Every result says it is an estimate and where it came from.
   Nothing here changes the approved underwriting (engine/engine-model.js). */
(function (root, factory) {
  const api = factory();
  root.ForecastModel = api;
  if (typeof module === 'object' && module && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  const SCOTLAND = /^(G|EH|KA|PA|ML|FK|KY|DD|AB|IV|PH|TD|DG|ZE|KW|HS)$/;

  function areaOf(postcode) {
    const m = String(postcode || '').toUpperCase().trim().match(/^([A-Z]{1,2})\d/);
    return m ? m[1] : '';
  }
  function regionOf(F, area) {
    const r = F && F.regions;
    if (!r || !area) return null;
    return Object.keys(r).find(function (k) { return r[k].indexOf(area) >= 0; }) || null;
  }
  function compound(g) { return g.reduce(function (t, x) { return t * (1 + x / 100); }, 1) - 1; }
  // A one-year figure plus a five-year total: the other four years share the rest evenly, so it compounds to the total published.
  function spread(first, total, n) {
    const rest = Math.pow((1 + total / 100) / (1 + first / 100), 1 / (n - 1)) - 1;
    const out = [first];
    for (let i = 1; i < n; i++) out.push(rest * 100);
    return out;
  }
  function evenly(total, n) { const g = (Math.pow(1 + total / 100, 1 / n) - 1) * 100; return Array.from({length: n}, function () { return g; }); }

  // One forecaster's annual path for a region (or UK), and how it was arrived at.
  function pathFor(src, region, n, diff) {
    const has = function (o, k) { return o && o[k] != null; };
    let g = null, basis = '';
    if (has(src.annual, region)) { g = src.annual[region].slice(0, n); basis = 'regional, published by year'; }
    else if (has(src.first_year, region) && has(src.five_year, region)) { g = spread(src.first_year[region], src.five_year[region], n); basis = 'regional, ' + src.first_year[region] + '% in year one then spread to its ' + src.five_year[region] + '% five-year total'; }
    else if (has(src.five_year, region)) { g = evenly(src.five_year[region], n); basis = 'regional ' + src.five_year[region] + '% five-year total, spread evenly'; }
    else {
      let uk = null;
      if (has(src.annual, 'UK')) { uk = src.annual.UK.slice(0, n); basis = 'UK by year'; }
      else if (has(src.first_year, 'UK') && has(src.five_year, 'UK')) { uk = spread(src.first_year.UK, src.five_year.UK, n); basis = 'UK ' + src.first_year.UK + '% in year one then spread to its ' + src.five_year.UK + '% five-year total'; }
      else if (has(src.five_year, 'UK')) { uk = evenly(src.five_year.UK, n); basis = 'UK ' + src.five_year.UK + '% five-year total, spread evenly'; }
      if (!uk) return null;
      if (region !== 'UK' && diff) { g = uk.map(function (x, i) { return x + diff[i]; }); basis += ', plus the Savills regional differential'; }
      else g = uk;
    }
    return {key: src.key, name: src.name, title: src.title, published: src.published, url: src.url, growth: g, cumulative: compound(g), basis: basis};
  }

  // Savills region minus Savills UK, year by year: how a UK-only forecast is given a regional shape.
  function differential(F, region, n) {
    const s = (F.prices || []).find(function (p) { return p.annual && p.annual.UK && p.annual[region]; });
    if (!s || region === 'UK') return null;
    return s.annual[region].slice(0, n).map(function (x, i) { return x - s.annual.UK[i]; });
  }

  function pricePaths(F, region) {
    const n = (F.horizon || []).length, diff = differential(F, region, n);
    return (F.prices || []).map(function (s) { return pathFor(s, region, n, diff); }).filter(Boolean);
  }

  // The area's own year-on-year price change from the Land Registry index: standard deviation of log change over four quarters.
  function series(hpi, area, type) {
    const a = hpi && hpi.index && hpi.index[area];
    const s = a && a[type];
    if (!s || !s.level) return null;
    const qs = Object.keys(s.level).map(Number).sort(function (x, y) { return x - y; });
    return {qs: qs, v: qs.map(function (q) { return s.level[q]; })};
  }
  function qLabel(q) { return Math.floor(q / 4) + ' Q' + (q % 4 + 1); }
  function volatility(hpi, area, type) {
    const groups = type === 'F' ? ['F'] : type === 'all' ? ['H', 'F'] : ['H'];
    const parts = groups.map(function (t) {
      const s = series(hpi, area, t);
      if (!s || s.v.length < 12) return null;
      const g = [];
      for (let i = 4; i < s.v.length; i++) g.push(Math.log(s.v[i] / s.v[i - 4]));
      const mean = g.reduce(function (t2, x) { return t2 + x; }, 0) / g.length;
      const sd = Math.sqrt(g.reduce(function (t2, x) { return t2 + (x - mean) * (x - mean); }, 0) / g.length);
      const years = (s.qs[s.qs.length - 1] - s.qs[0]) / 4;
      return {sd: sd, cagr: Math.pow(s.v[s.v.length - 1] / s.v[0], 1 / years) - 1, from: qLabel(s.qs[0]), to: qLabel(s.qs[s.qs.length - 1]), quarters: s.v.length};
    }).filter(Boolean);
    if (!parts.length) return null;
    const avg = function (k) { return parts.reduce(function (t, p) { return t + p[k]; }, 0) / parts.length; };
    return {sd: avg('sd'), cagr: avg('cagr'), from: parts[0].from, to: parts[0].to, quarters: parts[0].quarters, groups: groups.join('+')};
  }

  // Factor that takes the average level of a calendar year to the latest quarter on file, so a full-year median can start the forecast.
  function rollForward(hpi, area, type, year) {
    const groups = type === 'F' ? ['F'] : type === 'all' ? ['H', 'F'] : ['H'];
    const fs = groups.map(function (t) {
      const s = series(hpi, area, t);
      if (!s) return null;
      const inYear = s.qs.map(function (q, i) { return Math.floor(q / 4) === +year ? s.v[i] : null; }).filter(function (x) { return x != null; });
      if (!inYear.length) return null;
      return {f: s.v[s.v.length - 1] / (inYear.reduce(function (a, b) { return a + b; }, 0) / inYear.length), to: qLabel(s.qs[s.qs.length - 1])};
    }).filter(Boolean);
    if (!fs.length) return null;
    return {factor: fs.reduce(function (t, x) { return t + x.f; }, 0) / fs.length, to: fs[0].to};
  }

  function bandPaths(start, years, base, paths, sd) {
    const lo = [], hi = [], mid = [];
    let b = 1;
    const idx = paths.map(function () { return 1; });
    years.forEach(function (y, i) {
      b *= 1 + base[i] / 100;
      paths.forEach(function (p, k) { idx[k] *= 1 + p.growth[i] / 100; });
      const minF = Math.min.apply(null, idx), maxF = Math.max.apply(null, idx);
      const w = sd ? Math.exp(sd * Math.sqrt(i + 1)) : 1;
      mid.push(start * b);
      lo.push(start * Math.min(b / w, minF));
      hi.push(start * Math.max(b * w, maxF));
    });
    return {base: mid, low: lo, high: hi};
  }
  function annualFrom(start, vals) { return vals.map(function (v, i) { return ((v / (i ? vals[i - 1] : start)) - 1) * 100; }); }

  function sourcesOf(paths) { return paths.map(function (p) { return {name: p.name, title: p.title, published: p.published, url: p.url, basis: p.basis, cumulative: p.cumulative}; }); }

  // Price outlook for a postcode area and home type ('F', 'H', or any house type, or 'all'), from a starting value.
  function priceForecast(F, hpi, opt) {
    const area = opt.area, type = opt.type === 'F' ? 'F' : opt.type === 'all' ? 'all' : 'H';
    if (!F || !F.prices) return {ok: false, reason: 'Forecast sources not loaded.'};
    if (SCOTLAND.test(area || '')) return {ok: false, reason: 'Not covered: Land Registry and these regional forecasts cover England (and Wales) only.'};
    const region = regionOf(F, area);
    if (!region) return {ok: false, reason: 'No published regional forecast is mapped to the ' + (area || 'unknown') + ' postcode area.'};
    if (!(opt.start > 0)) return {ok: false, reason: 'No starting price to project.'};
    const years = F.horizon, paths = pricePaths(F, region);
    if (!paths.length) return {ok: false, reason: 'No forecast covers ' + region + '.'};
    const base = years.map(function (y, i) { return paths.reduce(function (t, p) { return t + p.growth[i]; }, 0) / paths.length; });
    const vol = volatility(hpi, area, type);
    const b = bandPaths(opt.start, years, base, paths, vol && vol.sd);
    return {
      ok: true, kind: 'price', estimate: true, area: area, region: region, type: type, start: opt.start, startLabel: opt.startLabel || '',
      years: years, base: b.base, low: b.low, high: b.high,
      growth: {base: base, low: annualFrom(opt.start, b.low), high: annualFrom(opt.start, b.high)},
      cumulative: {base: b.base[b.base.length - 1] / opt.start - 1, low: b.low[b.low.length - 1] / opt.start - 1, high: b.high[b.high.length - 1] / opt.start - 1},
      volatility: vol, sources: sourcesOf(paths), updated: F.updated,
      band: vol ? 'Band: ±1 standard deviation of ' + area + '\'s own annual Land Registry change (' + (vol.sd * 100).toFixed(1) + '% a year, ' + vol.from + ' to ' + vol.to + '), widening with the square root of years, never narrower than the published range.' : 'Band: the lowest and highest published forecast (no local Land Registry index for ' + area + ').'
    };
  }

  // Rent outlook. UK forecasts unless a place-level one is published (JLL Manchester). Band = lowest to highest published.
  function rentForecast(F, opt) {
    if (!F || !F.rents) return {ok: false, reason: 'Forecast sources not loaded.'};
    if (!(opt.start > 0)) return {ok: false, reason: 'No starting rent to project.'};
    const area = opt.area || '', years = F.horizon, n = years.length;
    const place = Object.keys(F.rent_places || {}).find(function (k) { return F.rent_places[k].indexOf(area) >= 0; });
    const paths = F.rents.map(function (s) {
      const key = place && s.five_year && s.five_year[place] != null ? place : 'UK';
      const p = pathFor(s, key, n, null);
      if (p && key !== 'UK') p.basis = place + ' ' + s.five_year[place] + '% five-year total, spread evenly';
      return p;
    }).filter(Boolean);
    if (!paths.length) return {ok: false, reason: 'No rent forecast on file.'};
    const base = years.map(function (y, i) { return paths.reduce(function (t, p) { return t + p.growth[i]; }, 0) / paths.length; });
    const b = bandPaths(opt.start, years, base, paths, 0);
    return {
      ok: true, kind: 'rent', estimate: true, area: area, place: place || 'UK', start: opt.start, startLabel: opt.startLabel || '',
      years: years, base: b.base, low: b.low, high: b.high, growth: {base: base},
      cumulative: {base: b.base[n - 1] / opt.start - 1, low: b.low[n - 1] / opt.start - 1, high: b.high[n - 1] / opt.start - 1},
      sources: sourcesOf(paths), updated: F.updated, band: 'Band: the lowest and highest published rent forecast.'
    };
  }

  // One row per postcode area in the index: the five-year outlook for houses and flats from today's level.
  function areaTable(F, hpi) {
    const idx = (hpi && hpi.index) || {};
    return Object.keys(idx).sort().map(function (area) {
      const row = {area: area, region: regionOf(F, area)};
      ['H', 'F'].forEach(function (t) {
        const s = series(hpi, area, t);
        if (!s) return;
        const start = s.v[s.v.length - 1];
        row[t] = {start: start, to: qLabel(s.qs[s.qs.length - 1]), f: priceForecast(F, hpi, {area: area, type: t, start: start})};
      });
      return row;
    });
  }

  return {areaOf: areaOf, regionOf: regionOf, pricePaths: pricePaths, volatility: volatility, rollForward: rollForward,
    priceForecast: priceForecast, rentForecast: rentForecast, areaTable: areaTable, compound: compound, spread: spread};
});
