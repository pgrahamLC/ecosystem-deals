/* Weekly pull of public tender and award notices from the two official UK services:

     Find a Tender      https://www.find-tender.service.gov.uk   (higher-value notices, all of the UK)
     Contracts Finder   https://www.contractsfinder.service.gov.uk (lower-value notices, mostly England)

   Both publish every notice as open data (OCDS release packages, Open Government Licence). Neither
   feed can be searched by keyword, so the job reads every notice published in the window and keeps
   the ones that are about housing people: temporary, emergency, supported or asylum accommodation,
   supported housing, leasing schemes and housing related support, in the regions we work in (North
   West, South West, West Midlands, Scotland) or from a national buyer.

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
  cf: {name: 'Contracts Finder', short: 'CF', api: 'https://www.contractsfinder.service.gov.uk/Published/Notices/OCDS/Search', from: 'publishedFrom', to: 'publishedTo'}
};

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
  ['accommodation based support', /\baccommodation[\s-]+based\s+support\b/]
];
// Works, repairs, vehicles, transport, food and goods are not housing supply, whatever words they use.
export const SKIP_CPV = ['03', '09', '14', '15', '16', '18', '30', '31', '32', '33', '34', '35', '37', '38', '39', '42', '43', '44', '45', '48', '50', '51', '60', '63', '64', '65', '71', '72', '90'];
export const SKIP_TITLE = /\b(?:repairs?|maintenance\s+(?:works|and\s+repairs?)|refurbishment|cleaning|furniture|furnishings?|white\s+goods|security\s+services|target\s+hardening|sanctuary\s+scheme|catering|laundry|removals?|storage|pest\s+control|scaffold\w*|asbestos|demolition|modular\s+(?:buildings?|units?)|cabins?|classrooms?|decant|software|insurance)\b/i;
export const NATIONAL = /\bhome\s+office\b|\bministry\s+of\s+justice\b|\bprison\s+and\s+probation\b|\bhmpps\b|\bhousing,\s+communities\b|\bhomes\s+england\b/i;

// Our four regions, by statistical region code (the old UK* and the newer TL* letters are the same places).
const REGION_NAME = {UKD: 'North West', UKK: 'South West', UKG: 'West Midlands', UKM: 'Scotland', UK: 'National'};
const NAME_TO_CODE = [[/north\s*west/i, 'UKD'], [/south\s*west/i, 'UKK'], [/west\s+midlands/i, 'UKG'], [/scotland|scottish/i, 'UKM']];
// Postcode areas, for notices that only give the buyer's address.
const POSTCODE = {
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

// One release from either service, in the shape the site reads. Returns null when it is not for us, with the reason.
export function normalise(release, source, today) {
  const tender = release.tender || {};
  const title = clean(tender.title);
  if (!title) return {skip: 'no title'};
  const matched = matchOf(textOf(release));
  if (!matched.length) return {skip: 'no keyword'};
  const kind = kindOf(release);
  if (kind === 'other') return {skip: 'not a tender or award'};
  const cpv = cpvOf(release);
  if (cpv.length && cpv.every((code) => SKIP_CPV.indexOf(code.slice(0, 2)) >= 0)) return {skip: 'works or goods'};
  if (SKIP_TITLE.test(title)) return {skip: 'works or goods'};
  const buyer = buyerOf(release) || {};
  let regions = regionsOf(release);
  if (NATIONAL.test(String(buyer.name || ''))) regions = ['UK'];
  if (!regions.length) return {skip: 'outside our regions'};
  const awards = list(release.awards).filter((a) => a && !/cancel|unsuccessful/i.test(String(a.status || '')));
  const suppliers = [...new Set(awards.flatMap((a) => list(a.suppliers).map((s) => clean(s && s.name))).filter(Boolean))];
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
  if (suppliers.length) out.suppliers = suppliers.slice(0, 8);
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

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// Every release a service published in the window, newest first, 100 at a time, following its "next" link.
// Contracts Finder stops handing out pages after about 1,900 notices, so when a run of pages ends the job asks
// again for everything up to the oldest notice it has, and stops only when that brings nothing new.
export async function readWindow(source, from, to, opts) {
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
  for (let round = 0; round < 200 && !complete; round++) {
    let url = s.api + '?limit=100&' + s.from + '=' + encodeURIComponent(from) + '&' + s.to + '=' + encodeURIComponent(upTo);
    let added = 0, oldest = null;
    while (url && pages < (o.maxPages || 3000)) {
      const body = await getPage(url);
      list(body.releases).forEach((r) => {
        const when = Date.parse(r.date);
        if (Number.isFinite(when) && (oldest == null || when < oldest)) oldest = when;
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
    upTo = new Date(oldest + 3600000).toISOString().slice(0, 19);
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
    source: 'Find a Tender and Contracts Finder, official open data (Open Government Licence v3.0)',
    fetched: today,
    window: {from: from, to: today},
    search: 'Every notice published in the window, kept when its title or description mentions: ' + TERMS.map((t) => t[0]).join(', ')
      + '. Regions: North West, South West, West Midlands, Scotland, plus national buyers. Works, repairs and goods are left out. A match is a lead to review, not a confirmed contract.',
    read: Object.fromEntries(Object.keys(found.stats).map((k) => [SOURCES[k].name, Object.assign({notices: found.stats[k].read, matched: found.stats[k].kept, left_out: found.stats[k].skipped}, read_[k])])),
    notices: notices
  };
  console.log('Matched this run: ' + found.notices.length + '. On file after merge: ' + notices.length + '.');
  if (args.indexOf('--dry') >= 0) { console.log(JSON.stringify(out.read)); return; }
  fs.mkdirSync(path.dirname(path.join(root, OUT)), {recursive: true});
  fs.writeFileSync(path.join(root, OUT), JSON.stringify(out, null, 1) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { console.error(error); process.exit(1); });
}
