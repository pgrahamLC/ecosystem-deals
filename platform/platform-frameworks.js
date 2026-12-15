/* Market Intelligence → Contracts and tenders (#intel/contracts; #intel/frameworks is kept as an alias). All regions of the weekly framework sweep register
   (frameworks.json, read live like the rest of the platform), who is on each framework, and drill-down pages:
   #intel/contracts/fw/<index> for one framework, #intel/contracts/supplier/<key> for one supplier.
   Supplier names come only from each framework's recorded list (assets/framework-suppliers.js). Lease terms and
   award winners reuse EngineModel.contractBook / tenderBook, the same books as Buy › Contracts › Analytics. */
(function () {
  'use strict';
  const LCP = window.LCP, S = LCP.S, AM = window.AreaModel, FS = window.FrameworkSuppliers;
  const esc = LCP.esc, money = LCP.money, day = LCP.day, pill = LCP.pill;
  const GAP = '<span class="gapv">Not published</span>';
  const FF = {region: '', sup: '', win: '', term: '', winBy: 'awards', period: 'all'};
  const link = function (url, text) { return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + ' ↗</a>' : esc(text); };
  const big = function (v) { return v >= 1e9 ? '£' + (v / 1e9).toFixed(2) + 'bn' : money(v); };
  const n0 = function (v) { return Number(v || 0).toLocaleString('en-GB'); };
  function card(title, note, body) {
    return '<div class="card area-card"><div class="card-h"><h2>' + title + '</h2>' + (note ? '<span class="note">' + note + '</span>' : '') + '</div>' + body + '</div>';
  }
  function table(head, rows) {
    return '<div class="tw" style="border:0"><table class="tight"><thead><tr>' + head.map(function (h) { return '<th' + (h.n ? ' class="n"' : '') + '>' + h.t + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  const H = function (t) { return {t: t}; }, N = function (t) { return {t: t, n: true}; };
  const td = function (v) { return '<td class="n">' + v + '</td>'; };
  // Wider regions used by data/contract-coverage.json for national contracts.
  const WIDER = {NW: 'North West (wider)', WM: 'West Midlands (wider)', SC: 'Scotland (wider)'};
  const regionName = function (r) { return (AM && AM.REGION_NAMES[r]) || WIDER[r] || r; };
  function stage(fw) {
    const E = window.EngineModel;
    if (E && E.stageOf) return E.stageOf(fw);
    return {key: 'unknown', label: fw.status_n || 'Unknown'};
  }
  const LEASE = [['term', 'Term'], ['rent_basis', 'Rent basis'], ['indexation', 'Rent indexation'], ['repairs', 'Repairs'], ['voids', 'Voids'], ['utilities_ctax', 'Utilities and council tax'], ['furnishing', 'Furnishing'], ['breaks', 'Break clauses'], ['handback', 'Handback'], ['standards', 'Standards']];
  const TONE = {tender: 'good', open: 'good', forthcoming: 'warn', live: 'neutral', closed: 'muted', unknown: 'muted'};
  function stagePill(fw) { const s = stage(fw); return pill(TONE[s.key] || 'muted', s.label); }
  function fwLink(i, name) { return '<a href="#intel/contracts/fw/' + i + '">' + esc(name) + '</a>'; }
  function supLink(s) { return '<a href="#intel/contracts/supplier/' + esc(s.key) + '">' + esc(s.name) + '</a>'; }
  function value(fw) { return typeof fw.value_gbp === 'number' ? money(fw.value_gbp) : GAP; }
  function srcLine(reg) {
    return '<p class="src">Source: frameworks.json, weekly framework sweep' + (reg && reg.updated ? ', updated ' + day(reg.updated) : '') + '. Supplier names are as recorded on each framework; a blank list means the awardees are not yet recorded.</p>';
  }
  function supplierCell(p) {
    if (p.state === 'none') return '<span class="gapv">' + (p.gaps.length ? 'Not verified' : 'Not recorded') + '</span>';
    return n0(p.names.length) + (p.state === 'partial' ? ' <span class="gapv">partial list</span>' : '');
  }

  function overview(reg) {
    const items = reg.items.map(function (fw, i) { return {fw: fw, i: i, p: FS.parse(fw)}; });
    const regions = AM.regionAnalytics(reg, window.EngineModel && window.EngineModel.stageOf);
    const inRegion = function (fw) { return !FF.region || (fw.regions || []).indexOf(FF.region) >= 0; };
    const shown = items.filter(function (x) { return inRegion(x.fw); });
    const sups = FS.suppliers(reg, inRegion);
    const named = shown.filter(function (x) { return x.p.state !== 'none'; }).length;
    const openNow = shown.filter(function (x) { const k = stage(x.fw).key; return k === 'tender' || k === 'open'; }).length;
    const scope = FF.region ? regionName(FF.region) : 'All regions';

    const kp = '<div class="kpis">'
      + LCP.kpi('Frameworks', n0(shown.length), scope, 'lead')
      + LCP.kpi('Open now', n0(openNow), 'Tender open or open to join')
      + LCP.kpi('Suppliers named', n0(sups.length), 'Distinct firms on the frameworks shown')
      + LCP.kpi('Frameworks with names', n0(named), n0(shown.length - named) + ' have no supplier list yet')
      + LCP.kpi('On 2 or more', n0(sups.filter(function (s) { return s.count > 1; }).length), 'Suppliers on several frameworks')
      + LCP.kpi('Regions', n0(regions.length), 'In the sweep register')
      + '</div>';

    const pick = '<div class="area-top"><div><h2 class="area-name">Contracts and tenders</h2><div class="sub">' + esc(scope) + '</div></div><select data-ff="region"><option value="">All regions</option>'
      + regions.map(function (g) { return '<option value="' + esc(g.code) + '"' + (g.code === FF.region ? ' selected' : '') + '>' + esc(regionName(g.code)) + '</option>'; }).join('') + '</select></div>';

    const byStage = {};
    shown.forEach(function (x) { const st = stage(x.fw); const g = byStage[st.key] || (byStage[st.key] = {key: st.key, label: st.label, n: 0}); g.n++; });
    const stageRows = ['tender', 'open', 'forthcoming', 'live', 'unknown', 'closed'].filter(function (k) { return byStage[k]; }).map(function (k) { const g = byStage[k]; return {key: k, label: g.label, n: g.n, val: n0(g.n)}; });
    const regCard = card('Frameworks by area', 'Click an area to filter the page', rank(regions.map(function (g) {
      return {key: g.code, label: regionName(g.code), n: g.count, val: g.count + (g.open ? ' · ' + g.open + ' open' : ''), tip: regionName(g.code) + ': ' + g.count + ' frameworks, ' + g.open + ' open now, ' + g.upcoming + ' upcoming, ' + g.live + ' live' + (g.valued ? ', ' + money(g.value) + ' stated' : '')};
    }), 'ff-region', FF.region) + srcLine(reg));
    const stageCard = card('Where they stand', esc(scope), rank(stageRows, '', '') + '<p class="src">Stage from each framework\'s status in the weekly sweep.</p>');

    // Suppliers on the most frameworks: ranked chart, the picked one opens beside it.
    const supPick = sups.find(function (x) { return x.key === FF.sup; }) || sups[0];
    const supChart = sups.length ? rank(sups.slice(0, 12).map(function (x) { return {key: x.key, label: x.name, n: x.count, val: x.count + ' framework' + (x.count === 1 ? '' : 's'), tip: x.name + ': ' + x.frameworks.map(function (f) { return f.name; }).join('; ')}; }), 'ff-sup', supPick && supPick.key)
      + fold('All ' + sups.length + ' suppliers', table([H('Supplier'), N('Frameworks'), H('Areas')], sups.map(function (x) { return '<tr><td>' + supLink(x) + '</td>' + td(x.count) + '<td>' + esc(x.regions.map(regionName).join(', ')) + '</td></tr>'; })))
      : '<p class="gapv">No supplier names are recorded for the frameworks shown.</p>';
    const supPanel = supPick ? card(esc(supPick.name), 'On ' + supPick.count + ' framework' + (supPick.count === 1 ? '' : 's') + ' · <a href="#intel/contracts/supplier/' + esc(supPick.key) + '">Full page</a>',
      '<ul class="list">' + supPick.frameworks.map(function (f) { const fw = reg.items[f.index]; return '<li><div class="main">' + fwLink(f.index, fw.name) + '<div class="d">' + esc(fw.buyer || '') + ' · ' + esc((fw.regions || []).map(regionName).join(', ')) + '</div></div><div>' + stagePill(fw) + '</div></li>'; }).join('') + '</ul>') : '';
    const supRow = '<div class="grid g2">' + card('Suppliers on the most frameworks', sups.length + ' firms named · click a bar', supChart + srcLine(reg)) + supPanel + '</div>';

    // Frameworks list: the first rows, the rest in a fold.
    const fwRow = function (x) { return '<tr><td><b>' + fwLink(x.i, x.fw.name) + '</b><div class="d">' + esc(x.fw.buyer || '') + '</div></td><td>' + esc((x.fw.regions || []).map(regionName).join(', ')) + '</td><td>' + stagePill(x.fw) + '</td>' + td(value(x.fw)) + td(supplierCell(x.p)) + '</tr>'; };
    const fwHead = [H('Framework'), H('Areas'), H('Stage'), N('Value'), N('Suppliers')];
    const order = shown.slice().sort(function (a, b) { return (b.p.names.length - a.p.names.length) || ((+b.fw.value_gbp || 0) - (+a.fw.value_gbp || 0)); });
    const fwCard = card('Frameworks and who is on them', n0(shown.length) + ' frameworks · most suppliers first', table(fwHead, order.slice(0, 10).map(fwRow))
      + (order.length > 10 ? fold('All ' + order.length + ' frameworks', table(fwHead, order.slice(10).map(fwRow))) : '') + srcLine(reg));

    const t = tenders();
    return pick + kp + '<div class="grid g2">' + regCard + stageCard + '</div>' + winnersRow(t, reg) + supRow + leaseRow(t && t.bip) + fwCard;
  }

  // Ranked horizontal bars, one hue. Each row is a button; the picked row is highlighted.
  function rank(rows, attr, sel) {
    const max = Math.max.apply(null, rows.map(function (r) { return r.n; }).concat([1]));
    return '<div class="bars rank">' + rows.map(function (r) {
      const w = Math.max(2, Math.round(r.n / max * 100));
      const inner = '<span class="lab">' + esc(r.label) + '</span><span class="trk"><span class="fill" style="width:' + w + '%"></span></span><span class="val">' + esc(r.val) + '</span>';
      return attr ? '<button type="button" class="row' + (r.key === sel ? ' sel' : '') + '" data-' + attr + '="' + esc(r.key) + '" title="' + esc(r.tip || r.label) + '">' + inner + '</button>'
        : '<div class="row" title="' + esc(r.tip || r.label) + '">' + inner + '</div>';
    }).join('') + '</div>';
  }
  function fold(label, body) { return '<details class="fx more"><summary>' + esc(label) + '</summary>' + body + '</details>'; }

  function frameworkPage(reg, i) {
    const fw = reg.items[i];
    if (!fw) return '<div class="alert">That framework is not in the register.</div>';
    const p = FS.parse(fw), all = FS.suppliers(reg);
    const byKey = {};
    all.forEach(function (s) { byKey[s.key] = s; });
    const row = function (k, v) { return '<tr><th style="width:200px">' + esc(k) + '</th><td>' + (v == null || v === '' ? GAP : v) + '</td></tr>'; };
    const facts = '<div class="tw" style="border:0"><table class="tight"><tbody>'
      + row('Buyer', esc(fw.buyer)) + row('Areas', esc((fw.regions || []).map(regionName).join(', '))) + row('Stage', stagePill(fw)) + row('Status', esc(fw.status))
      + row('Route', esc(fw.route)) + row('Accommodation', esc(fw.accom_type)) + row('Start', esc(fw.start)) + row('End', esc(fw.end)) + row('Next window', esc(fw.next_window))
      + row('Value', esc(fw.value_text || (typeof fw.value_gbp === 'number' ? money(fw.value_gbp) : ''))) + row('Investor route', esc(fw.investor_route))
      + '</tbody></table></div>';
    const supBody = (p.names.length ? table([H('Supplier'), H('Note'), N('Frameworks it is on')], p.names.map(function (n) {
      const s = byKey[n.key];
      return '<tr><td><b>' + (s ? supLink({key: n.key, name: n.name}) : esc(n.name)) + '</b></td><td>' + esc([n.area, n.note].filter(Boolean).join(' · ')) + '</td>' + td(s ? n0(s.count) : '1') + '</tr>';
    })) : '<p class="gapv">No supplier names are recorded for this framework.</p>')
      + (p.gaps.length ? '<p class="src">Not counted as names: ' + esc(p.gaps.join('; ')) + '</p>' : '');
    const sources = (fw.sources || []).length ? '<ul class="list">' + fw.sources.map(function (s) { return '<li><div class="main">' + link(s.url, s.title || s.url) + '<div class="d">' + esc(s.date || '') + '</div></div></li>'; }).join('') + '</ul>' : '<p class="gapv">No sources recorded.</p>';
    return '<p><a href="#intel/contracts">← All frameworks</a></p><div class="area-top"><div><h2 class="area-name">' + esc(fw.name) + '</h2><div class="sub">' + esc(fw.buyer || '') + '</div></div></div>'
      + card('Who is on it', p.names.length ? n0(p.names.length) + ' named' + (p.state === 'partial' ? ', list incomplete' : '') : 'Not recorded', supBody)
      + card('Framework', '', facts)
      + card('Lease terms', 'As published', '<div class="tw" style="border:0"><table class="tight"><tbody>' + LEASE.map(function (t) { const v = (fw.lease_terms || {})[t[0]]; return row(t[1], v ? esc(v) : ''); }).join('') + '</tbody></table></div>')
      + card('Sources', '', sources + srcLine(reg));
  }

  function supplierPage(reg, key) {
    const s = FS.suppliers(reg).find(function (x) { return x.key === key; });
    if (!s) return '<p><a href="#intel/contracts">← All frameworks</a></p><div class="alert">That supplier is not named on any framework in the register.</div>';
    const rows = s.frameworks.map(function (f) {
      const fw = reg.items[f.index];
      const first = (fw.sources || [])[0];
      return '<tr><td><b>' + fwLink(f.index, fw.name) + '</b>' + (f.note || f.area ? '<div class="d">' + esc([f.area, f.note].filter(Boolean).join(' · ')) + '</div>' : '') + '</td><td>' + esc(fw.buyer || '') + '</td><td>' + esc((fw.regions || []).map(regionName).join(', ')) + '</td><td>' + stagePill(fw) + '</td>' + td(value(fw)) + '<td style="white-space:nowrap">' + esc(fw.end || '') + '</td><td>' + (first ? link(first.url, 'Source') : GAP) + '</td></tr>';
    });
    return '<p><a href="#intel/contracts">← All frameworks</a></p><div class="area-top"><div><h2 class="area-name">' + esc(s.name) + '</h2><div class="sub">On ' + n0(s.count) + ' framework' + (s.count === 1 ? '' : 's') + ' · ' + esc(s.regions.map(regionName).join(', ')) + '</div></div></div>'
      + card('Frameworks it is on', n0(s.count), table([H('Framework'), H('Buyer'), H('Areas'), H('Stage'), N('Value'), H('End'), H('Source')], rows)
        + (s.variants.length > 1 ? '<p class="src">Recorded as: ' + esc(s.variants.join(', ')) + '.</p>' : '') + srcLine(reg));
  }

  // Tender notices (BiP Tracker and the official services) load on first visit.
  function tenders() {
    if (!S.tenderFiles && !S.tenderLoading) {
      S.tenderLoading = true;
      Promise.all([LCP.getJson('../data/tenders/bip.json').catch(function () { return null; }), LCP.getJson('../data/tenders/official.json').catch(function () { return null; }), LCP.getJson('../data/tenders/history.json').catch(function () { return null; })])
        .then(function (v) { S.tenderFiles = {bip: v[0], official: v[1], history: v[2]}; if (/^#intel\/(contracts|frameworks)/.test(location.hash)) LCP.route(); });
    }
    return S.tenderFiles || null;
  }
  function leaseRow(bip) {
    const E = window.EngineModel;
    if (!E || !E.contractBook || !S.R) return '';
    const book = E.contractBook(S.R, bip);
    const terms = book.lease_terms.slice().sort(function (a, b) { return b.count - a.count; });
    const pickT = terms.find(function (x) { return x.key === FF.term; }) || terms[0];
    const chart = rank(terms.map(function (x) { return {key: x.key, label: x.label, n: x.count, val: x.count + ' of ' + book.current}; }), 'ff-term', pickT && pickT.key);
    const panel = pickT ? card(esc(pickT.label), pickT.count + ' of ' + book.current + ' contracts state it', pickT.items.length ? '<ul class="list">' + pickT.items.map(function (it) { return '<li><div class="main"><b>' + esc(it.name) + '</b><div class="d">' + esc(it.buyer || '') + '</div></div><div class="said">' + esc(it.text) + '</div></li>'; }).join('') + '</ul>' : '<p class="gapv">No contract states it.</p>') : '';
    return '<div class="grid g2">' + card('Lease terms: what is published', 'Of ' + book.current + ' live and upcoming contracts · click a bar', chart + '<p class="src">Source: the lease terms recorded on each framework in the weekly sweep. A term not listed was not published by the buyer.</p>') + panel + '</div>' + leaseMatrix(book, terms);
  }
  // One row per live or upcoming contract, one column per term; the cell is what the contract states, or Not stated.
  function leaseMatrix(book, all) {
    const ORDER = ['rent_basis', 'term', 'repairs', 'indexation', 'breaks', 'voids', 'utilities_ctax', 'furnishing', 'handback', 'standards'];
    const terms = all.slice().sort(function (a, b) { const i = ORDER.indexOf(a.key), j = ORDER.indexOf(b.key); return (i < 0 ? 99 : i) - (j < 0 ? 99 : j); });
    const at = {};
    terms.forEach(function (t) { t.items.forEach(function (it) { (at[it.id] = at[it.id] || {})[t.key] = it.text; }); });
    const rows = (S.R.contracts || []).filter(function (c) { return c.group !== 'closed'; }).map(function (c) { const m = at[c.id] || {}; return {c: c, m: m, n: Object.keys(m).length}; })
      .sort(function (a, b) { return b.n - a.n || String(a.c.req.name).localeCompare(String(b.c.req.name)); });
    const NS = '<span class="gapv">Not stated</span>';
    const head = '<tr><th class="lm-fw">Framework</th><th class="n">Terms stated</th>' + terms.map(function (t) { return '<th>' + esc(t.label) + '</th>'; }).join('') + '</tr>';
    const body = rows.map(function (r) {
      return '<tr><td class="lm-fw"><b>' + esc(r.c.req.name) + '</b><div class="d">' + esc(r.c.req.buyer || '') + '</div></td><td class="n">' + r.n + ' of ' + terms.length + '</td>'
        + terms.map(function (t) { const v = r.m[t.key]; return v ? '<td class="lm-on" title="' + esc(v) + '"><div class="lm-cell">' + esc(v) + '</div></td>' : '<td>' + NS + '</td>'; }).join('') + '</tr>';
    }).join('');
    return card('Lease terms by framework', rows.length + ' live and upcoming contracts · ' + terms.length + ' terms · most stated first', '<div class="tw lm-wrap"><table class="tight lm"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>'
      + '<p class="src">Source: the lease terms recorded on each framework in the weekly sweep. Hover a cell for the full text.</p>');
  }
  function lotsOf(a, key) {
    const lots = Object.keys(a.lot_suppliers || {}).filter(function (l) { return (a.lot_suppliers[l] || []).some(function (n) { return FS.keyOf(n) === key; }); });
    return lots.length ? ' · ' + esc(lots.map(function (l) { return l.split(':')[0]; }).join(', ')) : '';
  }
  function winnersRow(t, reg) {
    const E = window.EngineModel;
    if (!t) return card('Who is winning contract awards', '', '<p class="gapv">Loading the tender notices.</p>');
    if (!E || !E.tenderBook || !S.R) return '';
    const book = E.tenderBook(S.R, t.bip, t.official);
    // The full archive (history.json, every award since the backfill start) when it is on file; otherwise the live review list.
    const hist = t.history && Array.isArray(t.history.notices) ? t.history : null;
    const since = {all: '', y2: LCP.today ? String(+LCP.today.slice(0, 4) - 2) + LCP.today.slice(4) : '', y1: LCP.today ? String(+LCP.today.slice(0, 4) - 1) + LCP.today.slice(4) : ''}[FF.period || 'all'] || '';
    const when = function (a) { return a.awarded || a.published || ''; };
    let all = hist ? hist.notices.filter(function (n) { return n.kind === 'award' && (n.suppliers || []).length; }) : (book.awards || []);
    if (hist && since) all = all.filter(function (a) { return when(a) >= since; });
    const first = all.map(when).filter(Boolean).sort()[0];
    const onFw = {};
    FS.suppliers(reg).forEach(function (x) { onFw[x.key] = x; });
    const m = {};
    let total = 0;
    all.forEach(function (a) {
      const list = FS.parse({suppliers: a.suppliers || []}).names.map(function (x) { return x.name; });
      if (list.length === 1) total += +a.value || 0;
      list.forEach(function (name) {
        const key = FS.keyOf(name);
        if (!key) return;
        const w = m[key] || (m[key] = {key: key, name: name, value: 0, shared: 0, buyers: [], awards: []});
        w.awards.push(a);
        if (list.length === 1) w.value += +a.value || 0; else w.shared++;
        if (a.buyer && w.buyers.indexOf(a.buyer) < 0) w.buyers.push(a.buyer);
      });
    });
    const ws = Object.keys(m).map(function (k) { return m[k]; });
    if (!ws.length) return card('Who is winning contract awards', '', '<p class="gapv">No award notice names a supplier yet.</p>');
    const by = FF.winBy === 'value' ? 'value' : 'awards';
    ws.sort(by === 'value' ? function (a, b) { return b.value - a.value || b.awards.length - a.awards.length; } : function (a, b) { return b.awards.length - a.awards.length || b.value - a.value || a.name.localeCompare(b.name); });
    const top5 = ws.slice().sort(function (a, b) { return b.value - a.value; }).slice(0, 5).reduce(function (s, w) { return s + w.value; }, 0);
    const kp = '<div class="kpis k4">' + LCP.kpi('Awards', n0(all.length), hist ? (first ? 'Since ' + day(first) : 'None in this period') : 'Last four months') + LCP.kpi('Suppliers', n0(ws.length), 'Named on the awards')
      + LCP.kpi('Value, sole awards', big(total), 'Shared awards not split') + LCP.kpi('Top 5 share', total ? Math.round(top5 / total * 100) + '%' : 'Not stated', 'Of sole-award value') + '</div>';
    const pickW = ws.find(function (x) { return x.key === FF.win; }) || ws[0];
    const seg = '<div class="seg"><button type="button" data-ff-by="awards"' + (by === 'awards' ? ' class="on"' : '') + '>By awards</button><button type="button" data-ff-by="value"' + (by === 'value' ? ' class="on"' : '') + '>By value</button></div>';
    const rows = ws.slice(0, 10).map(function (w) { return {key: w.key, label: w.name, n: by === 'value' ? w.value : w.awards.length, val: by === 'value' ? (w.value ? big(w.value) : 'Shared only') : w.awards.length + (w.value ? ' · ' + big(w.value) : ''), tip: w.name + ': ' + w.awards.length + ' awards, ' + w.buyers.join(', ')}; });
    const per = hist ? ' <div class="seg">' + [['all', 'All on file'], ['y2', 'Last 2 years'], ['y1', 'Last 12 months']].map(function (o) { return '<button type="button" data-ff-period="' + o[0] + '"' + ((FF.period || 'all') === o[0] ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div>' : '';
    const chart = '<div style="margin-bottom:10px;display:flex;gap:8px;flex-wrap:wrap">' + seg + per + '</div>' + rank(rows, 'ff-win', pickW.key)
      + fold('All ' + ws.length + ' suppliers', table([H('Supplier'), N('Awards'), N('Value'), H('Buyers')], ws.map(function (w) { return '<tr><td><a href="#" data-ff-win="' + esc(w.key) + '">' + esc(w.name) + '</a></td>' + td(w.awards.length) + td(w.value ? big(w.value) : GAP) + '<td>' + esc(w.buyers.join(', ')) + '</td></tr>'; })))
      + '<p class="src">Source: award notices from Find a Tender, Contracts Finder and Public Contracts Scotland' + (hist ? ' (data/tenders/history.json, built ' + day(hist.built) + ')' : (book.checked && book.checked.official ? ', checked ' + day(book.checked.official) : '')) + '. A shared award is counted for each supplier and its value is not split or added.</p>';
    const fw = onFw[pickW.key];
    const panel = card(esc(pickW.name), pickW.awards.length + ' award' + (pickW.awards.length === 1 ? '' : 's') + (pickW.value ? ' · ' + big(pickW.value) : '') + (fw ? ' · also on <a href="#intel/contracts/supplier/' + esc(fw.key) + '">' + fw.count + ' framework' + (fw.count === 1 ? '' : 's') + '</a>' : ''),
      '<ul class="list">' + pickW.awards.map(function (a) { return '<li><div class="main">' + link(a.url, a.title) + '<div class="d">' + esc(a.buyer || '') + (a.awarded || a.published ? ' · awarded ' + day(a.awarded || a.published) : '') + (a.lot_suppliers ? lotsOf(a, pickW.key) : '') + ((a.suppliers || []).length > 1 ? ' · shared with ' + (a.suppliers.length - 1) + ' other' + (a.suppliers.length > 2 ? 's' : '') : '') + '</div></div><div>' + (typeof a.value === 'number' && a.value ? big(a.value) : GAP) + '</div></li>'; }).join('') + '</ul>');
    return '<h3 class="area-h3">Who is winning contract awards</h3>' + kp + '<div class="grid g2">' + card('Top suppliers', 'Click a bar for its awards', chart) + panel + '</div>';
  }

  LCP.frameworksTab = function (args) {
    const reg = S.files && S.files.frameworks;
    if (!reg) return '<div class="card"><p class="gapv">Loading the framework register.</p></div>';
    if (!Array.isArray(reg.items)) return '<div class="alert">The framework register (frameworks.json) could not be loaded.</div>';
    if (args[1] === 'fw') return frameworkPage(reg, Number(args[2]));
    if (args[1] === 'supplier') return supplierPage(reg, decodeURIComponent(args[2] || ''));
    return overview(reg);
  };
  LCP.frameworksAfter = function () {
    document.querySelectorAll('[data-ff]').forEach(function (s) { s.onchange = function () { FF[s.dataset.ff] = s.value; LCP.route(); }; });
    document.querySelectorAll('[data-ff-region]').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); FF.region = FF.region === a.dataset.ffRegion ? '' : a.dataset.ffRegion; LCP.route(); }; });
    const set = function (attr, k, toggle) { document.querySelectorAll('[data-' + attr + ']').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); const v = a.getAttribute('data-' + attr); FF[k] = toggle && FF[k] === v ? '' : v; LCP.route(); }; }); };
    set('ff-sup', 'sup'); set('ff-win', 'win'); set('ff-term', 'term'); set('ff-by', 'winBy'); set('ff-period', 'period');
  };
})();
