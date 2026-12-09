/* Deal screen page: reads the form, runs ScreenModel, draws the 14 gate cards. */
(function () {
  'use strict';
  const KEY = 'lc.screen.v1';
  const S = window.ScreenModel, G = window.GatesModel;
  const form = document.getElementById('form');
  const out = document.getElementById('out');
  const verdict = document.getElementById('verdict');
  let cfg = null, timer = null, extraTimer = null, refs = [], market = {}, notPublic = [], gridAxis = 'rent';

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  function money(v) { return v == null || !isFinite(v) ? 'n/a' : (v < 0 ? '−' : '') + '£' + Math.round(Math.abs(v)).toLocaleString('en-GB'); }
  function pct(v) { return v == null || !isFinite(v) ? 'n/a' : (v * 100).toFixed(1) + '%'; }

  function read() {
    const o = {};
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name) return;
      if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; return; }
      o[el.name] = el.value;
    });
    return o;
  }
  function write(o) {
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || o[el.name] == null) return;
      if (el.type === 'radio') el.checked = el.value === o[el.name];
      else el.value = o[el.name];
    });
  }
  function fillDefaults() {
    const d = S.defaults(cfg);
    write({ltvPct: String(d.ltvPct), ratePct: String(d.ratePct), exitYieldPct: String(d.exitYieldPct), holdYears: String(d.holdYears), homes: '1', leaseUpMonths: '0', exitMode: 'yield'});
  }
  function syncExit() {
    const mode = (read().exitMode) || 'yield';
    form.querySelectorAll('[data-exit]').forEach(function (el) { el.hidden = el.getAttribute('data-exit') !== mode; });
    document.getElementById('homes-label').textContent = form.elements.form.value === 'hmo' ? 'Rooms' : 'Homes';
  }

  function dayText(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? +m[3] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : '';
  }
  function refLine(r) {
    return '<li><b>' + esc(r.metric) + ':</b> ' + esc(r.value) + ' · <a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.source) + ', ' + esc(dayText(r.published)) + '</a></li>';
  }
  function needHtml(nd, c) {
    if (!nd) return '';
    const lines = [];
    if (nd.price != null) {
      if (nd.capped) lines.push('Clears at any price up to ' + money(nd.price) + '.');
      else if (nd.gapToPrice >= 0) lines.push('Clears up to ' + money(nd.price) + ', ' + money(nd.gapToPrice) + ' above the price.');
      else lines.push('Clears at ' + money(nd.price) + ' or less, ' + money(-nd.gapToPrice) + ' below the price.');
    } else if (c.status === 'fail' && c.n !== 5 && c.n !== 13) lines.push('No price clears this gate on its own.');
    if (nd.evidence) lines.push(nd.evidence);
    const mine = refs.filter(function (r) { return r.gates.indexOf(c.n) >= 0; });
    return '<details class="more"><summary>What clears it</summary>'
      + (lines.length ? '<p class="need">' + lines.map(esc).join(' ') + '</p>' : '')
      + '<h4>Levers</h4><ul>' + nd.levers.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>'
      + (mine.length ? '<h4>Market reference</h4><ul class="refs">' + mine.map(refLine).join('') + '</ul>' : '<h4>Market reference</h4><p class="need">None: this gate turns on the deal\'s own documents.</p>')
      + '</details>';
  }
  function card(c, nd) {
    return '<article class="gate ' + c.status + (c.binding ? ' binding' : '') + '" data-n="' + c.n + '">'
      + '<header><span class="no">' + c.n + '</span><h3>' + esc(c.name) + '</h3><span class="pill ' + c.status + '">' + esc(c.label) + '</span></header>'
      + '<dl><dt>Deal</dt><dd>' + esc(c.value) + '</dd><dt>Gate</dt><dd>' + esc(c.threshold) + '</dd></dl>'
      + '<footer>' + (c.gap ? '<span class="gap ' + (c.headroom >= 0 ? 'up' : 'down') + '">' + (c.headroom >= 0 ? 'Headroom ' : 'Short by ') + esc(c.gap.replace(/^[+-]/, '')) + '</span>' : '') + (c.binding ? '<span class="bind">Binding gate</span>' : '') + '<span class="tag ' + (S.TIME_SENSITIVE[c.n] ? 'time' : 'fixed') + '" title="' + esc(S.TIME_SENSITIVE[c.n] || 'Set by the deal, not the market') + '">' + (S.TIME_SENSITIVE[c.n] ? 'Market-linked' : 'Fixed') + '</span></footer>'
      + '<div class="slot">' + needHtml(nd, c) + '</div>'
      + '</article>';
  }
  function render() {
    syncExit();
    const f = read();
    try { localStorage.setItem(KEY, JSON.stringify(f)); } catch (e) { /* private mode */ }
    const res = S.screen(f, cfg);
    if (!res.ok) {
      verdict.innerHTML = '';
      out.innerHTML = '<div class="empty"><h2>14 gates</h2><p>Enter ' + esc(res.missing.join(', ')) + ' to screen the deal.</p></div>';
      return;
    }
    const x = res.figures;
    verdict.innerHTML = '<div class="score"><b>' + res.passed + '</b><span>of 14 cleared</span></div>'
      + '<div class="tally"><span class="t fail">' + res.failed + ' fail</span><span class="t evidence">' + res.evidence + ' awaiting evidence</span>' + (res.open ? '<span class="t open">' + res.open + ' not testable</span>' : '') + '</div>';
    const ceil = '<div class="clear" id="clear"><span class="lbl">All gates on the numbers clear at</span><span class="wait">Working out…</span></div>';
    const kpis = ''
      + '<div class="kpi"><span>All-in cost</span><b>' + money(x.allIn) + '</b></div>'
      + '<div class="kpi"><span>Stabilised NOI</span><b>' + money(x.noi) + '</b></div>'
      + '<div class="kpi"><span>Yield on cost (NOI)</span><b>' + pct(x.yieldOnCost) + '</b></div>'
      + '<div class="kpi"><span>Exit value</span><b>' + money(x.exitValue) + '</b><span class="sub">' + pct(x.exitYield) + ' on NOI</span></div>'
      + '<div class="kpi"><span>Unlevered IRR</span><b>' + pct(x.unleveredIrr) + '</b></div>'
      + '<div class="kpi"><span>Levered IRR</span><b>' + pct(x.leveredIrr) + '</b><span class="sub">' + (x.multiple == null ? '' : x.multiple.toFixed(2) + 'x multiple') + '</span></div>'
      + '<div class="kpi"><span>Equity in</span><b>' + money(x.equity) + '</b><span class="sub">Loan ' + money(x.debt) + '</span></div>';
    const groups = res.groups.map(function (g) {
      const list = res.cards.filter(function (c) { return g[2].indexOf(c.n) >= 0; });
      return '<div class="grp"><h2>' + esc(g[1]) + '<span>' + list.filter(function (c) { return c.status === 'pass'; }).length + ' of ' + list.length + '</span></h2><div class="cards">' + list.map(function (c) { return card(c, null); }).join('') + '</div></div>';
    }).join('');
    const costs = '<p class="basis">Acquisition costs ' + money(x.acquisition) + ' · works ' + money(x.works) + (res.worksTyped ? '' : ' (house allowance)') + ' · running costs ' + money(x.opex) + ' a year · rent share ' + (+x.ownerSharePct).toFixed(1) + '% of contract income' + (x.leaseUpMonths ? ' · ' + x.leaseUpMonths + ' months empty at the start' : '') + '</p>';
    out.innerHTML = ceil + '<div class="kpis">' + kpis + '</div><p class="take">' + esc(res.takeaway) + '</p>' + groups + costs
      + '<section class="panel" id="sens"></section><section class="panel" id="scen"></section><section class="panel" id="mkt"></section>';
    clearTimeout(extraTimer);
    extraTimer = setTimeout(function () { extras(f, res); }, 30);
  }

  function extras(f, res) {
    const ca = S.clearAt(f, cfg);
    const el = document.getElementById('clear');
    if (el && ca) {
      const x = res.figures;
      const parts = [];
      parts.push('<div class="ci"><span>Price</span><b>' + (ca.price == null ? 'None at this rent' : money(ca.price)) + '</b>' + (ca.price == null ? '' : '<span class="sub">' + (ca.price >= x.price ? money(ca.price - x.price) + ' above the price' : money(x.price - ca.price) + ' below the price') + '</span>') + '</div>');
      parts.push('<div class="ci"><span>Entry yield, NOI over price</span><b>' + (ca.entryYield == null ? 'n/a' : pct(ca.entryYield)) + '</b><span class="sub">Now ' + pct(x.noi / x.price) + '</span></div>');
      parts.push('<div class="ci"><span>Or rent at this price</span><b>' + (ca.rent == null ? 'None' : money(ca.rent) + ' a year') + '</b><span class="sub">' + (ca.rent == null ? 'Gates ' + ca.rentBlockers.join(', ') + ' still fail' : 'Now ' + money(x.rent)) + '</span></div>');
      parts.push('<div class="ci"><span>Or exit yield at this price</span><b>' + (ca.exitYield == null ? 'None' : 'At most ' + pct(ca.exitYield)) + '</b><span class="sub">' + (ca.exitYield == null ? 'Gates ' + ca.exitBlockers.join(', ') + ' fail at any exit yield' : 'Exit value ' + money(ca.exitValue) + ', now ' + pct(x.exitYield)) + '</span></div>');
      el.innerHTML = '<span class="lbl">All gates on the numbers clear at</span><div class="cis">' + parts.join('') + '</div>'
        + (ca.awaiting.length ? '<span class="aw">Then awaiting evidence on gate ' + ca.awaiting.join(', ') + '</span>' : '');
    }
    const nds = S.needs(f, cfg) || [];
    nds.forEach(function (nd) {
      const slot = out.querySelector('.gate[data-n="' + nd.n + '"] .slot');
      const c = res.cards[nd.n - 1];
      if (slot) slot.innerHTML = needHtml(nd, c);
    });
    drawGrid(f);
    drawScenarios(f);
    drawMarket();
  }
  function drawGrid(f) {
    const box = document.getElementById('sens');
    if (!box) return;
    const g = S.grid(f, cfg, gridAxis);
    if (!g) { box.innerHTML = ''; return; }
    const head = '<tr><th>' + (g.axis === 'exit' ? 'Exit yield' : 'Rent, £ a year') + ', by price</th>' + g.cols.map(function (c) { return '<th class="' + (c.d === 0 ? 'base' : '') + '">' + money(c.price) + '<span>' + (c.d === 0 ? 'asking' : (c.d > 0 ? '+' : '') + Math.round(c.d * 100) + '%') + '</span></th>'; }).join('') + '</tr>';
    const body = g.rows.map(function (r) {
      return '<tr><th class="' + (r.base ? 'base' : '') + '">' + esc(r.label) + '</th>' + r.cells.map(function (c, i) {
        const k = c.fails == null ? 'na' : c.fails === 0 ? 'ok' : c.fails <= 2 ? 'near' : 'bad';
        return '<td class="' + k + (r.base && g.cols[i].d === 0 ? ' here' : '') + '">' + (c.fails == null ? 'n/a' : c.fails === 0 ? 'None fail' : c.fails + ' fail') + '</td>';
      }).join('') + '</tr>';
    }).join('');
    box.innerHTML = '<div class="ph"><h2>Sensitivity</h2><div class="seg mini" role="tablist"><button type="button" data-axis="rent" class="' + (g.axis === 'rent' ? 'on' : '') + '">Price and rent</button><button type="button" data-axis="exit" class="' + (g.axis === 'exit' ? 'on' : '') + '">Price and exit yield</button></div></div>'
      + '<p class="ps">Gates failing at each point. Each cell is a full run of the model.</p><div class="tw"><table class="grid">' + head + body + '</table></div>';
    box.querySelectorAll('[data-axis]').forEach(function (b) { b.addEventListener('click', function () { gridAxis = b.getAttribute('data-axis'); drawGrid(read()); }); });
  }
  function drawScenarios(f) {
    const box = document.getElementById('scen');
    if (!box) return;
    const list = S.scenarios(f, cfg, market) || [];
    const rows = list.map(function (s) {
      if (!s.ok) return '<tr><td>' + esc(s.name) + '</td><td colspan="5">Not testable</td></tr>';
      return '<tr><td><b>' + esc(s.name) + '</b>' + (s.timeSensitive ? ' <span class="tag time">Market-linked</span>' : '') + '<span class="basis2">' + esc(s.basis) + '</span></td>'
        + '<td class="num">' + s.passed + ' of 14</td><td class="num">' + (s.failed ? s.failed + ' (gate ' + s.failing.join(', ') + ')' : 'None') + '</td>'
        + '<td class="num">' + pct(s.leveredIrr) + '</td><td class="num">' + (s.multiple == null ? 'n/a' : s.multiple.toFixed(2) + 'x') + '</td><td class="num">' + (s.ceiling == null ? 'None' : money(s.ceiling)) + '</td></tr>';
    }).join('');
    box.innerHTML = '<div class="ph"><h2>Scenarios</h2></div><p class="ps">The same deal against other hurdle settings and exits. The base case above is unchanged.</p>'
      + '<div class="tw"><table class="scn"><tr><th>Scenario</th><th>Cleared</th><th>Failing</th><th>Levered IRR</th><th>Multiple</th><th>Clears every gate at</th></tr>' + rows + '</table></div>';
  }
  function drawMarket() {
    const box = document.getElementById('mkt');
    if (!box) return;
    if (!refs.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="ph"><h2>Market references</h2></div><p class="ps">Published figures, dated and linked. Context for the gates only: none of them feeds the underwriting.</p>'
      + '<ul class="refs big">' + refs.map(function (r) { return refLine(r).replace('</li>', ' · gate ' + r.gates.join(', ') + '</li>'); }).join('') + '</ul>'
      + (notPublic.length ? '<h4>Not publicly available</h4><ul class="np">' + notPublic.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' : '');
  }

  // Market references: Bank of England rates on file, the forecasts file, and its dated references.
  function buildRefs(F, R) {
    const list = [];
    const ser = (R && R.series) || {};
    const boe = function (key, gates) {
      const x = ser[key];
      if (x && x.latest != null) list.push({metric: x.name, value: (+x.latest).toFixed(2) + '%', source: 'Bank of England', published: x.latest_day, url: R.source_url, gates: gates});
    };
    boe('gilt_5y', [2, 4, 6]); boe('gilt_10y', [2, 4, 6]); boe('bank_rate', [7, 9, 10]); boe('sonia', [7, 9, 10]);
    if (ser.gilt_5y) { market.gilt5 = ser.gilt_5y.latest / 100; market.giltDay = dayText(ser.gilt_5y.latest_day); }
    if (ser.gilt_10y) market.gilt10 = ser.gilt_10y.latest / 100;
    if (ser.bank_rate) market.bankRateNow = ser.bank_rate.latest / 100;
    const rf = (F && F.references) || {};
    (rf.items || []).forEach(function (r) {
      list.push(r);
      if (r.key === 'gs_bank_rate' && r.bankRate != null) { market.bankRateFwd = r.bankRate; market.bankRateSource = r.source + ', ' + dayText(r.published); }
      if (r.key === 'kf_sfh_regional' && r.high != null) { market.marketExitYield = r.high; market.marketExitSource = r.source + ' prime regional single family housing, top of range, ' + dayText(r.published); }
    });
    notPublic = rf.not_public || [];
    const five = function (arr, what, gates) {
      (arr || []).forEach(function (s) {
        const v = s.five_year && s.five_year.UK;
        if (v != null) list.push({metric: 'UK ' + what + ', five years 2027 to 2031', value: (v > 0 ? '+' : '') + v + '%', source: s.name, published: s.published, url: s.url, gates: gates});
      });
    };
    five(F && F.prices, 'house prices', [8, 12]);
    five(F && F.rents, 'rents', [3, 12]);
    return list;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(render, 250); }

  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
  form.addEventListener('submit', function (e) { e.preventDefault(); render(); });
  document.getElementById('reset').addEventListener('click', function () {
    form.reset(); fillDefaults();
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    render();
  });

  fetch('../data/market-entry/gates.json', {cache: 'no-cache'}).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (json) {
    cfg = json;
    document.getElementById('asof').textContent = 'Gate thresholds as at ' + (json.updated || 'n/a');
    fillDefaults();
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
    if (saved) write(saved);
    render();
    const opt = function (url) { return fetch(url, {cache: 'no-cache'}).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
    Promise.all([opt('../data/market/forecasts.json'), opt('../data/market/rates.json')]).then(function (x) {
      refs = buildRefs(x[0], x[1]);
      render();
    });
  }).catch(function () {
    out.innerHTML = '<div class="empty"><h2>Gate thresholds not loaded</h2><p>data/market-entry/gates.json could not be read, so no gate is tested.</p></div>';
  });
})();
