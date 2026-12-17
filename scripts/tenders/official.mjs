/* Weekly pull of public tender and award notices from the two official UK services:

     Find a Tender      https://www.find-tender.service.gov.uk   (higher-value notices, all of the UK)
     Contracts Finder   https://www.contractsfinder.service.gov.uk (lower-value notices, mostly England)

   Both publish every notice as open data (OCDS release packages, Open Government Licence). Neither
   feed can be searched by keyword, so the job reads every notice published in the window and keeps
   the ones that are about housing people: temporary, emergency, supported or asylum accommodation,
   supported housing, leasing schemes and housing related support, in the regions we work in (North
   East, North West, South West, West Midlands, Scotland) or from a national buyer.

   These are the same notices sites such as BidStats republish. BiP Tracker stays as the manual cross-check.

   The output is a list to review, not a list of contracts: a keyword match is a lead, and a person
   decides whether it belongs on the contract list. Notice ids listed in data/tenders/reviewed.json
   under "not_relevant" are left out for good.

   Run:  node scripts/tenders/official.mjs [--days N] [--from YYYY-MM-DD] [--dry]
   Load: about 650 notices a day across both services, read 100 at a time with a pause between pages.
   Find a Tender asks a fast reader to wait (answer 429); the job waits as told and carries on, so a
   week takes a few minutes and the first 60-day run about half an hour. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const OUT = 'data/tenders/official.json';
export const REVIEWED = 'data/tenders/reviewed.json';
export const SOURCES = {
  fts: {name: 'Find a Tender', short: 'FTS', api: 'https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages', from: 'updatedFrom', to: 'updatedTo'},
  cf: {name: 'Contracts Finder', short: 'CF', api: 'https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search', from: 'publishedFrom', to: 'publishedTo'},
  // Scottish notices, including the lower-value ones that never reach Find a Tender. Read a month and a notice type at a time.
  pcs: {name: 'Public Contracts Scotland', short: 'PCS', api: 'https://api.publiccontractsscotland.gov.uk/v1/Notices', monthly: true}
};
// PCS notice types: 1 prior information, 2 contract notice, 3 award, 101-104 the website-only (lower value) notices and awards.
export const PCS_TYPES = [1, 2, 3, 101, 102, 103, 104];

// What we are looking for. Each entry is [label shown to the reviewer, pattern].
export const TERMS = [
  ['temporary accommodation', /\btemporary\s+(?:and\s+\w+\s+)?accommodation\b/],
  ['emergency accommodation', /\bemergency\s+(?:and\s+\w+\s+)?accommodation\b/],
  ['supported accommodation', /\bsupported\s+(?:and\s+\w+\s+)?accommodation\b/],
  ['supported housing', /\bsupported\s+housing\b/],
  ['supported lodgings', /\bsupported\s+lodgings\b/],
  ['asylum accommodation', /\basylum\s+(?:seekers?\s+)?accommodation\b|\baccommodation\s+for\s+asylum\b/],
  ['homeless accommodation', /\bhomeless(?:ness)?\s+accommodation\b|\baccommodation\s+for\s+(?:the\s+)?homeless\b|\baccommodation\s+for\s+people\s+experiencing\s+homelessness\b/],
  ['nightly paid accommodation', /\bnightly[\s-]+paid\b/],
  ['safe accommodation', /\bsafe\s+accommodation\b/],
  ['move-on accommodation', /\bmove[\s-]+on\s+accommodation\b/],
  ['private sector leasing', /\bprivate\s+sector\s+leas(?:ing|ed)\b|\bleasing\s+scheme\b/],
  ['housing related support', /\bhousing[\s-]+related\s+support\b/],
  ['accommodation based support', /\baccommodation[\s-]+based\s+support\b/],
  ['community accommodation', /\bcommunity\s+accommodation\b/],
  ['approved premises', /\bapproved\s+premises\b/],
  ['hostel', /\bhostels?\b/],
  ['refuge', /\brefuges?\b|\bdomestic\s+abuse\s+(?:safe\s+)?accommodation\b/],
  ['housing first', /\bhousing\s+first\b/],
  ['bed and breakfast', /\bbed\s+(?:and|&)\s+breakfast\b/],
  ['hotel accommodation', /\bhotel\s+accommodation\b/],
  ['supported living', /\bsupported\s+living\b/],
  ['leased accommodation', /\blease\s+and\s+repair\b|\bleased\s+(?:accommodation|properties|homes)\b|\bguaranteed\s+rent\b/],
  ['accommodation for young people', /\baccommodation\s+(?:and\s+support\s+)?for\s+(?:young\s+people|care\s+leavers|16)/]
];
// Works, repairs, vehicles, transport, food and goods are not housing supply, whatever words they use.
export const SKIP_CPV = ['03', '09', '14', '15', '16', '18', '30', '31', '32', '33', '34', '35', '37', '38', '39', '42', '43', '44', '45', '48', '50', '51', '60', '63', '64', '65', '71', '72', '90'];
export const SKIP_TITLE = /\b(?:repairs?|maintenance\s+(?:works|and\s+repairs?)|refurbishment|cleaning|furniture|furnishings?|white\s+goods|security\s+services|target\s+hardening|sanctuary\s+scheme|catering|laundry|removals?|storage|pest\s+control|scaffold\w*|asbestos|demolition|modular\s+(?:buildings?|units?)|cabins?|classrooms?|decant|software|insurance)\b/i;
// Business travel and event buying uses hotel words too. Left out unless the title is about housing people.
export const TRAVEL = /\btravel\s+(?:management|booking|provider|services|solutions)\b|\bcorporate\s+travel\b|\bvenue\s+(?:management|solutions|hire)\b|\bconferences?\b/i;
export const HOUSING_TITLE = /\b(?:temporary|emergency|asylum|homeless\w*|supported)\s+(?:\w+\s+)?accommodation\b/i;
// Award rows that name no real supplier.
export const NO_SUPPLIER = /^(?:n\/?a|none|tbc|no award|not awarded|none awarded\b.*|contract not awarded\b.*|the contract\/lot is not awarded|not applicable)$/i;
export const isTravel = (title) => TRAVEL.test(String(title || '')) && !HOUSING_TITLE.test(String(title || ''));
// Applied to rows already in the archive, so a rule added later also clears what came in before it.
export function tidyHistory(rows) {
  return list(rows).filter((n) => n && !isTravel(n.title)).map((n) => {
    if (!n.suppliers && !n.lot_suppliers) return n;
    const out = Object.assign({}, n);
    if (out.suppliers) { out.suppliers = out.suppliers.filter((x) => !NO_SUPPLIER.test(clean(x))); if (!out.suppliers.length) delete out.suppliers; }
    if (out.lot_suppliers) { const m = {}; Object.keys(out.lot_suppliers).forEach((k) => { const v = out.lot_suppliers[k].filter((x) => !NO_SUPPLIER.test(clean(x))); if (v.length) m[k] = v; }); if (Object.keys(m).length) out.lot_suppliers = m; else delete out.lot_suppliers; }
    return out;
  });
}
export const NATIONAL = /\bhome\s+office\b|\bministry\s+of\s+justice\b|\bprison\s+and\s+probation\b|\bhmpps\b|\bhousing,\s+communities\b|\bhomes\s+england\b/i;

// Our five regions (Teesside sits in the North East), by statistical region code (the old UK* and the newer TL* letters are the same places).
const REGION_NAME = {UKC: 'North East', UKD: 'North West', UKK: 'South West', UKG: 'West Midlands', UKM: 'Scotland', UK: 'National'};
const NAME_TO_CODE = [[/north\s*east/i, 'UKC'], [/north\s*west/i, 'UKD'], [/south\s*west/i, 'UKK'], [/west\s+midlands/i, 'UKG'], [/scotland|scottish/i, 'UKM']];
// Postcode areas, for notices that only give the buyer's address.
const POSTCODE = {
  UKC: ['TS', 'DL', 'NE', 'SR', 'DH'],
  UKD: ['M', 'L', 'BL', 'OL', 'SK', 'WA', 'WN', 'CH', 'CW', 'PR', 'BB', 'FY', 'LA', 'CA'],
  UKK: ['BS', 'GL', 'BA', 'SN', 'TA', 'EX', 'PL', 'TQ', 'TR', 'DT', 'BH'],
  UKG: ['B', 'CV', 'WV', 'WS', 'DY', 'ST', 'WR', 'HR', 'TF'],
  UKM: ['G', 'EH', 'AB', 'DD', 'DG', 'FK', 'HS', 'IV', 'KA', 'KW', 'KY', 'ML', 'PA', 'PH', 'TD', 'ZE']
};

const day = (value) => { const s = String(value || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const clean = (value) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
const list = (value) => Array.isArray(value) ? value : [];
// Some buyers type their town in capitals.
const town = (value) => { const t = clean(value); return t && t === t.toUpperCase() ? t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) : t; };

export function regionOfCode(code) {
  const m = /^(?:UK|TL)([A-Z])/.exec(String(code || '').toUpperCase());
  if (!m) return null;
  const key = 'UK' + m[1];
  return REGION_NAME[key] && key !== 'UK' ? key : null;
}
export function regionOfName(name) {
  const hit = NAME_TO_CODE.find((pair) => pair[0].test(String(name || '')));
  return hit ? hit[1] : null;
}
export function regionOfPostcode(postcode) {
  const m = /^([A-Z]{1,2})\d/.exec(String(postcode || '').toUpperCase().replace(/\s+/g, ''));
  if (!m) return null;
  return Object.keys(POSTCODE).find((code) => POSTCODE[code].indexOf(m[1]) >= 0) || null;
}

// Where the service is delivered if the notice says; otherwise where the buyer is.
export function regionsOf(release) {
  const tender = release.tender || {};
  const found = new Set();
  const addresses = [];
  const places = (holder) => list(holder && holder.items).forEach((item) => { list(item.deliveryAddresses).forEach((a) => addresses.push(a)); if (item.deliveryAddress) addresses.push(item.deliveryAddress); if (item.deliveryLocation) addresses.push(item.deliveryLocation); });
  places(tender);
  list(release.awards).forEach(places);
  // A stated region code is trusted even when it is not one of ours: Flintshire has a Chester postcode but is in Wales.
  let stated = false;
  const place = (a) => {
    if (!a) return null;
    if (/^(?:UK|TL)[A-Z]/i.test(String(a.region || ''))) { stated = true; return regionOfCode(a.region); }
    return regionOfName(a.region) || regionOfPostcode(a.postalCode);
  };
  addresses.forEach((a) => { const hit = place(a); if (hit) found.add(hit); });
  if (!found.size && !stated) {
    const buyer = buyerOf(release);
    const hit = place(buyer && buyer.address);
    if (hit) found.add(hit);
  }
  return [...found];
}

export function buyerOf(release) {
  const parties = list(release.parties);
  const byRole = parties.find((p) => list(p.roles).indexOf('buyer') >= 0);
  if (byRole) return byRole;
  const id = release.buyer && release.buyer.id;
  return parties.find((p) => p.id === id) || (release.buyer ? {name: release.buyer.name} : null);
}

export function cpvOf(release) {
  const tender = release.tender || {};
  const codes = [];
  const take = (c) => { if (c && /^\d{8}/.test(String(c.id || '')) && (!c.scheme || /cpv/i.test(c.scheme))) codes.push(String(c.id).slice(0, 8)); };
  take(tender.classification);
  list(tender.additionalClassifications).forEach(take);
  const items = (holder) => list(holder && holder.items).forEach((item) => { take(item.classification); list(item.additionalClassifications).forEach(take); });
  items(tender);
  list(release.awards).forEach(items);
  return [...new Set(codes)];
}

// open: bids can still go in. pre-market: published before a tender. award: someone has won. cancelled: withdrawn.
export function kindOf(release) {
  const tags = list(release.tag).map(String);
  if (tags.some((t) => /cancel/i.test(t))) return 'cancelled';
  if (tags.some((t) => /terminat|implementation/i.test(t))) return 'other';
  if (tags.some((t) => /^(award|contract)/i.test(t))) return 'award';
  if (tags.some((t) => /^tender/i.test(t))) return 'open';
  if (tags.some((t) => /^planning/i.test(t))) return 'pre-market';
  return 'other';
}

export function textOf(release) {
  const tender = release.tender || {};
  const parts = [tender.title, tender.description];
  list(tender.lots).forEach((lot) => { parts.push(lot.title, lot.description); });
  list(tender.items).forEach((item) => { parts.push(item.description); });
  return clean(parts.filter(Boolean).join(' '));
}

export function matchOf(text) {
  const low = String(text || '').toLowerCase();
  return TERMS.filter((pair) => pair[1].test(low)).map((pair) => pair[0]);
}

export function urlOf(release, source) {
  const doc = list((release.tender || {}).documents).find((d) => d && /find-tender\.service\.gov\.uk\/Notice\//i.test(String(d.url || '')));
  if (doc) return doc.url;
  if (source === 'pcs') {
    const page = list((release.tender || {}).documents).concat(list(release.awards).flatMap((a) => list(a.documents))).find((d) => d && /publiccontractsscotland\.gov\.uk/i.test(String(d.url || '')));
    return page ? page.url : 'https://www.publiccontractsscotland.gov.uk/search/show/search_view.aspx?ID=' + encodeURIComponent(String(release.id || ''));
  }
  if (source === 'fts') return 'https://www.find-tender.service.gov.uk/Notice/' + encodeURIComponent(String(release.id || ''));
  // Contracts Finder: the notice page is keyed by the id at the start of the release id.
  const guid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(String(release.id || ''));
  return 'https://www.contractsfinder.service.gov.uk/Notice/' + (guid ? guid[1] : encodeURIComponent(String(release.id || '')));
}

// The detail an official notice carries beyond its headline: how long the contract runs, when the award is due,
// how it is being bought and who may bid. BiP Tracker rows are paired with this on the site.
// People's names and email addresses are deliberately not kept.
export function detailOf(release) {
  const tender = release.tender || {};
  const awards = list(release.awards).filter((a) => a && !/cancel|unsuccessful/i.test(String(a.status || '')));
  const lots = list(tender.lots);
  const periods = lots.map((l) => l.contractPeriod).concat([tender.contractPeriod], awards.map((a) => a.contractPeriod)).filter(Boolean);
  const pick = (key, last) => { const days = periods.map((p) => day(p[key])).filter(Boolean).sort(); return days.length ? (last ? days[days.length - 1] : days[0]) : null; };
  const years = (a, b) => a && b ? Math.round((Date.parse(b) - Date.parse(a)) / (365.25 * 86400000) * 10) / 10 : null;
  const out = {};
  const starts = pick('startDate', false), ends = pick('endDate', true), maxEnd = pick('maxExtentDate', true);
  if (starts) out.starts = starts;
  if (ends) out.ends = ends;
  if (starts && ends && years(starts, ends) > 0) out.term_years = years(starts, ends);
  if (maxEnd && maxEnd !== ends) { out.max_end = maxEnd; if (starts && years(starts, maxEnd) > 0) out.max_term_years = years(starts, maxEnd); }
  const renewal = lots.map((l) => l.renewal && l.renewal.description).filter(Boolean)[0];
  if (renewal) out.renewal = clean(renewal).slice(0, 160);
  const awardDue = day((tender.awardPeriod || {}).endDate);
  if (awardDue) out.award_due = awardDue;
  if (lots.length > 1) out.lots = lots.length;
  if (tender.procurementMethodDetails) out.procedure = clean(tender.procurementMethodDetails).slice(0, 80);
  const suit = lots.map((l) => l.suitability).concat([tender.suitability]).filter(Boolean);
  if (suit.some((x) => x.sme)) out.sme = true;
  if (suit.some((x) => x.vcse)) out.vcse = true;
  const portal = /https?:\/\/[^\s"<>]+/.exec(String(tender.submissionMethodDetails || '')) || /https?:\/\/[^\s"<>]+/.exec(String((list(tender.documents).find((d) => d && d.documentType === 'biddingDocuments') || {}).url || ''));
  if (portal) { try { out.bid_via = new URL(portal[0]).hostname.replace(/^www\./, ''); } catch (error) { /* not a link */ } }
  const next = day((list((tender.recurrence || {}).dates)[0] || {}).startDate);
  if (next) out.next_tender = next;
  // Email addresses and phone numbers sometimes sit in the description; they are taken out of the summary.
  const text = clean(tender.description).replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '').replace(/\b0\d[\d\s]{8,12}\b/g, '');
  if (text) { const cutAt = text.slice(0, 300); const stop = cutAt.lastIndexOf('. '); out.summary = text.length <= 300 ? text : (stop > 120 ? cutAt.slice(0, stop + 1) : cutAt.replace(/\s+\S*$/, '') + '…'); }
  return out;
}

// Who won which lot, when the notice has more than one lot: {"Lot 1: title": [names]}.
export function lotSuppliersOf(release, awards) {
  const lots = list((release.tender || {}).lots);
  if (lots.length < 2) return null;
  const label = (id) => { const lot = lots.find((l) => String(l.id) === String(id)); const t = clean(lot && lot.title); return 'Lot ' + id + (t && !/^lot\s*\d+$/i.test(t) ? ': ' + t : ''); };
  const out = {};
  list(awards).forEach((a) => {
    const names = list(a.suppliers).map((s) => clean(s && s.name)).filter((x) => x && !NO_SUPPLIER.test(x));
    list(a.relatedLots).forEach((id) => { const k = label(id); out[k] = [...new Set((out[k] || []).concat(names))]; });
  });
  return Object.keys(out).length ? out : null;
}

// One release from either service, in the shape the site reads. Returns null when it is not for us, with the reason.
export function normalise(release, source, today) {
  const tender = release.tender || {};
  const title = clean(tender.title);
  if (!title) return {skip: 'no title'};
  const matched = matchOf(textOf(release));
  if (!matched.length) return {skip: 'no keyword'};
  let kind = kindOf(release);
  // Scottish notices: an award with suppliers counts as an award even when the tag is missing.
  if (kind === 'other' && list(release.awards).some((a) => list(a.suppliers).length)) kind = 'award';
  if (kind === 'other') return {skip: 'not a tender or award'};
  const cpv = cpvOf(release);
  if (cpv.length && cpv.every((code) => SKIP_CPV.indexOf(code.slice(0, 2)) >= 0)) return {skip: 'works or goods'};
  if (SKIP_TITLE.test(title)) return {skip: 'works or goods'};
  if (isTravel(title)) return {skip: 'business travel or events'};
  const buyer = buyerOf(release) || {};
  let regions = regionsOf(release);
  if (NATIONAL.test(String(buyer.name || ''))) regions = ['UK'];
  if (!regions.length && source === 'pcs') regions = ['UKM'];
  if (!regions.length) return {skip: 'outside our regions'};
  const awards = list(release.awards).filter((a) => a && !/cancel|unsuccessful/i.test(String(a.status || '')));
  const suppliers = [...new Set(awards.flatMap((a) => list(a.suppliers).map((s) => clean(s && s.name))).filter((x) => x && !NO_SUPPLIER.test(x)))];
  // Before VAT where the notice gives both, which is how BiP Tracker shows it.
  const amount = (v) => { const x = v ? (v.amount != null ? v.amount : v.amountGross) : null; return x != null && Number.isFinite(Number(x)) ? Number(x) : null; };
  let value = amount(tender.value);
  if (value == null && kind === 'award') {
    const sum = awards.map((a) => amount(a.value)).filter((v) => v != null);
    if (sum.length) value = sum.reduce((a, b) => a + b, 0);
  }
  const deadline = day((tender.tenderPeriod || {}).endDate);
  const doc = list(tender.documents)[0] || {};
  const out = {
    id: String(release.id || ''),
    ocid: String(release.ocid || ''),
    source: SOURCES[source].name,
    title: title,
    buyer: clean(buyer.name),
    value: value != null && value > 0 ? Math.round(value) : null,
    published: day(release.date),
    updated: String(release.date || ''),
    deadline: deadline,
    kind: kind === 'open' && deadline && today && deadline < today ? 'closed' : kind,
    url: urlOf(release, source),
    area: town(buyer.address && buyer.address.locality) || null,
    region: regions[0],
    regions: regions,
    matched: matched,
    in_title: matchOf(title).length > 0,
    cpv: cpv.slice(0, 4)
  };
  if (doc.noticeType) out.notice_type = String(doc.noticeType);
  if (suppliers.length) out.suppliers = suppliers;
  const lotSuppliers = lotSuppliersOf(release, awards);
  if (lotSuppliers) out.lot_suppliers = lotSuppliers;
  if (awards[0] && day(awards[0].date)) out.awarded = day(awards[0].date);
  const detail = detailOf(release);
  if (Object.keys(detail).length) out.detail = detail;
  return {notice: out};
}

const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// Old rows fall away: nothing here is an archive.
export function stillUseful(n, today) {
  const age = n.published ? daysBetween(n.published, today) : 0;
  if (n.kind === 'cancelled') return age <= 30;
  if (n.kind === 'award') return age <= 120;
  if (n.kind === 'pre-market') return age <= 240;
  if (n.deadline) return daysBetween(n.deadline, today) <= 90;
  return age <= 240;
}

// Add this run's notices to the stored ones. The same procurement (OCID) keeps only its newest notice,
// so a tender becomes an award, or a cancellation, in place.
export function merge(stored, fresh, today, skipIds) {
  const skip = new Set(list(skipIds).map(String));
  const stamp = (n) => String(n.updated || n.published || '');
  const newest = (rows, key) => {
    const byKey = new Map();
    rows.forEach((n) => {
      if (!n || !n.id) return;
      const had = byKey.get(key(n));
      if (!had || stamp(n) > stamp(had)) byKey.set(key(n), had && had.first_seen && !n.first_seen ? Object.assign({}, n, {first_seen: had.first_seen}) : n);
      else if (n.first_seen && !had.first_seen) byKey.set(key(n), Object.assign({}, had, {first_seen: n.first_seen}));
    });
    return [...byKey.values()];
  };
  const plain = (text) => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // One row per procurement, then one row per buyer and title: a notice withdrawn and published again, or
  // carried by both services, is the same opportunity.
  const perProcurement = newest(list(stored).concat(list(fresh)), (n) => n.source + '|' + (n.ocid || n.id));
  const live = perProcurement.filter((n) => n.kind !== 'cancelled');
  const gone = perProcurement.filter((n) => n.kind === 'cancelled');
  const single = newest(live, (n) => plain(n.buyer) + '|' + plain(n.title) + '|' + (n.kind === 'award' ? 'award ' + plain(list(n.suppliers).join(' ')) : 'tender'));
  const liveKeys = new Set(single.map((n) => plain(n.buyer) + '|' + plain(n.title)));
  const order = {open: 0, 'pre-market': 1, closed: 2, award: 3, cancelled: 4};
  return single.concat(gone.filter((n) => !liveKeys.has(plain(n.buyer) + '|' + plain(n.title))))
    .map((n) => n.kind === 'open' && n.deadline && n.deadline < today ? Object.assign({}, n, {kind: 'closed'}) : n)
    .map((n) => n.first_seen ? n : Object.assign({}, n, {first_seen: today}))
    .filter((n) => stillUseful(n, today) && !skip.has(n.id) && !skip.has(n.ocid))
    .sort((a, b) => (order[a.kind] - order[b.kind]) || String(a.deadline || '9').localeCompare(String(b.deadline || '9')) || String(b.published || '').localeCompare(String(a.published || '')));
}

// The full archive (data/tenders/history.json): nothing ages out and nothing is ruled out by age. Each procurement
// keeps one row: the newest notice wins, and anything only an older notice stated (the tender's deadline or value,
// the first publication date) is kept.
export function mergeHistory(stored, fresh) {
  const byKey = new Map();
  const stamp = (n) => String(n.updated || n.published || '');
  list(stored).concat(list(fresh)).forEach((n) => {
    if (!n || !n.id) return;
    const key = n.source + '|' + (n.ocid || n.id);
    const had = byKey.get(key);
    if (!had) { byKey.set(key, Object.assign({first_published: n.first_published || n.published}, n)); return; }
    const newer = stamp(n) >= stamp(had) ? n : had, older = newer === n ? had : n;
    const row = Object.assign({}, older, newer);
    Object.keys(older).forEach((k) => { if (row[k] == null || row[k] === '') row[k] = older[k]; });
    row.detail = Object.assign({}, older.detail || {}, newer.detail || {});
    if (!Object.keys(row.detail).length) delete row.detail;
    const firsts = [had.first_published, n.first_published, had.published, n.published].filter(Boolean).sort();
    row.first_published = firsts[0] || null;
    const kinds = new Set([].concat(had.kinds || [had.kind], n.kinds || [n.kind]).filter(Boolean));
    row.kinds = [...kinds];
    byKey.set(key, row);
  });
  return [...byKey.values()].sort((a, b) => String(b.published || '').localeCompare(String(a.published || '')) || String(a.id).localeCompare(String(b.id)));
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Every release a service published in the window, newest first, 100 at a time, following its "next" link.
// Contracts Finder stops handing out pages after about 1,900 notices, so when a run of pages ends the job asks
// again for everything up to the oldest notice it has, and stops only when that brings nothing new.
// Public Contracts Scotland: every month in the window, every notice type. A month that will not load is noted, not fatal.
export async function readMonths(source, from, to, opts) {
  const o = opts || {};
  const get = o.fetch || fetch;
  const s = SOURCES[source];
  const releases = [], seen = new Set(), missed = [];
  let pages = 0;
  const start = new Date(String(from).slice(0, 7) + '-01T00:00:00Z'), end = new Date(String(to).slice(0, 10) + 'T00:00:00Z');
  for (let m = new Date(start); m <= end; m.setUTCMonth(m.getUTCMonth() + 1)) {
    const mm = String(m.getUTCMonth() + 1).padStart(2, '0') + '-' + m.getUTCFullYear();
    for (const type of PCS_TYPES) {
      const url = s.api + '?dateFrom=' + mm + '&noticeType=' + type + '&outputType=0';
      let body = null;
      for (let attempt = 0; attempt < 3 && !body; attempt++) {
        let response;
        try { response = await get(url, {headers: {accept: 'application/json', 'user-agent': 'ecosystem-deals tender feed (weekly open data pull)'}, signal: AbortSignal.timeout(o.timeoutMs || 60000)}); } catch (error) { if (o.log) o.log(s.name + ' ' + mm + ' type ' + type + ': ' + (error && error.name || 'error') + (error && error.cause ? ' (' + (error.cause.code || error.cause.message || error.cause) + ')' : '')); response = {ok: false, status: 599, headers: {get: () => null}}; }
        if (response.ok) { body = await response.json(); break; }
        if (o.log && response.status !== 599) o.log(s.name + ' ' + mm + ' type ' + type + ' answered ' + response.status);
        if (response.status !== 429 && response.status < 500) break;
        await sleep(Math.min(60, 5 * (attempt + 1)) * (o.pause === 0 ? 0 : 1000));
      }
      pages++;
      if (!body) {
        missed.push(mm + ' type ' + type);
        // If the service has not answered once in the first few tries, it is not reachable from here: say so and stop.
        if (!releases.length && missed.length >= 3 && missed.length === pages) { if (o.log) o.log(s.name + ' is not answering; stopping'); return {releases: releases, pages: pages, complete: false, missed: missed, unreachable: true}; }
        continue;
      }
      const rows = list(body.releases).length ? list(body.releases) : list(body.records).map((r) => r.compiledRelease).filter(Boolean);
      rows.forEach((r) => { const key = String(r.id || '') + '|' + String(r.date || ''); if (!seen.has(key)) { seen.add(key); releases.push(r); } });
      await sleep(o.pause == null ? 300 : o.pause);
    }
    if (o.log) o.log(s.name + ': ' + mm + ' read, ' + releases.length + ' notices so far');
  }
  return {releases: releases, pages: pages, complete: missed.length === 0, missed: missed};
}

export async function readWindow(source, from, to, opts) {
  if (SOURCES[source] && SOURCES[source].monthly) return readMonths(source, from, to, opts);
  const o = opts || {};
  const get = o.fetch || fetch;
  const s = SOURCES[source];
  const releases = [];
  const seen = new Set();
  let pages = 0, upTo = to, complete = false;
  const getPage = async (url) => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await get(url, {headers: {accept: 'application/json', 'user-agent': 'ecosystem-deals tender feed (weekly open data pull)'}});
      if (response.ok) return response.json();
      if (response.status !== 429 && response.status < 500) throw new Error(s.name + ' answered ' + response.status);
      const wait = Math.min(120, Number(response.headers && response.headers.get && response.headers.get('retry-after')) || 5 * (attempt + 1));
      if (o.log) o.log(s.name + ' answered ' + response.status + ' on page ' + (pages + 1) + '; waiting ' + wait + 's');
      await sleep(wait * (o.pause === 0 ? 0 : 1000));
    }
    throw new Error(s.name + ' did not answer after 8 tries');
  };
  // A service may stop handing out pages partway through a long window. Each round notes the dates it reached, then
  // asks again for the part of the window it has not reached: up to the oldest notice when the pages run newest
  // first, from the newest notice when they run oldest first. It stops when a round brings nothing new.
  let fromNow = from;
  for (let round = 0; round < 2000 && !complete; round++) {
    let url = s.api + '?limit=100&' + s.from + '=' + encodeURIComponent(fromNow) + '&' + s.to + '=' + encodeURIComponent(upTo);
    let added = 0, oldest = null, newest = null, firstSeen = null, lastSeen = null;
    while (url && pages < (o.maxPages || 3000)) {
      const body = await getPage(url);
      list(body.releases).forEach((r) => {
        const when = Date.parse(r.date);
        if (Number.isFinite(when)) {
          if (oldest == null || when < oldest) oldest = when;
          if (newest == null || when > newest) newest = when;
          if (firstSeen == null) firstSeen = when;
          lastSeen = when;
        }
        const key = String(r.id || '') + '|' + String(r.date || '');
        if (seen.has(key)) return;
        seen.add(key);
        releases.push(r);
        added++;
      });
      pages++;
      if (o.log && pages % 25 === 0) o.log(s.name + ': ' + pages + ' pages, ' + releases.length + ' notices so far');
      url = body.links && body.links.next ? String(body.links.next) : null;
      if (url) await sleep(o.pause == null ? 500 : o.pause);
    }
    if (url) break;
    if (!added || oldest == null) { complete = true; break; }
    // An hour's overlap, in case the two ends of the service disagree about time zones; repeats are skipped.
    if (firstSeen != null && lastSeen != null && lastSeen > firstSeen) fromNow = new Date(newest - 3600000).toISOString().slice(0, 19);
    else upTo = new Date(oldest + 3600000).toISOString().slice(0, 19);
    if (o.log) o.log(s.name + ': round ' + (round + 1) + ' reached ' + new Date(oldest).toISOString().slice(0, 16) + ' to ' + new Date(newest).toISOString().slice(0, 16) + ', ' + releases.length + ' notices so far');
    await sleep(o.pause == null ? 500 : o.pause);
  }
  return {releases: releases, pages: pages, complete: complete};
}

// One notice by its id, for re-reading rows already on file (node official.mjs --refresh).
export function singleUrl(notice) {
  if (notice.source === SOURCES.cf.name) {
    const guid = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(String(notice.id || ''));
    return guid ? 'https://www.contractsfinder.service.gov.uk/Published/Notice/releases/' + guid[1] + '.json' : null;
  }
  return SOURCES.fts.api + '/' + encodeURIComponent(String(notice.id || ''));
}
export async function refresh(notices, today, opts) {
  const o = opts || {};
  const get = o.fetch || fetch;
  const out = [];
  let updated = 0;
  for (const n of list(notices)) {
    const url = singleUrl(n);
    let fresh = null;
    for (let attempt = 0; url && attempt < 6; attempt++) {
      const response = await get(url, {headers: {accept: 'application/json', 'user-agent': 'ecosystem-deals tender feed (weekly open data pull)'}});
      if (response.ok) {
        const body = await response.json();
        const release = list(body.releases).find((r) => String(r.id) === String(n.id)) || list(body.releases)[0];
        const again = release ? normalise(release, n.source === SOURCES.cf.name ? 'cf' : 'fts', today) : null;
        if (again && again.notice) fresh = Object.assign({}, again.notice, n.first_seen ? {first_seen: n.first_seen} : {});
        break;
      }
      if (response.status !== 429 && response.status < 500) break;
      const wait = Math.min(120, Number(response.headers && response.headers.get && response.headers.get('retry-after')) || 5 * (attempt + 1));
      if (o.log) o.log('Asked to wait ' + wait + 's');
      await sleep(wait * (o.pause === 0 ? 0 : 1000));
    }
    if (fresh) updated++;
    out.push(fresh || n);
    await sleep(o.pause == null ? 500 : o.pause);
  }
  return {notices: out, updated: updated};
}

export function collect(releasesBySource, today) {
  const notices = [];
  const stats = {};
  Object.keys(releasesBySource).forEach((source) => {
    const st = {read: 0, kept: 0, skipped: {}};
    releasesBySource[source].forEach((release) => {
      st.read++;
      const r = normalise(release, source, today);
      if (r.notice) { st.kept++; notices.push(r.notice); } else if (r.skip !== 'no keyword' && r.skip !== 'no title') st.skipped[r.skip] = (st.skipped[r.skip] || 0) + 1;
    });
    stats[source] = st;
  });
  return {notices: notices, stats: stats};
}

async function main() {
  const args = process.argv.slice(2);
  const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const read = (file, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')); } catch (error) { return fallback; } };
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const stored = read(OUT, null);
  const reviewed = read(REVIEWED, {});
  if (args.indexOf('--refresh') >= 0) {
    // Re-read every notice on file, one at a time, so rows written by an older version of this job gain new fields.
    if (!stored) throw new Error('Nothing on file to refresh');
    const got = await refresh(stored.notices, today, {log: (line) => console.log(line)});
    stored.notices = merge([], got.notices, today, reviewed.not_relevant);
    console.log('Re-read ' + got.updated + ' of ' + got.notices.length + ' notices.');
    fs.writeFileSync(path.join(root, OUT), JSON.stringify(stored, null, 1) + '\n');
    return;
  }
  if (args.indexOf('--history-merge') >= 0) {
    // node official.mjs --history-merge part1.json part2.json ...  folds backfill parts into data/tenders/history.json.
    const parts = args.filter((a) => /\.json$/.test(a));
    const HISTORY = 'data/tenders/history.json';
    const had = read(HISTORY, null);
    let rows = had ? had.notices : [];
    const reads = Object.assign({}, had && had.read);
    let from = had && had.window ? had.window.from : null, to = had && had.window ? had.window.to : null;
    parts.forEach((file) => {
      const part = JSON.parse(fs.readFileSync(file, 'utf8'));
      rows = mergeHistory(rows, part.notices);
      reads[part.source + ' ' + part.from + ' to ' + part.to] = part.read;
      if (!from || part.from < from) from = part.from;
      if (!to || part.to > to) to = part.to;
    });
    const skip = new Set(list(reviewed.not_relevant).map(String));
    rows = tidyHistory(rows).filter((n) => !skip.has(n.id) && !skip.has(n.ocid));
    const out = {
      source: 'Find a Tender, Contracts Finder and Public Contracts Scotland, official open data (Open Government Licence v3.0)',
      built: today,
      window: {from: from, to: to},
      search: 'Every notice published or updated in the window, kept when its title or description mentions: ' + TERMS.map((t) => t[0]).join(', ')
        + '. Regions: North East, North West, South West, West Midlands, Scotland, plus national buyers. Works, repairs and goods are left out. Nothing is dropped for age.',
      read: reads,
      notices: rows
    };
    fs.writeFileSync(path.join(root, HISTORY), JSON.stringify(out, null, 1) + '\n');
    console.log('History: ' + rows.length + ' procurements, ' + from + ' to ' + to);
    return;
  }
  if (args.indexOf('--history-part') >= 0) {
    // node official.mjs --history-part --source fts --from 2021-01-01 --to 2021-12-31 --out part.json
    const source = arg('--source'), pFrom = arg('--from'), pTo = arg('--to');
    if (!SOURCES[source] || !pFrom || !pTo) throw new Error('--history-part needs --source fts|cf, --from and --to');
    const got = await readWindow(source, pFrom + 'T00:00:00', pTo + 'T23:59:59', {log: (line) => console.log(line), maxPages: 100000});
    const found = collect({[source]: got.releases}, today);
    const part = {source: SOURCES[source].name, from: pFrom, to: pTo, read: Object.assign({notices: found.stats[source].read, matched: found.stats[source].kept, left_out: found.stats[source].skipped}, {pages: got.pages, complete: got.complete, missed: (got.missed || []).length}), notices: mergeHistory([], found.notices)};
    fs.writeFileSync(arg('--out') || 'part.json', JSON.stringify(part) + '\n');
    console.log(SOURCES[source].name + ' ' + pFrom + ' to ' + pTo + ': ' + got.releases.length + ' read, ' + part.notices.length + ' kept, complete ' + got.complete + (got.missed ? ', missed ' + got.missed.length + ' month-types' + (got.unreachable ? ', not answering' : '') : ''));
    return;
  }
  // Start two days before the last pull, so nothing published late is missed. First run: 60 days.
  let from = arg('--from');
  if (!from) {
    const back = arg('--days') ? Number(arg('--days')) : stored && stored.fetched ? Math.min(60, Math.max(3, daysBetween(stored.fetched, today) + 2)) : 60;
    from = new Date(now.getTime() - back * 86400000).toISOString().slice(0, 10);
  }
  const fromStamp = from + 'T00:00:00', toStamp = now.toISOString().slice(0, 19);
  const bySource = {}, read_ = {};
  for (const source of Object.keys(SOURCES)) {
    const got = await readWindow(source, fromStamp, toStamp, {log: (line) => console.log(line)});
    bySource[source] = got.releases;
    read_[source] = {pages: got.pages, complete: got.complete};
    console.log(SOURCES[source].name + ': ' + got.releases.length + ' notices read in ' + got.pages + ' pages');
  }
  const found = collect(bySource, today);
  const notices = merge(stored && stored.notices, found.notices, today, reviewed.not_relevant);
  const out = {
    source: 'Find a Tender, Contracts Finder and Public Contracts Scotland, official open data (Open Government Licence v3.0)',
    fetched: today,
    window: {from: from, to: today},
    search: 'Every notice published in the window, kept when its title or description mentions: ' + TERMS.map((t) => t[0]).join(', ')
      + '. Regions: North East, North West, South West, West Midlands, Scotland, plus national buyers. Works, repairs and goods are left out. A match is a lead to review, not a confirmed contract.',
    read: Object.fromEntries(Object.keys(found.stats).map((k) => [SOURCES[k].name, Object.assign({notices: found.stats[k].read, matched: found.stats[k].kept, left_out: found.stats[k].skipped}, read_[k])])),
    notices: notices
  };
  console.log('Matched this run: ' + found.notices.length + '. On file after merge: ' + notices.length + '.');
  if (args.indexOf('--dry') >= 0) { console.log(JSON.stringify(out.read)); return; }
  fs.mkdirSync(path.dirname(path.join(root, OUT)), {recursive: true});
  fs.writeFileSync(path.join(root, OUT), JSON.stringify(out, null, 1) + '\n');
  // The archive takes this week's notices too, so it stays complete between backfills.
  const history = read('data/tenders/history.json', null);
  if (history) {
    const skip = new Set(list(reviewed.not_relevant).map(String));
    history.notices = tidyHistory(mergeHistory(history.notices, found.notices)).filter((n) => !skip.has(n.id) && !skip.has(n.ocid));
    if (!history.window.to || today > history.window.to) history.window.to = today;
    history.built = today;
    fs.writeFileSync(path.join(root, 'data/tenders/history.json'), JSON.stringify(history, null, 1) + '\n');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error); process.exit(1); });
}
