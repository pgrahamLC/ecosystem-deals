/* Builds the files the property-level valuation reads in the browser, from the Land Registry sales in comps/.

   data/valuation/hpi.json          price index by postcode area and flats/houses (from every sale since 2016)
   data/valuation/index-<AREA>.json the last five years of sales for one postcode area (M, BS, L, ...), compact rows:
                                    [month number, price, type 0-3 (D S T F), sector #, tenure (1 freehold, 2 leasehold), street #, sq ft,
                                     postcode #, home key (a number from the postcode and house number, for repeat sales)]
   Floor areas come from comps/ppsqft.json where a sale was matched to an energy certificate.

   Run: node scripts/valuation/build_index.mjs   (the monthly Land Registry job runs it after the refresh) */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'data', 'valuation');
const require = createRequire(import.meta.url);
require(path.join(ROOT, 'engine', 'valuation-model.js'));
const V = globalThis.ValuationModel;
const KEEP_MONTHS = 60;
// Every postcode area we see properties in (England and Wales; Scotland is not in Price Paid).
export const AREAS = ['M', 'BL', 'OL', 'WN', 'SK', 'WA', 'L', 'CH', 'CW', 'PR', 'B', 'WS', 'WV', 'DY', 'CV', 'BS', 'BA', 'GL'];
const CACHE = process.env.PPD_CACHE || '/tmp/ppd-cache';
const TYPES = 'DSTF';

export function readSales(file, sqftById) {
  const text = fs.readFileSync(file, 'utf8');
  const lines = text.split('\n');
  const head = lines.shift().split(',');
  const col = Object.fromEntries(head.map((h, i) => [h.trim(), i]));
  const rows = [];
  for (const line of lines) {
    if (!line) continue;
    const c = line.split(',');          // the sales files hold no quoted commas in these columns
    const price = Number(c[col.price]);
    const pc = String(c[col.postcode] || '').toUpperCase().trim();
    const m = V.monthNo(c[col.date]);
    const type = c[col.type];
    if (!(price >= 10000 && price <= 5000000) || !pc || m == null || TYPES.indexOf(type) < 0) continue;
    const id = c[col.id];
    const sq = sqftById && sqftById[id];
    rows.push({id, m, price, type, tenure: c[col.tenure] === 'freehold' ? 'F' : c[col.tenure] === 'leasehold' ? 'L' : '',
      sector: c[col.sector] || V.sectorOf(pc), district: V.districtOf(pc), area: V.areaOf(pc), street: String(c[col.street] || '').toUpperCase().trim(),
      sqft: sq && sq.floor_area_sqft > 0 ? Math.round(sq.floor_area_sqft) : null,
      address: [c[col.saon], c[col.paon], c[col.street]].filter(Boolean).join(' ').toUpperCase(), postcode: pc});
  }
  return rows;
}

// One yearly Price Paid file (the raw Land Registry download, quoted CSV), filtered to our postcode areas.
export function readPpd(file, sqftById, areas) {
  const want = new Set(areas || AREAS), rows = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line) continue;
    const c = line.slice(1, -1).split('","');
    if (c.length < 15 || c[14] !== 'A' || c[5] === 'Y' || TYPES.indexOf(c[4]) < 0) continue;     // standard sales of existing homes
    const pc = String(c[3] || '').toUpperCase().trim(), area = V.areaOf(pc);
    if (!want.has(area)) continue;
    const price = Number(c[1]), m = V.monthNo(c[2]);
    if (!(price >= 10000 && price <= 5000000) || m == null) continue;
    const id = c[0].replace(/[{}]/g, ''), sq = sqftById && sqftById[id];
    rows.push({id, m, price, type: c[4], tenure: c[6] === 'F' ? 'F' : c[6] === 'L' ? 'L' : '', sector: V.sectorOf(pc), district: V.districtOf(pc), area,
      street: String(c[9] || '').toUpperCase().trim(), sqft: sq && sq.floor_area_sqft > 0 ? Math.round(sq.floor_area_sqft) : null,
      address: [c[8], c[7], c[9]].filter(Boolean).join(' ').toUpperCase(), postcode: pc});
  }
  return rows;
}

// The raw yearly files when they are in the cache (all our postcode areas), otherwise the comps/ files (six markets).
export function loadAll() {
  let sqft = {};
  try { sqft = JSON.parse(fs.readFileSync(path.join(ROOT, 'comps', 'ppsqft.json'), 'utf8')).matches || {}; } catch (err) { sqft = {}; }
  const seen = new Set(), rows = [];
  const yearly = fs.existsSync(CACHE) ? fs.readdirSync(CACHE).filter((f) => /^pp-\d{4}\.csv$/.test(f)).sort() : [];
  for (const f of yearly) for (const r of readPpd(path.join(CACHE, f), sqft)) { if (!seen.has(r.id)) { seen.add(r.id); rows.push(r); } }
  const files = fs.readdirSync(path.join(ROOT, 'comps')).filter((f) => /^sales_.*\.csv$/.test(f));
  for (const f of files) for (const r of readSales(path.join(ROOT, 'comps', f), sqft)) { if (!seen.has(r.id)) { seen.add(r.id); rows.push(r); } }
  return rows;
}

export function main() {
  const rows = loadAll();
  const latest = rows.reduce((t, r) => (r.m > t ? r.m : t), 0);
  const index = V.buildIndex(rows);
  fs.mkdirSync(OUT, {recursive: true});
  fs.writeFileSync(path.join(OUT, 'hpi.json'), JSON.stringify({built: new Date().toISOString().slice(0, 10), latest: V.monthIso(latest),
    method: 'Median price by quarter for each postcode area, flats and houses separately, smoothed over three quarters. From HM Land Registry Price Paid standard sales.', index}) + '\n');
  const byArea = {};
  for (const r of rows) if (r.m > latest - KEEP_MONTHS) (byArea[r.area] = byArea[r.area] || []).push(r);
  const summary = {};
  for (const [area, list] of Object.entries(byArea)) {
    if (list.length < 200) continue;          // a stray postcode, not a market we cover
    list.sort((a, b) => a.m - b.m);
    const sectors = [...new Set(list.map((r) => r.sector))].sort(), streets = [...new Set(list.map((r) => r.street))].sort();
    const postcodes = [...new Set(list.map((r) => r.postcode))].sort();
    const si = new Map(sectors.map((s, i) => [s, i])), ti = new Map(streets.map((s, i) => [s, i])), pi = new Map(postcodes.map((s, i) => [s, i]));
    const compact = list.map((r) => [r.m, r.price, TYPES.indexOf(r.type), si.get(r.sector), r.tenure === 'F' ? 1 : r.tenure === 'L' ? 2 : 0, ti.get(r.street), r.sqft || 0, pi.get(r.postcode), V.addressKey(r.address, r.postcode) || 0]);
    const file = path.join(OUT, 'index-' + area + '.json');
    fs.writeFileSync(file, JSON.stringify({area, from: V.monthIso(latest - KEEP_MONTHS + 1), to: V.monthIso(latest), sectors, streets, postcodes, rows: compact}));
    summary[area] = {sales: list.length, kb: Math.round(fs.statSync(file).size / 1024)};
  }
  fs.writeFileSync(path.join(OUT, 'areas.json'), JSON.stringify({built: new Date().toISOString().slice(0, 10), latest: V.monthIso(latest), areas: summary}, null, 1) + '\n');
  console.log('valuation index:', rows.length, 'sales read;', JSON.stringify(summary));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
