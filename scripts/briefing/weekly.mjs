/* Weekly briefing: an agent that runs on a schedule, not on request.

   Every Monday it runs the same underwriting engine as the site on the week's data, works out what is worth
   acting on and what changed since last week, and writes data/briefing.json. The Acquisitions Start page shows it.

   - The facts are always computed here, from the engine. They do not depend on the AI.
   - With ANTHROPIC_API_KEY set (a GitHub secret), Claude writes the headline, the points and the one action
     from those facts only. Without it, a plain facts-only version is written instead.

   Run:  node scripts/briefing/weekly.mjs            (ANTHROPIC_API_KEY optional)
         node scripts/briefing/weekly.mjs --dry      (print, do not write) */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OUT = path.join(ROOT, 'data', 'briefing.json');
export const MODEL = 'claude-opus-5-5';
const require = createRequire(import.meta.url);

function read(rel, fallback) {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')); } catch (err) { if (fallback !== undefined) return fallback; throw err; }
}
function loadEngine() {
  globalThis.window = globalThis;
  ['assets/purchase-tax.js', 'assets/quick-model.js', 'assets/gates-model.js', 'assets/rent-gap.js', 'plan2/match-model.js', 'engine/engine-model.js']
    .forEach((f) => require(path.join(ROOT, f)));
  return globalThis.EngineModel;
}
const k = (v) => v == null || !isFinite(v) ? null : Math.round(v);
const pct = (v) => v == null || !isFinite(v) ? null : Math.round(v * 1000) / 10;

// ---------- facts ----------
export function facts(opts) {
  const E = opts.E, today = opts.today;
  let frameworks = read('frameworks.json');
  frameworks = E.applyCoverage(frameworks, read('data/contract-coverage.json', null));
  const lots = read('data/auctions/lots.json');
  const gates = read('data/market-entry/gates.json'), rents = read('data/rent-scenarios.json'), prices = read('prices.json');
  const data = {frameworks, partners: read('partners.json'), presence: read('presence.json', null), offers: read('provider_offers.json', []), lots, blocks: read('blocks_for_sale.json', {listings: []}), gates, rents, prices};
  const R = E.build(data, {skipCeiling: true, today});
  const ctx = {gates, rents, prices, assumptions: {}};
  const ok = R.sites.filter((s) => s.uw.ok && s.contracts.length);
  ok.forEach((s) => E.addCeiling(s.uw, ctx, {}));
  const passes = (u) => u.verdict.key === 'clear' || u.verdict.key === 'pass';
  // The same gate as Ask Deals: a property is put forward only when every figure behind its max bid is checked.
  const notReady = (s) => {
    const u = s.uw, out = [];
    if (s.site.channel === 'auction' && s.site.checked === false) out.push('figures not checked on the auctioneer\'s page');
    if (u.priceFlag) out.push('guide far below local sold prices');
    if (u.mix && u.mix.assumed) out.push('bedrooms guessed');
    if (u.noMedian) out.push('no sold prices to compare');
    if (u.ceiling != null && u.ceiling > 2 * u.price) out.push('max bid over twice the guide');
    return out;
  };
  const row = (s, sim) => {
    const u = s.uw, out = {id: s.site.id, address: s.site.address.split(',').slice(0, 2).join(','), town: s.site.town || s.site.city, guide: k(u.price), max_bid: k(u.ceiling),
      yield_on_cost_pct: pct(u.netYield), contract: s.contracts[0] ? s.contracts[0].req.name : null, auction_date: s.site.date || null, listing: s.site.url || null,
      why_check: notReady(s).join('; ') || null};
    if (sim) { const r = E.simulate(u, ctx, {}, {}); out.passes_in_pct = r ? Math.round(r.passRate * 100) : null; }
    return out;
  };
  const clean = ok.filter((s) => passes(s.uw) && !notReady(s).length).sort((a, b) => (b.uw.headroom || 0) - (a.uw.headroom || 0));
  const check = ok.filter((s) => passes(s.uw) && notReady(s).length).sort((a, b) => (b.uw.netYield || 0) - (a.uw.netYield || 0));
  const lower = ok.filter((s) => s.uw.verdict.key === 'fail' && s.uw.ceiling != null && s.uw.ceiling >= s.uw.price * 0.8 && !notReady(s).length).sort((a, b) => (b.uw.ceiling / b.uw.price) - (a.uw.ceiling / a.uw.price));
  const before = new Set((opts.previous && opts.previous.seen && opts.previous.seen.shortlist) || []);
  const shortlist = clean.concat(check, lower);
  const newOnes = opts.previous ? shortlist.filter((s) => !before.has(s.site.id)) : [];
  const fc = E.forecast(R, read('data/tenders/bip.json', null));
  // The weekly pull from Find a Tender and Contracts Finder: keyword matches not yet reviewed, and awards of notices we watch.
  const off = E.officialNew ? E.officialNew(R, read('data/tenders/bip.json', null), read('data/tenders/official.json', null)) : null;
  const notice = (n) => ({title: n.title, buyer: n.buyer, closes: n.deadline || null, value: n.value || null, won_by: n.suppliers ? n.suppliers.slice(0, 3) : undefined});
  // BiP Tracker and the official notices as one book, for the tender figures.
  const book = E.tenderBook ? E.tenderBook(R, read('data/tenders/bip.json', null), read('data/tenders/official.json', null)) : null;
  const by = (key) => (fc.find((b) => b.key === key) || {rows: []}).rows;
  const contract = (r) => ({name: r.contract.req.name, buyer: r.contract.req.buyer, when: r.label, closes: r.contract.stage.deadline || null, days_left: r.contract.daysLeft});
  const closing = by('now').filter((r) => r.contract.daysLeft != null && r.contract.daysLeft >= 0 && r.contract.daysLeft <= 45).sort((a, b) => a.contract.daysLeft - b.contract.daysLeft);
  const ins = read('data/distress/insolvency.json', {});
  // Auction coverage: houses that failed or returned nothing in our areas on the last collection.
  const cov = read('data/auctions/coverage.json', {sources: []});
  // Placeholders for businesses that closed or could not be identified are not coverage gaps.
  const quiet = (cov.sources || []).filter((x) => !/ceased|no distinct|not verified|unresolved/i.test(String(x.reason || '') + ' ' + String(x.name || '')))
    .filter((x) => x.status === 'failed' || (x.status === 'live' && !x.lot_count));
  return {
    today,
    data_dates: {auction_lots: String(lots.updated_at || '').slice(0, 10), sold_prices: prices.window ? prices.window.to : prices.updated, tenders: (read('data/tenders/bip.json', {}) || {}).fetched || null,
      insolvency_check: ins.placeholder ? 'not running yet (needs the Companies House key)' : ins.updated || null},
    buy: {underwritten: ok.length, pass_clean: clean.length, clear_but_check_price: check.length, pass_at_lower_bid: lower.length,
      top_pass: clean.slice(0, 3).map((s) => row(s, true)), top_check: check.slice(0, 3).map((s) => row(s, true)), top_lower: lower.slice(0, 3).map((s) => row(s, true)),
      new_on_shortlist_since_last_week: opts.previous ? newOnes.slice(0, 5).map((s) => row(s, false)) : 'first briefing'},
    contracts: {closing_within_45_days: closing.slice(0, 6).map(contract), opening_next_6_months: by('soon').slice(0, 6).map(contract), new_tenders_not_on_file: E.bipNew ? E.bipNew(R, read('data/tenders/bip.json', null)).length : 0,
      official_notices_to_review: off && off.checked ? {checked: off.checked, count: off.tenders.length, closing_first: off.tenders.filter((n) => n.kind === 'open').slice(0, 3).map(notice),
        awards_of_notices_we_watched: off.awards.filter((n) => n.watched).slice(0, 3).map(notice)} : 'not pulled yet',
      tender_market: book && book.rows.length ? {open_for_bids: book.stats.open, open_stated_value: book.stats.open_value, closing_within_30_days: book.stats.closing_30_days, next_deadline: book.stats.next_deadline,
        before_the_tender: book.stats.pre_market, awards_last_four_months: book.stats.awards, typical_term_years: book.stats.median_term_years, most_awards: book.stats.winners.slice(0, 3).map((w) => ({supplier: w.name, awards: w.awards, value: w.value || null})),
        what_it_says: book.stats.takeaways.slice(0, 5)} : 'not pulled yet'},
    distress: {new_insolvency_events: (ins.newEvents || []).slice(0, 6), companies_in_insolvency: ins.totals || null},
    auction_coverage: {houses_read: (cov.sources || []).filter((x) => x.status === 'live').length, blocked_or_failed: quiet.filter((x) => x.status === 'failed').map((x) => x.name),
      no_lots_in_our_areas: quiet.filter((x) => x.status === 'live').map((x) => x.name)},
    seen: {shortlist: shortlist.map((s) => s.site.id)}
  };
}

// ---------- writing ----------
export function plain(f) {
  const b = f.buy, c = f.contracts;
  const head = (b.pass_clean ? b.pass_clean + ' propert' + (b.pass_clean === 1 ? 'y is' : 'ies are') + ' ready to recommend' : 'Nothing is ready to recommend yet')
    + '; ' + b.clear_but_check_price + ' look good on paper but have figures still to check' + (b.pass_at_lower_bid ? ', ' + b.pass_at_lower_bid + ' would work at a lower bid' : '') + '.';
  const points = [];
  // Only a property whose figures are all checked is a lead. An unchecked one is named only as something to check.
  const best = b.top_pass[0] || b.top_lower[0];
  const toCheck = b.top_check[0];
  if (best) points.push((b.top_pass[0] ? 'Strongest lead: ' : 'Best at a lower bid: ') + best.address + ', ' + best.town + ', guide £' + (best.guide || 0).toLocaleString('en-GB') + ', most to pay £' + (best.max_bid || 0).toLocaleString('en-GB') + (best.passes_in_pct != null ? ', passes in ' + best.passes_in_pct + '% of simulations' : '') + '.');
  if (toCheck) points.push('Worth checking, not yet a lead: ' + toCheck.address + ', ' + toCheck.town + ' (guide £' + (toCheck.guide || 0).toLocaleString('en-GB') + '). Check first: ' + (toCheck.why_check || 'the figures') + '.');
  if (Array.isArray(b.new_on_shortlist_since_last_week) && b.new_on_shortlist_since_last_week.length) points.push(b.new_on_shortlist_since_last_week.length + ' new on the shortlist since last week.');
  if (c.closing_within_45_days.length) points.push(c.closing_within_45_days.length + ' contract' + (c.closing_within_45_days.length === 1 ? '' : 's') + ' close within 45 days, first: ' + c.closing_within_45_days[0].name + ' (' + c.closing_within_45_days[0].when + ').');
  if (c.opening_next_6_months.length) points.push(c.opening_next_6_months.length + ' contracts expected to open in the next 6 months.');
  const ac = f.auction_coverage || {};
  if (ac.blocked_or_failed && ac.blocked_or_failed.length) points.push('Auction coverage: ' + ac.blocked_or_failed.length + ' houses could not be read (' + ac.blocked_or_failed.slice(0, 4).join(', ') + ').');
  if (f.distress.new_insolvency_events.length) points.push(f.distress.new_insolvency_events.length + ' new insolvency filings among property owners we track.');
  const action = b.top_pass[0] ? 'Read the legal pack for ' + best.address + ' and confirm the rent with the contract holder before bidding.'
    : toCheck ? 'Before any further work on ' + toCheck.address + ', check it on the auctioneer\'s page. Outstanding: ' + (toCheck.why_check || 'the guide, bedrooms and date') + '.'
      : (c.closing_within_45_days[0] ? 'Decide whether to bid for ' + c.closing_within_45_days[0].name + ' before it closes.' : 'No action stands out this week.');
  return {headline: head, points, action};
}

const SYSTEM = `You write the Monday briefing for Laurito Capital's acquisitions team. Laurito buys UK residential property and leases it into public-sector housing contracts. Use only the facts given: every figure must come from them, and if something is missing, leave it out. Plain UK English, no jargon, no hype. Pounds with thousands separators. "top_pass" properties are ready to recommend: every figure behind the max bid is checked. "top_check" properties are NOT leads or recommendations: a figure is unchecked or looks wrong (why_check says which), so only ever describe them as things to check. Never call a top_check property the strongest lead or suggest bidding on it. Figures are screening estimates, not valuations.`;
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['headline', 'points', 'action'],
  properties: {
    headline: {type: 'string', description: 'One sentence: the state of the pipeline this week.'},
    points: {type: 'array', items: {type: 'string'}, description: 'Three to five short points, each with its figures: best leads, what changed since last week, contracts closing or opening, new distress.'},
    action: {type: 'string', description: 'The one thing the team should do this week, and why.'}
  }
};
export async function written(f, client) {
  const input = JSON.parse(JSON.stringify(f)); delete input.seen;
  const res = await client.beta.messages.create({
    model: MODEL, max_tokens: 4000, system: SYSTEM,
    betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
    output_config: {effort: 'medium', format: {type: 'json_schema', schema: SCHEMA}},
    messages: [{role: 'user', content: 'Facts for the week (JSON):\n' + JSON.stringify(input)}]
  });
  if (res.stop_reason === 'refusal') throw new Error('The model declined.');
  const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const out = JSON.parse(text);
  if (!out || typeof out.headline !== 'string' || !Array.isArray(out.points) || typeof out.action !== 'string') throw new Error('Unexpected shape.');
  return {headline: out.headline, points: out.points.slice(0, 6).map(String), action: out.action, model: res.model};
}

export async function main(argv) {
  const dry = argv.includes('--dry');
  const today = new Date().toISOString().slice(0, 10);
  const previous = read(path.relative(ROOT, OUT), null);
  const f = facts({E: loadEngine(), today, previous});
  let text = plain(f), by = 'rules', note = '';
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const {default: Anthropic} = await import('@anthropic-ai/sdk');
      const w = await written(f, new Anthropic());
      text = {headline: w.headline, points: w.points, action: w.action}; by = 'claude'; note = 'Written by Claude (' + w.model + ') from the facts below.';
    } catch (err) {
      note = 'The AI write-up failed (' + String(err && err.message || err).slice(0, 120) + '); facts only this week.';
    }
  }
  const out = Object.assign({schema: 1, generated: today, by, note}, text, {facts: Object.assign({}, f, {seen: undefined}), seen: f.seen});
  if (dry) { console.log(JSON.stringify(out, null, 1).slice(0, 4000)); return out; }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  console.log('briefing written:', by, '|', out.headline);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv.slice(2)).catch((err) => { console.error(err); process.exit(1); });
