/* Market Intelligence (distress, occupational demand, network sourcing, data sources) and the deal-level
   Demand and readiness tab. Every signal carries its source and date; anything without a source is not shown. */
(function () {
  'use strict';
  const LCP = window.LCP, P = LCP.P, ST = LCP.ST, S = LCP.S;
  const esc = LCP.esc, money = LCP.money, pct = LCP.pct, day = LCP.day, pill = LCP.pill, NA = LCP.NA;
  const today = LCP.today;
  const VERIFY = ['Unverified', 'In review', 'Verified', 'False positive'];
  const REL_CATS = ['Insolvency practitioner', 'Restructuring lawyer', 'Bank or alternative lender', 'Debt provider (distressed book)', 'Receiver', 'Auctioneer', 'Property agent', 'Registered provider', 'Local authority', 'Housing operator', 'Property manager'];

  // ---------- deal tab: demand chain and ecosystem readiness ----------
  LCP.demandTab = function (d) {
    const dc = P.demandChain(d, S.files.demand), rd = P.readiness(d, S.data.gates, ST.deal(d.id)), can = LCP.can('edit');
    const lab = {evidenced: 'Evidenced', assumed: 'Assumed', derived: 'Derived', missing: 'Missing', risk: 'At risk'};
    const tone = {evidenced: 'good', assumed: 'warn', derived: 'neutral', missing: 'bad', risk: 'bad'};
    return '<div class="card"><div class="card-h"><h2>Occupational demand and leaseability</h2>' + pill(dc.missing.length ? (dc.missing.length > 2 ? 'bad' : 'warn') : 'good', dc.verdict) + '</div>'
      + '<p style="margin:0 0 12px;color:var(--ink-2)">Can this property support the proposed occupational strategy? Each link must hold for the rent, and so the value, to be sustainable.</p>'
      + '<div class="chain">' + dc.links.map(function (l) { return '<div class="lk ' + l.status + '"><h4>' + esc(l.step) + '</h4><div style="margin-bottom:6px">' + pill(tone[l.status], lab[l.status]) + '</div><div>' + esc(l.text) + '</div>' + (l.url ? '<div style="margin-top:6px"><a href="' + esc(l.url) + '" target="_blank" rel="noopener">Source ↗</a></div>' : '') + '</div>'; }).join('') + '</div>'
      + (dc.missing.length ? '<p style="font-size:13px;margin:10px 0 0"><b>Missing evidence:</b> ' + esc(dc.missing.map(function (l) { return l.step; }).join(', ')) + '. Waiting lists, suitable supply, the planning pipeline and operator void history are not on file for any area.</p>' : '')
      + '</div>'
      + '<div class="card"><div class="card-h"><h2>Ecosystem execution readiness</h2><span class="note">' + esc(rd.method) + '</span></div>'
      + '<div style="display:flex;gap:28px;align-items:center;margin-bottom:14px;flex-wrap:wrap"><div><div class="score">' + rd.score + '<span style="font-size:18px;color:var(--mut)">/100</span></div><div class="meter" style="width:180px"><span style="width:' + rd.score + '%"></span></div></div>'
      + '<div style="color:var(--ink-2);max-width:620px">' + rd.gaps.length + ' gaps between acquisition and operational start. ' + esc(rd.completion) + '</div></div>'
      + '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>Criterion</th><th>Weight</th><th>Status</th><th>Basis</th><th>Responsible</th></tr></thead><tbody>'
      + rd.rows.map(function (r) {
        return '<tr><td><b>' + esc(r.label) + '</b></td><td>' + r.weight + '</td><td><select class="in" data-ready="' + r.key + '"' + (can ? '' : ' disabled') + '>' + ['ready', 'partial', 'gap', 'unknown'].map(function (k) { return '<option value="' + k + '"' + (k === r.status ? ' selected' : '') + '>' + P.READY_LABEL[k] + '</option>'; }).join('') + '</select>' + (r.manual ? '<div class="d" style="font-size:11px;color:var(--mut)">set by team</div>' : '') + '</td>'
          + '<td><input class="in" data-ready-note="' + r.key + '" value="' + esc(r.manual ? r.basis : '') + '" placeholder="' + esc(r.basis) + '" style="width:100%;min-width:240px"' + (can ? '' : ' disabled') + '></td>'
          + '<td><input class="in" data-ready-owner="' + r.key + '" value="' + esc(r.ownerDefault ? '' : r.owner) + '" placeholder="' + esc(r.owner) + '" style="width:170px"' + (can ? '' : ' disabled') + '></td></tr>';
      }).join('') + '</tbody></table></div></div>';
  };
  LCP.demandAfter = function (d) {
    const cur = function (k) { return Object.assign({}, ((ST.deal(d.id).readiness) || {})[k] || {}); };
    document.querySelectorAll('[data-ready]').forEach(function (s) { s.onchange = function () { const o = cur(s.dataset.ready); o.status = s.value; ST.setDeal(d.id, 'readiness.' + s.dataset.ready, o); LCP.route(); }; });
    document.querySelectorAll('[data-ready-note]').forEach(function (s) { s.onchange = function () { const o = cur(s.dataset.readyNote); o.note = s.value.trim(); ST.setDeal(d.id, 'readiness.' + s.dataset.readyNote, o); }; });
    document.querySelectorAll('[data-ready-owner]').forEach(function (s) { s.onchange = function () { const o = cur(s.dataset.readyOwner); o.owner = s.value.trim(); ST.setDeal(d.id, 'readiness.' + s.dataset.readyOwner, o); }; });
  };

  // ======================================================================
  // 04 MARKET INTELLIGENCE
  // ======================================================================
  const IF = {cls: '', cat: '', past: false, ver: ''};
  LCP.view('intel', function (args) {
    const tab = args[0] === 'frameworks' ? 'contracts' : args[0] || 'distress';
    const tabs = [['distress', 'Distress and acquisition'], ['demand', 'Occupational demand'], ['outlook', 'Price and rent outlook'], ['areas', 'Area profiles'], ['contracts', 'Contracts and tenders'], ['network', 'Network sourcing'], ['sources', 'Data sources and AI controls']];
    return LCP.head('04 · Market Intelligence', 'Market intelligence', 'Distress before it reaches the open market, the occupational demand behind the rent, and the relationships that bring deals in. Each item shows its source and date; unverified items are labelled.', '')
      + '<nav class="tabs">' + tabs.map(function (t) { return '<a href="#intel/' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>'
      + (tab === 'contracts' && LCP.frameworksTab ? LCP.frameworksTab(args) : tab === 'areas' && LCP.areasTab ? LCP.areasTab(args) : ({distress: distressTab, demand: demandTab, outlook: outlookTab, network: networkTab, sources: sourcesTab}[tab] || distressTab)());
  });
  LCP.view('intel').after = function (args) {
    const tab = args[0] === 'frameworks' ? 'contracts' : args[0] || 'distress';
    document.querySelectorAll('[data-if]').forEach(function (s) { s.onchange = function () { IF[s.dataset.if] = s.type === 'checkbox' ? s.checked : s.value; LCP.route(); }; });
    document.querySelectorAll('[data-sig]').forEach(function (s) { s.onchange = function () { ST.setSignal(s.dataset.sig, 'status', s.value); LCP.route(); }; });
    document.querySelectorAll('[data-of]').forEach(function (s) { s.onchange = function () { OF[s.dataset.of] = s.value; LCP.route(); }; });
    if (tab === 'network') bindNetwork();
    if (tab === 'areas' && LCP.areasAfter) LCP.areasAfter(args);
    if (tab === 'contracts' && LCP.frameworksAfter) LCP.frameworksAfter(args);
    if (tab === 'sources') { const b = document.getElementById('brief-ok'); if (b) b.onclick = function () { ST.setSignal('briefing:' + (S.files.briefing.generated || ''), 'status', 'Human reviewed'); LCP.route(); }; }
    const ex = document.getElementById('sig-csv');
    if (ex) ex.onclick = function () {
      LCP.download('laurito-distress-signals-' + today + '.csv', P.csv([['Class', 'Category', 'Subject', 'City', 'Postcode', 'Source', 'URL', 'Date', 'Reliability', 'Evidence', 'Potential valuation impact', 'Seller motivation', 'Recommended investigation', 'Verification']]
        .concat(signals().map(function (s) { return [P.DISTRESS_CLASSES[s.cls - 1].label, s.category, s.subject, s.city, s.postcode, s.source, s.url, s.date, s.reliability, s.evidence, s.impact, s.motivation, s.investigate, verifyOf(s)]; }))), 'text/csv');
    };
  };
  function verifyOf(s) { return ST.signal(s.id).status || s.status; }
  function signals() {
    return S.signals.filter(function (s) {
      if (!IF.past && s.past) return false;
      if (IF.cls && String(s.cls) !== IF.cls) return false;
      if (IF.cat && s.category !== IF.cat) return false;
      if (IF.ver && verifyOf(s) !== IF.ver) return false;
      return true;
    });
  }
  function distressTab() {
    const live = S.signals.filter(function (s) { return !s.past; });
    const byCls = P.DISTRESS_CLASSES.map(function (c) { return live.filter(function (s) { return s.cls === c.key; }).length; });
    const cov = P.distressCoverage(S.signals, S.files);
    const list = signals(), cats = Array.from(new Set(S.signals.map(function (s) { return s.category; }))).sort();
    const lenders = P.lenderExposure(S.files.preDistress);
    const model = S.files.preDistress && S.files.preDistress.model;
    const dealsAt = function (s) { const k = P.pcKey(s.postcode); return k ? S.deals.filter(function (d) { return P.pcKey(d.postcode) === k; }) : []; };
    const fp = S.signals.filter(function (s) { return verifyOf(s) === 'False positive'; }).length;
    const can = LCP.can('edit');
    return '<div class="kpis" style="grid-template-columns:repeat(5,1fr)">'
      + P.DISTRESS_CLASSES.map(function (c, i) { return LCP.kpi(c.key + '. ' + c.label, byCls[i], ['Filings-based pressure', 'Score 4+ or development stall', 'Formal process stated at source', 'Formal process, sale within ' + S.asm.acuteDays + ' days'][i], i === 3 && byCls[3] ? 'lead' : ''); }).join('')
      + LCP.kpi('False positives logged', fp, 'Feeds screening rule refinement') + '</div>'
      + '<div class="card"><div class="card-h"><h2>Signals</h2><span class="note">' + list.length + ' shown · <button class="btn sm" id="sig-csv">Export</button></span></div>'
      + '<div class="filters"><select data-if="cls"><option value="">All classes</option>' + P.DISTRESS_CLASSES.map(function (c) { return '<option value="' + c.key + '"' + (IF.cls === String(c.key) ? ' selected' : '') + '>' + c.key + '. ' + c.label + '</option>'; }).join('') + '</select>'
      + '<select data-if="cat"><option value="">All categories</option>' + cats.map(function (c) { return '<option' + (IF.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select>'
      + '<select data-if="ver"><option value="">Any verification</option>' + VERIFY.concat(['Source document seen']).map(function (v) { return '<option' + (IF.ver === v ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select>'
      + '<label class="chk"><input type="checkbox" data-if="past"' + (IF.past ? ' checked' : '') + '> Include historic</label></div>'
      + '<div class="tw" style="max-height:720px"><table class="tight" style="min-width:1100px"><thead><tr><th>Class</th><th>Signal</th><th>Source and date</th><th>Reliability</th><th>Pricing and approach</th><th>Verification</th></tr></thead><tbody>'
      + list.slice(0, 250).map(function (s) {
        const ds = dealsAt(s), v = verifyOf(s);
        return '<tr><td>' + pill(s.cls === 4 ? 'bad' : s.cls === 3 ? 'bad' : s.cls === 2 ? 'warn' : 'neutral', s.cls + '. ' + P.DISTRESS_CLASSES[s.cls - 1].label) + '</td>'
          + '<td style="min-width:230px"><div class="t">' + esc(s.subject) + '</div><div class="d">' + esc(s.category) + (s.city ? ' · ' + esc(s.city) : '') + (s.titles ? ' · ' + s.titles + ' titles in target cities' : '') + '</div>'
          + (ds.length ? '<div class="d">In pipeline: ' + ds.map(function (d) { return '<a href="#deal/' + encodeURIComponent(d.id) + '">' + esc(d.rec.label) + ', max ' + money(d.ceiling).replace(/<[^>]+>/g, '') + '</a>'; }).join(', ') + '</div>' : '') + '</td>'
          + '<td style="min-width:170px">' + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.source) + ' ↗</a>' : esc(s.source)) + '<div class="d">' + esc(s.dateLabel) + '</div></td>'
          + '<td style="font-size:12.5px;min-width:160px">' + esc(s.reliability) + '<div class="d" title="' + esc(s.evidence) + '">' + esc(String(s.evidence || '').slice(0, 110)) + (String(s.evidence || '').length > 110 ? '…' : '') + '</div></td>'
          + '<td style="font-size:12.5px;min-width:240px"><div><b>Impact:</b> ' + esc(s.impact) + '</div><div class="d"><b>Motivation:</b> ' + esc(s.motivation) + '</div><div class="d"><b>Investigate:</b> ' + esc(s.investigate) + '</div></td>'
          + '<td><select class="in" data-sig="' + esc(s.id) + '"' + (can ? '' : ' disabled') + '>' + (VERIFY.indexOf(v) < 0 ? '<option selected>' + esc(v) + '</option>' : '') + VERIFY.map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select></td></tr>';
      }).join('') + '</tbody></table></div>' + (list.length > 250 ? '<p class="missing">First 250 shown; filter to narrow.</p>' : '')
      + '<p style="font-size:12px;color:var(--mut);margin:10px 0 0">Classification: <b>1</b> corporate filings pressure (score 3 to 3.5); <b>2</b> score 4+ (backtest: about 1 in 8 enter insolvency within 2 years) or a stalled scheme; <b>3</b> receiver, administrator, mortgagee or court sale stated at source; <b>4</b> as 3 with the sale inside ' + S.asm.acuteDays + ' days. Distress informs pricing (bid to the max bid, approach early) and is never presented to an owner as fact.</p></div>'
      + '<div class="grid g3" style="margin-top:16px"><div class="card"><div class="card-h"><h2>Coverage of the taxonomy</h2></div><table class="tight"><tbody>' + cov.map(function (c) { return '<tr><td><b>' + esc(c.name) + '</b><div class="d" style="font-size:12px;color:var(--mut)">' + esc(c.note) + '</div></td><td class="n">' + (c.n == null ? '' : c.n) + '</td><td>' + pill(c.state === 'Tracked' ? 'good' : c.state === 'Partial' ? 'warn' : 'muted', c.state) + '</td></tr>'; }).join('') + '</tbody></table></div>'
      + '<div class="card"><div class="card-h"><h2>Debt-provider research</h2><span class="note">Lenders on pressured landlords\' charges</span></div>'
      + '<table class="tight"><thead><tr><th>Lender</th><th class="n">Landlords (score 3+)</th><th class="n">Of which 4+</th></tr></thead><tbody>' + lenders.slice(0, 10).map(function (l) { return '<tr><td>' + esc(l.lender) + '</td><td class="n">' + l.landlords + '</td><td class="n">' + l.emerging + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<p style="font-size:12px;color:var(--mut);margin:8px 0 0">From registered charges in the pre-distress screen (' + day(S.files.preDistress && S.files.preDistress.updated) + '). ' + esc(model && model.lender || '') + ' A lender appearing here is a research lead for portfolio or loan sales, not evidence that the lender is distressed.</p></div>'
      + (model ? '<div class="card"><div class="card-h"><h2>How reliable is the screen?</h2></div><p style="font-size:13px;margin:0">' + esc(model.note) + '</p><p style="font-size:13px;margin:8px 0 0">' + esc(model.lead || '') + '</p></div>' : '')
      + '</div>';
  }

  function demandTab() {
    const dm = S.files.demand, rents = S.data.rents;
    if (!dm) return '<div class="alert">demand.json could not be loaded. No demand figures are shown.</div>';
    const cities = Object.keys(dm.cities);
    const map = {'City Of Bristol': 'Bristol'};
    const stat = function (c, k) { const s = c.stats && c.stats[k]; return s && s.value != null ? '<b>' + Number(s.value).toLocaleString('en-GB') + '</b>' : NA; };
    const lha = function (name) { const a = rents.lha.areas[name]; return a ? a.monthly : null; };
    const omr = function (name) { const a = rents.omr && rents.omr.areas && rents.omr.areas[name]; return a ? a.monthly : null; };
    const matrix = [
      ['Local authority housing need (TA, duties)', 'Tracked', 'MHCLG statutory homelessness tables, quarterly'], ['Housing waiting lists', 'Not on file', 'Source needed: LAHS / council allocations data'],
      ['Existing suitable supply', 'Partial', 'EPC building counts for target cities; not matched to need'], ['Planning and development pipeline', 'Partial', 'Manchester and Birmingham schemes only'],
      ['Affordable housing delivery', 'Not on file', 'Source needed: MHCLG affordable housing supply tables'], ['Registered-provider demand', 'Partial', 'RP charities register; no RP requirement statements'],
      ['Operator requirements', 'Partial', 'Framework specs on the Partners site (home type, beds, towns)'], ['Local authority procurement frameworks', 'Tracked', 'Find a Tender, Contracts Finder, BiP; weekly'],
      ['Contract availability', 'Tracked', 'Contract stage: tender open, open to join, upcoming'], ['Supported lease terms', 'Partial', '16 of 45 frameworks state a lease term'],
      ['Rental affordability, LHA and market rents', 'Tracked', 'LHA ' + rents.lha.period + '; ONS private rents ' + ((rents.omr && rents.omr.month) || '')], ['Void and occupancy risk', 'Not on file', 'No operator void history; model assumes ' + window.EngineModel.DEFAULTS.voidPct + '%'],
      ['Property management capacity', 'Not on file', 'Mack Living capacity by area not recorded']
    ];
    const cols = cities.map(function (k) {
      const c = dm.cities[k], name = map[k] || k, l = lha(name), o = omr(name);
      const deals = S.deals.filter(function (d) { return P.cityKey(d) === k; }), active = deals.filter(P.isActive);
      const contracts = S.R.contracts.filter(function (x) { return x.stage.bucket !== 'other' && x.matches.some(function (m) { return P.cityKey({city: m.site.town, region: m.site.region}) === k; }); });
      return {k: k, c: c, name: name, l: l, o: o, deals: deals, active: active, contracts: contracts, ta: c.stats && c.stats.ta_total};
    });
    const rows = [
      ['Households in temporary accommodation', function (x) { return stat(x.c, 'ta_total'); }],
      ['of which with children', function (x) { return stat(x.c, 'ta_with_children'); }],
      ['In B&amp;B or nightly paid', function (x) { return x.c.stats && x.c.stats.ta_bnb && x.c.stats.ta_bnb.value != null ? '<b>' + ((+x.c.stats.ta_bnb.value || 0) + (+(x.c.stats.ta_nightly_paid || {}).value || 0)).toLocaleString('en-GB') + '</b>' : NA; }],
      ['Placed out of area', function (x) { return stat(x.c, 'ta_out_of_area'); }],
      ['Relief duties owed', function (x) { return stat(x.c, 'duties_relief'); }],
      ['Asylum supported (all)', function (x) { return stat(x.c, 'asylum_total'); }],
      ['Supported housing spend, 12 months', function (x) { return x.c.spend && x.c.spend.spend_supported ? money(x.c.spend.spend_supported.total_gbp) : NA; }],
      ['LHA 1 · 2 · 3 bed (pcm)', function (x) { return x.l ? '£' + x.l['1'] + ' · £' + x.l['2'] + ' · £' + x.l['3'] : NA; }],
      ['Market rent 1 · 2 · 3 bed (pcm)', function (x) { return x.o ? '£' + x.o['1'] + ' · £' + x.o['2'] + ' · £' + x.o['3'] : NA; }],
      ['LHA as share of market rent, 2-bed', function (x) { return x.l && x.o && x.o['2'] ? pct(x.l['2'] / x.o['2'], 0) : NA; }],
      ['Live contracts with a matched site', function (x) { return '<b>' + x.contracts.length + '</b>'; }],
      ['Active deals · clear the numbers', function (x) { return '<b>' + x.active.length + ' · ' + x.deals.filter(function (d) { return d.rec.key === 'proceed' || d.rec.key === 'conditional'; }).length + '</b>'; }],
      ['Sources', function (x) { return (x.ta && x.ta.url ? '<a href="' + esc(x.ta.url) + '" target="_blank" rel="noopener">MHCLG ' + esc(x.ta.table) + ' ↗</a>' : '<span class="missing">No demand statistics</span>') + (x.c.spend_url ? '<br><a href="' + esc(x.c.spend_url) + '" target="_blank" rel="noopener">Council spend ↗</a>' : ''); }]
    ];
    return '<div class="card"><div class="card-h"><h2>Housing need and rents by target area</h2><span class="note">Each figure is the latest published period shown in the column head</span></div><div class="tw" style="border:0"><table class="tight"><thead><tr><th></th>'
      + cols.map(function (x) { return '<th class="n">' + esc(x.name) + '<div style="font-weight:400">' + (x.ta ? esc(x.ta.period) : 'No period') + '</div></th>'; }).join('') + '</tr></thead><tbody>'
      + rows.map(function (r) { return '<tr><td>' + r[0] + '</td>' + cols.map(function (x) { return '<td class="n">' + r[1](x) + '</td>'; }).join('') + '</tr>'; }).join('')
      + '</tbody></table></div><p style="font-size:12px;color:var(--mut);margin:8px 0 0">LHA ' + esc(rents.lha.period) + ' (checked ' + day(rents.lha.checked) + '). Market rents: ' + esc((rents.omr && rents.omr.source) || 'not on file') + '. Periods differ by area where the latest return is older; Bristol\'s latest demand return on file may lag the others.</p></div>'
      + '<div class="card" style="margin-top:16px"><div class="card-h"><h2>Demand evidence: what the engine has and what is missing</h2><span class="note">demand.json ' + day(dm.updated) + '</span></div>'
      + '<p style="margin:0 0 12px;color:var(--ink-2)">The rent in every deal depends on this chain: housing demand → operating partner → contract → lease structure → sustainable rent → investment value. Open any deal\'s <b>Demand and readiness</b> tab to see it for that property.</p>'
      + '<table class="tight"><thead><tr><th>Evidence</th><th>Status</th><th>Source or gap</th></tr></thead><tbody>' + matrix.map(function (m) { return '<tr><td><b>' + esc(m[0]) + '</b></td><td>' + pill(m[1] === 'Tracked' ? 'good' : m[1] === 'Partial' ? 'warn' : 'muted', m[1]) + '</td><td>' + esc(m[2]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  // ---------- price and rent outlook (assets/forecast-model.js): published forecasts, labelled as estimates ----------
  const OF = {area: 'M', type: 'H'};
  const CITY_AREA = {Bristol: 'BS', Manchester: 'M', Birmingham: 'B', Liverpool: 'L', Cheltenham: 'GL', Coventry: 'CV', Wolverhampton: 'WV', Bolton: 'BL', Wigan: 'WN', Oldham: 'OL', Stockport: 'SK', Warrington: 'WA', Preston: 'PR', Bath: 'BA'};
  function outlookData() {
    if (!window.ForecastView || !window.ForecastModel) return {missing: true};
    if (!S.fc && !S.fcLoading) { S.fcLoading = true; window.ForecastView.load('../').then(function (d) { S.fc = d; }).catch(function () { S.fc = {missing: true}; }).then(function () { if (/^#(intel\/outlook|intel\/areas|deal\/)/.test(location.hash)) LCP.route(); }); }
    return S.fc;
  }
  LCP.outlookData = outlookData;
  function outlookTab() {
    const d = outlookData(), FM = window.ForecastModel, FV = window.ForecastView;
    if (!d) return '<div class="card"><p class="note">Loading published forecasts…</p></div>';
    if (d.missing) return '<div class="alert">The forecast file (data/market/forecasts.json) or the Land Registry index could not be loaded. No outlook is shown.</div>';
    const F = d.F, hpi = d.hpi, rows = FM.areaTable(F, hpi), H = F.horizon[F.horizon.length - 1];
    if (!hpi.index[OF.area]) OF.area = rows[0].area;
    const cell = function (x) { return x && x.f.ok ? '<td class="n">' + money(x.start) + '</td><td class="n">' + FV.pc(x.f.cumulative.low) + '</td><td class="n"><b>' + FV.pc(x.f.cumulative.base) + '</b></td><td class="n">' + FV.pc(x.f.cumulative.high) + '</td>' : '<td colspan="4" class="missing">' + esc(x ? x.f.reason : 'No index') + '</td>'; };
    // History for the chart: the area's Land Registry index averaged by calendar year (full years only).
    const lv = hpi.index[OF.area][OF.type], qs = Object.keys(lv.level).map(Number).sort(function (a, b) { return a - b; });
    const byYear = {};
    qs.forEach(function (q) { const y = Math.floor(q / 4); (byYear[y] = byYear[y] || []).push(lv.level[q]); });
    const hist = Object.keys(byYear).filter(function (y) { return byYear[y].length === 4; }).map(function (y) { return {label: y, v: byYear[y].reduce(function (a, b) { return a + b; }, 0) / 4}; });
    const last = qs[qs.length - 1], start = lv.level[last];
    const f = FM.priceForecast(F, hpi, {area: OF.area, type: OF.type, start: start, startLabel: 'Now'});
    const rents = S.data.rents && S.data.rents.omr;
    const rentRows = rents ? ['Manchester', 'Liverpool', 'Birmingham', 'Bristol', 'Cheltenham', 'Cheshire', 'Warrington', 'Edinburgh', 'Glasgow'].filter(function (c) { return rents.areas[c]; }).map(function (c) { const m = rents.areas[c].monthly && rents.areas[c].monthly['2']; return {city: c, m: m, f: m ? FM.rentForecast(F, {area: CITY_AREA[c] || '', start: m}) : null}; }) : [];
    return '<div class="alert" style="background:#fff8e6;border-color:#f0d9a0;color:#5c4300"><b>Estimates, not verified data.</b> Published third-party forecasts applied to HM Land Registry and ONS figures already on the platform. They are not IC-approved and do not change any underwriting, hurdle or recommended maximum price.</div>'
      + '<div class="filters"><select data-of="area">' + rows.map(function (r) { return '<option value="' + r.area + '"' + (r.area === OF.area ? ' selected' : '') + '>' + r.area + ' · ' + esc(r.region || 'no region') + '</option>'; }).join('') + '</select>'
      + '<select data-of="type"><option value="H"' + (OF.type === 'H' ? ' selected' : '') + '>Houses</option><option value="F"' + (OF.type === 'F' ? ' selected' : '') + '>Flats</option></select></div>'
      + FV.card({f: f, hist: hist, width: 900, title: OF.area + ' ' + (OF.type === 'F' ? 'flats' : 'houses') + ': typical sold price to ' + H,
        sub: 'Land Registry index level for the ' + esc(OF.area) + ' postcode area (smoothed quarterly median of standard sales), projected with published ' + esc(f.region || '') + ' forecasts.',
        startNote: 'Latest index level, ' + esc(f.volatility ? f.volatility.to : '')})
      + '<div class="card" style="margin-top:16px"><div class="card-h"><h2>Five-year price outlook by postcode area</h2><span class="note">Change to ' + H + ' · estimate</span></div><div class="tw" style="border:0"><table class="tight"><thead><tr><th>Area</th><th>Region</th><th class="n">Houses now</th><th class="n">Down</th><th class="n">Base</th><th class="n">Up</th><th class="n">Flats now</th><th class="n">Down</th><th class="n">Base</th><th class="n">Up</th></tr></thead><tbody>'
      + rows.map(function (r) { return '<tr><td><b>' + r.area + '</b></td><td>' + esc(r.region || '') + '</td>' + cell(r.H) + cell(r.F) + '</tr>'; }).join('')
      + '</tbody></table></div><p style="font-size:12px;color:var(--mut);margin:8px 0 0">"Now" is the latest quarter in data/valuation/hpi.json (built ' + day(hpi.built) + ', data to ' + esc(hpi.latest) + '). Base is the same for every area in a region; the downside and upside differ because each area\'s own price history sets its band.</p></div>'
      + (rentRows.length ? '<div class="card" style="margin-top:16px"><div class="card-h"><h2>Open-market rent outlook, 2-bed a month</h2><span class="note">Estimate · ' + esc(rents.source) + '</span></div><table class="tight"><thead><tr><th>Area</th><th class="n">' + esc(rents.month) + '</th><th class="n">' + H + ' down</th><th class="n">' + H + ' base</th><th class="n">' + H + ' up</th><th>Forecast used</th></tr></thead><tbody>'
        + rentRows.map(function (r) { return '<tr><td><b>' + esc(r.city) + '</b></td>' + (r.f && r.f.ok ? '<td class="n">' + money(r.m) + '</td><td class="n">' + money(r.f.low[4]) + '</td><td class="n"><b>' + money(r.f.base[4]) + '</b></td><td class="n">' + money(r.f.high[4]) + '</td><td>' + (r.f.place === 'UK' ? 'UK' : esc(r.f.place)) + '</td>' : '<td colspan="5">' + NA + '</td>'); }).join('') + '</tbody></table>'
        + '<p style="font-size:12px;color:var(--mut);margin:8px 0 0">Rent sources: ' + F.rents.map(function (x) { return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.name) + '</a> (' + day(x.published) + ')'; }).join(', ') + '. Savills, Knight Frank and JLL publish UK rent forecasts; JLL also publishes Manchester. LHA rates, which set the rent in the underwriting, are set by government and are not forecast here.</p></div>' : '')
      + '<div class="card" style="margin-top:16px"><div class="card-h"><h2>Method</h2><span class="note">Forecasts collected ' + day(F.updated) + '</span></div><ul class="bul">' + F.method.concat(F.caveats).map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('') + '</ul></div>';
  }

  // ---------- network sourcing ----------
  function networkTab() {
    const rels = ST.get().relationships, can = LCP.can('edit');
    const st = (S.files.stakeholders && S.files.stakeholders.stakeholders) || [];
    const partners = (S.files.partners && S.files.partners.partners) || [];
    const placed = partners.filter(function (p) { return p.called_off; });
    const lenders = P.lenderExposure(S.files.preDistress).slice(0, 8);
    const ag = S.agents;
    if (!ag && !S.agentsLoading) { S.agentsLoading = true; LCP.getJson('../data/market-entry/agents.json').then(function (x) { S.agents = x; }).catch(function () { S.agents = {missing: true}; }).then(function () { if (location.hash.indexOf('#intel/network') === 0) LCP.route(); }); }
    const types = {};
    if (ag && ag.agents) ag.agents.forEach(function (a) { const k = /auction/i.test(a.type) ? 'Auctioneer' : /registered provider/i.test(a.type) ? 'Registered provider' : /local authority/i.test(a.type) ? 'Local authority' : 'Property agent'; (types[k] = types[k] || {n: 0, contacted: 0}); types[k].n++; if (a.alertStatus && !/^(none|not)/i.test(a.alertStatus)) types[k].contacted++; });
    const conv = rels.reduce(function (t, r) { return t + (+r.conversions || 0); }, 0), opps = rels.reduce(function (t, r) { return t + (+r.opportunities || 0); }, 0);
    const dueNext = rels.filter(function (r) { return r.next && r.next <= today; });
    return '<div class="kpis" style="grid-template-columns:repeat(5,1fr)">' + LCP.kpi('Relationships in register', rels.length, 'Recorded by the team', 'lead') + LCP.kpi('Engagements due', dueNext.length, 'Next engagement today or earlier') + LCP.kpi('Opportunities generated', opps, 'From recorded relationships')
      + LCP.kpi('Converted to transactions', conv, opps ? pct(conv / opps, 0) + ' conversion' : 'None recorded') + LCP.kpi('Operators with homes placed', placed.length, 'of ' + partners.length + ' on the Partners register') + '</div>'
      + '<div class="grid g-main"><div class="card"><div class="card-h"><h2>Relationship register</h2><span class="note">Off-market origination · opportunities before formal marketing rank first</span></div>'
      + (rels.length ? '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>Organisation</th><th>Category</th><th>Geography</th><th>Contact owner</th><th>Last</th><th>Next</th><th>Intelligence received</th><th class="n">Opps</th><th class="n">Deals</th></tr></thead><tbody>'
        + rels.slice().sort(function (a, b) { return (+b.preMarket || 0) - (+a.preMarket || 0) || String(a.next || 'z').localeCompare(String(b.next || 'z')); }).map(function (r) {
          const f = function (k, w, type) { return '<input class="in" data-rel="' + r.id + '" data-field="' + k + '"' + (type ? ' type="' + type + '"' : '') + ' value="' + esc(r[k] || '') + '" style="width:' + w + 'px"' + (can ? '' : ' disabled') + '>'; };
          return '<tr><td><b>' + esc(r.organisation) + '</b>' + (+r.preMarket ? '<div>' + pill('good', 'Pre-market source', true) + '</div>' : '') + '</td><td>' + esc(r.category) + '</td><td>' + esc(r.geography || '') + '</td><td>' + f('owner', 110) + '</td><td>' + f('last', 130, 'date') + '</td><td>' + f('next', 130, 'date') + '</td><td>' + f('intel', 200) + '</td><td class="n">' + f('opportunities', 50) + '</td><td class="n">' + f('conversions', 50) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="missing">No relationships recorded yet. The register below starts empty: nothing is pre-filled as if it were a live relationship.</p>')
      + (can ? '<div class="filters" style="margin:12px 0 0"><input class="in" id="rl-org" placeholder="Organisation" style="width:200px"><select class="in" id="rl-cat">' + REL_CATS.map(function (c) { return '<option>' + c + '</option>'; }).join('') + '</select><input class="in" id="rl-geo" placeholder="Geography" style="width:130px"><input class="in" id="rl-own" placeholder="Contact owner" style="width:130px"><label class="chk"><input type="checkbox" id="rl-pre"> Sources pre-market deals</label><button class="btn" id="rl-add">Add relationship</button></div>' : '')
      + '</div><div><div class="card"><div class="card-h"><h2>Coverage on file</h2><span class="note">Public registers, not relationships</span></div><table class="tight"><tbody>'
      + (ag ? (ag.missing ? '<tr><td colspan="2" class="missing">agents.json could not be loaded.</td></tr>' : Object.keys(types).map(function (k) { return '<tr><td>' + esc({'Local authority': 'Local authorities', 'Property agent': 'Property agents', 'Auctioneer': 'Auctioneers', 'Registered provider': 'Registered providers'}[k] || k) + ' identified</td><td class="n"><b>' + types[k].n.toLocaleString('en-GB') + '</b></td></tr>'; }).join('')) : '<tr><td colspan="2" class="missing">Loading the agent register…</td></tr>')
      + '<tr><td>Charities and funders (stakeholder map)</td><td class="n"><b>' + st.length + '</b></td></tr><tr><td>Housing operators screened</td><td class="n"><b>' + partners.length + '</b></td></tr>'
      + '<tr><td>Insolvency practitioners, restructuring lawyers, receivers</td><td class="n"><span class="missing">None on file</span></td></tr></tbody></table>'
      + '<p style="font-size:12px;color:var(--mut);margin:8px 0 0">Contact names, emails and phones are not stored in these files by design. Add the people you work with to the register.</p></div>'
      + '<div class="card"><div class="card-h"><h2>Suggested first approaches</h2></div><ul class="list">'
      + placed.slice().sort(function (a, b) { return (b.offer_score || 0) - (a.offer_score || 0); }).slice(0, 4).map(function (p) { return '<li><div class="main"><div class="t">' + esc(p.name) + '</div><div class="d">Housing operator · homes placed · ' + esc((p.cities || []).join(', ')) + '</div></div>' + (can ? '<button class="btn sm" data-seed="' + esc(p.name) + '|Housing operator|' + esc((p.cities || []).join(', ')) + '">Add</button>' : '') + '</li>'; }).join('')
      + lenders.slice(0, 4).map(function (l) { return '<li><div class="main"><div class="t">' + esc(l.lender) + '</div><div class="d">Debt provider · ' + l.landlords + ' pressured landlords on its charges</div></div>' + (can ? '<button class="btn sm" data-seed="' + esc(l.lender) + '|Debt provider (distressed book)|">Add</button>' : '') + '</li>'; }).join('')
      + '</ul></div></div></div>';
  }
  function bindNetwork() {
    document.querySelectorAll('[data-rel]').forEach(function (el) { el.onchange = function () { ST.setRelationship(el.dataset.rel, el.dataset.field, el.value.trim()); }; });
    const add = document.getElementById('rl-add');
    if (add) add.onclick = function () { const o = document.getElementById('rl-org').value.trim(); if (!o) return; ST.addRelationship({organisation: o, category: document.getElementById('rl-cat').value, geography: document.getElementById('rl-geo').value.trim(), owner: document.getElementById('rl-own').value.trim(), preMarket: document.getElementById('rl-pre').checked ? 1 : 0}); LCP.route(); };
    document.querySelectorAll('[data-seed]').forEach(function (b) { b.onclick = function () { const p = b.dataset.seed.split('|'); if (ST.get().relationships.some(function (r) { return r.organisation === p[0]; })) return; ST.addRelationship({organisation: p[0], category: p[1], geography: p[2] || ''}); LCP.route(); }; });
  }

  // ---------- data sources, freshness and AI controls ----------
  function sourcesTab() {
    const st = (S.files.status && S.files.status.sources) || [];
    const files = [
      ['Auction lots', S.data.lots.updated_at, 1, 'Daily collectors'], ['Hurdle thresholds (gates.json)', S.data.gates.updated, 90, 'Changed by IC only'],
      ['Contracts (Partners site)', S.data.frameworks && S.data.frameworks.updated, 14, 'Weekly'], ['Partners register', S.files.partners && S.files.partners.updated, 31, 'Monthly'],
      ['Local Housing Allowance', S.data.rents.lha.checked, 365, 'Annual (April)'], ['Housing demand (demand.json)', S.files.demand && S.files.demand.updated, 92, 'Quarterly'],
      ['Pre-distress screen', S.files.preDistress && S.files.preDistress.updated, 31, 'Monthly'], ['Companies House insolvency feed', S.files.insolvency && S.files.insolvency.updated, 7, 'Weekly'],
      ['Development pipeline', S.files.pipeline && S.files.pipeline.updated, 31, 'Monthly'], ['Whole-scheme leads', S.files.schemeLeads && S.files.schemeLeads.updated, 31, 'Monthly']
    ];
    const tone = {current: 'good', ageing: 'warn', stale: 'bad', unknown: 'muted'}, lab = {current: 'Current', ageing: 'Ageing', stale: 'Stale', unknown: 'Not running'};
    const b = S.files.briefing, bReviewed = b ? ST.signal('briefing:' + (b.generated || '')).status : null;
    const missingRows = [
      [S.deals.filter(function (d) { return d.rec.key === 'na'; }).length + ' sites', 'cannot be underwritten: no price or no allowance rent'],
      [S.deals.filter(function (d) { return P.isActive(d) && d.bedsAssumed; }).length + ' active deals', 'have an assumed bedroom count'],
      [S.deals.filter(function (d) { return P.isActive(d) && d.askingBasis === 'estimate'; }).length + ' active deals', 'have an estimated price (no guide)'],
      [S.deals.filter(function (d) { return P.isActive(d) && d.site.checked === false; }).length + ' active deals', 'come from lot pages not re-read since collection'],
      [S.R.contracts.filter(function (c) { return c.stage.bucket !== 'other' && !c.req.annualRent; }).length + ' live contracts', 'state no rent paid to the owner'],
      [S.R.contracts.filter(function (c) { return c.stage.bucket !== 'other' && c.req.termYears == null; }).length + ' live contracts', 'state no lease term']
    ];
    return '<div class="grid g-main"><div class="card"><div class="card-h"><h2>Platform data freshness</h2><span class="note">As read on ' + day(today) + '</span></div><table class="tight"><thead><tr><th>Source</th><th>Last update</th><th>Cadence</th><th>State</th></tr></thead><tbody>'
      + files.map(function (f) { const fr = P.freshness(f[1], today, f[2]); return '<tr><td><b>' + esc(f[0]) + '</b></td><td>' + (f[1] ? day(String(f[1]).slice(0, 10)) : NA) + '</td><td>' + esc(f[3]) + '</td><td>' + pill(tone[fr.state], lab[fr.state]) + (fr.age != null ? ' <span style="font-size:12px;color:var(--mut)">' + fr.age + ' days</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table>'
      + (S.files.insolvency && S.files.insolvency.placeholder ? '<div class="alert warn" style="margin:12px 0 0">' + esc(S.files.insolvency.note) + '</div>' : '')
      + '<div class="prio-h" style="margin-top:16px">Underlying registers (pipeline_status.json)</div><table class="tight"><tbody>' + st.map(function (s) { const fr = P.freshness(s.refreshed, today, s.cadence_days); return '<tr><td><b>' + (s.url ? '<a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + esc(s.name) + '</a>' : esc(s.name)) + '</b><div style="font-size:12px;color:var(--mut)">' + esc(s.gives || '') + ' · ' + esc(s.period || '') + '</div></td><td>' + day(s.refreshed) + '</td><td>' + pill(tone[fr.state], lab[fr.state]) + '</td></tr>'; }).join('') + '</tbody></table></div>'
      + '<div><div class="card"><div class="card-h"><h2>Missing-data warnings</h2></div><ul class="list">' + missingRows.map(function (m) { return '<li><div class="main"><b>' + esc(m[0]) + '</b> ' + esc(m[1]) + '</div></li>'; }).join('') + '</ul></div>'
      + '<div class="card"><div class="card-h"><h2>AI controls</h2></div>'
      + '<p style="margin:0 0 10px;font-size:13px">The only AI-written content on the platform is the weekly brief. Every figure, recommendation and classification elsewhere comes from deterministic rules on sourced data, shown with its source.</p>'
      + (b ? '<div style="border:1px solid var(--line);border-radius:8px;padding:12px"><div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:6px"><span class="tag ai" style="white-space:normal">AI-generated · ' + esc(b.note || b.by) + '</span>' + (bReviewed ? pill('good', 'Human reviewed') : pill('warn', 'Not yet reviewed')) + '</div><p style="margin:0 0 6px"><b>' + esc(b.headline) + '</b></p><ul class="bul" style="font-size:13px">' + (b.points || []).slice(0, 4).map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul><p style="font-size:12px;color:var(--mut);margin:6px 0">Generated ' + day(b.generated) + ' from the facts file.</p>'
        + (!bReviewed && LCP.can('edit') ? '<button class="btn sm" id="brief-ok">Mark human reviewed</button>' : '') + '</div>' : '<p class="missing">No weekly brief on file.</p>')
      + '</div></div></div>';
  }
})();
