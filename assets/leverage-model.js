// Leverage check: does borrowing add to the return or take from it, and how much room is there?
// Plain interest-only arithmetic on yearly percentages. All rates are fractions (0.065 = 6.5% a year).
(function (root) {
  'use strict';
  function num(v) { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; }

  // The yearly cost of the loan: reference rate, plus the lender's margin, plus the arrangement fee spread over the term.
  function allIn(ref, margin, fee, termYears) {
    const r = num(ref), m = num(margin), f = num(fee) || 0, t = num(termYears);
    if (r == null || m == null) return null;
    return r + m + (f > 0 && t > 0 ? f / t : 0);
  }

  // yieldOnCost: net income over total cost. ltv: loan over total cost.
  function check(input, hurdles) {
    const y = num(input.yieldOnCost), ltv = num(input.ltv), cost = allIn(input.ref, input.margin, input.fee, input.termYears);
    const h = hurdles || {};
    if (y == null || ltv == null || cost == null || ltv < 0 || ltv >= 1) return null;
    const interest = ltv * cost;
    const cover = interest > 0 ? y / interest : null;
    const stressRate = cost + (num(h.stressBp) || 0) / 10000;
    const stressCover = ltv * stressRate > 0 ? y / (ltv * stressRate) : null;
    const coverMin = num(h.coverMin);
    const maxLtvForCover = coverMin && cost > 0 ? Math.min(0.999, y / (cost * coverMin)) : null;
    return {
      allIn: cost,
      spread: y - cost,                       // above zero, borrowing adds to the return
      positive: y > cost,
      cashOnCash: (y - interest) / (1 - ltv), // income after interest over the equity put in
      cover: cover, stressRate: stressRate, stressCover: stressCover,
      maxLtvForCover: maxLtvForCover,
      rateRoomToNeutral: y - cost,            // how far the all-in rate can rise before borrowing stops helping
      rateRoomToCover: coverMin && ltv > 0 ? y / (ltv * coverMin) - cost : null,
      passes: {
        leverage: h.leverageMin != null ? y + 1e-9 >= h.leverageMin : y > cost,
        cashOnCash: h.cashOnCashMin != null ? (y - interest) / (1 - ltv) + 1e-9 >= h.cashOnCashMin : null,
        cover: coverMin && cover != null ? cover + 1e-9 >= coverMin : null,
        stressCover: coverMin && stressCover != null ? stressCover + 1e-9 >= coverMin : null,
        ltv: h.ltvMax != null ? ltv <= h.ltvMax + 1e-9 : null
      }
    };
  }

  // Cash-on-cash return across loan sizes and rate moves, for the grid.
  function grid(input, ltvs, moves) {
    return moves.map(function (mv) {
      return {move: mv, cells: ltvs.map(function (l) {
        const r = check(Object.assign({}, input, {ltv: l, ref: Number(input.ref) + mv}), null);
        return r ? {ltv: l, cashOnCash: r.cashOnCash, positive: r.positive} : null;
      })};
    });
  }

  const api = {allIn: allIn, check: check, grid: grid};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LeverageModel = api;
})(typeof window !== 'undefined' ? window : globalThis);
