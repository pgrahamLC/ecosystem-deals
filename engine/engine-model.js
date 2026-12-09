/* Contract-to-site engine. Contracts -> what they want -> sites found -> automated underwriting -> 14 hurdles.
   Pure functions. Needs MatchModel (plan2/match-model.js), QuickModel and GatesModel loaded first.
   Every assumed figure is labelled as assumed. Nothing here is a valuation. */
(function (root) {
  'use strict';

  // House-view defaults. Every figure is an assumption to confirm, shown on the Property page and editable there.
  const DEFAULTS = Object.freeze({
    ownerSharePct: 80,        // rent to us as a share of the provider's contract income. Set from gate 13: 1 / operator cover, rounded down.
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
    exitBasis: 'anchor',      // 'anchor' = sell at exitYieldPct. 'entry' = sell occupied at the yield we bought at (NOI over price). 'value' = sell at exitValue.
    exitValue: null,          // with exitBasis 'value': the stated sale value (after-repair or vacant possession), in pounds.
    leaseUpMonths: 0,         // months with no rent at the start (vacant or letting up). Running costs are still paid.
    cheque: null,             // approved equity cheque, for gate 6. Blank = not entered.
    leaseYears: null,         // operator lease length from rent start, for gate 14. Blank = not entered.
    vpValue: null,            // vacant possession value, for gate 14 when the lease left at sale is short.
    headOperator: '',         // Mack as sub-operator: the head operator that pays Mack (for example Mears). Blank = Mack direct.
    headOperatorEnd: '',      // the head operator's contract end date, shown as the risk on gate 13.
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
    // "2028-29" is a financial year, not month 29: read it as about the middle of the first year.
    if (m && +m[2] >= 1 && +m[2] <= 12) return {y: +m[1], m: +m[2], exact: true};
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

  // Notices from the official feed (data/tenders/official.json: Find a Tender and Contracts Finder) that are not
  // already in front of us. A tender is left out when BiP Tracker carries the same notice or a contract on the
  // Partners site cites it. An award is always shown, and is flagged when it answers something we were watching.
  function plainTitle(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  // Two notices are the same when their titles match, or one title holds the other (BiP sometimes shortens them).
  function sameTitle(a, b) {
    return a.length >= 12 && b.length >= 12 && (a === b || (Math.min(a.length, b.length) >= 20 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0)));
  }
  // The official notice behind a BiP Tracker row, so the row can link to the source as well. Tenders before awards.
  function officialFor(bipNotice, official) {
    const t = plainTitle(bipNotice && bipNotice.title);
    const hits = ((official && official.notices) || []).filter(function (n) { return sameTitle(plainTitle(n.title), t); });
    return hits.filter(function (n) { return n.kind !== 'award'; })[0] || hits[0] || null;
  }
  function officialNew(R, bip, official) {
    const feed = official || (bip && bip.official) || null;
    const list = (feed && feed.notices) || [];
    const bipTitles = ((bip && bip.notices) || []).map(function (n) { return plainTitle(n.title); });
    const cited = (R.contracts || []).map(function (c) { return JSON.stringify((c.fw && c.fw.sources) || []); }).join(' ');
    const sameAsBip = function (n) {
      const t = plainTitle(n.title);
      return bipTitles.some(function (b) { return sameTitle(b, t); });
    };
    const onFile = function (n) { return !!((String(n.id || '').length >= 6 && cited.indexOf(n.id) >= 0) || (String(n.ocid || '').length >= 8 && cited.indexOf(n.ocid) >= 0)); };
    const today = R.today;
    const live = list.filter(function (n) { return n.kind === 'pre-market' || (n.kind === 'open' && (!n.deadline || n.deadline >= today)); });
    const order = {open: 0, 'pre-market': 1};
    const tenders = live.filter(function (n) { return !sameAsBip(n) && !onFile(n); }).sort(function (a, b) {
      return order[a.kind] - order[b.kind] || (a.kind === 'open' ? String(a.deadline || '9').localeCompare(String(b.deadline || '9')) : String(b.published || '').localeCompare(String(a.published || '')));
    });
    const awards = list.filter(function (n) { return n.kind === 'award'; }).map(function (n) { return sameAsBip(n) || onFile(n) ? Object.assign({}, n, {watched: true}) : n; })
      .sort(function (a, b) { return (b.watched ? 1 : 0) - (a.watched ? 1 : 0) || String(b.published || '').localeCompare(String(a.published || '')); });
    return {checked: feed && feed.fetched || null, tenders: tenders, awards: awards, already: live.length - tenders.length, total: list.length};
  }

  // ---------- one tender book from both sources ----------
  // BiP Tracker gives the hand-checked list; the official services give the detail and the awards. Each BiP row is
  // paired with its official notice, official-only notices follow, and the figures below are worked from the pair.
  const REGION_NAMES = {UKD: 'North West', UKK: 'South West', UKG: 'West Midlands', UKM: 'Scotland', UK: 'National'};
  function tenderBook(R, bip, official) {
    const feed = official || (bip && bip.official) || null;
    const today = R.today;
    const off = officialNew(R, bip, feed);
    const names = (R.contracts || []).map(function (c) { return String(c.req.name || ''); });
    const rows = [];
    ((bip && bip.notices) || []).forEach(function (n) {
      const twin = officialFor(n, feed);
      const kind = n.kind === 'open' && n.deadline && n.deadline < today ? 'closed' : n.kind;
      const mine = n.framework ? (R.contracts || []).filter(function (c) { return String(c.req.name || '').indexOf(n.framework) >= 0; })[0] : null;
      const onList = !!mine;
      const links = [{name: 'BiP', url: n.url}];
      if (twin) links.push({name: twin.source, url: twin.url});
      rows.push({title: n.title, buyer: n.buyer, kind: kind, deadline: n.deadline || (twin && twin.deadline) || null, published: n.published || (twin && twin.published) || null,
        value: n.value || (twin && twin.value) || null, area: n.area || (twin && twin.area) || null, region: n.region || (twin && twin.region) || null, note: n.note || '',
        sources: twin ? 'both' : 'bip', links: links, detail: twin && twin.detail || null, matched: twin && twin.matched || null, on_contract_list: onList, contract_id: mine ? mine.id : null, bip_id: n.id, official_id: twin ? twin.id : null, summary: twin && twin.detail && twin.detail.summary || ''});
    });
    off.tenders.forEach(function (n) {
      rows.push({title: n.title, buyer: n.buyer, kind: n.kind, deadline: n.deadline || null, published: n.published || null, value: n.value || null, area: n.area || null, region: n.region || null, note: '',
        sources: 'official', links: [{name: n.source, url: n.url}], detail: n.detail || null, matched: n.matched || null, in_title: n.in_title, on_contract_list: false, contract_id: null, official_id: n.id, summary: n.detail && n.detail.summary || ''});
    });
    const order = {open: 0, 'pre-market': 1, closed: 2};
    rows.sort(function (a, b) {
      return (order[a.kind] == null ? 9 : order[a.kind]) - (order[b.kind] == null ? 9 : order[b.kind])
        || (a.kind === 'pre-market' ? String(b.published || '').localeCompare(String(a.published || '')) : String(a.deadline || '9').localeCompare(String(b.deadline || '9')));
    });
    return {checked: {bip: bip && bip.fetched || null, official: off.checked}, rows: rows, awards: off.awards, stats: tenderStats(rows, off.awards, today)};
  }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function plainDay(iso, noDay) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? (noDay ? '' : +m[3] + ' ') + MON[+m[2] - 1] + ' ' + m[1] : ''; }
  // Supplier names arrive in every style. A name typed all in capitals is put into ordinary case; short codes stay.
  function tidyName(name) {
    const t = String(name || '').trim();
    if (/[a-z]/.test(t)) return t;
    return t.toLowerCase().replace(/\b[a-z][a-z0-9']*/g, function (w) {
      if (/^(ymca|ywca|nhs|cic|uk|cgl|p3|gmca|plc|llp)$/.test(w)) return w.toUpperCase();
      if (/^(and|of|for|the|in|to)$/.test(w)) return w;
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).replace(/^[a-z]/, function (c) { return c.toUpperCase(); });
  }
  // What the official notice adds to a BiP Tracker row, as one line. Only what the notice states.
  function detailLine(d) {
    if (!d) return '';
    const yrs = function (n) { return n + (n === 1 ? ' year' : ' years'); };
    const out = [];
    if (d.term_years) out.push(yrs(d.term_years) + (d.starts ? ' from ' + plainDay(d.starts, true) : '') + (d.max_term_years && d.max_term_years > d.term_years ? ', up to ' + d.max_term_years + ' with extensions' : ''));
    else if (d.starts) out.push('starts ' + plainDay(d.starts, true));
    if (d.lots) out.push(d.lots + ' lots');
    if (d.award_due) out.push('award expected ' + plainDay(d.award_due));
    if (d.procedure) out.push(d.procedure);
    if (d.sme || d.vcse) out.push('suitable for ' + (d.sme ? 'small firms' : '') + (d.sme && d.vcse ? ' and ' : '') + (d.vcse ? 'charities' : ''));
    if (d.bid_via) out.push('bids via ' + d.bid_via);
    if (d.next_tender) out.push('next tender expected ' + plainDay(d.next_tender, true));
    return out.join(' · ');
  }
  function tenderStats(rows, awards, today) {
    const sum = function (list) { return list.reduce(function (t, r) { return t + (+r.value || 0); }, 0); };
    const median = function (list) { const v = list.filter(function (x) { return x != null && isFinite(x); }).sort(function (a, b) { return a - b; }); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
    const days = function (a, b) { return a && b ? Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) : null; };
    const open = rows.filter(function (r) { return r.kind === 'open'; });
    const pre = rows.filter(function (r) { return r.kind === 'pre-market'; });
    const waiting = rows.filter(function (r) { return r.kind === 'closed'; });
    const soon = open.filter(function (r) { const d = days(today, r.deadline); return d != null && d >= 0 && d <= 30; });
    const byRegion = Object.keys(REGION_NAMES).map(function (code) {
      const o = open.filter(function (r) { return r.region === code; }), p = pre.filter(function (r) { return r.region === code; });
      return {code: code, region: REGION_NAMES[code], open: o.length, open_value: sum(o), pre_market: p.length, awards: awards.filter(function (a) { return a.region === code; }).length};
    }).filter(function (x) { return x.open || x.pre_market || x.awards; });
    // Who is winning: one line per supplier across the award notices.
    const winners = {};
    awards.forEach(function (a) {
      const list = a.suppliers || [];
      list.forEach(function (name) {
        const key = String(name).toLowerCase().replace(/\b(ltd|limited|cic|plc)\b\.?/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
        if (!key) return;
        const w = winners[key] || (winners[key] = {name: tidyName(name), awards: 0, value: 0, shared: 0, buyers: [], ids: []});
        w.awards++;
        w.ids.push(a.id);
        // A contract shared between several suppliers is counted once per supplier but its value is not split or added.
        if (list.length === 1) w.value += +a.value || 0; else w.shared++;
        if (a.buyer && w.buyers.indexOf(a.buyer) < 0) w.buyers.push(a.buyer);
      });
    });
    const top = Object.keys(winners).map(function (k) { return winners[k]; }).sort(function (a, b) { return b.awards - a.awards || b.value - a.value; }).slice(0, 6);
    const withTerm = rows.concat(awards).filter(function (r) { return r.detail && r.detail.term_years; });
    const paired = rows.filter(function (r) { return r.sources === 'both'; }).length;
    const stats = {
      open: open.length, open_value: sum(open), open_without_value: open.filter(function (r) { return !r.value; }).length,
      closing_30_days: soon.length, next_deadline: open.map(function (r) { return r.deadline; }).filter(Boolean).sort()[0] || null,
      pre_market: pre.length, awaiting_award: waiting.length,
      awards: awards.length, awards_value: sum(awards), awards_watched: awards.filter(function (a) { return a.watched; }).length,
      by_region: byRegion, winners: top,
      median_term_years: median(withTerm.map(function (r) { return r.detail.term_years; })),
      median_max_term_years: median(withTerm.map(function (r) { return r.detail.max_term_years || r.detail.term_years; })),
      with_extension: withTerm.filter(function (r) { return r.detail.max_term_years; }).length, with_term: withTerm.length,
      median_days_to_bid: median(open.concat(waiting).map(function (r) { return days(r.published, r.deadline); }).filter(function (d) { return d != null && d > 0; })),
      open_to_small_firms: open.concat(pre).filter(function (r) { return r.detail && r.detail.sme; }).length,
      sources: {both: paired, bip_only: rows.filter(function (r) { return r.sources === 'bip'; }).length, official_only: rows.filter(function (r) { return r.sources === 'official'; }).length}
    };
    stats.takeaways = tenderTakeaways(stats, open, soon);
    return stats;
  }
  // The same figures as sentences. Nothing here is a judgement: each line restates a count above.
  function tenderTakeaways(s, open, soon) {
    const out = [];
    const gbp = function (v) { return v >= 1e9 ? '£' + (v / 1e9).toFixed(1) + 'bn' : v >= 1e6 ? '£' + (v / 1e6).toFixed(1) + 'm' : v >= 1e3 ? '£' + Math.round(v / 1e3) + 'k' : '£' + Math.round(v); };
    if (s.open) {
      const big = open.filter(function (r) { return r.value; }).sort(function (a, b) { return b.value - a.value; })[0];
      out.push(s.open + ' tender' + (s.open === 1 ? ' is' : 's are') + ' open for bids' + (s.open_value ? ', worth ' + gbp(s.open_value) + ' in stated value' : '')
        + (s.open_without_value ? ' (' + s.open_without_value + ' give no value)' : '') + '.' + (big && s.open > 1 ? ' The largest is ' + big.title + ' (' + big.buyer + ', ' + gbp(big.value) + ').' : ''));
    } else out.push('No tender is open for bids right now.');
    if (soon.length) out.push(soon.length + ' close' + (soon.length === 1 ? 's' : '') + ' within 30 days; the next deadline is ' + plainDay(s.next_deadline) + '.');
    if (s.pre_market) out.push(s.pre_market + ' more ' + (s.pre_market === 1 ? 'is' : 'are') + ' at market engagement, before a tender: the point at which a buyer can still be influenced.');
    const lead = s.by_region.slice().sort(function (a, b) { return (b.open + b.pre_market) - (a.open + a.pre_market); })[0];
    if (lead && (lead.open + lead.pre_market) > 0 && s.by_region.length > 1) out.push(lead.region + ' has the most live activity: ' + lead.open + ' open and ' + lead.pre_market + ' before the tender.');
    if (s.with_term >= 3 && s.median_term_years) out.push('Contracts run a typical ' + s.median_term_years + ' years' + (s.with_extension && s.median_max_term_years > s.median_term_years ? ', or ' + s.median_max_term_years + ' with extensions' : '')
      + ' (' + s.with_term + ' notices state a term).');
    if (s.median_days_to_bid) out.push('Buyers allow a typical ' + Math.round(s.median_days_to_bid) + ' days between publishing a tender and its deadline.');
    const w = s.winners[0];
    if (w && w.awards > 1) out.push(w.name + ' won the most recent awards: ' + w.awards + (w.value ? ', worth ' + gbp(w.value) : '') + ', from ' + w.buyers.slice(0, 3).join(', ') + '.');
    if (s.awards_watched) out.push(s.awards_watched + ' award' + (s.awards_watched === 1 ? '' : 's') + ' answer' + (s.awards_watched === 1 ? 's' : '') + ' a notice we were watching.');
    return out;
  }

  // ---------- the contract list as figures ----------
  // Counts over the contracts on file: how an owner gets in, where, when they open, and which lease terms are
  // published. Each group keeps the ids of its contracts, so a screen can open the list behind any number.
  const LEASE_FIELDS = [['rent_basis', 'Rent basis'], ['term', 'Lease term'], ['standards', 'Property standards'], ['repairs', 'Repairs'], ['voids', 'Voids'], ['furnishing', 'Furnishing'],
    ['utilities_ctax', 'Utilities and council tax'], ['indexation', 'Rent indexation'], ['breaks', 'Break clauses'], ['handback', 'Handback']];
  const AREA_NAMES = {GM: 'Greater Manchester', BRS: 'Bristol area', GLOS: 'Gloucestershire', National: 'National'};
  const ROUTE_NOTES = {'Partner-led': 'We lease to a provider that holds the contract', 'Direct bid': 'An owner can apply or bid directly', 'Monitor': 'No way in for an owner yet: watch it'};
  function stated(v) { const t = String(v == null ? '' : v).trim(); return t && !/^(not stated|not published|unknown|n\/a|none|tbc|unverified)$/i.test(t) ? t : ''; }
  function contractBook(R, bip) {
    const all = R.contracts || [];
    const live = function (c) { return c.group === 'evidenced' || c.group === 'active'; };
    const val = function (list) { return list.reduce(function (t, c) { return t + (+c.fw.value_gbp || 0); }, 0); };
    const line = function (label, note, list) {
      return {label: label, note: note || '', count: list.length, live: list.filter(live).length, upcoming: list.filter(function (c) { return c.group === 'upcoming'; }).length,
        value: val(list.filter(function (c) { return c.group !== 'closed'; })), ids: list.map(function (c) { return c.id; })};
    };
    const routes = [];
    all.forEach(function (c) { const r = c.fw.investor_route || 'Not recorded'; if (routes.indexOf(r) < 0) routes.push(r); });
    const order = ['Direct bid', 'Partner-led', 'Monitor'];
    routes.sort(function (a, b) { return (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b)); });
    const areas = [];
    all.forEach(function (c) { (c.fw.regions || []).forEach(function (r) { if (areas.indexOf(r) < 0) areas.push(r); }); });
    areas.sort(function (a, b) { return Object.keys(AREA_NAMES).indexOf(a) - Object.keys(AREA_NAMES).indexOf(b); });
    const fc = forecast(R, bip);
    const openNow = (fc.filter(function (b) { return b.key === 'now'; })[0] || {rows: []}).rows.length;
    const terms = LEASE_FIELDS.map(function (f) {
      const items = all.filter(function (c) { return c.group !== 'closed' && stated((c.fw.lease_terms || {})[f[0]]); })
        .map(function (c) { return {id: c.id, name: c.req.name, buyer: c.req.buyer, text: stated(c.fw.lease_terms[f[0]])}; });
      return {key: f[0], label: f[1], count: items.length, items: items};
    });
    const current = all.filter(function (c) { return c.group !== 'closed'; });
    const years = current.map(function (c) { return c.req.termYears; }).filter(function (y) { return y != null && isFinite(y); }).sort(function (a, b) { return a - b; });
    const book = {
      total: all.length, current: current.length, live: all.filter(live).length, evidenced: all.filter(function (c) { return c.group === 'evidenced'; }).length,
      upcoming: all.filter(function (c) { return c.group === 'upcoming'; }).length, closed: all.filter(function (c) { return c.group === 'closed'; }).length,
      value: val(current), with_value: current.filter(function (c) { return +c.fw.value_gbp > 0; }).length, open_now: openNow,
      term_years: years.length ? {count: years.length, shortest: years[0], longest: years[years.length - 1], median: years.length % 2 ? years[(years.length - 1) / 2] : (years[years.length / 2 - 1] + years[years.length / 2]) / 2,
        seven_or_more: years.filter(function (y) { return y >= 7; }).length} : null,
      by_route: routes.map(function (r) { return line(r, ROUTE_NOTES[r], all.filter(function (c) { return (c.fw.investor_route || 'Not recorded') === r; })); }),
      by_area: areas.map(function (a) { return line(AREA_NAMES[a] || a, '', all.filter(function (c) { return (c.fw.regions || []).indexOf(a) >= 0; })); }),
      by_stage: Object.keys(GROUPS).map(function (g) { return line(GROUPS[g], '', all.filter(function (c) { return c.group === g; })); }),
      by_when: fc.map(function (b) { return {label: b.label, count: b.rows.length, value: val(b.rows.map(function (r) { return r.contract; })), ids: b.rows.map(function (r) { return r.contract.id; })}; }),
      lease_terms: terms
    };
    // One row per contract for a timeline: when it runs, when it next opens to us, and how many firms are on it.
    const rowOf = function (c) {
      const f = forecastOf(c, R.today, bip), st = monthOf(c.fw.start), en = monthOf(c.fw.end);
      const status = c.group === 'closed' ? 'closed' : c.group === 'upcoming' ? 'upcoming' : f && f.bucket === 'now' ? 'open' : 'live';
      const nxt = f && f.when ? monthOf(f.when) : null;
      return {id: c.id, name: c.req.name, buyer: c.req.buyer, status: status, start: st ? iso(st) : null, start_exact: !!(st && st.exact), end: en ? iso(en) : null, end_exact: !!(en && en.exact),
        next: nxt ? iso(nxt) : null, next_label: f ? f.label : '', next_stated: !!(f && f.stated), firms: (c.req.holders || []).length || (c.fw.suppliers || []).length, value: +c.fw.value_gbp || null};
    };
    book.rows = all.map(rowOf);
    const STATUS = [['open', 'Open to us now'], ['upcoming', 'Upcoming'], ['live', 'Live, closed to new entrants'], ['closed', 'Closed or ended']];
    book.by_status = STATUS.map(function (x) { const list = book.rows.filter(function (r) { return r.status === x[0]; }); return {key: x[0], label: x[1], count: list.length, value: list.reduce(function (t, r) { return t + (r.value || 0); }, 0), ids: list.map(function (r) { return r.id; })}; });
    const SIZES = [['none', 'None recorded', 0, 0], ['one', '1 firm', 1, 1], ['few', '2 to 5 firms', 2, 5], ['some', '6 to 20 firms', 6, 20], ['many', 'More than 20 firms', 21, 1e9]];
    const cur = book.rows.filter(function (r) { return r.status !== 'closed'; });
    book.by_firms = SIZES.map(function (x) { const list = cur.filter(function (r) { return r.firms >= x[2] && r.firms <= x[3]; }); return {key: x[0], label: x[1], count: list.length, ids: list.map(function (r) { return r.id; })}; });
    // Which firms hold the most contracts. Names come from the partner record, so one firm is one line.
    const firms = {};
    all.forEach(function (c) {
      if (c.group === 'closed') return;
      (c.req.holders || []).forEach(function (h) {
        const key = h.no || String(h.name).toLowerCase();
        const x = firms[key] || (firms[key] = {name: h.name, kind: h.kind || '', contracts: 0, homes_placed_on: 0, ids: []});
        if (x.ids.indexOf(c.id) >= 0) return;
        x.contracts++; x.ids.push(c.id);
        if (h.calledOff) x.homes_placed_on++;
      });
    });
    const firmList = Object.keys(firms).map(function (key) { return firms[key]; }).sort(function (a, b) { return b.contracts - a.contracts || b.homes_placed_on - a.homes_placed_on || a.name.localeCompare(b.name); });
    book.firms = {distinct: firmList.length, on_more_than_one: firmList.filter(function (x) { return x.contracts > 1; }).length, top: firmList.slice(0, 12)};
    book.takeaways = contractTakeaways(book);
    return book;
  }
  // The same counts as sentences. Each line restates a figure above; none is a judgement.
  function contractTakeaways(b) {
    const out = [];
    const gbp = function (v) { return v >= 1e9 ? '£' + (v / 1e9).toFixed(1) + 'bn' : v >= 1e6 ? '£' + (v / 1e6).toFixed(1) + 'm' : '£' + Math.round(v / 1e3) + 'k'; };
    out.push(b.total + ' contracts are on file: ' + b.live + ' live (' + b.evidenced + ' confirmed by a notice or a partner with homes placed), ' + b.upcoming + ' upcoming and ' + b.closed + ' closed.');
    if (b.value) out.push('The live and upcoming contracts state ' + gbp(b.value) + ' between them (' + b.with_value + ' of ' + b.current + ' give a figure). That is the buyer\'s total, not rent to an owner.');
    const direct = b.by_route.filter(function (r) { return r.label === 'Direct bid'; })[0], partner = b.by_route.filter(function (r) { return r.label === 'Partner-led'; })[0];
    if (direct || partner) out.push((direct ? direct.count + ' can be entered directly by an owner' : 'None can be entered directly by an owner') + (partner ? '; ' + partner.count + ' are reached by leasing to a provider that holds the contract' : '') + '.');
    const rent = b.lease_terms.filter(function (t) { return t.key === 'rent_basis'; })[0], term = b.lease_terms.filter(function (t) { return t.key === 'term'; })[0];
    if (rent && term) out.push(rent.count + ' of ' + b.current + ' publish how rent is set and ' + term.count + ' publish a lease term. A blank is unknown, not a no.');
    if (b.term_years) out.push('Where a term in years is given (' + b.term_years.count + ' contracts) it runs from ' + b.term_years.shortest + ' to ' + b.term_years.longest + ' years; ' + b.term_years.seven_or_more + (b.term_years.seven_or_more === 1 ? ' reaches' : ' reach') + ' the 7 years the model needs.');
    const open = b.by_status.filter(function (x) { return x.key === 'open'; })[0];
    if (open && open.count) out.push(open.count + ' ' + (open.count === 1 ? 'is' : 'are') + ' open to us now.');
    if (b.firms.distinct) out.push(b.firms.distinct + ' firms are named on the live and upcoming contracts; ' + b.firms.on_more_than_one + (b.firms.on_more_than_one === 1 ? ' is' : ' are') + ' on more than one.');
    return out;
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
    // Under £5,000 is not a guide for a home (a fee, a weekly rent or a parsing slip, e.g. a "£225" guide); treat it as none.
    if (num(lot.guide_price) >= 5000) return {price: +lot.guide_price, basis: 'guide'};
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
      // Whether the guide, size and date were checked against the lot's own page, and what that check changed.
      const pc = lot.page_checked || null;
      row.checked = !!(pc && pc.verified && !pc.unverified);
      row.uncheckedWhy = row.checked ? '' : (pc && pc.unverified) || 'Not yet checked against the lot\'s own page. Confirm the guide price, bedrooms and auction date there before relying on them.';
      row.corrections = pc && pc.changed ? pc.changed : null;
      if (lot.units > 1 && !row.units) row.units = lot.units;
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
    // Typed in on the Property page: the number of homes (or HMO rooms) is taken as stated.
    if (site.unitsTyped && site.units >= 1) {
      if (site.form === 'hmo') return {units: site.units, beds: 'shared', shared: true, assumed: false, why: site.units + ' HMO rooms typed in.'};
      const b = site.beds ? Math.min(4, site.beds) : (site.form === 'house' ? a.houseBeds : a.flatBeds);
      return {units: site.units, beds: b, shared: false, assumed: !site.beds, why: site.units + (site.units > 1 ? ' homes' : ' home') + ' typed in' + (site.beds ? ', ' + site.beds + '-bed' : ', ' + b + '-bed assumed') + '.'};
    }
    if (site.units > 1) return {units: site.units, beds: site.beds || a.blockBeds, shared: false, assumed: !site.beds, why: site.units + ' homes stated' + (site.beds ? '' : ', ' + a.blockBeds + '-bed assumed') + '.'};
    const u = unitsFrom(site.address);
    if (u && u > 1) return {units: u, beds: site.beds ? Math.min(4, site.beds) : a.blockBeds, shared: false, assumed: !site.beds, why: u + ' units read from the title, ' + (site.beds ? site.beds + '-bed stated.' : a.blockBeds + '-bed assumed.')};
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
    // Rent to us is the largest share of the contract income that still clears gate 13 (operator cover), unless typed.
    const cover = gatesCfg && Number(gatesCfg.operatorCoverMin) > 0 ? Number(gatesCfg.operatorCoverMin) : null;
    if (cover && !(overrides && overrides.ownerSharePct != null)) a.ownerSharePct = Math.floor(1000 / cover) / 10;
    // Sub-operator: our rent is the head-lease rent, with no Mack share taken off.
    if (a.headOperator && !(overrides && overrides.ownerSharePct != null)) a.ownerSharePct = 100;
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
    // 'value' = sell at a stated value (after-repair or vacant possession): the exit yield is the stabilised NOI over it.
    const valueYield = a.exitBasis === 'value' && a.exitValue > 0 && rent - c.opex.total > 0 ? (rent - c.opex.total) / a.exitValue * 100 : null;
    const exitYield = valueYield != null ? valueYield : a.exitBasis === 'entry' && entryYield > 0 ? entryYield : a.exitYieldPct;
    // Lease-up: months with no rent at the start of the hold. The running costs are still paid while the homes are empty.
    const leaseUp = Math.max(0, Math.round(Number(a.leaseUpMonths) || 0));
    return {
      name: '', basis: 'price', price: String(Math.round(price)), rent1: String(Math.round(rent)),
      opexPct: String(c.opexPctAt(rent)), growthPct: '0',
      costsPct: String(price > 0 ? c.acq.total / price * 100 : 0),
      capexBasis: 'amount', capexAmount: String(Math.round(c.works.total)),
      ltvPct: String(a.ltvPct), ratePct: String(a.ratePct), loanType: 'io', termYears: '25',
      entryMonth: a.entryMonth, exitMonth: Q.monthText(start + Math.round(a.holdYears * 12)),
      exitYieldPct: String(exitYield), saleCostsPct: String(a.saleCostsPct),
      rentFreeMonths: leaseUp > 0 ? String(leaseUp) : '', rentFreeOpex: leaseUp > 0 ? 'passing' : '',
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
    // With a lease-up the first year is part empty, so the gates on yield and cover use the stabilised NOI (rent less
    // the running costs), as the hurdles define them. The cash flow, and so every IRR and multiple, keeps the empty months.
    const leaseUp = Number(input.rentFreeMonths) > 0;
    const stabNoi = rent - costs.opex.total;
    const stabDown = downRent - (costs.opex.fixed + costs.opex.varPct * downRent);
    const noiUse = leaseUp ? stabNoi : r.noi1;
    const leaseYears = Number(a.leaseYears) > 0 ? Number(a.leaseYears) : null;
    const metrics = {
      noi: noiUse, annualRent: rent, annualOpex: costs.opex.total,
      fees: r.purchaseCosts, allIn: r.allIn, price: r.price, debt: r.debt, interestRate: a.ratePct / 100,
      annualInterest: r.interest, yieldOnCost: leaseUp ? (r.allIn > 0 ? stabNoi / r.allIn : null) : r.yieldOnCost, profitOnCost: r.profitOnCost,
      // Exit value net of the buyer's purchase costs (plan convention c.6.8%), for profit on cost and the sale LTV.
      exitValue: r.exitValue > 0 ? r.exitValue / 1.068 : null,
      unleveredIrr: r.unleveredIrr, leveredIrr: r.leveredIrr, leveredMultiple: r.multiple,
      peakEquity: r.equity, cheque: Number(a.cheque) > 0 ? Number(a.cheque) : null, paybackYears: payback, holdYears: r.holdYears,
      cashOnCash: r.cashOnCash, ltv: r.ltv, ltc: r.ltc, dscr: leaseUp ? (r.interest > 0 ? stabNoi / r.interest : null) : r.interestCover,
      // Gate 14 facts, when typed: lease length from rent start and the vacant possession value.
      leaseRemaining: leaseYears != null ? leaseYears - r.holdYears : null, vpValue: Number(a.vpValue) > 0 ? Number(a.vpValue) : null,
      breakEvenLev: beL, breakEvenUnlev: beU, annualLevered: annualLevered,
      operatorCover: share > 0 ? 1 / share : null,
      headOperator: a.headOperator || '', headOperatorEnd: a.headOperatorEnd || '',
      downside: d.ok ? {multiple: d.multiple, dscr: leaseUp ? (d.interest > 0 ? stabDown / d.interest : null) : d.interestCover, unleveredIrr: d.unleveredIrr, ltv: d.ltv} : null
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
    let a = config(ctx.gates, ctx.assumptions);
    const mix = unitMix(site, a);
    // A works cost typed in for this property replaces the per-home allowances, the EPC allowance and the contingency.
    if (site.worksTotal != null && isFinite(site.worksTotal) && site.worksTotal >= 0) {
      const per = site.worksTotal / (mix.shared ? 1 : Math.max(1, mix.units));
      a = Object.assign({}, a, {refurbFlat: per, refurbHouse: per, refurbHmo: per, refurbOther: per, epcPerHome: 0, contingencyPct: 0});
    }
    const out = {site: site, assumptions: a, notes: []};
    if (site.edited && site.edited.length) out.notes.push('Typed in for this property: ' + site.edited.join(', ') + '.');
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
    // Rent to us typed in for this property: used as stated. The provider income is grossed up so hurdle 13 still reads.
    if (site.rentPa > 0) { out.rent = site.rentPa; out.contractIncome = site.rentPa / (a.ownerSharePct / 100); out.incomeWhy = 'Rent to us typed in for this property.'; }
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

  // ---------- Monte Carlo: how sure is the price? ----------
  // Each run redraws the inputs we do not know and re-runs the 14 hurdles. Ranges are low / most likely / high
  // around the house assumption (a triangular draw), and are assumptions themselves: they measure the effect of
  // uncertainty, they do not remove it. The same draws are reused at every price, so results are stable.
  const SIM = Object.freeze({
    runs: 300,
    confidence: 0.8,            // "a bid that passes 8 runs in 10"
    rentPct: [-15, 0, 10],      // rent to us, % around the modelled rent. Skewed down: the share set from the cover hurdle is a ceiling more often than a floor.
    voidPct: [1, null, 10],     // voids and bad debt, % of rent. Most likely = the house assumption.
    worksPct: [-30, 0, 100],    // refurbishment and EPC allowance, % around the allowance. Overruns are larger than savings.
    upkeepPct: [-20, 0, 50],    // repairs and lifecycle reserve, % around the allowance.
    exitYieldPts: [-0.5, 0, 1], // exit yield, percentage points around the house yield.
    ratePts: [-0.75, 0, 1.5],   // interest rate, percentage points around the house rate.
    bedsWrong: 0.4              // where the bed count is assumed: chance it is one out (half down, half up).
  });
  const SIM_LABEL = {rent: 'Rent to us', voids: 'Voids and bad debt', works: 'Works cost', upkeep: 'Repairs and upkeep', exit: 'Exit yield', rate: 'Interest rate', beds: 'Bed count'};
  function rng(seedText) {
    let h = 1779033703 ^ String(seedText || '').length;
    for (let i = 0; i < String(seedText || '').length; i++) { h = Math.imul(h ^ String(seedText).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
    let a = h >>> 0;
    return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function tri(u, lo, mode, hi) {
    if (!(hi > lo)) return mode;
    const f = (mode - lo) / (hi - lo);
    return u < f ? lo + Math.sqrt(u * (hi - lo) * (mode - lo)) : hi - Math.sqrt((1 - u) * (hi - lo) * (hi - mode));
  }
  function pctile(sorted, p) { if (!sorted.length) return null; const i = (sorted.length - 1) * p, lo = Math.floor(i), hi = Math.min(lo + 1, sorted.length - 1); return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo); }
  function simDraws(u, opts) {
    const o = Object.assign({}, SIM, opts || {}), a = u.assumptions, next = rng((u.site && u.site.id) || 'site');
    const beds = Number(u.mix && u.mix.beds), rates = u.lha && u.lha.monthly;
    const canShift = !!(u.mix && u.mix.assumed && !u.mix.shared && rates && rates[String(beds)] && !/^Rent stated/.test(u.incomeWhy || ''));
    const draws = [];
    for (let i = 0; i < o.runs; i++) {
      const d = {rent: tri(next(), o.rentPct[0], o.rentPct[1], o.rentPct[2]), voids: tri(next(), o.voidPct[0], o.voidPct[1] == null ? a.voidPct : o.voidPct[1], o.voidPct[2]),
        works: tri(next(), o.worksPct[0], o.worksPct[1], o.worksPct[2]), upkeep: tri(next(), o.upkeepPct[0], o.upkeepPct[1], o.upkeepPct[2]),
        exit: tri(next(), o.exitYieldPts[0], o.exitYieldPts[1], o.exitYieldPts[2]), rate: tri(next(), o.ratePts[0], o.ratePts[1], o.ratePts[2]), beds: 0, bedFactor: 1};
      const b = next();
      if (canShift && b < o.bedsWrong) {
        const shift = b < o.bedsWrong / 2 ? -1 : 1, other = rates[String(beds + shift)];
        if (other) { d.beds = shift; d.bedFactor = other / rates[String(beds)]; }
      }
      draws.push(d);
    }
    return {draws: draws, options: o, bedsVaried: canShift};
  }
  function simRun(u, cfg, ev, price, d) {
    const a = u.assumptions, w = 1 + d.works / 100, k = 1 + d.upkeep / 100;
    const a2 = Object.assign({}, a, {voidPct: d.voids, refurbFlat: a.refurbFlat * w, refurbHouse: a.refurbHouse * w, refurbHmo: a.refurbHmo * w, refurbOther: a.refurbOther * w,
      epcPerHome: a.epcPerHome * w, repairsPerHome: a.repairsPerHome * k, lifecyclePerHome: a.lifecyclePerHome * k,
      exitYieldPct: Math.max(1, a.exitYieldPct + d.exit), ratePct: Math.max(0.5, a.ratePct + d.rate)});
    const run = runGates(price, u.rent * (1 + d.rent / 100) * d.bedFactor, a2, cfg, ev, u.deal);
    return run.ok ? {pass: hardFails(run.gates).length === 0, lev: run.result.leveredIrr, yoc: run.result.yieldOnCost} : {pass: false, lev: null, yoc: null};
  }
  // opts.bid: also search for the highest price that passes in `confidence` of the runs (slower).
  function simulate(u, ctx, evidence, opts) {
    if (!u || !u.ok) return null;
    const cfg = ctx.gates, ev = Object.assign({}, evidence || {}), set = simDraws(u, opts), draws = set.draws, o = set.options;
    const at = function (price) { return draws.map(function (d) { return simRun(u, cfg, ev, price, d); }); };
    // Does the price pass in at least `confidence` of the runs? Stops as soon as the answer is settled.
    const enough = function (price) {
      const need = Math.ceil(o.confidence * draws.length - 1e-9), spare = draws.length - need;
      let pass = 0, fail = 0;
      for (let i = 0; i < draws.length; i++) {
        if (simRun(u, cfg, ev, price, draws[i]).pass) { if (++pass >= need) return true; } else if (++fail > spare) return false;
      }
      return pass >= need;
    };
    const base = at(u.price);
    const passRate = base.filter(function (r) { return r.pass; }).length / base.length;
    const band = function (key) { const v = base.map(function (r) { return r[key]; }).filter(function (x) { return x != null && isFinite(x); }).sort(function (x, y) { return x - y; }); return v.length >= base.length * 0.5 ? {p10: pctile(v, 0.1), p50: pctile(v, 0.5), p90: pctile(v, 0.9)} : null; };
    // What moves the result most: correlation of each input with the yield on cost, as a share of the total.
    const ys = base.map(function (r) { return r.yoc; });
    const corr = function (key) {
      const pts = draws.map(function (d, i) { return [d[key], ys[i]]; }).filter(function (p) { return p[1] != null && isFinite(p[1]); });
      const n = pts.length; if (n < 10) return 0;
      const mx = pts.reduce(function (t, p) { return t + p[0]; }, 0) / n, my = pts.reduce(function (t, p) { return t + p[1]; }, 0) / n;
      let sxy = 0, sxx = 0, syy = 0; pts.forEach(function (p) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) * (p[0] - mx); syy += (p[1] - my) * (p[1] - my); });
      return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
    };
    // Exit yield and interest rate do not move yield on cost, so they are measured against the pass or fail instead.
    const passCorr = function (key) {
      const n = draws.length, my = passRate; if (my <= 0 || my >= 1) return 0;
      const mx = draws.reduce(function (t, d) { return t + d[key]; }, 0) / n;
      let sxy = 0, sxx = 0; draws.forEach(function (d, i) { sxy += (d[key] - mx) * ((base[i].pass ? 1 : 0) - my); sxx += (d[key] - mx) * (d[key] - mx); });
      return sxx > 0 ? sxy / Math.sqrt(sxx * n * my * (1 - my)) : 0;
    };
    const mixed = passRate > 0 && passRate < 1;
    const keys = ['rent', 'voids', 'works', 'upkeep', 'exit', 'rate'].concat(set.bedsVaried ? ['beds'] : []);
    const raw = keys.map(function (key) { const c = mixed ? passCorr(key) : corr(key); return {key: key, label: SIM_LABEL[key], weight: c * c}; });
    const total = raw.reduce(function (t, r) { return t + r.weight; }, 0);
    const drivers = raw.map(function (r) { return {key: r.key, label: r.label, share: total > 0 ? r.weight / total : 0}; }).sort(function (x, y) { return y.share - x.share; });
    const out = {runs: draws.length, confidence: o.confidence, price: u.price, passRate: passRate, levered: band('lev'), yieldOnCost: band('yoc'), drivers: drivers, driverBasis: mixed ? 'pass or fail' : 'yield on cost', bedsVaried: set.bedsVaried, ranges: o};
    if (opts && opts.bid) {
      // Highest price that still passes in `confidence` of the runs. The pass rate only falls as the price rises,
      // and the answer sits at or below the base max bid, so the search starts just above that.
      const top = (u.ceiling != null ? u.ceiling : u.price) * 1.05, step = Math.max(500, Math.round(top * 0.01 / 500) * 500);
      let hi = top, lo = top * 0.5, bid = null;
      if (enough(hi)) bid = hi;
      else {
        let found = enough(lo);
        while (!found && lo > 2000) { hi = lo; lo = lo * 0.5; found = enough(lo); }
        if (found) { while (hi - lo > step) { const mid = (lo + hi) / 2; if (enough(mid)) lo = mid; else hi = mid; } bid = lo; }
      }
      if (bid != null) bid = Math.floor(bid / 500) * 500;
      out.bid = bid;
    }
    return out;
  }

  // What the user typed in for one property (Property page): price, homes, beds, type, rent to us, works cost.
  // Keyed by the listing link, which survives a refresh of the lots, unlike the row number in the id.
  function stableKey(site) { return (site && (site.url || String(site.id || '').replace(/^lot:\d+:/, 'lot:'))) || ''; }
  function applySiteEdit(site, x) {
    if (!site || !x) return site;
    const done = [], num = function (v) { const n = Number(v); return v !== '' && v != null && isFinite(n) ? n : null; };
    const price = num(x.price), units = num(x.units), beds = num(x.beds), rent = num(x.rentPa), works = num(x.works);
    if (price > 0) { site.guide = price; site.guideBasis = site.guideBasis || 'guide'; done.push('price'); }
    if (x.form === 'flat' || x.form === 'house' || x.form === 'hmo') { site.form = x.form; done.push('type'); }
    if (units >= 1) { site.units = Math.round(units); site.unitsTyped = true; done.push(site.form === 'hmo' ? 'rooms' : 'homes'); }
    if (beds >= 1) { site.beds = Math.round(beds); done.push('bedrooms'); }
    if (rent > 0) { site.rentPa = rent; done.push('rent'); }
    if (works != null && works >= 0) { site.worksTotal = works; done.push('works cost'); }
    if (done.length) site.edited = done;
    return site;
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
    const edits = o.siteEdits || {};
    supplies.forEach(function (s) { const x = edits[stableKey(s)]; if (x) applySiteEdit(s, x); });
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
    runGates: runGates, bidCeiling: bidCeiling, addCeiling: addCeiling, solvePrice: solvePrice, priceTargets: priceTargets, alternatives: alternatives, bridge: bridge, purchase: purchase, costModel: costModel, dealOf: dealOf, forecast: forecast, forecastOf: forecastOf, bipNew: bipNew, officialNew: officialNew, officialFor: officialFor, tenderBook: tenderBook, tenderStats: tenderStats, contractBook: contractBook, LEASE_FIELDS: LEASE_FIELDS, detailLine: detailLine, tidyName: tidyName, bipFor: bipFor, monthOf: monthOf, underwrite: underwrite, sensitivity: sensitivity, build: build, applyCoverage: applyCoverage, simulate: simulate, SIM: SIM, stableKey: stableKey, applySiteEdit: applySiteEdit, fmtBig: fmtBig
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
