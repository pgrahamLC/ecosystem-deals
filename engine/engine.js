/* Acquisitions UI: Buy list, Contracts, Property. Figures come from EngineModel. */
(function () {
  'use strict';
  const E = window.EngineModel;
  const PARTNERS_SITE = 'https://pgraham974.github.io/ecosystem-partners/';
  const app = document.getElementById('app');
  const statusEl = document.getElementById('status');
  const S = {view: 'start', cview: 'status', data: null, R: null, sources: {}, list: 'pass', town: '', q: '', cf: 'all', open: null, siteId: null, contractId: null, ceil: {done: 0, total: 0}, sim: {}, simRate: {}, simBusy: 0, x: {}};

  function load(key, fallback) { try { const v = localStorage.getItem('lc-engine-' + key); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } }
  function save(key, value) { try { localStorage.setItem('lc-engine-' + key, JSON.stringify(value)); } catch (e) { /* storage blocked */ } }
  S.assumptions = load('assumptions', {});
  S.siteEdits = load('site-edits', {});
  S.evidence = load('evidence', {});
  S.note = load('note', []);
  S.folds = load('folds', {});
  // Open on the confirmed contracts only; the other groups are one click away.
  S.shut = load('shut', {active: true, upcoming: true, closed: true});

  // ---------- format ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function money(v) { return v == null || !isFinite(v) ? '—' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function k(v) { if (v == null || !isFinite(v)) return '—'; if (v >= 1e9) return '£' + (v / 1e9).toFixed(1) + 'bn'; if (v >= 1e6) return '£' + (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'm'; if (v >= 1e3) return '£' + (Math.round(v / 100) / 10).toString().replace(/\.0$/, '') + 'k'; return '£' + Math.round(v); }
  function pct(v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function tag(kind, text) { return '<span class="tag t-' + kind + '">' + esc(text) + '</span>'; }
  function short(name) { return String(name || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim(); }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? +m[3] + ' ' + MON[+m[2] - 1] + ' ' + m[1] : iso; }
  // "2026-12-16" -> "16 Dec 2026", "2026-11" -> "Nov 2026", anywhere in a label.
  function nice(text) {
    return String(text || '').replace(/\b(20\d{2})-(\d{2})-(\d{2})\b/g, function (m, y, mo, d) { return +d + ' ' + MON[+mo - 1] + ' ' + y; })
      .replace(/\b(20\d{2})-(\d{2})\b/g, function (m, y, mo) { return MON[+mo - 1] ? MON[+mo - 1] + ' ' + y : m; });
  }
  function plain(text, n) { const t = String(text || '').trim(); if (!t || /^unknown$/i.test(t)) return 'Unknown'; if (/^not published/i.test(t)) return 'Not published'; return cut(t, n); }
  function basisLabel(b) { return {guide: 'guide', 'guide text': 'guide', asking: 'asking price', estimate: 'estimated from sold prices'}[b] || b; }
  const PEND = '<i class="pend" aria-label="working out"></i>';
  function cut(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function vsGuide(u) {
    if (u.ceiling === undefined) return '<span class="faint">…</span>';
    if (u.ceiling == null) return '<span class="bad">none</span>';
    const p = Math.round((u.ceiling / u.price - 1) * 100);
    return '<span class="' + (p >= 0 ? 'good' : 'bad') + '">' + (p >= 0 ? '+' : '') + p + '%</span>';
  }
  function netYield(u) { return u.netYield != null ? u.netYield : null; }
  function passes(u) { return u.verdict.key === 'clear' || u.verdict.key === 'pass'; }
  function stageTag(st) { return tag(st.key === 'tender' || st.key === 'open' ? 'clear' : st.key === 'forthcoming' ? 'amber' : 'stage', st.key === 'live' ? 'Live' : st.label); }
  function homesText(s) { const m = s.uw.mix; if (!m) return ''; return (m.shared ? 'HMO' : m.units > 1 ? m.units + ' homes' : m.beds + '-bed ' + (s.site.form === 'unknown' ? 'home' : s.site.form)) + (m.assumed ? '*' : ''); }

  // ---------- load ----------
  function getJson(url) { return fetch(url, {cache: 'no-cache'}).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); }); }
  function newer(liveUrl, localUrl, key) {
    return Promise.allSettled([getJson(liveUrl), getJson(localUrl)]).then(function (res) {
      const live = res[0].status === 'fulfilled' ? res[0].value : null;
      const local = res[1].status === 'fulfilled' ? res[1].value : null;
      const pick = live && (!local || String(live.updated || '') >= String(local.updated || '')) ? live : local;
      S.sources[key] = (pick && pick.updated) || '';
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
      getJson('../prices.json').catch(function () { return null; }),
      getJson('../data/tenders/bip.json').catch(function () { return null; }),
      getJson('../data/contract-coverage.json').catch(function () { return null; }),
      getJson('../data/briefing.json').catch(function () { return null; }),
      getJson('../data/tenders/official.json').catch(function () { return null; })
    ]).then(function (v) {
      S.briefing = v[11];
      S.data = {frameworks: E.applyCoverage(v[0], v[10]), partners: v[1], presence: v[2], offers: v[3], lots: v[4], blocks: v[5], gates: v[6], rents: v[7], prices: v[8], bip: v[9], official: v[12]};
      rebuild();
      const hp = (location.hash.replace('#', '') || 'start').split('/');
      if (hp[0] === 'contracts' && ['status', 'forecast', 'analytics'].indexOf(hp[1]) >= 0) S.cview = hp[1];
      show(hp[0]);
    }).catch(function (err) {
      app.innerHTML = '<div class="card">Could not load the data: ' + esc(err.message) + '</div>';
      statusEl.textContent = 'Load failed';
    });
  }
  let timer = null;
  function rebuild() {
    S.R = E.build(S.data, {skipCeiling: true, assumptions: S.assumptions, siteEdits: S.siteEdits,
      isCurrent: window.lcCurrentLot ? function (lot) { return window.lcCurrentLot.currentLot(lot); } : null,
      evidenceFor: function (id) { return S.evidence[id] || {}; }});
    // Max bids are slow to search, so work through them in small batches.
    const seen = new Set(), queue = [];
    const push = function (u, id) { if (u.ok && !seen.has(u)) { seen.add(u); queue.push([u, id]); } };
    S.R.sites.forEach(function (s) { push(s.uw, s.site.id); });
    S.R.contracts.forEach(function (c) { c.matches.forEach(function (m) { push(m.uw, m.site.id); }); });
    queue.sort(function (a, b) { return (passes(b[0]) ? 1 : 0) - (passes(a[0]) ? 1 : 0); });
    S.ceil = {done: 0, total: queue.length};
    S.sim = {}; S.simRate = {}; S.simBusy = 0;
    if (simTimer) clearTimeout(simTimer);
    if (timer) clearTimeout(timer);
    const ctx = {gates: S.data.gates};
    const step = function () {
      const until = performance.now() + 30;
      while (queue.length && performance.now() < until) { const q = queue.shift(); E.addCeiling(q[0], ctx, S.evidence[q[1]] || {}); S.ceil.done++; }
      setStatus();
      if (queue.length) timer = setTimeout(step, 0); else { render(); simQueue(); }
    };
    setStatus();
    timer = setTimeout(step, 0);
  }
  function setStatus() {
    // One plain line: when the data was last updated, and whether figures are still being worked out.
    statusEl.textContent = 'Updated ' + day(String(S.data.lots.updated_at || '').slice(0, 10));
  }

  // ---------- navigation ----------
  document.getElementById('tabs').addEventListener('click', function (e) { const b = e.target.closest('button[data-v]'); if (b) show(b.dataset.v); });
  function show(view) {
    if (!S.R) return;
    S.view = ['start', 'buy', 'contracts', 'property', 'checks'].indexOf(view) >= 0 ? view : 'start';
    // One menu for the site: the buy list, contracts and a property all sit under Buy; Model checks is reached from Market.
    const tab = S.view === 'start' ? 'start' : S.view === 'checks' ? '' : 'buy';
    document.querySelectorAll('#tabs [data-v]').forEach(function (b) { b.classList.toggle('on', b.dataset.v === tab); });
    if (location.hash !== '#' + S.view) history.replaceState(null, '', '#' + S.view);
    render();
    window.scrollTo(0, 0);
  }
  // Every page opens the same way: a small section label, the title, one line on what it is for.
  function pageHead(kicker, title, line, side) { return band(esc(kicker), esc(title), line ? esc(line) : '', side); }
  // The same head from ready-made HTML, for a title that is a sentence with its figures picked out.
  function band(kicker, title, line, side) {
    return '<div class="page-band"><div><p class="bd-kicker">' + kicker + '</p><h1 class="page">' + title + '</h1>' + (line ? '<p class="sub lede">' + line + '</p>' : '') + '</div>' + (side || '') + '</div>';
  }
  // Pick out the figures in a sentence (counts, pounds, percentages), leaving years alone.
  function gold(text) {
    return esc(text).replace(/£?\d[\d,]*(?:\.\d+)?(?:k|m|%)?/g, function (n) { return /^(19|20)\d\d$/.test(n) ? n : '<em class="num">' + n + '</em>'; });
  }
  // The same, leaving the name at the front of the sentence plain so a house number is not picked out.
  function goldAfter(text, lead) { return text.indexOf(lead) === 0 ? esc(lead) + gold(text.slice(lead.length)) : gold(text); }
  // A section opens with its title on the left and a short note on the right.
  function secHead(title, note) { return '<div class="sec-head"><h2>' + esc(title) + '</h2>' + (note ? '<span>' + note + '</span>' : '') + '</div>'; }
  // Under Buy, one small switch between the buy list and the contracts.
  function buyBar() {
    const b = (v, label) => '<button type="button" data-goview="' + v + '" class="' + (S.view === v ? 'on' : '') + '">' + label + '</button>';
    return '<div class="subbar">' + b('buy', 'Properties') + b('contracts', 'Contracts') + '</div>';
  }
  function render() {
    if (PULL.drag) { PULL.later = true; return; }
    // A redraw replaces the page, so a slider that had the keyboard is handed it back.
    const act = document.activeElement, held = act && act.dataset && app.contains(act) ? act.dataset.pl : '';
    app.dataset.view = S.view; if (S.R) app.innerHTML = (S.view === 'buy' ? pageHead('Buy', 'What to buy', 'Every live property, underwritten against the contracts it could serve, with the most to pay.', buyBar()) : S.view === 'contracts' ? pageHead('Buy', 'Contracts', 'The public contracts we could lease homes into: where each stands and when it opens.', buyBar()) : '') + {start: startPage, buy: buy, contracts: contracts, property: property, checks: checks}[S.view]();
    if (held) { const again = app.querySelector('[data-pl="' + held + '"]'); if (again) again.focus({preventScroll: true}); }
  }
  app.addEventListener('click', function (e) { const b = e.target.closest('[data-goview]'); if (b) show(b.dataset.goview); });
  function siteRow(id) { return S.R.sites.find(function (s) { return s.site.id === id; }); }
  // Monte Carlo pass rate for the shortlist (passes, or passes at a lower bid), one property at a time in the background.
  let simTimer = null;
  function simQueue() {
    const ctx = {gates: S.data.gates};
    const todo = S.R.sites.filter(function (s) { return s.uw.ok && (passes(s.uw) || (s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8)) && S.simRate[s.site.id] === undefined; });
    S.simBusy = todo.length;
    const next = function () {
      const s = todo.shift();
      if (!s) { S.simBusy = 0; setStatus(); if (S.view === 'buy') render(); return; }
      try { const r = E.simulate(s.uw, ctx, S.evidence[s.site.id] || {}, {}); S.simRate[s.site.id] = r ? r.passRate : null; } catch (err) { S.simRate[s.site.id] = null; }
      S.simBusy = todo.length; setStatus();
      if (S.view === 'buy' && todo.length % 6 === 0) render();
      simTimer = setTimeout(next, 15);
    };
    simTimer = setTimeout(next, 50);
  }
  function simKey(siteId, contractId, ev) { return siteId + '|' + (contractId || '') + '|' + JSON.stringify(ev || {}); }
  function chance(v) { return v == null ? '—' : Math.round(v * 100) + '%'; }

  // Best contract: a partner with homes placed in this town first, then any partner in town, then the higher-priority contract.
  const bestCache = new WeakMap();
  function bestContract(s) {
    if (bestCache.has(s)) return bestCache.get(s);
    const score = function (c) { const p = partnerFor(s, c); return (p && p.calledOff ? 2000 : p ? 1000 : 0) + c.priority.total; };
    const best = s.contracts.slice().sort(function (a, b) { return score(b) - score(a); })[0] || null;
    bestCache.set(s, best);
    return best;
  }
  // A guide far below the area median, or a max bid over twice the guide, needs a tenure check before it is trusted.
  function suspect(u) { return !!u.priceFlag || !!u.noMedian || (u.ceiling != null && u.ceiling > 2 * u.price); }
  // Not ready to recommend: the same gate as Ask Deals and the weekly brief. Anything unchecked or doubtful behind the
  // max bid (the lot page, the guide against sold prices, a guessed bedroom count) keeps a property under Check first.
  function unready(s) { return suspect(s.uw) || (s.site.channel === 'auction' && s.site.checked === false) || !!(s.uw.mix && s.uw.mix.assumed); }
  function live() { return S.R.contracts.filter(function (c) { return c.stage.bucket !== 'other'; }); }
  function cityTown(city) { return /bristol/i.test(city) ? 'Bristol' : /cheltenham/i.test(city) ? 'Cheltenham' : /manchester/i.test(city) ? 'Manchester' : city; }
  function partnerFor(s, c) {
    if (!c) return null;
    const hs = c.req.holders.filter(function (h) { return (h.cities || []).some(function (city) { const t = cityTown(city); return t === s.site.town || (t === 'Manchester' && s.site.region === 'GM'); }); });
    return hs.sort(function (a, b) { return (b.calledOff ? 1 : 0) - (a.calledOff ? 1 : 0); })[0] || null;
  }

  // ---------- Buy list ----------
  const LISTS = {
    pass: ['Pass', function (s) { return matched(s) && passes(s.uw) && !unready(s); }],
    lower: ['Pass at a lower bid', function (s) { return matched(s) && s.uw.verdict.key === 'fail' && s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8; }],
    check: ['Check first', function (s) { return matched(s) && passes(s.uw) && unready(s); }],
    nocontract: ['No contract yet', function (s) { return !matched(s); }],
    all: ['All', function () { return true; }]
  };
  // Every property that can be underwritten. One with no contract on file for its town is kept, under "No contract yet".
  function matched(s) { return s.contracts.length > 0; }
  function pool() { return S.R.sites.filter(function (s) { return s.uw.ok; }); }
  function buy() {
    const all = pool();
    const counts = {};
    Object.keys(LISTS).forEach(function (key) { counts[key] = all.filter(LISTS[key][1]).length; });
    // Open on a list that has properties: an empty "Pass" table as the first thing on the page says nothing.
    if (!S.listChosen && !counts[S.list]) {
      const first = ['pass', 'check', 'lower', 'all'].find(function (key) { return LISTS[key] && counts[key]; });
      if (first && first !== S.list) { S.autoList = first; S.list = first; }
    }
    const auto = !S.listChosen && S.autoList && S.list === S.autoList && !counts.pass ? 'Nothing passes cleanly yet, so this shows ' + LISTS[S.list][0] + '.' : '';
    const q = S.q.toLowerCase();
    const rows = all.filter(LISTS[S.list][1]).filter(function (s) {
      return (!S.town || s.site.town === S.town) && (!q || (s.site.address + ' ' + s.site.town).toLowerCase().indexOf(q) >= 0);
    }).sort(function (a, b) { return ((b.uw.ceiling || 0) / b.uw.price) - ((a.uw.ceiling || 0) / a.uw.price); });
    const towns = Array.from(new Set(all.map(function (s) { return s.site.town; }).filter(Boolean))).sort();
    const lv = live();
    const soon = lv.filter(function (c) { return c.daysLeft != null && c.daysLeft >= 0 && c.daysLeft <= 45; }).length;
    const tile = function (v, l) { return '<div class="tile' + (v === 0 ? ' nil' : '') + '"><b>' + v + '</b><span>' + l + '</span></div>'; };
    let h = '<div class="tiles">' + tile(lv.length, 'live contracts' + (soon ? ', ' + soon + ' closing soon' : '')) + tile(all.length, 'properties checked') + tile(counts.pass, 'pass') + tile(counts.lower, 'pass at a lower bid') + '</div>';
    h += '<div class="ctl">' + Object.keys(LISTS).map(function (key) { return '<button type="button" class="chip' + (S.list === key ? ' on' : '') + '" data-list="' + key + '">' + LISTS[key][0] + ' <b>' + counts[key] + '</b></button>'; }).join('')
      + '<span class="spacer"></span><select data-f="town"><option value="">All towns</option>' + towns.map(function (t) { return '<option' + (S.town === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>'
      + '<input type="search" data-f="q" placeholder="Search" value="' + esc(S.q) + '"><button type="button" class="btn sec" data-csv="1">CSV</button></div>';
    if (auto) h += '<p class="sub" style="margin:-4px 0 8px">' + esc(auto) + '</p>';
    h += noteBar();
    h += '<div class="card scroll"><table><thead><tr><th>Property</th><th class="n">Guide</th><th class="n">Max bid</th><th class="n opt">vs guide</th><th class="n">Yield on cost</th><th class="n" title="Share of 300 simulations in which no hurdle fails at the guide price">Passes in</th><th>For contract</th><th class="opt">Partner</th><th></th></tr></thead><tbody>';
    rows.slice(0, 200).forEach(function (s) {
      const c = bestContract(s), p = partnerFor(s, c), u = s.uw;
      h += '<tr class="click" data-site="' + esc(s.site.id) + '"><td><b>' + esc(s.site.address.split(',')[0]) + '</b><div class="sub">' + esc(s.site.town + ' · ' + homesText(s)) + (u.noMedian && !u.priceFlag ? ' · <span class="bad">no sold-price check</span>' : suspect(u) ? ' · <span class="bad">check tenure</span>' : '') + (s.site.channel === 'auction' && s.site.checked === false ? ' · <span class="bad" title="' + esc(s.site.uncheckedWhy || '') + '">figures not checked on lot page</span>' : '') + (u.mix && u.mix.assumed ? ' · <span class="bad">beds guessed</span>' : '') + (!matched(s) && passes(u) ? ' · <span class="good">numbers pass</span>' : '') + (s.site.edited ? ' · <span class="good">your figures</span>' : '') + '</div></td>'
        + '<td class="n">' + k(u.price) + '</td><td class="n"><b>' + (u.ceiling === undefined ? PEND : k(u.ceiling)) + '</b></td><td class="n opt">' + vsGuide(u) + '</td><td class="n">' + pct(netYield(u)) + '</td><td class="n">' + (S.simRate[s.site.id] !== undefined ? chance(S.simRate[s.site.id]) : (passes(u) || (u.ceiling != null && u.ceiling >= u.price * 0.8) ? PEND : '')) + '</td>'
        + '<td>' + (c ? esc(cut(short(c.req.name), 40)) + ' ' + stageTag(c.stage) : '<span class="faint">No contract on file for ' + esc(s.site.town || 'this town') + '</span>') + '</td><td class="opt">' + (p ? esc(p.name) + (p.calledOff ? ' ✓' : '') : '<span class="faint">—</span>') + '</td>'
        + '<td><button type="button" class="btn sec sm" data-noteadd="' + esc(s.site.id) + '">' + (inNote(s.site.id) ? '✓ Note' : '+ Note') + '</button></td></tr>';
    });
    if (!rows.length) h += '<tr><td colspan="9" class="faint">Nothing here.</td></tr>';
    h += '</tbody></table></div>';
    // No method notes on the page: how the list works is in the Guide.
    return h;
  }
  function csv() {
    const rows = pool().filter(LISTS[S.list][1]);
    const q = function (v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const lines = [['Property', 'Town', 'Homes', 'Guide', 'Max bid', 'Yield on cost', 'Passes in (300 simulations)', 'Result', 'Contract', 'Partner', 'Link'].join(',')].concat(rows.map(function (s) {
      const c = bestContract(s), p = partnerFor(s, c), u = s.uw;
      return [s.site.address, s.site.town, homesText(s), Math.round(u.price), u.ceiling, (netYield(u) * 100).toFixed(1) + '%', S.simRate[s.site.id] != null ? Math.round(S.simRate[s.site.id] * 100) + '%' : '', u.verdict.label, c ? c.req.name : '', p ? p.name : '', s.site.url].map(q).join(',');
    }));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines.join('\n')], {type: 'text/csv'}));
    a.download = 'buy-list-' + S.R.today + '.csv';
    a.click();
  }

  // ---------- Contracts ----------
  function contracts() {
    const all = S.R.contracts;
    const ORDER = ['evidenced', 'active', 'upcoming', 'closed'];
    const NOTE = {evidenced: 'Live, confirmed by an official notice or a partner with homes placed', active: 'Live, not yet confirmed', upcoming: 'Notices and market engagement, not yet open', closed: 'Ended, or no procurement found'};
    if (ORDER.indexOf(S.cf) < 0 && S.cf !== 'all') S.cf = 'all';
    const sortIn = function (a, b) { return (b.evidence.evidenced ? 1 : 0) - (a.evidence.evidenced ? 1 : 0) || a.stage.order - b.stage.order || (+b.fw.value_gbp || 0) - (+a.fw.value_gbp || 0); };
    const n = function (g) { return all.filter(function (c) { return c.group === g; }).length; };
    const chip = function (key, l, cnt) { return '<button type="button" class="chip' + (S.cf === key ? ' on' : '') + '" data-cf="' + key + '">' + l + ' <b>' + cnt + '</b></button>'; };
    const view = function (key, l) { return '<button type="button" class="chip' + (S.cview === key ? ' on' : '') + '" data-cview="' + key + '">' + l + '</button>'; };
    let h = '<div class="ctl">' + view('status', 'Where they stand') + view('forecast', 'Forecast: when they open') + view('analytics', 'Analytics') + '</div>';
    if (S.cview === 'forecast') return h + forecastView();
    if (S.cview === 'analytics') return h + analyticsView();
    h += '<div class="ctl">' + chip('all', 'All', all.length) + ORDER.map(function (g) { return chip(g, E.GROUPS[g], n(g)); }).join('') + '</div>';
    h += '<div class="card scroll"><table><thead><tr><th>Contract</th><th>Stage and evidence</th><th class="n">Value</th><th>Rent</th><th>Term</th><th class="n">Pass</th><th class="opt">Partners</th></tr></thead><tbody>';
    const list = [];
    ORDER.forEach(function (g) {
      if (S.cf !== 'all' && S.cf !== g) return;
      const rows = all.filter(function (c) { return c.group === g; }).sort(sortIn);
      list.push({head: g, count: rows.length});
      if (S.cf === 'all' && S.shut[g]) return;
      rows.forEach(function (c) { list.push(c); });
    });
    list.forEach(function (c) {
      if (c.head) { const shut = S.cf === 'all' && S.shut[c.head]; h += '<tr class="grp click" data-grp="' + c.head + '"><td colspan="7"><span class="caret">' + (shut ? '▸' : '▾') + '</span> <b>' + esc(E.GROUPS[c.head]) + '</b> <span class="sub">' + c.count + ' · ' + esc(NOTE[c.head]) + '</span></td></tr>'; return; }
      const lt = c.fw.lease_terms || {};
      const src = (c.fw.sources || []).find(function (x) { return x && x.url; });
      const placed = c.req.holders.filter(function (x) { return x.calledOff; }).length;
      const good = c.matches.filter(function (m) { return passes(m.uw) && !unready(m); }).length;
      h += '<tr class="click" data-contract="' + esc(c.id) + '"><td><b>' + esc(short(c.req.name)) + '</b>' + (src ? ' <a href="' + esc(src.url) + '" target="_blank" rel="noopener" class="ext">↗</a>' : '') + '<div class="sub">' + esc(c.req.buyer) + '</div></td>'
        + '<td>' + stageTag(c.stage) + (c.stage.deadline ? '<div class="sub">closes ' + esc(day(c.stage.deadline)) + '</div>' : '') + '<div class="sub">' + (c.evidence.evidenced ? '<span class="good">✓</span> ' : '') + esc(c.evidence.label) + '</div></td><td class="n">' + k(+c.fw.value_gbp || null) + '</td>'
        + '<td class="sub" title="' + esc(lt.rent_basis || '') + '">' + esc(plain(lt.rent_basis, 44)) + '</td><td class="sub" title="' + esc(lt.term || '') + '">' + esc(plain(lt.term, 30)) + '</td>'
        + '<td class="n">' + (c.group === 'closed' ? '<span class="faint">—</span>' : good ? '<b class="good">' + good + '</b>' : '0') + '</td><td class="sub opt">' + c.req.holders.length + (placed ? ', ' + placed + ' with homes placed' : '') + '</td></tr>';
      if (S.open === c.id) h += '<tr class="open"><td colspan="7">' + contractDetail(c) + '</td></tr>';
    });
    return h + '</tbody></table></div>';
  }

  // ---------- everything on file for one contract or notice ----------
  // Rows open in place. S.x holds the keys of the open ones, so any number can be open at once.
  function caret(key) { return '<span class="caret">' + (S.x[key] ? '▾' : '▸') + '</span>'; }
  function facts(rows) {
    return '<dl class="facts">' + rows.filter(Boolean).map(function (r) {
      return '<dt>' + esc(r[0]) + '</dt><dd>' + (r[1] ? r[1] : '<span class="faint">' + (r[2] || 'Not published') + '</span>') + '</dd>';
    }).join('') + '</dl>';
  }
  function said(v) { const t = String(v == null ? '' : v).trim(); return t && !/^(not stated|not published|unknown|n\/a|none|tbc|unverified)$/i.test(t) ? esc(nice(t)) : ''; }
  function contractDetail(c) {
    const fw = c.fw || {}, lt = fw.lease_terms || {};
    const f = E.forecastOf(c, S.R.today, S.data.bip);
    const routeMore = fw.route_detail && fw.route_detail !== fw.investor_route ? fw.route_detail : '';
    const lease = [['Route for an owner', said(fw.investor_route) + (routeMore ? '<div class="sub">' + esc(routeMore) + '</div>' : '')], ['How the buyer procures it', said(fw.route)]]
      .concat(E.LEASE_FIELDS.map(function (x) { return [x[1], said(lt[x[0]])]; }))
      .concat([['Accommodation wanted', said(fw.accom_type)]]);
    const conf = {H: 'High', M: 'Medium', L: 'Low'}[fw.confidence] || '';
    const deal = [['Buyer', said(c.req.buyer)], ['Where', said(fw.geography)], ['Status', said(fw.status)],
      ['Stage', esc(c.stage.label) + '<div class="sub">' + esc(c.evidence.label) + '</div>'],
      ['Next opens to us', f ? esc(nice(f.label)) + ' <span class="sub">(' + (f.stated ? 'stated' : 'estimate') + ')</span>' + (f.basis ? '<div class="sub">' + esc(nice(f.basis)) + '</div>' : '') : '', 'No date on file'],
      ['Start', said(fw.start)], ['End', said(fw.end)], ['Extensions', said(fw.extensions)], ['Next window', said(fw.next_window)],
      ['Value', (+fw.value_gbp ? k(+fw.value_gbp) : '') + (said(fw.value_text) ? '<div class="sub">' + said(fw.value_text) + '</div>' : ''), 'Not stated'],
      ['Confidence in this record', conf, 'Not recorded']];
    const top = c.matches.filter(function (m) { return passes(m.uw) && !unready(m); }).slice(0, 5);
    const all = c.req.holders.slice().sort(function (a, b) { return (b.calledOff ? 1 : 0) - (a.calledOff ? 1 : 0) || String(a.name).localeCompare(String(b.name)); });
    const moreKey = 'firms:' + c.id, ps = S.x[moreKey] ? all : all.slice(0, 10);
    const placed = all.filter(function (p) { return p.calledOff; }).length;
    const contacts = (fw.contacts || []).filter(function (p) { return p && (p.name || p.organisation); });
    const notices = E.bipFor(c, S.data.bip);
    const sources = (fw.sources || []).filter(function (x) { return x && x.url; });
    let h = '<div class="detail"><div class="two"><div><h3>Lease and route</h3>' + facts(lease) + '</div><div><h3>Contract</h3>' + facts(deal) + '</div></div>';
    h += '<div class="two"><div><h3>Firms on it <span class="sub">' + (all.length ? all.length + (placed ? ', ' + placed + ' with homes placed' : '') : 'none recorded') + '</span></h3>'
      + (ps.length ? ps.map(function (p) { return '<div class="line"><span>' + esc(p.name) + (p.kind ? '<div class="sub">' + esc(p.kind) + '</div>' : '') + '</span><span class="sub">' + (p.calledOff ? '<b class="good">homes placed</b>' : 'on framework') + '</span></div>'; }).join('')
        : ((fw.suppliers || []).length ? '' : '<p class="faint">No firm is recorded on this contract yet.</p>'))
      + (all.length > 10 ? '<div class="line click" data-x="' + esc(moreKey) + '"><span class="sub">' + (S.x[moreKey] ? 'Show fewer' : 'Show all ' + all.length + ' firms') + '</span></div>' : '')
      + ((fw.suppliers || []).length ? '<p class="sub" style="margin-top:8px"><b>Named in the notices:</b> ' + fw.suppliers.map(esc).join(' · ') + '</p>' : '')
      + '</div><div><h3>Who to call</h3>' + (contacts.length ? contacts.map(function (p) {
        const way = [p.email ? esc(p.email) : '', p.phone ? esc(p.phone) : '', p.url ? '<a href="' + esc(p.url) + '" target="_blank" rel="noopener">contact page ↗</a>' : ''].filter(Boolean).join(' · ');
        return '<div class="line"><span>' + esc(p.name || p.organisation) + '<div class="sub">' + esc([p.organisation, p.role].filter(Boolean).join(' · ')) + '</div></span><span class="sub" style="text-align:right">' + way + '</span></div>';
      }).join('') : '<p class="faint">No contact recorded.</p>')
      + '<h3 style="margin-top:14px">Properties that pass</h3>' + (top.length ? top.map(function (m) {
        return '<div class="line click" data-site="' + esc(m.site.id) + '" data-c="' + esc(c.id) + '"><span>' + esc(m.site.address.split(',')[0]) + ', ' + esc(m.site.town) + '</span><span>' + k(m.uw.price) + ' → max ' + k(m.uw.ceiling) + '</span></div>';
      }).join('') : '<p class="faint">None yet.</p>') + '</div></div>';
    if (notices.length) h += '<h3>Live notices</h3>' + notices.map(function (n) {
      const twin = E.officialFor(n, S.data.official), line = twin ? E.detailLine(twin.detail) : '';
      return '<div class="line"><span>' + esc(n.title) + '<div class="sub">' + esc(n.kind === 'open' ? 'Closes ' + nice(n.deadline) : n.kind === 'pre-market' ? 'Pre-market, ' + nice(n.published) : 'Closed ' + nice(n.deadline)) + (n.value ? ' · ' + k(n.value) : '') + (line ? ' · ' + esc(line) : '') + '</div></span>'
        + '<span class="sub" style="white-space:nowrap"><a href="' + esc(n.url) + '" target="_blank" rel="noopener">BiP ↗</a>' + (twin ? ' · <a href="' + esc(twin.url) + '" target="_blank" rel="noopener">' + esc(twin.source) + ' ↗</a>' : '') + '</span></div>';
    }).join('');
    if (said(fw.notes)) h += '<h3>Notes</h3><p class="sub">' + said(fw.notes) + '</p>';
    if (sources.length) h += '<h3>Sources</h3><p class="sub">' + sources.map(function (x) { return '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + esc(x.title || x.url) + ' ↗</a>' + (x.date ? ' (' + esc(nice(x.date)) + ')' : ''); }).join(' · ') + '</p>';
    return h + '</div>';
  }
  // A list of contracts that each open to the full detail. The prefix keeps keys apart between lists.
  function contractLines(ids, prefix) {
    const rows = ids.map(function (id) { return S.R.contracts.find(function (c) { return c.id === id; }); }).filter(Boolean);
    if (!rows.length) return '<p class="faint">None.</p>';
    return rows.map(function (c) {
      const key = prefix + '|' + c.id;
      return '<div class="line click" data-x="' + esc(key) + '"><span>' + caret(key) + ' <b>' + esc(short(c.req.name)) + '</b><div class="sub">' + esc(c.req.buyer) + '</div></span><span class="sub" style="text-align:right">' + esc(c.stage.label) + ' · ' + esc(c.fw.investor_route || 'Route not recorded')
        + (+c.fw.value_gbp ? ' · ' + k(+c.fw.value_gbp) : '') + '</span></div>' + (S.x[key] ? '<div class="nest">' + contractDetail(c) + '</div>' : '');
    }).join('');
  }
  // Everything the two sources say about one tender notice.
  function noticeDetail(r, key) {
    const d = r.detail || {};
    const when = r.kind === 'open' ? (r.deadline ? 'Open, closes ' + nice(r.deadline) : 'Open for bids') : r.kind === 'pre-market' ? 'Before the tender' + (r.deadline ? ', replies by ' + nice(r.deadline) : '') : r.kind === 'award' ? 'Awarded' : 'Closed ' + nice(r.deadline) + ', award awaited';
    const rows = [['Buyer', esc(r.buyer)], ['Status', esc(when)], ['Published', r.published ? esc(nice(r.published)) : '', 'Not stated'], ['Value', r.value ? k(r.value) : '', 'Not stated'],
      ['Where', esc([r.area, REGION[r.region]].filter(Boolean).join(', '))],
      ['Contract starts', d.starts ? esc(nice(d.starts)) : '', 'Not stated'], ['Contract ends', d.ends ? esc(nice(d.ends)) : '', 'Not stated'],
      ['Length', d.term_years ? d.term_years + (d.term_years === 1 ? ' year' : ' years') + (d.max_term_years && d.max_term_years > d.term_years ? ', up to ' + d.max_term_years + ' with extensions (to ' + esc(nice(d.max_end)) + ')' : '') : '', 'Not stated'],
      ['Extension terms', d.renewal ? esc(d.renewal) + (d.renewal.length >= 160 ? '…' : '') : '', 'Not stated'], ['Award expected', d.award_due ? esc(nice(d.award_due)) : '', 'Not stated'],
      ['Procedure', d.procedure ? esc(d.procedure) : '', 'Not stated'], d.lots ? ['Lots', String(d.lots)] : null,
      ['Suitable for', [d.sme ? 'small firms' : '', d.vcse ? 'charities and social enterprises' : ''].filter(Boolean).join(' and '), 'Not stated'],
      ['Bids go through', d.bid_via ? esc(d.bid_via) : '', 'Not stated'], d.next_tender ? ['Next tender expected', esc(nice(d.next_tender))] : null,
      (r.suppliers || []).length ? ['Won by', r.suppliers.map(function (x) { return esc(E.tidyName(x)); }).join('; ')] : null,
      r.matched && r.matched.length ? ['Listed for the words', esc(r.matched.join(', ')) + (r.in_title === false ? ' <span class="sub">(in the description only)</span>' : '')] : null];
    const links = r.links || [{name: r.source, url: r.url}];
    const summary = r.summary || d.summary || '';
    const c = r.contract_id ? S.R.contracts.find(function (x) { return x.id === r.contract_id; }) : null;
    let h = '<div class="detail"><div class="two"><div><h3>The notice</h3>' + facts(rows.slice(0, 5).concat(rows.slice(15))) + '</div><div><h3>Contract terms in the official notice</h3>'
      + (r.detail ? facts(rows.slice(5, 15)) : '<p class="faint">' + (r.sources === 'bip' ? 'This notice is on BiP Tracker only, so there is no official notice to read terms from yet.' : 'The notice states none.') + '</p>') + '</div></div>';
    if (summary) h += '<h3>What it is for</h3><p class="sub">' + esc(summary) + '</p>';
    if (r.note) h += '<h3>Our note</h3><p class="sub">' + esc(nice(r.note)) + '</p>';
    h += '<p class="sub">' + links.map(function (l) { return '<a href="' + esc(l.url) + '" target="_blank" rel="noopener">Open on ' + esc(l.name === 'BiP' ? 'BiP Tracker' : l.name) + ' ↗</a>'; }).join(' · ') + '</p>';
    if (c) h += '<h3>The contract on our list</h3>' + contractLines([c.id], key);
    return h + '</div>';
  }
  const REGION = {UKD: 'North West', UKK: 'South West', UKG: 'West Midlands', UKM: 'Scotland', UK: 'National'};
  // One series, one colour: the bar shows size, the number beside it says how many.
  function bar(n, max, title) { return '<span class="bar" title="' + esc(title || '') + '"><i style="width:' + (max > 0 ? Math.max(n > 0 ? 3 : 0, Math.round(n / max * 100)) : 0) + '%"></i></span>'; }

  // A list of notices that each open to the full detail.
  function noticeLines(rows, prefix) {
    if (!rows.length) return '<p class="faint">None.</p>';
    return rows.map(function (r) {
      const key = prefix + '|' + (r.bip_id || r.official_id || r.id);
      const when = r.kind === 'award' ? 'Awarded, published ' + nice(r.published) : r.kind === 'open' ? (r.deadline ? 'Closes ' + nice(r.deadline) : 'Open') : 'Pre-market, ' + nice(r.published);
      return '<div class="line click" data-x="' + esc(key) + '"><span>' + caret(key) + ' <b>' + esc(r.title) + '</b><div class="sub">' + esc(r.buyer) + '</div></span><span class="sub" style="text-align:right">' + esc(when) + (r.value ? ' · ' + k(r.value) : '') + '</span></div>'
        + (S.x[key] ? '<div class="nest">' + noticeDetail(r, key) + '</div>' : '');
    }).join('');
  }
  // ---------- Analytics ----------
  // Pictures first: when contracts run and open, how they split, and which firms are on them. Every mark and
  // every row opens the contracts behind it, and every contract opens to the full detail.
  function donut(id, slices, total, centre) {
    const R0 = 54, r0 = 34, C = 60;
    let a = -Math.PI / 2, h = '<svg class="donut" viewBox="0 0 120 120" role="img" aria-label="' + esc(centre) + '">';
    const live = slices.filter(function (x) { return x.count > 0; });
    live.forEach(function (x) {
      const frac = x.count / total, b = a + frac * Math.PI * 2, big = frac > 0.5 ? 1 : 0;
      const p = function (rad, ang) { return (C + rad * Math.cos(ang)).toFixed(2) + ' ' + (C + rad * Math.sin(ang)).toFixed(2); };
      const key = 'an:' + id + ':' + x.key;
      const d = live.length === 1 ? 'M ' + p(R0, a) + ' A ' + R0 + ' ' + R0 + ' 0 1 1 ' + p(R0, a + Math.PI) + ' A ' + R0 + ' ' + R0 + ' 0 1 1 ' + p(R0, a) + ' M ' + p(r0, a) + ' A ' + r0 + ' ' + r0 + ' 0 1 0 ' + p(r0, a + Math.PI) + ' A ' + r0 + ' ' + r0 + ' 0 1 0 ' + p(r0, a) + ' Z'
        : 'M ' + p(R0, a) + ' A ' + R0 + ' ' + R0 + ' 0 ' + big + ' 1 ' + p(R0, b) + ' L ' + p(r0, b) + ' A ' + r0 + ' ' + r0 + ' 0 ' + big + ' 0 ' + p(r0, a) + ' Z';
      h += '<path class="click' + (S.x[key] ? ' on' : '') + '" data-x="' + esc(key) + '" d="' + d + '" fill="var(' + x.color + ')" fill-rule="evenodd"><title>' + esc(x.label + ': ' + x.count + ' of ' + total) + '</title></path>';
      a = b;
    });
    return h + '<text x="60" y="58" text-anchor="middle" class="dn">' + total + '</text><text x="60" y="73" text-anchor="middle" class="dl">' + esc(centre) + '</text></svg>';
  }
  function pie(id, title, sub, slices, centre) {
    const total = slices.reduce(function (t, x) { return t + x.count; }, 0);
    let h = '<div class="pie"><h3>' + esc(title) + '</h3><div class="pie-in">' + donut(id, slices, total, centre) + '<div class="legend">';
    slices.forEach(function (x) {
      const key = 'an:' + id + ':' + x.key;
      h += '<div class="lg click' + (S.x[key] ? ' on' : '') + '" data-x="' + esc(key) + '"><i style="background:var(' + x.color + ')"></i><span>' + esc(x.label) + '</span><b>' + x.count + '</b><em>' + (total ? Math.round(x.count / total * 100) : 0) + '%</em></div>';
    });
    return h + '</div></div>' + (sub ? '<p class="sub">' + esc(sub) + '</p>' : '') + '</div>';
  }
  // The contracts behind each open slice, full width under the charts.
  function behind(id, slices) {
    return slices.map(function (x) {
      const key = 'an:' + id + ':' + x.key;
      return S.x[key] ? '<div class="behind"><h3><i class="sw" style="background:var(' + x.color + ')"></i> ' + esc(x.label) + ' <span class="sub">' + x.count + ' contract' + (x.count === 1 ? '' : 's') + '</span></h3>' + contractLines(x.ids, key) + '</div>' : '';
    }).join('');
  }
  function timeline(book) {
    const y0 = +S.R.today.slice(0, 4) - 1, years = 8, span = years * 12;
    const at = function (isoMonth) { return isoMonth ? ((+isoMonth.slice(0, 4) - y0) * 12 + (+isoMonth.slice(5, 7) - 1)) / span * 100 : null; };
    const clamp = function (v) { return Math.max(0, Math.min(100, v)); };
    const today = at(S.R.today.slice(0, 7)) + (+S.R.today.slice(8, 10) / 30) / span * 100;
    const LABEL = {open: 'Open to us now', upcoming: 'Upcoming', live: 'Live, closed to new entrants', closed: 'Closed or ended'};
    let h = '<div class="tl"><div class="tl-row tl-head"><div class="tl-name"></div><div class="tl-track">';
    for (let i = 0; i < years; i++) h += '<span class="tl-year" style="left:' + (i / years * 100) + '%">' + (y0 + i) + '</span>';
    h += '</div></div>';
    ['open', 'upcoming', 'live', 'closed'].forEach(function (status) {
      const rows = book.rows.filter(function (r) { return r.status === status; })
        .sort(function (a, b) { return (a.start || a.end ? 0 : 1) - (b.start || b.end ? 0 : 1) || String(a.next || a.end || '9').localeCompare(String(b.next || b.end || '9')); });
      if (!rows.length) return;
      h += '<div class="tl-group"><i class="sw s-' + status + '"></i><b>' + LABEL[status] + '</b> <span class="sub">' + rows.length + '</span></div>';
      rows.forEach(function (r) {
        const key = 'tl:' + r.id, a = at(r.start), b = at(r.end), n = at(r.next);
        let bars = '';
        if (a != null || b != null) {
          const from = clamp(a == null ? 0 : a), to = clamp(b == null ? 100 : b);
          if (to > from) bars += '<span class="tl-bar s-' + status + (a == null || a < 0 ? ' no-start' : '') + (b == null || b > 100 ? ' no-end' : '') + '" style="left:' + from.toFixed(2) + '%;width:' + (to - from).toFixed(2) + '%" title="'
            + esc((r.start ? (r.start_exact ? 'From ' : 'From about ') + nice(r.start) : 'Start not on file') + (r.end ? (r.end_exact ? ' to ' : ' to about ') + nice(r.end) : ', no end date on file')) + '"></span>';
          if (b != null && b > 100) bars += '<span class="tl-past">to ' + r.end.slice(0, 4) + ' →</span>';
        } else bars += '<span class="tl-none">No dates on file</span>';
        if (n != null && n >= 0 && n <= 100 && status !== 'closed') bars += '<span class="tl-next" style="left:' + n.toFixed(2) + '%" title="' + esc('Next opens to us: ' + nice(r.next_label) + (r.next_stated ? '' : ' (estimate)')) + '"></span>';
        const c = S.R.contracts.find(function (x) { return x.id === r.id; });
        h += '<div class="tl-row click" data-x="' + esc(key) + '"><div class="tl-name">' + caret(key) + ' <b>' + esc(cut(short(r.name), 40)) + '</b><div class="sub">' + esc(cut(r.buyer, 28)) + ' · ' + (r.firms ? r.firms + ' firm' + (r.firms === 1 ? '' : 's') : 'no firms recorded') + '</div></div>'
          + '<div class="tl-track"><i class="tl-today" style="left:' + today.toFixed(2) + '%"></i>' + bars + '</div></div>'
          + (S.x[key] && c ? '<div class="nest">' + contractDetail(c) + '</div>' : '');
      });
    });
    return h + '</div>';
  }
  function analyticsView() {
    const book = E.contractBook(S.R, S.data.bip);
    const tenders = E.tenderBook(S.R, S.data.bip, S.data.official), st = tenders.stats;
    const tile = function (big, label, sub) { return '<div class="tile"><b>' + big + '</b><span>' + label + '</span>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>'; };
    const count = function (key) { return (book.by_status.filter(function (x) { return x.key === key; })[0] || {count: 0}).count; };
    let h = '<div class="tiles">' + tile(count('open'), 'Open to us now', st.open + ' tender' + (st.open === 1 ? '' : 's') + ' open for bids')
      + tile(count('upcoming'), 'Upcoming', st.pre_market + ' at market engagement')
      + tile(count('live'), 'Live, closed to new', 'reached through the firms on them')
      + tile(count('closed'), 'Closed or ended', '')
      + tile(book.firms.distinct, 'Firms on live contracts', book.firms.on_more_than_one + ' on more than one') + '</div>';
    // 1. When: one bar per contract.
    h += '<div class="card"><h2>When contracts run and when they open <span class="sub">' + book.rows.length + ' contracts · click one for everything on file</span></h2>'
      + '<div class="tl-key"><span><i class="sw s-open"></i>Open to us now</span><span><i class="sw s-upcoming"></i>Upcoming</span><span><i class="sw s-live"></i>Live, closed to new</span><span><i class="sw s-closed"></i>Closed or ended</span>'
      + '<span><i class="tl-next k"></i>Next opens to us</span><span><i class="tl-today k"></i>Today</span></div>'
      + '<div class="scroll">' + timeline(book) + '</div>'
      + '<p class="sub" style="margin:10px 0 0">A bar runs from the contract start to its end. The diamond is when it next opens to us: a stated date where there is one, otherwise an estimate. A bar that fades has no start or end date on file.</p></div>';
    // 2. How they split.
    const C = {open: '--s-open', upcoming: '--s-upcoming', live: '--s-live', closed: '--s-closed'};
    const F = {none: '--s-closed', one: '--f-1', few: '--f-2', some: '--f-3', many: '--f-4'};
    const bySt = book.by_status.map(function (x) { return Object.assign({color: C[x.key]}, x); }), byFirms = book.by_firms.map(function (x) { return Object.assign({color: F[x.key]}, x); });
    h += '<div class="card"><h2>How the contracts split <span class="sub">click a slice or a row to see the contracts in it</span></h2><div class="pies">'
      + pie('status', 'Open, upcoming, live, closed', '', bySt, 'contracts')
      + pie('firms', 'How many firms are on each', 'Live and upcoming contracts. "None recorded" means no firm is on file yet, not that there are none.', byFirms, 'contracts')
      + '</div>' + behind('status', bySt) + behind('firms', byFirms) + '</div>';
    // 3. Which firms.
    const maxF = book.firms.top.length ? book.firms.top[0].contracts : 0;
    h += '<div class="card scroll"><h2>Firms on the most contracts <span class="sub">' + book.firms.distinct + ' firms across live and upcoming contracts</span></h2>'
      + (book.firms.top.length ? '<table><thead><tr><th>Firm</th><th>Contracts</th><th class="n">Homes placed on</th><th>Kind</th></tr></thead><tbody>' + book.firms.top.map(function (f) {
        const key = 'an:firm:' + f.name;
        return '<tr class="click" data-x="' + esc(key) + '"><td>' + caret(key) + ' <b>' + esc(f.name) + '</b></td><td><span class="barcell">' + bar(f.contracts, maxF, f.contracts + ' contracts') + '<b>' + f.contracts + '</b></span></td><td class="n">' + f.homes_placed_on + '</td><td class="sub">' + esc(f.kind) + '</td></tr>'
          + (S.x[key] ? '<tr class="open"><td colspan="4">' + contractLines(f.ids, key) + '</td></tr>' : '');
      }).join('') + '</tbody></table>' : '<p class="faint">No firm is recorded yet.</p>') + '</div>';
    // 4. Route, area and what the lease terms say.
    const group = function (id, title, sub, rows, withValue) {
      const max = rows.reduce(function (m, r) { return Math.max(m, r.count); }, 0);
      return '<div class="scroll"><h3>' + title + '</h3><table><thead><tr><th>' + sub + '</th><th>Contracts</th><th class="n">Live</th><th class="n">Upcoming</th>' + (withValue ? '<th class="n">Stated value</th>' : '') + '</tr></thead><tbody>' + rows.map(function (r) {
        const key = 'an:' + id + ':' + r.label;
        return '<tr class="click" data-x="' + esc(key) + '"><td>' + caret(key) + ' <b>' + esc(r.label) + '</b>' + (r.note ? '<div class="sub">' + esc(r.note) + '</div>' : '') + '</td><td><span class="barcell">' + bar(r.count, max, r.count + ' contracts') + '<b>' + r.count + '</b></span></td><td class="n">' + r.live + '</td><td class="n">' + r.upcoming + '</td>'
          + (withValue ? '<td class="n">' + (r.value ? k(r.value) : '—') + '</td>' : '') + '</tr>' + (S.x[key] ? '<tr class="open"><td colspan="' + (withValue ? 5 : 4) + '">' + contractLines(r.ids, key) + '</td></tr>' : '');
      }).join('') + '</tbody></table></div>';
    };
    h += '<div class="card"><h2>Route in and area</h2><div class="two">' + group('route', 'How an owner gets in', 'Route', book.by_route, true) + group('area', 'By area', 'Area', book.by_area, false) + '</div>'
      + '<p class="sub" style="margin:10px 0 0">A national contract counts in every area it covers, so the area rows add up to more than the total.</p></div>';
    h += '<div class="card scroll"><h2>Lease terms: what is published <span class="sub">of ' + book.current + ' live and upcoming contracts · click a term to read what each contract says</span></h2><table><thead><tr><th>Term</th><th>Contracts that state it</th></tr></thead><tbody>'
      + book.lease_terms.map(function (t) {
        const key = 'an:lease:' + t.key;
        return '<tr class="click" data-x="' + esc(key) + '"><td>' + caret(key) + ' <b>' + esc(t.label) + '</b></td><td><span class="barcell">' + bar(t.count, book.current, t.count + ' of ' + book.current) + '<b>' + t.count + '</b> <span class="sub">of ' + book.current + '</span></span></td></tr>'
          + (S.x[key] ? '<tr class="open"><td colspan="2">' + (t.items.length ? t.items.map(function (it) {
            const ck = key + '|' + it.id, c = S.R.contracts.find(function (x) { return x.id === it.id; });
            return '<div class="line click" data-x="' + esc(ck) + '"><span>' + caret(ck) + ' <b>' + esc(short(it.name)) + '</b><div class="sub">' + esc(it.buyer) + '</div></span><span class="said">' + esc(nice(it.text)) + '</span></div>' + (S.x[ck] && c ? '<div class="nest">' + contractDetail(c) + '</div>' : '');
          }).join('') : '<p class="faint">No contract states it.</p>') + '</td></tr>' : '');
      }).join('') + '</tbody></table></div>';
    h += '<div class="card"><h2>What the contract list says</h2><ul class="says">' + book.takeaways.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
    // 5. The tender notices.
    if (tenders.rows.length) {
      const book2 = tenders;
      h += '<div class="card"><h2>Tenders: what the notices say <span class="sub">BiP Tracker checked ' + esc(nice(book2.checked.bip)) + (book2.checked.official ? ' · official notices checked ' + esc(nice(book2.checked.official)) : '') + '</span></h2>'
          + '<ul class="says">' + st.takeaways.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>'
          + '<div class="two"><div class="scroll"><h3>By region</h3><table><thead><tr><th>Region</th><th class="n">Open</th><th class="n">Stated value</th><th class="n">Before tender</th><th class="n">Awards</th></tr></thead><tbody>'
          + st.by_region.map(function (r) { const key = 'an:tregion:' + r.code; return '<tr class="click" data-x="' + esc(key) + '"><td>' + caret(key) + ' ' + esc(r.region) + '</td><td class="n">' + r.open + '</td><td class="n">' + (r.open_value ? k(r.open_value) : '—') + '</td><td class="n">' + r.pre_market + '</td><td class="n">' + r.awards + '</td></tr>' + (S.x[key] ? '<tr class="open"><td colspan="5">' + noticeLines(book2.rows.filter(function (x) { return x.region === r.code && x.kind !== 'closed'; }), key) + '</td></tr>' : ''); }).join('')
          + '</tbody></table></div><div class="scroll"><h3>Who is winning</h3>' + (st.winners.length ? '<table><thead><tr><th>Supplier</th><th class="n">Awards</th><th class="n">Value</th><th>Buyers</th></tr></thead><tbody>'
          + st.winners.map(function (w) { const key = 'an:winner:' + w.name; return '<tr class="click" data-x="' + esc(key) + '"><td>' + caret(key) + ' ' + esc(w.name) + '</td><td class="n">' + w.awards + '</td><td class="n">' + (w.value ? k(w.value) : '—') + (w.shared ? '<div class="sub">+' + w.shared + ' shared</div>' : '') + '</td><td class="sub">' + esc(w.buyers.slice(0, 2).join(', ')) + (w.buyers.length > 2 ? ' +' + (w.buyers.length - 2) : '') + '</td></tr>' + (S.x[key] ? '<tr class="open"><td colspan="4">' + noticeLines(book2.awards.filter(function (a) { return w.ids.indexOf(a.id) >= 0; }).map(function (a) { return Object.assign({kind: 'award'}, a); }), key) + '</td></tr>' : ''); }).join('')
          + '</tbody></table>' : '<p class="faint">No award notice yet.</p>') + '</div></div>'
          + '<p class="sub" style="margin:10px 0 0">' + st.sources.both + ' notices are on both BiP Tracker and an official service, ' + st.sources.bip_only + ' on BiP Tracker only, ' + st.sources.official_only + ' on an official service only. Values are the totals buyers state, not what one supplier would earn.</p></div>';
    }
    return h;
  }

  // ---------- Forecast ----------
  function forecastView() {
    const buckets = E.forecast(S.R, S.data.bip);
    const book = E.tenderBook(S.R, S.data.bip, S.data.official);
    const st = book.stats;
    const region = {UKD: 'North West', UKK: 'South West', UKG: 'West Midlands', UKM: 'Scotland', UK: 'National'};
    const where = function (n) { return esc(n.area || region[n.region] || '') + (n.area && region[n.region] ? '<div class="sub">' + esc(region[n.region]) + '</div>' : ''); };
    const srcName = function (x) { return x === 'BiP' ? 'BiP' : x === 'Contracts Finder' ? 'Contracts Finder' : 'Find a Tender'; };
    const tile = function (big, label, sub) { return '<div class="tile"><b>' + big + '</b><span>' + label + '</span>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>'; };
    let h = '';
    if (book.rows.length) {
      // The figures first: what is live, where, and who has been winning.
      h += '<div class="tiles">'
        + tile(st.open, 'Open for bids', st.open_value ? k(st.open_value) + ' stated' : '')
        + tile(st.closing_30_days, 'Close within 30 days', st.next_deadline ? 'next ' + esc(nice(st.next_deadline)) : '')
        + tile(st.pre_market, 'Before the tender', 'market engagement')
        + tile(st.awaiting_award, 'Closed, award awaited', '')
        + tile(st.awards, 'Awards, last four months', st.awards_value ? k(st.awards_value) + ' stated' : '')
        + '</div>';
      h += '<p class="sub" style="margin:-6px 0 12px">Click any row to see everything on file for it. The breakdown by region, route and lease terms, and who is winning awards, is under <a href="#" data-cview="analytics">Analytics</a>.</p>';
      // One list from both sources. BiP Tracker gives the row; the official notice adds the line beneath it.
      const when = function (r) { return r.kind === 'open' ? (r.deadline ? 'Closes ' + nice(r.deadline) : 'Open') : r.kind === 'pre-market' ? 'Pre-market, ' + nice(r.published) : 'Closed ' + nice(r.deadline); };
      const whenSub = function (r) { return r.kind === 'open' ? 'Open for bids' : r.kind === 'pre-market' ? 'Before the tender' : 'Watch for the award'; };
      h += '<div class="card scroll"><h2>Tenders and market engagement <span class="sub">' + book.rows.length + ' notices from BiP Tracker and the official services, paired where both carry it</span></h2>'
        + '<table class="book"><thead><tr><th>When</th><th>Notice</th><th>Area</th><th class="n">Value</th><th>Source</th></tr></thead><tbody>'
        + book.rows.map(function (r) {
          const line = E.detailLine(r.detail);
          const why = r.sources === 'official' && r.matched && r.matched.length ? ' · mentions ' + esc(r.matched.slice(0, 2).join(', ')) + (r.in_title ? '' : ' (in the description only)') : '';
          const key = 'tb:' + (r.bip_id || r.official_id);
          return '<tr class="click" data-x="' + esc(key) + '"><td><b>' + esc(when(r)) + '</b><div class="sub">' + whenSub(r) + '</div></td>'
            + '<td>' + caret(key) + ' <b>' + esc(r.title) + '</b>' + (r.on_contract_list ? ' <span class="tag t-list">On our contract list</span>' : '') + '<div class="sub">' + esc(r.buyer) + (r.note ? ' · ' + esc(r.note) : '') + why + '</div>'
            + (line ? '<div class="sub extra">' + esc(line) + '</div>' : '') + '</td>'
            + '<td>' + where(r) + '</td><td class="n">' + (r.value ? k(r.value) : 'Not stated') + '</td>'
            + '<td class="src">' + r.links.map(function (l) { return '<div><a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + srcName(l.name) + ' ↗</a></div>'; }).join('') + '</td></tr>'
            + (S.x[key] ? '<tr class="open"><td colspan="5">' + noticeDetail(r, key) + '</td></tr>' : '');
        }).join('') + '</tbody></table>'
        + '<p class="sub" style="margin:8px 0 0">The second line under a notice comes from the official notice: contract length, extensions, when the award is due and how to bid. A notice found only on an official service is listed for the words it uses, so check it first.</p></div>';
    }
    if (book.awards.length) {
      const shown = book.awards.slice(0, 15);
      const term = function (n) { const d = n.detail || {}; return d.term_years ? d.term_years + (d.term_years === 1 ? ' year' : ' years') + (d.max_term_years && d.max_term_years > d.term_years ? '<div class="sub">up to ' + d.max_term_years + '</div>' : '') : '<span class="faint">—</span>'; };
      h += '<details class="fold"' + (book.awards.some(function (n) { return n.watched; }) ? ' open' : '') + '><summary><span class="ft">Recent awards: who won</span><span class="fs">' + book.awards.length + ' in the last four months · checked ' + esc(nice(book.checked.official)) + '</span></summary><div class="fb scroll">'
        + '<table><thead><tr><th>Published</th><th>Contract</th><th>Won by</th><th>Term</th><th>Area</th><th class="n">Value</th><th></th></tr></thead><tbody>'
        + shown.map(function (n) {
          const key = 'aw:' + n.id;
          return '<tr class="click" data-x="' + esc(key) + '"><td><b>' + esc(nice(n.published)) + '</b>' + (n.watched ? '<div class="sub"><b class="good">One we were watching</b></div>' : '') + '</td><td>' + caret(key) + ' <b>' + esc(n.title) + '</b><div class="sub">' + esc(n.buyer) + '</div></td><td>' + esc((n.suppliers || []).slice(0, 3).map(E.tidyName).join('; ') || 'Not stated') + ((n.suppliers || []).length > 3 ? ' and ' + ((n.suppliers || []).length - 3) + ' more' : '') + '</td><td style="white-space:nowrap">' + term(n) + '</td><td>' + where(n) + '</td><td class="n">' + (n.value ? k(n.value) : 'Not stated') + '</td><td><a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + srcName(n.source) + ' ↗</a></td></tr>'
            + (S.x[key] ? '<tr class="open"><td colspan="7">' + noticeDetail(Object.assign({kind: 'award'}, n), key) + '</td></tr>' : '');
        }).join('') + '</tbody></table>' + (book.awards.length > shown.length ? '<p class="sub">' + (book.awards.length - shown.length) + ' older awards are in the data file.</p>' : '') + '</div></details>';
    }
    h += '<p class="sub" style="margin:0 0 10px">When each live or upcoming contract next opens to us. A live BiP Tracker notice comes first, then a stated window (from a notice or council report); otherwise the re-tender is estimated 6 to 12 months before the contract ends. Estimates are marked.</p>';
    h += '<div class="card scroll"><table><thead><tr><th>When</th><th>Contract</th><th>Basis</th><th class="n">Value</th><th class="n">Pass</th><th>Partners</th></tr></thead><tbody>';
    buckets.forEach(function (b) {
      h += '<tr class="grp"><td colspan="6"><b>' + esc(b.label) + '</b> <span class="sub">' + b.rows.length + '</span></td></tr>';
      b.rows.forEach(function (r) {
        const c = r.contract;
        const src = (c.fw.sources || []).find(function (x) { return x && x.url; });
        const good = c.matches.filter(function (m) { return passes(m.uw) && !unready(m); }).length;
        const placed = c.req.holders.filter(function (x) { return x.calledOff; }).length;
        const key = 'fc:' + c.id;
        h += '<tr class="click" data-x="' + esc(key) + '"><td><b>' + esc(nice(r.label)) + '</b><div class="sub">' + (r.stated ? 'Stated' : (r.when ? 'Estimate' : '')) + '</div></td>'
          + '<td>' + caret(key) + ' <b>' + esc(short(c.req.name)) + '</b>' + (src ? ' <a href="' + esc(src.url) + '" target="_blank" rel="noopener" class="ext">↗</a>' : '') + '<div class="sub">' + esc(c.req.buyer) + '</div></td>'
          + '<td class="sub">' + esc(cut(nice(r.basis), 110)) + '</td><td class="n">' + k(+c.fw.value_gbp || null) + '</td><td class="n">' + (good ? '<b class="good">' + good + '</b>' : '0') + '</td><td class="sub">' + c.req.holders.length + (placed ? ', ' + placed + ' with homes placed' : '') + '</td></tr>'
          + (S.x[key] ? '<tr class="open"><td colspan="6">' + contractDetail(c) + '</td></tr>' : '');
      });
    });
    return h + '</tbody></table></div>';
  }

  // The Monday briefing (scripts/briefing/weekly.mjs): written by Claude from the engine's facts, or facts only.
  // ---------- Home: what the site does and where to go ----------
  function startPage() {
    const all = pool();
    const pass = all.filter(LISTS.pass[1]);
    const fc = E.forecast(S.R, S.data.bip);
    const now = fc[0].rows, soon = fc[1].rows;
    const plural = function (n, one, many) { return n + ' ' + (n === 1 ? one : many); };
    let h = band('Acquisitions', 'Find, price and place homes for public housing contracts',
      'Each property is priced against the contract it could serve and tested against our 14 hurdles.');
    const ICON = {
      buy: '<path d="M4 10.5 12 4l8 6.5V20H4z"/><path d="M9.5 20v-5.5h5V20"/>',
      contracts: '<path d="M7 3.5h7l4 4V20.5H7z"/><path d="M14 3.5v4h4M10 12h5M10 15.5h5"/>',
      property: '<path d="M4 20V9.5L12 4l8 5.5V20"/><path d="M9 20v-6h6v6M4 20h16"/>',
      leads: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
      model: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8h7M8.5 12h2M13.5 12h2M8.5 16h2M13.5 16h2"/>',
      market: '<path d="M4 20V4M4 20h16"/><path d="m7.5 15 3.5-4 3 2.5 4.5-6.5"/>'};
    let step = 0;
    const hub = function (key, title, text, attr, count) {
      step += 1;
      const inner = '<i class="hub-ic"><svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[key] + '</svg></i><small>' + (step === 1 ? 'Start here' : 'Step ' + step) + '</small><b>' + title + '</b><span>' + text + '</span>'
        + '<em>' + (count ? '<i>' + esc(count) + '</i>' : '') + 'Open →</em>';
      const cls = 'hub' + (step === 1 ? ' first' : '');
      return attr.indexOf('href') === 0 ? '<a class="' + cls + '" ' + attr + '>' + inner + '</a>' : '<button type="button" class="' + cls + '" ' + attr + '>' + inner + '</button>';
    };
    h += secHead('Where to go', '<a href="../guide/">How it works →</a>') + '<div class="hubs">'
      + hub('buy', 'What to buy', 'Every property on the market, with the most we could pay for each.', 'data-go="buy"', plural(all.length, 'property', 'properties') + (pass.length ? ' · ' + pass.length + ' ready' : ''))
      + hub('property', 'One property', 'Move the price, rent and loan and watch the result change.', 'data-go="property"')
      + hub('contracts', 'Contracts', 'The public contracts we could lease homes into, now and next.', 'data-go="contracts"', now.length + ' open · ' + soon.length + ' opening soon')
      + hub('leads', 'Leads', 'A map of owners who may have to sell, and what each could fit.', 'href="../index.html#leads"')
      + hub('model', 'Model', 'Test a whole deal or a development against our hurdles.', 'href="../index.html#deal"')
      + hub('market', 'Market', 'Prices, rents and yields by area.', 'href="../index.html#board"')
      + '</div>';
    return h;
  }

  // ---------- Property: inputs on the left, results on the right ----------
  // The sliders are a what-if on this one property. The results follow the pointer; nothing is saved until Keep is pressed.
  // drag: a slider is held, so a redraw asked for by something else (a simulation finishing) waits until it is let go.
  const PULL = {id: null, v: {}, frame: 0, live: null, drag: false, later: false};
  function pullCtx(v) {
    const as = Object.assign({}, S.assumptions);
    ['ltvPct', 'ratePct', 'exitYieldPct', 'holdYears'].forEach(function (key) { if (v[key] != null) as[key] = v[key]; });
    return {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: as};
  }
  function pullSite(site, v) {
    if (v.price == null && v.rentPa == null && v.works == null) return site;
    const x = Object.assign({}, site);
    if (v.price != null) { x.guide = v.price; x.guideBasis = x.guideBasis || 'guide'; }
    if (v.rentPa != null) x.rentPa = v.rentPa;
    if (v.works != null) x.worksTotal = v.works;
    return x;
  }
  // One slider per figure that moves the answer. Each range is built round the saved figure so it sits on a step.
  function pullLevers(u) {
    const a = u.assumptions, homes = Math.max(1, (u.mix && u.mix.units) || 1);
    const span = function (base, step, share) { const n = Math.max(1, Math.floor(base * share / step)); return {min: Math.max(0, base - n * step), max: base + n * step, step: step}; };
    const ps = u.price >= 2e6 ? 10000 : u.price >= 400000 ? 5000 : u.price >= 100000 ? 1000 : 500;
    const rs = u.rent >= 100000 ? 500 : 100;
    const works = (u.costs && u.costs.works && u.costs.works.total) || 0, ws = works >= 100000 ? 1000 : 500, wn = Math.floor(works / ws), wup = Math.max(wn, Math.ceil(20000 * homes / ws));
    const pcShow = function (v) { return (+v).toFixed(2).replace(/\.?0+$/, '') + '%'; };
    return [
      Object.assign({id: 'price', group: 'This property', label: u.priceBasis === 'asking' ? 'Asking price' : 'Price', base: u.price, show: money}, span(u.price, ps, 0.5)),
      Object.assign({id: 'rentPa', group: 'This property', label: 'Rent to us, a year', base: u.rent, show: money}, span(u.rent, rs, 0.4)),
      {id: 'works', group: 'This property', label: 'Works cost', base: works, show: money, min: works - wn * ws, max: works + wup * ws, step: ws},
      {id: 'ltvPct', group: 'Loan and exit', label: 'Loan to value', base: +a.ltvPct, show: pcShow, min: 0, max: 85, step: 1},
      {id: 'ratePct', group: 'Loan and exit', label: 'Interest rate', base: +a.ratePct, show: pcShow, min: 2, max: 12, step: 0.05},
      {id: 'exitYieldPct', group: 'Loan and exit', label: 'Exit yield', base: +a.exitYieldPct, show: pcShow, min: 3, max: 12, step: 0.05},
      {id: 'holdYears', group: 'Loan and exit', label: 'Hold', base: +a.holdYears, show: function (v) { return v + ' year' + (+v === 1 ? '' : 's'); }, min: 1, max: 10, step: 1}
    ].filter(function (l) { return isFinite(l.base) && l.max > l.min; });
  }
  function pullFigs(s, u, ceil) {
    const r = u.run.result, g = u.run.gates, br = E.bridge(u);
    const fails = g.gates.filter(function (x) { return x.status === 'fail'; }).map(function (x) { return x.n; });
    return {ceil: ceil, price: u.price, room: ceil && u.price ? ceil / u.price - 1 : null, allIn: u.allIn, yoc: netYield(u), netCash: br.netCash, coc: br.cashOnCash,
      levered: r.leveredIrr, multiple: r.multiple, cleared: g.cleared, fails: fails, ok: u.verdict.key !== 'fail', wait: unready({uw: u, site: s.site})};
  }
  function pullVerdict(f) {
    const v = f.ok ? (f.wait ? ['wait', '⚠ Numbers pass, figures not ready'] : ['ok', '✓ Passes at ' + k(f.price)]) : ['no', f.fails.length ? '✕ Fails hurdle ' + f.fails.join(', ') : '✕ Fails on lease term'];
    return '<span class="verdict ' + v[0] + '">' + v[1] + '</span>';
  }
  function pullSaid(name, basis, f) {
    return f.ceil ? (f.ceil >= f.price ? name + ': pay up to ' + k(f.ceil) + ' against a ' + basis + ' of ' + k(f.price) + '.' : name + ': worth ' + k(f.ceil) + ' at most, below the ' + basis + ' of ' + k(f.price) + '.') : name + ': no price works on this contract.';
  }
  function pullDelta(now, was, kind, betterUp) {
    if (was == null || now == null || !isFinite(now) || !isFinite(was)) return '<small class="dp-d"></small>';
    const d = now - was, tiny = kind === 'money' ? 0.5 : kind === 'x' ? 0.005 : kind === 'count' ? 0.5 : 0.0005;
    if (Math.abs(d) < tiny) return '<small class="dp-d"></small>';
    const size = Math.abs(d), text = (d > 0 ? '+' : '−') + (kind === 'money' ? money(size) : kind === 'x' ? size.toFixed(2) + 'x' : kind === 'count' ? size : (size * 100).toFixed(1) + ' pts');
    return '<small class="dp-d ' + ((d > 0) === betterUp ? 'up' : 'down') + '">' + text + '</small>';
  }
  function pullOut(f, b) {
    b = b || {};
    const row = function (label, value, d, lead) { return '<div class="dp-row' + (lead ? ' lead' : '') + '"><span>' + label + '</span><b>' + value + '</b>' + d + '</div>'; };
    return row('Max bid', f.ceil ? k(f.ceil) : 'none', pullDelta(f.ceil, b.ceil, 'money', true), true)
      + row('Max bid against the price', f.room == null ? '—' : Math.round(Math.abs(f.room) * 100) + '% ' + (f.room >= 0 ? 'above' : 'below'), pullDelta(f.room, b.room, 'pts', true))
      + row('All-in cost', money(f.allIn), pullDelta(f.allIn, b.allIn, 'money', false))
      + row('Yield on cost', pct(f.yoc), pullDelta(f.yoc, b.yoc, 'pts', true))
      + row('Net cash a year', money(f.netCash), pullDelta(f.netCash, b.netCash, 'money', true))
      + row('Cash on cash', pct(f.coc), pullDelta(f.coc, b.coc, 'pts', true))
      + row('Return after the loan', pct(f.levered), pullDelta(f.levered, b.levered, 'pts', true))
      + row('Equity multiple', f.multiple == null || !isFinite(f.multiple) ? '—' : Number(f.multiple).toFixed(2) + 'x', pullDelta(f.multiple, b.multiple, 'x', true))
      + row('Hurdles passed', f.cleared + ' of 14' + (f.fails.length ? ' · ' + f.fails.length + ' fail' : ''), pullDelta(f.cleared, b.cleared, 'count', true));
  }
  function pullMoved() { return Object.keys(PULL.v).length > 0; }
  // While a slider is being dragged: rerun this one property and swap the sentence, the verdict and the results.
  function pullLive() {
    PULL.frame = 0;
    const st = PULL.live;
    if (!st || S.view !== 'property') return;
    const ctx = pullCtx(PULL.v), u = E.underwrite(pullSite(st.s.site, PULL.v), ctx, st.req, st.ev);
    if (!u.ok) return;
    const f = pullFigs(st.s, u, E.bidCeiling(u.rent, u.assumptions, ctx.gates, Object.assign({}, st.ev), u.deal));
    const set = function (id, html) { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    set('pl-said', goldAfter(pullSaid(st.name, st.basis, f), st.name));
    set('pl-verdict', pullVerdict(f));
    set('pl-out', pullOut(f, st.base));
    st.levers.forEach(function (l) {
      const v = PULL.v[l.id] != null ? PULL.v[l.id] : l.base;
      const out = app.querySelector('[data-plout="' + l.id + '"]'), was = app.querySelector('[data-plwas="' + l.id + '"]');
      if (out) out.textContent = l.show(v);
      if (was) was.textContent = PULL.v[l.id] != null ? 'was ' + l.show(l.base) : '';
    });
    app.querySelectorAll('[data-plreset],[data-plkeep]').forEach(function (b) { b.disabled = !pullMoved(); });
  }
  function property() {
    const list = pool().sort(function (a, b) { return (passes(b.uw) ? 1 : 0) - (passes(a.uw) ? 1 : 0) || (unready(a) ? 1 : 0) - (unready(b) ? 1 : 0) || ((b.uw.ceiling || 0) / b.uw.price) - ((a.uw.ceiling || 0) / a.uw.price); });
    if (!list.length) return '<p class="faint">No properties.</p>';
    let s = S.siteId ? siteRow(S.siteId) : null;
    if (!s || !s.uw.ok) { s = list[0]; S.siteId = s.site.id; }
    if (PULL.id !== s.site.id) { PULL.id = s.site.id; PULL.v = {}; }
    const c = s.contracts.find(function (x) { return x.id === S.contractId; }) || bestContract(s);
    const req = c ? c.req : null;
    const ev = S.evidence[s.site.id] || {};
    // The saved figures first: they set the slider ranges and are what each change is measured from.
    const ctx0 = pullCtx({});
    const u0 = E.underwrite(s.site, ctx0, req, ev);
    if (!u0.ok) return '<p class="faint">' + esc(u0.verdict.why) + '</p>';
    const levers = pullLevers(u0);
    let ctx = ctx0, u = u0;
    if (pullMoved()) { ctx = pullCtx(PULL.v); u = E.underwrite(pullSite(s.site, PULL.v), ctx, req, ev); if (!u.ok) { PULL.v = {}; ctx = ctx0; u = u0; } }
    const moved = pullMoved();
    const r = u.run.result, g = u.run.gates;
    const tg = E.priceTargets(u, ctx, ev);
    const ceil = tg.lines[3].price;
    const alts = E.alternatives(S.R, s.site.id);
    const f = pullFigs(s, u, ceil);
    const base = moved ? pullFigs(s, u0, E.bidCeiling(u0.rent, u0.assumptions, ctx0.gates, Object.assign({}, ev), u0.deal)) : null;
    const parts = s.site.address.split(','), name = (/[a-z]{3}/i.test(parts[0]) || parts.length < 2 ? parts[0] : parts[0] + ',' + parts[1]), basis = u.priceBasis === 'asking' ? 'price' : 'guide';
    PULL.live = {s: s, req: req, ev: ev, name: name, basis: basis, levers: levers, base: base || f};
    let h = band('Property · ' + esc(s.site.town + ' · ' + homesText({uw: u, site: s.site}) + ' · ' + s.site.source),
      '<span id="pl-said">' + goldAfter(pullSaid(name, basis, f), name) + '</span>',
      '<span id="pl-verdict">' + pullVerdict(f) + '</span> ' + esc(s.site.address) + (s.site.url ? ' · <a href="' + esc(s.site.url) + '" target="_blank" rel="noopener">listing ↗</a>' : ''),
      '<label class="band-pick"><span>Property</span><select data-pick="site">' + list.slice(0, 400).map(function (x) { return '<option value="' + esc(x.site.id) + '"' + (x === s ? ' selected' : '') + '>' + esc((passes(x.uw) ? '✓ ' : '✕ ') + x.site.address.split(',').slice(0, 2).join(',') + ' · ' + k(x.uw.price)) + '</option>'; }).join('') + '</select></label>');
    // Left: the inputs. Sliders for the figures, switches for the facts.
    let group = '';
    const sliders = levers.map(function (l) {
      const v = PULL.v[l.id] != null ? PULL.v[l.id] : l.base;
      const head = l.group !== group ? '<h4 class="dp-group">' + esc(group = l.group) + '</h4>' : '';
      return head + '<label class="dp-slide"><span>' + esc(l.label) + '</span><span><small class="dp-was" data-plwas="' + l.id + '">' + (PULL.v[l.id] != null ? 'was ' + esc(l.show(l.base)) : '') + '</small></span><output data-plout="' + l.id + '">' + esc(l.show(v)) + '</output>'
        + '<input type="range" data-pl="' + l.id + '" min="' + l.min + '" max="' + l.max + '" step="' + l.step + '" value="' + v + '" aria-label="' + esc(l.label) + '"></label>';
    }).join('');
    const form = s.site.form;
    const typeSeg = '<div class="pl-toggle"><span>Type</span><div class="subbar">' + [['flat', 'Flat'], ['house', 'House'], ['hmo', 'HMO']].map(function (o) { return '<button type="button" data-plform="' + o[0] + '"' + (form === o[0] ? ' class="on"' : '') + '>' + o[1] + '</button>'; }).join('') + '</div></div>';
    const leaseSw = '<label class="pl-toggle pl-switch"><span>Signed lease of 7+ years on file</span><input type="checkbox" data-ev="term"' + (ev.term ? ' checked' : '') + '><i></i></label>';
    const priced = s.contracts.length > 1 ? '<div class="pl-toggle pl-stack"><span>Priced against</span><div class="pl-chips">' + s.contracts.slice(0, 4).map(function (x) { return '<button type="button" class="chip' + (c && x.id === c.id ? ' on' : '') + '" data-plc="' + esc(x.id) + '" title="' + esc(x.req.name) + '">' + esc(cut(short(x.req.name), 34)) + '</button>'; }).join('') + '</div></div>' : '';
    const inputs = '<section class="card dp-pull"><div class="dp-head"><h2>Inputs</h2><span class="spacer"></span>'
      + '<button type="button" class="btn sec sm" data-plreset="1"' + (moved ? '' : ' disabled') + '>Reset</button><button type="button" class="btn sec sm" data-plkeep="1"' + (moved ? '' : ' disabled') + ' title="Save the price, rent and works cost shown here for this property.">Keep</button></div>'
      + sliders + '<h4 class="dp-group">Facts</h4>' + typeSeg + leaseSw + priced + '</section>';
    // Right: the results, then the contracts this property could serve.
    const altRow = function (x) {
      return '<div class="alt"><div class="line"><span>' + (x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener"><b>' + esc(short(x.name)) + '</b> ↗</a>' : '<b>' + esc(short(x.name)) + '</b>') + '</span>' + stageTag(x.stage) + '</div>'
        + '<div class="sub">Rent: ' + esc(plain(x.rentBasis, 70)) + ' · Term: ' + esc(plain(x.term, 40)) + (x.partners.length ? ' · ' + esc(x.partners[0].name) + (x.partners[0].calledOff ? ' ✓' : '') : '') + '</div></div>';
    };
    const serve = '<section class="card pl-serve"><div class="dp-head"><h2>Contracts it could serve</h2><span class="spacer"></span><span class="sub">' + (alts.length ? alts.length + ' live' : '') + '</span></div>'
      + (alts.length ? alts.slice(0, 4).map(altRow).join('') + (alts.length > 4 ? '<details class="how"><summary>' + (alts.length - 4) + ' more</summary>' + alts.slice(4).map(altRow).join('') + '</details>' : '') : '<p class="faint">None live in this town.</p>') + '</section>';
    h += '<div class="dp-grid pl-grid">' + inputs + '<div class="pl-right"><section class="card dp-live"><div class="dp-head"><h2>Results</h2></div><div id="pl-out">' + pullOut(f, base) + '</div></section>' + serve + '</div></div>';
    h += '<div class="ctl"><span class="spacer"></span>' + '<button type="button" class="btn sec" data-noteadd="' + esc(s.site.id) + '" data-c="' + esc(c ? c.id : '') + '">' + (inNote(s.site.id) ? '✓ In note' : '+ Add to note') + '</button>'
      + '<button type="button" class="btn" data-note="1">Export note' + (S.note.length ? ' (' + S.note.length + ')' : '') + '</button></div>' + noteBar();
    // What to settle before a bid, as one short list.
    const todo = [];
    if (s.site.channel === 'auction' && s.site.checked === false) todo.push('<b>Figures not checked</b> against the auctioneer\'s page. Not recommended until they are.');
    if (u.mix && u.mix.assumed) todo.push('<b>Bedrooms guessed.</b> ' + esc(u.mix.why) + ' Confirm on the listing: the rent and the max bid depend on it.');
    if (u.priceFlag) todo.push('<b>Guide far below local sold prices.</b> Check tenure.');
    else if (u.noMedian) todo.push('<b>No sold prices for this district.</b> Check tenure and comparable sales.');
    else if (ceil != null && ceil > 2 * u.price) todo.push('<b>Max bid is over twice the guide.</b> A guide this low usually means a short lease, shared ownership or a part interest.');
    if (todo.length) h += '<div class="warn todo"><b>Check before bidding</b><ul>' + todo.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul></div>';
    h += secHead('The working', '');
    const br = E.bridge(u);
    const nFail = g.gates.filter(function (x) { return x.status === 'fail'; }).length;
    const withPartner = alts.filter(function (a) { return a.partners.length; }).length;
    const a = u.assumptions;
    const pu = E.purchase(u);
    h += fold('purchase', 'Purchase costs', 'All-in <b>' + money(pu.rows[pu.rows.length - 1].value) + '</b> · ' + esc(pu.country) + ' purchase tax ' + money(u.costs.tax.total),
      pu.rows.map(function (x) { return '<div class="line br-' + (x.kind === 'add' ? 'less' : x.kind === 'start' ? 'sub' : x.kind) + '"><span>' + esc(x.label) + '</span><span>' + money(x.value) + '</span></div>'; }).join('')
      + '<p class="sub" style="margin-top:8px">' + esc(pu.taxNote) + ' Rates as at ' + esc(nice(pu.taxAsAt)) + '; confirm the current tables before exchange. Not tax advice.</p>');
    h += fold('income', 'Income to cash, year 1', 'Net cash <b>' + money(br.netCash) + '</b> a year · ' + pct(br.cashOnCash) + ' cash on cash',
      br.rows.map(function (x) { return '<div class="line br-' + x.kind + '"><span>' + esc(x.label) + '</span><span>' + (x.value < 0 ? '(' + money(-x.value) + ')' : money(x.value)) + '</span></div>'; }).join('')
      + '<div class="line br-note"><span>Operating costs as a share of rent</span><span>' + pct(br.opexRatio) + '</span></div>'
      + '<div class="line br-note"><span>Cash on cash, on ' + money(br.equity) + ' equity</span><span>' + pct(br.cashOnCash) + '</span></div>');
    h += valueFold(s, u);
    h += fold('price', 'Price that works', ceil ? 'Max bid <b>' + k(ceil) + '</b> · ' + Math.round(Math.abs(ceil / u.price - 1) * 100) + '% ' + (ceil >= u.price ? 'above' : 'below') + ' guide' : '<span class="bad">No price works on this rent</span>',
      tg.lines.map(function (l) { return '<div class="line"><span>' + esc(l.label.replace('All 14 hurdles, none failing', 'All 14 hurdles')) + '</span><span>' + (l.price == null ? '—' : k(l.price)) + '</span></div>'; }).join('')
      + '<div class="line"><span>10–12% gross</span><span>' + k(tg.grossBand.low) + '–' + k(tg.grossBand.high) + '</span></div>');
    if (!moved) h += riskFold(s, c, u, ctx, ev, ceil);
    h += fold('hurdles', '14 hurdles', '<span class="good">' + g.cleared + ' pass</span> · <span class="' + (nFail ? 'bad' : '') + '">' + nFail + ' fail</span> · ' + (14 - g.cleared - nFail) + ' open',
      g.gates.map(function (x) {
        const st = x.status === 'pass' ? tag('pass', 'Pass') : x.status === 'fail' ? tag('fail', 'Fail') : tag('amber', x.ratify ? 'IC' : 'Evidence');
        return '<div class="line" title="' + esc(x.valueText + ' · needs ' + x.thresholdText) + '"><span><span class="faint">' + x.n + '</span> ' + esc(x.name) + '<div class="sub">' + esc(cut(String(x.valueText).replace(/,?\s*Not testable yet LTC/, '').replace(/Not testable yet/g, 'n/a'), 60)) + ' · needs ' + esc(cut(x.thresholdText, 60)) + '</div></span>' + st + '</div>';
      }).join('') + '<p class="sub">IC: waiting on IC sign-off. Evidence: needs the signed lease on file.</p>');
    h += ownFold(s, u);
    h += fold('assume', 'Assumptions', a.ownerSharePct + '% of allowance · costs ' + pct(br.opexRatio) + ' of rent · ' + a.ltvPct + '% loan at ' + (+a.ratePct).toFixed(1) + '%', assumptionsForm(a));
    h += fold('cash', 'Cash flow', 'Equity ' + k(r.equity) + ' · exit value ' + k(r.exitValue) + ' after ' + a.holdYears + ' years',
      '<div class="scroll"><table><thead><tr><th>Year</th><th class="n">Rent</th><th class="n">Costs</th><th class="n">NOI</th><th class="n">Interest</th><th class="n">Cash</th><th class="n">Sale</th></tr></thead><tbody>' + r.years.map(function (y) {
        return '<tr><td>' + y.year + '</td><td class="n">' + money(y.rent) + '</td><td class="n">' + money(y.opex) + '</td><td class="n">' + money(y.noi) + '</td><td class="n">' + money(y.interest) + '</td><td class="n">' + money(y.cash) + '</td><td class="n">' + money(y.sale) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="sub">Loan ' + money(r.debt) + '</p>');
    return h;
  }
  function fold(key, title, summary, body) {
    return '<details class="fold" data-fold="' + key + '"' + (S.folds[key] ? ' open' : '') + '><summary><span class="ft">' + esc(title) + '</span><span class="fs">' + summary + '</span></summary><div class="fb">' + body + '</div></details>';
  }
  // ---------- value from comparable sales (engine/valuation-model.js) ----------
  // The sales for one postcode area are loaded the first time a property there is opened, then kept.
  const VAL = {areas: {}, hpi: null, loading: {}};
  function valueData(area) {
    if (VAL.areas[area] || VAL.loading[area]) return VAL.areas[area] || null;
    VAL.loading[area] = true;
    const done = function () { VAL.loading[area] = false; if (S.view === 'property') render(); };
    Promise.all([VAL.hpi ? Promise.resolve(VAL.hpi) : getJson('../data/valuation/hpi.json'), getJson('../data/valuation/index-' + area + '.json')])
      .then(function (v) { VAL.hpi = v[0]; VAL.areas[area] = {rows: window.ValuationModel.expand(v[1]), to: v[1].to}; VAL.areas[area].look = window.ValuationModel.lookups(VAL.areas[area].rows); done(); })
      .catch(function () { VAL.areas[area] = {missing: true}; done(); });
    return null;
  }
  function valueFold(s, u) {
    const VM = window.ValuationModel;
    if (!VM) return '';
    const area = VM.areaOf(s.site.postcode);
    if (!area) return fold('value', 'Value from comparable sales', 'No postcode on the listing', '<p class="sub">A valuation needs the full postcode.</p>');
    if (/^(G|EH|KA|PA|ML|FK|KY|DD|AB|IV|PH|TD|DG|ZE|KW|HS)$/.test(area)) return fold('value', 'Value from comparable sales', 'Not available in Scotland', '<p class="sub">Land Registry sold prices cover England and Wales only. Registers of Scotland data is not on file.</p>');
    const d = valueData(area);
    if (!d) return fold('value', 'Value from comparable sales', 'Loading sales for ' + esc(area) + '…', '<p class="sub">Loading.</p>');
    if (d.missing) return fold('value', 'Value from comparable sales', 'No sales file for ' + esc(area), '<p class="sub">Sales for this postcode area are not in the valuation index yet.</p>');
    const key = 'v|' + s.site.id;
    let v = VAL[key];
    if (!v) { const subj = VM.subjectOf(s.site); v = VAL[key] = VM.value(subj, d.rows, {index: VAL.hpi && VAL.hpi.index, bySector: d.look.bySector, byDistrict: d.look.byDistrict}); v.subject = subj; }
    if (!v.ok) return fold('value', 'Value from comparable sales', esc(v.reason), '<p class="sub">' + esc(v.reason) + '</p>');
    const per = u.mix && u.mix.units > 1 && !u.mix.shared ? u.mix.units : 1;
    const guideVs = u.price > 0 ? u.price / (v.value * per) : null;
    const line = function (l, x) { return '<div class="line"><span>' + l + '</span><span>' + x + '</span></div>'; };
    const typeWord = {D: 'detached house', S: 'semi-detached house', T: 'terraced house', F: 'flat'}[v.subject.type] || 'home, type not stated';
    const head = '<b>' + k(v.value) + '</b> per home · ' + v.confidence + ' confidence' + (guideVs ? ' · guide is ' + Math.round(guideVs * 100) + '% of it' : '');
    const body = line('Value of one ' + typeWord, '<b>' + k(v.value) + '</b> (likely ' + k(v.low) + ' to ' + k(v.high) + ')')
      + (per > 1 ? line('For ' + per + ' homes', k(v.value * per)) : '')
      + (guideVs ? line((u.priceBasis === 'asking' ? 'Asking' : 'Guide') + ' against this value', Math.round(guideVs * 100) + '%') : '')
      + line('Confidence', esc(v.confidence) + ' · ' + v.comparables + ' sales, ' + esc(v.searched) + ', last ' + v.months + ' months')
      + line('Method', esc(v.basis) + ', prices brought to ' + esc(v.asOf) + ' with the local price index')
      + (v.repeat ? line('This home last sold', esc(v.repeat.when) + ' for ' + money(v.repeat.price) + ' (' + money(v.repeat.adjusted) + ' today)') : '')
      + '<p class="sub" style="margin:10px 0 4px">Closest comparables</p><div class="scroll"><table><thead><tr><th>When</th><th>Street</th><th>Type</th><th class="n">Sold</th><th class="n">Today</th></tr></thead><tbody>'
      + v.top.map(function (c) { return '<tr><td>' + esc(c.when) + '</td><td>' + esc(c.street || c.sector) + '</td><td>' + esc(c.type) + '</td><td class="n">' + money(c.price) + '</td><td class="n">' + money(c.adjusted) + '</td></tr>'; }).join('') + '</tbody></table></div>'
      + '<p class="sub">Land Registry standard sales, ' + esc(d.to ? 'to ' + d.to : '') + '. ' + (v.subject.type ? '' : 'The listing does not say what type of home it is, so all types nearby are used. ') + 'Accuracy is measured on the Model checks tab. A guide well below this value usually means a short lease, a part interest or work needed.</p>';
    return fold('value', 'Value from comparable sales', head, body);
  }

  // ---------- model checks (data/backtest.json, rebuilt monthly) ----------
  function checks() {
    const b = S.backtest;
    if (!b) { if (!S.backtestLoading) { S.backtestLoading = true; getJson('../data/backtest.json').then(function (x) { S.backtest = x; render(); }).catch(function () { S.backtest = {missing: true}; render(); }); } return '<p class="faint">Loading the model checks…</p>'; }
    if (b.missing) return '<div class="card"><p>The model checks have not been run yet.</p></div>';
    const v = b.valuation, m = v.overall.model, o = v.overall.old_method, a = b.auctions;
    const pc = function (x) { return x == null ? '—' : x + '%'; };
    const tile = function (val, lab) { return '<div class="tile"><b>' + val + '</b><span>' + lab + '</span></div>'; };
    let h = pageHead('Market', 'Model checks', '') + '<p class="sub">How accurate the figures are, tested against what actually happened. Rebuilt monthly from Land Registry sales; last run ' + esc(b.built) + ', ' + Number(b.sales_used).toLocaleString('en-GB') + ' sales.</p>';
    h += '<div class="card"><h2>1. Valuation accuracy</h2><p class="sub">Every sampled sale from ' + esc(v.test_period) + ' was valued using only sales before it, then compared with the price actually paid.</p>'
      + '<div class="tiles">' + tile(pc(m.median_abs_error_pct), 'typical error (median)') + tile(pc(m.within_10_pct), 'within 10% of the price paid') + tile(pc(m.within_20_pct), 'within 20%') + tile(pc(v.with_own_last_sale && v.with_own_last_sale.median_abs_error_pct), 'typical error where the home sold before') + '</div>'
      + '<div class="scroll"><table><thead><tr><th>Method</th><th class="n">Typical error</th><th class="n">Within 10%</th><th class="n">Within 20%</th><th class="n">Sales tested</th></tr></thead><tbody>'
      + '<tr><td><b>Comparable sales (this model)</b></td><td class="n"><b>' + pc(m.median_abs_error_pct) + '</b></td><td class="n">' + pc(m.within_10_pct) + '</td><td class="n">' + pc(m.within_20_pct) + '</td><td class="n">' + m.n.toLocaleString('en-GB') + '</td></tr>'
      + '<tr><td>District median (the old method)</td><td class="n">' + pc(o.median_abs_error_pct) + '</td><td class="n">' + pc(o.within_10_pct) + '</td><td class="n">' + pc(o.within_20_pct) + '</td><td class="n">' + o.n.toLocaleString('en-GB') + '</td></tr>'
      + '</tbody></table></div>'
      + '<div class="two"><div><p class="sub" style="margin-top:12px"><b>By confidence grade</b> (the grade shown on each Property page)</p><table><tbody>' + Object.keys(v.by_confidence).map(function (g) { const x = v.by_confidence[g]; return '<tr><td>' + esc(g) + '</td><td class="n">' + pc(x.median_abs_error_pct) + ' typical error</td><td class="n">' + pc(x.within_10_pct) + ' within 10%</td></tr>'; }).join('') + '</tbody></table></div>'
      + '<div><p class="sub" style="margin-top:12px"><b>By type of home</b></p><table><tbody>' + Object.keys(v.by_type).map(function (t) { const x = v.by_type[t]; return '<tr><td>' + esc(t) + '</td><td class="n">' + pc(x.median_abs_error_pct) + ' typical error</td><td class="n">' + pc(x.within_10_pct) + ' within 10%</td></tr>'; }).join('') + '</tbody></table></div></div>'
      + '<details class="how" style="margin-top:10px"><summary>By postcode area</summary><table><thead><tr><th>Area</th><th class="n">This model</th><th class="n">Old method</th></tr></thead><tbody>' + Object.keys(v.by_area).sort().map(function (ar) { const x = v.by_area[ar]; return x.model ? '<tr><td>' + esc(ar) + '</td><td class="n">' + pc(x.model.median_abs_error_pct) + '</td><td class="n">' + pc(x.old_method && x.old_method.median_abs_error_pct) + '</td></tr>' : ''; }).join('') + '</tbody></table></details></div>';
    h += '<div class="card"><h2>2. Auctions</h2><p class="sub">' + a.sold_lots + ' lots already sold, compared with their guide and with this model\'s value at the auction month.</p><div class="tiles">'
      + tile(pc(a.hammer_to_guide.median_pct), 'typical hammer price, as a share of guide') + tile(pc(a.hammer_to_guide.above_guide_pct), 'sold above guide')
      + tile(pc(a.hammer_to_valuation.median_pct), 'typical hammer price, as a share of our value') + '</div><p class="sub">' + esc(a.note) + ' So: bid against the expected hammer price, not the guide, and treat a lot\'s value as an upper bound until the legal pack is read.</p></div>';
    const rows = b.history.by_area;
    h += '<div class="card"><h2>3. Past markets: every 3-year hold since 2016</h2><p class="sub">' + esc(b.history.assumption) + '</p><div class="scroll"><table><thead><tr><th>Area</th><th>Homes</th><th class="n">Typical 3-year change</th><th class="n">Worst</th><th>Worst started</th><th class="n">Best</th><th class="n">Holds with a fall</th></tr></thead><tbody>'
      + rows.map(function (x) { return '<tr><td>' + esc(x.area) + '</td><td>' + esc(x.homes) + '</td><td class="n">' + pc(x.median_3yr_change_pct) + '</td><td class="n' + (x.worst_3yr_change_pct < 0 ? ' bad' : '') + '">' + pc(x.worst_3yr_change_pct) + '</td><td>' + esc(x.worst_from) + '</td><td class="n">' + pc(x.best_3yr_change_pct) + '</td><td class="n">' + pc(x.holds_with_a_fall_pct) + '</td></tr>'; }).join('')
      + '</tbody></table></div></div>';
    return h;
  }

  // One property's own figures. Typed here they apply to this property only; the house assumptions stay as they are.
  function ownFold(s, u) {
    const x = S.siteEdits[E.stableKey(s.site)] || {};
    const hmo = (x.form || s.site.form) === 'hmo';
    const inp = function (key, label, cur, step) { return '<label>' + label + '<input type="number" step="' + (step || 'any') + '" min="0" data-own="' + key + '" value="' + esc(x[key] != null ? x[key] : '') + '" placeholder="' + esc(cur) + '"></label>'; };
    const form = x.form || '';
    const body = '<p class="sub">Type in what you know about this property. A blank box keeps the figure shown in grey, which is what the model is using now. These apply to this property only.</p><div class="assume">'
      + inp('price', 'Price £', Math.round(u.price), 500)
      + '<label>Type<select data-own="form"><option value="">' + esc('As listed: ' + (s.site.form === 'unknown' ? 'not recorded' : s.site.form)) + '</option>' + [['flat', 'Flat'], ['house', 'House'], ['hmo', 'HMO']].map(function (o) { return '<option value="' + o[0] + '"' + (form === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>'
      + inp('units', hmo ? 'Lettable rooms' : 'Homes', u.mix.units, 1)
      + (hmo ? '' : inp('beds', 'Bedrooms per home', u.mix.beds, 1))
      + inp('rentPa', 'Rent to us £ a year', Math.round(u.rent), 100)
      + inp('works', 'Works cost £, total', Math.round(u.costs.works.total), 500)
      + '</div><div class="ctl" style="margin-top:8px"><button type="button" class="btn" data-ownapply="1">Apply to this property</button>' + (s.site.edited ? '<button type="button" class="btn sec" data-ownclear="1">Clear my figures</button>' : '') + '</div>'
      + '<p class="sub" style="margin-top:6px" hidden>Saved in this browser. A typed rent is used as it stands; a typed works cost replaces the refurbishment, EPC allowance and contingency.</p>';
    return fold('own', 'This property: your figures', s.site.edited ? 'Typed in: <b>' + esc(s.site.edited.join(', ')) + '</b>' : 'Using the listing and the house assumptions', body);
  }
  // Monte Carlo on one property: chance of passing at the guide, the bid that passes 8 runs in 10, and what drives it.
  function riskFold(s, c, u, ctx, ev, ceil) {
    const key = simKey(s.site.id, c ? c.id : '', ev);
    const r = S.sim[key];
    if (!r) {
      setTimeout(function () {
        if (S.sim[key]) return;
        const run = Object.assign({}, u, {ceiling: ceil});
        try { S.sim[key] = E.simulate(run, ctx, ev, {bid: true}) || {failed: true}; } catch (err) { S.sim[key] = {failed: true}; }
        if (S.view === 'property' && S.siteId === s.site.id) render();
      }, 40);
      return fold('risk', 'How sure is the price', 'Running 300 simulations…', '<p class="sub">Working. This takes a few seconds the first time a property is opened.</p>');
    }
    if (r.failed) return fold('risk', 'How sure is the price', 'Not available', '<p class="sub">The simulation could not run on this property.</p>');
    const o = r.ranges, a = u.assumptions, in10 = Math.round(r.confidence * 10);
    const band = function (b) { return b ? pct(b.p10) + ' / ' + pct(b.p50) + ' / ' + pct(b.p90) : 'not measurable'; };
    const top = r.drivers.filter(function (d) { return d.share >= 0.05; }).slice(0, 3).map(function (d) { return d.label + ' ' + Math.round(d.share * 100) + '%'; }).join(' · ');
    const line = function (l, v) { return '<div class="line"><span>' + l + '</span><span>' + v + '</span></div>'; };
    const sign = function (v, unit) { return (v > 0 ? '+' : '') + v + unit; };
    const head = 'Passes in <b>' + chance(r.passRate) + '</b> of runs at ' + k(u.price) + ' · ' + (r.bid != null ? '<b>' + k(r.bid) + '</b> passes ' + in10 + ' in 10' : '<span class="bad">no price passes ' + in10 + ' in 10</span>');
    const body = line('Chance no hurdle fails at ' + (u.priceBasis === 'asking' ? 'the asking price' : 'the guide') + ' (' + k(u.price) + ')', '<b>' + chance(r.passRate) + '</b> of ' + r.runs + ' runs')
      + line('Bid that passes ' + in10 + ' runs in 10', r.bid != null ? '<b>' + k(r.bid) + '</b>' + (ceil ? ' · base-case max bid ' + k(ceil) : '') : 'no price found')
      + line('Return after the loan: low / middle / high', band(r.levered))
      + line('Yield on cost: low / middle / high', band(r.yieldOnCost))
      + line('What moves the result most', top || 'nothing stands out')
      + '<details class="how" style="margin-top:8px"><summary>Ranges used in each run</summary><div class="fb">'
      + line('Rent to us', sign(o.rentPct[0], '%') + ' to ' + sign(o.rentPct[2], '%') + ' around ' + money(u.rent) + ' a year')
      + line('Voids and bad debt', o.voidPct[0] + '% to ' + o.voidPct[2] + '% of rent, most likely ' + a.voidPct + '%')
      + line('Works cost', sign(o.worksPct[0], '%') + ' to ' + sign(o.worksPct[2], '%') + ' on the allowance')
      + line('Repairs and upkeep', sign(o.upkeepPct[0], '%') + ' to ' + sign(o.upkeepPct[2], '%') + ' on the allowance')
      + line('Exit yield', (a.exitYieldPct + o.exitYieldPts[0]).toFixed(2) + '% to ' + (a.exitYieldPct + o.exitYieldPts[2]).toFixed(2) + '%')
      + line('Interest rate', (a.ratePct + o.ratePts[0]).toFixed(2) + '% to ' + (a.ratePct + o.ratePts[2]).toFixed(2) + '%')
      + line('Bed count', r.bedsVaried ? 'assumed, so one out in ' + Math.round(o.bedsWrong * 100) + '% of runs' : (u.mix.assumed ? 'assumed, not varied for this type' : 'stated, not varied'))
      + '</div></details>'
      + '<p class="sub">Low and high are the 10th and 90th percentile. The ranges are assumptions, not evidence: a confirmed rent is worth more than any number of runs. The simulation cannot see a short lease or a part interest, so a "check tenure" warning still needs the legal pack.</p>';
    return fold('risk', 'How sure is the price', head, body);
  }
  // House-view assumptions, grouped. Each is editable and applies to every property.
  const FIELD_GROUPS = [
    ['Rent', [['ownerSharePct', 'Our share of allowance %']]],
    ['Acquisition', [['legalPct', 'Legal and DD % of price'], ['legalMin', 'Legal minimum £'], ['surveyPerHome', 'Survey £ per home'], ['auctionFee', 'Auction buyer fee £'], ['lcAcqFeePct', 'LC acquisition fee %']]],
    ['Works', [['refurbFlat', 'Refurb £ per flat'], ['refurbHouse', 'Refurb £ per house'], ['refurbHmo', 'Refurb £ per HMO'], ['epcPerHome', 'EPC allowance £ per home'], ['contingencyPct', 'Contingency %']]],
    ['Operating costs, a year', [['voidPct', 'Voids and bad debt %'], ['lcFeePct', 'LC asset fee %'], ['repairsPerHome', 'Repairs £ per home'], ['insurancePerHome', 'Insurance £ per home'], ['compliancePerHome', 'Compliance £ per home'], ['hmoCompliance', 'HMO extra £'], ['serviceChargePerFlat', 'Service charge £ per flat'], ['lifecyclePerHome', 'Lifecycle £ per home'], ['adminPerHome', 'SPV admin £ per home']]],
    ['Debt and exit', [['ltvPct', 'Loan to value %'], ['ratePct', 'Interest %'], ['exitYieldPct', 'Exit yield %'], ['holdYears', 'Hold (years)'], ['saleCostsPct', 'Sale costs %']]]
  ];
  function assumptionsForm(a) {
    return FIELD_GROUPS.map(function (g) {
      return '<p class="sub" style="margin:12px 0 4px"><b>' + esc(g[0]) + '</b></p><div class="assume">' + g[1].map(function (f) { return '<label>' + esc(f[1]) + '<input type="number" step="any" data-as="' + f[0] + '" value="' + esc(+(+a[f[0]]).toFixed(3)) + '"></label>'; }).join('') + '</div>';
    }).join('')
      + '<p class="sub" style="margin-top:8px">House-view defaults to confirm against your own models. Purchase tax is worked out from the country: SDLT in England, LBTT and the 8% Additional Dwelling Supplement in Scotland.</p>'
      + '<div class="ctl" style="margin-top:8px"><button type="button" class="btn" data-apply="1">Apply to all</button><button type="button" class="btn sec" data-reset="1">Reset</button></div>';
  }

  // ---------- note ----------
  function inNote(id) { return S.note.some(function (x) { return x.siteId === id; }); }
  function noteBar() {
    if (!S.note.length) return '';
    return '<div class="notebar"><span>In the note:</span>' + S.note.map(function (x) { const r = siteRow(x.siteId); return '<span class="tag t-stage">' + esc(r ? r.site.address.split(',')[0] : '—') + ' <a href="#" data-notedel="' + esc(x.siteId) + '">✕</a></span>'; }).join(' ') + '<button type="button" class="btn sm" data-note="1">Export note</button></div>';
  }
  function toggleNote(id, cid) {
    if (inNote(id)) S.note = S.note.filter(function (x) { return x.siteId !== id; });
    else if (S.note.length < 3) S.note.push({siteId: id, contractId: cid || null});
    save('note', S.note); render();
  }
  function noteItem(siteId, contractId) {
    const row = siteRow(siteId);
    if (!row || !row.uw.ok) return null;
    const c = row.contracts.find(function (x) { return x.id === contractId; }) || bestContract(row);
    const ctx = {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions};
    const ev = S.evidence[siteId] || {};
    const u = E.underwrite(row.site, ctx, c ? c.req : null, ev);
    if (!u.ok) return null;
    if (u.ceiling === undefined) E.addCeiling(u, ctx, ev);
    const key = simKey(siteId, c ? c.id : '', ev);
    if (!S.sim[key]) { try { S.sim[key] = E.simulate(u, ctx, ev, {bid: true}) || {failed: true}; } catch (err) { S.sim[key] = {failed: true}; } }
    return {sim: S.sim[key].failed ? null : S.sim[key], site: row.site, uw: u, contract: c, partner: partnerFor(row, c), targets: E.priceTargets(u, ctx, ev), alternatives: E.alternatives(S.R, siteId), homes: homesText({uw: u, site: row.site}).replace('*', ' (assumed)')};
  }
  function exportNote() {
    const picks = S.note.length ? S.note : [{siteId: S.siteId, contractId: S.contractId}];
    statusEl.textContent = 'Building the note…';
    setTimeout(function () {
      const items = picks.map(function (x) { return noteItem(x.siteId, x.contractId); }).filter(Boolean);
      setStatus();
      if (!items.length) return;
      const page = window.EngineNote.html(items, {today: S.R.today, gilt: S.data.gates.anchors.gilt, hurdles: S.data.gates.updated, lha: S.data.rents.lha.period});
      const url = URL.createObjectURL(new Blob([page], {type: 'text/html'}));
      if (!window.open(url, '_blank')) { const a = document.createElement('a'); a.href = url; a.download = 'decision-note.html'; a.click(); }
    }, 10);
  }

  // ---------- events ----------
  app.addEventListener('click', function (e) {
    if (e.target.closest('a[target="_blank"]')) return;
    const el = e.target.closest('[data-plreset],[data-plkeep],[data-plform],[data-plc],[data-go],[data-golist],[data-ownapply],[data-ownclear],[data-cview],[data-grp],[data-list],[data-cf],[data-csv],[data-apply],[data-reset],[data-noteadd],[data-notedel],[data-note],[data-site],[data-contract],[data-x]');
    if (!el) return;
    const d = el.dataset;
    if (d.x) { e.preventDefault(); if (S.x[d.x]) delete S.x[d.x]; else S.x[d.x] = true; render(); return; }
    if (d.go) { if (d.cv) S.cview = d.cv; show(d.go); return; }
    if (d.cview) { e.preventDefault(); S.cview = d.cview; render(); return; }
    if (d.goc) { S.cview = 'status'; S.cf = 'all'; S.open = d.contract; show('contracts'); return; }
    if (d.grp) { S.shut[d.grp] = !S.shut[d.grp]; save('shut', S.shut); render(); return; }
    if (d.golist) { e.preventDefault(); S.list = d.golist; S.listChosen = true; show('buy'); return; }
    if (d.plreset) { PULL.v = {}; render(); return; }
    if (d.plc) { S.contractId = d.plc; render(); return; }
    if (d.plkeep || d.plform) {
      const row = siteRow(S.siteId);
      if (!row) return;
      const key = E.stableKey(row.site), next = Object.assign({}, S.siteEdits[key] || {});
      if (d.plform) next.form = d.plform;
      else [['price', 'price'], ['rentPa', 'rentPa'], ['works', 'works']].forEach(function (m) { if (PULL.v[m[0]] != null) { next[m[1]] = PULL.v[m[0]]; delete PULL.v[m[0]]; } });
      S.siteEdits[key] = next; save('site-edits', S.siteEdits);
      rebuild(); render(); return;
    }
    if (d.ownapply || d.ownclear) {
      const row = siteRow(S.siteId);
      if (!row) return;
      const key = E.stableKey(row.site);
      if (d.ownclear) delete S.siteEdits[key];
      else {
        const next = {};
        app.querySelectorAll('[data-own]').forEach(function (i) { if (i.value !== '') next[i.dataset.own] = i.tagName === 'SELECT' ? i.value : Number(i.value); });
        if (Object.keys(next).length) S.siteEdits[key] = next; else delete S.siteEdits[key];
      }
      save('site-edits', S.siteEdits);
      rebuild(); render(); return;
    }
    if (d.list) { S.list = d.list; S.listChosen = true; render(); return; }
    if (d.cf) { S.cf = d.cf; render(); return; }
    if (d.csv) { csv(); return; }
    if (d.apply) { const next = {}; app.querySelectorAll('[data-as]').forEach(function (i) { const v = Number(i.value); if (i.value !== '' && isFinite(v)) next[i.dataset.as] = v; }); S.assumptions = next; save('assumptions', next); rebuild(); render(); return; }
    if (d.reset) { S.assumptions = {}; save('assumptions', {}); rebuild(); render(); return; }
    if (d.noteadd) { e.stopPropagation(); toggleNote(d.noteadd, d.c); return; }
    if (d.notedel) { e.preventDefault(); S.note = S.note.filter(function (x) { return x.siteId !== d.notedel; }); save('note', S.note); render(); return; }
    if (d.note) { exportNote(); return; }
    if (d.site) { S.siteId = d.site; S.contractId = d.c || null; show('property'); return; }
    if (d.contract) { S.open = S.open === d.contract ? null : d.contract; render(); }
  });
  app.addEventListener('change', function (e) {
    const t = e.target;
    if (t.dataset.f === 'town') { S.town = t.value; render(); return; }
    if (t.dataset.pick === 'site') { S.siteId = t.value; S.contractId = null; render(); return; }
    // A slider let go: redraw the whole page on the new figures.
    if (t.dataset.pl) { PULL.drag = false; PULL.later = false; render(); return; }
    if (t.dataset.ev) {
      const ev = S.evidence[S.siteId] || (S.evidence[S.siteId] = {});
      ev[t.dataset.ev] = t.checked; save('evidence', S.evidence);
      const row = siteRow(S.siteId);
      if (row) Object.assign(row.uw, E.underwrite(row.site, {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions}, null, ev));
      render();
    }
  });
  // Remember which sections each viewer keeps open.
  app.addEventListener('toggle', function (e) {
    const d = e.target;
    if (!d.dataset || !d.dataset.fold) return;
    S.folds[d.dataset.fold] = d.open; save('folds', S.folds);
  }, true);
  let qTimer = null;
  app.addEventListener('input', function (e) {
    if (e.target.dataset.pl && PULL.live) {
      const l = PULL.live.levers.find(function (x) { return x.id === e.target.dataset.pl; }), v = Number(e.target.value);
      if (!l || !isFinite(v)) return;
      PULL.drag = true;
      if (Math.abs(v - l.base) < l.step / 1000) delete PULL.v[l.id]; else PULL.v[l.id] = v;
      if (!PULL.frame) PULL.frame = requestAnimationFrame(pullLive);
      return;
    }
    if (e.target.dataset.f !== 'q') return;
    clearTimeout(qTimer);
    const v = e.target.value;
    qTimer = setTimeout(function () { S.q = v; render(); const i = app.querySelector('[data-f="q"]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250);
  });

  // A slider dragged away and back fires no change event: release it here so the page can redraw again.
  window.addEventListener('pointerup', function () { if (PULL.drag) setTimeout(function () { if (PULL.drag) { PULL.drag = false; PULL.later = false; render(); } }, 0); });

  start();
})();
