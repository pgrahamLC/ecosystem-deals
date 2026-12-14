/* Market Intelligence → Area profiles (#intel/areas/<key>). One page per area from data/market/areas/<key>.json,
   listed in data/market/areas/index.json. Figures come from the area file and assets/area-model.js only; every
   table names its source with the date and a link. Contracts and frameworks read the weekly framework sweep
   register (frameworks.json, Partners site) live and filter it to the area's region code. */
(function () {
  'use strict';
  const LCP = window.LCP, S = LCP.S, AM = window.AreaModel;
  const esc = LCP.esc, money = LCP.money, day = LCP.day, pill = LCP.pill;
  const GAP = '<span class="gapv">Not published</span>';
  const AF = {type: 'all', council: ''};
  const ROWSRC = '<p class="src">Each row links to its own source, with the date it was published.</p>';

  const n0 = function (v) { return v == null || !isFinite(v) ? GAP : Number(v).toLocaleString('en-GB'); };
  const gbp = function (v) { return v == null || !isFinite(v) ? GAP : '£' + Math.round(v).toLocaleString('en-GB'); };
  const gbp2 = function (v) { return v == null || !isFinite(v) ? GAP : '£' + (Math.round(v) === v ? v.toLocaleString('en-GB') : v.toFixed(2)); };
  const pc = function (v, dp) { return v == null || !isFinite(v) ? GAP : (v * 100).toFixed(dp == null ? 1 : dp) + '%'; };
  const chg = function (v) { if (v == null || !isFinite(v)) return '<span class="gapv">n/a</span>'; const s = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(1) + '%'; return '<span class="' + (v > 0 ? 'up' : v < 0 ? 'down' : '') + '">' + s + '</span>'; };
  const link = function (url, text) { return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + ' ↗</a>' : esc(text); };
  function dated(s) { return s.published ? 'published ' + day(s.published) : 'retrieved ' + day(s.retrieved); }
  function src(area, id, extra) {
    const s = AM.source(area, id);
    if (!s) return '<p class="src">Source not recorded.</p>';
    return '<p class="src">Source: ' + link(s.page || s.url, s.publisher + ', ' + s.title) + ' · ' + esc(s.period) + ' · ' + dated(s) + (s.page && s.url !== s.page ? ' · ' + link(s.url, 'data file') : '') + (extra ? ' · ' + extra : '') + '</p>';
  }
  function card(title, note, body, area, srcId, extra) {
    return '<div class="card area-card"><div class="card-h"><h2>' + title + '</h2>' + (note ? '<span class="note">' + note + '</span>' : '') + '</div>' + body + (srcId ? src(area, srcId, extra) : '') + '</div>';
  }
  function table(head, rows, cls) {
    return '<div class="tw" style="border:0"><table class="tight ' + (cls || '') + '"><thead><tr>' + head.map(function (h) { return '<th' + (h.n ? ' class="n"' : '') + '>' + h.t + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  const H = function (t) { return {t: t}; }, N = function (t) { return {t: t, n: true}; };
  // A block the area's nation does not publish on this basis (for example Land Registry or MHCLG tables in Scotland).
  function na(title, block) { return card(title, 'Not available', '<p class="gapv">' + esc(block.not_applicable) + '</p><p class="src">Listed under Gaps and sources.</p>', null, null); }
  const isNa = function (b) { return !!(b && b.not_applicable && !(b.rows || []).length); };
  const td = function (v) { return '<td class="n">' + v + '</td>'; };

  // Line chart of yearly medians (one line per series). Plain SVG, no library.
  function lines(series, opt) {
    const W = opt.width || 640, Ht = 220, L = 58, R = 90, T = 12, B = 28;
    const pts = series.flatMap(function (s) { return s.points.filter(function (p) { return p.v != null; }); });
    if (!pts.length) return '';
    const xs = Array.from(new Set(pts.map(function (p) { return p.x; }))).sort();
    let lo = Math.min.apply(null, pts.map(function (p) { return p.v; })), hi = Math.max.apply(null, pts.map(function (p) { return p.v; }));
    const pad = (hi - lo) * 0.1 || hi * 0.1; lo = Math.max(0, lo - pad); hi += pad;
    const X = function (x) { return L + (xs.indexOf(x) / Math.max(1, xs.length - 1)) * (W - L - R); }, Y = function (v) { return T + (1 - (v - lo) / (hi - lo)) * (Ht - T - B); };
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(function (f) { return lo + f * (hi - lo); });
    const colours = ['#021726', '#4A7FA7', '#9DC8ED', '#B07A1F', '#5E8C61'];
    return '<svg class="aline" viewBox="0 0 ' + W + ' ' + Ht + '" role="img" aria-label="' + esc(opt.label || 'Chart') + '">'
      + ticks.map(function (v) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#E3E8EE"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" font-size="11" fill="#5B6B7B">£' + Math.round(v / 1000) + 'k</text>'; }).join('')
      + xs.map(function (x) { return '<text x="' + X(x) + '" y="' + (Ht - 8) + '" text-anchor="middle" font-size="11" fill="#5B6B7B">' + esc(x) + '</text>'; }).join('')
      + series.map(function (s, i) {
        const p = s.points.filter(function (q) { return q.v != null; });
        const c = colours[i % colours.length], lastP = p[p.length - 1];
        return '<polyline fill="none" stroke="' + c + '" stroke-width="2" points="' + p.map(function (q) { return X(q.x) + ',' + Y(q.v); }).join(' ') + '"/>'
          + p.map(function (q) { return '<circle cx="' + X(q.x) + '" cy="' + Y(q.v) + '" r="3" fill="' + c + '"><title>' + esc(s.name + ' ' + q.x + ': £' + Math.round(q.v).toLocaleString('en-GB')) + '</title></circle>'; }).join('')
          + (lastP ? '<text x="' + (X(lastP.x) + 8) + '" y="' + (Y(lastP.v) + 4) + '" font-size="11" fill="' + c + '" font-weight="600">' + esc(s.name) + '</text>' : '');
      }).join('') + '</svg>';
  }

  // ---------- data loading ----------
  function load(key) {
    if (!S.areas && !S.areasLoading) {
      S.areasLoading = true;
      LCP.getJson('../data/market/areas/index.json').then(function (x) { S.areas = x; }).catch(function () { S.areas = {missing: true}; }).then(function () { if (/^#intel\/areas/.test(location.hash)) LCP.route(); });
    }
    if (!S.areas || S.areas.missing) return null;
    const meta = S.areas.areas.find(function (a) { return a.key === key; }) || S.areas.areas[0];
    S.areaFiles = S.areaFiles || {};
    if (meta && !S.areaFiles[meta.key]) {
      S.areaFiles[meta.key] = {loading: true};
      LCP.getJson('../data/market/areas/' + meta.file).then(function (x) { S.areaFiles[meta.key] = x; }).catch(function () { S.areaFiles[meta.key] = {missing: true}; }).then(function () { if (/^#intel\/areas/.test(location.hash)) LCP.route(); });
    }
    return {meta: meta, area: meta && S.areaFiles[meta.key]};
  }

  // ---------- sections ----------
  function headline(a) {
    const h = AM.headline(a), ta = h.ta;
    return '<div class="kpis">'
      + LCP.kpi('Median sold price', gbp(h.median), n0(h.sales) + ' sales, latest 12 months', 'lead')
      + LCP.kpi(h.from ? 'Median change ' + h.from + ' to ' + h.to : 'Median change', chg(h.priceChange), h.from ? 'All types, Land Registry' : 'No Land Registry data for this area')
      + LCP.kpi('LHA 2 · 3 bed', '£' + h.lha2 + ' · £' + h.lha3, 'A month, ' + esc(a.brma) + ' BRMA, frozen')
      + LCP.kpi('Households in TA', n0(ta.total), ta.reported + ' of ' + ta.of + ' councils reported, ' + esc(a.demand.homelessness.ta_date))
      + LCP.kpi('Asylum seekers supported', n0(h.asylum), chg(h.asylumChange) + ' on a year, ' + esc(h.asylumQuarter))
      + LCP.kpi('Housing register', n0(h.waiting), 'Households, ' + esc(a.demand.waiting_list.date))
      + '</div>';
  }

  function pricesSection(a) {
    const ons = a.prices.ons.rows;
    const onsCard = card('Average price and twelve-month change by council', 'ONS UK House Price Index', table([H('Council'), N('Average'), N('12 months'), N('Detached'), N('Semi'), N('Terraced'), N('Flat')],
      ons.map(function (r) { return '<tr><td><b>' + esc(r.council) + '</b></td>' + td(gbp(r.avg_price)) + td(chg(r.price_change_12m)) + td(gbp(r.D)) + td(gbp(r.S)) + td(gbp(r.T)) + td(gbp(r.F)) + '</tr>'; })), a, 'ons_local');
    if (isNa(a.prices.area_by_year)) return na('Sold prices by property type', a.prices.area_by_year) + onsCard;
    const t = AM.priceTrend(a, AF.council || null);
    const series = AM.TYPES.map(function (ty, i) { return {name: ty[1], points: t.byType[i].series.map(function (p) { return {x: String(p.year), v: p.n >= 10 ? p.median : null}; })}; });
    const typeRows = t.byType.map(function (b) {
      return '<tr><td><b>' + b.label + '</b></td>' + b.series.map(function (p) { return td(p.n >= 10 ? gbp(p.median) : GAP); }).join('') + td(b.latest12 && b.latest12.n >= 10 ? gbp(b.latest12.median) : GAP) + td(b.latest12 ? n0(b.latest12.n) : GAP) + td(chg(b.change)) + '</tr>';
    }).concat(['<tr class="tot"><td><b>All types</b></td>' + t.all.series.map(function (p) { return td(gbp(p.median)); }).join('') + td(gbp(t.latest12 && t.latest12.all)) + td(n0(t.latest12 && t.latest12.n)) + td(chg(t.all.change)) + '</tr>']);
    const councils = AM.councilNames(a);
    const sel = '<div class="filters"><select data-af="council"><option value="">All ' + councils.length + ' councils</option>' + councils.map(function (c) { return '<option' + (AF.council === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></div>';
    const trend = card('Sold prices by property type', (AF.council || a.name) + ' · median, standard sales', sel + lines(series, {label: 'Median sold price by type'})
      + table([H('Type')].concat(t.years.map(function (y) { return N(String(y.year)); })).concat([N('Latest 12m'), N('Sales'), N(t.years[0].year + '–' + t.years[t.years.length - 1].year)]), typeRows), a, 'ppd', 'medians shown where 10 or more sales');

    const ty = AF.type;
    const ds = AM.districts(a, ty).filter(function (d) { return !AF.council || d.council === AF.council; });
    const dsel = '<div class="filters"><select data-af="type"><option value="all"' + (ty === 'all' ? ' selected' : '') + '>All types</option>' + AM.TYPES.map(function (x) { return '<option value="' + x[0] + '"' + (ty === x[0] ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></div>';
    const P = a.prices.districts;
    const dCard = card('Sold prices by postcode district', esc(P.latest) + ' against ' + esc(P.prior), dsel + table([H('District'), H('Council'), N('Median, latest 12m'), N('Sales'), N('Median, prior 12m'), N('Sales'), N('Change')],
      ds.map(function (d) { return '<tr><td><b>' + esc(d.district) + '</b></td><td>' + esc(d.council) + (d.others.length ? '<div class="sub">Also ' + esc(d.others.join(', ')) + '</div>' : '') + '</td>' + td(d.thin ? GAP : gbp(d.median)) + td(n0(d.n)) + td(d.priorN >= 10 ? gbp(d.prior) : GAP) + td(n0(d.priorN)) + td(chg(d.change)) + '</tr>'; })) + '<p class="src">' + esc(P.note) + '</p>', a, 'ppd', 'one query per district, e.g. ' + link(a.sources.ppd.query.replace('{district}', (P.rows[0] || {district: ''}).district), (P.rows[0] || {district: ''}).district));

    return trend + onsCard + dCard;
  }

  function rentsSection(a) {
    const lv = AM.lhaVsMarket(a), L = a.rents.lha;
    const lhaCard = card('Local Housing Allowance by bedroom size', esc(a.brma) + ' BRMA · a month', table([H('Category'), N('Monthly'), N('Weekly equivalent')],
      [['Shared accommodation', 'shared'], ['1 bed', '1'], ['2 bed', '2'], ['3 bed', '3'], ['4 bed', '4']].map(function (x) { return '<tr><td><b>' + x[0] + '</b></td>' + td(gbp2(L.monthly[x[1]])) + td('£' + (L.monthly[x[1]] * 12 / 52).toFixed(2)) + '</tr>'; }))
      + (L.other_brmas && L.other_brmas.length ? '<h3 class="area-h3">Other BRMAs in ' + esc(a.name) + '</h3>' + table([H('BRMA'), N('Shared'), N('1 bed'), N('2 bed'), N('3 bed'), N('4 bed')],
        L.other_brmas.map(function (b) { return '<tr><td><b>' + esc(b.brma) + '</b></td>' + ['shared', '1', '2', '3', '4'].map(function (k) { return td(gbp2(b.monthly[k])); }).join('') + '</tr>'; })) + '<p class="src">' + esc(L.note || '') + '</p>' : '')
      + '<p class="src">' + esc(L.frozen) + ': ' + link(AM.source(a, L.freeze_source).url, 'DWP, ' + AM.source(a, L.freeze_source).title) + '.</p>', a, 'lha');
    const onsCard = card('Private rents against LHA', 'ONS Price Index of Private Rents · a month', table([H('Council'), N('Average'), N('12 months'), N('1 bed'), N('2 bed'), N('3 bed'), N('4+ bed'), N('LHA as % of market, 2 · 3 bed, ' + esc(a.brma) + ' BRMA')],
      a.prices.ons.rows.map(function (r, i) { const b = lv[i].beds; return '<tr><td><b>' + esc(r.council) + '</b></td>' + td(gbp(r.avg_rent)) + td(chg(r.rent_change_12m)) + td(gbp(r.rent_1b)) + td(gbp(r.rent_2b)) + td(gbp(r.rent_3b)) + td(gbp(r.rent_4b)) + td(pc(b[1].ratio, 0) + ' · ' + pc(b[2].ratio, 0)) + '</tr>'; })), a, 'ons_local');
    const ls = a.rents.listings;
    const lsCard = !ls.rows.length ? card('Asking rents by postcode district', 'Not on file', '<p class="gapv">' + esc(ls.note || 'Not read for this area yet.') + '</p><p class="src">Listed under Gaps and sources.</p>', a, null) : card('Asking rents by postcode district', 'Listings, average a month', table([H('District'), N('Listings'), N('1 bed'), N('2 bed'), N('3 bed'), N('4 bed'), H('Data date')],
      ls.rows.map(function (r) { return '<tr><td><b>' + link(r.url, r.district) + '</b></td>' + (r.listings == null ? '<td colspan="5" class="n"><span class="gapv">' + esc(r.note) + '</span></td><td></td>' : td(n0(r.listings)) + td(gbp(r.b1)) + td(gbp(r.b2)) + td(gbp(r.b3)) + td(gbp(r.b4)) + '<td>' + esc(r.data_date) + '</td>') + '</tr>'; })) + '<p class="src">' + esc(ls.note) + '</p>', a, 'listings');
    return lhaCard + onsCard + lsCard;
  }

  function yieldsSection(a) {
    const g = AM.grossYields(a);
    const derived = card('Indicative gross yields by council', 'Rent × 12 over Land Registry median, latest 12 months', table([H('Council'), N('Terraced median'), N('3 bed at market rent'), N('3 bed at LHA'), N('Flat median'), N('1 bed at market rent'), N('1 bed at LHA')],
      g.map(function (r) { return '<tr><td><b>' + esc(r.council) + '</b></td>' + td(gbp(r.terraced)) + td(pc(r.terracedMarket)) + td(pc(r.terracedLha)) + td(gbp(r.flat)) + td(pc(r.flatMarket)) + td(pc(r.flatLha)) + '</tr>'; }))
      + '<p class="src">Arithmetic on the ONS rents, LHA rates and Land Registry medians above. Gross, before costs; an average rent on a median price, not a valuation of any home.</p>', a, null);
    const ev = a.yields.evidence.rows;
    const evCard = card('Published yield evidence', 'Regional and comparable transactions', table([H('Source'), H('Asset or metric'), H('Yield'), H('Basis'), H('Published')],
      ev.map(function (r) { return '<tr><td><b>' + link(r.url, r.source) + '</b></td><td>' + esc(r.metric) + '</td><td>' + esc(r.value) + '</td><td>' + esc(r.basis) + '</td><td>' + esc(r.published) + '</td></tr>'; })) + ROWSRC, a, null);
    return derived + evCard;
  }

  function demandSection(a) {
    const h = AM.homelessness(a), hs = a.demand.homelessness;
    const naH = isNa(hs) ? na('Homelessness and temporary accommodation', hs) : null;
    const cols = [['Initial assessments', 'assessments'], ['Owed prevention or relief duty', 'owed_duty'], ['Prevention duty', 'prevention'], ['Relief duty', 'relief'], ['Main duty acceptances', 'main_duty_acceptances'],
      ['Households in TA', 'ta_total'], ['TA per 1,000 households', 'ta_per_1000'], ['With children', 'ta_with_children'], ['Children in TA', 'children_in_ta'], ['B&amp;B', 'ta_bnb'], ['Nightly paid, self-contained', 'ta_nightly_paid'],
      ['Hostels', 'ta_hostel'], ['Private sector leased', 'ta_leased_psl'], ['Council or HA stock', 'ta_la_ha'], ['Duty owed on leaving asylum support', 'asylum_support_ended']];
    const hCard = card('Homelessness and temporary accommodation', esc(hs.quarter) + ' · TA at ' + esc(hs.ta_date), table([H('Measure')].concat(h.rows.map(function (r) { return N(esc(r.council)); })).concat(hs.compare.map(function (c) { return N(esc(c.name)); })),
      cols.map(function (c) { return '<tr><td>' + c[0] + '</td>' + h.rows.map(function (r) { return td(r[c[1]] == null ? GAP : n0(r[c[1]])); }).join('') + hs.compare.map(function (x) { return td(x[c[1]] == null ? '' : n0(x[c[1]])); }).join('') + '</tr>'; }))
      + '<p class="src">' + h.rows.filter(function (r) { return r.note; }).map(function (r) { return esc(r.council + ': ' + r.note); }).join(' ') + ' ' + esc(hs.note) + '</p>', a, 'hclic');
    const hBlock = naH || hCard;

    const as = AM.asylum(a), aq = a.demand.asylum;
    const aCard = card('Asylum seekers in receipt of support', esc(aq.quarters[0]) + ' to ' + esc(as.quarter), table([H('Council')].concat(aq.quarters.map(function (q) { return N(esc(q.replace(/^\d+ /, ''))); })).concat([N('Year on year'), N('In contingency')]),
      as.rows.map(function (r) { return '<tr><td><b>' + esc(r.council) + '</b></td>' + r.series.map(function (v) { return td(n0(v)); }).join('') + td(chg(r.change)) + td(n0(r.contingency)) + '</tr>'; })
      ) + '<p class="src">' + (aq.region ? esc(a.name) + ' holds ' + pc(as.shareOfRegion) + ' of people in dispersal accommodation in ' + esc(aq.region.name) + ' at ' + esc(as.quarter) + '. ' : '') + esc(aq.note) + '</p>', a, 'asylum');

    const w = a.demand.waiting_list;
    const wCard = isNa(w) ? na('Housing register', w) : card('Housing register', 'Households at ' + esc(w.date), table([H('Council'), N('Households'), N('1 bed'), N('2 bed'), N('3 bed'), N('4+ bed'), N('With children'), N('Reasonable preference'), N('of which homeless')],
      w.rows.map(function (r) { return '<tr><td><b>' + esc(r.council) + '</b></td>' + ['households', 'b1', 'b2', 'b3', 'b4plus', 'with_children', 'reasonable_preference', 'rp_homeless'].map(function (k) { return td(n0(r[k])); }).join('') + '</tr>'; })), a, 'lahs');

    const pop = AM.population(a), dep = a.demand.deprivation, cl = a.demand.claimant;
    const pCard = card('Population, deprivation and claimants', '', table([H('Council'), N('Population mid-2025'), N('Change since mid-2020'), N('IMD rank of ' + dep.of), N('Share of areas in most deprived 10%'), N('Claimant rate, ' + esc(AM.source(a, 'claimant').period))],
      pop.rows.map(function (r) { const d = dep.rows.find(function (x) { return x.council === r.council; }) || {}, c = cl.rows.find(function (x) { return x.council === r.council; }) || {}; return '<tr><td><b>' + esc(r.council) + '</b></td>' + td(n0(r.now)) + td(chg(r.change)) + td(n0(d.imd_rank_avg_score)) + td(pc(d.share_lsoas_most_deprived_10pc, 0)) + td(pc(c.rate)) + '</tr>'; })
        .concat(['<tr class="tot"><td><b>' + esc(a.name) + '</b></td>' + td(n0(pop.total)) + td(chg(pop.change)) + '<td></td><td></td><td></td></tr>'])
        .concat(cl.compare.map(function (c) { const reg = pop.region && pop.region.name === c.name ? pop.region : null; return '<tr><td>' + esc(c.name) + '</td>' + td(reg ? n0(reg.mid2025) : '') + td(reg ? chg(AM.change(reg.mid2025, reg.mid2020)) : '') + '<td></td><td></td>' + td(pc(c.rate)) + '</tr>'; })))
      + (isNa(dep) ? '<p class="src">' + esc(dep.not_applicable) + '</p>' : src(a, 'iod', 'rank 1 is the most deprived, by average score')) + src(a, 'claimant'), a, 'pop');
    return hBlock + aCard + wCard + pCard;
  }

  function supplySection(a) {
    const rp = AM.rpStock(a), y = rp.years;
    const rpCard = isNa(a.supply.rp_stock) ? na('Registered provider stock', a.supply.rp_stock) : card('Registered provider stock', 'Social rented units owned by private registered providers, 31 March', table([H('Council'), N(String(y[0])), N(String(y[y.length - 2])), N(String(y[y.length - 1])), N('Change on year'), N('Change since ' + y[0]), N('Supported housing ' + y[0] + ' → ' + y[y.length - 1]), N('Average general needs rent a week')],
      rp.rows.map(function (r) { return '<tr><td><b>' + esc(r.council) + '</b></td>' + td(n0(r.first)) + td(n0(r.prev)) + td(n0(r.now)) + td(n0(r.yearChange)) + td(n0(r.longChange)) + td(n0(r.supportedFirst) + ' → ' + n0(r.supportedNow)) + td('£' + r.rent.toFixed(2)) + '</tr>'; })
        .concat(['<tr class="tot"><td><b>' + esc(a.name) + '</b></td><td></td><td></td>' + td(n0(rp.total)) + td(n0(rp.yearChange)) + td(n0(rp.longChange)) + '<td></td><td></td></tr>'])) + '<p class="src">' + esc(a.supply.rp_stock.note) + '</p>', a, 'prp');
    const cs = a.supply.council_stock;
    const csCard = isNa(cs) ? na('Council-owned homes', cs) : card('Council-owned homes', 'At ' + esc(cs.date), table([H('Council'), N('Council-owned in area'), N('HRA stock'), N('HRA new builds'), N('HRA acquisitions'), N('Right to Buy sales'), H('Note')],
      cs.rows.map(function (r) { const z = function (v) { return v == null ? '<span class="gapv">No HRA</span>' : n0(v); }; return '<tr><td><b>' + esc(r.council) + '</b></td>' + td(n0(r.la_owned_in_area)) + td(z(r.hra_stock)) + td(z(r.hra_new_builds)) + td(z(r.hra_acquisitions)) + td(n0(r.rtb_sales)) + '<td>' + esc(r.note) + '</td></tr>'; })), a, 'lahs');
    const pg = a.supply.programmes;
    const pgCard = !pg.length ? card('Council purchase and supply programmes', 'None on file', '<p class="gapv">No council purchase or supply programme has been read for this area yet.</p><p class="src">Listed under Gaps and sources.</p>', a, null) : card('Council purchase and supply programmes', '', '<ul class="list">' + pg.map(function (p) { const s = AM.source(a, p.source); return '<li><div class="main"><b>' + esc(p.council) + ': ' + esc(p.item) + '</b> · ' + esc(p.date) + '<div class="d">' + esc(p.detail) + ' ' + link(p.url || (s && s.url), s ? s.publisher : 'Source') + '</div></div></li>'; }).join('') + '</ul>' + ROWSRC, a, null);
    return rpCard + csCard + pgCard;
  }


  // Horizontal bar list, one hue: the bar is the count, the value column carries the money. Title gives the hover detail.
  function barRows(rows, max) {
    return '<div class="bars">' + rows.map(function (r) {
      const w = max ? Math.max(2, Math.round(r.n / max * 100)) : 0;
      return '<div class="row" title="' + esc(r.tip || '') + '"><span class="lab">' + esc(r.label) + '</span><span class="trk"><span class="fill" style="width:' + w + '%"></span></span><span class="val">' + r.val + '</span></div>';
    }).join('') + '</div>';
  }
  function contractsAnalytics(a) {
    const reg = S.files && S.files.frameworks;
    const E = window.EngineModel;
    const srcLine = '<p class="src">Source: counts and sums of the frameworks, awards and notices listed below, from ' + link(AM.source(a, 'bip').url, 'BIP Tracker') + ' (retrieved ' + day(AM.source(a, 'bip').retrieved) + ') and the ' + link(AM.source(a, a.contracts.frameworks_source).url, 'weekly framework sweep') + '. Values are as published: some are ceilings across all lots and years, and many notices state none.</p>';
    const ca = AM.contractAnalytics(a, reg, LCP.today, E && E.stageOf), T = ca.totals;
    const next = ca.deadlines[0];
    const biggest = ca.items.filter(function (x) { return x.kind === 'award' && typeof x.value === 'number'; }).sort(function (x, y) { return y.value - x.value; })[0];
    const kp = '<div class="kpis">'
      + LCP.kpi('Procurements tracked', n0(T.items), T.frameworks + ' frameworks · ' + T.awards + ' awards · ' + T.notices + ' notices', 'lead')
      + LCP.kpi('Open or upcoming now', n0(T.open), (T.openValue ? money(T.openValue) + ' stated value' : 'No value stated'))
      + LCP.kpi('Awarded value stated', money(T.awardedValue), biggest ? esc(biggest.buyer) + ' ' + money(biggest.value) + ' of it' : '')
      + LCP.kpi('Next deadline', next ? day(next.deadline) : 'None ahead', next ? esc(next.buyer) : 'In the notices on file')
      + LCP.kpi('Ending by 2030', n0(ca.pipeline.filter(function (p) { return p.year <= 2030; }).reduce(function (s, p) { return s + p.count; }, 0)), 'Awards and frameworks to re-procure')
      + LCP.kpi('No value stated', n0(T.unvalued), 'Counted, not valued')
      + '</div>';
    const maxB = Math.max.apply(null, ca.byBuyer.map(function (g) { return g.count; }));
    const buyerTable = table([H('Buyer'), H('Procurements'), N('Frameworks'), N('Awards'), N('Notices'), N('Open now'), N('Stated value'), N('No value')],
      ca.byBuyer.map(function (g) {
        const w = Math.max(2, Math.round(g.count / maxB * 100));
        return '<tr><td><b>' + esc(g.label) + '</b></td><td style="min-width:160px"><div class="bars"><div class="row one" title="' + esc(g.label + ': ' + g.count + ' procurements, ' + g.open + ' open now') + '"><span class="trk"><span class="fill" style="width:' + w + '%"></span></span><span class="val">' + g.count + '</span></div></div></td>'
          + td(n0(g.frameworks)) + td(n0(g.awards)) + td(n0(g.notices)) + td(n0(g.open)) + td(g.valued ? money(g.value) : GAP) + td(n0(g.unvalued)) + '</tr>';
      }));
    const buyerCard = card('By council and buyer', esc(a.name) + ' · frameworks, awards and notices on file', buyerTable
      + (ca.merged.length ? '<p class="src">' + ca.merged.length + ' notices or awards are the same procurement as a framework in the sweep and are counted once, as the framework: ' + esc(ca.merged.map(function (m) { return m.id; }).join(', ')) + '.</p>' : '') + srcLine, a, null);
    const maxC = Math.max.apply(null, ca.byCategory.map(function (g) { return g.count; }));
    const catCard = card('By type of accommodation or service', 'Classified from each title', barRows(ca.byCategory.map(function (g) { return {label: g.label, n: g.count, val: g.count + ' · ' + (g.valued ? money(g.value) : 'no value'), tip: g.label + ': ' + g.count + ' procurements (' + g.frameworks + ' frameworks, ' + g.awards + ' awards, ' + g.notices + ' notices), ' + g.open + ' open now'}; }), maxC) + srcLine, a, null);
    const maxP = Math.max.apply(null, ca.pipeline.map(function (p) { return p.count; }).concat([1]));
    const pipeCard = card('Renewal pipeline', 'Awards and frameworks by year they end', barRows(ca.pipeline.map(function (p) { return {label: String(p.year), n: p.count, val: p.count + ' · ' + (p.value ? money(p.value) : 'no value'), tip: p.items.map(function (x) { return x.title + ' (' + x.buyer + ', ends ' + x.end + ')'; }).join('; ')}; }), maxP)
      + '<p class="src">' + ca.noEnd + ' awards or frameworks state no end date and are not shown.</p>' + srcLine, a, null);
    const dl = ca.deadlines;
    const dlCard = card('Deadlines ahead', dl.length + ' on file', (dl.length ? '<ul class="list">' + dl.map(function (x) { return '<li><div class="main"><b>' + day(x.deadline) + '</b> · ' + (x.url ? link(x.url, x.title) : esc(x.title)) + '<div class="d">' + esc(x.buyer) + ' · ' + esc(x.categoryLabel) + (typeof x.value === 'number' ? ' · ' + money(x.value) : '') + '</div></div></li>'; }).join('') + '</ul>' : '<p class="gapv">No deadline ahead in the notices on file.</p>') + srcLine, a, null);
    const ra = AM.regionAnalytics(reg, E && E.stageOf), maxR = Math.max.apply(null, ra.map(function (g) { return g.count; }).concat([1]));
    const regCard = card('Frameworks by area, all regions', '<a href="#intel/contracts">All regions: Contracts and tenders</a> · weekly sweep register' + (reg && reg.updated ? ' · updated ' + day(reg.updated) : ''), (ra.length ? table([H('Area'), H('Frameworks'), N('Open now'), N('Upcoming'), N('Live, closed to new'), N('Closed or unknown'), N('Stated value')],
      ra.map(function (g) { const w = Math.max(2, Math.round(g.count / maxR * 100)); const me = g.code === a.contracts.frameworks_region; return '<tr' + (me ? ' class="me"' : '') + '><td><b>' + esc(g.name) + '</b>' + (me ? ' ' + pill('neutral', 'This area', true) : '') + '</td><td style="min-width:160px"><div class="bars"><div class="row one" title="' + esc(g.name + ': ' + g.count + ' frameworks') + '"><span class="trk"><span class="fill" style="width:' + w + '%"></span></span><span class="val">' + g.count + '</span></div></div></td>' + td(n0(g.open)) + td(n0(g.upcoming)) + td(n0(g.live)) + td(n0(g.other)) + td(g.valued ? money(g.value) : GAP) + '</tr>'; })) : '<p class="gapv">The framework register did not load.</p>') + '<p class="src">Source: ' + link(AM.source(a, a.contracts.frameworks_source).url, 'frameworks.json, weekly framework sweep') + ', read live. Values are as published and many frameworks state none.</p>', a, null);
    return kp + buyerCard + '<div class="grid g2">' + catCard + pipeCard + '</div>' + dlCard + regCard;
  }

  function contractsSection(a) {
    const fw = AM.frameworks(a, S.files && S.files.frameworks), reg = S.files && S.files.frameworks;
    const fs = AM.source(a, a.contracts.frameworks_source);
    const fwBody = fw.length ? table([H('Framework'), H('Buyer'), H('Route'), H('Status')], fw.map(function (x) { return '<tr><td><b>' + esc(x.name) + '</b><div class="sub">' + esc(x.accom_type || '') + '</div></td><td>' + esc(x.buyer || '') + '</td><td>' + esc(x.route || '') + '</td><td>' + esc(String(x.status || '').slice(0, 220)) + '</td></tr>'; }))
      : '<p class="gapv">The framework register did not load, or holds nothing for this area.</p>';
    const fwCard = card('Frameworks from the weekly sweep', fw.length + ' tagged ' + esc(a.contracts.frameworks_region) + (reg && reg.updated ? ' · register updated ' + day(reg.updated) : ''),
      fwBody + '<p class="src">Source: ' + link(fs.url, 'frameworks.json, ' + fs.title) + ', read live. The weekly sweep keeps it current; this page does not copy it.</p>', a, null);
    const aw = a.contracts.awards.rows;
    const awCard = card('Council and Home Office contract awards', aw.length + ' awards', table([H('ID'), H('Title'), H('Buyer'), H('Supplier'), N('Value'), H('Published'), H('Ends')],
      aw.map(function (r) { return '<tr><td>' + link(r.url, r.id) + '</td><td><b>' + esc(r.title) + '</b></td><td>' + esc(r.buyer) + '</td><td>' + esc(r.supplier) + '</td>' + td(r.value == null ? 'Not stated' : money(r.value)) + '<td>' + esc(r.published) + '</td><td>' + esc(r.end) + '</td></tr>'; })), a, 'bip');
    const nt = a.contracts.notices.rows;
    const ntCard = card('Upcoming and open tenders', nt.length + ' notices', table([H('ID'), H('Title'), H('Buyer'), H('Stage'), N('Value'), H('Published'), H('Deadline'), H('Contract')],
      nt.map(function (r) { return '<tr><td>' + link(r.url, r.id) + '</td><td><b>' + esc(r.title) + '</b></td><td>' + esc(r.buyer) + '</td><td>' + esc(r.stage) + '</td>' + td(r.value == null ? 'Not stated' : money(r.value)) + '<td>' + esc(r.published) + '</td><td>' + esc(r.deadline) + '</td><td>' + esc(r.contract || '') + '</td></tr>'; })), a, 'bip');
    const ev = a.contracts.evidence.rows;
    const evCard = !ev.length ? card('Council papers on temporary accommodation', 'None on file', '<p class="gapv">No council committee paper has been read for this area yet.</p><p class="src">Listed under Gaps and sources.</p>', a, null) : card('Council papers on temporary accommodation', '', table([H('Council'), H('Document'), H('Date'), H('Key figures')],
      ev.map(function (r) { return '<tr><td><b>' + esc(r.council) + '</b></td><td>' + link(r.url, r.document) + '</td><td>' + esc(r.date) + '</td><td>' + esc(r.detail) + '</td></tr>'; })) + ROWSRC, a, null);
    return contractsAnalytics(a) + '<h3 class="area-h3">Frameworks, tenders and awards</h3>' + fwCard + ntCard + awCard + evCard;
  }

  function outlookSection(a) {
    const d = LCP.outlookData && LCP.outlookData();
    if (!d) return card('Price and rent outlook to 2031', 'Estimate', '<p class="gapv src">Loading published forecasts.</p>', a, null);
    if (d.missing) return card('Price and rent outlook to 2031', 'Estimate', '<p class="gapv src">The forecast file could not be loaded.</p>', a, null);
    const o = AM.outlook(a, window.ForecastModel, d.F, d.hpi);
    if (!o.ok) return card('Price and rent outlook to 2031', 'Estimate', '<p class="gapv">' + esc(o.reason) + '</p>', a, null);
    const H5 = d.F.horizon[d.F.horizon.length - 1];
    const rows = o.councils.map(function (c) {
      const p = c.price, r = c.rent;
      return '<tr><td><b>' + esc(c.council) + '</b></td>' + td(gbp(c.startPrice)) + td(p.ok ? gbp(p.low[4]) : GAP) + td(p.ok ? '<b>' + gbp(p.base[4]) + '</b>' : GAP) + td(p.ok ? gbp(p.high[4]) : GAP) + td(gbp(c.startRent)) + td(r.ok ? gbp(r.base[4]) : GAP) + '</tr>';
    });
    const p = o.price;
    const body = '<div class="alert warn">Estimates from published third-party forecasts. Not verified data, not IC-approved, and not used in any underwriting.</div>'
      + '<p style="margin:0 0 10px">' + esc(a.name) + ' median ' + gbp(p.start) + ' (latest 12 months) to ' + gbp(p.base[4]) + ' in ' + H5 + ' on the base case, ' + chg(p.cumulative.base) + ' (range ' + chg(p.cumulative.low) + ' to ' + chg(p.cumulative.high) + '). Region: ' + esc(p.region) + '.</p>'
      + table([H('Council'), N('ONS average now'), N(H5 + ' low'), N(H5 + ' base'), N(H5 + ' high'), N('ONS 2 bed rent now'), N(H5 + ' rent base')], rows)
      + '<p class="src">Forecasts used: ' + p.sources.map(function (s) { return link(s.url, s.name) + ' (' + day(s.published) + ', ' + esc(s.basis) + ')'; }).join(', ') + '. ' + esc(p.band) + ' Rents use UK forecasts: none of the houses publishes a ' + esc(p.region) + ' rent forecast.</p>';
    return card('Price and rent outlook to ' + H5, 'Estimate · ' + esc(p.region), body, a, null);
  }

  function gapsSection(a) {
    return card('Not public or not yet found', a.gaps.length + ' items', table([H('Item'), H('Status')], a.gaps.map(function (g) { return '<tr><td><b>' + esc(g.item) + '</b></td><td>' + esc(g.status) + '</td></tr>'; })) + '<p class="src">Checked against the sources listed below, as at ' + day(a.updated) + '.</p>', a, null);
  }

  function sourcesSection(a) {
    const ids = Object.keys(a.sources);
    return card('Sources', ids.length + ' sources · area file updated ' + day(a.updated), table([H('Source'), H('Publisher'), H('Period'), H('Date')],
      ids.map(function (id) { const s = a.sources[id]; return '<tr><td>' + link(s.page || s.url, s.title) + '</td><td>' + esc(s.publisher) + '</td><td>' + esc(s.period) + '</td><td>' + dated(s) + '</td></tr>'; })) + ROWSRC, a, null);
  }

  const SECTIONS = [['prices', 'Sold prices'], ['rents', 'Rents and LHA'], ['yields', 'Yields'], ['demand', 'Demand'], ['supply', 'Supply'], ['contracts', 'Contracts and tenders'], ['outlook', 'Outlook'], ['gaps', 'Gaps and sources']];

  LCP.areasTab = function (args) {
    const l = load(args[1]);
    if (!l) return S.areas && S.areas.missing ? '<div class="alert">The area index (data/market/areas/index.json) could not be loaded.</div>' : '<div class="card"><p class="gapv">Loading area profiles.</p></div>';
    if (!l.meta) return '<div class="alert info">No area profiles are on file yet.</div>';
    const a = l.area;
    if (!a || a.loading) return '<div class="card"><p class="gapv">Loading ' + esc(l.meta.name) + '.</p></div>';
    if (a.missing) return '<div class="alert">The ' + esc(l.meta.name) + ' area file could not be loaded. No figures are shown.</div>';
    const problems = AM.validate(a);
    if (problems.length) return '<div class="alert"><b>The ' + esc(a.name) + ' area file failed its checks.</b> ' + esc(problems.slice(0, 5).join(' ')) + '</div>';
    const sec = SECTIONS.some(function (s) { return s[0] === args[2]; }) ? args[2] : 'prices';
    const body = {prices: pricesSection, rents: rentsSection, yields: yieldsSection, demand: demandSection, supply: supplySection, contracts: contractsSection, outlook: outlookSection,
      gaps: function (x) { return gapsSection(x) + sourcesSection(x); }}[sec](a);
    return '<div class="area-top"><div><h2 class="area-name">' + esc(a.name) + '</h2><div class="sub">' + esc(a.councils.map(function (c) { return c.name; }).join(', ')) + ' · ' + esc(a.region) + ' · ' + esc(a.postcode_area) + ' postcode area</div></div>'
      + '<select data-area-pick>' + S.areas.areas.map(function (m) { return '<option value="' + esc(m.key) + '"' + (m.key === l.meta.key ? ' selected' : '') + '>' + esc(m.name) + '</option>'; }).join('') + '</select></div>'
      + headline(a)
      + '<nav class="subtabs">' + SECTIONS.map(function (s) { return '<a href="#intel/areas/' + esc(l.meta.key) + '/' + s[0] + '"' + (s[0] === sec ? ' class="on"' : '') + '>' + s[1] + '</a>'; }).join('') + '</nav>'
      + body;
  };
  LCP.areasAfter = function (args) {
    document.querySelectorAll('[data-af]').forEach(function (s) { s.onchange = function () { AF[s.dataset.af] = s.value; LCP.route(); }; });
    const pick = document.querySelector('[data-area-pick]');
    if (pick) pick.onchange = function () { LCP.go('#intel/areas/' + encodeURIComponent(pick.value) + '/' + (args[2] || 'prices')); };
  };
})();
