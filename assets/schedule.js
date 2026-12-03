/* Property schedule for the acquisition model: one row per home, pasted from a spreadsheet or typed.
   Pure functions, no DOM. parse() reads tab-separated text (what a copy from Excel or LibreOffice gives),
   totals() turns the ticked rows into the portfolio figures the model runs on. */
(function (root) {
  'use strict';

  const KEYS = ['label', 'units', 'price', 'works', 'rent', 'voidsPct', 'costsPct', 'firstRent', 'vp', 'renewal'];
  const NUMERIC = ['units', 'price', 'works', 'rent', 'voidsPct', 'costsPct', 'firstRent', 'vp'];
  const POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

  // Header words for each column, best match first. A column is used once.
  const HEADERS = [
    ['units', [/^(no\.?\s*of\s*)?units$/i, /^homes$/i, /^number of (homes|units)$/i, /^units?\s*\(/i]],
    ['price', [/asking\s*price/i, /purchase\s*price/i, /^price\b/i, /^(guide|offer)\b/i, /\bprice\b(?!.*comp)/i]],
    ['rent', [/\bpa\s*rent\b/i, /\brent\s*(pa|p\.a\.?)\b/i, /annual\s*rent/i, /rent\s*per\s*annum/i, /rent.*a\s*year/i, /^rent$/i]],
    ['rentPcm', [/rent\s*pcm/i, /pcm\s*rent/i, /rent\s*per\s*month/i, /monthly\s*rent/i, /rent\s*\(pcm\)/i]],
    ['works', [/refurb/i, /\bworks\b/i, /capex/i]],
    ['voidsPct', [/^voids?\b(?!.*cost)/i]],
    ['costsPct', [/landlord\s*costs?(?!.*£)/i, /running\s*costs?\s*%/i, /^costs?\s*%/i, /opex\s*%/i]],
    ['firstRent', [/months?\s*to\s*(first\s*)?rent/i, /letting\s*void/i]],
    ['vp', [/vacant\s*possession/i, /\bvp\b/i, /value\s*after\s*works/i, /estimated\s*value/i, /market\s*value/i]],
    ['renewal', [/renewal/i, /lease\s*end/i, /expir/i]]
  ];

  function clean(value) {
    return String(value == null ? '' : value).replace(/ /g, ' ').trim();
  }
  function number(value) {
    const text = clean(value).replace(/[£,\s]/g, '').replace(/%$/, '');
    if (text === '' || /^(n\/?a|undefined|tbc|-)$/i.test(text)) return '';
    const n = Number(text);
    return Number.isFinite(n) ? n : '';
  }
  function blankRow() {
    return {on: true, label: '', units: '', price: '', works: '', rent: '', voidsPct: '', costsPct: '', firstRent: '', vp: '', renewal: ''};
  }
  function splitLines(text) {
    return String(text || '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.split('\t'));
  }
  function headerMap(cells) {
    const map = {};
    const used = new Set();
    HEADERS.forEach(([key, patterns]) => {
      for (const pattern of patterns) {
        const at = cells.findIndex((cell, i) => !used.has(i) && pattern.test(clean(cell)));
        if (at >= 0) { map[key] = at; used.add(at); break; }
      }
    });
    return map;
  }
  function isHeader(cells) {
    const map = headerMap(cells);
    const hits = Object.keys(map).length;
    const numbers = cells.filter((cell) => number(cell) !== '' && clean(cell) !== '').length;
    return hits >= 2 && numbers <= 1;
  }

  // Read pasted rows. With a header row, columns are matched by name; without one, the schedule's own order is used.
  function parse(text) {
    const lines = splitLines(text);
    const notes = [];
    let start = lines.findIndex((cells) => isHeader(cells));
    let map;
    let labelCol;
    let postcodeCol = -1;
    if (start >= 0) {
      map = headerMap(lines[start]);
      start += 1;
    } else {
      map = {label: 0, units: 1, price: 2, works: 3, rent: 4, voidsPct: 5, costsPct: 6, firstRent: 7, vp: 8, renewal: 9};
      start = lines.findIndex((cells) => cells.some((cell) => clean(cell) !== ''));
      if (start < 0) return {rows: [], notes: ['Nothing to read.']};
      notes.push('No header row found, so the columns were read in the schedule’s order: address, units, price, works, rent a year, voids %, costs %, months to first rent, vacant possession value, renewal.');
    }
    const body = [];
    for (let i = start; i < lines.length; i++) {
      const cells = lines[i];
      if (!cells.some((cell) => clean(cell) !== '')) { if (body.length) break; else continue; }
      body.push(cells);
    }
    if (map.label == null) {
      // The address is the first column that is mostly text, not a number, and not a mapped figure.
      const mapped = new Set(Object.values(map));
      const width = Math.max(0, ...body.map((cells) => cells.length));
      for (let c = 0; c < width && labelCol == null; c++) {
        if (mapped.has(c)) continue;
        const values = body.map((cells) => clean(cells[c])).filter(Boolean);
        if (values.length && values.filter((v) => number(v) === '' && !POSTCODE.test(v)).length >= values.length * 0.6) labelCol = c;
      }
      for (let c = 0; c < width; c++) {
        if (mapped.has(c) || c === labelCol) continue;
        const values = body.map((cells) => clean(cells[c])).filter(Boolean);
        if (values.length && values.filter((v) => POSTCODE.test(v)).length >= values.length * 0.6) { postcodeCol = c; break; }
      }
    } else labelCol = map.label;
    const rows = [];
    for (const cells of body) {
      let label = labelCol == null ? '' : clean(cells[labelCol]);
      if (/^(total|sub-?total)s?\b/i.test(label)) break;
      if (!label) break; // a row without an address ends the table (it is usually the totals line)
      if (postcodeCol >= 0 && clean(cells[postcodeCol]) && label.toUpperCase().indexOf(clean(cells[postcodeCol]).toUpperCase().replace(/\s+/g, ' ')) < 0) label += ', ' + clean(cells[postcodeCol]);
      const row = blankRow();
      row.label = label.slice(0, 160);
      ['units', 'price', 'works', 'rent', 'firstRent', 'vp'].forEach((key) => { if (map[key] != null) row[key] = number(cells[map[key]]); });
      if (row.rent === '' && map.rentPcm != null && number(cells[map.rentPcm]) !== '') row.rent = Math.round(number(cells[map.rentPcm]) * 12 * 100) / 100;
      // Percentages only: a column of pounds (a "void cost") is not read as a percentage.
      ['voidsPct', 'costsPct'].forEach((key) => {
        if (map[key] == null) return;
        const n = number(cells[map[key]]);
        row[key] = n !== '' && n >= 0 && n <= 100 ? n : '';
      });
      if (map.renewal != null) row.renewal = clean(cells[map.renewal]).slice(0, 40);
      rows.push(row);
    }
    const found = Object.keys(map).filter((key) => key !== 'label' && key !== 'rentPcm');
    const NAMES = {units: 'units', price: 'price', works: 'works', rent: 'rent a year', rentPcm: 'rent a month', voidsPct: 'voids %', costsPct: 'costs %', firstRent: 'months to first rent', vp: 'vacant possession value', renewal: 'renewal'};
    if (start >= 0 && rows.length) notes.push('Columns found: ' + found.concat(map.rentPcm != null && map.rent == null ? ['rentPcm'] : []).map((key) => NAMES[key] || key).join(', ') + (map.rentPcm != null && map.rent == null ? ' (turned into a year)' : '') + '.');
    return {rows, notes};
  }

  function flags(row) {
    const out = [];
    const price = Number(row.price) || 0;
    const rent = Number(row.rent) || 0;
    const vp = Number(row.vp) || 0;
    if (!price && rent) out.push('No price: adds its rent at no cost.');
    if (price && !rent) out.push('No rent.');
    if (price && vp && (vp > price * 3 || vp < price / 3)) out.push('Value is ' + (vp / price).toFixed(1) + '× the price: check for a typo.');
    if (price && rent && (rent / price > 0.25 || rent / price < 0.02)) out.push('Gross yield ' + (100 * rent / price).toFixed(1) + '%: check the rent and price.');
    return out;
  }

  // Totals of the ticked rows. Blank costs use the portfolio running-cost % (fallbackPct); blank voids count as none.
  function totals(rows, fallbackPct) {
    const on = (rows || []).filter((row) => row && row.on !== false && clean(row.label) !== '');
    if (!on.length) return null;
    const fb = Number(fallbackPct);
    const fallback = Number.isFinite(fb) ? fb : 0;
    let units = 0, price = 0, rent = 0, works = 0, costs = 0, vp = 0, vpMissing = 0, firstWeighted = 0, firstTyped = false;
    let earliest = null;
    const monthFirst = isMonthFirst(on.map((row) => row.renewal));
    on.forEach((row) => {
      const r = Number(row.rent) || 0;
      units += unitsOf(row);
      price += Number(row.price) || 0;
      rent += r;
      works += Number(row.works) || 0;
      const voids = number(row.voidsPct) === '' ? 0 : Number(row.voidsPct);
      const own = number(row.costsPct) === '' ? fallback : Number(row.costsPct);
      costs += r * (voids + own) / 100;
      if (Number(row.vp) > 0) vp += Number(row.vp); else vpMissing += 1;
      if (number(row.firstRent) !== '') { firstTyped = true; firstWeighted += r * Number(row.firstRent); }
      const d = clean(row.renewal);
      if (d && /\d/.test(d) && (earliest == null || dateKey(d, monthFirst) < dateKey(earliest, monthFirst))) earliest = d;
    });
    return {
      count: on.length, units, price, rent, works,
      costsGbp: Math.round(costs * 100) / 100,
      costsPct: rent > 0 ? 100 * costs / rent : null,
      firstRentMonths: firstTyped && rent > 0 ? Math.round(10 * firstWeighted / rent) / 10 : null,
      vp: vpMissing ? null : vp, vpMissing,
      earliestRenewal: earliest,
      flagged: on.filter((row) => flags(row).length).length
    };
  }
  // A blank units cell is one home, except for a car park, garage or land, which add rent but no home.
  function unitsOf(row) {
    if (number(row.units) !== '') return Math.max(0, Number(row.units));
    return /car\s*park|parking|garage|\bland\b|ground\s*rent/i.test(clean(row.label)) ? 0 : 1;
  }
  // Dates in one column share a format: if any is written month first (second part above 12), all are.
  function isMonthFirst(list) {
    return (list || []).some((text) => { const m = clean(text).match(/^(\d{1,2})[/.-](\d{1,2})[/.-]\d{2,4}/); return m && +m[2] > 12; });
  }
  // Sort key for a date typed as dd/mm/yyyy, yyyy-mm-dd or mm/dd/yyyy.
  function dateKey(text, monthFirst) {
    const t = clean(text);
    let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (m) return +m[1] * 10000 + +m[2] * 100 + +m[3];
    m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
    if (m) {
      let a = +m[1], b = +m[2];
      const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
      if (monthFirst || (b > 12 && a <= 12)) { const x = a; a = b; b = x; } // written month first
      return y * 10000 + b * 100 + a;
    }
    return 99999999;
  }
  function sanitise(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 300).map((raw) => {
      const row = blankRow();
      if (!raw || typeof raw !== 'object') return row;
      row.on = raw.on !== false;
      row.label = clean(raw.label).slice(0, 160);
      row.renewal = clean(raw.renewal).slice(0, 40);
      NUMERIC.forEach((key) => { row[key] = number(raw[key]); });
      return row;
    });
  }
  // Rows from a deal file's home list (label, todayPcm or currentRentPa, askShare or price).
  function fromHomes(homes) {
    return (homes || []).map((h) => {
      const row = blankRow();
      row.label = clean(h.label || h.address).slice(0, 160);
      row.price = number(h.askShare != null ? h.askShare : h.price);
      const pa = h.currentRentPa != null ? number(h.currentRentPa) : (h.todayPcm != null && number(h.todayPcm) !== '' ? Math.round(number(h.todayPcm) * 1200) / 100 : '');
      row.rent = pa;
      row.units = number(h.units);
      row.vp = number(h.vp != null ? h.vp : h.estimatedValue);
      const renewal = String(h.note || '').match(/Renewal\s+([^.]+)/i);
      row.renewal = renewal ? renewal[1].trim().slice(0, 40) : '';
      return row;
    }).filter((row) => row.label);
  }

  root.DealSchedule = {KEYS, parse, totals, flags, sanitise, fromHomes, blankRow, number, dateKey, unitsOf};
})(typeof window !== 'undefined' ? window : globalThis);
