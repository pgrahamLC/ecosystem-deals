/* Deal screen page: reads the form, runs ScreenModel, draws the 14 gate cards. */
(function () {
  'use strict';
  const KEY = 'lc.screen.v1';
  const S = window.ScreenModel, G = window.GatesModel;
  const form = document.getElementById('form');
  const out = document.getElementById('out');
  const verdict = document.getElementById('verdict');
  let cfg = null, timer = null;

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

  function card(c) {
    return '<article class="gate ' + c.status + (c.binding ? ' binding' : '') + '">'
      + '<header><span class="no">' + c.n + '</span><h3>' + esc(c.name) + '</h3><span class="pill ' + c.status + '">' + esc(c.label) + '</span></header>'
      + '<dl><dt>Deal</dt><dd>' + esc(c.value) + '</dd><dt>Gate</dt><dd>' + esc(c.threshold) + '</dd></dl>'
      + (c.gap || c.binding ? '<footer>' + (c.gap ? '<span class="gap ' + (c.headroom >= 0 ? 'up' : 'down') + '">' + (c.headroom >= 0 ? 'Headroom ' : 'Short by ') + esc(c.gap.replace(/^[+-]/, '')) + '</span>' : '') + (c.binding ? '<span class="bind">Binding gate</span>' : '') + '</footer>' : '')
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
    const ceil = res.ceiling == null
      ? '<div class="kpi wide"><span>Price that clears every gate on the numbers</span><b>None at this rent</b></div>'
      : '<div class="kpi wide ' + (res.ceilingGap >= 0 ? 'up' : 'down') + '"><span>Price that clears every gate on the numbers</span><b>' + money(res.ceiling) + '</b><span class="sub">' + (res.ceilingGap >= 0 ? money(res.ceilingGap) + ' above the price' : money(-res.ceilingGap) + ' below the price') + '</span></div>';
    const kpis = ceil
      + '<div class="kpi"><span>All-in cost</span><b>' + money(x.allIn) + '</b></div>'
      + '<div class="kpi"><span>Stabilised NOI</span><b>' + money(x.noi) + '</b></div>'
      + '<div class="kpi"><span>Yield on cost (NOI)</span><b>' + pct(x.yieldOnCost) + '</b></div>'
      + '<div class="kpi"><span>Exit value</span><b>' + money(x.exitValue) + '</b><span class="sub">' + pct(x.exitYield) + ' on NOI</span></div>'
      + '<div class="kpi"><span>Unlevered IRR</span><b>' + pct(x.unleveredIrr) + '</b></div>'
      + '<div class="kpi"><span>Levered IRR</span><b>' + pct(x.leveredIrr) + '</b><span class="sub">' + (x.multiple == null ? '' : x.multiple.toFixed(2) + 'x multiple') + '</span></div>'
      + '<div class="kpi"><span>Equity in</span><b>' + money(x.equity) + '</b><span class="sub">Loan ' + money(x.debt) + '</span></div>';
    const groups = res.groups.map(function (g) {
      const list = res.cards.filter(function (c) { return g[2].indexOf(c.n) >= 0; });
      return '<div class="grp"><h2>' + esc(g[1]) + '<span>' + list.filter(function (c) { return c.status === 'pass'; }).length + ' of ' + list.length + '</span></h2><div class="cards">' + list.map(card).join('') + '</div></div>';
    }).join('');
    const costs = '<p class="basis">Acquisition costs ' + money(x.acquisition) + ' · works ' + money(x.works) + (res.worksTyped ? '' : ' (house allowance)') + ' · running costs ' + money(x.opex) + ' a year · rent share ' + (+x.ownerSharePct).toFixed(1) + '% of contract income' + (x.leaseUpMonths ? ' · ' + x.leaseUpMonths + ' months empty at the start' : '') + '</p>';
    out.innerHTML = '<div class="kpis">' + kpis + '</div><p class="take">' + esc(res.takeaway) + '</p>' + groups + costs;
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(render, 120); }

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
  }).catch(function () {
    out.innerHTML = '<div class="empty"><h2>Gate thresholds not loaded</h2><p>data/market-entry/gates.json could not be read, so no gate is tested.</p></div>';
  });
})();
