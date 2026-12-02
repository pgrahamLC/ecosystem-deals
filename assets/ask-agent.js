/* Ask Deals, agent mode. Claude decides which tools to call; the tools run here, in the browser, against the
   same engine and data as the rest of the site; Claude answers from the results. The AI key never reaches this
   page: each model call goes through the server function (supabase/functions/ask-deals), which owns the system
   prompt and the tool definitions. This file owns the tool code and the loop.

   Tool names here must match TOOLS in the server function (a test checks it).
   The conversation is append-only: assistant turns are sent back exactly as received. */
(function (root) {
  'use strict';

  const MAX_STEPS = 8;          // model calls per question
  const MAX_MESSAGES = 40;      // start a fresh conversation after this many entries
  const MAX_RESULT_CHARS = 14000;

  const AREAS = {
    Manchester: /manchester|salford|stockport|oldham|bolton|rochdale|wigan|bury|tameside|trafford/i,
    Liverpool: /liverpool|merseyside|wirral|knowsley|sefton|st helens/i, Cheshire: /cheshire|warrington|halton/i,
    Birmingham: /birmingham|solihull|sandwell|dudley|walsall/i, Bristol: /bristol|north somerset|weston/i,
    Cheltenham: /cheltenham|gloucester|tewkesbury|stroud/i, Edinburgh: /edinburgh|lothian/i, Glasgow: /glasgow|lanark/i
  };
  function areaOf(text) { const t = String(text || ''); return Object.keys(AREAS).find(function (a) { return AREAS[a].test(t); }) || ''; }
  function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
  function round(v) { return v == null || !isFinite(v) ? null : Math.round(v); }
  function pct(v) { return v == null || !isFinite(v) ? null : Math.round(v * 1000) / 10; }
  function clampInt(v, lo, hi, dflt) { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : dflt; }
  function passes(u) { return !!(u && u.ok && (u.verdict.key === 'clear' || u.verdict.key === 'pass')); }
  function suspect(u) { return !!u.priceFlag || !!u.noMedian || (u.ceiling != null && u.ceiling > 2 * u.price); }

  function siteIn(s, area) {
    if (!area) return true;
    if (area === 'Manchester' && s.site.region === 'GM') return true;
    return (AREAS[area] || new RegExp(area, 'i')).test([s.site.town, s.site.city, s.site.address].join(' '));
  }
  function siteRow(s) {
    const u = s.uw, c = (s.contracts || [])[0];
    return {
      address: s.site.address, town: s.site.town || s.site.city || '', postcode: s.site.postcode || '',
      home: (u.mix && u.mix.units > 1 ? u.mix.units + ' homes' : (u.mix && u.mix.beds && u.mix.beds !== 'shared' ? u.mix.beds + '-bed ' : '') + (s.site.form || 'home')) + (u.mix && u.mix.assumed ? ' (beds assumed)' : ''),
      guide_price: round(u.price), max_bid: round(u.ceiling), verdict_at_guide: u.verdict ? u.verdict.label : 'Not underwritten',
      yield_on_cost_pct: pct(u.netYield), rent_to_us_per_year: round(u.rent), best_contract: c ? c.req.name : null,
      contracts_it_fits: (s.contracts || []).length, price_looks_unreliable: suspect(u) || undefined,
      auction_date: s.site.date || undefined, listing: s.site.url || undefined
    };
  }
  function findSite(query, e) {
    const words = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1; });
    if (!words.length) return null;
    let best = null, bestScore = 0;
    e.R.sites.forEach(function (s) {
      const a = String(s.site.address + ' ' + (s.site.postcode || '') + ' ' + (s.site.town || '')).toLowerCase();
      const score = words.filter(function (w) { return a.indexOf(w) >= 0; }).length / words.length;
      if (score > bestScore) { best = s; bestScore = score; }
    });
    return bestScore >= 0.6 ? best : null;
  }
  function needEngine(e) { if (!e || !e.R) throw new Error('The underwriting engine has not loaded on this page yet. Try again in a moment.'); }

  // ---------- tools ----------
  const TOOLS = {
    find_properties: function (input, e) {
      needEngine(e);
      const area = input.area ? areaOf(input.area) || String(input.area) : '';
      const status = ['pass', 'pass_lower_bid', 'all'].indexOf(input.status) >= 0 ? input.status : 'pass';
      const maxPrice = num(input.max_price);
      const limit = clampInt(input.limit, 1, 25, 10);
      const pool = e.R.sites.filter(function (s) { return s.uw.ok && s.contracts.length && siteIn(s, area) && (maxPrice == null || s.uw.price <= maxPrice); });
      const pick = status === 'pass' ? pool.filter(function (s) { return passes(s.uw) && !suspect(s.uw); })
        : status === 'pass_lower_bid' ? pool.filter(function (s) { return s.uw.verdict.key === 'fail' && s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8; })
          : pool;
      pick.sort(function (a, b) { return (passes(b.uw) ? 1 : 0) - (passes(a.uw) ? 1 : 0) || (b.uw.headroom || -9) - (a.uw.headroom || -9); });
      return {area: area || 'all areas', status: status, underwritten_in_scope: pool.length, matching: pick.length, shown: Math.min(limit, pick.length),
        properties: pick.slice(0, limit).map(siteRow), s106_excluded_from_all_lists: true};
    },

    get_property: function (input, e) {
      needEngine(e);
      const s = findSite(input.query, e);
      if (!s) return {found: false, note: 'No underwritten property matches. Use a street name or postcode from find_properties.'};
      const u = s.uw, row = siteRow(s);
      if (!u.ok) return Object.assign(row, {found: true, not_underwritten_because_missing: u.missing || []});
      const gates = (u.run && u.run.gates && u.run.gates.gates) || [];
      const E = root.EngineModel;
      const purchase = E && E.purchase ? E.purchase(u) : null, bridge = E && E.bridge ? E.bridge(u) : null;
      return Object.assign(row, {
        found: true, verdict_reason: u.verdict.why || '',
        hurdles_failed: gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n + ' ' + g.name; }),
        hurdles_needing_evidence: gates.filter(function (g) { return g.status === 'amber'; }).map(function (g) { return g.n + ' ' + g.name; }),
        rent_basis: u.incomeWhy || '', all_in_cost: round(u.allIn), noi_per_year: round(u.noi),
        purchase_costs: purchase ? purchase.rows.map(function (r) { return {line: r.label, amount: round(r.value)}; }) : undefined,
        net_cash_per_year: bridge ? round(bridge.netCash) : undefined, cash_on_cash_pct: bridge ? pct(bridge.cashOnCash) : undefined,
        contracts: (s.contracts || []).slice(0, 8).map(function (c) { return {name: c.req.name, buyer: c.req.buyer, stage: c.stage.label, closes: c.stage.deadline || undefined}; }),
        confidence_note: u.confidenceWhy || undefined
      });
    },

    list_contracts: function (input, e) {
      needEngine(e);
      const E = root.EngineModel;
      const area = input.area ? areaOf(input.area) || String(input.area) : '';
      const when = ['open_now', 'next_6_months', 'later', 'all'].indexOf(input.when) >= 0 ? input.when : 'all';
      const near = {Manchester: /\bGM\b|GMCA|Greater Manchester|North West|\bNW\b/i, Bristol: /South Gloucestershire|North Somerset|BNSSG|South West/i,
        Cheltenham: /Gloucestershire/i, Liverpool: /Merseyside|North West/i, Birmingham: /West Midlands|WMCA/i, Glasgow: /Scotland/i, Edinburgh: /Scotland/i, Cheshire: /North West/i};
      const inArea = function (c) {
        if (!area || c.req.national) return true;
        const blob = [c.req.name, c.req.buyer, c.req.geography, (c.req.towns || []).join(' '), (c.req.regions || []).join(' ')].join(' ');
        return (AREAS[area] || new RegExp(area, 'i')).test(blob) || (near[area] ? near[area].test(blob) : false);
      };
      const bucketOf = {now: 'open_now', soon: 'next_6_months', next: 'later', later: 'later', unknown: 'no_date'};
      const rows = [];
      E.forecast(e.R, e.bip).forEach(function (b) {
        b.rows.forEach(function (r) {
          const c = r.contract;
          if (!inArea(c)) return;
          const bucket = bucketOf[b.key] || b.key;
          if (when !== 'all' && bucket !== when) return;
          rows.push({name: c.req.name, buyer: c.req.buyer, stage: c.stage.label, when: bucket, timing: r.label, timing_is_estimate: !r.stated,
            value_gbp: num(c.fw.value_gbp) || undefined, term_years: c.req.termYears || undefined, rent_published: c.req.annualRent || c.req.rentNote || undefined,
            our_properties_that_pass: c.matches.filter(function (m) { return passes(m.uw) && !suspect(m.uw) && siteIn(m, area); }).length,
            partners_holding_it: (c.req.holders || []).length});
        });
      });
      const fresh = E.bipNew ? E.bipNew(e.R, e.bip) : [];
      return {area: area || 'all areas', when: when, count: rows.length, contracts: rows.slice(0, 20), more_not_shown: Math.max(0, rows.length - 20),
        new_bip_tracker_notices_not_yet_on_file: fresh.length, tenders_last_pulled: e.bip && e.bip.fetched || undefined};
    },

    find_distressed_owners: function (input, e) {
      const owners = e && e.owners || [];
      if (!owners.length) return {loaded: false, note: 'The landlord records have not loaded in this browser. Ask the user to open the Leads screen once, then try again.'};
      const area = input.area ? areaOf(input.area) || String(input.area) : '';
      const proc = {receiver: /receiver/i, administration: /administration/i, liquidation: /liquidation|winding/i}[input.process] || null;
      const band = input.band === 'C' ? 'C' : 'A';
      const CL = root.lcCurrentLot;
      const inArea = function (o) { return !area || (AREAS[area] || new RegExp(area, 'i')).test(String(o.districts || '') + ' ' + String(o.address || '')); };
      const list = owners.filter(function (o) { return o.A && o.A.level === (band === 'A' ? 'd' : 's') && inArea(o); })
        .filter(function (o) { return band !== 'A' || !proc || o.A.ongoing.some(function (p) { return proc.test(p.name); }); })
        .sort(function (a, b) { return (b.titles || 0) - (a.titles || 0); });
      return {band: band, meaning: band === 'A' ? 'Fact: live insolvency process on the Companies House record' : 'Estimate: warning signs only, owner still in control',
        area: area || 'all areas', count: list.length,
        owners: list.slice(0, 12).map(function (o) {
          return {name: o.name, company_no: o.company_no, titles_held: o.titles || 0, where: String(o.districts || '').slice(0, 80),
            signs: band === 'A' ? o.A.ongoing.map(function (p) { return p.name + (p.start ? ' since ' + p.start.date + ' (' + p.start.code + ')' : ''); })
              : (o.A.S || []).map(function (x) { return String(x.t).replace(/<[^>]+>/g, ''); }).slice(0, 5),
            s106_or_registered_provider: CL && CL.isRpOwner && CL.isRpOwner(o) ? true : undefined};
        }),
        more_not_shown: Math.max(0, list.length - 12),
        insolvency_last_checked: e.insolvency && e.insolvency.updated ? e.insolvency.updated : 'weekly check not running; last full scan October 2026'};
    },

    lead_offer: function (input, e) {
      needEngine(e);
      const F = root.LCLeadFit;
      if (!F || !e.fitPrep) throw new Error('Lead matching is not loaded.');
      const r = F.compute({addr: String(input.address || ''), pc: String(input.postcode || ''), city: areaOf(input.address + ' ' + (input.area || '')) || '', n: clampInt(input.homes, 1, 500, 1)}, e.fitPrep);
      if (r.skip) return {underwritten: false, reason: r.skip};
      return {underwritten: !!r.ok, missing: r.ok ? undefined : r.missing, homes: r.units,
        estimated_value: round(r.value), value_basis: r.valueWhy || 'Land Registry district median; not an asking price',
        max_offer_that_passes: round(r.maxOffer), per_home: round(r.perHome), passes_at_estimated_value: r.passesAtValue,
        rent_to_us_per_year: round(r.rent), rent_basis: r.rentWhy, assumptions: [r.mixWhy, r.formWhy].filter(Boolean).join(' '),
        contracts: r.contracts.slice(0, 8).map(function (c) { return {name: c.name, stage: c.stage, closes: c.deadline || undefined, partners_on_it: c.holders}; }),
        contracts_total: r.contracts.length};
    },

    underwrite: function (input, e) {
      needEngine(e);
      const E = root.EngineModel, MM = root.MatchModel;
      const price = num(input.price);
      if (!(price > 0)) throw new Error('price is required, in pounds.');
      const pc = String(input.postcode || '').toUpperCase().trim();
      const homes = clampInt(input.homes, 1, 500, 1);
      const form = ['flat', 'house', 'hmo'].indexOf(input.home_type) >= 0 ? input.home_type : 'unknown';
      const place = MM.placeOf({address: String(input.address || ''), postcode: pc, city: String(input.area || '')});
      const site = {id: 'ask:' + pc + ':' + price, channel: 'ask', live: true, address: String(input.address || pc), postcode: pc, city: String(input.area || ''),
        town: place.town, region: place.region, guide: price, guideBasis: 'guide', form: form, beds: input.beds ? clampInt(input.beds, 1, 6, 2) : null, units: homes > 1 ? homes : undefined};
      // annual_rent is the rent that reaches us for the whole purchase. The engine takes contract income per home
      // and applies our share, so convert back.
      const rent = num(input.annual_rent);
      const a = E.config(e.ctx.gates, e.ctx.assumptions);
      const units = (E.unitMix(site, a) || {}).units || homes;
      const u = E.underwrite(site, e.ctx, rent > 0 ? {annualRent: rent / units / (a.ownerSharePct / 100), termYears: null} : null, {});
      if (!u.ok) return {underwritten: false, missing: u.missing, note: 'Give annual_rent if there is no housing allowance on file for this postcode.'};
      E.addCeiling(u, e.ctx, {});
      const gates = u.run.gates.gates || [];
      return {underwritten: true, price: round(price), homes: (u.mix && u.mix.units) || homes, verdict: u.verdict.label, verdict_reason: u.verdict.why || '',
        max_bid: round(u.ceiling), yield_on_cost_pct: pct(u.netYield), all_in_cost: round(u.allIn), rent_to_us_per_year: round(u.rent), rent_basis: u.incomeWhy,
        noi_per_year: round(u.noi), purchase_tax: u.costs && u.costs.tax ? {country: u.costs.tax.country, amount: round(u.costs.tax.total)} : undefined,
        hurdles_failed: gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n + ' ' + g.name; }),
        hurdles_needing_evidence: gates.filter(function (g) { return g.status === 'amber'; }).map(function (g) { return g.n + ' ' + g.name; }),
        assumptions: (u.mix && u.mix.why) || ''};
    },

    get_open_deal: function () {
      const G = root.lcGates;
      const raw = G && G.raw ? G.raw() : null;
      if (!raw) return {open: false, note: 'No deal is open in the Deal model. The user can pick an example or use Load a deal there.'};
      const d = G.loaded(), r = G.current(), f = G.figures() || {};
      const plain = G.plain || {}, need = G.need || {};
      return {open: true, title: raw.title || d.title || 'Untitled deal', source: raw.source || undefined, active_scenario: d.scenario || undefined,
        price: num(d.price), rent_per_year: num(d.rent), homes: Array.isArray(raw.homes) ? raw.homes : (raw.portfolio && raw.portfolio.homes) || undefined,
        notes: Array.isArray(raw.notes) ? raw.notes.slice(0, 10) : undefined,
        verdict: r && r.verdict || 'not ready',
        figures: {yield_on_cost_pct: pct(f.yoc), unlevered_irr_pct: pct(f.unlevered), levered_irr_pct: pct(f.levered), equity_multiple: f.multiple == null ? null : Math.round(f.multiple * 100) / 100, interest_cover: f.dscr == null ? null : Math.round(f.dscr * 100) / 100},
        hurdles: r && r.gates ? r.gates.map(function (g) { return {n: g.n, name: (plain[g.n] || [g.name])[0], result: g.status === 'amber' ? 'needs evidence' : g.status, value: g.valueText, threshold: g.thresholdText, evidence_needed: g.status === 'amber' ? need[g.n] || g.evidence : undefined}; }) : [],
        scenarios: (d.scenarios || []).map(function (x) { return {id: x.id, name: x.name, meaning: x.why || undefined, saved_result: x.result ? {verdict: x.result.verdict, yield_on_cost_pct: x.result.yieldOnCostPct, levered_irr_pct: x.result.leveredIrrPct, max_price_numbers_pass: x.result.maxPriceNumbersPass} : undefined}; })};
    },

    test_open_deal: function (input) {
      const G = root.lcGates;
      if (!G || !G.evaluate || !G.raw || !G.raw()) return {open: false, note: 'No deal is open in the Deal model.'};
      const NUMERIC = [2, 3, 4, 6, 7, 8, 9, 10, 11, 12];
      const over = {price: num(input.price), entryYieldPct: num(input.entry_yield_pct), annualRent: num(input.annual_rent), runningCostsPct: num(input.running_costs_pct), exitYieldPct: num(input.exit_yield_pct), ltvPct: num(input.loan_pct)};
      Object.keys(over).forEach(function (k) { if (over[k] == null) delete over[k]; });
      const scn = input.scenario_id ? String(input.scenario_id) : '';
      const run = function (o) { return G.evaluate(scn, o); };
      const shape = function (x) {
        if (!x || x.error || !x.result || !x.result.gates) return {error: (x && (x.error || (x.result && x.result.error))) || 'The deal could not be run.'};
        const f = x.figures || {};
        return {price: round(x.price), rent_per_year: round(x.annualRent), verdict: x.result.verdict, hurdles_cleared: x.result.gates.filter(function (g) { return g.status === 'pass'; }).length,
          hurdles_failed: x.result.gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }),
          hurdles_needing_evidence: x.result.gates.filter(function (g) { return g.status === 'amber'; }).map(function (g) { return g.n; }),
          yield_on_cost_pct: pct(f.yoc), unlevered_irr_pct: pct(f.unlevered), levered_irr_pct: pct(f.levered), equity_multiple: f.multiple == null ? null : Math.round(f.multiple * 100) / 100,
          interest_cover: f.dscr == null ? null : Math.round(f.dscr * 100) / 100, entry_yield_pct: x.entryYield == null ? null : Math.round(x.entryYield * 100) / 100, exit_yield_pct: x.exitYield == null ? null : Math.round(x.exitYield * 100) / 100, noi_per_year: round(x.noi), running_costs_per_year: round(x.runningCosts), all_in_cost: round(x.allIn)};
      };
      const out = {scenario: scn || 'the scenario on screen', changed: over, result: shape(run(over)), nothing_on_screen_was_changed: true};
      if (input.find_max_price) {
        const ok = function (p) { const x = run(Object.assign({}, over, {price: p})); return !!(x && x.result && x.result.gates && x.result.gates.filter(function (g) { return NUMERIC.indexOf(g.n) >= 0; }).every(function (g) { return g.status !== 'fail'; })); };
        const top = (over.price || (G.loaded() && +G.loaded().price) || 1e6) * 1.5;
        let lo = 50000, hi = top, best = null;
        if (ok(lo)) { for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (ok(mid)) { best = mid; lo = mid; } else hi = mid; } }
        out.max_price_at_which_no_numeric_hurdle_fails = best ? Math.floor(best / 5000) * 5000 : null;
        out.max_price_note = 'Numbers only (hurdles 2, 3, 4, 6 to 12). Evidence hurdles still need paper.';
      }
      return out;
    },

    market_lookup: function (input, e) {
      const M = root.AskDealsModel;
      if (!M || !e || !e.files) throw new Error('The market files have not loaded.');
      const area = areaOf(input.area) || String(input.area || '');
      const beds = input.beds ? clampInt(input.beds, 1, 4, 2) + ' bed ' : '';
      const q = {lots: 'current lots ' + beds + (input.max_guide ? 'under £' + Math.round(num(input.max_guide) || 0) + ' ' : '') + 'in ' + area + ' list',
        rent_gap: 'rent gap ' + beds + 'in ' + area, sold_prices: 'sold prices in ' + area, demand: 'temporary accommodation demand in ' + area}[input.topic];
      if (!q) throw new Error('topic must be lots, rent_gap, sold_prices or demand.');
      const r = M.answer(q, e.files);
      return {topic: input.topic, area: area, answer: r.text, sources: (r.citations || []).slice(0, 5)};
    },

    get_hurdles: function () {
      const G = root.lcGates || {}, plain = G.plain || {}, need = G.need || {}, names = (root.AskDealsModel && root.AskDealsModel.HURDLES) || [];
      return {rule: 'All 14 must pass. One fail stops the deal. "Needs evidence" is not a pass.',
        hurdles: names.map(function (n, i) { return {n: i + 1, official_name: n, plain_name: (plain[i + 1] || [])[0], explanation: (plain[i + 1] || [])[1], evidence_that_closes_it: need[i + 1]}; })};
    },

    open_screen: function (input) {
      const map = {buy_list: 'engine/#buy', contracts: 'engine/#contracts', property: 'engine/#property'};
      const views = {leads: 'distress', deal_model: 'deal', market: 'board', comps: 'comps'};
      const s = String(input.screen || '');
      if (map[s]) { if (typeof window !== 'undefined' && window.open) window.open(map[s], '_blank', 'noopener'); return {opened: s, in: 'a new tab'}; }
      if (views[s] && typeof root.viewMode === 'function') { root.lcUserNav = true; root.viewMode(views[s]); return {opened: s}; }
      return {opened: false, note: 'Unknown screen. Use buy_list, contracts, property, leads, deal_model, market or comps.'};
    }
  };

  const LABEL = {find_properties: 'the buy list', get_property: 'a property', list_contracts: 'contracts', find_distressed_owners: 'distressed owners',
    lead_offer: 'a lead', underwrite: 'the underwriting engine', get_open_deal: 'the open deal', test_open_deal: 'a what-if on the deal',
    market_lookup: 'market data', get_hurdles: 'the 14 hurdles', open_screen: 'a screen', web_search: 'the web'};

  function runTool(name, input, ectx) {
    const fn = TOOLS[name];
    if (!fn) return {content: JSON.stringify({error: 'Unknown tool ' + name}), is_error: true};
    try {
      const text = JSON.stringify(fn(input && typeof input === 'object' ? input : {}, ectx || {}));
      if (text.length > MAX_RESULT_CHARS) return {content: JSON.stringify({error: 'The result is too large to return. Narrow the request (an area, a lower limit, or one property).'}), is_error: true};
      return {content: text};
    } catch (err) {
      return {content: JSON.stringify({error: String(err && err.message || err)}), is_error: true};
    }
  }

  // ---------- the loop ----------
  function create() {
    let messages = [];
    function reset() { messages = []; }
    // post(messages) -> Promise<{content, stop_reason}>; ectx() -> the engine context; onStep(label) for progress.
    async function ask(question, opts) {
      if (messages.length >= MAX_MESSAGES) reset();
      const start = messages.length;
      const today = new Date().toISOString().slice(0, 10);
      messages.push({role: 'user', content: (start === 0 ? 'Today is ' + today + '. ' : '') + String(question)});
      const steps = [], sources = [];
      try {
        for (let i = 0; i < MAX_STEPS; i++) {
          const res = await opts.post(messages);
          if (!res || !Array.isArray(res.content)) throw new Error('The AI returned nothing.');
          messages.push({role: 'assistant', content: res.content});
          res.content.forEach(function (b) {
            if (b.type === 'server_tool_use' && b.name === 'web_search') steps.push('web_search');
            if (b.type === 'text') (b.citations || []).forEach(function (c) { if (c && /^https?:\/\//i.test(c.url || '') && sources.length < 6 && !sources.some(function (x) { return x.href === c.url; })) sources.push({label: String(c.title || c.url).slice(0, 48), href: c.url}); });
          });
          const text = res.content.filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('').trim();
          if (res.stop_reason === 'pause_turn') continue;
          if (res.stop_reason !== 'tool_use') {
            if (res.stop_reason === 'refusal') return {text: 'The AI declined to answer that. Try asking in a different way, or use the site screens.', steps: steps, sources: sources, stop: 'refusal'};
            return {text: text + (res.stop_reason === 'max_tokens' ? '\n(The answer was cut short. Ask for a narrower list.)' : ''), steps: steps, sources: sources, stop: res.stop_reason};
          }
          const calls = res.content.filter(function (b) { return b.type === 'tool_use'; });
          const ectx = opts.ectx ? await opts.ectx() : {};
          const results = calls.map(function (b) {
            steps.push(b.name);
            if (opts.onStep) opts.onStep(LABEL[b.name] || b.name);
            const r = runTool(b.name, b.input, ectx);
            const block = {type: 'tool_result', tool_use_id: b.id, content: r.content};
            if (r.is_error) block.is_error = true;
            return block;
          });
          messages.push({role: 'user', content: results});   // all results in one message
        }
        return {text: 'That took more steps than allowed. Ask a narrower question.', steps: steps, sources: sources, stop: 'step_limit'};
      } catch (err) {
        messages = messages.slice(0, start);   // drop the failed turn whole, so the history stays valid
        throw err;
      }
    }
    return {ask: ask, reset: reset, size: function () { return messages.length; }};
  }

  root.AskAgent = Object.freeze({create: create, runTool: runTool, toolNames: Object.keys(TOOLS), LABEL: LABEL, areaOf: areaOf});
})(typeof globalThis !== 'undefined' ? globalThis : this);
