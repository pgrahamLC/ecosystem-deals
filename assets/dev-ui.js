/* Deal page switch (Acquisition | Development) and the development appraisal screen.
   The acquisition model stays exactly as it is in #deal_body. The development model lives beside it in #dev_body,
   so nothing that watches #deal_body is disturbed. All figures come from DevModel (assets/dev-model.js). */
(function () {
  'use strict';
  const D = window.DevModel;
  const KEY = 'ed_dev_draft', MODE = 'ed_deal_mode';
  let S = null, period = 'quarter', timer = null, view = 'summary';
  const openSecs = new Set(['homes']);
  try { view = localStorage.getItem('ed_dev_view') || 'summary'; } catch (e) { /* ignore */ }

  // ---------- formatting ----------
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const money = (v) => v == null || !isFinite(v) ? '—' : (v < 0 ? '(£' + Math.round(-v).toLocaleString('en-GB') + ')' : '£' + Math.round(v).toLocaleString('en-GB'));
  const cell = (v) => !v || Math.abs(v) < 0.5 ? '<span class="dz">–</span>' : (v < 0 ? '(' + Math.round(-v).toLocaleString('en-GB') + ')' : Math.round(v).toLocaleString('en-GB'));
  const pct = (v) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(1) + '%';
  const x = (v) => v == null || !isFinite(v) ? '—' : v.toFixed(2) + 'x';
  const k = (v) => v == null || !isFinite(v) ? '—' : Math.abs(v) >= 1e6 ? '£' + (v / 1e6).toFixed(2) + 'm' : '£' + Math.round(v / 1000) + 'k';
  const sumArr = (a) => a.reduce((p, c) => p + c, 0);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = (iso) => MONTHS[+iso.slice(5, 7) - 1] + ' ' + iso.slice(2, 4);

  function get(obj, path) { return path.split('.').reduce((o, p) => (o == null ? undefined : o[p]), obj); }
  function set(obj, path, val) { const ps = path.split('.'); let o = obj; ps.slice(0, -1).forEach((p) => { if (o[p] == null || typeof o[p] !== 'object') o[p] = {}; o = o[p]; }); o[ps[ps.length - 1]] = val; }

  function load() {
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && Array.isArray(s.units)) return D.normalise(s); } catch (e) { /* no saved draft */ }
    return D.normalise(D.example());
  }
  function store() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* storage unavailable */ } }

  // ---------- switch ----------
  function mode() { try { return localStorage.getItem(MODE) === 'dev' ? 'dev' : 'acq'; } catch (e) { return 'acq'; } }
  // The deal page's own content (the acquisition board and its folds) is hidden in Development mode, not removed.
  function applyMode(m) {
    const view = document.getElementById('deal_view');
    if (!view) return;
    Array.prototype.forEach.call(view.children, (c) => { if (c.id !== 'deal_mode' && c.id !== 'dev_body') c.classList.toggle('dv-off', m === 'dev'); });
  }
  function setMode(m) {
    try { localStorage.setItem(MODE, m); } catch (e) { /* ignore */ }
    const dev = document.getElementById('dev_body');
    applyMode(m);
    if (dev) { dev.hidden = m !== 'dev'; if (m === 'dev' && !dev.dataset.ready) mount(dev); }
    const title = document.getElementById('dm_title');
    if (title) title.textContent = m === 'dev' ? 'Test a development' : 'Test a deal';
    document.querySelectorAll('#deal_mode [data-mode]').forEach((b) => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-pressed', b.dataset.mode === m ? 'true' : 'false'); });
  }
  function installSwitch() {
    const view = document.getElementById('deal_view');
    if (!view || document.getElementById('deal_mode')) return;
    if (!document.getElementById('dv_css')) { const st = document.createElement('style'); st.id = 'dv_css'; st.textContent = CSS; document.head.appendChild(st); }
    const bar = document.createElement('div');
    bar.id = 'deal_mode';
    bar.innerHTML = '<div class="dm-head"><p class="bd-kicker">Model</p><h1 id="dm_title">Test a deal</h1></div><div class="dm-switch" role="group" aria-label="Model type"><button type="button" data-mode="acq">Acquisition<small>buy and lease existing homes</small></button><button type="button" data-mode="dev">Development<small>build new homes to sell or let</small></button></div>';
    view.insertBefore(bar, view.firstChild);
    const dev = document.createElement('div');
    dev.id = 'dev_body'; dev.hidden = true;
    view.insertBefore(dev, bar.nextSibling);
    bar.addEventListener('click', (e) => { const b = e.target.closest('[data-mode]'); if (b) setMode(b.dataset.mode); });
    // The board layout (assets/sheets.js) later folds the page's content into "Show detail", moving our switch with
    // it. Put the switch and the development screen back at the top whenever that happens, and keep the board's
    // sections hidden while in Development mode.
    const place = () => {
      if (bar.parentNode !== view || view.firstChild !== bar) view.insertBefore(bar, view.firstChild);
      if (dev.parentNode !== view || bar.nextSibling !== dev) view.insertBefore(dev, bar.nextSibling);
      applyMode(mode());
    };
    new MutationObserver(place).observe(view, {childList: true, subtree: true});
    setMode(mode());
  }

  // ---------- inputs ----------
  function field(path, label, opts) {
    const o = opts || {}, v = get(S, path);
    return '<label class="dlf"><small>' + esc(label) + '</small><input data-path="' + path + '" type="' + (o.type || 'number') + '"' + (o.step ? ' step="' + o.step + '"' : '') + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + ' value="' + esc(v == null ? '' : v) + '"></label>';
  }
  function select(path, label, options) {
    const v = get(S, path);
    return '<label class="dlf"><small>' + esc(label) + '</small><select data-path="' + path + '">' + options.map((p) => '<option value="' + esc(p[0]) + '"' + (String(v) === String(p[0]) ? ' selected' : '') + '>' + esc(p[1]) + '</option>').join('') + '</select></label>';
  }
  const TIMING = {s106: 's106', hard: 'build', design: 'fees.design', cm: 'fees.cm', statutory: 'statutory', devReturn: 'developerReturn', contingency: 'contingency', marketing: 'marketing', maintenance: 'maintenance'};
  const SINGLE = {land: 'land.month', landTax: 'land.month', landCosts: 'land.month', planning: 'planning.month'};

  function unitsTable() {
    const rows = S.units.map((u, i) => {
      const f = (k, w, type) => '<td><input data-u="' + i + '" data-k="' + k + '" type="' + (type || 'number') + '" value="' + esc(u[k] == null ? '' : u[k]) + '" style="width:' + w + 'px"></td>';
      return '<tr>' + f('plot', 46, 'text') + f('type', 190, 'text') + f('beds', 46) + f('sqm', 60) + f('sqft', 66) + f('psf', 60) + f('value', 88)
        + '<td><select data-u="' + i + '" data-k="tenure"><option value="sale"' + (u.tenure !== 'rent' && u.tenure !== 'ff' ? ' selected' : '') + '>Sell</option><option value="rent"' + (u.tenure === 'rent' ? ' selected' : '') + '>Keep and let</option><option value="ff"' + (u.tenure === 'ff' ? ' selected' : '') + '>Forward-funded sale</option></select></td>'
        + f('monthSold', 56) + f('rentPcm', 70) + f('monthLet', 56) + f('plotPrice', 84)
        + '<td><button type="button" class="btn sec dv-mini" data-copy="' + i + '" title="Copy this home">Copy</button> <button type="button" class="btn sec dv-mini" data-del="' + i + '" title="Remove this home">✕</button></td></tr>';
    }).join('');
    return '<div class="dv-x"><table class="dv-units dv-in"><thead><tr><th>Plot</th><th>Type</th><th>Beds</th><th>m²</th><th>sq ft<br><small>blank = from m²</small></th><th>£ per sq ft</th><th>Value £<br><small>blank = sq ft × £</small></th><th>Sell or let</th><th>Month sold</th><th>Rent £ a month</th><th>Month let</th><th>Land per plot £</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>'
      + '<button type="button" class="btn sec" data-add="1" style="margin-top:8px">Add a home</button>';
  }

  function timingTable(res) {
    const curves = Object.keys(D.CURVES).map((c) => [c, D.CURVES[c]]);
    return '<div class="dv-x"><table class="dv-timing dv-in"><thead><tr><th style="text-align:left">Cost</th><th style="text-align:left">How it is worked out</th><th>Amount</th><th>Your figure<br><small>replaces the amount</small></th><th>Timing</th><th>From month</th><th>To month</th><th>S-curve width<br><small>blank = a sixth of the period</small></th></tr></thead><tbody>'
      + res.lines.map((l) => {
        const tp = TIMING[l.key], sp = SINGLE[l.key], t = tp ? get(S, tp) : null, ov = S.overrides && S.overrides[l.key];
        const timing = tp
          ? '<td><select data-path="' + tp + '.curve">' + curves.map((c) => '<option value="' + c[0] + '"' + (t.curve === c[0] ? ' selected' : '') + '>' + esc(c[1]) + '</option>').join('') + '</select>' + (t.curve === 'split' ? ' <input data-path="' + tp + '.share1" type="number" value="' + esc(t.share1 == null ? 60 : t.share1) + '" style="width:52px" title="% paid in the first month">%' : '') + '</td>'
            + '<td><input data-path="' + tp + '.start" type="number" value="' + esc(t.start) + '" style="width:56px"></td><td><input data-path="' + tp + '.end" type="number" value="' + esc(t.end) + '" style="width:56px"></td>'
            + '<td>' + (t.curve === 's' ? '<input data-path="' + tp + '.sd" type="number" step="0.5" value="' + esc(t.sd == null ? '' : t.sd) + '" style="width:60px">' : '') + '</td>'
          : '<td>All in one month</td><td>' + (sp && l.key !== 'landTax' && l.key !== 'landCosts' ? '<input data-path="' + sp + '" type="number" value="' + esc(get(S, sp)) + '" style="width:56px">' : esc(get(S, sp))) + '</td><td></td><td></td>';
        return '<tr><td style="text-align:left">' + esc(l.label) + '</td><td class="foot dv-how">' + esc(l.how) + (l.overridden ? ' Calculated: ' + money(l.calculated) + '.' : '') + '</td><td class="dv-amt">' + money(l.amount) + '</td>'
          + '<td><input data-ov="' + l.key + '" type="number" value="' + esc(ov == null ? '' : ov) + '" placeholder="—" style="width:96px"></td>' + timing + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function milestoneTable() {
    const ms = (S.forwardFunding && S.forwardFunding.milestones) || [];
    const total = ms.reduce((a, m) => a + (Number(m.pct) || 0), 0);
    return '<h4 style="margin:14px 0 4px">Forward funding: when the housing association pays</h4><p class="foot">For homes set to "Forward-funded sale". Each milestone releases a share of their total price in the month the build reaches it. The shares should add to 100% (now ' + (Math.round(total * 100) / 100) + '%).</p>'
      + '<div class="dv-x"><table class="dv-in dv-ms"><thead><tr><th>Milestone</th><th>Month</th><th>% of price released</th><th></th></tr></thead><tbody>'
      + ms.map((m, i) => '<tr><td><input data-path="forwardFunding.milestones.' + i + '.label" type="text" value="' + esc(m.label || '') + '" style="width:320px"></td><td><input data-path="forwardFunding.milestones.' + i + '.month" type="number" value="' + esc(m.month == null ? '' : m.month) + '" style="width:60px"></td><td><input data-path="forwardFunding.milestones.' + i + '.pct" type="number" step="0.5" value="' + esc(m.pct == null ? '' : m.pct) + '" style="width:70px"></td><td><button type="button" class="btn sec dv-mini" data-msdel="' + i + '">✕</button></td></tr>').join('')
      + '</tbody></table></div><button type="button" class="btn sec" data-msadd="1" style="margin-top:6px">Add a milestone</button>';
  }
  function trancheTable() {
    return '<div class="dv-x"><table class="dv-tr dv-in"><thead><tr><th style="text-align:left">Loan</th><th>Share of cost %<br><small>last loan: blank = the rest</small></th><th>Rate type</th><th>Fixed rate %</th><th>Margin over base %</th></tr></thead><tbody>'
      + S.finance.tranches.map((t, i) => '<tr><td style="text-align:left"><input data-path="finance.tranches.' + i + '.name" type="text" value="' + esc(t.name) + '" style="width:150px"></td>'
        + '<td><input data-path="finance.tranches.' + i + '.share" type="number" value="' + esc(t.share == null ? '' : t.share) + '" style="width:70px"></td>'
        + '<td><select data-path="finance.tranches.' + i + '.type"><option value="fixed"' + (t.type !== 'variable' ? ' selected' : '') + '>Fixed</option><option value="variable"' + (t.type === 'variable' ? ' selected' : '') + '>Base rate + margin</option></select></td>'
        + '<td><input data-path="finance.tranches.' + i + '.fixed" type="number" step="0.05" value="' + esc(t.fixed) + '" style="width:70px"></td>'
        + '<td><input data-path="finance.tranches.' + i + '.margin" type="number" step="0.05" value="' + esc(t.margin) + '" style="width:70px"></td></tr>').join('') + '</tbody></table></div>';
  }

  function inputsHtml(res) {
    const sec = (id, title, sub, inner) => '<details class="card dv-sec" data-sec="' + id + '"' + (openSecs.has(id) ? ' open' : '') + '><summary><b>' + title + '</b><span class="foot">' + sub + '</span></summary><div class="dv-secbody">' + inner + '</div></details>';
    return '<p class="foot dv-intro">Open a section to change it; the results update as you type. Building costs follow an S-curve (slow at the start, fastest mid-build, slow at the end). Inputs stay in this browser; save a file for confidential schemes.</p>'
      + sec('project', '1. The project', 'name, start date, targets', '<div class="dlgrid">' + field('name', 'Scheme name', {type: 'text'}) + field('location', 'Location', {type: 'text'}) + field('start', 'Start date (month 0)', {type: 'date'})
      + select('scenario', 'Scenario', [['base', 'Base case'], ['upside', 'Upside: build -10%, values +5%'], ['downside', 'Downside: build +10%, values -5%']]) + '</div>'
      + '<p class="foot">Targets, used to mark each result as met or missed:</p><div class="dlgrid">' + field('targets.leveredProfit', 'Profit after finance £') + field('targets.leveredIrr', 'Equity IRR %', {step: 0.5}) + field('targets.unleveredIrr', 'Project IRR %', {step: 0.5}) + field('targets.multiple', 'Equity multiple', {step: 0.05}) + field('targets.profitOnGdv', 'Profit on sales value %', {step: 0.5}) + '</div>')
      + sec('homes', '2. The homes', S.units.length + ' homes', '<p class="foot">One row per home. Value is sq ft × £ per sq ft unless you type a value. "Keep and let" homes earn rent from the month let and are valued at the end at their rent ÷ the exit yield. "Forward-funded sale" homes are sold to a housing association: type the price it pays in Value, and it is received in instalments at the milestones in section 4. Months count from the start date (month 0).</p>' + unitsTable())
      + sec('costs', '3. Costs and when they are paid', 'land, build, fees, timing', '<div class="dlgrid">' + field('land.price', 'Land price £ (blank = sum of plots)', {placeholder: 'sum of plots'}) + select('land.tax', 'Stamp duty on land', [['nonresidential', 'Non-residential rates'], ['residential', 'Residential rates'], ['none', 'None']]) + field('land.closingPct', 'Legal and buying costs % of land', {step: 0.1})
      + field('planning.amount', 'Planning and entitlement £') + field('s106.amount', 'Section 106 and CIL £') + field('build.ratePsm', 'Build cost £ per m²') + field('build.otherHardPct', 'Other hard costs % of build', {step: 0.5}) + field('fees.profPct', 'Professional fees % of build', {step: 0.5}) + field('fees.designShare', 'Of which design %')
      + field('statutory.pct', 'Statutory fees % of build', {step: 0.5}) + field('contingency.pct', 'Contingency % of build', {step: 0.5}) + field('developerReturn.pct', 'Development management fee %', {step: 0.5}) + field('marketing.perSqft', 'Marketing £ per sq ft', {step: 0.5}) + field('maintenance.perUnitYear', 'Maintenance £ per home') + '</div>'
      + '<h4 style="margin:14px 0 6px">When each cost is paid</h4>' + timingTable(res))
      + sec('sales', '4. Sales, rent and exit', 'sale costs, kept homes, forward funding, grant', '<div class="dlgrid">' + field('sale.agentPct', 'Estate agent % of sales', {step: 0.05}) + field('sale.legalPct', 'Legal % of sales', {step: 0.05}) + field('rent.costPct', 'Running costs % of rent (kept homes)', {step: 1}) + field('rent.exitYield', 'Exit yield % (kept homes)', {step: 0.25}) + field('rent.exitMonth', 'Month kept homes are valued (blank = 12 after letting)') + field('grant.amount', 'Grant £') + field('grant.month', 'Grant month') + '</div>' + milestoneTable())
      + sec('funding', '5. Funding', 'equity and loans', '<p class="foot">Equity pays first, up to the cap below. Then the loans fund costs in order, until each reaches its share of total cost. Interest is charged monthly on what is owed and added to the loan. Sales repay the loans in the same order, before any cash goes back to investors.</p><div class="dlgrid">' + field('finance.ltc', 'Total borrowing % of cost') + field('finance.equityFirstCap', 'Equity first, up to % of cost') + field('finance.loanFees', 'Loan fees £ (split by loan size)') + field('finance.baseRate', 'Base rate % (variable loans)', {step: 0.05}) + '</div>' + trancheTable())
      + sec('share', '6. Profit share', 'investors and sponsor', '<p class="foot">Investors (LP) and sponsor (GP) share cash in proportion until investors get their money back plus the first hurdle. The sponsor then takes a bigger share of cash until investors reach the second hurdle, and its tier-3 share of everything above that.</p><div class="dlgrid">' + field('waterfall.gpStake', 'Sponsor share of equity %') + field('waterfall.hurdle1', 'Hurdle 1: investor return %', {step: 0.5}) + field('waterfall.hurdle2', 'Hurdle 2: investor return %', {step: 0.5}) + field('waterfall.gpShare2', 'Sponsor share between hurdles %') + field('waterfall.gpShare3', 'Sponsor share above hurdle 2 %') + '</div>');
  }

  // ---------- results ----------
  function status(val, target, higher) {
    if (target == null || target === '' || val == null || !isFinite(val)) return '';
    const ok = higher === false ? val <= target : val >= target;
    return '<span class="dv-st ' + (ok ? 'ok' : 'no') + '">' + (ok ? '✓ meets target' : '✕ below target') + '</span>';
  }
  function tiles(res, rl) {
    const R = res.returns, T = S.targets;
    const t = (label, value, note, st) => '<div class="kpi"><small>' + esc(label) + '</small><b>' + value + '</b><div class="foot">' + note + '</div>' + (st || '') + '</div>';
    return '<div class="kpis">'
      + t('Profit after finance', money(R.leveredProfit), 'What is left once every cost, interest and fee is paid.', status(R.leveredProfit, T.leveredProfit))
      + t('Profit on sales value', pct(R.profitOnGdv), 'Profit after finance ÷ total value of the homes (' + k(R.gdv) + ').', status(R.profitOnGdv, T.profitOnGdv == null ? null : T.profitOnGdv / 100))
      + t('Equity IRR (levered)', pct(R.leveredIrr), 'Yearly return on the investors\' cash, after borrowing.', status(R.leveredIrr, T.leveredIrr == null ? null : T.leveredIrr / 100))
      + t('Project IRR (unlevered)', pct(R.unleveredIrr), 'Yearly return if it were paid for with no loans.', status(R.unleveredIrr, T.unleveredIrr == null ? null : T.unleveredIrr / 100))
      + t('Equity multiple', x(R.equityMultiple), 'Cash back to investors for every £1 put in.', status(R.equityMultiple, T.multiple))
      + t('Most equity needed', money(R.peakEquity), 'The largest amount investors have in at any one time.')
      + t('Total cost', money(R.totalAll), 'Everything, including ' + money(R.finance) + ' of interest and loan fees.')
      + t('Most we could pay for the land', rl ? (rl.achievable ? money(rl.price) : 'Not achievable') : '—', rl ? 'Land price that still makes ' + pct(rl.target) + ' profit on sales value after finance.' : '')
      + '</div>';
  }
  function verdict(res) {
    const R = res.returns, T = S.targets;
    const misses = [];
    if (T.leveredProfit != null && T.leveredProfit !== '' && R.leveredProfit < T.leveredProfit) misses.push('profit after finance');
    if (T.profitOnGdv != null && T.profitOnGdv !== '' && R.profitOnGdv < T.profitOnGdv / 100) misses.push('profit on sales value');
    if (T.leveredIrr != null && T.leveredIrr !== '' && (R.leveredIrr == null || R.leveredIrr < T.leveredIrr / 100)) misses.push('equity IRR');
    if (T.multiple != null && T.multiple !== '' && (R.equityMultiple == null || R.equityMultiple < T.multiple)) misses.push('equity multiple');
    const head = R.leveredProfit <= 0 ? 'This scheme loses money at these figures.' : misses.length ? 'This scheme makes a profit but misses the target for ' + misses.join(', ') + '.' : 'This scheme meets every target at these figures.';
    return '<div class="banner ' + (R.leveredProfit > 0 && !misses.length ? 'ok' : 'no') + '"><div><b>' + esc(head) + '</b><div class="sub">' + esc(res.scenario) + ': ' + res.totals.homes + ' homes, ' + Math.round(res.totals.sqft).toLocaleString('en-GB') + ' sq ft. The homes are worth ' + money(R.gdv) + ' and everything costs ' + money(R.totalAll) + ', leaving ' + money(R.leveredProfit) + ' after interest and fees. Investors put in up to ' + money(R.peakEquity) + ' at once and get back ' + x(R.equityMultiple) + ' their money.</div></div></div>';
  }
  function sourcesUses(res) {
    const R = res.returns;
    const groups = {};
    res.lines.forEach((l) => { groups[l.group] = (groups[l.group] || 0) + l.amount; });
    const uses = Object.keys(groups).map((g) => [g, groups[g]]).concat([['Interest', sumArr(res.interest)], ['Loan fees', sumArr(res.finFees)]]);
    const total = R.totalAll;
    const src = res.tranches.filter((t) => t.facility > 0).map((t) => [t.name + ' (' + t.rateText + ')', sumArr(t.drawn)]).concat([['Equity', R.equity]]);
    const row = (a, b, base) => '<tr><td style="text-align:left">' + esc(a) + '</td><td>' + money(b) + '</td><td>' + (base ? pct(b / base) : '') + '</td></tr>';
    return '<div class="g2 dv-2"><div class="card"><h3>Where the money goes</h3><table>' + uses.map((u) => row(u[0], u[1], total)).join('') + '<tr class="dv-tot"><td style="text-align:left">Total cost</td><td>' + money(total) + '</td><td>100%</td></tr></table></div>'
      + '<div class="card"><h3>Where the money comes from</h3><table>' + src.map((u) => row(u[0], u[1], total)).join('') + '<tr class="dv-tot"><td style="text-align:left">Total funding</td><td>' + money(sumArr(src.map((s) => s[1]))) + '</td><td></td></tr></table><p class="foot">Equity includes any loan balance that sales could not repay. Loans are repaid from sales before investors get cash back.</p></div></div>';
  }

  // Bars for one monthly series: one axis, one colour, tooltip on hover.
  function barChart(id, title, values, dates, note) {
    const W = 760, H = 180, P = {l: 56, r: 8, t: 10, b: 24};
    const max = Math.max(0, ...values), min = Math.min(0, ...values), span = max - min || 1;
    const bw = (W - P.l - P.r) / values.length;
    const y = (v) => P.t + (max - v) / span * (H - P.t - P.b);
    const ticks = [max, (max + min) / 2, min].filter((v, i, a) => a.indexOf(v) === i);
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(title) + '" class="dv-chart" data-chart="' + id + '">';
    ticks.forEach((t) => { svg += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y(t) + '" y2="' + y(t) + '" class="dv-grid"/><text x="' + (P.l - 6) + '" y="' + (y(t) + 4) + '" class="dv-ax" text-anchor="end">' + esc(k(t)) + '</text>'; });
    svg += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + y(0) + '" y2="' + y(0) + '" class="dv-base"/>';
    values.forEach((v, i) => {
      const x0 = P.l + i * bw, h = Math.abs(y(v) - y(0)), top = Math.min(y(v), y(0));
      svg += '<rect x="' + (x0 + 1).toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + Math.max(0, h).toFixed(1) + '" rx="' + Math.min(2, bw / 4).toFixed(1) + '" class="dv-bar' + (v < 0 ? ' neg' : '') + '"/>'
        + '<rect x="' + x0.toFixed(1) + '" y="' + P.t + '" width="' + bw.toFixed(1) + '" height="' + (H - P.t - P.b) + '" fill="transparent" data-tip="' + esc(mon(dates[i]) + ' (month ' + i + '): ' + money(v)) + '"/>';
      if (i % Math.ceil(values.length / 10) === 0) svg += '<text x="' + (x0 + bw / 2) + '" y="' + (H - 6) + '" class="dv-ax" text-anchor="middle">' + i + '</text>';
    });
    svg += '</svg>';
    return '<div class="card dv-chartcard"><h3>' + esc(title) + '</h3><div class="dv-chartwrap">' + svg + '<div class="dv-tip" hidden></div></div><p class="foot">' + note + ' Month numbers along the bottom. Hover a bar for its figure.</p></div>';
  }

  function periods(res) {
    const n = res.n, out = [];
    if (period === 'month') { for (let m = 0; m < n; m++) out.push({label: mon(res.dates[m]), sub: 'M' + m, from: m, to: m}); return out; }
    const size = period === 'quarter' ? 3 : 12;
    for (let m = 0; m < n; m += size) out.push({label: period === 'quarter' ? 'Q' + (m / 3 + 1) : 'Year ' + (m / 12 + 1), sub: 'M' + m + '–' + Math.min(n - 1, m + size - 1), from: m, to: Math.min(n - 1, m + size - 1)});
    return out;
  }
  function cashflowTable(res) {
    const P = periods(res);
    const agg = (arr, endBalance) => P.map((p) => endBalance ? arr[p.to] : sumArr(arr.slice(p.from, p.to + 1)));
    const cumul = (arr) => { let c = 0; return arr.map((v) => (c += v)); };
    const neg = (a) => a.map((v) => -v);
    const row = (label, arr, cls, opts) => {
      const o = opts || {};
      const vals = agg(arr, o.balance);
      const total = o.balance || o.cumulative ? '' : cell(sumArr(arr));
      return '<tr class="' + (cls || '') + '"><td class="dv-lab">' + esc(label) + '</td>' + vals.map((v) => '<td>' + cell(v) + '</td>').join('') + '<td class="dv-totc">' + total + '</td></tr>';
    };
    const head = (label) => '<tr class="dv-head"><td class="dv-lab" colspan="' + (P.length + 2) + '">' + esc(label) + '</td></tr>';
    const debtIn = res.tranches.map((t) => t.drawn), debtOut = res.tranches.map((t) => t.repaid);
    const drawnAll = res.costAll.map((_, m) => sumArr(debtIn.map((a) => a[m]))), repaidAll = res.costAll.map((_, m) => sumArr(debtOut.map((a) => a[m])));
    let h = '<div class="card"><div class="ctl" style="margin:0 0 8px"><h3 style="margin:0">Cash flow</h3><span class="spacer"></span>'
      + ['month', 'quarter', 'year'].map((p) => '<button type="button" class="btn ' + (p === period ? '' : 'sec') + '" data-period="' + p + '">' + ({month: 'Monthly', quarter: 'Quarterly', year: 'Yearly'})[p] + '</button>').join('') + '</div>'
      + '<p class="foot">Read it top to bottom: costs, then sales and income, then the project cash flow before borrowing (unlevered), then the loans, then the investors\' cash flow after borrowing (levered). Money out is in brackets.</p>'
      + '<div class="scroll dv-cf dv-x"><table><thead><tr><th class="dv-lab"></th>' + P.map((p) => '<th>' + esc(p.label) + '<br><small>' + esc(p.sub) + '</small></th>').join('') + '<th class="dv-totc">Total</th></tr></thead><tbody>';
    h += head('1. Expenses');
    res.lines.forEach((l) => { if (Math.abs(l.amount) > 0.5) h += row(l.label, neg(l.monthly)); });
    h += row('Total costs before finance', neg(res.costPre), 'dv-sub');
    h += row('Loan fees', neg(res.finFees)) + row('Interest (added to the loans)', neg(res.interest));
    h += row('Total costs including finance', neg(res.costAll), 'dv-sub');
    h += head('2. Sales and income');
    h += row('Home sales', res.sales) + (res.forward && res.forward.some((v) => v) ? row('Forward-funded sales (milestone payments)', res.forward) : '') + row('Agent and legal costs of sale', res.saleCosts) + row('Rent after running costs (kept homes)', res.rentNoi) + row('Value of kept homes at exit', res.capValue) + row('Grant', res.grant);
    h += row('Net proceeds', res.proceeds, 'dv-sub');
    h += head('3. Unlevered free cash flow (the project, before any borrowing)');
    h += row('Unlevered free cash flow', res.ufcf, 'dv-key') + row('Cumulative', cumul(res.ufcf), 'dv-cum', {cumulative: true});
    h += head('4. Funding');
    h += row('Equity paid in', res.equityIn);
    res.tranches.forEach((t) => { if (t.facility > 0) h += row(t.name + ': drawn', t.drawn) + row(t.name + ': repaid', neg(t.repaid)) + row(t.name + ': owed at period end', t.balance, 'dv-cum', {balance: true}); });
    h += row('All loans drawn', drawnAll, 'dv-sub') + row('All loans repaid', neg(repaidAll), 'dv-sub');
    h += head('5. Levered free cash flow (the investors\' cash, after borrowing)');
    h += row('Levered free cash flow', res.lfcf, 'dv-key') + row('Cumulative', cumul(res.lfcf), 'dv-cum', {cumulative: true});
    return h + '</tbody></table></div></div>';
  }

  function waterfallHtml(res) {
    const w = D.waterfall(res);
    const r = (label, lp, gp) => '<tr><td style="text-align:left">' + esc(label) + '</td><td>' + lp + '</td><td>' + gp + '</td></tr>';
    return '<div class="card"><h3>Profit share</h3><table><thead><tr><th style="text-align:left"></th><th>Investors (LP, ' + pct(w.lpShare) + ' of equity)</th><th>Sponsor (GP, ' + pct(w.gpShare) + ')</th></tr></thead><tbody>'
      + r('Tier 1: money back plus ' + S.waterfall.hurdle1 + '% a year', money(w.tiers.t1[0]), money(w.tiers.t1[1]))
      + r('Tier 2: up to ' + S.waterfall.hurdle2 + '% a year for investors', money(w.tiers.t2[0]), money(w.tiers.t2[1]))
      + r('Tier 3: everything above', money(w.tiers.t3[0]), money(w.tiers.t3[1]))
      + r('Profit', money(w.lp.profit), money(w.gp.profit)) + r('IRR', pct(w.lp.irr), pct(w.gp.irr)) + r('Multiple', x(w.lp.multiple), x(w.gp.multiple))
      + '</tbody></table></div>';
  }

  function sensitivityHtml() {
    const g = D.sensitivity(S);
    const head = '<tr><th style="text-align:left">Sales values ↓ / Build cost →</th>' + g.steps.map((b) => '<th>' + (b > 0 ? '+' : '') + b + '%</th>').join('') + '</tr>';
    const body = g.rows.map((r) => '<tr><td style="text-align:left">' + (r.sales > 0 ? '+' : '') + r.sales + '%</td>' + r.cells.map((c) => '<td class="' + (c.profit < 0 ? 'dv-neg' : '') + (r.sales === 0 && c.build === 0 ? ' dv-base-cell' : '') + '">' + k(c.profit) + '<br><small>' + pct(c.irr) + '</small></td>').join('') + '</tr>').join('');
    return '<div class="card"><h3>What if sales values or build costs change?</h3><p class="foot">Each cell shows profit after finance, with the equity IRR beneath. The middle cell is today\'s figures; a red cell is a loss.</p><div class="dv-x"><table>' + head + body + '</table></div></div>';
  }

  function warningsHtml(res) { return res.warnings.length ? '<div class="card dv-warn">' + res.warnings.map((w) => '<p class="warn">' + esc(w) + '</p>').join('') + '</div>' : ''; }
  // The six figures a room needs; the rest sit in "At a glance" and the other tabs.
  function headline(res, rl) {
    const R = res.returns, T = S.targets;
    const t = (label, value, note, st) => '<div class="kpi dv-big"><small>' + esc(label) + '</small><b>' + value + '</b><div class="foot">' + note + '</div>' + (st || '') + '</div>';
    return '<div class="kpis dv-kpis">'
      + t('Profit after finance', money(R.leveredProfit), 'Left after every cost, interest and fee.', status(R.leveredProfit, T.leveredProfit))
      + t('Profit on sales value', pct(R.profitOnGdv), 'Profit ÷ value of the homes.', status(R.profitOnGdv, T.profitOnGdv == null ? null : T.profitOnGdv / 100))
      + t('Equity IRR', pct(R.leveredIrr), 'Yearly return on investors\' cash.', status(R.leveredIrr, T.leveredIrr == null ? null : T.leveredIrr / 100))
      + t('Equity multiple', x(R.equityMultiple), 'Back for every £1 put in.', status(R.equityMultiple, T.multiple))
      + t('Most equity needed', k(R.peakEquity), 'Most investors have in at once.')
      + t('Most we could pay for land', rl ? (rl.achievable ? k(rl.price) : 'Not achievable') : '—', rl ? 'Still making ' + pct(rl.target) + ' on sales value.' : '')
      + '</div>';
  }
  function glance(res) {
    const R = res.returns, t = res.totals;
    const firstSale = res.sales.findIndex((v) => v > 0), lastSale = res.sales.length - 1 - res.sales.slice().reverse().findIndex((v) => v > 0);
    const b = S.build || {};
    const rows = [
      ['Homes', t.homes + (t.forwardFunded ? ' (' + t.forwardFunded + ' forward-funded)' : '') + (t.rented ? ' (' + t.rented + ' kept and let)' : '')],
      ['Floor area', Math.round(t.sqft).toLocaleString('en-GB') + ' sq ft'],
      ['Value of the homes', money(R.gdv)],
      ['Total cost, incl. finance', money(R.totalAll)],
      ['Interest and loan fees', money(R.finance)],
      ['Project IRR (no borrowing)', pct(R.unleveredIrr)],
      ['Build', 'month ' + b.start + ' to ' + b.end + ' (' + mon(res.dates[Math.min(res.n - 1, b.start)]) + ' to ' + mon(res.dates[Math.min(res.n - 1, b.end)]) + ')'],
      ['Sales', firstSale >= 0 ? 'month ' + firstSale + ' to ' + lastSale : 'none on the open market']
    ];
    return '<div class="card"><h3>At a glance</h3><table class="dv-glance">' + rows.map((r) => '<tr><td>' + esc(r[0]) + '</td><td>' + esc(r[1]) + '</td></tr>').join('') + '</table></div>';
  }
  // ---------- pull the assumptions: sliders with live results ----------
  // base0 holds the lever values the scheme was loaded with (or last kept), so every result can show its change.
  let base0 = null, raf = 0;
  const hasForward = () => (S.units || []).some((u) => u.tenure === 'ff');
  const landSum = () => sumArr((S.units || []).map((u) => Number(u.plotPrice) || 0));
  function firstShare() {
    const ms = ((S.forwardFunding && S.forwardFunding.milestones) || []).filter((m) => Number(m.pct));
    if (!ms.length) return 0;
    return Number(ms.reduce((a, m) => (Number(m.month) < Number(a.month) ? m : a), ms[0]).pct) || 0;
  }
  const signedPct = (v, dp) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dp == null ? 0 : dp) + '%';
  function levers() {
    const land0 = base0 && base0['land.price'] != null ? base0['land.price'] : landSum();
    const landMax = Math.max(100000, Math.ceil(land0 * 2 / 50000) * 50000);
    const b = S.build || {};
    const list = [];
    if (hasForward()) {
      list.push({group: 'Forward funding', path: 'adjust.ffPct', label: 'Price the housing association pays', min: -20, max: 20, step: 0.5, value: Number(S.adjust.ffPct) || 0, show: (v) => v === 0 ? 'As entered' : signedPct(v, 1)});
      list.push({group: 'Forward funding', path: 'adjust.ffFirstPct', label: 'Share paid at the first milestone', min: 0, max: 100, step: 5, value: S.adjust.ffFirstPct == null || S.adjust.ffFirstPct === '' ? firstShare() : Number(S.adjust.ffFirstPct), show: (v) => v.toFixed(0) + '% of the price'});
      list.push({group: 'Forward funding', path: 'adjust.ffShift', label: 'When the payments arrive', min: -6, max: 12, step: 1, value: Number(S.adjust.ffShift) || 0, show: (v) => v === 0 ? 'On the milestone dates' : Math.abs(v) + (Math.abs(v) === 1 ? ' month ' : ' months ') + (v > 0 ? 'later' : 'earlier')});
    }
    list.push({group: 'Scheme', path: 'adjust.salesPct', label: hasForward() ? 'All sales values' : 'Sales values', min: -20, max: 20, step: 1, value: Number(S.adjust.salesPct) || 0, show: (v) => v === 0 ? 'As entered' : signedPct(v)});
    list.push({group: 'Scheme', path: 'adjust.buildPct', label: 'Build cost', min: -20, max: 20, step: 1, value: Number(S.adjust.buildPct) || 0, show: (v) => v === 0 ? 'As entered' : signedPct(v)});
    list.push({group: 'Scheme', path: 'land.price', label: 'Land price', min: 0, max: landMax, step: landMax > 400000 ? 5000 : 1000, value: S.land.price == null || S.land.price === '' ? landSum() : Number(S.land.price), show: (v) => money(v)});
    list.push({group: 'Scheme', path: 'build.end', label: 'Build finishes', min: (Number(b.start) || 0) + 1, max: (Number(b.start) || 0) + 48, step: 1, value: Number(b.end) || 0, show: (v) => 'Month ' + v + ' (' + (v - (Number(b.start) || 0)) + ' months on site)'});
    list.push({group: 'Borrowing', path: 'finance.ltc', label: 'Borrowing, share of cost', min: 0, max: 90, step: 1, value: Number(S.finance.ltc) || 0, show: (v) => v.toFixed(0) + '%'});
    list.push({group: 'Borrowing', path: 'adjust.ratePts', label: 'Loan interest rates', min: -2, max: 4, step: 0.25, value: Number(S.adjust.ratePts) || 0, show: (v) => v === 0 ? 'As entered' : (v > 0 ? '+' : '−') + Math.abs(v).toFixed(2) + ' points'});
    return list;
  }
  function snapshot() {
    const snap = {};
    ['adjust.ffPct', 'adjust.ffShift', 'adjust.salesPct', 'adjust.buildPct', 'adjust.ratePts', 'finance.ltc', 'build.end'].forEach((path) => { snap[path] = Number(get(S, path)) || 0; });
    snap['adjust.ffFirstPct'] = S.adjust.ffFirstPct == null || S.adjust.ffFirstPct === '' ? null : Number(S.adjust.ffFirstPct);
    snap['land.price'] = S.land.price == null || S.land.price === '' ? null : Number(S.land.price);
    return snap;
  }
  function rebase() { S.adjust = Object.assign({salesPct: 0, buildPct: 0, ffPct: 0, ffShift: 0, ffFirstPct: null, ratePts: 0}, S.adjust || {}); base0 = snapshot(); }
  function baseRun() {
    const copy = JSON.parse(JSON.stringify(S));
    Object.keys(base0 || {}).forEach((path) => set(copy, path, base0[path]));
    try { return D.run(copy); } catch (e) { return null; }
  }
  function moved() { const now = snapshot(); return Object.keys(base0 || {}).some((path) => now[path] !== base0[path]); }
  function leversHtml() {
    if (!base0) rebase();
    let group = '';
    const rows = levers().map((l) => {
      const head = l.group !== group ? '<h4 class="dv-pgroup">' + esc(group = l.group) + '</h4>' : '';
      const value = Math.max(l.min, Math.min(l.max, l.value));
      return head + '<label class="dv-slide"><span class="dv-slab">' + esc(l.label) + '</span><output data-leverout="' + l.path + '">' + esc(l.show(value)) + '</output>'
        + '<input type="range" data-lever="' + l.path + '" min="' + l.min + '" max="' + l.max + '" step="' + l.step + '" value="' + value + '" aria-label="' + esc(l.label) + '"></label>';
    }).join('');
    const none = hasForward() ? '' : '<p class="foot dv-pnone">No home is set to a forward-funded sale, so the forward funding sliders are hidden. Set a home’s tenure in Inputs, or <button type="button" class="dv-link" data-act="exampleff">load the forward funding example</button>.</p>';
    return '<div class="card dv-pull"><div class="ctl" style="margin:0 0 2px"><h3 style="margin:0">Pull the assumptions</h3><span class="spacer"></span>'
      + '<button type="button" class="btn sec dv-mini" data-act="levers0">Reset</button><button type="button" class="btn sec dv-mini" data-act="leverskeep" title="Treat the figures as they are now as the starting point for the changes shown.">Keep as the base</button></div>'
      + '<p class="foot" style="margin:0 0 10px">Drag a slider. Every figure on this page follows as you move it, and each result shows its change from the base.</p>'
      + '<div class="dv-pgrid"><div class="dv-sliders">' + none + rows + '</div><div class="dv-live" id="dv_live"></div></div></div>';
  }
  function liveHtml(res) {
    const base = baseRun();
    const R = res.returns, B = base ? base.returns : null;
    const changed = moved();
    const delta = (now, was, kind, betterUp) => {
      if (!B || !changed || now == null || was == null || !isFinite(now) || !isFinite(was)) return '<small class="dv-d"> </small>';
      const d = now - was;
      const tiny = kind === 'money' ? Math.abs(d) < 0.5 : kind === 'x' ? Math.abs(d) < 0.005 : Math.abs(d) < 0.00005;
      if (tiny) return '<small class="dv-d">No change</small>';
      const text = kind === 'money' ? (d > 0 ? '+' : '−') + money(Math.abs(d)) : kind === 'x' ? (d > 0 ? '+' : '−') + Math.abs(d).toFixed(2) + 'x' : (d > 0 ? '+' : '−') + Math.abs(d * 100).toFixed(1) + ' pts';
      const good = betterUp == null ? '' : (d > 0) === betterUp ? ' up' : ' down';
      return '<small class="dv-d' + good + '">' + (d > 0 ? '▲ ' : '▼ ') + text + '</small>';
    };
    const row = (label, value, d) => '<div class="dv-lrow"><span>' + esc(label) + '</span><b>' + value + '</b>' + d + '</div>';
    const ff = sumArr(res.forward || []);
    let rows = row('Profit after finance', money(R.leveredProfit), delta(R.leveredProfit, B && B.leveredProfit, 'money', true))
      + row('Profit on sales value', pct(R.profitOnGdv), delta(R.profitOnGdv, B && B.profitOnGdv, 'pct', true))
      + row('Equity IRR', pct(R.leveredIrr), delta(R.leveredIrr, B && B.leveredIrr, 'pct', true))
      + row('Equity multiple', x(R.equityMultiple), delta(R.equityMultiple, B && B.equityMultiple, 'x', true))
      + row('Most equity needed', money(R.peakEquity), delta(R.peakEquity, B && B.peakEquity, 'money', false))
      + row('Interest and loan fees', money(R.finance), delta(R.finance, B && B.finance, 'money', false));
    if (ff > 0.5) rows += row('Forward funding received', money(ff), delta(ff, base ? sumArr(base.forward || []) : null, 'money', true));
    // Investors' cash position, now against the base.
    const now = cumul(res.lfcf), was = base ? cumul(base.lfcf) : null;
    const n = Math.max(now.length, was ? was.length : 0);
    const all = now.concat(was || []);
    const max = Math.max(0, ...all), min = Math.min(0, ...all), span = max - min || 1;
    const W = 420, H = 150, P = {l: 46, r: 6, t: 8, b: 20};
    const px = (i) => P.l + (W - P.l - P.r) * (n > 1 ? i / (n - 1) : 0), py = (v) => P.t + (max - v) / span * (H - P.t - P.b);
    const line = (a) => a.map((v, i) => (i ? 'L' : 'M') + px(i).toFixed(1) + ',' + py(v).toFixed(1)).join('');
    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="dv-chart" role="img" aria-label="Investors’ cash position by month, now and at the base">';
    [max, min].forEach((t) => { svg += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + py(t) + '" y2="' + py(t) + '" class="dv-grid"/><text x="' + (P.l - 5) + '" y="' + (py(t) + 4) + '" class="dv-ax" text-anchor="end">' + esc((t < 0 ? '−' : '') + k(Math.abs(t))) + '</text>'; });
    svg += '<line x1="' + P.l + '" x2="' + (W - P.r) + '" y1="' + py(0) + '" y2="' + py(0) + '" class="dv-base"/>';
    (res.forward || []).forEach((v, i) => { if (v > 0.5) svg += '<line x1="' + px(i).toFixed(1) + '" x2="' + px(i).toFixed(1) + '" y1="' + P.t + '" y2="' + (H - P.b) + '" stroke="#f47230" stroke-width="2" stroke-dasharray="2 3"/>'; });
    if (was && changed) svg += '<path d="' + line(was) + '" fill="none" stroke="#9aa3ad" stroke-width="2" stroke-dasharray="5 4"/>';
    svg += '<path d="' + line(now) + '" fill="none" stroke="#257de0" stroke-width="2.5" stroke-linejoin="round"/>';
    for (let i = 0; i < n; i += Math.max(1, Math.ceil(n / 6))) svg += '<text x="' + px(i).toFixed(1) + '" y="' + (H - 5) + '" class="dv-ax" text-anchor="middle">' + i + '</text>';
    svg += '</svg>';
    const key = '<div class="dv-lkey"><span><i style="background:#257de0"></i>Now</span>' + (changed ? '<span><i class="dash"></i>Base</span>' : '') + (ff > 0.5 ? '<span><i style="background:#f47230"></i>Forward funding payment</span>' : '') + '</div>';
    return '<div class="dv-lhead"><b>Results</b><span class="foot">' + (changed ? 'Change is against the base.' : 'At the base. Move a slider to see the change.') + '</span></div><div class="dv-lrows">' + rows + '</div>'
      + '<div class="dv-lchart"><span class="foot">Investors’ cash position by month</span>' + svg + key + '</div>';
  }
  const cumul = (a) => { let c = 0; return a.map((v) => (c += v)); };
  function summaryHtml(res) {
    const rl = D.residualLand(S);
    return warningsHtml(res) + verdict(res) + headline(res, rl)
      + '<div class="dv-2">' + barChart('cost', 'Money spent each month', res.costPre, res.dates, 'Building costs follow an S-curve.') + barChart('cum', 'Investors\' cash position', cumul(res.lfcf), res.dates, 'Below zero is money in; the lowest point is the most equity needed.') + '</div>';
  }
  function summaryLowerHtml(res) { return '<div class="dv-2">' + glance(res) + sourcesUses(res, true) + '</div>'; }
  function analysisHtml(res) {
    const rl = D.residualLand(S);
    return tiles(res, rl) + sensitivityHtml() + waterfallHtml(res);
  }

  // ---------- page ----------
  function compute() { return D.run(S); }
  function renderResults() {
    let res;
    try { res = compute(); } catch (e) { const t = document.getElementById('dv_sum_top'); if (t) t.innerHTML = '<p class="warn">Could not calculate: ' + esc(e.message) + '</p>'; return; }
    const put = (id, html) => { const n = document.getElementById(id); if (n) n.innerHTML = html; };
    put('dv_sum_top', summaryHtml(res));
    put('dv_sum_low', summaryLowerHtml(res));
    put('dv_live', liveHtml(res));
    if (view === 'cash') put('dv_cash', cashflowTable(res));
    if (view === 'analysis') put('dv_an', analysisHtml(res));
    const nm = document.getElementById('dv_name'); if (nm) nm.textContent = S.name || 'Development';
    document.querySelectorAll('#dev_body [data-scn]').forEach((b) => b.classList.toggle('on', b.dataset.scn === (S.scenario || 'base')));
  }
  function toolbar() {
    const tab = (id, label) => '<button type="button" data-view="' + id + '" class="' + (view === id ? 'on' : '') + '">' + label + '</button>';
    const scn = (id, label) => '<button type="button" data-scn="' + id + '" class="' + ((S.scenario || 'base') === id ? 'on' : '') + '">' + label + '</button>';
    return '<div class="dv-top"><div class="dv-title"><b id="dv_name">' + esc(S.name || 'Development') + '</b><span class="foot">' + esc(S.location || '') + '</span></div>'
      + '<div class="dv-seg dv-scn" role="group" aria-label="Scenario">' + scn('downside', 'Downside') + scn('base', 'Base case') + scn('upside', 'Upside') + '</div>'
      + '<div class="dv-seg dv-tabs" role="tablist">' + tab('summary', 'Summary') + tab('inputs', 'Inputs') + tab('cash', 'Cash flow') + tab('analysis', 'Analysis') + '</div>'
      + '<span class="spacer"></span>'
      + '<details class="dv-menu"><summary class="btn sec">File ▾</summary><div class="dv-menubody">'
      + '<button type="button" data-act="save">Save to a file</button><label>Open a saved file<input type="file" accept=".json,application/json" data-act="open" hidden></label>'
      + '<button type="button" data-act="csv">Download the cash flow (Excel)</button><hr><button type="button" data-act="example">Load the example</button><button type="button" data-act="exampleff">Load the forward funding example</button><button type="button" data-act="blank">Start blank</button></div></details>'
      + '</div><p class="foot" id="dv_msg"></p>';
  }
  function showView(el) {
    el.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== view; });
    el.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
    try { localStorage.setItem('ed_dev_view', view); } catch (e) { /* ignore */ }
  }
  function renderAll(el) {
    const res = compute();
    el.innerHTML = toolbar()
      + '<div data-pane="summary"><div id="dv_sum_top"></div>' + leversHtml() + '<div id="dv_sum_low"></div></div>'
      + '<div data-pane="inputs">' + inputsHtml(res) + '</div>'
      + '<div data-pane="cash"><div id="dv_cash"></div></div>'
      + '<div data-pane="analysis"><div id="dv_an"></div></div>';
    showView(el);
    renderResults();
  }
  function changed(el, rerenderInputs) {
    store();
    clearTimeout(timer);
    timer = setTimeout(() => { if (rerenderInputs) renderAll(el); else { renderResults(); refreshTiming(el); } }, 120);
  }
  // Keep the cost amounts in the timing table current without redrawing the inputs being typed in.
  function refreshTiming(el) {
    const res = compute();
    const rows = el.querySelectorAll('.dv-timing tbody tr');
    res.lines.forEach((l, i) => { const td = rows[i] && rows[i].children[2]; if (td) td.textContent = money(l.amount); const how = rows[i] && rows[i].children[1]; if (how) how.textContent = l.how + (l.overridden ? ' Calculated: ' + money(l.calculated) + '.' : ''); });
  }
  function msg(text) { const m = document.getElementById('dv_msg'); if (m) m.textContent = text; }

  function csv(res) {
    const P = []; for (let m = 0; m < res.n; m++) P.push(m);
    const line = (label, arr) => [label].concat(P.map((m) => Math.round((arr[m] || 0) * 100) / 100), [Math.round(sumArr(arr) * 100) / 100]);
    const neg = (a) => a.map((v) => -v);
    const rows = [['Development cash flow: ' + (S.name || '')], ['Scenario', res.scenario], [], ['Line'].concat(P.map((m) => 'M' + m + ' ' + res.dates[m]), ['Total'])];
    rows.push(['EXPENSES']); res.lines.forEach((l) => rows.push(line(l.label, neg(l.monthly))));
    rows.push(line('Total costs before finance', neg(res.costPre)), line('Loan fees', neg(res.finFees)), line('Interest', neg(res.interest)), line('Total costs including finance', neg(res.costAll)));
    rows.push(['SALES AND INCOME'], line('Home sales', res.sales), line('Forward-funded sales (milestone payments)', res.forward || []), line('Costs of sale', res.saleCosts), line('Rent after running costs', res.rentNoi), line('Value of kept homes at exit', res.capValue), line('Grant', res.grant), line('Net proceeds', res.proceeds));
    rows.push(['UNLEVERED FREE CASH FLOW'], line('Unlevered free cash flow', res.ufcf));
    rows.push(['FUNDING'], line('Equity paid in', res.equityIn));
    res.tranches.forEach((t) => { rows.push(line(t.name + ' drawn', t.drawn), line(t.name + ' repaid', neg(t.repaid)), line(t.name + ' interest', t.interest)); });
    rows.push(['LEVERED FREE CASH FLOW'], line('Levered free cash flow', res.lfcf), []);
    const R = res.returns;
    [['Sales value', R.gdv], ['Total cost', R.totalAll], ['Profit before finance (unlevered)', R.unleveredProfit], ['Project IRR (unlevered)', R.unleveredIrr], ['Profit after finance (levered)', R.leveredProfit], ['Equity IRR (levered)', R.leveredIrr], ['Equity multiple', R.equityMultiple], ['Most equity needed', R.peakEquity], ['Profit on sales value', R.profitOnGdv]].forEach((p) => rows.push(p));
    return rows.map((r) => r.map((v) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  }
  function download(name, text, type) {
    const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], {type}));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  const fileName = () => String(S.name || 'development').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 80) || 'development';

  function mount(el) {
    S = load();
    el.dataset.ready = '1';
    renderAll(el);
    el.addEventListener('input', (e) => {
      const t = e.target;
      if (t.dataset.lever) {
        // A slider: set the figure, show it beside the slider, and redraw on the next frame so results follow the drag.
        const path = t.dataset.lever, v = Number(t.value);
        set(S, path, v);
        const lever = levers().find((l) => l.path === path), out = el.querySelector('[data-leverout="' + path + '"]');
        if (lever && out) out.textContent = lever.show(v);
        el.querySelectorAll('[data-path="' + path + '"]').forEach((o) => { if (o.tagName !== 'SELECT') o.value = t.value; });
        clearTimeout(timer); timer = setTimeout(store, 250);
        cancelAnimationFrame(raf); raf = requestAnimationFrame(renderResults);
        return;
      }
      if (t.dataset.path) {
        const v = t.type === 'number' ? (t.value === '' ? null : Number(t.value)) : t.value;
        set(S, t.dataset.path, v);
        // The same input can appear twice (a quick lever and its section); keep both showing the same value.
        el.querySelectorAll('[data-path="' + t.dataset.path + '"]').forEach((o) => { if (o !== t && o.tagName !== 'SELECT') o.value = t.value; });
        changed(el, t.tagName === 'SELECT');
      } else if (t.dataset.u != null) {
        const u = S.units[+t.dataset.u]; if (!u) return;
        u[t.dataset.k] = t.type === 'number' ? (t.value === '' ? null : Number(t.value)) : t.value;
        changed(el, false);
      } else if (t.dataset.ov) {
        S.overrides = S.overrides || {};
        if (t.value === '') delete S.overrides[t.dataset.ov]; else S.overrides[t.dataset.ov] = Number(t.value);
        changed(el, false);
      }
    });
    el.addEventListener('change', (e) => {
      const t = e.target;
      if (t.tagName === 'SELECT') changed(el, true);
      if (t.dataset.act === 'open' && t.files && t.files[0]) {
        const r = new FileReader();
        r.onload = () => { try { const s = JSON.parse(r.result); if (!s || !Array.isArray(s.units)) throw new Error('not a development file'); S = D.normalise(s); base0 = null; store(); renderAll(el); msg('Opened ' + t.files[0].name + '.'); } catch (err) { msg('Could not open that file: ' + err.message); } };
        r.readAsText(t.files[0]);
      }
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.add) { const last = S.units[S.units.length - 1]; S.units.push(last ? Object.assign({}, last, {plot: (Number(last.plot) || S.units.length) + 1}) : {plot: 1, type: 'House', beds: 3, sqm: 90, psf: 350, tenure: 'sale', monthSold: 24, plotPrice: 0}); changed(el, true); }
      else if (b.dataset.copy != null) { const u = S.units[+b.dataset.copy]; S.units.splice(+b.dataset.copy + 1, 0, Object.assign({}, u, {plot: (Number(u.plot) || 0) + 1})); changed(el, true); }
      else if (b.dataset.del != null) { S.units.splice(+b.dataset.del, 1); changed(el, true); }
      else if (b.dataset.msadd) { S.forwardFunding = S.forwardFunding || {milestones: []}; S.forwardFunding.milestones.push({label: 'Milestone', month: 0, pct: 0}); changed(el, true); }
      else if (b.dataset.msdel != null) { S.forwardFunding.milestones.splice(+b.dataset.msdel, 1); changed(el, true); }
      else if (b.dataset.period) { period = b.dataset.period; renderResults(); }
      else if (b.dataset.view) { view = b.dataset.view; showView(el); renderResults(); }
      else if (b.dataset.scn) { S.scenario = b.dataset.scn; store(); el.querySelectorAll('select[data-path="scenario"]').forEach((o) => { o.value = S.scenario; }); renderResults(); }
      else if (b.dataset.act === 'levers0') { Object.keys(base0 || {}).forEach((path) => set(S, path, base0[path])); store(); renderAll(el); msg('Sliders are back at the base.'); }
      else if (b.dataset.act === 'leverskeep') { rebase(); renderAll(el); msg('These figures are now the base.'); }
      else if (b.dataset.act === 'exampleff') { S = D.normalise(D.exampleForward()); base0 = null; view = 'summary'; store(); renderAll(el); msg('Forward funding example loaded.'); }
      else if (b.dataset.act === 'example') { S = D.normalise(D.example()); base0 = null; store(); renderAll(el); msg('Example loaded.'); }
      else if (b.dataset.act === 'blank') { S = D.normalise({name: 'New development', units: []}); base0 = null; store(); renderAll(el); msg('Blank appraisal started.'); }
      else if (b.dataset.act === 'save') { download(fileName() + '.json', JSON.stringify(S, null, 2), 'application/json'); msg('Saved to your downloads.'); }
      else if (b.dataset.act === 'csv') { download(fileName() + '_cash_flow.csv', csv(compute()), 'text/csv'); msg('Cash flow downloaded.'); }
    });
    el.addEventListener('mousemove', (e) => {
      const t = e.target.closest('[data-tip]'); const wrap = e.target.closest('.dv-chartwrap');
      el.querySelectorAll('.dv-tip').forEach((tip) => { if (!wrap || tip.parentNode !== wrap) tip.hidden = true; });
      if (!t || !wrap) return;
      const tip = wrap.querySelector('.dv-tip'), box = wrap.getBoundingClientRect();
      tip.textContent = t.dataset.tip; tip.hidden = false;
      tip.style.left = Math.min(box.width - 180, Math.max(0, e.clientX - box.left + 12)) + 'px'; tip.style.top = Math.max(0, e.clientY - box.top - 34) + 'px';
    });
    el.addEventListener('mouseleave', () => el.querySelectorAll('.dv-tip').forEach((tip) => { tip.hidden = true; }));
    el.addEventListener('toggle', (e) => { const d = e.target; if (d.dataset && d.dataset.sec) { if (d.open) openSecs.add(d.dataset.sec); else openSecs.delete(d.dataset.sec); } }, true);
  }

  const CSS = '.dv-off{display:none!important}#deal_mode{margin:14px 24px 0}#dev_body{padding:0 24px 24px}.dm-switch{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:#fff}'
    + '.dm-switch button{border:0;background:#fff;padding:8px 18px;cursor:pointer;font:600 14px/1.2 inherit;color:var(--ink);text-align:left}.dm-switch button small{display:block;font-weight:400;font-size:11px;color:var(--mut)}'
    + '.dm-switch button.on{background:var(--acc);color:#fff}.dm-switch button.on small{color:#dbe6ff}.dm-switch button+button{border-left:1px solid var(--line)}'
    + '#dev_body{display:grid;gap:14px;min-width:0}#dev_body[hidden]{display:none}#dev_body input,#dev_body select{color:#1748b5}#dev_body .dlf input,#dev_body .dlf select{width:100%}'
    + '#dev_body .dv-mini{padding:2px 8px;font-size:12px}#dev_body .dv-units td,#dev_body .dv-timing td,#dev_body .dv-tr td{vertical-align:middle}'
    + '#dev_body .kpi small{color:var(--mut);display:block}#dev_body .kpi b{font-size:20px;display:block;margin:2px 0}.dv-st{display:inline-block;margin-top:4px;font-size:11px;font-weight:600}.dv-st.ok{color:var(--good)}.dv-st.no{color:var(--bad)}'
    + '#dev_body .banner{display:flex;padding:12px 14px;border-radius:8px;border:1px solid var(--line);background:#fff}#dev_body .banner.ok{border-left:4px solid var(--good)}#dev_body .banner.no{border-left:4px solid var(--bad)}#dev_body .banner .sub{color:var(--mut);margin-top:4px}'
    + '.dv-tot td{font-weight:700;border-top:2px solid var(--line)}.dv-2{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}@media(max-width:800px){.dv-2{grid-template-columns:1fr}}'
    + '.dv-cf{max-height:640px}.dv-cf td,.dv-cf th{font-variant-numeric:tabular-nums;font-size:12px;padding:4px 7px}.dv-cf .dv-lab{text-align:left;position:sticky;left:0;background:#fff;min-width:230px;white-space:normal;z-index:1}'
    + '.dv-cf thead th{position:sticky;top:0;background:#f7f9fb;z-index:2}.dv-cf thead th.dv-lab{z-index:3}.dv-head td{background:#eef3fb!important;font-weight:700;color:var(--ink)}.dv-sub td{font-weight:600;border-top:1px solid #cfd6df}'
    + '.dv-key td{font-weight:700;background:#f5f8ff}.dv-key td.dv-lab{background:#f5f8ff}.dv-cum td{color:var(--mut);font-style:italic}.dv-totc{font-weight:600;border-left:1px solid var(--line)}.dz{color:#c3c9d1}'
    + '.dv-neg{color:var(--bad)}.dv-base-cell{outline:2px solid var(--acc);outline-offset:-2px}.dv-warn .warn{margin:4px 0}'
    + '#dev_body,#dev_body>*{min-width:0;max-width:100%}#dev_body>.card,#dev_body .g2>.card{overflow:hidden}#dev_body .dv-x{overflow-x:auto;max-width:100%}'
    + '#dev_body table.dv-in{width:auto}#dev_body table.dv-in th{text-align:left;white-space:normal;vertical-align:bottom;font-size:11px}#dev_body table.dv-in td{text-align:left;padding:3px 4px}'
    + '#dev_body td.dv-how{white-space:normal;min-width:220px;max-width:300px}#dev_body td.dv-amt{text-align:right;font-variant-numeric:tabular-nums;min-width:90px}'
    + 'body.ios-deal #dev_body td input,body.ios-deal #dev_body td select,#dev_body td input,#dev_body td select{min-height:30px;height:30px;padding:3px 6px;font-size:13px;border-radius:6px;border:1px solid var(--line);background:#fff}'
    + 'body.ios-deal #dev_body td input:not([style*=width]){width:90px}body.ios-deal #dev_body td select{width:auto}'
    + 'body.ios-deal #dev_body .dlf input,body.ios-deal #dev_body .dlf select{min-height:36px;padding:6px 8px;font-size:14px;background:#fff;border:1px solid var(--line);border-radius:6px}'
    + '.dv-top{display:flex;flex-wrap:wrap;align-items:center;gap:10px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px 14px;position:sticky;top:0;z-index:5}'
    + '.dv-title b{display:block;font-size:17px}.dv-seg{display:inline-flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}.dv-seg button{border:0;background:#fff;padding:7px 12px;cursor:pointer;font:600 13px inherit;color:var(--ink)}'
    + '.dv-seg button+button{border-left:1px solid var(--line)}.dv-seg button.on{background:var(--acc);color:#fff}.dv-menu{position:relative}.dv-menu>summary{list-style:none;cursor:pointer}.dv-menu>summary::-webkit-details-marker{display:none}'
    + '.dv-menubody{position:absolute;right:0;top:110%;background:#fff;border:1px solid var(--line);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.12);padding:6px;display:grid;min-width:240px;z-index:6}'
    + '.dv-menubody button,.dv-menubody label{border:0;background:none;text-align:left;padding:8px 10px;cursor:pointer;font:inherit;border-radius:6px}.dv-menubody button:hover,.dv-menubody label:hover{background:#f2f5fa}.dv-menubody hr{border:0;border-top:1px solid var(--line);margin:4px 0}'
    + '#dev_body [data-pane]{display:grid;gap:14px}#dev_body [data-pane][hidden]{display:none}#dv_sum_top,#dv_sum_low{display:grid;gap:14px}'
    + '.dv-kpis{grid-template-columns:repeat(auto-fit,minmax(170px,1fr))}#dev_body .dv-big b{font-size:26px}#dev_body table.dv-glance{width:100%;table-layout:fixed}#dev_body .dv-glance td{text-align:left;white-space:normal;overflow-wrap:anywhere}.dv-glance td+td{text-align:right;font-weight:600}'
    + '.dv-sec>summary{cursor:pointer;display:flex;gap:10px;align-items:baseline;list-style:none}.dv-sec>summary::before{content:"▸";color:var(--mut)}.dv-sec[open]>summary::before{content:"▾"}.dv-sec>summary::-webkit-details-marker{display:none}.dv-secbody{margin-top:10px}.dv-intro{margin:0}'
    + '.dv-pgrid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:22px;align-items:start}@media(max-width:900px){.dv-pgrid{grid-template-columns:minmax(0,1fr)}}.dv-pgroup{margin:14px 0 6px;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--mut)}.dv-pgroup:first-child{margin-top:0}.dv-slide{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 10px;align-items:baseline;padding:7px 0}.dv-slab{font-size:14px;color:var(--ink)}.dv-slide output{font-size:14px;font-weight:650;color:var(--ink);font-variant-numeric:tabular-nums;text-align:right}#dev_body .dv-slide input[type=range]{grid-column:1/-1;width:100%;margin:2px 0 0;height:28px;min-height:0;padding:0;border:0;background:none;accent-color:#257de0;cursor:pointer}.dv-live{position:sticky;top:76px;background:#f5f8fc;border:1px solid var(--line);border-radius:12px;padding:14px 16px}.dv-lhead{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline;margin-bottom:6px}.dv-lhead b{font-size:15px}.dv-lrow{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:baseline;padding:6px 0;border-top:1px solid #e3e9f1}.dv-lrow:first-child{border-top:0}.dv-lrow span{font-size:13px;color:var(--mut)}.dv-lrow b{font-size:17px;font-variant-numeric:tabular-nums;text-align:right}.dv-lrow small.dv-d{grid-column:1/-1;text-align:right;font-size:12px;color:var(--mut);font-variant-numeric:tabular-nums;min-height:15px}.dv-lrow small.dv-d.up{color:#0a6b3d}.dv-lrow small.dv-d.down{color:#b3261e}.dv-lchart{margin-top:10px;border-top:1px solid #e3e9f1;padding-top:8px}.dv-lkey{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--mut);margin-top:4px}.dv-lkey i{display:inline-block;width:14px;height:3px;border-radius:2px;margin-right:6px;vertical-align:middle}.dv-lkey i.dash{background:repeating-linear-gradient(90deg,#9aa3ad 0 5px,transparent 5px 9px)}.dv-link{border:0;background:none;padding:0;font:inherit;color:#1748b5;text-decoration:underline;cursor:pointer}.dv-pnone{margin:0 0 8px}'
    + '.dv-chartwrap{position:relative}.dv-chart{width:100%;height:auto;display:block}.dv-chart .dv-bar{fill:#257de0}.dv-chart .dv-bar.neg{fill:#257de0;opacity:.55}.dv-chart .dv-grid{stroke:#eef0f3;stroke-width:1}'
    + '.dv-chart .dv-base{stroke:#9aa3ad;stroke-width:1}.dv-chart .dv-ax{font-size:10px;fill:var(--mut)}.dv-tip{position:absolute;pointer-events:none;background:#1a1f2b;color:#fff;font-size:12px;padding:4px 8px;border-radius:4px;white-space:nowrap}';

  window.DevUI = {mount, setMode, csv: function () { return csv(compute()); }};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installSwitch); else installSwitch();
  // The deal page is shown later by the navigation; install the switch whenever it appears.
  const watch = setInterval(() => { if (document.getElementById('deal_view')) { installSwitch(); if (document.getElementById('deal_mode')) clearInterval(watch); } }, 500);
})();
