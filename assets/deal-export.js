/* Deal model exports. Two buttons in the Deal section:
   1. Export results (dashboard): a one-page decision note in the IC format, for the deal on screen.
      Up to three scenarios side by side: verdict, why, income to cash, the price that would work,
      rents home by home, what we need to close the open hurdles, options and next steps.
   2. Export model (Excel): the formula workbook for the scenario on screen, with extra sheets for the
      results, the 14 hurdles, the scenarios and the rents.
   Every figure comes from the Deal model (lcGates). Nothing is estimated here. */
(function (root) {
  'use strict';
  const NUMERIC = [2, 3, 4, 6, 7, 8, 9, 10, 11, 12];

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function k(v) {
    if (v == null || !isFinite(v)) return '—';
    if (Math.abs(v) >= 1e6) return '£' + (v / 1e6).toFixed(2).replace(/0$/, '').replace(/\.0$/, '') + 'm';
    if (Math.abs(v) >= 1e3) return '£' + (Math.round(v / 100) / 10).toString().replace(/\.0$/, '') + 'k';
    return '£' + Math.round(v);
  }
  function money(v) { return v == null || !isFinite(v) ? '—' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function neg(v) { return v == null || !isFinite(v) ? '—' : '(' + money(Math.abs(v)) + ')'; }
  function pct(v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function pc1(v) { return v == null || !isFinite(v) ? '—' : Number(v).toFixed(1) + '%'; }
  function times(v) { return v == null || !isFinite(v) ? '—' : Number(v).toFixed(2) + 'x'; }
  function pill(kind, text) { return '<span class="pill ' + kind + '">' + esc(text) + '</span>'; }
  function join(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function day(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? +m[3] + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : ''; }
  function rel(price, base) { if (!(price > 0) || !(base > 0)) return ''; const d = Math.round((price / base - 1) * 100); return d === 0 ? 'at this price' : Math.abs(d) + '% ' + (d < 0 ? 'below' : 'above'); }

  // ---------- gather: one column per scenario ----------
  function numericOk(x) { return !!(x && x.result && x.result.gates && x.result.gates.filter(function (g) { return NUMERIC.indexOf(g.n) >= 0; }).every(function (g) { return g.status !== 'fail'; })); }
  // Highest price for which test(evaluation) holds. Returns are assumed to fall as the price rises.
  function highest(G, id, top, test) {
    const run = function (p) { return G.evaluate(id, {price: p}); };
    let lo = 20000, hi = Math.max(top, 100000) * 2, best = null;
    if (!test(run(lo))) return null;
    for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2; if (test(run(mid))) { best = mid; lo = mid; } else hi = mid; }
    return best ? Math.floor(best / 5000) * 5000 : null;
  }
  function column(G, id, name, why) {
    const x = G.evaluate(id, {});
    if (!x || x.error || !x.result || !x.result.gates) return null;
    const t = x.result.thresholds || {};
    const f = x.figures || {};
    const price = Number(x.price) || 0;
    const targets = [
      ['15% levered IRR', highest(G, id, price, function (e) { return e && e.figures && e.figures.levered != null && e.figures.levered >= (t.leveredIrr || 0.15); })],
      [(t.multiple || 1.5).toFixed(2) + 'x equity multiple', highest(G, id, price, function (e) { return e && e.figures && e.figures.multiple != null && e.figures.multiple >= (t.multiple || 1.5); })],
      [pct(t.yoc) + ' yield on cost', highest(G, id, price, function (e) { return e && e.figures && e.figures.yoc != null && e.figures.yoc >= (t.yoc || 0.075); })],
      ['No hurdle failing on the numbers', highest(G, id, price, numericOk)]
    ];
    const six = G.evaluate(id, {entryYieldPct: 6});
    return {id: id, name: name || 'This deal', why: why || '', x: x, t: t, f: f, price: price, targets: targets, nofail: targets[3][1],
      six: six && six.result && six.result.gates ? six : null,
      fails: x.result.gates.filter(function (g) { return g.status === 'fail'; }), open: x.result.gates.filter(function (g) { return g.status === 'amber'; })};
  }
  function gather() {
    const G = root.lcGates;
    const raw = G && G.raw ? G.raw() : null;
    if (!raw) return null;
    const loaded = G.loaded() || {};
    const scns = loaded.scenarios || [];
    // The scenario on screen always leads. The file may name which others sit beside it (noteScenarios); else file order.
    const others = (Array.isArray(raw.noteScenarios) && raw.noteScenarios.length ? raw.noteScenarios : scns.map(function (s) { return s.id; })).filter(function (i) { return scns.some(function (s) { return s.id === i; }); });
    let ids = scns.length ? [loaded.scenario || scns[0].id].concat(others) : [''];
    ids = ids.filter(function (i, n) { return ids.indexOf(i) === n; }).slice(0, 3);
    const cols = ids.map(function (id) { const s = scns.find(function (q) { return q.id === id; }); return column(G, id, s ? s.name : (raw.title || 'This deal'), s ? s.why : ''); }).filter(Boolean);
    const homes = Array.isArray(raw.homes) ? raw.homes : null;
    let rents = null;
    if (homes && root.RentCard) {
      rents = root.RentCard.table(G.rentCard ? G.rentCard() : null, homes.map(function (h) {
        return {label: h.label || h.address || 'Home', type: h.type || '', beds: h.beds, paidBy: h.paidBy || '', district: h.district || (String(h.address || '').match(/\b([A-Z]{1,2}\d{1,2})\s?\d[A-Z]{2}\b/) || [])[1] || '',
          todayPcm: h.todayPcm != null ? h.todayPcm : (h.currentRentPa != null ? h.currentRentPa / 12 : null), screenPcm: h.screenPcm != null ? h.screenPcm : (h.repositionedRentPa != null ? h.repositionedRentPa / 12 : null)};
      }));
    }
    // The asking price: stated on the file, or the sum of the homes' shares of it.
    const askPrice = Number(raw.askingPrice) || (homes ? homes.reduce(function (a, h) { return a + (Number(h.askShare) || 0); }, 0) : 0);
    let ask = null;
    if (askPrice > 0 && cols.length) { const e = G.evaluate(cols[0].id, {price: askPrice}); if (e && e.result && e.result.gates) ask = e; }
    return {raw: raw, loaded: loaded, cols: cols, rents: rents, ask: ask, plain: G.plain || {}, need: G.need || {}, today: new Date().toISOString().slice(0, 10)};
  }

  // ---------- dashboard ----------
  function summaryCard(c) {
    const x = c.x, gross = Number(x.annualRent) || 0, noi = x.noi;
    const tone = x.result.verdict === 'PASS' ? 'green' : (c.fails.length ? 'red' : 'amber');
    const word = x.result.verdict === 'PASS' ? 'Passes all 14 hurdles' : c.fails.length ? 'Fails ' + c.fails.length + ' hurdle' + (c.fails.length === 1 ? '' : 's') + ' on the numbers' : 'No hurdle fails; ' + c.open.length + ' need evidence';
    const at = c.nofail;
    return '<div class="card grey"><div class="where">' + esc(c.name) + (x.pricedFromYield ? ' · price set by a ' + pc1(x.entryYield) + ' entry yield' : '') + '</div><div class="big">' + k(c.price) + '</div>'
      + '<table><tr><th></th><th>A year</th><th>At ' + k(c.price) + '</th><th>' + (at ? 'At ' + k(at) : '') + '</th></tr>'
      + '<tr><td>Gross rent</td><td>' + money(gross) + '</td><td>' + pct(gross / c.price) + '</td><td>' + (at ? pct(gross / at) : '') + '</td></tr>'
      + '<tr><td>Net rent</td><td>' + money(noi) + '</td><td>' + pct(noi / c.price) + '</td><td>' + (at ? pct(noi / at) : '') + '</td></tr></table>'
      + '<div style="margin-top:10px">' + pill(tone, word) + '</div></div>';
  }
  function whyCard(c, plain) {
    const x = c.x, f = c.f, t = c.t;
    const name = function (g) { return g.n + ' (' + String((plain[g.n] || [g.name])[0]).toLowerCase() + ')'; };
    const lines = [
      'Price ' + k(c.price) + (x.homes ? ', ' + x.homes + ' homes' : ''),
      'Entry yield ' + pc1(x.entryYield) + ', exit yield ' + pc1(x.exitYield),
      'Yield on cost ' + pct(f.yoc) + '. Hurdle ' + pct(t.yoc),
      (f.levered == null ? 'Return after the loan: equity not recovered, ' + times(f.multiple) : 'Levered IRR ' + pct(f.levered) + ', ' + times(f.multiple)) + '. Hurdle ' + pct(t.leveredIrr) + ', ' + times(t.multiple),
      'Return before the loan ' + pct(f.unlevered) + '. Hurdle ' + pct(t.unleveredIrr),
      'Interest cover ' + times(f.dscr)
    ].map(esc);
    lines.push(esc(c.fails.length ? 'Fails hurdle ' + join(c.fails.map(name)) : 'No hurdle fails on the numbers'));
    if (c.open.length) lines.push(esc('Needs evidence: hurdle ' + join(c.open.map(function (g) { return String(g.n); }))));
    return '<div class="card"><h2>Why it ' + (c.fails.length ? 'fails' : 'works') + ' for Laurito</h2><ul class="plain">' + lines.map(function (l) { return '<li>' + l + '</li>'; }).join('') + '</ul></div>';
  }
  function bridgeCard(c) {
    const x = c.x, gross = Number(x.annualRent) || 0, cash = x.noi - (x.interest || 0);
    const row = function (cls, label, v) { return '<li class="' + cls + '"><span>' + esc(label) + '</span><span>' + v + '</span></li>'; };
    return '<div class="card"><h2>Income to cash, year 1</h2><ul class="rows">'
      + row('sub', 'Gross rent to us', money(gross))
      + row('less', 'Running costs and fees (' + (gross > 0 ? Math.round(x.runningCosts / gross * 1000) / 10 : 0) + '% of rent)', neg(x.runningCosts))
      + row('sub', 'NOI', money(x.noi))
      + row('less', 'Interest (' + (x.loanPct || 0) + '% loan at ' + Number(x.ratePct || 0).toFixed(2) + '%)', neg(x.interest))
      + row('total', 'Net cash to equity', cash < 0 ? neg(cash) : money(cash))
      + '</ul><div class="helps">' + (x.equity > 0 ? 'Cash on cash ' + pct(cash / x.equity) + ' on ' + money(x.equity) + ' equity. ' : '') + 'All-in cost ' + money(x.allIn) + ', including ' + money(x.duty) + ' purchase tax.</div></div>';
  }
  function priceCard(c) {
    const rows = c.targets.map(function (r) { return '<li><span>' + esc(r[0]) + '</span><span>' + (r[1] == null ? 'no price works' : 'c.' + k(r[1]) + ', ' + rel(r[1], c.price)) + '</span></li>'; });
    if (c.six) rows.push('<li><span>6% entry yield</span><span>c.' + k(c.six.price) + ', ' + rel(c.six.price, c.price) + '</span></li>');
    return '<div class="card"><h2>Price that would work</h2><ul class="rows">' + rows.join('') + '</ul><div class="helps">Sold occupied at a ' + pc1(c.x.exitYield) + ' exit yield. Prices are for the whole deal.</div></div>';
  }
  function rentsCard(rents) {
    if (!rents) return '';
    const pm = function (v) { return v == null ? '—' : '£' + (Math.round(v * 100) / 100).toLocaleString('en-GB', {minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2}); };
    const has = rents.rows.some(function (r) { return r.bracket; });
    const tone = {'inside bracket': 'green', 'below bracket': 'amber', 'above bracket': 'red'};
    return '<div class="card" style="margin-bottom:16px"><h2>Rents, home by home</h2><table><tr><th>Home</th><th>Paid by</th><th>Today, a month</th>' + (has ? '<th>Scheme bracket</th><th>Position</th>' : '') + '<th>Repositioned screen</th></tr>'
      + rents.rows.map(function (r) { return '<tr><td><b>' + esc(r.label) + '</b></td><td>' + esc(r.paidBy) + '</td><td>' + pm(r.today) + '</td>' + (has ? '<td>' + (r.bracket ? pm(r.bracket.lower) + ' to ' + pm(r.bracket.upper) + ' <span class="case">' + esc(r.bracket.scheme) + '</span>' : 'no bracket') + '</td><td>' + (r.position ? pill(tone[r.position], r.position) : '—') + '</td>' : '') + '<td>' + pm(r.screen) + '</td></tr>'; }).join('')
      + '<tr><td><b>Total a year</b></td><td></td><td><b>' + money(rents.totals.todayPa) + '</b></td>' + (has ? '<td><b>' + money(rents.totals.lowerPa) + ' to ' + money(rents.totals.upperPa) + '</b></td><td></td>' : '') + '<td><b>' + money(rents.totals.screenPa) + '</b></td></tr></table>'
      + '<div class="helps">Screen rents are not contracted. A home with no bracket keeps today\'s rent in the bracket totals.</div></div>';
  }
  function needCard(d) {
    const c = d.cols[0];
    if (!c || !c.open.length) return '';
    return '<div class="card" style="margin-bottom:16px"><h2>What we need to close the open hurdles</h2><ul class="plain">' + c.open.map(function (g) {
      return '<li><b>' + g.n + ' · ' + esc((d.plain[g.n] || [g.name])[0]) + ':</b> ' + esc(d.need[g.n] || g.evidence || 'Evidence on file.') + '</li>';
    }).join('') + '</ul><div class="helps">Needs evidence is not a pass. A hurdle that fails on the numbers needs a lower price or more rent, not paperwork.</div></div>';
  }
  function optionsCard(d) {
    const c = d.cols[0];
    const opt = function (n, title, tone, tag, text) { return '<div class="opt"><div class="t"><span>' + n + '. ' + esc(title) + '</span>' + pill(tone, tag) + '</div><p>' + esc(text) + '</p></div>'; };
    let h = '<div class="card" style="margin-bottom:16px"><h2>Options</h2>';
    h += opt(1, 'Decline and close', 'green', 'Ready now', 'No capital. No further time or risk.');
    if (c.nofail) h += opt(2, 'Offer at our price', 'blue', 'Recommended', k(c.nofail) + ' maximum, ' + rel(c.nofail, c.price) + ' ' + k(c.price) + '. No hurdle fails on the numbers at that price. ' + (c.open.length ? 'Hurdles ' + join(c.open.map(function (g) { return String(g.n); })) + ' still need evidence.' : ''));
    else h += opt(2, 'Offer at our price', 'amber', 'No price works', 'On these rents and costs, no price clears the numeric hurdles. More rent or lower costs are needed first.');
    let n = 3;
    const fl = function (e) { return e.result.gates.filter(function (g) { return g.status === 'fail'; }).map(function (g) { return String(g.n); }); };
    const near = function (a, b) { return a > 0 && b > 0 && Math.abs(a / b - 1) < 0.005; };
    if (c.six && !near(c.six.price, c.price)) { const sf = fl(c.six); h += opt(n++, 'Buy at a 6% entry yield', sf.length ? 'amber' : 'green', sf.length ? 'Test alongside' : 'Supported', k(c.six.price) + '. ' + (sf.length ? 'Fails hurdle ' + join(sf) + '.' : 'No hurdle fails on the numbers.') + ' Return before the loan ' + pct(c.six.figures && c.six.figures.unlevered) + '.'); }
    h += opt(n++, 'Buy at ' + k(c.price) + (c.x.pricedFromYield ? ', a ' + pc1(c.x.entryYield) + ' entry yield' : ''), c.fails.length ? 'red' : 'green', c.fails.length ? 'Not supported' : 'Supported', pct(c.x.noi / c.price) + ' net. ' + (c.fails.length ? 'Fails hurdle ' + join(c.fails.map(function (g) { return String(g.n); })) + '.' : 'No hurdle fails on the numbers.'));
    if (d.ask && !near(d.ask.price, c.price)) { const af = fl(d.ask); h += opt(n++, 'Buy at the asking price, ' + k(d.ask.price), af.length ? 'red' : 'green', af.length ? 'Not supported' : 'Supported', pct(d.ask.noi / d.ask.price) + ' net. ' + (af.length ? 'Fails hurdle ' + join(af) + '.' : 'No hurdle fails on the numbers.')); }
    return h + '</div>';
  }

  function html(d) {
    const css = (root.EngineNote && root.EngineNote.css) || 'body{font:15px/1.45 Helvetica,Arial,sans-serif;margin:24px}';
    const n = d.cols.length, c = d.cols[0];
    const title = 'Decision needed: what we offer on ' + String(d.raw.title || 'this deal').replace(/^NIM example:\s*/i, 'the NIM ');
    const homes = c.x.homes ? c.x.homes + ' homes' : '';
    const sub = [homes, 'rent today ' + money(d.rents ? d.rents.totals.todayPa : c.x.annualRent) + ' a year', n + (n === 1 ? ' scenario' : ' scenarios') + ' side by side'].filter(Boolean).join(', ') + '. Run ' + day(d.today) + '.';
    const openN = c.open.map(function (g) { return String(g.n); });
    const cols = function (f) { return '<div class="cols" style="--n:' + n + '">' + d.cols.map(f).join('') + '</div>'; };
    const firstNeed = c.open.slice(0, 2).map(function (g) { return (d.plain[g.n] || [g.name])[0]; });
    const body = '<div class="page"><div class="bar"><button onclick="window.print()">Print / Save as PDF</button><button id="dl">Download HTML</button></div>'
      + '<div class="head"><div><h1>' + esc(title) + '</h1><p>' + esc(sub) + '</p></div>' + (openN.length ? pill('amber', 'Draft: hurdles ' + join(openN) + ' need evidence or IC') : '') + '</div>'
      + cols(summaryCard) + cols(function (x) { return whyCard(x, d.plain); }) + cols(bridgeCard) + cols(priceCard)
      + '<div class="p2"></div>' + rentsCard(d.rents) + needCard(d) + optionsCard(d)
      + '<div class="steps"><div class="lab">Next steps</div><div class="grid">'
      + '<div><b>Close the evidence</b><span>' + esc(firstNeed.length ? join(firstNeed) + (c.open.length > 2 ? ', and ' + (c.open.length - 2) + ' more above' : '') + '. ' : 'Nothing open. ') + '[Owner, date]</span></div>'
      + '<div><b>Confirm the rents</b><span>Signed leases and the rent schedule from the vendor' + (d.rents ? '; check each home against the rent card' : '') + '. [Owner, date]</span></div>'
      + '<div><b>Set our offer</b><span>' + esc(c.nofail ? 'At or below ' + k(c.nofail) + ', after the evidence. ' : 'Only once the rent or costs improve. ') + '[Date]</span></div>'
      + '</div></div>'
      + '<div class="foot">Figures are Laurito Deal model outputs (14 hurdles), run ' + esc(day(d.today)) + '. The homes are sold occupied at the exit yield shown. Running costs include the Laurito annual fee. ' + esc(d.raw.caution || 'Not a valuation, survey, tax or legal advice.') + '</div></div>';
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + css
      + '.card table th,.card table td{padding:5px 8px 5px 0;text-align:left;vertical-align:top}.case{color:#6b6a66;font-size:12.5px}</style></head><body>' + body
      + '<script>document.getElementById("dl").onclick=function(){var b=new Blob(["<!DOCTYPE html>"+document.documentElement.outerHTML],{type:"text/html"});var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="deal-decision-note.html";a.click();};<\/script></body></html>';
  }
  function save(url, name) { const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  function openNote() {
    const d = gather();
    if (!d || !d.cols.length) { alert('Fill the price, the rent and the running costs first. The results export needs a deal that runs.'); return null; }
    const page = html(d);
    const url = URL.createObjectURL(new Blob([page], {type: 'text/html'}));
    if (!window.open(url, '_blank')) save(url, 'deal-decision-note.html');
    return page;
  }

  // ---------- Excel ----------
  // Extra sheets for the formula workbook. Styles are the workbook's own: 4 money, 7 percent, 19 multiple, 14 note.
  function sheets(d) {
    const c = d.cols[0], out = [];
    const P = function (v) { return v == null || !isFinite(v) ? '' : {v: v, s: 7}; };
    const M = function (v) { return v == null || !isFinite(v) ? '' : {v: v, s: 19}; };
    const N = function (v) { return v == null || !isFinite(v) ? '' : Math.round(v); };
    const rows = d.cols.map(function (q) {
      const f = q.f;
      return [q.name, N(q.price), N(q.x.annualRent), N(q.x.noi), P(q.x.entryYield == null ? null : q.x.entryYield / 100), P(q.x.exitYield / 100), P(f.yoc), P(f.unlevered), P(f.levered), M(f.multiple), M(f.dscr),
        q.x.result.verdict === 'PASS' ? 'Pass' : q.fails.length ? 'Fail' : 'Needs evidence', q.fails.map(function (g) { return g.n; }).join(', '), q.open.map(function (g) { return g.n; }).join(', '), N(q.nofail), q.six ? N(q.six.price) : ''];
    });
    rows.push([], [{v: 'Run ' + day(d.today) + '. Figures are Laurito Deal model outputs for each scenario. The homes are sold occupied at the exit yield shown. The other sheets are the formula model for the first scenario only.', s: 14}]);
    out.push({name: 'Deal results', title: 'DEAL RESULTS | ' + String(d.raw.title || 'Deal').toUpperCase(), widths: [44, 14, 14, 14, 12, 12, 13, 14, 14, 12, 12, 16, 20, 20, 18, 18],
      header: ['Scenario', 'Price', 'Rent a year', 'NOI a year', 'Entry yield', 'Exit yield', 'Yield on cost', 'Return before loan', 'Return after loan', 'Equity multiple', 'Interest cover', 'Verdict', 'Hurdles failed', 'Needs evidence', 'Max price, numbers pass', 'Price at 6% entry'], rows: rows});
    out.push({name: 'Hurdles', title: 'THE 14 HURDLES | ' + String(c.name).toUpperCase(), widths: [6, 40, 16, 26, 46, 90],
      header: ['#', 'Hurdle', 'Result', 'Value', 'Threshold', 'Evidence that closes it'],
      rows: c.x.result.gates.map(function (g) { return [{v: g.n, s: 17}, (d.plain[g.n] || [g.name])[0], g.status === 'amber' ? 'Needs evidence' : g.status === 'pass' ? 'Pass' : 'Fail', g.valueText || '', g.thresholdText || '', g.status === 'amber' ? (d.need[g.n] || g.evidence || '') : '']; })});
    if (d.rents) {
      const two = function (v) { return v == null || !isFinite(v) ? '' : Math.round(v * 100) / 100; };
      const r = d.rents.rows.map(function (h) { return [h.label, h.paidBy, two(h.today), h.bracket ? two(h.bracket.lower) : '', h.bracket ? two(h.bracket.upper) : '', h.bracket ? h.bracket.scheme : 'No bracket', h.position || '', two(h.screen)]; });
      r.push([{v: 'Total a year', s: 0}, '', N(d.rents.totals.todayPa), N(d.rents.totals.lowerPa), N(d.rents.totals.upperPa), '', '', N(d.rents.totals.screenPa)]);
      r.push([], [{v: 'Monthly rents, except the total row. Screen rents are not contracted.', s: 14}]);
      out.push({name: 'Rents', title: 'RENTS, HOME BY HOME', widths: [40, 22, 16, 16, 16, 24, 18, 22], header: ['Home', 'Paid by', 'Today, a month', 'Bracket lower', 'Bracket upper', 'Scheme', 'Position', 'Repositioned screen, a month'], rows: r});
    }
    return out;
  }
  function exportModel() {
    const G = root.lcGates, X = root.UWExcel;
    const UW = G && G.model ? G.model() : null;
    const d = gather();
    if (!d || !d.cols.length || !UW || !X) { alert('Fill the price, the rent and the running costs first. The model export needs a deal that runs.'); return null; }
    G.current();                                   // make sure the model state is the deal on screen
    // The first column of the results is the scenario on screen unless the file names its own order; the workbook is always the one on screen.
    const state = JSON.parse(JSON.stringify(UW.state));
    const scn = (d.loaded.scenarios || []).find(function (s) { return s.id === d.loaded.scenario; });
    state.name = String(d.raw.title || 'Deal').replace(/[:]/g, '') + (scn ? ' - ' + scn.name.replace(/^\d+\s*·\s*/, '') : '');
    const hold = Number(state.holdYears);
    if (!(hold >= 1) || Math.round(hold) !== hold) { alert('The Excel model needs the hold in whole years: 12, 24, 36 months and so on. Change "Hold" under Inputs, then export again. The results dashboard exports at any hold.'); return null; }
    const result = UW.compute(state);
    if (!result || (result.errors && result.errors.length)) { alert('The model cannot be exported yet: ' + ((result && result.errors) || []).join(' ')); return null; }
    let bytes;
    try { bytes = X.build(state, result, UW.refs, sheets(d)); }
    catch (err) { alert('The model cannot be exported yet: ' + (err && err.message || err)); return null; }
    const name = state.name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').slice(0, 100) + '_Model.xlsx';
    const blob = new Blob([bytes], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
    save(URL.createObjectURL(blob), name);
    return {name: name, size: blob.size, bytes: bytes};
  }

  root.DealNote = {open: openNote, html: html, gather: gather, exportModel: exportModel};
})(typeof globalThis !== 'undefined' ? globalThis : this);
