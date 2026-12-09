/* Fourteen gates. One fail stops the deal. No gate is waived. */
(function (root) {
  'use strict';
  const GROUPS = [
    ['return', 'Return', [1, 2, 3, 4, 5, 6]],
    ['debt', 'Debt', [7, 8, 9, 10]],
    ['risk', 'Risk', [11, 12, 13, 14]]
  ];

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function bp(rate) { return Math.round(rate * 10000); }
  function pct(rate) { return rate == null ? 'Not testable yet' : (rate * 100).toFixed(1) + '%'; }
  function times(value) { return value == null ? 'Not testable yet' : value.toFixed(2) + 'x'; }
  function money(value) {
    if (value == null || !Number.isFinite(value)) return 'Not testable yet';
    return '£' + Math.round(value).toLocaleString('en-GB');
  }
  function giltCompound(gilt, years) {
    return Math.pow(1 + gilt, years) - 1;
  }
  function multipleFor(hold, config) {
    const years = hold || config.anchors.holdYears;
    const row = (config.multiples || []).find((item) => years <= item.maxYears);
    return row ? row.multiple : 1.7;
  }
  function thresholds(config) {
    const a = config.anchors;
    const s = config.spreadsBp;
    const hold = a.holdYears;
    const yoc = a.exitYield + (s.yocOverExit || 0) / 10000;
    return {
      gilt: a.gilt,
      debtCost: a.debtCost,
      exitYield: a.exitYield,
      hold,
      unleveredIrr: a.gilt + s.unleveredIrr / 10000,
      yoc,
      profitOnCost: config.profitOnCostMin != null && config.profitOnCostMin !== '' ? Number(config.profitOnCostMin) : giltCompound(a.gilt, hold),
      profitOnCostTyped: config.profitOnCostMin != null && config.profitOnCostMin !== '',
      leveredIrr: a.gilt + s.leveredIrr / 10000,
      postTaxIrr: a.gilt + s.postTax / 10000,
      multiple: multipleFor(hold, config),
      cashOnCash: a.gilt + s.cashOnCash / 10000,
      leverageSpread: a.debtCost + s.leverageSpread / 10000,
      ltvMax: config.ltvMax,
      ltcFlag: config.ltcFlag,
      // A lender covenant above the plan minimum becomes the hurdle, as in the appraisal tool.
      dscr: Math.max(config.dscrMin, Number(config.lenderIcr) > 0 ? Number(config.lenderIcr) : 0),
      dscrPlan: config.dscrMin,
      lenderIcr: Number(config.lenderIcr) > 0 ? Number(config.lenderIcr) : null,
      lenderLtv: Number(config.lenderLtv) > 0 ? Number(config.lenderLtv) : null,
      worksMax: Number(config.worksMaxPct) > 0 ? Number(config.worksMaxPct) : null,
      lotMin: Number(config.lotMin) > 0 ? Number(config.lotMin) : null,
      lotMax: Number(config.lotMax) > 0 ? Number(config.lotMax) : null,
      dscrStressRate: a.debtCost + (s.refiStress != null ? s.refiStress : s.leverageSpread) / 10000,
      refiStressBp: s.refiStress != null ? s.refiStress : s.leverageSpread,
      breakEven: a.exitYield + s.breakEven / 10000,
      downsideExit: a.exitYield + s.downsideExit / 10000,
      operatorCover: config.operatorCoverMin,
      concentration: config.concentrationMax,
      phase1Equity: Number(config.phase1Equity) > 0 ? Number(config.phase1Equity) : null,
      leaseTermMin: Number(config.leaseTermMin) > 0 ? Number(config.leaseTermMin) : 15,
      downsideMultipleMin: config.downsideMultipleMin,
      downsideDscrMin: config.downsideDscrMin,
      downsideRentCut: config.downsideRentCut,
      spreads: s,
      taxRate: config.taxRate
    };
  }
  function irr(cash) {
    if (!cash || cash.length < 2) return null;
    let rate = 0.1;
    for (let i = 0; i < 50; i++) {
      let npv = 0;
      let slope = 0;
      for (let t = 0; t < cash.length; t++) {
        const den = Math.pow(1 + rate, t);
        npv += cash[t] / den;
        if (t) slope -= t * cash[t] / Math.pow(1 + rate, t + 1);
      }
      if (!Number.isFinite(npv) || !slope) return null;
      const next = rate - npv / slope;
      if (Math.abs(next - rate) < 1e-7) return next;
      rate = next;
    }
    return Number.isFinite(rate) ? rate : null;
  }
  function postTaxIrr(metrics, config) {
    if (metrics.postTaxIrr != null) return metrics.postTaxIrr;
    const flows = metrics.annualLevered;
    if (!flows || flows.length < 2) return null;
    const tax = config.taxRate;
    const taxed = flows.map((row, index) => {
      if (!index) return row;
      const profit = row > 0 ? row : 0;
      return row - profit * tax;
    });
    return irr(taxed);
  }
  function gate(partial) {
    return Object.assign({headroom: null, unit: '', valueText: '', thresholdText: '', calc: '', evidence: ''}, partial);
  }
  function minRatio(actual, threshold) {
    if (actual == null || !threshold) return null;
    return (actual - threshold) / Math.abs(threshold);
  }
  function maxRatio(actual, threshold) {
    if (actual == null || !threshold) return null;
    return (threshold - actual) / Math.abs(threshold);
  }
  function score(metrics, evidence, config) {
    const t = thresholds(config);
    const ev = evidence || {};
    const m = metrics || {};
    const yoc = m.yieldOnCost;
    // Profit on cost, as in the appraisal tool: (exit value - all-in cost) / all-in cost. Rent during the hold is left
    // out, because the IRR hurdles already count it.
    const profit = m.exitValue != null && m.allIn > 0 ? (m.exitValue - m.allIn) / m.allIn : m.profitOnCost;
    const dscr = m.annualInterest > 0 ? m.noi / m.annualInterest : (m.debt ? null : null);
    const dscrUse = m.dscr != null ? m.dscr : dscr;
    // The loan's own rate drives hurdles 7 and 10. The test rate is used only when no loan rate is known.
    const loanRate = m.interestRate > 0 ? m.interestRate : t.debtCost;
    const stressRate = loanRate + t.refiStressBp / 10000;
    const stressDebt = m.debt > 0 ? m.debt * stressRate : 0;
    const dscrStress = stressDebt > 0 && m.noi != null ? m.noi / stressDebt : (m.debt ? null : null);
    const spreadHurdle = loanRate + (t.spreads.leverageSpread || 0) / 10000;
    // Cash on cash on the equity left in (all-in cost less the loan), as in the appraisal tool.
    const equityLeft = m.allIn > 0 && m.debt != null ? m.allIn - m.debt : null;
    const coc = equityLeft != null && m.noi != null ? (equityLeft <= 0 ? Infinity : (m.noi - (m.annualInterest || 0)) / equityLeft)
      : (m.cashOnCash != null ? m.cashOnCash : (m.peakEquity > 0 && m.noi != null ? (m.noi - (m.annualInterest || 0)) / m.peakEquity : null));
    // LTV "at all times": the higher of the purchase test (loan over the lower of price and value) and the sale test.
    const exitLtv = m.debt > 0 && m.exitValue > 0 ? m.debt / m.exitValue : null;
    const ltvAll = m.ltv == null ? exitLtv : (exitLtv == null ? m.ltv : Math.max(m.ltv, exitLtv));
    const post = postTaxIrr(m, config);
    const gates = [];

    // Gate 1, as in the appraisal tool: the income and capital shares are shown, not tested, so it clears once they can be.
    const split = m.incomeReturn != null && m.unleveredProfit ? true : false;
    gates.push(gate({
      n: 1, group: 'return', name: 'Return attribution',
      status: split ? 'pass' : 'amber',
      qualitative: true,
      valueText: split ? 'Income ' + Math.round(100 * m.incomeReturn / m.unleveredProfit) + '%, capital ' + Math.round(100 * (m.unleveredProfit - m.incomeReturn) / m.unleveredProfit) + '% of unlevered profit. Shown' : 'Not shown yet: the cash flow has no profit to split',
      thresholdText: 'Income and capital shown apart. Flat exit yield. No house price growth.',
      calc: 'Shown, not tested. Capital return uses a flat exit yield and no house price growth.',
      evidence: 'None. The split is worked out from the cash flow.',
      headroom: split ? 1 : -1, unit: ''
    }));

    const uIrr = m.unleveredIrr;
    gates.push(gate({
      n: 2, group: 'return', name: 'Unlevered IRR',
      status: uIrr == null ? 'amber' : (uIrr + 1e-8 >= t.unleveredIrr ? 'pass' : 'fail'),
      valueText: pct(uIrr), thresholdText: pct(t.unleveredIrr) + ' (gilts + ' + t.spreads.unleveredIrr + 'bp)',
      calc: 'Asset level, net of fees, pre tax and pre debt.',
      evidence: 'Use the unlevered XIRR from the cash flow.',
      headroom: uIrr == null ? null : bp(uIrr - t.unleveredIrr), unit: 'bp',
      ratio: minRatio(uIrr, t.unleveredIrr)
    }));

    const yocOk = yoc != null && yoc + 1e-8 >= t.yoc;
    const pocOk = profit != null && profit + 1e-8 >= t.profitOnCost;
    gates.push(gate({
      n: 3, group: 'return', name: 'Yield on cost and profit on cost',
      status: yoc == null || profit == null ? 'amber' : (yocOk && pocOk ? 'pass' : 'fail'),
      valueText: pct(yoc) + ' and ' + pct(profit),
      thresholdText: pct(t.yoc) + ' yield on cost and ' + pct(t.profitOnCost) + ' profit on cost' + (t.profitOnCostTyped ? '' : ' (gilts compounded over the hold)'),
      calc: 'Stabilised rent over all in cost, including works. Profit on cost is unlevered profit over all in cost, net of fees.',
      evidence: 'All in cost must include the works contingency.',
      headroom: yoc == null ? null : bp(Math.min(yoc - t.yoc, (profit == null ? yoc - t.yoc : profit - t.profitOnCost))),
      unit: 'bp',
      ratio: yoc == null || profit == null ? null : Math.min(minRatio(yoc, t.yoc), minRatio(profit, t.profitOnCost))
    }));

    const levOk = m.leveredIrr != null && m.leveredIrr + 1e-8 >= t.leveredIrr;
    const taxOk = post != null && post + 1e-8 >= t.postTaxIrr;
    const mult = m.leveredMultiple;
    // As in the appraisal tool, the equity multiple is tested now on the scale IC is to ratify.
    const multOk = mult != null && mult + 1e-8 >= t.multiple;
    let g4 = 'amber';
    if ((m.leveredIrr != null && !levOk) || (post != null && !taxOk) || (mult != null && !multOk)) g4 = 'fail';
    else if (levOk && taxOk && multOk) g4 = 'pass';
    gates.push(gate({
      n: 4, group: 'return', name: 'Levered IRR, equity multiple and post tax',
      status: g4,
      ratify: true,
      valueText: pct(m.leveredIrr) + ', ' + times(mult) + ', post tax ' + pct(post),
      thresholdText: pct(t.leveredIrr) + ' levered, ' + t.multiple.toFixed(1) + 'x multiple, post tax ' + pct(t.postTaxIrr),
      calc: 'Post tax uses the ' + Math.round(t.taxRate * 100) + '% main rate on positive levered cash, stand alone. The multiple scale (' + (config.multiples || []).map((row) => row.multiple + 'x').join(', ') + ' by hold) is IC to ratify, December 2026.',
      evidence: 'All three must clear. The multiple uses the scale IC is to ratify in December 2026.',
      headroom: m.leveredIrr == null ? null : bp(m.leveredIrr - t.leveredIrr), unit: 'bp',
      ratio: minRatio(m.leveredIrr, t.leveredIrr)
    }));

    // Gate 5, as in the appraisal tool: gates 2 to 4 must pass net of all fees, so a fail there fails gate 5 too.
    const netFail = gates.some((row) => row.n >= 2 && row.n <= 4 && row.status === 'fail');
    const netOpen = !netFail && gates.some((row) => row.n >= 2 && row.n <= 4 && row.status !== 'pass');
    gates.push(gate({
      n: 5, group: 'return', name: 'Net returns',
      status: netFail ? 'fail' : (netOpen ? 'amber' : 'pass'),
      qualitative: true,
      valueText: netFail ? 'Gates 2 to 4 do not all pass net of fees' : (netOpen ? 'Gates 2 to 4 cannot all be tested yet' : 'Gates 2 to 4 pass net of all fees'),
      thresholdText: 'Gates 2 to 4 are net of all fees, including LC fees, costs and leakage.',
      calc: 'Gross rent ' + money(m.annualRent) + '. Opex ' + money(m.annualOpex) + '. NOI ' + money(m.noi) + '. Fees in all in cost ' + money(m.fees) + '.',
      evidence: 'None. The fees typed in Inputs are already deducted in gates 2 to 4.',
      headroom: netFail || netOpen ? -1 : 1, unit: ''
    }));

    // Peak equity must sit inside the approved cheque and inside the concentration limit (a share of Phase 1 equity).
    const caps = [];
    if (m.cheque > 0) caps.push(m.cheque);
    if (t.phase1Equity) caps.push(t.phase1Equity * t.concentration);
    const cap = caps.length ? Math.min.apply(null, caps) : null;
    const chequeOk = cap != null && m.peakEquity != null && m.peakEquity <= cap + 1e-6;
    const cocOk = coc != null && coc + 1e-8 >= t.cashOnCash;
    let g6 = 'amber';
    // Payback is shown for the IC, not tested: the plan sets no payback threshold.
    if ((coc != null && !cocOk) || (cap != null && m.peakEquity != null && !chequeOk)) g6 = 'fail';
    // Passes once the concentration limit can be tested (cheque or Phase 1 equity entered) and both tests clear.
    else if (cocOk && cap != null && chequeOk) g6 = 'pass';
    gates.push(gate({
      n: 6, group: 'return', name: 'Peak equity, payback and cash on cash',
      status: g6,
      ratify: true,
      valueText: money(m.peakEquity) + ' peak equity, cash on cash ' + (coc === Infinity ? 'no equity left in' : pct(coc)) + ', payback ' + (m.paybackYears == null ? 'not shown' : m.paybackYears.toFixed(1) + ' years (shown, not tested)'),
      thresholdText: 'Peak equity at most ' + (cap == null ? 'the cheque and ' + pct(t.concentration) + ' of Phase 1 equity (neither entered yet)' : money(cap)) + '. Cash on cash on the equity left in at least ' + pct(t.cashOnCash) + ' (gilts + ' + t.spreads.cashOnCash + 'bp).',
      calc: 'The cash on cash floor is IC to ratify, December 2026. Needs the cheque or the Phase 1 equity to test the concentration limit.',
      evidence: 'Enter the approved cheque and the Phase 1 equity. Cash on cash is year one cash after interest, over the equity left in (all-in cost less the loan).',
      headroom: coc == null || coc === Infinity ? null : bp(coc - t.cashOnCash), unit: 'bp',
      ratio: coc == null || coc === Infinity ? null : minRatio(coc, t.cashOnCash)
    }));

    const spreadOk = yoc != null && yoc > spreadHurdle + 1e-9;
    const noDebt = !(m.debt > 0);
    gates.push(gate({
      n: 7, group: 'debt', name: 'Leverage spread',
      status: yoc == null ? 'amber' : (spreadOk || noDebt ? 'pass' : 'fail'),
      valueText: noDebt ? 'No debt' : pct(yoc),
      thresholdText: 'Above ' + pct(spreadHurdle) + ' (the loan rate' + (t.spreads.leverageSpread ? ' + ' + t.spreads.leverageSpread + 'bp' : '') + ')',
      calc: 'If this fails, the deal must clear with less debt or with none.',
      evidence: 'Test at drawdown and at each refinance. This model has the drawdown only.',
      headroom: yoc == null ? null : bp(yoc - spreadHurdle), unit: 'bp',
      ratio: minRatio(yoc, spreadHurdle)
    }));

    const ltv = ltvAll;
    const ltc = m.ltc;
    const ltvOk = ltv != null && ltv <= t.ltvMax + 1e-8;
    const cashOut = ltc != null && ltc > t.ltcFlag;
    gates.push(gate({
      n: 8, group: 'debt', name: 'LTV and LTC',
      status: ltv == null ? 'amber' : (ltvOk ? (cashOut && !ev.cashOut ? 'amber' : 'pass') : 'fail'),
      valueText: pct(ltv) + ' LTV (' + pct(m.ltv) + ' at purchase, ' + pct(exitLtv) + ' at sale), ' + pct(ltc) + ' LTC',
      thresholdText: 'LTV at most ' + pct(t.ltvMax) + ' at all times: the higher of loan over the lower of price and value, and loan over the exit value. LTC above ' + pct(t.ltcFlag) + ' is a cash out.',
      calc: cashOut ? 'LTC is above ' + pct(t.ltcFlag) + ' after funding. That cash out needs IC approval.' : 'Drawdown test. No refinance is modelled, so none is tested.',
      evidence: 'Tick cash out approval only if IC has approved an LTC above ' + pct(t.ltcFlag) + '.',
      headroom: ltv == null ? null : bp(t.ltvMax - ltv), unit: 'bp',
      ratio: maxRatio(ltv, t.ltvMax)
    }));

    gates.push(gate({
      n: 9, group: 'debt', name: 'Interest cover',
      status: !m.debt ? 'pass' : (dscrUse == null ? 'amber' : (dscrUse + 1e-8 >= t.dscr ? 'pass' : 'fail')),
      valueText: !m.debt ? 'No debt' : times(dscrUse) + (m.noi != null && m.debt > 0 ? ', debt yield ' + pct(m.noi / m.debt) : ''),
      thresholdText: t.dscr.toFixed(2) + 'x on year one stabilised income after LC fees' + (t.lenderIcr && t.lenderIcr > t.dscrPlan ? ' (lender covenant)' : ''),
      calc: 'NOI over year one interest. NOI is after the running costs and the LC yearly fee typed in Inputs.',
      evidence: 'None. Tested on the numbers.',
      headroom: dscrUse == null ? null : Math.round((dscrUse - t.dscr) * 100) / 100, unit: 'x',
      ratio: minRatio(dscrUse, t.dscr)
    }));

    gates.push(gate({
      n: 10, group: 'debt', name: 'Refinance sensitivity',
      status: !m.debt ? 'pass' : (dscrStress == null ? 'amber' : (dscrStress + 1e-8 >= t.dscrPlan ? 'pass' : 'fail')),
      valueText: !m.debt ? 'No debt' : times(dscrStress),
      thresholdText: t.dscrPlan.toFixed(2) + 'x with the loan rate up ' + t.refiStressBp + 'bp to ' + pct(stressRate) + ', no new equity',
      calc: 'Same debt balance. Interest reset to the loan rate plus ' + t.refiStressBp + 'bp.',
      evidence: 'No new equity is assumed.',
      headroom: dscrStress == null ? null : Math.round((dscrStress - t.dscrPlan) * 100) / 100, unit: 'x',
      ratio: minRatio(dscrStress, t.dscrPlan)
    }));

    const beU = m.breakEvenUnlev;
    const beL = m.breakEvenLev;
    // The plan: the exit yield at which we only get our equity back. That is the levered break-even.
    const beOk = beL != null && beL + 1e-8 >= t.breakEven;
    gates.push(gate({
      n: 11, group: 'risk', name: 'Break even exit yield',
      status: beL == null ? 'amber' : (beOk ? 'pass' : 'fail'),
      valueText: 'Levered ' + pct(beL) + (beU != null ? ' (unlevered ' + pct(beU) + ', shown)' : ''),
      thresholdText: pct(t.breakEven) + ' (exit yield + ' + t.spreads.breakEven + 'bp)',
      calc: 'Exit yield at which the equity is only just returned (levered profit is zero).',
      evidence: 'Uses this model exit NOI and costs. It is not a valuation.',
      headroom: beL == null ? null : bp(beL - t.breakEven), unit: 'bp',
      ratio: minRatio(beL, t.breakEven)
    }));

    const down = m.downside || {};
    const downDscrMin = Math.max(config.downsideDscrMin, t.lenderIcr || 0);
    // As in the appraisal tool: equity returned and debt covered in the worse case. The worse case loan is tested
    // against the lender's LTV covenant once one is entered, and shown until then.
    const downLtvMax = t.lenderLtv;
    const noDownDebt = !(m.debt > 0);
    const downOk = down.multiple != null && (noDownDebt || down.dscr != null)
      && down.multiple + 1e-8 >= config.downsideMultipleMin
      && (noDownDebt || down.dscr + 1e-8 >= downDscrMin)
      && (noDownDebt || downLtvMax == null || down.ltv == null || down.ltv <= downLtvMax + 1e-8);
    gates.push(gate({
      n: 12, group: 'risk', name: 'Base, downside and upside',
      status: down.multiple == null ? 'amber' : (downOk ? 'pass' : 'fail'),
      valueText: down.multiple == null ? 'Not testable yet' : times(down.multiple) + ' multiple, ' + (noDownDebt ? 'no debt' : times(down.dscr) + ' DSCR, ' + pct(down.ltv) + ' LTV'),
      thresholdText: 'Downside multiple at least ' + times(config.downsideMultipleMin) + ', DSCR at least ' + times(downDscrMin) + (downLtvMax ? ', LTV inside the lender covenant ' + pct(downLtvMax) : ', LTV shown (no lender covenant entered yet)') + '.',
      calc: 'Downside is exit yield plus ' + t.spreads.downsideExit + 'bp and rent minus ' + Math.round(config.downsideRentCut * 100) + '%. Upside earns no credit.',
      evidence: 'The base case is the other gates. This gate is the downside only.',
      headroom: down.dscr == null ? null : Math.round((down.dscr - downDscrMin) * 100) / 100, unit: 'x',
      ratio: minRatio(down.dscr, downDscrMin)
    }));

    const cover = m.operatorCover;
    // A direct let has no operator: hurdle 13 does not apply, and hurdle 14 is about the valuation basis, not a lease.
    const direct13 = m.directLet ? {
      status: 'pass',
      valueText: 'Not needed: a direct let has no operator',
      thresholdText: t.operatorCover.toFixed(2) + 'x contract income over the rent, when the homes are leased to an operator',
      calc: 'We collect the rent ourselves, so no operator has to stay solvent to pay us.',
      evidence: 'None. The tenants pay us; their arrears are in the bad debt allowance.',
      headroom: null, unit: 'x', ratio: null
    } : {};
    // Mack as a sub-operator under a head operator (for example Mears): Mack is paid by the head operator, not out of
    // our rent, so there is no margin of ours to test. Cleared as not applicable; the head operator is the real risk.
    const head = m.headOperator ? (m.headOperator === true ? 'the head operator' : String(m.headOperator)) : '';
    const head13 = head && !m.directLet ? {
      status: 'pass',
      qualitative: true,
      notApplicable: true,
      valueText: 'Not applicable: Mack is paid by ' + (m.headOperator === true ? 'a head operator' : 'the head operator (' + head + ')') + ', not out of our rent',
      thresholdText: t.operatorCover.toFixed(2) + 'x contract income over the rent, when Mack is paid out of our rent',
      calc: 'Mack is paid by the head operator, so there is no cover of ours to test.',
      evidence: 'The risk is the head operator: check ' + (m.headOperator === true ? 'its' : head + '\'s') + ' covenant and its contract end date' + (m.headOperatorEnd ? ' (' + m.headOperatorEnd + ')' : ', which is not entered yet') + '.',
      headroom: null, unit: 'x', ratio: null
    } : {};
    gates.push(gate(Object.assign({
      n: 13, group: 'risk', name: 'Operator rent cover',
      status: cover == null ? 'amber' : (cover + 1e-8 >= t.operatorCover ? 'pass' : 'fail'),
      valueText: cover == null ? 'Needs evidence' : times(cover),
      thresholdText: t.operatorCover.toFixed(2) + 'x contract income over the rent',
      calc: 'The contract rent the council or provider pays Mack, divided by the rent Mack pays us.',
      evidence: 'Enter the contract rent paid to Mack, or fill the contract rent column in the property schedule. A blank is not a pass.',
      headroom: cover == null ? null : Math.round((cover - t.operatorCover) * 100) / 100, unit: 'x',
      ratio: minRatio(cover, t.operatorCover)
    }, direct13, head13)));

    const direct14 = m.directLet ? {
      status: ev.term ? 'pass' : 'amber',
      qualitative: true,
      valueText: 'No operator lease: the homes are let on tenancies. ' + (ev.term ? 'Evidenced' : 'Needs evidence'),
      thresholdText: 'The sale is valued with the tenancies in place, and never above the lower of that and vacant possession without evidence.',
      calc: 'Qualitative. Comparable evidence is required.',
      evidence: 'Tick when the valuation basis for selling with the tenants in place is on file.',
      headroom: ev.term ? 1 : -1, unit: ''
    } : {};
    // Gate 14 for an operator lease, as in the appraisal tool: enough years left at sale passes; fewer passes only when
    // a vacant possession value is entered, because the exit is then capped at it. No lease length entered is no data.
    const shortLease = m.leaseRemaining != null && m.leaseRemaining + 1e-8 < t.leaseTermMin;
    const termOk = m.leaseRemaining != null && (!shortLease || m.vpValue > 0);
    gates.push(gate(Object.assign({
      n: 14, group: 'risk', name: 'Unexpired term at exit',
      status: termOk ? 'pass' : 'amber',
      qualitative: true,
      valueText: m.leaseRemaining == null ? 'Lease length not entered. Needs evidence'
        : m.leaseRemaining.toFixed(1) + ' years left at sale. ' + (!shortLease ? 'Exit valued as long income at the exit yield.' : (m.vpValue > 0 ? 'Exit capped at the vacant possession value ' + money(m.vpValue) + '.' : 'Enter the vacant possession value so the exit can be capped. Needs evidence')),
      thresholdText: t.leaseTermMin + ' years or more left at sale for a long income price. With fewer, the exit is the lower of investment value and vacant possession value.',
      calc: 'Years left at sale = lease length from rent start, less the hold.',
      evidence: 'Type the lease length in Hurdle settings. Under ' + t.leaseTermMin + ' years left at sale also needs the vacant possession value.',
      headroom: termOk ? 1 : -1, unit: ''
    }, direct14)));

    // Plan limits that are not gates: shown, never part of the verdict.
    const limits = [];
    const worksPct = m.price > 0 && m.works != null ? m.works / m.price : null;
    limits.push({name: 'Works as a share of the purchase price', value: worksPct == null ? 'Not testable yet' : pct(worksPct), limit: t.worksMax == null ? 'Not set' : 'At most ' + pct(t.worksMax),
      status: t.worksMax == null || worksPct == null ? 'not set' : (worksPct <= t.worksMax + 1e-8 ? 'within' : 'outside')});
    const lotSet = t.lotMin != null || t.lotMax != null;
    limits.push({name: 'Lot size: purchase price', value: money(m.price), limit: lotSet ? (t.lotMin != null ? money(t.lotMin) : 'Any') + ' to ' + (t.lotMax != null ? money(t.lotMax) : 'any') : 'Not set',
      status: !lotSet || m.price == null ? 'not set' : ((t.lotMin == null || m.price >= t.lotMin) && (t.lotMax == null || m.price <= t.lotMax) ? 'within' : 'outside')});

    const cleared = gates.filter((row) => row.status === 'pass').length;
    const fails = gates.filter((row) => row.status !== 'pass');
    const ranked = gates.filter((row) => row.ratio != null).sort((a, b) => a.ratio - b.ratio);
    const binding = ranked[0] || gates.find((row) => row.status !== 'pass') || gates[0];
    const maxLtv = suggestLtv(m, t);
    const maxPrice = m.noi > 0 && t.yoc > 0 ? m.noi / t.yoc : null;
    return {
      thresholds: t,
      gates,
      limits,
      cleared,
      fails: fails.length,
      verdict: cleared === 14 ? 'PASS' : 'FAIL',
      downside: gates[11].status === 'pass' ? 'PASS' : 'FAIL',
      binding,
      maxLtv,
      maxPrice,
      groups: GROUPS
    };
  }
  function suggestLtv(m, t) {
    if (!(m.price > 0) || !(m.noi > 0)) return null;
    const rate = m.interestRate > 0 ? m.interestRate : t.debtCost;
    if (m.yieldOnCost != null && m.yieldOnCost <= rate + (t.spreads.leverageSpread || 0) / 10000) return 0;
    const byDscr = m.noi / (t.dscr * m.price * rate);
    const byStress = m.noi / (t.dscrPlan * m.price * (rate + t.refiStressBp / 10000));
    return Math.max(0, Math.min(t.ltvMax, byDscr, byStress));
  }
  function parseRent(text) {
    const src = String(text || '');
    const year = src.match(/£\s*([0-9][0-9,]*)\s*(?:pa|p\.a\.|per annum)/i);
    if (year) return Number(year[1].replace(/,/g, ''));
    const month = src.match(/£\s*([0-9][0-9,]*)\s*(?:pcm|per month)/i);
    if (month) return Number(month[1].replace(/,/g, '')) * 12;
    return null;
  }
  function lotScreen(lot, config) {
    const price = num(lot && lot.guide_price);
    const text = ['title', 'grade_evidence', 'verification_note'].map((key) => lot && lot[key] ? String(lot[key]) : '').join(' ');
    const rent = parseRent(text);
    if (!(price > 0) || !(rent > 0)) {
      return {tag: 'untested', label: 'Not testable yet', reason: 'Guide price or rent is not on the listing. Not testable yet.'};
    }
    const gross = rent / price;
    const hurdle = thresholds(config).yoc;
    if (gross + 1e-8 < hurdle) {
      return {tag: 'out', label: 'Screens out on gate 3', reason: 'Gross yield ' + pct(gross) + ' is below the ' + pct(hurdle) + ' yield on cost hurdle, before costs.'};
    }
    return {tag: 'holds', label: 'Price screen holds', reason: 'Gross yield clears the yield on cost hurdle only. Other gates are not testable yet. This is not a pass.'};
  }
  function takeaway(result) {
    if (!result) return 'Gates are not testable yet.';
    if (result.verdict === 'PASS') return 'All 14 gates are cleared. The deal can proceed to IC.';
    const failed = result.gates.filter((row) => row.status === 'fail').map((row) => row.name);
    const amber = result.gates.filter((row) => row.status === 'amber').map((row) => row.n);
    const join = (items) => items.length <= 1 ? (items[0] || '') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
    let line = result.fails + ' of 14 are not cleared.';
    if (failed.length) line += ' Fails on ' + join(failed) + '.';
    if (result.maxLtv === 0) line += ' Yield on cost is below the debt hurdle, so cutting LTV does not fix it.';
    else if (result.maxLtv != null) line += ' Debt clears the cover tests at an LTV up to ' + pct(result.maxLtv) + '.';
    if (result.maxPrice) line += ' All in cost must be at most ' + money(result.maxPrice) + ' to clear yield on cost.';
    if (amber.length) line += ' Needs evidence on ' + amber.join(', ') + '.';
    return line;
  }

  root.GatesModel = Object.freeze({
    thresholds, score, lotScreen, takeaway, parseRent, irr, multipleFor, GROUPS, pct, times, money, bp
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
