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
    const income = num(f.contractIncome);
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

  root.ScreenModel = Object.freeze({defaults: defaults, prepare: prepare, screen: screen, statusOf: statusOf, gapText: gapText, EVIDENCE_GATES: EVIDENCE_GATES});
})(typeof globalThis !== 'undefined' ? globalThis : this);
