/* Contract-to-site engine. Contracts -> what they want -> sites found -> automated underwriting -> 14 hurdles.
   Pure functions. Needs MatchModel (plan2/match-model.js), QuickModel and GatesModel loaded first.
   Every assumed figure is labelled as assumed. Nothing here is a valuation. */
(function (root) {
  'use strict';

  // House-view defaults. Every figure is an assumption to confirm, shown on the Property page and editable there.
  const DEFAULTS = Object.freeze({
    ownerSharePct: 80,        // rent to us as a share of the provider's contract income. 80% is the most that clears gate 13 (1.25x).
    // Acquisition (one-off, at purchase). Purchase tax comes from assets/purchase-tax.js by country.
    legalPct: 1.0,            // legal and due diligence, % of price ...
    legalMin: 1500,           // ... with a minimum per deal.
    surveyPerHome: 600,       // survey and valuation, per home.
    auctionFee: 1800,         // auction buyer's fee, per auction lot.
    lcAcqFeePct: 1,           // LC acquisition fee, % of price.
    nonUk: false,             // SDLT 2% non-UK resident surcharge.
    // Works at purchase.
    refurbFlat: 4000, refurbHouse: 6000, refurbHmo: 10000, refurbOther: 5000,   // per home (per HMO).
    epcPerHome: 2500,         // EPC upgrade allowance per home: no energy certificate is on file.
    contingencyPct: 10,       // on works.
    // Operating costs, a year.
    voidPct: 3,               // voids and bad debt, % of rent.
    lcFeePct: 1.5,            // LC asset management fee, % of rent (so gates 5 and 9 are after LC fees).
    repairsPerHome: 500,      // landlord repairs and maintenance (structure, roof, external), per home.
    insurancePerHome: 350,    // buildings insurance, per home. Leasehold flats: in the service charge.
    compliancePerHome: 250,   // gas safety, electrical (EICR), alarms, legionella, per home.
    hmoCompliance: 400,       // extra for an HMO: licence, fire safety.
    serviceChargePerFlat: 1200, // service charge and ground rent, per leasehold flat.
    lifecyclePerHome: 400,    // lifecycle reserve (kitchens, bathrooms, boilers), per home.
    adminPerHome: 150,        // SPV accounts, audit and admin, per home.
    // Debt and exit.
    ltvPct: 50,
    ratePct: null,            // null = the gate debt-cost anchor.
    exitYieldPct: null,       // null = the gate exit-yield anchor.
    exitBasis: 'anchor',      // 'anchor' = sell at exitYieldPct. 'entry' = sell occupied at the yield we bought at (NOI over price).
    holdYears: null,          // null = the gate hold anchor, so profit on cost is tested on the same hold.
    saleCostsPct: 3,          // same as the Deal tab's quick model and hurdle test.
    entryMonth: '2027-01',
    // Unit mix when the listing does not say.
    flatBeds: 2,
    houseBeds: 3,
    hmoRooms: 5,
    blockBeds: 2,
    proxyHaircutPct: 10       // allowance area not confirmed for this postcode: rate is cut by this much.
  });

  const STAGES = {
    tender: {label: 'Tender open', order: 0, bucket: 'current'},
    open: {label: 'Open to join', order: 1, bucket: 'current'},
    forthcoming: {label: 'Upcoming', order: 2, bucket: 'upcoming'},
    live: {label: 'Live, closed to new', order: 3, bucket: 'current'},
    unknown: {label: 'Unknown', order: 4, bucket: 'other'},
    closed: {label: 'Closed', order: 5, bucket: 'other'}
  };
  const MONTHS = {jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11};

  function num(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }
  function isoDay(d, m, y) { return y + '-' + String(m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0'); }

  // ---------- 1. Contracts ----------
  function deadlineOf(text) {
    const m = String(text || '').match(/(?:deadline|closes?|closing)\s*(?:on\s*)?(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})/i);
    if (!m || MONTHS[m[2].toLowerCase()] == null) return null;
    return isoDay(+m[1], MONTHS[m[2].toLowerCase()], +m[3]);
  }
  function stageOf(fw) {
    const s = String(fw.status_n || '');
    const t = String(fw.status || '');
    let key = 'unknown';
    if (/tender open/i.test(t)) key = 'tender';
    else if (/forthcoming/i.test(s) || /^forthcoming/i.test(t)) key = 'forthcoming';
    else if (/open to join/i.test(s)) key = 'open';
    else if (/live/i.test(s)) key = 'live';
    else if (/closed|ended/i.test(s) || /^ended|^closed/i.test(t)) key = 'closed';
    else if (/not found/i.test(s)) key = 'closed';
    const st = STAGES[key];
    return {key: key, label: st.label, order: st.order, bucket: st.bucket, deadline: deadlineOf(t)};
  }
  function daysBetween(a, b) {
    if (!a || !b) return null;
    return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
  }

  // Evidence: an official notice checked at high confidence, or a partner with homes already placed on it.
  function evidenceOf(fw, req) {
    const placed = (req.holders || []).filter(function (h) { return h.calledOff; });
    const conf = String(fw.confidence || '').toUpperCase();
    const reasons = [];
    if (conf === 'H') reasons.push('Official notice');
    if (placed.length) reasons.push('Homes placed: ' + placed.slice(0, 2).map(function (h) { return h.name; }).join(', ') + (placed.length > 2 ? ' +' + (placed.length - 2) : ''));
    const evidenced = reasons.length > 0;
    if (!evidenced) reasons.push(conf === 'M' ? 'Medium confidence, not confirmed' : 'Low confidence, not confirmed');
    return {evidenced: evidenced, label: reasons.join(' · '), confidence: conf || '?'};
  }
  const GROUPS = {evidenced: 'Evidenced', active: 'Active', upcoming: 'Upcoming', closed: 'Closed'};
  function groupOf(stage, fw, ev) {
    if (stage.key === 'forthcoming') return 'upcoming';
    if (stage.key === 'closed') return 'closed';
    if (stage.key === 'unknown' && /not found|no public procurement|historical award/i.test(String(fw.status || ''))) return 'closed';
    return ev.evidenced && stage.key !== 'unknown' ? 'evidenced' : 'active';
  }

  // ---------- Forecast: when each contract is next open to us ----------
  const MON3 = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
  function monthOf(text) {
    const t = String(text || '');
    let m = t.match(/(20\d{2})-(\d{2})(?:-(\d{2}))?/);
    if (m) return {y: +m[1], m: +m[2], exact: true};
    m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(20\d{2})/i);
    if (m) return {y: +m[3], m: MON3[m[2].toLowerCase()], exact: true};
    m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(20\d{2})/i);
    if (m) return {y: +m[2], m: MON3[m[1].toLowerCase()], exact: true};
    m = t.match(/\b(early|mid|late)[\s-]+(20\d{2})/i);
    if (m) return {y: +m[2], m: {early: 2, mid: 6, late: 10}[m[1].toLowerCase()], exact: false};
    m = t.match(/\b(20\d{2})\b/);
    if (m) return {y: +m[1], m: 6, exact: false};
    return null;
  }
  function addMonths(d, n) { const i = d.y * 12 + (d.m - 1) + n; return {y: Math.floor(i / 12), m: i % 12 + 1}; }
  function iso(d) { return d.y + '-' + String(d.m).padStart(2, '0'); }
  function monthsFrom(today, d) { return (d.y * 12 + d.m) - (+today.slice(0, 4) * 12 + +today.slice(5, 7)); }
  const BUCKETS = [['now', 'Open now'], ['soon', 'Next 6 months'], ['next', '6 to 18 months'], ['later', '18 months and beyond'], ['unknown', 'No date on file']];
  // Stated windows win. Otherwise: a re-tender is expected 6 to 12 months before the contract ends.
  // BiP Tracker notices linked to this contract (data/tenders/bip.json, 'framework' is a name fragment).
  function bipFor(c, bip) {
    const list = (bip && bip.notices) || [];
    return list.filter(function (n) { return n.framework && String(c.req.name || '').indexOf(n.framework) >= 0; });
  }
  function forecastOf(c, today, bip) {
    const fw = c.fw || {}, st = c.stage;
    if (st.bucket === 'other') return null;
    // A live notice on BiP Tracker beats anything recorded or estimated.
    const notices = bipFor(c, bip);
    const open = notices.filter(function (n) { return n.kind === 'open' && n.deadline && n.deadline >= today; }).sort(function (a, b) { return a.deadline.localeCompare(b.deadline); })[0];
    if (open) return {bucket: 'now', when: open.deadline, label: 'Closes ' + open.deadline, basis: 'BiP Tracker notice ' + open.id + (open.note ? '. ' + open.note : ''), stated: true, bip: open};
    const pre = notices.filter(function (n) { return n.kind === 'pre-market'; }).sort(function (a, b) { return b.published.localeCompare(a.published); })[0];
    const shut = notices.filter(function (n) { return n.kind === 'closed' && n.deadline && n.deadline < today; }).sort(function (a, b) { return b.deadline.localeCompare(a.deadline); })[0];
    if (shut && !pre) return {bucket: 'soon', when: shut.deadline, label: 'Award due (tender closed ' + shut.deadline + ')', basis: 'BiP Tracker notice ' + shut.id + (shut.note ? '. ' + shut.note : ''), stated: true, bip: shut};
    if (pre && !(st.key === 'tender' || st.key === 'open')) return {bucket: 'soon', when: pre.published, label: 'Pre-market engagement (' + pre.published + ')', basis: 'BiP Tracker notice ' + pre.id + ': ' + pre.title + (pre.note ? '. ' + pre.note : ''), stated: true, bip: pre};
    if (st.key === 'tender' || st.key === 'open') {
      return {bucket: 'now', when: st.deadline || '', label: st.deadline ? 'Closes ' + st.deadline : 'Open to join now', basis: st.key === 'tender' ? 'Tender notice' : 'Open framework', stated: true};
    }
    const said = monthOf(fw.next_window);
    if (said && monthsFrom(today, said) >= -1) {
      const n = monthsFrom(today, said);
      return {bucket: n <= 6 ? 'soon' : n <= 18 ? 'next' : 'later', when: iso(said), label: n < 0 ? 'Overdue: stated ' + iso(said) + ', check for a notice' : (said.exact ? '' : 'About ') + iso(said), basis: 'Stated: ' + String(fw.next_window).slice(0, 120), stated: true};
    }
    if (st.key === 'forthcoming') {
      const start = monthOf(fw.start);
      if (start && monthsFrom(today, start) > 0) {
        const t = addMonths(start, -6);
        const raw = monthsFrom(today, t), n = Math.max(0, raw);
        return {bucket: n <= 6 ? 'soon' : n <= 18 ? 'next' : 'later', when: iso(t), label: raw <= 0 ? 'Due now (service starts ' + iso(start) + ')' : 'About ' + iso(t), basis: 'Estimate: service starts ' + iso(start) + '; tender usually about 6 months before.', stated: false};
      }
      return {bucket: 'unknown', when: '', label: 'Date not published', basis: String(fw.next_window || fw.status || '').slice(0, 120), stated: false};
    }
    const end = monthOf(fw.end);
    if (end && monthsFrom(today, end) > 0) {
      const from = addMonths(end, -12), to = addMonths(end, -6);
      const n = monthsFrom(today, from);
      const label = monthsFrom(today, to) < 0 ? 'Overdue: check for a notice' : n <= 0 ? 'Due now (window to ' + iso(to) + ')' : iso(from) + ' to ' + iso(to);
      return {bucket: n <= 6 ? 'soon' : n <= 18 ? 'next' : 'later', when: iso(from), label: label, basis: 'Estimate: ends ' + iso(end) + (fw.extensions && !/none|not stated/i.test(fw.extensions) ? ' (extensions: ' + String(fw.extensions).slice(0, 60) + ')' : '') + '; re-tender usually 6 to 12 months before.', stated: false};
    }
    return {bucket: 'unknown', when: '', label: 'No end date on file', basis: String(fw.next_window || 'No end date or next window recorded.').slice(0, 120), stated: false};
  }
  function forecast(R, bip) {
    const rows = (R.contracts || []).map(function (c) { const f = forecastOf(c, R.today, bip); return f ? Object.assign({contract: c}, f) : null; }).filter(Boolean);
    return BUCKETS.map(function (b) {
      return {key: b[0], label: b[1], rows: rows.filter(function (r) { return r.bucket === b[0]; }).sort(function (x, y) { return String(x.when || '9').localeCompare(String(y.when || '9')) || (+y.contract.fw.value_gbp || 0) - (+x.contract.fw.value_gbp || 0); })};
    });
  }
  // BiP notices that match no contract on the Partners site: new opportunities to add.
  function bipNew(R, bip) {
    const list = (bip && bip.notices) || [];
    const names = (R.contracts || []).map(function (c) { return String(c.req.name || ''); });
    const order = {open: 0, 'pre-market': 1, closed: 2};
    return list.filter(function (n) { return !n.framework || !names.some(function (nm) { return nm.indexOf(n.framework) >= 0; }); })
      .filter(function (n) { return n.kind !== 'open' || !n.deadline || n.deadline >= R.today; })
      .sort(function (a, b) { return order[a.kind] - order[b.kind] || String(a.deadline || b.published).localeCompare(String(b.deadline || a.published)); });
  }

  // Priority out of 100. Every part is shown.
  function priority(fw, req, stage, siteStats) {
    const parts = [];
    const v = num(fw.value_gbp);
    const valuePts = v ? Math.max(0, Math.min(25, Math.round((Math.log10(v) - 5) / (10 - 5) * 25))) : 0;
    parts.push({key: 'value', label: 'Contract value', pts: valuePts, max: 25, why: v ? '£' + fmtBig(v) + ' recorded (log scale, £100k = 0, £10bn = 25).' : 'No value recorded.'});
    const accessPts = {tender: 25, open: 25, forthcoming: 20, live: 8, unknown: 4, closed: 0}[stage.key];
    parts.push({key: 'access', label: 'Can we get in', pts: accessPts, max: 25, why: stage.label + (stage.deadline ? ', deadline ' + stage.deadline : '') + '.'});
    const holders = req.holders || [];
    const called = holders.filter(function (h) { return h.calledOff; }).length;
    const partnerPts = Math.min(20, holders.length * 3 + called * 4);
    parts.push({key: 'partners', label: 'Partners on it', pts: partnerPts, max: 20, why: holders.length + ' partner(s) hold it, ' + called + ' with homes called off.'});
    const clarity = (req.termYears ? 4 : 0) + (req.annualRent || req.ceiling ? 3 : 0) + (req.spec && req.spec.forms.length ? 3 : 0);
    parts.push({key: 'clarity', label: 'Asset ask is clear', pts: clarity, max: 10, why: [req.termYears ? 'term ' + req.termYears + ' yrs' : 'no term', req.annualRent || req.ceiling ? 'rent recorded' : 'no rent', req.spec && req.spec.forms.length ? 'forms ' + req.spec.forms.join('/') : 'no form'].join(', ') + '.'});
    const s = siteStats || {sites: 0, clear: 0};
    const supplyPts = Math.min(20, Math.round(Math.min(10, s.sites) + Math.min(10, s.clear * 2.5)));
    parts.push({key: 'supply', label: 'Sites we can buy', pts: supplyPts, max: 20, why: s.sites + ' live site(s) matched, ' + s.clear + ' clear the numbers.'});
    const total = parts.reduce(function (a, p) { return a + p.pts; }, 0);
    return {total: total, parts: parts, high: total >= 55 || (v || 0) >= 20e6};
  }
  function fmtBig(v) {
    if (v >= 1e9) return (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'bn';
    if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, '') + 'm';
    if (v >= 1e3) return Math.round(v / 1e3) + 'k';
    return String(Math.round(v));
  }

  // ---------- 2. What they want ----------
  function askText(req) {
    const spec = req.spec || {forms: []};
    const bits = [];
    bits.push(spec.forms.length ? spec.forms.map(function (f) { return f === 'hmo' ? 'shared / HMO' : f + 's'; }).join(', ') : 'residential, form not stated');
    if (spec.bedsMin != null) bits.push(spec.bedsMin === spec.bedsMax ? spec.bedsMin + '-bed' : spec.bedsMin + '–' + spec.bedsMax + ' bed');
    bits.push(req.towns.length ? 'in ' + req.towns.join(', ') : (req.regions.length ? 'region ' + req.regions.join(', ') : 'location not stated'));
    if (req.termYears) bits.push(req.termYears + '-year term');
    return bits.join(' · ');
  }

  // ---------- 3. Sites ----------
  // Same rule as the collector: one figure (optionally "+") is a guide; a range is not collapsed to one number.
  function guideFrom(lot) {
    if (num(lot.guide_price) > 0) return {price: +lot.guide_price, basis: 'guide'};
    const t = String(lot.guide_price_text || '').replace(/^.*?(?=£)/, '').trim();
    const m = t.match(/^£\s*([0-9][0-9,]*)(?:\.\d{1,2})?\s*(?:\+|plus)?$/i);
    if (m) {
      const n = Number(m[1].replace(/,/g, ''));
      if (n >= 5000) return {price: n, basis: 'guide text'};
    }
    return null;
  }
  function blockSupply(file) {
    return ((file && file.listings) || []).filter(function (b) { return b.homes > 0 && !isS106(b); }).map(function (b) {
      const place = root.MatchModel.placeOf({address: b.address, postcode: b.postcode, city: b.city});
      return {
        id: 'block:' + b.id, channel: 'agent', live: true, address: b.address, postcode: b.postcode || '', city: b.city || '',
        town: place.town, region: place.region, guide: b.price_gbp > 0 ? b.price_gbp : null, guideBasis: b.price_gbp > 0 ? 'asking' : '',
        url: b.url || '', date: b.checked_at || '', source: (b.source || 'Agent') + (b.agent ? ' · ' + b.agent : ''),
        form: 'flat', beds: null, units: b.homes, band: b.distress_evidence ? 'B' : '', bandWhy: b.notes || '', company: ''
      };
    });
  }
  // Postcodes the scraper files under a city feed but which sit outside that city region's councils.
  const OUTSIDE = {OL13: 'Rossendale', OL14: 'Todmorden', SK13: 'Glossop', SK17: 'High Peak', SK22: 'High Peak', SK23: 'High Peak', WA16: 'Cheshire East'};
  function outsideArea(pc) { return OUTSIDE[(String(pc || '').toUpperCase().match(/^([A-Z]{1,2}\d{1,2})/) || [])[1]] || ''; }

  // We only review non-S106 stock. Same rule as assets/current-lots.js.
  const S106 = /\bs\.?\s?106\b|section\s*106|shared[\s-]+ownership|affordable[\s-]+housing\s+(?:restriction|obligation|tenure|covenant)|discount(?:ed)?\s+market\s+(?:sale|value)/i;
  function isS106(item) {
    if (!item) return false;
    if (item.s106 === true) return true;
    return S106.test(['title', 'address', 'lot_type', 'property_type', 'residential_subtype', 'notes', 'description', 'page_text', 'verification_note', 'grade_evidence', 'sale_tag_evidence']
      .map(function (k) { return typeof item[k] === 'string' ? item[k] : ''; }).join(' '));
  }

  // One supply row per lot. Several lots share a search-page URL, so the row id carries the lot index too.
  function lotSupply(lots, isCurrent) {
    const out = [];
    (lots || []).forEach(function (lot, i) {
      if (isS106(lot)) return;
      if (isCurrent && !isCurrent(lot)) return;
      const row = root.MatchModel.auctionSupply([lot], null)[0];
      row.id = 'lot:' + i + ':' + (lot.id || lot.source_url || '');
      const outside = outsideArea(lot.postcode);
      if (outside) { row.town = outside; row.region = ''; }
      const g = guideFrom(lot);
      row.guide = g ? g.price : null;
      row.guideBasis = g ? g.basis : '';
      row.guideText = lot.guide_price_text || '';
      out.push(row);
    });
    return out;
  }
  function unitsFrom(text) {
    const m = String(text || '').match(/\b(\d{1,2})\s+(?:self[- ]contained\s+)?(?:flats|apartments|units|homes)\b/i);
    return m ? +m[1] : null;
  }

  // ---------- 4. Underwrite ----------
  function outward(pc) { return (String(pc || '').toUpperCase().match(/^([A-Z]{1,2}\d{1,2}[A-Z]?)/) || [])[1] || ''; }
  // Council-level allowance areas from the postcode district. A district is mapped only where its council sits in one area.
  function boroughArea(prefix, n) {
    if (prefix === 'BL') return [0, 8, 9].indexOf(n) >= 0 ? 'Bury' : 'Bolton';
    if (prefix === 'OL') {
      if ([1, 2, 3, 4, 8, 9].indexOf(n) >= 0) return 'Oldham';
      if ([10, 11, 12, 15, 16].indexOf(n) >= 0) return 'Rochdale';
      if ([5, 6, 7].indexOf(n) >= 0) return 'Tameside';
      return '';
    }
    if (prefix === 'WN') return n === 8 ? '' : 'Wigan';
    if (prefix === 'SK') {
      if (n >= 1 && n <= 8) return 'Stockport';
      if (n === 13) return 'Glossop';
      if (n >= 14 && n <= 16) return 'Tameside';
      return '';
    }
    if (prefix === 'M') {
      if (n === 34 || n === 43) return 'Tameside';
      if (n === 24) return 'Rochdale';
      if (n === 25 || n === 26 || n === 45) return 'Bury';
      return '';
    }
    if (prefix === 'GL' && n >= 1 && n <= 4) return 'Gloucester';
    if (prefix === 'BS' && n >= 22 && n <= 24) return 'Weston-super-Mare';
    return '';
  }
  function lhaArea(site, rentData) {
    const lha = rentData && rentData.lha && rentData.lha.areas;
    if (!lha) return null;
    const out = outward(site.postcode);
    const prefix = out.replace(/\d.*/, '');
    const n = +(out.match(/\d+/) || [])[0];
    const own = boroughArea(prefix, n);
    if (own && lha[own] && lha[own].monthly) {
      return {area: own, brma: lha[own].brma, monthly: lha[own].monthly, proxy: false, why: lha[own].brma + ' allowance area (DWP 2026/27).'};
    }
    let area = '';
    if (root.lcRentGap && root.lcRentGap.areaOf) area = root.lcRentGap.areaOf({city: site.city, postcode: site.postcode, address: site.address});
    if (!area || area === 'other') {
      const t = site.town;
      if (lha[t] && lha[t].monthly) area = t;
      else if (['Manchester', 'Salford', 'Trafford'].indexOf(t) >= 0) area = 'Manchester';
      else if (t === 'South Gloucestershire') area = 'Bristol';
      else if (prefix === 'GL') area = 'Cheltenham';
    }
    const row = lha[area];
    if (!row || !row.monthly) return null;
    let proxy = false;
    let why = row.brma + ' allowance area.';
    // Districts left unmapped above sit in a council with more than one allowance area, or outside the areas on file.
    if (['OL', 'BL', 'WN'].indexOf(prefix) >= 0 || (prefix === 'SK' && n < 17 && n !== 9 && n !== 10 && n !== 11 && n !== 12) || (prefix === 'WA' && (n === 14 || n === 15)) || (prefix === 'M' && [32, 33, 41].indexOf(n) >= 0)) {
      proxy = true; why = 'Postcode ' + out + ' sits in a council with more than one allowance area, or one not on file. The ' + row.brma + ' rate is used with a haircut.';
    } else if (prefix === 'GL' && !(n >= 50 && n <= 53)) {
      proxy = true; why = 'Postcode ' + out + ' is outside Cheltenham and Gloucester. Cheltenham rate used with a haircut.';
    } else if (prefix === 'BS' && n >= 20) {
      proxy = true; why = 'Postcode ' + out + ' is outside Bristol city and Weston-super-Mare. Bristol rate used with a haircut.';
    }
    return {area: area, brma: row.brma, monthly: row.monthly, proxy: proxy, why: why};
  }
  function estPrice(site, prices) {
    const row = prices && prices.districts && prices.districts[outward(site.postcode)];
    if (!row) return null;
    // Too few sales of this form in the district: fall back to the all-homes median rather than no check at all.
    const own = site.form === 'flat' ? row.flat_med : site.form === 'house' ? row.terr_med : null;
    const v = own > 0 ? own : row.all_med;
    const kind = own > 0 ? (site.form === 'flat' ? 'flats' : 'terraced') : 'all';
    return v > 0 ? {price: v, why: 'Land Registry median for ' + outward(site.postcode) + ' (' + kind + '). Not a guide price.'} : null;
  }
  function unitMix(site, a) {
    if (site.units > 1) return {units: site.units, beds: site.beds || a.blockBeds, shared: false, assumed: !site.beds, why: site.units + ' homes stated' + (site.beds ? '' : ', ' + a.blockBeds + '-bed assumed') + '.'};
    const u = unitsFrom(site.address);
    if (u && u > 1) return {units: u, beds: a.blockBeds, shared: false, assumed: true, why: u + ' units read from the title, ' + a.blockBeds + '-bed assumed.'};
    if (site.form === 'hmo') return {units: a.hmoRooms, beds: 'shared', shared: true, assumed: true, why: a.hmoRooms + ' HMO rooms assumed at the shared-room rate.'};
    if (site.beds) return {units: 1, beds: Math.min(4, site.beds), shared: false, assumed: false, why: site.beds + '-bed stated.'};
    const beds = site.form === 'house' ? a.houseBeds : a.flatBeds;
    return {units: 1, beds: beds, shared: false, assumed: true, why: beds + '-bed assumed for a ' + (site.form === 'unknown' ? 'home of unrecorded type' : site.form) + '.'};
  }

  function config(gatesCfg, overrides) {
    const a = Object.assign({}, DEFAULTS, overrides || {});
    const an = (gatesCfg && gatesCfg.anchors) || {};
    if (a.ratePct == null) a.ratePct = (an.debtCost || 0.065) * 100;
    if (a.exitYieldPct == null) a.exitYieldPct = (an.exitYield || 0.06) * 100;
    if (a.holdYears == null) a.holdYears = an.holdYears || 3;
    return a;
  }

  // The deal facts the costs depend on.
  function dealOf(site, mix) {
    const form = site.form === 'unknown' ? 'other' : site.form;
    const homes = mix.shared ? 1 : Math.max(1, mix.units || 1);
    const country = root.PurchaseTax ? root.PurchaseTax.countryOf(site.postcode, site.city) : 'England';
    const wholeBlock = site.channel === 'agent' && homes > 1;
    return {form: form, homes: homes, dwellings: homes, country: country, channel: site.channel || 'auction', leaseholdFlats: form === 'flat' && !wholeBlock ? homes : 0, hmo: form === 'hmo'};
  }
  // Every cost line for one deal at a given price and rent.
  function costModel(price, rent, deal, a) {
    const tax = root.PurchaseTax ? root.PurchaseTax.compute(price, deal.dwellings, deal.country, {nonUk: !!a.nonUk}) : {total: price * 0.05, lines: [{label: 'Purchase tax (estimate)', amount: price * 0.05}], note: ''};
    const acq = tax.lines.map(function (l) { return {label: l.label, amount: l.amount}; });
    acq.push({label: 'Legal and due diligence', amount: Math.max(a.legalMin, price * a.legalPct / 100)});
    acq.push({label: 'Survey and valuation', amount: a.surveyPerHome * deal.homes});
    if (deal.channel === 'auction') acq.push({label: "Auction buyer's fee", amount: a.auctionFee});
    acq.push({label: 'LC acquisition fee (' + a.lcAcqFeePct + '%)', amount: price * a.lcAcqFeePct / 100});
    const refurb = {flat: a.refurbFlat, house: a.refurbHouse, hmo: a.refurbHmo}[deal.form];
    const works = [
      {label: 'Refurbishment', amount: (refurb != null ? refurb : a.refurbOther) * deal.homes},
      {label: 'EPC upgrade allowance', amount: a.epcPerHome * deal.homes}
    ];
    const worksBase = works.reduce(function (t, l) { return t + l.amount; }, 0);
    works.push({label: 'Contingency (' + a.contingencyPct + '%)', amount: worksBase * a.contingencyPct / 100});
    const opex = [
      {label: 'Voids and bad debt (' + a.voidPct + '%)', amount: rent * a.voidPct / 100, variable: true},
      {label: 'LC asset fee (' + a.lcFeePct + '%)', amount: rent * a.lcFeePct / 100, variable: true},
      {label: 'Repairs and maintenance', amount: a.repairsPerHome * deal.homes},
      {label: 'Buildings insurance', amount: a.insurancePerHome * (deal.homes - deal.leaseholdFlats)},
      {label: 'Compliance and safety', amount: a.compliancePerHome * deal.homes + (deal.hmo ? a.hmoCompliance : 0)},
      {label: 'Service charge and ground rent', amount: a.serviceChargePerFlat * deal.leaseholdFlats},
      {label: 'Lifecycle reserve', amount: a.lifecyclePerHome * deal.homes},
      {label: 'SPV admin and audit', amount: a.adminPerHome * deal.homes}
    ].filter(function (l) { return l.amount > 0.5 || l.variable; });
    const sum = function (list) { return list.reduce(function (t, l) { return t + l.amount; }, 0); };
    const fixedOpex = sum(opex.filter(function (l) { return !l.variable; }));
    const varPct = (a.voidPct + a.lcFeePct) / 100;
    return {
      tax: tax, acq: {lines: acq, total: sum(acq)}, works: {lines: works, total: sum(works)},
      opex: {lines: opex, total: sum(opex), fixed: fixedOpex, varPct: varPct},
      // Opex as a % of a given rent: the variable lines scale, the fixed lines do not.
      opexPctAt: function (r) { return r > 0 ? (fixedOpex + varPct * r) / r * 100 : 0; }
    };
  }
  function modelInput(price, rent, a, deal) {
    const Q = root.QuickModel;
    const start = Q.monthIndex(a.entryMonth);
    const c = costModel(price, rent, deal, a);
    // Same yield in and out: the sale is priced at the entry yield, so no gain or loss comes from yield movement.
    const entryYield = price > 0 ? (rent - c.opex.total) / price * 100 : null;
    const exitYield = a.exitBasis === 'entry' && entryYield > 0 ? entryYield : a.exitYieldPct;
    return {
      name: '', basis: 'price', price: String(Math.round(price)), rent1: String(Math.round(rent)),
      opexPct: String(c.opexPctAt(rent)), growthPct: '0',
      costsPct: String(price > 0 ? c.acq.total / price * 100 : 0),
      capexBasis: 'amount', capexAmount: String(Math.round(c.works.total)),
      ltvPct: String(a.ltvPct), ratePct: String(a.ratePct), loanType: 'io', termYears: '25',
      entryMonth: a.entryMonth, exitMonth: Q.monthText(start + Math.round(a.holdYears * 12)),
      exitYieldPct: String(exitYield), saleCostsPct: String(a.saleCostsPct),
      _costs: c
    };
  }

  // One monthly model run plus the 14 gates.
  function runGates(price, rent, a, gatesCfg, ev, deal) {
    const Q = root.QuickModel, G = root.GatesModel;
    const input = modelInput(price, rent, a, deal);
    const costs = input._costs;
    delete input._costs;
    const r = Q.compute(input);
    if (!r.ok) return {ok: false, missing: r.missing};
    const cut = gatesCfg.downsideRentCut != null ? gatesCfg.downsideRentCut : 0.1;
    const wider = (gatesCfg.spreadsBp && gatesCfg.spreadsBp.downsideExit) || 50;
    // Downside: rent down, exit yield out. Fixed costs stay fixed, so opex rises as a share of the lower rent.
    const downRent = rent * (1 - cut);
    const d = Q.compute(Object.assign({}, input, {rent1: String(Math.round(downRent)), opexPct: String(costs.opexPctAt(downRent)), exitYieldPct: String(Number(input.exitYieldPct) + wider / 100)}));
    // Unlevered break-even exit yield: the yield at which unlevered profit is zero.
    const income = r.flows.unlevered.slice(1).reduce(function (s, f) { return s + f; }, 0) - r.netSale;
    const need = r.allIn - income;
    // Income alone repays the cost: no exit yield makes it lose money, so the break-even is shown as 100%.
    const beU = need > 0 ? r.exitNoi * (1 - a.saleCostsPct / 100) / need : 1;
    const beL = r.breakEvenYield != null ? r.breakEvenYield : (r.multiple != null && r.multiple >= 1 && need <= 0 ? 1 : null);
    const annualLevered = [r.flows.levered[0]];
    r.flows.levered.slice(1).forEach(function (f, i) { const y = 1 + Math.floor(i / 12); annualLevered[y] = (annualLevered[y] || 0) + f; });
    // Payback: years of levered income to return equity; if never inside the hold, the sale must return it.
    const yearCash = r.noi1 - r.interest;
    let payback = null;
    if (r.equity > 0 && yearCash > 0 && r.equity / yearCash <= r.holdYears) payback = r.equity / yearCash;
    else if (r.multiple != null && r.multiple >= 1) payback = r.holdYears;
    else payback = r.holdYears + 1;
    const share = a.ownerSharePct / 100;
    const metrics = {
      noi: r.noi1, annualRent: rent, annualOpex: costs.opex.total,
      fees: r.purchaseCosts, allIn: r.allIn, price: r.price, debt: r.debt, interestRate: a.ratePct / 100,
      annualInterest: r.interest, yieldOnCost: r.yieldOnCost, profitOnCost: r.profitOnCost,
      unleveredIrr: r.unleveredIrr, leveredIrr: r.leveredIrr, leveredMultiple: r.multiple,
      peakEquity: r.equity, cheque: null, paybackYears: payback, holdYears: r.holdYears,
      cashOnCash: r.cashOnCash, ltv: r.ltv, ltc: r.ltc, dscr: r.interestCover,
      breakEvenLev: beL, breakEvenUnlev: beU, annualLevered: annualLevered,
      operatorCover: share > 0 ? 1 / share : null,
      downside: d.ok ? {multiple: d.multiple, dscr: d.interestCover, unleveredIrr: d.unleveredIrr, ltv: d.ltv} : null
    };
    const evidence = Object.assign({attribution: true, bridge: true, fees: true, term: false, cashOut: false}, ev || {});
    const g = G.score(metrics, evidence, gatesCfg);
    const incomeReturn = r.allIn > 0 ? income / r.allIn : null;
    const capitalReturn = r.allIn > 0 ? (r.netSale - r.allIn) / r.allIn : null;
    return {ok: true, result: r, metrics: metrics, gates: g, incomeReturn: incomeReturn, capitalReturn: capitalReturn, input: input, costs: costs};
  }
  function hardFails(g) { return g.gates.filter(function (x) { return x.status === 'fail'; }); }

  // The highest price at which no gate fails. Hurdles only get easier as price falls.
  function bidCeiling(rent, a, gatesCfg, ev, deal) {
    if (!(rent > 0)) return null;
    const ok = function (p) { const u = runGates(p, rent, a, gatesCfg, ev, deal); return u.ok && hardFails(u.gates).length === 0; };
    // Start at the price where yield on cost just meets its hurdle; it is usually the binding gate.
    const t = root.GatesModel.thresholds(gatesCfg);
    const c0 = costModel(rent * 10, rent, deal, a);
    const noi = rent - c0.opex.total;
    const guess = Math.max(rent, (noi / t.yoc - c0.works.total) / (1 + c0.acq.total / (rent * 10)));
    let lo, hi;
    if (ok(guess)) { lo = guess; hi = guess * 1.6; if (ok(hi)) return Math.floor(hi / 500) * 500; }
    else { hi = guess; lo = guess * 0.4; if (!ok(lo)) return null; }
    while (hi - lo > 500) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
    return Math.floor(lo / 500) * 500;
  }
  function addCeiling(u, ctx, evidence) {
    if (!u || !u.ok) return u;
    u.ceiling = bidCeiling(u.rent, u.assumptions, ctx.gates, Object.assign({}, evidence || {}), u.deal);
    u.headroom = u.ceiling != null ? (u.ceiling - u.price) / u.price : null;
    return u;
  }

  // Highest price at which test(run) holds. Every test here gets easier as price falls.
  function solvePrice(rent, a, gatesCfg, ev, test, hint, deal) {
    if (!(rent > 0)) return null;
    const ok = function (p) { const u = runGates(p, rent, a, gatesCfg, ev, deal); return u.ok && test(u); };
    let lo = rent * 2, hi = Math.max(rent * 30, (hint || 0) * 2);
    if (!ok(lo)) return null;
    if (ok(hi)) return null;
    while (hi - lo > 500) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; }
    return Math.floor(lo / 1000) * 1000;
  }
  // The "price that would work" lines for a decision note.
  function priceTargets(u, ctx, evidence) {
    if (!u || !u.ok) return null;
    const a = u.assumptions, cfg = ctx.gates, ev = evidence || {};
    const t = root.GatesModel.thresholds(cfg);
    const lines = [];
    const add = function (label, price) { lines.push({label: label, price: price, vsGuide: price != null && u.price ? price / u.price - 1 : null}); };
    add(Math.round(t.leveredIrr * 100) + '% levered IRR', solvePrice(u.rent, a, cfg, ev, function (x) { return x.result.leveredIrr != null && x.result.leveredIrr >= t.leveredIrr; }, u.price, u.deal));
    add(t.multiple.toFixed(2) + 'x equity multiple', solvePrice(u.rent, a, cfg, ev, function (x) { return x.result.multiple != null && x.result.multiple >= t.multiple; }, u.price, u.deal));
    add((t.yoc * 100).toFixed(1) + '% yield on cost', solvePrice(u.rent, a, cfg, ev, function (x) { return x.result.yieldOnCost >= t.yoc; }, u.price, u.deal));
    add('All 14 hurdles, none failing', u.ceiling != null ? u.ceiling : bidCeiling(u.rent, a, cfg, ev, u.deal));
    const noWorks = bidCeiling(u.rent, Object.assign({}, a, {refurbFlat: 0, refurbHouse: 0, refurbHmo: 0, refurbOther: 0, epcPerHome: 0}), cfg, ev, u.deal);
    return {
      lines: lines,
      grossBand: {low: u.rent / 0.12, high: u.rent / 0.10},
      noWorks: noWorks,
      median: estPrice(u.site, ctx.prices)
    };
  }

  // Year one: provider income -> our gross rent -> each operating cost -> NOI -> net cash after interest.
  function bridge(u) {
    if (!u || !u.ok) return null;
    const a = u.assumptions, r = u.run.result, c = u.costs;
    const gross = u.rent;
    const noi = gross - c.opex.total;
    const interest = r.interest || 0;
    const cash = noi - interest;
    const rows = [
      {label: 'Provider contract income', value: u.contractIncome, kind: 'start'},
      {label: 'Provider share (' + (100 - a.ownerSharePct) + '%)', value: -(u.contractIncome - gross), kind: 'less'},
      {label: 'Gross rent to us', value: gross, kind: 'sub'}
    ].concat(c.opex.lines.map(function (l) { return {label: l.label, value: -l.amount, kind: 'less'}; }))
      .concat([
        {label: 'NOI', value: noi, kind: 'sub'},
        {label: 'Interest (' + a.ltvPct + '% LTV at ' + (+a.ratePct).toFixed(2) + '%)', value: -interest, kind: 'less'},
        {label: 'Net cash to equity', value: cash, kind: 'total'}
      ]);
    return {rows: rows, noi: noi, netCash: cash, equity: r.equity, cashOnCash: r.equity > 0 ? cash / r.equity : null, opexRatio: gross > 0 ? c.opex.total / gross : null};
  }
  // Price -> purchase tax and acquisition costs -> works -> all-in cost.
  function purchase(u) {
    if (!u || !u.ok) return null;
    const c = u.costs;
    const rows = [{label: 'Price', value: u.price, kind: 'start'}]
      .concat(c.acq.lines.map(function (l) { return {label: l.label, value: l.amount, kind: 'add'}; }))
      .concat(c.works.lines.map(function (l) { return {label: l.label, value: l.amount, kind: 'add'}; }))
      .concat([{label: 'All-in cost', value: u.price + c.acq.total + c.works.total, kind: 'total'}]);
    return {rows: rows, taxNote: c.tax.note, taxAsAt: c.tax.asAt, country: c.tax.country, acqTotal: c.acq.total, worksTotal: c.works.total};
  }

  // Every live contract a site matches, with what is known about it. Blank fields say "Unknown".
  function alternatives(R, siteId) {
    const out = [];
    (R.contracts || []).forEach(function (c) {
      if (c.stage.bucket === 'other') return;
      const m = c.matches.find(function (x) { return x.site.id === siteId; });
      if (!m) return;
      const fw = c.fw || {}, lt = fw.lease_terms || {};
      const src = (fw.sources || []).find(function (x) { return x && x.url; });
      const partners = (c.req.holders || []).filter(function (h) {
        return (h.cities || []).some(function (city) { const t = townOfCity(city); return t === m.site.town || (t === 'Manchester' && m.site.region === 'GM'); });
      }).sort(function (a, b) { return (b.calledOff ? 1 : 0) - (a.calledOff ? 1 : 0); });
      const u = m.uw;
      const rentKnown = !!c.req.annualRent;
      const term = c.req.termYears;
      let terms = term == null ? 'Term unknown; hurdle 14 needs 7+ years.' : term >= 7 ? 'Term ' + term + ' years meets hurdle 14.' : 'Term ' + term + ' years fails hurdle 14 (needs 7+).';
      const who = partners.length ? 'Lease to ' + partners[0].name + (partners[0].calledOff ? ' (homes already placed)' : ' (not yet asked)') + '. ' : (c.req.holders.length ? 'Lease to a provider on it (none recorded in this town). ' : 'No partner recorded. ');
      const rent = u.ok ? (rentKnown ? 'Contract rent £' + Math.round(u.rent).toLocaleString('en-GB') + ' a year. ' : 'Rent unknown; assumed £' + Math.round(u.rent).toLocaleString('en-GB') + ' a year (' + u.assumptions.ownerSharePct + '% of the allowance). ') : 'Rent unknown. ';
      out.push({
        id: c.id, name: c.req.name, buyer: c.req.buyer, url: src ? src.url : '', stage: c.stage, deadline: c.stage.deadline, value: num(fw.value_gbp),
        rentBasis: lt.rent_basis || 'Unknown', term: lt.term || 'Unknown', repairs: lt.repairs || lt.voids || 'Unknown',
        partners: partners.map(function (p) { return {name: p.name, calledOff: p.calledOff}; }), nHolders: c.req.holders.length,
        verdict: u.verdict, rent: u.ok ? u.rent : null, rentKnown: rentKnown, priority: c.priority.total,
        businessCase: who + rent + terms
      });
    });
    const rank = {pass: 0, clear: 0, fail: 1, none: 2};
    return out.sort(function (a, b) { return rank[a.verdict.key] - rank[b.verdict.key] || (b.partners.length ? 1 : 0) - (a.partners.length ? 1 : 0) || a.stage.order - b.stage.order || b.priority - a.priority; });
  }
  function townOfCity(city) {
    const t = String(city || '');
    if (/bristol/i.test(t)) return 'Bristol';
    if (/cheltenham/i.test(t)) return 'Cheltenham';
    if (/manchester/i.test(t)) return 'Manchester';
    return t;
  }

  function verdictOf(g, termFit) {
    const fails = hardFails(g);
    if (fails.length) return {key: 'fail', label: 'Fails', short: 'FAIL', why: 'Fails gate ' + fails.map(function (f) { return f.n; }).join(', ') + ': ' + fails[0].name + '.'};
    if (termFit === false) return {key: 'fail', label: 'Fails on term', short: 'FAIL', why: 'The contract term on file is under the 7 years gate 14 needs.'};
    if (g.verdict === 'PASS') return {key: 'pass', label: 'Passes 14 of 14', short: 'PASS', why: 'All 14 hurdles are cleared.'};
    const open = g.gates.filter(function (x) { return x.status !== 'pass'; }).map(function (x) { return x.n; });
    return {key: 'clear', label: 'Clears the numbers', short: 'CLEARS', why: 'No hurdle fails. Still open: gate ' + open.join(', ') + ' (evidence or IC ratification).'};
  }

  // Underwrite one site. Contract rent, when the framework states one, replaces the allowance.
  function underwrite(site, ctx, req, evidence) {
    const a = config(ctx.gates, ctx.assumptions);
    const out = {site: site, assumptions: a, notes: []};
    const mix = unitMix(site, a);
    out.mix = mix;
    let price = site.guide, priceBasis = site.guideBasis || 'guide';
    if (!(price > 0)) {
      const e = estPrice(site, ctx.prices);
      if (e) { price = e.price * (mix.units > 1 && !mix.shared ? mix.units : 1); priceBasis = 'estimate'; out.notes.push(e.why); }
    }
    out.price = price || null; out.priceBasis = price ? priceBasis : '';
    if (price && priceBasis !== 'estimate') {
      const e = estPrice(site, ctx.prices);
      const per = price / (mix.units > 1 && !mix.shared ? mix.units : 1);
      // No sold-price median for this district (Scotland is not in Price Paid): the guide cannot be sanity-checked.
      if (!e) out.noMedian = true;
      if (e && per < e.price * 0.35) out.priceFlag = 'Guide is ' + Math.round(per / e.price * 100) + '% of the area median. Check tenure: shared ownership, short lease, ground rent or a part interest.';
    }
    const lha = lhaArea(site, ctx.rents);
    out.lha = lha;
    let monthly = null, incomeWhy = '';
    if (req && req.annualRent) { monthly = req.annualRent / 12; incomeWhy = 'Rent stated on the contract.'; }
    else if (lha) {
      const key = mix.shared ? 'shared' : String(mix.beds);
      const rate = lha.monthly[key];
      if (rate) {
        monthly = rate * (lha.proxy ? 1 - a.proxyHaircutPct / 100 : 1);
        incomeWhy = 'Local Housing Allowance ' + (mix.shared ? 'shared room' : mix.beds + '-bed') + ', ' + lha.brma + ', £' + rate + ' a month' + (lha.proxy ? ', less ' + a.proxyHaircutPct + '% (area not confirmed)' : '') + '.';
      }
    }
    const contractIncome = monthly ? monthly * 12 * mix.units : null;
    out.contractIncome = contractIncome; out.incomeWhy = incomeWhy;
    out.rent = contractIncome ? contractIncome * a.ownerSharePct / 100 : null;
    const conf = [];
    if (priceBasis === 'estimate') conf.push('price estimated');
    if (mix.assumed) conf.push('beds assumed');
    if (lha && lha.proxy) conf.push('allowance area not confirmed');
    if (out.priceFlag) conf.push('guide far below area median');
    if (out.noMedian) conf.push('no sold-price check');
    out.confidence = !price || !out.rent ? 'none' : conf.length === 0 ? 'A' : (priceBasis !== 'estimate' && !out.priceFlag && conf.length === 1 ? 'B' : 'C');
    out.confidenceWhy = conf.length ? conf.join(', ') : 'Price and bedrooms are on the listing; allowance area confirmed.';
    if (!price || !out.rent) {
      out.ok = false;
      out.missing = [!price ? 'price' : null, !out.rent ? 'rent (no allowance for this area or form)' : null].filter(Boolean);
      out.verdict = {key: 'none', label: 'Not underwritten', short: '—', why: 'Missing ' + out.missing.join(' and ') + '.'};
      return out;
    }
    const termFit = req && req.termYears != null ? req.termYears >= 7 : null;
    const ev = Object.assign({}, evidence || {});
    out.deal = dealOf(site, mix);
    const run = runGates(price, out.rent, a, ctx.gates, ev, out.deal);
    if (!run.ok) { out.ok = false; out.missing = run.missing; out.verdict = {key: 'none', label: 'Not underwritten', short: '—', why: 'Model needs ' + run.missing.join(', ') + '.'}; return out; }
    out.ok = true; out.run = run; out.termFit = termFit;
    out.costs = run.costs;
    out.noi = out.rent - run.costs.opex.total;
    // Yield on cost: NOI over the all-in cost (price, purchase tax and fees, works).
    out.allIn = run.result.allIn || price;
    out.netYield = out.noi / out.allIn;
    out.grossYield = out.rent / price;
    out.noiYield = run.result.yieldOnCost;
    out.cleared = run.gates.cleared;
    out.fails = hardFails(run.gates).length;
    out.verdict = verdictOf(run.gates, termFit);
    out.ceiling = undefined; out.headroom = undefined;
    if (!ctx.skipCeiling) addCeiling(out, ctx, ev);
    return out;
  }

  // Price x rent-share grid: how many gates fail at each point.
  function sensitivity(site, ctx, req, evidence) {
    const base = underwrite(site, Object.assign({}, ctx, {skipCeiling: true}), req, evidence);
    if (!base.ok) return null;
    const prices = [-0.2, -0.1, 0, 0.1, 0.2];
    const shares = [70, 75, 80, 85, 90];
    const rows = shares.map(function (sh) {
      return prices.map(function (dp) {
        const a = Object.assign({}, ctx.assumptions || {}, {ownerSharePct: sh});
        const u = underwrite(Object.assign({}, site, {guide: base.price * (1 + dp), guideBasis: base.priceBasis}), Object.assign({}, ctx, {assumptions: a, skipCeiling: true}), req, evidence);
        return {share: sh, dp: dp, verdict: u.verdict.key, fails: u.fails, cleared: u.cleared};
      });
    });
    return {prices: prices, shares: shares, rows: rows, basePrice: base.price};
  }

  // Coverage kept in this repository on top of the Partners-site contract list (data/contract-coverage.json):
  // extra regions for national contracts, and council contracts for areas the Partners list does not hold.
  // Returns a new list; the original is not changed. A contract already on the list by name is not added twice.
  function applyCoverage(frameworks, coverage) {
    if (!frameworks || !Array.isArray(frameworks.items) || !coverage) return frameworks;
    const low = function (v) { return String(v || '').toLowerCase(); };
    const items = frameworks.items.map(function (item) {
      let regions = (item.regions || []).slice(), touched = false;
      (coverage.extend || []).forEach(function (x) {
        if (!x.match || low(item.name).indexOf(low(x.match)) < 0) return;
        (x.addRegions || []).forEach(function (r) { if (regions.indexOf(r) < 0) { regions.push(r); touched = true; } });
      });
      return touched ? Object.assign({}, item, {regions: regions}) : item;
    });
    (coverage.add || []).forEach(function (item) {
      if (!item || !item.name || items.some(function (have) { return low(have.name) === low(item.name); })) return;
      items.push(item);
    });
    return Object.assign({}, frameworks, {items: items});
  }

  // ---------- 5. Join everything ----------
  function build(data, opts) {
    const MM = root.MatchModel;
    const o = opts || {};
    const today = o.today || new Date().toISOString().slice(0, 10);
    const reqs = MM.buildRequirements(data.frameworks, data.partners, data.presence, data.offers);
    const fwItems = (data.frameworks && data.frameworks.items) || [];
    const isCurrent = o.isCurrent || function (lot) {
      if (!lot || lot.stale) return false;
      if (!/^(upcoming|available)$/i.test(String(lot.status || ''))) return false;
      const d = String(lot.auction_date || '').slice(0, 10);
      return !(d && d < today);
    };
    const lots = (data.lots && data.lots.lots) || [];
    const supplies = lotSupply(lots, isCurrent).concat(blockSupply(data.blocks));
    const s106Excluded = lots.filter(isS106).length + (((data.blocks && data.blocks.listings) || []).filter(isS106).length);
    const ctx = {gates: data.gates, rents: data.rents, prices: data.prices, assumptions: o.assumptions || {}, skipCeiling: !!o.skipCeiling};
    const evidenceFor = o.evidenceFor || function () { return {}; };

    // Underwrite each site once, with no contract rent. Contract-specific rent is rare and re-run on the match.
    const uw = {};
    const residential = supplies.filter(function (s) { return ['house', 'flat', 'hmo', 'unknown'].indexOf(s.form) >= 0; });
    residential.forEach(function (s) { uw[s.id] = underwrite(s, ctx, null, evidenceFor(s.id)); });

    const contracts = reqs.map(function (req, i) {
      const fw = fwItems[i];
      const stage = stageOf(fw);
      const matches = [];
      residential.forEach(function (s) {
        const m = MM.score(req, s);
        if (!m) return;
        let u = uw[s.id];
        if (req.annualRent) u = underwrite(s, ctx, req, evidenceFor(s.id));
        else if (u.ok && req.termYears != null && req.termYears < 7 && u.verdict.key !== 'fail') {
          u = Object.assign({}, u, {termFit: false, verdict: verdictOf(u.run.gates, false)});
        }
        matches.push({site: s, fit: m, uw: u});
      });
      matches.sort(function (x, y) { return rankKey(y) - rankKey(x); });
      const stats = {sites: matches.length, clear: matches.filter(function (m) { return m.uw.verdict.key === 'clear' || m.uw.verdict.key === 'pass'; }).length,
        pass: matches.filter(function (m) { return m.uw.verdict.key === 'pass'; }).length,
        underwritten: matches.filter(function (m) { return m.uw.ok; }).length};
      const pr = priority(fw, req, stage, stats);
      const evidence = evidenceOf(fw, req);
      return {id: req.id, index: i, fw: fw, req: req, stage: stage, ask: askText(req), matches: matches, stats: stats, priority: pr,
        evidence: evidence, group: groupOf(stage, fw, evidence),
        daysLeft: stage.deadline ? daysBetween(today, stage.deadline) : null};
    });
    contracts.sort(function (a, b) { return a.stage.order - b.stage.order || b.priority.total - a.priority.total; });

    const sites = residential.map(function (s) {
      const on = contracts.filter(function (c) { return c.stage.bucket !== 'other' && c.matches.some(function (m) { return m.site.id === s.id; }); });
      return {site: s, uw: uw[s.id], contracts: on};
    });
    return {today: today, contracts: contracts, sites: sites, supplyCount: supplies.length, s106Excluded: s106Excluded, residentialCount: residential.length,
      synergies: synergies(contracts, data.partners), funnel: funnel(contracts, sites), assumptions: config(data.gates, o.assumptions)};
  }
  function rankKey(m) {
    const v = ({pass: 4, clear: 3, fail: 1, none: 0}[m.uw.verdict.key] || 0) - (m.uw.priceFlag ? 0.5 : 0);
    return v * 1000 + (m.uw.headroom != null ? Math.max(-0.99, Math.min(2, m.uw.headroom)) * 100 : -200) + m.fit.points / 10;
  }

  function funnel(contracts, sites) {
    const live = contracts.filter(function (c) { return c.stage.bucket !== 'other'; });
    const withSites = live.filter(function (c) { return c.stats.sites > 0; });
    const matched = sites.filter(function (s) { return s.contracts.length; });
    return [
      {label: 'Current and upcoming contracts', n: live.length},
      {label: 'Contracts with a site we can buy', n: withSites.length},
      {label: 'Sites matched to a contract', n: matched.length},
      {label: 'Sites underwritten', n: matched.filter(function (s) { return s.uw.ok; }).length},
      {label: 'Sites that clear the numbers', n: matched.filter(function (s) { return s.uw.verdict.key === 'clear' || s.uw.verdict.key === 'pass'; }).length},
      {label: 'Sites passing all 14', n: matched.filter(function (s) { return s.uw.verdict.key === 'pass'; }).length}
    ];
  }

  // Partner x contract x site. Who to call, with what.
  function synergies(contracts, partnersFile) {
    const partners = (partnersFile && partnersFile.partners) || [];
    const byName = {};
    partners.forEach(function (p) { byName[p.name] = p; });
    const rows = {};
    contracts.forEach(function (c) {
      if (c.stage.bucket === 'other') return;
      (c.req.holders || []).forEach(function (h) {
        const p = byName[h.name] || {};
        const r = rows[h.name] || (rows[h.name] = {name: h.name, no: h.no, kind: h.kind, cities: h.cities || [], calledOff: !!h.calledOff,
          turnover: p.turnover || null, netAssets: p.net_assets != null ? p.net_assets : null, insolvency: !!p.insolvency, overdue: !!p.overdue,
          goingConcern: p.going_concern || null, contracts: [], sites: {}, clear: {}, value: 0});
        r.contracts.push({name: c.req.name, stage: c.stage.label, priority: c.priority.total});
        r.value += num(c.fw.value_gbp) || 0;
        c.matches.forEach(function (m) {
          const inTown = (h.cities || []).some(function (city) { return town(city) === m.site.town || (town(city) === 'Manchester' && m.site.region === 'GM'); });
          if (!inTown) return;
          r.sites[m.site.id] = m;
          if (m.uw.verdict.key === 'clear' || m.uw.verdict.key === 'pass') r.clear[m.site.id] = m;
        });
      });
    });
    return Object.keys(rows).map(function (k) {
      const r = rows[k];
      const nSites = Object.keys(r.sites).length, nClear = Object.keys(r.clear).length;
      const risk = r.insolvency || r.overdue || (r.netAssets != null && r.netAssets < 0);
      const score = Math.min(40, r.contracts.length * 8) + Math.min(20, nSites) + Math.min(30, nClear * 6) + (r.calledOff ? 10 : 0) - (risk ? 25 : 0);
      const best = Object.keys(r.clear).map(function (id) { return r.clear[id]; }).filter(function (m) { return !m.uw.priceFlag; }).sort(function (a, b) { return (b.uw.headroom || 0) - (a.uw.headroom || 0); }).slice(0, 3);
      let action = 'Monitor';
      if (risk) action = 'Check covenant first';
      else if (nClear && r.calledOff) action = 'Offer sites now';
      else if (nClear) action = 'Offer sites, confirm call-off';
      else if (nSites) action = 'Agree rent basis';
      return Object.assign({}, r, {nSites: nSites, nClear: nClear, risk: risk, score: Math.max(0, score), best: best, action: action});
    }).sort(function (a, b) { return b.score - a.score; });
  }
  function town(city) {
    const t = String(city || '');
    if (/bristol/i.test(t)) return 'Bristol';
    if (/cheltenham/i.test(t)) return 'Cheltenham';
    if (/manchester/i.test(t)) return 'Manchester';
    return t;
  }

  root.EngineModel = Object.freeze({
    DEFAULTS: DEFAULTS, STAGES: STAGES, GROUPS: GROUPS, evidenceOf: evidenceOf, groupOf: groupOf, stageOf: stageOf, deadlineOf: deadlineOf, priority: priority, askText: askText,
    guideFrom: guideFrom, isS106: isS106, lotSupply: lotSupply, blockSupply: blockSupply, lhaArea: lhaArea, unitMix: unitMix, config: config,
    runGates: runGates, bidCeiling: bidCeiling, addCeiling: addCeiling, solvePrice: solvePrice, priceTargets: priceTargets, alternatives: alternatives, bridge: bridge, purchase: purchase, costModel: costModel, dealOf: dealOf, forecast: forecast, forecastOf: forecastOf, bipNew: bipNew, bipFor: bipFor, monthOf: monthOf, underwrite: underwrite, sensitivity: sensitivity, build: build, applyCoverage: applyCoverage, fmtBig: fmtBig
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
