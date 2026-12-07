/* Ask Deals, agent mode. Claude decides which tools to call; the tools run here, in the browser, against the
   same engine and data as the rest of the site; Claude answers from the results. The AI key never reaches this
   page: each model call goes through the server function (supabase/functions/ask-deals), which owns the system
   prompt and the tool definitions. This file owns the tool code and the loop.

   Tool names here must match TOOLS in the server function (a test checks it).
   The conversation is append-only: assistant turns are sent back exactly as received. */
(function (root) {
  'use strict';

  const MAX_STEPS = 25;         // model calls per question: enough for a multi-step job (shortlist, simulate, compare, act)
  const MAX_MESSAGES = 100;     // start a fresh conversation after this many entries
  const MAX_RESULT_CHARS = 24000;
  const MAX_CONVERSATION_CHARS = 900000;   // above this, older tool results are shortened before the next call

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
  // Why a property may not be put forward as a recommendation, in plain English. Empty means every figure the
  // max bid depends on has been checked: the guide, size and date on the auctioneer's own page, the guide against
  // local sold prices, and a stated (not assumed) bedroom count.
  const NOT_READY = {
    not_checked_on_auction_page: 'The guide price, bedrooms and auction date have not been checked against the auctioneer\'s own page (or the source\'s terms do not allow us to read it automatically). Open the listing and confirm them.',
    guide_far_below_local_sold_prices: 'The guide is under 35% of what homes usually sell for in this postcode district. That usually means the listing figure is wrong, or the sale is a short lease, shared ownership or only part of the property.',
    bedrooms_guessed: 'The number of bedrooms is not stated, so it was assumed. The rent and the max bid depend on it.',
    no_local_sold_prices: 'There are no recent sold prices for this postcode area (Land Registry does not cover Scotland), so the guide cannot be sense-checked.',
    max_bid_over_twice_guide: 'The max bid works out at more than twice the guide, which usually means something about the listing is wrong or unusual.'
  };
  function notReady(s) {
    const u = s.uw || {}, site = s.site || {}, out = [];
    if (site.channel === 'auction' && site.checked === false) out.push('not_checked_on_auction_page');
    if (u.priceFlag) out.push('guide_far_below_local_sold_prices');
    if (u.mix && u.mix.assumed) out.push('bedrooms_guessed');
    if (u.noMedian) out.push('no_local_sold_prices');
    if (u.ceiling != null && u.price && u.ceiling > 2 * u.price) out.push('max_bid_over_twice_guide');
    return out;
  }
  function ready(s) { return passes(s.uw) && !notReady(s).length; }

  // Plain-English distress signal and contract fit, so an answer never implies a property is distressed or suits a
  // contract without saying why.
  function distressText(s) {
    const site = s.site || {};
    if (site.band === 'A' || site.band === 'B') return 'Yes: ' + (site.bandWhy || 'the listing names a receiver, lender or insolvency practitioner as the seller') + '.';
    if (site.band === 'C') return 'Possibly: ' + (site.bandWhy || 'it is on a watchlist') + '.';
    return 'None recorded. Nothing in the listing says the seller is a lender, a receiver or an insolvent company, so treat it as an ordinary auction sale.';
  }
  function fitText(s) {
    const c = (s.contracts || [])[0];
    if (!c) return '';
    const m = (c.matches || []).filter(function (x) { return x.site && s.site && x.site.id === s.site.id; })[0];
    const parts = m && m.fit && m.fit.parts ? m.fit.parts.filter(function (p) { return p.key === 'location' || p.key === 'type'; }).map(function (p) { return p.reason; }) : [];
    return parts.join(' ');
  }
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
      yield_on_cost_pct: pct(u.netYield), rent_to_us_per_year: round(u.rent), best_contract: c ? String(c.req.name).slice(0, 90) : null,
      contracts_it_fits: (s.contracts || []).length, price_looks_unreliable: suspect(u) || undefined,
      auction_date: s.site.date || undefined, listing: s.site.url || undefined,

      your_figures: s.site.edited ? s.site.edited.join(', ') : undefined,
      distress_signal: distressText(s).split('.')[0],
      why_it_matches_the_contract: fitText(s) ? fitText(s).slice(0, 110) : undefined,
      ready_to_recommend: ready(s),
      not_ready_because: notReady(s).length ? notReady(s) : undefined,
      bedrooms_assumed: (u.mix && u.mix.assumed) || undefined,
      figures_checked_on_auction_page: s.site.channel === 'auction' ? !!s.site.checked : undefined,
      corrected_from_auction_page: s.site.corrections || undefined
    };
  }
  function findSite(query, e) {
    const words = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (w) { return w.length > 1; });
    if (!words.length) return null;
    const ql = String(query).toLowerCase();
    let best = null, bestScore = 0;
    e.R.sites.forEach(function (s) {
      const a = String(s.site.address + ' ' + (s.site.postcode || '') + ' ' + (s.site.town || '')).toLowerCase();
      let score = words.filter(function (w) { return a.indexOf(w) >= 0; }).length / words.length;
      // Two lots on one street share most words: the one whose first address line and postcode appear in the
      // question wins, so "12 X Street M1 1AA" never opens 14 X Street.
      const first = String(s.site.address).split(',')[0].toLowerCase().trim();
      if (first && ql.indexOf(first) >= 0) score += 0.5;
      if (s.site.postcode && ql.indexOf(String(s.site.postcode).toLowerCase()) >= 0) score += 0.25;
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
      const status = ['pass', 'pass_lower_bid', 'check_first', 'no_contract', 'all'].indexOf(input.status) >= 0 ? input.status : 'pass';
      const maxPrice = num(input.max_price);
      const limit = clampInt(input.limit, 1, 25, 10);
      const inScope = function (s) { return s.uw.ok && siteIn(s, area) && (maxPrice == null || s.uw.price <= maxPrice); };
      const pool = e.R.sites.filter(function (s) { return inScope(s) && s.contracts.length; });
      const pick = status === 'pass' ? pool.filter(ready)
        : status === 'pass_lower_bid' ? pool.filter(function (s) { return s.uw.verdict.key === 'fail' && s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8; })
          : status === 'check_first' ? pool.filter(function (s) { return passes(s.uw) && !ready(s); })
            : status === 'no_contract' ? e.R.sites.filter(function (s) { return inScope(s) && !s.contracts.length; })
              : pool;
      const checkFirst = pool.filter(function (s) { return passes(s.uw) && !ready(s); }).length;
      pick.sort(function (a, b) { return (ready(b) ? 2 : passes(b.uw) ? 1 : 0) - (ready(a) ? 2 : passes(a.uw) ? 1 : 0) || (b.uw.headroom || -9) - (a.uw.headroom || -9); });
      return {area: area || 'all areas', status: status, underwritten_in_scope: pool.length, matching: pick.length, shown: Math.min(limit, pick.length),
        properties: pick.slice(0, limit).map(siteRow), s106_excluded_from_all_lists: true,
        clear_the_numbers_but_check_price_first: status === 'pass' ? checkFirst : undefined,
        check_first_means: (status !== 'pass' || !pick.length) && checkFirst ? 'These clear the numbers on paper but are NOT recommendations: at least one figure the max bid depends on is unchecked or looks wrong. Each one lists why in not_ready_because. Never present them as recommendations.' : undefined,
        not_ready_meanings: pick.slice(0, limit).some(function (x) { return notReady(x).length; }) ? NOT_READY : undefined,
        rule: 'Only properties with ready_to_recommend true may be recommended. Present any other property as needing checks first, with its not_ready_because reasons.'};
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
        confidence_note: u.confidenceWhy || undefined,
        not_ready_explained: notReady(s).map(function (k) { return NOT_READY[k]; }),
        distress_signal: distressText(s),
        why_it_matches_the_contract: fitText(s) || undefined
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
            our_properties_that_pass: c.matches.filter(function (m) { return ready(m) && siteIn(m, area); }).length,
            partners_holding_it: (c.req.holders || []).length});
        });
      });
      const fresh = E.bipNew ? E.bipNew(e.R, e.bip) : [];
      const out = {area: area || 'all areas', when: when, count: rows.length, contracts: rows.slice(0, 20), more_not_shown: Math.max(0, rows.length - 20),
        new_bip_tracker_notices_not_yet_on_file: fresh.length, tenders_last_pulled: e.bip && e.bip.fetched || undefined};
      // The weekly pull from the two official tender services: keyword matches a person has not reviewed yet.
      const off = E.officialNew && e.official ? E.officialNew(e.R, e.bip, e.official) : null;
      if (off && off.checked) {
        const brief = function (n) {
          return {title: n.title, buyer: n.buyer, source: n.source, status: n.kind === 'open' ? 'open for bids' : n.kind === 'pre-market' ? 'before the tender' : 'awarded', closes: n.deadline || undefined, published: n.published,
            value_gbp: n.value || undefined, won_by: n.suppliers && n.suppliers.length ? n.suppliers.slice(0, 3) : undefined, we_were_watching_it: n.watched || undefined, keyword_only_in_description: n.in_title === false || undefined,
            stated_in_the_notice: E.detailLine && n.detail ? E.detailLine(n.detail) || undefined : undefined, link: n.url};
        };
        out.official_notices_to_review = {source: 'Find a Tender and Contracts Finder, weekly keyword pull; unreviewed leads, not confirmed contracts', checked: off.checked, count: off.tenders.length,
          notices: off.tenders.slice(0, 10).map(brief), recent_awards: off.awards.slice(0, 6).map(brief)};
      }
      // Both sources as one book: BiP Tracker rows paired with the official notice, and the figures worked from the pair.
      const book = E.tenderBook && (e.bip || e.official) ? E.tenderBook(e.R, e.bip, e.official) : null;
      if (book && book.rows.length) {
        const st = book.stats;
        out.tender_market = {source: 'BiP Tracker paired with Find a Tender and Contracts Finder; values are the totals buyers state', open_for_bids: st.open, open_stated_value_gbp: st.open_value, closing_within_30_days: st.closing_30_days,
          next_deadline: st.next_deadline, before_the_tender: st.pre_market, closed_award_awaited: st.awaiting_award, awards_last_four_months: st.awards, typical_term_years: st.median_term_years,
          typical_term_with_extensions_years: st.median_max_term_years, typical_days_to_bid: st.median_days_to_bid, by_region: st.by_region, who_is_winning: st.winners.slice(0, 5), notices_on_both_sources: st.sources.both,
          what_it_says: st.takeaways,
          live_notices: book.rows.filter(function (r) { return r.kind !== 'closed' && inArea({req: {name: r.title, buyer: r.buyer, geography: r.area, national: r.region === 'UK'}}); }).slice(0, 12).map(function (r) {
            return {title: r.title, buyer: r.buyer, status: r.kind === 'open' ? 'open for bids' : 'before the tender', closes: r.deadline || undefined, value_gbp: r.value || undefined, area: r.area || undefined,
              on_our_contract_list: r.on_contract_list || undefined, stated_in_the_official_notice: E.detailLine(r.detail) || undefined, links: r.links.map(function (l) { return l.url; })};
          })};
      }
      return out;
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
            s106_or_registered_provider: CL && CL.isRpOwner && CL.isRpOwner(o) ? true : undefined,
            who_is_handling: (function () {
              const rec = e.insolvency && e.insolvency.companies && e.insolvency.companies[String(o.company_no || '').replace(/^0+/, '').toUpperCase()];
              return rec && rec.practitioners ? rec.practitioners.slice(0, 3).map(function (p) { return p.name + ' (' + p.role + ', ' + p.office + ')'; }) : undefined;
            })()};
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


    // ---------- more to look at ----------
    simulate_property: function (input, e) {
      needEngine(e);
      const E = root.EngineModel;
      const s = findSite(input.query, e);
      if (!s) return {found: false, note: 'No underwritten property matches. Use a street name or postcode from find_properties.'};
      if (!s.uw.ok) return {found: true, simulated: false, missing: s.uw.missing || []};
      if (s.uw.ceiling === undefined) E.addCeiling(s.uw, e.ctx, {});
      const r = E.simulate(s.uw, e.ctx, {}, {bid: true});
      if (!r) return {found: true, simulated: false};
      const band = function (b) { return b ? {low: pct(b.p10), middle: pct(b.p50), high: pct(b.p90)} : null; };
      return {found: true, address: s.site.address, guide_price: round(s.uw.price), base_case_max_bid: round(s.uw.ceiling), runs: r.runs,
        chance_no_hurdle_fails_at_guide_pct: Math.round(r.passRate * 100), bid_that_passes_8_runs_in_10: round(r.bid),
        return_after_loan_pct: band(r.levered), yield_on_cost_pct: band(r.yieldOnCost),
        what_moves_it_most: r.drivers.filter(function (d) { return d.share >= 0.05; }).slice(0, 4).map(function (d) { return d.label + ' ' + Math.round(d.share * 100) + '%'; }),
        bed_count_varied: r.bedsVaried,
        ranges_used: 'Rent ' + r.ranges.rentPct[0] + '% to +' + r.ranges.rentPct[2] + '%, voids ' + r.ranges.voidPct[0] + '-' + r.ranges.voidPct[2] + '%, works ' + r.ranges.worksPct[0] + '% to +' + r.ranges.worksPct[2] + '%, exit yield ' + r.ranges.exitYieldPts[0] + ' to +' + r.ranges.exitYieldPts[2] + ' points, interest ' + r.ranges.ratePts[0] + ' to +' + r.ranges.ratePts[2] + ' points.',
        caution: 'The ranges are assumptions. The simulation cannot see a short lease or a part interest.'};
    },

    compare_properties: function (input, e) {
      needEngine(e);
      const E = root.EngineModel;
      const qs = (Array.isArray(input.queries) ? input.queries : []).slice(0, 5);
      if (qs.length < 2) throw new Error('Give 2 to 5 properties in queries.');
      return {properties: qs.map(function (q) {
        const s = findSite(q, e);
        if (!s) return {query: q, found: false};
        const u = s.uw;
        if (!u.ok) return {query: q, found: true, address: s.site.address, underwritten: false, missing: u.missing || []};
        if (u.ceiling === undefined) E.addCeiling(u, e.ctx, {});
        const sim = E.simulate(u, e.ctx, {}, {});
        const br = E.bridge ? E.bridge(u) : null;
        const gates = u.run.gates.gates || [];
        return Object.assign(siteRow(s), {found: true, net_cash_per_year: br ? round(br.netCash) : undefined, all_in_cost: round(u.allIn),
          hurdles_failed: gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }),
          passes_in_pct_of_300_simulations: sim ? Math.round(sim.passRate * 100) : undefined});
      })};
    },

    sold_prices: function (input, e) {
      const q = String(input.postcode || input.area || '').toUpperCase().replace(/\s+/g, ' ').trim();
      const type = {flat: 'F', terraced: 'T', semi: 'S', detached: 'D'}[input.home_type] || 'all';
      const C = root.lcComps, sum = C && C.state && C.state.summary;
      const full = q.match(/^([A-Z]{1,2}\d{1,2}[A-Z]?) ?(\d)[A-Z]{2}$/), part = q.match(/^([A-Z]{1,2}\d{1,2}[A-Z]?)(?: (\d))?$/);
      const district = full ? full[1] : part ? part[1] : '', sector = full ? full[1] + ' ' + full[2] : part && part[2] ? part[1] + ' ' + part[2] : '';
      const shape = function (years, label) {
        const ys = Object.keys(years || {}).sort();
        const partial = String(sum && sum.retrieved || '').slice(0, 4);
        const done = ys.filter(function (y) { return y < partial; });
        const last = done[done.length - 1], prev = done[done.length - 2], first = ys[0];
        const at = function (y) { const x = years[y] && years[y][type]; return x && x.median != null ? x : null; };
        const a = at(last), b = prev && at(prev), f = at(first), now = at(partial);
        return {area: label, home_type: input.home_type || 'all', year: last, median: a ? a.median : null, middle_half: a && a.p25 != null ? [a.p25, a.p75] : null, sales: a ? a.n : (years[last] && years[last][type] ? years[last][type].n : 0),
          change_on_year_pct: a && b ? pct(a.median / b.median - 1) : null, since_first_year: f && a ? {year: first, median: f.median, change_pct: pct(a.median / f.median - 1)} : null,
          this_year_so_far: now ? {median: now.median, sales: now.n} : null, note: a ? undefined : 'Fewer than 5 sales: no median.'};
      };
      if (sum && (sector || district)) {
        const places = Object.keys(sum.places);
        const inSector = sector && places.find(function (c) { return sum.places[c].postcode_sectors[sector]; });
        if (inSector) return Object.assign(shape(sum.places[inSector].postcode_sectors[sector], 'postcode sector ' + sector), {source: 'HM Land Registry Price Paid, standard sales of existing homes'});
        const inDistrict = district && places.find(function (c) { return sum.places[c].postcode_districts[district]; });
        if (inDistrict) return Object.assign(shape(sum.places[inDistrict].postcode_districts[district], 'postcode district ' + district), {source: 'HM Land Registry Price Paid, standard sales of existing homes'});
      }
      const area = areaOf(input.area || '');
      const key = {Manchester: 'Manchester', Bristol: 'Bristol', Cheltenham: 'Cheltenham', Liverpool: 'Liverpool', Cheshire: 'Cheshire', Birmingham: 'Birmingham'}[area];
      if (sum && key && sum.places[key]) return Object.assign(shape(sum.places[key].local_authority, key), {source: 'HM Land Registry Price Paid, standard sales of existing homes'});
      const prices = (e && e.ctx && e.ctx.prices) || (e && e.files && e.files.prices);
      const row = prices && prices.districts && prices.districts[district];
      if (row) return {area: 'postcode district ' + district, median_all: row.all_med, median_flats: row.flat_med, median_terraced: row.terr_med, sales: row.sales, window: prices.window || undefined, source: 'HM Land Registry Price Paid (district medians)'};
      return {found: false, note: /^(EH|G|KY|FK|ML|PA|KA|DD|AB|IV)\d/.test(q) ? 'Scotland is not in Land Registry Price Paid, so there are no sold prices on file.' : 'No sold prices on file for that place. Covered: Greater Manchester, Bristol, Cheltenham, Liverpool, Cheshire, Birmingham.'};
    },

    find_lenders: function (input) {
      const L = root.LCLenders;
      if (!L || !L.ensure) return {loaded: false, note: 'The loan records are only available on the main site.'};
      return L.ensure().then(function (d) {
        const want = String(input.lender || '').toLowerCase().trim();
        if (want) {
          const r = d.rows.find(function (x) { return x.name.toLowerCase().indexOf(want) >= 0 || x.key.toLowerCase().indexOf(want) >= 0; });
          if (!r) return {found: false, note: 'No private lender by that name. Call find_lenders without a lender for the list.'};
          let owners = {};
          try { owners = typeof D !== 'undefined' && D && D.ownersByKey ? D.ownersByKey : {}; } catch (err) { owners = {}; }
          return {found: true, lender: r.name, kind: r.kind, borrowers: r.borrowers, live_loans: r.loans, bridging_12_months_plus: r.overdue, borrowers_in_insolvency: r.insolvent,
            borrower_list: r.owners.slice(0, 15).map(function (b) { const o = owners[b.key] || {}; return {name: r.kind === 'private' ? undefined : o.name, company_no: o.company_no, where: String(o.districts || '').slice(0, 70), homes_held: o.titles || 0, loans_from_this_lender: b.loans, bridging_12_months_plus: b.overdue, oldest_loan_months: b.oldestMonths, status: o.distress_class || undefined}; }),
            note: 'A registered charge shows a loan exists, not its size, term or a default.'};
        }
        const limit = clampInt(input.limit, 1, 25, 12);
        return {lenders: d.rows.length, owners_with_such_loans: d.totals.borrowers, bridging_loans_12_months_plus: d.totals.overdue,
          list: d.rows.slice(0, limit).map(function (r) { return {lender: r.name, kind: r.kind, borrowers: r.borrowers, homes_held: r.homes, live_loans: r.loans, bridging_12_months_plus: r.overdue, oldest_months: r.oldestMonths, borrowers_in_insolvency: r.insolvent}; }),
          note: 'Bridging loans usually run about 12 months; one still registered after that suggests the owner has not refinanced or sold. Private individuals are counted together, not named.'};
      });
    },

    // ---------- actions: these change things in this user's browser only, and say how to undo them ----------
    build_deal: function (input, e) {
      const G = root.lcGates;
      if (!G || !G.load) return {done: false, note: 'The Deal model is only on the main site.'};
      let title = String(input.title || '').trim(), price = num(input.price), rent = num(input.annual_rent), homes = clampInt(input.homes, 1, 500, 1);
      let running = num(input.running_costs_pct), notes = [];
      if (input.from_property) {
        needEngine(e);
        const s = findSite(input.from_property, e);
        if (!s || !s.uw.ok) return {done: false, note: 'That property is not on file or not underwritten. Give the figures instead.'};
        const u = s.uw;
        title = title || s.site.address.split(',').slice(0, 2).join(',');
        price = price || u.price; rent = rent || u.rent; homes = (u.mix && !u.mix.shared ? u.mix.units : 1) || homes;
        if (running == null && u.rent > 0) running = Math.round((u.costs.opex.total / u.rent) * 1000) / 10;
        notes.push('Built by Ask Deals from the Buy list property ' + s.site.address + '. Rent and running costs are the engine figures: ' + (u.incomeWhy || '') + ' Change them under Inputs if you know better.');
      }
      if (!(rent > 0)) return {done: false, note: 'annual_rent is required: the rent that reaches us for the whole purchase, a year.'};
      if (!(price > 0) && !(num(input.entry_yield_pct) > 0)) return {done: false, note: 'Give a price, or an entry_yield_pct to work the price back from the rent.'};
      if (Array.isArray(input.notes)) notes = notes.concat(input.notes.map(String));
      const deal = {schema: 'ed-deal-1', title: title || 'Deal built by Ask Deals', source: 'Ask Deals', notes: notes,
        portfolio: {homes: homes, price: price || '', annualRent: Math.round(rent), rentBasis: 'gross', route: 'income',
          priceBasis: num(input.entry_yield_pct) > 0 && !(price > 0) ? 'yield' : 'price', entryYieldPct: num(input.entry_yield_pct) || 6},
        costs: running != null ? {runningCostsPct: running} : {},
        debt: num(input.loan_pct) != null ? {ltvPct: num(input.loan_pct)} : {},
        assumptions: num(input.exit_yield_pct) != null ? {exitYieldPct: num(input.exit_yield_pct), exitYieldBasis: 'typed'} : {}};
      const before = G.raw ? G.raw() : null;
      G.load(deal);
      if (typeof root.viewMode === 'function') { root.lcUserNav = true; root.viewMode('deal'); }
      const r = G.current ? G.current() : null, f = (G.figures && G.figures()) || {};
      return {done: true, what_changed: 'The deal "' + deal.title + '" is now open in the Deal model on this screen.', replaced: before ? (before.title || 'the deal that was open') : undefined,
        how_to_undo: before ? 'Pick the previous deal again from the Example list or Load a deal.' : 'Clear deal in the Deal model.',
        verdict: r ? r.verdict : 'not ready', price: round(G.loaded() && G.loaded().price), yield_on_cost_pct: pct(f.yoc), levered_irr_pct: pct(f.levered),
        hurdles_failed: r && r.gates ? r.gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }) : undefined,
        next: 'test_open_deal for what-ifs, export_deal for the IC dashboard or the Excel model.'};
    },

    switch_deal_scenario: function (input) {
      const G = root.lcGates;
      const d = G && G.loaded ? G.loaded() : null;
      if (!d) return {done: false, note: 'No deal is open in the Deal model.'};
      const id = String(input.scenario_id || '');
      if (!d.scenarios.some(function (x) { return x.id === id; })) return {done: false, note: 'No scenario with that id. Ids: ' + d.scenarios.map(function (x) { return x.id; }).join(', ')};
      const was = d.scenario;
      G.load(G.raw(), id);
      if (typeof root.viewMode === 'function') { root.lcUserNav = true; root.viewMode('deal'); }
      const r = G.current();
      return {done: true, what_changed: 'The Deal model now shows scenario ' + id + '.', how_to_undo: was ? 'switch_deal_scenario back to ' + was + ', or click its button.' : undefined, verdict: r ? r.verdict : undefined};
    },

    export_deal: function (input) {
      const N = root.DealNote, G = root.lcGates;
      if (!N || !G || !G.raw || !G.raw()) return {done: false, note: 'Open or build a deal in the Deal model first.'};
      if (input.format === 'excel') {
        const out = N.exportModel();
        return out ? {done: true, what_changed: 'Downloaded the Excel model: ' + out.name + '.'} : {done: false, note: 'The model could not be exported. The Deal model will say why.'};
      }
      N.open();
      return {done: true, what_changed: 'Opened the results dashboard (decision note) for the open deal in a new tab, or downloaded it if the browser blocked the tab. It has Print / Save as PDF.'};
    },

    add_to_ic_note: function (input, e) {
      needEngine(e);
      const s = findSite(input.query, e);
      if (!s || !s.uw.ok) return {done: false, note: 'That property is not on file or not underwritten.'};
      let note = [];
      try { note = JSON.parse(localStorage.getItem('lc-engine-note') || '[]') || []; } catch (err) { note = []; }
      if (note.some(function (x) { return x.siteId === s.site.id; })) return {done: true, what_changed: 'Already in the decision note.', in_note: note.length};
      if (note.length >= 3) return {done: false, note: 'The decision note holds 3 properties and is full. Ask the user which to drop, or open Acquisitions to manage it.'};
      note.push({siteId: s.site.id, contractId: (s.contracts[0] && s.contracts[0].id) || null});
      try { localStorage.setItem('lc-engine-note', JSON.stringify(note)); } catch (err) { return {done: false, note: 'This browser blocked saving.'}; }
      return {done: true, what_changed: s.site.address + ' added to the Acquisitions decision note (' + note.length + ' of 3).', how_to_undo: 'Remove it with the x beside it in Acquisitions.', next: 'open_screen property to show it, then the user clicks Export note.'};
    },

    set_property_figures: function (input, e) {
      needEngine(e);
      const E = root.EngineModel;
      const s = findSite(input.query, e);
      if (!s) return {done: false, note: 'No property on file matches.'};
      const x = {};
      [['price', 'price'], ['homes', 'units'], ['beds', 'beds'], ['rent_per_year', 'rentPa'], ['works_cost', 'works']].forEach(function (k) { const v = num(input[k[0]]); if (v != null && v >= 0) x[k[1]] = v; });
      if (['flat', 'house', 'hmo'].indexOf(input.home_type) >= 0) x.form = input.home_type;
      if (!Object.keys(x).length) return {done: false, note: 'Give at least one figure: price, homes, beds, rent_per_year, works_cost or home_type.'};
      const key = E.stableKey(s.site);
      let all = {};
      try { all = JSON.parse(localStorage.getItem('lc-engine-site-edits') || '{}') || {}; } catch (err) { all = {}; }
      all[key] = Object.assign({}, all[key] || {}, x);
      try { localStorage.setItem('lc-engine-site-edits', JSON.stringify(all)); } catch (err) { return {done: false, note: 'This browser blocked saving.'}; }
      const site = E.applySiteEdit(JSON.parse(JSON.stringify(s.site)), all[key]);
      const u = E.underwrite(site, e.ctx, s.contracts[0] && s.contracts[0].req.annualRent ? s.contracts[0].req : null, {});
      if (u.ok) E.addCeiling(u, e.ctx, {});
      return {done: true, what_changed: 'Saved your figures for ' + s.site.address + ' (' + Object.keys(x).join(', ') + '). Acquisitions uses them for this property on this device.',
        how_to_undo: 'Property page, This property: your figures, Clear my figures.',
        result_with_your_figures: u.ok ? {verdict: u.verdict.label, max_bid: round(u.ceiling), yield_on_cost_pct: pct(u.netYield), rent_to_us_per_year: round(u.rent)} : {underwritten: false, missing: u.missing}};
    },

    show_lender_on_map: function (input) {
      const L = root.LCLenders;
      if (!L || !L.ensure) return {done: false, note: 'The Leads map is only on the main site.'};
      if (typeof root.viewMode === 'function') { root.lcUserNav = true; root.viewMode('distress'); }
      return L.ensure().then(function (d) {
        const want = String(input.lender || '').toLowerCase().trim();
        const r = d.rows.find(function (x) { return x.name.toLowerCase().indexOf(want) >= 0; });
        if (!r) return {done: false, note: 'No private lender by that name.'};
        const ok = L.pick(r.key);
        return {done: ok, what_changed: ok ? 'Leads now lists the borrowers of ' + r.name + ' and the map shows only their sites (if any are in the areas shown).' : 'Open Leads once so the map can load, then try again.', how_to_undo: 'Click Clear beside the lender on Leads.'};
      });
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
    market_lookup: 'market data', get_hurdles: 'the 14 hurdles', open_screen: 'a screen', web_search: 'the web',
    simulate_property: 'a 300-run simulation', compare_properties: 'a side-by-side comparison', sold_prices: 'Land Registry sold prices', find_lenders: 'private lenders',
    build_deal: 'building a deal in the Deal model', switch_deal_scenario: 'switching the deal scenario', export_deal: 'exporting the deal', add_to_ic_note: 'adding to the decision note',
    set_property_figures: 'saving your figures for a property', show_lender_on_map: 'filtering Leads to a lender'};
  // Tools that change something on the user's screen or in their browser. Shown to the user as actions taken.
  const ACTIONS = ['build_deal', 'switch_deal_scenario', 'export_deal', 'add_to_ic_note', 'set_property_figures', 'show_lender_on_map', 'open_screen'];

  // Returns {content, is_error}, or a promise of it for a tool that has to fetch (find_lenders, show_lender_on_map).
  function runTool(name, input, ectx) {
    const fn = TOOLS[name];
    if (!fn) return {content: JSON.stringify({error: 'Unknown tool ' + name}), is_error: true};
    const fail = function (err) { return {content: JSON.stringify({error: String(err && err.message || err)}), is_error: true}; };
    const done = function (value) {
      const text = JSON.stringify(value);
      if (text.length > MAX_RESULT_CHARS) return {content: JSON.stringify({error: 'The result is too large to return. Narrow the request (an area, a lower limit, or one property).'}), is_error: true};
      return {content: text};
    };
    try {
      const out = fn(input && typeof input === 'object' ? input : {}, ectx || {});
      return out && typeof out.then === 'function' ? out.then(done, fail) : done(out);
    } catch (err) {
      return fail(err);
    }
  }
  // Long jobs: keep the newest results whole and shorten older ones, so the conversation stays within limits.
  function trim(messages) {
    let size = JSON.stringify(messages).length;
    if (size <= MAX_CONVERSATION_CHARS) return;
    const keepFrom = Math.max(0, messages.length - 12);
    for (let i = 0; i < keepFrom && size > MAX_CONVERSATION_CHARS; i++) {
      const m = messages[i];
      if (m.role !== 'user' || !Array.isArray(m.content)) continue;
      m.content.forEach(function (b) {
        if (b.type === 'tool_result' && typeof b.content === 'string' && b.content.length > 300) {
          size -= b.content.length - 120;
          b.content = JSON.stringify({shortened: 'An earlier result, shortened to save space. Call the tool again if you need it.'});
        }
      });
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
      const steps = [], sources = [], actions = [];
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
            if (res.stop_reason === 'refusal') return {text: 'The AI declined to answer that. Try asking in a different way, or use the site screens.', steps: steps, sources: sources, actions: actions, stop: 'refusal'};
            return {text: text + (res.stop_reason === 'max_tokens' ? '\n(The answer was cut short. Ask for a narrower list.)' : ''), steps: steps, sources: sources, actions: actions, stop: res.stop_reason};
          }
          const calls = res.content.filter(function (b) { return b.type === 'tool_use'; });
          const ectx = opts.ectx ? await opts.ectx() : {};
          if (text && opts.onThought) opts.onThought(text);
          const results = await Promise.all(calls.map(async function (b) {
            steps.push(b.name);
            if (opts.onStep) opts.onStep(LABEL[b.name] || b.name, steps.length, b.name);
            const r = await runTool(b.name, b.input, ectx);
            if (ACTIONS.indexOf(b.name) >= 0 && !r.is_error) {
              let said = null;
              try { said = JSON.parse(r.content); } catch (err) { said = null; }
              if (said && (said.done || said.opened)) actions.push(said.what_changed || ('Opened ' + said.opened));
            }
            const block = {type: 'tool_result', tool_use_id: b.id, content: r.content};
            if (r.is_error) block.is_error = true;
            return block;
          }));
          messages.push({role: 'user', content: results});   // all results in one message
          trim(messages);
          if (opts.shouldStop && opts.shouldStop()) {
            // Close the turn cleanly so the conversation stays valid, and say what was done before stopping.
            messages.push({role: 'assistant', content: [{type: 'text', text: 'Stopped by the user.'}]});
            return {text: 'Stopped. ' + (steps.length ? 'Done so far: ' + Array.from(new Set(steps.map(function (n) { return LABEL[n] || n; }))).join(', ') + '.' : ''), steps: steps, sources: sources, actions: actions, stop: 'stopped'};
          }
        }
        messages.push({role: 'assistant', content: [{type: 'text', text: 'Stopped at the step limit.'}]});
        return {text: 'That took more steps than allowed (' + MAX_STEPS + '). Ask a narrower question, or ask it to carry on.', steps: steps, sources: sources, actions: actions, stop: 'step_limit'};
      } catch (err) {
        messages = messages.slice(0, start);   // drop the failed turn whole, so the history stays valid
        throw err;
      }
    }
    return {ask: ask, reset: reset, size: function () { return messages.length; }};
  }

  root.AskAgent = Object.freeze({create: create, runTool: runTool, toolNames: Object.keys(TOOLS), LABEL: LABEL, ACTIONS: ACTIONS, MAX_STEPS: MAX_STEPS, areaOf: areaOf});
})(typeof globalThis !== 'undefined' ? globalThis : this);
