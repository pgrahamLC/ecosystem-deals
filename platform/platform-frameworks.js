/* Market Intelligence → Frameworks (#intel/frameworks). All regions of the weekly framework sweep register
   (frameworks.json, read live like the rest of the platform), who is on each framework, and drill-down pages:
   #intel/frameworks/fw/<index> for one framework, #intel/frameworks/supplier/<key> for one supplier.
   Supplier names come only from each framework's recorded list (assets/framework-suppliers.js). */
(function () {
  'use strict';
  const LCP = window.LCP, S = LCP.S, AM = window.AreaModel, FS = window.FrameworkSuppliers;
  const esc = LCP.esc, money = LCP.money, day = LCP.day, pill = LCP.pill;
  const GAP = '<span class="gapv">Not published</span>';
  const FF = {region: ''};
  const link = function (url, text) { return url ? '<a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(text) + ' ↗</a>' : esc(text); };
  const n0 = function (v) { return Number(v || 0).toLocaleString('en-GB'); };
  function card(title, note, body) {
    return '<div class="card area-card"><div class="card-h"><h2>' + title + '</h2>' + (note ? '<span class="note">' + note + '</span>' : '') + '</div>' + body + '</div>';
  }
  function table(head, rows) {
    return '<div class="tw" style="border:0"><table class="tight"><thead><tr>' + head.map(function (h) { return '<th' + (h.n ? ' class="n"' : '') + '>' + h.t + '</th>'; }).join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  }
  const H = function (t) { return {t: t}; }, N = function (t) { return {t: t, n: true}; };
  const td = function (v) { return '<td class="n">' + v + '</td>'; };
  const regionName = function (r) { return (AM && AM.REGION_NAMES[r]) || r; };
  function stage(fw) {
    const E = window.EngineModel;
    if (E && E.stageOf) return E.stageOf(fw);
    return {key: 'unknown', label: fw.status_n || 'Unknown'};
  }
  const LEASE = [['term', 'Term'], ['rent_basis', 'Rent basis'], ['indexation', 'Rent indexation'], ['repairs', 'Repairs'], ['voids', 'Voids'], ['utilities_ctax', 'Utilities and council tax'], ['furnishing', 'Furnishing'], ['breaks', 'Break clauses'], ['handback', 'Handback'], ['standards', 'Standards']];
  const TONE = {tender: 'good', open: 'good', forthcoming: 'warn', live: 'neutral', closed: 'muted', unknown: 'muted'};
  function stagePill(fw) { const s = stage(fw); return pill(TONE[s.key] || 'muted', s.label); }
  function fwLink(i, name) { return '<a href="#intel/frameworks/fw/' + i + '">' + esc(name) + '</a>'; }
  function supLink(s) { return '<a href="#intel/frameworks/supplier/' + esc(s.key) + '">' + esc(s.name) + '</a>'; }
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

    const pick = '<div class="area-top"><div><h2 class="area-name">Frameworks</h2><div class="sub">' + esc(scope) + '</div></div><select data-ff="region"><option value="">All regions</option>'
      + regions.map(function (g) { return '<option value="' + esc(g.code) + '"' + (g.code === FF.region ? ' selected' : '') + '>' + esc(g.name) + '</option>'; }).join('') + '</select></div>';

    const maxR = Math.max.apply(null, regions.map(function (g) { return g.count; }).concat([1]));
    const regCard = card('Frameworks by area', 'Pick an area to filter the page', table([H('Area'), H('Frameworks'), N('Open now'), N('Upcoming'), N('Live, closed to new'), N('Closed or unknown'), N('Stated value')],
      regions.map(function (g) {
        const w = Math.max(2, Math.round(g.count / maxR * 100));
        return '<tr' + (g.code === FF.region ? ' class="me"' : '') + '><td><a href="#" data-ff-region="' + esc(g.code) + '"><b>' + esc(g.name) + '</b></a></td><td style="min-width:160px"><div class="bars"><div class="row one"><span class="trk"><span class="fill" style="width:' + w + '%"></span></span><span class="val">' + g.count + '</span></div></div></td>'
          + td(n0(g.open)) + td(n0(g.upcoming)) + td(n0(g.live)) + td(n0(g.other)) + td(g.valued ? money(g.value) : GAP) + '</tr>';
      })) + srcLine(reg));

    const fwCard = card('Frameworks and who is on them', n0(shown.length) + ' frameworks', table([H('Framework'), H('Buyer'), H('Areas'), H('Stage'), N('Value'), N('Suppliers')],
      shown.map(function (x) {
        return '<tr><td><b>' + fwLink(x.i, x.fw.name) + '</b></td><td>' + esc(x.fw.buyer || '') + '</td><td>' + esc((x.fw.regions || []).map(regionName).join(', ')) + '</td><td>' + stagePill(x.fw) + '</td>' + td(value(x.fw)) + td(supplierCell(x.p)) + '</tr>';
      })) + srcLine(reg));

    const maxS = Math.max.apply(null, sups.map(function (s) { return s.count; }).concat([1]));
    const supCard = card('Suppliers on the frameworks', n0(sups.length) + ' firms', sups.length ? table([H('Supplier'), H('Frameworks'), H('Areas'), H('On')],
      sups.map(function (s) {
        const w = Math.max(2, Math.round(s.count / maxS * 100));
        return '<tr><td><b>' + supLink(s) + '</b></td><td style="min-width:140px"><div class="bars"><div class="row one"><span class="trk"><span class="fill" style="width:' + w + '%"></span></span><span class="val">' + s.count + '</span></div></div></td><td>' + esc(s.regions.map(regionName).join(', ')) + '</td><td>'
          + s.frameworks.map(function (f) { return fwLink(f.index, f.name); }).join('<br>') + '</td></tr>';
      })) + srcLine(reg) : '<p class="gapv">No supplier names are recorded for the frameworks shown.</p>');

    const awards = '<p class="src">Contract award winners from BiP Tracker and the official notices are under <a href="../engine/#contracts/analytics">Buy › Contracts › Analytics</a>, in Who is winning.</p>';
    return pick + kp + regCard + fwCard + supCard + awards;
  }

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
    return '<p><a href="#intel/frameworks">← All frameworks</a></p><div class="area-top"><div><h2 class="area-name">' + esc(fw.name) + '</h2><div class="sub">' + esc(fw.buyer || '') + '</div></div></div>'
      + card('Who is on it', p.names.length ? n0(p.names.length) + ' named' + (p.state === 'partial' ? ', list incomplete' : '') : 'Not recorded', supBody)
      + card('Framework', '', facts)
      + card('Lease terms', 'As published', '<div class="tw" style="border:0"><table class="tight"><tbody>' + LEASE.map(function (t) { const v = (fw.lease_terms || {})[t[0]]; return row(t[1], v ? esc(v) : ''); }).join('') + '</tbody></table></div>')
      + card('Sources', '', sources + srcLine(reg));
  }

  function supplierPage(reg, key) {
    const s = FS.suppliers(reg).find(function (x) { return x.key === key; });
    if (!s) return '<p><a href="#intel/frameworks">← All frameworks</a></p><div class="alert">That supplier is not named on any framework in the register.</div>';
    const rows = s.frameworks.map(function (f) {
      const fw = reg.items[f.index];
      const first = (fw.sources || [])[0];
      return '<tr><td><b>' + fwLink(f.index, fw.name) + '</b>' + (f.note || f.area ? '<div class="d">' + esc([f.area, f.note].filter(Boolean).join(' · ')) + '</div>' : '') + '</td><td>' + esc(fw.buyer || '') + '</td><td>' + esc((fw.regions || []).map(regionName).join(', ')) + '</td><td>' + stagePill(fw) + '</td>' + td(value(fw)) + '<td style="white-space:nowrap">' + esc(fw.end || '') + '</td><td>' + (first ? link(first.url, 'Source') : GAP) + '</td></tr>';
    });
    return '<p><a href="#intel/frameworks">← All frameworks</a></p><div class="area-top"><div><h2 class="area-name">' + esc(s.name) + '</h2><div class="sub">On ' + n0(s.count) + ' framework' + (s.count === 1 ? '' : 's') + ' · ' + esc(s.regions.map(regionName).join(', ')) + '</div></div></div>'
      + card('Frameworks it is on', n0(s.count), table([H('Framework'), H('Buyer'), H('Areas'), H('Stage'), N('Value'), H('End'), H('Source')], rows)
        + (s.variants.length > 1 ? '<p class="src">Recorded as: ' + esc(s.variants.join(', ')) + '.</p>' : '') + srcLine(reg));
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
  };
})();
