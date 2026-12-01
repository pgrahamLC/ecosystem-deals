/* Purchase tax on a residential investment bought by a company (an SPV).
   England and Northern Ireland: SDLT. Scotland: LBTT plus the Additional Dwelling Supplement (ADS). Wales: LTT.
   Rates as at 1 April 2025 (SDLT), 5 December 2024 (ADS 8%), 11 December 2024 (LTT higher rates). Confirm the current tables before exchange.
   Not tax advice. Reliefs (for example LBTT multiple dwellings relief) are not applied unless switched on, so the default is the cautious figure. */
(function (root) {
  'use strict';

  const RATES = Object.freeze({
    asAt: '2025-04-01',
    // A company buying a dwelling pays the higher rates (standard bands + 5%).
    sdltHigher: {bands: [125000, 250000, 925000, 1500000, Infinity], rates: [0.05, 0.07, 0.10, 0.15, 0.17]},
    // Six or more dwellings in one transaction may be taxed at non-residential rates instead (an election).
    sdltNonRes: {bands: [150000, 250000, Infinity], rates: [0, 0.02, 0.05]},
    sdltNonUkSurcharge: 0.02,
    lbtt: {bands: [145000, 250000, 325000, 750000, Infinity], rates: [0, 0.02, 0.05, 0.10, 0.12]},
    lbttNonRes: {bands: [150000, 250000, Infinity], rates: [0, 0.01, 0.05]},
    adsRate: 0.08,
    adsMinimum: 40000,
    lttHigher: {bands: [180000, 250000, 400000, 750000, 1500000, Infinity], rates: [0.05, 0.085, 0.10, 0.125, 0.15, 0.17]}
  });

  function banded(price, table) {
    let tax = 0, lo = 0;
    for (let i = 0; i < table.bands.length; i++) {
      tax += Math.max(0, Math.min(price, table.bands[i]) - lo) * table.rates[i];
      lo = table.bands[i];
    }
    return tax;
  }

  // Country from the postcode area. Scotland and Wales by their postcode areas; everything else is England.
  const SCOTLAND = ['AB', 'DD', 'DG', 'EH', 'FK', 'G', 'HS', 'IV', 'KA', 'KW', 'KY', 'ML', 'PA', 'PH', 'TD', 'ZE'];
  const WALES = ['CF', 'LD', 'LL', 'NP', 'SA'];
  function countryOf(postcode, hint) {
    const area = (String(postcode || '').toUpperCase().match(/^([A-Z]{1,2})\d/) || [])[1] || '';
    if (SCOTLAND.indexOf(area) >= 0) return 'Scotland';
    if (WALES.indexOf(area) >= 0) return 'Wales';
    if (area) return 'England';
    if (/glasgow|edinburgh|scotland|lothian|lanark/i.test(String(hint || ''))) return 'Scotland';
    return 'England';
  }

  // price: total consideration. dwellings: homes in the one transaction.
  // opts: {nonResElection: true|false|'auto', nonUk: false, lbttMdr: false}
  function compute(price, dwellings, country, opts) {
    const o = Object.assign({nonResElection: 'auto', nonUk: false, lbttMdr: false}, opts || {});
    const p = Math.max(0, Number(price) || 0);
    const n = Math.max(1, Math.round(Number(dwellings) || 1));
    const lines = [];
    let note = '';
    if (country === 'Scotland') {
      const lbtt = banded(p, RATES.lbtt);
      lines.push({label: 'LBTT', amount: lbtt});
      const ads = p >= RATES.adsMinimum ? p * RATES.adsRate : 0;
      lines.push({label: 'Additional Dwelling Supplement (8%)', amount: ads});
      note = 'Scotland: LBTT on residential rates plus the 8% Additional Dwelling Supplement, which applies to a company buying any dwelling.'
        + (n >= 6 ? ' Six or more dwellings may qualify for multiple dwellings relief or non-residential treatment. Not applied: confirm with a tax adviser.' : '');
    } else if (country === 'Wales') {
      lines.push({label: 'LTT (higher rates)', amount: banded(p, RATES.lttHigher)});
      note = 'Wales: Land Transaction Tax at the higher residential rates.';
    } else {
      const nonRes = o.nonResElection === true || (o.nonResElection === 'auto' && n >= 6);
      const higher = banded(p, RATES.sdltHigher);
      const nr = banded(p, RATES.sdltNonRes);
      if (nonRes && nr < higher) {
        lines.push({label: 'SDLT (non-residential rates, 6+ dwellings)', amount: nr});
        note = 'England: six or more dwellings in one transaction, so the non-residential rates are used. They are lower here.';
      } else {
        lines.push({label: 'SDLT (higher rates for companies)', amount: higher});
        note = 'England: SDLT at the higher residential rates a company pays (standard bands plus 5%).';
      }
      if (o.nonUk) lines.push({label: 'SDLT non-UK resident surcharge (2%)', amount: p * RATES.sdltNonUkSurcharge});
    }
    const total = lines.reduce(function (s, l) { return s + l.amount; }, 0);
    return {country: country, total: total, rate: p > 0 ? total / p : 0, lines: lines, note: note, asAt: RATES.asAt};
  }

  root.PurchaseTax = Object.freeze({RATES: RATES, compute: compute, countryOf: countryOf, banded: banded});
})(typeof globalThis !== 'undefined' ? globalThis : this);
