// node scripts/market/rates.mjs [saved.csv]
// Reads Bank Rate, SONIA and gilt yields from the Bank of England's public statistics database and writes
// data/market/rates.json: the latest value of each, and month averages back to 2006 for the long view.
// No key is needed. The gilt figures are the Bank's nominal zero-coupon yields at 5, 10 and 20 years.
import {writeFileSync, mkdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

export const SERIES = [
  {code: 'IUDBEDR', key: 'bank_rate', name: 'Bank Rate'},
  {code: 'IUDSOIA', key: 'sonia', name: 'SONIA'},
  {code: 'IUDSNZC', key: 'gilt_5y', name: '5-year gilt yield'},
  {code: 'IUDMNZC', key: 'gilt_10y', name: '10-year gilt yield'},
  {code: 'IUDLNZC', key: 'gilt_20y', name: '20-year gilt yield'}
];
const MON = {Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'};
const round = (n, dp) => Math.round(n * 10 ** dp) / 10 ** dp;

// "03 Jan 2006" -> "2006-01-03"; anything else -> null.
export function isoDay(text) {
  const m = /^(\d{2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(String(text || '').trim());
  return m && MON[m[2]] ? m[3] + '-' + MON[m[2]] + '-' + m[1] : null;
}

// The Bank's CSV: a header row of series codes, then one row a day. A blank cell means no figure that day.
export function parseCsv(csv) {
  const lines = String(csv || '').split(/\r?\n/).filter((l) => l.trim());
  const head = (lines.shift() || '').split(',').map((s) => s.trim());
  if (head[0] !== 'DATE') throw new Error('Unexpected reply from the Bank of England: no DATE column');
  const rows = [];
  for (const line of lines) {
    const cells = line.split(',');
    const day = isoDay(cells[0]);
    if (!day) continue;
    const row = {day};
    head.forEach((code, i) => {
      if (!i) return;
      const v = cells[i] == null || cells[i].trim() === '' ? null : Number(cells[i]);
      row[code] = Number.isFinite(v) ? v : null;
    });
    rows.push(row);
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day));
}

// Latest figure, the figure a year earlier, month averages and the 10-year range for one series.
export function summarise(rows, code) {
  const have = rows.filter((r) => r[code] != null);
  if (!have.length) return null;
  const last = have[have.length - 1];
  const yearAgoDay = (Number(last.day.slice(0, 4)) - 1) + last.day.slice(4);
  const before = have.filter((r) => r.day <= yearAgoDay);
  const months = new Map();
  for (const r of have) {
    const k = r.day.slice(0, 7);
    const m = months.get(k) || {sum: 0, n: 0};
    m.sum += r[code]; m.n += 1; months.set(k, m);
  }
  const monthly = [...months].map(([month, m]) => [month, round(m.sum / m.n, 3)]);
  const tenYearDay = (Number(last.day.slice(0, 4)) - 10) + last.day.slice(4);
  const decade = have.filter((r) => r.day > tenYearDay).map((r) => r[code]);
  return {
    latest: round(last[code], 3), latest_day: last.day,
    year_ago: before.length ? round(before[before.length - 1][code], 3) : null,
    year_ago_day: before.length ? before[before.length - 1].day : null,
    ten_year: {average: round(decade.reduce((a, b) => a + b, 0) / decade.length, 3), low: round(Math.min(...decade), 3), high: round(Math.max(...decade), 3), from: have.find((r) => r.day > tenYearDay).day},
    monthly
  };
}

export function build(csv, today) {
  const rows = parseCsv(csv);
  const series = {};
  for (const s of SERIES) {
    const sum = summarise(rows, s.code);
    if (!sum) throw new Error('No figures for ' + s.name + ' (' + s.code + ')');
    series[s.key] = Object.assign({name: s.name, code: s.code, unit: '% a year'}, sum);
  }
  return {
    source: 'Bank of England Statistical Interactive Database',
    source_url: 'https://www.bankofengland.co.uk/boeapps/database/',
    licence: 'Bank of England data, reused under its terms for public statistics',
    note: 'Gilt figures are nominal zero-coupon yields from the Bank\'s yield curve. Month figures are the average of the days published in that month.',
    fetched: today,
    series
  };
}

export function url(today) {
  const [y, m, d] = today.split('-');
  const mon = Object.keys(MON).find((k) => MON[k] === m);
  return 'https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?csv.x=yes&Datefrom=01/Jan/2006&Dateto=' + d + '/' + mon + '/' + y
    + '&SeriesCodes=' + SERIES.map((s) => s.code).join(',') + '&CSVF=TN&UsingCodes=Y&VPD=Y&VFD=N';
}

async function main() {
  const today = new Date().toISOString().slice(0, 10);
  // A saved copy of the Bank's CSV can be given as the first argument, for machines that cannot reach the Bank.
  let csv;
  if (process.argv[2]) csv = readFileSync(process.argv[2], 'utf8');
  else {
    const res = await fetch(url(today), {headers: {'User-Agent': 'Mozilla/5.0 (compatible; rates-reader)'}});
    if (!res.ok) throw new Error('Bank of England replied ' + res.status);
    csv = await res.text();
  }
  const out = build(csv, today);
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'market');
  mkdirSync(dir, {recursive: true});
  writeFileSync(join(dir, 'rates.json'), JSON.stringify(out) + '\n');
  for (const s of SERIES) console.log(s.name + ': ' + out.series[s.key].latest + '% on ' + out.series[s.key].latest_day);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
