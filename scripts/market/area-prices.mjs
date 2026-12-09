// node scripts/market/area-prices.mjs <area-key> [--districts TS1-TS29] [--from 2021] [--to 2026-10-31]
// Refreshes the "prices" block of data/market/areas/<area-key>.json from HM Land Registry Price Paid Data.
// One CSV request per postcode district (ppd_data.csv?postcode=TS1). Standard sales only (category A).
// Districts are assigned to the council with the most sales; districts whose main council is not one of the
// area's councils are left out. Medians are by property type (D, S, T, F) and for all types.
// The latest twelve months end on the month of the newest registered sale; the prior twelve months are the year before.
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TYPES = ['D', 'S', 'T', 'F'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Land Registry CSV rows: id, price, date, postcode, type, new, tenure, paon, saon, street, locality, town, district, county, category, url.
export function parsePpd(text) {
  return String(text || '').trim().split('\n').filter(Boolean).map((l) => {
    const c = l.replace(/^"|"\r?$/g, '').split('","');
    return {price: Number(c[1]), date: c[2], postcode: c[3], type: c[4], council: c[13], category: c[14]};
  }).filter((r) => r.price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(r.date));
}

export function median(a) {
  if (!a.length) return null;
  const s = a.slice().sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

export function stats(rows) {
  const o = {n: rows.length, all: median(rows.map((r) => r.price))};
  TYPES.forEach((t) => { const x = rows.filter((r) => r.type === t).map((r) => r.price); o[t] = [x.length, median(x)]; });
  return o;
}

const titleCase = (s) => String(s).toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\bAnd\b/g, 'and').replace(/\bOn\b/g, 'on');

// Twelve-month windows ending with the newest sale's month.
export function windows(maxDate) {
  const y = +maxDate.slice(0, 4), m = +maxDate.slice(5, 7);
  const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  const start = new Date(Date.UTC(y - 1, m, 1)).toISOString().slice(0, 10);
  const pEnd = new Date(Date.UTC(y - 1, m, 0)).toISOString().slice(0, 10);
  const pStart = new Date(Date.UTC(y - 2, m, 1)).toISOString().slice(0, 10);
  return {latest: [start, end], prior: [pStart, pEnd]};
}

// byDistrict: {TS1: [rows...]}; councils: names as they appear in the area file.
export function aggregate(byDistrict, councils, opt = {}) {
  const want = new Set(councils.map((c) => c.toUpperCase()));
  const all = Object.values(byDistrict).flat().filter((r) => r.category === 'A');
  const maxDate = all.map((r) => r.date).sort().pop();
  const w = windows(maxDate);
  const inW = (r, win) => r.date >= win[0] && r.date <= win[1];
  const fromYear = opt.fromYear || +all.map((r) => r.date).sort()[0].slice(0, 4);
  const lastFull = +maxDate.slice(0, 4) - 1;
  const years = [];
  for (let y = fromYear; y <= lastFull; y++) years.push(y);
  const districts = [];
  Object.keys(byDistrict).sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).forEach((d) => {
    const A = byDistrict[d].filter((r) => r.category === 'A');
    const counts = {};
    A.forEach((r) => { counts[r.council] = (counts[r.council] || 0) + 1; });
    const ranked = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!ranked.length || !want.has(ranked[0][0])) return;
    const latest = stats(A.filter((r) => inW(r, w.latest))), prior = stats(A.filter((r) => inW(r, w.prior)));
    if (latest.n < 10 && prior.n < 10) return;
    const total = ranked.reduce((t, x) => t + x[1], 0);
    districts.push({district: d, council: titleCase(ranked[0][0]), council_share: Math.round(ranked[0][1] / total * 1000) / 1000,
      other_councils: ranked.slice(1).filter((x) => x[1] >= 10).map((x) => titleCase(x[0])), latest, prior});
  });
  const inArea = all.filter((r) => want.has(r.council));
  const label = 'Latest 12 months';
  const area = years.map((y) => ({year: y, ...stats(inArea.filter((r) => r.date.startsWith(String(y))))})).concat([{year: label, ...stats(inArea.filter((r) => inW(r, w.latest)))}]);
  const council = [];
  councils.forEach((c) => {
    const rows = inArea.filter((r) => r.council === c.toUpperCase());
    years.forEach((y) => council.push({council: c, year: y, ...stats(rows.filter((r) => r.date.startsWith(String(y))))}));
    council.push({council: c, year: label, ...stats(rows.filter((r) => inW(r, w.latest)))});
  });
  const fmt = (iso) => +iso.slice(8) + ' ' + MONTHS[+iso.slice(5, 7) - 1].slice(0, 3) + ' ' + iso.slice(0, 4);
  return {maxDate, windows: w, area_by_year: area, council_by_year: council, districts,
    latestLabel: fmt(w.latest[0]) + ' to ' + fmt(maxDate), priorLabel: fmt(w.prior[0]) + ' to ' + fmt(w.prior[1])};
}

async function main() {
  const key = process.argv[2];
  if (!key) { console.error('Usage: node scripts/market/area-prices.mjs <area-key> [--districts TS1-TS29] [--from 2021]'); process.exit(1); }
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const file = join(ROOT, 'data', 'market', 'areas', key + '.json');
  const area = JSON.parse(readFileSync(file, 'utf8'));
  const spec = arg('--districts') || area.districts_spec;
  if (!spec) throw new Error('Give --districts (e.g. TS1-TS29) or set districts_spec in the area file.');
  const m = /^([A-Z]+)(\d+)-\1?(\d+)$/.exec(spec);
  const list = m ? Array.from({length: +m[3] - +m[2] + 1}, (_, i) => m[1] + (+m[2] + i)) : spec.split(',');
  const from = +(arg('--from') || 2021);
  const byDistrict = {};
  for (const d of list) {
    const url = 'https://landregistry.data.gov.uk/app/ppd/ppd_data.csv?postcode=' + d + '&min_date=1+January+' + from + '&limit=all';
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status + ' ' + url);
    byDistrict[d] = parsePpd(await res.text());
    console.log(d, byDistrict[d].length);
  }
  const out = aggregate(byDistrict, area.councils.map((c) => c.name), {fromYear: from});
  const today = new Date().toISOString().slice(0, 10);
  area.sources.ppd = Object.assign({}, area.sources.ppd, {period: '1 Jan ' + from + ' to ' + out.latestLabel.split(' to ')[1] + ' (latest registered sale)', retrieved: today,
    query: 'https://landregistry.data.gov.uk/app/ppd/ppd_data.csv?postcode={district}&min_date=1+January+' + from + '&limit=all'});
  area.prices.area_by_year = {source: 'ppd', rows: out.area_by_year};
  area.prices.council_by_year = {source: 'ppd', rows: out.council_by_year};
  area.prices.districts = Object.assign({}, area.prices.districts, {source: 'ppd', latest: out.latestLabel, prior: out.priorLabel, rows: out.districts});
  area.updated = today;
  writeFileSync(file, JSON.stringify(area, null, 1) + '\n');
  console.log('Wrote', file, out.districts.length, 'districts, data to', out.maxDate);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
