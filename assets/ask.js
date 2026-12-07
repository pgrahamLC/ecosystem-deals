/* Ask Deals: a question box over the files already on this site. Answers come from AskDealsModel only. */
(function () {
  'use strict';
  if (typeof document === 'undefined' || document.getElementById('askd-fab')) return;
  const KEY = 'dealsAskHistory';
  const PASS_KEY = 'dealsAskPass';
  const AI_NOTE = 'AI agent. It looked up';
  const SUGGESTIONS = [
    'What should we buy?',
    'What is the max bid for School Road?',
    'Which contracts open in the next 6 months?',
    'Who is in receivership in Bristol?',
    'What are the signs of distress?',
    'Rent gap for 3 bed in Bristol',
    'How many current lots in Manchester?',
    'Is anything S106?',
    'What does median guide mean?',
    'What evidence do we need for the hurdles?',
    'Does this deal pass?'
  ];
  // One-click jobs for the AI agent. Each is a full piece of work: it looks things up, checks them, acts and reports.
  const MISSIONS = [
    ['Best deals, ready for IC', 'Find the strongest properties to buy right now. If nothing passes cleanly at guide, use the check-first and lower-bid lists too. Rank the top five with compare_properties, run simulate_property on the top three, and add the best (up to three) to the decision note. For each, tell me why it made the list, the bid that passes 8 runs in 10, and what to check in the legal pack.'],
    ['Stress-test the open deal', 'Stress-test the deal open in the Deal model. Look at its scenarios, then test price, rent, running costs, exit yield and loan, and find the most we could pay. Tell me the two or three things that decide it, then export the results dashboard.'],
    ['Who to call this week', 'Who should we approach this week? Look at owners in a live insolvency, private lenders with bridging loans 12 months old or more and their borrowers, and lots sold by receivers or lenders. For the five best approaches give the owner, why now, the most we could offer (lead_offer) and which contract it would serve.'],
    ['Weekly brief', 'Give me a short weekly brief: what passes or nearly passes now and in which areas, contracts closing in the next 45 days and opening soon, new insolvencies, and the one thing I should do this week.']
  ];
  let run = null;   // the agent job in progress: {steps, thought, stop}
  let history = [];
  try { history = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch (error) { history = []; }
  let ready = null;
  const ctx = {};
  // The AI agent runs through a server function that holds the key. It is offered only when that function is
  // deployed and configured; until then every answer comes from the site's own rules, as before.
  let widerOn = false;
  let agentInfo = null;
  let probing = null;
  const agent = window.AskAgent ? window.AskAgent.create() : null;
  function fnUrl() { const base = typeof SUPA_URL !== 'undefined' ? SUPA_URL : ''; return base ? base + '/functions/v1/ask-deals' : ''; }
  function fnHeaders() { const anon = typeof SUPA_KEY !== 'undefined' ? SUPA_KEY : ''; return {'content-type': 'application/json', apikey: anon, Authorization: 'Bearer ' + anon}; }
  function probeWider() {
    if (!fnUrl() || !agent) return Promise.resolve();
    return fetch(fnUrl(), {method: 'GET', headers: fnHeaders()})
      .then((r) => r.ok ? r.json() : null)
      .then((info) => { const was = widerOn; agentInfo = info; widerOn = !!(info && info.agent && info.configured); badge(); if (widerOn !== was && !history.length && !run && !pane.classList.contains('hidden')) draw(); })
      .catch(() => { widerOn = false; });
  }
  function agentReady() { return widerOn && !!getPass(); }
  function badge() {
    const el = document.getElementById('askd-mode');
    if (!el) return;
    el.textContent = agentReady() ? 'AI agent on' : (widerOn ? 'AI agent locked' : '');
    el.title = agentReady() ? 'Questions are answered by an AI agent that looks things up with the site\'s own engine.' : (widerOn ? 'Enter the passcode to switch the AI agent on.' : '');
    const foot = pane.querySelector('.askd-foot');
    if (foot) {
      foot.textContent = agentReady() ? 'Screening research, not advice. With the AI agent on, questions and the data it looks up go to Anthropic\'s API.' : 'Screening research, not advice.';
      foot.title = agentReady()
        ? 'Screening research, not an investment recommendation or credit approval. With the AI agent on, your question and the data it looks up (including a deal open in the Deal model) are sent to Anthropic\'s API under Laurito\'s key.'
        : 'Screening research, not an investment recommendation or credit approval. Answers use the underwriting engine and the files on this site.';
    }
  }

  const style = document.createElement('style');
  style.textContent = [
    '#askd-fab{position:fixed;right:18px;bottom:18px;z-index:80;background:#021a2b;color:#fff;border:0;border-radius:22px;padding:11px 18px;font:600 14px inherit;cursor:pointer;box-shadow:0 6px 18px rgba(2,26,43,.25)}',
    '#askd-pane{position:fixed;right:18px;bottom:70px;z-index:80;width:min(520px,calc(100vw - 24px));height:min(720px,calc(100vh - 96px));background:#f7f8fa;color:#0f2132;border:1px solid #dde3ea;border-radius:16px;box-shadow:0 18px 48px rgba(2,26,43,.22);display:flex;flex-direction:column;overflow:hidden;font-size:14px;line-height:1.5}',
    '#askd-pane.wide{top:12px;bottom:12px;right:12px;height:auto;width:min(760px,calc(100vw - 24px))}',
    '#askd-pane.hidden{display:none}',
    '#askd-hd{display:flex;justify-content:space-between;align-items:center;padding:12px 14px;background:#fff;border-bottom:1px solid #e6ebf0}',
    '.askd-title{display:flex;align-items:center;gap:8px}.askd-title b{font-size:15px}',
    '#askd-mode:empty{display:none}#askd-mode{font-size:11.5px;font-weight:600;color:#1f6b4f;background:#e7f4ec;border-radius:999px;padding:2px 8px}',
    '.askd-hbtns{display:flex;gap:4px}.askd-hbtns button{border:0;background:transparent;color:#5b6472;cursor:pointer;font:inherit;font-size:13px;padding:4px 8px;border-radius:6px}.askd-hbtns button:hover{background:#f0f3f6;color:#0f2132}',
    '#askd-log{flex:1;overflow:auto;padding:16px;display:flex;flex-direction:column;gap:12px}',
    '#askd-f{display:flex;gap:8px;align-items:flex-end;padding:10px 12px 6px;background:#fff;border-top:1px solid #e6ebf0}',
    '#askd-f textarea{flex:1;resize:none;min-height:42px;max-height:140px;font:inherit;padding:10px 12px;border:1px solid #d5dde6;border-radius:12px;background:#fff;line-height:1.4}#askd-f textarea:focus{outline:none;border-color:#1d4e89;box-shadow:0 0 0 3px rgba(29,78,137,.12)}',
    '#askd-go{background:#021a2b;color:#fff;border:0;border-radius:12px;padding:0 18px;height:42px;font-weight:600;cursor:pointer}#askd-go:disabled{opacity:.45}',
    '.askd-foot{margin:0;padding:0 14px 8px;background:#fff;font-size:11px;color:#8a94a1}',
    '.askd-hello h3{margin:4px 0 4px;font-size:18px}.askd-hello p{margin:0;color:#5b6472;font-size:13.5px}',
    '.askd-group{display:grid;gap:6px}.askd-glab{font-size:11.5px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:#7a8592}',
    '.askd-chips{display:flex;flex-wrap:wrap;gap:6px}.askd-chip{border:1px solid #d5dde6;background:#fff;color:#0f2132;border-radius:999px;padding:6px 12px;cursor:pointer;font:inherit;font-size:13px}.askd-chip:hover{border-color:#1d4e89;background:#f4f8fc}',
    '.askd-jobs{display:grid;grid-template-columns:1fr 1fr;gap:8px}.askd-job{text-align:left;border:1px solid #ead9a8;background:#fffcf3;border-radius:12px;padding:10px 12px;cursor:pointer;font:inherit;display:grid;gap:2px}.askd-job:hover{border-color:#c9a74a;background:#fff8e3}.askd-job b{font-size:13.5px}.askd-job span{font-size:12px;color:#6b6450;line-height:1.35}',
    '@media(max-width:520px){.askd-jobs{grid-template-columns:1fr}}',
    '.askd-u{align-self:flex-end;max-width:85%;background:#021a2b;color:#fff;border-radius:14px 14px 4px 14px;padding:9px 13px;white-space:pre-wrap;overflow-wrap:anywhere}',
    '.askd-a{align-self:stretch;background:#fff;border:1px solid #e3e8ee;border-radius:4px 14px 14px 14px;padding:13px 15px;overflow-wrap:anywhere}.askd-a.is-ai{border-left:3px solid #c9a74a}',
    '.askd-body p{margin:0 0 8px}.askd-body p:last-child{margin-bottom:0}.askd-body .askd-lead{font-size:15px;font-weight:600;color:#021a2b;margin-bottom:10px}',
    '.askd-num{font-weight:650;color:#021a2b;white-space:nowrap}.askd-u .askd-num{color:inherit}',
    '.askd-sub{margin:12px 0 4px;font-size:12px;letter-spacing:.05em;text-transform:uppercase;color:#5b6472}',
    '.askd-list{margin:4px 0 10px;padding-left:20px}.askd-list li{margin:4px 0;padding-left:2px}.askd-list li::marker{color:#8a94a1}',
    '.askd-kv{display:grid;grid-template-columns:minmax(90px,max-content) 1fr;gap:5px 12px;margin:6px 0 10px;padding:10px 12px;background:#f7f9fb;border-radius:10px;font-size:13.5px}.askd-kv dt{color:#5b6472}.askd-kv dd{margin:0}',
    '.askd-done,.askd-next{margin:10px 0 0;padding:9px 12px;border-radius:10px;font-size:13.5px}.askd-done{background:#eef7f1}.askd-next{background:#eef4fb}',
    '.askd-done>span,.askd-next>span,.askd-actions>span{display:block;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;margin-bottom:3px}.askd-done>span{color:#1f6b4f}.askd-next>span{color:#1d4e89}',
    '.askd-done p,.askd-next p{margin:0}.askd-done ul,.askd-next ul{margin:0;padding-left:18px}',
    '.askd-actions{margin:10px 0 0;padding:9px 12px;border:1px solid #cfe7d8;border-radius:10px;font-size:13px;background:#f6fbf8}.askd-actions>span{color:#1f6b4f}',
    '.askd-row{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.askd-btn{border:1px solid #cfd8e3;background:#fff;color:#021a2b;border-radius:8px;padding:6px 11px;cursor:pointer;font:inherit;font-size:12.5px;font-weight:600}.askd-btn:hover{border-color:#1d4e89}.askd-btn-ai{border-color:#e3c983;background:#fffcf3}',
    '.askd-srcs{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:8px}.askd-src{font-size:12px;color:#1d4e89;text-decoration:none}.askd-src:hover{text-decoration:underline}',
    '.askd-link{border:0;background:none;padding:0;margin:-4px 0 8px;color:#1d4e89;font:inherit;font-size:12.5px;cursor:pointer;text-decoration:underline}',
    '.askd-how{margin-top:10px;padding:0!important;border:0!important;background:none!important;font-size:11.5px;color:#8a94a1}.askd-how summary{cursor:pointer;list-style:none;display:block}.askd-how summary::-webkit-details-marker{display:none}.askd-how summary::before{content:"ⓘ ";}.askd-how div{margin-top:4px}',
    '.askd-pass{display:flex;gap:6px;margin-top:10px}.askd-pass input{flex:1;min-width:0;font:inherit;padding:7px 10px;border:1px solid #cfd8e3;border-radius:8px}',
    '.askd-wait{color:#5b6472;font-size:13.5px}',
    '.askd-run{border-left:3px solid #c9a74a}.askd-run-hd{display:flex;align-items:center;gap:8px}.askd-run-n{color:#7a8592;font-size:12.5px;flex:1}.askd-thought{margin:8px 0 0;color:#5b6472;font-size:13px;font-style:italic}',
    '.askd-steps{list-style:none;margin:8px 0 0;padding:0;font-size:13px}.askd-steps li{padding:3px 0 3px 22px;position:relative;color:#3d4c59}.askd-steps li.ok::before{content:"✓";position:absolute;left:4px;color:#1f6b4f;font-weight:700}.askd-steps li.now{color:#021a2b;font-weight:600}.askd-steps li.now::before{content:"";position:absolute;left:3px;top:8px;width:7px;height:7px;border-radius:50%;background:#c9a74a}',
    '.askd-spin{display:inline-block;width:12px;height:12px;border:2px solid #c9a74a;border-right-color:transparent;border-radius:50%;animation:askdspin .8s linear infinite;flex:none}@keyframes askdspin{to{transform:rotate(360deg)}}',
    '@media(max-width:700px){#askd-fab{right:12px;bottom:12px}#askd-pane{right:12px;left:12px;width:auto;bottom:62px}#askd-wide{display:none}}'
  ].join('');
  document.head.appendChild(style);

  const fab = document.createElement('button');
  fab.id = 'askd-fab';
  fab.type = 'button';
  fab.textContent = 'Ask Deals';
  const pane = document.createElement('div');
  pane.id = 'askd-pane';
  pane.className = 'hidden';
  pane.innerHTML = '<div id="askd-hd"><div class="askd-title"><b>Ask Deals</b><span id="askd-mode"></span></div><div class="askd-hbtns"><button type="button" id="askd-wide" title="Make the panel larger">Expand</button><button type="button" id="askd-clear">Clear</button><button type="button" id="askd-x" aria-label="Close">✕</button></div></div><div id="askd-log"></div><form id="askd-f"><textarea id="askd-q" maxlength="600" rows="1" placeholder="Ask about deals, contracts, owners or the open deal"></textarea><button type="submit" id="askd-go">Ask</button></form><p class="askd-foot" title="Screening research, not an investment recommendation or credit approval.">Screening research, not advice.</p>';
  document.body.append(fab, pane);
  const log = pane.querySelector('#askd-log');
  const input = pane.querySelector('#askd-q');

  function esc(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
  function safeHref(href) { return /^https?:\/\//i.test(String(href || '')) ? String(href) : ''; }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(history.slice(-16))); } catch (error) {} }
  function getJson(path) { return fetch(path).then((response) => response.ok ? response.json() : null).catch(() => null); }

  function ensure() {
    if (ready) return ready;
    probing = probeWider();
    ready = Promise.all([
      getJson('data/auctions/lots.json'),
      getJson('data/rent-scenarios.json'),
      getJson('prices.json'),
      getJson('contracts.json'),
      getJson('demand.json')
    ]).then((files) => {
      const book = files[0];
      const isCurrent = window.lcCurrentLot && window.lcCurrentLot.currentLot;
      const today = window.lcCurrentLot && window.lcCurrentLot.londonDay ? window.lcCurrentLot.londonDay() : undefined;
      ctx.lots = book && Array.isArray(book.lots) ? book.lots.filter((lot) => isCurrent ? isCurrent(lot, today) : true) : [];
      ctx.lotsUpdated = book && book.updated_at;
      ctx.rentGap = files[1] && window.lcRentGap && window.lcRentGap.build ? window.lcRentGap.build(files[1]) : null;
      ctx.prices = files[2];
      ctx.contracts = Array.isArray(files[3]) ? files[3] : [];
      ctx.demand = files[4];
      ctx.engine = loadEngine(book);
      return ctx;
    });
    return ready;
  }

  // The Acquisitions engine, for what to buy, max bids, the contract forecast, distress and S106.
  // Built once, in the background; the plain file answers work while it loads.
  function loadEngine(book) {
    if (!window.LCLeadFit || !window.LCLeadFit.loadScripts) return Promise.resolve(null);
    return window.LCLeadFit.loadScripts().then(() => Promise.all([
      getJson('frameworks.json'), getJson('partners.json'), getJson('presence.json'), getJson('provider_offers.json'),
      getJson('blocks_for_sale.json'), getJson('data/market-entry/gates.json'), getJson('data/rent-scenarios.json'), getJson('prices.json'),
      getJson('data/tenders/bip.json'), getJson('pre_distress.json'), getJson('data/market-entry/pipeline.json'), getJson('data/contract-coverage.json'),
      getJson('data/tenders/official.json').catch(() => null)
    ])).then((v) => {
      const E = window.EngineModel;
      if (E && E.applyCoverage && v[0]) v[0] = E.applyCoverage(v[0], v[11]);
      if (!E || !v[0] || !v[5] || !v[6]) return null;
      let assumptions = {};
      try { assumptions = JSON.parse(localStorage.getItem('lc-engine-assumptions') || '{}') || {}; } catch (error) { assumptions = {}; }
      const R = E.build({frameworks: v[0], partners: v[1], presence: v[2], offers: v[3] || [], lots: book, blocks: v[4] || {listings: []}, gates: v[5], rents: v[6], prices: v[7]},
        {skipCeiling: true, assumptions: assumptions, isCurrent: window.lcCurrentLot ? (lot) => window.lcCurrentLot.currentLot(lot) : null});
      const gctx = {gates: v[5], rents: v[6], prices: v[7], assumptions: assumptions};
      R.sites.forEach((s) => { if (s.uw.ok && s.contracts.length) E.addCeiling(s.uw, gctx, {}); });
      let fitPrep = null;
      try { fitPrep = window.LCLeadFit.prepare({frameworks: v[0], partners: v[1], presence: v[2], offers: v[3] || [], gates: v[5], rents: v[6], prices: v[7], assumptions: assumptions}); } catch (error) { fitPrep = null; }
      return {R: R, ctx: gctx, fitPrep: fitPrep, files: ctx, bip: v[8], official: v[12], preModel: v[9] && v[9].model, pipeline: v[10], lots: (book && book.lots) || []};
    }).catch(() => null);
  }
  function engineCtx(e) {
    if (!e) return null;
    return Object.assign({}, e, {
      owners: typeof OW !== 'undefined' ? OW : [],
      insolvency: typeof D !== 'undefined' && D ? D.insolvency : null
    });
  }

  function go(action) {
    if (action && action.type === 'link' && action.href) { window.open(action.href, '_blank', 'noopener'); return; }
    if (!action || action.type !== 'navigate' || typeof window.viewMode !== 'function') return;
    window.lcUserNav = true;
    window.viewMode(action.view);
    if (window.matchMedia && window.matchMedia('(max-width:700px)').matches) pane.classList.add('hidden');
  }

  // ---------- how an answer is shown ----------
  // Answers arrive as plain text. Turn them into a lead line, short paragraphs, lists, label/value rows and the
  // agent's "Done:" and "Next:" lines, so the figures stand out. Everything is escaped first; no HTML from the answer is used.
  const TRACE_NAME = {buy_list: 'Buy list', one_property: 'Property underwriting', contract_forecast: 'Contract forecast', contracts: 'Contracts', distressed_owners: 'Companies House insolvency',
    distress_signals: 'Distress grading', s106: 'S106 check', loaded_deal: 'Deal model', scenarios: 'Deal scenarios', evidence_needed: '14 hurdles', one_hurdle: '14 hurdles', list_hurdles: '14 hurdles',
    define: 'Glossary', lots: 'Auction lots', rent_gap: 'Rent gap', sold_prices: 'Sold prices', demand: 'Demand files', list_tabs: 'Site map'};
  function nice(t) { return TRACE_NAME[t] || String(t).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()); }
  function inline(text) {
    return esc(text).replace(/(£\s?\d{1,3}(?:,\d{3})*(?:\.\d+)?(?:\s?(?:k|m|bn)\b)?|\b\d+(?:\.\d+)?%|\b\d+(?:\.\d+)?x\b)/g, '<b class="askd-num">$1</b>');
  }
  function fmt(text, opts) {
    const skipDone = !!(opts && opts.skipDone);
    const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.replace(/\s+$/, ''));
    const out = [];
    let list = null, kv = null, lead = true;
    const flush = () => {
      if (list) { const more = list.items.length > 6; out.push('<' + list.tag + ' class="askd-list">' + list.items.map((x, i) => '<li' + (more && i >= 6 ? ' class="askd-more" hidden' : '') + '>' + x + '</li>').join('') + '</' + list.tag + '>' + (more ? '<button type="button" class="askd-link" data-more="1">Show ' + (list.items.length - 6) + ' more</button>' : '')); list = null; }
      if (kv) { out.push('<dl class="askd-kv">' + kv.join('') + '</dl>'); kv = null; }
    };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { flush(); continue; }
      const done = line.match(/^(Done|Next):\s*(.+)$/i);
      if (done) {
        flush();
        // The verified list of actions taken replaces the model's own "Done:" line.
        if (skipDone && /^done$/i.test(done[1])) { lead = false; continue; }
        const items = done[2].split(/;\s+/).filter(Boolean);
        out.push('<div class="askd-' + done[1].toLowerCase() + '"><span>' + (done[1].toLowerCase() === 'done' ? 'Done' : 'Next') + '</span>' + (items.length > 1 ? '<ul>' + items.map((x) => '<li>' + inline(x) + '</li>').join('') + '</ul>' : '<p>' + inline(done[2]) + '</p>') + '</div>');
        lead = false; continue;
      }
      const bullet = line.match(/^(?:[•\-–*]|(\d{1,2})[.)])\s+(.+)$/);
      if (bullet) {
        if (kv) flush();
        const tag = bullet[1] ? 'ol' : 'ul';
        if (!list || list.tag !== tag) { flush(); list = {tag: tag, items: []}; }
        list.items.push(inline(bullet[2])); lead = false; continue;
      }
      const pair = !lead && line.match(/^([A-Z][A-Za-z0-9 ,'’()/&-]{1,34}):\s+(.{1,400})$/);
      if (pair && !/https?:$/.test(pair[1])) {
        if (list) flush();
        (kv = kv || []).push('<dt>' + esc(pair[1]) + '</dt><dd>' + inline(pair[2]) + '</dd>'); continue;
      }
      flush();
      if (/^[A-Z][^.!?]{1,60}:$/.test(line)) { out.push('<h4 class="askd-sub">' + esc(line.slice(0, -1)) + '</h4>'); lead = false; continue; }
      out.push('<p' + (lead ? ' class="askd-lead"' : '') + '>' + inline(line) + '</p>');
      lead = false;
    }
    flush();
    return out.join('');
  }
  function hookMore(node) { node.querySelectorAll('[data-more]').forEach((b) => { b.onclick = () => { const list = b.previousElementSibling; list.querySelectorAll('.askd-more').forEach((li) => { li.hidden = false; }); b.remove(); }; }); }

  const GROUPS = [
    ['Buy', ['What should we buy?', 'What is the max bid for School Road?', 'How many current lots in Manchester?']],
    ['Contracts and leads', ['Which contracts open in the next 6 months?', 'Who has to sell in Manchester?', 'What are the signs of distress?']],
    ['The open deal', ['Does this deal pass?', 'What evidence do we need for the hurdles?', 'What does hurdle 13 need?']]
  ];
  const MISSION_NOTE = ['Shortlists, compares, simulates, adds the best to the decision note', 'Scenarios and what-ifs, the most we could pay, then the dashboard', 'Insolvencies, overdue bridging loans, receiver sales, with an offer each', 'What passes, what closes, what is new, one action'];

  function draw(extra) {
    log.innerHTML = '';
    if (!history.length && !extra && !run) {
      let h = '<div class="askd-hello"><h3>What do you want to know?</h3><p>Answers come from the same engine as Acquisitions and the files on this site. Every figure says where it comes from.</p></div>';
      if (widerOn) h += '<div class="askd-group"><div class="askd-glab">Jobs for the AI agent' + (agentReady() ? '' : ' · asks for the passcode once') + '</div><div class="askd-jobs">'
        + MISSIONS.map((m, i) => '<button type="button" class="askd-job" data-m="' + i + '"><b>' + esc(m[0]) + '</b><span>' + esc(MISSION_NOTE[i] || '') + '</span></button>').join('') + '</div></div>';
      h += GROUPS.map((g) => '<div class="askd-group"><div class="askd-glab">' + esc(g[0]) + '</div><div class="askd-chips">' + g[1].map((q) => '<button type="button" class="askd-chip askd-sug">' + esc(q) + '</button>').join('') + '</div></div>').join('');
      log.innerHTML = h;
      log.querySelectorAll('.askd-sug').forEach((button) => button.onclick = () => ask(button.textContent));
      log.querySelectorAll('[data-m]').forEach((button) => button.onclick = () => wider_(MISSIONS[+button.dataset.m][1], false, MISSIONS[+button.dataset.m][0]));
      return;
    }
    for (const message of history) {
      const block = document.createElement('div');
      if (message.role === 'user') { block.className = 'askd-u'; block.textContent = message.label || message.content; log.appendChild(block); continue; }
      block.className = 'askd-a' + (message.ai ? ' is-ai' : '');
      const cites = (message.citations || []).map((cite) => safeHref(cite.href) ? '<a class="askd-src" target="_blank" rel="noopener" href="' + esc(safeHref(cite.href)) + '">' + esc(cite.label || 'Source') + ' ↗</a>' : '').join('');
      const actions = (message.actions || []).map((action, index) => '<button type="button" class="askd-btn" data-a="' + index + '">Open ' + esc(action.label || action.view) + '</button>').join('');
      const wider = widerOn && message.q && !message.ai && !message.needPass ? '<button type="button" class="askd-btn askd-btn-ai" data-w="1">Ask the AI agent to go further</button>' : '';
      const pass = message.needPass ? '<form class="askd-pass"><input type="password" autocomplete="off" maxlength="80" placeholder="Passcode" aria-label="Passcode"><button type="submit" class="askd-btn">Unlock</button></form>' : '';
      const did = (message.done || []).length ? '<div class="askd-actions"><span>Actions taken</span>' + message.done.map((d) => '<div>✓ ' + esc(d) + '</div>').join('') + '</div>' : '';
      const trace = (message.trace || []).filter(Boolean);
      const how = trace.length ? '<details class="askd-how"><summary>' + (message.ai ? 'AI agent · ' + trace.length + ' look-up' + (trace.length === 1 ? '' : 's') : 'From ' + esc(nice(trace[0]))) + '</summary><div>' + (message.ai ? 'Looked up: ' + esc(trace.join(', ')) + '.' : 'Source: ' + esc(trace.map(nice).join(', ')) + '.') + '</div></details>' : '';
      block.innerHTML = '<div class="askd-body">' + fmt(message.content, {skipDone: (message.done || []).length > 0}) + '</div>' + did
        + (actions || wider || cites ? '<div class="askd-row">' + actions + wider + '</div>' + (cites ? '<div class="askd-srcs">' + cites + '</div>' : '') : '') + pass + how;
      hookMore(block);
      block.querySelectorAll('[data-a]').forEach((button) => button.onclick = () => go(message.actions[button.dataset.a]));
      block.querySelectorAll('[data-w]').forEach((button) => button.onclick = () => wider_(message.q));
      const form = block.querySelector('.askd-pass');
      if (form) form.onsubmit = (event) => { event.preventDefault(); const value = form.querySelector('input').value.trim(); if (!value) return; setPass(value); badge(); message.needPass = false; wider_(message.q); };
      log.appendChild(block);
    }
    if (run) {
      const box = document.createElement('div');
      box.className = 'askd-a askd-run';
      const max = (window.AskAgent && window.AskAgent.MAX_STEPS) || 25;
      box.innerHTML = '<div class="askd-run-hd"><span class="askd-spin"></span><b>Working</b><span class="askd-run-n">step ' + run.steps.length + ' of up to ' + max + '</span><button type="button" class="askd-btn askd-stop"' + (run.stop ? ' disabled' : '') + '>' + (run.stop ? 'Stopping…' : 'Stop') + '</button></div>'
        + (run.thought ? '<p class="askd-thought">' + esc(run.thought.slice(0, 240)) + '</p>' : '')
        + '<ol class="askd-steps">' + run.steps.map((s, i) => '<li class="' + (i === run.steps.length - 1 ? 'now' : 'ok') + '">' + esc(s) + '</li>').join('') + '</ol>';
      box.querySelector('.askd-stop').onclick = () => { run.stop = true; draw(); };
      log.appendChild(box);
    } else if (extra) { const wait = document.createElement('div'); wait.className = 'askd-a askd-wait'; wait.innerHTML = '<span class="askd-spin"></span> ' + esc(extra); log.appendChild(wait); }
    log.scrollTop = log.scrollHeight;
  }

  async function ask(text) {
    text = String(text || '').trim();
    if (!text || run) return;
    history.push({role: 'user', content: text});
    draw('Checking the files on this site...');
    pane.querySelector('#askd-go').disabled = true;
    try {
      await ensure();
      if (probing) await probing;
      if (agentReady()) { pane.querySelector('#askd-go').disabled = false; return wider_(text, true); }
      let result = null;
      if (window.AskDealsEngine) {
        const wants = /buy|pass|max|bid|offer|contract|framework|tender|forecast|upcoming|receiv|administ|liquidat|insolven|distress|forced|sell|s ?106|section 106|affordable|signs?|signals?|band|mean|define|what is|what's|evidence|scenario|option|deal|hurdle|gate/i.test(text);
        if (wants) { draw('Running the underwriting engine...'); const e = engineCtx(await ctx.engine); result = window.AskDealsEngine.answer(text, e || {}); }
      }
      if (!result) result = window.AskDealsModel.answer(text, ctx);
      const open = result.trace.indexOf('no_match') >= 0;
      history.push({role: 'assistant', content: result.text, trace: result.trace, citations: result.citations, actions: result.actions, q: result.trace.indexOf('list_tabs') >= 0 ? '' : text});
    } catch (error) {
      history.push({role: 'assistant', content: 'The files could not be read: ' + (error && error.message ? error.message : 'unknown error'), trace: ['error'], citations: [], actions: []});
    }
    pane.querySelector('#askd-go').disabled = false;
    save();
    draw();
  }

  // One plain sentence on why the AI call failed, so the fix is obvious. The provider's own message is shown as it came.
  function whyDetail(status, code, detail, error) {
    const type = detail && detail.type || '';
    const said = detail && detail.message ? ' Anthropic said: "' + String(detail.message).slice(0, 300) + '"' : '';
    if (status === -1) return ' Reason: the server function could not be reached from this browser.';
    if (status === 200 || status === 0) return ' Reason: ' + String(error && error.message || 'an error on this page').slice(0, 200).replace(/\.+$/, '') + '.';
    if (code === 'not_configured') return ' Reason: the Anthropic key in Supabase was not accepted' + (detail ? '.' + said : ', or is not set.');
    if (type === 'not_found_error') return ' Reason: the AI model name is not available to this Anthropic key.' + said;
    if (type === 'overloaded_error' || status === 429) return ' Reason: Anthropic is busy. Try again in a minute.' + said;
    if (code === 'ai_unreachable') return ' Reason: the server function could not reach Anthropic, or the call timed out.' + said;
    if (status === 504 || status === 546) return ' Reason: the answer took longer than the server allows. Ask a narrower question.';
    if (said) return ' Reason:' + said;
    return ' Reason: the server returned error ' + status + (code ? ' (' + code + ')' : '') + '.';
  }
  function getPass() { try { return localStorage.getItem(PASS_KEY) || ''; } catch (error) { return ''; } }
  function setPass(value) { try { if (value) localStorage.setItem(PASS_KEY, value); else localStorage.removeItem(PASS_KEY); } catch (error) {} }
  function say(content, more) { history.push(Object.assign({role: 'assistant', content: content, trace: [], citations: [], actions: []}, more || {})); save(); draw(); }

  // The site's own rule-based answer, used when the agent is off or fails.
  async function rulesAnswer(text) {
    let result = null;
    if (window.AskDealsEngine) { const e = engineCtx(await ctx.engine); result = window.AskDealsEngine.answer(text, e || {}); }
    return result || window.AskDealsModel.answer(text, ctx);
  }

  // Agent answers: Claude chooses which of the site's tools to call; the tools run in this page; the model call
  // itself goes through the server function that holds the AI key. Nothing secret is in this page.
  async function wider_(question, alreadyShown, label) {
    question = String(question || '').trim();
    if (!question) return;
    if (run) return;
    if (!fnUrl() || !agent) return say('The AI agent is not switched on for this site.');
    if (!getPass()) { if (label) history.push({role: 'user', content: question, label: label}); return say('The AI agent needs the passcode. It is asked once on this device.', {needPass: true, q: question}); }
    if (!alreadyShown) history.push(Object.assign({role: 'user', content: question}, label ? {label: label} : {}));
    draw('Thinking...');
    const go_ = pane.querySelector('#askd-go');
    go_.disabled = true;
    let status = 0, code = '', detail = null;
    const post = async (messages) => {
      let response;
      try { response = await fetch(fnUrl(), {method: 'POST', headers: fnHeaders(), body: JSON.stringify({passcode: getPass(), messages: messages})}); }
      catch (error) { status = -1; throw new Error('network'); }
      status = response.status;
      const body = await response.json().catch(() => null);
      if (!response.ok) { code = body && body.error || ''; detail = body && body.detail || null; throw new Error(code || 'ai_error'); }
      return body;
    };
    try {
      run = {steps: ['Loading the underwriting engine'], thought: '', stop: false};
      draw();
      await ensure();          // a job started from a button has not loaded the engine yet
      await ctx.engine;
      run.steps.push('Reading the question');
      draw();
      const out = await agent.ask(question, {post: post, ectx: async () => engineCtx(await ctx.engine) || {files: ctx},
        onStep: (what) => { run.steps.push(what.charAt(0).toUpperCase() + what.slice(1)); draw(); },
        onThought: (text) => { run.thought = text; draw(); },
        shouldStop: () => !!(run && run.stop)});
      run = null;
      const used = Array.from(new Set(out.steps.map((name) => (window.AskAgent.LABEL[name] || name))));
      history.push({role: 'assistant', content: out.text || 'The AI gave no answer.', ai: true, trace: used, citations: out.sources || [], actions: [], done: out.actions || []});
    } catch (error) {
      run = null;
      if (status === 401 && code === 'wrong_passcode') { setPass(''); agent.reset(); badge(); go_.disabled = false; return say('That passcode was not accepted. Enter it again.', {needPass: true, q: question}); }
      // Fall back to the site's own answer so the user is never left with nothing.
      let fallback = null;
      try { fallback = await rulesAnswer(question); } catch (inner) { fallback = null; }
      const why = status === 429 ? 'The AI agent is busy.' : (status === 503 || status === 404 || status === -1) ? 'The AI agent is not available right now.' : 'The AI agent could not answer just now.';
      history.push({role: 'assistant', content: why + whyDetail(status, code, detail, error) + ' Here is the site\'s own answer:\n' + (fallback ? fallback.text : 'No answer on file.'), trace: fallback ? fallback.trace : [], citations: fallback ? fallback.citations : [], actions: fallback ? fallback.actions : []});
    }
    go_.disabled = false;
    save();
    draw();
  }

  fab.onclick = () => { pane.classList.toggle('hidden'); if (!pane.classList.contains('hidden')) { probing = probeWider(); badge(); draw(); input.focus(); } };
  pane.querySelector('#askd-x').onclick = () => pane.classList.add('hidden');
  pane.querySelector('#askd-wide').onclick = (event) => { const on = pane.classList.toggle('wide'); event.currentTarget.textContent = on ? 'Smaller' : 'Expand'; };
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; });
  pane.querySelector('#askd-clear').onclick = () => { if (run) return; history = []; if (agent) agent.reset(); save(); draw(); };
  pane.querySelector('#askd-f').onsubmit = (event) => { event.preventDefault(); const text = input.value; input.value = ''; ask(text); };
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); pane.querySelector('#askd-f').requestSubmit(); } });
  window.AskDeals = {ask, wider: wider_, missions: MISSIONS, open() { pane.classList.remove('hidden'); draw(); }};
})();
