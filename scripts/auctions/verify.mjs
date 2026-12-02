/* Lot-page verification. Catalogue scrapes can pair a lot with the wrong guide price or miss its size: on
   2 Dec 2026 131 Priory Road, Liverpool was held at a £18,000 guide with no bedrooms, while its own page said
   "Guide Price: £130,000+", "5 bedroom end terrace", auction 10 December.

   For every current lot in our areas, this re-reads the lot's own page and takes the guide price, bedrooms, type of
   home, tenure and auction date from that page, which is the auctioneer's statement for that lot. A guide that
   differs from the catalogue is corrected and recorded; a lot whose page cannot be read is marked unverified rather
   than trusted. Robots rules are enforced here, so pages a site asks crawlers to leave alone (for example iamsold's
   lot pages) are never requested. */

const NUM = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12};
const MONTHS = {january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12};

export function pageText(html) {
  return String(html || '')
    .replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>|<noscript\b[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&pound;|&#163;/gi, '£').replace(/&amp;/gi, '&').replace(/&nbsp;|&#160;/gi, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ').trim();
}

// The facts a lot page states, or null for each one it does not. Conservative: a figure is taken only from a
// labelled phrase ("Guide Price: £...", "5 bedroom", "Auction Date: ..."), never from a stray number.
// "Guide Price*: £150,000", "Guide Price* £85,000+", "Guide: £95k", "*Guide £60,000 - £70,000" (a range).
const GUIDE = /\bGuide(?:\s+Price)?s?\s*\*?\s*[:\-–|]?\s*(?:of\s+)?(£\s?\d{1,3}(?:,\d{3})+(?:\.\d+)?|£\s?\d+(?:\.\d+)?\s?[kKmM])\s*(\+|plus)?(\s*(?:-|–|to)\s*£\s?\d[\d,]*(?:\.\d+)?\s?[kKmM]?)?/gi;
function guideValue(raw) {
  let v = raw.replace(/[£\s,]/g, '');
  const mult = /k$/i.test(v) ? 1000 : /m$/i.test(v) ? 1e6 : 1;
  v = Number(v.replace(/[kKmM]$/, '')) * mult;
  return v >= 5000 && v < 50e6 ? Math.round(v) : null;
}
// Where this lot's address first appears on the page. Lot pages often show other lots too ("similar properties",
// the next lot), each with its own guide and bedrooms, so facts are read around this lot's address.
export function lotScope(text, address) {
  const first = String(address || '').split(',')[0].trim();
  const words = first.match(/^(?:(?:flat|apartment|unit)\s+\S+,?\s+)?(\d+[a-z]?)\s+(.+)$/i);
  const needle = words ? words[1] + ' ' + words[2] : first;
  if (needle.length < 6) return {text, scoped: false, at: -1};
  const at = text.toLowerCase().indexOf(needle.toLowerCase());
  if (at < 0) return {text, scoped: false, at: -1};
  return {text: text.slice(at, at + 4000), before: text.slice(Math.max(0, at - 800), at), scoped: true, at};
}
// The guide for this lot. One guide on the whole page (however often repeated) is taken. With several different
// guides, the one nearest this lot's address is taken, but only when it is clearly nearer than any other figure;
// otherwise the page is ambiguous and the lot stays unverified. A range ("£60,000 - £70,000") is kept as a range.
function pickGuide(full, scope) {
  const all = [...full.matchAll(GUIDE)].map((m) => ({v: guideValue(m[1]), text: m[1].replace(/\s/g, '') + (m[2] ? '+' : ''), range: m[3] ? (m[1].replace(/\s/g, '') + ' to ' + m[3].replace(/^\s*(?:-|–|to)\s*/, '').replace(/\s/g, '')) : null, at: m.index})).filter((g) => g.v);
  if (!all.length) return {none: true};
  const key = (g) => g.range || String(g.v);
  if (new Set(all.map(key)).size === 1) return all[0];
  if (!scope.scoped) return {ambiguous: true};
  // A lot's own details normally follow its address, so look after it first, then just before it.
  const side = (list) => {
    if (!list.length) return null;
    const rival = list.find((x) => key(x.g) !== key(list[0].g));
    return rival && rival.d - list[0].d < 300 ? {ambiguous: true} : list[0].g;
  };
  const after = all.filter((g) => g.at >= scope.at && g.at - scope.at <= 1500).map((g) => ({g, d: g.at - scope.at})).sort((a, b) => a.d - b.d);
  const before = all.filter((g) => g.at < scope.at && scope.at - g.at <= 800).map((g) => ({g, d: scope.at - g.at})).sort((a, b) => a.d - b.d);
  return side(after) || side(before) || {ambiguous: true};
}
export function extractFacts(html, address) {
  const full = pageText(html);
  const scope = lotScope(full, address);
  const t = scope.text;
  const out = {guide: null, guideText: null, guideRange: null, beds: null, type: null, tenure: null, auctionDate: null, units: null, scoped: scope.scoped, ambiguous: false, guideOnPage: false};
  const g = pickGuide(full, scope);
  if (g.ambiguous) out.ambiguous = true;
  else if (!g.none) {
    out.guideOnPage = true;
    if (g.range) out.guideRange = g.range;
    else { out.guide = g.v; out.guideText = g.text; }
  }
  // Facts stated just before the address (a card's "2 Bed Flat" heading) are used only when nothing follows it.
  const near = (re) => t.match(re) || (scope.before ? scope.before.match(re) : null);
  const units = t.match(/\b(?:block|portfolio|development|building|parade)\s+of\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:self[- ]contained\s+)?(?:flats|apartments|homes|houses|units)\b/i)
    || t.match(/\b(\d{1,3}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:self[- ]contained\s+)?(?:flats|apartments)\b/i);
  if (units) { const n = NUM[units[1].toLowerCase()] || Number(units[1]); if (n >= 2 && n <= 200) out.units = n; }
  if (!out.units) {
    const b = near(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[\s-]*(?:double\s+)?bed(?:room)?(?:ed)?s?\b/i);
    if (b) { const n = NUM[b[1].toLowerCase()] || Number(b[1]); if (n >= 1 && n <= 12) out.beds = n; }
  }
  const ty = near(/\b(house in multiple occupation|HMO|end[- ]of[- ]terrace|end[- ]terrace|mid[- ]terrace|semi[- ]detached|detached|terraced|terrace|town ?house|bungalow|cottage|maisonette|apartment|flat|studio)\b/i);
  if (ty) out.type = ty[1].toLowerCase().replace(/^hmo$/, 'house in multiple occupation');
  const tn = t.match(/\b(share of (?:the )?freehold|freehold|leasehold)\b/i);
  if (tn) out.tenure = tn[1].toLowerCase();
  const d = t.match(/\bAuction\s*(?:Date)?\s*[:\-–]?\s*(?:(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day,?\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December),?\s+(\d{4})/i);
  if (d) out.auctionDate = d[3] + '-' + String(MONTHS[d[2].toLowerCase()]).padStart(2, '0') + '-' + String(d[1]).padStart(2, '0');
  return out;
}

// Apply what a lot page says. Returns the list of fields that changed.
export function applyFacts(lot, facts, today) {
  const changed = [];
  if (facts.guideRange) {
    // The page gives a range: no single guide is taken (the engine never collapses a range to one figure).
    if (lot.guide_price) { changed.push('guide £' + lot.guide_price.toLocaleString('en-GB') + ' to the range ' + facts.guideRange); lot.guide_corrected_from = lot.guide_price; lot.guide_price = null; }
    lot.guide_price_text = facts.guideRange;
  }
  if (facts.guide && (!lot.guide_price || Math.abs(facts.guide / lot.guide_price - 1) > 0.02)) {
    changed.push('guide ' + (lot.guide_price ? '£' + lot.guide_price.toLocaleString('en-GB') : 'none') + ' to £' + facts.guide.toLocaleString('en-GB'));
    lot.guide_corrected_from = lot.guide_price || null;
    lot.guide_price = facts.guide;
    lot.guide_price_text = facts.guideText;
  }
  const kind = [facts.units ? facts.units + ' flats' : (facts.beds ? facts.beds + ' bedroom' : ''), facts.type || ''].filter(Boolean).join(' ').trim();
  if (kind && kind !== lot.property_type) { changed.push('type ' + (lot.property_type || 'none') + ' to ' + kind); lot.property_type = kind; }
  if (facts.beds) lot.bedrooms = facts.beds;
  if (facts.units) lot.units = facts.units;
  if (facts.tenure) lot.tenure = facts.tenure;
  if (facts.auctionDate && facts.auctionDate !== String(lot.auction_date || '').slice(0, 10)) {
    changed.push('auction date ' + (lot.auction_date || 'none') + ' to ' + facts.auctionDate);
    lot.auction_date = facts.auctionDate;
    if (facts.auctionDate < today && lot.status === 'upcoming') lot.status = 'passed';
  }
  return changed;
}

// lots: the merged feed. get(url) -> page text (robots enforced by the caller's client).
// Only current, in-area, residential lots are checked; skip(lot) can exclude sources by policy.
export async function verifyLots(lots, {get, today, skip = () => false, limit = 600, log = () => {}} = {}) {
  const report = {checked: 0, corrected: 0, unreadable: 0, skipped: 0, changes: []};
  const todo = lots.filter((l) => !l.stale && /^(upcoming|available|unsold)$/i.test(String(l.status || '')) && l.source_url && !/commercial|land|development/i.test(String(l.residential_subtype || '')));
  for (const lot of todo.slice(0, limit)) {
    if (skip(lot)) { report.skipped++; continue; }
    try {
      const html = await get(lot.source_url);
      if (!html || /<title>\s*(?:Just a moment|Access denied)|cf-chl-/i.test(html)) throw Object.assign(new Error('blocked or empty page'), {code: 'BLOCKED'});
      const facts = extractFacts(html, lot.address);
      if (facts.ambiguous) {
        lot.page_checked = {at: today, unverified: 'The lot page shows more than one guide price and this lot\'s section could not be found. Check the guide on the page.'};
        report.ambiguous = (report.ambiguous || 0) + 1;
        continue;
      }
      if (!facts.scoped) {
        // The address was not found on the page, so it may be the wrong page: record what it says but change nothing.
        lot.page_checked = {at: today, unverified: 'This lot\'s address was not found on the linked page, so its figures were not changed. Check the page.'};
        report.address_not_on_page = (report.address_not_on_page || 0) + 1;
        continue;
      }
      const changed = applyFacts(lot, facts, today);
      lot.page_checked = {at: today, verified: true, guide_on_page: facts.guideOnPage, changed: changed.length ? changed : undefined};
      if (!facts.guideOnPage) lot.page_checked.unverified = 'The lot page states no guide price.';
      report.checked++;
      if (changed.length) { report.corrected++; if (report.changes.length < 60) report.changes.push({address: String(lot.address || '').slice(0, 70), source: lot.source, changes: changed}); }
    } catch (err) {
      report.unreadable++;
      lot.page_checked = {at: today, unreadable: String(err && (err.code || err.message) || err).slice(0, 80)};
    }
    if ((report.checked + report.unreadable) % 50 === 0) log('verified ' + (report.checked + report.unreadable) + ' / ' + todo.length);
  }
  return report;
}

// Only sources whose terms allow automated reading of public lot pages are re-read. Lots from every other source are
// marked unverified (their guide may be the catalogue's, which is how the Priory Road error got in) and the engine
// and agent show that rather than present the figures as checked.
export const READABLE_POLICIES = new Set(['public_metadata_only']);

export function markUnverified(lots, policyOf, today) {
  let n = 0;
  for (const lot of lots) {
    if (lot.stale || lot.page_checked) continue;
    if (!/^(upcoming|available|unsold)$/i.test(String(lot.status || ''))) continue;
    lot.page_checked = {at: today, unverified: 'Lot page not re-read: ' + (policyOf(lot) || 'no policy') + '. Check the guide, size and date on the auctioneer\'s page before relying on them.'};
    n++;
  }
  return n;
}

export function policyLookup(config) {
  const byName = Object.fromEntries((config.sources || []).map((s) => [s.name, (s.policy || {}).status || '']));
  return (lot) => byName[lot.source] || '';
}

// node scripts/auctions/verify.mjs  ->  re-reads current lot pages, corrects data/auctions/lots.json, writes
// data/auctions/verification.json (the audit).
if (process.argv[1] && process.argv[1].endsWith('verify.mjs')) {
  const fs = await import('node:fs/promises');
  const {createClient} = await import('./core.mjs');
  const config = JSON.parse(await fs.readFile('scripts/auctions/sources.json', 'utf8'));
  const file = 'data/auctions/lots.json';
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  const policyOf = policyLookup(config);
  for (const lot of data.lots) delete lot.page_checked;
  const client = createClient({userAgent: config.user_agent, delayMs: 900, timeoutMs: 25000, maxRequests: 800, enforceRobots: true});
  const report = await verifyLots(data.lots, {get: client, today, skip: (l) => !READABLE_POLICIES.has(policyOf(l)), log: console.log});
  report.unverified = markUnverified(data.lots, policyOf, today);
  report.at = today;
  await fs.writeFile(file, JSON.stringify(data, null, 2) + '\n');
  await fs.writeFile('data/auctions/verification.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({checked: report.checked, corrected: report.corrected, unreadable: report.unreadable, unverified: report.unverified}));
}

// Hand-checked facts (data/auctions/overrides.json) win over the catalogue. Returns how many lots were set.
export function applyOverrides(lots, file, today) {
  const list = (file && file.overrides) || [];
  let n = 0;
  for (const o of list) {
    const pc = String(o.postcode || '').toUpperCase().replace(/\s+/g, '');
    const start = String(o.address_starts || '').toLowerCase();
    if (!start) continue;
    for (const lot of lots) {
      const addr = String(lot.address || lot.title || '').toLowerCase();
      const lpc = String(lot.postcode || '').toUpperCase().replace(/\s+/g, '');
      if (!addr.startsWith(start) || (pc && lpc && lpc !== pc)) continue;
      const changed = [];
      for (const [k, v] of Object.entries(o.set || {})) { if (lot[k] !== v) { changed.push(k + ' ' + (lot[k] == null ? 'none' : lot[k]) + ' to ' + v); lot[k] = v; } }
      lot.page_checked = {at: o.checked || today, verified: true, by_hand: true, source: o.source || undefined, changed: changed.length ? changed : undefined};
      n++;
    }
  }
  return n;
}
