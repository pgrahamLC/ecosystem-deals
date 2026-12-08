/* Draws a five-year outlook from ForecastModel: a fan chart (history, then base line with a downside-upside band),
   a year table and the sources with dates. Used on Sold prices (index.html) and the Investment Platform.
   Every figure is labelled as an estimate. */
(function (root) {
  'use strict';
  const HUE = '#1d4e89', INK = '#021726', MUT = '#5b6472', GRID = '#e6ebf1', EST = '#9DC8ED';
  let cache = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function money(v) { return v == null || !isFinite(v) ? '—' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function k(v) { if (v == null || !isFinite(v)) return '—'; return v >= 1e6 ? '£' + (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm' : v >= 10000 ? '£' + Math.round(v / 1000) + 'k' : money(v); }
  function pc(v, dp) { if (v == null || !isFinite(v)) return '—'; const x = v * 100; return (x > 0 ? '+' : '') + x.toFixed(dp == null ? 1 : dp) + '%'; }
  function day(s) { const d = new Date(s + 'T00:00:00Z'); return isNaN(d) ? esc(s) : d.toLocaleDateString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'}); }

  // Loads forecasts.json and hpi.json once. `base` is the path to the site root ('' or '../').
  function load(base) {
    if (cache) return cache;
    const get = function (u) { return fetch(base + u, {cache: 'no-cache'}).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + u); return r.json(); }); };
    cache = Promise.all([get('data/market/forecasts.json'), get('data/valuation/hpi.json')]).then(function (v) { return {F: v[0], hpi: v[1]}; });
    cache.catch(function () { cache = null; });
    return cache;
  }

  // hist: [{label, v}] actual values (oldest first). f: a ForecastModel result. Width in px.
  function chart(hist, f, opt) {
    opt = opt || {};
    const W = opt.width || 720, narrow = W < 520, H = narrow ? 230 : 260, L = narrow ? 48 : 56, R = narrow ? 92 : 96, T = 14, B = 32;
    const pts = hist.map(function (h) { return {label: h.label, v: h.v, kind: 'actual'}; });
    pts.push({label: f.startLabel || 'Now', v: f.start, kind: 'now'});
    f.years.forEach(function (y, i) { pts.push({label: String(y), v: f.base[i], lo: f.low[i], hi: f.high[i], kind: 'fc'}); });
    const all = [];
    pts.forEach(function (p) { all.push(p.v); if (p.lo) all.push(p.lo, p.hi); });
    const top = Math.max.apply(null, all), bottom = Math.min.apply(null, all);
    const step = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000, 1000000].find(function (s) { return (top - bottom) / s <= 4.5; }) || 2000000;
    const max = Math.ceil(top / step) * step, min = Math.max(0, Math.floor(bottom / step) * step);
    const x = function (i) { return L + (W - L - R) * (pts.length === 1 ? 0.5 : i / (pts.length - 1)); };
    const y = function (v) { return T + (H - T - B) * (1 - (v - min) / (max - min || 1)); };
    let g = '';
    for (let v = min; v <= max + 1e-9; v += step) g += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + GRID + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="fc-ax">' + k(v) + '</text>';
    const ni = pts.findIndex(function (p) { return p.kind === 'now'; });
    const fc = pts.slice(ni);
    // The forecast zone is shaded so nobody reads it as recorded data.
    const zone = '<rect x="' + x(ni) + '" y="' + T + '" width="' + (x(pts.length - 1) - x(ni)) + '" height="' + (H - T - B) + '" fill="#f3f7fb"/><text x="' + (x(ni) + 6) + '" y="' + (T + 12) + '" class="fc-ax" font-weight="600">Estimate</text>';
    const band = '<path d="M' + fc.map(function (p, i) { return x(ni + i) + ' ' + y(p.hi || p.v); }).join(' L') + ' L' + fc.slice().reverse().map(function (p, i) { return x(pts.length - 1 - i) + ' ' + y(p.lo || p.v); }).join(' L') + ' Z" fill="' + EST + '" opacity="0.45"/>';
    const act = pts.slice(0, ni + 1);
    const line = act.length > 1 ? '<path d="M' + act.map(function (p, i) { return x(i) + ' ' + y(p.v); }).join(' L') + '" fill="none" stroke="' + HUE + '" stroke-width="2" stroke-linejoin="round"/>' : '';
    const dash = '<path d="M' + fc.map(function (p, i) { return x(ni + i) + ' ' + y(p.v); }).join(' L') + '" fill="none" stroke="' + INK + '" stroke-width="2" stroke-dasharray="5 4"/>';
    const dot = '<circle cx="' + x(ni) + '" cy="' + y(f.start) + '" r="4.5" fill="' + HUE + '" stroke="#fff" stroke-width="2"/>';
    const lastI = pts.length - 1, last = pts[lastI];
    const ends = '<text x="' + (x(lastI) + 8) + '" y="' + (y(last.hi) + 4) + '" class="fc-ax">' + k(last.hi) + ' up</text>'
      + '<text x="' + (x(lastI) + 8) + '" y="' + (y(last.v) + 4) + '" class="fc-end">' + k(last.v) + '</text>'
      + '<text x="' + (x(lastI) + 8) + '" y="' + (y(last.lo) + 4) + '" class="fc-ax">' + k(last.lo) + ' down</text>';
    const every = narrow ? 2 : 1;
    const labels = pts.map(function (p, i) { return (i === ni || i === lastI || (lastI - i) % every === 0) ? '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle" class="fc-ax"' + (p.kind === 'now' ? ' font-weight="600"' : '') + '>' + esc(p.label) + '</text>' : ''; }).join('');
    const tips = pts.map(function (p, i) { const w = (W - L - R) / Math.max(1, lastI); return '<rect x="' + (x(i) - w / 2) + '" y="' + T + '" width="' + w + '" height="' + (H - T - B) + '" fill="transparent"><title>' + esc(p.label + ': ' + (p.kind === 'fc' ? 'estimate ' + money(p.v) + ' (downside ' + money(p.lo) + ', upside ' + money(p.hi) + ')' : money(p.v) + (p.kind === 'now' ? ', latest level' : ''))) + '</title></rect>'; }).join('');
    return '<svg class="fc-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(opt.aria || 'Five-year outlook, estimate') + '">' + zone + g + band + line + dash + dot + ends + labels + tips + '</svg>';
  }

  function table(f, fmt) {
    fmt = fmt || money;
    const head = '<tr><th></th><th class="fc-n">' + esc(f.startLabel || 'Now') + '</th>' + f.years.map(function (y) { return '<th class="fc-n">' + y + '</th>'; }).join('') + '<th class="fc-n">5 years</th></tr>';
    const row = function (label, vals, cum, cls) { return '<tr class="' + (cls || '') + '"><td>' + label + '</td><td class="fc-n">' + fmt(f.start) + '</td>' + vals.map(function (v) { return '<td class="fc-n">' + fmt(v) + '</td>'; }).join('') + '<td class="fc-n"><b>' + pc(cum) + '</b></td></tr>'; };
    return '<div class="fc-tw"><table class="fc-t"><thead>' + head + '</thead><tbody>'
      + row('Upside', f.high, f.cumulative.high) + row('<b>Base</b>', f.base, f.cumulative.base, 'fc-base') + row('Downside', f.low, f.cumulative.low)
      + '<tr class="fc-g"><td>Base growth a year</td><td></td>' + f.growth.base.map(function (g) { return '<td class="fc-n">' + pc(g / 100) + '</td>'; }).join('') + '<td></td></tr>'
      + '</tbody></table></div>';
  }

  function sources(f) {
    return '<details class="fc-src"><summary>Sources and method</summary><ul>' + f.sources.map(function (s) {
      return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + ' ↗</a>, ' + esc(s.title) + ', published ' + day(s.published) + '. Used as: ' + esc(s.basis) + ' (' + pc(s.cumulative) + ' over five years).</li>';
    }).join('') + '</ul><p>Base is the average of these. ' + esc(f.band) + '</p>'
      + (f.volatility ? '<p>For reference, ' + esc(f.area) + '\'s own Land Registry trend was ' + pc(f.volatility.cagr) + ' a year from ' + esc(f.volatility.from) + ' to ' + esc(f.volatility.to) + '. It is not used in the base.</p>' : '')
      + '<p>Forecasts collected ' + day(f.updated) + ' in data/market/forecasts.json. They describe average regional prices, not one property.</p></details>';
  }

  function card(o) {
    const f = o.f;
    if (!f || !f.ok) return '<div class="fc-card"><div class="fc-h"><h2>' + esc(o.title) + '</h2><span class="fc-tag">Estimate</span></div><p class="fc-sub">' + esc((f && f.reason) || 'Forecast not available.') + '</p></div>';
    const w = o.width || 720;
    return '<div class="fc-card"><div class="fc-h"><h2>' + esc(o.title) + '</h2><span class="fc-tag">Estimate, not recorded data</span></div>'
      + '<p class="fc-sub">' + (o.sub || '') + '</p>'
      + '<div class="fc-kpis"><div><span>Base, ' + f.years[f.years.length - 1] + '</span><b>' + money(f.base[f.base.length - 1]) + '</b><small>' + pc(f.cumulative.base) + ' over five years</small></div>'
      + '<div><span>Downside</span><b>' + money(f.low[f.low.length - 1]) + '</b><small>' + pc(f.cumulative.low) + '</small></div>'
      + '<div><span>Upside</span><b>' + money(f.high[f.high.length - 1]) + '</b><small>' + pc(f.cumulative.high) + '</small></div>'
      + '<div><span>Starting point</span><b>' + money(f.start) + '</b><small>' + esc(o.startNote || f.startLabel || '') + '</small></div></div>'
      + (o.noChart ? '' : '<div class="fc-plot">' + chart(o.hist || [], f, {width: w, aria: o.title}) + '</div>')
      + table(f) + sources(f) + '</div>';
  }

  if (typeof document !== 'undefined' && !document.getElementById('fc-css')) {
    const css = document.createElement('style');
    css.id = 'fc-css';
    css.textContent = '.fc-card{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:16px 18px;min-width:0;color:' + INK + '}'
      + '.fc-h{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.fc-h h2{font-size:16px;margin:0}'
      + '.fc-tag{font-size:11.5px;font-weight:600;letter-spacing:.02em;padding:3px 9px;border-radius:999px;background:#fff6e0;color:#7a5200;border:1px solid #f0d9a0}'
      + '.fc-sub{margin:4px 0 10px;font-size:13.5px;color:' + MUT + '}'
      + '.fc-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:10px}.fc-kpis>div{background:#f7f9fb;border:1px solid #eef2f5;border-radius:12px;padding:10px 12px;display:grid;gap:2px}.fc-kpis span{font-size:12px;color:' + MUT + '}.fc-kpis b{font-size:18px;font-variant-numeric:tabular-nums}.fc-kpis small{font-size:12px;color:' + MUT + '}'
      + '.fc-plot svg{width:100%;height:auto;display:block}.fc-ax{font-size:12px;fill:' + MUT + '}.fc-end{font-size:14px;font-weight:700;fill:' + INK + '}'
      + '.fc-tw{overflow-x:auto;margin-top:8px}.fc-t{border-collapse:collapse;width:100%;font-size:13px}.fc-t th,.fc-t td{padding:6px 8px;border-top:1px solid #eef2f5;white-space:nowrap}.fc-t th{font-size:11.5px;color:' + MUT + ';font-weight:600;border-top:0}.fc-n{text-align:right;font-variant-numeric:tabular-nums}.fc-base td{background:#f3f7fb}.fc-g td{color:' + MUT + ';font-size:12px}'
      + '.fc-src{margin-top:10px;font-size:12.5px;color:' + MUT + '}.fc-src summary{cursor:pointer;font-weight:600;color:#33414e}.fc-src ul{margin:8px 0;padding-left:18px}.fc-src li{margin:3px 0}.fc-src p{margin:6px 0 0}';
    document.head.appendChild(css);
  }

  root.ForecastView = {load: load, card: card, chart: chart, table: table, sources: sources, money: money, pc: pc, day: day};
})(typeof globalThis !== 'undefined' ? globalThis : this);
