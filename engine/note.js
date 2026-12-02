/* Decision note export. One column per property: summary, why it fails or works, price that would work, options, next steps.
   Builds a standalone HTML page (inline CSS) that prints to PDF. Figures come from EngineModel only. */
(function (root) {
  'use strict';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function k(v) {
    if (v == null || !isFinite(v)) return '—';
    if (Math.abs(v) >= 1e9) return '£' + (v / 1e9).toFixed(1).replace(/\.0$/, '') + 'bn';
    if (Math.abs(v) >= 1e6) return '£' + (v / 1e6).toFixed(Math.abs(v) < 1e7 ? 2 : 1).replace(/\.?0+$/, '') + 'm';
    if (Math.abs(v) >= 1e3) return '£' + (Math.round(v / 100) / 10).toString().replace(/\.0$/, '') + 'k';
    return '£' + Math.round(v);
  }
  function money(v) { return v == null || !isFinite(v) ? '—' : '£' + Math.round(v).toLocaleString('en-GB'); }
  function pct(v) { return v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%'; }
  function rel(v) { if (v == null || !isFinite(v)) return ''; const p = Math.round(Math.abs(v) * 100); return p === 0 ? 'at guide' : p + '% ' + (v < 0 ? 'below' : 'above'); }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function day(iso) { const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? +m[3] + ' ' + MON[+m[2] - 1] + ' ' + m[1] : String(iso || ''); }
  function plain(t, n) { t = String(t || '').trim(); if (!t || /^unknown$/i.test(t)) return 'unknown'; if (/^not published/i.test(t)) return 'not published'; return t.length > n ? t.slice(0, n - 1) + '…' : t; }
  function pill(kind, text) { return '<span class="pill ' + kind + '">' + esc(text) + '</span>'; }
  function list(items) { return items.map(function (x) { return '<li>' + x + '</li>'; }).join(''); }
  function join(a) { return a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }

  const CSS = [
    '*{box-sizing:border-box}',
    'body{margin:0;background:#fbfaf8;color:#1d1d1b;font:15px/1.45 "Helvetica Neue",Helvetica,Arial,sans-serif}',
    '.page{max-width:1280px;margin:0 auto;padding:24px 20px 40px}',
    '.bar{display:flex;gap:8px;justify-content:flex-end;margin-bottom:14px}',
    '.bar button{border:1px solid #d9d6d0;background:#fff;border-radius:8px;padding:8px 14px;font:inherit;font-size:13px;cursor:pointer}',
    '.head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:16px}',
    '.head h1{font-size:19px;margin:0}',
    '.head p{margin:2px 0 0;color:#6b6a66}',
    '.cols{display:grid;gap:16px;grid-template-columns:repeat(var(--n),minmax(0,1fr));margin-bottom:16px}',
    '.card{background:#fff;border:1px solid #e6e3de;border-radius:14px;padding:18px 18px 16px;break-inside:avoid}',
    '.card.grey{background:#f0efed;border-color:#f0efed}',
    '.card h2{font-size:15px;margin:0 0 10px}',
    '.where{color:#55544f;font-size:14px}',
    '.big{font-size:28px;font-weight:700;margin:2px 0 10px;letter-spacing:-.01em}',
    'table{width:100%;border-collapse:collapse;font-size:14px}',
    'th{font-weight:400;color:#6b6a66;text-align:left;padding:4px 0}',
    'td{padding:5px 0}',
    '.rows{list-style:none;margin:0;padding:0}',
    '.rows li{display:flex;justify-content:space-between;gap:12px;padding:5px 0}',
    '.rows li span:last-child{text-align:right;white-space:nowrap}',
    '.plain{list-style:none;margin:0;padding:0}',
    '.plain li{padding:4px 0}',
    '.helps{color:#55544f;font-size:13.5px;margin-top:6px}',
    '.opt{border-top:1px solid #e6e3de;padding:10px 0 12px}',
    '.opt:last-child{padding-bottom:0}',
    '.opt .t{display:flex;justify-content:space-between;align-items:center;gap:10px;font-weight:600}',
    '.opt p{margin:3px 0 0;color:#3d3c39;font-size:14px}',
    '.pill{display:inline-block;border-radius:8px;padding:3px 10px;font-size:13.5px;font-weight:400;white-space:nowrap}',
    '.pill.green{background:#cdebcf;color:#1e5b28}.pill.blue{background:#cfe1f7;color:#1f4f8f}',
    '.pill.amber{background:#f6d99c;color:#6a4700}.pill.red{background:#f6d2d2;color:#8e2626}',
    '.steps{background:#f0efed;border-radius:14px;padding:16px 18px;margin-bottom:12px;break-inside:avoid}',
    '.steps .lab{color:#55544f;font-size:14px;margin-bottom:6px}',
    '.steps .grid{display:grid;gap:16px;grid-template-columns:repeat(3,minmax(0,1fr))}',
    '.steps b{display:block}',
    '.steps span{color:#3d3c39;font-size:14px}',
    '.foot{color:#7c7b77;font-size:13.5px}',
    '.warn{color:#8e2626}',
    '.rows li.less{color:#6b6a66}',
    '.rows li.sub{font-weight:600}',
    '.rows li.total{font-weight:700;border-top:2px solid #1d1d1b;margin-top:2px}',
    '.opt a{color:#1f4f8f;text-decoration:none}',
    '.opt .case{color:#55544f;font-size:13.5px}',
    '.card h2+.opt{border-top:0;padding-top:0}',
    '@media(max-width:760px){.page{padding:16px}.cols{grid-template-columns:1fr}.steps .grid{grid-template-columns:1fr}.head{flex-direction:column}.pill{white-space:normal}.rows li span:last-child{white-space:normal}}',
    '@media print{body{background:#fff}.bar{display:none}.page{padding:0}.p2{break-before:page}@page{margin:12mm;size:A4 landscape}}'
  ].join('\n');

  function summaryCard(it) {
    const u = it.uw, a = u.assumptions;
    const noi = u.noi;
    const target = it.targets && it.targets.lines[3].price;
    const basis = u.priceBasis === 'asking' ? 'asked' : u.priceBasis === 'estimate' ? 'estimated' : 'guide';
    let route;
    if (!it.contract) route = pill('red', 'No current contract covers this site');
    else if (it.partner && it.partner.calledOff) route = pill('green', 'Partner route: ' + it.partner.name + ', homes called off');
    else if (it.partner) route = pill('amber', 'Partner route: ' + it.partner.name + ', not yet asked');
    else route = pill('amber', 'Contract live, no partner on it yet');
    return '<div class="card grey"><div class="where">' + esc(it.site.town + ', ' + it.homes) + '</div><div class="big">' + k(u.price) + ' ' + basis + '</div>'
      + '<table><tr><th></th><th>A year</th><th>At ' + basis + '</th><th>' + (target ? 'At ' + k(target) : '') + '</th></tr>'
      + '<tr><td>Gross rent</td><td>' + money(u.rent) + '</td><td>' + pct(u.rent / u.price) + '</td><td>' + (target ? pct(u.rent / target) : '') + '</td></tr>'
      + '<tr><td>Net rent</td><td>' + money(noi) + '</td><td>' + pct(noi / u.price) + '</td><td>' + (target ? pct(noi / target) : '') + '</td></tr></table>'
      + '<div style="margin-top:10px">' + route + '</div></div>';
  }

  function whyCard(it, gilt) {
    const u = it.uw, g = u.run.gates, r = u.run.result, t = g.thresholds;
    const works = u.verdict.key !== 'fail';
    const lines = [];
    const med = it.targets && it.targets.median;
    lines.push(esc((u.priceBasis === 'asking' ? 'Asked ' : u.priceBasis === 'estimate' ? 'No guide; estimated at ' : 'Guide ') + k(u.price) + (med && u.priceBasis !== 'estimate' ? ', area median ' + k(med.price) : '')));
    lines.push(esc('Yield on cost ' + pct(r.yieldOnCost) + '. Hurdle ' + pct(t.yoc)));
    lines.push(esc('Levered IRR ' + pct(r.leveredIrr) + ', ' + (r.multiple != null ? r.multiple.toFixed(2) + 'x' : '—') + '. Hurdle ' + pct(t.leveredIrr) + ', ' + t.multiple.toFixed(2) + 'x'));
    lines.push(esc(pct(u.noi / u.price) + ' net at ' + (u.priceBasis === 'asking' ? 'ask' : 'guide') + '. Gilts pay ' + pct(gilt)));
    const fails = g.gates.filter(function (x) { return x.status === 'fail'; });
    if (fails.length) lines.push(esc('Fails hurdle ' + join(fails.map(function (x) { return x.n + ' (' + x.name.toLowerCase() + ')'; }))));
    else if (u.termFit === false) lines.push(esc('Contract term under the 7 years hurdle 14 needs'));
    else lines.push(esc('No hurdle fails. Open: 4 and 6 (IC to ratify), 14 (signed lease)'));
    if (it.sim) lines.push(esc('Passes in ' + Math.round(it.sim.passRate * 100) + '% of ' + it.sim.runs + ' simulations at this price'));
    if (u.priceFlag) lines.push('<span class="warn">' + esc(u.priceFlag) + '</span>');
    else if (u.noMedian) lines.push('<span class="warn">' + esc('No sold-price data for this district: the guide is not checked against recent sales') + '</span>');
    if (u.confidence === 'C' || u.mix.assumed) lines.push('<span class="warn">' + esc('Assumed: ' + u.confidenceWhy) + '</span>');
    return '<div class="card"><h2>Why it ' + (works ? 'works' : 'fails') + ' for Laurito</h2><ul class="plain">' + list(lines) + '</ul></div>';
  }

  function bridgeCard(it) {
    const b = root.EngineModel && root.EngineModel.bridge(it.uw);
    if (!b) return '<div class="card"><h2>Income to cash, year 1</h2><p>Not available.</p></div>';
    return '<div class="card"><h2>Income to cash, year 1</h2><ul class="rows">' + b.rows.map(function (x) {
      const v = x.value < 0 ? '(' + money(-x.value) + ')' : money(x.value);
      return '<li class="' + x.kind + '"><span>' + esc(x.label) + '</span><span>' + v + '</span></li>';
    }).join('') + '</ul><div class="helps">Cash on cash ' + pct(b.cashOnCash) + ' on ' + money(b.equity) + ' equity</div></div>';
  }

  function priceCard(it) {
    const tg = it.targets;
    if (!tg) return '<div class="card"><h2>Price that would work</h2><p>Not available.</p></div>';
    const rows = tg.lines.map(function (l) {
      return '<li><span>' + esc(l.label) + '</span><span>' + (l.price == null ? 'no price works' : 'c.' + k(l.price) + ', ' + rel(l.vsGuide)) + '</span></li>';
    });
    if (it.sim) rows.push('<li><span>Passes ' + Math.round(it.sim.confidence * 10) + ' simulations in 10</span><span>' + (it.sim.bid == null ? 'no price works' : 'c.' + k(it.sim.bid) + ', ' + rel(it.sim.bid / it.uw.price - 1)) + '</span></li>');
    rows.push('<li><span>10% to 12% gross</span><span>' + k(tg.grossBand.low) + ' to ' + k(tg.grossBand.high) + '</span></li>');
    const nofail = tg.lines[3].price;
    const helps = tg.noWorks != null && nofail != null && tg.noWorks > nofail ? 'Also helps: seller paying for works lifts the no-fail price to ' + k(tg.noWorks) : 'Also helps: a stated bed count and lease term firm up the figures';
    return '<div class="card"><h2>Price that would work</h2><ul class="rows">' + rows.join('') + '</ul><div class="helps">' + esc(helps) + '</div></div>';
  }

  function altCard(it) {
    const alts = (it.alternatives || []).slice(0, 4);
    if (!alts.length) return '<div class="card"><h2>Contracts and business case</h2><p>No live contract covers this town.</p></div>';
    return '<div class="card"><h2>Contracts and business case</h2>' + alts.map(function (a) {
      const ok = a.verdict.key === 'clear' || a.verdict.key === 'pass';
      const name = esc(a.name.replace(/\s*\(.*?\)\s*/g, ' ').trim());
      const p = a.partners[0];
      return '<div class="opt"><div class="t"><span>' + (a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + name + ' ↗</a>' : name) + '</span>' + pill(ok ? 'green' : 'red', ok ? 'Works' : 'Fails') + '</div>'
        + '<p>' + esc([a.stage.label + (a.deadline ? ', closes ' + day(a.deadline) : ''), a.value ? k(a.value) : '', 'Rent ' + plain(a.rentBasis, 50), 'Term ' + plain(a.term, 36)].filter(Boolean).join(' · ')) + '</p>'
        + '<p class="case">' + esc((p ? p.name + (p.calledOff ? ', homes placed' : ', not yet asked') : 'No partner in this town') + ' · ' + (a.rent ? money(a.rent) + ' a year to us' + (a.rentKnown ? '' : ' (assumed)') : 'rent unknown')) + '</p></div>';
    }).join('') + '</div>';
  }

  function optionsCard(it) {
    const u = it.uw, a = u.assumptions;
    const tg = it.targets;
    const ceil = tg ? tg.lines[3].price : null;
    const netAt = function (p) { return p ? pct(u.noi / p) : '—'; };
    const fails = u.run.gates.gates.filter(function (x) { return x.status === 'fail'; }).map(function (x) { return x.n; });
    const clearsAtGuide = u.verdict.key !== 'fail';
    const opts = [];
    opts.push(['1. Decline and close', pill('green', 'Ready now'), 'No capital. No further time or risk']);
    if (ceil == null) opts.push(['2. Bid at our price', pill('red', 'Not supported'), 'No price clears the hurdles on this rent']);
    else if (ceil >= u.price) opts.push(['2. Bid up to our price', pill('blue', 'Recommended'), k(ceil) + ' maximum. ' + netAt(ceil) + ' net at that price. ' + (u.priceBasis === 'asking' ? 'Ask' : 'Guide') + ' ' + k(u.price) + ' sits inside it']);
    else opts.push([u.priceBasis === 'asking' ? '2. Stay in at our price' : '2. Bid at our price', pill('blue', 'Recommended'), k(ceil) + (u.priceBasis === 'asking' ? ' if accepted. ' : ' maximum bid, ' + Math.round((1 - ceil / u.price) * 100) + '% under guide. ') + netAt(ceil) + ' net. No hurdle fails']);
    if (it.contract) {
      const who = it.partner ? it.partner.name : 'a provider on the framework';
      opts.push(['3. Place with ' + (it.partner ? it.partner.name : 'a partner'), pill('amber', it.partner && it.partner.calledOff ? 'Test alongside' : 'Untested'),
        'Lease to ' + who + ' under ' + it.contract.req.name.replace(/\s*\(.*$/, '') + '. ' + money(u.rent) + ' a year to us, ' + a.ownerSharePct + '% of the allowance. Needs a signed 7-year lease']);
    } else {
      opts.push(['3. Place with a partner', pill('amber', 'Untested'), 'No current or upcoming contract covers this town']);
    }
    opts.push(['4. Buy at ' + (u.priceBasis === 'asking' ? 'asking price' : 'guide'), clearsAtGuide ? pill('green', 'Supported') : pill('red', 'Not supported'),
      k(u.price) + '. ' + netAt(u.price) + ' net. ' + (clearsAtGuide ? 'No hurdle fails' : 'Fails hurdle ' + join(fails.map(String)) + (fails.length ? '' : ' 14 on term'))]);
    return '<div class="card"><h2>Options</h2>' + opts.map(function (o) { return '<div class="opt"><div class="t"><span>' + esc(o[0]) + '</span>' + o[1] + '</div><p>' + esc(o[2]) + '</p></div>'; }).join('') + '</div>';
  }

  function html(items, meta) {
    const n = items.length;
    const auction = items.some(function (it) { return it.site.channel === 'auction'; });
    const homes = items.reduce(function (s, it) { return s + (it.uw.mix.shared ? 1 : it.uw.mix.units); }, 0);
    const total = items.reduce(function (s, it) { return s + it.uw.price; }, 0);
    const dates = items.map(function (it) { return it.site.date; }).filter(Boolean).sort();
    const open = {};
    items.forEach(function (it) { it.uw.run.gates.gates.forEach(function (g) { if (g.status === 'amber') open[g.n] = 1; }); });
    const openN = Object.keys(open).map(Number).sort(function (a, b) { return a - b; });
    const title = (auction ? 'Decision needed: bid or pass' : 'Decision needed: what we offer') + (n === 1 ? ' on ' + items[0].site.address.split(',')[0] : '');
    const sub = n + (n === 1 ? ' property' : ' properties') + ', ' + homes + (homes === 1 ? ' home' : ' homes') + ', ' + (auction ? 'guides' : 'asking') + ' ' + k(total) + (n > 1 ? ' in total' : '') + '. ' + (auction ? (dates.length ? 'Auction ' + day(dates[0]) : 'Auction date not published') : 'Private treaty') + '.';
    const partners = [];
    items.forEach(function (it) { if (it.partner && partners.indexOf(it.partner.name) < 0) partners.push(it.partner.name); });
    const a = items[0].uw.assumptions;
    const cols = function (f) { return '<div class="cols" style="--n:' + n + '">' + items.map(f).join('') + '</div>'; };
    const body = '<div class="page"><div class="bar"><button onclick="window.print()">Print / Save as PDF</button><button id="dl">Download HTML</button></div>'
      + '<div class="head"><div><h1>' + esc(title) + '</h1><p>' + esc(sub) + ' Run ' + esc(day(meta.today)) + '.</p></div>' + pill('amber', 'Draft: hurdles ' + join(openN.map(String)) + ' need evidence or IC') + '</div>'
      + cols(summaryCard)
      + cols(function (it) { return whyCard(it, meta.gilt); })
      + cols(bridgeCard)
      + cols(priceCard)
      + cols(altCard)
      + '<div class="p2"></div>'
      + cols(optionsCard)
      + '<div class="steps"><div class="lab">Next steps</div><div class="grid">'
      + '<div><b>Legal pack and tenure</b><span>Title, lease length, ground rent, condition. [Owner, date]</span></div>'
      + '<div><b>' + esc(partners.length ? 'Speak to ' + join(partners.slice(0, 2)) : 'Find an operator partner') + '</b><span>Confirm call-off, rent basis and a 7-year lease. [Owner, date]</span></div>'
      + '<div><b>' + (auction ? 'Set the maximum bid' : 'Make our offer') + '</b><span>' + esc(auction ? 'At the no-fail price above, after the legal pack. ' : 'At the no-fail price above. ') + '[Date]</span></div>'
      + '</div></div>'
      + '<div class="foot">IRR, multiple and no-fail prices are Laurito model outputs (quick model and the 14 hurdles, ' + esc(meta.hurdles) + '). Yield prices are arithmetic on the rents shown. Gross rent is ' + a.ownerSharePct + '% of the Local Housing Allowance ' + esc(meta.lha) + ' for the bed count; net rent is after itemised operating costs (voids and bad debt, LC fee, repairs, insurance, compliance, service charge, lifecycle reserve, SPV admin). All-in cost includes purchase tax for the country (SDLT, or LBTT and ADS in Scotland), fees, works and an EPC allowance. Not a valuation, survey, tax or legal advice.</div></div>';
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title><style>' + CSS + '</style></head><body>' + body
      + '<script>document.getElementById("dl").onclick=function(){var b=new Blob(["<!DOCTYPE html>"+document.documentElement.outerHTML],{type:"text/html"});var a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="decision-note.html";a.click();};<\/script></body></html>';
  }

  root.EngineNote = Object.freeze({html: html, css: CSS});
})(typeof globalThis !== 'undefined' ? globalThis : this);
