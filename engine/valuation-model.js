/* Property-level valuation from comparable sales (HM Land Registry Price Paid).

   For one property it finds the closest recent sales (same street, then postcode sector, then district; same type of
   home first), brings each sale's price to today with a price index built from the same sales, weights them by
   closeness and recency, and returns a value, a likely range, a confidence grade and the comparables used. Where the
   property's floor area is known and enough comparables have one too, a price-per-square-foot value is blended in.

   Pure functions: the same file runs in the browser (one postcode area loaded on demand) and in Node for the
   backtests, where `asOf` makes sure only sales before the date being tested are used. */
(function (root) {
  'use strict';
  const TYPES = {D: 'detached', S: 'semi-detached', T: 'terraced', F: 'flat'};
  const REPEAT_WEIGHT = (typeof process !== 'undefined' && process.env && process.env.VAL_REPEAT_W) ? Number(process.env.VAL_REPEAT_W) : 0.8;
  const DECAY = (typeof process !== 'undefined' && process.env && process.env.VAL_DECAY) ? Number(process.env.VAL_DECAY) : 18;

  function monthNo(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})/); return m ? (+m[1]) * 12 + (+m[2] - 1) : null; }
  function monthIso(n) { return Math.floor(n / 12) + '-' + String(n % 12 + 1).padStart(2, '0'); }
  function areaOf(postcode) { const m = String(postcode || '').toUpperCase().match(/^([A-Z]{1,2})\d/); return m ? m[1] : ''; }
  function districtOf(postcode) { const p = String(postcode || '').toUpperCase().trim().split(/\s+/); return p.length === 2 ? p[0] : (p[0] && /^[A-Z]{1,2}\d/.test(p[0]) ? p[0] : ''); }
  function sectorOf(postcode) { const p = String(postcode || '').toUpperCase().trim().split(/\s+/); return p.length === 2 && p[1] ? p[0] + ' ' + p[1][0] : ''; }
  function group(type) { return type === 'F' ? 'F' : 'H'; }
  function quantile(sorted, q) { if (!sorted.length) return null; const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.min(lo + 1, sorted.length - 1); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }
  function wquantile(items, q) {   // items: [{v, w}] sorted by v
    const total = items.reduce(function (t, x) { return t + x.w; }, 0);
    if (!(total > 0)) return null;
    let acc = 0;
    for (let i = 0; i < items.length; i++) { acc += items[i].w; if (acc >= q * total) return items[i].v; }
    return items[items.length - 1].v;
  }

  // ---------- price index ----------
  // Median price by quarter for each postcode area and each group (flats, houses), smoothed over three quarters.
  // Returns {area: {F|H: {month: factor}}} where factor turns a price at that month into a price at `latest`.
  function buildIndex(rows) {
    const by = {};
    rows.forEach(function (r) {
      const q = Math.floor(r.m / 3);
      const key = r.area + '|' + group(r.type);
      (by[key] = by[key] || {})[q] = (by[key][q] || []);
      by[key][q].push(r.price);
    });
    const out = {};
    Object.keys(by).forEach(function (key) {
      const qs = Object.keys(by[key]).map(Number).sort(function (a, b) { return a - b; });
      const med = {};
      qs.forEach(function (q) { const v = by[key][q].slice().sort(function (a, b) { return a - b; }); if (v.length >= 15) med[q] = quantile(v, 0.5); });
      const have = Object.keys(med).map(Number).sort(function (a, b) { return a - b; });
      if (have.length < 4) return;
      const smooth = {};
      have.forEach(function (q, i) { const w = have.slice(Math.max(0, i - 1), i + 2).map(function (x) { return Math.log(med[x]); }); smooth[q] = Math.exp(w.reduce(function (t, x) { return t + x; }, 0) / w.length); });
      const parts = key.split('|');
      const last = have[have.length - 1];
      (out[parts[0]] = out[parts[0]] || {})[parts[1]] = {latestQuarter: last, level: smooth};
    });
    return out;
  }
  // Factor to move a price from month `from` to month `to` for this area and type. 1 when the index cannot say.
  function factor(index, area, type, from, to) {
    const s = index && index[area] && index[area][group(type)];
    if (!s) return 1;
    const qs = Object.keys(s.level).map(Number);
    const near = function (q) { let best = null; qs.forEach(function (x) { if (x <= q && (best == null || x > best)) best = x; }); return best == null ? Math.min.apply(null, qs) : best; };
    const a = s.level[near(Math.floor(from / 3))], b = s.level[near(Math.floor(to / 3))];
    return a > 0 && b > 0 ? b / a : 1;
  }

  // ---------- valuation ----------
  // subject: {postcode, type: D|S|T|F (or ''), tenure: F|L (optional), street (optional), sqft (optional)}
  // rows: sales with {m (month number), price, type, tenure, sector, district, area, street, sqft, id}
  // opts: {asOf: month number (sales before it only), index, excludeId, maxMonths (default 36)}
  function value(subject, rows, opts) {
    const o = opts || {};
    const asOf = o.asOf != null ? o.asOf : rows.reduce(function (t, r) { return r.m > t ? r.m : t; }, 0) + 1;
    const pc = String(subject.postcode || '').toUpperCase().trim();
    const sector = sectorOf(pc), district = districtOf(pc), area = areaOf(pc);
    const type = TYPES[subject.type] ? subject.type : '';
    const street = String(subject.street || '').toUpperCase().trim();
    const steps = [
      {label: 'same postcode sector, same type', test: function (r) { return r.sector === sector && (!type || r.type === type); }, months: 24},
      {label: 'same postcode sector, same type, 4 years', test: function (r) { return r.sector === sector && (!type || r.type === type); }, months: 48},
      {label: 'same district, same type', test: function (r) { return r.district === district && (!type || r.type === type); }, months: 24},
      {label: 'same district, flats or houses', test: function (r) { return r.district === district && (!type || group(r.type) === group(type)); }, months: 36},
      {label: 'same district, any type', test: function (r) { return r.district === district; }, months: 36}
    ];
    let pool = [], used = null;
    // Optional lookups (by sector and by district) make many valuations fast, as in the backtests.
    const near = function (i) { if (i <= 1 && o.bySector) return o.bySector[sector] || []; if (o.byDistrict) return o.byDistrict[district] || []; return rows; };
    for (let i = 0; i < steps.length; i++) {
      const lo = asOf - steps[i].months;
      pool = near(i).filter(function (r) { return r.m < asOf && r.m >= lo && r.id !== o.excludeId && steps[i].test(r); });
      if (pool.length >= 6) { used = steps[i]; break; }
    }
    if (!used) return {ok: false, reason: pool.length ? 'Only ' + pool.length + ' comparable sales nearby.' : 'No comparable sales on file for this postcode.', comparables: pool.length};
    const comps = pool.map(function (r) {
      const f = factor(o.index, r.area || area, r.type, r.m, asOf - 1);
      const months = asOf - r.m;
      let w = Math.exp(-months / DECAY);
      if (r.postcode && r.postcode === pc) w *= 2.5;      // same unit postcode: usually the same street, same build
      if (street && r.street === street) w *= 3;
      if (r.sector === sector) w *= 1.5;
      if (type && r.type === type) w *= 1.5;
      if (subject.tenure && r.tenure && subject.tenure === r.tenure) w *= 1.2;
      return {id: r.id, m: r.m, price: r.price, adjusted: r.price * f, w: w, type: r.type, street: r.street, sector: r.sector, sqft: r.sqft || null, address: r.address || '', postcode: r.postcode || ''};
    });
    // Drop the most extreme 5% each side (garages, part interests, mis-keyed prices) before taking the middle.
    const sorted = comps.slice().sort(function (a, b) { return a.adjusted - b.adjusted; });
    const trim = sorted.length >= 20 ? Math.floor(sorted.length * 0.05) : 0;
    const core = sorted.slice(trim, sorted.length - trim).map(function (c) { return {v: c.adjusted, w: c.w}; });
    let est = wquantile(core, 0.5), low = wquantile(core, 0.25), high = wquantile(core, 0.75), basis = 'comparable sales';
    // Floor area: where the subject's size is known and enough comparables have one, blend in a price-per-sq-ft value.
    if (subject.sqft > 0) {
      const sized = comps.filter(function (c) { return c.sqft > 0; }).map(function (c) { return {v: c.adjusted / c.sqft, w: c.w}; }).sort(function (a, b) { return a.v - b.v; });
      if (sized.length >= 5) {
        const pps = wquantile(sized, 0.5), byArea = pps * subject.sqft;
        est = est * 0.4 + byArea * 0.6; low = Math.min(low, wquantile(sized, 0.25) * subject.sqft); high = Math.max(high, wquantile(sized, 0.75) * subject.sqft);
        basis = 'comparable sales and price per sq ft';
      }
    }
    // Repeat sale: if this very home sold in the last five years, its own price brought to today is the strongest evidence.
    let repeat = null;
    const key = o.addressKey || (subject.address ? addressKey(subject.address, pc) : null);
    if (key) {
      const prior = near(0).concat(o.bySector ? [] : []).filter(function (r) { return r.m < asOf && r.m >= asOf - 60 && r.id !== o.excludeId && (r.key || (r.address ? addressKey(r.address, r.postcode) : null)) === key; })
        .sort(function (a, b) { return b.m - a.m; })[0];
      if (prior) {
        const f = factor(o.index, prior.area || area, prior.type, prior.m, asOf - 1);
        repeat = {when: monthIso(prior.m), price: prior.price, adjusted: Math.round(prior.price * f)};
        est = est * (1 - REPEAT_WEIGHT) + repeat.adjusted * REPEAT_WEIGHT;
        low = Math.min(low, repeat.adjusted * 0.92); high = Math.max(high, repeat.adjusted * 1.08);
        basis += ' and this home\'s own last sale';
      }
    }
    const spread = est > 0 ? (high - low) / est : 1;
    const n = comps.length;
    const grade = (n >= 15 && spread <= 0.35 && used === steps[0]) || (repeat && n >= 6) ? 'high' : n >= 8 && spread <= 0.6 ? 'medium' : 'low';
    const top = comps.slice().sort(function (a, b) { return b.w - a.w; }).slice(0, 6).map(function (c) {
      return {when: monthIso(c.m), price: Math.round(c.price), adjusted: Math.round(c.adjusted), type: TYPES[c.type] || c.type, street: c.street, sector: c.sector, address: c.address || undefined};
    });
    return {ok: true, value: Math.round(est / 500) * 500, low: Math.round(low / 500) * 500, high: Math.round(high / 500) * 500, confidence: grade, basis: basis,
      comparables: n, searched: used.label, months: used.months, asOf: monthIso(asOf - 1), top: top, repeat: repeat || undefined};
  }

  // A short key for one home: its postcode plus the numbers and first word of its address. Matches the same home
  // across sales without storing the address itself.
  function addressKey(address, postcode) {
    const a = String(address || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const nums = (a.match(/\d+[A-Z]?/g) || []).join('-');
    const word = (a.replace(/^(FLAT|APARTMENT|UNIT|APT)\s+\S+\s*/, '').match(/[A-Z]{3,}/) || [''])[0];
    if (!nums || !postcode) return null;
    let h = 0; const t = String(postcode).toUpperCase().replace(/\s+/g, '') + '|' + nums + '|' + word;
    for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0;
    return h >>> 0;
  }

  // Lot or listing fields -> the subject a valuation needs.
  function subjectOf(site) {
    const text = [site.form, site.address, site.title, site.lot_type, site.residential_subtype].filter(Boolean).join(' ').toLowerCase();
    const type = /semi[- ]?detached/.test(text) ? 'S' : /\bdetached\b/.test(text) ? 'D' : /terrace|town ?house|end of terrace/.test(text) ? 'T'
      : (site.form === 'flat' || /\bflat\b|apartment|maisonette|studio/.test(text)) ? 'F' : site.form === 'house' ? 'T' : '';
    const street = (String(site.address || '').match(/^\s*(?:flat|apartment|unit)?[\s\d,a-z/-]*?\d+[a-z]?,?\s+([a-z' .-]+?(?:road|street|avenue|lane|drive|close|way|grove|place|crescent|terrace|court|gardens|walk|row|hill|park|square|view|rise|mews))\b/i) || [])[1];
    return {postcode: site.postcode || '', type: type, street: street ? street.toUpperCase().replace(/\s+/g, ' ').trim() : '', sqft: site.sqft || null, address: site.address || ''};
  }

  // Compact rows (as stored in data/valuation/index-*.json) -> rows the model reads.
  function expand(file) {
    const sectors = file.sectors || [], streets = file.streets || [], types = 'DSTF';
    const pcs = file.postcodes || [];
    return (file.rows || []).map(function (x, i) {
      const sector = sectors[x[3]] || '';
      return {id: i, m: x[0], price: x[1], type: types[x[2]] || '', tenure: x[4] === 1 ? 'F' : x[4] === 2 ? 'L' : '', sector: sector, district: sector.split(' ')[0], area: file.area,
        street: streets[x[5]] || '', sqft: x[6] || null, postcode: pcs[x[7]] || '', key: x[8] || null};
    });
  }

  function lookups(rows) {
    const bySector = {}, byDistrict = {};
    rows.forEach(function (r) { (bySector[r.sector] = bySector[r.sector] || []).push(r); (byDistrict[r.district] = byDistrict[r.district] || []).push(r); });
    return {bySector: bySector, byDistrict: byDistrict};
  }
  const api = {addressKey: addressKey, lookups: lookups, TYPES: TYPES, monthNo: monthNo, monthIso: monthIso, areaOf: areaOf, districtOf: districtOf, sectorOf: sectorOf, buildIndex: buildIndex, factor: factor, value: value, subjectOf: subjectOf, expand: expand, quantile: quantile};
  root.ValuationModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
