/* Deal story for the model output: the lease profile, the rental income and where the value comes from.
   Every figure is read from a QuickModel result; nothing is assumed here. The first three functions are pure
   sums (tested in deal-story.test.cjs); html() draws them. */
(function (root) {
  'use strict';

  const SAME = 0.005;
  function fin(value) { return typeof value === 'number' && Number.isFinite(value); }

  // The passing rent month by month, as runs of equal rent. A run of nil rent at the start is the rent-free period.
  function lease(out, opts) {
    const rows = (out && out.rows) || [];
    const o = opts || {};
    const steps = [];
    rows.forEach((row) => {
      const rentPa = row.rent * 12;
      const last = steps[steps.length - 1];
      if (last && Math.abs(last.rentPa - rentPa) <= SAME * 12) last.to = row.month;
      else steps.push({from: row.month, to: row.month, label: row.label, rentPa});
    });
    const paying = steps.filter((step) => step.rentPa > SAME);
    const rentFreeMonths = steps.length && steps[0].rentPa <= SAME ? steps[0].to - steps[0].from + 1 : 0;
    const startRentPa = paying.length ? paying[0].rentPa : null;
    const exitRentPa = rows.length ? rows[rows.length - 1].rent * 12 : null;
    const events = [];
    steps.forEach((step, index) => {
      if (!index) return;
      const before = steps[index - 1].rentPa;
      if (before <= SAME && step.rentPa > SAME) events.push({month: step.from, label: step.label, kind: 'rentStarts', rentPa: step.rentPa, changePct: null});
      else if (step.rentPa <= SAME) events.push({month: step.from, label: step.label, kind: 'rentStops', rentPa: 0, changePct: null});
      else events.push({month: step.from, label: step.label, kind: step.rentPa > before ? 'up' : 'down', rentPa: step.rentPa, changePct: (step.rentPa / before - 1) * 100});
    });
    const holdYears = rows.length / 12;
    const leaseYears = fin(o.leaseYears) && o.leaseYears > 0 ? o.leaseYears : null;
    const leftAtSale = leaseYears == null ? null : leaseYears - holdYears;
    return {
      months: rows.length, holdYears, steps, events, rentFreeMonths, startRentPa, exitRentPa,
      growthPct: startRentPa > 0 && fin(exitRentPa) ? (exitRentPa / startRentPa - 1) * 100 : null,
      leaseYears, leftAtSale,
      leaseMin: fin(o.leaseMin) && o.leaseMin > 0 ? o.leaseMin : null,
      meetsMin: leftAtSale == null || !(o.leaseMin > 0) ? null : leftAtSale + 1e-8 >= o.leaseMin
    };
  }

  // Each year's rent and what is left of it: after running and lease costs (NOI), then after debt service.
  function income(out) {
    const rows = (out && out.rows) || [];
    const years = [];
    rows.forEach((row) => {
      const index = Math.floor((row.month - 1) / 12);
      if (!years[index]) years[index] = {year: index + 1, from: row.label, to: row.label, months: 0, rent: 0, opex: 0, leaseCosts: 0, noi: 0, debtService: 0, afterDebt: 0};
      const year = years[index];
      year.to = row.label;
      year.months += 1;
      year.rent += row.rent;
      year.opex += row.opex;
      year.leaseCosts += (row.headlease || 0) + (row.ground || 0) + (row.service || 0);
      year.noi += row.noi;
      year.debtService += row.debtService || 0;
      year.afterDebt += row.noi - (row.debtService || 0);
    });
    const total = {rent: 0, opex: 0, leaseCosts: 0, noi: 0, debtService: 0, afterDebt: 0};
    years.forEach((year) => { Object.keys(total).forEach((key) => { total[key] += year[key]; }); });
    return {years, total, margin: total.rent > 0 ? total.noi / total.rent : null};
  }

  // The profit, step by step. Income, then the change in value split into income growth and the yield moving,
  // then the costs of buying, building and selling, then debt. The steps add up to the model's own profit.
  function value(out) {
    if (!out || !out.ok) return null;
    const noiTotal = out.rows.reduce((sum, row) => sum + row.noi, 0);
    const change = out.exitValue - out.price;
    const entryYield = out.price > 0 && out.noi1 > 0 ? out.noi1 / out.price : null;
    const exitYield = out.exitBasis === 'yield' && out.exitValue > 0 ? out.exitNoi / out.exitValue : null;
    const items = [{key: 'income', label: 'Net income over the hold', value: noiTotal}];
    let growth = null;
    let shift = null;
    if (entryYield != null && exitYield != null) {
      growth = (out.exitNoi - out.noi1) / entryYield;
      shift = change - growth;
      items.push({key: 'growth', label: 'Value from income growing', value: growth});
      items.push({key: 'yield', label: 'Value from the yield moving', value: shift});
    } else items.push({key: 'change', label: 'Change in value', value: change});
    let other = 0;
    (out.otherGains || []).forEach((gain) => { if (Math.abs(gain.value) > 0.5) { other += gain.value; items.push({key: 'other', label: gain.label, value: gain.value}); } });
    items.push({key: 'buy', label: 'Purchase costs', value: -out.purchaseCosts});
    if (out.totalCapex > 0.5) items.push({key: 'capex', label: 'Capex', value: -out.totalCapex});
    if (out.saleCosts > 0.5) items.push({key: 'sell', label: 'Sale costs', value: -out.saleCosts});
    const unlevered = noiTotal + change + other - out.purchaseCosts - (out.totalCapex || 0) - out.saleCosts;
    items.push({key: 'unlevered', label: 'Profit before debt', value: unlevered, total: true});
    const geared = out.debt > 0.5 || out.devDebt > 0.5;
    if (geared) {
      items.push({key: 'debt', label: 'Interest and loan fees', value: out.profit - unlevered});
      items.push({key: 'levered', label: 'Profit to equity', value: out.profit, total: true});
    }
    const gain = noiTotal + change + other;
    return {
      items, noiTotal, change, growth, shift, unlevered, months: out.rows.length,
      entryYield: fin(out.entryYieldShown) ? out.entryYieldShown : entryYield, exitYield: fin(out.exitYieldShown) ? out.exitYieldShown : exitYield, levered: geared ? out.profit : unlevered, geared,
      incomeShare: noiTotal > 0 && change >= 0 && gain > 0 ? noiTotal / gain : null
    };
  }

  // The main appraisal model keeps a monthly schedule with costs as negative numbers. Read it into the same shape
  // as a QuickModel result, so the three views above work for both models.
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fromSchedule(base, info) {
    const schedule = base && Array.isArray(base.schedule) ? base.schedule : [];
    const o = info || {};
    if (schedule.length < 2 || (base.errors && base.errors.length)) return {ok: false};
    const total = (key) => schedule.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
    const rows = schedule.filter((row) => row.m >= 1).map((row) => {
      const parts = String(row.date || '').split('-');
      return {
        month: row.m, label: parts.length >= 2 ? MONTHS[Number(parts[1]) - 1] + ' ' + parts[0] : 'Month ' + row.m,
        rent: row.rent || 0, opex: -(row.opex || 0), headlease: 0, ground: 0, service: 0, noi: row.noi || 0, debtService: -(row.interest || 0)
      };
    });
    const exitValue = total('exitSale');
    // If the sale is not the exit income at the exit yield (a short lease caps it at vacant value), do not call the change a yield move.
    const expected = o.exitYieldPct > 0 && base.exitNoi > 0 ? base.exitNoi / (o.exitYieldPct / 100) / (1 + (o.purchaserPct || 0) / 100) : null;
    const atYield = expected != null && exitValue > 0 && Math.abs(exitValue / expected - 1) < 0.01;
    const shared = total('soSale');
    return {
      ok: true, rows, months: rows.length,
      price: -(total('deposit') + total('balance')), purchaseCosts: -(total('tax') + total('fees')), totalCapex: -total('capex'),
      noi1: base.noi, exitNoi: base.exitNoi, exitValue, exitBasis: atYield ? 'yield' : 'value',
      saleCosts: -(total('saleCosts') + total('exitCosts')), otherGains: shared > 0.5 ? [{label: 'Shared ownership sales', value: shared}] : [],
      profit: base.levered ? base.levered.profit : null, debt: base.debt || 0, devDebt: 0,
      entryYieldShown: atYield && o.entryYieldPct > 0 ? o.entryYieldPct / 100 : null, exitYieldShown: atYield && o.exitYieldPct > 0 ? o.exitYieldPct / 100 : null
    };
  }

  /* ---------- drawing ---------- */

  const BLUE = '#257de0';
  const ORANGE = '#f47230';
  const INK = '#021a2b';
  const MUTED = '#5b6472';
  const SOFT = '#c7d2df';

  function esc(text) { return String(text == null ? '' : text).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
  function money(v) { return !fin(v) ? 'n/a' : (v < -0.5 ? '−' : '') + '£' + Math.abs(Math.round(v)).toLocaleString('en-GB'); }
  function short(v) {
    if (!fin(v)) return 'n/a';
    const a = Math.abs(v);
    const sign = v < -0.5 ? '−' : '';
    if (a >= 1e9) return sign + '£' + (a / 1e9).toFixed(2) + 'bn';
    if (a >= 1e6) return sign + '£' + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2) + 'm';
    if (a >= 1e4) return sign + '£' + Math.round(a / 1e3) + 'k';
    if (a >= 1e3) return sign + '£' + (a / 1e3).toFixed(1) + 'k';
    return sign + '£' + Math.round(a);
  }
  function signed(v) { return !fin(v) ? 'n/a' : (v > 0.5 ? '+' : '') + short(v); }
  function years(v) { return !fin(v) ? 'n/a' : (Math.round(v * 10) / 10).toLocaleString('en-GB') + (Math.abs(v - 1) < 0.05 ? ' year' : ' years'); }
  function pc(v, digits) { return !fin(v) ? 'n/a' : v.toFixed(digits == null ? 1 : digits) + '%'; }
  function nice(max) {
    if (!(max > 0)) return 1;
    const pow = Math.pow(10, Math.floor(Math.log10(max)));
    const unit = max / pow;
    return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((step) => unit <= step + 1e-9) * pow;
  }
  function fact(label, text, small) { return '<div class="ds-fact"><span>' + esc(label) + '</span><b>' + esc(text) + '</b>' + (small ? '<small>' + esc(small) + '</small>' : '') + '</div>'; }

  function boxWidth(opts) {
    if (opts && opts.width > 0) return opts.width;
    return typeof window !== 'undefined' && window.innerWidth ? Math.min(1100, window.innerWidth - 32) : 760;
  }
  function reviewText(state, profile) {
    const every = Number(state.reviewEvery);
    if (state.reviewType === 'index') return ['Every ' + every + (every === 1 ? ' year' : ' years'), 'Linked to the index'];
    if (state.reviewType === 'fixed') return ['Every ' + every + (every === 1 ? ' year' : ' years'), 'Fixed uplift ' + (state.reviewUpliftPct || 0) + '%'];
    const growth = Number(state.growthPct);
    if (growth > 0 || growth < 0) return ['Every year', pc(growth, growth % 1 ? 1 : 0) + ' assumed growth'];
    return [profile.events.some((e) => e.kind === 'up' || e.kind === 'down') ? 'As modelled' : 'None', 'Rent is flat over the hold'];
  }

  function leaseCard(state, out, opts) {
    const p = lease(out, opts);
    if (!p.months) return '';
    const review = reviewText(state, p);
    const W = Math.round(Math.max(320, Math.min(1100, boxWidth(opts) - 38))), H = W < 480 ? 190 : 230, L = 52, R = 14, T = 26, B = 30;
    const top = nice(Math.max.apply(null, p.steps.map((s) => s.rentPa)) * 1.18);
    const x = (month) => L + (W - L - R) * (month / p.months);
    const y = (v) => T + (H - T - B) * (1 - v / top);
    let grid = '';
    for (let i = 0; i <= 4; i++) {
      const v = top * i / 4;
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="#e6ebf1"/>' +
        '<text x="' + (L - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">' + esc(short(v)) + '</text>';
    }
    let ticks = '';
    const yearStep = p.holdYears <= 6 ? 1 : p.holdYears <= 12 ? 2 : p.holdYears <= 25 ? 5 : 10;
    for (let yr = 0; yr * 12 <= p.months; yr += yearStep) {
      ticks += '<text x="' + x(yr * 12).toFixed(1) + '" y="' + (H - 9) + '" text-anchor="' + (yr === 0 ? 'start' : yr * 12 === p.months ? 'end' : 'middle') + '" font-size="11" fill="' + MUTED + '">' + (yr === 0 ? 'Entry' : 'Year ' + yr) + '</text>';
    }
    let area = 'M' + x(0).toFixed(1) + ',' + y(0).toFixed(1);
    let path = '';
    p.steps.forEach((step, index) => {
      const x0 = x(step.from - 1).toFixed(1), x1 = x(step.to).toFixed(1), yy = y(step.rentPa).toFixed(1);
      path += (index ? 'L' : 'M') + x0 + ',' + yy + 'L' + x1 + ',' + yy;
      area += 'L' + x0 + ',' + yy + 'L' + x1 + ',' + yy;
    });
    area += 'L' + x(p.months).toFixed(1) + ',' + y(0).toFixed(1) + 'Z';
    let free = '';
    if (p.rentFreeMonths) {
      const x1 = x(p.rentFreeMonths);
      free = '<rect x="' + L + '" y="' + T + '" width="' + (x1 - L).toFixed(1) + '" height="' + (H - T - B) + '" fill="url(#ds_hatch)"/>' +
        '<text x="' + (L + 6) + '" y="' + (T + 14) + '" font-size="11" font-weight="600" fill="' + INK + '">Rent-free ' + p.rentFreeMonths + (p.rentFreeMonths === 1 ? ' month' : ' months') + '</text>';
    }
    const labelled = p.events.filter((e) => e.kind === 'up' || e.kind === 'down');
    const showLabels = labelled.length <= 8;
    let marks = '';
    p.events.forEach((event) => {
      const cx = x(event.month - 1).toFixed(1), cy = y(event.rentPa).toFixed(1);
      const tip = event.label + ': ' + (event.kind === 'rentStarts' ? 'rent starts at ' + money(event.rentPa) + ' a year' : event.kind === 'rentStops' ? 'rent stops' : 'rent ' + (event.kind === 'up' ? 'rises ' : 'falls ') + pc(Math.abs(event.changePct)) + ' to ' + money(event.rentPa) + ' a year');
      marks += '<circle cx="' + cx + '" cy="' + cy + '" r="4.5" fill="#fff" stroke="' + BLUE + '" stroke-width="2"/>' +
        '<circle class="ds-hit" data-tip="' + esc(tip) + '" cx="' + cx + '" cy="' + cy + '" r="13" fill="transparent"/>';
      if (showLabels && (event.kind === 'up' || event.kind === 'down')) marks += '<text x="' + cx + '" y="' + (Number(cy) - 9).toFixed(1) + '" text-anchor="middle" font-size="11" font-weight="600" fill="' + INK + '">' + (event.changePct > 0 ? '+' : '−') + pc(Math.abs(event.changePct)) + '</text>';
    });
    const breakAt = opts && opts.breakMonths > 0 ? Number(opts.breakMonths) : null;
    if (breakAt != null && breakAt < p.months) {
      const bx = x(breakAt).toFixed(1);
      marks += '<line x1="' + bx + '" x2="' + bx + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + ORANGE + '" stroke-width="2" stroke-dasharray="2 4"/>' +
        '<text x="' + (Number(bx) + 6) + '" y="' + (H - B - 8) + '" font-size="11" font-weight="600" fill="' + INK + '">First break, month ' + breakAt + '</text>';
    }
    const svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Passing rent over the hold, from ' + esc(money(p.startRentPa)) + ' to ' + esc(money(p.exitRentPa)) + ' a year">' +
      '<defs><pattern id="ds_hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#f3f5f8"/><line x1="0" y1="0" x2="0" y2="7" stroke="#d3dae4" stroke-width="2"/></pattern></defs>' +
      grid + free + '<path d="' + area + '" fill="' + BLUE + '" opacity=".1"/><path d="' + path + '" fill="none" stroke="' + BLUE + '" stroke-width="2.5" stroke-linejoin="round"/>' + marks +
      '<line x1="' + (W - R) + '" x2="' + (W - R) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + INK + '" stroke-dasharray="3 3"/>' +
      '<text x="' + (W - R - 6) + '" y="' + (T - 9) + '" text-anchor="end" font-size="11" font-weight="600" fill="' + INK + '">Sale · ' + esc(short(p.exitRentPa)) + ' a year</text>' +
      ticks + '</svg>';
    let term;
    if (p.leaseYears == null) {
      term = '<div class="ds-term"><div class="ds-termbar"><i class="ds-hold" style="width:100%"></i></div><p><b>Hold ' + esc(years(p.holdYears)) + '.</b> Lease length is not set, so the term left at sale is unknown. ' + esc((opts && opts.leaseHint) || 'Type it under Lease, areas, capex and debt timing.') + '</p></div>';
    } else {
      const span = Math.max(p.leaseYears, p.holdYears);
      const holdW = Math.min(100, p.holdYears / span * 100);
      const verdict = p.leftAtSale < 0
        ? 'The lease ends ' + years(-p.leftAtSale) + ' before the sale.'
        : years(p.leftAtSale) + ' left at sale' + (p.meetsMin == null ? '.' : p.meetsMin ? ', above the ' + p.leaseMin + '-year minimum for a long income price.' : ', below the ' + p.leaseMin + '-year minimum for a long income price.');
      term = '<div class="ds-term"><div class="ds-termbar" role="img" aria-label="Hold ' + esc(years(p.holdYears)) + ' of a ' + esc(years(p.leaseYears)) + ' lease"><i class="ds-hold" style="width:' + holdW.toFixed(2) + '%"></i>' + (p.leftAtSale > 0 ? '<i class="ds-left" style="width:' + (100 - holdW).toFixed(2) + '%"></i>' : '') + '</div>' +
        '<div class="ds-termkey"><span><i class="ds-hold"></i>Hold ' + esc(years(p.holdYears)) + '</span><span><i class="ds-left"></i>Lease left at sale</span></div>' +
        '<p><b class="' + (p.meetsMin === false || p.leftAtSale < 0 ? 'ds-bad' : '') + '">' + esc(verdict.charAt(0).toUpperCase() + verdict.slice(1)) + '</b> ' + esc(years(p.leaseYears).replace(/^(\S+) /, '$1-').replace(/s$/, '')) + ' lease from rent start.</p></div>';
    }
    return '<section class="ds-card ds-wide"><div class="ds-head"><h3>Lease profile</h3><p>The rent the lease pays, month by month, from entry to sale.</p></div>' +
      '<div class="ds-facts">' +
      fact('Route', state.route || 'Not set') +
      fact('Rent at start', short(p.startRentPa), 'a year' + (p.rentFreeMonths ? ', after ' + p.rentFreeMonths + ' rent-free' : '')) +
      fact('Rent at sale', short(p.exitRentPa), p.growthPct == null ? '' : (Math.abs(p.growthPct) < 0.05 ? 'no change' : (p.growthPct > 0 ? '+' : '−') + pc(Math.abs(p.growthPct)) + ' over the hold')) +
      fact('Rent reviews', review[0], review[1]) +
      fact('Lease left at sale', p.leftAtSale == null ? 'Not set' : p.leftAtSale < 0 ? 'Ended' : years(p.leftAtSale), p.leaseYears == null ? '' : 'of ' + years(p.leaseYears)) +
      (opts && opts.breakMonths != null ? fact('First break', opts.breakMonths > 0 ? 'Month ' + opts.breakMonths : 'None set', opts.breakMonths > 0 ? (opts.breakMonths < p.months ? 'inside the hold' : 'after the sale') : '') : '') +
      (opts && opts.rentStatus ? fact('Rent status', opts.rentStatus) : '') +
      '</div><div class="ds-plot">' + svg + '</div>' + term + '</section>';
  }

  function incomeCard(out, opts) {
    const data = income(out);
    if (!data.years.length) return '';
    const full = boxWidth(opts);
    const W = Math.round(Math.max(300, Math.min(640, (full >= 720 ? (full - 12) / 2 : full) - 38))), H = 230, L = 46, R = 8, T = 12, B = 26;
    const n = data.years.length;
    const low = Math.min(0, Math.min.apply(null, data.years.map((yr) => Math.min(yr.noi, yr.afterDebt))));
    const top = nice(Math.max.apply(null, data.years.map((yr) => yr.rent)) * 1.05);
    const bottom = low < 0 ? -nice(-low) : 0;
    const y = (v) => T + (H - T - B) * (1 - (v - bottom) / (top - bottom));
    const slot = (W - L - R) / n;
    const bar = Math.max(3, Math.min(34, slot * 0.62));
    let grid = '';
    const lines = 4;
    for (let i = 0; i <= lines; i++) {
      const v = bottom + (top - bottom) * i / lines;
      grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" stroke="#e6ebf1"/><text x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="' + MUTED + '">' + esc(short(v)) + '</text>';
    }
    if (bottom < 0) grid += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="' + MUTED + '"/>';
    const every = n <= 8 ? 1 : n <= 16 ? 2 : 5;
    let bars = '';
    data.years.forEach((yr, index) => {
      const cx = L + slot * (index + 0.5);
      const x0 = cx - bar / 2;
      const noiTop = y(Math.max(0, yr.noi)), zero = y(0), rentTop = y(yr.rent);
      const tip = 'Year ' + yr.year + (yr.months < 12 ? ' (' + yr.months + ' months)' : '') + ' · Rent ' + money(yr.rent) + ' · Costs ' + money(yr.opex + yr.leaseCosts) + ' · NOI ' + money(yr.noi) + (out.debt > 0.5 || out.devDebt > 0.5 ? ' · After debt service ' + money(yr.afterDebt) : '');
      if (yr.noi > 0) bars += '<rect x="' + x0.toFixed(1) + '" y="' + noiTop.toFixed(1) + '" width="' + bar.toFixed(1) + '" height="' + Math.max(0, zero - noiTop).toFixed(1) + '" fill="' + BLUE + '"/>';
      else if (yr.noi < 0) bars += '<rect x="' + x0.toFixed(1) + '" y="' + zero.toFixed(1) + '" width="' + bar.toFixed(1) + '" height="' + (y(yr.noi) - zero).toFixed(1) + '" fill="' + ORANGE + '"/>';
      const costH = noiTop - rentTop - 2;
      if (costH > 0.5) bars += '<rect x="' + x0.toFixed(1) + '" y="' + rentTop.toFixed(1) + '" width="' + bar.toFixed(1) + '" height="' + costH.toFixed(1) + '" rx="2" fill="' + SOFT + '"/>';
      if (out.debt > 0.5 || out.devDebt > 0.5) bars += '<circle cx="' + cx.toFixed(1) + '" cy="' + y(yr.afterDebt).toFixed(1) + '" r="4" fill="' + INK + '" stroke="#fff" stroke-width="2"/>';
      bars += '<rect class="ds-hit" data-tip="' + esc(tip) + '" x="' + (cx - slot / 2).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + (H - T - B) + '" fill="transparent"/>';
      if (index % every === 0 || index === n - 1 && every === 1) bars += '<text x="' + cx.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="' + MUTED + '">' + (n <= 8 ? 'Yr ' : '') + yr.year + '</text>';
    });
    const geared = out.debt > 0.5 || out.devDebt > 0.5;
    const legend = '<div class="ds-key"><span><i style="background:' + BLUE + '"></i>NOI</span><span><i style="background:' + SOFT + '"></i>Running and lease costs</span>' + (geared ? '<span><i class="ds-dot"></i>After debt service</span>' : '') + '</div>';
    const partial = data.years[n - 1].months < 12 ? ' The last bar is ' + data.years[n - 1].months + ' months.' : '';
    return '<section class="ds-card"><div class="ds-head"><h3>Rental income</h3><p>Each year’s rent, and what is left after costs' + (geared ? ' and debt' : '') + '.' + partial + '</p></div>' + legend +
      '<div class="ds-plot"><svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Rent, NOI and cash after debt service by year">' + grid + bars + '</svg></div>' +
      '<dl class="ds-sum"><div><dt>Rent received</dt><dd>' + esc(short(data.total.rent)) + '</dd></div><div><dt>Costs</dt><dd>' + esc(short(-(data.total.opex + data.total.leaseCosts))) + '</dd></div>' +
      '<div><dt>NOI</dt><dd>' + esc(short(data.total.noi)) + (data.margin == null ? '' : '<small>' + pc(data.margin * 100, 0) + ' of rent</small>') + '</dd></div>' +
      (geared ? '<div><dt>After debt service</dt><dd>' + esc(short(data.total.afterDebt)) + '</dd></div>' : '') + '</dl></section>';
  }

  function valueCard(out) {
    const v = value(out);
    if (!v) return '';
    let run = 0, lo = 0, hi = 0;
    const spans = v.items.map((item) => {
      let from, to;
      if (item.total) { from = 0; to = item.value; run = item.value; } else { from = run; to = run + item.value; run = to; }
      lo = Math.min(lo, from, to);
      hi = Math.max(hi, from, to);
      return {from, to};
    });
    const range = hi - lo || 1;
    const pos = (value) => ((value - lo) / range * 100);
    const rows = v.items.map((item, index) => {
      const span = spans[index];
      const left = pos(Math.min(span.from, span.to)), width = Math.max(0.6, Math.abs(span.to - span.from) / range * 100);
      const colour = item.total ? INK : item.value >= 0 ? BLUE : ORANGE;
      let note = '';
      if (item.key === 'yield' && v.entryYield != null) note = Math.abs(v.entryYield - v.exitYield) < 5e-5 ? 'Bought and sold at ' + pc(v.exitYield * 100, 2) : 'Bought at ' + pc(v.entryYield * 100, 2) + ', sold at ' + pc(v.exitYield * 100, 2);
      if (item.key === 'growth') note = 'NOI ' + short(out.noi1) + ' to ' + short(out.exitNoi) + ' a year';
      if (item.key === 'income') note = v.months + ' months of NOI';
      return '<div class="ds-row' + (item.total ? ' ds-total' : '') + '"><div class="ds-lab">' + esc(item.label) + (note ? '<small>' + esc(note) + '</small>' : '') + '</div>' +
        '<div class="ds-track"><i class="ds-zero" style="left:' + pos(0).toFixed(2) + '%"></i><i class="ds-bar" style="left:' + left.toFixed(2) + '%;width:' + width.toFixed(2) + '%;background:' + colour + '"></i></div>' +
        '<div class="ds-val">' + esc(item.total ? short(item.value) : signed(item.value)) + '</div></div>';
    }).join('');
    let lead;
    if (v.incomeShare != null) {
      const share = Math.round(v.incomeShare * 100);
      lead = share >= 99 ? 'All of the gain before costs is income.' : share + '% of the gain before costs is income and ' + (100 - share) + '% is the value rising.';
    } else if (v.change < 0) lead = 'Income of ' + short(v.noiTotal) + ' carries the deal. The value falls by ' + short(-v.change) + ' between purchase and sale.';
    else lead = 'The value changes by ' + signed(v.change) + ' between purchase and sale.';
    if (v.shift != null && Math.abs(v.shift) > 0.5) lead += ' The yield ' + (v.shift > 0 ? 'tightening adds ' : 'softening takes off ') + short(Math.abs(v.shift)) + '.';
    return '<section class="ds-card"><div class="ds-head"><h3>Where the value comes from</h3><p>' + esc(lead) + '</p></div>' +
      '<div class="ds-key"><span><i style="background:' + BLUE + '"></i>Adds</span><span><i style="background:' + ORANGE + '"></i>Takes away</span><span><i style="background:' + INK + '"></i>Total</span></div>' +
      '<div class="ds-bridge">' + rows + '</div></section>';
  }

  const CSS = '.ds-wrap{container-type:inline-size;margin:14px 0}.ds{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}@container (max-width:719px){.ds{grid-template-columns:minmax(0,1fr)}}' +
    '.ds-card{border:1px solid #e3e8ee;border-radius:14px;padding:16px 18px;min-width:0;background:#fff}.ds-wide{grid-column:1/-1}' +
    '.ds-head h3{margin:0;font-size:16px;font-weight:650;color:#021a2b}.ds-head p{margin:3px 0 12px;font-size:13px;line-height:1.45;color:#5b6472}' +
    '.ds-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px;margin:0 0 12px}.ds-fact{background:#f1f3f6;border-radius:10px;padding:9px 11px;min-width:0}' +
    '.ds-fact span{display:block;font-size:12px;color:#5b6472}.ds-fact b{display:block;font-size:17px;margin-top:2px;color:#021a2b;overflow-wrap:anywhere}.ds-fact small{display:block;font-size:12px;color:#5b6472;margin-top:1px}' +
    '.ds-plot svg{display:block;width:100%;height:auto;max-width:100%;font-family:inherit}.ds-hit{cursor:default}' +
    '.ds-term{margin-top:10px}.ds-termbar{display:flex;gap:2px;height:14px}.ds-termbar i{display:block;height:100%;border-radius:4px}' +
    'i.ds-hold{background:#021a2b}i.ds-left{background:repeating-linear-gradient(135deg,#b9cdea 0 5px,#dbe6f5 5px 10px)}' +
    '.ds-termkey{display:flex;flex-wrap:wrap;gap:4px 16px;margin-top:6px;font-size:12px;color:#5b6472}.ds-termkey i{display:inline-block;width:12px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}' +
    '.ds-term p{margin:8px 0 0;font-size:13px;line-height:1.45;color:#5b6472}.ds-term p b{color:#021a2b}.ds-term p b.ds-bad{color:#b3261e}' +
    '.ds-key{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0 0 8px;font-size:12px;color:#5b6472}.ds-key i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:-1px}.ds-key i.ds-dot{border-radius:50%;background:#021a2b}' +
    '.ds-sum{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:8px;margin:10px 0 0}.ds-sum div{min-width:0}.ds-sum dt{font-size:12px;color:#5b6472}.ds-sum dd{margin:1px 0 0;font-size:16px;font-weight:650;color:#021a2b;font-variant-numeric:tabular-nums}.ds-sum dd small{display:block;font-size:12px;font-weight:400;color:#5b6472}' +
    '.ds-bridge{display:grid;gap:0}.ds-row{display:grid;grid-template-columns:minmax(0,1.25fr) minmax(0,1fr) auto;gap:10px;align-items:center;padding:7px 0;border-top:1px solid #eef1f5}.ds-row:first-child{border-top:0}' +
    '.ds-lab{font-size:13px;color:#021a2b;line-height:1.3}.ds-lab small{display:block;font-size:12px;color:#5b6472}.ds-track{position:relative;height:16px}.ds-bar{position:absolute;top:0;height:100%;border-radius:4px}' +
    '.ds-zero{position:absolute;top:-7px;bottom:-7px;width:1px;background:#cfd6df}.ds-val{font-size:13px;font-variant-numeric:tabular-nums;color:#021a2b;min-width:62px;text-align:right}' +
    '.ds-total .ds-lab,.ds-total .ds-val{font-weight:650}.ds-total{border-top:1px solid #021a2b}' +
    '#ds_tip{position:fixed;z-index:3000;pointer-events:none;background:#021a2b;color:#fff;font-size:12px;line-height:1.4;padding:7px 10px;border-radius:8px;max-width:260px;box-shadow:0 6px 20px rgba(2,26,43,.25)}';

  let wired = false;
  function wire() {
    if (wired || typeof document === 'undefined') return;
    wired = true;
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    let tip = null;
    const hide = () => { if (tip) tip.hidden = true; };
    const show = (event) => {
      const hit = event.target && event.target.closest ? event.target.closest('.ds-hit') : null;
      if (!hit) { hide(); return; }
      if (!tip) { tip = document.createElement('div'); tip.id = 'ds_tip'; document.body.appendChild(tip); }
      tip.textContent = hit.getAttribute('data-tip').split(' · ').join('\n');
      tip.style.whiteSpace = 'pre-line';
      tip.hidden = false;
      const box = tip.getBoundingClientRect();
      let left = event.clientX + 14, top = event.clientY + 14;
      if (left + box.width > window.innerWidth - 8) left = event.clientX - box.width - 14;
      if (top + box.height > window.innerHeight - 8) top = event.clientY - box.height - 14;
      tip.style.left = Math.max(8, left) + 'px';
      tip.style.top = Math.max(8, top) + 'px';
    };
    document.addEventListener('pointermove', show);
    document.addEventListener('pointerdown', show);
    document.addEventListener('scroll', hide, true);
  }

  function html(state, out, opts) {
    if (!out || !out.ok) return '';
    wire();
    return '<div class="ds-wrap"><div class="ds">' + leaseCard(state || {}, out, opts) + incomeCard(out, opts) + valueCard(out) + '</div></div>';
  }

  root.DealStory = {lease, income, value, fromSchedule, html};
})(typeof window !== 'undefined' ? window : globalThis);
