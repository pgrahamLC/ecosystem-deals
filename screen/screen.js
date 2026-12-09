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
      if (el.type === 'checkbox') { o[el.name] = el.checked ? el.value : ''; return; }
      o[el.name] = el.value;
    });
    return o;
  }
  function write(o) {
    Array.prototype.forEach.call(form.elements, function (el) {
      if (!el.name || o[el.name] == null) return;
      if (el.type === 'radio' || el.type === 'checkbox') el.checked = el.value === o[el.name];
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
    const sub = !!(form.elements.structure && form.elements.structure.checked);
    form.querySelectorAll('[data-sub]').forEach(function (el) { el.hidden = !sub; });
    form.querySelectorAll('[data-direct]').forEach(function (el) { el.hidden = sub; });
    document.getElementById('homes-label').textContent = form.elements.form.value === 'hmo' ? 'Rooms' : 'Homes';
  }

  function dayText(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? +m[3] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : '';
  }
  function refLine(r) {
    return '<li><b>' + esc(r.metric) + ':</b> ' + esc(r.value) + ' · <a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.source) + ', ' + esc(dayText(r.published)) + '</a></li>';
  }
  let passBy = {};
  function optLine(o) {
    return '<li>' + esc(o.text) + (o.clearsAll ? ' <span class="ok">clears every gate</span>' : '') + (o.breaks.length ? ' <span class="brk">breaks gate ' + o.breaks.join(', ') + '</span>' : '') + '</li>';
  }
  function needHtml(nd, c) {
    if (!nd) return '';
    const solved = passBy[c.n];
    if (solved && solved.options.length) {
      return '<details class="more" open><summary>How it can pass</summary><p class="need">Any one of these, everything else as typed:</p><ul class="opts">' + solved.options.slice(0, 5).map(optLine).join('') + '</ul>'
        + (solved.noLever.length ? '<p class="need">No change in ' + esc(solved.noLever.join(', ').toLowerCase()) + ' clears it on its own.</p>' : '') + '</details>';
    }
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
    return '<article class="gate ' + c.status + (c.binding ? ' binding' : '') + (c.label === 'Not applicable' ? ' na' : '') + '" data-n="' + c.n + '">'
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
    const nm = String(f.name || '').trim();
    document.getElementById('dname').textContent = nm ? 'Showing: ' + nm + (f.structure === 'sub' ? ' · Mack as sub-operator under ' + (String(f.headOperator || '').trim() || 'a head operator') : '') : '';
    document.title = (nm ? nm + ' · ' : '') + 'Deal screen · Laurito Capital';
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
    out.innerHTML = (res.failed ? '<section class="why" id="why"><h2>Why it fails and how to pass</h2><p class="wait">Working out each move…</p></section>' : '') + ceil + '<div class="kpis">' + kpis + '</div><p class="take">' + esc(res.takeaway) + '</p>' + groups + costs
      + '<section class="panel" id="sens"></section><section class="panel" id="scen"></section><section class="panel" id="mkt"></section>';
    clearTimeout(extraTimer);
    extraTimer = setTimeout(function () { extras(f, res); }, 30);
  }

  function whyHtml(h) {
    if (!h) return '';
    const parts = ['<h2>Why it fails and how to pass</h2>'];
    parts.push('<p>Fails on gate ' + h.failing.join(', ') + '. Each move below is worked through the model on its own, with everything else as typed.</p>');
    if (h.all.length) parts.push('<h3>One move that clears every gate on the numbers</h3><ul class="opts">' + h.all.slice(0, 4).map(function (o) { return '<li>' + esc(o.text) + '</li>'; }).join('') + '</ul>');
    else if (h.pairs.length) parts.push('<h3>No single move clears every gate. Two moves together do</h3><ul class="opts">' + h.pairs.map(function (x) { return '<li>' + esc(x.first.text) + ', and ' + esc(x.second.text.charAt(0).toLowerCase() + x.second.text.slice(1)) + '</li>'; }).join('') + '</ul>');
    else parts.push('<h3>No one or two moves tested here clear every gate</h3>');
    parts.push('<h3>Gate by gate</h3><div class="whyg">' + h.gates.map(function (g) {
      const best = g.options.slice(0, 3);
      return '<div class="wg"><b>' + g.n + ' · ' + esc(g.name) + '</b><span class="wv">' + esc(g.value) + ' against ' + esc(g.threshold) + '</span>'
        + (best.length ? '<ul class="opts">' + best.map(optLine).join('') + '</ul>' : '<p class="need">No single change tested here clears it.</p>') + '</div>';
    }).join('') + '</div>');
    if (h.evidence.length) parts.push('<h3>Then evidence on file</h3><ul class="opts">' + h.evidence.map(function (e) { return '<li><b>' + e.n + ' · ' + esc(e.name) + ':</b> ' + esc(e.need) + '</li>'; }).join('') + '</ul>');
    return parts.join('');
  }
  function extras(f, res) {
    const h = res.failed ? S.howToPass(f, cfg) : null;
    passBy = {};
    if (h) h.gates.forEach(function (g) { passBy[g.n] = g; });
    const why = document.getElementById('why');
    if (why) why.innerHTML = whyHtml(h);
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

  // ---------- Saving: named deals on this computer and, with the team passcode, for the team ----------
  // Team saves share the Model's team store, under names that start "Screen · " so each page lists only its own.
  const LIB = 'lc.screen.library.v1', PASSKEY = 'dealsAskPass', WHOKEY = 'ed-deal-user', PREFIX = 'Screen · ';
  const msg = document.getElementById('msg');
  const pick = document.getElementById('saved');
  let teamList = null;
  function lib() { try { return JSON.parse(localStorage.getItem(LIB) || '[]'); } catch (e) { return []; } }
  function say(t) { msg.textContent = t; }
  function teamCfg() { return window.SCREEN_TEAM && window.SCREEN_TEAM.url ? window.SCREEN_TEAM : null; }
  async function teamCall(action, extra) {
    const c = teamCfg();
    if (!c) return {error: 'off'};
    let pass = ''; try { pass = localStorage.getItem(PASSKEY) || ''; } catch (e) { pass = ''; }
    if (!pass) { pass = String(window.prompt('Team passcode (the same one Ask Deals uses). It is asked once on this computer.') || '').trim(); if (!pass) return {error: 'no_passcode'}; }
    let r;
    try { r = await fetch(c.url, {method: 'POST', headers: {'content-type': 'application/json', apikey: c.key, Authorization: 'Bearer ' + c.key}, body: JSON.stringify(Object.assign({passcode: pass, action: action}, extra || {}))}); } catch (e) { return {error: 'unreachable'}; }
    let data = null; try { data = await r.json(); } catch (e) { data = null; }
    if (r.status === 401) { try { localStorage.removeItem(PASSKEY); } catch (e) { /* ignore */ } return {error: 'wrong_passcode'}; }
    if (!r.ok) return {error: (data && data.error) || 'failed'};
    try { localStorage.setItem(PASSKEY, pass); } catch (e) { /* ignore */ }
    return data || {};
  }
  function fillSaved(current) {
    const local = lib();
    const team = (teamList || []).filter(function (x) { return String(x.name).indexOf(PREFIX) === 0; });
    pick.innerHTML = '<option value="">' + (local.length || team.length ? 'Choose a saved deal' : 'None saved yet') + '</option>'
      + (team.length ? '<optgroup label="Team">' + team.map(function (x) { const n = x.name.slice(PREFIX.length); return '<option value="team:' + esc(n) + '"' + (current === n ? ' selected' : '') + '>' + esc(n) + (x.savedBy ? ' (' + esc(x.savedBy) + ')' : '') + '</option>'; }).join('') + '</optgroup>' : '')
      + (local.length ? '<optgroup label="This computer">' + local.map(function (x) { return '<option value="local:' + esc(x.name) + '"' + (current === x.name && !team.some(function (t) { return t.name === PREFIX + x.name; }) ? ' selected' : '') + '>' + esc(x.name) + ' (' + esc(x.savedAt) + ')</option>'; }).join('') + '</optgroup>' : '');
  }
  async function refreshTeam() {
    let pass = ''; try { pass = localStorage.getItem(PASSKEY) || ''; } catch (e) { pass = ''; }
    if (!teamCfg() || !pass) { fillSaved(read().name); return; }
    const out = await teamCall('deals.list');
    if (!out.error) teamList = Array.isArray(out.deals) ? out.deals : [];
    fillSaved(read().name);
  }
  async function saveAs(asNew) {
    let name = String(form.elements.name.value || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!name || asNew) {
      const asked = window.prompt('Name this deal', asNew && name ? name + ' (copy)' : name);
      if (asked == null) return;
      name = String(asked).replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    if (!name) { say('Not saved. Give the deal a name.'); return; }
    // The name is the deal's own: a copy gets the new name on screen, in the list and in the team store.
    form.elements.name.value = name;
    const f = read();
    let by = ''; try { by = localStorage.getItem(WHOKEY) || ''; } catch (e) { by = ''; }
    if (!by) { by = String(window.prompt('Your name, so the list shows who saved it') || '').trim(); if (by) try { localStorage.setItem(WHOKEY, by); } catch (e) { /* ignore */ } }
    const list = lib().filter(function (x) { return x.name !== name; });
    list.unshift({name: name, savedAt: new Date().toISOString().slice(0, 10), by: by, form: f});
    try { localStorage.setItem(LIB, JSON.stringify(list.slice(0, 150))); } catch (e) { say('Not saved: this browser blocked saving.'); return; }
    try { localStorage.setItem(KEY, JSON.stringify(f)); } catch (e) { /* ignore */ }
    if (!teamCfg()) { say('Saved "' + name + '" on this computer.'); fillSaved(name); return; }
    const out = await teamCall('deals.save', {name: PREFIX + name, by: by, deal: {schema: 'ed-screen-1', title: name, form: f, thresholds: cfg && cfg.updated}});
    say(out.error ? 'Saved "' + name + '" on this computer, but not for the team (' + out.error.replace(/_/g, ' ') + ').' : 'Saved "' + name + '" for the team and on this computer.');
    await refreshTeam();
    render();
  }
  async function openSaved(v) {
    if (!v) return;
    let f = null;
    if (v.indexOf('local:') === 0) { const x = lib().find(function (i) { return i.name === v.slice(6); }); f = x && x.form; }
    else if (v.indexOf('team:') === 0) {
      const out = await teamCall('deals.get', {name: PREFIX + v.slice(5)});
      if (out.error || !out.deal) { say('That team deal did not open (' + String(out.error || 'not found').replace(/_/g, ' ') + ').'); return; }
      f = out.deal.form;
    }
    if (!f) { say('That deal did not open.'); return; }
    form.reset(); fillDefaults(); write(f);
    say('Opened "' + (f.name || '') + '".');
    render();
  }
  document.getElementById('save').addEventListener('click', function () { saveAs(false); });
  document.getElementById('save-as').addEventListener('click', function () { saveAs(true); });
  pick.addEventListener('change', function () { openSaved(pick.value); });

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
    refreshTeam();
    const opt = function (url) { return fetch(url, {cache: 'no-cache'}).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
    Promise.all([opt('../data/market/forecasts.json'), opt('../data/market/rates.json')]).then(function (x) {
      refs = buildRefs(x[0], x[1]);
      render();
    });
  }).catch(function () {
    out.innerHTML = '<div class="empty"><h2>Gate thresholds not loaded</h2><p>data/market-entry/gates.json could not be read, so no gate is tested.</p></div>';
  });
})();
