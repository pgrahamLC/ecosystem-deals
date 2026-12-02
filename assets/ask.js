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
    if (foot) foot.textContent = agentReady()
      ? 'Screening research, not an investment recommendation or credit approval. With the AI agent on, your question and the data it looks up (including a deal open in the Deal model) are sent to Anthropic\'s API under Laurito\'s key.'
      : 'Screening research, not an investment recommendation or credit approval. Answers use the underwriting engine and the files on this site.';
  }

  const style = document.createElement('style');
  style.textContent = '#askd-fab{position:fixed;right:18px;bottom:18px;z-index:80;background:#021a2b;color:#fff;border:0;border-radius:22px;padding:11px 16px;font:600 14px inherit;cursor:pointer;box-shadow:0 6px 18px rgba(2,26,43,.25)}' +
    '#askd-pane{position:fixed;right:18px;bottom:68px;z-index:80;width:min(440px,calc(100vw - 24px));height:min(640px,calc(100vh - 96px));background:#fff;color:#021a2b;border:1px solid #e3e7ec;border-radius:12px;box-shadow:0 12px 32px rgba(2,26,43,.18);display:flex;flex-direction:column}' +
    '#askd-pane.hidden{display:none}#askd-log{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px}' +
    '#askd-hd{display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid #e3e7ec}' +
    '#askd-hd button{border:0;background:transparent;color:#5b6472;cursor:pointer;font:inherit;font-size:13px}' +
    '#askd-f{display:flex;gap:6px;padding:8px;border-top:1px solid #e3e7ec}' +
    '#askd-f textarea{flex:1;resize:none;height:46px;font:inherit;padding:8px;border:1px solid #e3e7ec;border-radius:8px}' +
    '#askd-go{background:#021a2b;color:#fff;border:0;border-radius:8px;padding:0 14px;font-weight:600;cursor:pointer}#askd-go:disabled{opacity:.5}' +
    '.askd-m{padding:8px 10px;border-radius:8px;white-space:pre-wrap;font-size:14px;line-height:1.4;overflow-wrap:anywhere}' +
    '.askd-u{align-self:flex-end;background:#021a2b;color:#fff;max-width:88%}.askd-a{background:#f1f3f6;max-width:100%}' +
    '.askd-tools{font-size:11px;color:#5b6472;margin-bottom:4px}' +
    '.askd-cite{display:inline-block;margin:6px 4px 0 0;border:1px solid #cfd8e3;background:#fff;color:#021a2b;border-radius:6px;padding:3px 8px;cursor:pointer;font:inherit;font-size:12px;text-decoration:none}' +
    '.askd-ai{background:#fff8e6;border:1px solid #f0dca8}.askd-pass{display:flex;gap:6px;margin-top:6px}.askd-pass input{flex:1;min-width:0;font:inherit;padding:6px 8px;border:1px solid #cfd8e3;border-radius:6px}' +
    '.askd-foot{margin:0;padding:0 12px 8px;font-size:11px;color:#5b6472}' +
    '.askd-mission{display:block;width:100%;text-align:left;margin:6px 0 0;border:1px solid #e3c983;background:#fff;color:#021a2b;border-radius:8px;padding:8px 10px;cursor:pointer;font:inherit;font-size:13.5px;font-weight:600}.askd-mission:hover{background:#fffdf5}' +
    '.askd-run{background:#fff8e6;border:1px solid #f0dca8;white-space:normal}.askd-step{font-size:13px;margin:3px 0}.askd-thought{font-size:12.5px;color:#5b6472;font-style:italic;margin:4px 0 6px}' +
    '.askd-spin{display:inline-block;width:9px;height:9px;border:2px solid #b38a1d;border-right-color:transparent;border-radius:50%;animation:askdspin .8s linear infinite;vertical-align:-1px}@keyframes askdspin{to{transform:rotate(360deg)}}' +
    '.askd-done{margin-top:8px;padding:6px 8px;background:#eef7f1;border:1px solid #cfe7d8;border-radius:6px;font-size:12.5px;white-space:normal}.askd-done b{display:block;font-size:11.5px;color:#1f6b4f;margin-bottom:2px}' +
    '@media(max-width:700px){#askd-fab{right:12px;bottom:12px}#askd-pane{right:12px;bottom:62px}}';
  document.head.appendChild(style);

  const fab = document.createElement('button');
  fab.id = 'askd-fab';
  fab.type = 'button';
  fab.textContent = 'Ask Deals';
  const pane = document.createElement('div');
  pane.id = 'askd-pane';
  pane.className = 'hidden';
  pane.innerHTML = '<div id="askd-hd"><b>Ask Deals <span id="askd-mode" style="font-weight:600;font-size:11px;color:#1f6b4f;margin-left:6px"></span></b><span><button type="button" id="askd-clear">Clear</button> <button type="button" id="askd-x">Close</button></span></div><div id="askd-log"></div><form id="askd-f"><textarea id="askd-q" maxlength="600" placeholder="Ask what to buy, a max bid, contracts, who has to sell, lots or rents"></textarea><button type="submit" id="askd-go">Ask</button></form><p class="askd-foot">Screening research, not an investment recommendation or credit approval. Answers use the underwriting engine and the files on this site.</p>';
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
      getJson('data/tenders/bip.json'), getJson('pre_distress.json'), getJson('data/market-entry/pipeline.json'), getJson('data/contract-coverage.json')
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
      return {R: R, ctx: gctx, fitPrep: fitPrep, files: ctx, bip: v[8], preModel: v[9] && v[9].model, pipeline: v[10], lots: (book && book.lots) || []};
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

  function draw(extra) {
    log.innerHTML = '';
    if (!history.length && !extra) {
      log.innerHTML = '<div class="askd-m askd-a"><div class="askd-tools">Uses the same underwriting engine as Acquisitions, plus the lots, Leads, rent, sold price, contract and demand files on this site.</div>Ask a question. I give the figure and where it comes from. Max bids and yields come from the engine; I do not make up a figure.</div><div>' + SUGGESTIONS.map((item) => '<button type="button" class="askd-cite askd-sug">' + esc(item) + '</button>').join('') + '</div>';
      log.querySelectorAll('.askd-sug').forEach((button) => button.onclick = () => ask(button.textContent));
      if (widerOn) {
        const box = document.createElement('div');
        box.className = 'askd-m askd-a askd-ai';
        box.innerHTML = '<div class="askd-tools">Jobs for the AI agent. Each one looks things up, checks the figures, acts where it says so, and reports back.' + (agentReady() ? '' : ' Asks for the passcode once.') + '</div>'
          + MISSIONS.map((m, i) => '<button type="button" class="askd-mission" data-m="' + i + '">' + esc(m[0]) + '</button>').join('');
        box.querySelectorAll('[data-m]').forEach((button) => button.onclick = () => wider_(MISSIONS[+button.dataset.m][1], false, MISSIONS[+button.dataset.m][0]));
        log.insertBefore(box, log.firstChild);
      }
      return;
    }
    for (const message of history) {
      const block = document.createElement('div');
      block.className = 'askd-m ' + (message.role === 'user' ? 'askd-u' : 'askd-a') + (message.ai ? ' askd-ai' : '');
      if (message.role === 'user') block.textContent = message.label || message.content;
      else {
        const cites = (message.citations || []).map((cite) => safeHref(cite.href) ? '<a class="askd-cite" target="_blank" rel="noopener" href="' + esc(safeHref(cite.href)) + '">' + esc(cite.label || 'Source') + '</a>' : '').join('');
        const actions = (message.actions || []).map((action, index) => '<button type="button" class="askd-cite" data-a="' + index + '">Open ' + esc(action.label || action.view) + '</button>').join('');
        const head = message.ai ? '<div class="askd-tools">' + esc(message.trace && message.trace.length ? AI_NOTE + ': ' + message.trace.join(', ') + '.' : 'AI agent.') + '</div>' : (message.trace && message.trace.length ? '<div class="askd-tools">Used: ' + esc(message.trace.join(', ')) + '</div>' : '');
        const wider = widerOn && message.q && !message.ai && !message.needPass ? '<button type="button" class="askd-cite" data-w="1">Ask the AI agent</button>' : '';
        const pass = message.needPass ? '<form class="askd-pass"><input type="password" autocomplete="off" maxlength="80" placeholder="Passcode" aria-label="Passcode"><button type="submit" class="askd-cite" style="margin:0">Unlock</button></form>' : '';
        const did = (message.done || []).length ? '<div class="askd-done"><b>Actions taken</b>' + message.done.map((d) => '<div>✓ ' + esc(d) + '</div>').join('') + '</div>' : '';
        block.innerHTML = head + esc(message.content) + did + '<div>' + cites + actions + wider + '</div>' + pass;
        block.querySelectorAll('[data-a]').forEach((button) => button.onclick = () => go(message.actions[button.dataset.a]));
        block.querySelectorAll('[data-w]').forEach((button) => button.onclick = () => wider_(message.q));
        const form = block.querySelector('.askd-pass');
        if (form) form.onsubmit = (event) => { event.preventDefault(); const value = form.querySelector('input').value.trim(); if (!value) return; setPass(value); badge(); message.needPass = false; wider_(message.q); };
      }
      log.appendChild(block);
    }
    if (run) {
      const box = document.createElement('div');
      box.className = 'askd-m askd-a askd-run';
      box.innerHTML = '<div class="askd-tools">AI agent working · step ' + run.steps.length + ' of up to ' + ((window.AskAgent && window.AskAgent.MAX_STEPS) || 25) + '</div>'
        + (run.thought ? '<div class="askd-thought">' + esc(run.thought.slice(0, 300)) + '</div>' : '')
        + run.steps.map((s, i) => '<div class="askd-step">' + (i === run.steps.length - 1 ? '<span class="askd-spin"></span>' : '✓') + ' ' + esc(s) + '</div>').join('')
        + '<button type="button" class="askd-cite askd-stop"' + (run.stop ? ' disabled' : '') + '>' + (run.stop ? 'Stopping after this step…' : 'Stop') + '</button>';
      box.querySelector('.askd-stop').onclick = () => { run.stop = true; draw(); };
      log.appendChild(box);
    } else if (extra) { const wait = document.createElement('div'); wait.className = 'askd-m askd-a'; wait.textContent = extra; log.appendChild(wait); }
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
    let status = 0, code = '';
    const post = async (messages) => {
      let response;
      try { response = await fetch(fnUrl(), {method: 'POST', headers: fnHeaders(), body: JSON.stringify({passcode: getPass(), messages: messages})}); }
      catch (error) { status = -1; throw new Error('network'); }
      status = response.status;
      const body = await response.json().catch(() => null);
      if (!response.ok) { code = body && body.error || ''; throw new Error(code || 'ai_error'); }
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
      history.push({role: 'assistant', content: why + ' Here is the site\'s own answer:\n' + (fallback ? fallback.text : 'No answer on file.'), trace: fallback ? fallback.trace : [], citations: fallback ? fallback.citations : [], actions: fallback ? fallback.actions : []});
    }
    go_.disabled = false;
    save();
    draw();
  }

  fab.onclick = () => { pane.classList.toggle('hidden'); if (!pane.classList.contains('hidden')) { probing = probeWider(); badge(); draw(); input.focus(); } };
  pane.querySelector('#askd-x').onclick = () => pane.classList.add('hidden');
  pane.querySelector('#askd-clear').onclick = () => { if (run) return; history = []; if (agent) agent.reset(); save(); draw(); };
  pane.querySelector('#askd-f').onsubmit = (event) => { event.preventDefault(); const text = input.value; input.value = ''; ask(text); };
  input.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); pane.querySelector('#askd-f').requestSubmit(); } });
  window.AskDeals = {ask, wider: wider_, missions: MISSIONS, open() { pane.classList.remove('hidden'); draw(); }};
})();
