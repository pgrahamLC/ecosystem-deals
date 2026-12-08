/* Development appraisal: the calculation. No page code here, so it runs the same in the browser and in tests.

   Built on the structure of our asset-level development models: (1) the homes to build and what each sells or
   lets for, (2) the cost plan, each line spread over the months on its own timing curve, with the construction
   lines on an S-curve, (3) the draw schedule: equity first up to a cap, then up to three loans in order, with
   interest and fees rolled into the loan, (4) sales and rental income, (5) unlevered free cash flow (the project
   before any borrowing) and levered free cash flow (the equity's cash after drawing and repaying the loans), and
   (6) the equity waterfall between investors (LP) and sponsor (GP).

   Every figure is a monthly array starting at month 0 (the start date). Money in pounds. Percent inputs are
   entered as percentages (5 means 5%). */
(function (root) {
  'use strict';

  const SQFT_PER_SQM = 10.7639;

  // ---------- small helpers ----------
  function num(v, d) { const n = Number(v); return v === '' || v == null || !isFinite(n) ? (d === undefined ? 0 : d) : n; }
  function zeros(n) { return new Array(n).fill(0); }
  function sum(a) { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s; }
  function addInto(a, b) { for (let i = 0; i < a.length; i++) a[i] += b[i] || 0; return a; }
  function monthDate(startIso, m) {
    const s = String(startIso || '2027-01-01').slice(0, 10).split('-').map(Number);
    const d = new Date(Date.UTC(s[0], s[1] - 1 + m, 1));
    return d.toISOString().slice(0, 10);
  }

  // Normal distribution function to near full double precision (about 1e-15), so S-curve months match Excel's
  // NORM.DIST to the penny: the Taylor series for erf below |x| = 3, a continued fraction for erfc above.
  function erfc(x) {
    const z = Math.abs(x);
    let r;
    if (z < 3) {
      let term = z, s = z;
      for (let k = 1; k < 200; k++) { term *= -z * z / k; const add = term / (2 * k + 1); s += add; if (Math.abs(add) < 1e-17 * Math.abs(s)) break; }
      r = 1 - 2 / Math.sqrt(Math.PI) * s;
    } else {
      // Lentz's method for erfc(z) = exp(-z²)/√π · 1/(z + 1/2/(z + 1/(z + 3/2/(z + ...))))
      let f = z, C = z, D = 0;
      for (let k = 1; k < 300; k++) {
        const a = k / 2;
        D = z + a * D; D = D === 0 ? 1e-300 : 1 / D;
        C = z + a / C; if (C === 0) C = 1e-300;
        const delta = C * D; f *= delta; if (Math.abs(delta - 1) < 1e-16) break;
      }
      r = Math.exp(-z * z) / Math.sqrt(Math.PI) / f;
    }
    return x >= 0 ? r : 2 - r;
  }
  function normCdf(x, mean, sd) { return 0.5 * erfc(-(x - mean) / (sd * Math.SQRT2)); }

  // ---------- timing curves ----------
  // How a cost is spread over months start..end (inclusive). Shares always add to exactly 1.
  //   single   all in the start month
  //   straight the same amount every month
  //   s        S-curve: slow start, fastest in the middle, slow finish. Monthly share is the slice of a normal curve
  //            centred on the middle of the period; sd sets how peaked it is (default a sixth of the duration)
  //   growing  rises steadily each month (month k of n gets k / (n(n+1)/2)): contingency drawn late in the build
  //   split    two payments: share1% in the start month and the rest in the end month
  const CURVES = {single: 'All in one month', straight: 'Evenly each month', s: 'S-curve (slow, fast, slow)', growing: 'Rising each month', split: 'Two payments'};
  function spread(amount, timing, n) {
    const out = zeros(n);
    if (!amount) return out;
    const t = timing || {};
    const start = Math.max(0, Math.min(n - 1, Math.round(num(t.start, 0))));
    const end = Math.max(start, Math.min(n - 1, Math.round(num(t.end, start))));
    const dur = end - start + 1;
    const curve = t.curve || 'straight';
    if (curve === 'single' || dur === 1) { out[start] = amount; return out; }
    if (curve === 'split') {
      const s1 = Math.max(0, Math.min(100, num(t.share1, 60))) / 100;
      out[start] += amount * s1; out[end] += amount * (1 - s1); return out;
    }
    if (curve === 'growing') {
      const tri = dur * (dur + 1) / 2;
      for (let k = 1; k <= dur; k++) out[start + k - 1] = amount * k / tri;
      return out;
    }
    if (curve === 's') {
      const sd = num(t.sd, 0) > 0 ? num(t.sd) : dur / 6;
      // A very wide curve is a straight line; do it exactly rather than through tiny differences.
      if (sd > dur * 1000) { for (let k = 0; k < dur; k++) out[start + k] = amount / dur; return out; }
      const mean = dur / 2, lo = normCdf(0, mean, sd), hi = normCdf(dur, mean, sd), span = hi - lo;
      for (let k = 0; k < dur; k++) out[start + k] = amount * (normCdf(k + 1, mean, sd) - normCdf(k, mean, sd)) / span;
      return out;
    }
    for (let k = 0; k < dur; k++) out[start + k] = amount / dur;
    return out;
  }

  // ---------- land tax ----------
  // Stamp duty land tax on the land purchase. Development land is normally bought at non-residential rates.
  function sdlt(price, mode) {
    const p = num(price);
    if (mode === 'none' || p <= 0) return 0;
    const bands = mode === 'residential'
      ? [[125000, 0], [250000, 0.02], [925000, 0.05], [1500000, 0.10], [Infinity, 0.12]]
      : [[150000, 0], [250000, 0.02], [Infinity, 0.05]];
    let tax = 0, lower = 0;
    for (const [upper, rate] of bands) { if (p > lower) tax += (Math.min(p, upper) - lower) * rate; lower = upper; }
    return Math.round(tax * 100) / 100;
  }

  // ---------- returns ----------
  // Dated internal rate of return, the same convention as Excel's XIRR (actual days / 365).
  function xirr(flows, dates) {
    const pos = flows.some((v) => v > 0), neg = flows.some((v) => v < 0);
    if (!pos || !neg) return null;
    const t0 = Date.parse(dates[0]);
    const yrs = dates.map((d) => (Date.parse(d) - t0) / 864e5 / 365);
    const npv = (r) => { let s = 0; for (let i = 0; i < flows.length; i++) if (flows[i]) s += flows[i] / Math.pow(1 + r, yrs[i]); return s; };
    let lo = -0.9999, hi = 1, flo = npv(lo), fhi = npv(hi);
    let guard = 0;
    while (flo * fhi > 0 && hi < 1e6 && guard++ < 60) { hi *= 2; fhi = npv(hi); }
    if (flo * fhi > 0) return null;
    for (let i = 0; i < 300; i++) {
      const mid = (lo + hi) / 2, fm = npv(mid);
      if (Math.abs(fm) < 1e-7 || hi - lo < 1e-12) return mid;
      if (flo * fm < 0) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; }
    }
    return (lo + hi) / 2;
  }
  function multiple(flows) {
    let p = 0, n = 0;
    flows.forEach((v) => { if (v > 0) p += v; else n -= v; });
    return n > 0 ? p / n : null;
  }
  function peakFunding(flows) {
    let c = 0, peak = 0;
    flows.forEach((v) => { c += v; if (c < peak) peak = c; });
    return -peak;
  }

  // ---------- inputs ----------
  function defaults() {
    return {
      name: 'New development', location: '', start: '2027-04-01', scenario: 'base',
      units: [],
      land: {price: null, tax: 'nonresidential', closingPct: 1, month: 0},
      planning: {amount: 0, month: 0},
      s106: {amount: 0, start: 13, end: 13, curve: 'single'},
      build: {ratePsm: 1800, otherHardPct: 2, start: 13, end: 24, curve: 's', sd: null},
      fees: {profPct: 6, designShare: 80, design: {start: 2, end: 12, curve: 's', sd: null}, cm: {start: 13, end: 24, curve: 's', sd: null}},
      statutory: {pct: 8, start: 4, end: 12, curve: 'split', share1: 60},
      contingency: {pct: 5, start: 15, end: 24, curve: 's', sd: null},
      developerReturn: {pct: 0, start: 1, end: 24, curve: 'straight'},
      marketing: {perSqft: 3, start: 24, end: 24, curve: 'single'},
      maintenance: {perUnitYear: 1200, start: 24, end: 30, curve: 'straight'},
      overrides: {},
      // Quick levers on the summary: move every sales value or the build cost by a percentage.
      // ffPct moves the forward funding price, ffShift moves every milestone by that many months, and ffFirstPct
      // (blank = as entered) sets the share paid at the first milestone, with the later ones scaled to fit.
      // ratePts adds that many percentage points to every loan's interest rate.
      adjust: {salesPct: 0, buildPct: 0, ffPct: 0, ffShift: 0, ffFirstPct: null, ratePts: 0},
      sale: {agentPct: 0.75, legalPct: 0.5},
      rent: {costPct: 25, exitYield: 5, exitMonth: null},
      grant: {amount: 0, month: 0},
      // Homes sold to a housing association under a forward funding agreement: their prices are paid in instalments
      // as the build reaches each milestone, not when the homes are finished.
      forwardFunding: {milestones: []},
      finance: {
        ltc: 50, equityFirstCap: 20, loanFees: 12500, baseRate: 3.75,
        tranches: [
          {name: 'Senior loan 1', share: 30, type: 'fixed', fixed: 5.5, margin: 2},
          {name: 'Senior loan 2', share: 10, type: 'fixed', fixed: 6.25, margin: 3},
          {name: 'Mezzanine loan', share: null, type: 'fixed', fixed: 12.5, margin: 8}
        ]
      },
      waterfall: {gpStake: 10, hurdle1: 6, hurdle2: 9, gpShare2: 40, gpShare3: 40},
      targets: {unleveredProfit: null, leveredProfit: null, unleveredIrr: 12, leveredIrr: 15, multiple: 1.2, profitOnGdv: 17.5}
    };
  }
  function merge(base, over) {
    if (over == null) return base;
    if (Array.isArray(base) || Array.isArray(over)) return over === undefined ? base : over;
    if (typeof base !== 'object' || typeof over !== 'object') return over;
    const out = Object.assign({}, base);
    Object.keys(over).forEach((k) => { out[k] = merge(base[k], over[k]); });
    return out;
  }
  function normalise(state) { return merge(defaults(), state || {}); }

  const SCENARIOS = {upside: {build: 0.9, value: 1.05, label: 'Upside'}, base: {build: 1, value: 1, label: 'Base case'}, downside: {build: 1.1, value: 0.95, label: 'Downside'}};

  // The forward funding milestones as the model uses them: the entered ones, moved by the timing lever, with the
  // first payment set to the chosen share and the later payments scaled so the total share is unchanged.
  function forwardMilestones(s) {
    const adj = s.adjust || {};
    const list = ((s.forwardFunding && s.forwardFunding.milestones) || []).filter((x) => num(x.pct) !== 0)
      .map((x) => ({label: x.label, month: Math.max(0, Math.round(num(x.month)) + Math.round(num(adj.ffShift))), pct: num(x.pct)}));
    const first = adj.ffFirstPct;
    if (first != null && first !== '' && list.length > 1) {
      let at = 0;
      list.forEach((x, i) => { if (x.month < list[at].month) at = i; });
      const total = sum(list.map((x) => x.pct)), rest = total - list[at].pct;
      const target = Math.max(0, Math.min(total, num(first)));
      if (rest > 0) { list.forEach((x, i) => { if (i !== at) x.pct *= (total - target) / rest; }); list[at].pct = target; }
    }
    return list;
  }

  function unitFacts(u, valueMult, ffMult) {
    const sqm = num(u.sqm), sqft = num(u.sqft) > 0 ? num(u.sqft) : sqm * SQFT_PER_SQM;
    const value = (num(u.value) > 0 ? num(u.value) : sqft * num(u.psf)) * valueMult * (u.tenure === 'ff' ? (ffMult || 1) : 1);
    return {sqm, sqft, value, rentPcm: num(u.rentPcm), tenure: u.tenure === 'rent' ? 'rent' : u.tenure === 'ff' ? 'ff' : 'sale', monthSold: Math.round(num(u.monthSold, 0)), monthLet: Math.round(num(u.monthLet, num(u.monthSold, 0))), plotPrice: num(u.plotPrice)};
  }

  // ---------- the model ----------
  function run(input, opts) {
    const s = normalise(input);
    const o = opts || {};
    const sc = SCENARIOS[o.scenario || s.scenario] || SCENARIOS.base;
    const adj = s.adjust || {};
    const buildMult = sc.build * (o.buildMult || 1) * (1 + num(adj.buildPct) / 100), valueMult = sc.value * (o.valueMult || 1) * (1 + num(adj.salesPct) / 100);
    const units = (s.units || []).map((u) => unitFacts(u, valueMult, 1 + num(adj.ffPct) / 100));
    const warnings = [];
    if (!units.length) warnings.push('No homes entered yet. Add the homes to build in the unit schedule.');

    const totalSqm = sum(units.map((u) => u.sqm)), totalSqft = sum(units.map((u) => u.sqft));
    const nRent = units.filter((u) => u.tenure === 'rent').length;
    const lastSale = units.reduce((m, u) => Math.max(m, u.tenure === 'sale' ? u.monthSold : 0), 0);
    const ffMilestones = forwardMilestones(s);
    const lastLet = units.reduce((m, u) => Math.max(m, u.tenure === 'rent' ? u.monthLet : 0), 0);
    const exitMonth = nRent ? Math.max(lastLet, Math.round(num(s.rent.exitMonth, lastLet + 12))) : 0;
    const timingEnds = [s.build.end, s.fees.design.end, s.fees.cm.end, s.statutory.end, s.contingency.end, s.developerReturn.end, s.marketing.end, s.maintenance.end, s.land.month, s.planning.month, s.grant.month, s.s106.end].concat(ffMilestones.map((x) => num(x.month))).map((v) => num(v));
    const horizon = Math.max(12, lastSale, exitMonth, Math.max.apply(null, timingEnds)) + 1;
    const n = horizon + 1;
    const dates = Array.from({length: n}, (_, m) => monthDate(s.start, m));

    // 1. Cost plan
    const landPrice = s.land.price != null && s.land.price !== '' ? num(s.land.price) : sum(units.map((u) => u.plotPrice));
    const buildCost = totalSqm * num(s.build.ratePsm) * buildMult;
    const otherHard = buildCost * num(s.build.otherHardPct) / 100;
    const hard = buildCost + otherHard;
    const prof = buildCost * num(s.fees.profPct) / 100;
    const design = prof * num(s.fees.designShare) / 100, cm = prof - design;
    const marketing = num(s.marketing.perSqft) * totalSqft;
    const statutory = hard * num(s.statutory.pct) / 100;
    const devReturn = (hard + prof + marketing + statutory) * num(s.developerReturn.pct) / 100;
    const contingency = buildCost * num(s.contingency.pct) / 100;
    const maintenance = num(s.maintenance.perUnitYear) * units.length;
    const landTax = sdlt(landPrice, s.land.tax);
    const lines = [
      {key: 'land', group: 'Land', label: 'Land price', amount: landPrice, timing: {curve: 'single', start: s.land.month}, how: 'Price agreed for the land (or the sum of the plot prices).'},
      {key: 'landTax', group: 'Land', label: 'Stamp duty on the land', amount: landTax, timing: {curve: 'single', start: s.land.month}, how: (s.land.tax === 'none' ? 'Not charged.' : 'Stamp duty land tax at ' + (s.land.tax === 'residential' ? 'residential' : 'non-residential') + ' rates.')},
      {key: 'landCosts', group: 'Land', label: 'Legal and other buying costs', amount: landPrice * num(s.land.closingPct) / 100, timing: {curve: 'single', start: s.land.month}, how: num(s.land.closingPct) + '% of the land price.'},
      {key: 'planning', group: 'Planning', label: 'Planning and entitlement costs', amount: num(s.planning.amount), timing: {curve: 'single', start: s.planning.month}, how: 'Application fees, consultants and planning work.'},
      {key: 's106', group: 'Planning', label: 'Section 106 and CIL contributions', amount: num(s.s106.amount), timing: s.s106, how: 'Planning obligations and Community Infrastructure Levy, as agreed with the council.'},
      {key: 'hard', group: 'Construction', label: 'Build cost', amount: hard, timing: s.build, how: Math.round(totalSqm) + ' m² × £' + Math.round(num(s.build.ratePsm) * buildMult).toLocaleString('en-GB') + ' per m², plus ' + num(s.build.otherHardPct) + '% other hard costs.'},
      {key: 'design', group: 'Professional fees', label: 'Design fees (architects and engineers)', amount: design, timing: s.fees.design, how: num(s.fees.designShare) + '% of professional fees (' + num(s.fees.profPct) + '% of build cost).'},
      {key: 'cm', group: 'Professional fees', label: 'Construction management', amount: cm, timing: s.fees.cm, how: (100 - num(s.fees.designShare)) + '% of professional fees.'},
      {key: 'statutory', group: 'Fees and charges', label: 'Statutory fees (building control, utilities, connections)', amount: statutory, timing: s.statutory, how: num(s.statutory.pct) + '% of build cost.'},
      {key: 'devReturn', group: 'Fees and charges', label: 'Development management fee', amount: devReturn, timing: s.developerReturn, how: num(s.developerReturn.pct) + '% of build, fees, marketing and statutory costs.'},
      {key: 'contingency', group: 'Contingency', label: 'Construction contingency', amount: contingency, timing: s.contingency, how: num(s.contingency.pct) + '% of build cost, held back for overruns.'},
      {key: 'marketing', group: 'Sales', label: 'Sales and marketing', amount: marketing, timing: s.marketing, how: '£' + num(s.marketing.perSqft) + ' per sq ft of homes.'},
      {key: 'maintenance', group: 'Holding', label: 'Maintenance until sold', amount: maintenance, timing: s.maintenance, how: '£' + num(s.maintenance.perUnitYear).toLocaleString('en-GB') + ' per home.'}
    ];
    lines.forEach((l) => {
      const ov = s.overrides && s.overrides[l.key];
      if (ov != null && ov !== '' && isFinite(Number(ov))) { l.calculated = l.amount; l.amount = Number(ov); l.overridden = true; }
      l.monthly = spread(l.amount, l.timing, n);
    });
    const costPre = zeros(n);
    lines.forEach((l) => addInto(costPre, l.monthly));
    const totalPre = sum(costPre);

    // 2. Sales and income
    const sales = zeros(n), saleCosts = zeros(n), rentNoi = zeros(n), capValue = zeros(n), grant = zeros(n), forward = zeros(n);
    const salePct = (num(s.sale.agentPct) + num(s.sale.legalPct)) / 100;
    const keepPct = 1 - num(s.rent.costPct) / 100;
    let annualNoi = 0;
    units.forEach((u) => {
      if (u.tenure === 'sale') { if (u.monthSold < n) sales[u.monthSold] += u.value; else warnings.push('A home is sold after the end of the cash flow.'); }
      else if (u.tenure === 'ff') { /* paid by the forward funding milestones below */ }
      else {
        for (let m = u.monthLet; m <= exitMonth && m < n; m++) rentNoi[m] += u.rentPcm * keepPct;
        annualNoi += u.rentPcm * 12 * keepPct;
      }
    });
    if (nRent) {
      if (!(num(s.rent.exitYield) > 0)) warnings.push('Kept-and-let homes need an exit yield to value them at the end.');
      else capValue[exitMonth] = annualNoi / (num(s.rent.exitYield) / 100);
    }
    const ffTotal = sum(units.filter((u) => u.tenure === 'ff').map((u) => u.value));
    if (ffTotal > 0) {
      const pctSum = sum(ffMilestones.map((x) => num(x.pct)));
      if (!ffMilestones.length) warnings.push('Some homes are forward-funded sales but no payment milestones are set, so their price is not received.');
      else if (Math.abs(pctSum - 100) > 0.01) warnings.push('The forward funding milestones add up to ' + Math.round(pctSum * 100) / 100 + '%, not 100%.');
      ffMilestones.forEach((x) => { const m = Math.max(0, Math.min(n - 1, Math.round(num(x.month)))); forward[m] += ffTotal * num(x.pct) / 100; });
    }
    for (let m = 0; m < n; m++) saleCosts[m] = -(sales[m] + capValue[m]) * salePct;
    if (num(s.grant.amount)) grant[Math.min(n - 1, Math.round(num(s.grant.month)))] = num(s.grant.amount);
    const proceeds = zeros(n);
    for (let m = 0; m < n; m++) proceeds[m] = sales[m] + forward[m] + saleCosts[m] + rentNoi[m] + capValue[m] + grant[m];
    const gdv = sum(sales) + sum(capValue) + sum(forward);

    // 3. Unlevered free cash flow: the project before any borrowing.
    const ufcf = proceeds.map((p, m) => p - costPre[m]);

    // 4. Draw schedule: equity first up to the cap, then each loan in order; interest and fees roll into the loans.
    const f = s.finance;
    const ltc = Math.max(0, Math.min(100, num(f.ltc))) / 100;
    let left = ltc;
    const tranches = (f.tranches || []).map((t, i, all) => {
      const want = t.share == null || t.share === '' ? (i === all.length - 1 ? Infinity : 0) : num(t.share) / 100;
      const share = Math.max(0, Math.min(want, left)); left -= share;
      return {name: t.name || 'Loan ' + (i + 1), share, facility: share * totalPre, fee: num(f.loanFees) * share,
        rate: Math.max(0, (t.type === 'variable' ? num(f.baseRate) + num(t.margin) : num(t.fixed)) + num(adj.ratePts)) / 100, rateText: t.type === 'variable' ? 'base ' + num(f.baseRate) + '% + ' + num(t.margin) + '%' : num(t.fixed) + '% fixed',
        drawn: zeros(n), repaid: zeros(n), balance: zeros(n), interest: zeros(n), fees: zeros(n), remaining: share * totalPre, started: false};
    });
    const equityShare = 1 - ltc;
    const equityFirst = totalPre * Math.min(num(f.equityFirstCap) / 100, equityShare);
    const finFees = zeros(n), interest = zeros(n), costAll = zeros(n), equityIn = zeros(n), lfcf = zeros(n);
    let cumPre = 0;
    for (let m = 0; m < n; m++) {
      let intM = 0;
      tranches.forEach((t) => { t.interest[m] = (m ? t.balance[m - 1] : 0) * t.rate / 12; intM += t.interest[m]; });
      let need = costPre[m] + intM;
      const eqPart = Math.max(0, Math.min(need, equityFirst - cumPre));
      let feesM = 0, residual = need - eqPart;
      tranches.forEach((t) => {
        if (residual > 0.005 && !t.started && t.remaining > 0) { t.fees[m] = t.fee; feesM += t.fee; residual += t.fee; t.started = true; }
        const d = Math.min(t.remaining, Math.max(0, residual));
        t.drawn[m] = d; t.remaining -= d; residual -= d;
      });
      finFees[m] = feesM; interest[m] = intM; costAll[m] = costPre[m] + intM + feesM;
      let cash = proceeds[m];
      tranches.forEach((t) => {
        const owed = (m ? t.balance[m - 1] : 0) + t.drawn[m];
        const r = Math.max(0, Math.min(cash, owed));
        t.repaid[m] = r; cash -= r; t.balance[m] = owed - r;
      });
      lfcf[m] = proceeds[m] - costAll[m] + sum(tranches.map((t) => t.drawn[m])) - sum(tranches.map((t) => t.repaid[m]));
      cumPre += costPre[m];
    }
    // Anything still owed at the end is repaid by the equity in the last month, so the cash flow never hides debt.
    const owedAtEnd = sum(tranches.map((t) => t.balance[n - 1]));
    if (owedAtEnd > 0.5) {
      warnings.push('Sales do not repay the loans in full: £' + Math.round(owedAtEnd).toLocaleString('en-GB') + ' is still owed at the end and is repaid by the investors in the last month.');
      tranches.forEach((t) => { const b = t.balance[n - 1]; if (b > 0) { t.repaid[n - 1] += b; t.balance[n - 1] = 0; lfcf[n - 1] -= b; } });
    }
    for (let m = 0; m < n; m++) equityIn[m] = Math.max(0, -lfcf[m]);

    // 5. Returns
    const totalAll = sum(costAll), finance = sum(finFees) + sum(interest);
    const r = {
      gdv, netProceeds: sum(proceeds), totalPre, totalAll, finance,
      unleveredProfit: sum(ufcf), unleveredIrr: xirr(ufcf, dates), unleveredMultiple: multiple(ufcf), peakCost: peakFunding(ufcf),
      leveredProfit: sum(lfcf), leveredIrr: xirr(lfcf, dates), equityMultiple: multiple(lfcf), peakEquity: peakFunding(lfcf),
      debtDrawn: sum(tranches.map((t) => sum(t.drawn))), equity: sum(equityIn)
    };
    r.profitOnCost = totalAll ? r.leveredProfit / totalAll : null;
    r.profitOnGdv = gdv ? r.leveredProfit / gdv : null;
    r.unleveredProfitOnCost = totalPre ? r.unleveredProfit / totalPre : null;

    return {
      input: s, scenario: sc.label, n, dates, units, totals: {sqm: totalSqm, sqft: totalSqft, homes: units.length, rented: nRent, forwardFunded: units.filter((u) => u.tenure === 'ff').length, exitMonth},
      lines, costPre, finFees, interest, costAll,
      sales, forward, saleCosts, rentNoi, capValue, grant, proceeds,
      ufcf, tranches, equityIn, lfcf, equityFirst,
      returns: r, warnings
    };
  }

  // ---------- equity waterfall ----------
  // Three tiers on the levered cash flow, as in our models. Tier 1: investors (LP) and sponsor (GP) share pro rata
  // until the LP has its money back plus hurdle 1. Tier 2: the GP takes gpShare2 of further cash until the LP
  // reaches hurdle 2. Tier 3: everything above is split with the GP taking gpShare3.
  function waterfall(res) {
    const w = res.input.waterfall, n = res.n, cf = res.lfcf;
    const gp = Math.max(0, Math.min(100, num(w.gpStake))) / 100, lp = 1 - gp;
    const h1 = Math.pow(1 + num(w.hurdle1) / 100, 1 / 12) - 1, h2 = Math.pow(1 + num(w.hurdle2) / 100, 1 / 12) - 1;
    const g2 = num(w.gpShare2) / 100, g3 = num(w.gpShare3) / 100;
    const lpCf = zeros(n), gpCf = zeros(n), tiers = {t1: [0, 0], t2: [0, 0], t3: [0, 0]};
    let b1 = 0, b2 = 0;
    for (let m = 0; m < n; m++) {
      const c = cf[m], inLp = -Math.min(c, 0) * lp, inGp = -Math.min(c, 0) * gp;
      const acc1 = b1 * h1, acc2 = b2 * h2;
      const d1 = lp > 0 ? Math.min(Math.max(c, 0) * lp, b1 + acc1 + inLp) : 0;
      const d1g = lp > 0 ? d1 / lp * gp : Math.max(c, 0);
      let rest = Math.max(c - d1 - d1g, 0);
      const d2 = (1 - g2) > 0 ? Math.min(rest * (1 - g2), Math.max(0, b2 + acc2 + inLp - d1)) : 0;
      const d2g = (1 - g2) > 0 ? d2 / (1 - g2) * g2 : 0;
      rest = Math.max(rest - d2 - d2g, 0);
      const d3 = rest * (1 - g3), d3g = rest * g3;
      b1 = b1 + acc1 + inLp - d1;
      b2 = b2 + acc2 + inLp - d1 - d2;
      lpCf[m] = d1 + d2 + d3 - inLp; gpCf[m] = d1g + d2g + d3g - inGp;
      tiers.t1[0] += d1; tiers.t1[1] += d1g; tiers.t2[0] += d2; tiers.t2[1] += d2g; tiers.t3[0] += d3; tiers.t3[1] += d3g;
    }
    return {lp: {cf: lpCf, profit: sum(lpCf), irr: xirr(lpCf, res.dates), multiple: multiple(lpCf)},
      gp: {cf: gpCf, profit: sum(gpCf), irr: xirr(gpCf, res.dates), multiple: multiple(gpCf)}, tiers, lpShare: lp, gpShare: gp};
  }

  // ---------- residual land value ----------
  // The most that can be paid for the land and still make the target profit on sales (after finance).
  function residualLand(input, targetPct, opts) {
    const target = num(targetPct, num(normalise(input).targets.profitOnGdv, 17.5)) / 100;
    const at = (price) => {
      const s = normalise(input); s.land = Object.assign({}, s.land, {price});
      const r = run(s, opts).returns; return r.gdv ? r.leveredProfit - target * r.gdv : -Infinity;
    };
    const gdv = run(input, opts).returns.gdv;
    if (!(gdv > 0)) return null;
    let lo = 0, hi = gdv;
    if (at(lo) < 0) return {price: 0, target, achievable: false};
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (at(mid) >= 0) lo = mid; else hi = mid; if (hi - lo < 1) break; }
    return {price: Math.floor(lo), target, achievable: true};
  }

  // ---------- sensitivity ----------
  function sensitivity(input, steps) {
    const st = steps || [-10, -5, 0, 5, 10];
    return {steps: st, rows: st.map((sv) => ({sales: sv, cells: st.map((bv) => {
      const r = run(input, {valueMult: 1 + sv / 100, buildMult: 1 + bv / 100}).returns;
      return {build: bv, profit: r.leveredProfit, irr: r.leveredIrr};
    })}))};
  }

  // ---------- an anonymised example ----------
  function example() {
    const s = defaults();
    s.name = 'Example: six new homes';
    s.location = 'Example site';
    s.units = [
      {plot: 1, type: '3-bed semi-detached house', beds: 3, sqm: 93, psf: 440, tenure: 'sale', monthSold: 25, plotPrice: 90000},
      {plot: 2, type: '3-bed semi-detached house', beds: 3, sqm: 93, psf: 440, tenure: 'sale', monthSold: 26, plotPrice: 90000},
      {plot: 3, type: '3-bed semi-detached house', beds: 3, sqm: 93, psf: 440, tenure: 'sale', monthSold: 27, plotPrice: 90000},
      {plot: 4, type: '4-bed detached house', beds: 4, sqm: 120, psf: 460, tenure: 'sale', monthSold: 28, plotPrice: 110000},
      {plot: 5, type: '2-bed house, kept and let', beds: 2, sqm: 75, psf: 400, tenure: 'rent', rentPcm: 1200, monthLet: 25, plotPrice: 70000},
      {plot: 6, type: '2-bed house, kept and let', beds: 2, sqm: 75, psf: 400, tenure: 'rent', rentPcm: 1200, monthLet: 25, plotPrice: 70000}
    ];
    s.planning = {amount: 40000, month: 0};
    s.rent = {costPct: 25, exitYield: 5, exitMonth: 30};
    return s;
  }

  // The same six homes with four sold to a housing association under a forward funding agreement.
  function exampleForward() {
    const s = example();
    s.name = 'Example: six homes, four forward-funded';
    s.units.slice(0, 4).forEach((u) => { u.tenure = 'ff'; delete u.monthSold; });
    s.forwardFunding = {milestones: [
      {label: 'Land and start on site', month: 13, pct: 20},
      {label: 'Roof on', month: 19, pct: 40},
      {label: 'Handover of the finished homes', month: 24, pct: 40}
    ]};
    return s;
  }

  root.DevModel = {run, waterfall, residualLand, sensitivity, defaults, normalise, example, exampleForward, forwardMilestones, spread, sdlt, xirr, normCdf, monthDate, CURVES, SCENARIOS, SQFT_PER_SQM};
})(typeof window !== 'undefined' ? window : globalThis);
