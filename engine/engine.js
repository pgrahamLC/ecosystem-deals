/* Acquisitions UI: Buy list, Contracts, Property. Figures come from EngineModel. */
(function () {
  'use strict';
  const E = window.EngineModel;
  const PARTNERS_SITE = 'https://pgraham974.github.io/ecosystem-partners/';
  const app = document.getElementById('app');
  const statusEl = document.getElementById('status');
  const S = {view: 'start', cview: 'status', data: null, R: null, sources: {}, list: 'pass', town: '', q: '', cf: 'all', open: null, siteId: null, contractId: null, ceil: {done: 0, total: 0}, sim: {}, simRate: {}, simBusy: 0};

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
      show((location.hash.replace('#', '') || 'start').split('/')[0]);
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
    const busy = S.ceil.done < S.ceil.total || S.simBusy ? ' · updating figures…' : '';
    statusEl.textContent = 'Updated ' + day(String(S.data.lots.updated_at || '').slice(0, 10)) + busy;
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
  function pageHead(kicker, title, line) {
    return '<p class="bd-kicker">' + esc(kicker) + '</p><h1 class="page">' + esc(title) + '</h1>' + (line ? '<p class="sub lede">' + esc(line) + '</p>' : '');
  }
  // Under Buy, one small switch between the buy list and the contracts.
  function buyBar() {
    const b = (v, label) => '<button type="button" data-goview="' + v + '" class="' + (S.view === v ? 'on' : '') + '">' + label + '</button>';
    return '<div class="subbar">' + b('buy', 'Properties') + b('contracts', 'Contracts') + '</div>';
  }
  function render() { if (S.R) app.innerHTML = (S.view === 'buy' ? pageHead('Buy', 'What to buy', 'Every live property, underwritten against the contracts it could serve, with the most to pay.') + buyBar() : S.view === 'contracts' ? pageHead('Buy', 'Contracts', 'The public contracts we could lease homes into: where each stands and when it opens.') + buyBar() : '') + {start: startPage, buy: buy, contracts: contracts, property: property, checks: checks}[S.view](); }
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
    const tile = function (v, l) { return '<div class="tile"><b>' + v + '</b><span>' + l + '</span></div>'; };
    let h = '<div class="tiles">' + tile(lv.length, 'live contracts' + (soon ? ', ' + soon + ' closing soon' : '')) + tile(all.length, 'properties checked') + tile(counts.pass, 'pass') + tile(counts.lower, 'pass at a lower bid') + '</div>';
    h += '<div class="ctl">' + Object.keys(LISTS).map(function (key) { return '<button type="button" class="chip' + (S.list === key ? ' on' : '') + '" data-list="' + key + '">' + LISTS[key][0] + ' <b>' + counts[key] + '</b></button>'; }).join('')
      + '<span class="spacer"></span><select data-f="town"><option value="">All towns</option>' + towns.map(function (t) { return '<option' + (S.town === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select>'
      + '<input type="search" data-f="q" placeholder="Search" value="' + esc(S.q) + '"><button type="button" class="btn sec" data-csv="1">CSV</button></div>';
    if (auto) h += '<p class="sub" style="margin:-4px 0 8px">' + esc(auto) + '</p>';
    h += noteBar();
    h += '<div class="card scroll"><table><thead><tr><th>Property</th><th class="n">Guide</th><th class="n">Max bid</th><th class="n">vs guide</th><th class="n">Yield on cost</th><th class="n" title="Share of 300 simulations in which no hurdle fails at the guide price">Passes in</th><th>For contract</th><th>Partner</th><th></th></tr></thead><tbody>';
    rows.slice(0, 200).forEach(function (s) {
      const c = bestContract(s), p = partnerFor(s, c), u = s.uw;
      h += '<tr class="click" data-site="' + esc(s.site.id) + '"><td><b>' + esc(s.site.address.split(',')[0]) + '</b><div class="sub">' + esc(s.site.town + ' · ' + homesText(s)) + (u.noMedian && !u.priceFlag ? ' · <span class="bad">no sold-price check</span>' : suspect(u) ? ' · <span class="bad">check tenure</span>' : '') + (s.site.channel === 'auction' && s.site.checked === false ? ' · <span class="bad" title="' + esc(s.site.uncheckedWhy || '') + '">figures not checked on lot page</span>' : '') + (u.mix && u.mix.assumed ? ' · <span class="bad">beds guessed</span>' : '') + (!matched(s) && passes(u) ? ' · <span class="good">numbers pass</span>' : '') + (s.site.edited ? ' · <span class="good">your figures</span>' : '') + '</div></td>'
        + '<td class="n">' + k(u.price) + '</td><td class="n"><b>' + (u.ceiling === undefined ? '…' : k(u.ceiling)) + '</b></td><td class="n">' + vsGuide(u) + '</td><td class="n">' + pct(netYield(u)) + '</td><td class="n">' + (S.simRate[s.site.id] !== undefined ? chance(S.simRate[s.site.id]) : (passes(u) || (u.ceiling != null && u.ceiling >= u.price * 0.8) ? '…' : '')) + '</td>'
        + '<td>' + (c ? esc(cut(short(c.req.name), 40)) + ' ' + stageTag(c.stage) : '<span class="faint">No contract on file for ' + esc(s.site.town || 'this town') + '</span>') + '</td><td>' + (p ? esc(p.name) + (p.calledOff ? ' ✓' : '') : '<span class="faint">—</span>') + '</td>'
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
    let h = '<div class="ctl">' + view('status', 'Where they stand') + view('forecast', 'Forecast: when they open') + '</div>';
    if (S.cview === 'forecast') return h + forecastView();
    h += '<div class="ctl">' + chip('all', 'All', all.length) + ORDER.map(function (g) { return chip(g, E.GROUPS[g], n(g)); }).join('') + '</div>';
    h += '<div class="card scroll"><table><thead><tr><th>Contract</th><th>Stage and evidence</th><th class="n">Value</th><th>Rent</th><th>Term</th><th class="n">Pass</th><th>Partners</th></tr></thead><tbody>';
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
        + '<td class="n">' + (c.group === 'closed' ? '<span class="faint">—</span>' : good ? '<b class="good">' + good + '</b>' : '0') + '</td><td class="sub">' + c.req.holders.length + (placed ? ', ' + placed + ' with homes placed' : '') + '</td></tr>';
      if (S.open === c.id) {
        const top = c.matches.filter(function (m) { return passes(m.uw) && !unready(m); }).slice(0, 5);
        const ps = c.req.holders.slice().sort(function (a, b) { return (b.calledOff ? 1 : 0) - (a.calledOff ? 1 : 0); }).slice(0, 8);
        h += '<tr class="open"><td colspan="7"><div class="two"><div><h3>Properties that pass</h3>' + (top.length ? top.map(function (m) {
          return '<div class="line click" data-site="' + esc(m.site.id) + '" data-c="' + esc(c.id) + '"><span>' + esc(m.site.address.split(',')[0]) + ', ' + esc(m.site.town) + '</span><span>' + k(m.uw.price) + ' → max ' + k(m.uw.ceiling) + '</span></div>';
        }).join('') : '<p class="faint">None yet.</p>') + '</div><div><h3>Who to call</h3>' + (ps.length ? ps.map(function (p) { return '<div class="line"><span>' + esc(p.name) + '</span><span class="sub">' + (p.calledOff ? 'homes placed' : 'on framework') + '</span></div>'; }).join('') : '<p class="faint">No partner recorded.</p>')
          + '<p class="sub" style="margin-top:8px">Wants: ' + esc(cut(c.fw.accom_type || 'Unknown', 160)) + '</p></div></div></td></tr>';
      }
    });
    return h + '</tbody></table></div>';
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
      h += '<div class="card"><h2>What the tender data says <span class="sub">BiP Tracker checked ' + esc(nice(book.checked.bip)) + (book.checked.official ? ' · official notices checked ' + esc(nice(book.checked.official)) : '') + '</span></h2>'
        + '<ul class="says">' + st.takeaways.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>'
        + '<div class="two"><div class="scroll"><h3>By region</h3><table><thead><tr><th>Region</th><th class="n">Open</th><th class="n">Stated value</th><th class="n">Before tender</th><th class="n">Awards</th></tr></thead><tbody>'
        + st.by_region.map(function (r) { return '<tr><td>' + esc(r.region) + '</td><td class="n">' + r.open + '</td><td class="n">' + (r.open_value ? k(r.open_value) : '—') + '</td><td class="n">' + r.pre_market + '</td><td class="n">' + r.awards + '</td></tr>'; }).join('')
        + '</tbody></table></div><div class="scroll"><h3>Who is winning</h3>' + (st.winners.length ? '<table><thead><tr><th>Supplier</th><th class="n">Awards</th><th class="n">Value</th><th>Buyers</th></tr></thead><tbody>'
        + st.winners.map(function (w) { return '<tr><td>' + esc(w.name) + '</td><td class="n">' + w.awards + '</td><td class="n">' + (w.value ? k(w.value) : '—') + (w.shared ? '<div class="sub">+' + w.shared + ' shared</div>' : '') + '</td><td class="sub">' + esc(w.buyers.slice(0, 2).join(', ')) + (w.buyers.length > 2 ? ' +' + (w.buyers.length - 2) : '') + '</td></tr>'; }).join('')
        + '</tbody></table>' : '<p class="faint">No award notice yet.</p>') + '</div></div>'
        + '<p class="sub" style="margin:10px 0 0">' + st.sources.both + ' notices are on both BiP Tracker and an official service, ' + st.sources.bip_only + ' on BiP Tracker only, ' + st.sources.official_only + ' on an official service only. Values are the totals buyers state, not what one supplier would earn.</p></div>';
      // One list from both sources. BiP Tracker gives the row; the official notice adds the line beneath it.
      const when = function (r) { return r.kind === 'open' ? (r.deadline ? 'Closes ' + nice(r.deadline) : 'Open') : r.kind === 'pre-market' ? 'Pre-market, ' + nice(r.published) : 'Closed ' + nice(r.deadline); };
      const whenSub = function (r) { return r.kind === 'open' ? 'Open for bids' : r.kind === 'pre-market' ? 'Before the tender' : 'Watch for the award'; };
      h += '<div class="card scroll"><h2>Tenders and market engagement <span class="sub">' + book.rows.length + ' notices from BiP Tracker and the official services, paired where both carry it</span></h2>'
        + '<table class="book"><thead><tr><th>When</th><th>Notice</th><th>Area</th><th class="n">Value</th><th>Source</th></tr></thead><tbody>'
        + book.rows.map(function (r) {
          const line = E.detailLine(r.detail);
          const why = r.sources === 'official' && r.matched && r.matched.length ? ' · mentions ' + esc(r.matched.slice(0, 2).join(', ')) + (r.in_title ? '' : ' (in the description only)') : '';
          return '<tr><td><b>' + esc(when(r)) + '</b><div class="sub">' + whenSub(r) + '</div></td>'
            + '<td><b>' + esc(r.title) + '</b>' + (r.on_contract_list ? ' <span class="tag t-list">On our contract list</span>' : '') + '<div class="sub">' + esc(r.buyer) + (r.note ? ' · ' + esc(r.note) : '') + why + '</div>'
            + (line ? '<div class="sub extra">' + esc(line) + '</div>' : '') + '</td>'
            + '<td>' + where(r) + '</td><td class="n">' + (r.value ? k(r.value) : 'Not stated') + '</td>'
            + '<td class="src">' + r.links.map(function (l) { return '<div><a href="' + esc(l.url) + '" target="_blank" rel="noopener">' + srcName(l.name) + ' ↗</a></div>'; }).join('') + '</td></tr>';
        }).join('') + '</tbody></table>'
        + '<p class="sub" style="margin:8px 0 0">The second line under a notice comes from the official notice: contract length, extensions, when the award is due and how to bid. A notice found only on an official service is listed for the words it uses, so check it first.</p></div>';
    }
    if (book.awards.length) {
      const shown = book.awards.slice(0, 15);
      const term = function (n) { const d = n.detail || {}; return d.term_years ? d.term_years + (d.term_years === 1 ? ' year' : ' years') + (d.max_term_years && d.max_term_years > d.term_years ? '<div class="sub">up to ' + d.max_term_years + '</div>' : '') : '<span class="faint">—</span>'; };
      h += '<details class="fold"' + (book.awards.some(function (n) { return n.watched; }) ? ' open' : '') + '><summary><span class="ft">Recent awards: who won</span><span class="fs">' + book.awards.length + ' in the last four months · checked ' + esc(nice(book.checked.official)) + '</span></summary><div class="fb scroll">'
        + '<table><thead><tr><th>Published</th><th>Contract</th><th>Won by</th><th>Term</th><th>Area</th><th class="n">Value</th><th></th></tr></thead><tbody>'
        + shown.map(function (n) {
          return '<tr><td><b>' + esc(nice(n.published)) + '</b>' + (n.watched ? '<div class="sub"><b class="good">One we were watching</b></div>' : '') + '</td><td><b>' + esc(n.title) + '</b><div class="sub">' + esc(n.buyer) + '</div></td><td>' + esc((n.suppliers || []).slice(0, 3).map(E.tidyName).join('; ') || 'Not stated') + ((n.suppliers || []).length > 3 ? ' and ' + ((n.suppliers || []).length - 3) + ' more' : '') + '</td><td style="white-space:nowrap">' + term(n) + '</td><td>' + where(n) + '</td><td class="n">' + (n.value ? k(n.value) : 'Not stated') + '</td><td><a href="' + esc(n.url) + '" target="_blank" rel="noopener">' + srcName(n.source) + ' ↗</a></td></tr>';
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
        h += '<tr class="click" data-contract="' + esc(c.id) + '" data-goc="1"><td><b>' + esc(nice(r.label)) + '</b><div class="sub">' + (r.stated ? 'Stated' : (r.when ? 'Estimate' : '')) + '</div></td>'
          + '<td><b>' + esc(short(c.req.name)) + '</b>' + (src ? ' <a href="' + esc(src.url) + '" target="_blank" rel="noopener" class="ext">↗</a>' : '') + '<div class="sub">' + esc(c.req.buyer) + '</div></td>'
          + '<td class="sub">' + esc(cut(nice(r.basis), 110)) + '</td><td class="n">' + k(+c.fw.value_gbp || null) + '</td><td class="n">' + (good ? '<b class="good">' + good + '</b>' : '0') + '</td><td class="sub">' + c.req.holders.length + (placed ? ', ' + placed + ' with homes placed' : '') + '</td></tr>';
      });
    });
    return h + '</tbody></table></div>';
  }

  // The Monday briefing (scripts/briefing/weekly.mjs): written by Claude from the engine's facts, or facts only.
  function briefCard() {
    const b = S.briefing;
    if (!b || !b.headline) return '';
    const age = Math.round((Date.parse(S.R.today + 'T00:00:00Z') - Date.parse(String(b.generated) + 'T00:00:00Z')) / 86400000);
    return '<div class="card brief"><div class="brief-k">This week · ' + esc(b.generated) + (age > 8 ? ' · <span class="bad">' + age + ' days old</span>' : '') + '</div>'
      + '<h2>' + esc(b.headline) + '</h2>'
      + (b.points && b.points.length ? '<ul>' + b.points.map(function (p) { return '<li>' + esc(p) + '</li>'; }).join('') + '</ul>' : '')
      + (b.action ? '<p class="brief-a"><b>Do this week:</b> ' + esc(b.action) + '</p>' : '')
      + '</div>';
  }

  // ---------- Start: who uses this, for what ----------
  function startPage() {
    const lv = live();
    const all = pool();
    const pass = all.filter(LISTS.pass[1]);
    const lower = all.filter(LISTS.lower[1]);
    const fc = E.forecast(S.R, S.data.bip);
    const now = fc[0].rows, soon = fc[1].rows;
    const closing = lv.filter(function (c) { return c.daysLeft != null && c.daysLeft >= 0 && c.daysLeft <= 45; });
    const top = pass.slice().sort(function (a, b) { return ((b.uw.ceiling || 0) / b.uw.price) - ((a.uw.ceiling || 0) / a.uw.price); }).slice(0, 3);
    const tile = function (v, l) { return '<div class="tile"><b>' + v + '</b><span>' + l + '</span></div>'; };
    let h = pageHead('Home', 'This week', 'What is ready to buy, what needs checking, and which contracts open or close soon.');
    h += '<div class="tiles">' + tile(pass.length, 'properties pass our hurdles') + tile(all.filter(LISTS.check[1]).length, 'pass, but check first') + tile(lower.length, 'pass at a lower bid') + tile(now.length, 'contracts open now' + (closing.length ? ', ' + closing.length + ' closing in 45 days' : '')) + tile(soon.length, 'contracts opening in the next 6 months') + '</div>';
    h += briefCard();
    const loose = all.filter(function (s) { return !matched(s) && passes(s.uw); });
    if (loose.length) h += '<p class="sub"><a href="#" data-golist="nocontract"><b>' + loose.length + ' more</b> clear the numbers in towns with no contract on file</a>: ' + esc(Array.from(new Set(loose.map(function (s) { return s.site.town; }))).join(', ')) + '.</p>';
    h += '<div class="two"><div class="card"><h2>This month</h2>'
      + (top.length ? top.map(function (s) { const c = bestContract(s); return '<div class="line click" data-site="' + esc(s.site.id) + '"><span><b>' + esc(s.site.address.split(',')[0]) + '</b>, ' + esc(s.site.town) + '<div class="sub">' + esc(c ? short(c.req.name) : '') + '</div></span><span>' + k(s.uw.price) + ' → max ' + k(s.uw.ceiling) + '</span></div>'; }).join('') : '<p class="faint">No property passes yet.</p>')
      + '</div><div class="card"><h2>Closing and opening soon</h2>'
      + now.concat(soon).slice(0, 6).map(function (r) { return '<div class="line click" data-contract="' + esc(r.contract.id) + '" data-goc="1"><span><b>' + esc(cut(short(r.contract.req.name), 52)) + '</b><div class="sub">' + esc(r.contract.req.buyer) + '</div></span><span class="sub">' + esc(nice(r.label)) + '</span></div>'; }).join('')
      + '</div></div>';
    h += '<div class="shortcuts"><span class="sub">Go to:</span>'
      + '<button type="button" class="chip" data-go="buy">What to buy and the max bid</button>'
      + '<button type="button" class="chip" data-go="contracts">Contracts, now and next</button>'
      + '<button type="button" class="chip" data-go="property">A property and its IC note</button>'
      + '<a class="chip" href="../index.html#leads">Who has to sell</a>'
      + '<a class="chip" href="../index.html#board">Market by area</a></div>';
    // Assumptions and exclusions are explained in the Guide, not under every page.
    return h;
  }

  // ---------- Property ----------
  function property() {
    const list = pool().sort(function (a, b) { return (passes(b.uw) ? 1 : 0) - (passes(a.uw) ? 1 : 0) || (unready(a) ? 1 : 0) - (unready(b) ? 1 : 0) || ((b.uw.ceiling || 0) / b.uw.price) - ((a.uw.ceiling || 0) / a.uw.price); });
    if (!list.length) return '<p class="faint">No properties.</p>';
    let s = S.siteId ? siteRow(S.siteId) : null;
    if (!s || !s.uw.ok) { s = list[0]; S.siteId = s.site.id; }
    const c = s.contracts.find(function (x) { return x.id === S.contractId; }) || bestContract(s);
    const ctx = {gates: S.data.gates, rents: S.data.rents, prices: S.data.prices, assumptions: S.assumptions};
    const ev = S.evidence[s.site.id] || {};
    const u = E.underwrite(s.site, ctx, c ? c.req : null, ev);
    if (!u.ok) return '<p class="faint">' + esc(u.verdict.why) + '</p>';
    const r = u.run.result, g = u.run.gates;
    const tg = E.priceTargets(u, ctx, ev);
    const ceil = tg.lines[3].price;
    const alts = E.alternatives(S.R, s.site.id);
    const fails = g.gates.filter(function (x) { return x.status === 'fail'; }).map(function (x) { return x.n; });
    let h = '<div class="ctl"><select data-pick="site">' + list.slice(0, 400).map(function (x) { return '<option value="' + esc(x.site.id) + '"' + (x === s ? ' selected' : '') + '>' + esc((passes(x.uw) ? '✓ ' : '✕ ') + x.site.address.split(',').slice(0, 2).join(',') + ' · ' + k(x.uw.price)) + '</option>'; }).join('') + '</select>'
      + '<span class="spacer"></span><button type="button" class="btn sec" data-noteadd="' + esc(s.site.id) + '" data-c="' + esc(c ? c.id : '') + '">' + (inNote(s.site.id) ? '✓ In note' : '+ Add to note') + '</button>'
      + '<button type="button" class="btn" data-note="1">Export note' + (S.note.length ? ' (' + S.note.length + ')' : '') + '</button></div>' + noteBar();
    const ok = u.verdict.key !== 'fail';
    h += '<div class="banner ' + (ok ? (unready(s) ? 'wait' : 'ok') : 'no') + '"><div><b>' + esc(s.site.address) + '</b><div class="sub">' + esc(s.site.town + ' · ' + homesText({uw: u, site: s.site}) + ' · ' + s.site.source) + (s.site.url ? ' · <a href="' + esc(s.site.url) + '" target="_blank" rel="noopener">listing ↗</a>' : '') + '</div></div>'
      + '<div class="verdict">' + (ok ? (unready(s) ? '⚠ Numbers pass, figures not ready' : '✓ Passes at guide') : (fails.length ? '✕ Fails hurdle ' + fails.join(', ') : '✕ Fails on lease term')) + '</div></div>';
    if (s.site.channel === 'auction' && s.site.checked === false) h += '<p class="warn"><b>Figures not checked.</b> ' + esc(s.site.uncheckedWhy || '') + ' Until then this property is not recommended, however good the numbers look.</p>';
    else if (s.site.corrections) h += '<p class="note">Corrected from the auctioneer\'s lot page: ' + esc(s.site.corrections.join('; ')) + '.</p>';
    if (u.mix && u.mix.assumed) h += '<p class="warn"><b>Bedrooms guessed.</b> ' + esc(u.mix.why) + ' The rent and the max bid depend on the bedroom count, so confirm it on the listing.</p>';
    if (u.priceFlag) h += '<p class="warn">Guide is far below the area median. Check tenure before bidding.</p>';
    else if (u.noMedian) h += '<p class="warn">No sold-price data for this postcode district (Land Registry Price Paid does not cover Scotland), so the guide has not been checked against recent sales. Check tenure and comparable sales before bidding.</p>';
    else if (ceil != null && ceil > 2 * u.price) h += '<p class="warn">Max bid is over twice the guide. A guide this low usually means a short lease, shared ownership or a part interest. Check before bidding.</p>';
    const fig = function (l, v, sub) { return '<div class="tile"><span>' + l + '</span><b>' + v + '</b><span>' + (sub || '&nbsp;') + '</span></div>'; };
    h += '<div class="tiles">' + fig(u.priceBasis === 'asking' ? 'Asking' : 'Guide', k(u.price), u.priceBasis === 'estimate' ? basisLabel(u.priceBasis) : '')
      + fig('Max bid', k(ceil), ceil ? Math.round(Math.abs(ceil / u.price - 1) * 100) + '% ' + (ceil >= u.price ? 'above' : 'below') + ' guide' : 'no price works')
      + fig('Rent to us', money(u.rent), 'a year') + fig('Yield on cost', pct(netYield(u)), 'NOI on all-in ' + k(u.allIn)) + '</div>';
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
    h += riskFold(s, c, u, ctx, ev, ceil);
    h += fold('hurdles', '14 hurdles', '<span class="good">' + g.cleared + ' pass</span> · <span class="' + (nFail ? 'bad' : '') + '">' + nFail + ' fail</span> · ' + (14 - g.cleared - nFail) + ' open',
      g.gates.map(function (x) {
        const st = x.status === 'pass' ? tag('pass', 'Pass') : x.status === 'fail' ? tag('fail', 'Fail') : tag('amber', x.ratify ? 'IC' : 'Evidence');
        return '<div class="line" title="' + esc(x.valueText + ' · needs ' + x.thresholdText) + '"><span><span class="faint">' + x.n + '</span> ' + esc(x.name) + '<div class="sub">' + esc(cut(String(x.valueText).replace(/,?\s*Not testable yet LTC/, '').replace(/Not testable yet/g, 'n/a'), 60)) + ' · needs ' + esc(cut(x.thresholdText, 60)) + '</div></span>' + st + '</div>';
      }).join('') + '<p class="sub">IC: waiting on IC sign-off. Evidence: needs the signed lease on file.</p>');
    const altRow = function (x) {
      return '<div class="alt"><div class="line"><span>' + (x.url ? '<a href="' + esc(x.url) + '" target="_blank" rel="noopener"><b>' + esc(short(x.name)) + '</b> ↗</a>' : '<b>' + esc(short(x.name)) + '</b>') + '</span>' + stageTag(x.stage) + '</div>'
        + '<div class="sub">Rent: ' + esc(plain(x.rentBasis, 70)) + ' · Term: ' + esc(plain(x.term, 40)) + (x.partners.length ? ' · ' + esc(x.partners[0].name) + (x.partners[0].calledOff ? ' ✓' : '') : '') + '</div></div>';
    };
    h += fold('contracts', 'Contracts it could serve', alts.length ? '<b>' + alts.length + '</b> live · ' + withPartner + ' with a partner in this town' : 'None live in this town',
      alts.length ? alts.map(altRow).join('') : '<p class="faint">None live in this town.</p>');
    h += ownFold(s, u);
    h += fold('assume', 'Assumptions', a.ownerSharePct + '% of allowance · costs ' + pct(br.opexRatio) + ' of rent · ' + a.ltvPct + '% loan at ' + (+a.ratePct).toFixed(1) + '%', assumptionsForm(a));
    h += fold('cash', 'Cash flow', 'Equity ' + k(r.equity) + ' · exit value ' + k(r.exitValue) + ' after ' + a.holdYears + ' years',
      '<div class="scroll"><table><thead><tr><th>Year</th><th class="n">Rent</th><th class="n">Costs</th><th class="n">NOI</th><th class="n">Interest</th><th class="n">Cash</th><th class="n">Sale</th></tr></thead><tbody>' + r.years.map(function (y) {
        return '<tr><td>' + y.year + '</td><td class="n">' + money(y.rent) + '</td><td class="n">' + money(y.opex) + '</td><td class="n">' + money(y.noi) + '</td><td class="n">' + money(y.interest) + '</td><td class="n">' + money(y.cash) + '</td><td class="n">' + money(y.sale) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="sub">Loan ' + money(r.debt) + '</p>');
    h += fold('lease', 'Lease evidence', ev.term ? '<span class="good">Signed 7+ year lease on file</span>' : 'Not on file (hurdle 14 open)',
      '<label class="sub"><input type="checkbox" data-ev="term"' + (ev.term ? ' checked' : '') + '> Signed lease of 7+ years with no break is on file (clears hurdle 14)</label>');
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
    const el = e.target.closest('[data-go],[data-golist],[data-ownapply],[data-ownclear],[data-cview],[data-grp],[data-list],[data-cf],[data-csv],[data-apply],[data-reset],[data-noteadd],[data-notedel],[data-note],[data-site],[data-contract]');
    if (!el) return;
    const d = el.dataset;
    if (d.go) { if (d.cv) S.cview = d.cv; show(d.go); return; }
    if (d.cview) { S.cview = d.cview; render(); return; }
    if (d.goc) { S.cview = 'status'; S.cf = 'all'; S.open = d.contract; show('contracts'); return; }
    if (d.grp) { S.shut[d.grp] = !S.shut[d.grp]; save('shut', S.shut); render(); return; }
    if (d.golist) { e.preventDefault(); S.list = d.golist; S.listChosen = true; show('buy'); return; }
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
    if (e.target.dataset.f !== 'q') return;
    clearTimeout(qTimer);
    const v = e.target.value;
    qTimer = setTimeout(function () { S.q = v; render(); const i = app.querySelector('[data-f="q"]'); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 250);
  });

  start();
})();
