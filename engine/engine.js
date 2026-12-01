/* Contract Engine UI. All figures come from EngineModel; this file only loads, renders and stores per-viewer choices. */
(function () {
  'use strict';
  const E = window.EngineModel, G = window.GatesModel;
  const PARTNERS_SITE = 'https://pgraham974.github.io/ecosystem-partners/';
  const app = document.getElementById('app');
  const statusEl = document.getElementById('status');
  const S = {view: 'overview', data: null, R: null, sources: {}, contractFilter: 'current', siteFilter: {verdict: 'all', town: '', channel: '', contract: '', q: '', matched: true},
    sort: {sites: ['headroom', -1], contracts: null}, siteId: null, contractId: null, openContract: null, assumptions: {}, evidence: {}, ceil: {done: 0, total: 0}};

  // ---------- per-viewer storage (optional) ----------
  function load(key, fallback) { try { const v = localStorage.getItem('lc-engine-' + key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function save(key, value) { try { localStorage.setItem('lc-engine-' + key, JSON.stringify(value)); } catch (e) { /* storage blocked */ } }
  S.assumptions = load('assumptions', {});
  S.note = load('note', []);
  S.evidence = load('evidence', {});

  // ---------- format ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function money(v) { return v == null || !isFinite(v) ? '—' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function big(v) { return v == null || !isFinite(v) ? '—' : '£' + E.fmtBig(v); }
  function pct(v, d) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d == null ? 1 : d) + '%'; }
  function times(v) { return v == null || !isFinite(v) ? '—' : v.toFixed(2) + 'x'; }
  function tag(key, text, tip) { return '<span class="tag t-' + key + '"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '>' + esc(text) + '</span>'; }
  function verdictTag(u) { const v = u.verdict; return tag(v.key, v.key === 'clear' ? '✓ Clears' : v.key === 'pass' ? '✓ 14/14' : v.key === 'fail' ? '✕ Fails' : '– No data', v.why); }
  function confTag(u) { return u.confidence === 'none' ? '' : '<span class="conf" data-tip="Confidence ' + u.confidence + ': ' + esc(u.confidenceWhy) + '">' + u.confidence + '</span>'; }
  function head(rem) { return rem == null ? '<span class="faint">' + (rem === undefined ? '…' : '—') + '</span>' : '<span style="color:var(--' + (rem >= 0 ? 'good' : 'bad') + ');font-weight:600">' + (rem >= 0 ? '+' : '') + pct(rem, 0) + '</span>'; }
  function stageTag(c) { return tag(c.stage.key === 'tender' || c.stage.key === 'open' ? 'clear' : c.stage.key === 'forthcoming' ? 'amber' : 'stage', c.stage.label); }
  function cleared(u) { return u.verdict.key === 'clear' || u.verdict.key === 'pass'; }

  // ---------- load ----------
  function getJson(url) { return fetch(url, {cache: 'no-cache'}).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); }); }
  function newer(liveUrl, localUrl, key) {
    return Promise.allSettled([getJson(liveUrl), getJson(localUrl)]).then(function (res) {
      const live = res[0].status === 'fulfilled' ? res[0].value : null;
      const local = res[1].status === 'fulfilled' ? res[1].value : null;
      const pick = live && (!local || String(live.updated || '') >= String(local.updated || '')) ? live : local;
      S.sources[key] = pick === live ? 'Partners site, ' + (live.updated || '') : 'this repo, ' + ((local && local.updated) || '') + (live ? '' : ' (Partners site not reachable)');
      return pick;
    });
  }
  function start() {
    Promise.all([
      newer(PARTNERS_SITE + 'frameworks.json', '../frameworks.json', 'frameworks'),
      newer(PARTNERS_SITE + 'partners.json', '../partners.json', 'partners'),
      getJson('../presence.json').catch(function () { return null; }),
      getJson('../provider_offers.json').catch(function () { return []; }),
      getJson('../data/auctions/lots.json'),
      getJson('../blocks_for_sale.json').catch(function () { return {listings: []}; }),
      getJson('../data/market-entry/gates.json'),
      getJson('../data/rent-scenarios.json'),
      getJson('../prices.json').catch(function () { return null; })
    ]).then(function (v) {
      S.data = {frameworks: v[0], partners: v[1], presence: v[2], offers: v[3], lots: v[4], blocks: v[5], gates: v[6], rents: v[7], prices: v[8]};
      rebuild();
      const h = location.hash.replace('#', '');
      if (h) show(h.split('/')[0]); else show('overview');
    }).catch(function (err) {
      app.innerHTML = '<div class="card warnbox">Could not load the data: ' + esc(err.message) + '. Serve the repository over HTTP (GitHub Pages or a local server).</div>';
      statusEl.textContent = 'Load failed';
    });
  }

  let ceilTimer = null;
  function rebuild() {
    const t0 = performance.now();
    S.R = E.build(S.data, {
      skipCeiling: true, assumptions: S.assumptions,
      isCurrent: window.lcCurrentLot ? function (lot) { return window.lcCurrentLot.currentLot(lot); } : null,
      evidenceFor: function (id) { return S.evidence[id] || {}; }
    });
    const ms = Math.round(performance.now() - t0);
    // Bid ceilings are the slow part. Work through them in small batches so the page stays usable.
    const seen = new Set(), queue = [];
    S.R.sites.forEach(function (s) { if (s.uw.ok && !seen.has(s.uw)) { seen.add(s.uw); queue.push([s.uw, s.site.id]); } });
    S.R.contracts.forEach(function (c) { c.matches.forEach(function (m) { if (m.uw.ok && !seen.has(m.uw)) { seen.add(m.uw); queue.push([m.uw, m.site.id]); } }); });
    queue.sort(function (a, b) { return (cleared(b[0]) ? 1 : 0) - (cleared(a[0]) ? 1 : 0); });
    S.ceil = {done: 0, total: queue.length};
    if (ceilTimer) clearTimeout(ceilTimer);
    const ctx = {gates: S.data.gates};
    const step = function () {
      const until = performance.now() + 30;
      while (queue.length && performance.now() < until) { const q = queue.shift(); E.addCeiling(q[0], ctx, S.evidence[q[1]] || {}); S.ceil.done++; }
      setStatus(ms);
      if (queue.length) ceilTimer = setTimeout(step, 0);
      else { sortMatches(); render(); }
    };
    setStatus(ms);
    ceilTimer = setTimeout(step, 0);
  }
  function sortMatches() {
    S.R.contracts.forEach(function (c) {
      c.matches.sort(function (x, y) { return score(y) - score(x); });
    });
    function score(m) { const v = {pass: 4, clear: 3, fail: 1, none: 0}[m.uw.verdict.key] || 0; return v * 1000 + (m.uw.headroom != null ? Math.max(-0.99, Math.min(3, m.uw.headroom)) * 100 : -200); }
  }
  function setStatus(ms) {
    const d = S.data;
    const c = S.ceil.done < S.ceil.total ? ' · bid ceilings ' + S.ceil.done + '/' + S.ceil.total : '';
    statusEl.innerHTML = 'Frameworks: ' + esc(S.sources.frameworks || '') + '<br>Lots ' + esc((d.lots.updated_at || '').slice(0, 10)) + ' · rents ' + esc(d.rents.omr && d.rents.omr.month || '') + ' · hurdles ' + esc(d.gates.updated || '') + ' · ' + ms + 'ms' + c;
  }

  // ---------- navigation ----------
  document.getElementById('tabs').addEventListener('click', function (e) { const b = e.target.closest('button[data-v]'); if (b) show(b.dataset.v); });
  function show(view) {
    if (!S.R) return;
    S.view = ['overview', 'contracts', 'ask', 'sites', 'underwrite', 'partners', 'method'].indexOf(view) >= 0 ? view : 'overview';
    document.querySelectorAll('#tabs button').forEach(function (b) { b.classList.toggle('on', b.dataset.v === S.view); });
    if (location.hash !== '#' + S.view) history.replaceState(null, '', '#' + S.view);
    render();
    window.scrollTo(0, 0);
  }
  function render() {
    if (!S.R) return;
    const f = {overview: overview, contracts: contracts, ask: ask, sites: sites, underwrite: underwrite, partners: partners, method: method}[S.view];
    app.innerHTML = f();
  }
  function openSite(siteId, contractId) { S.siteId = siteId; S.contractId = contractId || null; show('underwrite'); }

  // ---------- helpers on the build ----------
  function liveContracts() { return S.R.contracts.filter(function (c) { return c.stage.bucket !== 'other'; }); }
  function siteRow(id) { return S.R.sites.find(function (s) { return s.site.id === id; }); }
  function bestContract(s) {
    return s.contracts.slice().sort(function (a, b) { return a.stage.order - b.stage.order || b.priority.total - a.priority.total; })[0] || null;
  }
  function matchedSites() { return S.R.sites.filter(function (s) { return s.contracts.length; }); }

  // ---------- Overview ----------
  function overview() {
    const R = S.R, live = liveContracts();
    const current = live.filter(function (c) { return c.stage.bucket === 'current'; });
    const upcoming = live.filter(function (c) { return c.stage.bucket === 'upcoming'; });
    const value = live.reduce(function (a, c) { return a + (+c.fw.value_gbp || 0); }, 0);
    const closing = live.filter(function (c) { return c.daysLeft != null && c.daysLeft >= 0 && c.daysLeft <= 45; });
    const ms = matchedSites();
    const uw = ms.filter(function (s) { return s.uw.ok; });
    const clr = uw.filter(function (s) { return cleared(s.uw); });
    const credible = clr.filter(function (s) { return !s.uw.priceFlag; });
    const hr = credible.filter(function (s) { return s.uw.ceiling != null; }).reduce(function (a, s) { return a + Math.max(0, s.uw.ceiling - s.uw.price); }, 0);
    const yields = clr.map(function (s) { return s.uw.grossYield; }).sort(function (a, b) { return a - b; });
    const med = yields.length ? yields[Math.floor(yields.length / 2)] : null;
    const k = function (l, v, s) { return '<div class="card kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>'; };
    let h = '<h1>Contract-to-site pipeline</h1><p class="lede">Every current and upcoming framework, the homes it asks for, the live sites we found in those places, and an automated underwrite of each site against the 14 hurdles. Rent is the Local Housing Allowance the provider can be paid, less the provider’s share. Click any row to open its underwrite.</p>';
    h += '<div class="grid kpis">'
      + k('Current contracts', current.length, current.filter(function (c) { return c.stage.key === 'tender' || c.stage.key === 'open'; }).length + ' open to bid or join now')
      + k('Upcoming contracts', upcoming.length, 'forthcoming notices and market engagement')
      + k('Recorded contract value', big(value), 'current + upcoming, as published')
      + k('Tenders closing ≤45 days', closing.length, closing.map(function (c) { return c.stage.deadline; }).join(', ') || 'none')
      + k('Sites matched', ms.length, R.residentialCount + ' live residential sites screened')
      + k('Underwritten', uw.length, (ms.length - uw.length) + ' missing a price or allowance')
      + k('Clear the numbers', clr.length, uw.length ? pct(clr.length / uw.length, 0) + ' of underwritten · no hurdle fails' : '')
      + k('Bid headroom', big(hr), 'sum of (bid ceiling − price) on ' + credible.length + ' clearing sites with a credible guide' + (med ? ' · median gross ' + pct(med) : ''))
      + '</div>';
    // funnel + verdict by town
    const top = R.funnel[0].n || 1;
    h += '<div class="grid two" style="margin-top:12px"><div class="card funnel"><h2>Funnel</h2>' + R.funnel.map(function (f, i) {
      const base = i < 2 ? top : (R.funnel[2].n || 1);
      return '<div class="f" data-tip="' + esc(f.label + ': ' + f.n) + '"><span>' + esc(f.label) + '</span><div class="track"><i style="width:' + Math.max(1, Math.round(f.n / base * 100)) + '%"></i></div><b>' + f.n + '</b></div>';
    }).join('') + '<p class="small faint">Rows 1–2 are contracts, rows 3–6 are sites. None pass all 14 yet: gates 4 and 6 wait on IC ratification (December 2026) and gate 14 needs a signed lease on file.</p></div>';
    h += '<div class="card"><h2>Underwrite result by town</h2>' + townChart(ms) + '</div></div>';
    h += '<div class="grid two" style="margin-top:12px"><div class="card"><h2>Guide price against bid ceiling</h2><p class="small muted">Each dot is an underwritten site. Above the line, the hurdles allow paying more than the guide. Bid ceiling is the highest price at which no hurdle fails.</p>' + scatter(uw) + '</div>';
    h += '<div class="card"><h2>Contract calendar</h2>' + calendar(live) + '</div></div>';
    // top opportunities
    const best = credible.slice().sort(function (a, b) { return (b.uw.headroom || -9) - (a.uw.headroom || -9); }).slice(0, 15);
    h += '<div class="card" style="margin-top:12px"><h2>Top opportunities</h2><p class="small muted">Sites that clear every numeric hurdle, ranked by headroom. Lots whose guide is under 35% of the area median are left out here (see Sites found). Confidence C means a figure is estimated; check before bidding.</p><div class="scroll"><table><thead><tr><th>Result</th><th>Conf.</th><th>Site</th><th>Best contract</th><th class="n">Guide</th><th class="n">Rent to us</th><th class="n">Gross</th><th class="n">Bid ceiling</th><th class="n">Headroom</th><th class="n">Gates</th></tr></thead><tbody>'
      + best.map(function (s) {
        const c = bestContract(s);
        return '<tr class="click" data-site="' + esc(s.site.id) + '" data-c="' + esc(c ? c.id : '') + '"><td>' + verdictTag(s.uw) + '</td><td>' + confTag(s.uw) + '</td><td>' + esc(s.site.address) + '<div class="small faint">' + esc(s.site.town + ' · ' + formText(s)) + '</div></td><td class="small">' + (c ? esc(c.req.name) + '<div>' + stageTag(c) + '</div>' : '—') + '</td><td class="n">' + money(s.uw.price) + '</td><td class="n">' + money(s.uw.rent) + '</td><td class="n">' + pct(s.uw.grossYield) + '</td><td class="n">' + money(s.uw.ceiling) + '</td><td class="n">' + head(s.uw.headroom) + '</td><td class="n">' + s.uw.cleared + '/14</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    return h;
  }
  function formText(s) {
    const m = s.uw.mix;
    if (!m) return s.site.form;
    return (m.units > 1 ? m.units + ' × ' : '') + (m.shared ? 'HMO rooms' : m.beds + '-bed ' + (s.site.form === 'unknown' ? 'home' : s.site.form)) + (m.assumed ? ' (assumed)' : '');
  }
  function townChart(ms) {
    const towns = {};
    ms.forEach(function (s) { const t = s.site.town || 'Other'; const r = towns[t] || (towns[t] = {clear: 0, fail: 0, none: 0}); r[cleared(s.uw) ? 'clear' : s.uw.verdict.key === 'fail' ? 'fail' : 'none']++; });
    const rows = Object.keys(towns).map(function (t) { const r = towns[t]; return {t: t, r: r, n: r.clear + r.fail + r.none}; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
    const max = rows.reduce(function (a, r) { return Math.max(a, r.n); }, 1);
    return '<div class="legend"><span style="--c:var(--good)">Clears the numbers</span><span style="--c:var(--bad)">Fails a hurdle</span><span style="--c:var(--none)">Not underwritten</span></div>'
      + rows.map(function (r) {
        const w = function (n) { return (n / max * 100).toFixed(1) + '%'; };
        return '<div style="display:grid;grid-template-columns:110px 1fr 70px;gap:8px;align-items:center;margin:5px 0"><span>' + esc(r.t) + '</span><div class="stack" style="background:none">'
          + (r.r.clear ? '<i style="width:' + w(r.r.clear) + ';background:var(--good)" data-tip="' + esc(r.t + ': ' + r.r.clear + ' clear') + '"></i>' : '')
          + (r.r.fail ? '<i style="width:' + w(r.r.fail) + ';background:var(--bad)" data-tip="' + esc(r.t + ': ' + r.r.fail + ' fail') + '"></i>' : '')
          + (r.r.none ? '<i style="width:' + w(r.r.none) + ';background:var(--none)" data-tip="' + esc(r.t + ': ' + r.r.none + ' not underwritten') + '"></i>' : '')
          + '</div><span class="small muted n">' + r.r.clear + ' / ' + r.n + '</span></div>';
      }).join('');
  }
  function scatter(rows) {
    const pts = rows.filter(function (s) { return s.uw.price > 0 && s.uw.ceiling != null; });
    if (!pts.length) return '<p class="faint">Bid ceilings are still being calculated…</p>';
    const W = 560, H = 300, L = 56, B = 34, T = 10, Rr = 12;
    const maxV = Math.min(600000, Math.max.apply(null, pts.map(function (s) { return Math.max(s.uw.price, s.uw.ceiling); })) * 1.05);
    const x = function (v) { return L + Math.min(v, maxV) / maxV * (W - L - Rr); };
    const y = function (v) { return H - B - Math.min(v, maxV) / maxV * (H - B - T); };
    const ticks = [0, 0.25, 0.5, 0.75, 1].map(function (f) { return f * maxV; });
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Guide price against bid ceiling">';
    ticks.forEach(function (t) {
      svg += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + y(t) + '" y2="' + y(t) + '" stroke="var(--grid)"/><text x="' + (L - 6) + '" y="' + (y(t) + 4) + '" text-anchor="end">' + big(t) + '</text>';
      svg += '<text x="' + x(t) + '" y="' + (H - B + 16) + '" text-anchor="middle">' + big(t) + '</text>';
    });
    svg += '<line x1="' + x(0) + '" y1="' + y(0) + '" x2="' + x(maxV) + '" y2="' + y(maxV) + '" stroke="var(--faint)" stroke-dasharray="4 4"/><text x="' + (x(maxV) - 4) + '" y="' + (y(maxV) + 14) + '" text-anchor="end">ceiling = guide</text>';
    svg += '<text x="' + ((W + L) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Guide or estimated price</text><text transform="translate(12 ' + ((H - B) / 2) + ') rotate(-90)" text-anchor="middle">Bid ceiling</text>';
    pts.forEach(function (s) {
      const col = cleared(s.uw) ? 'var(--good)' : 'var(--bad)';
      svg += '<circle class="click" data-site="' + esc(s.site.id) + '" cx="' + x(s.uw.price).toFixed(1) + '" cy="' + y(s.uw.ceiling).toFixed(1) + '" r="4.5" fill="' + col + '" stroke="var(--card)" stroke-width="2" style="cursor:pointer" data-tip="' + esc(s.site.address + ' · guide ' + money(s.uw.price) + ' · ceiling ' + money(s.uw.ceiling) + ' · ' + s.uw.verdict.label) + '"/>';
    });
    return svg + '</svg><div class="legend"><span style="--c:var(--good)">Clears the numbers</span><span style="--c:var(--bad)">Fails a hurdle</span></div>';
  }
  function calendar(live) {
    const rows = live.slice().sort(function (a, b) { return String(a.stage.deadline || a.fw.start || 'z').localeCompare(String(b.stage.deadline || b.fw.start || 'z')); })
      .filter(function (c) { return c.stage.key === 'tender' || c.stage.key === 'forthcoming' || c.stage.key === 'open'; }).slice(0, 14);
    return '<table><thead><tr><th>When</th><th>Contract</th><th>Stage</th><th class="n">Value</th></tr></thead><tbody>' + rows.map(function (c) {
      const when = c.stage.deadline ? 'Closes ' + c.stage.deadline + (c.daysLeft != null ? ' (' + c.daysLeft + 'd)' : '') : (c.fw.next_window || c.fw.start || '—');
      return '<tr class="click" data-contract="' + esc(c.id) + '"><td class="small">' + esc(String(when).slice(0, 70)) + '</td><td>' + esc(c.req.name) + '</td><td>' + stageTag(c) + '</td><td class="n">' + big(+c.fw.value_gbp || null) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }

  // ---------- 1. Contracts ----------
  function contracts() {
    const all = S.R.contracts;
    const f = S.contractFilter;
    const list = all.filter(function (c) {
      if (f === 'current') return c.stage.bucket === 'current';
      if (f === 'upcoming') return c.stage.bucket === 'upcoming';
      if (f === 'high') return c.stage.bucket !== 'other' && c.priority.high;
      return true;
    });
    const chip = function (k, l, n) { return '<button type="button" class="chip' + (f === k ? ' on' : '') + '" data-cf="' + k + '">' + l + ' (' + n + ')</button>'; };
    let h = '<h1>Contracts</h1><p class="lede">Frameworks and programmes from the Partners site, staged as current (tender open, open to join, live) or upcoming. Priority is out of 100: value, whether we can get in, partners already on it, how clear the asset ask is, and how many sites we can buy for it. Click a row for the breakdown.</p>';
    h += '<div class="ctl">' + chip('current', 'Current', all.filter(function (c) { return c.stage.bucket === 'current'; }).length) + chip('upcoming', 'Upcoming', all.filter(function (c) { return c.stage.bucket === 'upcoming'; }).length) + chip('high', 'High value', all.filter(function (c) { return c.stage.bucket !== 'other' && c.priority.high; }).length) + chip('all', 'All', all.length) + '</div>';
    h += '<div class="card scroll"><table><thead><tr><th>Stage</th><th>Contract</th><th class="n">Value</th><th>Deadline</th><th>Priority</th><th class="n">Partners</th><th class="n">Sites</th><th class="n">Clear</th><th>What they want</th></tr></thead><tbody>';
    list.forEach(function (c) {
      h += '<tr class="click" data-contract="' + esc(c.id) + '"><td>' + stageTag(c) + (c.priority.high ? ' ' + tag('hi', 'High value') : '') + '</td><td><b>' + esc(c.req.name) + '</b><div class="small faint">' + esc(c.req.buyer) + '</div></td><td class="n">' + big(+c.fw.value_gbp || null) + '</td><td class="small">' + (c.stage.deadline ? esc(c.stage.deadline) + '<div class="faint">' + c.daysLeft + ' days</div>' : '<span class="faint">' + esc(String(c.fw.next_window || '—').slice(0, 50)) + '</span>') + '</td><td style="min-width:110px"><div class="row"><div class="bar" style="flex:1"><i style="width:' + c.priority.total + '%"></i></div><b>' + c.priority.total + '</b></div></td><td class="n">' + c.req.holders.length + '</td><td class="n">' + c.stats.sites + '</td><td class="n">' + (c.stats.clear ? '<b style="color:var(--good)">' + c.stats.clear + '</b>' : '0') + '</td><td class="small">' + esc(c.ask) + '</td></tr>';
      if (S.openContract === c.id) h += '<tr><td colspan="9">' + contractDetail(c) + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }
  function contractDetail(c) {
    let h = '<div class="grid two"><div><h3>Priority breakdown</h3><table>' + c.priority.parts.map(function (p) { return '<tr><td>' + esc(p.label) + '</td><td class="n"><b>' + p.pts + '</b>/' + p.max + '</td><td class="small muted">' + esc(p.why) + '</td></tr>'; }).join('') + '</table>';
    h += '<h3 style="margin-top:10px">Route</h3><p class="small">' + esc(c.fw.route_detail || c.fw.route || '—') + '</p><p class="small muted">' + esc(c.fw.status || '') + '</p></div>';
    h += '<div><h3>Best sites for this contract</h3>' + (c.matches.length ? '<table>' + c.matches.slice(0, 6).map(function (m) {
      return '<tr class="click" data-site="' + esc(m.site.id) + '" data-c="' + esc(c.id) + '"><td>' + verdictTag(m.uw) + '</td><td class="small">' + esc(m.site.address) + '</td><td class="n">' + money(m.uw.price) + '</td><td class="n">' + head(m.uw.headroom) + '</td></tr>';
    }).join('') + '</table>' : '<p class="faint">No live site in this contract’s area and form.</p>');
    h += '<h3 style="margin-top:10px">Partners on it</h3>' + (c.req.holders.length ? '<p class="small">' + c.req.holders.map(function (p) { return esc(p.name) + (p.calledOff ? ' <b>(homes called off)</b>' : ''); }).join(', ') + '</p>' : '<p class="faint small">None recorded.</p>') + '</div></div>';
    return h;
  }

  // ---------- 2. What they want ----------
  function ask() {
    const list = liveContracts().slice().sort(function (a, b) { return b.priority.total - a.priority.total; });
    let h = '<h1>What each contract wants</h1><p class="lede">Read off the published framework text. A field that is not published stays “not recorded”. The search line is what the site scraper looks for in that contract’s area.</p><div class="grid two">';
    list.forEach(function (c) {
      const r = c.req, lt = c.fw.lease_terms || {};
      const search = [r.spec.forms.length ? r.spec.forms.join(' / ') : 'house / flat / HMO', r.spec.bedsMin != null ? r.spec.bedsMin + '–' + r.spec.bedsMax + ' bed' : 'any beds', r.towns.length ? r.towns.join(', ') : r.regions.join(', ') || 'national'].join(' · ');
      h += '<div class="card"><div class="row"><h2 style="margin:0">' + esc(r.name) + '</h2><span class="spacer"></span>' + stageTag(c) + '</div><p class="small muted">' + esc(r.buyer) + ' · ' + esc(c.fw.investor_route || '') + '</p>'
        + '<dl class="kv"><dt>Homes wanted</dt><dd>' + esc(c.fw.accom_type || '—') + '</dd><dt>Where</dt><dd>' + esc(r.geography) + '</dd><dt>Lease term</dt><dd>' + esc(r.termText) + '</dd><dt>Rent basis</dt><dd>' + esc(r.rentBasis) + '<div class="small faint">' + esc(r.rentNote) + '</div></dd><dt>Repairs / voids</dt><dd>' + esc(lt.repairs || lt.voids || 'not recorded') + '</dd><dt>Standards</dt><dd>' + esc(lt.standards || 'not recorded') + '</dd></dl>'
        + '<div class="note small"><b>Scraper search:</b> ' + esc(search) + ' → <b>' + c.stats.sites + '</b> live sites, <b>' + c.stats.clear + '</b> clear the numbers. ' + (r.termYears != null && r.termYears < 7 ? '<br><b>Term warning:</b> ' + r.termYears + ' years is under the 7 years hurdle 14 needs.' : '') + '</div>'
        + '<button type="button" class="btn sec" data-sitec="' + esc(c.id) + '">See its sites</button></div>';
    });
    return h + '</div>';
  }

  // ---------- 3. Sites ----------
  function filteredSites() {
    const f = S.siteFilter;
    const q = f.q.toLowerCase();
    return S.R.sites.filter(function (s) {
      if (f.matched && !s.contracts.length) return false;
      if (f.verdict === 'clear' && !cleared(s.uw)) return false;
      if (f.verdict === 'fail' && s.uw.verdict.key !== 'fail') return false;
      if (f.verdict === 'none' && s.uw.verdict.key !== 'none') return false;
      if (f.town && s.site.town !== f.town) return false;
      if (f.channel && s.site.channel !== f.channel) return false;
      if (f.contract && !s.contracts.some(function (c) { return c.id === f.contract; })) return false;
      if (q && (s.site.address + ' ' + s.site.town + ' ' + s.site.source).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  const SITE_SORT = {
    verdict: function (s) { return {pass: 4, clear: 3, fail: 1, none: 0}[s.uw.verdict.key]; },
    town: function (s) { return s.site.town || ''; }, guide: function (s) { return s.uw.price || 0; }, rent: function (s) { return s.uw.rent || 0; },
    gross: function (s) { return s.uw.grossYield || 0; }, yoc: function (s) { return s.uw.noiYield || 0; }, ceiling: function (s) { return s.uw.ceiling || 0; },
    headroom: function (s) { return s.uw.headroom == null ? -99 : s.uw.headroom; }, gates: function (s) { return s.uw.cleared || 0; }, contracts: function (s) { return s.contracts.length; }
  };
  function sites() {
    const f = S.siteFilter;
    const rows = filteredSites();
    const key = S.sort.sites[0], dir = S.sort.sites[1], fn = SITE_SORT[key];
    rows.sort(function (a, b) { const x = fn(a), y = fn(b); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
    const towns = Array.from(new Set(S.R.sites.map(function (s) { return s.site.town; }).filter(Boolean))).sort();
    const chip = function (k, l) { return '<button type="button" class="chip' + (f.verdict === k ? ' on' : '') + '" data-vf="' + k + '">' + l + '</button>'; };
    let h = '<h1>Sites found</h1><p class="lede">Live auction lots (scraped every six hours) and agent block listings, matched to each contract on place and home type, then underwritten automatically. Rent to us is the allowance the provider is paid for that home, times our share. Bid ceiling is the most we can pay with no hurdle failing.</p>';
    h += '<div class="ctl">' + chip('all', 'All') + chip('clear', '✓ Clears') + chip('fail', '✕ Fails') + chip('none', '– Not underwritten')
      + '<select data-sf="town"><option value="">All towns</option>' + towns.map(function (t) { return '<option' + (f.town === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>'
      + '<select data-sf="channel"><option value="">Auction + agent</option><option value="auction"' + (f.channel === 'auction' ? ' selected' : '') + '>Auction lots</option><option value="agent"' + (f.channel === 'agent' ? ' selected' : '') + '>Agent blocks</option></select>'
      + '<select data-sf="contract"><option value="">Any contract</option>' + liveContracts().map(function (c) { return '<option value="' + esc(c.id) + '"' + (f.contract === c.id ? ' selected' : '') + '>' + esc(c.req.name.slice(0, 60)) + '</option>'; }).join('') + '</select>'
      + '<label class="small"><input type="checkbox" data-sf="matched"' + (f.matched ? ' checked' : '') + '> Matched to a contract</label>'
      + '<input type="search" data-sf="q" placeholder="Search address or source" value="' + esc(f.q) + '"><button type="button" class="btn sec" data-csv="1">Export CSV</button></div>';
    const th = function (k, l, n) { return '<th data-sort="' + k + '"' + (n ? ' class="n"' : '') + '>' + l + (key === k ? (dir < 0 ? ' ↓' : ' ↑') : '') + '</th>'; };
    h += '<p class="small muted">' + rows.length + ' sites</p><div class="card scroll"><table><thead><tr>' + th('verdict', 'Result') + '<th>Conf.</th><th>Site</th>' + th('town', 'Town') + '<th>Homes</th>' + th('guide', 'Price', 1) + th('rent', 'Rent to us', 1) + th('gross', 'Gross', 1) + th('yoc', 'Yield on cost', 1) + th('ceiling', 'Bid ceiling', 1) + th('headroom', 'Headroom', 1) + th('gates', 'Gates', 1) + th('contracts', 'Contracts', 1) + '</tr></thead><tbody>';
    rows.slice(0, 400).forEach(function (s) {
      const u = s.uw;
      h += '<tr class="click" data-site="' + esc(s.site.id) + '"><td>' + verdictTag(u) + '</td><td>' + confTag(u) + '</td><td>' + esc(s.site.address) + '<div class="small faint">' + esc(s.site.channel === 'agent' ? s.site.source : s.site.source + (s.site.date ? ' · ' + s.site.date : '')) + (u.priceFlag ? ' · <span style="color:var(--warn)">guide looks low</span>' : '') + '</div></td><td>' + esc(s.site.town) + '</td><td class="small">' + esc(formText(s)) + '</td><td class="n">' + money(u.price) + (u.priceBasis && u.priceBasis !== 'guide' ? '<div class="small faint">' + esc(u.priceBasis) + '</div>' : '') + '</td><td class="n">' + money(u.rent) + '</td><td class="n">' + pct(u.grossYield) + '</td><td class="n">' + pct(u.noiYield) + '</td><td class="n">' + (u.ok ? (u.ceiling === undefined ? '<span class="faint">…</span>' : money(u.ceiling)) : '—') + '</td><td class="n">' + (u.ok ? head(u.headroom) : '—') + '</td><td class="n">' + (u.ok ? u.cleared + '/14' : '—') + '</td><td class="n">' + s.contracts.length + '</td></tr>';
    });
    h += '</tbody></table>' + (rows.length > 400 ? '<p class="small faint">First 400 shown. Narrow the filters or export the CSV.</p>' : '') + '</div>';
    return h;
  }
  function csv() {
    const rows = filteredSites();
    const cols = ['result', 'confidence', 'address', 'postcode', 'town', 'channel', 'source', 'url', 'homes', 'price', 'price_basis', 'rent_to_us', 'gross_yield', 'yield_on_cost', 'bid_ceiling', 'headroom', 'gates_cleared', 'why', 'contracts'];
    const q = function (v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [cols.join(',')].concat(rows.map(function (s) {
      const u = s.uw;
      return [u.verdict.label, u.confidence, s.site.address, s.site.postcode, s.site.town, s.site.channel, s.site.source, s.site.url, formText(s), u.price && Math.round(u.price), u.priceBasis, u.rent && Math.round(u.rent), u.grossYield && u.grossYield.toFixed(4), u.noiYield && u.noiYield.toFixed(4), u.ceiling, u.headroom != null ? u.headroom.toFixed(3) : '', u.cleared, u.verdict.why, s.contracts.map(function (c) { return c.req.name; }).join(' | ')].map(q).join(',');
    }));
    const blob = new Blob([lines.join('\n')], {type: 'text/csv'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'contract-engine-sites-' + S.R.today + '.csv'; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // ---------- 4. Underwrite ----------
  function underwrite() {
    const pool = S.R.sites.filter(function (s) { return s.uw.ok; }).sort(function (a, b) { return (cleared(b.uw) ? 1 : 0) - (cleared(a.uw) ? 1 : 0) || (a.uw.priceFlag ? 1 : 0) - (b.uw.priceFlag ? 1 : 0) || (b.uw.headroom || -9) - (a.uw.headroom || -9); });
    if (!pool.length) return '<p class="faint">No site could be underwritten.</p>';
    let s = S.siteId ? siteRow(S.siteId) : null;
    if (!s) { s = pool.find(function (x) { return x.contracts.length && !x.uw.priceFlag && x.uw.confidence !== 'C'; }) || pool[0]; S.siteId = s.site.id; }
    const on = s.contracts;
    let c = on.find(function (x) { return x.id === S.contractId; }) || bestContract(s);
    const req = c ? c.req : null;
    const ctx = {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions};
    const ev = S.evidence[s.site.id] || {};
    const u = E.underwrite(s.site, ctx, req, ev);
    const a = u.assumptions;
    let h = '<h1>Underwrite</h1><p class="lede">Automated monthly model (the Deals quick model) and the 14 hurdles (the Deals gates model, hurdles ' + esc(S.data.gates.updated) + '). Change an assumption and every site is re-underwritten.</p>';
    h += '<div class="ctl"><select data-pick="site" style="max-width:520px">' + pool.slice(0, 300).map(function (x) { return '<option value="' + esc(x.site.id) + '"' + (x === s ? ' selected' : '') + '>' + esc((cleared(x.uw) ? '✓ ' : x.uw.verdict.key === 'fail' ? '✕ ' : '') + x.site.address.slice(0, 70) + ' · ' + money(x.uw.price)) + '</option>'; }).join('') + '</select>'
      + (on.length ? '<select data-pick="contract" style="max-width:420px">' + on.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x === c ? ' selected' : '') + '>' + esc(x.stage.label + ' · ' + x.req.name.slice(0, 60)) + '</option>'; }).join('') + '</select>' : '<span class="small faint">No current or upcoming contract covers this site.</span>')
      + (s.site.url ? '<a class="btn sec" href="' + esc(s.site.url) + '" target="_blank" rel="noopener">Listing ↗</a>' : '') + '<button type="button" class="btn sec" data-sheet="1">Open in Deals deal sheet</button>'
      + '<span class="spacer"></span>' + noteControls(s, c) + '</div>' + noteBasket();
    if (!u.ok) return h + '<div class="verdict none">Not underwritten<small>' + esc(u.verdict.why) + '</small></div>';
    const r = u.run.result, g = u.run.gates;
    const ceil = E.bidCeiling(u.rent, a, S.data.gates, ev);
    const hrm = ceil != null ? (ceil - u.price) / u.price : null;
    h += '<div class="grid two"><div>';
    h += '<div class="verdict ' + u.verdict.key + '">' + (cleared(u) ? '✓ ' : u.verdict.key === 'fail' ? '✕ ' : '') + esc(u.verdict.label) + ' · ' + g.cleared + ' of 14 cleared<small>' + esc(u.verdict.why) + ' ' + esc(G.takeaway(g)) + '</small></div>';
    if (u.priceFlag) h += '<div class="warnbox small">' + esc(u.priceFlag) + '</div>';
    h += '<div class="grid kpis" style="margin-top:10px">'
      + kp('Price', money(u.price), u.priceBasis) + kp('Bid ceiling', money(ceil), hrm != null ? (hrm >= 0 ? '+' : '') + pct(hrm, 0) + ' vs price' : 'no price clears')
      + kp('Rent to us', money(u.rent), a.ownerSharePct + '% of ' + money(u.contractIncome)) + kp('NOI yr 1', money(r.noi1), 'after ' + (a.opexPct + a.lcFeePct) + '% costs + LC fee')
      + kp('Yield on cost', pct(r.yieldOnCost), 'hurdle ' + pct(g.thresholds.yoc)) + kp('Unlevered IRR', pct(r.unleveredIrr), 'hurdle ' + pct(g.thresholds.unleveredIrr))
      + kp('Levered IRR', pct(r.leveredIrr), times(r.multiple) + ' multiple') + kp('Interest cover', times(r.interestCover), a.ltvPct + '% LTV at ' + a.ratePct.toFixed(2) + '%')
      + '</div>';
    h += '<div class="card" style="margin-top:12px"><h2>How the figures were built</h2><dl class="kv"><dt>Site</dt><dd>' + esc(s.site.address) + '<div class="small faint">' + esc(s.site.source) + '</div></dd><dt>Homes</dt><dd>' + esc(u.mix.why) + '</dd><dt>Price</dt><dd>' + money(u.price) + ' (' + esc(u.priceBasis) + ')' + (u.notes.length ? '<div class="small faint">' + esc(u.notes.join(' ')) + '</div>' : '') + '</dd><dt>Contract income</dt><dd>' + money(u.contractIncome) + ' a year<div class="small faint">' + esc(u.incomeWhy) + (u.lha && u.lha.proxy ? ' ' + esc(u.lha.why) : '') + '</div></dd><dt>Rent to us</dt><dd>' + money(u.rent) + ' = ' + a.ownerSharePct + '% of contract income. Gate 13 operator cover = ' + times(100 / a.ownerSharePct) + '.</dd><dt>Return split</dt><dd>Income ' + pct(u.run.incomeReturn) + ' + capital ' + pct(u.run.capitalReturn) + ' of all in cost, flat ' + a.exitYieldPct + '% exit yield, no house price growth.</dd><dt>Contract fit</dt><dd>' + (c ? esc(c.req.name) + '<div class="small faint">' + esc(c.req.termText === 'not recorded' ? 'Term not recorded.' : 'Term: ' + c.req.termText) + (u.termFit === false ? ' Under 7 years: hurdle 14 cannot be met on this contract.' : '') + '</div>' : 'No contract') + '</dd><dt>Confidence</dt><dd>' + u.confidence + ' · ' + esc(u.confidenceWhy) + '</dd></dl></div>';
    h += '<div class="card" style="margin-top:12px"><h2>Assumptions (all sites)</h2>' + assumptionsForm(a) + '</div>';
    h += '<div class="card evid" style="margin-top:12px"><h2>Evidence for this site</h2><p class="small muted">Gates 1, 5 and 9 are met by how the engine models (flat exit, LC fees in costs and NOI). Untick if your deal note differs. Gate 14 needs the signed lease and valuation basis on file.</p>'
      + evBox('attribution', 'Gate 1: income and capital shown apart, flat exit, no growth', ev.attribution !== false)
      + evBox('bridge', 'Gate 5: returns are net of LC fees and leakage', ev.bridge !== false)
      + evBox('fees', 'Gate 9: NOI is after LC fees', ev.fees !== false)
      + evBox('term', 'Gate 14: at least 7 years unbreakable term and valuation basis on file', !!ev.term)
      + evBox('cashOut', 'Gate 8: IC approved LTC above 80%', !!ev.cashOut) + '</div>';
    h += '</div><div>';
    h += '<div class="card groups"><h2>The 14 hurdles</h2>' + G.GROUPS.map(function (grp) {
      return '<h3>' + esc(grp[1]) + '</h3><div class="gates">' + grp[2].map(function (n) {
        const x = g.gates[n - 1];
        const st = x.status === 'pass' ? tag('pass', '✓ Pass') : x.status === 'fail' ? tag('fail', '✕ Fail') : tag('amber', x.ratify ? '◷ IC to ratify' : '◷ Needs evidence');
        return '<div class="gate"><span class="num">' + n + '</span><div><div class="nm">' + esc(x.name) + '</div><div class="sub">' + esc(x.valueText) + ' · needs ' + esc(x.thresholdText) + '</div><div class="sub faint">' + esc(x.calc) + '</div></div><div>' + st + '</div></div>';
      }).join('') + '</div>';
    }).join('') + '</div>';
    h += '<div class="card" style="margin-top:12px"><h2>Sensitivity: price × our rent share</h2><p class="small muted">Gates cleared at each point. Green: no hurdle fails. Red: at least one fails. Shares above 80% fail gate 13 by design.</p>' + sensGrid(s, req, ev) + '</div>';
    h += '<div class="card" style="margin-top:12px"><h2>Cash flow by year</h2><div class="scroll"><table><thead><tr><th>Year</th><th class="n">Rent</th><th class="n">Costs</th><th class="n">NOI</th><th class="n">Interest</th><th class="n">Cash</th><th class="n">Sale</th></tr></thead><tbody>' + r.years.map(function (y) {
      return '<tr><td>' + y.year + ' <span class="faint small">' + esc(y.from + '–' + y.to) + '</span></td><td class="n">' + money(y.rent) + '</td><td class="n">' + money(y.opex) + '</td><td class="n">' + money(y.noi) + '</td><td class="n">' + money(y.interest) + '</td><td class="n">' + money(y.cash) + '</td><td class="n">' + money(y.sale) + '</td></tr>';
    }).join('') + '</tbody></table></div><p class="small faint">Equity in ' + money(r.equity) + '. Exit value ' + money(r.exitValue) + ' at ' + a.exitYieldPct + '% on exit NOI ' + money(r.exitNoi) + '.</p></div>';
    h += '</div></div>';
    S.currentUw = {u: u, site: s, contract: c};
    return h;
  }
  function kp(l, v, s) { return '<div class="card kpi"><div class="l">' + l + '</div><div class="v" style="font-size:20px">' + v + '</div><div class="s">' + esc(s || '') + '</div></div>'; }
  function evBox(k, label, on) { return '<label><input type="checkbox" data-ev="' + k + '"' + (on ? ' checked' : '') + '> <span>' + esc(label) + '</span></label>'; }
  const FIELDS = [['ownerSharePct', 'Our share of contract income %'], ['opexPct', 'Owner costs % of rent'], ['lcFeePct', 'LC asset fee % of rent'], ['costsPct', 'Purchase costs %'], ['lcAcqFeePct', 'LC acquisition fee %'], ['worksPct', 'Works + contingency %'], ['ltvPct', 'Loan to value %'], ['ratePct', 'Interest rate %'], ['exitYieldPct', 'Exit yield %'], ['holdYears', 'Hold, years'], ['saleCostsPct', 'Sale costs %'], ['flatBeds', 'Beds if a flat is unstated'], ['houseBeds', 'Beds if a house is unstated'], ['hmoRooms', 'HMO rooms if unstated'], ['blockBeds', 'Beds per home in a block'], ['proxyHaircutPct', 'Haircut where allowance area unconfirmed %']];
  function assumptionsForm(a) {
    return '<div class="assume">' + FIELDS.map(function (f) { return '<label>' + esc(f[1]) + '<input type="number" step="any" data-as="' + f[0] + '" value="' + esc(+(+a[f[0]]).toFixed(3)) + '"></label>'; }).join('') + '</div><div class="row" style="margin-top:8px"><button type="button" class="btn" data-apply="1">Re-underwrite all sites</button><button type="button" class="btn sec" data-reset="1">Reset to defaults</button><span class="small faint">Debt rate, exit yield and hold default to the hurdle anchors.</span></div>';
  }
  function sensGrid(s, req, ev) {
    const out = E.sensitivity(s.site, {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions}, req, ev);
    if (!out) return '<p class="faint">Not available.</p>';
    let h = '<table class="sens"><thead><tr><th>Share \\ price</th>' + out.prices.map(function (p) { return '<th>' + (p > 0 ? '+' : '') + Math.round(p * 100) + '%<div class="small faint">' + money(out.basePrice * (1 + p)) + '</div></th>'; }).join('') + '</tr></thead><tbody>';
    out.rows.forEach(function (row) {
      h += '<tr><td class="lab">' + row[0].share + '%</td>' + row.map(function (cell) {
        const ok = cell.verdict === 'clear' || cell.verdict === 'pass';
        return '<td style="background:var(--' + (ok ? 'goodbg' : 'badbg') + ');color:var(--' + (ok ? 'good' : 'bad') + ')" data-tip="' + esc(cell.share + '% share, price ' + (cell.dp > 0 ? '+' : '') + Math.round(cell.dp * 100) + '%: ' + cell.cleared + ' cleared, ' + cell.fails + ' failing') + '">' + (ok ? '✓ ' : '✕ ') + cell.cleared + '</td>';
      }).join('') + '</tr>';
    });
    return h + '</tbody></table>';
  }

  // ---------- Partners ----------
  function partners() {
    const rows = S.R.synergies;
    const top = liveContracts().filter(function (c) { return c.stats.clear && c.req.holders.length; }).sort(function (a, b) { return b.priority.total - a.priority.total; }).slice(0, 6);
    let h = '<h1>Partner synergies</h1><p class="lede">Which Partners-site operators hold the current and upcoming contracts, and which of our underwritten sites sit in their towns. That is who to call first, and with which sites. Financials are from the partner record (Companies House accounts).</p>';
    h += '<div class="card"><h2>Where contracts, partners and sites line up</h2><ul class="list">' + top.map(function (c) {
      const p = c.req.holders.filter(function (x) { return x.calledOff; }).map(function (x) { return x.name; });
      const best = c.matches.filter(function (m) { return cleared(m.uw); }).slice(0, 2).map(function (m) { return m.site.address.split(',')[0] + ' (' + money(m.uw.price) + ')'; });
      return '<li><b>' + esc(c.req.name) + '</b> (' + esc(c.stage.label) + (c.fw.value_gbp ? ', ' + big(+c.fw.value_gbp) : '') + '): ' + c.req.holders.length + ' partners on it' + (p.length ? ', ' + esc(p.slice(0, 3).join(', ')) + ' with homes already called off' : '') + '. ' + c.stats.clear + ' sites clear the numbers, e.g. ' + esc(best.join('; ')) + '.</li>';
    }).join('') + '</ul></div>';
    h += '<div class="card scroll" style="margin-top:12px"><table><thead><tr><th>Partner</th><th>Type</th><th class="n">Contracts held</th><th class="n">Sites in their towns</th><th class="n">Clear</th><th class="n">Turnover</th><th class="n">Net assets</th><th>Flags</th><th class="n">Synergy</th><th>Action</th><th>Best sites to offer</th></tr></thead><tbody>';
    rows.slice(0, 80).forEach(function (r) {
      const flags = [r.calledOff ? 'homes called off' : '', r.insolvency ? 'insolvency' : '', r.overdue ? 'accounts overdue' : '', r.netAssets != null && r.netAssets < 0 ? 'negative net assets' : ''].filter(Boolean);
      h += '<tr><td><b>' + esc(r.name) + '</b><div class="small faint">' + esc((r.cities || []).join(', ')) + '</div></td><td class="small">' + esc(r.kind) + '</td><td class="n" data-tip="' + esc(r.contracts.map(function (c) { return c.name + ' (' + c.stage + ')'; }).join(' · ')) + '">' + r.contracts.length + '</td><td class="n">' + r.nSites + '</td><td class="n">' + (r.nClear ? '<b style="color:var(--good)">' + r.nClear + '</b>' : 0) + '</td><td class="n">' + big(r.turnover) + '</td><td class="n">' + big(r.netAssets) + '</td><td class="small">' + flags.map(function (f) { return tag(/called/.test(f) ? 'clear' : 'fail', f); }).join(' ') + '</td><td style="min-width:90px"><div class="row"><div class="bar" style="flex:1"><i style="width:' + r.score + '%"></i></div><b>' + r.score + '</b></div></td><td>' + tag(r.risk ? 'fail' : r.nClear ? 'clear' : 'stage', r.action) + '</td><td class="small">' + r.best.map(function (m) { return '<a href="#underwrite" data-site="' + esc(m.site.id) + '">' + esc(m.site.address.split(',')[0]) + '</a> ' + head(m.uw.headroom); }).join('<br>') + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  // ---------- Method ----------
  function method() {
    const a = S.R.assumptions, t = G.thresholds(S.data.gates), d = S.data;
    return '<h1>Method</h1><div class="grid two"><div class="card"><h2>The flow</h2><ol class="list">'
      + '<li><b>Contracts.</b> Frameworks from the Partners site (' + esc(S.sources.frameworks) + '). Staged from the status text: tender open, open to join, live (closed to new), upcoming. Closed and not-found rows are left out of the pipeline.</li>'
      + '<li><b>What they want.</b> Home types, bed counts, towns, regions, lease term and rent basis are read from the published text (plan2 match model). A range or a maximum is never turned into one figure.</li>'
      + '<li><b>Sites.</b> Live auction lots from the six-hourly scraper (' + esc((d.lots.updated_at || '').slice(0, 10)) + ') and agent block listings (' + esc(d.blocks.updated || '') + '). A site matches a contract when its town is named (or region, or a partner town on a national contract) and its type fits. Commercial, land and development lots are dropped.</li>'
      + '<li><b>Underwrite.</b> Price is the guide (or guide text when the scraper left the number blank). With no guide, the Land Registry district median is used and marked confidence C. Contract income is the Local Housing Allowance ' + esc(d.rents.lha.period) + ' for the bed count; rent to us is ' + a.ownerSharePct + '% of it. The Deals quick model runs monthly over ' + a.holdYears + ' years and the Deals gates model scores the 14 hurdles.</li>'
      + '<li><b>Bid ceiling.</b> The highest price at which no hurdle fails, found by search on the same two models.</li></ol></div>'
      + '<div class="card"><h2>Hurdles in force (' + esc(d.gates.updated) + ')</h2><table>'
      + [['Unlevered IRR', pct(t.unleveredIrr)], ['Yield on cost', pct(t.yoc)], ['Profit on cost', pct(t.profitOnCost)], ['Levered IRR', pct(t.leveredIrr)], ['Post-tax IRR', pct(t.postTaxIrr)], ['Equity multiple', t.multiple + 'x (IC to ratify)'], ['Cash on cash', pct(t.cashOnCash)], ['Max LTV', pct(t.ltvMax, 0)], ['Interest cover', t.dscr + 'x'], ['Stress rate', pct(t.dscrStressRate)], ['Break-even exit yield', pct(t.breakEven)], ['Operator rent cover', t.operatorCover + 'x']].map(function (r) { return '<tr><td>' + r[0] + '</td><td class="n">' + r[1] + '</td></tr>'; }).join('')
      + '</table></div>'
      + '<div class="card"><h2>Result labels</h2><dl class="kv"><dt>' + tag('clear', '✓ Clears') + '</dt><dd>No hurdle fails. Remaining hurdles need evidence (lease on file) or IC ratification of gates 4 and 6.</dd><dt>' + tag('pass', '✓ 14/14') + '</dt><dd>Every hurdle cleared. Not reachable until IC ratifies gates 4 and 6.</dd><dt>' + tag('fail', '✕ Fails') + '</dt><dd>At least one hurdle fails, or the contract term is under the 7 years gate 14 needs.</dd><dt>' + tag('none', '– No data') + '</dt><dd>No price, or no allowance for that area or form.</dd></dl>'
      + '<h3>Confidence</h3><dl class="kv"><dt>A</dt><dd>Guide price and bedrooms on the listing; allowance area confirmed.</dd><dt>B</dt><dd>One assumption: bedrooms, or the allowance area.</dd><dt>C</dt><dd>Price estimated from sold prices, more than one assumption, or a guide under 35% of the area median.</dd></dl></div>'
      + '<div class="card"><h2>Limits</h2><ul class="list"><li>Not a valuation, survey or legal advice. Every lot needs a legal pack, tenure and condition check before a bid.</li><li>Allowance is what a provider can be paid for temporary accommodation; supported and exempt housing can pay more and is not modelled above it.</li><li>Outside Central Greater Manchester, Bristol city and Cheltenham, the nearest published allowance area is used with a ' + a.proxyHaircutPct + '% haircut until that town’s own rate is added.</li><li>Gate 6 cheque and concentration are not tested (no approved cheque on file).</li></ul></div></div>';
  }

  // ---------- events ----------
  app.addEventListener('click', function (e) {
    const t = e.target;
    const el = t.closest('[data-cf],[data-vf],[data-sort],[data-csv],[data-apply],[data-reset],[data-sheet],[data-noteadd],[data-notedel],[data-note],[data-sitec],[data-site],[data-contract]');
    if (!el) return;
    if (el.dataset.cf) { S.contractFilter = el.dataset.cf; render(); return; }
    if (el.dataset.vf) { S.siteFilter.verdict = el.dataset.vf; render(); return; }
    if (el.dataset.sort) { const k = el.dataset.sort; S.sort.sites = [k, S.sort.sites[0] === k ? -S.sort.sites[1] : -1]; render(); return; }
    if (el.dataset.csv) { csv(); return; }
    if (el.dataset.apply) { readAssumptions(); return; }
    if (el.dataset.reset) { S.assumptions = {}; save('assumptions', {}); rebuild(); render(); return; }
    if (el.dataset.sheet) { toSheet(); return; }
    if (el.dataset.noteadd) { toggleNote(el.dataset.noteadd, el.dataset.c || null); return; }
    if (el.dataset.notedel) { S.note = S.note.filter(function (x) { return x.siteId !== el.dataset.notedel; }); save('note', S.note); render(); return; }
    if (el.dataset.note) { exportNote(); return; }
    if (el.dataset.sitec) { S.siteFilter = Object.assign(S.siteFilter, {contract: el.dataset.sitec, verdict: 'all', town: '', q: ''}); show('sites'); return; }
    if (el.dataset.site) { e.preventDefault(); openSite(el.dataset.site, el.dataset.c); return; }
    if (el.dataset.contract) { if (S.view !== 'contracts') { S.contractFilter = 'all'; S.openContract = el.dataset.contract; show('contracts'); } else { S.openContract = S.openContract === el.dataset.contract ? null : el.dataset.contract; render(); } }
  });
  app.addEventListener('change', function (e) {
    const t = e.target;
    if (t.dataset.sf) { S.siteFilter[t.dataset.sf] = t.type === 'checkbox' ? t.checked : t.value; if (t.dataset.sf !== 'q') render(); return; }
    if (t.dataset.pick === 'site') { S.siteId = t.value; S.contractId = null; render(); return; }
    if (t.dataset.pick === 'contract') { S.contractId = t.value; render(); return; }
    if (t.dataset.ev) {
      const ev = S.evidence[S.siteId] || (S.evidence[S.siteId] = {});
      ev[t.dataset.ev] = t.checked; save('evidence', S.evidence);
      const row = siteRow(S.siteId);
      if (row) { const fresh = E.underwrite(row.site, {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions}, null, ev); Object.assign(row.uw, fresh); }
      render();
    }
  });
  let qTimer = null;
  app.addEventListener('input', function (e) { if (e.target.dataset.sf === 'q') { clearTimeout(qTimer); const pos = e.target.selectionStart; qTimer = setTimeout(function () { S.siteFilter.q = e.target.value; render(); const i = app.querySelector('[data-sf="q"]'); if (i) { i.focus(); i.setSelectionRange(pos, pos); } }, 250); } });
  function readAssumptions() {
    const next = {};
    app.querySelectorAll('[data-as]').forEach(function (i) { const v = Number(i.value); if (i.value !== '' && Number.isFinite(v)) next[i.dataset.as] = v; });
    if (next.ownerSharePct != null) next.ownerSharePct = Math.max(1, Math.min(100, next.ownerSharePct));
    S.assumptions = next; save('assumptions', next);
    statusEl.textContent = 'Re-underwriting…';
    setTimeout(function () { rebuild(); render(); }, 10);
  }
  // ---------- decision note ----------
  function inNote(id) { return S.note.some(function (x) { return x.siteId === id; }); }
  function noteControls(s, c) {
    const on = inNote(s.site.id);
    return '<button type="button" class="btn sec" data-noteadd="' + esc(s.site.id) + '" data-c="' + esc(c ? c.id : '') + '"' + (!on && S.note.length >= 3 ? ' disabled title="A note holds up to 3 properties"' : '') + '>' + (on ? '✓ In note' : '+ Add to note') + '</button>'
      + '<button type="button" class="btn" data-note="1">Export decision note' + (S.note.length ? ' (' + S.note.length + ')' : '') + '</button>';
  }
  function noteBasket() {
    if (!S.note.length) return '<p class="small faint" style="margin:-4px 0 12px">Export decision note exports this property. Add up to 3 to put them side by side.</p>';
    return '<div class="row small" style="margin:-4px 0 12px"><span class="muted">In the note:</span>' + S.note.map(function (x) {
      const r = siteRow(x.siteId);
      return '<span class="tag t-stage">' + esc(r ? r.site.address.split(',')[0] : 'removed') + ' <a href="#" data-notedel="' + esc(x.siteId) + '" style="text-decoration:none">✕</a></span>';
    }).join(' ') + '</div>';
  }
  function toggleNote(id, cid) {
    if (inNote(id)) S.note = S.note.filter(function (x) { return x.siteId !== id; });
    else if (S.note.length < 3) S.note.push({siteId: id, contractId: cid});
    save('note', S.note); render();
  }
  function cityTown(city) { const t = String(city || ''); return /bristol/i.test(t) ? 'Bristol' : /cheltenham/i.test(t) ? 'Cheltenham' : /manchester/i.test(t) ? 'Manchester' : t; }
  function noteItem(siteId, contractId) {
    const row = siteRow(siteId);
    if (!row || !row.uw.ok) return null;
    const c = row.contracts.find(function (x) { return x.id === contractId; }) || bestContract(row);
    const ctx = {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions};
    const ev = S.evidence[siteId] || {};
    const u = E.underwrite(row.site, ctx, c ? c.req : null, ev);
    if (!u.ok) return null;
    if (u.ceiling === undefined) E.addCeiling(u, ctx, ev);
    const holders = c ? c.req.holders.filter(function (h) { return (h.cities || []).some(function (city) { const t = cityTown(city); return t === row.site.town || (t === 'Manchester' && row.site.region === 'GM'); }); }) : [];
    holders.sort(function (a, b) { return (b.calledOff ? 1 : 0) - (a.calledOff ? 1 : 0); });
    const m = u.mix;
    return {site: row.site, uw: u, contract: c, partner: holders[0] || null, targets: E.priceTargets(u, ctx, ev),
      homes: (m.units > 1 ? m.units + ' homes' : m.shared ? 'HMO, ' + m.units + ' rooms' : m.beds + '-bed ' + (row.site.form === 'unknown' ? 'home' : row.site.form)) + (m.assumed ? ' (assumed)' : '')};
  }
  function exportNote() {
    const picks = S.note.length ? S.note : [{siteId: S.siteId, contractId: S.contractId}];
    statusEl.textContent = 'Building the decision note…';
    setTimeout(function () {
      const items = picks.map(function (x) { return noteItem(x.siteId, x.contractId); }).filter(Boolean);
      if (!items.length) { setStatus(0); return; }
      const page = window.EngineNote.html(items, {today: S.R.today, gilt: S.data.gates.anchors.gilt, hurdles: S.data.gates.updated, lha: S.data.rents.lha.period});
      const url = URL.createObjectURL(new Blob([page], {type: 'text/html'}));
      const w = window.open(url, '_blank');
      if (!w) { const a = document.createElement('a'); a.href = url; a.download = 'decision-note.html'; a.click(); }
      setStatus(0);
    }, 10);
  }

  function toSheet() {
    const cu = S.currentUw;
    if (!cu || !cu.u.ok) return;
    const i = cu.u.run.input;
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('ed_quick_model') || '{}'); } catch (e) { saved = {}; }
    const next = Object.assign({}, saved, {name: cu.site.site.address, route: cu.contract ? cu.contract.req.route : 'Other', basis: 'price', price: i.price, rent1: i.rent1, opexPct: i.opexPct,
      entryMonth: i.entryMonth, exitMonth: i.exitMonth, costsPct: i.costsPct, ltvPct: i.ltvPct, ratePct: i.ratePct, exitYieldPct: i.exitYieldPct, saleCostsPct: i.saleCostsPct, loanType: i.loanType, termYears: i.termYears, growthPct: '0'});
    try { localStorage.setItem('ed_quick_model', JSON.stringify(next)); } catch (e) { /* storage blocked */ }
    window.open('../index.html#deal', '_blank', 'noopener');
  }

  // ---------- tooltip ----------
  const tip = document.getElementById('tip');
  document.addEventListener('mouseover', function (e) { const el = e.target.closest && e.target.closest('[data-tip]'); if (!el) { tip.hidden = true; return; } tip.textContent = el.getAttribute('data-tip'); tip.hidden = false; });
  document.addEventListener('mousemove', function (e) { if (tip.hidden) return; const x = Math.min(window.innerWidth - 290, e.clientX + 12); tip.style.left = x + 'px'; tip.style.top = (e.clientY + 14) + 'px'; });

  start();
})();
