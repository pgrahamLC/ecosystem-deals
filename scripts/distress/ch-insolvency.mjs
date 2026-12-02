/* Weekly Companies House insolvency check for every company that owns property we track.

   Why Companies House and not The Gazette: the Gazette site answers automated requests with a bot
   challenge, and lender-appointed (LPA) receivers are filed at Companies House (RM01) but are not
   gazetted. Companies House is keyed by company number, so there is no name matching.

   For each company: the profile (status, insolvency history, overdue accounts) and its insolvency,
   liquidation and gazette filings. The output keeps only companies with something to report, in the
   same "YYYY-MM-DD CODE description | ..." form the site already reads, plus the events that are new
   since the last run.

   Run:  COMPANIES_HOUSE_API_KEY=... node scripts/distress/ch-insolvency.mjs [--limit N]
   Rate: Companies House allows 600 requests per 5 minutes. We stay under that. */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const API = 'https://api.company-information.service.gov.uk';
export const OUT = 'data/distress/insolvency.json';
const CATEGORIES = 'insolvency,liquidation,gazette';
const DISTRESS_STATUS = /^(liquidation|administration|receivership|voluntary-arrangement|insolvency-proceedings)$/;

export function noKey(n) { return String(n || '').trim().replace(/^0+/, '').toUpperCase(); }
export function chNumber(n) {
  const s = String(n || '').trim().toUpperCase();
  return /^\d+$/.test(s) ? s.padStart(8, '0') : s;
}
export function authHeader(key) { return 'Basic ' + Buffer.from(String(key) + ':').toString('base64'); }

// Companies House filing items -> the site's "date CODE description | ..." string, newest first.
export function formatFilings(items) {
  return (items || [])
    .filter((x) => x && x.date && x.type)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
    .map((x) => x.date + ' ' + x.type + ' ' + String(x.description || '').replace(/\s+/g, '-'))
    .join(' | ');
}

export function parseFilings(s) {
  return String(s || '').split(' | ').map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^(\d{4}-\d{2}-\d{2})\s+(\S+)\s*(.*)$/);
    return m ? { date: m[1], code: m[2], desc: m[3] } : null;
  }).filter(Boolean);
}

// Plain-English name for the codes that start or change an insolvency process.
const LABELS = [
  [/^RM01$/, 'Receiver appointed by a lender'],
  [/^RM02$/, 'Receiver stopped acting'],
  [/^AM01$|^2\.12B$/, 'Administrator appointed'],
  [/^AM02$/, 'Administration: statement of affairs'],
  [/^AM22$|^AM23$/, 'Administration ending'],
  [/^LIQ02$/, "Creditors' voluntary liquidation"],
  [/^LIQ01$/, 'Solvent liquidation (declaration of solvency)'],
  [/^600$/, 'Liquidator appointed'],
  [/^COCOMP$|^WU0[1-4]$/, 'Court winding-up order'],
  [/^WU0[5-9]$|^WU1\d$/, 'Compulsory liquidation progress'],
  [/^CVA1$/, 'Company voluntary arrangement approved'],
  [/^GAZ1$/, 'Strike-off notice'],
  [/^GAZ2$/, 'Dissolved'],
  [/^DISS40$/, 'Strike-off stopped']
];
export function labelOf(code) {
  const hit = LABELS.find(([re]) => re.test(code));
  return hit ? hit[1] : code;
}
// Events that should make someone look today. Progress reports and closures are not news.
export const ALERT = /^(RM01|AM01|2\.12B|LIQ02|600|COCOMP|WU0[1-4]|CVA1|GAZ1)$/;

export function summarise(profile, filingItems) {
  const p = profile || {};
  const filings = formatFilings(filingItems);
  return {
    name: p.company_name || '',
    status: p.company_status || '',
    insolvencyHistory: !!p.has_insolvency_history,
    accountsOverdue: !!(p.accounts && p.accounts.overdue),
    accountsDue: (p.accounts && p.accounts.next_due) || '',
    confirmationOverdue: !!(p.confirmation_statement && p.confirmation_statement.overdue),
    filings
  };
}

export function worthKeeping(rec) {
  return !!(rec && (rec.filings || rec.insolvencyHistory || rec.accountsOverdue || rec.confirmationOverdue
    || (rec.status && rec.status !== 'active')));
}

// New since the last run. On the first run, anything dated within `firstRunDays` of today.
export function newEvents(prev, next, today, firstRunDays) {
  const out = [];
  const cutoff = firstRunDays ? new Date(Date.parse(today) - firstRunDays * 864e5).toISOString().slice(0, 10) : '';
  for (const [no, rec] of Object.entries(next || {})) {
    const before = new Set(parseFilings(prev && prev[no] && prev[no].filings).map((f) => f.date + ' ' + f.code));
    for (const f of parseFilings(rec.filings)) {
      if (!ALERT.test(f.code)) continue;
      if (prev ? before.has(f.date + ' ' + f.code) : f.date < cutoff) continue;
      out.push({ company_no: no, name: rec.name, date: f.date, code: f.code, event: labelOf(f.code),
        link: 'https://find-and-update.company-information.service.gov.uk/company/' + chNumber(no) + '/filing-history' });
    }
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// GET with the rate limit and one retry on 429 / 5xx. Returns parsed JSON, null on 404.
export function makeClient({ key, fetchImpl, gapMs = 520, wait = sleep }) {
  let last = 0;
  const f = fetchImpl || globalThis.fetch;
  return async function get(pathname) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const gap = last + gapMs - Date.now();
      if (gap > 0) await wait(gap);
      last = Date.now();
      const r = await f(API + pathname, { headers: { Authorization: authHeader(key), Accept: 'application/json' } });
      if (r.status === 404) return null;
      if (r.status === 401 || r.status === 400) throw new Error('Companies House refused the API key (' + r.status + ').');
      if (r.status === 429 || r.status >= 500) { await wait(attempt === 0 ? 60000 : 120000); continue; }
      if (!r.ok) throw new Error('Companies House ' + r.status + ' for ' + pathname);
      return r.json();
    }
    throw new Error('Companies House kept refusing ' + pathname);
  };
}

// Who is handling it: the insolvency practitioners and receivers Companies House lists on each live case.
// These are the people who decide sales of the company's property, so they are introducers for us. Kept as they
// appear on the public register (name, role, office address, appointed date); no phone or email is stored.
export function practitionersOf(insolvency) {
  const out = [];
  for (const c of (insolvency && insolvency.cases) || []) {
    for (const p of c.practitioners || []) {
      if (!p || p.ceased_on) continue;
      const a = p.address || {};
      const office = [a.address_line_1, a.address_line_2, a.locality, a.postal_code].filter(Boolean).join(', ');
      out.push({ name: String(p.name || '').trim(), role: String(p.role || '').replace(/-/g, ' '), appointed: p.appointed_on || '', office,
        postcode: String(a.postal_code || '').toUpperCase(), case_type: String(c.type || '').replace(/-/g, ' ') });
    }
  }
  return out;
}
// Practitioners grouped by office, with the property-owning companies each is handling.
export function introducers(companies) {
  const by = {};
  for (const [no, rec] of Object.entries(companies || {})) {
    for (const p of rec.practitioners || []) {
      const key = (p.postcode || p.office || p.name).toUpperCase();
      const o = by[key] || (by[key] = { office: p.office, postcode: p.postcode, practitioners: [], roles: [], companies: [] });
      if (p.name && !o.practitioners.includes(p.name)) o.practitioners.push(p.name);
      if (p.role && !o.roles.includes(p.role)) o.roles.push(p.role);
      if (!o.companies.some((c) => c.company_no === no)) o.companies.push({ company_no: no, name: rec.name, status: rec.status, appointed: p.appointed });
    }
  }
  return Object.values(by).sort((a, b) => b.companies.length - a.companies.length || String(a.office).localeCompare(String(b.office)));
}

export async function check(get, no) {
  const n = chNumber(no);
  const profile = await get('/company/' + encodeURIComponent(n));
  if (!profile) return { missing: true };
  const items = [];
  for (let start = 0; start < 300; start += 100) {
    const page = await get('/company/' + encodeURIComponent(n) + '/filing-history?category=' + CATEGORIES + '&items_per_page=100&start_index=' + start);
    const got = (page && page.items) || [];
    items.push(...got);
    if (got.length < 100) break;
  }
  const rec = summarise(profile, items);
  // Live cases only: one more request, for companies in a process or with insolvency history.
  if (DISTRESS_STATUS.test(rec.status) || rec.insolvencyHistory) {
    const ins = await get('/company/' + encodeURIComponent(n) + '/insolvency');
    const people = practitionersOf(ins);
    if (people.length) rec.practitioners = people;
  }
  return rec;
}

export async function run({ get, companies, prev, today, log = () => {} }) {
  // A placeholder file (before the first run) counts as no previous run.
  const prevCompanies = prev && prev.companies && !prev.placeholder ? prev.companies : null;
  const kept = {};
  let checked = 0, missing = 0, failed = 0;
  for (const no of companies) {
    try {
      const rec = await check(get, no);
      checked++;
      if (rec.missing) { missing++; continue; }
      if (worthKeeping(rec)) kept[noKey(no)] = rec;
    } catch (e) {
      if (/refused the API key/.test(e.message)) throw e;
      failed++;
      // Keep last week's record rather than lose it on a transient error.
      if (prevCompanies && prevCompanies[noKey(no)]) kept[noKey(no)] = prevCompanies[noKey(no)];
    }
    if (checked % 250 === 0) log(checked + ' / ' + companies.length + ' checked');
  }
  const events = newEvents(prevCompanies, kept, today, 30);
  const live = Object.values(kept).filter((r) => DISTRESS_STATUS.test(r.status)).length;
  return {
    updated: today,
    source: 'Companies House public data API: company profile and insolvency, liquidation and gazette filings',
    note: 'Checked weekly for every company that owns property we track. Only companies with an insolvency or strike-off filing, a non-active status or overdue filings are listed.',
    totals: { companies: companies.length, checked, missing, failed, listed: Object.keys(kept).length, inInsolvency: live, newEvents: events.length },
    newEvents: events,
    introducers: introducers(kept),
    companies: kept
  };
}

// Company numbers: every owner in the shared database plus the watchlist file.
export async function companyList(root, fetchImpl) {
  const set = new Map();
  const add = (n) => { const k = noKey(n); if (k && /^[A-Z0-9]{1,8}$/.test(k)) set.set(k, chNumber(n)); };
  try {
    const pre = JSON.parse(fs.readFileSync(path.join(root, 'pre_distress.json'), 'utf8'));
    Object.keys(pre.owners || {}).forEach(add);
    (pre.sites || []).forEach((s) => add(s.co));
  } catch (e) { /* optional */ }
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const url = (html.match(/SUPA_URL='([^']+)'/) || [])[1];
  const anon = (html.match(/SUPA_KEY='([^']+)'/) || [])[1];
  if (url && anon) {
    const f = fetchImpl || globalThis.fetch;
    try {
    for (let from = 0; ; from += 1000) {
      const r = await f(url + '/rest/v1/owners?select=company_no&company_no=not.is.null&order=owner_key', {
        headers: { apikey: anon, Authorization: 'Bearer ' + anon, Range: from + '-' + (from + 999) } });
      if (!r.ok) break;
      const rows = await r.json();
      rows.forEach((x) => add(x.company_no));
      if (rows.length < 1000) break;
    }
    } catch (e) { console.log('Owner database not reachable (' + e.message + '). Using the watchlist file only.'); }
  }
  return [...set.values()].sort();
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
  const key = process.env.COMPANIES_HOUSE_API_KEY;
  if (!key) { console.log('COMPANIES_HOUSE_API_KEY is not set. Nothing checked.'); return; }
  const limitArg = process.argv.indexOf('--limit');
  const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : 0;
  const outFile = path.join(root, OUT);
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch (e) { prev = null; }
  let companies = await companyList(root);
  if (limit) companies = companies.slice(0, limit);
  console.log('Checking ' + companies.length + ' companies at Companies House');
  const get = makeClient({ key });
  const today = new Date().toISOString().slice(0, 10);
  const out = await run({ get, companies, prev: limit ? null : prev, today, log: console.log });
  if (limit) { console.log(JSON.stringify(out.totals), out.newEvents.slice(0, 10)); return; }
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out, null, 1) + '\n');
  console.log('Wrote ' + OUT + ': ' + JSON.stringify(out.totals));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
