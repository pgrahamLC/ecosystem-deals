/* Ask Deals, engine answers: what to buy, max bids, contract forecast, distressed owners, signs of distress, S106.
   Every figure comes from the Acquisitions engine (engine/engine-model.js) or the Leads files. Nothing is estimated here.
   answer(question, ectx) returns a {text, citations, actions, trace} pack, or null when the question is not one of these. */
(function (root) {
  'use strict';

  const AREAS = [
    ['Manchester', /\bmanchester\b|\bgm\b|\bsalford\b|\bstockport\b|\boldham\b|\bbolton\b|\brochdale\b|\bwigan\b|\bbury\b|\btameside\b|\btrafford\b/],
    ['Liverpool', /\bliverpool\b|\bmerseyside\b|\bwirral\b|\bknowsley\b|\bsefton\b/],
    ['Cheshire', /\bcheshire\b|\bwarrington\b/],
    ['Birmingham', /\bbirmingham\b|\bbrum\b|\bsolihull\b|\bsandwell\b/],
    ['Bristol', /\bbristol\b|\bnorth somerset\b|\bweston\b/],
    ['Cheltenham', /\bcheltenham\b|\bgloucester\b|\btewkesbury\b/],
    ['Edinburgh', /\bedinburgh\b|\blothian\b/],
    ['Glasgow', /\bglasgow\b|\blanark/]
  ];
  function areaFrom(q) { const low = String(q || '').toLowerCase(); const hit = AREAS.find(function (a) { return a[1].test(low); }); return hit ? hit[0] : ''; }
  function k(v) { return v == null || !isFinite(v) ? 'not set' : v >= 1e6 ? '£' + (v / 1e6).toFixed(1) + 'm' : '£' + Math.round(v / 1000) + 'k'; }
  function pct(v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function day(d) { const m = String(d || '').match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/); if (!m) return String(d || ''); const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1]; return (m[3] ? (+m[3]) + ' ' : '') + mon + ' ' + m[1]; }
  function pack(text, citations, actions, trace) { return {text: text, citations: citations || [], actions: actions || [], trace: trace}; }
  const ACQ = {type: 'link', href: 'engine/#buy', label: 'Buy list'};
  const CONTRACTS = {type: 'link', href: 'engine/#contracts', label: 'Contracts'};
  const LEADS = {type: 'navigate', view: 'distress', label: 'Leads'};

  function siteIn(s, area) {
    if (!area) return true;
    const t = (s.site.town || '') + ' ' + (s.site.city || '') + ' ' + (s.site.address || '');
    if (area === 'Manchester' && s.site.region === 'GM') return true;
    return new RegExp(area, 'i').test(t);
  }
  function passes(u) { return u && u.ok && (u.verdict.key === 'clear' || u.verdict.key === 'pass'); }
  function suspect(u) { return !!u.priceFlag || (u.ceiling != null && u.ceiling > 2 * u.price); }
  function contractOf(s) { const c = (s.contracts || [])[0]; return c ? c.req.name : 'no live contract'; }
  function homes(s) { const m = s.uw && s.uw.mix; return m && m.units > 1 ? m.units + ' homes' : (m && m.beds && m.beds !== 'shared' ? m.beds + '-bed ' : '') + (s.site.form === 'unknown' ? 'home' : s.site.form); }

  // ---------- what to buy ----------
  function answerBuy(q, e, trace) {
    trace.push('buy_list');
    const area = areaFrom(q);
    const all = e.R.sites.filter(function (s) { return s.uw.ok && s.contracts.length && siteIn(s, area); });
    const pass = all.filter(function (s) { return passes(s.uw) && !suspect(s.uw); })
      .sort(function (a, b) { return (b.uw.headroom || 0) - (a.uw.headroom || 0); });
    const lower = all.filter(function (s) { return s.uw.verdict.key === 'fail' && s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8; });
    if (!pass.length) {
      return pack('No property ' + (area ? 'in ' + area + ' ' : '') + 'passes the hurdles at its guide price today (' + all.length + ' underwritten).' + (lower.length ? ' ' + lower.length + ' would pass at a lower bid: ' + lower.slice(0, 3).map(function (s) { return s.site.address + ' (guide ' + k(s.uw.price) + ', max ' + k(s.uw.ceiling) + ')'; }).join('; ') + '.' : ''), [], [ACQ], trace);
    }
    const lines = pass.slice(0, 6).map(function (s, i) {
      return (i + 1) + '. ' + s.site.address + ', ' + (s.site.town || s.site.city) + ' (' + homes(s) + '): guide ' + k(s.uw.price) + ', max bid ' + k(s.uw.ceiling) + ', yield on cost ' + pct(s.uw.netYield) + '. For: ' + contractOf(s) + '.';
    });
    return pack(pass.length + ' propert' + (pass.length === 1 ? 'y passes' : 'ies pass') + ' the hurdles at guide' + (area ? ' in ' + area : '') + ', out of ' + all.length + ' underwritten.\n' + lines.join('\n')
      + (lower.length ? '\n' + lower.length + ' more pass at a lower bid.' : '') + '\nMax bid is the highest price at which no hurdle fails. Rent assumed at 80% of the housing allowance. Not a valuation.',
      pass.slice(0, 6).map(function (s) { return {label: String(s.site.address).slice(0, 40), href: s.site.url || ''}; }).filter(function (c) { return c.href; }), [ACQ], trace);
  }

  // ---------- one property ----------
  function findSite(q, e) {
    const words = String(q).toLowerCase().replace(/max(imum)? bid|for|what|is|the|should|we|pay|how|much|bid|on|at|does|pass|price|offer|a|an|of/g, ' ').split(/[^a-z0-9]+/).filter(function (w) { return w.length > 2; });
    if (!words.length) return null;
    let best = null, bestScore = 0;
    e.R.sites.forEach(function (s) {
      const a = String(s.site.address + ' ' + (s.site.postcode || '')).toLowerCase();
      const score = words.filter(function (w) { return a.indexOf(w) >= 0; }).length;
      if (score > bestScore || (score === bestScore && best && passes(s.uw) && !passes(best.uw))) { best = s; bestScore = score; }
    });
    return bestScore >= Math.min(2, words.length) ? best : null;
  }
  function answerProperty(q, e, trace) {
    trace.push('one_property');
    const s = findSite(q, e);
    if (!s) return pack('I could not find that property among the ' + e.R.sites.length + ' underwritten. Use the street name or postcode, for example "max bid for School Road".', [], [ACQ], trace);
    const u = s.uw;
    if (!u.ok) return pack(s.site.address + ': not underwritten, missing ' + (u.missing || []).join(' and ') + '.', [], [ACQ], trace);
    const fails = (u.run && u.run.gates && u.run.gates.gates || []).filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; });
    return pack(s.site.address + ', ' + (s.site.town || s.site.city) + ' (' + homes(s) + ').\n'
      + 'Verdict at guide ' + k(u.price) + ': ' + u.verdict.label + '. ' + (u.verdict.why || '') + '\n'
      + 'Max bid: ' + k(u.ceiling) + (u.ceiling != null && u.price ? ' (' + (u.ceiling >= u.price ? '+' : '') + Math.round((u.ceiling / u.price - 1) * 100) + '% vs guide)' : '') + '. Yield on cost ' + pct(u.netYield) + '. Rent to us ' + k(u.rent) + ' a year.\n'
      + (fails.length ? 'Fails hurdle ' + fails.join(', ') + ' at guide.\n' : '')
      + 'Contracts: ' + (s.contracts.length ? s.contracts.slice(0, 3).map(function (c) { return c.req.name; }).join('; ') : 'none live') + '.',
      s.site.url ? [{label: 'Listing', href: s.site.url}] : [], [{type: 'link', href: 'engine/#property', label: 'Property page'}], trace);
  }

  // ---------- contracts and forecast ----------
  function contractIn(c, area) {
    if (!area) return true;
    if (c.req.national) return true;
    const blob = [c.req.name, c.req.buyer, c.req.geography, (c.req.towns || []).join(' '), (c.req.regions || []).join(' ')].join(' ');
    const near = {Manchester: /\bGM\b|GMCA|Greater Manchester|North West|\bNW\b|Salford|Bolton|Bury|Oldham|Rochdale|Wigan|Stockport|Tameside|Trafford/i,
      Bristol: /South Gloucestershire|North Somerset|BNSSG|South West/i, Cheltenham: /Gloucestershire|Gloucester|Tewkesbury/i,
      Liverpool: /Merseyside|Knowsley|Sefton|Wirral|North West/i, Birmingham: /West Midlands|WMCA|Solihull|Sandwell/i, Glasgow: /Lanarkshire|Scotland/i, Edinburgh: /Lothian|Scotland/i, Cheshire: /Warrington|Halton|North West/i};
    return new RegExp(area, 'i').test(blob) || (near[area] ? near[area].test(blob) : false);
  }
  function answerForecast(q, e, trace) {
    trace.push('contract_forecast');
    const E = root.EngineModel;
    const area = areaFrom(q);
    const buckets = E.forecast(e.R, e.bip);
    const pick = function (key) { const b = buckets.find(function (x) { return x.key === key; }); return b ? b.rows.filter(function (r) { return contractIn(r.contract, area); }) : []; };
    const now = pick('now'), soon = pick('soon'), next = pick('next');
    const line = function (r) { return '• ' + r.contract.req.name + ' (' + r.contract.req.buyer + '): ' + String(r.label).replace(/(\d{4}-\d{2}(?:-\d{2})?)/g, function (m) { return day(m); }) + (r.stated ? '' : ', estimate') + '.'; };
    const parts = [];
    if (now.length) parts.push('Open now (' + now.length + '):\n' + now.slice(0, 5).map(line).join('\n'));
    if (soon.length) parts.push('Next 6 months (' + soon.length + '):\n' + soon.slice(0, 6).map(line).join('\n'));
    if (next.length) parts.push('6 to 18 months (' + next.length + '):\n' + next.slice(0, 4).map(line).join('\n'));
    const fresh = root.EngineModel.bipNew ? E.bipNew(e.R, e.bip) : [];
    if (!parts.length) return pack('No live or upcoming contract' + (area ? ' for ' + area : '') + ' has a date on file.', [], [CONTRACTS], trace);
    return pack((area ? area + ': ' : '') + 'contracts by when they open to us.\n' + parts.join('\n') + (fresh.length ? '\n' + fresh.length + ' new BiP Tracker notices are not yet on the Partners site (Contracts → Forecast).' : '')
      + '\nA BiP Tracker date comes first, then a stated window, otherwise an estimate of 6 to 12 months before the current contract ends.', [], [CONTRACTS], trace);
  }
  function answerContracts(q, e, trace) {
    trace.push('contracts');
    const area = areaFrom(q);
    const rows = e.R.contracts.filter(function (c) { return c.stage.bucket !== 'other' && contractIn(c, area); });
    if (!rows.length) return pack('No live contract is on file' + (area ? ' for ' + area : '') + '. A blank is unknown, not a no.', [], [CONTRACTS], trace);
    return pack(rows.length + ' live or upcoming contracts' + (area ? ' cover ' + area : ' on file') + '.\n' + rows.slice(0, 8).map(function (c) {
      const ok = c.matches.filter(function (m) { return passes(m.uw) && !suspect(m.uw) && siteIn(m, area); }).length;
      return '• ' + c.req.name + ' (' + c.req.buyer + '): ' + c.stage.label + (c.stage.deadline ? ', closes ' + day(c.stage.deadline) : '') + '. ' + ok + ' of our properties ' + (area ? 'in ' + area + ' ' : '') + 'pass for it' + (c.req.holders.length ? '; ' + c.req.holders.length + ' partner(s) hold it' : '') + '.';
    }).join('\n') + (rows.length > 8 ? '\n' + (rows.length - 8) + ' more in Acquisitions → Contracts.' : ''), [], [CONTRACTS], trace);
  }

  // ---------- distressed owners ----------
  function ownerIn(o, area) {
    if (!area) return true;
    const blob = String(o.districts || '') + ' ' + String(o.address || '');
    return new RegExp(area === 'Bristol' ? 'Bristol' : area, 'i').test(blob);
  }
  function answerDistress(q, e, trace) {
    trace.push('distressed_owners');
    const area = areaFrom(q);
    const low = q.toLowerCase();
    const want = /receiv/.test(low) ? /receiver/i : /administ/.test(low) ? /administration/i : /liquidat|winding/.test(low) ? /liquidation|winding/i : null;
    const A = (e.owners || []).filter(function (o) { return o.A && o.A.level === 'd' && ownerIn(o, area); })
      .filter(function (o) { return !want || o.A.ongoing.some(function (p) { return want.test(p.name); }); })
      .sort(function (a, b) { return (b.titles || 0) - (a.titles || 0); });
    const ev = ((e.insolvency && e.insolvency.newEvents) || []);
    if (!e.owners || !e.owners.length) return pack('The landlord records have not loaded yet. Open Leads once, then ask again.', [], [LEADS], trace);
    const lines = A.slice(0, 8).map(function (o) {
      const p = o.A.ongoing;
      return '• ' + o.name + ': ' + p.map(function (x) { return x.name + (x.start ? ' since ' + day(x.start.date) + ' (' + x.start.code + ')' : ''); }).join(' + ') + '. ' + (o.titles || 0) + ' titles' + (o.districts ? ' (' + String(o.districts).slice(0, 60) + ')' : '') + '.';
    });
    return pack((A.length ? A.length + ' property-owning compan' + (A.length === 1 ? 'y is' : 'ies are') : 'No property-owning company is') + ' in a live insolvency process' + (want ? ' of that type' : '') + (area ? ' with homes in ' + area : '') + ' (band A).\n' + lines.join('\n')
      + (ev.length ? '\nNew at Companies House since the last weekly check: ' + ev.length + '.' : '')
      + '\nSource: Companies House filings. An office-holder controls these properties and has to sell. Open Leads for the map, the homes and the max offer.', [], [LEADS], trace);
  }

  // ---------- signs of distress ----------
  function answerSigns(q, e, trace) {
    trace.push('distress_signals');
    const table = (e.preModel && e.preModel.table) || [];
    const strong = table.filter(function (r) { return r.points > 0; });
    return pack('How a lead is graded:\n'
      + 'A, verified insolvency (fact): the owning company is in administration (AM01), liquidation (LIQ02, 600), court winding-up (WU04), a CVA (CVA1), or a lender has appointed a receiver (RM01), with no closing filing.\n'
      + 'B, lender or receiver sale (fact): the auction lot says it is sold by receivers, administrators, a liquidator or the mortgagee.\n'
      + 'C, watchlist (estimate): the owner still controls the property but shows the warning signs that came before past landlord failures:\n'
      + (strong.length ? strong.map(function (r) { return '• ' + r.signal + ': ' + r.odds + '× more common in failed landlords (' + r.points + ' point' + (r.points === 1 ? '' : 's') + ').'; }).join('\n') : '• accounts overdue, strike-off notice, late confirmation statement, office moved, director resigned, late accounts, new bridging loan.')
      + '\nScore 4+ caught 34% of failures while flagging 1% of healthy landlords. Treat C as a ranking, not a probability.\n'
      + 'D, ordinary sale: executor, attorney or ordinary seller.', [], [LEADS], trace);
  }

  // ---------- S106 ----------
  function answerS106(q, e, trace) {
    trace.push('s106');
    const E = root.EngineModel;
    const area = areaFrom(q);
    const today = new Date().toISOString().slice(0, 10);
    const lots = (e.lots || []).filter(function (l) { return E.isS106(l) && (!area || new RegExp(area, 'i').test((l.city || '') + ' ' + (l.address || ''))); });
    const live = lots.filter(function (l) { return /upcoming|available/i.test(l.status || '') && !l.stale && !((l.auction_date || '9') < today); });
    const CL = root.lcCurrentLot;
    const rp = (e.owners || []).filter(function (o) { return CL && CL.isRpOwner && CL.isRpOwner(o) && ownerIn(o, area); });
    const rpA = rp.filter(function (o) { return o.A && o.A.level === 'd'; });
    const items = (e.pipeline && (e.pipeline.items || e.pipeline)) || [];
    const schemes = (Array.isArray(items) ? items : []).filter(function (x) { return /\bs\.?\s?106\b|section\s*106|affordable\s+(housing|homes|units|dwellings|rent)|shared[\s-]+ownership/i.test(String(x.description || '') + ' ' + String(x.name || '')) && (!area || x.area === area); });
    return pack('S106 housing is not for us: we only buy non-S106 stock. Where S106 homes appear they carry an "S106 · not for us" label and are never underwritten.' + (area ? ' In ' + area + ':' : '') + '\n'
      + '• Auction lots stating S106 or shared ownership: ' + live.length + ' current (' + lots.length + ' in the whole file).\n'
      + '• Owners that are registered providers (social or shared-ownership landlords): ' + rp.length + (rpA.length ? ', of which ' + rpA.length + ' in insolvency (band A): ' + rpA.slice(0, 3).map(function (o) { return o.name; }).join('; ') : '') + '.\n'
      + '• Planning schemes with an S106 or affordable element: ' + schemes.length + (schemes.length ? ' (' + schemes.slice(0, 3).map(function (x) { return x.name; }).join('; ') + ')' : '') + '. Only their open-market homes are for us.'
      + (live.length ? '\n' + live.slice(0, 5).map(function (l) { return '• ' + (l.address || l.title) + (l.guide_price ? ', guide ' + k(l.guide_price) : ''); }).join('\n') : ''),
      live.slice(0, 5).map(function (l) { return {label: String(l.address || l.title).slice(0, 40), href: l.source_url || ''}; }).filter(function (c) { return c.href; }), [], trace);
  }

  function answer(question, e) {
    const q = String(question || '').trim();
    const low = q.toLowerCase();
    if (!q || !e) return null;
    const trace = [];
    if (/\bs ?106\b|section 106|affordable housing/.test(low)) return answerS106(q, e, trace);
    if (/(signs?|signals?|indicators?|warning|how (do|can) (we|you) (know|tell|identify|spot)|what (makes|counts as|is)).{0,40}distress|\bbands?\b.{0,20}\b(mean|meaning)|what (do|does) (a|b|c)\b.{0,12}mean/.test(low)) return answerSigns(q, e, trace);
    if (!e.R) return null;
    if (/\b(max(imum)? bid|max offer|most (we|should we|can we) (pay|bid|offer)|how much (to|should we|can we) (bid|pay|offer))\b/.test(low) || (/\b(does|will)\b.*\bpass\b/.test(low) && findSite(q, e))) return answerProperty(q, e, trace);
    if (/what (should|do|can|could) we buy|buy list|\b(which|what) (properties|homes|lots|deals|sites)\b.*\b(pass|clear|work|buy)|\bpass(es)? (the|our)? ?hurdles\b|best deals?|top (deals|properties)|anything (to buy|pass)/.test(low)) return answerBuy(q, e, trace);
    if (/\b(receiver|receivership|administration|administrator|liquidat|insolven|winding.up|distress(ed)?|forced sale|who (has|needs) to sell|band a)\b/.test(low)) return answerDistress(q, e, trace);
    if (/\b(upcoming|forecast|next|coming up|opening|open soon|opens|closing|deadlines?|future|pipeline of)\b/.test(low) && /\b(contracts?|frameworks?|tenders?|opportunit)/.test(low)) return answerForecast(q, e, trace);
    if (/\b(contracts?|frameworks?|tenders?|dps)\b/.test(low)) return answerContracts(q, e, trace);
    return null;
  }

  root.AskDealsEngine = Object.freeze({answer: answer, areaFrom: areaFrom, findSite: findSite});
})(typeof globalThis !== 'undefined' ? globalThis : this);
