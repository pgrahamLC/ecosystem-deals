/* Laurito Capital Investment Platform: pure functions on top of the approved model.
   Every return figure comes from EngineModel (engine/engine-model.js), which runs QuickModel (the monthly cash flow)
   and GatesModel (the 14 hurdles). Nothing here re-implements those calculations, so the platform always reconciles
   with the Acquisitions engine and the Deal tab. This file only classifies, ranks and joins.
   Rules: never invent a figure. Anything not on file is returned as null and shown as "Not on file". */
(function (root) {
  'use strict';

  // ---------- reference lists ----------
  const STAGES = [
    {key: 'sourced', label: 'Sourced', auto: true, rule: 'Found by the collectors; price or rent not available, so not yet underwritten.'},
    {key: 'screening', label: 'Initial Screening', auto: true, rule: 'Underwritten; fails at the guide but clears every hurdle at a lower bid (Hold, reprice).'},
    {key: 'underwriting', label: 'Underwriting', auto: true, rule: 'Clears every numeric hurdle at the guide; no live contract or partner in place yet.'},
    {key: 'partner', label: 'Partner Validation', auto: true, rule: 'Clears the numbers and matches a live contract with a partner on it in this town.'},
    {key: 'dd', label: 'Due Diligence', auto: false, rule: 'Set by the deal team.'},
    {key: 'ic', label: 'Investment Committee', auto: false, rule: 'Set by the deal team when the paper is tabled.'},
    {key: 'offer', label: 'Offer Submitted', auto: false, rule: 'Set by the deal team.'},
    {key: 'executable', label: 'Executable', auto: false, rule: 'Set by the deal team: approved, funded and contracts agreed.'},
    {key: 'completed', label: 'Completed', auto: false, rule: 'Set by the deal team.'},
    {key: 'passed', label: 'Passed', auto: true, rule: 'Screened out: no price clears every hurdle within the hold band, or passed by the deal team.'}
  ];
  const STAGE_INDEX = {};
  STAGES.forEach(function (s, i) { STAGE_INDEX[s.key] = i; });
  const REC = {
    proceed: {key: 'proceed', label: 'Proceed', tone: 'good', order: 0},
    conditional: {key: 'conditional', label: 'Conditional', tone: 'warn', order: 1},
    hold: {key: 'hold', label: 'Hold', tone: 'neutral', order: 2},
    decline: {key: 'decline', label: 'Decline', tone: 'bad', order: 3},
    na: {key: 'na', label: 'Not assessed', tone: 'muted', order: 4}
  };
  const STATUS = {pass: 'Pass', amber: 'Conditional', fail: 'Fail', none: 'Not assessed'};

  function num(v) { const n = Number(v); return v !== null && v !== '' && Number.isFinite(n) ? n : null; }
  function sum(list, f) { return list.reduce(function (t, x) { const v = f(x); return t + (Number.isFinite(v) ? v : 0); }, 0); }
  function daysBetween(a, b) { const x = Date.parse(a), y = Date.parse(b); return Number.isFinite(x) && Number.isFinite(y) ? Math.round((y - x) / 86400000) : null; }

  // A key that survives a refresh of the lot file (the row number in the engine id does not).
  function dealKey(site) { return String((site && site.id) || '').replace(/^lot:\d+:/, 'lot:'); }

  // ---------- recommendation ----------
  // Proceed: clears every numeric hurdle at the guide, data confidence A or B, guide sane against the area, and a live
  // contract to lease into. Conditional: clears the numbers but one of those is missing. Hold: fails at the guide but
  // clears at a max bid within the hold band. Decline: no price inside the band clears. Not assessed: not underwritten.
  function recommend(u, contracts, asm) {
    const band = (asm && asm.holdBand && asm.holdBand.minCeilingToGuide) || 0.85;
    if (!u || !u.ok) return Object.assign({}, REC.na, {why: ['Not underwritten: ' + ((u && u.missing) || ['data']).join(' and ') + ' not available.']});
    const live = (contracts || []).length > 0;
    if (u.verdict.key === 'clear' || u.verdict.key === 'pass') {
      const cond = [];
      if (u.confidence === 'C') cond.push('Data confidence C: ' + u.confidenceWhy + '.');
      if (u.priceFlag) cond.push(u.priceFlag);
      if (u.noMedian) cond.push('No sold-price check is possible for this area (Land Registry covers England and Wales only).');
      if (u.ceiling != null && u.price > 0 && u.ceiling > 2 * u.price) cond.push('Max bid is more than twice the guide: check the guide, tenure and condition at source before relying on it.');
      if (u.site && u.site.checked === false) cond.push('Lot page not re-read since collection: guide, size and date unconfirmed.');
      if (!live) cond.push('No live contract matched: the rent is the allowance, not a contract rent.');
      if (u.termFit === false) cond.push('Contract term under the 7 years gate 14 needs.');
      if (!cond.length) return Object.assign({}, REC.proceed, {why: ['Clears every numeric hurdle at the guide.', 'Data confidence ' + u.confidence + '.', 'Matches ' + contracts.length + ' live contract' + (contracts.length === 1 ? '' : 's') + '.']});
      return Object.assign({}, REC.conditional, {why: ['Clears every numeric hurdle at the guide, subject to:'].concat(cond)});
    }
    if (u.ceiling === undefined) return Object.assign({}, REC.hold, {why: ['Fails at the guide. Max bid still being worked out.'], pending: true});
    if (u.ceiling != null && u.price > 0 && u.ceiling / u.price >= band) {
      return Object.assign({}, REC.hold, {why: [u.verdict.why, 'Clears every hurdle at a max bid of ' + Math.round(u.ceiling / u.price * 100) + '% of the guide: reprice before proceeding.']});
    }
    return Object.assign({}, REC.decline, {why: [u.verdict.why, u.ceiling == null ? 'No price clears every hurdle.' : 'Max bid is only ' + Math.round(u.ceiling / u.price * 100) + '% of the guide, below the ' + Math.round(band * 100) + '% hold band.']});
  }

  function partnerInTown(contracts, site) {
    let best = null;
    (contracts || []).forEach(function (c) {
      (c.req.holders || []).forEach(function (h) {
        const inTown = (h.cities || []).some(function (city) { return townOf(city) === site.town || (townOf(city) === 'Manchester' && site.region === 'GM'); });
        if (!inTown) return;
        if (!best || (h.calledOff && !best.holder.calledOff)) best = {holder: h, contract: c};
      });
    });
    return best;
  }
  function townOf(city) {
    const t = String(city || '');
    if (/bristol/i.test(t)) return 'Bristol';
    if (/cheltenham/i.test(t)) return 'Cheltenham';
    if (/manchester/i.test(t)) return 'Manchester';
    return t;
  }

  function autoStage(u, rec, contracts, site) {
    if (rec.key === 'na') return 'sourced';
    if (rec.key === 'decline') return 'passed';
    if (rec.key === 'hold') return 'screening';
    return partnerInTown(contracts, site) ? 'partner' : 'underwriting';
  }

  // Transparent risk rating: points add up, the reasons are returned with the rating.
  function riskRating(u, contracts, distress) {
    if (!u || !u.ok) return {key: 'na', label: 'Not rated', points: null, reasons: ['Not underwritten.']};
    const r = [];
    let p = 0;
    if (u.confidence === 'C') { p += 2; r.push('Data confidence C (+2)'); } else if (u.confidence === 'B') { p += 1; r.push('Data confidence B (+1)'); }
    if (u.priceFlag) { p += 2; r.push('Guide far below area median (+2)'); }
    if (!(contracts || []).length) { p += 1; r.push('No live contract (+1)'); }
    if (u.fails > 0) { p += 1; r.push('Fails a hurdle at the guide (+1)'); }
    if (u.ceiling != null && u.price > 0 && u.ceiling > 2 * u.price) { p += 2; r.push('Max bid over twice the guide: guide may not be the real price (+2)'); }
    if (u.noMedian) { p += 1; r.push('No sold-price check for the area (+1)'); }
    if (u.site && u.site.checked === false) { p += 1; r.push('Lot page not re-read (+1)'); }
    if (u.lha && u.lha.proxy) { p += 1; r.push('Allowance area is a proxy (+1)'); }
    if (u.mix && u.mix.assumed) { p += 1; r.push('Bedrooms assumed (+1)'); }
    if (distress && distress.length) r.push('Distress signal on file (pricing opportunity, not scored)');
    const key = p <= 1 ? 'low' : p <= 3 ? 'medium' : 'high';
    return {key: key, label: {low: 'Low', medium: 'Medium', high: 'High'}[key], points: p, reasons: r.length ? r : ['No risk points: confidence A, guide in line, contract matched, no hurdle failed.']};
  }

  function assetType(site, u) {
    const m = u && u.mix;
    const form = site.form === 'unknown' ? 'Residential' : site.form === 'hmo' ? 'HMO' : site.form === 'flat' ? 'Flat' : site.form === 'house' ? 'House' : 'Residential';
    if (!m) return {label: form, units: null, beds: null, assumed: false};
    return {label: m.units > 1 && !m.shared ? form + ' block' : form, units: m.shared ? 1 : m.units, beds: m.shared ? m.units + ' rooms' : m.beds, assumed: !!m.assumed};
  }
  function strategyOf(contracts) {
    if (!(contracts || []).length) return 'Operator lease, LHA-linked (no contract matched)';
    const n = String(contracts[0].req.name || '');
    const kind = /asylum|aasc/i.test(n) ? 'asylum accommodation' : /temporary|\bTA\b|emergency|\bEA\b|homeless/i.test(n) ? 'temporary accommodation' : /16\+|care leaver|young/i.test(n) ? 'young people supported' : /supported|support/i.test(n) ? 'supported housing' : /CAS3|probation|prison/i.test(n) ? 'probation housing' : 'contract housing';
    return 'Operator lease: ' + kind;
  }

  // One row per opportunity, ready for every page. `row` is an entry of EngineModel.build(...).sites.
  function toDeal(row, asm, distressByPc) {
    const s = row.site, u = row.uw, live = row.contracts || [];
    const rec = recommend(u, live, asm);
    const stage = autoStage(u, rec, live, s);
    const pt = partnerInTown(live, s);
    const at = assetType(s, u);
    const r = u && u.ok ? u.run.result : null;
    const ds = (distressByPc && distressByPc[String(s.postcode || '').toUpperCase().replace(/\s+/g, '')]) || [];
    const risk = riskRating(u, live, ds);
    const recommended = u && u.ok ? (u.ceiling != null ? Math.min(u.price, u.ceiling) : (u.ceiling === undefined ? null : null)) : null;
    return {
      id: dealKey(s), row: row, site: s, uw: u,
      name: s.address || 'Address not on file', city: s.town || s.city || 'Not on file', region: s.region || '', postcode: s.postcode || '',
      assetType: at.label, units: at.units, beds: at.beds, bedsAssumed: at.assumed,
      seller: s.company || null, source: s.source || (s.channel === 'agent' ? 'Agent listing' : 'Auction'), channel: s.channel === 'agent' ? 'Agent listing' : 'Auction',
      url: s.url || '', auctionDate: s.date || null,
      asking: u && u.price ? u.price : (s.guide || null), askingBasis: u ? u.priceBasis : '',
      ceiling: u && u.ok ? u.ceiling : null, recommended: recommended,
      strategy: strategyOf(live), partner: pt ? {name: pt.holder.name, calledOff: !!pt.holder.calledOff, contract: pt.contract.req.name} : null,
      contracts: live, contract: live[0] || null,
      netYield: u && u.ok ? u.netYield : null, grossYield: u && u.ok ? u.grossYield : null,
      irrUnlev: r ? r.unleveredIrr : null, irrLev: r ? r.leveredIrr : null, multiple: r ? r.multiple : null,
      equity: r ? r.equity : null, debt: r ? r.debt : null, allIn: u && u.ok ? u.allIn : null, rent: u && u.ok ? u.rent : null,
      cleared: u && u.ok ? u.cleared : null, fails: u && u.ok ? u.fails : null, confidence: u ? u.confidence : 'none',
      rec: rec, autoStage: stage, stage: stage, risk: risk, distress: ds
    };
  }

  // Register overrides (stage, owner, next action, deadline) are applied on top of the derived fields.
  function applyRegister(deal, entry) {
    const d = Object.assign({}, deal);
    const e = entry || {};
    d.stage = e.stage && STAGE_INDEX[e.stage] != null ? e.stage : deal.autoStage;
    d.stageManual = !!(e.stage && e.stage !== deal.autoStage);
    d.owner = e.owner || null;
    d.nextAction = e.nextAction || defaultNextAction(d);
    d.nextActionDefault = !e.nextAction;
    d.deadline = e.deadline || (d.auctionDate && /^\d{4}-\d{2}-\d{2}/.test(d.auctionDate) ? d.auctionDate.slice(0, 10) : null);
    d.deadlineFromAuction = !e.deadline && !!d.deadline;
    d.decision = e.decision || null;
    return d;
  }
  function defaultNextAction(d) {
    if (d.stage === 'passed') return 'None: screened out';
    if (d.rec.key === 'na') return 'Obtain ' + ((d.uw && d.uw.missing) || ['price']).join(' and ');
    if (d.rec.key === 'hold') return 'Reprice to the max bid or pass';
    if (d.stage === 'partner') return 'Confirm call-off and lease terms with ' + (d.partner ? d.partner.name : 'the operator');
    if (d.stage === 'underwriting') return d.contracts.length ? 'Find an operator on ' + d.contracts[0].req.name : 'Find a contract and operator';
    if (d.rec.key === 'conditional') return 'Clear conditions, then table at IC';
    return 'Table at IC';
  }

  // ---------- portfolio KPIs ----------
  function isActive(d) { return d.stage !== 'passed' && d.stage !== 'completed' && d.rec.key !== 'na'; }
  function kpis(deals, asm, today) {
    const prob = (asm && asm.stageProbability) || {};
    const active = deals.filter(isActive);
    const priced = active.filter(function (d) { return d.asking > 0; });
    const withYield = active.filter(function (d) { return d.netYield != null; });
    const withIrr = active.filter(function (d) { return d.irrLev != null && isFinite(d.irrLev); });
    const decide = deals.filter(function (d) { return needsDecision(d, asm, today); });
    return {
      total: deals.length,
      active: active.length,
      pipelineValue: sum(priced, function (d) { return d.asking; }),
      capitalRequired: sum(active, function (d) { return d.equity; }),
      weighted: sum(priced, function (d) { return d.asking * (prob[d.stage] != null ? prob[d.stage] : 0); }),
      avgNetYield: withYield.length ? sum(withYield, function (d) { return d.netYield * d.asking; }) / sum(withYield, function (d) { return d.asking; }) : null,
      avgIrr: withIrr.length ? sum(withIrr, function (d) { return d.irrLev * d.asking; }) / sum(withIrr, function (d) { return d.asking; }) : null,
      decisions: decide.length,
      byStage: STAGES.map(function (s) { const list = deals.filter(function (d) { return d.stage === s.key; }); return {key: s.key, label: s.label, n: list.length, value: sum(list, function (d) { return d.asking; }), probability: prob[s.key]}; }),
      byRec: Object.keys(REC).map(function (k) { return {key: k, label: REC[k].label, n: deals.filter(function (d) { return d.rec.key === k; }).length}; })
    };
  }
  // A decision is needed when a deal is Proceed or Conditional and has no recorded decision, or a deadline is close.
  function needsDecision(d, asm, today) {
    if (d.decision && d.decision.outcome) return false;
    if (d.stage === 'passed' || d.stage === 'completed') return false;
    if (d.rec.key === 'proceed' || d.rec.key === 'conditional') return true;
    const days = d.deadline ? daysBetween(today, d.deadline) : null;
    return d.rec.key === 'hold' && days != null && days >= 0 && days <= ((asm && asm.decisionsWindowDays) || 21);
  }
  function groupBy(deals, f) {
    const out = {};
    deals.forEach(function (d) { const k = f(d) || 'Not on file'; (out[k] = out[k] || {key: k, n: 0, value: 0, equity: 0}); out[k].n++; out[k].value += d.asking || 0; out[k].equity += d.equity || 0; });
    return Object.keys(out).map(function (k) { return out[k]; }).sort(function (a, b) { return b.value - a.value; });
  }
  function priority(deals) {
    return deals.filter(function (d) { return d.rec.key === 'proceed' || d.rec.key === 'conditional'; })
      .sort(function (a, b) { return a.rec.order - b.rec.order || (a.risk.points || 0) - (b.risk.points || 0) || a.rec.why.length - b.rec.why.length || (b.irrLev || 0) - (a.irrLev || 0); });
  }

  // ---------- underwriting scenarios ----------
  // Overrides are applied to the deal's own assumptions and re-run through EngineModel.runGates. Lease length feeds
  // gate 14 by re-scoring the same metrics with GatesModel.score, exactly as the appraisal tool does.
  const LEVERS = [
    {key: 'price', label: 'Purchase price', unit: '£', step: 500},
    {key: 'rentPct', label: 'Rental income', unit: '% of modelled', min: 70, max: 120, step: 1},
    {key: 'leaseYears', label: 'Lease length', unit: 'years', min: 0, max: 25, step: 1},
    {key: 'voidPct', label: 'Voids and bad debt (occupancy)', unit: '% of rent', min: 0, max: 20, step: 0.5},
    {key: 'opexPct', label: 'Operating costs', unit: '% of house allowance', min: 50, max: 200, step: 5},
    {key: 'refurb', label: 'Refurbishment', unit: '£ per home', min: 0, max: 40000, step: 500},
    {key: 'epc', label: 'EPC capex', unit: '£ per home', min: 0, max: 20000, step: 250},
    {key: 'ratePct', label: 'Financing cost', unit: '% interest', min: 3, max: 10, step: 0.05},
    {key: 'ltvPct', label: 'Loan to value', unit: '%', min: 0, max: 75, step: 1},
    {key: 'exitYieldPct', label: 'Exit yield', unit: '%', min: 3, max: 10, step: 0.05},
    {key: 'holdYears', label: 'Hold period', unit: 'years', min: 1, max: 10, step: 1}
  ];
  function baseLevers(u) {
    const a = u.assumptions, form = u.deal ? u.deal.form : 'other';
    const refurb = {flat: a.refurbFlat, house: a.refurbHouse, hmo: a.refurbHmo}[form];
    return {price: u.price, rentPct: 100, leaseYears: null, voidPct: a.voidPct, opexPct: 100, refurb: refurb != null ? refurb : a.refurbOther,
      epc: a.epcPerHome, ratePct: +a.ratePct, ltvPct: +a.ltvPct, exitYieldPct: +a.exitYieldPct, holdYears: +a.holdYears};
  }
  function leversToAssumptions(u, L) {
    const a = u.assumptions, k = L.opexPct / 100;
    return Object.assign({}, a, {
      voidPct: L.voidPct, refurbFlat: L.refurb, refurbHouse: L.refurb, refurbHmo: L.refurb, refurbOther: L.refurb, epcPerHome: L.epc,
      repairsPerHome: a.repairsPerHome * k, insurancePerHome: a.insurancePerHome * k, compliancePerHome: a.compliancePerHome * k,
      hmoCompliance: a.hmoCompliance * k, serviceChargePerFlat: a.serviceChargePerFlat * k, lifecyclePerHome: a.lifecyclePerHome * k, adminPerHome: a.adminPerHome * k,
      ratePct: L.ratePct, ltvPct: L.ltvPct, exitYieldPct: L.exitYieldPct, holdYears: L.holdYears
    });
  }
  function runScenario(u, gatesCfg, levers, evidence, opts) {
    const E = root.EngineModel, G = root.GatesModel;
    const L = Object.assign(baseLevers(u), levers || {});
    const a = leversToAssumptions(u, L);
    const rent = u.rent * L.rentPct / 100;
    const run = E.runGates(L.price, rent, a, gatesCfg, evidence || {}, u.deal);
    if (!run.ok) return {ok: false, missing: run.missing, levers: L};
    let gates = run.gates;
    if (L.leaseYears != null && L.leaseYears > 0) {
      gates = G.score(Object.assign({}, run.metrics, {leaseRemaining: L.leaseYears - L.holdYears}), Object.assign({attribution: true, bridge: true, fees: true, term: false, cashOut: false}, evidence || {}), gatesCfg);
    }
    const r = run.result;
    const out = {
      ok: true, levers: L, assumptions: a, rent: rent, run: run, gates: gates, result: r,
      // Net yield on cost as the engine defines it (rent less every cost line, over the all-in cost).
      noi: rent - run.costs.opex.total, netYield: r.allIn > 0 ? (rent - run.costs.opex.total) / r.allIn : null, grossYield: L.price > 0 ? rent / L.price : null,
      irrUnlev: r.unleveredIrr, irrLev: r.leveredIrr, multiple: r.multiple, equity: r.equity, debt: r.debt, allIn: r.allIn,
      exitValue: r.exitValue, exitYield: L.exitYieldPct / 100, dscr: r.interestCover, profitOnCost: r.profitOnCost,
      fails: gates.gates.filter(function (g) { return g.status === 'fail'; }).length, cleared: gates.cleared
    };
    if (opts && opts.ceiling) out.ceiling = E.bidCeiling(rent, a, gatesCfg, evidence || {}, u.deal);
    return out;
  }
  // Base and downside follow the approved definitions (gate 12: rent cut and exit yield out, from gates.json).
  // Upside is a platform assumption (data/platform/assumptions.json) and is labelled as such on screen.
  function scenarioSet(u, gatesCfg, asm, levers, evidence) {
    const L = Object.assign(baseLevers(u), levers || {});
    const cut = gatesCfg.downsideRentCut != null ? gatesCfg.downsideRentCut : 0.1;
    const wider = ((gatesCfg.spreadsBp && gatesCfg.spreadsBp.downsideExit) || 50) / 100;
    const up = (asm && asm.upside) || {rentPct: 5, exitYieldBp: -25, rateBp: 0};
    return [
      {key: 'downside', label: 'Downside', basis: 'Approved: rent −' + Math.round(cut * 100) + '%, exit yield +' + Math.round(wider * 100) + 'bp (gate 12)',
        run: runScenario(u, gatesCfg, Object.assign({}, L, {rentPct: L.rentPct * (1 - cut), exitYieldPct: L.exitYieldPct + wider}), evidence)},
      {key: 'base', label: 'Base', basis: 'House assumptions and any changes made above', run: runScenario(u, gatesCfg, L, evidence)},
      {key: 'upside', label: 'Upside', basis: 'Platform assumption, not IC-approved: rent +' + up.rentPct + '%, exit yield ' + up.exitYieldBp + 'bp',
        run: runScenario(u, gatesCfg, Object.assign({}, L, {rentPct: L.rentPct * (1 + up.rentPct / 100), exitYieldPct: L.exitYieldPct + up.exitYieldBp / 100, ratePct: L.ratePct + (up.rateBp || 0) / 100}), evidence)}
    ];
  }
  // Principal sensitivities: levered IRR at a fixed move in each driver, largest swing first.
  function sensitivities(u, gatesCfg, levers, evidence) {
    const L = Object.assign(baseLevers(u), levers || {});
    const base = runScenario(u, gatesCfg, L, evidence);
    if (!base.ok) return null;
    const moves = [
      ['Rental income ±10%', {rentPct: L.rentPct * 0.9}, {rentPct: L.rentPct * 1.1}],
      ['Purchase price ±10%', {price: L.price * 1.1}, {price: L.price * 0.9}],
      ['Exit yield ±50bp', {exitYieldPct: L.exitYieldPct + 0.5}, {exitYieldPct: L.exitYieldPct - 0.5}],
      ['Financing cost ±100bp', {ratePct: L.ratePct + 1}, {ratePct: L.ratePct - 1}],
      ['Operating costs ±20%', {opexPct: L.opexPct * 1.2}, {opexPct: L.opexPct * 0.8}],
      ['Refurbishment and EPC ±50%', {refurb: L.refurb * 1.5, epc: L.epc * 1.5}, {refurb: L.refurb * 0.5, epc: L.epc * 0.5}],
      ['Voids +5 / −2 points', {voidPct: L.voidPct + 5}, {voidPct: Math.max(0, L.voidPct - 2)}]
    ];
    const rows = moves.map(function (m) {
      const lo = runScenario(u, gatesCfg, Object.assign({}, L, m[1]), evidence), hi = runScenario(u, gatesCfg, Object.assign({}, L, m[2]), evidence);
      const v = function (x) { return x.ok && x.irrLev != null && isFinite(x.irrLev) ? x.irrLev : null; };
      return {label: m[0], low: v(lo), high: v(hi), lowFails: lo.ok ? lo.fails : null, swing: v(lo) != null && v(hi) != null ? Math.abs(v(hi) - v(lo)) : 0};
    }).sort(function (a, b) { return b.swing - a.swing; });
    return {base: base.irrLev, rows: rows};
  }

  // ---------- IC case ----------
  function gateRows(g) {
    return (g ? g.gates : []).map(function (x) { return {n: x.n, name: x.name, group: x.group, status: x.status, label: STATUS[x.status] || STATUS.none, value: x.valueText, threshold: x.thresholdText, evidence: x.evidence}; });
  }
  function caseFor(d, scen, cfg) {
    const g = scen && scen.ok ? scen.gates : (d.uw && d.uw.ok ? d.uw.run.gates : null);
    const works = [], fails = [], diligence = [];
    if (d.uw && d.uw.ok) {
      const r = scen && scen.ok ? scen : null;
      const passed = gateRows(g).filter(function (x) { return x.status === 'pass'; });
      if (r && r.irrLev != null && cfg) works.push('Levered IRR of ' + (r.irrLev * 100).toFixed(1) + '% against a ' + (root.GatesModel.thresholds(cfg).leveredIrr * 100).toFixed(1) + '% hurdle; net yield on cost ' + (r.netYield * 100).toFixed(1) + '%.');
      if (passed.length) works.push(passed.length + ' of 14 hurdles pass on the model, including ' + passed.slice(0, 3).map(function (x) { return x.name.toLowerCase(); }).join(', ') + '.');
      if (d.partner) works.push('An operator on a matched contract works in this town: ' + d.partner.name + (d.partner.calledOff ? ' (homes already placed).' : ' (not yet asked).'));
      else if (d.contracts.length) works.push('Matches ' + d.contracts.length + ' live contract' + (d.contracts.length === 1 ? '' : 's') + ', led by ' + d.contracts[0].req.name + '.');
      if (d.distress.length) works.push('Distress signal on file: seller may accept a price below guide.');
      if (d.uw.incomeWhy) works.push('Income basis: ' + d.uw.incomeWhy);
      gateRows(g).filter(function (x) { return x.status === 'fail'; }).forEach(function (x) { fails.push('Fails hurdle ' + x.n + ', ' + x.name.toLowerCase() + ': ' + x.value + ' against ' + x.threshold); });
      if (!d.contracts.length) fails.push('No live contract matched: the rent is 80% of the Local Housing Allowance, not a contracted rent.');
      if (d.uw.priceFlag) fails.push(d.uw.priceFlag);
      if (d.uw.noMedian) fails.push('No sold-price check is possible here, so the guide cannot be tested against the area.');
      if (d.uw.ceiling != null && d.uw.price > 0 && d.uw.ceiling > 2 * d.uw.price) fails.push('The max bid is over twice the guide, which usually means the guide is not the real price (part interest, short lease, parking space or condition).');
      if (d.site && d.site.checked === false) fails.push('The lot page has not been re-read since collection.');
      if (d.uw.lha && d.uw.lha.proxy) fails.push('Allowance area is a proxy for this postcode; rent cut by ' + d.uw.assumptions.proxyHaircutPct + '%.');
      if (d.uw.mix && d.uw.mix.assumed) fails.push('Bedroom count is assumed, not on the listing: rent could be one band out.');
      fails.push('Rent depends on an operator paying ' + d.uw.assumptions.ownerSharePct + '% of its contract income for the full hold.');
      gateRows(g).filter(function (x) { return x.status === 'amber'; }).forEach(function (x) { diligence.push('Hurdle ' + x.n + ' (' + x.name + '): ' + (x.evidence && !/^None/.test(x.evidence) ? x.evidence : x.value)); });
      if (d.site && d.site.checked === false) diligence.push(d.site.uncheckedWhy || 'Lot page not re-read: check guide, size and date at source.');
      diligence.push('Title, tenure and lease length (leasehold flats) to be confirmed by solicitor.');
      diligence.push('Building survey and EPC rating: the model carries an allowance of £' + Math.round(d.uw.assumptions.epcPerHome).toLocaleString('en-GB') + ' per home for EPC works; no certificate is on file.');
    }
    return {works: works, fails: fails, diligence: diligence, gates: gateRows(g)};
  }

  // ---------- Ecosystem readiness ----------
  const READINESS = [
    {key: 'structure', label: 'Acquisition structure', owner: 'Laurito Capital: Investment', weight: 1},
    {key: 'funding', label: 'Funding availability', owner: 'Laurito Capital: Investment', weight: 2},
    {key: 'operator', label: 'Operating partner', owner: 'Partnerships', weight: 2},
    {key: 'counterparty', label: 'Lease counterparty and contract', owner: 'Partnerships', weight: 2},
    {key: 'term', label: 'Lease term (7+ years, hurdle 14)', owner: 'Partnerships', weight: 1},
    {key: 'pm', label: 'Property management', owner: 'Mack Living: Operations', weight: 1},
    {key: 'fm', label: 'Facilities management', owner: 'Mack Living: Operations', weight: 1},
    {key: 'procurement', label: 'Procurement requirements', owner: 'Partnerships', weight: 1},
    {key: 'legal', label: 'Legal readiness', owner: 'Laurito Capital: Legal', weight: 1},
    {key: 'mobilisation', label: 'Operational mobilisation', owner: 'Mack Living: Operations', weight: 1}
  ];
  const READY_SCORE = {ready: 1, partial: 0.5, gap: 0, unknown: 0};
  const READY_LABEL = {ready: 'Ready', partial: 'Partial', gap: 'Gap', unknown: 'Not evidenced'};
  function readiness(d, gatesCfg, entry) {
    const e = (entry && entry.readiness) || {};
    const c = d.contract, fw = c && c.fw ? c.fw : {}, req = c ? c.req : {};
    const derived = {
      structure: {status: 'unknown', basis: 'No acquisition vehicle recorded for this deal.'},
      funding: gatesCfg && gatesCfg.phase1Equity ? {status: 'partial', basis: 'Phase 1 equity set at £' + Math.round(gatesCfg.phase1Equity).toLocaleString('en-GB') + '; allocation to this deal not recorded.'} : {status: 'unknown', basis: 'Phase 1 equity cheque not yet set by IC (gate 6). Lender terms not on file.'},
      operator: d.partner ? (d.partner.calledOff ? {status: 'ready', basis: d.partner.name + ' holds ' + d.partner.contract + ' and has homes placed.'} : {status: 'partial', basis: d.partner.name + ' holds ' + d.partner.contract + '; no call-off recorded, not yet asked.'}) : {status: 'gap', basis: 'No operator on a matched contract in this town.'},
      counterparty: c ? (c.stage.bucket === 'current' ? {status: 'partial', basis: req.name + ' (' + c.stage.label + '). No lease agreed.'} : {status: 'partial', basis: req.name + ' is upcoming (' + c.stage.label + ').'}) : {status: 'gap', basis: 'No live contract matched.'},
      term: req.termYears != null ? (req.termYears >= 7 ? {status: 'ready', basis: 'Contract term ' + req.termYears + ' years on file.'} : {status: 'gap', basis: 'Contract term ' + req.termYears + ' years: under 7.'}) : {status: 'unknown', basis: 'No lease term stated on the contract.'},
      pm: {status: 'unknown', basis: 'Property management appointment not recorded.'},
      fm: {status: 'unknown', basis: 'Facilities management not recorded.'},
      procurement: c ? {status: c.evidence && c.evidence.score >= 2 ? 'partial' : 'unknown', basis: (fw.lease_terms && fw.lease_terms.standards ? 'Standards: ' + fw.lease_terms.standards : 'Property standards not stated on the contract.')} : {status: 'gap', basis: 'No contract, so no procurement route.'},
      legal: {status: 'unknown', basis: 'Solicitor instruction and title review not recorded.'},
      mobilisation: {status: 'unknown', basis: 'Mobilisation plan not recorded.'}
    };
    let got = 0, total = 0;
    const rows = READINESS.map(function (r) {
      const o = e[r.key] || {};
      const st = o.status || derived[r.key].status;
      got += READY_SCORE[st] * r.weight; total += r.weight;
      return {key: r.key, label: r.label, weight: r.weight, status: st, statusLabel: READY_LABEL[st], basis: o.note || derived[r.key].basis, manual: !!o.status, owner: o.owner || r.owner, ownerDefault: !o.owner};
    });
    const gaps = rows.filter(function (r) { return r.status === 'gap' || r.status === 'unknown'; });
    return {score: total ? Math.round(got / total * 100) : 0, rows: rows, gaps: gaps,
      completion: d.deadline ? 'Auction ' + d.deadline + '; completion typically 20 working days after (auction terms).' : 'No completion date on file.',
      method: 'Weighted score: Ready 1, Partial 0.5, Gap or Not evidenced 0. Funding, operator and counterparty weigh 2; others 1.'};
  }

  // ---------- Occupational demand chain ----------
  function cityKey(d) {
    const t = String(d.city || '');
    if (/bristol/i.test(t)) return 'City Of Bristol';
    if (/manchester|salford|stockport|oldham|bolton|bury|rochdale|wigan|tameside|trafford/i.test(t) || d.region === 'GM') return 'Manchester';
    if (/cheltenham/i.test(t)) return 'Cheltenham';
    if (/edinburgh/i.test(t)) return 'Edinburgh';
    return null;
  }
  function demandChain(d, demand) {
    const key = cityKey(d), city = key && demand && demand.cities ? demand.cities[key] : null;
    const st = city && city.stats ? city.stats : null;
    const ta = st && st.ta_total && st.ta_total.value != null ? st.ta_total : null;
    const u = d.uw || {};
    const links = [
      {step: 'Housing demand', status: ta ? 'evidenced' : 'missing',
        text: ta ? key + ': ' + ta.value.toLocaleString('en-GB') + ' households in temporary accommodation (' + ta.period + ', ' + ta.table + ')' : 'No local authority demand data on file for ' + d.city + '.', url: ta ? ta.url : ''},
      {step: 'Operating partner', status: d.partner ? (d.partner.calledOff ? 'evidenced' : 'assumed') : 'missing',
        text: d.partner ? d.partner.name + (d.partner.calledOff ? ', homes already called off' : ', on the contract but not yet asked') : 'No operator recorded in this town.'},
      {step: 'Contract', status: d.contract ? 'evidenced' : 'missing',
        text: d.contract ? d.contract.req.name + ' (' + d.contract.stage.label + ')' : 'No live contract matched.', url: d.contract && d.contract.req.sources && d.contract.req.sources[0] ? d.contract.req.sources[0].url || '' : ''},
      {step: 'Lease structure', status: d.contract && d.contract.req.termYears != null ? (d.contract.req.termYears >= 7 ? 'evidenced' : 'risk') : (d.contract && d.contract.req.termText ? 'assumed' : 'missing'),
        text: d.contract ? ('Lease: ' + (d.contract.req.termText || (d.contract.req.termYears != null ? d.contract.req.termYears + ' years' : 'not stated')) + '; rent basis ' + (d.contract.req.rentBasis || 'not stated')) : 'No lease terms on file.'},
      {step: 'Sustainable rent', status: u.ok ? (/^Rent stated/.test(u.incomeWhy || '') ? 'evidenced' : 'assumed') : 'missing',
        text: u.ok ? '£' + Math.round(u.rent).toLocaleString('en-GB') + ' a year to us, ' + u.assumptions.ownerSharePct + '% of provider income. ' + u.incomeWhy : 'No rent basis.'},
      {step: 'Investment value', status: u.ok && u.ceiling != null ? 'derived' : 'missing',
        text: u.ok && u.ceiling != null ? 'Max bid £' + Math.round(u.ceiling).toLocaleString('en-GB') + ' clears all hurdles on this rent.' : 'No price clears all hurdles on this rent.'}
    ];
    const missing = links.filter(function (l) { return l.status === 'missing' || l.status === 'risk'; });
    const verdict = missing.length === 0 ? 'Supported, subject to verifying assumed links' : missing.some(function (l) { return l.step === 'Contract' || l.step === 'Operating partner'; }) ? 'Not yet supported: no contracted occupier route' : 'Partly supported';
    return {city: key, links: links, missing: missing, verdict: verdict, cityData: city};
  }

  // ---------- Distress intelligence ----------
  const DISTRESS_CLASSES = [
    {key: 1, label: 'Early pressure'}, {key: 2, label: 'Emerging distress'}, {key: 3, label: 'Verified distress'}, {key: 4, label: 'Acute distress'}
  ];
  const SELLER_RX = /receiver|lpa|administrat|liquidat|mortgagee|repossess|by order of the court|insolven/i;
  function pcKey(pc) { return String(pc || '').toUpperCase().replace(/\s+/g, ''); }
  function distressSignals(files, today, asm) {
    const out = [];
    const acute = (asm && asm.acuteDays) || 30;
    const lots = (files.lots && files.lots.lots) || [];
    lots.forEach(function (l) {
      const text = [l.sale_tag === 'Receiver' ? 'receiver' : '', l.sale_tag_evidence || '', l.title || ''].join(' ');
      if (l.stale || !(l.sale_tag === 'Receiver' || SELLER_RX.test(l.sale_tag_evidence || ''))) return;
      const date = String(l.auction_date || '').slice(0, 10);
      const days = date ? daysBetween(today, date) : null;
      const past = days != null && days < 0;
      const kind = /mortgagee|repossess/i.test(text) ? 'Lender enforcement (mortgagee sale)' : /administrat|liquidat|insolven/i.test(text) ? 'Insolvency or administration' : 'Receiver appointment';
      out.push({id: 'lot:' + l.id, category: kind, cls: !past && days != null && days <= acute ? 4 : 3,
        subject: l.address || l.title, postcode: l.postcode || '', city: l.city || l.town || '',
        source: (l.source || 'Auction listing') + ' lot page', url: l.source_url || '', date: date || String(l.scraped_at || '').slice(0, 10), dateLabel: date ? 'Auction ' + date : 'Seen ' + String(l.scraped_at || '').slice(0, 10),
        reliability: 'High: sale instruction stated on the auctioneer\'s page', evidence: (l.sale_tag_evidence || '').slice(0, 220),
        impact: 'Motivated, time-bound vendor: bid to the max bid, not the guide.', motivation: 'Recovery of secured debt; receiver must achieve best price reasonably obtainable but favours certainty and speed.',
        investigate: 'Confirm appointment at Companies House or the Gazette; ask the receiver about pre-auction offers.', status: past ? 'Historic: auction date passed' : 'Source document seen', past: past, guide: l.guide_price || null});
    });
    (files.distressedLots || []).forEach(function (l, i) {
      if (!SELLER_RX.test(l.seller_type || '')) return;
      const date = String(l.auction_date || '').slice(0, 10), days = date ? daysBetween(today, date) : null, past = days != null && days < 0;
      if (out.some(function (x) { return x.url && x.url === l.url; })) return;
      out.push({id: 'dl:' + i, category: /mortgagee/i.test(l.seller_type) ? 'Lender enforcement (mortgagee sale)' : /court/i.test(l.seller_type) ? 'Court-ordered sale' : 'Receiver appointment', cls: !past && days != null && days <= acute ? 4 : 3,
        subject: l.address, postcode: l.postcode || '', city: l.town || '', source: (l.auctioneer || 'Auction') + ' listing', url: l.url || '', date: date, dateLabel: date ? 'Auction ' + date : 'Seen ' + (l.seen || ''),
        reliability: /unstated|likely/i.test(l.seller_type) ? 'Medium: seller type inferred from the listing' : 'High: seller stated on the listing', evidence: 'Seller: ' + l.seller_type,
        impact: 'Motivated vendor: bid to the max bid, not the guide.', motivation: 'Seller type: ' + l.seller_type + '.', investigate: 'Check outcome and any re-offer; confirm the appointment.', status: past ? 'Historic: auction date passed' : 'Source document seen', past: past, guide: null});
    });
    ((files.pipeline && files.pipeline.items) || []).forEach(function (it) {
      (it.distress || []).forEach(function (k) {
        if (k === 'receivership' && it.kind === 'lot' && out.some(function (x) { return x.url && x.url === it.source; })) return;
        const dev = /stall|expiry/i.test(k);
        out.push({id: 'pipe:' + it.id + ':' + k, category: dev ? 'Development funding pressure' : k === 'receivership' ? 'Receiver appointment' : 'Insolvency or administration', cls: dev ? 2 : 3,
          subject: it.name, postcode: it.postcode || '', city: it.area || '', source: it.reference || 'Planning and listing scan', url: it.source || it.planit || '', date: it.approvalDate || '', dateLabel: it.approvalDate ? 'Approved ' + it.approvalDate : 'Date not on file',
          reliability: dev ? 'Medium: inferred from planning history' : 'High: stated on the listing', evidence: (it.description || '').slice(0, 200),
          impact: dev ? 'Developer may sell the site or completed homes at a discount to finish or repay.' : 'Motivated vendor.', motivation: dev ? 'Funding or viability pressure (inferred).' : 'Secured lender recovery.',
          investigate: dev ? 'Check charges and accounts of the developer; approach before marketing.' : 'Confirm appointment.', status: 'Unverified', past: false, guide: null});
      });
    });
    const owners = (files.preDistress && files.preDistress.owners) || {};
    const titlesBy = {};
    ((files.preDistress && files.preDistress.sites) || []).forEach(function (s) { (titlesBy[s.co] = titlesBy[s.co] || []).push(s); });
    Object.keys(owners).forEach(function (no) {
      const o = owners[no];
      if (!(o.score >= 3)) return;
      const sites = titlesBy[no] || [];
      const cities = Array.from(new Set(sites.map(function (s) { return s.city; }).filter(Boolean)));
      const strike = /GAZ1|strike-off/i.test(o.signals || '');
      out.push({id: 'co:' + no, category: strike ? 'Strike-off notice' : /overdue/i.test(o.signals || '') ? 'Overdue company accounts' : 'Corporate landlord pressure', cls: o.score >= 4 ? 2 : 1,
        subject: o.name + ' (Co. ' + no + ')', company: no, postcode: sites[0] ? sites[0].pc : '', city: cities.join(', '), titles: sites.reduce(function (t, s) { return t + (s.n || 1); }, 0),
        source: 'Companies House filings via the pre-distress screen', url: 'https://find-and-update.company-information.service.gov.uk/company/' + no, date: (files.preDistress && files.preDistress.updated) || '', dateLabel: 'Screen ' + ((files.preDistress && files.preDistress.updated) || ''),
        reliability: 'Medium: public filings; score is a backtested ranking, not a probability', evidence: o.evidence || o.signals, lenders: o.lenders || '',
        impact: 'Off-market approach before any formal process; no pricing effect until verified.', motivation: 'Possible refinancing or compliance pressure (inferred from filings).',
        investigate: 'Review latest filings and charges; approach via the lender or the owner\'s agent; never state distress to the owner.', status: 'Unverified', past: false, score: o.score, guide: null});
    });
    ((files.partners && files.partners.partners) || []).forEach(function (p) {
      if (!(p.insolvency || p.overdue)) return;
      out.push({id: 'op:' + p.no, category: 'Operator or registered-provider distress', cls: p.insolvency ? 3 : 1, subject: p.name + ' (operator)', company: p.no, postcode: '', city: (p.cities || []).join(', '),
        source: 'Partners register (Companies House)', url: 'https://find-and-update.company-information.service.gov.uk/company/' + p.no, date: (files.partners && files.partners.updated) || '', dateLabel: 'Register ' + ((files.partners && files.partners.updated) || ''),
        reliability: 'High: Companies House status', evidence: p.insolvency ? 'Insolvency event recorded' : 'Accounts overdue', impact: 'Counterparty risk on any lease to this operator; possible portfolio sale.',
        motivation: 'Operator under pressure.', investigate: 'Do not rely on this operator for a lease until reviewed; check portfolio for disposal.', status: 'Source document seen', past: false, guide: null});
    });
    return out.sort(function (a, b) { return (a.past ? 1 : 0) - (b.past ? 1 : 0) || b.cls - a.cls || String(b.date).localeCompare(String(a.date)); });
  }
  // What the module tracks, and what it cannot yet see. "Not tracked" is shown plainly.
  function distressCoverage(signals, files) {
    const has = function (cat) { return signals.filter(function (s) { return s.category === cat && !s.past; }).length; };
    const insolvencyLive = files.insolvency && !files.insolvency.placeholder;
    return [
      {name: 'Insolvency and administration', n: has('Insolvency or administration'), state: insolvencyLive ? 'Tracked' : 'Partial', note: insolvencyLive ? 'Companies House weekly check.' : 'Listing text only. ' + ((files.insolvency && files.insolvency.note) || 'Companies House feed not running.')},
      {name: 'Receiver appointments', n: has('Receiver appointment'), state: 'Tracked', note: 'Auction listings stating LPA or fixed-charge receivers.'},
      {name: 'Lender enforcement', n: has('Lender enforcement (mortgagee sale)'), state: 'Tracked', note: 'Mortgagee sales in auction listings.'},
      {name: 'Overdue company accounts', n: has('Overdue company accounts'), state: 'Tracked', note: 'Corporate landlords in target cities (pre-distress screen).'},
      {name: 'Strike-off notices', n: has('Strike-off notice'), state: 'Tracked', note: 'GAZ1 notices in the pre-distress screen.'},
      {name: 'Refinancing pressure', n: null, state: 'Partial', note: '5-year-fix refinancing window is scored in the pre-distress model; no loan maturity data.'},
      {name: 'Interest-rate exposure', n: null, state: 'Partial', note: 'Bridging and specialist lender charges are scored; loan rates are not public.'},
      {name: 'Operator or registered-provider distress', n: has('Operator or registered-provider distress'), state: 'Tracked', note: 'Partners register: insolvency and overdue accounts.'},
      {name: 'Development funding pressure', n: has('Development funding pressure'), state: 'Partial', note: 'Stalled schemes and permissions near expiry (Manchester and Birmingham pipeline only).'},
      {name: 'Unsold completed developments', n: (files.schemeLeads && files.schemeLeads.current_available_completed_blocks) || 0, state: 'Partial', note: 'Whole-scheme scan of Manchester, Cheltenham and Bristol (60+ homes).'},
      {name: 'Price reductions', n: null, state: 'Not tracked', note: 'No listing price history is collected. Source needed: portal price history.'},
      {name: 'Extended marketing periods', n: null, state: 'Not tracked', note: 'No days-on-market data. Source needed: portal listing dates.'},
      {name: 'Auction and pre-auction opportunities', n: ((files.lots && files.lots.lots) || []).filter(function (l) { return !l.stale && /upcoming|available/i.test(l.status || ''); }).length, state: 'Tracked', note: 'Live residential lots from the auction collectors.'},
      {name: 'EPC and regulatory capex pressure', n: null, state: 'Not tracked', note: 'EPC register is loaded for valuation but not yet joined to owners as a signal.'}
    ];
  }
  function distressByPostcode(signals) {
    const m = {};
    signals.forEach(function (s) { if (!s.past && s.postcode) (m[pcKey(s.postcode)] = m[pcKey(s.postcode)] || []).push(s); });
    return m;
  }
  // Debt-provider research: lenders that appear most often on pressured landlords' charges.
  function lenderExposure(preDistress) {
    const owners = (preDistress && preDistress.owners) || {};
    const tally = {};
    Object.keys(owners).forEach(function (no) {
      const o = owners[no];
      if (!(o.score >= 3)) return;
      String(o.lenders || '').split(';').map(function (x) { return x.trim(); }).filter(Boolean).forEach(function (l) {
        const k = l.replace(/\s+(plc|limited|ltd)\.?$/i, '').replace(/\s+t\/a.*$/i, '');
        (tally[k] = tally[k] || {lender: k, landlords: 0, emerging: 0}); tally[k].landlords++; if (o.score >= 4) tally[k].emerging++;
      });
    });
    return Object.keys(tally).map(function (k) { return tally[k]; }).filter(function (x) { return x.landlords >= 2; }).sort(function (a, b) { return b.emerging - a.emerging || b.landlords - a.landlords; });
  }

  // ---------- data quality ----------
  function freshness(updated, today, cadenceDays) {
    const age = updated ? daysBetween(String(updated).slice(0, 10), today) : null;
    const due = cadenceDays || 31;
    return {age: age, state: age == null ? 'unknown' : age <= due ? 'current' : age <= due * 2 ? 'ageing' : 'stale'};
  }

  // ---------- exports ----------
  function csv(rows) {
    const cell = function (v) { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    return rows.map(function (r) { return r.map(cell).join(','); }).join('\n');
  }

  root.PlatformModel = Object.freeze({
    STAGES: STAGES, STAGE_INDEX: STAGE_INDEX, REC: REC, STATUS: STATUS, LEVERS: LEVERS, READINESS: READINESS, READY_LABEL: READY_LABEL, DISTRESS_CLASSES: DISTRESS_CLASSES,
    dealKey: dealKey, recommend: recommend, autoStage: autoStage, riskRating: riskRating, toDeal: toDeal, applyRegister: applyRegister, isActive: isActive,
    kpis: kpis, needsDecision: needsDecision, groupBy: groupBy, priority: priority,
    baseLevers: baseLevers, runScenario: runScenario, scenarioSet: scenarioSet, sensitivities: sensitivities, caseFor: caseFor, gateRows: gateRows,
    readiness: readiness, demandChain: demandChain, cityKey: cityKey,
    distressSignals: distressSignals, distressCoverage: distressCoverage, distressByPostcode: distressByPostcode, lenderExposure: lenderExposure, pcKey: pcKey,
    freshness: freshness, csv: csv, daysBetween: daysBetween
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
