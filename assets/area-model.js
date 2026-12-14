/* Area market intelligence: pure functions over one area file in data/market/areas/<key>.json.
   No figure is created here. Every derived number (yields, ratios, changes, totals) is arithmetic on figures
   already in the file, and each keeps the id of the source it came from. Works in the browser (window.AreaModel)
   and in node (require). Tested in assets/area-model.test.cjs. */
(function (root, factory) {
  const M = factory();
  if (typeof module === 'object' && module.exports) module.exports = M;
  root.AreaModel = M;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  const TYPES = [['D', 'Detached'], ['S', 'Semi-detached'], ['T', 'Terraced'], ['F', 'Flat']];
  // Keys that would carry deal-level data. The repo is public: an area file must never hold them.
  const FORBIDDEN = /^(address|addresses|asking|asking_price|guide_price|contract_rent|unit_mix|landlord|deal|deals|property|properties|tenant)$/i;
  const SECTIONS = ['prices', 'rents', 'yields', 'demand', 'supply', 'contracts', 'gaps'];

  function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
  function change(now, before) { return num(now) != null && num(before) ? now / before - 1 : null; }
  function sum(rows, key) {
    let t = 0, n = 0;
    rows.forEach(function (r) { const v = num(typeof key === 'function' ? key(r) : r[key]); if (v != null) { t += v; n++; } });
    return {total: n ? t : null, reported: n, of: rows.length};
  }
  function last(a) { return a && a.length ? a[a.length - 1] : null; }

  // ---------- validation: every block names a source, every source has a link and a date ----------
  function walk(o, path, fn) {
    if (Array.isArray(o)) { o.forEach(function (v, i) { walk(v, path + '[' + i + ']', fn); }); return; }
    if (o && typeof o === 'object') { Object.keys(o).forEach(function (k) { fn(k, o[k], path, o); walk(o[k], path + '.' + k, fn); }); }
  }
  function validate(area) {
    const problems = [];
    if (!area || typeof area !== 'object') return ['Not an area file.'];
    ['key', 'name', 'region', 'updated', 'councils', 'sources'].forEach(function (k) { if (!area[k]) problems.push('Missing ' + k + '.'); });
    SECTIONS.forEach(function (k) { if (!area[k]) problems.push('Missing section ' + k + '.'); });
    const src = area.sources || {};
    Object.keys(src).forEach(function (id) {
      const s = src[id];
      if (!s.title) problems.push('Source ' + id + ' has no title.');
      if (!/^https:\/\//.test(s.url || '')) problems.push('Source ' + id + ' has no https link.');
      if (!(s.published || s.retrieved)) problems.push('Source ' + id + ' has no date.');
      if (!s.period) problems.push('Source ' + id + ' has no reference period.');
    });
    walk(area, 'area', function (k, v, path) {
      if (FORBIDDEN.test(k)) problems.push('Deal-level key "' + k + '" at ' + path + '.');
      if ((k === 'source' || k === 'freeze_source' || k === 'frameworks_source') && typeof v === 'string' && path !== 'area.yields.evidence.rows' && !/\.rows\[\d+\]$/.test(path)) {
        if (!src[v]) problems.push('Unknown source "' + v + '" at ' + path + '.');
      }
      if (k === 'url' && v != null && !/^https:\/\//.test(v)) problems.push('Link at ' + path + ' is not https.');
    });
    // Rows that carry figures must have somewhere to point: their block's source, or their own url.
    ['prices.districts', 'prices.council_by_year', 'prices.area_by_year', 'demand.homelessness', 'demand.asylum', 'demand.waiting_list', 'demand.population',
      'demand.deprivation', 'demand.claimant', 'supply.council_stock', 'supply.rp_stock', 'contracts.awards', 'contracts.notices'].forEach(function (p) {
      const b = p.split('.').reduce(function (o, k) { return o && o[k]; }, area);
      if (!b) { problems.push('Missing block ' + p + '.'); return; }
      if (b.not_applicable && !(b.rows || []).length) return;
      if (!b.source || !src[b.source]) problems.push('Block ' + p + ' has no known source.');
    });
    ((area.yields && area.yields.evidence && area.yields.evidence.rows) || []).forEach(function (r, i) { if (!/^https:\/\//.test(r.url || '')) problems.push('Yield evidence row ' + i + ' has no link.'); if (!r.published) problems.push('Yield evidence row ' + i + ' has no date.'); });
    ((area.supply && area.supply.programmes) || []).forEach(function (r, i) { if (!r.source || !src[r.source]) problems.push('Supply programme row ' + i + ' has no known source.'); if (!r.date) problems.push('Supply programme row ' + i + ' has no date.'); });
    ((area.contracts && area.contracts.evidence && area.contracts.evidence.rows) || []).forEach(function (r, i) { if (!/^https:\/\//.test(r.url || '')) problems.push('Council evidence row ' + i + ' has no link.'); });
    return problems;
  }

  function source(area, id) { return (area.sources || {})[id] || null; }
  function councilNames(area) { return (area.councils || []).map(function (c) { return c.name; }); }

  // ---------- prices ----------
  function latestYear(rows) { return rows.filter(function (r) { return typeof r.year === 'number'; }).reduce(function (m, r) { return Math.max(m, r.year); }, 0); }
  function priceTrend(area, council) {
    const rows = council ? area.prices.council_by_year.rows.filter(function (r) { return r.council === council; }) : area.prices.area_by_year.rows;
    const years = rows.filter(function (r) { return typeof r.year === 'number'; }).sort(function (a, b) { return a.year - b.year; });
    const l12 = rows.find(function (r) { return typeof r.year !== 'number'; }) || null;
    const first = years[0], lastY = last(years);
    const byType = TYPES.map(function (t) {
      return {type: t[0], label: t[1], series: years.map(function (r) { return {year: r.year, n: r[t[0]][0], median: r[t[0]][1]}; }),
        latest12: l12 ? {n: l12[t[0]][0], median: l12[t[0]][1]} : null,
        change: first && lastY ? change(lastY[t[0]][1], first[t[0]][1]) : null, from: first && first.year, to: lastY && lastY.year};
    });
    return {years: years, latest12: l12, all: {series: years.map(function (r) { return {year: r.year, n: r.n, median: r.all}; }), change: first && lastY ? change(lastY.all, first.all) : null}, byType: byType};
  }
  function districts(area, type) {
    const k = type && type !== 'all' ? type : null;
    return area.prices.districts.rows.map(function (d) {
      const med = function (o) { return k ? o[k][1] : o.all; }, n = function (o) { return k ? o[k][0] : o.n; };
      return {district: d.district, council: d.council, share: d.council_share, others: d.other_councils || [],
        n: n(d.latest), median: med(d.latest), priorN: n(d.prior), prior: med(d.prior), change: n(d.latest) >= 10 && n(d.prior) >= 10 ? change(med(d.latest), med(d.prior)) : null,
        thin: n(d.latest) < 10};
    });
  }
  function councilMedian(area, council, type) {
    const r = area.prices.council_by_year.rows.find(function (x) { return x.council === council && typeof x.year !== 'number'; });
    if (!r) return null;
    return type && type !== 'all' ? r[type][1] : r.all;
  }

  // ---------- rents and allowance ----------
  const BEDS = [['1', 'rent_1b'], ['2', 'rent_2b'], ['3', 'rent_3b'], ['4', 'rent_4b']];
  function lhaVsMarket(area) {
    const lha = area.rents.lha.monthly;
    return area.prices.ons.rows.map(function (r) {
      return {council: r.council, beds: BEDS.map(function (b) { const m = r[b[1]], l = lha[b[0]]; return {beds: b[0], market: m, lha: l, ratio: num(m) && num(l) ? l / m : null, gap: num(m) && num(l) ? m - l : null}; })};
    });
  }

  // ---------- yields (indicative, gross): average rent over Land Registry median ----------
  // Houses: 3-bed rent against the terraced median; flats: 1-bed rent against the flat median. Both at ONS market rent and at LHA.
  function grossYields(area) {
    const lha = area.rents.lha.monthly;
    return area.prices.ons.rows.map(function (r) {
      const t = councilMedian(area, r.council, 'T'), f = councilMedian(area, r.council, 'F');
      const y = function (rent, price) { return num(rent) && num(price) ? rent * 12 / price : null; };
      return {council: r.council, terraced: t, flat: f,
        terracedMarket: y(r.rent_3b, t), terracedLha: y(lha['3'], t), flatMarket: y(r.rent_1b, f), flatLha: y(lha['1'], f),
        onsAverage: y(r.avg_rent, r.avg_price)};
    });
  }

  // ---------- demand and supply summaries ----------
  function population(area) {
    const rows = area.demand.population.rows.map(function (r) { return {council: r.council, now: r.mid2025, before: r.mid2020, change: change(r.mid2025, r.mid2020)}; });
    const now = sum(rows, 'now').total, before = sum(rows, 'before').total;
    return {rows: rows, total: now, change: change(now, before), region: area.demand.population.region};
  }
  function homelessness(area) {
    const rows = area.demand.homelessness.rows;
    return {rows: rows, ta: sum(rows, 'ta_total'), nightly: sum(rows, function (r) { return num(r.ta_bnb) != null ? r.ta_bnb + (r.ta_nightly_paid || 0) : null; }),
      duties: sum(rows, 'owed_duty'), missing: rows.filter(function (r) { return num(r.ta_total) == null; }).map(function (r) { return r.council; })};
  }
  function asylum(area) {
    const a = area.demand.asylum, q = a.quarters, i = q.length - 1, j = q.length - 5;
    const rows = a.rows.map(function (r) { return {council: r.council, latest: r.total[i], yearAgo: j >= 0 ? r.total[j] : null, change: j >= 0 ? change(r.total[i], r.total[j]) : null, dispersal: r.dispersal[i], contingency: r.contingency[i], series: r.total}; });
    const latest = sum(rows, 'latest').total, yearAgo = sum(rows, 'yearAgo').total;
    return {quarter: q[i], yearAgoQuarter: j >= 0 ? q[j] : null, rows: rows, total: latest, change: change(latest, yearAgo),
      shareOfRegion: a.region ? sum(rows, 'dispersal').total / a.region.dispersal[i] : null};
  }
  function waitingList(area) { const rows = area.demand.waiting_list.rows; return {rows: rows, total: sum(rows, 'households').total, b1: sum(rows, 'b1').total, b3plus: sum(rows, function (r) { return r.b3 + r.b4plus; }).total}; }
  function rpStock(area) {
    const s = area.supply.rp_stock, n = s.years.length;
    const rows = s.rows.map(function (r) { return {council: r.council, now: r.rental[n - 1], prev: r.rental[n - 2], first: r.rental[0], yearChange: r.rental[n - 1] - r.rental[n - 2], longChange: r.rental[n - 1] - r.rental[0], supportedNow: r.supported[n - 1], supportedFirst: r.supported[0], rent: r.avg_gn_net_rent_week[n - 1]}; });
    return {years: s.years, rows: rows, total: sum(rows, 'now').total, yearChange: sum(rows, 'yearChange').total, longChange: sum(rows, 'longChange').total};
  }

  // ---------- contracts: the weekly framework sweep register filtered to this area ----------
  function frameworks(area, register) {
    const items = (register && register.items) || [];
    const code = area.contracts.frameworks_region;
    return items.map(function (x, i) { return Object.assign({index: i}, x); }).filter(function (x) { return (x.regions || []).indexOf(code) >= 0; });
  }


  // ---------- contracts analytics: who buys what, how much, and when it comes round again ----------
  const MON = {jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11};
  function firstDate(text) {
    const s = String(text || '');
    let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return m[0];
    m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/.exec(s);
    if (m && MON[m[2].toLowerCase()] != null) return m[3] + '-' + String(MON[m[2].toLowerCase()] + 1).padStart(2, '0') + '-' + String(+m[1]).padStart(2, '0');
    return null;
  }
  const CATEGORIES = [
    ['asylum', 'Asylum', /asylum/i],
    ['children', 'Children and young people', /child|16-17|16 ?- ?17|young|care leaver|uasc/i],
    ['domestic', 'Domestic abuse', /domestic abuse|refuge/i],
    ['homeless', 'Rough sleeping and homeless services', /rough sleep|homeless service|temporary reduction|move on|complex females/i],
    ['ta', 'Temporary accommodation', /temporary accommodation|emergency accommodation|\bTA\b|private rented sector/i],
    ['supported', 'Supported housing and living', /supported|veterans|mental health|community accommodation/i],
    ['supply', 'Housing supply and purchases', /property purchase|affordable housing|acquisition|purchase/i]
  ];
  function categoryOf(text) {
    const c = CATEGORIES.find(function (x) { return x[2].test(String(text || '')); });
    return c ? {key: c[0], label: c[1]} : {key: 'other', label: 'Other'};
  }
  function buyerOf(area, name) {
    const s = String(name || '');
    const c = (area.councils || []).find(function (x) { const first = x.name.split(/[\s-]/)[0]; return new RegExp(first, 'i').test(s); });
    if (c) return c.name;
    if (/home office/i.test(s)) return 'Home Office';
    if (/ministry of justice|hmpps/i.test(s)) return 'Ministry of Justice';
    return s.replace(/\s+(Borough )?Council$/i, '').trim() || 'Not stated';
  }
  const STAGE_LABEL = {tender: 'Tender open', open: 'Open to join', forthcoming: 'Upcoming', live: 'Live, closed to new', unknown: 'Unknown', closed: 'Closed'};
  function fallbackStage(fw) {
    const s = String(fw.status_n || ''), t = String(fw.status || '');
    let key = 'unknown';
    if (/tender open/i.test(t)) key = 'tender';
    else if (/forthcoming/i.test(s) || /^forthcoming/i.test(t)) key = 'forthcoming';
    else if (/open to join/i.test(s)) key = 'open';
    else if (/live/i.test(s)) key = 'live';
    else if (/closed|ended|not found/i.test(s) || /^ended|^closed/i.test(t)) key = 'closed';
    return {key: key, label: STAGE_LABEL[key]};
  }
  // register: frameworks.json from the weekly sweep; today: yyyy-mm-dd; stageOf: EngineModel.stageOf when loaded.
  function contractAnalytics(area, register, today, stageOf) {
    const st = stageOf || fallbackStage;
    const fws = frameworks(area, register);
    const items = [];
    fws.forEach(function (x) { const s = st(x); items.push({kind: 'framework', title: x.name, text: x.name, buyer: buyerOf(area, x.buyer), value: typeof x.value_gbp === 'number' ? x.value_gbp : null, stage: s.key, stageLabel: s.label, end: firstDate(x.end), start: firstDate(x.start), deadline: s.deadline || null}); });
    // A notice or award that a framework already cites (BIP id in its sources) is the same procurement: count it once, as the framework.
    const cited = {};
    fws.forEach(function (x) { (x.sources || []).forEach(function (s) { const m = /bipintelligence\.com\/ui\/opportunities\/(?:notice|award)\/(\d+)/.exec(s.url || ''); if (m) cited[m[1]] = x.name; }); });
    const merged = [];
    area.contracts.awards.rows.forEach(function (r) { if (cited[r.id]) { merged.push({id: r.id, title: r.title, framework: cited[r.id]}); return; } items.push({kind: 'award', id: r.id, title: r.title, text: r.title, buyer: buyerOf(area, r.buyer), value: r.value, end: firstDate(r.end), start: firstDate(r.start), url: r.url}); });
    area.contracts.notices.rows.forEach(function (r) { if (cited[r.id]) { merged.push({id: r.id, title: r.title, framework: cited[r.id]}); return; } const dl = /^(deadline |engagement closed )?\d{1,2} [A-Za-z]{3}/i.test(String(r.deadline || '')) ? firstDate(r.deadline) : null; items.push({kind: 'notice', id: r.id, title: r.title, text: r.title, buyer: buyerOf(area, r.buyer), value: r.value, stage: r.stage, deadline: dl, start: firstDate(r.contract), end: firstDate(String(r.contract || '').split(/ to /)[1]), url: r.url}); });
    items.forEach(function (x) { const c = categoryOf(x.text); x.category = c.key; x.categoryLabel = c.label; x.open = x.kind === 'notice' ? !!(x.deadline && x.deadline >= today) || /engagement|open framework|reopen/i.test(x.stage || '') && !(x.deadline && x.deadline < today && !/open framework|reopen/i.test(x.stage || '')) : (x.stage === 'tender' || x.stage === 'open' || x.stage === 'forthcoming'); });
    // Notices and frameworks often describe the same procurement; a notice whose id appears in a framework's sources is not counted twice.
    const group = function (key, order) {
      const m = {};
      items.forEach(function (x) {
        const k = x[key];
        const g = m[k] || (m[k] = {key: k, label: key === 'category' ? x.categoryLabel : k, frameworks: 0, awards: 0, notices: 0, open: 0, value: 0, valued: 0, unvalued: 0, items: []});
        g[x.kind === 'framework' ? 'frameworks' : x.kind === 'award' ? 'awards' : 'notices']++;
        if (x.open) g.open++;
        if (typeof x.value === 'number') { g.value += x.value; g.valued++; } else g.unvalued++;
        g.items.push(x);
      });
      const out = Object.keys(m).map(function (k) { const g = m[k]; g.count = g.frameworks + g.awards + g.notices; return g; });
      return out.sort(order || function (a, b) { return b.count - a.count || b.value - a.value; });
    };
    const councils = (area.councils || []).map(function (c) { return c.name; });
    const byBuyer = group('buyer', function (a, b) {
      const ia = councils.indexOf(a.key), ib = councils.indexOf(b.key);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || b.count - a.count;
    });
    const byCategory = group('category');
    // Renewal pipeline: when awarded contracts and live frameworks end, by year.
    const ending = items.filter(function (x) { return (x.kind === 'award' || x.kind === 'framework') && x.end && x.end >= today; });
    const years = {};
    ending.forEach(function (x) { const y = x.end.slice(0, 4); (years[y] = years[y] || {year: +y, count: 0, value: 0, items: []}); years[y].count++; if (typeof x.value === 'number') years[y].value += x.value; years[y].items.push(x); });
    const pipeline = Object.keys(years).sort().map(function (y) { return years[y]; });
    const noEnd = items.filter(function (x) { return (x.kind === 'award' || x.kind === 'framework') && !x.end; }).length;
    const deadlines = items.filter(function (x) { return x.deadline && x.deadline >= today; }).sort(function (a, b) { return a.deadline < b.deadline ? -1 : 1; });
    const totals = {items: items.length, frameworks: fws.length, awards: items.filter(function (x) { return x.kind === 'award'; }).length, notices: items.filter(function (x) { return x.kind === 'notice'; }).length,
      open: items.filter(function (x) { return x.open; }).length,
      awardedValue: items.filter(function (x) { return x.kind === 'award' && typeof x.value === 'number'; }).reduce(function (t, x) { return t + x.value; }, 0),
      openValue: items.filter(function (x) { return x.open && typeof x.value === 'number'; }).reduce(function (t, x) { return t + x.value; }, 0),
      unvalued: items.filter(function (x) { return typeof x.value !== 'number'; }).length};
    return {items: items, merged: merged, totals: totals, byBuyer: byBuyer, byCategory: byCategory, pipeline: pipeline, noEnd: noEnd, deadlines: deadlines};
  }

  // Every region in the weekly sweep register: frameworks by stage, for comparing areas.
  const REGION_NAMES = {GM: 'Greater Manchester', LIV: 'Liverpool City Region', CHS: 'Cheshire', BIR: 'Birmingham', BRS: 'Bristol', GLA: 'Glasgow', EDI: 'Edinburgh', GLOS: 'Gloucestershire', TEES: 'Teesside', National: 'National'};
  function regionAnalytics(register, stageOf) {
    const st = stageOf || fallbackStage;
    const m = {};
    ((register && register.items) || []).forEach(function (x) {
      const s = st(x);
      (x.regions || []).forEach(function (r) {
        const g = m[r] || (m[r] = {code: r, name: REGION_NAMES[r] || r, count: 0, stages: {}, value: 0, valued: 0});
        g.count++; g.stages[s.key] = (g.stages[s.key] || 0) + 1;
        if (typeof x.value_gbp === 'number') { g.value += x.value_gbp; g.valued++; }
      });
    });
    return Object.keys(m).map(function (k) { const g = m[k]; g.open = (g.stages.tender || 0) + (g.stages.open || 0); g.upcoming = g.stages.forthcoming || 0; g.live = g.stages.live || 0; g.other = g.count - g.open - g.upcoming - g.live; return g; })
      .sort(function (a, b) { return b.count - a.count; });
  }

  // ---------- outlook (needs window.ForecastModel or require('./forecast-model.js')) ----------
  function outlook(area, FM, F, hpi) {
    if (!FM || !F) return {ok: false, reason: 'Forecasts not loaded.'};
    const l12 = area.prices.area_by_year.rows.find(function (r) { return typeof r.year !== 'number'; });
    const price = FM.priceForecast(F, hpi || {index: {}}, {area: area.forecast_area, type: 'all', start: l12 && l12.all, startLabel: 'Latest 12 months'});
    const councils = area.prices.ons.rows.map(function (r) {
      return {council: r.council, price: FM.priceForecast(F, hpi || {index: {}}, {area: area.forecast_area, type: 'all', start: r.avg_price}), rent: FM.rentForecast(F, {area: area.forecast_area, start: r.rent_2b}), startPrice: r.avg_price, startRent: r.rent_2b};
    });
    return {ok: price.ok, reason: price.reason, price: price, councils: councils};
  }

  // ---------- headline figures for the top of the page ----------
  function headline(area) {
    const p = priceTrend(area), pop = population(area), h = homelessness(area), as = asylum(area), w = waitingList(area), rp = rpStock(area);
    return {median: p.latest12 && p.latest12.all, sales: p.latest12 && p.latest12.n, priceChange: p.all.change, from: p.years[0] && p.years[0].year, to: last(p.years) && last(p.years).year,
      population: pop.total, popChange: pop.change, ta: h.ta, taMissing: h.missing, asylum: as.total, asylumChange: as.change, asylumQuarter: as.quarter,
      waiting: w.total, rpStock: rp.total, rpChange: rp.yearChange, lha2: area.rents.lha.monthly['2'], lha3: area.rents.lha.monthly['3']};
  }

  return {TYPES: TYPES, validate: validate, source: source, councilNames: councilNames, change: change, priceTrend: priceTrend, districts: districts,
    councilMedian: councilMedian, lhaVsMarket: lhaVsMarket, grossYields: grossYields, population: population, homelessness: homelessness, asylum: asylum,
    waitingList: waitingList, rpStock: rpStock, frameworks: frameworks, contractAnalytics: contractAnalytics, regionAnalytics: regionAnalytics, categoryOf: categoryOf, buyerOf: buyerOf, firstDate: firstDate, REGION_NAMES: REGION_NAMES, outlook: outlook, headline: headline, latestYear: latestYear};
});
