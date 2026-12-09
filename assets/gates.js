/* Fourteen gate scorecard inside the deal section. */
(function () {
  'use strict';
  const G = window.GatesModel;
  if (!G) return;
  const KEY = 'ed-gates-evidence-v1';
  const CFG = 'ed-gates-config-v1';
  const HKEY = 'ed-gates-hurdles-v1';
  // The hurdle settings you can type, kept apart from the deal. Same list as the Hurdles sheet of the appraisal tool.
  const HURDLE_FIELDS = ['spreadsBp', 'multiples', 'profitOnCostMin', 'concentrationMax', 'phase1Equity', 'ltvMax', 'ltcFlag', 'dscrMin',
    'downsideRentCut', 'downsideMultipleMin', 'downsideDscrMin', 'operatorCoverMin', 'leaseTermMin', 'taxRate',
    'lenderIcr', 'lenderLtv', 'worksMaxPct', 'lotMin', 'lotMax'];
  const BLANK_OK = ['profitOnCostMin', 'phase1Equity', 'lenderIcr', 'lenderLtv', 'worksMaxPct', 'lotMin', 'lotMax'];
  let originalHurdles = null;
  let leaseTerm = '';
  let schPasteOpen = false;
  // A unit mix file dropped on the schedule: its sheets as tab-separated text, and the sheet being previewed.
  let schFile = null;
  let schNote = '';
  let LOCKED = new Set();
  let FIELD_NOTE = {};
  let config = null;
  let evidence = {attribution: false, bridge: false, fees: false, term: false, cashOut: false};
  let scenario = 'base';
  let operatorIncome = '';
  let cheque = '';
  let open = null;
  let engaged = false;
  let deal = null;
  let catalogue = null;
  let lastFigures = null;
  let entryYield = null;
  let exitSameAsEntry = false;
  let pricedFromYield = false;
  let housePurchaser = null;
  let lhaRent = null; // on the LHA route: the rent the model uses, a year, before any void
  let rentCard = null;
  const EXAMPLES = [
    {id: 'nim-example', title: 'NIM example: Manchester portfolio, 6 homes', file: 'data/deals/nim-example.json'}
  ];
  let originalAnchors = null;
  let fileMessage = '';
  const FILEKEY = 'ed-deal-file-v1';
  const LIBKEY = 'ed-deal-library-v1';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch]));
  }
  function loadLocal() {
    try { evidence = Object.assign(evidence, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (error) { evidence = evidence; }
    try {
      const saved = JSON.parse(localStorage.getItem(CFG) || 'null');
      if (saved && config) config.anchors = Object.assign({}, config.anchors, saved);
    } catch (error) { /* keep the file */ }
    try { applyHurdles(JSON.parse(localStorage.getItem(HKEY) || 'null')); } catch (error) { /* keep the file */ }
  }
  function hurdlesNow() {
    const out = {};
    if (!config) return out;
    HURDLE_FIELDS.forEach((key) => { if (config[key] !== undefined) out[key] = JSON.parse(JSON.stringify(config[key])); });
    return out;
  }
  function applyHurdles(saved) {
    if (!saved || typeof saved !== 'object' || !config) return false;
    let changed = false;
    HURDLE_FIELDS.forEach((key) => {
      if (saved[key] === undefined) return;
      if (key === 'spreadsBp' && saved.spreadsBp && typeof saved.spreadsBp === 'object') {
        Object.keys(saved.spreadsBp).forEach((k) => { const n = Number(saved.spreadsBp[k]); if (Number.isFinite(n)) { config.spreadsBp[k] = n; changed = true; } });
      } else if (key === 'multiples' && Array.isArray(saved.multiples)) {
        saved.multiples.forEach((row, i) => { const n = Number(row && row.multiple); if (config.multiples[i] && Number.isFinite(n) && n > 0) { config.multiples[i].multiple = n; changed = true; } });
      } else if (saved[key] === null || saved[key] === '') {
        if (BLANK_OK.indexOf(key) >= 0) { config[key] = null; changed = true; }
      } else {
        const n = Number(saved[key]);
        if (Number.isFinite(n)) { config[key] = n; changed = true; }
      }
    });
    return changed;
  }
  function hurdlesDiffer(a, b) {
    return JSON.stringify(a || {}) !== JSON.stringify(b || {});
  }
  function saveLocal() {
    try { localStorage.setItem(KEY, JSON.stringify(evidence)); } catch (error) { /* private mode */ }
    try { localStorage.setItem(CFG, JSON.stringify(config.anchors)); } catch (error) { /* private mode */ }
    try {
      if (hurdlesDiffer(hurdlesNow(), originalHurdles)) localStorage.setItem(HKEY, JSON.stringify(hurdlesNow()));
      else localStorage.removeItem(HKEY);
    } catch (error) { /* private mode */ }
  }
  function host() {
    const view = document.getElementById('deal_view');
    if (!view) return null;
    let node = document.getElementById('gates_root');
    if (!node) {
      node = document.createElement('div');
      node.id = 'gates_root';
      node.className = 'sheet-keep';
      // Sit under the sheet head when it is already there, so the example and saved models stay at the top.
      const sheetHead = view.querySelector(':scope > .sheet-head');
      view.insertBefore(node, sheetHead ? sheetHead.nextSibling : view.firstChild);
    }
    return node;
  }
  function payback(schedule) {
    if (!schedule) return null;
    const hit = schedule.find((row) => row.cumLev >= 0 && row.m > 0);
    return hit ? hit.m / 12 : null;
  }
  function breakEven(exitNoi, exitNet, profit, purchaser, saleCosts, exitCosts) {
    const net = exitNet - profit;
    const value = (net + (exitCosts || 0)) / (1 - (saleCosts || 0));
    if (!(value > 0) || !(exitNoi > 0)) return null;
    return exitNoi / (value * (1 + (purchaser || 0)));
  }
  function metricsFrom(result, state) {
    if (!result || result.errors && result.errors.length) return null;
    const s = state || {};
    const purchaser = Number(s.exitPurchaserPct) / 100 || 0;
    const saleCosts = Number(s.saleCostsPct) / 100 || 0;
    const basis = Math.min(result.price || 0, result.omv > 0 ? result.omv : result.price || 0);
    const ltv = basis > 0 ? result.debt / basis : null;
    const annual = [];
    if (result.schedule) {
      const years = Math.max(1, Number(s.holdYears) || 1);
      for (let i = 0; i <= years; i++) annual[i] = 0;
      result.schedule.forEach((row) => {
        const slot = Math.min(years, Math.floor(row.m / 12));
        annual[slot] += row.lev;
      });
    }
    return {
      noi: result.noi,
      annualRent: result.annualRent,
      annualOpex: result.annualOpex,
      fees: (result.acqFees || 0) + (result.debtFee || 0),
      allIn: result.allIn,
      price: result.price,
      debt: result.debt,
      interestRate: Number(s.interest) / 100,
      annualInterest: result.annualInterest,
      yieldOnCost: result.yieldOnCost,
      profitOnCost: result.allIn ? result.unlevered.profit / result.allIn : null,
      unleveredIrr: result.unlevered && result.unlevered.irr,
      leveredIrr: result.levered && result.levered.irr,
      leveredMultiple: result.levered && result.levered.multiple,
      peakEquity: result.levered && result.levered.peakEquity,
      cheque: cheque === '' ? null : Number(cheque),
      paybackYears: payback(result.schedule),
      holdYears: Number(s.holdYears) || config.anchors.holdYears,
      ltv,
      ltc: result.allIn ? result.debt / result.allIn : null,
      dscr: result.dscr,
      breakEvenUnlev: breakEven(result.exitNoi, result.exitNet, result.unlevered.profit, purchaser, saleCosts, Number(s.exitCosts) || 0),
      breakEvenLev: breakEven(result.exitNoi, result.exitNet, result.levered.profit, purchaser, saleCosts, Number(s.exitCosts) || 0),
      operatorCover: (() => {
        const income = contractIncome();
        return income === '' || income == null || !(result.annualRent > 0) ? null : Number(income) / result.annualRent;
      })(),
      directLet: engaged && deal ? isDirect(deal) : false,
      // Ticked on the Hurdles tab: Mack is paid by a head operator, so hurdle 13 is not applicable. Nothing else changes.
      headOperator: !!evidence.headOp,
      exitValue: result.exitValue,
      vpValue: engaged && deal ? numOr(resolve(deal).vacantPossession.value, 0) : 0,
      incomeReturn: result.schedule ? result.schedule.reduce((sum, row) => sum + (row.noi || 0), 0) : null,
      unleveredProfit: result.unlevered ? result.unlevered.profit : null,
      works: result.schedule ? -result.schedule.reduce((sum, row) => sum + (row.capex || 0), 0) : null,
      leaseRemaining: leaseTerm === '' || !Number.isFinite(Number(leaseTerm)) ? null : Number(leaseTerm) - (Number(s.holdYears) || config.anchors.holdYears),
      annualLevered: annual.length ? annual : null
    };
  }
  // Contract income for hurdle 13: the schedule's contract rent column when it has one, otherwise the typed figure.
  function contractIncome() {
    const f = engaged && deal ? resolve(deal) : null;
    return f && f._schedule && f._schedule.contract != null ? f._schedule.contract : operatorIncome;
  }
  function numOr(value, fallback) {
    if (value === '' || value == null) return fallback;
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }
  function blankDeal() {
    const s = typeof UW !== 'undefined' && UW.state ? UW.state : {};
    const anchors = config && config.anchors ? config.anchors : {gilt: 0.05, debtCost: 0.065, exitYield: 0.06, holdYears: 3};
    const homes = (s.rows || []).reduce((sum, row) => sum + (Number(row.units) || 0), 0);
    const per = s.rows && s.rows[0] ? Number(s.rows[0].annualRent) || 0 : 0;
    return {
      schema: 'ed-deal-1',
      portfolio: {
        homes: homes || '',
        price: s.price == null ? '' : s.price,
        annualRent: homes && per ? Math.round(per * homes) : per || '',
        rentBasis: 'gross',
        leaseRoute: 'Mack Living',
        rentSource: s.income_mode === 'lha' ? 'lha' : 'typed',
        route: 'income',
        // A new deal is priced from an entry NIY. A price already typed (or sent from another page) is kept as typed.
        priceBasis: Number(s.price) > 0 ? 'price' : 'yield',
        schedulePrice: Number(s.price) > 0 ? 'sum' : 'whole',
        entryYieldPct: Math.round((anchors.exitYield || 0.06) * 1000) / 10
      },
      incomeHold: {leaseBreakMonths: '', landlordBreakNoticeMonths: '', operatorBreakNoticeMonths: ''},
      vacantPossession: {value: '', saleMonth: '', rentMonthsBeforeSale: '', voidMonths: ''},
      costs: {
        purchaseCostsPct: s.acqCostsPct == null ? '' : s.acqCostsPct,
        lauritoAcquisitionPct: '',
        lauritoAnnualPct: '',
        lauritoDisposalPct: '',
        saleCostsPct: s.saleCostsPct == null ? '' : s.saleCostsPct,
        runningCostsPct: s.opexMargin == null ? '' : s.opexMargin,
        runningCostsBasis: 'pct',
        runningCostsGbp: '',
        handbackCapex: s.capex == null ? '' : s.capex,
        holdingVoidMonths: ''
      },
      debt: {
        ltvPct: s.ltv == null ? '' : s.ltv,
        debtRatePct: s.interest == null ? '' : s.interest,
        holdMonths: Math.round((Number(s.holdYears) || anchors.holdYears || 3) * 12)
      },
      assumptions: {
        exitYieldPct: Math.round((anchors.exitYield || 0) * 1000) / 10,
        exitYieldBasis: 'house',
        downsideExitYieldPct: '',
        downsideRentCutPct: '',
        giltPct: Math.round((anchors.gilt || 0) * 1000) / 10,
        testDebtRatePct: Math.round((anchors.debtCost || 0) * 1000) / 10,
        tenantIncome: operatorIncome,
        cheque: cheque,
        leaseTermYears: leaseTerm,
        completionMonth: s.completionMonth == null ? 0 : s.completionMonth
      },
      scenario: scenario,
      evidence: {attribution: !!evidence.attribution, bridge: !!evidence.bridge, fees: !!evidence.fees, term: !!evidence.term, cashOut: !!evidence.cashOut, headOp: !!evidence.headOp}
    };
  }
  // Who collects the rent, and where the rent comes from.
  // Lease to Mack Living: Mack pays us a lease rent (typed, or LHA rates) and is paid the contract rent by the council
  // or provider; hurdle 13 tests that margin. Direct let: we are the landlord and collect the rent ourselves, so the
  // costs are management, voids, bad debt and repairs, and there is no operator for hurdle 13.
  const OCCUPIERS = [['Mack Living', 'Lease to Mack Living'], ['Direct let', 'Direct let (we are landlord)']];
  const RENT_FROM = [['typed', 'The rent typed'], ['lha', 'LHA rates']];
  const LHA_BASIS = [['auto', 'Bedroom rate; 5 or more rooms let by the room'], ['rooms', 'Every home let by the room'], ['beds', 'Every home at its bedroom rate']];
  const DIRECT_DEFAULTS = {mgmtPct: 10, maintPct: 0, voidsPct: 4, badDebtPct: 2, perHomeGbp: 600};
  function isDirect(file) { return !!(file && file.portfolio && file.portfolio.leaseRoute === 'Direct let'); }
  function rentFromLha(file) { return !!(file && file.portfolio && (file.portfolio.rentSource === 'lha' || file.portfolio.leaseRoute === 'LHA')); }
  function lhaAreaName(file) { return (file && file.portfolio && file.portfolio.lhaArea) || (typeof UW !== 'undefined' && UW.state && UW.state.brma) || 'Central Greater Manchester'; }
  function lhaRef(file) {
    const refs = (typeof UW !== 'undefined' && UW.refs) || [];
    const name = lhaAreaName(file);
    return refs.find((r) => r.name === name) || null;
  }
  function directOf(file) {
    const d = (file && file.directLet) || {};
    return {mgmtPct: numOr(d.mgmtPct, DIRECT_DEFAULTS.mgmtPct), maintPct: numOr(d.maintPct, DIRECT_DEFAULTS.maintPct), voidsPct: numOr(d.voidsPct, DIRECT_DEFAULTS.voidsPct), badDebtPct: numOr(d.badDebtPct, DIRECT_DEFAULTS.badDebtPct), perHomeGbp: numOr(d.perHomeGbp, DIRECT_DEFAULTS.perHomeGbp)};
  }
  // The figures the model runs on. A property schedule, when it has ticked homes, sets the portfolio totals; LHA rates
  // set the rent; a direct let sets the running costs from its cost lines. What was typed stays in the file
  // underneath and comes back when the schedule is cleared or the choices are changed back.
  function resolve(file) {
    const S = window.DealSchedule;
    if (!file || !file.portfolio) return file;
    const direct = isDirect(file);
    const lha = rentFromLha(file);
    const hasSchedule = !!(S && Array.isArray(file.schedule) && file.schedule.length);
    if (file.portfolio.fixed || (!direct && !lha && !hasSchedule)) return file;
    const ref = lha ? lhaRef(file) : null;
    const basis = file.portfolio.lhaBasis || 'auto';
    const defaultBeds = numOr(file.portfolio.defaultBeds, 3);
    const lhaRate = (beds) => (S ? S.lhaMonthly(ref, beds, basis) : null);
    const d = direct ? directOf(file) : null;
    const fallback = numOr(file.costs.runningCostsPct, null);
    const t = hasSchedule ? S.totals(file.schedule, fallback, {rentFrom: lha ? 'lha' : 'typed', lhaRate: lhaRate, defaultBeds: defaultBeds, direct: d}) : null;
    const c = JSON.parse(JSON.stringify(file));
    c._area = ref ? ref.name : (lha ? lhaAreaName(file) : null);
    if (t) {
      c.portfolio.homes = Math.max(1, t.units);
      // The price is the sum of the homes' prices, unless one price is set for the whole portfolio.
      if (file.portfolio.schedulePrice !== 'whole') { c.portfolio.price = t.price; c.portfolio.priceBasis = 'price'; }
      c.portfolio.annualRent = Math.round(t.rent * 100) / 100;
      const needsFallback = !direct && file.schedule.some((row) => row && row.on !== false && String(row.label || '').trim() && S.number(row.costsPct) === '');
      if (fallback == null && needsFallback) { c.costs.runningCostsBasis = 'pct'; c.costs.runningCostsPct = ''; }
      else { c.costs.runningCostsBasis = 'gbp'; c.costs.runningCostsGbp = t.costsGbp; }
      c.costs.handbackCapex = t.works;
      if (t.firstRentMonths != null) c.costs.holdingVoidMonths = t.firstRentMonths;
      if (t.vp != null) c.vacantPossession.value = t.vp;
      c._schedule = t;
      if (lha) c._lhaRent = t.lhaRent;
    } else {
      const homes = Math.max(1, Math.round(numOr(file.portfolio.homes, 1)));
      if (lha) {
        const monthly = lhaRate(defaultBeds);
        c.portfolio.annualRent = monthly > 0 ? Math.round(homes * monthly * 12 * 100) / 100 : '';
        c._lhaRent = monthly > 0 ? homes * monthly * 12 : null;
      }
      if (direct) {
        const rent = numOr(c.portfolio.annualRent, 0);
        c.costs.runningCostsBasis = 'gbp';
        c.costs.runningCostsGbp = Math.round((rent * (d.mgmtPct + d.maintPct + d.voidsPct + d.badDebtPct) / 100 + d.perHomeGbp * homes) * 100) / 100;
      }
    }
    if (direct) c._directCosts = Number(c.costs.runningCostsGbp) || 0;
    return c;
  }
  function normaliseDeal(raw) {
    const base = blankDeal();
    if (!raw || typeof raw !== 'object') return base;
    ['portfolio', 'incomeHold', 'vacantPossession', 'costs', 'debt', 'assumptions', 'evidence'].forEach((group) => {
      if (raw[group] && typeof raw[group] === 'object') base[group] = Object.assign(base[group], raw[group]);
    });
    const rawP = raw.portfolio && typeof raw.portfolio === 'object' ? raw.portfolio : {};
    if (rawP.priceBasis !== 'yield' && rawP.priceBasis !== 'price') base.portfolio.priceBasis = Number(base.portfolio.price) > 0 ? 'price' : 'yield';
    if (rawP.schedulePrice !== 'whole' && rawP.schedulePrice !== 'sum') base.portfolio.schedulePrice = Array.isArray(raw.schedule) && raw.schedule.length ? 'sum' : (base.portfolio.priceBasis === 'yield' ? 'whole' : 'sum');
    if (raw.scenario === 'down' || raw.scenario === 'base') base.scenario = raw.scenario;
    // Older files used "LHA" as a lease route; it meant Mack pays us LHA rates.
    if (base.portfolio.leaseRoute === 'LHA') { base.portfolio.leaseRoute = 'Mack Living'; base.portfolio.rentSource = 'lha'; }
    if (raw.directLet && typeof raw.directLet === 'object') base.directLet = Object.assign({}, raw.directLet);
    if (Array.isArray(raw.homes)) base.homes = raw.homes;
    // A name and notes travel with a deal built by hand or by Ask Deals, so the exports carry them.
    if (raw.title) base.title = String(raw.title).slice(0, 140);
    if (Array.isArray(raw.notes)) base.notes = raw.notes.slice(0, 12).map(function (n) { return String(n).slice(0, 400); });
    if (raw.source) base.source = String(raw.source).slice(0, 200);
    if (raw.hurdles && typeof raw.hurdles === 'object' && !Array.isArray(raw.hurdles)) base.hurdles = raw.hurdles;
    if (Array.isArray(raw.schedule) && window.DealSchedule) base.schedule = window.DealSchedule.sanitise(raw.schedule);
    base.schema = 'ed-deal-1';
    return base;
  }
  function applyDeal(source) {
    if (typeof UW === 'undefined' || !UW.state) return;
    const file = resolve(source || deal);
    if (!file) return;
    const s = UW.state;
    const homes = Math.max(1, Math.round(numOr(file.portfolio.homes, 1)));
    const route = file.portfolio.route === 'vacant' ? 'vacant' : 'income';
    const holdMonths = Math.max(1, numOr(file.debt.holdMonths, 36));
    const saleMonth = Math.max(1, numOr(file.vacantPossession.saleMonth, holdMonths));
    const operatingMonths = route === 'vacant' ? saleMonth : holdMonths;
    let rentMonths = route === 'vacant' ? numOr(file.vacantPossession.rentMonthsBeforeSale, operatingMonths) : operatingMonths;
    const voidMonths = route === 'vacant' ? numOr(file.vacantPossession.voidMonths, 0) : numOr(file.costs.holdingVoidMonths, 0);
    const paidMonths = Math.max(0, Math.min(operatingMonths, rentMonths) - Math.max(0, voidMonths));
    const typedRent = numOr(file.portfolio.annualRent, 0);
    let modelledRent = operatingMonths > 0 ? typedRent * paidMonths / operatingMonths : 0;
    s.price = numOr(file.portfolio.price, 0);
    s.rows = [{tenure: 'Rent', units: homes, beds: '3', omv: 0, annualRent: homes ? modelledRent / homes : 0}];
    // The rent is already resolved (typed, schedule or LHA rates), so the model always runs on it directly.
    s.income_mode = 'direct';
    lhaRent = file._lhaRent != null ? file._lhaRent : null;
    s.ltv = numOr(file.debt.ltvPct, 0);
    s.interest = numOr(file.debt.debtRatePct, 0);
    if (file.debt.feePct !== '' && file.debt.feePct != null) s.debtFee = numOr(file.debt.feePct, s.debtFee);
    if (file.assumptions.rentGrowthPct !== '' && file.assumptions.rentGrowthPct != null) s.rentGrowth = numOr(file.assumptions.rentGrowthPct, 0);
    // Buyer's costs: the allowance that turns a price into a net initial yield, the same at entry and at exit.
    if (housePurchaser == null) housePurchaser = Number(s.exitPurchaserPct) || 0;
    s.exitPurchaserPct = file.assumptions.purchaserCostsPct !== '' && file.assumptions.purchaserCostsPct != null ? Math.max(0, numOr(file.assumptions.purchaserCostsPct, housePurchaser)) : housePurchaser;
    s.holdYears = operatingMonths / 12;
    s.completionMonth = numOr(file.assumptions.completionMonth, 0);
    s.capex = numOr(file.costs.handbackCapex, 0);
    s.capexPerUnit = 0;
    s.saleCostsPct = numOr(file.costs.saleCostsPct, 0) + numOr(file.costs.lauritoDisposalPct, 0);
    s.acqCostsPct = numOr(file.costs.purchaseCostsPct, 0) + numOr(file.costs.lauritoAcquisitionPct, 0);
    s.exitYield = numOr(file.assumptions.exitYieldPct, s.exitYield);
    s.voidPct = voidMonths;
    s.leaseBreakMonths = numOr(file.incomeHold.leaseBreakMonths, 0);
    // Running costs can be typed as £ a year; the model works in % of the rent, so a £ figure becomes that share.
    const byGbp = file.costs.runningCostsBasis === 'gbp' && file.costs.runningCostsGbp !== '' && file.costs.runningCostsGbp != null;
    const running = byGbp ? (modelledRent > 0 ? Number(file.costs.runningCostsGbp) / modelledRent * 100 : null) : file.costs.runningCostsPct;
    s.opexMargin = running === '' || running == null ? null : Number(running);
    const annualPct = numOr(file.costs.lauritoAnnualPct, 0);
    if (annualPct > 0 && modelledRent > 0 && typeof UW.tax === 'function') {
      const sdlt = UW.tax(s.price, homes, s.taxMode || 'auto', s.pc || s.city);
      const allIn = s.price + sdlt + s.price * s.acqCostsPct / 100 + s.capex;
      s.opexMargin = (Number(s.opexMargin) || 0) + (allIn * annualPct / 100) / modelledRent * 100;
    }
    // House rule: buy and sell at the same net initial yield (NIY), 6% unless the file says otherwise.
    // Both ends capitalise NOI (rent after voids and running costs), never gross rent:
    //   entry price = year one NOI / entry NIY / (1 + buyer's costs)
    //   sale price  = NOI at exit  / exit NIY  / (1 + buyer's costs)
    const purchaserIn = Number(s.exitPurchaserPct) / 100 || 0;
    const baseRunning = running === '' || running == null ? null : Number(running);
    const marginAt = (price) => {
      if (baseRunning == null) return null;
      if (!(annualPct > 0 && modelledRent > 0 && typeof UW.tax === 'function')) return baseRunning;
      const duty = UW.tax(price, homes, s.taxMode || 'auto', s.pc || s.city);
      const cost = price + duty + price * s.acqCostsPct / 100 + s.capex;
      return baseRunning + (cost * annualPct / 100) / modelledRent * 100;
    };
    pricedFromYield = false;
    if (file.portfolio.priceBasis === 'yield' && modelledRent > 0 && baseRunning != null) {
      const target = numOr(file.portfolio.entryYieldPct, 6) / 100;
      let price = modelledRent * (1 - baseRunning / 100) / (target * (1 + purchaserIn));
      for (let i = 0; i < 60 && target > 0; i += 1) {
        const next = modelledRent * (1 - marginAt(price) / 100) / (target * (1 + purchaserIn));
        if (!(next > 0)) { price = 0; break; }
        if (Math.abs(next - price) < 0.5) { price = next; break; }
        price = next;
      }
      if (price > 0) { s.price = Math.round(price); s.opexMargin = marginAt(s.price); file.portfolio.price = s.price; pricedFromYield = true; }
    }
    entryYield = null;
    if (s.price > 0 && modelledRent > 0 && s.opexMargin != null) {
      const niy = 100 * modelledRent * (1 - s.opexMargin / 100) / (s.price * (1 + purchaserIn));
      if (Number.isFinite(niy) && niy > 0) entryYield = niy;
    }
    exitSameAsEntry = file.assumptions.exitYieldBasis === 'entry' && route !== 'vacant';
    if (exitSameAsEntry && entryYield != null) s.exitYield = entryYield;
    if (route === 'vacant' && numOr(file.vacantPossession.value, 0) > 0 && s.opexMargin != null) {
      const probe = UW.compute(s);
      if (probe && probe.exitNoi > 0) {
        const purchaser = Number(s.exitPurchaserPct) / 100 || 0;
        const yieldPct = 100 * probe.exitNoi / (numOr(file.vacantPossession.value, 0) * (1 + purchaser));
        if (Number.isFinite(yieldPct) && yieldPct > 0) s.exitYield = yieldPct;
      }
    }
    // Hurdle 14, as in the appraisal tool: with fewer years left at sale than the long income threshold, the exit is
    // valued at the lower of investment value and vacant possession value.
    const termYears = numOr(file.assumptions.leaseTermYears, null);
    const vpCap = numOr(file.vacantPossession.value, 0);
    const minTerm = config && Number(config.leaseTermMin) > 0 ? Number(config.leaseTermMin) : 15;
    if (route !== 'vacant' && termYears != null && termYears - operatingMonths / 12 < minTerm - 1e-8 && vpCap > 0 && s.opexMargin != null) {
      const probe = UW.compute(s);
      if (probe && probe.exitNoi > 0 && probe.exitValue > vpCap) {
        const purchaser = Number(s.exitPurchaserPct) / 100 || 0;
        const yieldPct = 100 * probe.exitNoi / (vpCap * (1 + purchaser));
        if (Number.isFinite(yieldPct) && yieldPct > 0) s.exitYield = yieldPct;
      }
    }
    if (config && config.anchors) {
      config.anchors.gilt = numOr(file.assumptions.giltPct, config.anchors.gilt * 100) / 100;
      config.anchors.debtCost = numOr(file.assumptions.testDebtRatePct, config.anchors.debtCost * 100) / 100;
      // The sale price uses the entry yield. The hurdle tests (yield on cost, break-even yield) still measure against the
      // house market yield, otherwise "exit yield plus a margin" could never be met at any price.
      config.anchors.exitYield = exitSameAsEntry
        ? (originalAnchors && originalAnchors.exitYield) || config.anchors.exitYield
        : numOr(file.assumptions.exitYieldPct, config.anchors.exitYield * 100) / 100;
      config.anchors.holdYears = operatingMonths / 12;
    }
    operatorIncome = file.assumptions.tenantIncome == null ? '' : String(file.assumptions.tenantIncome);
    cheque = file.assumptions.cheque == null ? '' : String(file.assumptions.cheque);
    leaseTerm = file.assumptions.leaseTermYears == null ? '' : String(file.assumptions.leaseTermYears);
    scenario = 'base';
    evidence = Object.assign({attribution: false, bridge: false, fees: false, term: false, cashOut: false, headOp: false}, file.evidence || {});
  }
  function downsideExit(state) {
    // With the exit tied to the entry yield, the worse case is always the standard step above it.
    if (engaged && deal && !exitSameAsEntry && deal.assumptions.downsideExitYieldPct !== '' && deal.assumptions.downsideExitYieldPct != null) return numOr(deal.assumptions.downsideExitYieldPct, state.exitYield);
    return Number(state.exitYield) + (config.spreadsBp.downsideExit / 100);
  }
  function downsideCut() {
    if (engaged && deal && deal.assumptions.downsideRentCutPct !== '' && deal.assumptions.downsideRentCutPct != null) return numOr(deal.assumptions.downsideRentCutPct, 0) / 100;
    return config.downsideRentCut;
  }
  function downsideMetrics() {
    if (typeof UW === 'undefined' || !UW.state || !config) return null;
    if (engaged) applyDeal(deal);
    const copy = JSON.parse(JSON.stringify(UW.state));
    copy.exitYield = downsideExit(copy);
    const cut = downsideCut();
    copy.rows = (copy.rows || []).map((row) => Object.assign({}, row, {annualRent: Number(row.annualRent) * (1 - cut)}));
    const result = UW.compute(copy);
    const metrics = metricsFrom(result, copy);
    if (!metrics) return null;
    return {
      multiple: metrics.leveredMultiple,
      dscr: metrics.dscr,
      unleveredIrr: metrics.unleveredIrr,
      leveredIrr: metrics.leveredIrr,
      ltv: metrics.ltv
    };
  }
  // The monthly cash flow added up by year, laid out as a profit statement: rent, costs, EBIT, interest, EBT,
  // tax on income and profit after tax, then the cash in and out. Column 0 is the purchase month.
  function annualIrr(flows) {
    if (!flows.some((v) => v < 0) || !flows.some((v) => v > 0)) return null;
    let lo = -0.99, hi = 10;
    const npv = (r) => flows.reduce((sum, v, i) => sum + v / Math.pow(1 + r, i), 0);
    if (npv(lo) < 0 || npv(hi) > 0) return null;
    for (let i = 0; i < 200; i += 1) { const mid = (lo + hi) / 2; if (npv(mid) > 0) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  }
  function yearly(result) {
    if (!result || !Array.isArray(result.schedule) || !result.schedule.length) return null;
    const rate = config && config.taxRate != null ? Number(config.taxRate) : 0.25;
    const last = result.schedule[result.schedule.length - 1].m;
    const count = Math.max(1, Math.ceil(last / 12));
    const blank = () => ({rent: 0, costs: 0, ebit: 0, interest: 0, purchase: 0, loan: 0, sale: 0, repay: 0, cash: 0});
    const cols = [];
    for (let i = 0; i <= count; i += 1) cols.push(blank());
    result.schedule.forEach((x) => {
      const c = cols[x.m === 0 ? 0 : Math.min(count, Math.ceil(x.m / 12))];
      c.rent += x.rent; c.costs += x.opex; c.ebit += x.noi; c.interest += x.interest;
      c.purchase += x.deposit + x.balance + x.tax + x.fees + x.capex;
      c.loan += x.draw + x.debtFee;
      c.sale += x.exitSale + x.saleCosts + x.exitCosts + x.soSale;
      c.repay += x.repay;
      c.cash += x.lev;
    });
    cols.forEach((c) => {
      c.ebt = c.ebit + c.interest;
      c.tax = -rate * Math.max(0, c.ebt);
      c.profit = c.ebt + c.tax;
      c.cashAfterTax = c.cash + c.tax;
    });
    return {taxRate: rate, cols: cols, irr: annualIrr(cols.map((c) => c.cash)), irrAfterTax: annualIrr(cols.map((c) => c.cashAfterTax))};
  }
  function yearsHtml(years) {
    if (!years || !years.cols || years.cols.length < 2) return '';
    const cols = years.cols;
    const sum = (key) => cols.reduce((total, c) => total + c[key], 0);
    const cell = (v) => '<td>' + (Math.abs(v) < 0.5 ? '–' : (v < 0 ? '−' : '') + '£' + Math.round(Math.abs(v)).toLocaleString('en-GB')) + '</td>';
    const row = (label, key, cls) => '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th scope="row">' + esc(label) + '</th>' + cols.map((c) => cell(c[key])).join('') + cell(sum(key)) + '</tr>';
    const taxPct = Math.round(years.taxRate * 100);
    const pct1 = (v) => v == null ? '—' : (v * 100).toFixed(1) + '%';
    return '<article class="bd-chart deal-years"><h2>Year by year</h2><div class="deal-years-wrap"><table class="year-table"><thead><tr><th></th>'
      + cols.map((c, i) => '<th>' + (i === 0 ? 'At purchase' : 'Year ' + i) + '</th>').join('') + '<th>Total</th></tr></thead><tbody>'
      + row('Rent', 'rent') + row('Running costs', 'costs') + row('EBIT (NOI)', 'ebit', 'yt-key') + row('Interest', 'interest') + row('EBT (profit before tax)', 'ebt', 'yt-key')
      + row('Tax on income at ' + taxPct + '%', 'tax') + row('Profit after tax', 'profit', 'yt-key')
      + row('Price, stamp duty, fees and works', 'purchase', 'yt-gap') + row('Loan drawn, less the loan fee', 'loan') + row('Sale, after sale costs', 'sale') + row('Loan repaid', 'repay')
      + row('Cash flow after the loan, before tax', 'cash', 'yt-key') + row('Cash flow after the loan, after tax on income', 'cashAfterTax', 'yt-key')
      + '</tbody></table></div><p class="foot">On these yearly totals the return after the loan is ' + pct1(years.irr) + ' before tax and ' + pct1(years.irrAfterTax) + ' after ' + taxPct + '% tax on income. '
      + 'The figures at the top and the hurdles use the monthly cash flow, which earns the rent sooner, and hurdle 4 also taxes the gain on sale.</p></article>';
  }
  // How the sale price and the returns move if the homes sell at a lower or higher NIY than the one entered.
  // Everything else in the deal is left as it is. Not shown for a vacant sale, where the sale price is typed.
  function exitSensitivity(state, base) {
    const entered = Number(state && state.exitYield);
    if (!(entered > 0) || !base || !base.schedule) return null;
    if (engaged && deal && deal.portfolio && deal.portfolio.route === 'vacant') return null;
    const rows = [];
    [-1, -0.5, -0.25, 0, 0.25, 0.5, 1].forEach((step) => {
      const niy = entered + step;
      if (!(niy > 0)) return;
      let result = base;
      if (step !== 0) {
        const copy = JSON.parse(JSON.stringify(state));
        copy.exitYield = niy;
        result = UW.compute(copy);
      }
      if (!result || result.errors && result.errors.length || !result.schedule) return;
      rows.push({
        niy: niy,
        entered: step === 0,
        sale: result.exitValue,
        unlevered: result.unlevered && result.unlevered.irr,
        levered: result.levered && result.levered.irr,
        multiple: result.levered && result.levered.multiple,
        profit: result.schedule.reduce((total, row) => total + (Number(row.lev) || 0), 0)
      });
    });
    return rows.length > 1 ? rows : null;
  }
  function sensitivityHtml(rows) {
    if (!rows || rows.length < 2) return '';
    const money = (v) => v == null || !Number.isFinite(v) ? '—' : (v < 0 ? '−' : '') + '£' + Math.round(Math.abs(v)).toLocaleString('en-GB');
    const pct1 = (v) => v == null || !Number.isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
    const niyText = (v) => (Math.round(v * 100) / 100).toFixed(2) + '%';
    return '<article class="bd-chart deal-years deal-sens"><h2>If the exit NIY changes</h2><div class="deal-years-wrap"><table class="year-table"><thead><tr><th>Exit NIY</th><th>Sale price</th><th>Return before the loan</th><th>Return after the loan</th><th>Equity multiple</th><th>Profit after the loan</th></tr></thead><tbody>'
      + rows.map((r) => '<tr' + (r.entered ? ' class="yt-key"' : '') + '><th scope="row">' + niyText(r.niy) + (r.entered ? ' (entered)' : '') + '</th><td>' + money(r.sale) + '</td><td>' + pct1(r.unlevered) + '</td><td>' + pct1(r.levered) + '</td><td>'
        + (r.multiple == null || !Number.isFinite(r.multiple) ? '—' : r.multiple.toFixed(2) + 'x') + '</td><td>' + money(r.profit) + '</td></tr>').join('')
      + '</tbody></table></div><p class="foot">Only the exit NIY changes: the price, rent, costs and loan stay as entered. A higher exit NIY means a lower sale price. Returns and profit are before tax, on the monthly cash flow.</p></article>';
  }
  // Two-way table: exit NIY across the top, one other input down the side, a return in every cell.
  // Each cell reruns the model with those two figures changed and everything else left as entered.
  const GRID_AXES = [['hold', 'Exit year'], ['entry', 'Entry NIY'], ['price', 'Purchase price'], ['rent', 'Rent'], ['growth', 'Rent growth'], ['rate', 'Loan interest rate'], ['ltv', 'Loan size']];
  const GRID_VALUES = [['levered', 'Return after the loan'], ['unlevered', 'Return before the loan'], ['multiple', 'Equity multiple']];
  let gridAxis = 'hold';
  let gridValue = 'levered';
  function sensitivityGrid(axis) {
    if (typeof UW === 'undefined' || !UW.compute || !UW.state) return null;
    if (engaged && deal && deal.portfolio && deal.portfolio.route === 'vacant') return null;
    const clone = (value) => JSON.parse(JSON.stringify(value));
    const live = UW.state;
    const state = clone(live);
    const exit = Number(state.exitYield);
    if (!(exit > 0)) return null;
    const money = (v) => '£' + Math.round(v).toLocaleString('en-GB');
    const signed = (pct) => pct === 0 ? '' : ' (' + (pct > 0 ? '+' : '−') + Math.abs(pct) + '%)';
    const trim = (v) => String(Math.round(v * 100) / 100);
    const rows = [];
    const add = (label, entered, change) => { const copy = clone(state); if (change) change(copy); rows.push({label: label, entered: entered, state: copy}); };
    if (axis === 'hold') {
      // A different exit year changes the months of rent as well as the sale date, so a loaded deal is rebuilt
      // from its file with the new hold period. The price is held at the figure entered.
      const base = Math.max(1, Math.round(Number(state.holdYears) * 12));
      const back = Math.min(2, Math.floor((base - 1) / 12));
      const keep = engaged && deal && deal.debt && deal.portfolio ? holdAll() : null;
      try {
        for (let i = 0; i < 5; i++) {
          const months = base + 12 * (i - back);
          const label = months % 12 === 0 ? 'Year ' + months / 12 : (months / 12).toFixed(1) + ' years';
          if (months === base) add(label, true);
          else if (keep) {
            const copy = clone(keep.deal);
            copy.debt.holdMonths = months;
            copy.portfolio.priceBasis = 'price';
            copy.portfolio.price = Number(state.price);
            deal = copy;
            UW.state = clone(state);
            applyDeal(copy);
            rows.push({label: label, entered: false, state: clone(UW.state)});
          } else add(label, false, (s) => { s.holdYears = months / 12; });
        }
      } catch (error) {
        return null;
      } finally {
        // The trial runs work on copies, so the object the page is reading is handed back untouched.
        if (keep) { putBack(keep); UW.state = live; }
      }
    } else if (axis === 'entry') {
      // The price is worked back from the entry NIY on NOI, so each row rebuilds the loaded deal from its file
      // with that NIY, as the exit-year rows do. Only open when the deal is priced by an entry NIY.
      if (!(engaged && deal && deal.portfolio && deal.portfolio.priceBasis === 'yield' && deal.debt)) return null;
      const entered = numOr(deal.portfolio.entryYieldPct, 0);
      if (!(entered > 0)) return null;
      const keep = holdAll();
      try {
        [-0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].forEach((step) => {
          const niy = Math.round((entered + step) * 100) / 100;
          if (!(niy > 0)) return;
          if (step === 0) { add(niy.toFixed(2) + '% (' + money(state.price) + ')', true); return; }
          const copy = clone(keep.deal);
          copy.portfolio.priceBasis = 'yield';
          copy.portfolio.entryYieldPct = niy;
          deal = copy;
          UW.state = clone(state);
          applyDeal(copy);
          const trial = clone(UW.state);
          trial.exitYield = state.exitYield;
          rows.push({label: niy.toFixed(2) + '% (' + money(trial.price) + ')', entered: false, state: trial});
        });
      } catch (error) {
        return null;
      } finally {
        putBack(keep); UW.state = live;
      }
    } else if (axis === 'price') {
      [-10, -5, 0, 5, 10].forEach((pct) => add(money(state.price * (1 + pct / 100)) + signed(pct), pct === 0, (s) => { s.price = Number(state.price) * (1 + pct / 100); }));
    } else if (axis === 'rent') {
      const total = (state.rows || []).reduce((sum, row) => sum + (Number(row.units) || 0) * (Number(row.annualRent) || 0), 0);
      [-10, -5, 0, 5, 10].forEach((pct) => add(money(total * (1 + pct / 100)) + ' a year' + signed(pct), pct === 0,
        (s) => { s.rows = (s.rows || []).map((row) => Object.assign({}, row, {annualRent: Number(row.annualRent) * (1 + pct / 100)})); }));
    } else if (axis === 'growth') {
      [-1, -0.5, 0, 0.5, 1].forEach((step) => { const v = (Number(state.rentGrowth) || 0) + step; add(v.toFixed(2) + '% a year', step === 0, (s) => { s.rentGrowth = v; }); });
    } else if (axis === 'rate') {
      [-1, -0.5, 0, 0.5, 1].forEach((step) => { const v = (Number(state.interest) || 0) + step; if (v >= 0) add(v.toFixed(2) + '%', step === 0, (s) => { s.interest = v; }); });
    } else if (axis === 'ltv') {
      [-20, -10, 0, 10, 20].forEach((step) => { const v = (Number(state.ltv) || 0) + step; if (v >= 0 && v <= 100) add(trim(v) + '% of the price', step === 0, (s) => { s.ltv = v; }); });
    } else return null;
    const cols = [];
    [-1, -0.5, -0.25, 0, 0.25, 0.5, 1].forEach((step) => { if (exit + step > 0) cols.push({niy: exit + step, entered: step === 0}); });
    if (rows.length < 2 || cols.length < 2) return null;
    return {
      axis: axis,
      cols: cols,
      rows: rows.map((row) => ({
        label: row.label,
        entered: row.entered,
        cells: cols.map((col) => {
          const copy = clone(row.state);
          copy.exitYield = col.niy;
          const result = UW.compute(copy);
          if (!result || result.errors && result.errors.length || !result.schedule) return null;
          return {levered: result.levered && result.levered.irr, unlevered: result.unlevered && result.unlevered.irr, multiple: result.levered && result.levered.multiple};
        })
      }))
    };
  }
  function gridHtml() {
    // Entry NIY is offered only when the open deal is priced from one.
    const axes = GRID_AXES.filter((item) => item[0] !== 'entry' || (engaged && deal && deal.portfolio && deal.portfolio.priceBasis === 'yield'));
    if (!axes.some((item) => item[0] === gridAxis)) gridAxis = 'hold';
    if (!GRID_VALUES.some((item) => item[0] === gridValue)) gridValue = 'levered';
    const grid = sensitivityGrid(gridAxis);
    if (!grid) return '';
    const axisName = axes.find((item) => item[0] === gridAxis)[1];
    const show = (cell) => {
      const v = cell ? cell[gridValue] : null;
      if (v == null || !Number.isFinite(v)) return '—';
      return gridValue === 'multiple' ? v.toFixed(2) + 'x' : ((v * 100).toFixed(1) + '%').replace('-', '−');
    };
    const baseRow = grid.rows.find((row) => row.entered);
    const baseCol = grid.cols.findIndex((col) => col.entered);
    const baseCell = baseRow && baseCol >= 0 ? baseRow.cells[baseCol] : null;
    const baseValue = baseCell ? baseCell[gridValue] : null;
    const tone = (cell, isBase) => {
      if (isBase) return 'g-base';
      const v = cell ? cell[gridValue] : null;
      if (v == null || !Number.isFinite(v) || baseValue == null || !Number.isFinite(baseValue)) return '';
      const gap = gridValue === 'multiple' ? 0.005 : 0.0005;
      return v > baseValue + gap ? 'g-up' : v < baseValue - gap ? 'g-down' : '';
    };
    const pick = (id, list, chosen) => '<select id="' + id + '">' + list.map((item) => '<option value="' + item[0] + '"' + (item[0] === chosen ? ' selected' : '') + '>' + esc(item[1]) + '</option>').join('') + '</select>';
    const niyText = (v) => (Math.round(v * 100) / 100).toFixed(2) + '%';
    return '<article class="bd-chart deal-years deal-sens deal-grid"><h2>Exit NIY against ' + esc(axisName.charAt(0).toLowerCase() + axisName.slice(1)) + '</h2>'
      + '<div class="deal-grid-pick"><label>Down the side' + pick('deal-grid-axis', axes, gridAxis) + '</label><label>In each cell' + pick('deal-grid-value', GRID_VALUES, gridValue) + '</label></div>'
      + '<div class="deal-years-wrap"><table class="year-table grid-table"><thead><tr><th></th><th class="g-over" colspan="' + grid.cols.length + '">Exit NIY</th></tr><tr><th>' + esc(axisName) + '</th>'
      + grid.cols.map((col) => '<th' + (col.entered ? ' class="g-on"' : '') + '>' + niyText(col.niy) + '</th>').join('') + '</tr></thead><tbody>'
      + grid.rows.map((row) => '<tr><th scope="row"' + (row.entered ? ' class="g-on"' : '') + '>' + esc(row.label) + '</th>'
        + row.cells.map((cell, index) => { const cls = tone(cell, row.entered && index === baseCol); return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + show(cell) + '</td>'; }).join('') + '</tr>').join('')
      + '</tbody></table></div><p class="foot">Each cell reruns the model with that exit NIY and that ' + esc(axisName.toLowerCase().replace('niy', 'NIY'))
      + '; everything else stays as entered. Outlined is the deal as entered; green is better, red is worse. '
      + (gridAxis === 'hold' ? 'The homes sell and the loan is repaid at the end of that year. ' : '')
      + (gridAxis === 'rent' ? 'Running costs move with the rent. ' : '')
      + (gridAxis === 'entry' ? 'Each row reprices the deal from that entry NIY on NOI; the price is shown beside it. ' : '')
      + 'Before tax, on the monthly cash flow.</p></article>';
  }
  function current() {
    if (typeof UW === 'undefined' || !UW.compute || !UW.state || !config) return null;
    if (engaged) applyDeal(deal);
    const base = UW.compute(UW.state);
    const metrics = metricsFrom(base, UW.state);
    if (!metrics) { lastFigures = null; return {error: (base && base.errors || []).join(' ')}; }
    if (scenario === 'down') {
      const downState = JSON.parse(JSON.stringify(UW.state));
      downState.exitYield = downsideExit(downState);
      const cut = downsideCut();
      downState.rows = (downState.rows || []).map((row) => Object.assign({}, row, {annualRent: Number(row.annualRent) * (1 - cut)}));
      const downResult = UW.compute(downState);
      const downMetrics = metricsFrom(downResult, downState);
      if (downMetrics) {
        metrics.dscr = downMetrics.dscr;
        metrics.breakEvenUnlev = downMetrics.breakEvenUnlev;
        metrics.breakEvenLev = downMetrics.breakEvenLev;
      }
    }
    metrics.downside = downsideMetrics();
    lastFigures = {
      years: yearly(base),
      exitSens: exitSensitivity(UW.state, base),
      unlevered: base.unlevered && base.unlevered.irr,
      levered: base.levered && base.levered.irr,
      multiple: base.levered && base.levered.multiple,
      yoc: base.yieldOnCost,
      dscr: base.dscr,
      noi: base.noi,
      price: base.price,
      allIn: base.allIn,
      exitNoi: base.exitNoi,
      exitValue: base.exitValue,
      purchaserPct: Number(UW.state.exitPurchaserPct) || 0,
      downUnlevered: metrics.downside && metrics.downside.unleveredIrr,
      downLevered: metrics.downside && metrics.downside.leveredIrr,
      downMultiple: metrics.downside && metrics.downside.multiple
    };
    return G.score(metrics, evidence, config);
  }
  const PLAIN = {
    1: ['Income and sale gain shown apart', 'Official name: Return attribution. Income and the gain on sale must be shown separately.'],
    2: ['Return before the loan', 'Official name: Unlevered IRR. The yearly return if you used no debt.'],
    3: ['Rent versus total cost', 'Official name: Yield on cost and profit on cost. Rent compared with everything you spend.'],
    4: ['Return after the loan', 'Official name: Levered IRR, equity multiple and post tax. The return after interest and tax.'],
    5: ['All fees included', 'Official name: Net returns. Every fee has to be taken off before the return is counted.'],
    6: ['Cash you put in', 'Official name: Peak equity, payback and cash on cash. The most of your own money the deal needs, and how fast it comes back.'],
    7: ['Rent versus the loan cost', 'Official name: Leverage spread. The rent return has to beat the interest rate.'],
    8: ['Loan size', 'Official name: LTV and LTC. LTV is the loan as a share of the price. LTC is the loan as a share of the full cost.'],
    9: ['Rent covers the interest', 'Official name: Interest cover. Rent left after costs, divided by the interest.'],
    10: ['If the interest rate rises', 'Official name: Refinance sensitivity. The same test if the rate goes up.'],
    11: ['Room if the exit NIY rises', 'Official name: Break even exit yield. How far the exit NIY can rise before profit disappears.'],
    12: ['A worse case', 'Official name: Base, downside and upside. A lower rent and a higher exit NIY. A better case does not help you pass.'],
    13: ['Mack\'s margin on the rent', 'Official name: Operator rent cover. The contract rent paid to Mack compared with the rent Mack pays us.'],
    14: ['Years left on the lease', 'Official name: Unexpired term at exit. How long the lease still has when you sell.']
  };
  // What each open (Needs evidence) hurdle needs before it can pass.
  const NEED = {
    1: 'Nothing to file: the income and sale gain shares are shown once the cash flow has a profit to split.',
    4: 'Nothing to file: the levered IRR, post-tax return and equity multiple must pass on the numbers. The multiple scale is due for IC ratification in December 2026.',
    5: 'Nothing to file: it clears when hurdles 2, 3 and 4 all pass, because the fees typed in Inputs are already deducted.',
    6: 'The approved cheque or the Phase 1 equity, typed into Hurdle settings, so the concentration limit can be tested.',
    8: 'IC approval for a loan above 80% of the full cost.',
    9: 'Nothing to file: interest cover is tested on the numbers. Check the rent, the costs and the loan in Inputs.',
    13: 'The contract rent: what the council, Serco or another provider pays Mack for these homes, typed into "Contract rent paid to Mack" or the contract rent column of the property schedule.',
    14: 'The lease length, typed in Hurdle settings. Under 15 years left at sale also needs the vacant possession value, and the sale is then capped at it.'
  };

  // Rents, home by home: what is paid today, the scheme bracket from the landlord rent card, and any repositioned screen rent.
  // Lease profile, rental income and where the value comes from, drawn from the model's own monthly schedule.
  function storyHtml(route) {
    if (!window.DealStory || typeof UW === 'undefined' || !UW.compute || !UW.state) return '';
    let base = null;
    try { base = UW.compute(UW.state); } catch (error) { return ''; }
    const out = window.DealStory.fromSchedule(base, {entryYieldPct: entryYield, exitYieldPct: Number(UW.state.exitYield), purchaserPct: Number(UW.state.exitPurchaserPct) || 0});
    if (!out.ok) return '';
    const term = leaseTerm === '' || !Number.isFinite(Number(leaseTerm)) ? null : Number(leaseTerm);
    return window.DealStory.html({route: route, growthPct: UW.state.rentGrowth}, out, {
      leaseYears: term, leaseMin: config && Number(config.leaseTermMin) > 0 ? Number(config.leaseTermMin) : null, leaseHint: 'Type it in Hurdle settings.',
      breakMonths: engaged && deal && deal.incomeHold ? numOr(deal.incomeHold.leaseBreakMonths, 0) : null, rentStatus: UW.state.rent_status || '',
      width: (document.querySelector('.deal-pane') || document.getElementById('deal_view') || document.body).clientWidth
    });
  }
  function rentsHtml() {
    const src = engaged ? ((catalogue && catalogue.homes) || (deal && deal.homes)) : null;
    if (!Array.isArray(src) || !src.length || !window.RentCard) return '';
    const homes = src.map((h) => ({
      label: h.label || h.address || 'Home', type: h.type || '', beds: h.beds, paidBy: h.paidBy || '',
      district: h.district || (String(h.address || '').match(/\b([A-Z]{1,2}\d{1,2})\s?\d[A-Z]{2}\b/) || [])[1] || '',
      todayPcm: h.todayPcm != null ? h.todayPcm : (h.currentRentPa != null ? h.currentRentPa / 12 : null),
      screenPcm: h.screenPcm != null ? h.screenPcm : (h.repositionedRentPa != null ? h.repositionedRentPa / 12 : null)
    }));
    const t = window.RentCard.table(rentCard, homes);
    const pm = (v) => v == null ? '—' : '£' + (Math.round(v * 100) / 100).toLocaleString('en-GB', {minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2});
    const pa = (v) => v == null ? '—' : '£' + Math.round(v).toLocaleString('en-GB');
    const tone = {'inside bracket': 'pass', 'below bracket': 'wait', 'above bracket': 'fail'};
    const rows = t.rows.map((r) => '<tr><td class="l"><b>' + esc(r.label) + '</b></td><td class="l">' + esc(r.paidBy) + '</td><td>' + pm(r.today) + '</td><td>'
      + (r.bracket ? pm(r.bracket.lower) + ' to ' + pm(r.bracket.upper) + '<div class="bd-src">' + esc(r.bracket.scheme) + (r.bracket.check ? ', check the postcode' : '') + '</div>' : '<span class="bd-src">No bracket for this home</span>') + '</td><td>'
      + (r.position ? '<b class="verdict-badge ' + tone[r.position] + '">' + esc(r.position) + '</b>' : '—') + '</td><td>' + pm(r.screen) + '</td></tr>').join('');
    const has = t.rows.some((r) => r.bracket);
    const sum = 'Today ' + pa(t.totals.todayPa) + (has ? ' · scheme brackets ' + pa(t.totals.lowerPa) + ' to ' + pa(t.totals.upperPa) : '') + (t.totals.screenPa ? ' · screen ' + pa(t.totals.screenPa) : '') + ' a year';
    return '<details class="deal-rents"><summary><b>Rents, home by home</b> <span class="bd-src">' + esc(sum) + '</span></summary><div class="scroll"><table class="mt"><thead><tr><th class="l">Home</th><th class="l">Paid by</th><th>Today, a month</th><th>'
      + esc(rentCard && has ? 'Scheme bracket, a month' : 'Scheme bracket') + '</th><th>Position</th><th>Repositioned screen, a month</th></tr></thead><tbody>' + rows
      + '<tr><td class="l"><b>Total a year</b></td><td></td><td><b>' + pa(t.totals.todayPa) + '</b></td><td><b>' + (has ? pa(t.totals.lowerPa) + ' to ' + pa(t.totals.upperPa) : '—') + '</b></td><td></td><td><b>' + pa(t.totals.screenPa) + '</b></td></tr></tbody></table></div>'
      + (rentCard && has ? '<p class="bd-src">' + esc(rentCard.title) + ', ' + esc(rentCard.unit) + '. ' + esc(rentCard.note) + ' A home with no bracket keeps today\'s rent in the bracket totals. The screen rents are not contracted.</p>' : '') + '</details>';
  }
  function nextStep(result) {
    if (!result || result.error) return 'Next: type the purchase price, the year one rent, and the running costs. The hurdles run after those three are filled.';
    if (result.verdict === 'PASS') return 'Next: all 14 hurdles are clear. You can take this deal to the investment committee.';
    const tips = {
      1: 'tick the first evidence box once income and the sale gain are shown apart',
      2: 'lower the price or raise the rent, because the return before the loan is short',
      3: 'lower the price or raise the rent, because the rent does not cover the full cost',
      4: 'lower the price, raise the rent, or use less debt, because the return after the loan is short',
      5: 'tick the fee box once every fee is included',
      6: 'use less of your own money, or set the most you can invest',
      7: 'use less debt, or none, because the rent does not beat the cost of the loan',
      8: 'keep the loan at or under 60% of the price',
      9: 'use a smaller loan or a lower rate, and tick that fees are already taken off',
      10: 'leave more room on the loan, because a higher interest rate is not covered',
      11: 'lower the price, because a small rise in the exit NIY wipes the profit',
      12: 'leave more room on price or rent, because the worse case fails',
      13: 'get more of the contract rent left with Mack, or pay less rent to us: the contract rent needs to be at least ' + (config.operatorCoverMin || 1.5) + ' times the rent',
      14: 'tick the lease box once at least 7 years remain when you sell'
    };
    // Advice comes from a hurdle that fails on the numbers. The tightest hurdle can still be passing, so it is used
    // only when it is itself a fail. With no numeric fail, the only thing left is evidence.
    const failing = (result.gates || []).filter((g) => g.status === 'fail');
    if (!failing.length) {
      const amber = (result.gates || []).filter((g) => g.status === 'amber').map((g) => g.n);
      return 'Next: the numbers clear every hurdle. Get the evidence for hurdle' + (amber.length === 1 ? ' ' : 's ') + amber.join(', ') + ' (listed below); until then it is not a pass.';
    }
    const pick = result.binding && result.binding.status === 'fail' ? result.binding : failing[0];
    const n = pick && pick.n;
    const tip = tips[n] || 'fix the first hurdle that is not clear';
    if (result.maxLtv === 0 && failing.length) return 'Next: lower the price or raise the rent, because the rent return is too low for any loan, and ' + result.fails + ' of 14 hurdles are not clear.';
    return 'Next: ' + tip + ', and ' + result.fails + ' of 14 hurdles are not clear.';
  }
  function field(id, label, value, help, isDefault) {
    const locked = LOCKED.has(id);
    const note = FIELD_NOTE[id] || (locked ? 'Set by the property schedule above.' : help);
    return '<label class="deal-field' + (locked ? ' deal-locked' : '') + '"><span>' + label + (isDefault && !locked ? ' <em class="deal-default">Default, you can change it</em>' : '') + '</span><input id="' + id + '" inputmode="decimal" value="' + esc(value == null ? '' : value) + '"' + (locked ? ' disabled' : '') + '><small class="deal-help">' + note + '</small></label>';
  }
  function scheduleHtml(file) {
    const S = window.DealSchedule;
    if (!S) return '';
    const rows = engaged && deal && Array.isArray(deal.schedule) ? deal.schedule : [];
    const homes = engaged && deal ? (deal.homes || (catalogue && catalogue.homes) || []) : [];
    const t = file._schedule || null;
    const money0 = (v) => (v === '' || v == null ? '' : '£' + Math.round(Number(v)).toLocaleString('en-GB'));
    const cell = (i, key, value, cls) => '<td><input class="hurdle-in sch-in' + (cls ? ' ' + cls : '') + '" data-sch="' + i + '|' + key + '" value="' + esc(value == null ? '' : value) + '"' + (key === 'label' || key === 'renewal' ? '' : ' inputmode="decimal"') + ' aria-label="' + key + '"></td>';
    const buttons = '<div class="sch-tools"><button type="button" class="btn" id="sch-file-pick">Drop in a unit mix (Excel, ODS or CSV)</button><input type="file" id="sch-file" accept=".xlsx,.xls,.xlsm,.ods,.csv,.txt" hidden><button type="button" class="btn sec" id="sch-paste-open">' + (schPasteOpen ? 'Close paste' : 'Paste from a spreadsheet') + '</button><button type="button" class="btn sec" id="sch-add">Add a home</button>'
      + (homes.length && !rows.length ? '<button type="button" class="btn sec" id="sch-from-homes">Use the ' + homes.length + ' homes in this file</button>' : '')
      + (rows.length ? '<button type="button" class="btn sec" id="sch-clear">Clear the schedule</button>' : '') + '</div>';
    const paste = schPasteOpen ? '<div class="sch-paste"><p class="foot">Copy the rows from Excel or LibreOffice, with the header row if you can, and paste them here. Columns are matched by name: address, units, price, works or refurb, rent (a year or pcm), voids %, costs %, months to first rent, vacant possession or estimated value, renewal. Reading stops at the first row with no address, so a totals line is left out.</p><textarea id="sch-paste" rows="6" placeholder="Paste here"></textarea><div class="sch-tools"><button type="button" class="btn" id="sch-paste-replace">Use these rows</button>' + (rows.length ? '<button type="button" class="btn sec" id="sch-paste-add">Add to the list</button>' : '') + '</div></div>' : '';
    const note = schNote ? '<p class="bd-src">' + esc(schNote) + '</p>' : '';
    let filePreview = '';
    if (schFile) {
      const sheet = schFile.sheets[schFile.pick] || schFile.sheets[0];
      const got = S.parse(sheet ? sheet.text : '');
      const head = '<p class="foot"><b>' + esc(schFile.name) + '</b>' + (schFile.sheets.length > 1 ? ', sheet <select id="sch-file-sheet">' + schFile.sheets.map((x, i) => '<option value="' + i + '"' + (i === schFile.pick ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>' : '') + ': '
        + (got.rows.length ? got.rows.length + (got.rows.length === 1 ? ' home' : ' homes') + ' found. ' + esc((got.notes || []).join(' ')) : 'no homes found on this sheet. It needs a header row with an address column, or pick another sheet.') + '</p>';
      const money = (v) => (v === '' || v == null ? '' : '£' + Math.round(Number(v)).toLocaleString('en-GB'));
      const table = got.rows.length ? '<div class="scroll"><table class="sch-table sch-preview"><thead><tr><th>Address</th><th>Beds</th><th>Price</th><th>Rent a year</th><th>Contract rent a year</th><th>Vacant possession</th><th>Renewal</th></tr></thead><tbody>'
        + got.rows.map((r) => '<tr><td>' + esc(r.label) + '</td><td>' + esc(r.beds) + '</td><td>' + money(r.price) + '</td><td>' + money(r.rent) + '</td><td>' + money(r.contract) + '</td><td>' + money(r.vp) + '</td><td>' + esc(r.renewal) + '</td></tr>').join('')
        + '</tbody></table></div>' : '';
      filePreview = '<div class="sch-paste sch-filebox">' + head + table + '<div class="sch-tools">' + (got.rows.length ? '<button type="button" class="btn" id="sch-file-use">Use these ' + got.rows.length + ' homes</button>' + (rows.length ? '<button type="button" class="btn sec" id="sch-file-add">Add to the list</button>' : '') : '') + '<button type="button" class="btn sec" id="sch-file-cancel">Cancel</button></div>'
        + '<p class="foot">Nothing changes until you press Use. Every home comes in ticked; untick the ones you are not buying.</p></div>';
    }
    let table = '';
    if (rows.length) {
      const body = rows.map((row, i) => {
        const flags = S.flags(row);
        return '<tr class="' + (row.on === false ? 'sch-off' : '') + (flags.length ? ' sch-flag' : '') + '"><td><input type="checkbox" data-sch-on="' + i + '"' + (row.on === false ? '' : ' checked') + ' aria-label="Include"></td>'
          + cell(i, 'label', row.label, 'sch-label') + cell(i, 'units', row.units === '' ? '' : row.units) + cell(i, 'beds', row.beds, 'sch-small') + cell(i, 'price', row.price) + cell(i, 'works', row.works) + cell(i, 'rent', row.rent) + cell(i, 'contract', row.contract)
          + cell(i, 'voidsPct', row.voidsPct) + cell(i, 'costsPct', row.costsPct) + cell(i, 'firstRent', row.firstRent) + cell(i, 'vp', row.vp) + cell(i, 'renewal', row.renewal)
          + '<td class="sch-warn">' + (flags.length ? '<span title="' + esc(flags.join(' ')) + '">⚠ ' + esc(flags[0]) + '</span>' : '') + '</td><td><button type="button" class="sch-del" data-sch-del="' + i + '" aria-label="Remove">×</button></td></tr>';
      }).join('');
      const foot = t ? '<tr class="sch-total"><td></td><td>' + t.count + ' ticked</td><td>' + t.units + '</td><td></td><td>' + money0(t.price) + '</td><td>' + money0(t.works) + '</td><td>' + money0(t.rent) + (t.lhaRent != null ? ' LHA' : '') + '</td><td>' + (t.contract == null ? '' : money0(t.contract) + (t.rent > 0 && !isDirect(file) ? ' (' + (t.contract / t.rent).toFixed(2) + 'x)' : '')) + '</td><td colspan="2">' + (t.costsPct == null ? '' : t.costsPct.toFixed(1) + '% of rent (' + money0(t.costsGbp) + ')') + '</td><td>' + (t.firstRentMonths == null ? '' : t.firstRentMonths + ' avg') + '</td><td>' + (t.vp == null ? (t.vpMissing ? t.vpMissing + ' missing' : '') : money0(t.vp)) + '</td><td>' + esc(t.earliestRenewal ? 'first ' + t.earliestRenewal : '') + '</td><td colspan="2"></td></tr>' : '<tr class="sch-total"><td></td><td colspan="14">No homes ticked, so the totals below are used.</td></tr>';
      table = '<div class="scroll"><table class="sch-table"><thead><tr><th></th><th>Address</th><th>Units</th><th>Beds or rooms</th><th>Price £</th><th>Works £</th><th>Rent £ a year</th><th title="What the council or provider pays Mack for the home">Contract rent £ a year</th><th>Voids %</th><th>Costs %</th><th>Months to first rent</th><th>Vacant possession £</th><th>Renewal</th><th>Check</th><th></th></tr></thead><tbody>' + body + '</tbody><tfoot>' + foot + '</tfoot></table></div>'
        + (t && t.lhaRent != null ? '<p class="foot">Rent comes from LHA rates, so the total is ' + money0(t.rent) + ' a year from each home\'s beds or rooms, not the rent column (' + money0(t.typedRent) + ').' + (t.bedsDefaulted ? ' ' + t.bedsDefaulted + ' home' + (t.bedsDefaulted === 1 ? ' has' : 's have') + ' no beds typed, so the bedrooms box below is used.' : '') + (t.noLha ? ' ' + t.noLha + ' home' + (t.noLha === 1 ? '' : 's') + ' got no LHA rate.' : '') + '</p>' : '')
        + (t && t.contract != null && !isDirect(file) ? '<p class="foot">Contract rent is what the council or provider pays Mack. Over the rent to us it is ' + (t.rent > 0 ? (t.contract / t.rent).toFixed(2) + 'x' : 'not testable') + '; hurdle 13 needs ' + (config.operatorCoverMin || 1.5) + 'x.' + (t.contractMissing ? ' ' + t.contractMissing + ' home' + (t.contractMissing === 1 ? ' has' : 's have') + ' no contract rent.' : '') + '</p>' : '')
        + (t && file.portfolio.schedulePrice === 'whole' ? '<p class="foot">One price is set for the whole portfolio below, so the price column\'s total (' + money0(t.price) + ') is not used.</p>' : '')
        + '<p class="foot">Ticked homes set the number of homes, ' + (file.portfolio.schedulePrice === 'whole' ? '' : 'price, ') + 'rent, running costs, works' + (t && t.firstRentMonths != null ? ', the void before rent (rent-weighted average)' : '') + (t && t.vp != null ? ' and the vacant possession value' : '') + ' below. A blank costs % uses the running costs % below; a blank voids % counts as none. A blank units cell is one home (a car park or garage is none).</p>';
    }
    return '<section class="bd-chart deal-schedule"><h2>Property schedule <span class="foot">optional</span></h2>'
      + (rows.length ? '' : '<p class="foot">Type the portfolio totals below, or list the homes one by one here. Paste rows straight from a spreadsheet; tick or untick a home to include it.</p>')
      + buttons + filePreview + paste + note + table + '</section>';
  }
  function pathGet(obj, path) {
    return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
  }
  function pathSet(obj, path, value) {
    const keys = path.split('.');
    let at = obj;
    keys.slice(0, -1).forEach((key) => { at = at[key]; });
    at[keys[keys.length - 1]] = value;
  }
  function shown(value, unit) {
    if (value == null || value === '') return '';
    const n = Number(value);
    if (!Number.isFinite(n)) return '';
    return unit === '%' ? Math.round(n * 10000) / 100 : n;
  }
  // One row per blue input cell on the Hurdles sheet of the appraisal tool, in the same order.
  // [gate, label, path in the gate file or the id of a deal field, unit, basis, blank allowed]
  const HURDLE_ROWS = [
    ['', 'Ten-year gilt', '#gate-gilt', '%', 'Anchor for every return hurdle. The CFO restates it monthly.'],
    ['2', 'Unlevered IRR premium over gilts', 'spreadsBp.unleveredIrr', 'bp', 'Hurdle = gilt + premium.'],
    ['3', 'Yield on cost margin over the exit yield', 'spreadsBp.yocOverExit', 'bp', 'Plan: yield on cost above the exit yield (0bp margin).'],
    ['3', 'Profit on cost, minimum', 'profitOnCostMin', '%', '(Exit value - all-in cost) / all-in cost. Not set in the plan: provisional. Blank = gilts compounded over the hold.', true],
    ['4', 'Levered IRR premium over gilts', 'spreadsBp.leveredIrr', 'bp', 'Hurdle = gilt + premium.'],
    ['4', 'Post-tax levered IRR premium over gilts', 'spreadsBp.postTax', 'bp', 'Hurdle = gilt + premium.'],
    ['4', 'Corporation tax rate', 'taxRate', '%', 'Main rate, stand alone, no group relief.'],
    ['4', 'Equity multiple, hold up to 3 years', 'multiples.0.multiple', 'x', 'Minimum. IC to ratify, December 2026.'],
    ['4', 'Equity multiple, hold 3 to 5 years', 'multiples.1.multiple', 'x', 'Minimum. IC to ratify, December 2026.'],
    ['4', 'Equity multiple, hold 5 years or more', 'multiples.2.multiple', 'x', 'Minimum. IC to ratify, December 2026.'],
    ['6', 'Cash-on-cash premium over gilts', 'spreadsBp.cashOnCash', 'bp', 'Floor = gilt + premium. IC to ratify, December 2026.'],
    ['6', 'Concentration limit, share of Phase 1 equity', 'concentrationMax', '%', 'Peak equity can be at most this share of Phase 1 equity.'],
    ['6', 'Phase 1 equity, £', 'phase1Equity', '£', 'Blank = the concentration limit is not tested.', true],
    ['6', 'Approved cheque for this deal, £', '#gate-cheque', '£', 'Blank = concentration limit only.'],
    ['7', 'Test interest rate', '#gate-debt', '%', 'Used for hurdles 7 and 10 only when the deal has no loan rate.'],
    ['7', 'Leverage spread over the loan rate', 'spreadsBp.leverageSpread', 'bp', 'Plan: yield on cost above the all-in cost of debt (0bp margin).'],
    ['8', 'Loan-to-value, maximum', 'ltvMax', '%', 'At all times.'],
    ['8', 'Loan-to-cost cash-out trigger', 'ltcFlag', '%', 'Above this needs IC approval.'],
    ['9', 'Interest cover (DSCR), minimum', 'dscrMin', 'x', 'Year one stabilised income, after LC fees.'],
    ['9', 'Lender ICR covenant (optional)', 'lenderIcr', 'x', 'Blank until term sheets are in. If higher than the minimum, it becomes the hurdle (also in the worse case).', true],
    ['10', 'Refinance rate stress', 'spreadsBp.refiStress', 'bp', 'DSCR must still clear with the loan rate this much higher. Not set in the plan: provisional.'],
    ['11', 'Break-even exit yield headroom', 'spreadsBp.breakEven', 'bp', 'Levered break-even (equity just returned) over the exit yield. Not set in the plan: provisional.'],
    ['12', 'Worse case: exit yield moved out', 'spreadsBp.downsideExit', 'bp', 'Worse case definition.'],
    ['12', 'Worse case: rent cut', 'downsideRentCut', '%', 'Worse case definition.'],
    ['12', 'Worse case: equity multiple, minimum', 'downsideMultipleMin', 'x', 'Equity returned in full.'],
    ['12', 'Worse case: DSCR, minimum', 'downsideDscrMin', 'x', 'Debt still covered.'],
    ['12', 'Lender LTV covenant (optional)', 'lenderLtv', '%', 'Blank = the worse case loan is tested against the LTV maximum above.', true],
    ['13', 'Operator rent cover, minimum', 'operatorCoverMin', 'x', 'Contract rent paid to Mack over the rent Mack pays us. Not set in the plan: provisional.'],
    ['13', 'Contract rent paid to Mack, £ a year', '#gate-income', '£', 'What the council or provider pays Mack. Blank = hurdle 13 needs evidence. A blank is not a pass.'],
    ['14', 'Lease left at sale for a long income price, years', 'leaseTermMin', 'yrs', 'Less than this and the exit is valued on vacant possession or short income.'],
    ['14', 'Lease length from rent start, years (this deal)', '#deal-lease-term', 'yrs', 'Years left at sale = this minus the hold.'],
    ['14', 'Vacant possession value, £ (this deal)', '#deal-vp-cap', '£', 'With too few years left at sale, the exit is capped at this value, as in the appraisal tool.'],
    ['Limit', 'Works as a share of the purchase price, maximum', 'worksMaxPct', '%', 'Plan limit, not a gate. Shown under the hurdles.', true],
    ['Limit', 'Lot size, minimum purchase price, £', 'lotMin', '£', 'Plan limit, not a gate. Blank = not tested.', true],
    ['Limit', 'Lot size, maximum purchase price, £', 'lotMax', '£', 'Plan limit, not a gate. Blank = not tested.', true]
  ];
  function hurdleSettingsHtml(file) {
    const anchors = config.anchors;
    const own = {
      'gate-gilt': [engaged ? file.assumptions.giltPct : shown(anchors.gilt, '%'), originalAnchors && shown(originalAnchors.gilt, '%')],
      'gate-debt': [engaged ? file.assumptions.testDebtRatePct : shown(anchors.debtCost, '%'), originalAnchors && shown(originalAnchors.debtCost, '%')],
      'gate-cheque': [cheque, null],
      'gate-income': [isDirect(file) ? '' : contractIncome(), null],
      'deal-lease-term': [leaseTerm, null],
      'deal-vp-cap': [engaged && deal ? resolve(deal).vacantPossession.value : '', null]
    };
    const fileDown = engaged && deal && ((deal.assumptions.downsideRentCutPct !== '' && deal.assumptions.downsideRentCutPct != null) || (deal.assumptions.downsideExitYieldPct !== '' && deal.assumptions.downsideExitYieldPct != null));
    let changed = 0;
    const rows = HURDLE_ROWS.map(([gate, label, path, unit, basis, blankOk]) => {
      let value;
      let plan;
      let input;
      if (path[0] === '#') {
        const id = path.slice(1);
        value = own[id][0];
        plan = own[id][1];
        input = '<input id="' + id + '" class="hurdle-in" inputmode="decimal" value="' + esc(value == null ? '' : value) + '"' + (LOCKED.has(id) ? ' disabled' : '') + ' aria-label="' + esc(label) + '">';
      } else {
        value = shown(pathGet(config, path), unit);
        plan = shown(pathGet({spreadsBp: {}, multiples: [], ...originalHurdles}, path), unit);
        if (path === 'spreadsBp.refiStress' && value === '') value = shown(config.spreadsBp.leverageSpread, unit);
        input = '<input class="hurdle-in" data-hurdle="' + path + '" data-unit="' + unit + '"' + (blankOk ? ' data-blank="1"' : '') + ' inputmode="decimal" value="' + esc(value) + '" aria-label="' + esc(label) + '">';
      }
      const differs = plan != null && String(plan) !== String(value);
      if (differs) changed += 1;
      let note = path[0] === '#' && FIELD_NOTE[path.slice(1)] ? FIELD_NOTE[path.slice(1)] : basis;
      if (gate === '12' && fileDown && /exit yield moved|rent cut/.test(label)) note = 'This deal file sets its own worse case, so this row is not used for it.';
      return '<tr' + (differs ? ' class="hurdle-changed"' : '') + '><td>' + esc(gate) + '</td><td>' + esc(label) + '</td><td class="hurdle-cell">' + input + '<span class="hurdle-unit">' + esc(unit) + '</span></td><td>' + esc(note) + (differs ? ' <b class="hurdle-plan">Plan: ' + esc(plan === '' ? 'blank' : plan) + '</b>' : '') + '</td></tr>';
    }).join('');
    return '<section class="bd-chart deal-hurdle-settings"><div class="deal-hurdles-head"><h2>Hurdle settings</h2>'
      + (changed ? '<button type="button" class="btn sec" id="hurdle-reset">Reset to the plan (' + changed + ' changed)</button>' : '')
      + '</div><p class="foot">Blue cells are inputs, as in the appraisal tool. A change re-runs all 14 hurdles straight away, stays on this computer and travels in the deal file when you save it.</p>'
      + '<div class="scroll"><table class="hurdle-table"><thead><tr><th>Hurdle</th><th>Setting</th><th>Value</th><th>Basis</th></tr></thead><tbody>' + rows + '</tbody></table></div></section>';
  }
  function bar(row) {
    const width = row.status === 'pass' ? 100 : (row.status === 'fail' ? 70 : 36);
    const plain = PLAIN[row.n] || [row.name, row.name];
    const head = row.headroom == null || !row.unit ? '' : (row.unit === 'x' ? row.headroom + 'x' : (row.headroom > 0 ? '+' : '') + row.headroom + 'bp');
    const shown = row.status === 'pass' ? (row.notApplicable ? 'Not applicable' : 'Pass') : (row.status === 'fail' ? 'Fail' : 'Needs evidence');
    return '<button type="button" class="bd-bar ' + row.status + '" data-gate="' + row.n + '" title="' + esc(plain[1] + (head ? ' Gap ' + head + '.' : '')) + '"><span>' + row.n + ' ' + esc(plain[0]) + '</span><i><b style="width:' + width + '%"></b></i><em>' + esc(shown) + (head && !row.notApplicable && !row.qualitative && (row.status === 'pass') === (row.headroom >= 0) ? ' · ' + (row.headroom >= 0 ? 'headroom ' : 'short by ') + (row.unit === 'x' ? Math.abs(row.headroom).toFixed(2) + 'x' : Math.abs(Math.round(row.headroom)) + 'bp') : '') + '</em></button>';
  }
  function mergeScenario(raw, id) {
    const base = normaliseDeal(raw);
    const chosen = (raw.scenarios || []).find((item) => item.id === id) || (raw.scenarios || [])[0] || null;
    if (chosen) {
      ['portfolio', 'incomeHold', 'vacantPossession', 'costs', 'debt', 'assumptions'].forEach((group) => {
        if (chosen[group]) base[group] = Object.assign({}, base[group], chosen[group]);
      });
      base.activeScenario = chosen.id;
      base.screen = chosen.screen || null;
    }
    base.title = raw.title || '';
    base.caution = raw.caution || '';
    base.notes = Array.isArray(raw.notes) ? raw.notes : [];
    base.scenario = 'base';
    return base;
  }
  function pctText(value) {
    return value == null || !Number.isFinite(Number(value)) ? 'Not ready' : (Number(value) * 100).toFixed(1) + '%';
  }
  function timesText(value) {
    return value == null || !Number.isFinite(Number(value)) ? 'Not ready' : Number(value).toFixed(2) + 'x';
  }
  function screenStatus(code) {
    if (code === 'pass') return 'Pass';
    if (code === 'fail') return 'Fail';
    if (code === 'open') return 'Open';
    return 'Not ready';
  }
  function ourStatus(code) {
    if (code === 'pass') return 'Pass';
    if (code === 'fail') return 'Fail';
    if (code === 'amber') return 'Needs evidence';
    return 'Not ready';
  }
  function sameResult(ours, screen) {
    if (ours === 'pass' && screen === 'pass') return true;
    if (ours === 'fail' && screen === 'fail') return true;
    if ((ours === 'amber' || ours === 'open') && screen === 'open') return true;
    return false;
  }
  function screenHtml(result) {
    if (!deal || !deal.screen) return '';
    const screen = deal.screen;
    const rows = (screen.gates || []).map((row) => {
      const ours = result && result.gates ? result.gates.find((gate) => gate.n === row.n) : null;
      const oursCode = ours ? ours.status : '';
      const same = sameResult(oursCode, row.result);
      return '<tr><td>' + row.n + '</td><td>' + ourStatus(oursCode) + '</td><td>' + screenStatus(row.result) + '</td><td>' + (same ? 'Same' : 'Different') + '</td></tr>';
    }).join('');
    const figures = lastFigures || {};
    return '<article class="bd-chart"><h2>Desktop screen</h2><p class="bd-src">' + esc(deal.caution || 'Example deal from a desktop screen, not Red Book, tax or legal advice.') + '</p><p>Our engine: unlevered ' + pctText(figures.unlevered) + ', levered ' + pctText(figures.levered) + ', multiple ' + timesText(figures.multiple) + '. Worse case unlevered ' + pctText(figures.downUnlevered) + ', levered ' + pctText(figures.downLevered) + ', multiple ' + timesText(figures.downMultiple) + '.</p><p>Desktop screen: unlevered ' + esc(screen.unlevered || '') + ', levered ' + esc(screen.levered || '') + ', multiple ' + esc(screen.multiple || '') + '. Worse case unlevered ' + esc(screen.downUnlevered || '') + ', levered ' + esc(screen.downLevered || '') + ', multiple ' + esc(screen.downMultiple || '') + '. ' + esc(screen.verdict || '') + '</p><div class="scroll"><table><thead><tr><th>Hurdle</th><th>This site</th><th>Desktop screen</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div><ul class="bd-take">' + (deal.notes || []).map((line) => '<li>' + esc(line) + '</li>').join('') + '</ul></article>';
  }
  // ---------- Pull the assumptions: sliders on the Summary that move every figure as they are dragged ----------
  // pullBase holds each slider's starting value; changes are shown against the model run at those values.
  let pullBase = null;
  let pullMark = '';
  let pullBaseOut = null;
  let pullFrame = 0;
  function pullLevers(file) {
    const state = typeof UW !== 'undefined' && UW.state ? UW.state : {};
    const sch = file && file._schedule;
    const schWhole = !!(sch && file.portfolio.schedulePrice === 'whole');
    const lha = engaged && rentFromLha(file), direct = engaged && isDirect(file);
    const from = (id, now) => (pullBase && pullBase[id] != null ? pullBase[id] : now);
    const money = (v) => '£' + Math.round(Number(v) || 0).toLocaleString('en-GB');
    const pct = (dp) => (v) => Number(v).toFixed(dp) + '%';
    const list = [];
    // A money slider runs 40% either side of where it started, in round steps.
    const around = (id, now) => {
      const b = Math.max(1, from(id, now));
      const step = b >= 2e6 ? 25000 : b >= 4e5 ? 5000 : b >= 1e5 ? 1000 : b >= 2e4 ? 250 : b >= 4000 ? 50 : 10;
      return {min: Math.max(0, Math.floor(b * 0.6 / step) * step), max: Math.ceil(b * 1.4 / step) * step, step: step};
    };
    const add = (l) => { l.value = Number(l.value); if (!Number.isFinite(l.value)) return; l.min = Math.min(l.min, l.value); l.max = Math.max(l.max, l.value); list.push(l); };
    if (!sch || schWhole) {
      if (file.portfolio.priceBasis === 'yield') add({id: 'entry', group: 'Price and rent', label: 'Entry NIY', min: 3, max: 12, step: 0.05, value: numOr(file.portfolio.entryYieldPct, 6), show: pct(2), apply: (d, v) => { d.portfolio.entryYieldPct = v; d.portfolio.priceBasis = 'yield'; }});
      else if (Number(file.portfolio.price) > 0) add(Object.assign({id: 'price', group: 'Price and rent', label: 'Purchase price', value: file.portfolio.price, show: money, apply: (d, v) => { d.portfolio.price = v; d.portfolio.priceBasis = 'price'; }}, around('price', Number(file.portfolio.price))));
    }
    if (!sch && !lha && Number(file.portfolio.annualRent) > 0) add(Object.assign({id: 'rent', group: 'Price and rent', label: 'Year one rent', value: file.portfolio.annualRent, show: (v) => money(v) + ' a year', apply: (d, v) => { d.portfolio.annualRent = v; }}, around('rent', Number(file.portfolio.annualRent))));
    if (!sch && !direct) {
      if (file.costs.runningCostsBasis === 'gbp') { if (Number(file.costs.runningCostsGbp) > 0) add(Object.assign({id: 'opexGbp', group: 'Price and rent', label: 'Running costs', value: file.costs.runningCostsGbp, show: (v) => money(v) + ' a year', apply: (d, v) => { d.costs.runningCostsGbp = v; }}, around('opexGbp', Number(file.costs.runningCostsGbp)))); }
      else add({id: 'opex', group: 'Price and rent', label: 'Running costs, share of rent', min: 0, max: 60, step: 0.5, value: numOr(file.costs.runningCostsPct, Number(state.opexMargin) || 0), show: pct(1), apply: (d, v) => { d.costs.runningCostsPct = v; }});
    }
    add({id: 'ltv', group: 'Borrowing', label: 'Loan, share of the price', min: 0, max: 85, step: 1, value: numOr(file.debt.ltvPct, Number(state.ltv) || 0), show: pct(0), apply: (d, v) => { d.debt.ltvPct = v; }});
    add({id: 'rate', group: 'Borrowing', label: 'Interest rate', min: 2, max: 12, step: 0.05, value: numOr(file.debt.debtRatePct, Number(state.interest) || 0), show: pct(2), apply: (d, v) => { d.debt.debtRatePct = v; }});
    if (file.portfolio.route !== 'vacant') {
      add({id: 'exit', group: 'Exit', label: 'Exit NIY', min: 3, max: 12, step: 0.05, value: exitSameAsEntry && entryYield != null ? Math.round(entryYield * 20) / 20 : numOr(file.assumptions.exitYieldPct, Number(state.exitYield) || 6), show: pct(2), apply: (d, v) => { d.assumptions.exitYieldPct = v; d.assumptions.exitYieldBasis = 'typed'; }});
      add({id: 'hold', group: 'Exit', label: 'Hold', min: 12, max: 120, step: 3, value: numOr(file.debt.holdMonths, 36), show: (v) => v + ' months (' + (v / 12).toFixed(v % 12 ? 1 : 0) + (v === 12 ? ' year)' : ' years)'), apply: (d, v) => { d.debt.holdMonths = v; }});
    }
    add({id: 'growth', group: 'Exit', label: 'Rent growth', min: 0, max: 6, step: 0.25, value: numOr(file.assumptions.rentGrowthPct, Number(state.rentGrowth) || 0), show: (v) => Number(v).toFixed(2) + '% a year', apply: (d, v) => { d.assumptions.rentGrowthPct = v; }});
    return list;
  }
  // Everything in the deal the sliders do not touch. When that changes (a new file, an edit in Inputs), the base starts again.
  function pullFinger(levers) {
    const c = JSON.parse(JSON.stringify(deal));
    levers.forEach((l) => l.apply(c, 0));
    c.portfolio.price = 0; c.portfolio.entryYieldPct = 0;
    delete c.evidence; delete c.scenario; delete c.hurdles;
    return levers.map((l) => l.id).join(',') + JSON.stringify(c);
  }
  function pullReady() {
    if (!engaged || !deal) return null;
    let levers = pullLevers(viewDeal());
    const mark = pullFinger(levers);
    if (!pullBase || mark !== pullMark) {
      pullBase = null; levers = pullLevers(viewDeal());
      pullBase = {}; levers.forEach((l) => { pullBase[l.id] = l.value; });
      pullMark = mark; pullBaseOut = null;
    }
    return levers;
  }
  function pullMoved(levers) { return levers.some((l) => pullBase && pullBase[l.id] != null && Math.abs(l.value - pullBase[l.id]) > 1e-9); }
  function pullFigures(result) {
    const lf = lastFigures || {};
    return {cleared: result && result.gates ? result.gates.filter((g) => g.status === 'pass').length : null, price: lf.price, noi: lf.noi, entry: entryYield == null ? null : entryYield / 100,
      yoc: lf.yoc, unlevered: lf.unlevered, levered: lf.levered, multiple: lf.multiple, dscr: lf.dscr};
  }
  // The model run at the starting values, kept until the deal or the base changes.
  function pullBaseRun(levers) {
    if (!engaged || !deal || !pullBase) return null;
    const copy = JSON.parse(JSON.stringify(deal));
    levers.forEach((l) => { if (pullBase[l.id] != null) l.apply(copy, pullBase[l.id]); });
    const key = JSON.stringify(copy) + '|' + scenario + '|' + JSON.stringify(evidence);
    if (pullBaseOut && pullBaseOut.key === key) return pullBaseOut.figs;
    const keep = holdAll();
    try { deal = copy; const result = current(); pullBaseOut = {key: key, figs: result && !result.error ? pullFigures(result) : null}; }
    catch (error) { pullBaseOut = {key: key, figs: null}; }
    finally { putBack(keep); }
    return pullBaseOut.figs;
  }
  function pullDelta(now, was, kind, betterUp) {
    if (was == null || now == null || !isFinite(now) || !isFinite(was)) return '';
    const d = now - was;
    const tiny = kind === 'money' ? Math.abs(d) < 0.5 : kind === 'count' ? d === 0 : kind === 'x' ? Math.abs(d) < 0.005 : Math.abs(d) < 0.00005;
    if (tiny) return '<small class="dp-d">No change</small>';
    const size = kind === 'money' ? '£' + Math.round(Math.abs(d)).toLocaleString('en-GB') : kind === 'count' ? String(Math.abs(d)) : kind === 'x' ? Math.abs(d).toFixed(2) + 'x' : Math.abs(d * 100).toFixed(1) + ' pts';
    return '<small class="dp-d' + (betterUp == null ? '' : (d > 0) === betterUp ? ' up' : ' down') + '">' + (d > 0 ? '▲ +' : '▼ −') + size + '</small>';
  }
  // The band at the top of the Summary: the verdict in one sentence, and the four figures to watch.
  function pullBandHtml(result, verdictWord, tone, levers) {
    const f = pullFigures(result), base = levers && pullMoved(levers) ? pullBaseRun(levers) : null;
    const num = (t) => '<em class="num">' + esc(t) + '</em>';
    const gbp = (v) => '£' + Math.round(Number(v) || 0).toLocaleString('en-GB');
    const pc = (v) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%');
    const fails = result.gates.filter((g) => g.status === 'fail'), waits = result.gates.filter((g) => g.status === 'amber');
    const at = f.price > 0 ? ' at ' + num(gbp(f.price)) : '';
    const tight = result.binding ? (PLAIN[result.binding.n] ? PLAIN[result.binding.n][0] : result.binding.name) : '';
    const said = verdictWord === 'PASS' ? 'This deal clears all ' + num('14') + ' hurdles' + at + ', returning ' + num(pc(f.levered)) + ' a year after the loan.'
      : verdictWord === 'FAIL' ? 'This deal fails ' + num(fails.length + ' of 14') + ' hurdles' + at + '.' + (tight ? ' Tightest: ' + esc(tight.charAt(0).toLowerCase() + tight.slice(1)) + '.' : '')
      : 'The numbers clear every hurdle' + at + '; ' + num(String(waits.length)) + ' still ' + (waits.length === 1 ? 'needs' : 'need') + ' evidence on file.';
    const box = (label, value, d) => '<div class="deal-box"><span>' + esc(label) + '</span><b>' + esc(value) + '</b>' + (d || '') + '</div>';
    const b = base || {};
    return '<section class="deal-band ' + tone + '" id="deal-band"><div class="deal-band-say"><p class="bd-kicker">Verdict <b class="deal-pill ' + tone + '">' + esc(verdictWord) + '</b></p><h2>' + said + '</h2><p>' + esc(nextStep(result)) + '</p></div>'
      + '<div class="deal-band-figs">' + box('Hurdles cleared', f.cleared == null ? '—' : f.cleared + ' of 14', pullDelta(f.cleared, b.cleared, 'count', true))
      + box('Return before the loan', pc(f.unlevered), pullDelta(f.unlevered, b.unlevered, 'pts', true))
      + box('Return after the loan', pc(f.levered), pullDelta(f.levered, b.levered, 'pts', true))
      + box('Interest cover', f.dscr == null ? '—' : Number(f.dscr).toFixed(2) + 'x', pullDelta(f.dscr, b.dscr, 'x', true)) + '</div></section>';
  }
  function pullHtml(result, levers) {
    const f = pullFigures(result), moved = pullMoved(levers), b = (moved ? pullBaseRun(levers) : null) || {};
    const gbp = (v) => (v == null || !isFinite(v) ? '—' : '£' + Math.round(Number(v) || 0).toLocaleString('en-GB'));
    const pc = (v) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%');
    let group = '';
    const rows = levers.map((l) => {
      const head = l.group !== group ? '<h4 class="dp-group">' + esc(group = l.group) + '</h4>' : '';
      const was = pullBase && pullBase[l.id] != null && Math.abs(l.value - pullBase[l.id]) > 1e-9 ? '<small class="dp-was">was ' + esc(l.show(pullBase[l.id])) + '</small>' : '<small class="dp-was"></small>';
      return head + '<label class="dp-slide"><span>' + esc(l.label) + '</span><span data-pullwas="' + l.id + '">' + was + '</span><output data-pullout="' + l.id + '">' + esc(l.show(l.value)) + '</output>'
        + '<input type="range" id="deal-pull-' + l.id + '" data-pull="' + l.id + '" min="' + l.min + '" max="' + l.max + '" step="' + l.step + '" value="' + l.value + '" aria-label="' + esc(l.label) + '"></label>';
    }).join('');
    const row = (label, value, d) => '<div class="dp-row"><span>' + esc(label) + '</span><b>' + esc(value) + '</b>' + (d || '<small class="dp-d"></small>') + '</div>';
    const live = '<h2>Results</h2><p class="foot">' + (moved ? 'Each change is measured from the figures you started with.' : 'Drag a slider and each figure shows its change.') + '</p>'
      + row('Purchase price', gbp(f.price), pullDelta(f.price, b.price, 'money', null))
      + row('Rent after costs (NOI)', gbp(f.noi), pullDelta(f.noi, b.noi, 'money', true))
      + row('Entry NIY', pc(f.entry), pullDelta(f.entry, b.entry, 'pts', true))
      + row('Yield on cost', pc(f.yoc), pullDelta(f.yoc, b.yoc, 'pts', true))
      + row('Return before the loan', pc(f.unlevered), pullDelta(f.unlevered, b.unlevered, 'pts', true))
      + row('Return after the loan', pc(f.levered), pullDelta(f.levered, b.levered, 'pts', true))
      + row('Equity multiple', f.multiple == null ? '—' : Number(f.multiple).toFixed(2) + 'x', pullDelta(f.multiple, b.multiple, 'x', true))
      + row('Interest cover', f.dscr == null ? '—' : Number(f.dscr).toFixed(2) + 'x', pullDelta(f.dscr, b.dscr, 'x', true))
      + row('Hurdles cleared', f.cleared == null ? '—' : f.cleared + ' of 14', pullDelta(f.cleared, b.cleared, 'count', true));
    const locked = viewDeal()._schedule ? '<p class="foot">The price, rent and costs come from the property schedule, so they have no slider here.</p>' : '';
    return '<div class="dp-grid"><section class="bd-chart dp-pull"><div class="dp-head"><h2>Pull the assumptions</h2><span class="spacer"></span>'
      + '<button type="button" class="btn sec dv-mini" id="deal-pull-reset"' + (moved ? '' : ' disabled') + '>Reset</button><button type="button" class="btn sec dv-mini" id="deal-pull-keep"' + (moved ? '' : ' disabled') + ' title="Treat the figures as they are now as the starting point.">Keep as the base</button></div>'
      + '<p class="foot">Drag a slider. The verdict and every figure on this page follow as you move it.</p>' + rows + locked + '</section>'
      + '<section class="bd-chart dp-live" id="deal-live">' + live + '</section></div>';
  }
  // While a slider is being dragged: run the model and swap in the new figures, leaving the sliders where they are.
  function pullLive(node) {
    const result = current();
    const next = document.createElement('div');
    next.innerHTML = html(result);
    ['#deal-band', '#deal-live', '#deal-rest'].forEach((sel) => { const a = node.querySelector(sel), b = next.querySelector(sel); if (a && b) { a.className = b.className; a.innerHTML = b.innerHTML; } });
    next.querySelectorAll('[data-pullout]').forEach((out) => { const a = node.querySelector('[data-pullout="' + out.dataset.pullout + '"]'); if (a) a.textContent = out.textContent; });
    next.querySelectorAll('[data-pullwas]').forEach((out) => { const a = node.querySelector('[data-pullwas="' + out.dataset.pullwas + '"]'); if (a) a.innerHTML = out.innerHTML; });
    ['#deal-pull-reset', '#deal-pull-keep'].forEach((sel) => { const a = node.querySelector(sel), b = next.querySelector(sel); if (a && b) a.disabled = b.disabled; });
  }
  function viewDeal() {
    return engaged && deal ? resolve(deal) : blankDeal();
  }
  function pick(id, label, value, pairs, help) {
    return '<label class="deal-field"><span>' + label + '</span><select id="' + id + '">' + pairs.map(([v, l]) => '<option value="' + esc(v) + '"' + (v === value ? ' selected' : '') + '>' + esc(l) + '</option>').join('') + '</select><small class="deal-help">' + help + '</small></label>';
  }
  function choice(id, label, value, options, help) {
    return '<label class="deal-field"><span>' + label + '</span><select id="' + id + '">' + options.map((option) => '<option' + (option === value ? ' selected' : '') + '>' + option + '</option>').join('') + '</select><small class="deal-help">' + help + '</small></label>';
  }
  // ---------- How it can pass: each lever solved on its own through evaluate() (assets/pass-levers.js) ----------
  let passOut = null;
  let passKey = '';
  let passShown = '';
  function passWork() {
    const PL = window.PassLevers;
    if (!PL || !engaged || !deal) return null;
    const base = evaluate(null, {});
    if (!base || !base.result || !base.result.gates) return null;
    const f = base;
    const gbp = PL.money;
    const income = Number(contractIncome()) > 0 ? Number(contractIncome()) : null;
    // A price worked from the entry NIY would move with the rent and costs, so it is held at today's figure unless
    // the lever is the price or the entry NIY itself.
    const yieldPriced = !!f.pricedFromYield;
    const price = Number(f.figures && f.figures.price) || Number(f.price) || 0;
    const run = (changes) => {
      const o = {};
      changes.forEach(([lv, v]) => { o[lv.field] = v; });
      if (yieldPriced && o.price == null && o.entryYieldPct == null && price > 0) o.price = price;
      const r = evaluate(null, o);
      return r && r.result && r.result.gates ? r.result.gates : null;
    };
    const roundTo = (step) => (v, dir) => (dir > 0 ? Math.ceil(v / step - 1e-9) * step : Math.floor(v / step + 1e-9) * step);
    const levers = [];
    if (price > 0) levers.push({key: 'price', field: 'price', label: 'Purchase price', cur: price, lo: price * 0.3, dir: 'down', tol: 1000, round: roundTo(5000), say: (v, c) => 'Price ' + gbp(v) + ' or below' + PL.change(v, c)});
    const ey = Number(f.entryYield);
    if (yieldPriced && ey > 0) levers.push({key: 'entry', field: 'entryYieldPct', label: 'Entry NIY', cur: ey, hi: 15, dir: 'up', tol: 0.005, round: roundTo(0.05), say: (v) => 'Buy at an entry NIY of ' + v.toFixed(2) + '% or above, from ' + ey.toFixed(2) + '%'});
    const rate = Number(f.ratePct), ltv = Number(f.loanPct) || 0;
    if (ltv > 0 && rate > 0) levers.push({key: 'rate', field: 'debtRatePct', label: 'Loan rate', cur: rate, lo: 0.5, dir: 'down', tol: 0.005, round: roundTo(0.05), say: (v) => 'Debt at ' + v.toFixed(2) + '% or below, from ' + rate.toFixed(2) + '%'});
    levers.push({key: 'ltv', field: 'ltvPct', label: 'Loan to value', cur: ltv, lo: 0, hi: (config.ltvMax || 0.6) * 100, dir: 'both', tol: 0.1, scale: Math.max(ltv, 10), round: (v, dir) => (dir > 0 ? Math.ceil(v - 1e-9) : Math.floor(v + 1e-9)), say: (v, c) => (v <= 0 ? 'No debt, from ' + c + '% LTV' : 'LTV ' + v + '% ' + (v < c ? 'or below' : 'or above') + ', from ' + c + '%')});
    const exitY = Number(f.exitYield);
    if (exitY > 0 && viewDeal().portfolio.route !== 'vacant') levers.push({key: 'exit', field: 'exitYieldPct', label: 'Exit NIY', cur: exitY, lo: 2, dir: 'down', tol: 0.005, round: roundTo(0.05), say: (v) => 'Exit NIY ' + v.toFixed(2) + '% or below, from ' + exitY.toFixed(2) + '%, with sales evidence'});
    const hold = numOr(viewDeal().debt.holdMonths, 36);
    levers.push({key: 'hold', field: 'holdMonths', label: 'Hold', cur: hold, lo: 12, hi: 120, dir: 'both', step: 6, discrete: true, say: (v, c) => 'Hold ' + v + ' months, from ' + c});
    const rent = Number(f.annualRent) || 0;
    const share = (v) => (income ? ', ' + (v / income * 100).toFixed(1) + '% of the contract rent paid to Mack (' + (v < rent ? 'pay Mack more' : 'pay Mack less') + ')' : '');
    if (rent > 0) levers.push({key: 'rent', field: 'annualRent', label: income ? 'Rent to us, so the share paid to Mack' : 'Year one rent', cur: rent, lo: rent * 0.5, hi: rent * 2, dir: 'both', tol: 50, round: roundTo(100), say: (v, c) => 'Rent ' + gbp(v) + ' a year ' + (v > c ? 'or above' : 'or below') + PL.change(v, c) + share(v)});
    const run0 = Number(f.runningPct);
    if (run0 > 0) levers.push({key: 'opex', field: 'runningCostsPct', label: 'Running costs', cur: run0, lo: 0, dir: 'down', tol: 0.05, round: roundTo(0.5), say: (v) => 'Running costs ' + v.toFixed(1) + '% of rent or below, from ' + run0.toFixed(1) + '%'});
    const out = PL.solve(base.result.gates, levers, run);
    out.evidence = base.result.gates.filter((g) => g.status === 'amber').map((g) => ({n: g.n, name: (PLAIN[g.n] || [g.name])[0], need: NEED[g.n] || g.evidence}));
    return out;
  }
  function passHtml(result) {
    if (!result || !result.gates || !result.gates.some((g) => g.status === 'fail') || !window.PassLevers) return '';
    const key = JSON.stringify([deal, result.gates.map((g) => g.status)]);
    passShown = key;
    const h = passKey === key ? passOut : null;
    const line = (o) => '<li>' + esc(o.text) + (o.clearsAll ? ' <b class="pass-ok">clears every hurdle</b>' : '') + (o.breaks.length ? ' <b class="pass-brk">breaks hurdle ' + o.breaks.join(', ') + '</b>' : '') + '</li>';
    if (!h) return '<section class="bd-chart deal-pass"><h2>Why it fails and how to pass</h2><p class="foot">Works out, through the model, how far each lever has to move on its own for each failing hurdle to pass: price, loan rate, LTV, exit NIY, hold, rent and the share paid to Mack, and running costs.</p><button type="button" class="btn" id="deal-pass-run">Work out how it can pass</button></section>';
    const top = h.all.length ? '<h3>One move that clears every hurdle on the numbers</h3><ul>' + h.all.slice(0, 4).map((o) => '<li>' + esc(o.text) + '</li>').join('') + '</ul>'
      : h.pairs.length ? '<h3>No single move clears every hurdle. Two moves together do</h3><ul>' + h.pairs.map((x) => '<li>' + esc(x.first.text) + ', and ' + esc(x.second.text.charAt(0).toLowerCase() + x.second.text.slice(1)) + '</li>').join('') + '</ul>'
        : '<h3>No one or two moves tested here clear every hurdle</h3>';
    const each = h.gates.map((g) => '<div class="pass-g"><b>' + g.n + ' · ' + esc((PLAIN[g.n] || [g.name])[0]) + '</b><span>' + esc(g.value) + ' against ' + esc(g.threshold) + '</span>' + (g.options.length ? '<ul>' + g.options.slice(0, 4).map(line).join('') + '</ul>' : '<p class="foot">No single change tested here clears it.</p>') + '</div>').join('');
    const ev = h.evidence.length ? '<h3>Then evidence on file</h3><ul>' + h.evidence.map((e) => '<li><b>' + e.n + ' · ' + esc(e.name) + ':</b> ' + esc(e.need) + '</li>').join('') + '</ul>' : '';
    return '<section class="bd-chart deal-pass"><h2>Why it fails and how to pass</h2><p class="foot">Fails on hurdle ' + h.failing.join(', ') + '. Each move is worked through the model on its own, with everything else as it is now.</p>' + top + '<h3>Hurdle by hurdle</h3><div class="pass-grid">' + each + '</div>' + ev + '</section>';
  }
  // Count the hurdle settings that differ from the plan as loaded from gates.json.
  function hurdleChanges() {
    if (!originalHurdles) return 0;
    const now = hurdlesNow();
    let n = 0;
    Object.keys(Object.assign({}, originalHurdles, now)).forEach((key) => {
      const a = originalHurdles[key], b = now[key];
      if (a && b && typeof a === 'object') Object.keys(Object.assign({}, a, b)).forEach((k) => { if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) n += 1; });
      else if (JSON.stringify(a) !== JSON.stringify(b)) n += 1;
    });
    return n;
  }
  // What is on screen: which deal and scenario, where it came from, the unit mix, how the price is set, the exit
  // and the hurdle set. Shown on every tab so a figure can always be traced to the scenario it belongs to.
  function showingHtml(file, result, holdMonths, savedNow, teamNow) {
    if (!engaged || !deal) return '';
    const lf = result && !result.error ? (lastFigures || {}) : {};
    const gbp = (v) => '£' + Math.round(Number(v) || 0).toLocaleString('en-GB');
    const scenarios = catalogue && Array.isArray(catalogue.scenarios) ? catalogue.scenarios : [];
    const active = scenarios.find((x) => x.id === deal.activeScenario) || null;
    // Edited since the scenario was loaded: any input group differs from the scenario as published in the file.
    let edited = false;
    if (active) {
      const clean = mergeScenario(catalogue, active.id);
      // Keys the model fills in on first paint are not edits, so only the scenario's own keys are compared.
      const same = (a, b) => (a == null || a === '' ? '' : String(a)) === (b == null || b === '' ? '' : String(b));
      edited = ['portfolio', 'incomeHold', 'vacantPossession', 'costs', 'debt', 'assumptions'].some((g) => Object.keys(clean[g] || {}).some((k) => {
        // A price worked from the entry NIY is the model's output, not something typed.
        if (g === 'portfolio' && k === 'price' && (deal.portfolio || {}).priceBasis === 'yield') return false;
        return !same(clean[g][k], (deal[g] || {})[k]);
      }));
    }
    const from = teamNow ? 'Team deal' : savedNow ? 'Saved on this computer' : (catalogue && catalogue.id && EXAMPLES.some((x) => x.id === catalogue.id)) ? 'Example' : 'Typed here or opened from a file';
    const sch = file._schedule;
    const rows = Array.isArray(deal.schedule) ? deal.schedule.filter((r) => r && String(r.label || '').trim()) : [];
    const homesIn = rows.filter((r) => r.on !== false).length;
    const mix = sch && rows.length ? sch.units + ' home' + (sch.units === 1 ? '' : 's') + ' (' + homesIn + ' of ' + rows.length + ' schedule rows in)' : numOr(file.portfolio.homes, 1) + ' home' + (Number(file.portfolio.homes) === 1 ? '' : 's');
    const price = lf.price > 0 ? lf.price : Number(file.portfolio.price) || 0;
    let priceText;
    if (pricedFromYield && entryYield != null) priceText = 'Entry NIY ' + entryYield.toFixed(2) + '%, giving ' + gbp(price);
    else if (sch && file.portfolio.schedulePrice !== 'whole') priceText = 'Sum of the schedule, ' + gbp(price);
    else priceText = price > 0 ? 'Typed, ' + gbp(price) : 'Not set';
    const exitNiy = typeof UW !== 'undefined' && UW.state && Number(UW.state.exitYield) > 0 ? Number(UW.state.exitYield) : null;
    const exitText = file.portfolio.route === 'vacant' ? 'Sell vacant at ' + gbp(file.vacantPossession.value) : (exitNiy == null ? 'Not set' : exitNiy.toFixed(2) + '% NIY' + (exitSameAsEntry ? ', same as entry' : ''));
    const changes = hurdleChanges();
    const giltOwn = originalAnchors && Number(file.assumptions.giltPct) > 0 && Math.abs(Number(file.assumptions.giltPct) / 100 - originalAnchors.gilt) > 1e-9;
    const debtOwn = originalAnchors && Number(file.assumptions.testDebtRatePct) > 0 && Math.abs(Number(file.assumptions.testDebtRatePct) / 100 - originalAnchors.debtCost) > 1e-9;
    const hurdleText = changes || giltOwn || debtOwn
      ? 'Changed from the plan: ' + [changes ? changes + ' setting' + (changes === 1 ? '' : 's') : '', giltOwn ? 'gilt ' + Number(file.assumptions.giltPct).toFixed(2) + '%' : '', debtOwn ? 'test rate ' + Number(file.assumptions.testDebtRatePct).toFixed(2) + '%' : ''].filter(Boolean).join(', ')
      : 'The plan' + (config && config.updated ? ', gates.json ' + config.updated : '');
    const item = (k, v, cls) => '<div class="dsh-i' + (cls ? ' ' + cls : '') + '"><span>' + esc(k) + '</span><b>' + esc(v) + '</b></div>';
    const picker = scenarios.length > 1 ? '<div class="dsh-scn" role="group" aria-label="Scenario">' + scenarios.map((x) => '<button type="button" data-deal-scenario="' + esc(x.id) + '" class="' + (active && active.id === x.id ? 'on' : '') + '"' + (active && active.id === x.id ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + esc(x.name || x.id) + '</button>').join('') + '</div>' : '';
    return '<section class="deal-showing" id="deal-showing" aria-label="What is on screen">'
      + '<div class="dsh-head"><span class="dsh-k">Showing</span><b class="dsh-t">' + esc(deal.title || (catalogue && catalogue.title) || 'Untitled deal') + '</b>'
      + (active ? '<span class="dsh-s">Scenario: ' + esc(active.name || active.id) + '</span>' : '')
      + (edited ? '<span class="dsh-e">Edited since loaded</span>' : '') + '<span class="dsh-f">' + esc(from) + '</span></div>'
      + '<div class="dsh-grid">' + item('Homes', mix) + item('Price set by', priceText) + item('All-in cost', lf.allIn > 0 ? gbp(lf.allIn) : 'Not run yet')
      + item('Exit', exitText) + item('Hold', numOr(holdMonths, 36) + ' months') + item('Hurdles', hurdleText, changes || giltOwn || debtOwn ? 'warn' : '') + '</div>'
      + picker + '</section>';
  }
  function html(result) {
    const anchors = config.anchors;
    const state = typeof UW !== 'undefined' && UW.state ? UW.state : {};
    const file = viewDeal();
    const sch = file && file._schedule;
    const schWhole = !!(sch && file.portfolio.schedulePrice === 'whole');
    LOCKED = new Set(sch ? ['deal-homes', 'deal-rent', 'deal-opex-gbp', 'deal-capex'].concat(schWhole ? [] : ['deal-price', 'deal-entry-yield']).concat(sch.firstRentMonths != null ? ['deal-void-months'] : []).concat(sch.vp != null ? ['deal-vp'] : []) : []);
    FIELD_NOTE = sch ? {'deal-opex': 'Used for homes in the schedule with no costs % of their own. All in, running costs are ' + (sch.costsPct == null ? 'not set yet' : sch.costsPct.toFixed(1) + '% of rent, £' + Math.round(sch.costsGbp).toLocaleString('en-GB') + ' a year') + '.'} : {};
    const lhaOn = engaged && rentFromLha(file);
    const directOn = engaged && isDirect(file);
    const money = (v) => '£' + Math.round(Number(v) || 0).toLocaleString('en-GB');
    if (lhaOn) {
      LOCKED.add('deal-rent');
      FIELD_NOTE['deal-rent'] = 'Set from LHA rates in ' + esc(file._area || 'the area chosen') + (lhaRent != null ? ': ' + money(file.portfolio.annualRent) + ' a year' + (Math.abs(Number(file.portfolio.annualRent) - lhaRent) > 1 ? ' (' + money(lhaRent) + ' LHA for the homes, plus the typed rent of rows that are not homes, such as a car park)' : '') + '.' : ': no rate found, so there is no rent. Choose the area below.');
    }
    const schContract = sch && sch.contract != null;
    if (directOn) FIELD_NOTE['gate-income'] = 'Not needed for a direct let: there is no operator, so hurdle 13 does not apply.';
    else if (schContract) { LOCKED.add('gate-income'); FIELD_NOTE['gate-income'] = 'From the contract rent column in the property schedule' + (sch.contractMissing ? ' (' + sch.contractMissing + ' home' + (sch.contractMissing === 1 ? '' : 's') + ' have none)' : '') + '.'; }
    const ref = lhaOn ? lhaRef(file) : null;
    const refs = (typeof UW !== 'undefined' && UW.refs) || [];
    const lhaFields = lhaOn
      ? (refs.length ? pick('deal-lha-area', 'LHA area', file._area || lhaAreaName(file), refs.map((r) => [r.name, r.name]), ref ? 'A month: 1 bed ' + money(ref['1']) + ', 2 bed ' + money(ref['2']) + ', 3 bed ' + money(ref['3']) + ', 4 bed ' + money(ref['4']) + '; a room in a shared home ' + money(ref.SAR) + '. The allowance stops at 4 bedrooms.' : 'Choose the broad rental market area the homes are in.') : '<p class="bd-src">The LHA rates are still loading.</p>')
        + pick('deal-lha-basis', 'LHA for each home', file.portfolio.lhaBasis || 'auto', LHA_BASIS, 'A home with 5 or more rooms is usually let room by room, at the shared room rate for each room.')
        + field('deal-beds', 'Bedrooms in each home', numOr(file.portfolio.defaultBeds, 3), sch ? 'Used for homes with no bedrooms in the schedule' + (sch.bedsDefaulted ? ' (' + sch.bedsDefaulted + ' of them)' : '') + '.' : 'Every home is taken to have this many bedrooms. Use the property schedule to set each home.')
      : '';
    const dl = directOf(file);
    const dlSet = (file && file.directLet) || {};
    const directFields = directOn
      ? field('deal-dl-mgmt', 'Management, % of rent', dl.mgmtPct, 'Letting and managing the homes ourselves, or an agent to do it.', dlSet.mgmtPct == null || dlSet.mgmtPct === '')
        + field('deal-dl-maint', 'Maintenance, % of rent', dl.maintPct, 'Day-to-day repairs as a share of rent, if you budget them that way. 0 when they are in the £ a home below.', dlSet.maintPct == null || dlSet.maintPct === '')
        + field('deal-dl-voids', 'Voids, % of rent', dl.voidsPct, 'Rent lost between tenants. A home in the schedule with its own voids % uses that instead.', dlSet.voidsPct == null || dlSet.voidsPct === '')
        + field('deal-dl-bad', 'Bad debt, % of rent', dl.badDebtPct, 'Rent that is not paid.', dlSet.badDebtPct == null || dlSet.badDebtPct === '')
        + field('deal-dl-repairs', 'Repairs and compliance, £ a home a year', dl.perHomeGbp, 'Repairs, gas and electrical safety, licences and insurance, for each home.', dlSet.perHomeGbp == null || dlSet.perHomeGbp === '')
        + '<p class="bd-src">Running costs in all: ' + money(file._directCosts) + ' a year' + (Number(file.portfolio.annualRent) > 0 ? ', ' + (100 * (file._directCosts || 0) / Number(file.portfolio.annualRent)).toFixed(1) + '% of the rent' : '') + '.' + (sch ? ' A home in the schedule with its own costs % uses that in place of management, maintenance and bad debt.' : '') + '</p>'
      : '';
    const rent = engaged ? file.portfolio.annualRent : (state.rows && state.rows[0] ? state.rows[0].annualRent : '');
    const lease = engaged ? (isDirect(file) ? 'Direct let' : 'Lease to Mack') + (rentFromLha(file) ? ', LHA rates' : '') : 'Lease to Mack';
    const holdMonths = engaged ? file.debt.holdMonths : Math.round((Number(state.holdYears) || anchors.holdYears || 3) * 12);
    const flow = '<ol class="deal-flow"><li><b>1</b> Inputs</li><li><b>2</b> Hurdles</li><li><b>3</b> Verdict</li></ol><p class="deal-help">Fill the inputs, read the 14 hurdles, then read the verdict. A pass means every hurdle is clear. One fail stops the deal.</p>';
    const exampleOptions = '<option value="">No example</option>' + EXAMPLES.map((item) => '<option value="' + item.id + '"' + (catalogue && catalogue.id === item.id ? ' selected' : '') + '>' + esc(item.title) + '</option>').join('');
    const breakNote = engaged && numOr(file.incomeHold.leaseBreakMonths, 0) > 0 ? '<p class="bd-src">Lease break is ' + esc(file.incomeHold.leaseBreakMonths) + ' months. Hurdle 14 needs at least 7 years with no break. Tick it only when the paper shows that.</p>' : '';
    const step1 = '<section class="bd-chart deal-step"><p class="bd-kicker">Step 1</p><h2>Inputs</h2><p class="bd-src">Type the portfolio here, or load a deal file. A grey Default tag is a starting figure, and you can change it.</p><div class="deal-groups">'
      + '<div><h3>The portfolio</h3>'
      + field('deal-homes', 'Number of homes', file.portfolio.homes, 'How many homes are in this purchase.')
      + (sch ? pick('deal-sch-price', 'Purchase price', schWhole ? 'whole' : 'sum', [['sum', 'The sum of the homes\' prices'], ['whole', 'One price for the whole portfolio']], schWhole ? 'Type the price below, or set it by an entry NIY. The prices in the schedule are not added up. Their sum is ' + money(sch.price) + '.' : 'The total of the price column in the schedule. Choose one price for the whole portfolio to type an offer instead.') : '')
      + ((!sch || schWhole) ? choice('deal-price-basis', 'Set the price by', file.portfolio.priceBasis === 'yield' ? 'An entry NIY' : 'A price in £', ['A price in £', 'An entry NIY'], 'An entry NIY works the price back from NOI, the rent after voids and running costs: NOI ÷ NIY, less buyer\'s costs. The house NIY is 6%, in and out.') : '')
      + (file.portfolio.priceBasis === 'yield' ? field('deal-entry-yield', 'Entry NIY, %', file.portfolio.entryYieldPct, 'Net initial yield you buy at: NOI ÷ (price plus buyer\'s costs). Never on gross rent. The price below is worked out from it.') : '')
      + field('deal-price', 'Total purchase price, £', engaged ? file.portfolio.price : state.price, file.portfolio.priceBasis === 'yield' ? 'Worked out from the entry NIY once the rent and running costs are in. Switch to a price in £ to type one.' : 'What you pay for all the homes. 0 means you have not set a price yet.')
      + field('deal-rent', 'Total year one rent, £', rent, 'Rent for the whole portfolio in the first year. Use the rent after the management fee if you choose net below.')
      + choice('deal-rent-basis', 'Rent basis', file.portfolio.rentBasis === 'net' ? 'Net of management' : 'Gross', ['Gross', 'Net of management'], 'Net means the rent you typed is already after the management fee.')
      + pick('deal-occupier', 'Who collects the rent', engaged && isDirect(file) ? 'Direct let' : 'Mack Living', OCCUPIERS, engaged && isDirect(file) ? 'We are the landlord and collect the rent from the tenants, so we carry management, voids, bad debt and repairs. Set them under The rent and the loan.' : 'We lease the homes to Mack Living. The council or provider pays Mack the contract rent, and Mack pays us the rent here. Hurdle 13 tests that Mack keeps enough of the contract rent.')
      + pick('deal-rent-source', 'Rent comes from', engaged && rentFromLha(file) ? 'lha' : 'typed', RENT_FROM, engaged && isDirect(file) ? 'What the tenants pay: the rent typed, or the LHA rate for each home.' : 'What Mack pays us: the rent typed, or the LHA rate for each home.')
      + lhaFields
      + choice('deal-route', 'How you exit', file.portfolio.route === 'vacant' ? 'Sell vacant' : 'Sell occupied, with the income', ['Sell occupied, with the income', 'Sell vacant'], 'The standard exit is a sale of the building occupied, with its income. Sell vacant uses a vacant possession price instead.')
      + '</div><div><h3>What you pay</h3>'
      + field('deal-fees', 'Purchase costs, %', engaged ? file.costs.purchaseCostsPct : state.acqCostsPct, 'Legal and agent costs, as a share of the price. Stamp duty is worked out from the price. You do not type it.', true)
      + field('deal-laurito-acq', 'Laurito fee on purchase, %', file.costs.lauritoAcquisitionPct, 'Laurito acquisition fee, as a share of the price. Added to the purchase costs.')
      + field('deal-laurito-annual', 'Laurito fee each year, % of all-in cost', file.costs.lauritoAnnualPct, 'Charged every year on the all-in cost. It is added to running costs.')
      + field('deal-laurito-disposal', 'Laurito fee on sale, %', file.costs.lauritoDisposalPct, 'Laurito disposal fee, as a share of the sale price. Added to the sale costs.')
      + field('deal-sale-costs', 'Sale costs, %', engaged ? file.costs.saleCostsPct : state.saleCostsPct, 'Other costs of selling, as a share of the sale price.', true)
      + field('deal-capex', 'Handback or works, £', engaged ? file.costs.handbackCapex : state.capex, 'Money for handback or works. 0 means none.')
      + '</div><div><h3>The rent and the loan</h3>'
      + (directOn ? directFields : (sch ? '' : choice('deal-opex-basis', 'Running costs as', engaged && file.costs.runningCostsBasis === 'gbp' ? '£ a year' : '% of rent', ['% of rent', '£ a year'], 'Type running costs as a share of rent, or as pounds a year for the whole portfolio.'))
      + (engaged && file.costs.runningCostsBasis === 'gbp'
        && !sch ? field('deal-opex-gbp', 'Running costs, £ a year', file.costs.runningCostsGbp, 'Bills, management and repairs for all the homes, per year.' + (Number(rent) > 0 && file.costs.runningCostsGbp !== '' ? ' That is ' + (Number(file.costs.runningCostsGbp) / Number(rent) * 100).toFixed(1) + '% of the rent.' : ''))
        : field('deal-opex', 'Running costs, % of rent', engaged ? file.costs.runningCostsPct : state.opexMargin, 'Bills, management and repairs, as a share of rent. The hurdles will not run until you fill this.')))
      + field('deal-void-months', 'Holding void, months', file.costs.holdingVoidMonths, 'Months with no rent while you hold. Used on the income route.')
      + field('deal-ltv', 'Loan, % of price', engaged ? file.debt.ltvPct : state.ltv, 'How much of the price is borrowed. This is sometimes called LTV.', true)
      + field('deal-loan-fee', 'Loan arrangement fee, %', file.debt.feePct === '' || file.debt.feePct == null ? (state.debtFee == null ? '' : state.debtFee) : file.debt.feePct, 'Charged on the loan when it is drawn.', file.debt.feePct === '' || file.debt.feePct == null)
      + field('deal-interest', 'Interest rate, %', engaged ? file.debt.debtRatePct : state.interest, 'The yearly interest you expect to pay on this loan.', true)
      + field('deal-hold-months', 'Hold, months', holdMonths, 'How long you keep the homes. 15 means fifteen months. 36 is the three year starting point.', true)
      + field('deal-completion', 'Completion month', engaged ? file.assumptions.completionMonth : state.completionMonth, '0 means you complete now and rent can start at once. The full model starts at 18 months until you change this.')
      + '</div><div><h3>Exit and breaks</h3>'
      + (engaged ? choice('deal-exit-basis', 'Exit NIY', file.assumptions.exitYieldBasis === 'entry' ? 'Same as the entry NIY' : 'The NIY below', ['The NIY below', 'Same as the entry NIY'], 'The house exit NIY is 6%: the homes are sold occupied, with their income. Same as the entry NIY sells at whatever NIY you bought at.') : '')
      + field('gate-exit', 'Exit NIY, %', engaged ? (exitSameAsEntry && entryYield != null ? Math.round(entryYield * 100) / 100 : file.assumptions.exitYieldPct) : anchors.exitYield * 100, engaged && exitSameAsEntry ? 'Set to the entry NIY. Type a figure here to use your own.' : 'The net initial yield a buyer pays: sale price = NOI at exit ÷ NIY, less buyer\'s costs. Never on gross rent. A higher number means a lower price.', true)
      + (engaged ? field('deal-buyer-costs', 'Buyer\'s costs, %', file.assumptions.purchaserCostsPct === '' || file.assumptions.purchaserCostsPct == null ? (housePurchaser == null ? Number(state.exitPurchaserPct) || 0 : housePurchaser) : file.assumptions.purchaserCostsPct, 'Stamp duty and fees a buyer pays on top of the price. NIY is NOI ÷ (price plus these costs), so the same allowance is used at entry and at exit.', file.assumptions.purchaserCostsPct === '' || file.assumptions.purchaserCostsPct == null) : '')
      + field('deal-rent-growth', 'Rent growth, % a year', numOr(file.assumptions.rentGrowthPct, Number(state.rentGrowth) || 0), 'How much the rent rises each year. 0 holds it flat, the cautious starting point.', file.assumptions.rentGrowthPct === '' || file.assumptions.rentGrowthPct == null)
      + field('deal-down-exit', 'Worse case exit NIY, %', file.assumptions.downsideExitYieldPct, 'Leave blank to use the standard test, which is 0.5 points higher than the exit NIY.')
      + field('deal-down-rent', 'Worse case rent cut, %', file.assumptions.downsideRentCutPct, 'Leave blank to use the standard test, which cuts rent by 10%.')
      + field('deal-break', 'Lease break, months', file.incomeHold.leaseBreakMonths, 'Months until a break. Hurdle 14 needs 7 years with no break. This does not by itself tick that hurdle.')
      + field('deal-landlord-notice', 'Landlord break notice, months', file.incomeHold.landlordBreakNoticeMonths, 'Notice the landlord must give. Recorded on the deal file.')
      + field('deal-operator-notice', 'Operator break notice, months', file.incomeHold.operatorBreakNoticeMonths, 'Notice the operator must give. Recorded on the deal file.')
      + (file.portfolio.route === 'vacant' ? '</div><div><h3>Sell vacant</h3>'
      + field('deal-vp', 'Vacant possession value, £', file.vacantPossession.value, 'Used only when the exit is Sell vacant. The exit NIY is set so the model matches this price.')
      + field('deal-sale-month', 'Sale month', file.vacantPossession.saleMonth, 'The month you sell, counting from completion.')
      + field('deal-rent-months', 'Months of rent before sale', file.vacantPossession.rentMonthsBeforeSale, 'How many months of rent you collect before the vacant sale.')
      + field('deal-vp-void', 'Void months before sale', file.vacantPossession.voidMonths, 'Empty months on the vacant sale route.') : '')
      + '</div><div><h3>The test settings</h3>'
      + field('gate-gilt', 'Government bond yield, %', engaged ? file.assumptions.giltPct : anchors.gilt * 100, 'The starting point for the return hurdles. A gilt is a UK government bond.', true)
      + field('gate-debt', 'Test interest rate, %', engaged ? file.assumptions.testDebtRatePct : anchors.debtCost * 100, 'The hurdles use this rate. It is separate from the interest on this loan.', true)
      + field('gate-income', 'Contract rent paid to Mack, £ a year', directOn ? '' : contractIncome(), 'What the council or provider pays Mack for these homes. Leave blank if it is not on file. A blank is not a pass.')
      + field('gate-cheque', 'Most you can invest, £', cheque, 'Leave blank if this has not been set.')
      + '</div></div></section>';
    // FAIL only when a hurdle fails on the numbers. When everything left is paperwork, say so: the numbers clear, but
    // it is still not a pass until the evidence is on file.
    const numericFail = !!(result && result.gates && result.gates.some((g) => g.status === 'fail'));
    const verdictWord = result && result.verdict ? (result.verdict === 'PASS' ? 'PASS' : (numericFail ? 'FAIL' : 'NEEDS EVIDENCE')) : 'Not ready';
    const tone = verdictWord === 'PASS' ? 'pass' : (verdictWord === 'FAIL' ? 'fail' : 'wait');
    // A price worked from the entry NIY lives in the model, not in the saved file, which can hold an old typed price.
    const priceShown = engaged ? (pricedFromYield && Number(state.price) > 0 ? state.price : file.portfolio.price) : state.price;
    const loanShown = engaged ? file.debt.ltvPct : state.ltv;
    const gbp = (v) => '£' + Math.round(Number(v) || 0).toLocaleString('en-GB');
    const pc = (v) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
    const fig = (label, value, sub) => '<div class="bd-tile"><span>' + esc(label) + '</span><b>' + esc(value) + '</b>' + (sub ? '<span>' + esc(sub) + '</span>' : '') + '</div>';
    const lf = lastFigures || {};
    const cleared = result && result.gates ? result.gates.filter((g) => g.status === 'pass').length : null;
    const figs = result && !result.error ? '<div class="bd-kpis deal-figs">' + fig('Hurdles cleared', cleared == null ? '—' : cleared + ' of 14')
      + fig('Entry / exit NIY', (entryYield == null ? '—' : entryYield.toFixed(1) + '%') + ' / ' + (typeof UW !== 'undefined' && UW.state && Number(UW.state.exitYield) > 0 ? Number(UW.state.exitYield).toFixed(1) + '%' : '—'), pricedFromYield ? 'price set by the entry NIY' : 'entry is at the price typed') + fig('Yield on cost', pc(lf.yoc)) + fig('Return before the loan', pc(lf.unlevered), 'unlevered IRR') + fig('Return after the loan', pc(lf.levered), 'levered IRR')
      + fig('Equity multiple', lf.multiple == null ? '—' : Number(lf.multiple).toFixed(2) + 'x') + fig('Interest cover', lf.dscr == null ? '—' : Number(lf.dscr).toFixed(2) + 'x')
      + '</div>' : '';
    // The working behind both yields, so it is plain that each one capitalises NOI and not gross rent.
    const exitNiy = typeof UW !== 'undefined' && UW.state ? Number(UW.state.exitYield) : null;
    const costsText = lf.purchaserPct > 0 ? ' ÷ ' + (1 + lf.purchaserPct / 100).toFixed(3) + ' buyer\'s costs' : '';
    const niyWork = result && !result.error && entryYield != null && lf.noi > 0 && lf.exitNoi > 0 && exitNiy > 0
      ? '<details class="bd-fold deal-niy"><summary>How the entry and exit yields are worked</summary><p class="foot"><b>Entry:</b> NOI ' + gbp(lf.noi) + ' ÷ ' + entryYield.toFixed(2) + '% NIY' + costsText + ' = price ' + gbp(lf.price)
        + '. <b>Exit:</b> NOI ' + gbp(lf.exitNoi) + ' ÷ ' + exitNiy.toFixed(2) + '% NIY' + costsText + ' = sale price ' + gbp(lf.exitValue)
        + '. NOI is the rent after voids and running costs. Neither yield is on gross rent.</p></details>' : '';
    const open = result && result.gates ? result.gates.filter((g) => g.status === 'amber') : [];
    const needs = open.length ? '<div class="deal-needs"><b>To close the ' + open.length + ' "Needs evidence" hurdle' + (open.length === 1 ? '' : 's') + ', we need:</b><ul>' + open.map((g) => '<li><b>' + g.n + ' · ' + esc((PLAIN[g.n] || [g.name])[0]) + ':</b> ' + esc((g.n === 14 && engaged && deal && isDirect(deal) ? g.evidence : NEED[g.n]) || g.evidence || 'Evidence on file.') + '</li>').join('') + '</ul><p class="foot">Needs evidence is not a pass. A hurdle marked Fail fails on the numbers and needs a lower price or more rent, not paperwork.</p></div>' : '';
    const verdictBlock = '<section class="bd-chart deal-step" id="deal-verdict"><p class="bd-kicker">Verdict</p><h2>Does this deal clear?</h2><b class="verdict-badge lg ' + tone + '">' + esc(verdictWord) + '</b>' + figs + niyWork + '<p class="deal-next">' + esc(nextStep(result)) + '</p>' + needs + rentsHtml() + '<div class="deal-strip"><span>Price ' + gbp(priceShown) + '</span><span>Rent ' + gbp(rent) + ' a year</span><span>' + esc(lease) + '</span><span>Loan ' + esc(loanShown || 0) + '%</span></div></section>';
    // ---------- one bar, three tabs: the same layout as the Development model ----------
    const ready = !!(result && !result.error);
    const tabBtn = (id, label) => '<button type="button" data-deal-tab="' + id + '" class="' + (dealTab === id ? 'on' : '') + '">' + label + '</button>';
    const saved = library();
    const savedNow = engaged && deal && deal.title && saved.some((item) => item.name === deal.title) ? deal.title : '';
    teamCheck();
    const teamNow = team.list && engaged && deal && deal.title && team.list.some((item) => item.name === deal.title) ? deal.title : '';
    const teamMenu = !team.on ? '' : '<hr>'
      + (team.list ? '<div class="deal-team"><b>Team deals (' + team.list.length + ')</b>' + (team.list.length ? '<div class="deal-team-list">' + team.list.map((item) => '<button type="button" class="deal-team-item' + (teamNow === item.name ? ' on' : '') + '" data-team-open="' + esc(item.name) + '" title="' + esc(item.name) + '"><span>' + esc(item.name) + '</span>' + (item.savedBy || item.savedAt ? '<small>' + esc([item.savedBy, item.savedAt].filter(Boolean).join(', ')) + (teamNow === item.name ? ' · open now' : '') + '</small>' : '') + '</button>').join('') + '</div>' : '<span class="foot">None saved yet</span>') + '</div>'
        : '<button type="button" id="deal-team-show">Show team deals</button>')
      + (teamNow ? '<button type="button" id="deal-team-drop">Remove from team deals</button>' : '');
    const title = engaged && deal && deal.title ? deal.title : (catalogue && catalogue.title ? catalogue.title : (engaged ? 'Your deal' : 'Test a deal'));
    try { if (/^#deal/.test(String(location.hash)) && engaged) document.title = title + ' · Model · Laurito Capital'; } catch (error) { /* no document */ }
    const subtitle = engaged ? 'Results for the figures in Inputs' : 'Buy and lease existing homes';
    const bar2 = '<div class="dv-top deal-top"><div class="dv-title"><b>' + esc(title) + '</b><span class="foot">' + esc(subtitle) + '</span></div>'
      + '<div class="dv-seg dv-tabs" role="tablist">' + tabBtn('hurdles', 'Hurdles') + tabBtn('inputs', 'Inputs') + tabBtn('summary', 'Summary') + tabBtn('compare', 'Compare') + '</div><span class="spacer"></span>'
      + (engaged ? '<button type="button" id="deal-quick-save" class="btn" title="Saves this deal under its name so you can open it again from File.">Save deal</button>' : '')
      + '<details class="dv-menu"><summary class="btn sec">File ▾</summary><div class="dv-menubody">'
      + '<label class="deal-ex">Example<select id="deal-example">' + exampleOptions + '</select></label>'
      + '<label class="deal-ex">Saved on this computer<select id="deal-saved"><option value="">' + (saved.length ? 'Choose a saved deal' : 'None saved yet') + '</option>' + saved.map((item) => '<option value="' + esc(item.name) + '"' + (savedNow === item.name ? ' selected' : '') + '>' + esc(item.name) + ' (' + esc([item.by, item.savedAt].filter(Boolean).join(', ')) + ')</option>').join('') + '</select></label>'
      + '<button type="button" id="deal-keep">Save with a new name</button>' + (savedNow ? '<button type="button" id="deal-drop">Remove from saved</button>' : '')
      + teamMenu
      + (who() ? '<button type="button" id="deal-who">Saving as ' + esc(who()) + ': change</button>' : '')
      + '<hr><button type="button" id="deal-load">Open a deal file</button><button type="button" id="deal-save">Download the deal file</button><button type="button" id="deal-clear">Start blank</button>'
      + (engaged ? '<hr><button type="button" id="deal-note">Export results (dashboard)</button><button type="button" id="deal-xlsx">Export model (Excel)</button>' : '')
      + '</div></details><input id="deal-file" type="file" accept="application/json,.json" hidden></div>'
      + '<p class="foot deal-msg"><span id="deal-export-msg"></span>' + (fileMessage ? esc(fileMessage) : '') + '</p>';
    const strip = '<div class="deal-strip"><span>Price ' + gbp(priceShown) + '</span><span>Rent ' + gbp(rent) + ' a year</span><span>' + esc(lease) + '</span><span>Loan ' + esc(loanShown || 0) + '%</span></div>';
    let pane = '';
    if (dealTab === 'compare') {
      pane = compareHtml();
    } else if (dealTab === 'inputs') {
      pane = scheduleHtml(file) + step1.replace('<p class="bd-kicker">Step 1</p><h2>Inputs</h2><p class="bd-src">Type the portfolio here, or load a deal file. A grey Default tag is a starting figure, and you can change it.</p>', '<h2>Inputs</h2><p class="foot">A grey Default tag is a starting figure; change any of them. The verdict updates when you leave a box.</p>');
    } else if (dealTab === 'hurdles') {
      if (!ready) pane = hurdleSettingsHtml(file) + '<section class="bd-chart"><h2>Results</h2><p>The 14 hurdles run once the purchase price, the year one rent and the running costs are filled in. <button type="button" class="btn sec" data-deal-tab="inputs">Go to Inputs</button></p></section>';
      else {
        const tight = PLAIN[result.binding.n] ? PLAIN[result.binding.n][0] : result.binding.name;
        const tiles = [['Cleared', result.cleared + ' of 14'], ['Tightest hurdle', result.binding.n + ' ' + tight], ['Worse case', result.downside === 'PASS' ? 'Holds' : 'Fails']];
        const groupPlain = {return: ['Does it make enough?', 'Return hurdles'], debt: ['Can the loan be carried?', 'Loan hurdles'], risk: ['What if it gets worse?', 'Risk hurdles']};
        const charts = result.groups.map(([id, label, nums]) => {
          const rows = result.gates.filter((gate) => nums.indexOf(gate.n) >= 0);
          const names = groupPlain[id] || [label, label];
          return '<article class="bd-chart"><h2 title="' + esc(names[1]) + '">' + esc(names[0]) + '</h2>' + rows.map(bar).join('') + '</article>';
        }).join('');
        const drill = open && result.gates.find((gate) => gate.n === open);
        const ticks = [
          ['headOp', 'Sub-operator: Mack is paid by a head operator, not out of our rent (hurdle 13 not applicable)'],
          ['term', 'Direct let: the valuation basis for selling with the tenants in place is on file (hurdle 14)'],
          ['cashOut', 'The investment committee has approved a loan above 80% of the full cost (hurdle 8)']
        ].filter(([id]) => id !== 'term' || (engaged && deal && isDirect(deal))).map(([id, label]) => '<label class="gn-check"><input type="checkbox" data-ev="' + id + '"' + (evidence[id] ? ' checked' : '') + '> ' + label + '</label>').join('');
        const plainD = drill ? (PLAIN[drill.n] || [drill.name, drill.name]) : null;
        pane = hurdleSettingsHtml(file) + '<div class="deal-hurdles-head"><h2>Results: the 14 hurdles</h2></div>'
          + '<p class="foot">All 14 must pass; one fail stops the deal. Click a hurdle to see why.</p>' + breakNote
          + '<div class="bd-kpis">' + tiles.map((row) => '<div class="bd-tile"><span>' + esc(row[0]) + '</span><b>' + esc(row[1]) + '</b></div>').join('') + '</div>'
          + passHtml(result)
          + (drill ? '<section class="bd-drill bd-chart"><p class="bd-kicker">Hurdle ' + drill.n + '</p><button type="button" class="btn sec" id="gate-back">Back to the hurdles</button><h2>' + esc(plainD[0]) + '</h2><p>' + esc(drill.valueText) + ' against ' + esc(drill.thresholdText) + '</p><p>' + esc(drill.calc) + '</p></section>' : '')
          + '<div class="bd-charts">' + charts + '</div>'
          + (result.limits && result.limits.length ? '<div class="bd-chart"><h2>Other plan limits (not gates)</h2><div class="scroll"><table><thead><tr><th>Limit</th><th>This deal</th><th>Limit</th><th>Status</th></tr></thead><tbody>' + result.limits.map((row) => '<tr><td>' + esc(row.name) + '</td><td>' + esc(row.value) + '</td><td>' + esc(row.limit) + '</td><td>' + esc(row.status === 'within' ? 'Within' : row.status === 'outside' ? 'Outside' : 'Not set') + '</td></tr>').join('') + '</tbody></table></div></div>' : '')
          + '<div class="bd-chart"><h2>Tick these when the paper is on file</h2>' + ticks + '</div>'
          + screenHtml(result)
          + '<details class="bd-fold"><summary>Official hurdle names</summary><div class="scroll"><table><thead><tr><th>Hurdle</th><th>Status</th><th>Value</th><th>Test</th></tr></thead><tbody>'
          + result.gates.map((gate) => '<tr><td>' + gate.n + ' ' + esc(gate.name) + '</td><td>' + gate.status + '</td><td>' + esc(gate.valueText) + '</td><td>' + esc(gate.thresholdText) + '</td></tr>').join('')
          + '</tbody></table></div></details>';
      }
    } else if (!ready) {
      // Summary before anything is filled: say what is needed and ask for the three figures right here.
      pane = '<section class="bd-chart deal-start"><h2>Start with three figures</h2><p class="foot">Or choose an example or open a deal file from <b>File</b>. Everything else starts from a sensible default you can change in Inputs.</p><div class="deal-groups deal-quick">'
        + field('deal-price', 'Total purchase price, £', engaged ? file.portfolio.price : state.price, 'What you pay for all the homes.')
        + field('deal-rent', 'Total year one rent, £', rent, 'Rent for the whole portfolio in the first year.')
        + (engaged && file.costs.runningCostsBasis === 'gbp'
          ? field('deal-opex-gbp', 'Running costs, £ a year', file.costs.runningCostsGbp, 'Bills, management and repairs for all the homes.')
          : field('deal-opex', 'Running costs, % of rent', engaged ? file.costs.runningCostsPct : state.opexMargin, 'Bills, management and repairs, as a share of rent. Prefer pounds? Switch in Inputs.'))
        + '</div></section>';
    } else {
      const worseLine = engaged && (file.assumptions.downsideExitYieldPct !== '' || file.assumptions.downsideRentCutPct !== '') ? 'The worse case uses the exit NIY and the rent cut you typed.' : 'The worse case is an exit NIY 0.5 points higher and rent 10% lower.';
      const pull = pullReady();
      pane = pullBandHtml(result, verdictWord, tone, pull) + (pull ? pullHtml(result, pull) : figs)
        + '<div class="deal-rest" id="deal-rest">' + niyWork + strip + needs + storyHtml(lease) + sensitivityHtml(lf.exitSens) + gridHtml() + yearsHtml(lf.years) + rentsHtml()
        + '<article class="bd-chart"><h2>Why</h2><ul class="bd-take"><li>' + esc(G.takeaway(result)) + '</li><li>' + esc(worseLine) + '</li></ul><button type="button" class="btn sec" data-deal-tab="hurdles">See the 14 hurdles</button></article></div>';
    }
    return '<div class="bd deal-v2">' + bar2 + showingHtml(file, result, holdMonths, savedNow, teamNow) + '<div class="deal-pane">' + pane + '</div></div>';
  }
  let dealTab = 'summary';
  try { dealTab = localStorage.getItem('ed_deal_tab') || 'summary'; } catch (error) { /* private mode */ }
  function remember() {
    if (!engaged || !deal) return;
    try { localStorage.setItem(FILEKEY, JSON.stringify({catalogue: catalogue, activeScenario: deal.activeScenario || '', deal: deal})); } catch (error) { /* private mode */ }
  }
  // ---------- Compare: saved deals side by side ----------
  // Each picked deal is run through the same model and hurdles as the deal on screen (the hurdle settings in use
  // now, so the columns are like for like), one at a time, and the deal on screen is put back afterwards.
  const cmp = {picked: [], cols: null, busy: false, msg: ''};
  const CMP_MAX = 4;
  function cmpChoices() {
    const out = [];
    (team.list || []).forEach((item) => out.push({key: 'team:' + item.name, name: item.name, where: 'Team', by: [item.savedBy, item.savedAt].filter(Boolean).join(', ')}));
    library().forEach((item) => { if (!out.some((o) => o.name === item.name)) out.push({key: 'local:' + item.name, name: item.name, where: 'This computer', by: [item.by, item.savedAt].filter(Boolean).join(', ')}); });
    return out;
  }
  function cmpNoFail(out) { return !!(out && out.result && out.result.gates && !out.result.gates.some((g) => g.status === 'fail')); }
  // The highest price at which test(run) still holds, everything else as saved. Returns fall as the price rises.
  function cmpHighest(price, test) {
    if (!(price > 0)) return null;
    const ok = (p) => test(evaluate(null, {price: p}));
    let lo = price * 0.2, hi = price * 3;
    if (!ok(lo)) return null;
    if (ok(hi)) return {price: hi, capped: true};
    for (let i = 0; i < 30 && hi - lo > 500; i += 1) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
    return {price: Math.floor(lo / 1000) * 1000, capped: false};
  }
  function cmpMaxBid(price) { return cmpHighest(price, cmpNoFail); }
  function cmpRun(name, raw) {
    if (typeof UW === 'undefined' || !UW.state || !config) return {name: name, error: 'The model is not ready.'};
    const keep = holdAll();
    const keepEngaged = engaged, keepCatalogue = catalogue;
    try {
      catalogue = raw && raw.scenarios ? raw : null;
      deal = raw && raw.scenarios ? mergeScenario(raw, raw.activeScenario) : normaliseDeal(raw);
      engaged = true;
      const out = evaluate(null, {});
      if (!out || out.error || !out.result || !out.result.gates) return {name: name, error: (out && out.error) || 'This deal could not be run.'};
      const g = out.result.gates;
      const f = out.figures || {};
      const bid = cmpMaxBid(out.price);
      const t = out.result.thresholds || {};
      const fig = (key, min) => (e) => !!(e && e.figures && e.figures[key] != null && e.figures[key] >= min);
      const six = evaluate(null, {entryYieldPct: 6});
      const cash = out.noi != null ? out.noi - (out.interest || 0) : null;
      return {name: name, homes: out.homes, price: out.price, entry: out.entryYield == null ? null : out.entryYield / 100, exit: out.exitYield > 0 ? out.exitYield / 100 : null,
        exitValue: f.exitValue, rent: out.rent, noi: out.noi, unlevered: f.unlevered, levered: f.levered, multiple: f.multiple, dscr: f.dscr, equity: out.equity,
        rate: out.ratePct > 0 ? out.ratePct / 100 : null, loan: out.loanPct > 0 ? out.loanPct / 100 : null,
        passed: g.filter((x) => x.status === 'pass').length, fails: g.filter((x) => x.status === 'fail').map((x) => x.n), waits: g.filter((x) => x.status !== 'pass' && x.status !== 'fail').map((x) => x.n),
        maxBid: bid, verdict: out.result.verdict === 'PASS' ? 'Passes all 14' : (g.some((x) => x.status === 'fail') ? 'Fails ' + g.filter((x) => x.status === 'fail').length + ' on the numbers' : 'No fails; ' + g.filter((x) => x.status !== 'pass').length + ' need evidence'),
        gross: out.price > 0 ? out.rent / out.price : null, net: out.price > 0 && out.noi != null ? out.noi / out.price : null, yoc: f.yoc,
        running: out.runningCosts, runningPct: out.rent > 0 && out.runningCosts != null ? out.runningCosts / out.rent : null, interest: out.interest, cash: cash,
        coc: out.equity > 0 && cash != null ? cash / out.equity : null, allIn: out.allIn, duty: out.duty,
        tLev: t.leveredIrr, tUnlev: t.unleveredIrr, tYoc: t.yoc, tMult: t.multiple,
        atLev: cmpHighest(out.price, fig('levered', t.leveredIrr || 0.15)), atMult: cmpHighest(out.price, fig('multiple', t.multiple || 1.5)), atYoc: cmpHighest(out.price, fig('yoc', t.yoc || 0.075)),
        atSix: six && six.price > 0 ? {price: six.price, capped: false} : null, sixFails: six && six.result && six.result.gates ? six.result.gates.filter((x) => x.status === 'fail').map((x) => x.n) : []};
    } catch (error) {
      return {name: name, error: String(error && error.message || error)};
    } finally {
      putBack(keep); engaged = keepEngaged; catalogue = keepCatalogue;
    }
  }
  async function cmpGo() {
    if (cmp.picked.length < 2) { cmp.msg = 'Pick at least two deals.'; schedulePaint(); return; }
    cmp.busy = true; cmp.msg = 'Running ' + cmp.picked.length + ' deals through the model…'; schedulePaint();
    const cols = [];
    for (const key of cmp.picked) {
      const name = key.slice(key.indexOf(':') + 1);
      let raw = null;
      if (key.indexOf('team:') === 0) {
        const got = await teamCall('deals.get', {name: name});
        if (got.error || !got.deal) { cols.push({name: name, error: teamErr(got.error)}); continue; }
        raw = got.deal;
      } else {
        const item = library().find((x) => x.name === name);
        raw = item ? item.deal : null;
        if (!raw) { cols.push({name: name, error: 'No longer saved on this computer.'}); continue; }
      }
      cols.push(cmpRun(name, raw));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    cmp.cols = cols; cmp.busy = false; cmp.msg = ''; schedulePaint();
  }
  const CMP_ROWS = [
    ['verdict', 'Verdict', 'text', 0],
    ['homes', 'Homes', 'n', 0], ['price', 'Purchase price', 'gbp', 0], ['duty', 'Purchase tax', 'gbp', 0], ['allIn', 'All-in cost', 'gbp', 0],
    ['entry', 'Entry NIY', 'pct2', 1], ['gross', 'Gross yield on price', 'pct1', 1], ['net', 'Net yield on price', 'pct1', 1],
    ['rent', 'Gross rent, year one', 'gbp', 0], ['running', 'Running costs and fees', 'gbp', 0], ['runningPct', 'Running costs, share of rent', 'pct1', -1], ['noi', 'NOI', 'gbp', 0],
    ['loan', 'Loan, share of price', 'pct1', 0], ['rate', 'Loan interest rate', 'pct2', -1], ['interest', 'Interest, year one', 'gbp', 0], ['cash', 'Net cash to equity, year one', 'gbp', 0],
    ['equity', 'Peak equity', 'gbp', 0], ['coc', 'Cash on cash', 'pct1', 1],
    ['exit', 'Exit NIY', 'pct2', -1], ['exitValue', 'Sale price', 'gbp', 0],
    ['yoc', 'Yield on cost', 'pct1', 1], ['tYoc', '  hurdle', 'pct1', 0],
    ['unlevered', 'Return before the loan', 'pct1', 1], ['tUnlev', '  hurdle', 'pct1', 0],
    ['levered', 'Return after the loan (levered IRR)', 'pct1', 1], ['tLev', '  hurdle', 'pct1', 0],
    ['multiple', 'Equity multiple', 'x', 1], ['tMult', '  hurdle', 'x', 0], ['dscr', 'Interest cover', 'x', 1],
    ['passed', 'Hurdles passed (of 14)', 'n', 1], ['fails', 'Hurdles failed', 'list', 0], ['waits', 'Need evidence', 'list', 0],
    ['atLev', 'Price for the levered IRR hurdle', 'bid', 0], ['atMult', 'Price for the multiple hurdle', 'bid', 0], ['atYoc', 'Price for the yield on cost hurdle', 'bid', 0],
    ['maxBid', 'Most we can pay (no hurdle fails)', 'bid', 0], ['atSix', 'Price at a 6% entry NIY', 'bid', 0], ['sixFails', '  hurdles failed at 6%', 'list', 0]
  ];
  function cmpShow(kind, v) {
    if (kind === 'text') return v || '—';
    if (kind === 'list') return v && v.length ? v.join(', ') : 'None';
    if (kind === 'bid') return v ? (v.capped ? 'Over ' : '') + '£' + Math.round(v.price).toLocaleString('en-GB') : 'Fails at any price';
    if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return '—';
    if (kind === 'gbp') return (v < 0 ? '−' : '') + '£' + Math.round(Math.abs(v)).toLocaleString('en-GB');
    if (kind === 'pct1') return (v * 100).toFixed(1) + '%';
    if (kind === 'pct2') return (v * 100).toFixed(2) + '%';
    if (kind === 'x') return Number(v).toFixed(2) + 'x';
    return String(Math.round(v * 100) / 100);
  }
  function cmpNum(kind, v) { return kind === 'bid' ? (v ? v.price : null) : (typeof v === 'number' && Number.isFinite(v) ? v : null); }
  function cmpDelta(kind, d) {
    if (kind === 'gbp' || kind === 'bid') return (d > 0 ? '+' : '−') + '£' + Math.round(Math.abs(d)).toLocaleString('en-GB');
    if (kind === 'pct1' || kind === 'pct2') return (d > 0 ? '+' : '−') + Math.round(Math.abs(d) * 10000) + 'bp';
    if (kind === 'x') return (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2) + 'x';
    return (d > 0 ? '+' : '−') + Math.abs(Math.round(d * 100) / 100);
  }
  function compareHtml() {
    const choices = cmpChoices();
    cmp.picked = cmp.picked.filter((key) => choices.some((c) => c.key === key));
    const pickList = choices.length
      ? '<div class="cmp-pick">' + choices.map((c) => '<label class="cmp-opt"><input type="checkbox" data-cmp="' + esc(c.key) + '"' + (cmp.picked.indexOf(c.key) >= 0 ? ' checked' : '') + (cmp.picked.indexOf(c.key) < 0 && cmp.picked.length >= CMP_MAX ? ' disabled' : '') + '><span>' + esc(c.name) + '<small>' + esc(c.where + (c.by ? ' · ' + c.by : '')) + '</small></span></label>').join('') + '</div>'
      : '<p class="foot">No saved deals yet. Save a deal, or ' + (team.on && !team.list ? '<button type="button" class="btn sec" id="cmp-team">show team deals</button>' : 'open one from File') + ', then compare it here.</p>';
    let table = '';
    const cols = cmp.cols;
    if (cols && cols.length) {
      const base = cols[0];
      table = '<div class="scroll"><table class="year-table cmp-table"><thead><tr><th></th>' + cols.map((c, i) => '<th>' + esc(c.name) + (i === 0 ? '<small>Base for the differences</small>' : '') + '</th>').join('') + '</tr></thead><tbody>'
        + CMP_ROWS.map(([key, label, kind, better]) => '<tr><th scope="row"' + (label.indexOf('  ') === 0 ? ' class="cmp-sub"' : '') + '>' + esc(label.trim()) + '</th>' + cols.map((c, i) => {
          if (c.error) return i === 0 && key === 'homes' ? '<td>' + esc(c.error) + '</td>' : '<td>' + (key === 'homes' ? esc(c.error) : '') + '</td>';
          const v = c[key];
          let extra = '', cls = '';
          if (i > 0 && !base.error) {
            const a = cmpNum(kind, base[key]), b = cmpNum(kind, v);
            if (a != null && b != null && cmpShow(kind, base[key]) !== cmpShow(kind, v)) {
              extra = '<small>' + cmpDelta(kind, b - a) + '</small>';
              if (better) cls = (b - a) * better > 0 ? 'cmp-up' : 'cmp-down';
            } else if ((kind === 'list' || kind === 'text') && JSON.stringify(v || '') !== JSON.stringify(base[key] || '')) cls = 'cmp-diff';
          }
          return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(cmpShow(kind, v)) + extra + '</td>';
        }).join('') + '</tr>').join('')
        + '</tbody></table></div><p class="foot">Each deal runs through the same model and the hurdle settings in use now, with its own saved inputs. Differences are against the first deal. On yields, returns, cover and hurdles, green is better and red is worse; sizes (price, rent, equity) are shown without colour, because a bigger deal is not a better one. '
        + '"Most we can pay" moves only the price until a hurdle fails; hurdles that need evidence do not count as fails. Before tax, on the monthly cash flow.</p>';
    }
    return '<section class="bd-chart cmp"><h2>Compare deals</h2><p class="foot">Pick two to four saved deals. The first one you tick is the base the others are measured against.</p>'
      + pickList + '<div class="cmp-go"><button type="button" class="btn" id="cmp-run"' + (cmp.busy || cmp.picked.length < 2 ? ' disabled' : '') + '>Compare ' + (cmp.picked.length || '') + ' deals</button>'
      + (cmp.msg ? '<span class="foot">' + esc(cmp.msg) + '</span>' : '') + '</div>' + table + '</section>';
  }
  function useParsed(parsed, scenarioId) {
    catalogue = parsed && parsed.scenarios ? parsed : null;
    deal = parsed && parsed.scenarios ? mergeScenario(parsed, scenarioId || parsed.activeScenario) : normaliseDeal(parsed);
    engaged = true;
    fileMessage = '';
    const carried = (deal && deal.hurdles) || (parsed && parsed.hurdles);
    if (carried && hurdlesDiffer(carried, hurdlesNow()) && applyHurdles(carried)) {
      saveLocal();
      fileMessage += ' This file carries its own hurdle settings, and they are now in use. Change or reset them on the Hurdles tab.';
    }
    remember();
    if (typeof uwUpdate === 'function') uwUpdate();
    else schedulePaint();
  }
  // Run the open deal (or one of its scenarios) with some inputs changed, without touching what is on screen.
  // Used by Ask Deals for "what if" questions. Everything it changes is put back before it returns.
  // Everything a trial run can disturb, so a what-if never leaks into the deal on screen.
  function holdAll() {
    return {deal: deal, state: JSON.parse(JSON.stringify(UW.state)), anchors: JSON.parse(JSON.stringify(config.anchors)),
      operatorIncome: operatorIncome, cheque: cheque, leaseTerm: leaseTerm, scenario: scenario, evidence: Object.assign({}, evidence), lastFigures: lastFigures, entryYield: entryYield, exitSameAsEntry: exitSameAsEntry, pricedFromYield: pricedFromYield, lhaRent: lhaRent};
  }
  function putBack(keep) {
    deal = keep.deal; UW.state = keep.state; config.anchors = keep.anchors; operatorIncome = keep.operatorIncome;
    cheque = keep.cheque; leaseTerm = keep.leaseTerm; scenario = keep.scenario; evidence = keep.evidence; lastFigures = keep.lastFigures; entryYield = keep.entryYield; exitSameAsEntry = keep.exitSameAsEntry; pricedFromYield = keep.pricedFromYield; lhaRent = keep.lhaRent;
  }
  function evaluate(scenarioId, overrides) {
    if (!engaged || !deal || !config || typeof UW === 'undefined' || !UW.state) return null;
    const keep = holdAll();
    try {
      let base = catalogue && catalogue.scenarios && scenarioId ? mergeScenario(catalogue, scenarioId) : JSON.parse(JSON.stringify(deal));
      if (Array.isArray(deal.schedule) && deal.schedule.length) base.schedule = JSON.parse(JSON.stringify(deal.schedule));
      // Fix the schedule's totals into the file so the changes below win over them.
      // The figures the schedule, LHA rates or direct-let cost lines give are fixed into the file, with running costs as
      // a share of rent, so the changes below win over them and a rent change carries its costs with it.
      const fixed = resolve(base);
      if (fixed && fixed !== base) {
        const rentNow = Number(fixed.portfolio.annualRent) || 0;
        if (fixed.costs.runningCostsBasis === 'gbp' && rentNow > 0 && fixed.costs.runningCostsGbp !== '') { fixed.costs.runningCostsPct = Math.round(Number(fixed.costs.runningCostsGbp) / rentNow * 10000) / 100; fixed.costs.runningCostsBasis = 'pct'; }
        ['_schedule', '_lhaRent', '_area', '_directCosts', 'schedule'].forEach((key) => { delete fixed[key]; });
        fixed.portfolio.rentSource = 'typed';
        fixed.portfolio.fixed = true;
        base = fixed;
      }
      const o = overrides || {};
      if (o.price != null) { base.portfolio.price = Number(o.price); base.portfolio.priceBasis = 'price'; }
      if (o.entryYieldPct != null) { base.portfolio.priceBasis = 'yield'; base.portfolio.entryYieldPct = Number(o.entryYieldPct); }
      if (o.annualRent != null) base.portfolio.annualRent = Number(o.annualRent);
      if (o.runningCostsPct != null) { base.costs.runningCostsPct = Number(o.runningCostsPct); base.costs.runningCostsBasis = 'pct'; }
      if (o.exitYieldPct != null) { base.assumptions.exitYieldPct = Number(o.exitYieldPct); base.assumptions.exitYieldBasis = 'typed'; }
      if (o.ltvPct != null) base.debt.ltvPct = Number(o.ltvPct);
      if (o.debtRatePct != null) base.debt.debtRatePct = Number(o.debtRatePct);
      if (o.holdMonths != null) base.debt.holdMonths = Number(o.holdMonths);
      if (o.handbackCapex != null) base.costs.handbackCapex = Number(o.handbackCapex);
      base.evidence = Object.assign({}, keep.evidence);
      deal = base;
      const result = current();
      const figures = lastFigures ? Object.assign({}, lastFigures) : null;
      const out = typeof UW.compute === 'function' ? UW.compute(UW.state) : null;
      return {result: result, figures: figures, pricedFromYield: pricedFromYield, price: base.portfolio.price, annualRent: base.portfolio.annualRent, entryYield: entryYield, exitYield: Number(UW.state.exitYield),
        noi: out && out.noi, runningCosts: out && out.annualOpex, allIn: out && out.allIn, interest: out && out.annualInterest, debt: out && out.debt,
        duty: out && out.sdlt, rent: out && out.annualRent, equity: out && out.levered ? out.levered.peakEquity : null, homes: base.portfolio.homes,
        loanPct: base.debt.ltvPct, ratePct: base.debt.debtRatePct, runningPct: base.costs.runningCostsPct};
    } catch (error) {
      return {error: String(error && error.message || error)};
    } finally {
      putBack(keep);
    }
  }
  // Load a published example by id. Used by the Example list here and by the list at the top of the Deal sheet.
  function loadExample(id) {
    const chosen = EXAMPLES.find((item) => item.id === id);
    if (!chosen) return false;
    fetch(chosen.file + '?v=20261219', {cache: 'no-store'}).then((response) => response.json()).then((data) => useParsed(data)).catch(() => { fileMessage = 'The example did not load.'; schedulePaint(); });
    return true;
  }
  // Deals saved by name in this browser. Nothing here leaves the computer.
  function library() {
    try {
      const list = JSON.parse(localStorage.getItem(LIBKEY) || '[]');
      return Array.isArray(list) ? list.filter((item) => item && item.name && item.deal) : [];
    } catch (error) { return []; }
  }
  // Who is saving. There is no sign-in, so the name is asked once and remembered in this browser.
  const WHOKEY = 'ed-deal-user';
  function who() { try { return String(localStorage.getItem(WHOKEY) || '').trim(); } catch (error) { return ''; } }
  function askWho(change) {
    const have = who();
    if (have && !change) return have;
    const asked = window.prompt('Your name. It is shown next to the deals you save.', have);
    if (asked == null) return change ? have : null;
    const name = String(asked).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!name) return change ? have : null;
    try { localStorage.setItem(WHOKEY, name); } catch (error) { /* private mode */ }
    return name;
  }
  function keepDeal(name) {
    if (!engaged || !deal) return false;
    const title = String(name || deal.title || '').trim().slice(0, 80);
    if (!title) return false;
    deal.title = title;
    // A copy saved under a new name is a new file: its scenarios carry the new name too, so switching scenario or
    // reloading never brings the old name back.
    if (catalogue) catalogue = Object.assign({}, catalogue, {title: title});
    const copy = JSON.parse(JSON.stringify(deal));
    copy.hurdles = hurdlesNow();
    const list = library().filter((item) => item.name !== title);
    list.unshift({name: title, savedAt: new Date().toISOString().slice(0, 10), by: who(), deal: copy});
    try { localStorage.setItem(LIBKEY, JSON.stringify(list.slice(0, 150))); } catch (error) { return false; }
    remember();
    return true;
  }
  function dropDeal(name) {
    try { localStorage.setItem(LIBKEY, JSON.stringify(library().filter((item) => item.name !== name))); } catch (error) { /* private mode */ }
  }
  // Team deals: saved through the site's server function behind the team passcode, so the same list shows on
  // every computer. The deals are held privately; nothing is added to the public site. The File menu only shows
  // the team list once the server function reports that the team store is switched on.
  const PASSKEY = 'dealsAskPass';
  const team = {on: false, asked: false, list: null};
  const TEAM_ERR = {
    wrong_passcode: 'That passcode was not accepted.',
    no_passcode: 'The team passcode is needed.',
    unreachable: 'The team store could not be reached. Check the connection and try again.',
    too_large: 'This deal is too large to save for the team.',
    not_found: 'That deal is no longer in the team list.'
  };
  function teamErr(code) { return TEAM_ERR[code] || 'The team store did not respond as expected. Try again.'; }
  function teamUrl() { return typeof SUPA_URL !== 'undefined' && SUPA_URL ? SUPA_URL + '/functions/v1/ask-deals' : ''; }
  function teamHeaders() { const anon = typeof SUPA_KEY !== 'undefined' ? SUPA_KEY : ''; return {'content-type': 'application/json', apikey: anon, Authorization: 'Bearer ' + anon}; }
  function teamPass() { try { return localStorage.getItem(PASSKEY) || ''; } catch (error) { return ''; } }
  function setTeamPass(value) { try { if (value) localStorage.setItem(PASSKEY, value); else localStorage.removeItem(PASSKEY); } catch (error) { /* private mode */ } }
  async function teamCall(action, extra) {
    let pass = teamPass();
    if (!pass) {
      pass = String(window.prompt('Team passcode (the same one Ask Deals uses). It is asked once on this computer.') || '').trim();
      if (!pass) return {error: 'no_passcode'};
    }
    let response;
    try { response = await fetch(teamUrl(), {method: 'POST', headers: teamHeaders(), body: JSON.stringify(Object.assign({passcode: pass, action: action}, extra || {}))}); } catch (error) { return {error: 'unreachable'}; }
    let data = null;
    try { data = await response.json(); } catch (error) { data = null; }
    if (response.status === 401) { setTeamPass(''); team.list = null; return {error: 'wrong_passcode'}; }
    if (!response.ok) return {error: data && data.error || 'failed'};
    setTeamPass(pass);
    return data || {};
  }
  async function teamRefresh() {
    const out = await teamCall('deals.list');
    // Deal screen saves share the store under "Screen · " names; they open on the Deal screen, not here.
    if (!out.error) team.list = (Array.isArray(out.deals) ? out.deals : []).filter((item) => String(item && item.name || '').indexOf('Screen · ') !== 0);
    schedulePaint();
    return out;
  }
  // Asked once per page load: is the team store switched on?
  function teamCheck() {
    if (team.asked || !teamUrl() || typeof fetch !== 'function') return;
    team.asked = true;
    fetch(teamUrl(), {method: 'GET', headers: teamHeaders()}).then((response) => response.ok ? response.json() : null).then((info) => {
      team.on = !!(info && info.deals);
      if (!team.on) return;
      if (teamPass()) teamRefresh(); else schedulePaint();
    }).catch(() => { team.on = false; });
  }
  function teamSave(title) {
    const copy = JSON.parse(JSON.stringify(deal));
    copy.title = title;
    copy.schema = 'ed-deal-1';
    copy.hurdles = hurdlesNow();
    return teamCall('deals.save', {name: title, by: who(), deal: copy});
  }
  // The Save deal button: one click saves the open deal under its name, on this computer and, when the team
  // store is on, for the team as well. It asks for a name only if the deal has none, or when renaming.
  async function saveDeal(rename) {
    if (!engaged || !deal) { fileMessage = 'There is no deal to save yet. Type the inputs or open a deal file first.'; schedulePaint(); return; }
    let title = String(deal.title || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!title || rename) {
      const asked = window.prompt('Name this deal', title);
      if (asked == null) return;
      title = String(asked).replace(/\s+/g, ' ').trim().slice(0, 80);
    }
    if (!title) { fileMessage = 'The deal was not saved. Give it a name.'; schedulePaint(); return; }
    const by = askWho();
    if (!by) { fileMessage = 'The deal was not saved. Your name is needed so the list shows who saved it.'; schedulePaint(); return; }
    if (!keepDeal(title)) { fileMessage = 'The deal was not saved. This browser blocked saving.'; schedulePaint(); return; }
    if (!team.on) { fileMessage = 'Saved "' + title + '" by ' + by + ', on this computer. Open it again from File, Saved on this computer.'; schedulePaint(); return; }
    const out = await teamSave(title);
    if (out.error) { fileMessage = 'Saved "' + title + '" on this computer, but not for the team. ' + teamErr(out.error); schedulePaint(); return; }
    fileMessage = 'Saved "' + title + '" by ' + by + ', for the team and on this computer. Open it again from File, Team deals.';
    await teamRefresh();
  }
  async function teamOpen(name) {
    const out = await teamCall('deals.get', {name: name});
    if (out.error || !out.deal) { fileMessage = teamErr(out.error); if (out.error === 'not_found') await teamRefresh(); else schedulePaint(); return; }
    useParsed(out.deal);
    fileMessage = '';
    schedulePaint();
  }
  async function teamDrop(name) {
    if (!name || !window.confirm('Remove "' + name + '" from the team deals? Nobody will be able to open it from the list. The deal stays open here.')) return;
    const out = await teamCall('deals.delete', {name: name});
    if (out.error) { fileMessage = 'Not removed. ' + teamErr(out.error); schedulePaint(); return; }
    fileMessage = 'Removed from the team deals.';
    await teamRefresh();
  }
  function ingest(text, fileName) {
    try {
      const parsed = JSON.parse(text);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
      useParsed(parsed);
      // A deal file opened here is kept by name, so it can be picked again without the file.
      if (!catalogue && keepDeal(deal.title || String(fileName || '').replace(/\.json$/i, '').replace(/[_-]+/g, ' '))) {
        fileMessage += ' It is saved on this computer as "' + deal.title + '": find it under File, Saved on this computer.';
        schedulePaint();
        // With the team store on and a passcode already given here, the file is saved for the team too, so it
        // shows on every computer without a second step.
        if (team.on && teamPass()) {
          const title = deal.title;
          teamSave(title).then((out) => {
            fileMessage += out.error ? ' Not saved for the team: ' + teamErr(out.error) : ' Also saved for the team: find it under File, Team deals.';
            return teamRefresh();
          });
        }
      }
    } catch (error) {
      fileMessage = 'That file could not be read. Use a deal file with schema ed-deal-1.';
      schedulePaint();
    }
  }
  function downloadDeal() {
    const payload = engaged && deal ? deal : blankDeal();
    payload.schema = 'ed-deal-1';
    payload.hurdles = hurdlesNow();
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'});
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = (String(payload.title || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'deal') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    fileMessage = 'The deal file has been downloaded. It stays on this computer.';
    schedulePaint();
  }
  function clearDeal() {
    engaged = false;
    deal = null;
    catalogue = null;
    fileMessage = 'The deal has been cleared from this browser.';
    try { localStorage.removeItem(FILEKEY); } catch (error) { /* private mode */ }
    try { localStorage.removeItem(KEY); } catch (error) { /* private mode */ }
    try { localStorage.removeItem(CFG); } catch (error) { /* private mode */ }
    evidence = {attribution: false, bridge: false, fees: false, term: false, cashOut: false};
    operatorIncome = '';
    cheque = '';
    leaseTerm = '';
    scenario = 'base';
    if (originalAnchors && config) config.anchors = JSON.parse(JSON.stringify(originalAnchors));
    if (typeof UW !== 'undefined' && UW.defaults) UW.state = UW.defaults();
    if (typeof uwUpdate === 'function') uwUpdate();
    else schedulePaint();
  }
  function restoreDeal() {
    try {
      const saved = JSON.parse(localStorage.getItem(FILEKEY) || 'null');
      if (!saved) return;
      if (saved.catalogue && saved.catalogue.scenarios) {
        catalogue = saved.catalogue;
        // Keep what was typed: the saved deal holds the edits, the catalogue only the file as it was loaded.
        if (saved.deal) { deal = normaliseDeal(saved.deal); deal.activeScenario = saved.activeScenario || saved.deal.activeScenario || ''; }
        else deal = mergeScenario(saved.catalogue, saved.activeScenario);
      } else if (saved.deal) deal = normaliseDeal(saved.deal);
      else deal = normaliseDeal(saved);
      engaged = true;
      fileMessage = '';
    } catch (error) {
      engaged = false;
      deal = null;
    }
  }
  let paintTimer = 0;
  function schedulePaint() {
    clearTimeout(paintTimer);
    paintTimer = setTimeout(paint, 0);
  }
  function paint() {
    const node = host();
    if (!node || !config) return;
    const result = current();
    const active = document.activeElement && node.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active ? (active.id ? '#' + active.id : active.dataset && active.dataset.sch ? '[data-sch="' + active.dataset.sch + '"]' : active.dataset && active.dataset.hurdle ? '[data-hurdle="' + active.dataset.hurdle + '"]' : '') : '';
    node.innerHTML = html(result);
    if (focusKey) {
      const again = node.querySelector(focusKey);
      if (again && typeof again.focus === 'function') { again.focus({preventScroll: true}); if (again.tagName === 'INPUT' && again.type !== 'checkbox' && typeof again.setSelectionRange === 'function') { try { const n = again.value.length; again.setSelectionRange(n, n); } catch (error) { /* not a text box */ } } }
    }
    node.querySelectorAll('[data-deal-tab]').forEach((button) => button.onclick = () => {
      dealTab = button.dataset.dealTab;
      try { localStorage.setItem('ed_deal_tab', dealTab); } catch (error) { /* private mode */ }
      paint();
    });
    node.querySelectorAll('[data-gate]').forEach((button) => button.onclick = () => { open = Number(button.dataset.gate); paint(); });
    const back = node.querySelector('#gate-back');
    if (back) back.onclick = () => { open = null; paint(); };
    node.querySelectorAll('[data-scen]').forEach((button) => button.onclick = () => {
      scenario = button.dataset.scen;
      if (engaged && deal) { deal.scenario = scenario; remember(); }
      paint();
    });
    node.querySelectorAll('[data-ev]').forEach((box) => box.onchange = () => {
      evidence[box.dataset.ev] = box.checked;
      if (engaged && deal) { deal.evidence[box.dataset.ev] = box.checked; remember(); }
      saveLocal();
      paint();
    });
    [['gate-gilt', 'gilt'], ['gate-debt', 'debtCost'], ['gate-exit', 'exitYield'], ['gate-hold', 'holdYears']].forEach(([id, key]) => {
      const input = node.querySelector('#' + id);
      if (!input) return;
      input.onchange = () => {
        const value = Number(input.value);
        if (!Number.isFinite(value)) return;
        config.anchors[key] = key === 'holdYears' ? value : value / 100;
        if (typeof UW !== 'undefined' && UW.state) {
          if (key === 'exitYield') UW.state.exitYield = value;
          if (key === 'holdYears') UW.state.holdYears = value;
        }
        if (engaged && deal) {
          if (key === 'gilt') deal.assumptions.giltPct = value;
          if (key === 'debtCost') deal.assumptions.testDebtRatePct = value;
          if (key === 'exitYield') { deal.assumptions.exitYieldPct = value; deal.assumptions.exitYieldBasis = 'typed'; }
          remember();
        }
        saveLocal();
        if (typeof uwUpdate === 'function') uwUpdate();
        else schedulePaint();
      };
    });
    ['gate-income', 'gate-cheque'].forEach((id) => {
      const input = node.querySelector('#' + id);
      if (!input) return;
      input.onchange = () => {
        if (id === 'gate-income') operatorIncome = input.value.trim();
        else cheque = input.value.trim();
        if (engaged && deal) {
          if (id === 'gate-income') deal.assumptions.tenantIncome = operatorIncome;
          else deal.assumptions.cheque = cheque;
          remember();
        }
        schedulePaint();
      };
    });
    node.querySelectorAll('[data-hurdle]').forEach((input) => {
      input.onchange = () => {
        const path = input.dataset.hurdle;
        const unit = input.dataset.unit;
        const raw = input.value.trim().replace(/[£,%\s]/g, '');
        let value;
        if (raw === '' && input.dataset.blank) value = null;
        else {
          const n = Number(raw);
          if (raw === '' || !Number.isFinite(n) || n < 0 || (unit === '%' && n > 100) || (unit === 'x' && n <= 0)) { schedulePaint(); return; }
          value = unit === '%' ? n / 100 : n;
        }
        pathSet(config, path, value);
        saveLocal();
        if (engaged && deal) { deal.hurdles = hurdlesNow(); remember(); }
        if (typeof uwUpdate === 'function') uwUpdate();
        else schedulePaint();
      };
    });
    const leaseInput = node.querySelector('#deal-lease-term');
    if (leaseInput) leaseInput.onchange = () => {
      const raw = leaseInput.value.trim();
      if (raw !== '' && !(Number(raw) >= 0)) { schedulePaint(); return; }
      leaseTerm = raw;
      if (engaged && deal) { deal.assumptions.leaseTermYears = raw; remember(); }
      schedulePaint();
    };
    const vpCapInput = node.querySelector('#deal-vp-cap');
    if (vpCapInput) vpCapInput.onchange = () => {
      const raw = vpCapInput.value.trim().replace(/[£,\s]/g, '');
      if (raw !== '' && !(Number(raw) >= 0)) { schedulePaint(); return; }
      if (!engaged) { deal = blankDeal(); engaged = true; }
      deal.vacantPossession.value = raw;
      remember();
      if (typeof uwUpdate === 'function') uwUpdate();
      else schedulePaint();
    };
    const hurdleReset = node.querySelector('#hurdle-reset');
    if (hurdleReset) hurdleReset.onclick = () => {
      applyHurdles(originalHurdles);
      if (!originalHurdles.spreadsBp || originalHurdles.spreadsBp.refiStress == null) delete config.spreadsBp.refiStress;
      if (originalAnchors) {
        config.anchors.gilt = originalAnchors.gilt;
        config.anchors.debtCost = originalAnchors.debtCost;
        if (engaged && deal) {
          deal.assumptions.giltPct = Math.round(originalAnchors.gilt * 100000) / 1000;
          deal.assumptions.testDebtRatePct = Math.round(originalAnchors.debtCost * 100000) / 1000;
        }
      }
      if (engaged && deal) { delete deal.hurdles; remember(); }
      saveLocal();
      if (typeof uwUpdate === 'function') uwUpdate();
      else schedulePaint();
    };
    const setDeal = (id, apply) => {
      const input = node.querySelector('#' + id);
      if (!input) return;
      input.onchange = () => {
        if (typeof UW === 'undefined' || !UW.state) return;
        apply(input.value);
        // Let a Tab land on the next box first, so the redraw can put the cursor back there.
        setTimeout(() => { if (typeof uwUpdate === 'function') uwUpdate(); else schedulePaint(); }, 0);
      };
    };
    const engage = () => {
      if (!engaged) {
        deal = blankDeal();
        engaged = true;
      }
    };
    const write = (apply) => {
      engage();
      apply(deal);
      remember();
    };
    // Sliders: every movement runs the model and swaps in the figures; letting go saves the deal and redraws the page.
    node.querySelectorAll('[data-pull]').forEach((input) => {
      const move = (final) => {
        const lever = (engaged && deal ? pullLevers(viewDeal()) : []).find((l) => l.id === input.dataset.pull);
        if (!lever) return;
        lever.apply(deal, Number(input.value));
        if (final) { cancelAnimationFrame(pullFrame); pullFrame = 0; remember(); if (typeof uwUpdate === 'function') uwUpdate(); else schedulePaint(); }
        else if (!pullFrame) pullFrame = requestAnimationFrame(() => { pullFrame = 0; pullLive(node); });
      };
      input.oninput = () => move(false);
      input.onchange = () => move(true);
    });
    const pullReset = node.querySelector('#deal-pull-reset');
    if (pullReset) pullReset.onclick = () => {
      if (!engaged || !deal || !pullBase) return;
      pullLevers(viewDeal()).forEach((l) => { if (pullBase[l.id] != null) l.apply(deal, pullBase[l.id]); });
      remember();
      if (typeof uwUpdate === 'function') uwUpdate(); else schedulePaint();
    };
    const pullKeep = node.querySelector('#deal-pull-keep');
    if (pullKeep) pullKeep.onclick = () => { pullBase = null; schedulePaint(); };
    // Property schedule: one row per home. Every change is written to the deal file and the model runs again.
    const S = window.DealSchedule;
    const rerun = () => setTimeout(() => { if (typeof uwUpdate === 'function') uwUpdate(); else schedulePaint(); }, 0);
    const schRows = () => { engage(); if (!Array.isArray(deal.schedule)) deal.schedule = []; return deal.schedule; };
    const schBtn = (id, fn) => { const b = node.querySelector('#' + id); if (b) b.onclick = fn; };
    if (S) {
      schBtn('sch-paste-open', () => { schPasteOpen = !schPasteOpen; schNote = ''; schedulePaint(); });
      const usePaste = (replace) => {
        const box = node.querySelector('#sch-paste');
        const got = S.parse(box ? box.value : '');
        if (!got.rows.length) { schNote = 'No homes were found in what was pasted. Copy whole rows, with the address in the first column or a header row.'; schedulePaint(); return; }
        write((file) => { file.schedule = replace ? got.rows : schRows().concat(got.rows); });
        schPasteOpen = false;
        schNote = got.rows.length + (got.rows.length === 1 ? ' home' : ' homes') + ' read from the paste.' + (got.notes && got.notes.length ? ' ' + got.notes.join(' ') : '') + ' Check each row below.';
        rerun();
      };
      schBtn('sch-paste-replace', () => usePaste(true));
      const filePick = node.querySelector('#sch-file');
      const readUnitMix = async (picked) => {
        if (!picked) return;
        try {
          const lower = String(picked.name || '').toLowerCase();
          let sheets;
          if (/\.(csv|txt)$/.test(lower)) {
            const text = await picked.text();
            sheets = [{name: picked.name, text: text.indexOf('\t') >= 0 ? text : text.split(/\r?\n/).map((line) => line.split(',').join('\t')).join('\n')}];
          } else {
            if (typeof XLSX === 'undefined') await new Promise((resolve, reject) => { const tag = document.createElement('script'); tag.src = 'assets/vendor/xlsx.full.min.js'; tag.onload = resolve; tag.onerror = () => reject(new Error('The spreadsheet reader did not load.')); document.head.appendChild(tag); });
            const bytes = new Uint8Array(await picked.arrayBuffer());
            let book;
            try { book = XLSX.read(bytes, {type: 'array'}); } catch (error) {
              // LibreOffice saves a formula error (#N/A) as its own cell type, which the reader rejects. Read those
              // cells as text instead and try again.
              if (!/\.ods$/.test(lower) || !XLSX.CFB) throw error;
              const zip = XLSX.CFB.read(bytes, {type: 'array'});
              const part = XLSX.CFB.find(zip, 'content.xml');
              if (!part) throw error;
              part.content = new TextEncoder().encode(new TextDecoder().decode(part.content).replace(/office:value-type="error"/g, 'office:value-type="string"'));
              book = XLSX.read(XLSX.CFB.write(zip, {fileType: 'zip', type: 'array'}), {type: 'array'});
            }
            sheets = book.SheetNames.filter((name) => book.Sheets[name] && !/^'?file:/i.test(name)).map((name) => ({name: name, text: XLSX.utils.sheet_to_csv(book.Sheets[name], {FS: '\t', blankrows: true})}));
          }
          // Start on the sheet that looks like a unit mix, else the first sheet with homes on it.
          let pick = sheets.findIndex((x) => /unit\s*mix|schedule|properties/i.test(x.name) && S.parse(x.text).rows.length);
          if (pick < 0) pick = sheets.findIndex((x) => S.parse(x.text).rows.length);
          schFile = {name: picked.name, sheets: sheets, pick: Math.max(0, pick)};
          schNote = '';
        } catch (error) {
          schFile = null;
          schNote = 'That file could not be read: ' + String(error && error.message || error);
        }
        schedulePaint();
      };
      schBtn('sch-file-pick', () => { if (filePick) filePick.click(); });
      if (filePick) filePick.onchange = () => { readUnitMix(filePick.files && filePick.files[0]); filePick.value = ''; };
      const dropZone = node.querySelector('.deal-schedule');
      if (dropZone) {
        dropZone.ondragover = (event) => { event.preventDefault(); dropZone.classList.add('sch-drop'); };
        dropZone.ondragleave = () => dropZone.classList.remove('sch-drop');
        dropZone.ondrop = (event) => { event.preventDefault(); dropZone.classList.remove('sch-drop'); readUnitMix(event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0]); };
      }
      const sheetPick = node.querySelector('#sch-file-sheet');
      if (sheetPick) sheetPick.onchange = () => { schFile.pick = Number(sheetPick.value) || 0; schedulePaint(); };
      const useFile = (replace) => {
        const got = S.parse(schFile.sheets[schFile.pick].text);
        if (!got.rows.length) return;
        write((file) => { file.schedule = replace ? got.rows : schRows().concat(got.rows); });
        schNote = got.rows.length + (got.rows.length === 1 ? ' home' : ' homes') + ' brought in from ' + schFile.name + ' (' + schFile.sheets[schFile.pick].name + '). ' + (got.notes || []).join(' ') + ' Untick any you are not buying.';
        schFile = null;
        rerun();
      };
      schBtn('sch-file-use', () => useFile(true));
      schBtn('sch-file-add', () => useFile(false));
      schBtn('sch-file-cancel', () => { schFile = null; schedulePaint(); });
      schBtn('sch-paste-add', () => usePaste(false));
      schBtn('sch-add', () => { write(() => { schRows().push(S.blankRow()); }); schNote = ''; rerun(); });
      schBtn('sch-from-homes', () => {
        const homes = (deal && deal.homes) || (catalogue && catalogue.homes) || [];
        write((file) => { file.schedule = S.fromHomes(homes); });
        schNote = 'Filled from the homes in this file. Add the price for each home, and the works, voids and costs if you have them.';
        rerun();
      });
      schBtn('sch-clear', () => {
        if (!window.confirm('Clear the property schedule? The totals typed below will be used again.')) return;
        write((file) => { delete file.schedule; });
        schNote = '';
        rerun();
      });
      node.querySelectorAll('[data-sch-on]').forEach((box) => box.onchange = () => {
        const row = schRows()[Number(box.dataset.schOn)];
        if (!row) return;
        write(() => { row.on = box.checked; });
        rerun();
      });
      node.querySelectorAll('[data-sch-del]').forEach((button) => button.onclick = () => {
        write(() => { schRows().splice(Number(button.dataset.schDel), 1); });
        if (!deal.schedule.length) { delete deal.schedule; remember(); }
        rerun();
      });
      node.querySelectorAll('[data-sch]').forEach((input) => input.onchange = () => {
        const [i, key] = input.dataset.sch.split('|');
        const row = schRows()[Number(i)];
        if (!row) return;
        const raw = input.value.trim();
        let value = raw;
        if (key !== 'label' && key !== 'renewal') {
          value = S.number(raw);
          if (raw !== '' && value === '') { schedulePaint(); return; }
          if ((key === 'voidsPct' || key === 'costsPct') && value !== '' && (value < 0 || value > 100)) { schedulePaint(); return; }
          if (value !== '' && value < 0) { schedulePaint(); return; }
        }
        write(() => { row[key] = value; });
        rerun();
      });
    }
    setDeal('deal-entry-yield', (value) => { write((file) => { file.portfolio.entryYieldPct = value; file.portfolio.priceBasis = 'yield'; }); });
    setDeal('deal-homes', (value) => { write((file) => { file.portfolio.homes = value; }); });
    setDeal('deal-price', (value) => { write((file) => { file.portfolio.price = value; file.portfolio.priceBasis = 'price'; }); });
    setDeal('deal-rent', (value) => { write((file) => { file.portfolio.annualRent = value; }); });
    setDeal('deal-fees', (value) => {
      if (engaged) write((file) => { file.costs.purchaseCostsPct = value; });
      else UW.state.acqCostsPct = Number(value) || 0;
    });
    setDeal('deal-capex', (value) => {
      if (engaged) write((file) => { file.costs.handbackCapex = value; });
      else UW.state.capex = Number(value) || 0;
    });
    setDeal('deal-opex', (value) => {
      if (engaged) write((file) => { file.costs.runningCostsPct = value; });
      else UW.state.opexMargin = Number(value);
    });
    setDeal('deal-ltv', (value) => {
      if (engaged) write((file) => { file.debt.ltvPct = value; });
      else UW.state.ltv = Number(value) || 0;
    });
    setDeal('deal-interest', (value) => {
      if (engaged) write((file) => { file.debt.debtRatePct = value; });
      else UW.state.interest = Number(value) || 0;
    });
    setDeal('deal-opex-gbp', (value) => write((file) => { file.costs.runningCostsGbp = value; }));
    setDeal('deal-laurito-acq', (value) => write((file) => { file.costs.lauritoAcquisitionPct = value; }));
    setDeal('deal-laurito-annual', (value) => write((file) => { file.costs.lauritoAnnualPct = value; }));
    setDeal('deal-laurito-disposal', (value) => write((file) => { file.costs.lauritoDisposalPct = value; }));
    setDeal('deal-sale-costs', (value) => write((file) => { file.costs.saleCostsPct = value; }));
    setDeal('deal-void-months', (value) => write((file) => { file.costs.holdingVoidMonths = value; }));
    setDeal('deal-hold-months', (value) => write((file) => { file.debt.holdMonths = value; }));
    setDeal('deal-completion', (value) => write((file) => { file.assumptions.completionMonth = value; }));
    setDeal('deal-down-exit', (value) => write((file) => { file.assumptions.downsideExitYieldPct = value; }));
    setDeal('deal-down-rent', (value) => write((file) => { file.assumptions.downsideRentCutPct = value; }));
    setDeal('deal-break', (value) => write((file) => { file.incomeHold.leaseBreakMonths = value; }));
    setDeal('deal-landlord-notice', (value) => write((file) => { file.incomeHold.landlordBreakNoticeMonths = value; }));
    setDeal('deal-operator-notice', (value) => write((file) => { file.incomeHold.operatorBreakNoticeMonths = value; }));
    setDeal('deal-vp', (value) => write((file) => { file.vacantPossession.value = value; }));
    setDeal('deal-sale-month', (value) => write((file) => { file.vacantPossession.saleMonth = value; }));
    setDeal('deal-rent-months', (value) => write((file) => { file.vacantPossession.rentMonthsBeforeSale = value; }));
    setDeal('deal-vp-void', (value) => write((file) => { file.vacantPossession.voidMonths = value; }));
    const bindSelect = (id, apply) => {
      const input = node.querySelector('#' + id);
      if (!input) return;
      input.onchange = () => { write(apply); if (typeof uwUpdate === 'function') uwUpdate(); else schedulePaint(); };
    };
    bindSelect('deal-opex-basis', (file) => {
      const gbp = node.querySelector('#deal-opex-basis').value === '£ a year';
      file.costs.runningCostsBasis = gbp ? 'gbp' : 'pct';
      // Carry the figure across so switching does not lose it.
      const rentNow = Number(file.portfolio.annualRent) || 0;
      if (gbp && (file.costs.runningCostsGbp === '' || file.costs.runningCostsGbp == null) && rentNow > 0 && file.costs.runningCostsPct !== '') file.costs.runningCostsGbp = Math.round(rentNow * Number(file.costs.runningCostsPct) / 100);
      if (!gbp && file.costs.runningCostsGbp !== '' && rentNow > 0) file.costs.runningCostsPct = Math.round(Number(file.costs.runningCostsGbp) / rentNow * 1000) / 10;
    });
    bindSelect('deal-rent-basis', (file) => { file.portfolio.rentBasis = node.querySelector('#deal-rent-basis').value === 'Net of management' ? 'net' : 'gross'; });
    bindSelect('deal-occupier', (file) => { file.portfolio.leaseRoute = node.querySelector('#deal-occupier').value; });
    bindSelect('deal-rent-source', (file) => { file.portfolio.rentSource = node.querySelector('#deal-rent-source').value; if (file.portfolio.rentSource === 'lha' && !file.portfolio.lhaArea) file.portfolio.lhaArea = lhaAreaName(file); });
    bindSelect('deal-sch-price', (file) => {
      file.portfolio.schedulePrice = node.querySelector('#deal-sch-price').value;
      // Start the whole-portfolio price at the schedule's total, so nothing jumps.
      if (file.portfolio.schedulePrice === 'whole') { const r = resolve(Object.assign({}, file, {portfolio: Object.assign({}, file.portfolio, {schedulePrice: 'sum'})})); if (!(Number(file.portfolio.price) > 0) && r && r._schedule) file.portfolio.price = r._schedule.price; }
    });
    bindSelect('deal-lha-area', (file) => { file.portfolio.lhaArea = node.querySelector('#deal-lha-area').value; });
    bindSelect('deal-lha-basis', (file) => { file.portfolio.lhaBasis = node.querySelector('#deal-lha-basis').value; });
    setDeal('deal-loan-fee', (value) => { write((file) => { file.debt.feePct = value; }); });
    setDeal('deal-rent-growth', (value) => { write((file) => { file.assumptions.rentGrowthPct = value; }); });
    setDeal('deal-buyer-costs', (value) => { write((file) => { file.assumptions.purchaserCostsPct = value; }); });
    setDeal('deal-beds', (value) => { write((file) => { file.portfolio.defaultBeds = value; }); });
    [['deal-dl-mgmt', 'mgmtPct'], ['deal-dl-maint', 'maintPct'], ['deal-dl-voids', 'voidsPct'], ['deal-dl-bad', 'badDebtPct'], ['deal-dl-repairs', 'perHomeGbp']].forEach(([id, key]) => {
      setDeal(id, (value) => { write((file) => { file.directLet = Object.assign(directOf(file), {[key]: String(value).replace(/[£,%\s]/g, '')}); }); });
    });
    bindSelect('deal-price-basis', (file) => { file.portfolio.priceBasis = node.querySelector('#deal-price-basis').value === 'An entry NIY' ? 'yield' : 'price'; if (file.portfolio.priceBasis === 'yield' && !(Number(file.portfolio.entryYieldPct) > 0)) file.portfolio.entryYieldPct = 6; });
    bindSelect('deal-exit-basis', (file) => { file.assumptions.exitYieldBasis = node.querySelector('#deal-exit-basis').value === 'Same as the entry NIY' ? 'entry' : 'typed'; if (file.assumptions.exitYieldBasis === 'typed' && !(Number(file.assumptions.exitYieldPct) > 0)) file.assumptions.exitYieldPct = 6; });
    bindSelect('deal-route', (file) => { file.portfolio.route = node.querySelector('#deal-route').value === 'Sell vacant' ? 'vacant' : 'income'; });
    const passBtn = node.querySelector('#deal-pass-run');
    if (passBtn) passBtn.onclick = () => {
      passBtn.disabled = true;
      passBtn.textContent = 'Working it out…';
      setTimeout(() => {
        const key = passShown;
        passOut = passWork();
        passKey = key;
        schedulePaint();
      }, 20);
    };
    const example = node.querySelector('#deal-example');
    if (example) example.onchange = () => {
      if (!loadExample(example.value)) clearDeal();
    };
    node.querySelectorAll('[data-deal-scenario]').forEach((button) => button.onclick = () => {
      if (!catalogue) return;
      deal = mergeScenario(catalogue, button.dataset.dealScenario);
      engaged = true;
      fileMessage = '';
      remember();
      if (typeof uwUpdate === 'function') uwUpdate();
      else schedulePaint();
    });
    const loadBtn = node.querySelector('#deal-load');
    const fileInput = node.querySelector('#deal-file');
    if (loadBtn && fileInput) loadBtn.onclick = () => fileInput.click();
    if (fileInput) fileInput.onchange = () => {
      const picked = fileInput.files && fileInput.files[0];
      if (!picked) return;
      const reader = new FileReader();
      reader.onload = () => ingest(String(reader.result || ''), picked.name);
      reader.readAsText(picked);
    };
    const noteBtn = node.querySelector('#deal-note');
    if (noteBtn) noteBtn.onclick = () => { if (window.DealNote) window.DealNote.open(); };
    const xlsxBtn = node.querySelector('#deal-xlsx');
    if (xlsxBtn) xlsxBtn.onclick = () => {
      if (!window.DealNote) return;
      const msg = node.querySelector('#deal-export-msg');
      xlsxBtn.disabled = true;
      if (msg) msg.textContent = 'Building the workbook…';
      Promise.resolve(window.DealNote.exportModel()).then((out) => { if (msg) msg.textContent = out ? 'Downloaded ' + out.name : ''; }).catch((error) => { if (msg) msg.textContent = 'Export failed: ' + (error && error.message || error); }).then(() => { xlsxBtn.disabled = false; });
    };
    const saveBtn = node.querySelector('#deal-save');
    if (saveBtn) saveBtn.onclick = () => downloadDeal();
    const gridAxisPick = node.querySelector('#deal-grid-axis');
    if (gridAxisPick) gridAxisPick.onchange = () => { gridAxis = gridAxisPick.value; schedulePaint(); };
    const gridValuePick = node.querySelector('#deal-grid-value');
    if (gridValuePick) gridValuePick.onchange = () => { gridValue = gridValuePick.value; schedulePaint(); };
    const savedPick = node.querySelector('#deal-saved');
    if (savedPick) savedPick.onchange = () => {
      const chosen = library().find((item) => item.name === savedPick.value);
      if (chosen) useParsed(JSON.parse(JSON.stringify(chosen.deal)));
    };
    const keepBtn = node.querySelector('#deal-keep');
    if (keepBtn) keepBtn.onclick = () => saveDeal(true);
    const dropBtn = node.querySelector('#deal-drop');
    if (dropBtn) dropBtn.onclick = () => {
      if (!deal || !deal.title || !window.confirm('Remove "' + deal.title + '" from the saved deals on this computer? The deal stays open.')) return;
      dropDeal(deal.title);
      fileMessage = 'Removed from the saved deals on this computer.';
      schedulePaint();
    };
    const whoBtn = node.querySelector('#deal-who');
    if (whoBtn) whoBtn.onclick = () => { askWho(true); schedulePaint(); };
    const quickSave = node.querySelector('#deal-quick-save');
    if (quickSave) quickSave.onclick = () => saveDeal();
    const teamShow = node.querySelector('#deal-team-show');
    if (teamShow) teamShow.onclick = async () => { const out = await teamRefresh(); if (out.error) { fileMessage = teamErr(out.error); schedulePaint(); } };
    node.querySelectorAll('[data-team-open]').forEach((button) => button.onclick = () => teamOpen(button.dataset.teamOpen));
    node.querySelectorAll('[data-cmp]').forEach((box) => box.onchange = () => {
      const key = box.dataset.cmp;
      cmp.picked = box.checked ? cmp.picked.concat([key]).slice(0, CMP_MAX) : cmp.picked.filter((k) => k !== key);
      cmp.msg = '';
      paint();
    });
    const cmpRunBtn = node.querySelector('#cmp-run');
    if (cmpRunBtn) cmpRunBtn.onclick = () => cmpGo();
    const cmpTeam = node.querySelector('#cmp-team');
    if (cmpTeam) cmpTeam.onclick = async () => { const out = await teamRefresh(); if (out.error) { cmp.msg = teamErr(out.error); schedulePaint(); } };
    const teamDropBtn = node.querySelector('#deal-team-drop');
    if (teamDropBtn) teamDropBtn.onclick = () => teamDrop(deal && deal.title);
    const clearBtn = node.querySelector('#deal-clear');
    if (clearBtn) clearBtn.onclick = () => clearDeal();
    const body = document.getElementById('deal_body');
    if (body && !body.closest('details.deal-model')) {
      const details = document.createElement('details');
      details.className = 'bd-fold deal-model sheet-keep';
      const summary = document.createElement('summary');
      summary.textContent = 'Show the full underwriting model';
      body.parentNode.insertBefore(details, body);
      details.appendChild(summary);
      details.appendChild(body);
    }
  }
  function boot() {
    fetch('data/rents/landlord-rent-card.json?v=20261213', {cache: 'no-store'}).then((response) => response.ok ? response.json() : null).then((card) => { rentCard = card; schedulePaint(); }).catch(() => { rentCard = null; });
    fetch('data/market-entry/gates.json?v=20261203-excel', {cache: 'no-store'}).then((response) => response.json()).then((data) => {
      config = data;
      originalAnchors = JSON.parse(JSON.stringify(config.anchors));
      originalHurdles = hurdlesNow();
      loadLocal();
      restoreDeal();
      paint();
    }).catch(() => {
      const node = host();
      if (node) node.innerHTML = '<p>The gate file did not load.</p>';
    });
  }
  const previous = window.uwUpdate;
  window.uwUpdate = function () {
    const out = typeof previous === 'function' ? previous.apply(this, arguments) : undefined;
    schedulePaint();
    return out;
  };
  const previousMode = window.viewMode;
  if (typeof previousMode === 'function') {
    window.viewMode = function (mode) {
      const out = previousMode.apply(this, arguments);
      if (mode === 'deal') setTimeout(paint, 50);
      return out;
    };
  }
  boot();
  window.lcGates = {paint, current, loadExample, yields: () => ({entry: entryYield, exit: typeof UW !== 'undefined' && UW.state ? Number(UW.state.exitYield) : null, same: exitSameAsEntry}), load: (obj, scenarioId) => useParsed(obj, scenarioId), figures: () => lastFigures, pass: () => passWork(), grid: (axis) => sensitivityGrid(axis || gridAxis), need: NEED, plain: PLAIN, rentCard: () => rentCard, model: () => (typeof UW !== 'undefined' ? UW : null),
    evaluate, compareRun: (name, raw) => cmpRun(name, raw), raw: () => (engaged && deal ? JSON.parse(JSON.stringify(catalogue || deal)) : null),
    loaded: () => (engaged && deal ? {title: deal.title || (catalogue && catalogue.title) || '', scenario: deal.activeScenario || '', scenarios: catalogue && catalogue.scenarios ? catalogue.scenarios.map((x) => ({id: x.id, name: x.name, why: x.why || '', result: x.result || null})) : [], price: resolve(deal).portfolio.price, rent: resolve(deal).portfolio.annualRent, scheduleRows: Array.isArray(deal.schedule) ? deal.schedule.length : 0} : null), examples: () => EXAMPLES.map((item) => ({id: item.id, title: item.title})), exampleId: () => (engaged && catalogue && catalogue.id) || ''};
})();
