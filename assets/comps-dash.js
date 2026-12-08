/* Comps dashboard: the answer first. One question ("what do homes sell for here?"), a place and type picker,
   headline figures, the price trend, and a ranking of districts you can click into. Everything is drawn from the
   Land Registry summary that assets/comps.js loads (window.lcComps). The year-by-year table, individual sales and
   yield evidence stay below, folded, as the table view of the same data. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  const HUE = '#1d4e89', INK = '#021726', MUT = '#5b6472', GRID = '#e6ebf1';
  const PLACE = {Manchester: 'Greater Manchester'};
  const TYPES = [['all', 'All homes'], ['F', 'Flats'], ['T', 'Terraced'], ['S', 'Semi-detached'], ['D', 'Detached']];
  const SORTS = [['cheap', 'Cheapest'], ['dear', 'Dearest'], ['rise', 'Rising fastest'], ['busy', 'Most sales']];
  const ui = {sort: 'cheap', all: false, miss: ''};

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function money(v) { return v == null || !isFinite(v) ? '—' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function k(v) { if (v == null || !isFinite(v)) return '—'; return v >= 1e6 ? '£' + (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm' : '£' + Math.round(v / 1000) + 'k'; }
  function num(v) { return Number(v || 0).toLocaleString('en-GB'); }
  function change(v) { if (v == null || !isFinite(v)) return '—'; const p = Math.round(v * 1000) / 10; return (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '') + Math.abs(p).toFixed(1) + '%'; }
  function name(city) { return PLACE[city] || city; }

  function C() { return window.lcComps; }
  // The years map for the current cut, and for any other area at a given level.
  function yearsFor(level, area) {
    const p = C().place();
    if (!p) return null;
    return level === 'la' ? p.local_authority : level === 'district' ? p.postcode_districts[area] : p.postcode_sectors[area];
  }
  function stat(years, y, type) { const s = years && years[y] && years[y][type]; return s && s.median != null ? s : null; }
  // The latest year is still filling up (registration lag), so the headline uses the last complete year.
  function calendar() {
    const p = C().place(), sum = C().state.summary;
    const all = Object.keys((p && p.local_authority) || {}).sort();
    const partial = String(sum && sum.retrieved || '').slice(0, 4);
    const full = all.filter(function (y) { return y < partial; });
    return {all: all, partial: all.indexOf(partial) >= 0 ? partial : '', full: full.length ? full[full.length - 1] : all[all.length - 1], first: all[0]};
  }
  function areaLabel() {
    const s = C().state;
    return s.level === 'la' ? name(s.city) : s.area;
  }

  // ---------- pieces ----------
  function chips(list, on, attr) {
    return list.map(function (x) { return '<button type="button" class="cx-chip' + (x[0] === on ? ' on' : '') + '" ' + attr + '="' + esc(x[0]) + '" aria-pressed="' + (x[0] === on) + '">' + esc(x[1]) + '</button>'; }).join('');
  }
  function crumb() {
    const s = C().state, parts = ['<button type="button" class="cx-crumb-b" data-up="la">' + esc(name(s.city)) + '</button>'];
    if (s.level !== 'la') {
      const district = s.level === 'sector' ? s.area.split(' ')[0] : s.area;
      const p = C().place();
      if (p && p.postcode_districts[district]) parts.push(s.level === 'district' ? '<b>' + esc(district) + '</b>' : '<button type="button" class="cx-crumb-b" data-up="district" data-area="' + esc(district) + '">' + esc(district) + '</button>');
      if (s.level === 'sector') parts.push('<b>' + esc(s.area) + '</b>');
    }
    return s.level === 'la' ? '' : '<nav class="cx-crumb" aria-label="Where you are">' + parts.join('<span aria-hidden="true">›</span>') + '</nav>';
  }
  function tiles(years, cal, type) {
    const now = stat(years, cal.full, type), prev = stat(years, String(+cal.full - 1), type), first = stat(years, cal.first, type), part = cal.partial ? stat(years, cal.partial, type) : null;
    const raw = years && years[cal.full] && years[cal.full][type];
    const tile = function (label, value, sub) { return '<div class="cx-tile"><span>' + label + '</span><b>' + value + '</b>' + (sub ? '<small>' + sub + '</small>' : '') + '</div>'; };
    if (!now) return '<div class="cx-tiles">' + tile('Median sold price, ' + cal.full, 'Not shown', raw && raw.n ? 'Only ' + raw.n + ' sale' + (raw.n === 1 ? '' : 's') + '. A median needs 5.' : 'No sales of this type in ' + cal.full + '.') + '</div>';
    const ppsf = perSqft(type);
    return '<div class="cx-tiles">'
      + tile('Median sold price, ' + cal.full, '<span class="cx-hero">' + money(now.median) + '</span>', part ? cal.partial + ' so far: ' + money(part.median) + ' from ' + num(part.n) + ' sales' : '')
      + tile('Change on ' + (+cal.full - 1), prev ? change(now.median / prev.median - 1) : '—', prev ? 'from ' + money(prev.median) : 'no median that year')
      + tile('Since ' + cal.first, first && cal.first !== cal.full ? change(now.median / first.median - 1) : '—', first ? 'from ' + money(first.median) : '')
      + tile('Middle half of sales', now.p25 != null ? k(now.p25) + ' to ' + k(now.p75) : '—', 'a quarter sold below, a quarter above')
      + tile('Sales in ' + cal.full, num(now.n), now.thin ? 'thin sample: under 20' : '')
      + (ppsf ? tile('£ per sq ft', '£' + Math.round(ppsf.v), ppsf.note) : '')
      + '</div>';
  }
  let sqft = null;
  function perSqft(type) {
    const s = C().state;
    if (s.level !== 'la' || !sqft || !sqft.areas || !sqft.areas[s.city]) return null;
    const a = sqft.areas[s.city], pick = type === 'all' ? a.all : type === 'F' ? a.flats : a.houses;
    if (!pick || pick.median_gbp_per_sqft == null) return null;
    return {v: pick.median_gbp_per_sqft, note: (type === 'all' ? 'all homes' : type === 'F' ? 'flats' : 'houses') + ', ' + num(pick.n) + ' sales matched to a floor area'};
  }

  // Median by year, with the middle half of sales as a soft band. One series, so no legend: the title names it.
  function trend(years, cal, type) {
    const pts = cal.all.map(function (y) { const s = stat(years, y, type); return s ? {y: y, m: s.median, lo: s.p25, hi: s.p75, n: s.n, partial: y === cal.partial} : null; }).filter(Boolean);
    if (pts.length < 2) return '<div class="cx-card"><h2>Price by year</h2><p class="cx-note">Not enough years with 5 or more sales to draw a trend for this cut.</p></div>';
    // Drawn at the width it will be shown, so the labels stay readable on a phone.
    const host = document.getElementById('cx_root'), wide = !host || host.clientWidth >= 940;
    const W = wide ? 720 : Math.max(320, Math.min(720, (host.clientWidth || 720) - 38)), narrow = W < 520;
    const H = narrow ? 240 : 280, L = narrow ? 46 : 54, R = narrow ? 88 : 86, T = 16, B = 34;
    const top = Math.max.apply(null, pts.map(function (p) { return p.hi || p.m; }));
    const bottom = Math.min.apply(null, pts.map(function (p) { return p.lo || p.m; }));
    const step = [5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000, 1000000].find(function (s) { return (top - bottom) / s <= 4.5; }) || 2000000;
    const max = Math.ceil(top / step) * step;
    const low = Math.min.apply(null, pts.map(function (p) { return p.lo || p.m; }));
    const min = Math.max(0, Math.floor(low / step) * step - (low % step < step * 0.15 ? step : 0));
    const x = function (i) { return L + (W - L - R) * (pts.length === 1 ? 0.5 : i / (pts.length - 1)); };
    const y = function (v) { return T + (H - T - B) * (1 - (v - min) / (max - min)); };
    let grid = '';
    for (let v = min; v <= max + 1; v += step) grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + GRID + '" stroke-width="1"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="cx-ax">' + (v === 0 ? '£0' : k(v)) + '</text>';
    const full = pts.filter(function (p) { return !p.partial; }), last = pts[pts.length - 1], lastFull = full[full.length - 1];
    const band = pts.every(function (p) { return p.lo != null && p.hi != null; }) ? '<path d="M' + pts.map(function (p, i) { return x(i) + ' ' + y(p.hi); }).join(' L') + ' L' + pts.slice().reverse().map(function (p, i) { return x(pts.length - 1 - i) + ' ' + y(p.lo); }).join(' L') + ' Z" fill="' + HUE + '" opacity="0.10"/>' : '';
    const line = '<path d="M' + full.map(function (p) { return x(pts.indexOf(p)) + ' ' + y(p.m); }).join(' L') + '" fill="none" stroke="' + HUE + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    // The current year is still filling up: a lighter segment and a hollow dot, labelled "so far".
    const tail = last.partial && lastFull ? '<path d="M' + x(pts.indexOf(lastFull)) + ' ' + y(lastFull.m) + ' L' + x(pts.length - 1) + ' ' + y(last.m) + '" fill="none" stroke="' + HUE + '" stroke-width="2" opacity="0.45" stroke-linecap="round"/><circle cx="' + x(pts.length - 1) + '" cy="' + y(last.m) + '" r="4.5" fill="#fff" stroke="' + HUE + '" stroke-width="2"/>' : '';
    const dot = lastFull ? '<circle cx="' + x(pts.indexOf(lastFull)) + '" cy="' + y(lastFull.m) + '" r="5" fill="' + HUE + '" stroke="#fff" stroke-width="2"/>' : '';
    const labels = pts.map(function (p, i) { return ((narrow ? (pts.length - 1 - i) % 3 === 0 : pts.length <= 12 || i % 2 === 0 || i === pts.length - 1)) ? '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle" class="cx-ax">' + p.y + '</text>' : ''; }).join('');
    const endLabel = '<text x="' + (x(pts.length - 1) + 10) + '" y="' + (y(last.m) + 4) + '" class="cx-end">' + k(last.m) + '</text><text x="' + (x(pts.length - 1) + 10) + '" y="' + (y(last.m) + 19) + '" class="cx-ax">' + (last.partial ? last.y + ' so far' : last.y) + '</text>';
    const hits = pts.map(function (p, i) { const w = (W - L - R) / Math.max(1, pts.length - 1); return '<rect class="cx-hit" tabindex="0" x="' + (x(i) - w / 2) + '" y="' + T + '" width="' + w + '" height="' + (H - T - B) + '" fill="transparent" data-i="' + i + '"><title>' + p.y + ': ' + money(p.m) + '</title></rect>'; }).join('');
    return '<div class="cx-card cx-trend"><h2>Price by year</h2><p class="cx-sub">Median sold price in ' + esc(areaLabel()) + '. The shaded band is the middle half of sales.' + (min > 0 ? ' The axis starts at ' + k(min) + '.' : '') + '</p>'
      + '<div class="cx-plot"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Median sold price by year, ' + esc(areaLabel()) + '">' + grid + band + line + tail + dot + labels + endLabel
      + '<line class="cx-cross" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="' + MUT + '" stroke-width="1" visibility="hidden"/>' + hits + '</svg><div class="cx-tip" hidden></div></div>'
      + '<script type="application/json" class="cx-data">' + JSON.stringify({pts: pts, L: L, R: R, W: W}).replace(/</g, '\\u003c') + '<\/script></div>';
  }
  // The four home types, last complete year. Click one to filter the whole screen.
  function typeBars(years, cal, type) {
    const rows = TYPES.slice(1).map(function (t) { return {key: t[0], label: t[1], s: stat(years, cal.full, t[0]), raw: years && years[cal.full] && years[cal.full][t[0]]}; });
    const max = Math.max.apply(null, rows.map(function (r) { return r.s ? r.s.median : 0; }).concat([1]));
    return '<div class="cx-card"><h2>By type of home, ' + cal.full + '</h2><p class="cx-sub">Click a type to see only those sales.</p><div class="cx-bars">'
      + rows.map(function (r) {
        const dim = type !== 'all' && type !== r.key;
        return '<button type="button" class="cx-bar-row' + (type === r.key ? ' on' : '') + '" data-type="' + r.key + '" title="' + esc(r.label + (r.s ? ': ' + money(r.s.median) + ' from ' + num(r.s.n) + ' sales' : ': too few sales')) + '"><span class="cx-bar-l">' + esc(r.label) + '</span>'
          + '<span class="cx-bar-t">' + (r.s ? '<i style="width:calc((100% - 62px) * ' + Math.max(0.02, r.s.median / max).toFixed(3) + ');opacity:' + (dim ? 0.35 : 1) + '"></i><b>' + k(r.s.median) + '</b>' : '<small>' + (r.raw && r.raw.n ? 'too few sales' : 'no sales') + '</small>') + '</span>'
          + '<span class="cx-bar-v"><small>' + (r.s ? num(r.s.n) + ' sales' : (r.raw && r.raw.n ? r.raw.n + ' sales' : '')) + '</small></span></button>';
      }).join('') + '</div>' + (type !== 'all' ? '<button type="button" class="cx-link" data-type="all">Show all homes</button>' : '') + '</div>';
  }
  function spark(years, cal, type) {
    const v = cal.all.filter(function (y) { return y !== cal.partial; }).map(function (y) { const s = stat(years, y, type); return s ? s.median : null; });
    const have = v.filter(function (x) { return x != null; });
    if (have.length < 3) return '';
    const lo = Math.min.apply(null, have), hi = Math.max.apply(null, have), W = 84, H = 22;
    let d = '', pen = false;
    v.forEach(function (m, i) { if (m == null) { pen = false; return; } const px = 2 + (W - 4) * i / (v.length - 1), py = 3 + (H - 6) * (1 - (hi > lo ? (m - lo) / (hi - lo) : 0.5)); d += (pen ? ' L' : ' M') + px.toFixed(1) + ' ' + py.toFixed(1); pen = true; });
    return '<svg class="cx-spark" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><path d="' + d.trim() + '" fill="none" stroke="' + HUE + '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }
  // Districts in the place (or sectors in the district), ranked. Click a row to drill in.
  function ranking(cal, type) {
    const s = C().state, p = C().place();
    if (!p) return '';
    const district = s.level === 'district' ? s.area : s.level === 'sector' ? s.area.split(' ')[0] : '';
    const child = district ? 'sector' : 'district';
    const bag = child === 'district' ? p.postcode_districts : p.postcode_sectors;
    const keys = Object.keys(bag).filter(function (key) { return child === 'district' || key.split(' ')[0] === district; });
    let rows = keys.map(function (key) { const now = stat(bag[key], cal.full, type), prev = stat(bag[key], String(+cal.full - 1), type); return {key: key, now: now, ch: now && prev ? now.median / prev.median - 1 : null, years: bag[key]}; });
    const hidden = rows.filter(function (r) { return !r.now; }).length;
    rows = rows.filter(function (r) { return r.now; });
    if (!rows.length) return '<div class="cx-card"><h2>' + (child === 'district' ? 'Postcode districts' : 'Streets within ' + esc(district)) + '</h2><p class="cx-note">No area here has 5 or more sales of this type in ' + cal.full + '.</p></div>';
    const by = {cheap: function (a, b) { return a.now.median - b.now.median; }, dear: function (a, b) { return b.now.median - a.now.median; },
      rise: function (a, b) { return (b.ch == null ? -9 : b.ch) - (a.ch == null ? -9 : a.ch); }, busy: function (a, b) { return b.now.n - a.now.n; }};
    rows.sort(by[ui.sort] || by.cheap);
    const max = Math.max.apply(null, rows.map(function (r) { return r.now.median; }));
    const shown = ui.all ? rows : rows.slice(0, 12);
    const title = child === 'district' ? 'Postcode districts in ' + esc(name(s.city)) : 'Postcode sectors in ' + esc(district);
    return '<div class="cx-card"><div class="cx-rank-head"><div><h2>' + title + ', ' + cal.full + '</h2><p class="cx-sub">' + (child === 'district' ? 'Click a district to open it.' : 'A sector is a group of streets. Click one to open it.') + ' The small line is the median since ' + cal.first + '.</p></div>'
      + '<div class="cx-chips" role="group" aria-label="Order">' + chips(SORTS, ui.sort, 'data-sort') + '</div></div>'
      + '<div class="cx-rank" role="table"><div class="cx-rank-row cx-rank-h" role="row"><span>Area</span><span>Median sold price</span><span>On ' + (+cal.full - 1) + '</span><span>Sales</span><span>Trend</span></div>'
      + shown.map(function (r) {
        const on = (s.level === child && s.area === r.key);
        return '<button type="button" role="row" class="cx-rank-row' + (on ? ' on' : '') + '" data-drill="' + child + '" data-area="' + esc(r.key) + '" title="' + esc(r.key + ': ' + money(r.now.median) + ' median from ' + num(r.now.n) + ' sales in ' + cal.full) + '">'
          + '<span><b>' + esc(r.key) + '</b></span><span class="cx-bar-t"><i style="width:calc((100% - 62px) * ' + Math.max(0.02, r.now.median / max).toFixed(3) + ')"></i><b>' + k(r.now.median) + '</b></span>'
          + '<span class="cx-num">' + change(r.ch) + '</span><span class="cx-num">' + num(r.now.n) + (r.now.thin ? '<small> thin</small>' : '') + '</span><span>' + spark(r.years, cal, type) + '</span></button>';
      }).join('') + '</div>'
      + (rows.length > 12 ? '<button type="button" class="cx-link" data-all="1">' + (ui.all ? 'Show the first 12' : 'Show all ' + rows.length) + '</button>' : '')
      + (hidden ? '<p class="cx-note">' + hidden + ' more ' + (hidden === 1 ? 'area has' : 'areas have') + ' fewer than 5 sales of this type in ' + cal.full + ' and are not ranked.</p>' : '') + '</div>';
  }
  // ---------- five-year outlook (assets/forecast-model.js, assets/forecast-view.js) ----------
  // Estimates from published regional forecasts, started from this cut's last full-year median rolled forward with the
  // area's Land Registry index. Shown as an estimate, never as recorded data.
  let fc = null, fcTried = false;
  function loadForecast() {
    if (fcTried || !window.ForecastView || !window.ForecastModel) return;
    fcTried = true;
    window.ForecastView.load('').then(function (d) { fc = d; paint(); }).catch(function () { fc = {missing: true}; paint(); });
  }
  // The postcode area behind the current cut: the district's letters, or the busiest area across a place's districts.
  function areaCode(cal) {
    const s = C().state, p = C().place();
    if (s.level !== 'la') return (s.area.match(/^[A-Z]{1,2}/) || [''])[0];
    const tally = {};
    Object.keys((p && p.postcode_districts) || {}).forEach(function (d) { const a = (d.match(/^[A-Z]{1,2}/) || [''])[0], st = stat(p.postcode_districts[d], cal.full, 'all'); tally[a] = (tally[a] || 0) + (st ? st.n : 0); });
    return Object.keys(tally).sort(function (a, b) { return tally[b] - tally[a]; })[0] || '';
  }
  function fcType(type) { return type === 'F' ? 'F' : type === 'all' ? 'all' : 'H'; }
  function outlook(years, cal, type) {
    loadForecast();
    const FM = window.ForecastModel, FV = window.ForecastView;
    if (!FM || !FV) return '';
    const title = 'Five-year outlook to ' + ((fc && fc.F && fc.F.horizon && fc.F.horizon.slice(-1)[0]) || 2031);
    if (!fc) return '<div class="cx-card"><h2>' + title + '</h2><p class="cx-note">Loading published forecasts…</p></div>';
    if (fc.missing) return '<div class="cx-card"><h2>' + title + '</h2><p class="cx-note">The forecast file could not be loaded, so no outlook is shown.</p></div>';
    const area = areaCode(cal), t = fcType(type), now = stat(years, cal.full, type);
    const roll = area && FM.rollForward(fc.hpi, area, t, cal.full);
    const hist = cal.all.filter(function (y) { return y !== cal.partial; }).map(function (y) { const st = stat(years, y, type); return st ? {label: y, v: st.median} : null; }).filter(Boolean);
    const start = now && roll ? now.median * roll.factor : now ? now.median : null;
    const f = FM.priceForecast(fc.F, fc.hpi, {area: area, type: t, start: start, startLabel: roll ? 'Now' : cal.full});
    const host = document.getElementById('cx_root');
    const width = host && host.clientWidth ? Math.max(320, Math.min(980, host.clientWidth - 38)) : 720;
    return FV.card({f: f, hist: hist, width: width, title: title + ', ' + areaLabel(),
      sub: 'Median sold price for ' + esc({all: 'all homes', F: 'flats', T: 'terraced houses', S: 'semi-detached houses', D: 'detached houses'}[type]) + ', projected with published ' + esc(f.region || '') + ' forecasts (Savills, Knight Frank, JLL, OBR). The shaded side of the chart is an estimate. Downside and upside use this area\'s own price history.',
      startNote: now ? cal.full + ' median ' + money(now.median) + (roll ? ', rolled forward to ' + roll.to + ' with the ' + area + ' Land Registry index' : '') : ''});
  }
  function rentOutlook(monthly) {
    const FM = window.ForecastModel;
    if (!FM || !fc || !fc.F || monthly == null) return null;
    return FM.rentForecast(fc.F, {area: areaCode(calendar()), start: monthly});
  }

  // Rent beside price: the open-market rent and the housing allowance for a 2-bed, both official monthly figures.
  function rentStrip() {
    const s = C().state, rents = s.rents, lha = s.lha;
    if (!rents || !rents.areas) return '';
    const council = (C().rentNames(s.city) || [])[0], area = council && rents.areas[council];
    const brma = (C().lhaNames(s.city) || [])[0], rate = brma && ((lha && lha.rates) || []).find(function (r) { return r.name === brma; });
    const allow = rate ? C().lhaAmount(rate, '2') : null;
    if (!area && allow == null) return '';
    const gap = area && allow != null ? area.b2 - allow : null;
    const rf = area ? rentOutlook(area.b2) : null;
    const tile = function (label, value, sub) { return '<div class="cx-tile"><span>' + label + '</span><b>' + value + '</b><small>' + sub + '</small></div>'; };
    return '<div class="cx-card"><h2>Rent on a 2-bed, a month</h2><p class="cx-sub">Official figures for the area, not a rent for one street. The by-bedroom table is in the detail below.</p><div class="cx-tiles cx-tiles-3">'
      + (area ? tile('Open-market rent', money(area.b2), esc(council) + ' council, ' + esc(area.month || '') + (area.b2_annual_change != null ? ', ' + change(area.b2_annual_change / 100) + ' on the year' : '')) : '')
      + (allow != null ? tile('Housing allowance', money(allow), esc(brma) + ' rate, ' + esc((lha && lha.period) || '')) : '')
      + (gap != null ? tile('Allowance covers', Math.round(allow / area.b2 * 100) + '%', 'of the open-market rent. Gap ' + money(Math.abs(gap)) + ' a month') : '')
      + (rf && rf.ok ? tile('Open-market rent, ' + rf.years[rf.years.length - 1] + ' <em class="cx-est">Estimate</em>', money(rf.base[rf.base.length - 1]), money(rf.low[rf.low.length - 1]) + ' to ' + money(rf.high[rf.high.length - 1]) + ' a month. ' + (rf.place === 'UK' ? 'UK' : esc(rf.place)) + ' forecasts from ' + esc(rf.sources.map(function (x) { return x.name; }).join(', ')) + ', Nov 2026. The housing allowance is set by government and not forecast.') : '')
      + '</div></div>';
  }

  function paint() {
    const host = document.getElementById('cx_root'), api = C();
    if (!host || !api || !api.state.summary) return;
    const s = api.state, cal = calendar(), years = yearsFor(s.level, s.area);
    const places = Object.keys(s.summary.places).map(function (c) { return [c, name(c)]; });
    const typeWord = {all: 'homes', F: 'flats', T: 'terraced houses', S: 'semi-detached houses', D: 'detached houses'}[s.type];
    host.innerHTML = '<div class="cx">'
      + '<div class="cx-top"><div><p class="cx-kicker">Market · Sold prices</p><h1>What do ' + typeWord + ' sell for in ' + esc(areaLabel()) + '?</h1></div>'
      + '<form class="cx-search" id="cx_search"><label for="cx_q">Jump to a postcode</label><div><input id="cx_q" placeholder="M14, BS5 6 or L4 3RT" autocomplete="off"><button type="submit" class="cx-go">Go</button></div>' + (ui.miss ? '<small class="cx-miss">' + esc(ui.miss) + '</small>' : '') + '</form></div>'
      + '<div class="cx-pick"><div class="cx-chips" role="group" aria-label="Place">' + chips(places, s.city, 'data-city') + '</div><div class="cx-chips" role="group" aria-label="Type of home">' + chips(TYPES, s.type, 'data-type') + '</div></div>'
      + crumb()
      + tiles(years, cal, s.type)
      + '<div class="cx-two">' + trend(years, cal, s.type) + typeBars(years, cal, s.type) + '</div>'
      + outlook(years, cal, s.type)
      + ranking(cal, s.type)
      + rentStrip()
      + '<div class="cx-foot"><button type="button" class="cx-btn" data-sales="1">See the individual sales</button></div>'
      + '</div>';
    wire(host);
  }

  function wire(host) {
    const api = C();
    host.querySelectorAll('[data-city]').forEach(function (b) { b.onclick = function () { ui.all = false; ui.miss = ''; api.set({city: b.dataset.city}); }; });
    host.querySelectorAll('[data-type]').forEach(function (b) { b.onclick = function () { api.set({type: b.dataset.type}); }; });
    host.querySelectorAll('[data-sort]').forEach(function (b) { b.onclick = function () { ui.sort = b.dataset.sort; paint(); }; });
    host.querySelectorAll('[data-all]').forEach(function (b) { b.onclick = function () { ui.all = !ui.all; paint(); }; });
    host.querySelectorAll('[data-drill]').forEach(function (b) { b.onclick = function () { ui.all = false; api.set({level: b.dataset.drill, area: b.dataset.area}); host.scrollIntoView({behavior: 'smooth', block: 'start'}); }; });
    host.querySelectorAll('[data-up]').forEach(function (b) { b.onclick = function () { ui.all = false; api.set({level: b.dataset.up, area: b.dataset.area || ''}); }; });
    host.querySelectorAll('[data-sales]').forEach(function (b) { b.onclick = function () { const r = api.showSales(); if (r && r.catch) r.catch(function () {}); }; });
    const form = host.querySelector('#cx_search');
    if (form) form.onsubmit = function (e) { e.preventDefault(); jump(host.querySelector('#cx_q').value); };
    // Trend hover: a crosshair snaps to the nearest year and one tooltip carries that year's figures.
    const plot = host.querySelector('.cx-plot'), data = host.querySelector('.cx-data');
    if (plot && data) {
      const d = JSON.parse(data.textContent), svg = plot.querySelector('svg'), tip = plot.querySelector('.cx-tip'), cross = plot.querySelector('.cx-cross');
      const show = function (i) {
        const p = d.pts[i]; if (!p) return;
        const px = d.L + (d.W - d.L - d.R) * (d.pts.length === 1 ? 0.5 : i / (d.pts.length - 1));
        cross.setAttribute('x1', px); cross.setAttribute('x2', px); cross.setAttribute('visibility', 'visible');
        tip.textContent = '';
        const head = document.createElement('b'); head.textContent = money(p.m); tip.appendChild(head);
        const lines = [p.y + (p.partial ? ' so far' : '') + ' median', p.lo != null ? 'Middle half ' + k(p.lo) + ' to ' + k(p.hi) : '', num(p.n) + ' sales'].filter(Boolean);
        lines.forEach(function (t) { const row = document.createElement('span'); row.textContent = t; tip.appendChild(row); });
        tip.hidden = false;
        const frac = px / d.W;
        tip.style.left = (frac * 100) + '%';
        tip.style.transform = 'translate(' + (frac > 0.7 ? '-105%' : '8px') + ', 0)';
      };
      const hide = function () { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
      svg.querySelectorAll('.cx-hit').forEach(function (r) { const i = +r.dataset.i; r.addEventListener('pointerenter', function () { show(i); }); r.addEventListener('focus', function () { show(i); }); r.addEventListener('blur', hide); });
      svg.addEventListener('pointerleave', hide);
    }
  }
  // A full postcode, a sector (M14 5) or a district (M14): find which place holds it and open the tightest cut we have.
  function jump(text) {
    const api = C(), sum = api.state.summary, q = String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
    if (!q) return;
    const full = q.match(/^([A-Z]{1,2}\d{1,2}[A-Z]?) ?(\d)[A-Z]{2}$/), part = q.match(/^([A-Z]{1,2}\d{1,2}[A-Z]?)(?: (\d))?$/);
    const district = full ? full[1] : part ? part[1] : '', sector = full ? full[1] + ' ' + full[2] : part && part[2] ? part[1] + ' ' + part[2] : '';
    const cities = Object.keys(sum.places);
    const inSector = sector && cities.find(function (c) { return sum.places[c].postcode_sectors[sector]; });
    const inDistrict = district && cities.find(function (c) { return sum.places[c].postcode_districts[district]; });
    ui.all = false;
    // A jump shows every type of home there; a type filter left on from before would often show nothing.
    if (inSector || inDistrict) api.state.type = 'all';
    if (inSector) { ui.miss = ''; api.set({city: inSector}); api.set({level: 'sector', area: sector}); }
    else if (inDistrict) { ui.miss = sector ? 'No sales on file for ' + sector + '. Showing ' + district + '.' : ''; api.set({city: inDistrict}); api.set({level: 'district', area: district}); }
    else { ui.miss = district ? 'No sold prices on file for ' + district + '. Covered: Greater Manchester, Bristol, Cheltenham, Liverpool, Cheshire and Birmingham.' : 'Type a postcode, such as M14 or BS5 6.'; paint(); }
  }

  const css = document.createElement('style');
  css.textContent = [
    '#comps_view>#cx_root{margin:0 28px 14px}#comps_view>details.cx-more{margin:0 28px 18px;background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:12px 16px}#comps_view>details.cx-more>summary{cursor:pointer;font-weight:600;color:#33414e}#comps_view>details.cx-more[open]>summary{margin-bottom:10px}#comps_view>details.cx-more .card{margin-left:0;margin-right:0;box-shadow:none}',
    '@media(max-width:860px){#comps_view>#cx_root,#comps_view>details.cx-more{margin-left:16px;margin-right:16px}}',
    '.cx{display:grid;gap:14px;color:' + INK + '}.cx h1{font-size:26px;line-height:1.15;margin:2px 0 0;letter-spacing:-.01em}.cx h2{font-size:16px;margin:0}.cx-kicker{margin:0;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:' + MUT + '}',
    '.cx-top{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap;padding-top:6px}.cx-search label{display:block;font-size:12px;color:' + MUT + ';margin-bottom:3px}.cx-search div{display:flex;gap:6px}.cx-search input{width:210px;padding:9px 12px;border:1px solid #cfd8e0;border-radius:10px;font:inherit;background:#fff}.cx-go{padding:9px 14px;border-radius:10px;border:0;background:' + INK + ';color:#fff;font:inherit;font-weight:600;cursor:pointer}.cx-miss{display:block;margin-top:4px;color:#8e2626;font-size:12.5px;max-width:300px}',
    '.cx-pick{display:grid;gap:8px}.cx-chips{display:flex;flex-wrap:wrap;gap:6px}.cx-chip{padding:7px 13px;border-radius:999px;border:1px solid #cfd8e0;background:#fff;font:inherit;font-size:14px;color:#33414e;cursor:pointer}.cx-chip:hover{border-color:' + HUE + '}.cx-chip.on{background:' + INK + ';border-color:' + INK + ';color:#fff;font-weight:600}',
    '.cx-crumb{display:flex;gap:8px;align-items:center;font-size:14px;color:' + MUT + '}.cx-crumb-b{border:0;background:none;padding:0;font:inherit;color:' + HUE + ';text-decoration:underline;cursor:pointer}',
    '.cx-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}.cx-tiles-3{grid-template-columns:repeat(auto-fit,minmax(200px,1fr));margin-top:10px}.cx-tile{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:12px 14px;display:grid;gap:2px;align-content:start}.cx-card .cx-tile{background:#f7f9fb;border-color:#eef2f5}.cx-tile span{font-size:12.5px;color:' + MUT + '}.cx-tile b{font-size:22px;letter-spacing:-.01em;color:' + INK + '}.cx-tile b .cx-hero{font-size:32px;color:' + INK + '}.cx-tile small{font-size:12.5px;color:' + MUT + '}',
    '.cx-card{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:16px 18px;min-width:0}.cx-sub{margin:3px 0 10px;font-size:13.5px;color:' + MUT + '}.cx-note{margin:8px 0 0;font-size:13px;color:' + MUT + '}',
    '.cx-two{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(0,1fr);gap:14px}@media(max-width:980px){.cx-two{grid-template-columns:minmax(0,1fr)}}',
    '.cx-plot{position:relative}.cx-plot svg{width:100%;height:auto;display:block}.cx-ax{font-size:12px;fill:' + MUT + '}.cx-end{font-size:14px;font-weight:700;fill:' + INK + '}.cx-hit{outline:none;cursor:crosshair}',
    '.cx-tip{position:absolute;top:6px;background:#fff;border:1px solid #cfd8e0;border-radius:10px;padding:8px 10px;box-shadow:0 6px 18px rgba(2,23,38,.12);pointer-events:none;display:grid;gap:1px;white-space:nowrap;font-size:12.5px;color:' + MUT + '}.cx-tip[hidden]{display:none}.cx-tip b{font-size:16px;color:' + INK + '}',
    '.cx-bars{display:grid;gap:8px}.cx-bar-row{display:grid;grid-template-columns:104px minmax(110px,1fr) auto;gap:10px;align-items:center;border:0;background:none;padding:6px 8px;margin:0 -8px;border-radius:10px;font:inherit;color:inherit;text-align:left;cursor:pointer}.cx-bar-row:hover,.cx-rank-row:hover:not(.cx-rank-h){background:#f2f6fa}.cx-bar-row.on{background:#eaf1f9}.cx-bar-row.on .cx-bar-l{font-weight:700}',
    '.cx-bar-t{display:flex;align-items:center;gap:8px;min-width:0}.cx-bar-t i{display:block;flex:none;height:16px;background:' + HUE + ';border-radius:0 4px 4px 0}.cx-bar-t b{font-size:14.5px;font-variant-numeric:tabular-nums}.cx-bar-v b{font-size:15px}.cx-bar-v small,.cx-num small{color:' + MUT + ';font-size:12px}',
    '.cx-link{border:0;background:none;padding:8px 0 0;font:inherit;font-size:13.5px;color:' + HUE + ';text-decoration:underline;cursor:pointer}',
    '.cx-rank-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap}.cx-rank{display:grid;margin-top:4px}.cx-rank-row{display:grid;grid-template-columns:76px minmax(120px,1fr) 92px 92px 90px;gap:12px;align-items:center;border:0;border-top:1px solid #eef2f5;background:none;padding:8px 8px;margin:0 -8px;border-radius:0;font:inherit;color:inherit;text-align:left;cursor:pointer}.cx-rank-h{cursor:default;border-top:0;font-size:11.5px;color:' + MUT + ';font-weight:600;padding-bottom:4px}.cx-rank-h span:nth-child(3),.cx-rank-h span:nth-child(4){text-align:right}.cx-rank-row.on{background:#eaf1f9}.cx-num{text-align:right;font-variant-numeric:tabular-nums}.cx-spark{width:84px;height:22px;display:block}',
    '@media(max-width:720px){.cx-rank-row{grid-template-columns:58px minmax(110px,1fr) 78px}.cx-rank-row>span:nth-child(4),.cx-rank-row>span:nth-child(5){display:none}.cx h1{font-size:22px}.cx-search input{width:150px}}',
    '.cx-est{font-style:normal;font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:999px;background:#fff6e0;color:#7a5200;margin-left:4px}.cx-foot{display:flex;gap:14px;align-items:center;flex-wrap:wrap;font-size:12.5px;color:' + MUT + '}.cx-foot span{flex:1;min-width:260px}.cx-btn{padding:10px 16px;border-radius:10px;border:0;background:' + INK + ';color:#fff;font:inherit;font-weight:600;cursor:pointer}'
  ].join('');
  document.head.appendChild(css);

  fetch('comps/home-ppsqft.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { sqft = d; paint(); }).catch(function () {});
  let resizeTimer = null, lastWidth = 0;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { const host = document.getElementById('cx_root'); if (host && host.clientWidth && host.clientWidth !== lastWidth) { lastWidth = host.clientWidth; paint(); } }, 180);
  });
  window.lcCompsDash = {paint: paint, jump: jump};
  paint();
})();
