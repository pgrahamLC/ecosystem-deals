/* Decisions and Actions, the IC assessment tab, presentation mode and the IC paper. */
(function () {
  'use strict';
  const LCP = window.LCP, P = LCP.P, ST = LCP.ST, S = LCP.S;
  const esc = LCP.esc, money = LCP.money, pct = LCP.pct, times = LCP.times, day = LCP.day, pill = LCP.pill, NA = LCP.NA;
  const today = LCP.today;
  const OUTCOMES = ['Proceed', 'Conditional', 'Hold', 'Decline'];
  const CP_STATUS = ['Open', 'Satisfied', 'Waived by IC'];

  // ---------- conditions precedent: derived from the model and the readiness gaps ----------
  function conditions(d) {
    const out = [];
    if (d.uw && d.uw.ok) {
      d.uw.run.gates.gates.filter(function (g) { return g.status === 'amber'; }).forEach(function (g) { out.push({key: 'gate' + g.n, text: 'Hurdle ' + g.n + ' (' + g.name + '): ' + (g.evidence && !/^None/.test(g.evidence) ? g.evidence : g.valueText), source: 'Model'}); });
      d.rec.why.slice(1).forEach(function (w, i) { if (d.rec.key === 'conditional') out.push({key: 'rec' + i, text: w, source: 'Recommendation'}); });
    }
    const rd = P.readiness(d, S.data.gates, ST.deal(d.id));
    rd.gaps.forEach(function (g) { out.push({key: 'ready-' + g.key, text: g.label + ': ' + g.basis + ' Owner: ' + g.owner + '.', source: 'Readiness'}); });
    return out;
  }
  LCP.conditions = conditions;

  // ---------- IC assessment tab on a deal ----------
  LCP.icTab = function (d) {
    const reg = ST.deal(d.id), c = P.caseFor(d, null, S.data.gates), cps = conditions(d), cpReg = reg.cps || {};
    const fails = c.gates.filter(function (g) { return g.status === 'fail'; });
    const ch = reg.challenges || [], hist = reg.decisions || [];
    const openCh = ch.filter(function (x) { return x.status !== 'Resolved'; }).length;
    const canEdit = LCP.can('edit'), canDecide = LCP.can('decide');
    const grp = {return: 'Return', debt: 'Debt', risk: 'Risk'};
    const counts = {pass: 0, amber: 0, fail: 0};
    c.gates.forEach(function (g) { counts[g.status] = (counts[g.status] || 0) + 1; });
    return (fails.length ? '<div class="alert"><b>Critical failure' + (fails.length > 1 ? 's' : '') + ':</b> ' + fails.map(function (g) { return 'hurdle ' + g.n + ' ' + esc(g.name.toLowerCase()) + ' (' + esc(g.value) + ' vs ' + esc(g.threshold) + ')'; }).join('; ') + '. No gate is waived.</div>' : '')
      + '<div class="grid g-main"><div>'
      + '<div class="card"><div class="card-h"><h2>Investment criteria assessment</h2><span class="note">' + counts.pass + ' Pass · ' + counts.amber + ' Conditional · ' + counts.fail + ' Fail · thresholds from gates.json (' + day(S.data.gates.updated) + ')</span></div>'
      + '<div class="tw" style="border:0"><table class="tight gates"><thead><tr><th>#</th><th>Hurdle</th><th class="st">Status</th><th>Result</th><th>Threshold</th></tr></thead><tbody>'
      + ['return', 'debt', 'risk'].map(function (k) {
        return '<tr class="sub"><td colspan="5">' + grp[k] + '</td></tr>' + c.gates.filter(function (g) { return g.group === k; }).map(function (g) { return '<tr><td>' + g.n + '</td><td><b>' + esc(g.name) + '</b></td><td class="st">' + LCP.statusPill(g.status) + '</td><td>' + esc(g.value) + '</td><td style="color:var(--mut);font-size:12.5px">' + esc(g.threshold) + '</td></tr>'; }).join('');
      }).join('') + '</tbody></table></div></div>'
      + '<div class="card"><div class="card-h"><h2>Conditions precedent</h2><span class="note">' + cps.filter(function (x) { return (cpReg[x.key] || 'Open') === 'Open'; }).length + ' open of ' + cps.length + '</span></div><ul class="list">'
      + cps.map(function (x) {
        const st = cpReg[x.key] || 'Open';
        return '<li><div class="main"><div>' + esc(x.text) + '</div><div class="d">' + esc(x.source) + '</div></div><select class="in" data-cp="' + esc(x.key) + '"' + (canEdit ? '' : ' disabled') + '>' + CP_STATUS.map(function (s) { return '<option' + (s === st ? ' selected' : '') + (s === 'Waived by IC' && !canDecide ? ' disabled' : '') + '>' + s + '</option>'; }).join('') + '</select></li>';
      }).join('') + '</ul></div>'
      + '</div><div>'
      + '<div class="card"><div class="card-h"><h2>Record IC decision</h2>' + LCP.recPill(d.rec) + '</div>'
      + (openCh || !ch.length ? '<div class="alert warn" style="margin-bottom:12px">' + (!ch.length ? 'No independent challenge of the assumptions is recorded. Record at least one before approval.' : openCh + ' challenge' + (openCh > 1 ? 's are' : ' is') + ' unresolved.') + '</div>' : '')
      + (canDecide ? '<div class="grid" style="gap:10px"><label class="field">Outcome<select class="in" id="dec-out">' + OUTCOMES.map(function (o) { return '<option' + (o === d.rec.label ? ' selected' : '') + '>' + o + '</option>'; }).join('') + '</select></label>'
        + '<label class="field">Rationale and conditions<textarea class="in" id="dec-why" placeholder="Why, and on what conditions"></textarea></label>'
        + '<label class="field">Approvers present<input class="in" id="dec-who" placeholder="Names of IC members"></label>'
        + '<label class="field">Approved price ceiling (£)<input class="in" id="dec-price" inputmode="numeric" value="' + (d.ceiling ? Math.round(Math.min(d.ceiling, d.asking)) : '') + '"></label>'
        + '<button class="btn pri" id="dec-save">Record decision</button></div>'
        : '<p class="missing">Switch to the IC member role to record a decision.</p>')
      + '<div class="prio-h" style="margin-top:16px">Required approvals</div><ul class="list">'
      + '<li><div class="main"><div class="t">Investment Committee</div><div class="d">' + (d.decision ? esc(d.decision.outcome) + ' · ' + day(d.decision.date) : 'Not yet tabled') + '</div></div>' + pill(d.decision ? 'good' : 'muted', d.decision ? 'Recorded' : 'Pending') + '</li>'
      + '<li><div class="main"><div class="t">Equity multiple scale and Phase 1 cheque (gates 4 and 6)</div><div class="d">IC ratification scheduled December 2026</div></div>' + pill('warn', 'Pending') + '</li>'
      + '<li><div class="main"><div class="t">Lease counterparty sign-off</div><div class="d">' + (d.partner ? esc(d.partner.name) : 'No operator identified') + '</div></div>' + pill(d.partner ? 'warn' : 'bad', d.partner ? 'Pending' : 'Gap') + '</li></ul>'
      + '<div class="prio-h">Decision history <span class="c">' + hist.length + '</span></div>'
      + (hist.length ? '<ul class="list">' + hist.slice().reverse().map(function (h) { return '<li><div class="main"><div class="t">' + esc(h.outcome) + (h.price ? ' at up to ' + money(+h.price, true) : '') + '</div><div class="d">' + esc(h.rationale || '') + '</div><div class="d">' + esc(h.approvers || '') + ' · recorded by ' + esc(h.by) + ' · ' + day(h.ts) + ' · model said ' + esc(h.modelRec) + '</div></div></li>'; }).join('') + '</ul>' : '<p class="missing" style="margin:4px 0">No decisions recorded.</p>')
      + '</div>'
      + '<div class="card"><div class="card-h"><h2>Independent challenge</h2><span class="note">' + ch.length + ' recorded</span></div>'
      + (ch.length ? '<ul class="list">' + ch.map(function (x, i) { return '<li><div class="main"><div class="t">' + esc(x.assumption) + '</div><div class="d">' + esc(x.challenge) + '</div><div class="d">Reviewer ' + esc(x.reviewer || x.by) + ' · ' + day(x.ts) + (x.response ? ' · Response: ' + esc(x.response) : '') + '</div></div>'
        + (canEdit && x.status !== 'Resolved' ? '<button class="btn sm" data-resolve="' + i + '">Resolve</button>' : pill(x.status === 'Resolved' ? 'good' : 'warn', x.status || 'Open')) + '</li>'; }).join('') + '</ul>' : '')
      + (canEdit ? '<div class="grid" style="gap:8px;margin-top:10px"><select class="in" id="ch-a"><option>Rent to Laurito</option><option>Bedroom count</option><option>Purchase price</option><option>Operating costs</option><option>Refurbishment and EPC</option><option>Exit yield</option><option>Financing cost</option><option>Lease term and counterparty</option><option>Demand evidence</option><option>Other</option></select>'
        + '<textarea class="in" id="ch-t" placeholder="The challenge, and the evidence that would answer it"></textarea><input class="in" id="ch-r" placeholder="Reviewer (independent of the deal owner)"><button class="btn" id="ch-add">Add challenge</button></div>' : '')
      + '</div></div></div>';
  };
  LCP.icAfter = function (d) {
    document.querySelectorAll('[data-cp]').forEach(function (s) { s.onchange = function () { ST.setDeal(d.id, 'cps.' + s.dataset.cp, s.value === 'Open' ? null : s.value); LCP.route(); }; });
    const save = document.getElementById('dec-save');
    if (save) save.onclick = function () {
      const out = document.getElementById('dec-out').value, why = document.getElementById('dec-why').value.trim();
      if (!why) { document.getElementById('dec-why').focus(); return; }
      const item = {outcome: out, rationale: why, approvers: document.getElementById('dec-who').value.trim(), price: document.getElementById('dec-price').value.replace(/[^0-9.]/g, ''), modelRec: d.rec.label, modelIrr: d.irrLev, modelCeiling: d.ceiling};
      ST.pushDeal(d.id, 'decisions', item);
      ST.setDeal(d.id, 'decision', {outcome: out, date: new Date().toISOString(), by: ST.who()});
      if (out === 'Decline') ST.setDeal(d.id, 'stage', 'passed', 'IC declined');
      else if (out === 'Proceed' && P.STAGE_INDEX[d.stage] < P.STAGE_INDEX.offer) ST.setDeal(d.id, 'stage', 'offer', 'IC approved');
      LCP.route();
    };
    const add = document.getElementById('ch-add');
    if (add) add.onclick = function () {
      const t = document.getElementById('ch-t').value.trim();
      if (!t) { document.getElementById('ch-t').focus(); return; }
      ST.pushDeal(d.id, 'challenges', {assumption: document.getElementById('ch-a').value, challenge: t, reviewer: document.getElementById('ch-r').value.trim(), status: 'Open'});
      LCP.route();
    };
    document.querySelectorAll('[data-resolve]').forEach(function (b) {
      b.onclick = function () {
        const list = (ST.deal(d.id).challenges || []).slice(), i = +b.dataset.resolve;
        list[i] = Object.assign({}, list[i], {status: 'Resolved', resolvedBy: ST.who(), resolvedAt: new Date().toISOString()});
        ST.setDeal(d.id, 'challenges', list, 'challenge resolved');
        LCP.route();
      };
    });
  };

  // ======================================================================
  // 05 DECISIONS AND ACTIONS
  // ======================================================================
  function allActions() {
    const reg = ST.get().actions;
    const ws = (S.workshop.actions || []).map(function (a) { return Object.assign({status: 'Not started', owner: '', deadline: ''}, a, reg[a.id] || {}, {kind: 'Workshop'}); });
    const custom = Object.keys(reg).filter(function (id) { return reg[id].custom; }).map(function (id) { return Object.assign({id: id, status: 'Not started', kind: 'Added'}, reg[id]); });
    return ws.concat(custom);
  }
  LCP.allActions = allActions;
  const ACT_STATUS = ['Not started', 'In progress', 'Blocked', 'Done'];
  LCP.view('decisions', function (args) {
    const tab = args[0] || 'register';
    const tabs = [['register', 'IC register'], ['actions', 'Action tracker'], ['governance', 'Governance and audit']];
    const head = LCP.head('05 · Decisions and Actions', 'Decisions and execution', 'What the Investment Committee must decide, what has been decided, and who is doing what by when.', '')
      + '<nav class="tabs">' + tabs.map(function (t) { return '<a href="#decisions/' + t[0] + '"' + (t[0] === tab ? ' class="on"' : '') + '>' + t[1] + '</a>'; }).join('') + '</nav>';
    return head + ({register: registerTab, actions: actionsTab, governance: governanceTab}[tab] || registerTab)();
  });
  function registerTab() {
    const need = S.deals.filter(function (d) { return P.needsDecision(d, S.asm, today); }).sort(function (a, b) { return a.rec.order - b.rec.order || (a.risk.points || 0) - (b.risk.points || 0); });
    const done = [];
    Object.keys(ST.get().deals).forEach(function (id) { (ST.get().deals[id].decisions || []).forEach(function (h) { done.push({id: id, h: h, d: S.byId[id]}); }); });
    done.sort(function (a, b) { return String(b.h.ts).localeCompare(String(a.h.ts)); });
    return '<div class="card"><div class="card-h"><h2>Awaiting decision</h2><span class="note">' + need.length + ' deals · Proceed and Conditional with no decision, and Hold deals with a deadline in ' + S.asm.decisionsWindowDays + ' days</span></div>'
      + '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>Deal</th><th>Model recommendation</th><th class="n">Asking</th><th class="n">Max price</th><th class="n">Lev. IRR</th><th>Risk</th><th>Conditions</th><th>Deadline</th><th></th></tr></thead><tbody>'
      + need.map(function (d) { const cps = conditions(d), open = cps.filter(function (x) { return !(ST.deal(d.id).cps || {})[x.key]; }).length; return '<tr class="click" data-deal="' + esc(d.id) + '"><td><div class="t">' + esc(LCP.shortName(d.name)) + '</div><div class="d">' + esc(d.city) + '</div></td><td>' + LCP.recPill(d.rec) + '</td><td class="n">' + money(d.asking) + '</td><td class="n">' + money(d.ceiling) + '</td><td class="n">' + pct(d.irrLev) + '</td><td>' + LCP.riskPill(d.risk) + '</td><td>' + open + ' open</td><td>' + (d.deadline ? day(d.deadline) : NA) + '</td><td><a class="btn sm" href="#deal/' + encodeURIComponent(d.id) + '/ic">Assess</a></td></tr>'; }).join('')
      + '</tbody></table></div></div>'
      + '<div class="card"><div class="card-h"><h2>Decision log</h2><span class="note">' + done.length + ' recorded on this register</span></div>'
      + (done.length ? '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>Date</th><th>Deal</th><th>Decision</th><th>Model said</th><th class="n">Approved ceiling</th><th>Rationale</th><th>Approvers</th><th>Recorded by</th></tr></thead><tbody>'
        + done.map(function (x) { return '<tr><td>' + day(x.h.ts) + '</td><td>' + (x.d ? '<a href="#deal/' + encodeURIComponent(x.id) + '/ic">' + esc(LCP.shortName(x.d.name)) + '</a>' : esc(x.id) + ' <span class="missing">(no longer live)</span>') + '</td><td><b>' + esc(x.h.outcome) + '</b></td><td>' + esc(x.h.modelRec) + '</td><td class="n">' + (x.h.price ? money(+x.h.price, true) : NA) + '</td><td>' + esc(x.h.rationale) + '</td><td>' + esc(x.h.approvers || '') + '</td><td>' + esc(x.h.by) + '</td></tr>'; }).join('') + '</tbody></table></div>'
        : '<p class="missing">No decisions recorded yet. Decisions are recorded on each deal\'s IC assessment tab by an IC member.</p>') + '</div>';
  }
  function actionsTab() {
    const list = allActions(), canEdit = LCP.can('edit');
    const ids = list.map(function (a) { return a.id; });
    const dealActs = S.deals.filter(function (d) { return P.isActive(d) && (d.rec.key === 'proceed' || d.rec.key === 'conditional' || d.owner || !d.nextActionDefault); });
    const cnt = function (st) { return list.filter(function (a) { return a.status === st; }).length; };
    return '<div class="kpis" style="grid-template-columns:repeat(5,1fr)">' + LCP.kpi('Workshop actions', list.length, cnt('Done') + ' done') + LCP.kpi('In progress', cnt('In progress')) + LCP.kpi('Blocked', cnt('Blocked'))
      + LCP.kpi('Overdue', list.filter(function (a) { return a.deadline && a.deadline < today && a.status !== 'Done'; }).length) + LCP.kpi('Unassigned', list.filter(function (a) { return !a.owner; }).length, 'Owners were not set at the workshop') + '</div>'
      + '<div class="card"><div class="card-h"><h2>Workshop execution tracker</h2><span class="note">Mack Living / Laurito Capital Dashboard and Tech Platform Workshop · <button class="btn sm" id="act-csv">Export action register</button></span></div>'
      + '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>#</th><th>Action</th><th>Priority</th><th>Owner</th><th>Deadline</th><th>Status</th><th>Depends on</th><th>Expected deliverable</th><th>Modules · deals</th></tr></thead><tbody>'
      + list.map(function (a) {
        const blocked = (a.dependsOn || []).filter(function (x) { const dep = list.find(function (y) { return y.id === x; }); return dep && dep.status !== 'Done'; });
        const over = a.deadline && a.deadline < today && a.status !== 'Done';
        return '<tr><td>' + esc(a.rank || '·') + '</td><td style="min-width:240px"><b>' + esc(a.title) + '</b></td><td>' + pill(a.priority === 'Critical' ? 'bad' : a.priority === 'High' ? 'warn' : 'neutral', a.priority || 'Medium', true) + '</td>'
          + '<td><input class="in" data-act="' + a.id + '" data-field="owner" value="' + esc(a.owner || '') + '" placeholder="Unassigned" style="width:130px"' + (canEdit ? '' : ' disabled') + '></td>'
          + '<td><input class="in" type="date" data-act="' + a.id + '" data-field="deadline" value="' + esc(a.deadline || '') + '"' + (canEdit ? '' : ' disabled') + (over ? ' style="border-color:var(--bad)"' : '') + '></td>'
          + '<td><select class="in" data-act="' + a.id + '" data-field="status"' + (canEdit ? '' : ' disabled') + '>' + ACT_STATUS.map(function (s) { return '<option' + (s === a.status ? ' selected' : '') + '>' + s + '</option>'; }).join('') + '</select></td>'
          + '<td>' + ((a.dependsOn || []).length ? a.dependsOn.map(function (x) { return '<span class="tag"' + (blocked.indexOf(x) >= 0 ? ' style="color:var(--warn)"' : '') + '>' + esc(x) + '</span>'; }).join(' ') : '<span class="missing">None</span>') + '</td>'
          + '<td style="min-width:220px;font-size:12.5px">' + esc(a.deliverable || '') + '</td>'
          + '<td style="font-size:12px">' + (a.modules || []).map(function (m) { return '<a href="#' + m + '">' + esc({intel: 'Intelligence', analysis: 'Analysis', pipeline: 'Pipeline', decisions: 'Decisions'}[m] || m) + '</a>'; }).join(', ')
          + '<br><input class="in" data-act="' + a.id + '" data-field="deals" value="' + esc(a.deals || '') + '" placeholder="Linked deal postcodes" style="width:150px;margin-top:4px"' + (canEdit ? '' : ' disabled') + '></td></tr>';
      }).join('') + '</tbody></table></div>'
      + (canEdit ? '<div class="filters" style="margin:12px 0 0"><input class="in" id="na-t" placeholder="New action" style="flex:1;min-width:240px"><select class="in" id="na-p"><option>High</option><option>Critical</option><option>Medium</option></select><input class="in" id="na-d" placeholder="Expected deliverable" style="width:240px"><button class="btn" id="na-add">Add action</button></div>' : '')
      + '<p style="font-size:12px;color:var(--mut);margin:10px 0 0">Action ids for dependencies: ' + esc(ids.join(', ')) + '. Owners and deadlines were not recorded at the workshop, so none is filled in for you.</p></div>'
      + '<div class="card"><div class="card-h"><h2>Deal actions</h2><span class="note">Next action for each live deal that clears the numbers or has an owner</span></div>'
      + '<div class="tw" style="border:0"><table class="tight"><thead><tr><th>Deal</th><th>Stage</th><th>Owner</th><th>Next action</th><th>Deadline</th></tr></thead><tbody>'
      + dealActs.map(function (d) { return '<tr><td><a href="#deal/' + encodeURIComponent(d.id) + '">' + esc(LCP.shortName(d.name)) + '</a></td><td>' + esc(LCP.stageLabel(d.stage)) + '</td>'
        + '<td><input class="in" data-dact="' + esc(d.id) + '" data-field="owner" value="' + esc(d.owner || '') + '" placeholder="Unassigned" style="width:130px"' + (canEdit ? '' : ' disabled') + '></td>'
        + '<td><input class="in" data-dact="' + esc(d.id) + '" data-field="nextAction" value="' + esc(d.nextActionDefault ? '' : d.nextAction) + '" placeholder="' + esc(d.nextAction) + '" style="width:100%;min-width:260px"' + (canEdit ? '' : ' disabled') + '></td>'
        + '<td><input class="in" type="date" data-dact="' + esc(d.id) + '" data-field="deadline" value="' + esc(ST.deal(d.id).deadline || '') + '"' + (canEdit ? '' : ' disabled') + '>' + (d.deadlineFromAuction ? '<div class="d">Auction ' + day(d.deadline) + '</div>' : '') + '</td></tr>'; }).join('')
      + '</tbody></table></div></div>';
  }
  LCP.view('decisions').after = function (args) {
    const tab = args[0] || 'register';
    if (tab === 'actions') {
      document.querySelectorAll('[data-act]').forEach(function (el) { el.onchange = function () { ST.setAction(el.dataset.act, el.dataset.field, el.value.trim()); if (el.dataset.field !== 'deals') LCP.route(); }; });
      document.querySelectorAll('[data-dact]').forEach(function (el) { el.onchange = function () { ST.setDeal(el.dataset.dact, el.dataset.field, el.value.trim()); }; });
      const add = document.getElementById('na-add');
      if (add) add.onclick = function () { const t = document.getElementById('na-t').value.trim(); if (!t) return; ST.addAction({title: t, priority: document.getElementById('na-p').value, deliverable: document.getElementById('na-d').value.trim(), status: 'Not started', modules: []}); LCP.route(); };
      const ex = document.getElementById('act-csv');
      if (ex) ex.onclick = function () {
        const rows = [['Id', 'Rank', 'Action', 'Priority', 'Owner', 'Deadline', 'Status', 'Depends on', 'Expected deliverable', 'Modules', 'Linked deals']]
          .concat(allActions().map(function (a) { return [a.id, a.rank || '', a.title, a.priority, a.owner || 'Unassigned', a.deadline || '', a.status, (a.dependsOn || []).join(' '), a.deliverable || '', (a.modules || []).join(' '), a.deals || '']; }));
        LCP.download('laurito-action-register-' + today + '.csv', P.csv(rows), 'text/csv');
      };
    }
    if (tab === 'governance') {
      const ex = document.getElementById('reg-exp'); if (ex) ex.onclick = function () { LCP.download('laurito-platform-register-' + today + '.json', ST.exportJson(), 'application/json'); };
      const au = document.getElementById('aud-csv'); if (au) au.onclick = function () { LCP.download('laurito-audit-trail-' + today + '.csv', P.csv([['When', 'Who', 'Item', 'Field', 'From', 'To', 'Note']].concat(ST.get().audit.map(function (r) { return [r.ts, r.by, r.entity, r.field, JSON.stringify(r.from), JSON.stringify(r.to), r.note]; }))), 'text/csv'); };
      const im = document.getElementById('reg-imp');
      if (im) im.onchange = function () { const f = im.files[0]; if (!f) return; f.text().then(function (t) { try { ST.importJson(t); LCP.route(); } catch (e) { document.getElementById('reg-msg').textContent = 'Not imported: ' + e.message; } }); };
      const nm = document.getElementById('user-name'); if (nm) nm.onchange = function () { ST.setUser({name: nm.value.trim()}); };
    }
  };
  function governanceTab() {
    const g = S.data.gates, t = window.GatesModel.thresholds(g), D = window.EngineModel.DEFAULTS, reg = ST.get();
    const thr = [
      ['Unlevered IRR', pct(t.unleveredIrr), 'gilts + ' + g.spreadsBp.unleveredIrr + 'bp'], ['Levered IRR', pct(t.leveredIrr), 'gilts + ' + g.spreadsBp.leveredIrr + 'bp'], ['Equity multiple', times(t.multiple), 'Scale awaiting IC ratification'],
      ['Yield on cost', pct(t.yoc), 'Exit yield + ' + g.spreadsBp.yocOverExit + 'bp'], ['Profit on cost', pct(t.profitOnCost), t.profitOnCostTyped ? 'Provisional placeholder until IC sets it' : 'Gilt compounded over hold'],
      ['Interest cover', times(t.dscr), 'Year one, after LC fees'], ['Maximum LTV', pct(t.ltvMax, 0), 'At all times'], ['Operator rent cover', times(t.operatorCover), 'Provisional placeholder until IC sets it'],
      ['Lease term at exit', t.leaseTermMin + ' years', 'For a long-income exit'], ['Downside', 'Rent −' + Math.round(g.downsideRentCut * 100) + '%, exit +' + g.spreadsBp.downsideExit + 'bp', 'Multiple ≥ ' + g.downsideMultipleMin + 'x, DSCR ≥ ' + g.downsideDscrMin + 'x'],
      ['Anchors', 'Gilt ' + pct(g.anchors.gilt) + ' · debt ' + pct(g.anchors.debtCost) + ' · exit ' + pct(g.anchors.exitYield) + ' · ' + g.anchors.holdYears + ' years', 'Returns framework v18']
    ];
    const house = [['Owner share of provider income', D.ownerSharePct + '% (set from operator cover: ' + Math.floor(1000 / g.operatorCoverMin) / 10 + '% in use)'], ['Voids and bad debt', D.voidPct + '% of rent'], ['LC asset fee', D.lcFeePct + '% of rent'], ['LC acquisition fee', D.lcAcqFeePct + '% of price'],
      ['Repairs · insurance · compliance · lifecycle · admin', '£' + D.repairsPerHome + ' · £' + D.insurancePerHome + ' · £' + D.compliancePerHome + ' · £' + D.lifecyclePerHome + ' · £' + D.adminPerHome + ' per home'], ['Refurbishment', 'Flat £' + D.refurbFlat + ' · house £' + D.refurbHouse + ' · HMO £' + D.refurbHmo], ['EPC allowance', '£' + D.epcPerHome + ' per home, ' + D.contingencyPct + '% contingency'], ['LTV · sale costs', D.ltvPct + '% · ' + D.saleCostsPct + '%']];
    const prob = S.asm.stageProbability;
    return '<div class="grid g2"><div class="card"><div class="card-h"><h2>Approved underwriting hurdles</h2><span class="note">data/market-entry/gates.json · ' + day(g.updated) + '</span></div><table class="tight"><tbody>' + thr.map(function (r) { return '<tr><td>' + r[0] + '</td><td class="n"><b>' + r[1] + '</b></td><td style="color:var(--mut);font-size:12.5px">' + esc(r[2]) + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<p style="font-size:12px;color:var(--mut);margin:10px 0 0">' + esc(g.howToUpdate) + '</p></div>'
      + '<div class="card"><div class="card-h"><h2>House underwriting assumptions</h2><span class="note">engine/engine-model.js</span></div><table class="tight"><tbody>' + house.map(function (r) { return '<tr><td>' + r[0] + '</td><td class="n">' + esc(r[1]) + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<div class="prio-h" style="margin-top:16px">Platform assumptions <span class="tag est">Not IC-approved</span></div><table class="tight"><tbody>'
      + P.STAGES.map(function (s) { return '<tr><td>Probability: ' + esc(s.label) + '</td><td class="n">' + Math.round((prob[s.key] || 0) * 100) + '%</td></tr>'; }).join('')
      + '<tr><td>Hold band (max bid as share of guide)</td><td class="n">' + Math.round(S.asm.holdBand.minCeilingToGuide * 100) + '%</td></tr><tr><td>Upside scenario</td><td class="n">Rent +' + S.asm.upside.rentPct + '%, exit ' + S.asm.upside.exitYieldBp + 'bp</td></tr></tbody></table>'
      + '<p style="font-size:12px;color:var(--mut);margin:8px 0 0">' + esc(S.asm.status) + '</p></div></div>'
      + '<div class="grid g2" style="margin-top:16px"><div class="card"><div class="card-h"><h2>Roles and permissions</h2></div>'
      + '<label class="field" style="margin-bottom:12px">Your name on this device (recorded in the audit trail)<input class="in" id="user-name" value="' + esc(reg.user.name || '') + '" placeholder="Name"></label>'
      + '<table class="tight"><thead><tr><th>Role</th><th>View</th><th>Edit deals and actions</th><th>Record IC decisions, waive CPs</th><th>Import register</th></tr></thead><tbody>'
      + Object.keys(ST.ROLES).map(function (k) { const r = ST.ROLES[k], y = function (b) { return b ? '✓' : '—'; }; return '<tr' + (reg.user.role === k ? ' style="background:var(--sel)"' : '') + '><td><b>' + r.label + '</b></td><td>✓</td><td>' + y(r.edit) + '</td><td>' + y(r.decide) + '</td><td>' + y(r.admin) + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<p style="font-size:12px;color:var(--mut);margin:10px 0 0">Roles control which tools are shown on this device. This is a static site, so they are not a security control: enforced permissions need the register moved to the database (see the PR notes).</p></div>'
      + '<div class="card"><div class="card-h"><h2>Register and version control</h2></div>'
      + '<p style="margin:0 0 10px">The register holds stages, owners, decisions, challenges, conditions, verifications, actions and relationships. It is stored in this browser: export it after each IC and keep the file with the IC minutes.</p>'
      + '<div class="filters"><button class="btn pri" id="reg-exp">Export register (JSON)</button><button class="btn" id="aud-csv">Export audit trail (CSV)</button>' + (LCP.can('admin') ? '<label class="btn">Import register<input type="file" id="reg-imp" accept="application/json" class="hidden"></label>' : '') + '</div><p id="reg-msg" style="color:var(--bad);font-size:12px"></p>'
      + '<dl class="dl"><dt>Register created</dt><dd>' + day(reg.created) + '</dd><dt>Audit entries</dt><dd>' + reg.audit.length + '</dd><dt>Last review</dt><dd>' + (reg.review ? day(reg.review.date) + ' · ' + esc(reg.review.by) : 'None') + '</dd><dt>Model version</dt><dd>Engine and hurdles as of ' + day(g.updated) + '</dd></dl></div></div>'
      + '<div class="card" style="margin-top:16px"><div class="card-h"><h2>Audit trail</h2><span class="note">Most recent 200 of ' + reg.audit.length + '</span></div>' + LCP.auditTable(reg.audit.slice(-200).reverse()) + '</div>';
  }

  // ======================================================================
  // PRESENTATION MODE: one decision per screen
  // ======================================================================
  function deckList() { return P.priority(S.deals).slice(0, 12); }
  LCP.view('present', function (args) {
    const list = deckList(), id = args[0], i = id ? list.findIndex(function (d) { return d.id === id; }) : -1;
    const d = id ? (LCP.S.byId[id]) : null;
    const pos = d ? (i >= 0 ? (i + 1) + ' of ' + list.length : 'Single deal') : 'Portfolio';
    const top = '<div class="deck"><div class="dh"><img src="../assets/laurito-lockup.png" alt="Laurito Capital"><span style="font:600 15px var(--serif)">Investment Committee</span><span class="c">' + day(today) + ' · ' + pos + '</span>'
      + '<button id="pv-prev">‹ Previous</button><button id="pv-next">Next ›</button><button id="pv-exit">Exit</button></div><div class="db">';
    const foot = '</div><div class="df"><span>Figures from the approved Acquisitions model. Not a valuation. Data as at ' + day(String(S.data.lots.updated_at || '').slice(0, 10)) + '.</span><span>← → to move · Esc to exit</span></div></div>';
    if (!d) {
      const k = S.kpis;
      return top + '<p class="kick">Portfolio position</p><h1>' + k.active + ' active opportunities · ' + money(k.pipelineValue) + '</h1>'
        + '<div class="kpis" style="margin-top:24px">' + LCP.kpi('Capital required', money(k.capitalRequired)) + LCP.kpi('Weighted pipeline', money(k.weighted), 'Assumed stage odds') + LCP.kpi('Avg net yield', pct(k.avgNetYield)) + LCP.kpi('Avg levered IRR', pct(k.avgIrr, 0)) + LCP.kpi('Clear the numbers', S.deals.filter(function (x) { return x.rec.key === 'proceed' || x.rec.key === 'conditional'; }).length) + LCP.kpi('Decisions today', list.length) + '</div>'
        + '<div class="grid g2" style="margin-top:8px"><div class="card"><h2 style="margin-bottom:10px">For decision</h2><ul class="list">' + list.map(function (x, n) { return '<li><div class="main"><div class="t">' + (n + 1) + '. ' + esc(LCP.shortName(x.name)) + '</div><div class="d">' + esc(x.city) + ' · asking ' + money(x.asking) + ' · max ' + money(x.ceiling) + '</div></div>' + LCP.recPill(x.rec) + '</li>'; }).join('') + '</ul></div>'
        + '<div class="card"><h2 style="margin-bottom:10px">Governance matters</h2><ul class="bul"><li>Ratify the equity multiple scale and Phase 1 cheque (hurdles 4 and 6).</li><li>Confirm provisional thresholds: profit on cost ' + pct(S.data.gates.profitOnCostMin, 0) + ', operator cover ' + times(S.data.gates.operatorCoverMin) + '.</li><li>Approve the platform assumptions (stage probabilities, hold band, upside) or replace them.</li><li>Assign owners and deadlines to the ' + (S.workshop.actions || []).length + ' workshop actions.</li></ul></div></div>' + foot;
    }
    const c = P.caseFor(d, {ok: true, irrLev: d.irrLev, netYield: d.netYield, gates: d.uw && d.uw.ok ? d.uw.run.gates : null}, S.data.gates);
    const set = d.uw && d.uw.ok ? P.scenarioSet(d.uw, S.data.gates, S.asm, {}, {}) : [];
    return top + '<p class="kick">' + esc(d.city) + ' · ' + esc(d.assetType) + ' · ' + esc(d.source) + '</p><h1>' + esc(LCP.shortName(d.name)) + '</h1>'
      + '<div class="rec-big">' + LCP.recPill(d.rec) + '<span style="color:var(--ink-2);font-size:15px">' + esc(d.rec.why[0]) + '</span></div>'
      + '<div class="kpis">' + LCP.kpi('Asking price', money(d.asking)) + LCP.kpi('Recommended maximum', money(d.ceiling), '', 'lead') + LCP.kpi('Net yield on cost', pct(d.netYield)) + LCP.kpi('Levered IRR', pct(d.irrLev)) + LCP.kpi('Equity required', money(d.equity)) + LCP.kpi('Risk', LCP.riskPill(d.risk)) + '</div>'
      + '<div class="grid g3"><div class="card"><h2 style="margin-bottom:8px">Why it works</h2><ul class="bul">' + c.works.slice(0, 4).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      + '<div class="card"><h2 style="margin-bottom:8px">Why it may fail</h2><ul class="bul">' + c.fails.slice(0, 4).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></div>'
      + '<div class="card"><h2 style="margin-bottom:8px">Decision required</h2><ul class="bul">' + d.rec.why.slice(1, 4).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '<li><b>Next:</b> ' + esc(d.nextAction) + '</li><li><b>Owner:</b> ' + (d.owner ? esc(d.owner) : 'Unassigned') + '</li></ul></div></div>'
      + '<details class="card noprint" style="margin-top:16px"><summary style="cursor:pointer;font-weight:600">Supporting analysis: scenarios and hurdles</summary><div class="grid g2" style="margin-top:12px"><table class="tight"><thead><tr><th></th>' + set.map(function (s) { return '<th class="n">' + s.label + '</th>'; }).join('') + '</tr></thead><tbody>'
      + [['Levered IRR', function (r) { return pct(r.irrLev); }], ['Equity multiple', function (r) { return times(r.multiple); }], ['Net yield on cost', function (r) { return pct(r.netYield); }], ['Hurdles failing', function (r) { return r.fails; }]].map(function (m) { return '<tr><td>' + m[0] + '</td>' + set.map(function (s) { return '<td class="n">' + (s.run.ok ? m[1](s.run) : NA) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>'
      + '<div>' + c.gates.map(function (g) { return '<span title="' + esc(g.n + ' ' + g.name + ': ' + g.label) + '" style="display:inline-block;margin:0 4px 6px 0">' + LCP.statusPill(g.status).replace('</span>', ' ' + g.n + '</span>') + '</span>'; }).join('') + '<p style="font-size:12px;color:var(--mut)">Upside is a platform assumption, not IC-approved.</p></div></div></details>'
      + foot;
  });
  LCP.view('present').after = function (args) {
    const list = deckList(), ids = [null].concat(list.map(function (d) { return d.id; }));
    let i = ids.indexOf(args[0] || null); if (i < 0) i = 0;
    const go = function (n) { const j = Math.max(0, Math.min(ids.length - 1, n)); LCP.go(ids[j] ? '#present/' + encodeURIComponent(ids[j]) : '#present'); };
    document.getElementById('pv-prev').onclick = function () { go(i - 1); };
    document.getElementById('pv-next').onclick = function () { go(i + 1); };
    document.getElementById('pv-exit').onclick = function () { LCP.go(args[0] ? '#deal/' + encodeURIComponent(args[0]) : '#overview'); };
    document.onkeydown = function (e) {
      if (!document.body.classList.contains('present')) { document.onkeydown = null; return; }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(i + 1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(i - 1);
      if (e.key === 'Escape') document.getElementById('pv-exit').click();
    };
  };

  // ======================================================================
  // IC PAPER: printable, saves to PDF from the browser's print dialog
  // ======================================================================
  LCP.view('paper', function (args) {
    const d = S.byId[args[0]];
    if (!d) return '<p class="missing">Deal not found.</p>';
    const ok = d.uw && d.uw.ok, c = P.caseFor(d, ok ? {ok: true, irrLev: d.irrLev, netYield: d.netYield, gates: d.uw.run.gates} : null, S.data.gates);
    const set = ok ? P.scenarioSet(d.uw, S.data.gates, S.asm, S.levers[d.id] || {}, {}) : [];
    const sens = ok ? P.sensitivities(d.uw, S.data.gates, S.levers[d.id] || {}, {}) : null;
    const rd = P.readiness(d, S.data.gates, ST.deal(d.id)), dc = P.demandChain(d, S.files.demand), val = LCP.valueOf(d);
    const custom = S.levers[d.id] && Object.keys(S.levers[d.id]).length;
    const li = function (arr) { return '<ul class="bul">' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'; };
    return '<div class="tools noprint" style="display:flex;gap:8px;margin-bottom:14px"><a class="btn" href="#deal/' + encodeURIComponent(d.id) + '">← Back to deal</a><button class="btn pri" onclick="window.print()">Print or save as PDF</button></div>'
      + '<article class="paper"><div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid var(--navy);padding-bottom:12px;margin-bottom:16px"><span style="background:#021726;padding:8px 12px;border-radius:6px;display:inline-block;-webkit-print-color-adjust:exact;print-color-adjust:exact"><img src="../assets/laurito-lockup.png" alt="Laurito Capital" style="height:26px;display:block"></span><span class="meta">Investment Committee paper · ' + day(today) + ' · CONFIDENTIAL</span></div>'
      + '<h1>' + esc(d.name) + '</h1><p class="meta">' + esc(d.city) + ' · ' + esc(d.assetType) + (d.units ? ', ' + d.units + ' home(s)' : '') + ' · ' + esc(d.source) + (d.auctionDate ? ' · auction ' + day(d.auctionDate) : '') + ' · Deal owner: ' + esc(d.owner || 'Unassigned') + '</p>'
      + '<h2>1. Recommendation</h2><p><b>' + esc(d.rec.label) + '.</b> ' + esc(d.rec.why.join(' ')) + '</p>' + (custom ? '<p class="meta">Scenario figures below reflect assumption changes made on the Underwriting tab: ' + esc(JSON.stringify(S.levers[d.id])) + '.</p>' : '')
      + '<h2>2. Investment summary</h2><table class="tight"><tbody>'
      + [['Asking price', money(d.asking, true)], ['Recommended maximum price', money(d.ceiling, true)], ['Market valuation (comparables)', val.state === 'ok' ? money(val.value, true) + ' (' + esc(val.text) + ')' : esc(val.text)], ['All-in cost', money(d.allIn, true)], ['Rent to Laurito, year one', money(d.rent, true)], ['Gross yield · net yield on cost', pct(d.grossYield) + ' · ' + pct(d.netYield)], ['Unlevered · levered IRR', pct(d.irrUnlev) + ' · ' + pct(d.irrLev)], ['Equity multiple', times(d.multiple)], ['Equity · debt', money(d.equity, true) + ' · ' + money(d.debt, true)], ['Debt terms', ok ? d.uw.assumptions.ltvPct + '% LTV at ' + (+d.uw.assumptions.ratePct).toFixed(2) + '%, interest only' : NA], ['Exit', ok ? (+d.uw.assumptions.exitYieldPct).toFixed(2) + '% after ' + d.uw.assumptions.holdYears + ' years' : NA], ['Risk rating', d.risk.label + ' (' + (d.risk.points == null ? '—' : d.risk.points) + ' points)'], ['Ecosystem readiness', rd.score + '/100']]
        .map(function (r) { return '<tr><td>' + r[0] + '</td><td class="n"><b>' + r[1] + '</b></td></tr>'; }).join('') + '</tbody></table>'
      + '<h2>3. Investment case</h2><div class="grid g2"><div><b>Why it works</b>' + li(c.works) + '</div><div><b>Why it may fail</b>' + li(c.fails) + '</div></div>'
      + (set.length ? '<h2>4. Scenarios</h2><table class="tight"><thead><tr><th></th>' + set.map(function (s) { return '<th class="n">' + s.label + '</th>'; }).join('') + '</tr></thead><tbody>'
        + [['Levered IRR', function (r) { return pct(r.irrLev); }], ['Unlevered IRR', function (r) { return pct(r.irrUnlev); }], ['Equity multiple', function (r) { return times(r.multiple); }], ['Net yield on cost', function (r) { return pct(r.netYield); }], ['Hurdles failing', function (r) { return r.fails; }]].map(function (m) { return '<tr><td>' + m[0] + '</td>' + set.map(function (s) { return '<td class="n">' + (s.run.ok ? m[1](s.run) : NA) + '</td>'; }).join('') + '</tr>'; }).join('')
        + '</tbody></table><p class="meta">' + set.map(function (s) { return s.label + ': ' + esc(s.basis); }).join('. ') + '.</p>' : '')
      + (sens ? '<p><b>Principal sensitivities (levered IRR):</b> ' + sens.rows.slice(0, 4).map(function (r) { return esc(r.label) + ' ' + (r.low * 100).toFixed(1) + '% to ' + (r.high * 100).toFixed(1) + '%'; }).join('; ') + '.</p>' : '')
      + '<h2>5. Investment criteria (14 hurdles)</h2><table class="tight"><thead><tr><th>#</th><th>Hurdle</th><th>Status</th><th>Result</th></tr></thead><tbody>' + c.gates.map(function (g) { return '<tr><td>' + g.n + '</td><td>' + esc(g.name) + '</td><td>' + esc(g.label) + '</td><td>' + esc(g.value) + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<h2>6. Occupational demand</h2><p><b>' + esc(dc.verdict) + '.</b></p><table class="tight"><tbody>' + dc.links.map(function (l) { return '<tr><td>' + esc(l.step) + '</td><td>' + esc(l.status) + '</td><td>' + esc(l.text) + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<h2>7. Ecosystem readiness: ' + rd.score + '/100</h2><table class="tight"><tbody>' + rd.rows.map(function (r) { return '<tr><td>' + esc(r.label) + '</td><td>' + esc(r.statusLabel) + '</td><td>' + esc(r.basis) + '</td><td>' + esc(r.owner) + '</td></tr>'; }).join('') + '</tbody></table>'
      + '<h2>8. Conditions precedent and outstanding diligence</h2>' + li(conditions(d).map(function (x) { return x.text + ' [' + ((ST.deal(d.id).cps || {})[x.key] || 'Open') + ']'; }).concat(c.diligence))
      + '<h2>9. Evidence and controls</h2><p class="meta">Returns are calculated by the approved Acquisitions model (quick-model.js, gates-model.js; hurdles dated ' + day(S.data.gates.updated) + '). Rent is the 2026/27 Local Housing Allowance times the owner share unless a contract rent is stated. Listing data as at ' + day(String(S.data.lots.updated_at || '').slice(0, 10)) + '. Data confidence ' + esc(d.confidence) + '. Assumptions that are not IC-approved are labelled. This paper is not a valuation, tax or legal advice.</p>'
      + '<h2>10. Decision</h2>' + ((ST.deal(d.id).decisions || []).length ? '<p>' + (ST.deal(d.id).decisions || []).map(function (h) { return '<b>' + esc(h.outcome) + '</b> on ' + day(h.ts) + ': ' + esc(h.rationale) + ' (' + esc(h.approvers || '') + ')'; }).join('<br>') + '</p>' : '')
      + '<table class="tight" style="margin-top:8px"><tbody><tr><td style="width:30%">Decision</td><td>Proceed / Conditional / Hold / Decline</td></tr><tr><td>Conditions</td><td style="height:48px"></td></tr><tr><td>Approved by</td><td style="height:36px"></td></tr><tr><td>Date</td><td></td></tr></tbody></table>'
      + '</article>';
  });
})();
