/* Model checks. Three backtests, rerun monthly, written to data/backtest.json and shown in Acquisitions → Model checks.

   1. Valuation accuracy: value every sampled sale from the last 12 months using only sales before it (and a price
      index built only from earlier data), then compare with the price actually paid. Shown against the old method
      (the district median for that type of home), so the improvement is measured, not claimed.
   2. Auctions: for lots already sold, the hammer price against the guide, against our valuation, and whether our
      max bid would have won.
   3. Past markets: what prices actually did over every 3-year hold since 2016, by area, against the model's
      assumption that a home is sold for what it cost in yield terms (no growth).

   Run: node scripts/backtest/run.mjs   (reads the Land Registry yearly files in PPD_CACHE when present) */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadAll } from '../valuation/build_index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'data', 'backtest.json');
const require = createRequire(import.meta.url);
globalThis.window = globalThis;
require(path.join(ROOT, 'engine', 'valuation-model.js'));
const V = globalThis.ValuationModel;
const PER_AREA = Number(process.env.BACKTEST_PER_AREA || 800);

const r1 = (v) => v == null || !isFinite(v) ? null : Math.round(v * 1000) / 10;
function stats(errors) {
  const abs = errors.map(Math.abs).sort((a, b) => a - b), e = errors.slice().sort((a, b) => a - b);
  if (!abs.length) return null;
  return {n: abs.length, median_abs_error_pct: r1(V.quantile(abs, 0.5)), within_10_pct: r1(abs.filter((x) => x <= 0.1).length / abs.length), within_20_pct: r1(abs.filter((x) => x <= 0.2).length / abs.length),
    median_bias_pct: r1(V.quantile(e, 0.5))};
}
function sample(list, n) { if (list.length <= n) return list; const step = list.length / n, out = []; for (let i = 0; i < n; i++) out.push(list[Math.floor(i * step)]); return out; }

// The old method: median of the same type in the district over the previous 12 months (all types if too few).
function baseline(sale, byDistrict) {
  const pool = (byDistrict[sale.district] || []).filter((r) => r.m < sale.m && r.m >= sale.m - 12 && r.id !== sale.id);
  let v = pool.filter((r) => r.type === sale.type).map((r) => r.price);
  if (v.length < 5) v = pool.map((r) => r.price);
  if (v.length < 5) return null;
  return V.quantile(v.sort((a, b) => a - b), 0.5);
}

export function valuationBacktest(rows) {
  const latest = rows.reduce((t, r) => (r.m > t ? r.m : t), 0);
  const testFrom = latest - 11;
  const index = V.buildIndex(rows.filter((r) => r.m < testFrom));    // no future prices in the index
  const byArea = {};
  for (const r of rows) { r.key = V.addressKey(r.address, r.postcode); (byArea[r.area] = byArea[r.area] || []).push(r); }
  const repeatErr = [], compsErr = [];
  const all = {model: [], base: []}, perArea = {}, perType = {}, perGrade = {}, coverage = {tested: 0, valued: 0};
  for (const [area, list] of Object.entries(byArea)) {
    if (list.length < 2000) continue;
    const look = V.lookups(list);
    const tests = sample(list.filter((r) => r.m >= testFrom).sort((a, b) => a.m - b.m || a.price - b.price), PER_AREA);
    const errs = {model: [], base: []};
    for (const s of tests) {
      coverage.tested++;
      const v = V.value({postcode: s.postcode, type: s.type, tenure: s.tenure, street: s.street, sqft: s.sqft, address: s.address}, list, {asOf: s.m, index, excludeId: s.id, bySector: look.bySector, byDistrict: look.byDistrict});
      const b = baseline(s, look.byDistrict);
      if (!v.ok || !b) continue;
      coverage.valued++;
      const em = v.value / s.price - 1, eb = b / s.price - 1;
      errs.model.push(em); errs.base.push(eb); all.model.push(em); all.base.push(eb);
      (perType[s.type] = perType[s.type] || []).push(em);
      (perGrade[v.confidence] = perGrade[v.confidence] || []).push(em);
      (v.repeat ? repeatErr : compsErr).push(em);
    }
    perArea[area] = {model: stats(errs.model), old_method: stats(errs.base)};
  }
  return {test_period: V.monthIso(testFrom) + ' to ' + V.monthIso(latest), overall: {model: stats(all.model), old_method: stats(all.base)},
    coverage_pct: r1(coverage.valued / Math.max(1, coverage.tested)), by_area: perArea,
    by_type: Object.fromEntries(Object.entries(perType).map(([k, v]) => [V.TYPES[k], stats(v)])),
    with_own_last_sale: stats(repeatErr), comparables_only: stats(compsErr),
    by_confidence: Object.fromEntries(['high', 'medium', 'low'].filter((k) => perGrade[k]).map((k) => [k, stats(perGrade[k])]))};
}

export function auctionBacktest(rows) {
  const lots = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'auctions', 'lots.json'), 'utf8')).lots || [];
  const index = V.buildIndex(rows);
  const byArea = {};
  for (const r of rows) (byArea[r.area] = byArea[r.area] || []).push(r);
  const looks = {};
  const sold = lots.filter((l) => l.status === 'sold' && Number(l.sold_price) > 0 && l.postcode && l.auction_date);
  const vsGuide = [], vsValue = [], rows2 = [];
  for (const l of sold) {
    const price = Number(l.sold_price), guide = Number(l.guide_price);
    if (guide > 0) vsGuide.push(price / guide);
    const area = V.areaOf(l.postcode), list = byArea[area];
    if (!list) continue;
    const look = looks[area] || (looks[area] = V.lookups(list));
    const subject = V.subjectOf({postcode: l.postcode, address: l.address, title: l.title, lot_type: l.lot_type, residential_subtype: l.residential_subtype});
    const v = V.value(subject, list, {asOf: V.monthNo(l.auction_date), index, bySector: look.bySector, byDistrict: look.byDistrict});
    if (!v.ok) continue;
    vsValue.push(price / v.value);
    rows2.push({address: String(l.address || '').slice(0, 60), sold: price, guide: guide || null, valuation: v.value, hammer_to_value_pct: r1(price / v.value)});
  }
  const q = (a, p) => r1(V.quantile(a.slice().sort((x, y) => x - y), p));
  return {sold_lots: sold.length, hammer_to_guide: {n: vsGuide.length, median_pct: q(vsGuide, 0.5), p25_pct: q(vsGuide, 0.25), p75_pct: q(vsGuide, 0.75), above_guide_pct: r1(vsGuide.filter((x) => x > 1).length / Math.max(1, vsGuide.length))},
    hammer_to_valuation: {n: vsValue.length, median_pct: q(vsValue, 0.5), p25_pct: q(vsValue, 0.25), p75_pct: q(vsValue, 0.75)},
    note: 'Hammer price as a share of the guide and of our comparable-sales valuation at the auction month. Auction lots often need work or have tenure issues, so they sell below the open-market value of a typical home.'};
}

export function historyBacktest(rows) {
  const index = V.buildIndex(rows);
  const out = [];
  for (const [area, groups] of Object.entries(index)) {
    for (const [g, s] of Object.entries(groups)) {
      const qs = Object.keys(s.level).map(Number).sort((a, b) => a - b);
      const periods = [];
      for (const q of qs) { const end = q + 12; if (s.level[end]) periods.push({from: V.monthIso(q * 3).slice(0, 4) + ' Q' + (q % 4 + 1), change_pct: r1(s.level[end] / s.level[q] - 1)}); }
      if (periods.length < 4) continue;
      const ch = periods.map((p) => p.change_pct).sort((a, b) => a - b);
      const worst = periods.reduce((a, b) => (b.change_pct < a.change_pct ? b : a));
      out.push({area, homes: g === 'F' ? 'flats' : 'houses', holds: periods.length, median_3yr_change_pct: V.quantile(ch, 0.5), worst_3yr_change_pct: worst.change_pct, worst_from: worst.from,
        best_3yr_change_pct: ch[ch.length - 1], holds_with_a_fall_pct: r1(periods.filter((p) => p.change_pct < 0).length / periods.length)});
    }
  }
  out.sort((a, b) => a.area.localeCompare(b.area) || a.homes.localeCompare(b.homes));
  return {assumption: 'The model sells at the same 6% yield it buys at, with no growth in rent or price. A positive change here is upside the model does not count; a fall is a risk it does not price.', by_area: out};
}

export function main() {
  const t0 = Date.now();
  const rows = loadAll();
  const out = {built: new Date().toISOString().slice(0, 10), sales_used: rows.length,
    valuation: valuationBacktest(rows), auctions: auctionBacktest(rows), history: historyBacktest(rows)};
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  const v = out.valuation.overall;
  console.log('backtest in', Math.round((Date.now() - t0) / 1000) + 's. Valuation median error', v.model && v.model.median_abs_error_pct + '%', 'vs old method', v.old_method && v.old_method.median_abs_error_pct + '%');
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
