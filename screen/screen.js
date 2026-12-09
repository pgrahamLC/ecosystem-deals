/* Deal screen page: shows the deal open or saved in the Model, through the Model itself (a hidden copy of
   index.html#deal and its lcGates API), so the 14 cards, how to pass and the sensitivity are the Model's own numbers. */
(function () {
  'use strict';
  const VIEW = 'lc.screen.view.v1', LIBKEY = 'ed-deal-library-v1', PASSKEY = 'dealsAskPass', PREFIX = 'Screen · ';
  const S = window.ScreenModel, G = window.GatesModel;
  const out = document.getElementById('out');
  const verdict = document.getElementById('verdict');
  const pick = document.getElementById('pick');
  const sub = document.getElementById('sub');
  const msg = document.getElementById('msg');
  const frame = document.getElementById('model');
  let refs = [], notPublic = [], market = {}, gridAxis = 'price', teamList = null, view = {pick: 'open', sub: false}, passBy = {}, ready = false, other = false;

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"]/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]; }); }
  function money(v) { return v == null || !isFinite(v) ? 'n/a' : (v < 0 ? '−' : '') + '£' + Math.round(Math.abs(v)).toLocaleString('en-GB'); }
  function pct(v) { return v == null || !isFinite(v) ? 'n/a' : ((v * 100).toFixed(1) + '%').replace('-', '−'); }
  function say(t) { msg.textContent = t || ''; }
  function api() { try { const w = frame.contentWindow; return w && !w.__screenOld ? w.lcGates : null; } catch (e) { return null; } }
  function saveView() { try { localStorage.setItem(VIEW, JSON.stringify(view)); } catch (e) { /* private mode */ } }
  try { Object.assign(view, JSON.parse(localStorage.getItem(VIEW) || '{}')); } catch (e) { /* ignore */ }
  sub.checked = !!view.sub;

  function dayText(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? +m[3] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : '';
  }
  function refLine(r) {
    return '<li><b>' + esc(r.metric) + ':</b> ' + esc(r.value) + ' · <a href="' + esc(r.url) + '" target="_blank" rel="noopener">' + esc(r.source) + ', ' + esc(dayText(r.published)) + '</a></li>';
  }
  function optLine(o) {
    return '<li>' + esc(o.text) + (o.clearsAll ? ' <span class="ok">clears every gate</span>' : '') + (o.breaks.length ? ' <span class="brk">breaks gate ' + o.breaks.join(', ') + '</span>' : '') + '</li>';
  }
  function needHtml(c) {
    const solved = passBy[c.n];
    if (solved && solved.options.length) {
      return '<details class="more" open><summary>How it can pass</summary><p class="need">Any one of these, everything else as in the Model:</p><ul class="opts">' + solved.options.slice(0, 5).map(optLine).join('') + '</ul>'
        + (solved.noLever.length ? '<p class="need">No change in ' + esc(solved.noLever.join(', ').toLowerCase()) + ' clears it on its own.</p>' : '') + '</details>';
    }
    if (c.label === 'Not applicable') return '';
    const levers = S.LEVERS[c.n] || [];
    const mine = refs.filter(function (r) { return r.gates.indexOf(c.n) >= 0; });
    return '<details class="more"><summary>What clears it</summary>'
      + (levers.length ? '<h4>Levers</h4><ul>' + levers.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul>' : '')
      + (mine.length ? '<h4>Market reference</h4><ul class="refs">' + mine.map(refLine).join('') + '</ul>' : '<h4>Market reference</h4><p class="need">None: this gate turns on the deal\'s own documents.</p>')
      + '</details>';
  }
  function card(c) {
    return '<article class="gate ' + c.status + (c.binding ? ' binding' : '') + (c.label === 'Not applicable' ? ' na' : '') + '" data-n="' + c.n + '">'
      + '<header><span class="no">' + c.n + '</span><h3>' + esc(c.name) + '</h3><span class="pill ' + c.status + '">' + esc(c.label) + '</span></header>'
      + '<dl><dt>Deal</dt><dd>' + esc(c.value) + '</dd><dt>Gate</dt><dd>' + esc(c.threshold) + '</dd></dl>'
      + '<footer>' + (c.gap ? '<span class="gap ' + (c.headroom >= 0 ? 'up' : 'down') + '">' + (c.headroom >= 0 ? 'Headroom ' : 'Short by ') + esc(c.gap.replace(/^[+-]/, '')) + '</span>' : '') + (c.binding ? '<span class="bind">Binding gate</span>' : '') + '<span class="tag ' + (S.TIME_SENSITIVE[c.n] ? 'time' : 'fixed') + '" title="' + esc(S.TIME_SENSITIVE[c.n] || 'Set by the deal, not the market') + '">' + (S.TIME_SENSITIVE[c.n] ? 'Market-linked' : 'Fixed') + '</span></footer>'
      + '<div class="slot">' + needHtml(c) + '</div>'
      + '</article>';
  }

  // ---------- the deal list: the Model's open deal, its saved deals on this computer, and team deals ----------
  function lib() { try { const l = JSON.parse(localStorage.getItem(LIBKEY) || '[]'); return Array.isArray(l) ? l.filter(function (x) { return x && x.name && x.deal; }) : []; } catch (e) { return []; } }
  function fillPick() {
    const local = lib();
    const team = (teamList || []).filter(function (x) { return String(x.name || '').indexOf(PREFIX) !== 0; });
    pick.innerHTML = '<option value="open">Open in the Model now</option>'
      + (local.length ? '<optgroup label="Saved on this computer">' + local.map(function (x) { return '<option value="lib:' + esc(x.name) + '">' + esc(x.name) + (x.savedAt ? ' (' + esc(x.savedAt) + ')' : '') + '</option>'; }).join('') + '</optgroup>' : '')
      + (team.length ? '<optgroup label="Team deals">' + team.map(function (x) { return '<option value="team:' + esc(x.name) + '">' + esc(x.name) + (x.savedBy ? ' (' + esc(x.savedBy) + ')' : '') + '</option>'; }).join('') + '</optgroup>' : '');
    pick.value = view.pick;
    if (pick.value !== view.pick) { pick.value = 'open'; }
    document.getElementById('team').hidden = !!teamList;
  }
  async function teamCall(action, extra, ask) {
    const c = window.SCREEN_TEAM;
    if (!c || !c.url) return {error: 'off'};
    let pass = ''; try { pass = localStorage.getItem(PASSKEY) || ''; } catch (e) { pass = ''; }
    if (!pass && ask) pass = String(window.prompt('Team passcode (the same one Ask Deals uses). It is asked once on this computer.') || '').trim();
    if (!pass) return {error: 'no_passcode'};
    let r;
    try { r = await fetch(c.url, {method: 'POST', headers: {'content-type': 'application/json', apikey: c.key, Authorization: 'Bearer ' + c.key}, body: JSON.stringify(Object.assign({passcode: pass, action: action}, extra || {}))}); } catch (e) { return {error: 'unreachable'}; }
    let data = null; try { data = await r.json(); } catch (e) { data = null; }
    if (r.status === 401) { try { localStorage.removeItem(PASSKEY); } catch (e) { /* ignore */ } return {error: 'wrong_passcode'}; }
    if (!r.ok) return {error: (data && data.error) || 'failed'};
    try { localStorage.setItem(PASSKEY, pass); } catch (e) { /* ignore */ }
    return data || {};
  }
  async function teamRefresh(ask) {
    const res = await teamCall('deals.list', null, ask);
    if (!res.error) teamList = Array.isArray(res.deals) ? res.deals : [];
    else if (ask) say('Team deals did not load (' + res.error.replace(/_/g, ' ') + ').');
    fillPick();
  }

  // Loading a saved deal into the hidden Model would also make it the Model's open deal, so everything the Model keeps
  // in this browser is put back as it was afterwards: the Model itself is left exactly as you left it.
  function keepStore() { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; }
  function putStore(o) {
    const now = []; for (let i = 0; i < localStorage.length; i++) now.push(localStorage.key(i));
    now.forEach(function (k) { if (!(k in o)) localStorage.removeItem(k); });
    Object.keys(o).forEach(function (k) { if (localStorage.getItem(k) !== o[k]) localStorage.setItem(k, o[k]); });
  }
  async function choose(v) {
    const L = api();
    if (!L) return;
    view.pick = v || 'open'; saveView();
    let obj = null;
    if (view.pick === 'open') {
      // The hidden Model opened the Model's own open deal when it started. If another deal was shown since, start it again.
      if (other) { other = false; boot(); } else render();
      return;
    }
    if (view.pick.indexOf('lib:') === 0) { const x = lib().find(function (i) { return i.name === view.pick.slice(4); }); obj = x && x.deal; }
    else if (view.pick.indexOf('team:') === 0) {
      say('Opening the team deal…');
      const res = await teamCall('deals.get', {name: view.pick.slice(5)}, true);
      if (res.error || !res.deal) { say('That team deal did not open (' + String(res.error || 'not found').replace(/_/g, ' ') + ').'); return; }
      obj = res.deal;
    }
    if (!obj) { say('That deal did not open.'); return; }
    say('');
    const snap = keepStore();
    try { L.load(obj); other = true; } catch (e) { /* shown below */ }
    putStore(snap);
    render();
  }

  function render() {
    const L = api();
    view.sub = sub.checked; saveView();
    const info = L && L.loaded();
    if (!info) {
      verdict.innerHTML = '';
      document.getElementById('dname').textContent = '';
      out.innerHTML = '<div class="empty"><h2>No deal open in the Model</h2><p>Open or save a deal in the <a href="../index.html#deal">Model</a>, or pick a saved one here.</p></div>';
      return;
    }
    const scored = L.current();
    if (!scored || scored.error || !scored.gates) {
      verdict.innerHTML = '';
      out.innerHTML = '<div class="empty"><h2>The Model could not run this deal</h2><p>' + esc((scored && scored.error) || 'Check its inputs in the Model.') + '</p></div>';
      return;
    }
    const res = S.fromGates(scored, {headOperator: view.sub});
    const scen = (info.scenarios || []).find(function (x) { return x.id === info.scenario; });
    const nm = info.title || 'Untitled deal';
    document.getElementById('dname').textContent = 'Showing: ' + nm + (scen ? ' · ' + scen.name : '') + (view.sub ? ' · Mack paid by a head operator' : '');
    document.title = nm + ' · Deal screen · Laurito Capital';
    const x = L.figures() || {};
    const y = L.yields() || {};
    verdict.innerHTML = '<div class="score"><b>' + res.passed + '</b><span>of 14 cleared</span></div>'
      + '<div class="tally"><span class="t fail">' + res.failed + ' fail</span><span class="t evidence">' + res.evidence + ' awaiting evidence</span>' + (res.open ? '<span class="t open">' + res.open + ' not testable</span>' : '') + '</div>';
    const kpis = ''
      + '<div class="kpi"><span>Price</span><b>' + money(x.price) + '</b></div>'
      + '<div class="kpi"><span>All-in cost</span><b>' + money(x.allIn) + '</b></div>'
      + '<div class="kpi"><span>NOI</span><b>' + money(x.noi) + '</b></div>'
      + '<div class="kpi"><span>Yield on cost</span><b>' + pct(x.yoc) + '</b></div>'
      + '<div class="kpi"><span>Exit value</span><b>' + money(x.exitValue) + '</b>' + (y.exit ? '<span class="sub">' + (+y.exit).toFixed(2) + '% exit NIY</span>' : '') + '</div>'
      + '<div class="kpi"><span>Unlevered IRR</span><b>' + pct(x.unlevered) + '</b></div>'
      + '<div class="kpi"><span>Levered IRR</span><b>' + pct(x.levered) + '</b><span class="sub">' + (x.multiple == null ? '' : x.multiple.toFixed(2) + 'x multiple') + '</span></div>';
    const shown = Object.assign({}, scored, {gates: scored.gates.map(function (g) { return view.sub && g.n === 13 ? Object.assign({}, g, {status: 'pass'}) : g; })});
    const groups = (res.groups || []).map(function (g) {
      const list = res.cards.filter(function (c) { return g[2].indexOf(c.n) >= 0; });
      return '<div class="grp"><h2>' + esc(g[1]) + '<span>' + list.filter(function (c) { return c.status === 'pass'; }).length + ' of ' + list.length + '</span></h2><div class="cards">' + list.map(card).join('') + '</div></div>';
    }).join('');
    passBy = {};
    out.innerHTML = (res.failed ? '<section class="why" id="why"><h2>Why it fails and how to pass</h2><p class="wait">Working out each move in the Model…</p></section>' : '')
      + '<div class="kpis">' + kpis + '</div><p class="take">' + esc(G.takeaway(shown)) + '</p>' + groups
      + '<section class="panel" id="sens"></section><section class="panel" id="mkt"></section>';
    drawGrid();
    drawMarket();
    if (res.failed) setTimeout(function () { drawPass(res); }, 30);
  }
  function whyHtml(h) {
    if (!h) return '';
    const parts = ['<h2>Why it fails and how to pass</h2>'];
    parts.push('<p>Fails on gate ' + h.failing.join(', ') + '. Each move below is worked through the model on its own, with everything else as in the Model.</p>');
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
  function drawPass(res) {
    const L = api();
    let h = null;
    try { h = L && L.pass ? L.pass() : null; } catch (e) { h = null; }
    if (h && view.sub) {
      h.gates = h.gates.filter(function (g) { return g.n !== 13; });
      h.failing = h.failing.filter(function (n) { return n !== 13; });
    }
    const why = document.getElementById('why');
    if (!h || !h.failing.length) { if (why) why.remove(); return; }
    h.gates.forEach(function (g) { passBy[g.n] = g; });
    if (why) why.innerHTML = whyHtml(h);
    res.cards.forEach(function (c) {
      const slot = out.querySelector('.gate[data-n="' + c.n + '"] .slot');
      if (slot) slot.innerHTML = needHtml(c);
    });
  }
  const AXES = [['price', 'Price'], ['rent', 'Rent'], ['rate', 'Loan rate'], ['ltv', 'Loan size'], ['hold', 'Exit year']];
  function drawGrid() {
    const box = document.getElementById('sens');
    const L = api();
    if (!box || !L) return;
    let g = null;
    try { g = L.grid(gridAxis); } catch (e) { g = null; }
    const tabs = '<div class="seg mini" role="tablist">' + AXES.map(function (a) { return '<button type="button" data-axis="' + a[0] + '" class="' + (a[0] === gridAxis ? 'on' : '') + '">' + a[1] + '</button>'; }).join('') + '</div>';
    if (!g) { box.innerHTML = '<div class="ph"><h2>Sensitivity</h2>' + tabs + '</div><p class="ps">The Model has no sensitivity for this deal on this measure.</p>'; }
    else {
      const name = AXES.find(function (a) { return a[0] === g.axis; })[1];
      const head = '<tr><th>' + esc(name) + ', by exit NIY</th>' + g.cols.map(function (c) { return '<th class="' + (c.entered ? 'base' : '') + '">' + (Math.round(c.niy * 100) / 100).toFixed(2) + '%</th>'; }).join('') + '</tr>';
      const body = g.rows.map(function (r) {
        return '<tr><th class="' + (r.entered ? 'base' : '') + '">' + esc(r.label) + '</th>' + r.cells.map(function (c, i) {
          return '<td class="' + (r.entered && g.cols[i].entered ? 'here' : '') + '">' + (c && c.levered != null && isFinite(c.levered) ? pct(c.levered) : 'n/a') + '</td>';
        }).join('') + '</tr>';
      }).join('');
      box.innerHTML = '<div class="ph"><h2>Sensitivity</h2>' + tabs + '</div><p class="ps">Levered IRR from the Model. Each cell reruns the Model with that exit NIY and that ' + esc(name.toLowerCase()) + '.</p><div class="tw"><table class="grid">' + head + body + '</table></div>';
    }
    box.querySelectorAll('[data-axis]').forEach(function (b) { b.addEventListener('click', function () { gridAxis = b.getAttribute('data-axis'); drawGrid(); }); });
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

  pick.addEventListener('change', function () { choose(pick.value); });
  sub.addEventListener('change', render);
  document.getElementById('team').addEventListener('click', function () { teamRefresh(true); });
  document.getElementById('form').addEventListener('submit', function (e) { e.preventDefault(); });

  // Wait for the hidden Model to start, then show the chosen deal.
  let started = 0;
  function wait(first) {
    const L = api();
    let up = false;
    try { up = !!(L && L.current() !== null); } catch (e) { up = false; }
    if (up) {
      ready = true;
      if (first) { fillPick(); teamRefresh(false); choose(view.pick); } else render();
      return;
    }
    if (Date.now() - started > 30000) { out.innerHTML = '<div class="empty"><h2>The Model did not load</h2><p>Open the <a href="../index.html#deal">Model</a> and try again.</p></div>'; return; }
    setTimeout(function () { wait(first); }, 250);
  }
  function boot(first) {
    ready = false;
    started = Date.now();
    out.innerHTML = '<div class="empty"><h2>Loading the Model…</h2></div>';
    if (!first) { try { frame.contentWindow.__screenOld = true; frame.contentWindow.location.reload(); } catch (e) { frame.src = frame.src; } setTimeout(function () { wait(false); }, 250); }
    else wait(true);
  }
  boot(true);
  fetch('../data/market-entry/gates.json', {cache: 'no-cache'}).then(function (r) { return r.ok ? r.json() : null; }).then(function (json) {
    if (json) document.getElementById('asof').textContent = 'Gate thresholds as at ' + (json.updated || 'n/a');
  }).catch(function () { /* the Model has its own copy */ });
  const opt = function (url) { return fetch(url, {cache: 'no-cache'}).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); };
  Promise.all([opt('../data/market/forecasts.json'), opt('../data/market/rates.json')]).then(function (r) {
    refs = buildRefs(r[0], r[1]);
    if (ready) render();
  });
})();
