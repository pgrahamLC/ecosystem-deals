/* One deal, one set of numbers. The quick model and the 14-hurdle test share these fields:
   typing in either updates the other, so both models always run on the same inputs.
   Purchase costs are not linked: the quick model's figure includes stamp duty, the hurdle test adds stamp duty itself. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;

  // [quick model data-k, hurdle test input id]
  const PAIRS = [
    ['price', 'deal-price'],
    ['rent1', 'deal-rent'],
    ['opexPct', 'deal-opex'],
    ['ltvPct', 'deal-ltv'],
    ['ratePct', 'deal-interest'],
    ['exitYieldPct', 'gate-exit'],
    ['saleCostsPct', 'deal-sale-costs']
  ];
  const fromQuick = {};
  const fromTest = {};
  PAIRS.forEach(function (p) { fromQuick[p[0]] = p[1]; fromTest[p[1]] = p[0]; });
  let busy = false;

  function clean(v) { return String(v == null ? '' : v).replace(/[£,%\s]/g, ''); }
  function partnerOf(el) {
    if (!el || !el.matches) return null;
    if (el.matches('#quick_model [data-k]') && fromQuick[el.dataset.k]) return document.getElementById(fromQuick[el.dataset.k]);
    if (el.id && fromTest[el.id]) return document.querySelector('#quick_model [data-k="' + fromTest[el.id] + '"]');
    return null;
  }
  function push(el, type) {
    if (busy) return;
    const other = partnerOf(el);
    if (!other || clean(other.value) === clean(el.value)) return;
    busy = true;
    try {
      other.value = el.value;
      other.dispatchEvent(new Event('input', {bubbles: true}));
      other.dispatchEvent(new Event('change', {bubbles: true}));
    } finally { busy = false; }
  }
  document.addEventListener('input', function (e) { push(e.target, 'input'); });
  document.addEventListener('change', function (e) { push(e.target, 'change'); });

  // Hold: the quick model works in entry and exit months, the hurdle test in months held.
  document.addEventListener('change', function (e) {
    if (busy) return;
    const t = e.target;
    if (!t || !t.id || t.id !== 'deal-hold-months') return;
    const months = Math.round(Number(clean(t.value)));
    if (!(months >= 1 && months <= 480) || !window.lcQuickModel || !window.lcQuickModel.setHold) return;
    busy = true;
    try { window.lcQuickModel.setHold(months); } finally { busy = false; }
  });

  window.lcDealSync = Object.freeze({pairs: PAIRS.slice()});
})();
