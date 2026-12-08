/* Laurito Capital Investment Platform: shell, data load, IC Overview, Deal Pipeline and Deal Analysis.
   Market Intelligence is in platform-intel.js; Decisions and Actions, presentation mode and the IC paper are in
   platform-decisions.js. All three share window.LCP. */
(function () {
  'use strict';
  const E = window.EngineModel, P = window.PlatformModel, G = window.GatesModel, ST = window.PlatformStore;
  const app = document.getElementById('app');
  const S = {data: null, R: null, deals: [], byId: {}, files: {}, ceil: {done: 0, total: 0}, levers: {}, scen: {}, filters: {active: true}, sort: {k: 'rec', d: 1}, view: 'table', val: {areas: {}, loading: {}, hpi: null, cache: {}}};
  const LCP = window.LCP = {S: S, P: P, ST: ST};
  const today = new Date().toISOString().slice(0, 10);
  LCP.today = today;

  // ---------- formatting ----------
  const esc = LCP.esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); };
  const NA = LCP.NA = '<span class="missing">Not on file</span>';
  const money = LCP.money = function (v, exact) {
    if (v == null || !isFinite(v)) return NA;
    const a = Math.abs(v), s = v < 0 ? '−' : '';
    if (exact || a < 10000) return s + '£' + Math.round(a).toLocaleString('en-GB');
    if (a >= 1e6) return s + '£' + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'm';
    return s + '£' + Math.round(a / 1000).toLocaleString('en-GB') + 'k';
  };
  const pct = LCP.pct = function (v, dp) { return v == null || !isFinite(v) ? NA : (v * 100).toFixed(dp == null ? 1 : dp) + '%'; };
  const times = LCP.times = function (v) { return v == null || !isFinite(v) ? NA : v.toFixed(2) + 'x'; };
  const day = LCP.day = function (iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? +m[3] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : (iso ? esc(iso) : NA);
  };
  const pill = LCP.pill = function (tone, text, plain) { return '<span class="pill ' + tone + (plain ? ' plain' : '') + '">' + esc(text) + '</span>'; };
  LCP.recPill = function (rec) { return pill(rec.tone, rec.label); };
  LCP.riskPill = function (r) { return pill({low: 'good', medium: 'warn', high: 'bad', na: 'muted'}[r.key], r.label); };
  LCP.statusPill = function (status) { return pill({pass: 'good', amber: 'warn', fail: 'bad'}[status] || 'muted', P.STATUS[status] || 'Not assessed'); };
  LCP.stageLabel = function (k) { const s = P.STAGES[P.STAGE_INDEX[k]]; return s ? s.label : k; };
  const kpi = LCP.kpi = function (label, value, sub, cls, href) {
    const inner = '<div class="l">' + label + '</div><div class="v">' + value + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '');
    return '<div class="kpi ' + (cls || '') + '">' + (href ? '<a href="' + href + '">' + inner + '</a>' : inner) + '</div>';
  };
  LCP.head = function (kick, title, lede, tools) {
    return '<div class="head"><div><p class="kick">' + esc(kick) + '</p><h1>' + title + '</h1>' + (lede ? '<p class="lede">' + lede + '</p>' : '') + '</div>' + (tools ? '<div class="tools">' + tools + '</div>' : '') + '</div>';
  };
  LCP.download = function (name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type: type || 'text/plain'}));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  LCP.can = function (what) { return !!ST.role()[what]; };
  LCP.ro = function () { return LCP.can('edit') ? '' : ' disabled'; };

  // ---------- data ----------
  function getJson(url) { return fetch(url, {cache: 'no-cache'}).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); }); }
  LCP.getJson = getJson;
  const PARTNERS_SITE = 'https://pgraham974.github.io/ecosystem-partners/';
  function newer(liveUrl, localUrl) {
    return Promise.allSettled([getJson(liveUrl), getJson(localUrl)]).then(function (res) {
      const live = res[0].status === 'fulfilled' ? res[0].value : null, local = res[1].status === 'fulfilled' ? res[1].value : null;
      return live && (!local || String(live.updated || '') >= String(local.updated || '')) ? live : local;
    });
  }
  const opt = function (p, fb) { return p.catch(function () { return fb === undefined ? null : fb; }); };
  function start() {
    Promise.all([
      newer(PARTNERS_SITE + 'frameworks.json', '../frameworks.json'),
      newer(PARTNERS_SITE + 'partners.json', '../partners.json'),
      opt(getJson('../presence.json')), opt(getJson('../provider_offers.json'), []),
      getJson('../data/auctions/lots.json'), opt(getJson('../blocks_for_sale.json'), {listings: []}),
      getJson('../data/market-entry/gates.json'), getJson('../data/rent-scenarios.json'), opt(getJson('../prices.json')),
      opt(getJson('../data/contract-coverage.json')), getJson('../data/platform/assumptions.json'), getJson('../data/platform/workshop-actions.json'),
      opt(getJson('../demand.json')), opt(getJson('../pre_distress.json')), opt(getJson('../distressed_lots.json'), []), opt(getJson('../data/market-entry/pipeline.json')),
      opt(getJson('../data/distress/insolvency.json')), opt(getJson('../pipeline_status.json')), opt(getJson('../scheme_leads.json')), opt(getJson('../data/briefing.json')),
      opt(getJson('../data/market-entry/stakeholders.json')), opt(getJson('../operators.json'))
    ]).then(function (v) {
      S.data = {frameworks: E.applyCoverage(v[0], v[9]), partners: v[1], presence: v[2], offers: v[3], lots: v[4], blocks: v[5], gates: v[6], rents: v[7], prices: v[8]};
      S.asm = v[10]; S.workshop = v[11];
      S.files = {demand: v[12], preDistress: v[13], distressedLots: v[14], pipeline: v[15], insolvency: v[16], status: v[17], schemeLeads: v[18], briefing: v[19], stakeholders: v[20], operators: v[21], lots: v[4], partners: v[1], frameworks: S.data.frameworks};
      build();
    }).catch(function (err) {
      app.innerHTML = '<div class="alert"><b>The platform could not load its data.</b> ' + esc(err.message) + '. No figures are shown rather than showing stale or partial ones.</div>';
      document.getElementById('asof').textContent = 'Load failed';
    });
  }
  function build() {
    S.R = E.build(S.data, {skipCeiling: true, today: today, isCurrent: window.lcCurrentLot ? function (lot) { return window.lcCurrentLot.currentLot(lot); } : null});
    S.signals = P.distressSignals(S.files, today, S.asm);
    S.byPc = P.distressByPostcode(S.signals);
    // Max bids take a few seconds across every site: deals that clear the numbers first, then the rest.
    const queue = S.R.sites.filter(function (s) { return s.uw.ok; }).sort(function (a, b) { return (b.uw.fails === 0 ? 1 : 0) - (a.uw.fails === 0 ? 1 : 0); });
    S.ceil = {done: 0, total: queue.length};
    refreshDeals();
    route();
    const ctx = {gates: S.data.gates};
    const step = function () {
      const until = performance.now() + 40;
      while (queue.length && performance.now() < until) { E.addCeiling(queue.shift().uw, ctx, {}); S.ceil.done++; }
      setAsOf();
      if (queue.length) setTimeout(step, 0); else { refreshDeals(); route(); }
    };
    setTimeout(step, 0);
  }
  function refreshDeals() {
    const reg = ST.get().deals;
    S.deals = S.R.sites.map(function (row) { return P.applyRegister(P.toDeal(row, S.asm, S.byPc), reg[P.dealKey(row.site)]); });
    S.byId = {};
    S.deals.forEach(function (d) { S.byId[d.id] = d; });
    S.kpis = P.kpis(S.deals, S.asm, today);
    setAsOf();
  }
  LCP.refreshDeals = refreshDeals;
  function setAsOf() {
    const lotsAt = String((S.data && S.data.lots.updated_at) || '').slice(0, 10);
    const busy = S.ceil.done < S.ceil.total ? ' · underwriting ' + S.ceil.done + ' of ' + S.ceil.total : '';
    document.getElementById('asof').innerHTML = 'Data as at ' + day(lotsAt) + ' · hurdles ' + day(S.data.gates.updated) + busy;
  }
  LCP.ready = function () { return S.ceil.done >= S.ceil.total; };

  // ---------- routing ----------
  const VIEWS = {};
  LCP.view = function (name, fn) { if (fn) VIEWS[name] = fn; return VIEWS[name]; };
  function route() {
    if (!S.R) return;
    const parts = (location.hash.replace(/^#/, '') || 'overview').split('/');
    const name = VIEWS[parts[0]] ? parts[0] : 'overview';
    document.body.classList.toggle('present', name === 'present');
    document.querySelectorAll('#rail a.nav').forEach(function (a) { a.classList.toggle('on', a.dataset.s === (name === 'paper' ? 'deal' : name)); });
    const y = LCP._lastRoute === location.hash ? window.scrollY : 0;
    app.innerHTML = VIEWS[name](parts.slice(1).map(decodeURIComponent));
    LCP._lastRoute = location.hash;
    window.scrollTo(0, y);
    if (VIEWS[name].after) VIEWS[name].after(parts.slice(1).map(decodeURIComponent));
  }
  LCP.route = route;
  LCP.go = function (hash) { if (location.hash === hash) route(); else location.hash = hash; };
  window.addEventListener('hashchange', route);
  ST.onChange(function () { refreshDeals(); });
  const roleSel = document.getElementById('role');
  roleSel.value = ST.get().user.role;
  roleSel.onchange = function () { ST.setUser({role: roleSel.value}); route(); };
  document.getElementById('present-btn').onclick = function () { LCP.go('#present'); };
  app.addEventListener('click', function (e) {
    const row = e.target.closest('[data-deal]');
    if (row && !e.target.closest('a,button,select,input,textarea')) LCP.go('#deal/' + encodeURIComponent(row.dataset.deal));
  });

  // ======================================================================
  // 01 IC OVERVIEW
  // ======================================================================
  function positionLine(k) {
    const pr = P.priority(S.deals), proceed = S.deals.filter(function (d) { return d.rec.key === 'proceed'; }).length;
    const cond = S.deals.filter(function (d) { return d.rec.key === 'conditional'; }).length, hold = S.deals.filter(function (d) { return d.rec.key === 'hold'; }).length;
    let s = '<b>' + k.active + ' active opportunities</b> with an aggregate asking price of <b>' + money(k.pipelineValue) + '</b> and an equity requirement of <b>' + money(k.capitalRequired) + '</b>, from ' + S.deals.length + ' live residential sites screened. ';
    s += proceed ? '<b>' + proceed + '</b> can proceed without conditions; ' : '<b>None is ready to proceed without conditions</b>; ';
    s += '<b>' + cond + '</b> clear every numeric hurdle subject to conditions and <b>' + hold + '</b> work only at a lower price. ';
    if (pr[0]) s += 'The strongest case is <a href="#deal/' + encodeURIComponent(pr[0].id) + '" style="color:#fff;text-decoration:underline">' + esc(shortName(pr[0].name)) + '</a> (' + esc(pr[0].city) + '). ';
    s += 'No deal can pass all 14 hurdles until IC ratifies gates 4 and 6 and a lease is evidenced for gate 14.';
    return s;
  }
  function shortName(n) { const t = String(n || '').split(',').slice(0, 2).join(','); return t.length > 60 ? t.slice(0, 58) + '…' : t; }
  LCP.shortName = shortName;
  function oppCard(d) {
    const risks = d.rec.why.slice(1, 3).concat(d.risk.reasons.slice(0, 1)).slice(0, 2);
    return '<div class="opp" data-deal="' + esc(d.id) + '">'
      + '<div class="top"><div style="min-width:0"><div class="nm">' + esc(shortName(d.name)) + '</div><div class="loc">' + esc(d.city) + ' · ' + esc(d.assetType) + (d.units > 1 ? ', ' + d.units + ' homes' : '') + ' · ' + esc(d.channel) + '</div></div>' + LCP.recPill(d.rec) + '</div>'
      + '<div class="figs"><div><span>Asking</span><b>' + money(d.asking) + '</b></div><div><span>Recommended max</span><b>' + money(d.ceiling) + '</b></div><div><span>Net initial yield</span><b>' + pct(d.netYield) + '</b></div>'
      + '<div><span>Levered IRR</span><b>' + pct(d.irrLev) + '</b></div><div><span>Equity</span><b>' + money(d.equity) + '</b></div><div><span>Risk</span><b>' + LCP.riskPill(d.risk) + '</b></div></div>'
      + '<div class="risk"><b>Key risks:</b> ' + esc(risks.join(' ') || 'None recorded.') + '</div>'
      + '<div class="nx"><b>Next:</b> ' + esc(d.nextAction) + ' · <b>Owner:</b> ' + (d.owner ? esc(d.owner) : '<span class="missing">Unassigned</span>') + '</div></div>';
  }
  LCP.oppCard = oppCard;
  function changes() {
    const rev = ST.get().review;
    if (!rev) return {none: true};
    const snap = rev.snapshot || {}, out = [];
    S.deals.forEach(function (d) {
      const p = snap[d.id];
      if (!p) { if (d.rec.key === 'proceed' || d.rec.key === 'conditional' || d.rec.key === 'hold') out.push({d: d, text: 'New: ' + d.rec.label}); return; }
      if (p.rec !== d.rec.key) out.push({d: d, text: P.REC[p.rec].label + ' → ' + d.rec.label});
      else if (p.stage !== d.stage) out.push({d: d, text: LCP.stageLabel(p.stage) + ' → ' + LCP.stageLabel(d.stage)});
      else if (p.asking && d.asking && Math.abs(p.asking - d.asking) > 1) out.push({d: d, text: 'Guide ' + money(p.asking) + ' → ' + money(d.asking)});
    });
    const gone = Object.keys(snap).filter(function (id) { return !S.byId[id] && (snap[id].rec === 'proceed' || snap[id].rec === 'conditional'); }).length;
    return {date: rev.date, by: rev.by, list: out, gone: gone};
  }
  function workshopOverdue() {
    return (S.workshop.actions || []).map(function (a) { return Object.assign({}, a, ST.action(a.id)); })
      .concat(Object.keys(ST.get().actions).filter(function (id) { return ST.get().actions[id].custom; }).map(function (id) { return Object.assign({id: id}, ST.get().actions[id]); }))
      .filter(function (a) { return a.deadline && a.deadline < today && a.status !== 'Done'; });
  }
  LCP.view('overview', function () {
    const k = S.kpis, pr = P.priority(S.deals);
    const decide = S.deals.filter(function (d) { return P.needsDecision(d, S.asm, today); });
    const overdueDeals = S.deals.filter(function (d) { return P.isActive(d) && d.deadline && d.deadline < today; });
    const overdueActions = workshopOverdue();
    const critical = S.deals.filter(function (d) { return (d.rec.key === 'proceed' || d.rec.key === 'conditional') && d.risk.key === 'high'; });
    const opDistress = S.signals.filter(function (s) { return s.category === 'Operator or registered-provider distress'; });
    const notAssessed = S.deals.filter(function (d) { return d.rec.key === 'na'; }).length;
    const bedsAssumed = S.deals.filter(function (d) { return P.isActive(d) && d.bedsAssumed; }).length;
    const unowned = S.deals.filter(function (d) { return P.isActive(d) && !d.owner; }).length;
    const ch = changes();
    const prob = S.asm.stageProbability;
    const maxStage = Math.max.apply(null, k.byStage.filter(function (s) { return s.key !== 'passed'; }).map(function (s) { return s.value; }).concat([1]));
    const active = S.deals.filter(P.isActive);
    const bars = function (rows, f, fmt) {
      const max = Math.max.apply(null, rows.map(f).concat([1]));
      return '<div class="bars">' + rows.map(function (r) { return '<div class="row" title="' + esc(r.key) + ': ' + r.n + ' deals, ' + esc(money(r.value).replace(/<[^>]+>/g, '')) + '"><span class="lab">' + esc(r.key) + '</span><span class="trk"><span class="fill" style="width:' + (f(r) / max * 100) + '%"></span></span><span class="val">' + fmt(r) + '</span></div>'; }).join('') + '</div>';
    };
    const pending = LCP.ready() ? '' : '<div class="alert info">Max bids are still being worked out for ' + (S.ceil.total - S.ceil.done) + ' sites. Hold and Decline counts settle when this finishes.</div>';
    return LCP.head('01 · IC Overview', 'Investment position', 'What is in the pipeline, what needs a decision, and what is blocking execution. Every return is from the approved model; every gap is shown as a gap.',
      '<button class="btn" id="mark-review"' + (LCP.can('edit') ? '' : ' disabled') + '>Mark review complete</button><a class="btn pri" href="#present">Present to IC</a>')
      + pending
      + '<div class="position"><span class="k">Position in 30 seconds</span>' + positionLine(k) + '</div>'
      + '<div class="kpis">'
      + kpi('Total pipeline value', money(k.pipelineValue), k.active + ' active of ' + k.total + ' screened', 'lead', '#pipeline')
      + kpi('Active opportunities', k.active, S.deals.filter(function (d) { return d.rec.key === 'conditional' || d.rec.key === 'proceed'; }).length + ' clear the numbers', '', '#pipeline')
      + kpi('Capital required', money(k.capitalRequired), 'Peak equity, active deals')
      + kpi('Weighted pipeline', money(k.weighted), '<span class="tag est">Assumed stage odds</span>')
      + kpi('Avg net yield · levered IRR', pct(k.avgNetYield) + ' · ' + pct(k.avgIrr, 0), 'Value-weighted, active deals')
      + kpi('Decisions required', k.decisions, overdueDeals.length + ' past a deadline', k.decisions ? 'lead' : '', '#decisions')
      + '</div>'
      + '<div class="grid g-main">'
      + '<div class="card"><div class="card-h"><h2>Priority opportunities</h2><span class="note">Ranked by recommendation, then risk, then levered IRR</span></div>'
      + (pr.length ? '<div class="opps">' + pr.slice(0, 6).map(oppCard).join('') + '</div>' + (pr.length > 6 ? '<p style="margin:12px 0 0"><a href="#pipeline">All ' + pr.length + ' opportunities that clear the numbers →</a></p>' : '') : '<p class="missing">No opportunity clears every numeric hurdle at its guide.</p>')
      + '</div>'
      + '<div class="card"><div class="card-h"><h2>Management priorities</h2></div>'
      + '<div class="prio-h">Decisions requiring approval <span class="c">' + decide.length + '</span></div><ul class="list">'
      + (decide.slice(0, 4).map(function (d) { return '<li data-deal="' + esc(d.id) + '" style="cursor:pointer"><div class="main"><div class="t">' + esc(shortName(d.name)) + '</div><div class="d">' + esc(d.rec.why[1] || d.rec.why[0]) + '</div></div>' + LCP.recPill(d.rec) + '</li>'; }).join('') || '<li class="missing">None outstanding.</li>') + '</ul>'
      + (decide.length > 4 ? '<a href="#decisions" style="font-size:12px">All ' + decide.length + ' in the IC register →</a>' : '')
      + '<div class="prio-h">Overdue actions <span class="c">' + (overdueActions.length + overdueDeals.length) + '</span></div><ul class="list">'
      + (overdueActions.slice(0, 3).map(function (a) { return '<li><div class="main"><div class="t">' + esc(a.title) + '</div><div class="d">Due ' + day(a.deadline) + ' · ' + esc(a.owner || 'Unassigned') + '</div></div>' + pill('bad', 'Overdue') + '</li>'; }).join('')
        + overdueDeals.slice(0, 2).map(function (d) { return '<li data-deal="' + esc(d.id) + '" style="cursor:pointer"><div class="main"><div class="t">' + esc(shortName(d.name)) + '</div><div class="d">Deadline ' + day(d.deadline) + ' passed · ' + esc(d.nextAction) + '</div></div>' + pill('bad', 'Overdue') + '</li>'; }).join('')
        || '<li><div class="main"><div class="d">None overdue. ' + (S.workshop.actions || []).filter(function (a) { return !ST.action(a.id).deadline; }).length + ' workshop actions still have no deadline: <a href="#decisions/actions">set them</a>.</div></div></li>') + '</ul>'
      + '<div class="prio-h">Critical investment risks <span class="c">' + (critical.length + opDistress.length + 1) + '</span></div><ul class="list">'
      + '<li><div class="main"><div class="t">No deal can pass all 14 hurdles yet</div><div class="d">Gates 4 and 6 await IC ratification (multiple scale and Phase 1 cheque); gate 14 needs an evidenced lease.</div></div>' + pill('bad', 'Governance') + '</li>'
      + critical.slice(0, 2).map(function (d) { return '<li data-deal="' + esc(d.id) + '" style="cursor:pointer"><div class="main"><div class="t">' + esc(shortName(d.name)) + '</div><div class="d">' + esc(d.risk.reasons.slice(0, 2).join('; ')) + '</div></div>' + LCP.riskPill(d.risk) + '</li>'; }).join('')
      + opDistress.slice(0, 1).map(function (s) { return '<li><div class="main"><div class="t">' + esc(s.subject) + '</div><div class="d">' + esc(s.evidence) + ': review before relying on it as a lease counterparty.</div></div>' + pill('warn', 'Counterparty') + '</li>'; }).join('') + '</ul>'
      + '<div class="prio-h">Missing information</div><ul class="list">'
      + '<li><div class="main"><div class="d">' + notAssessed + ' sites cannot be underwritten (no price or no allowance rent). ' + bedsAssumed + ' active deals have an assumed bedroom count. ' + unowned + ' active deals have no owner.' + (S.files.insolvency && S.files.insolvency.placeholder ? ' The Companies House insolvency feed is not running (API key needed).' : '') + '</div></div></li></ul>'
      + '<div class="prio-h">Changes since the previous review</div><ul class="list">'
      + (ch.none ? '<li><div class="main"><div class="d">No previous review recorded on this device. Use <b>Mark review complete</b> after each IC to track what changes.</div></div></li>'
        : (ch.list.slice(0, 5).map(function (c) { return '<li data-deal="' + esc(c.d.id) + '" style="cursor:pointer"><div class="main"><div class="t">' + esc(shortName(c.d.name)) + '</div><div class="d">' + esc(c.text) + '</div></div></li>'; }).join('')
          + '<li><div class="main"><div class="d">' + ch.list.length + ' changes and ' + ch.gone + ' cleared deals no longer live since ' + day(ch.date) + ' (' + esc(ch.by) + ').</div></div></li>')) + '</ul>'
      + '</div></div>'
      + '<div class="grid g3" style="margin-top:16px">'
      + '<div class="card"><div class="card-h"><h2>Pipeline by stage</h2><span class="note">Asking value</span></div><div class="bars funnel">'
      + k.byStage.filter(function (s) { return s.key !== 'passed'; }).map(function (s) { return '<div class="row" title="' + esc(s.label) + ': probability ' + Math.round((prob[s.key] || 0) * 100) + '% (assumed)"><span class="lab">' + esc(s.label) + '</span><span class="trk"><span class="fill" style="width:' + (s.value / maxStage * 100) + '%"></span></span><span class="val">' + s.n + ' · ' + money(s.value) + '</span></div>'; }).join('')
      + '</div><p class="d" style="font-size:12px;color:var(--mut);margin:10px 0 0">' + (k.byStage.find(function (s) { return s.key === 'passed'; }) || {n: 0}).n + ' screened out. Stages after Partner Validation are set by the deal team.</p></div>'
      + '<div class="card"><div class="card-h"><h2>Geography</h2><span class="note">Active, asking value</span></div>' + bars(P.groupBy(active, function (d) { return d.city; }).slice(0, 8), function (r) { return r.value; }, function (r) { return r.n + ' · ' + money(r.value); }) + '</div>'
      + '<div class="card"><div class="card-h"><h2>Strategy and asset type</h2><span class="note">Active</span></div>' + bars(P.groupBy(active, function (d) { return d.strategy.replace('Operator lease: ', '').replace('Operator lease, ', ''); }).slice(0, 5), function (r) { return r.value; }, function (r) { return r.n + ' · ' + money(r.value); })
      + '<div style="height:12px"></div>' + bars(P.groupBy(active, function (d) { return d.assetType; }).slice(0, 4), function (r) { return r.value; }, function (r) { return r.n + ' · ' + money(r.value); }) + '</div>'
      + '</div>';
  });
  VIEWS.overview.after = function () {
    const b = document.getElementById('mark-review');
    if (b) b.onclick = function () {
      const snap = {};
      S.deals.forEach(function (d) { if (d.rec.key !== 'decline' && d.rec.key !== 'na') snap[d.id] = {rec: d.rec.key, stage: d.stage, asking: d.asking}; });
      ST.markReview(snap); route();
    };
  };

  // ======================================================================
  // 02 DEAL PIPELINE
  // ======================================================================
  const COLS = [
    ['name', 'Deal and location', function (d) { return d.name; }],
    ['asset', 'Asset', function (d) { return d.assetType; }],
    ['source', 'Source', function (d) { return d.source; }],
    ['asking', 'Asking', function (d) { return d.asking; }, true],
    ['ceiling', 'Recommended max', function (d) { return d.ceiling; }, true],
    ['strategy', 'Strategy and partner', function (d) { return d.strategy; }],
    ['ny', 'Net yield', function (d) { return d.netYield; }, true],
    ['irr', 'Lev. IRR', function (d) { return d.irrLev; }, true],
    ['equity', 'Equity', function (d) { return d.equity; }, true],
    ['risk', 'Risk', function (d) { return d.risk.points; }],
    ['stage', 'Stage', function (d) { return P.STAGE_INDEX[d.stage]; }],
    ['next', 'Owner and next action', function (d) { return d.deadline || 'z'; }],
    ['rec', 'Recommendation', function (d) { return d.rec.order * 1000 + (d.risk.points || 0); }]
  ];
  function filtered() {
    const f = S.filters, q = String(f.q || '').toLowerCase();
    return S.deals.filter(function (d) {
      if (f.active && !P.isActive(d)) return false;
      if (f.city && d.city !== f.city) return false;
      if (f.asset && d.assetType !== f.asset) return false;
      if (f.strategy && d.strategy !== f.strategy) return false;
      if (f.partner && (f.partner === '__none' ? d.partner : (!d.partner || d.partner.name !== f.partner))) return false;
      if (f.stage && d.stage !== f.stage) return false;
      if (f.risk && d.risk.key !== f.risk) return false;
      if (f.rec && d.rec.key !== f.rec) return false;
      if (q && (d.name + ' ' + d.postcode + ' ' + d.source).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function sorted(list) {
    const c = COLS.find(function (x) { return x[0] === S.sort.k; }) || COLS[COLS.length - 1];
    return list.slice().sort(function (a, b) {
      const x = c[2](a), y = c[2](b);
      if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1;
      return (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))) * S.sort.d;
    });
  }
  function opts(values, cur, all) { return '<option value="">' + all + '</option>' + values.map(function (v) { const k = Array.isArray(v) ? v[0] : v, l = Array.isArray(v) ? v[1] : v; return '<option value="' + esc(k) + '"' + (cur === k ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join(''); }
  function uniq(f) { return Array.from(new Set(S.deals.filter(function (d) { return !S.filters.active || P.isActive(d); }).map(f).filter(Boolean))).sort(); }
  LCP.view('pipeline', function () {
    const list = sorted(filtered()), f = S.filters;
    const total = list.reduce(function (t, d) { return t + (d.asking || 0); }, 0), eq = list.reduce(function (t, d) { return t + (d.equity || 0); }, 0);
    const filters = '<div class="filters noprint">'
      + '<input type="search" id="f-q" placeholder="Search address, postcode, source" value="' + esc(f.q || '') + '">'
      + '<select data-f="city">' + opts(uniq(function (d) { return d.city; }), f.city, 'All geographies') + '</select>'
      + '<select data-f="asset">' + opts(uniq(function (d) { return d.assetType; }), f.asset, 'All asset types') + '</select>'
      + '<select data-f="strategy">' + opts(uniq(function (d) { return d.strategy; }), f.strategy, 'All strategies') + '</select>'
      + '<select data-f="partner">' + opts([['__none', 'No partner yet']].concat(uniq(function (d) { return d.partner && d.partner.name; })), f.partner, 'All partners') + '</select>'
      + '<select data-f="stage">' + opts(P.STAGES.map(function (s) { return [s.key, s.label]; }), f.stage, 'All stages') + '</select>'
      + '<select data-f="risk">' + opts([['low', 'Low risk'], ['medium', 'Medium risk'], ['high', 'High risk']], f.risk, 'All risk ratings') + '</select>'
      + '<select data-f="rec">' + opts(Object.keys(P.REC).map(function (k) { return [k, P.REC[k].label]; }), f.rec, 'All recommendations') + '</select>'
      + '<label class="chk"><input type="checkbox" id="f-active"' + (f.active ? ' checked' : '') + '> Active only</label>'
      + '<span style="margin-left:auto" class="seg"><button data-v="table"' + (S.view === 'table' ? ' class="on"' : '') + '>Table</button><button data-v="board"' + (S.view === 'board' ? ' class="on"' : '') + '>Pipeline</button></span></div>';
    const summary = '<p style="margin:0 0 10px;color:var(--mut);font-size:13px">' + list.length + ' opportunities · asking ' + money(total) + ' · equity ' + money(eq) + (f.active ? ' · screened-out and unassessed sites hidden' : '') + '</p>';
    let body;
    if (S.view === 'board') {
      const stages = P.STAGES.filter(function (s) { return f.active ? s.key !== 'passed' && s.key !== 'completed' : true; });
      body = '<div class="board">' + stages.map(function (s) {
        const items = list.filter(function (d) { return d.stage === s.key; });
        return '<div class="col"><h3>' + esc(s.label) + ' <span>' + items.length + ' · ' + money(items.reduce(function (t, d) { return t + (d.asking || 0); }, 0)) + '</span></h3>'
          + items.slice(0, 40).map(function (d) { return '<div class="bc" data-deal="' + esc(d.id) + '"><div class="t">' + esc(shortName(d.name)) + '</div><div class="r"><span>' + esc(d.city) + '</span>' + LCP.recPill(d.rec) + '</div><div class="r"><span>Asking ' + money(d.asking) + '</span><span>Max ' + money(d.ceiling) + '</span></div><div class="r"><span>IRR ' + pct(d.irrLev, 0) + '</span><span>' + (d.owner ? esc(d.owner) : 'Unassigned') + '</span></div></div>'; }).join('')
          + (items.length > 40 ? '<p class="missing" style="font-size:12px">+' + (items.length - 40) + ' more in the table</p>' : '') + (items.length ? '' : '<p class="missing" style="font-size:12px;margin:4px">' + esc(s.rule) + '</p>') + '</div>';
      }).join('') + '</div>';
    } else {
      body = '<div class="tw" style="max-height:calc(100vh - 290px)"><table class="pipe"><thead><tr>' + COLS.map(function (c) { return '<th class="sort' + (c[3] ? ' n' : '') + '" data-k="' + c[0] + '">' + esc(c[1]) + (S.sort.k === c[0] ? ' <span class="arr">' + (S.sort.d > 0 ? '▲' : '▼') + '</span>' : '') + '</th>'; }).join('') + '</tr></thead><tbody>'
        + list.slice(0, 400).map(function (d) {
          return '<tr class="click" data-deal="' + esc(d.id) + '">'
            + '<td class="wrap"><div class="t">' + esc(shortName(d.name)) + '</div><div class="d">' + esc(d.city) + (d.postcode ? ' · ' + esc(d.postcode) : '') + (d.distress.length ? ' · <b style="color:var(--bad)">distress signal</b>' : '') + '</div></td>'
            + '<td><div>' + esc(d.assetType) + '</div><div class="d">' + (d.units ? d.units + (d.units > 1 ? ' homes' : ' home') : '') + (d.beds ? ' · ' + esc(d.beds) + (typeof d.beds === 'number' ? ' bed' : '') : '') + (d.bedsAssumed ? ' (assumed)' : '') + '</div></td>'
            + '<td><div>' + esc(d.source) + '</div><div class="d">' + esc(d.channel) + (d.seller ? ' · ' + esc(d.seller) : '') + '</div></td>'
            + '<td class="n">' + money(d.asking) + (d.askingBasis === 'estimate' ? '<div class="d"><span class="tag est">Estimate</span></div>' : '') + '</td>'
            + '<td class="n">' + money(d.ceiling) + '</td>'
            + '<td style="min-width:180px"><div>' + esc(d.strategy.replace('Operator lease: ', '')) + '</div><div class="d">' + (d.partner ? esc(d.partner.name) + (d.partner.calledOff ? ' · placed' : ' · not asked') : 'No partner') + '</div></td>'
            + '<td class="n">' + pct(d.netYield) + '</td><td class="n">' + pct(d.irrLev) + '</td><td class="n">' + money(d.equity) + '</td>'
            + '<td>' + LCP.riskPill(d.risk) + '</td><td><div>' + esc(LCP.stageLabel(d.stage)) + '</div>' + (d.stageManual ? '<div class="d">set by team</div>' : '') + '</td>'
            + '<td style="min-width:200px"><div>' + (d.owner ? esc(d.owner) : '<span class="missing">Unassigned</span>') + '</div><div class="d">' + esc(d.nextAction) + (d.deadline ? ' · ' + day(d.deadline) : '') + '</div></td>'
            + '<td>' + LCP.recPill(d.rec) + '</td></tr>';
        }).join('') + '</tbody></table></div>' + (list.length > 400 ? '<p class="missing">Showing the first 400. Narrow the filters to see the rest.</p>' : '');
    }
    return LCP.head('02 · Deal Pipeline', 'Acquisition pipeline', 'Every live residential opportunity the collectors have found, underwritten with the approved model. Stages up to Partner Validation are set by the model; later stages by the deal team.',
      '<button class="btn" id="exp-pipe">Export CSV</button>') + filters + summary + body;
  });
  VIEWS.pipeline.after = function () {
    document.querySelectorAll('[data-f]').forEach(function (s) { s.onchange = function () { S.filters[s.dataset.f] = s.value; route(); }; });
    const q = document.getElementById('f-q'); let t;
    if (q) q.oninput = function () { clearTimeout(t); t = setTimeout(function () { S.filters.q = q.value; route(); const n = document.getElementById('f-q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); };
    const a = document.getElementById('f-active'); if (a) a.onchange = function () { S.filters.active = a.checked; route(); };
    document.querySelectorAll('.seg [data-v]').forEach(function (b) { b.onclick = function () { S.view = b.dataset.v; route(); }; });
    document.querySelectorAll('th.sort').forEach(function (th) { th.onclick = function () { if (S.sort.k === th.dataset.k) S.sort.d *= -1; else { S.sort.k = th.dataset.k; S.sort.d = 1; } route(); }; });
    const ex = document.getElementById('exp-pipe');
    if (ex) ex.onclick = function () {
      const rows = [['Deal', 'Postcode', 'City', 'Asset type', 'Units', 'Beds', 'Source', 'Channel', 'Asking £', 'Asking basis', 'Recommended max £', 'Strategy', 'Partner', 'Contract', 'Net yield on cost', 'Gross yield', 'Unlevered IRR', 'Levered IRR', 'Equity multiple', 'Equity £', 'Hurdles cleared', 'Hurdles failed', 'Confidence', 'Risk', 'Risk points', 'Stage', 'Stage set by', 'Owner', 'Next action', 'Deadline', 'Recommendation', 'Listing URL', 'Data as at']]
        .concat(sorted(filtered()).map(function (d) { return [d.name, d.postcode, d.city, d.assetType, d.units, d.beds, d.source, d.channel, d.asking && Math.round(d.asking), d.askingBasis, d.ceiling, d.strategy, d.partner ? d.partner.name : '', d.contract ? d.contract.req.name : '', d.netYield, d.grossYield, d.irrUnlev, d.irrLev, d.multiple, d.equity && Math.round(d.equity), d.cleared, d.fails, d.confidence, d.risk.label, d.risk.points, LCP.stageLabel(d.stage), d.stageManual ? 'Deal team' : 'Model', d.owner || '', d.nextAction, d.deadline || '', d.rec.label, d.url, String(S.data.lots.updated_at || '').slice(0, 10)]; }));
      LCP.download('laurito-pipeline-' + today + '.csv', P.csv(rows), 'text/csv');
    };
  };

  // ======================================================================
  // 03 DEAL ANALYSIS
  // ======================================================================
  LCP.view('deal', function (args) {
    const d = S.byId[args[0]];
    if (!d) {
      const pr = P.priority(S.deals);
      return LCP.head('03 · Deal Analysis', 'Choose an opportunity', 'Open any deal from the pipeline. The strongest cases are below.') + (pr.length ? '<div class="opps">' + pr.slice(0, 10).map(oppCard).join('') + '</div>' : '<p class="missing">No opportunity clears the numbers.</p>');
    }
    const tab = args[1] || 'summary';
    const tabs = [['summary', 'Investment summary'], ['underwriting', 'Underwriting'], ['ic', 'IC assessment'], ['demand', 'Demand and readiness'], ['evidence', 'Evidence and audit']];
    const reg = ST.deal(d.id), can = LCP.can('edit');
    const stageSel = '<select class="in" id="d-stage"' + (can ? '' : ' disabled') + ' title="Stage">' + P.STAGES.map(function (s) { return '<option value="' + s.key + '"' + (d.stage === s.key ? ' selected' : '') + '>' + esc(s.label) + (s.key === d.autoStage ? ' (model)' : '') + '</option>'; }).join('') + '</select>';
    const head = '<div class="head"><div style="min-width:0"><p class="kick">03 · Deal Analysis · <a href="#pipeline">Pipeline</a></p><h1>' + esc(shortName(d.name)) + '</h1>'
      + '<p class="lede">' + esc(d.city) + (d.postcode ? ' · ' + esc(d.postcode) : '') + ' · ' + esc(d.assetType) + (d.units ? ', ' + d.units + (d.units > 1 ? ' homes' : ' home') : '') + ' · ' + esc(d.source) + (d.auctionDate ? ' · auction ' + day(d.auctionDate) : '') + (d.url ? ' · <a href="' + esc(d.url) + '" target="_blank" rel="noopener">Listing ↗</a>' : '') + '</p></div>'
      + '<div class="tools" style="align-items:center">' + LCP.recPill(d.rec) + stageSel
      + '<input class="in" id="d-owner" placeholder="Deal owner" value="' + esc(reg.owner || '') + '"' + (can ? '' : ' disabled') + ' style="width:150px">'
      + '<a class="btn" href="#paper/' + encodeURIComponent(d.id) + '">IC paper</a><a class="btn pri" href="#present/' + encodeURIComponent(d.id) + '">Present</a></div></div>'
      + '<nav class="tabs">' + tabs.map(function (t) { return '<a href="#deal/' + encodeURIComponent(d.id) + '/' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>';
    if (!d.uw || !d.uw.ok) return head + '<div class="alert warn"><b>Not assessed.</b> ' + esc(d.rec.why.join(' ')) + ' Add the missing figure in the <a href="../engine/#buy">Acquisitions engine</a> (property page, "Keep") and it will be underwritten here.</div>' + (tab === 'evidence' ? evidenceTab(d) : '');
    const body = {summary: summaryTab, underwriting: uwTab, ic: LCP.icTab, demand: LCP.demandTab, evidence: evidenceTab}[tab] || summaryTab;
    return head + body(d);
  });
  VIEWS.deal.after = function (args) {
    const d = S.byId[args[0]];
    if (!d) return;
    const st = document.getElementById('d-stage');
    if (st) st.onchange = function () { ST.setDeal(d.id, 'stage', st.value === d.autoStage ? null : st.value); route(); };
    const ow = document.getElementById('d-owner');
    if (ow) ow.onchange = function () { ST.setDeal(d.id, 'owner', ow.value.trim()); };
    if ((args[1] || 'summary') === 'underwriting') bindUw(d);
    if (args[1] === 'ic' && LCP.icAfter) LCP.icAfter(d);
    if (args[1] === 'demand' && LCP.demandAfter) LCP.demandAfter(d);
    if (args[1] === 'evidence') bindEvidence(d);
    if ((args[1] || 'summary') === 'summary') loadValue(d);
  };

  // ----- market valuation from comparable sales (engine/valuation-model.js, as on the Acquisitions property page) -----
  function valueOf(d) {
    const VM = window.ValuationModel; if (!VM) return {state: 'none', text: 'Valuation model not loaded.'};
    const area = VM.areaOf(d.postcode);
    if (!area) return {state: 'none', text: 'No postcode on the listing.'};
    if (/^(G|EH|KA|PA|ML|FK|KY|DD|AB|IV|PH|TD|DG|ZE|KW|HS)$/.test(area)) return {state: 'none', text: 'Not available in Scotland: Land Registry covers England and Wales only.'};
    const A = S.val.areas[area];
    if (!A) return {state: 'loading', area: area, text: 'Loading comparable sales for ' + area + '…'};
    if (A.missing) return {state: 'none', text: 'No sales index for ' + area + ' yet.'};
    let v = S.val.cache[d.id];
    if (!v) { const subj = VM.subjectOf(d.site); v = S.val.cache[d.id] = VM.value(subj, A.rows, {index: S.val.hpi && S.val.hpi.index, bySector: A.look.bySector, byDistrict: A.look.byDistrict}); }
    if (!v.ok) return {state: 'none', text: v.reason};
    const per = d.uw.mix && d.uw.mix.units > 1 && !d.uw.mix.shared ? d.uw.mix.units : 1;
    return {state: 'ok', v: v, value: v.value * per, low: v.low * per, high: v.high * per, text: v.confidence + ' confidence · ' + v.comparables + ' sales, ' + v.searched + ', last ' + v.months + ' months'};
  }
  function loadValue(d) {
    const r = valueOf(d);
    if (r.state !== 'loading' || S.val.loading[r.area]) return;
    S.val.loading[r.area] = true;
    Promise.all([S.val.hpi ? Promise.resolve(S.val.hpi) : getJson('../data/valuation/hpi.json'), getJson('../data/valuation/index-' + r.area + '.json')]).then(function (v) {
      S.val.hpi = v[0]; const rows = window.ValuationModel.expand(v[1]); S.val.areas[r.area] = {rows: rows, look: window.ValuationModel.lookups(rows), to: v[1].to};
    }).catch(function () { S.val.areas[r.area] = {missing: true}; }).then(function () { if (location.hash.indexOf('#deal/') === 0) route(); });
  }
  LCP.valueOf = valueOf;
  // Five-year outlook on the comparable-sales valuation (assets/forecast-model.js). An estimate shown beside, never inside, the underwriting.
  function outlookOf(d, val) {
    const FM = window.ForecastModel, fc = LCP.outlookData && LCP.outlookData();
    if (!FM || !fc) return {ok: false, reason: 'Loading published forecasts…'};
    if (fc.missing) return {ok: false, reason: 'Forecast file not loaded.'};
    if (val.state !== 'ok') return {ok: false, reason: 'No comparable-sales valuation to project: ' + val.text};
    const type = window.ValuationModel.subjectOf(d.site).type === 'F' ? 'F' : 'H';
    return FM.priceForecast(fc.F, fc.hpi, {area: window.ValuationModel.areaOf(d.postcode), type: type, start: val.value, startLabel: 'Now'});
  }
  LCP.outlookOf = outlookOf;

  function summaryTab(d) {
    const u = d.uw, r = u.run.result, a = u.assumptions, c = P.caseFor(d, {ok: true, irrLev: d.irrLev, netYield: d.netYield, gates: u.run.gates}, S.data.gates);
    const val = valueOf(d), fo = outlookOf(d, val);
    const failing = c.gates.filter(function (g) { return g.status === 'fail'; });
    const row = function (l, v, tag) { return '<tr><td>' + l + '</td><td class="n">' + v + '</td><td style="width:1%">' + (tag || '') + '</td></tr>'; };
    const est = '<span class="tag est">Assumed</span>', mod = '<span class="tag">Model</span>', ver = '<span class="tag ver">Listing</span>';
    return (failing.length ? '<div class="alert"><b>Critical: fails ' + failing.length + ' hurdle' + (failing.length > 1 ? 's' : '') + ' at the asking price.</b> ' + esc(failing.map(function (g) { return g.n + ' ' + g.name; }).join('; ')) + '.' + (d.ceiling ? ' Clears all at ' + money(d.ceiling) + '.' : '') + '</div>' : '')
      + '<div class="kpis">' + kpi('Asking price', money(d.asking), d.askingBasis === 'estimate' ? '<span class="tag est">Estimated</span>' : esc(d.askingBasis || 'guide'))
      + kpi('Recommended maximum', money(d.ceiling), 'Highest price with no hurdle failing', 'lead')
      + kpi('Net yield on cost', pct(d.netYield), 'Gross ' + pct(d.grossYield))
      + kpi('Levered IRR', pct(d.irrLev), 'Unlevered ' + pct(d.irrUnlev))
      + kpi('Equity multiple', times(d.multiple), r.holdYears + '-year hold')
      + kpi('Equity required', money(d.equity), 'Debt ' + money(d.debt)) + '</div>'
      + '<div class="grid g-main"><div>'
      + '<div class="card"><div class="card-h"><h2>Investment summary</h2><span class="note">Base case · <a href="#deal/' + encodeURIComponent(d.id) + '/underwriting">adjust in Underwriting</a></span></div><table class="tight sumt"><tbody>'
      + row('Acquisition price', money(d.asking, true), d.askingBasis === 'estimate' ? est : ver)
      + row('Recommended maximum price (all 14 hurdles, none failing)', d.ceiling == null ? (u.ceiling === undefined ? '<span class="missing">Working out…</span>' : 'No price clears') : money(d.ceiling, true), mod)
      + row('Market valuation (comparable sales)', val.state === 'ok' ? money(val.value, true) + ' <span style="color:var(--mut);font-weight:400">(' + money(val.low) + '–' + money(val.high) + ')</span>' : '<span class="missing">' + esc(val.text) + '</span>', val.state === 'ok' ? '<span class="tag">' + esc(val.v.confidence) + '</span>' : '')
      + row('Market value in ' + (fo.ok ? fo.years[fo.years.length - 1] : '5 years') + ' (published forecasts)', fo.ok ? money(fo.base[fo.base.length - 1], true) + ' <span style="color:var(--mut);font-weight:400">(' + money(fo.low[fo.low.length - 1]) + '–' + money(fo.high[fo.high.length - 1]) + ')</span>' : '<span class="missing">' + esc(fo.reason) + '</span>', '<span class="tag est">Estimate</span>')
      + row('All-in cost (price, tax, fees, works)', money(u.allIn, true), mod)
      + row('Gross rent to Laurito, year one', money(u.rent, true), /^Rent stated/.test(u.incomeWhy) ? ver : est)
      + row('Net operating income, year one', money(u.noi, true), mod)
      + row('Gross yield · net yield on cost', pct(d.grossYield) + ' · ' + pct(d.netYield), mod)
      + row('Unlevered IRR · levered IRR', pct(d.irrUnlev) + ' · ' + pct(d.irrLev), mod)
      + row('Equity multiple · interest cover', times(d.multiple) + ' · ' + times(r.interestCover), mod)
      + row('Debt: LTV, rate, structure', pct(a.ltvPct / 100, 0) + ' · ' + (+a.ratePct).toFixed(2) + '% · interest only', est)
      + row('Exit yield · exit value', pct(a.exitYieldPct / 100, 2) + ' · ' + money(r.exitValue, true), est)
      + row('Hold period', r.holdYears + ' years (' + esc(r.entryLabel) + ' to ' + esc(r.exitLabel) + ')', est)
      + row('Hurdles', u.cleared + ' pass · ' + u.fails + ' fail · ' + (14 - u.cleared - u.fails) + ' conditional', mod)
      + row('Investment recommendation', LCP.recPill(d.rec), '<span class="tag">Platform rule</span>')
      + '</tbody></table><p style="font-size:12px;color:var(--mut);margin:10px 0 0">Income basis: ' + esc(u.incomeWhy) + ' Data confidence ' + esc(u.confidence) + ': ' + esc(u.confidenceWhy) + '.</p></div>'
      + (fo.ok && window.ForecastView ? '<div style="margin-bottom:16px">' + window.ForecastView.card({f: fo, hist: [], width: 640, title: 'Five-year value outlook', sub: 'The comparable-sales valuation projected with published ' + esc(fo.region) + ' forecasts. For context only: the underwriting exit value (' + money(r.exitValue, true) + ' at ' + esc(r.exitLabel) + ') comes from the exit yield and is unchanged.', startNote: 'Comparable-sales valuation'}) + '</div>' : '')
      + '<div class="card"><div class="card-h"><h2>Outstanding diligence</h2><span class="note">' + c.diligence.length + ' items</span></div><ul class="bul">' + c.diligence.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      + '</div><div>'
      + '<div class="card"><div class="card-h"><h2>Recommendation</h2>' + LCP.recPill(d.rec) + '</div><ul class="bul">' + d.rec.why.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
      + (d.decision ? '<p style="margin:10px 0 0"><b>IC decision recorded:</b> ' + esc(d.decision.outcome) + ' on ' + day(d.decision.date) + '</p>' : '<p style="margin:10px 0 0;font-size:12px;color:var(--mut)">No IC decision recorded. <a href="#deal/' + encodeURIComponent(d.id) + '/ic">Record one</a>.</p>') + '</div>'
      + '<div class="card"><div class="card-h"><h2>Why the investment works</h2></div><ul class="bul">' + c.works.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      + '<div class="card"><div class="card-h"><h2>Why it may fail</h2></div><ul class="bul">' + c.fails.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      + '<div class="card"><div class="card-h"><h2>Risk rating</h2>' + LCP.riskPill(d.risk) + '</div><ul class="bul">' + d.risk.reasons.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul><p style="font-size:12px;color:var(--mut);margin:8px 0 0">Low 0–1 points, Medium 2–3, High 4+.</p></div>'
      + (d.distress.length ? '<div class="card"><div class="card-h"><h2>Distress signals at this postcode</h2></div><ul class="list">' + d.distress.map(function (s) { return '<li><div class="main"><div class="t">' + esc(s.category) + '</div><div class="d">' + esc(s.source) + ' · ' + esc(s.dateLabel) + ' · ' + esc(s.status) + '</div><div class="d">' + esc(s.impact) + '</div></div>' + pill(s.cls >= 3 ? 'bad' : 'warn', P.DISTRESS_CLASSES[s.cls - 1].label) + '</li>'; }).join('') + '</ul></div>' : '')
      + '</div></div>';
  }

  // ----- interactive underwriting -----
  function leverRange(d, l) {
    const u = d.uw;
    if (l.key === 'price') return {min: Math.max(1000, Math.round(u.price * 0.5 / 500) * 500), max: Math.round(Math.max(u.price * 1.5, (u.ceiling || 0) * 1.1) / 500) * 500};
    return {min: l.min, max: l.max};
  }
  function leverText(l, v) {
    if (v == null) return l.key === 'leaseYears' ? 'Not entered' : '—';
    if (l.key === 'price' || l.key === 'refurb' || l.key === 'epc') return money(v, true);
    if (l.key === 'leaseYears' || l.key === 'holdYears') return v + ' years';
    if (l.key === 'ratePct' || l.key === 'exitYieldPct') return (+v).toFixed(2) + '%';
    return (+v).toFixed(l.step < 1 ? 1 : 0) + '%';
  }
  function uwTab(d) {
    const base = P.baseLevers(d.uw), L = Object.assign({}, base, S.levers[d.id] || {});
    const levers = P.LEVERS.map(function (l) {
      const rg = leverRange(d, l), v = L[l.key] == null ? (l.key === 'leaseYears' ? 0 : rg.min) : L[l.key];
      const changed = S.levers[d.id] && S.levers[d.id][l.key] != null && S.levers[d.id][l.key] !== base[l.key];
      return '<div class="lever"><div class="lh"><span>' + esc(l.label) + ' <span class="u">' + esc(l.unit) + '</span></span><span><b id="lv-' + l.key + '">' + leverText(l, L[l.key]) + '</b>' + (changed ? ' <span class="ch">was ' + leverText(l, base[l.key]) + '</span>' : '') + '</span></div>'
        + '<input type="range" data-lever="' + l.key + '" min="' + rg.min + '" max="' + rg.max + '" step="' + l.step + '" value="' + v + '" aria-label="' + esc(l.label) + '"></div>';
    }).join('');
    return '<div class="grid g-uw"><div class="card" style="align-self:start"><div class="card-h"><h2>Assumptions</h2><button class="btn sm" id="uw-reset">Reset to house view</button></div>' + levers
      + '<p style="font-size:12px;color:var(--mut);margin:10px 0 0">Every change re-runs the approved monthly model and the 14 hurdles. Lease length feeds hurdle 14. Changes are not saved to the approved assumptions; record a challenge on the IC tab to propose one.</p></div>'
      + '<div id="uw-out">' + uwResults(d) + '</div></div>';
  }
  function delta(now, was, fmt, better) {
    if (now == null || was == null || !isFinite(now) || !isFinite(was)) return '';
    const dd = now - was;
    if (Math.abs(dd) < 1e-9) return '<span class="delta eq">no change</span>';
    const good = better === 'down' ? dd < 0 : dd > 0;
    return '<span class="delta ' + (good ? 'up' : 'dn') + '">' + (dd > 0 ? '+' : '−') + fmt(Math.abs(dd)) + '</span>';
  }
  function uwResults(d) {
    const lev = S.levers[d.id] || {};
    const base = S.scen[d.id + '|base'] || (S.scen[d.id + '|base'] = P.runScenario(d.uw, S.data.gates, {}, {}, {ceiling: true}));
    const key = JSON.stringify(lev);
    let cur = S.scen[d.id + '|cur'];
    if (!cur || cur.key !== key) { cur = S.scen[d.id + '|cur'] = P.runScenario(d.uw, S.data.gates, lev, {}); cur.key = key; }
    if (!cur.ok) return '<div class="alert">The model needs ' + esc((cur.missing || []).join(', ')) + '.</div>';
    const ceilingKnown = cur.ceiling !== undefined;
    const set = P.scenarioSet(d.uw, S.data.gates, S.asm, lev, {});
    const sens = P.sensitivities(d.uw, S.data.gates, lev, {});
    const pp = function (v) { return (v * 100).toFixed(1) + 'pts'; };
    const res = '<div class="res">'
      + kpi('Levered IRR', pct(cur.irrLev), delta(cur.irrLev, base.irrLev, pp)) + kpi('Unlevered IRR', pct(cur.irrUnlev), delta(cur.irrUnlev, base.irrUnlev, pp))
      + kpi('Net yield on cost', pct(cur.netYield), delta(cur.netYield, base.netYield, pp)) + kpi('Equity multiple', times(cur.multiple), delta(cur.multiple, base.multiple, function (v) { return v.toFixed(2) + 'x'; }))
      + kpi('Equity required', money(cur.equity), delta(cur.equity, base.equity, function (v) { return money(v).replace(/<[^>]+>/g, ''); }, 'down')) + kpi('Interest cover', times(cur.dscr), delta(cur.dscr, base.dscr, function (v) { return v.toFixed(2) + 'x'; }))
      + kpi('Hurdles', cur.cleared + ' pass · ' + cur.fails + ' fail', cur.fails ? '<span class="delta dn">Fails ' + cur.gates.gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }).join(', ') + '</span>' : '<span class="delta up">None failing</span>', cur.fails ? '' : 'lead')
      + kpi('Maximum acceptable price', ceilingKnown ? money(cur.ceiling) : '<span style="font-size:14px" class="missing">Calculating…</span>', 'Base ' + money(base.ceiling)) + '</div>';
    const sc = '<div class="card"><div class="card-h"><h2>Scenarios</h2><span class="note">Base, downside and upside on the assumptions at left</span></div><div class="tw" style="border:0"><table class="tight scen"><thead><tr><th></th>' + set.map(function (s) { return '<th class="n">' + s.label + '</th>'; }).join('') + '</tr></thead><tbody>'
      + [['Rent to Laurito', function (r) { return money(r.rent); }], ['Exit yield', function (r) { return pct(r.exitYield, 2); }], ['Net yield on cost', function (r) { return pct(r.netYield); }], ['Unlevered IRR', function (r) { return pct(r.irrUnlev); }], ['Levered IRR', function (r) { return pct(r.irrLev); }], ['Equity multiple', function (r) { return times(r.multiple); }], ['Exit value', function (r) { return money(r.exitValue); }], ['Hurdles failing', function (r) { return r.fails ? '<b style="color:var(--bad)">' + r.fails + '</b>' : '0'; }]]
        .map(function (m) { return '<tr><td>' + m[0] + '</td>' + set.map(function (s) { return '<td class="n">' + (s.run.ok ? m[1](s.run) : NA) + '</td>'; }).join('') + '</tr>'; }).join('')
      + '<tr><td style="font-size:12px;color:var(--mut)">Basis</td>' + set.map(function (s) { return '<td style="font-size:11.5px;color:var(--mut);text-align:right">' + esc(s.basis) + '</td>'; }).join('') + '</tr></tbody></table></div></div>';
    let torn = '';
    if (sens) {
      const span = Math.max.apply(null, sens.rows.map(function (r) { return Math.max(Math.abs((r.low || sens.base) - sens.base), Math.abs((r.high || sens.base) - sens.base)); }).concat([0.0001]));
      torn = '<div class="card"><div class="card-h"><h2>Principal sensitivities</h2><span class="note">Levered IRR, base ' + pct(sens.base) + '</span></div><div class="torn">'
        + sens.rows.map(function (r) {
          const lo = r.low != null ? (sens.base - r.low) / span * 100 : 0, hi = r.high != null ? (r.high - sens.base) / span * 100 : 0;
          return '<div class="row" title="' + esc(r.label) + ': ' + (r.low != null ? (r.low * 100).toFixed(1) : '—') + '% to ' + (r.high != null ? (r.high * 100).toFixed(1) : '—') + '%' + (r.lowFails ? '; adverse case fails ' + r.lowFails + ' hurdle(s)' : '') + '"><span class="l">' + esc(r.label) + (r.lowFails ? ' <b style="color:var(--bad)">·</b>' : '') + '</span><span class="lo"><span style="width:' + Math.max(0, Math.min(100, lo)) + '%"></span><em>' + (r.low != null ? (r.low * 100).toFixed(1) + '%' : '') + '</em></span><span class="hi"><span style="width:' + Math.max(0, Math.min(100, hi)) + '%"></span><em>' + (r.high != null ? (r.high * 100).toFixed(1) + '%' : '') + '</em></span></div>';
        }).join('') + '</div><p style="font-size:12px;color:var(--mut);margin:8px 0 0">Grey: adverse move. Navy: favourable move. A red dot means the adverse case fails at least one hurdle.</p></div>';
    }
    const yrs = cur.result.years || [];
    const sched = '<div class="card"><div class="card-h"><h2>Annual cash flow</h2><button class="btn sm" id="uw-csv">Export schedule</button></div><div class="tw" style="border:0"><table class="tight"><thead><tr><th>Year</th><th class="n">Rent</th><th class="n">Opex</th><th class="n">NOI</th><th class="n">Capex</th><th class="n">Interest</th><th class="n">Sale</th><th class="n">Cash to equity</th></tr></thead><tbody>'
      + yrs.map(function (y) { return '<tr><td>' + y.year + ' <span style="color:var(--mut);font-size:12px">' + esc(y.from) + '–' + esc(y.to) + '</span></td><td class="n">' + money(y.rent, true) + '</td><td class="n">' + money(-y.opex, true) + '</td><td class="n">' + money(y.noi, true) + '</td><td class="n">' + money(-y.capex, true) + '</td><td class="n">' + money(-y.interest, true) + '</td><td class="n">' + money(y.sale, true) + '</td><td class="n"><b>' + money(y.cash, true) + '</b></td></tr>'; }).join('')
      + '</tbody></table></div><p style="font-size:12px;color:var(--mut);margin:8px 0 0">From the approved monthly model. Equity at entry ' + money(cur.equity, true) + '; loan ' + money(cur.debt, true) + '.</p></div>';
    return res + sc + torn + sched;
  }
  function bindUw(d) {
    let t1, t2;
    const out = document.getElementById('uw-out');
    const refresh = function () { out.innerHTML = uwResults(d); bindCsv(); };
    const bindCsv = function () {
      const b = document.getElementById('uw-csv');
      if (b) b.onclick = function () {
        const cur = S.scen[d.id + '|cur'], L = cur.levers;
        const rows = [['Laurito Capital: annual cash flow schedule'], ['Deal', d.name], ['Model', 'Approved Acquisitions model (QuickModel + GatesModel)'], ['Generated', new Date().toISOString()], ['Assumptions', JSON.stringify(L)], [],
          ['Year', 'From', 'To', 'Rent', 'Opex', 'NOI', 'Capex', 'Interest', 'Sale', 'Cash to equity']]
          .concat(cur.result.years.map(function (y) { return [y.year, y.from, y.to, Math.round(y.rent), Math.round(y.opex), Math.round(y.noi), Math.round(y.capex), Math.round(y.interest), Math.round(y.sale), Math.round(y.cash)]; }))
          .concat([[], ['Levered IRR', cur.irrLev], ['Unlevered IRR', cur.irrUnlev], ['Equity multiple', cur.multiple], ['Equity', Math.round(cur.equity)], ['Hurdles failing', cur.fails]]);
        LCP.download('laurito-schedule-' + d.id.replace(/[^a-z0-9]+/gi, '-') + '.csv', P.csv(rows), 'text/csv');
      };
    };
    bindCsv();
    document.querySelectorAll('[data-lever]').forEach(function (inp) {
      inp.oninput = function () {
        const l = P.LEVERS.find(function (x) { return x.key === inp.dataset.lever; });
        const v = Number(inp.value);
        S.levers[d.id] = Object.assign({}, S.levers[d.id] || {}, {[l.key]: l.key === 'leaseYears' && v === 0 ? null : v});
        document.getElementById('lv-' + l.key).innerHTML = leverText(l, S.levers[d.id][l.key]);
        clearTimeout(t1); t1 = setTimeout(refresh, 60);
        // The max bid is a search over price, so it runs once the slider settles.
        clearTimeout(t2); t2 = setTimeout(function () {
          const cur = S.scen[d.id + '|cur'];
          if (cur && cur.ok && cur.ceiling === undefined) { cur.ceiling = E.bidCeiling(cur.rent, cur.assumptions, S.data.gates, {}, d.uw.deal); refresh(); }
        }, 350);
      };
    });
    const t = setTimeout(function () { const cur = S.scen[d.id + '|cur']; if (cur && cur.ok && cur.ceiling === undefined) { cur.ceiling = E.bidCeiling(cur.rent, cur.assumptions, S.data.gates, {}, d.uw.deal); refresh(); } }, 50);
    void t;
    const rs = document.getElementById('uw-reset');
    if (rs) rs.onclick = function () { delete S.levers[d.id]; delete S.scen[d.id + '|cur']; route(); };
  }

  // ----- evidence and audit: provenance of every material figure -----
  function evidenceTab(d) {
    const u = d.uw || {}, a = u.assumptions || {}, reg = ST.deal(d.id), ver = reg.verified || {};
    const lotsAt = String(S.data.lots.updated_at || '').slice(0, 10), gatesAt = S.data.gates.updated, rentsAt = (S.data.rents && (S.data.rents.updated || S.data.rents.as_of)) || '';
    const rows = [
      ['price', 'Asking price', u.price ? money(u.price, true) : null, d.source + ' listing' + (d.url ? ' (<a href="' + esc(d.url) + '" target="_blank" rel="noopener">link</a>)' : ''), lotsAt, u.priceBasis === 'estimate' ? 'Estimated from area sold prices' : 'As listed', u.priceBasis === 'estimate' ? 'Low' : (d.site.checked === false ? 'Medium: lot page not re-read' : 'High'), 'verified'],
      ['beds', 'Homes and bedrooms', u.mix ? (u.mix.units + ' × ' + (u.mix.shared ? 'room' : u.mix.beds + '-bed')) : null, 'Listing text', lotsAt, u.mix && u.mix.assumed ? 'Assumed: ' + (a.flatBeds || 2) + '-bed flat / ' + (a.houseBeds || 3) + '-bed house default' : 'As listed', u.mix && u.mix.assumed ? 'Low' : 'High', u.mix && u.mix.assumed ? 'estimate' : 'verified'],
      ['rent', 'Rent to Laurito', u.rent ? money(u.rent, true) + ' a year' : null, u.lha ? 'Local Housing Allowance 2026/27, ' + esc(u.lha.brma) : 'Contract', rentsAt || '2026-04', u.incomeWhy + ' × ' + a.ownerSharePct + '% owner share (gate 13 cover)', u.lha && u.lha.proxy ? 'Low: proxy allowance area' : 'Medium: allowance, not a contract rent', /^Rent stated/.test(u.incomeWhy || '') ? 'verified' : 'estimate'],
      ['opex', 'Operating costs', u.costs ? money(u.costs.opex.total, true) + ' a year' : null, 'Engine house allowances (engine-model.js DEFAULTS)', gatesAt, 'Per-home allowances: repairs £' + a.repairsPerHome + ', insurance £' + a.insurancePerHome + ', lifecycle £' + a.lifecyclePerHome + ', voids ' + a.voidPct + '%', 'Medium: house view', 'estimate'],
      ['works', 'Refurbishment and EPC', u.costs ? money(u.costs.works.total, true) : null, 'Engine house allowances', gatesAt, 'Refurb per home by type, EPC £' + a.epcPerHome + ' per home, ' + a.contingencyPct + '% contingency. No survey or EPC on file.', 'Low: no survey', 'estimate'],
      ['tax', 'Purchase tax and fees', u.costs ? money(u.costs.acq.total, true) : null, 'purchase-tax.js (statutory rates)', u.costs && u.costs.tax.asAt ? u.costs.tax.asAt : gatesAt, 'SDLT/LBTT/LTT by country, legal ' + a.legalPct + '%, survey, LC fee ' + a.lcAcqFeePct + '%', 'High: statutory', 'verified'],
      ['debt', 'Debt terms', a.ltvPct != null ? a.ltvPct + '% LTV at ' + (+a.ratePct).toFixed(2) + '%' : null, 'Hurdle anchors (gates.json)', gatesAt, 'Interest only. No lender term sheet on file.', 'Medium: anchor, not a quote', 'estimate'],
      ['exit', 'Exit yield and hold', a.exitYieldPct != null ? (+a.exitYieldPct).toFixed(2) + '% after ' + a.holdYears + ' years' : null, 'Hurdle anchors (gates.json)', gatesAt, 'Flat exit yield, no growth (hurdle 1)', 'Medium: anchor', 'estimate'],
      ['value', 'Market valuation', null, 'Land Registry Price Paid via valuation-model.js', '', 'Comparable sales, indexed. Not a RICS valuation.', 'See summary', 'estimate'],
      ['returns', 'IRR, multiple, hurdles', u.ok ? pct(d.irrLev) + ' · ' + times(d.multiple) : null, 'Approved model: quick-model.js and gates-model.js', gatesAt, 'Calculated, not assumed', 'Follows inputs', 'model'],
      ['rec', 'Recommendation and risk', d.rec.label, 'platform-model.js rules', today, 'Rule-based classification of model output', 'Follows inputs', 'model']
    ];
    const canV = LCP.can('edit');
    return '<div class="alert info">Verified figures are on a listing or statutory source. <span class="tag est">Estimate</span> figures are house assumptions. <span class="tag">Model</span> figures are calculated. Nothing on this page is AI-generated; AI-written text elsewhere (the weekly brief) is marked <span class="tag ai">AI</span> and needs human review.</div>'
      + '<div class="tw"><table><thead><tr><th>Figure</th><th class="n">Value</th><th>Source</th><th>Reporting date</th><th>Assumption</th><th>Confidence</th><th>Class</th><th>Reviewer</th><th>Last update</th></tr></thead><tbody>'
      + rows.map(function (r) {
        const v = ver[r[0]];
        return '<tr><td><b>' + esc(r[1]) + '</b></td><td class="n">' + (r[2] == null ? (r[0] === 'value' ? '<a href="#deal/' + encodeURIComponent(d.id) + '">Summary</a>' : NA) : r[2]) + '</td><td>' + r[3] + '</td><td>' + (r[4] ? day(r[4]) : NA) + '</td><td style="max-width:280px">' + esc(r[5]) + '</td><td>' + esc(r[6]) + '</td><td>'
          + (r[7] === 'verified' ? '<span class="tag ver">Verified source</span>' : r[7] === 'model' ? '<span class="tag">Model</span>' : '<span class="tag est">Estimate</span>') + '</td>'
          + '<td>' + (v ? esc(v.by) : (canV ? '<button class="btn sm" data-verify="' + r[0] + '">Mark reviewed</button>' : '<span class="missing">Not reviewed</span>')) + '</td><td>' + (v ? day(v.date) : NA) + '</td></tr>';
      }).join('') + '</tbody></table></div>'
      + '<div class="card" style="margin-top:16px"><div class="card-h"><h2>Audit trail for this deal</h2><span class="note">Stored on this device; export from Decisions and Actions</span></div>' + LCP.auditTable(ST.get().audit.filter(function (x) { return x.entity === 'deal:' + d.id; }).slice(-50).reverse()) + '</div>';
  }
  function bindEvidence(d) {
    document.querySelectorAll('[data-verify]').forEach(function (b) { b.onclick = function () { ST.setDeal(d.id, 'verified.' + b.dataset.verify, {by: ST.who(), date: new Date().toISOString()}); route(); }; });
  }
  LCP.auditTable = function (rows) {
    if (!rows.length) return '<p class="missing">No changes recorded yet.</p>';
    const v = function (x) { return x == null ? '<span class="missing">—</span>' : esc(typeof x === 'object' ? JSON.stringify(x).slice(0, 120) : String(x).slice(0, 120)); };
    return '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>When</th><th>Who</th><th>Item</th><th>Field</th><th>From</th><th>To</th></tr></thead><tbody>'
      + rows.map(function (r) { return '<tr><td style="white-space:nowrap">' + esc(r.ts.slice(0, 16).replace('T', ' ')) + '</td><td>' + esc(r.by) + '</td><td>' + esc(r.entity.replace(/^deal:/, '').slice(0, 40)) + '</td><td>' + esc(r.field) + '</td><td>' + v(r.from) + '</td><td>' + v(r.to) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  };

  start();
})();
