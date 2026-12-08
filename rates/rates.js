// Rates and debt: reads data/market/rates.json (Bank of England) and the deal model's own settings, then draws
// the rate tiles, the long view, the comparison with the model, and the leverage check.
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = (iso) => { const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(String(iso || '')); return m ? (m[3] ? +m[3] + ' ' : '') + MON[+m[2] - 1] + ' ' + m[1] : ''; };
  const pc = (n, dp) => (n == null || !isFinite(n) ? '—' : n.toFixed(dp == null ? 2 : dp) + '%');
  const pts = (n) => (n == null || !isFinite(n) ? '—' : (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2) + ' pts');
  const get = (u) => fetch(u, {cache: 'no-cache'}).then((r) => { if (!r.ok) throw new Error(u); return r.json(); });

  // The four lines of the chart keep their colour everywhere on the page. SONIA tracks Bank Rate, so it is a tile only.
  const LINES = [['bank_rate', 'Bank Rate', 'var(--s1)'], ['gilt_5y', '5-year gilt', 'var(--s2)'], ['gilt_10y', '10-year gilt', 'var(--s3)'], ['gilt_20y', '20-year gilt', 'var(--s4)']];
  const TILES = ['bank_rate', 'sonia', 'gilt_5y', 'gilt_10y', 'gilt_20y'];
  const colourOf = (key) => { const l = LINES.find((x) => x[0] === key); return l ? l[2] : 'var(--mut)'; };
  let R = null, T = null, range = 'all';

  function tiles() {
    $('tiles').innerHTML = TILES.map((k) => {
      const s = R.series[k], ch = s.year_ago == null ? null : s.latest - s.year_ago;
      return '<div class="tile"><span class="nm"><i style="background:' + colourOf(k) + '"></i>' + esc(s.name) + '</span><b>' + pc(s.latest) + '</b>'
        + '<small>' + esc(day(s.latest_day)) + '</small>'
        + '<small>A year ago ' + pc(s.year_ago) + (ch == null ? '' : ' (' + pts(ch) + ')') + '</small>'
        + '<small>10-year average ' + pc(s.ten_year.average) + '</small></div>';
    }).join('');
    // The page title states the news: where Bank Rate and the 10-year gilt stand, and how the gilt has moved in a year.
    const b = R.series.bank_rate, g = R.series.gilt_10y, move = g.year_ago == null ? null : g.latest - g.year_ago;
    const num = (t) => '<em>' + t + '</em>';
    $('headline').innerHTML = 'Bank Rate is ' + num(pc(b.latest)) + ' and the 10-year gilt yields ' + num(pc(g.latest))
      + (move == null ? '.' : Math.abs(move) < 0.005 ? ', the same as a year ago.' : ', ' + num(Math.abs(move).toFixed(2) + ' points') + (move > 0 ? ' higher' : ' lower') + ' than a year ago.');
    $('asat').textContent = 'Bank Rate, SONIA and gilt yields from the Bank of England, read ' + day(R.fetched) + '. Latest gilt figures are for ' + day(R.series.gilt_10y.latest_day) + '.';
  }

  // ---------- the long view ----------
  function months() {
    const all = R.series.bank_rate.monthly.map((m) => m[0]);
    const n = range === 'all' ? all.length : Math.min(all.length, {y10: 120, y5: 60, y2: 24}[range]);
    return all.slice(all.length - n);
  }
  function chart() {
    const ms = months(), idx = new Map(ms.map((m, i) => [m, i]));
    const data = LINES.map(([k, name, col]) => ({key: k, name: name, col: col, pts: R.series[k].monthly.filter((m) => idx.has(m[0])).map((m) => [idx.get(m[0]), m[1]])}));
    const vals = data.flatMap((d) => d.pts.map((p) => p[1])).concat(T ? [T.gilt * 100] : []);
    const lo = Math.min(0, Math.floor(Math.min.apply(null, vals))), hi = Math.ceil(Math.max.apply(null, vals) + 0.2);
    const W = 960, H = 380, L = 40, Rr = 128, Tt = 14, B = 30;
    const x = (i) => L + (ms.length > 1 ? i / (ms.length - 1) : 0) * (W - L - Rr), y = (v) => Tt + (hi - v) / (hi - lo) * (H - Tt - B);
    let g = '';
    for (let v = lo; v <= hi; v++) g += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (v === 0 ? '#b7c3cd' : 'var(--grid)') + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end" font-size="11" fill="var(--mut)">' + v + '%</text>';
    const stepY = ms.length > 150 ? 2 : 1;
    ms.forEach((m, i) => { if (m.slice(5) === '01' && (+m.slice(0, 4)) % stepY === 0) g += '<text x="' + x(i) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="var(--mut)">' + m.slice(0, 4) + '</text><line x1="' + x(i) + '" x2="' + x(i) + '" y1="' + (H - B) + '" y2="' + (H - B + 4) + '" stroke="#b7c3cd"/>'; });
    if (T) { const gy = y(T.gilt * 100); g += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + gy + '" y2="' + gy + '" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/>'; }
    const lines = data.map((d) => '<path d="' + d.pts.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join('') + '" fill="none" stroke="' + d.col + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>').join('');
    // End labels in the text colour, each beside a dot in its line's colour, nudged apart where they would touch.
    const ends = data.map((d) => ({d: d, v: d.pts[d.pts.length - 1][1], yy: y(d.pts[d.pts.length - 1][1])})).sort((a, b) => a.yy - b.yy);
    for (let i = 1; i < ends.length; i++) if (ends[i].yy - ends[i - 1].yy < 15) ends[i].yy = ends[i - 1].yy + 15;
    const labels = ends.map((e) => '<circle cx="' + x(ms.length - 1) + '" cy="' + y(e.v) + '" r="4" fill="' + e.d.col + '" stroke="#fff" stroke-width="2"/><text x="' + (W - Rr + 10) + '" y="' + (e.yy + 4) + '" font-size="12" fill="var(--ink)">' + esc(e.d.name) + ' ' + e.v.toFixed(2) + '%</text>').join('');
    $('chart').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Bank Rate and gilt yields by month, ' + esc(day(ms[0])) + ' to ' + esc(day(ms[ms.length - 1])) + '">' + g + lines + labels
      + '<line id="xh" y1="' + Tt + '" y2="' + (H - B) + '" stroke="var(--ink)" stroke-width="1" visibility="hidden"/><rect id="hit" x="' + L + '" y="' + Tt + '" width="' + (W - L - Rr) + '" height="' + (H - Tt - B) + '" fill="transparent"/></svg><div class="tip" hidden></div>';
    const svg = $('chart').querySelector('svg'), tip = $('chart').querySelector('.tip'), xh = svg.querySelector('#xh');
    const move = (ev) => {
      const box = svg.getBoundingClientRect(), px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - box.left) / box.width * W;
      const i = Math.max(0, Math.min(ms.length - 1, Math.round((px - L) / (W - L - Rr) * (ms.length - 1))));
      xh.setAttribute('x1', x(i)); xh.setAttribute('x2', x(i)); xh.setAttribute('visibility', 'visible');
      const rows = data.map((d) => { const p = d.pts.find((q) => q[0] === i); return p ? [d, p[1]] : null; }).filter(Boolean).sort((a, b) => b[1] - a[1]);
      tip.innerHTML = '<b>' + esc(day(ms[i])) + '</b>' + rows.map((r) => '<div><span><i style="background:' + r[0].col + '"></i>' + esc(r[0].name) + '</span><span style="color:var(--ink)">' + r[1].toFixed(2) + '%</span></div>').join('');
      tip.hidden = false;
      const left = x(i) / W * box.width;
      tip.style.left = (left > box.width / 2 ? left - tip.offsetWidth - 12 : left + 12) + 'px';
    };
    const hit = svg.querySelector('#hit');
    hit.addEventListener('mousemove', move); hit.addEventListener('touchstart', move, {passive: true}); hit.addEventListener('touchmove', move, {passive: true});
    hit.addEventListener('mouseleave', () => { tip.hidden = true; xh.setAttribute('visibility', 'hidden'); });
    $('legend').innerHTML = LINES.map((l) => '<span><i style="background:' + l[2] + '"></i>' + esc(l[1]) + '</span>').join('') + (T ? '<span><i class="dash"></i>Model gilt assumption ' + pc(T.gilt * 100, 1) + '</span>' : '');
    // Table view: the December average of each year, then the latest month.
    const yrs = ms.filter((m, i) => m.slice(5) === '12' || i === ms.length - 1);
    $('chart_table').innerHTML = '<table><thead><tr><th>Month</th>' + LINES.map((l) => '<th>' + esc(l[1]) + '</th>').join('') + '</tr></thead><tbody>'
      + yrs.map((m) => '<tr><td>' + esc(day(m)) + '</td>' + LINES.map((l) => { const p = R.series[l[0]].monthly.find((q) => q[0] === m); return '<td>' + (p ? p[1].toFixed(2) + '%' : '—') + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table>';
  }
  function ranges() {
    const opts = [['all', 'Since 2006'], ['y10', '10 years'], ['y5', '5 years'], ['y2', '2 years']];
    $('ranges').innerHTML = opts.map((o) => '<button type="button" data-r="' + o[0] + '" aria-pressed="' + (o[0] === range) + '">' + o[1] + '</button>').join('');
    $('ranges').onclick = (e) => { const b = e.target.closest('[data-r]'); if (!b) return; range = b.dataset.r; ranges(); chart(); };
  }

  // ---------- the model against the market ----------
  function modelCheck() {
    if (!T) { $('model_check').innerHTML = '<p class="sub">The deal model\'s settings could not be read.</p>'; return; }
    const g5 = R.series.gilt_5y.latest / 100, g10 = R.series.gilt_10y.latest / 100, m = T.gilt;
    const diff = (v, base) => { const d = (v - base) * 100; return '<small class="' + (d > 0.005 ? 'up' : d < -0.005 ? 'down' : '') + '">' + pts(d) + '</small>'; };
    const row = (name, note, add) => '<tr><td>' + name + '<small>' + note + '</small></td><td>' + pc((m + add) * 100) + '</td><td>' + pc((g5 + add) * 100) + diff(g5, m) + '</td><td>' + pc((g10 + add) * 100) + diff(g10, m) + '</td></tr>';
    const bp = (n) => Math.round(n * 10000);
    $('model_check').innerHTML = '<table><thead><tr><th>Hurdle</th><th>In the model</th><th>At today\'s 5-year gilt</th><th>At today\'s 10-year gilt</th></tr></thead><tbody>'
      + row('Gilt yield', 'The base every hurdle below is built on', 0)
      + row('Ungeared return (IRR)', 'Gilt plus ' + bp(T.unleveredIrr - m) + ' basis points', T.unleveredIrr - m)
      + row('Geared return (IRR)', 'Gilt plus ' + bp(T.leveredIrr - m) + ' basis points', T.leveredIrr - m)
      + row('Cash-on-cash return', 'Gilt plus ' + bp(T.cashOnCash - m) + ' basis points', T.cashOnCash - m)
      + '<tr><td>Cost of debt<small>A fixed assumption in the model, not tied to the gilt</small></td><td>' + pc(T.debtCost * 100) + '</td><td>' + pts((T.debtCost - g5) * 100) + '<small>over the 5-year gilt</small></td><td>' + pts((T.debtCost - g10) * 100) + '<small>over the 10-year gilt</small></td></tr>'
      + '</tbody></table>';
    const d10 = (g10 - m) * 100;
    $('model_sub').textContent = 'The deal model builds its return hurdles on a gilt yield of ' + pc(m * 100, 1) + '. Today\'s 10-year gilt is ' + pc(g10 * 100) + ', '
      + (Math.abs(d10) < 0.1 ? 'in line with that.' : Math.abs(d10).toFixed(2) + ' points ' + (d10 > 0 ? 'higher, so the model\'s hurdles are lighter than today\'s market would set.' : 'lower, so the model\'s hurdles are stricter than today\'s market would set.'));
  }

  // ---------- cost and leverage ----------
  const REFS = [['gilt_5y', '5-year gilt'], ['gilt_10y', '10-year gilt'], ['sonia', 'SONIA'], ['bank_rate', 'Bank Rate']];
  function leverageSetup() {
    $('i_ref').innerHTML = REFS.map((r) => '<option value="' + r[0] + '">' + esc(r[1]) + ' (' + pc(R.series[r[0]].latest) + ')</option>').join('');
    $('i_yield').value = T ? (T.exitYield * 100).toFixed(2) : '';
    $('n_yield').textContent = T ? 'Net income over total cost. Starts at the model\'s exit yield.' : 'Net income over total cost.';
    $('i_margin').value = T ? ((T.debtCost - T.gilt) * 100).toFixed(2) : '';
    $('n_margin').textContent = T ? 'Starts at the gap in the model between debt cost and gilt. Replace with your lender\'s quote.' : 'Your lender\'s margin over the reference rate.';
    $('i_ltv').value = T ? Math.round(T.ltvMax * 100) : '';
    $('n_ltv').textContent = T ? 'The model\'s ceiling is ' + Math.round(T.ltvMax * 100) + '%.' : '';
    $('i_fee').value = '0';
    $('i_term').value = T ? T.hold : '3';
    $('lev_form').addEventListener('input', leverage);
  }
  function leverage() {
    const v = (id) => { const t = $(id).value; return t === '' ? null : Number(t); };
    const key = $('i_ref').value, ref = R.series[key].latest / 100;
    $('n_ref').textContent = 'Bank of England, ' + day(R.series[key].latest_day) + '.';
    const input = {yieldOnCost: v('i_yield') == null ? null : v('i_yield') / 100, ref: ref, margin: v('i_margin') == null ? null : v('i_margin') / 100, ltv: v('i_ltv') == null ? null : v('i_ltv') / 100, fee: (v('i_fee') || 0) / 100, termYears: v('i_term')};
    const H = T ? {coverMin: T.dscr, stressBp: T.refiStressBp, ltvMax: T.ltvMax, cashOnCashMin: T.cashOnCash} : {};
    const r = window.LeverageModel.check(input, H);
    if (!r) { $('verdict').className = 'verdict'; $('verdict').innerHTML = '<b>Fill in the yield, margin and loan size.</b>'; $('results').innerHTML = ''; $('grid').innerHTML = ''; return; }
    const pill = (ok, yes, no) => (ok == null ? '' : '<span class="pill ' + (ok ? 'good' : 'bad') + '">' + (ok ? '✓ ' + yes : '✕ ' + no) + '</span>');
    const y = input.yieldOnCost;
    $('verdict').className = 'verdict ' + (r.positive ? 'good' : 'bad');
    $('verdict').innerHTML = r.positive
      ? '<b>✓ Borrowing adds to the return</b><span>The property yields ' + pc(y * 100) + ' and the debt costs ' + pc(r.allIn * 100) + ' all in, a gap of ' + pts(r.spread * 100) + '. Each pound borrowed earns more than it costs.</span>'
      : '<b>✕ Borrowing takes from the return</b><span>The property yields ' + pc(y * 100) + ' and the debt costs ' + pc(r.allIn * 100) + ' all in, a gap of ' + pts(r.spread * 100) + '. The return on equity is below the ungeared yield.</span>';
    const res = (name, value, note, p) => '<div class="res"><span class="nm">' + name + '</span><b>' + value + '</b><small>' + note + '</small>' + (p || '') + '</div>';
    $('results').innerHTML = res('All-in cost of debt', pc(r.allIn * 100), esc(REFS.find((x) => x[0] === key)[1]) + ' ' + pc(ref * 100) + ' + margin ' + pc(input.margin * 100) + (input.fee > 0 && input.termYears > 0 ? ' + fee ' + pc(input.fee / input.termYears * 100) + ' a year' : '') + (T ? '. The model assumes ' + pc(T.debtCost * 100) + '.' : ''))
      + res('Return on equity', pc(r.cashOnCash * 100), 'Income after interest over the equity put in. Ungeared it is ' + pc(y * 100) + '.', T ? pill(r.passes.cashOnCash, 'meets the model\'s ' + pc(T.cashOnCash * 100), 'below the model\'s ' + pc(T.cashOnCash * 100)) : '')
      + res('Interest cover', r.cover == null ? '—' : r.cover.toFixed(2) + 'x', 'Net income over interest.', T ? pill(r.passes.cover, 'meets ' + T.dscr.toFixed(2) + 'x', 'below ' + T.dscr.toFixed(2) + 'x') : '')
      + res('Cover if rates rise', r.stressCover == null ? '—' : r.stressCover.toFixed(2) + 'x', 'At an all-in cost of ' + pc(r.stressRate * 100) + (T ? ', ' + T.refiStressBp + ' basis points higher.' : '.'), T ? pill(r.passes.stressCover, 'still meets ' + T.dscr.toFixed(2) + 'x', 'falls below ' + T.dscr.toFixed(2) + 'x') : '')
      + res('Largest loan the income supports', r.maxLtvForCover == null ? '—' : pc(r.maxLtvForCover * 100, 0), T ? 'Loan to cost at which cover is exactly ' + T.dscr.toFixed(2) + 'x.' : 'Set a cover test to see this.', T ? pill(r.passes.ltv, 'your ' + pc(input.ltv * 100, 0) + ' is within the ' + pc(T.ltvMax * 100, 0) + ' ceiling', 'your ' + pc(input.ltv * 100, 0) + ' is above the ' + pc(T.ltvMax * 100, 0) + ' ceiling') : '')
      + res('Room before leverage turns', pts(r.rateRoomToNeutral * 100), r.rateRoomToNeutral > 0 ? 'Rates can rise this far before borrowing stops adding to the return.' : 'Rates must fall this far before borrowing adds to the return.' + '', r.rateRoomToCover == null ? '' : '<small>Room before cover fails: ' + pts(r.rateRoomToCover * 100) + '.</small>');
    // Grid
    const ltvs = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75], moves = [-0.01, -0.005, 0, 0.005, 0.01, 0.02];
    const g = window.LeverageModel.grid(input, ltvs, moves), near = (a, b) => Math.abs(a - b) < 1e-9;
    $('grid_sub').textContent = 'Return on equity at a ' + pc(y * 100) + ' yield. Rows move the reference rate from today\'s ' + pc(ref * 100) + '; columns change the loan. Figures in red are below the ungeared yield, where borrowing takes from the return.';
    $('grid').innerHTML = '<table><thead><tr><th>Reference rate</th>' + ltvs.map((l) => '<th>' + Math.round(l * 100) + '% loan</th>').join('') + '</tr></thead><tbody>'
      + g.map((row) => '<tr><td' + (row.move === 0 ? ' class="now"' : '') + '>' + pc((ref + row.move) * 100) + '<small>' + (row.move === 0 ? 'today' : pts(row.move * 100)) + '</small></td>'
        + row.cells.map((c) => '<td class="' + (row.move === 0 ? 'now ' : '') + (c && !c.positive ? 'neg ' : '') + (row.move === 0 && c && near(c.ltv, input.ltv) ? 'cur' : '') + '">' + (c ? pc(c.cashOnCash * 100) + (c.positive ? '' : ' ▼') : '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  }

  Promise.all([get('../data/market/rates.json'), get('../data/market-entry/gates.json').catch(() => null)]).then((d) => {
    R = d[0];
    try { T = d[1] && window.GatesModel ? window.GatesModel.thresholds(d[1]) : null; } catch (e) { T = null; }
    tiles(); ranges(); chart(); modelCheck(); leverageSetup(); leverage();
    $('foot').textContent = 'Source: ' + R.source + '. ' + R.note + ' The leverage check is interest-only arithmetic on yearly figures; it is a screen, not a lender\'s term sheet. Hurdles come from the deal model' + (d[1] && d[1].updated ? ', last changed ' + day(d[1].updated) : '') + '.';
  }).catch(() => { $('asat').textContent = 'The rates file could not be read. Try again shortly.'; });
})();
