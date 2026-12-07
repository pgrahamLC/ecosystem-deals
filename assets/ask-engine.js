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
  function suspect(u) { return !!u.priceFlag || !!u.noMedian || (u.ceiling != null && u.ceiling > 2 * u.price); }
  function contractOf(s) { const c = (s.contracts || [])[0]; return c ? c.req.name : 'no live contract'; }
  function homes(s) { const m = s.uw && s.uw.mix; return m && m.units > 1 ? m.units + ' homes' : (m && m.beds && m.beds !== 'shared' ? m.beds + '-bed ' : '') + (s.site.form === 'unknown' ? 'home' : s.site.form); }

  // ---------- what to buy ----------
  // pack() with the check-first line placed after the first paragraph.
  function packCheck(line, text, cites, actions, trace) {
    if (line) { const at = text.indexOf('\n'); text = at < 0 ? text + line : text.slice(0, at) + line + text.slice(at); }
    return pack(text, cites, actions, trace);
  }
  // Plain-English distress signal and contract fit, so an answer never implies a property is distressed or suits a
  // contract without saying why.
  function distressText(s) {
    const site = s.site || {};
    if (site.band === 'A' || site.band === 'B') return 'Yes: ' + (site.bandWhy || 'the listing names a receiver, lender or insolvency practitioner as the seller') + '.';
    if (site.band === 'C') return 'Possibly: ' + (site.bandWhy || 'it is on a watchlist') + '.';
    return 'None recorded. Nothing in the listing says the seller is a lender, a receiver or an insolvent company, so treat it as an ordinary auction sale.';
  }
  function fitText(s) {
    const c = (s.contracts || [])[0];
    if (!c) return '';
    const m = (c.matches || []).filter(function (x) { return x.site && s.site && x.site.id === s.site.id; })[0];
    const parts = m && m.fit && m.fit.parts ? m.fit.parts.filter(function (p) { return p.key === 'location' || p.key === 'type'; }).map(function (p) { return p.reason; }) : [];
    return parts.join(' ');
  }
  // Why a property cannot be recommended yet, in plain words. Empty means every figure behind the max bid is checked.
  function notReady(s) {
    const u = s.uw || {}, site = s.site || {}, out = [];
    if (site.channel === 'auction' && site.checked === false) out.push('the price, bedrooms and auction date have not been checked on the auctioneer\'s own page');
    if (u.priceFlag) out.push('the guide price is far below what homes usually sell for in this postcode, so the listing may be wrong or the sale may be a short lease, shared ownership or part of a property');
    if (u.mix && u.mix.assumed) out.push('the number of bedrooms is not stated, so it was guessed');
    if (u.noMedian) out.push('there are no recent sold prices nearby to compare the guide with');
    if (u.ceiling != null && u.price && u.ceiling > 2 * u.price) out.push('the most we could pay works out at more than twice the guide, which usually means something in the listing is wrong');
    return out;
  }
  function ready(s) { return passes(s.uw) && !notReady(s).length; }
  function money(v) { return v == null || !isFinite(v) ? 'unknown' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function bedsText(s) {
    const m = s.uw && s.uw.mix;
    if (m && m.units > 1) return m.units + ' homes';
    if (m && m.beds === 'shared') return 'a shared house (HMO)';
    const form = s.site.form === 'unknown' ? 'home' : s.site.form;
    return m && m.beds ? (m.assumed ? 'a ' + form + ' (bedrooms not stated)' : 'a ' + m.beds + '-bedroom ' + form) : 'a ' + form;
  }
  function answerBuy(q, e, trace) {
    trace.push('buy_list');
    const area = areaFrom(q);
    const all = e.R.sites.filter(function (s) { return s.uw.ok && s.contracts.length && siteIn(s, area); });
    const pass = all.filter(ready).sort(function (a, b) { return (b.uw.headroom || 0) - (a.uw.headroom || 0); });
    const check = all.filter(function (s) { return passes(s.uw) && !ready(s); }).sort(function (a, b) { return (b.uw.netYield || 0) - (a.uw.netYield || 0); });
    const lower = all.filter(function (s) { return s.uw.verdict.key === 'fail' && s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8 && !notReady(s).length; });
    const where = area ? ' in ' + area : '';
    let text;
    if (!pass.length) {
      text = 'Right now there is no property' + where + ' I can recommend. I priced ' + all.length + ' auction properties that could be leased under a contract, and none has all of its figures checked and still works at the auctioneer\'s guide price.';
      if (lower.length) text += '\n\n' + lower.length + ' would work if bought below the guide price. For example: ' + lower.slice(0, 3).map(function (s) { return s.site.address.split(',').slice(0, 2).join(',') + ' (guide ' + money(s.uw.price) + '; most we should pay ' + money(s.uw.ceiling) + ')'; }).join('; ') + '.';
    } else {
      text = pass.length + ' propert' + (pass.length === 1 ? 'y' : 'ies') + where + ' look worth bidding on, out of ' + all.length + ' I priced.\n\n' + pass.slice(0, 6).map(function (s, i) {
        return (i + 1) + '. ' + s.site.address + ': ' + bedsText(s) + '.'
          + '\n   • Guide price: ' + money(s.uw.price) + '. This is the auctioneer\'s rough idea of the selling price, not what it will actually sell for.'
          + '\n   • Most we should pay: ' + money(s.uw.ceiling) + '. This is for buying the property. Pay more than this and the deal stops meeting our investment rules.'
          + '\n   • Return: at the guide price, the yearly rent we would collect is about ' + pct(s.uw.netYield) + ' of everything it costs to buy and get ready (this is called yield on cost).'
          + '\n   • Who would rent it: it could be leased to a housing provider under "' + contractOf(s) + '". That is a public contract that pays for homes like this one.' + (fitText(s) ? ' Why it matches: ' + fitText(s) : '')
          + '\n   • Is the seller in trouble? ' + distressText(s);
      }).join('\n\n');
    }
    if (check.length) {
      text += '\n\n' + check.length + ' more look good on paper, but I am not recommending them yet because a key figure is unchecked or looks wrong:\n' + check.slice(0, 3).map(function (s) {
        return '• ' + s.site.address.split(',').slice(0, 2).join(',') + ' (guide ' + money(s.uw.price) + '): ' + notReady(s).join('; ') + '.';
      }).join('\n') + '\nOpen the listing and check these before relying on any figure.';
    }
    const shareRow = pass.concat(check).find(function (s) { return s.uw && s.uw.assumptions; });
    const share = shareRow ? shareRow.uw.assumptions.ownerSharePct : 66.6;
    text += '\n\nHow this works: the rent is assumed to be ' + share + '% of the government housing allowance for the area and the number of bedrooms. That is the most that still leaves the operator the cover hurdle (hurdle 13). These are not valuations. Always check the auctioneer\'s page and the legal pack before bidding.';
    return pack(text, pass.concat(check).slice(0, 6).map(function (s) { return {label: String(s.site.address).slice(0, 40), href: s.site.url || ''}; }).filter(function (c) { return c.href; }), [ACQ], trace);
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
    const off = E.officialNew && e.official ? E.officialNew(e.R, e.bip, e.official) : null;
    // The tender market in two lines, from BiP Tracker and the official notices together.
    const book = !area && E.tenderBook && (e.bip || e.official) ? E.tenderBook(e.R, e.bip, e.official) : null;
    if (!parts.length) return pack('No live or upcoming contract' + (area ? ' for ' + area : '') + ' has a date on file.', [], [CONTRACTS], trace);
    return pack((area ? area + ': ' : '') + 'contracts by when they open to us.\n' + parts.join('\n') + (fresh.length ? '\n' + fresh.length + ' new BiP Tracker notices are not yet on the Partners site (Contracts → Forecast).' : '')
      + (off && off.tenders.length ? '\n' + off.tenders.length + ' more notice' + (off.tenders.length === 1 ? '' : 's') + ' from Find a Tender and Contracts Finder ' + (off.tenders.length === 1 ? 'is' : 'are') + ' waiting for review there (checked ' + day(off.checked) + ').' : '')
      + (book && book.rows.length ? '\nTender market: ' + book.stats.takeaways.slice(0, 2).join(' ') : '')
      + '\nA BiP Tracker date comes first, then a stated window, otherwise an estimate of 6 to 12 months before the current contract ends.', [], [CONTRACTS], trace);
  }
  function answerContracts(q, e, trace) {
    trace.push('contracts');
    const area = areaFrom(q);
    const rows = e.R.contracts.filter(function (c) { return c.stage.bucket !== 'other' && contractIn(c, area); });
    if (!rows.length) return pack('No live contract is on file' + (area ? ' for ' + area : '') + '. A blank is unknown, not a no.', [], [CONTRACTS], trace);
    return pack(rows.length + ' live or upcoming contracts' + (area ? ' cover ' + area : ' on file') + '.\n' + rows.slice(0, 8).map(function (c) {
      const ok = c.matches.filter(function (m) { return ready(m) && siteIn(m, area); }).length;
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

  // ---------- definitions ----------
  const TERMS = [
    [/median (auction )?guide/, 'Median guide price', 'The middle published auction guide price among current lots in the area: half of the guides are below it, half above. Only lots that publish a single guide are counted. A guide is the auctioneer\'s indication to attract bidders, not a sale price or a valuation; lots often sell above guide.'],
    [/yield on cost/, 'Yield on cost', 'Net operating income (rent less running costs) divided by the all-in cost: price, purchase tax, fees and works. Our hurdle compares it with the cost of money.'],
    [/max(imum)? bid|max offer|price that (works|passes)/, 'Max bid', 'The highest price at which no hurdle fails on the numbers. Pay more than this and at least one hurdle fails.'],
    [/\bnoi\b|net operating income/, 'NOI', 'Net operating income: gross rent less running costs (voids, repairs, insurance, compliance, management, fees), before interest.'],
    [/\blha\b|local housing allowance|allowance/, 'Local Housing Allowance', 'The housing benefit cap for an area and home size. Contracts rarely publish what owners are paid, so we assume rent to us at 80% of it.'],
    [/interest cover|\bdscr\b|\bicr\b/, 'Interest cover', 'Net operating income divided by the year\'s interest. Below 1.0x the rent does not pay the interest.'],
    [/\birr\b|levered|unlevered|return before|return after/, 'IRR', 'The yearly return over the hold. Unlevered (before the loan) ignores debt; levered (after the loan) is the return on our equity after interest.'],
    [/equity multiple|\bmultiple\b/, 'Equity multiple', 'Cash back divided by cash in. 1.0x is your money back, 1.5x is 50% profit.'],
    [/needs evidence|amber/, 'Needs evidence', 'A hurdle that cannot pass on the numbers alone: it needs a document or an IC decision (a signed lease, a fee bridge, the approved cheque). It is not a pass. Ask "what evidence do we need" for the list.'],
    [/rent gap/, 'Rent gap', 'Open market rent minus the Local Housing Allowance, per month. A wide gap means private rents sit well above what benefit-backed tenants can pay.'],
    [/band a|band b|band c|bands/, 'Lead bands', 'A: the owning company is in an insolvency process (fact). B: an auction lot sold by a receiver, administrator or lender (fact). C: warning signs on the owner\'s Companies House record (estimate). D: ordinary sale.'],
    [/scenario|options|7 options|seven options/, 'Scenarios', 'The same deal run under different assumptions: price (asking or our price), rent (today\'s or repositioned), costs (Mack budget or IC paper) and exit (keep the income or sell vacant). Each button reruns the 14 hurdles.']
  ];
  function answerDefine(q, trace) {
    const low = q.toLowerCase();
    const hit = TERMS.find(function (t) { return t[0].test(low); });
    if (!hit) return null;
    trace.push('define');
    return pack(hit[1] + ': ' + hit[2], [], [], trace);
  }

  // ---------- the deal open in the Deal model ----------
  function gatesApi() { return root.lcGates || null; }
  function answerLoaded(q, trace) {
    trace.push('loaded_deal');
    const G = gatesApi();
    const d = G && G.loaded ? G.loaded() : null;
    if (!d) return pack('No deal is open in the Deal model. Open Deal model, then pick an example or use Load a deal.', [], [{type: 'navigate', view: 'deal', label: 'Deal model'}], trace);
    const r = G.current ? G.current() : null, f = (G.figures && G.figures()) || {};
    const sc = d.scenarios.find(function (x) { return x.id === d.scenario; });
    const cleared = r && r.gates ? r.gates.filter(function (g) { return g.status === 'pass'; }).length : null;
    const failed = r && r.gates ? r.gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return g.n; }) : [];
    const open = r && r.gates ? r.gates.filter(function (g) { return g.status === 'amber'; }).map(function (g) { return g.n; }) : [];
    return pack((d.title || 'The open deal') + (sc ? ', scenario ' + sc.name : '') + '.\n'
      + 'Verdict: ' + (r && r.verdict ? r.verdict : 'not ready') + (cleared != null ? ', ' + cleared + ' of 14 hurdles cleared' : '') + '.\n'
      + 'Price £' + Math.round(+d.price || 0).toLocaleString('en-GB') + ', rent £' + Math.round(+d.rent || 0).toLocaleString('en-GB') + ' a year. Yield on cost ' + pct(f.yoc) + ', return before the loan ' + pct(f.unlevered) + ', after the loan ' + pct(f.levered) + ', multiple ' + (f.multiple == null ? '—' : (+f.multiple).toFixed(2) + 'x') + ', interest cover ' + (f.dscr == null ? '—' : (+f.dscr).toFixed(2) + 'x') + '.\n'
      + (failed.length ? 'Fails on the numbers: hurdle ' + failed.join(', ') + '.\n' : '') + (open.length ? 'Needs evidence: hurdle ' + open.join(', ') + ' (ask "what evidence do we need").\n' : '')
      + (sc && sc.result && sc.result.maxPriceNumbersPass ? 'Highest price at which the numbers pass: ' + k(sc.result.maxPriceNumbersPass) + '.' : ''), [], [{type: 'navigate', view: 'deal', label: 'Deal model'}], trace);
  }
  function answerScenarios(q, trace) {
    trace.push('scenarios');
    const G = gatesApi();
    const d = G && G.loaded ? G.loaded() : null;
    if (!d || !d.scenarios.length) return null;
    return pack('The deal file holds ' + d.scenarios.length + ' alternative sets of assumptions. The Model shows only the one in Inputs. Each reruns the 14 hurdles:\n' + d.scenarios.map(function (x) {
      const r = x.result;
      return '• ' + x.name + ': ' + x.why + (r ? ' Result: ' + r.verdict + ', yield on cost ' + (r.yieldOnCostPct == null ? '—' : r.yieldOnCostPct + '%') + (r.maxPriceNumbersPass ? ', passes below ' + k(r.maxPriceNumbersPass) : '') + '.' : '');
    }).join('\n'), [], [{type: 'navigate', view: 'deal', label: 'Deal model'}], trace);
  }
  function answerEvidence(q, trace) {
    trace.push('evidence_needed');
    const G = gatesApi();
    const need = (G && G.need) || {};
    const plain = (G && G.plain) || {};
    const r = G && G.current && G.loaded && G.loaded() ? G.current() : null;
    const open = r && r.gates ? r.gates.filter(function (g) { return g.status === 'amber'; }) : null;
    const list = open && open.length ? open.map(function (g) { return g.n; }) : Object.keys(need).map(Number);
    return pack((open && open.length ? 'For the open deal, ' + open.length + ' hurdles need evidence:' : 'What each "Needs evidence" hurdle needs:') + '\n'
      + list.map(function (n) { return '• ' + n + ' · ' + ((plain[n] || [])[0] || 'Hurdle ' + n) + ': ' + (need[n] || 'Evidence on file.'); }).join('\n')
      + '\nNeeds evidence is not a pass. A hurdle marked Fail needs a lower price or more rent, not paperwork.', [], [{type: 'navigate', view: 'deal', label: 'Deal model'}], trace);
  }

  // One hurdle by number: what it tests, the bar it has to clear, and what fixes it.
  function answerHurdle(n, e, trace) {
    trace.push('one_hurdle');
    const G = gatesApi(), plain = (G && G.plain) || {}, need = (G && G.need) || {};
    const name = plain[n] || ['Hurdle ' + n, ''];
    // The bar is the same for every deal, so read it from any underwritten property; the open deal adds its own figure.
    const any = e && e.R && e.R.sites ? e.R.sites.find(function (s) { return s.uw && s.uw.ok && s.uw.run; }) : null;
    const row = any ? any.uw.run.gates.gates.find(function (g) { return g.n === n; }) : null;
    const r = G && G.current && G.loaded && G.loaded() ? G.current() : null;
    const mine = r && r.gates ? r.gates.find(function (g) { return g.n === n; }) : null;
    const status = function (g) { return g.status === 'pass' ? 'passes' : g.status === 'fail' ? 'fails' : 'needs evidence'; };
    return pack('Hurdle ' + n + ' · ' + name[0] + '\n' + name[1]
      + (row && row.thresholdText ? '\nTo pass: ' + row.thresholdText : '')
      + (need[n] ? '\nEvidence that closes it: ' + need[n] : '\nThis one is tested on the numbers. If it fails, a lower price or more rent fixes it, not paperwork.')
      + (mine ? '\nOpen deal (' + G.loaded().title + '): ' + status(mine) + (mine.valueText && !/needs evidence/i.test(mine.valueText) ? ', at ' + mine.valueText : '') + '.' : ''),
    [], [{type: 'navigate', view: 'deal', label: 'Deal model'}], trace);
  }

  function answer(question, e) {
    const q = String(question || '').trim();
    const low = q.toLowerCase();
    if (!q || !e) return null;
    const trace = [];
    if (/\bs ?106\b|section 106|affordable housing/.test(low)) return answerS106(q, e, trace);
    const hn = low.match(/\b(?:hurdle|gate)\s*(?:no\.?\s*|number\s*|#\s*)?(\d{1,2})\b/);
    if (hn && +hn[1] >= 1 && +hn[1] <= 14) return answerHurdle(+hn[1], e, trace);
    if (/what (evidence|paper|documents?)|evidence (do|does|is) (we|needed|need)|needs? evidence (hurdles?|items?)|close the (open|amber)/.test(low)) return answerEvidence(q, trace);
    if (/(what|explain|why).{0,30}(scenarios?|options|buttons)|7 options|seven options/.test(low)) { const sc = answerScenarios(q, trace); if (sc) return sc; }
    if (/(this|the open|the loaded|current|our) deal|deal model (say|result)|does (it|the deal) (pass|clear)/.test(low)) return answerLoaded(q, trace);
    if ((/meaning|\bmean\b|define|stand for/.test(low) || (/what (does|do|is|are)|what's|explain/.test(low) && !/\bfor\b/.test(low)))) { const d = answerDefine(q, trace); if (d) return d; }
    if (/(signs?|signals?|indicators?|warning|how (do|can) (we|you) (know|tell|identify|spot)|what (makes|counts as|is)).{0,40}distress|\bbands?\b.{0,20}\b(mean|meaning)|what (do|does) (a|b|c)\b.{0,12}mean/.test(low)) return answerSigns(q, e, trace);
    if (!e.R) return null;
    if (/\b(max(imum)? bid|max offer|most (we|should we|can we) (pay|bid|offer)|how much (to|should we|can we) (bid|pay|offer))\b/.test(low) || (/\b(does|will)\b.*\bpass\b/.test(low) && findSite(q, e))) return answerProperty(q, e, trace);
    if (/what (should|do|can|could) we buy|buy list|\b(which|what) (properties|homes|lots|deals|sites)\b.*\b(pass|clear|work|buy)|\bpass(es)? (the|our)? ?hurdles\b|best deals?|top (deals|properties)|anything (to buy|pass)/.test(low)) return answerBuy(q, e, trace);
    if (/\b(receiver|receivership|administration|administrator|liquidat|insolven|winding.up|distress(ed)?|forced sale|(has|have|needs?|must) to sell|motivated sellers?|band a)\b/.test(low)) return answerDistress(q, e, trace);
    if (/\b(upcoming|forecast|next|coming up|opening|open soon|opens|closing|deadlines?|future|pipeline of)\b/.test(low) && /\b(contracts?|frameworks?|tenders?|opportunit)/.test(low)) return answerForecast(q, e, trace);
    if (/\b(contracts?|frameworks?|tenders?|dps)\b/.test(low)) return answerContracts(q, e, trace);
    return null;
  }

  root.AskDealsEngine = Object.freeze({answer: answer, areaFrom: areaFrom, findSite: findSite});
})(typeof globalThis !== 'undefined' ? globalThis : this);
