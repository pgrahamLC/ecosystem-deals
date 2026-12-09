/* Deal screen: one value-add or distressed asset against the 14 gates.
   Pure. Builds the engine assumptions from a short form and calls the approved engine
   (EngineModel.runGates and bidCeiling on QuickModel and GatesModel). No figure is worked out here. */
(function (root) {
  'use strict';

  const FORMS = ['house', 'flat', 'hmo', 'other'];
  const COUNTRIES = ['England', 'Wales', 'Scotland'];
  // Gates whose open state is waiting on a document or IC, not on the numbers.
  const EVIDENCE_GATES = [6, 13, 14];

  function num(v) {
    if (v === '' || v == null) return null;
    const n = Number(String(v).replace(/[£,%\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }

  // The form's defaults: the house assumptions the engine uses when nothing is typed.
  function defaults(gatesCfg) {
    const a = root.EngineModel.config(gatesCfg, {});
    return {ltvPct: a.ltvPct, ratePct: a.ratePct, exitYieldPct: a.exitYieldPct, holdYears: a.holdYears, ownerSharePct: a.ownerSharePct};
  }

  // Form values (strings) -> what the engine needs. Returns the missing inputs when the deal cannot be run.
  function prepare(form, gatesCfg) {
    const f = form || {};
    const E = root.EngineModel;
    const missing = [];
    const price = num(f.price);
    const rent = num(f.rent);
    const homes = Math.max(1, Math.round(num(f.homes) || 1));
    const assetForm = FORMS.indexOf(f.form) >= 0 ? f.form : 'house';
    const country = COUNTRIES.indexOf(f.country) >= 0 ? f.country : 'England';
    const exitMode = f.exitMode === 'value' ? 'value' : 'yield';
    const exitValue = num(f.exitValue);
    if (!(price > 0)) missing.push('purchase price');
    if (!(rent > 0)) missing.push('stabilised rent');
    if (exitMode === 'value' && !(exitValue > 0)) missing.push('exit value');
    if (missing.length) return {ok: false, missing: missing};

    const over = {};
    const set = function (key, value) { if (value != null) over[key] = value; };
    set('ltvPct', num(f.ltvPct));
    set('ratePct', num(f.ratePct));
    set('holdYears', num(f.holdYears) > 0 ? num(f.holdYears) : null);
    if (exitMode === 'value') { over.exitBasis = 'value'; over.exitValue = exitValue; }
    else set('exitYieldPct', num(f.exitYieldPct) > 0 ? num(f.exitYieldPct) : null);
    set('leaseUpMonths', num(f.leaseUpMonths) > 0 ? Math.round(num(f.leaseUpMonths)) : null);
    set('cheque', num(f.cheque) > 0 ? num(f.cheque) : null);
    set('leaseYears', num(f.leaseYears) > 0 ? num(f.leaseYears) : null);
    set('vpValue', num(f.vpValue) > 0 ? num(f.vpValue) : null);
    // Operator contract income, when typed, sets the rent share and so gate 13. Blank keeps the house share.
    // Mack as sub-operator: the head operator pays Mack, our rent is the head-lease rent, and gate 13 does not apply.
    const sub = f.structure === 'sub';
    if (sub) { over.headOperator = String(f.headOperator || '').trim() || 'the head operator'; over.headOperatorEnd = String(f.headOperatorEnd || '').trim(); }
    const income = sub ? null : num(f.contractIncome);
    if (income > 0) over.ownerSharePct = rent / income * 100;
    over.nonUk = f.nonUk === true || f.nonUk === 'on';

    const site = {form: assetForm, channel: f.channel === 'agent' ? 'agent' : 'auction', postcode: '', city: ''};
    const mix = {units: homes, shared: assetForm === 'hmo'};
    const deal = Object.assign({}, E.dealOf(site, mix), {country: country});
    // A works cost typed in replaces the per-home allowances, the EPC allowance and the contingency, as on the Property page.
    const works = num(f.works);
    if (works != null && works >= 0) {
      const per = works / deal.homes;
      Object.assign(over, {refurbFlat: per, refurbHouse: per, refurbHmo: per, refurbOther: per, epcPerHome: 0, contingencyPct: 0});
    }
    const a = E.config(gatesCfg, over);
    return {ok: true, price: price, rent: rent, a: a, deal: deal, worksTyped: works != null && works >= 0, exitMode: exitMode};
  }

  function gapText(g) {
    if (g.headroom == null || g.qualitative) return '';
    // The engine's headroom is on one measure of the gate. When another measure decides it, the figure would mislead.
    if ((g.status === 'fail' && g.headroom >= 0) || (g.status === 'pass' && g.headroom < 0)) return '';
    if (g.unit === 'bp') return (g.headroom >= 0 ? '+' : '') + g.headroom + 'bp';
    if (g.unit === 'x') return (g.headroom >= 0 ? '+' : '') + g.headroom.toFixed(2) + 'x';
    return '';
  }
  function statusOf(g) {
    if (g.status === 'pass' && g.notApplicable) return {key: 'pass', label: 'Not applicable'};
    if (g.status === 'pass') return {key: 'pass', label: 'Pass'};
    if (g.status === 'fail') return {key: 'fail', label: 'Fail'};
    if (EVIDENCE_GATES.indexOf(g.n) >= 0) return {key: 'evidence', label: 'Awaiting evidence'};
    return {key: 'open', label: 'Not testable yet'};
  }

  // Run the deal. Returns the 14 cards, the summary figures and the highest price at which no gate fails.
  function screen(form, gatesCfg, opts) {
    const p = prepare(form, gatesCfg);
    if (!p.ok) return p;
    const E = root.EngineModel;
    const run = E.runGates(p.price, p.rent, p.a, gatesCfg, {}, p.deal);
    if (!run.ok) return {ok: false, missing: run.missing};
    const g = run.gates;
    const cards = g.gates.map(function (x) {
      const st = statusOf(x);
      return {n: x.n, group: x.group, name: x.name, value: x.valueText, threshold: x.thresholdText, status: st.key, label: st.label,
        gap: gapText(x), gapUnit: x.unit, headroom: x.headroom, binding: g.binding && g.binding.n === x.n && x.status !== 'pass'};
    });
    const count = function (k) { return cards.filter(function (c) { return c.status === k; }).length; };
    const ceiling = opts && opts.skipCeiling ? undefined : E.bidCeiling(p.rent, p.a, gatesCfg, {}, p.deal);
    const r = run.result, m = run.metrics;
    return {
      ok: true, cards: cards, groups: g.groups,
      passed: count('pass'), failed: count('fail'), evidence: count('evidence'), open: count('open'),
      takeaway: root.GatesModel.takeaway(g),
      figures: {
        price: p.price, allIn: r.allIn, acquisition: run.costs.acq.total, works: run.costs.works.total, rent: p.rent, opex: run.costs.opex.total,
        noi: m.noi, yieldOnCost: m.yieldOnCost, exitValue: r.exitValue, exitYield: Number(run.input.exitYieldPct) / 100,
        unleveredIrr: r.unleveredIrr, leveredIrr: r.leveredIrr, multiple: r.multiple, equity: r.equity, debt: r.debt,
        holdYears: r.holdYears, leaseUpMonths: p.a.leaseUpMonths || 0, ownerSharePct: p.a.ownerSharePct
      },
      ceiling: ceiling, ceilingGap: ceiling != null ? ceiling - p.price : null,
      maxLtv: g.maxLtv, worksTyped: p.worksTyped, exitMode: p.exitMode
    };
  }

  // ---------- what it takes to clear ----------
  // Solvers only: each step is a full engine run, so every answer reconciles with the Model.
  function failsAt(p, cfg, price, rent, aOver) {
    const a = aOver ? Object.assign({}, p.a, aOver) : p.a;
    const u = root.EngineModel.runGates(price, rent, a, cfg, {}, p.deal);
    return u.ok ? u : null;
  }
  function noFail(u) { return !!u && u.gates.gates.every(function (g) { return g.status !== 'fail'; }); }
  function gatePasses(n) { return function (u) { return !!u && u.gates.gates[n - 1].status !== 'fail'; }; }
  // Highest value of x in [lo, hi] at which test holds, where the test gets easier as x falls.
  function highest(test, lo, hi, step) {
    if (!test(lo)) return null;
    if (test(hi)) return {at: hi, capped: true};
    for (let i = 0; i < 60 && hi - lo > step; i++) { const mid = (lo + hi) / 2; if (test(mid)) lo = mid; else hi = mid; }
    return {at: lo, capped: false};
  }
  // Lowest x in [lo, hi] at which test holds, where the test gets easier as x rises.
  function lowest(test, lo, hi, step) {
    if (!test(hi)) return null;
    if (test(lo)) return {at: lo, capped: true};
    for (let i = 0; i < 60 && hi - lo > step; i++) { const mid = (lo + hi) / 2; if (test(mid)) hi = mid; else lo = mid; }
    return {at: hi, capped: false};
  }
  function stabNoi(u) { return u.metrics.annualRent - u.metrics.annualOpex; }

  // "All hurdles clear at": the price, entry yield, rent and exit yield at which no gate fails, one moved at a time.
  function clearAt(form, cfg) {
    const p = prepare(form, cfg);
    if (!p.ok) return null;
    const E = root.EngineModel;
    const ceiling = E.bidCeiling(p.rent, p.a, cfg, {}, p.deal);
    const at = ceiling != null ? failsAt(p, cfg, ceiling, p.rent) : null;
    const rentHit = lowest(function (r) { return noFail(failsAt(p, cfg, p.price, r)); }, p.rent * 0.5, p.rent * 3, 50);
    const base = failsAt(p, cfg, p.price, p.rent);
    const exitTest = function (y) { return noFail(failsAt(p, cfg, p.price, p.rent, {exitBasis: 'anchor', exitValue: null, exitYieldPct: y})); };
    const exitHit = highest(exitTest, 2, 15, 0.01);
    const failing = function (u) { return u ? u.gates.gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }) : []; };
    // Gates still failing at the most favourable end of each search: they need another lever.
    const exitBlockers = exitHit ? [] : failing(failsAt(p, cfg, p.price, p.rent, {exitBasis: 'anchor', exitValue: null, exitYieldPct: 2}));
    const rentBlockers = rentHit ? [] : failing(failsAt(p, cfg, p.price, p.rent * 3));
    return {
      price: ceiling, entryYield: at ? stabNoi(at) / ceiling : null, allIn: at ? at.result.allIn : null,
      rent: rentHit ? Math.ceil(rentHit.at / 50) * 50 : null, rentCapped: rentHit ? rentHit.capped : false,
      exitYield: exitHit ? Math.floor(exitHit.at * 100) / 10000 : null, exitCapped: exitHit ? exitHit.capped : false,
      exitValue: exitHit && base ? stabNoi(base) / (exitHit.at / 100) : null,
      exitBlockers: exitBlockers, rentBlockers: rentBlockers,
      awaiting: base ? base.gates.gates.filter(function (g) { return g.status === 'amber'; }).map(function (g) { return g.n; }) : []
    };
  }

  // Per gate: the most that can be paid with this gate alone not failing, and what else it needs.
  const LEVERS = {
    1: ['Needs a positive unlevered profit so income and capital can be shown apart.'],
    2: ['Lower price', 'Lower works', 'Higher stabilised rent', 'Shorter lease-up', 'Lower exit yield, with evidence'],
    3: ['Lower all-in cost: price, works, fees', 'Higher stabilised rent', 'Profit on cost needs exit value at least 1.2x the all-in cost'],
    4: ['Lower price', 'Debt only adds return while yield on cost is above the loan rate', 'Shorter hold lowers the multiple asked'],
    5: ['Clears when gates 2 to 4 clear net of all fees'],
    6: ['Enter the approved equity cheque and Phase 1 equity', 'Higher cash on cash: lower price or higher rent'],
    7: ['Yield on cost above the loan rate: lower price, cheaper debt, or no debt'],
    8: ['Lower LTV', 'Exit value that supports the loan at sale'],
    9: ['Lower LTV or loan rate', 'Higher NOI'],
    10: ['Lower LTV', 'Fix or hedge the rate', 'Higher NOI'],
    11: ['Lower price or higher NOI raises the break-even exit yield'],
    12: ['Lower price', 'Lower LTV', 'Tested at rent down 10% and exit yield out 50bp'],
    13: ['Evidence of operator contract income at least 1.5x our rent', 'Lower rent share to us'],
    14: ['Signed lease with 15 years or more left at sale', 'Or a vacant possession value to cap the exit']
  };
  // Gates whose threshold or result moves with the market or the calendar, and why. The rest are fixed by the deal.
  const TIME_SENSITIVE = {
    2: 'Threshold moves with the gilt anchor',
    3: 'Profit on cost moves with the exit yield',
    4: 'Threshold moves with the gilt anchor',
    6: 'Threshold moves with the gilt anchor',
    7: 'Moves with the loan rate',
    9: 'Moves with the loan rate',
    10: 'Moves with the loan rate',
    11: 'Threshold moves with the exit yield anchor',
    12: 'Moves with the exit yield',
    14: 'Years left at sale fall as the hold lengthens'
  };
  function needs(form, cfg) {
    const p = prepare(form, cfg);
    if (!p.ok) return null;
    const base = failsAt(p, cfg, p.price, p.rent);
    if (!base) return null;
    return base.gates.gates.map(function (g) {
      const evidence = g.status === 'amber' ? g.evidence : '';
      let price = null, capped = false;
      if (!g.qualitative && g.n !== 13) {
        const hit = highest(function (x) { return gatePasses(g.n)(failsAt(p, cfg, x, p.rent)); }, Math.max(1000, p.price * 0.2), p.price * 4, 250);
        if (hit) { price = Math.floor(hit.at / 500) * 500; capped = hit.capped; }
      }
      return {n: g.n, status: g.status, price: price, capped: capped, gapToPrice: price != null ? price - p.price : null, evidence: evidence,
        levers: LEVERS[g.n] || [], timeSensitive: TIME_SENSITIVE[g.n] || ''};
    });
  }

  // Gates that fail across a price x second-variable grid. Each cell is a full engine run.
  function grid(form, cfg, axis) {
    const p = prepare(form, cfg);
    if (!p.ok) return null;
    const cols = [-0.2, -0.1, 0, 0.1, 0.2];
    let rows, rowLabel, run;
    if (axis === 'exit') {
      const y0 = p.exitMode === 'value' ? null : p.a.exitYieldPct;
      const base = y0 != null ? y0 : Number(failsAt(p, cfg, p.price, p.rent).input.exitYieldPct);
      rows = [-1, -0.5, 0, 0.5, 1].map(function (d) { return Math.round((base + d) * 100) / 100; }).filter(function (y) { return y > 0.5; });
      rowLabel = function (y) { return y.toFixed(2) + '%'; };
      run = function (y, price) { return failsAt(p, cfg, price, p.rent, {exitBasis: 'anchor', exitValue: null, exitYieldPct: y}); };
    } else {
      rows = [-0.15, -0.1, -0.05, 0, 0.05, 0.1];
      rowLabel = function (d) { return Math.round(p.rent * (1 + d)).toLocaleString('en-GB'); };
      run = function (d, price) { return failsAt(p, cfg, price, p.rent * (1 + d)); };
    }
    return {axis: axis === 'exit' ? 'exit' : 'rent', cols: cols.map(function (d) { return {d: d, price: Math.round(p.price * (1 + d))}; }),
      rows: rows.map(function (r) {
        return {key: r, label: rowLabel(r), base: axis === 'exit' ? Math.abs(r - rows[Math.floor(rows.length / 2)]) < 1e-9 : r === 0,
          cells: cols.map(function (d) {
            const u = run(r, p.price * (1 + d));
            if (!u) return {fails: null, passed: null};
            const gs = u.gates.gates;
            return {fails: gs.filter(function (g) { return g.status === 'fail'; }).length, passed: gs.filter(function (g) { return g.status === 'pass'; }).length};
          })};
      })};
  }

  // Scenarios: the same deal against other hurdle settings or another exit. None of them changes the base case.
  function scenarios(form, cfg, market) {
    const p = prepare(form, cfg);
    if (!p.ok) return null;
    const m = market || {};
    const withAnchors = function (an) { return Object.assign({}, cfg, {anchors: Object.assign({}, cfg.anchors, an)}); };
    const list = [{key: 'base', name: 'Approved hurdles', basis: 'gates.json as approved, ' + (cfg.updated || ''), cfg: cfg, form: form}];
    if (m.gilt5 != null) list.push({key: 'gilt5', name: 'Gilt anchor at today\'s 5-year gilt', basis: (m.gilt5 * 100).toFixed(2) + '%, Bank of England, ' + m.giltDay, cfg: withAnchors({gilt: m.gilt5}), form: form, timeSensitive: true});
    if (m.gilt10 != null) list.push({key: 'gilt10', name: 'Gilt anchor at today\'s 10-year gilt', basis: (m.gilt10 * 100).toFixed(2) + '%, Bank of England, ' + m.giltDay, cfg: withAnchors({gilt: m.gilt10}), form: form, timeSensitive: true});
    if (m.bankRateFwd != null && m.bankRateNow != null) {
      const up = (m.bankRateFwd - m.bankRateNow) * 100;
      const rate = (num(form.ratePct) != null ? num(form.ratePct) : p.a.ratePct) + up;
      list.push({key: 'rate', name: 'Loan rate up with the forecast Bank Rate', basis: 'Bank Rate ' + (m.bankRateNow * 100).toFixed(2) + '% to ' + (m.bankRateFwd * 100).toFixed(2) + '% (' + m.bankRateSource + '), loan rate ' + rate.toFixed(2) + '%', cfg: cfg, form: Object.assign({}, form, {ratePct: String(rate)}), timeSensitive: true});
    }
    // Early exit: once the council lease is signed, sell at year 3 to an investor at the market yield on file.
    if (m.marketExitYield != null) {
      list.push({key: 'exit3', name: 'Sell at year 3 once the council lease is in place', basis: 'Hold 3 years, sold at ' + (m.marketExitYield * 100).toFixed(2) + '% (' + m.marketExitSource + ')' + (num(form.leaseYears) > 0 ? ', lease ' + num(form.leaseYears) + ' years' : ', gate 14 needs the lease length'), cfg: cfg,
        form: Object.assign({}, form, {holdYears: '3', exitMode: 'yield', exitYieldPct: String(m.marketExitYield * 100)})});
    }
    list.push({key: 'hold5', name: 'Hold 5 years', basis: 'Same deal, sold at year 5', cfg: cfg, form: Object.assign({}, form, {holdYears: '5'})});
    return list.map(function (s) {
      const r = screen(s.form, s.cfg);
      if (!r.ok) return {key: s.key, name: s.name, basis: s.basis, ok: false};
      return {key: s.key, name: s.name, basis: s.basis, ok: true, timeSensitive: !!s.timeSensitive, passed: r.passed, failed: r.failed, evidence: r.evidence,
        ceiling: r.ceiling, leveredIrr: r.figures.leveredIrr, multiple: r.figures.multiple,
        failing: r.cards.filter(function (c) { return c.status === 'fail'; }).map(function (c) { return c.n; })};
    });
  }

  // ---------- how a failing deal can pass ----------
  // Each lever moved on its own through the engine (PassLevers), so every figure reconciles with the Model.
  function howToPass(form, cfg) {
    const PL = root.PassLevers;
    const p = prepare(form, cfg);
    if (!p.ok || !PL) return null;
    const E = root.EngineModel;
    const base = E.runGates(p.price, p.rent, p.a, cfg, {}, p.deal);
    if (!base.ok) return null;
    const income = form.structure === 'sub' ? null : num(form.contractIncome);
    const gbp = PL.money;
    const run = function (changes) {
      const f = Object.assign({}, form);
      changes.forEach(function (c) { f[c[0].field] = String(c[1]); });
      const q = prepare(f, cfg);
      if (!q.ok) return null;
      const u = E.runGates(q.price, q.rent, q.a, cfg, {}, q.deal);
      return u.ok ? u.gates.gates : null;
    };
    const roundTo = function (step) { return function (v, dir) { return dir > 0 ? Math.ceil(v / step - 1e-9) * step : Math.floor(v / step + 1e-9) * step; }; };
    const levers = [];
    levers.push({key: 'price', field: 'price', label: 'Purchase price', cur: p.price, lo: p.price * 0.3, dir: 'down', tol: 100, round: roundTo(500),
      say: function (v, c) { return 'Price ' + gbp(v) + ' or below' + PL.change(v, c); }});
    if (p.a.ltvPct > 0) {
      levers.push({key: 'rate', field: 'ratePct', label: 'Loan rate', cur: p.a.ratePct, lo: 0.5, dir: 'down', tol: 0.005, round: roundTo(0.05),
        say: function (v) { return 'Debt at ' + v.toFixed(2) + '% or below, from ' + p.a.ratePct.toFixed(2) + '%'; }});
    }
    levers.push({key: 'ltv', field: 'ltvPct', label: 'Loan to value', cur: p.a.ltvPct, lo: 0, hi: (cfg.ltvMax || 0.6) * 100, dir: 'both', tol: 0.1, scale: Math.max(p.a.ltvPct, 10),
      round: function (v, dir) { return dir > 0 ? Math.ceil(v - 1e-9) : Math.floor(v + 1e-9); },
      say: function (v, c) { return v <= 0 ? 'No debt, from ' + c + '% LTV' : 'LTV ' + v + '% ' + (v < c ? 'or below' : 'or above') + ', from ' + c + '%'; }});
    if (p.exitMode === 'value') {
      const ev = num(form.exitValue);
      levers.push({key: 'exitValue', field: 'exitValue', label: 'Exit value', cur: ev, hi: ev * 2, dir: 'up', tol: 250, round: roundTo(1000),
        say: function (v, c) { return 'Exit value ' + gbp(v) + ' or above' + PL.change(v, c) + ', with sales evidence'; }});
    } else {
      levers.push({key: 'exit', field: 'exitYieldPct', label: 'Exit yield', cur: p.a.exitYieldPct, lo: 2, dir: 'down', tol: 0.005, round: roundTo(0.05),
        say: function (v) { return 'Exit yield ' + v.toFixed(2) + '% or below, from ' + p.a.exitYieldPct.toFixed(2) + '%, with sales evidence'; }});
    }
    levers.push({key: 'hold', field: 'holdYears', label: 'Hold', cur: p.a.holdYears, lo: 1, hi: 10, dir: 'both', step: 1, discrete: true,
      say: function (v, c) { return 'Hold ' + v + ' years, from ' + c; }});
    const shareText = function (v) {
      if (!(income > 0)) return '';
      const sh = v / income * 100, now = p.rent / income * 100;
      return ', owner share ' + sh.toFixed(1) + '% of the contract income (' + (sh < now ? 'pay Mack more' : 'pay Mack less') + ')';
    };
    levers.push({key: 'rent', field: 'rent', label: income > 0 ? 'Rent to us, so the share paid to Mack' : 'Rent to us', cur: p.rent, lo: p.rent * 0.5, hi: p.rent * 2, dir: 'both', tol: 10, round: roundTo(50),
      say: function (v, c) { return 'Rent to us ' + gbp(v) + ' a year ' + (v > c ? 'or above' : 'or below') + PL.change(v, c) + shareText(v); }});
    const works = base.costs.works.total;
    if (works > 0) {
      levers.push({key: 'works', field: 'works', label: 'Works', cur: works, lo: 0, dir: 'down', tol: 100, round: roundTo(500),
        say: function (v, c) { return 'Works ' + gbp(v) + ' or below' + PL.change(v, c); }});
    }
    const lu = p.a.leaseUpMonths || 0;
    if (lu > 0) {
      levers.push({key: 'leaseUp', field: 'leaseUpMonths', label: 'Lease-up', cur: lu, lo: 0, dir: 'down', step: 1, discrete: true, scale: Math.max(lu, 12),
        say: function (v) { return 'Lease-up ' + v + ' months or less, from ' + lu; }});
    }
    const out = PL.solve(base.gates.gates, levers, run);
    out.evidence = base.gates.gates.filter(function (g) { return g.status === 'amber' && g.n !== 1; }).map(function (g) { return {n: g.n, name: g.name, need: g.evidence}; });
    return out;
  }


  // Cards from a gate result the Model has already scored (lcGates.current()). With headOperator, gate 13 is shown
  // as not applicable: Mack is paid by the head operator, so there is no cover of ours to test.
  function fromGates(g, opts) {
    if (!g || !Array.isArray(g.gates)) return null;
    const head = !!(opts && opts.headOperator);
    const cards = g.gates.map(function (x) {
      const row = head && x.n === 13 ? Object.assign({}, x, {status: 'pass', notApplicable: true}) : x;
      const st = statusOf(row);
      return {n: row.n, group: row.group, name: row.name, value: row.valueText, threshold: row.thresholdText, status: st.key, label: st.label,
        gap: row.notApplicable ? '' : gapText(row), headroom: row.headroom, binding: !!(g.binding && g.binding.n === row.n && row.status !== 'pass')};
    });
    const count = function (k) { return cards.filter(function (c) { return c.status === k; }).length; };
    return {cards: cards, groups: g.groups, passed: count('pass'), failed: count('fail'), evidence: count('evidence'), open: count('open')};
  }

  root.ScreenModel = Object.freeze({fromGates: fromGates, howToPass: howToPass, clearAt: clearAt, needs: needs, grid: grid, scenarios: scenarios, LEVERS: LEVERS, TIME_SENSITIVE: TIME_SENSITIVE, defaults: defaults, prepare: prepare, screen: screen, statusOf: statusOf, gapText: gapText, EVIDENCE_GATES: EVIDENCE_GATES});
})(typeof globalThis !== 'undefined' ? globalThis : this);
