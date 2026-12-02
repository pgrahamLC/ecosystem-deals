/* Leads: the private lenders behind these owners. Reads the flagged loans (bridging, second charge, private
   individual) from the charges already in the database, groups them with LendersModel, and lets the user filter
   the map and list to one lender's borrowers. Mounted by the Leads screen once its sites are built. */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;
  const state = {data: null, loading: null, picked: '', opts: null};
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function n(v) { return Number(v || 0).toLocaleString('en-GB'); }
  function age(m) { if (m == null) return '—'; return m >= 24 ? (Math.round(m / 12 * 10) / 10) + ' years' : m + ' months'; }

  function load(opts) {
    if (state.data) return Promise.resolve(state.data);
    if (!state.loading) {
      const q = 'property_charges?select=owner_key,lender,created_on,status,flags&or=(flags.ilike.*bridging*,flags.ilike.*private individual*,flags.ilike.*second-charge*)';
      state.loading = opts.qall(q).then(function (rows) {
        state.data = window.LendersModel.summarise(rows, opts.owners, opts.today || new Date().toISOString().slice(0, 10));
        return state.data;
      }).catch(function (err) { state.loading = null; throw err; });
    }
    return state.loading;
  }

  function paint() {
    const opts = state.opts, host = opts && document.querySelector(opts.host);
    if (!host) return;
    const d = state.data;
    if (!d) { host.innerHTML = ''; return; }
    if (!d.rows.length) { host.innerHTML = ''; return; }
    const open = host.querySelector('details') ? host.querySelector('details').open : !!state.picked;
    const KIND = {bridging: 'Bridging lender', second: 'Second-charge lender', private: 'Individuals'};
    const row = function (r) {
      const on = state.picked === r.key;
      return '<tr' + (on ? ' style="background:#eef4ff"' : '') + '><td class="l"><button type="button" class="btn sec" data-lender="' + esc(r.key) + '" style="padding:2px 8px;font-size:12px;float:right;margin-left:8px">' + (on ? 'Clear' : 'Show borrowers') + '</button><b>' + esc(r.name) + '</b>' + (r.kind === 'private' ? '<div class="foot">' + n(r.lenderCount) + ' named people, counted together</div>' : (r.lenderCount > 1 ? '<div class="foot">' + r.lenderCount + ' companies</div>' : '')) + '</td>'
        + '<td class="l">' + KIND[r.kind] + '</td><td>' + n(r.borrowers) + '</td><td>' + n(r.homes) + '</td><td>' + n(r.loans) + '</td>'
        + '<td>' + (r.kind === 'bridging' ? (r.overdue ? '<b style="color:#b3261e">' + n(r.overdue) + '</b>' : '0') : '—') + '</td><td>' + (r.kind === 'bridging' ? age(r.oldestMonths) : '—') + '</td>'
        + '<td>' + (r.second ? n(r.second) : '—') + '</td><td>' + (r.insolvent ? '<b style="color:#b3261e">' + n(r.insolvent) + '</b>' : '0') + '</td>'
        + '</tr>';
    };
    const picked = d.rows.find(function (r) { return r.key === state.picked; });
    // The picked lender's borrowers, whether or not they have a site on the map.
    const BAND = {distressed: 'A · insolvency', strained: 'C · watchlist', pressured: 'Early signs', clean: 'No signs', dissolved: 'Dissolved'};
    const borrowers = !picked ? '' : '<h4 style="margin:12px 0 4px;font-size:14px">Borrowers of ' + esc(picked.name) + '</h4><div style="overflow-x:auto"><table class="dm-lender-table" style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr><th class="l">Owner</th><th class="l">Where</th><th>Homes held</th><th>Loans from this lender</th><th>' + (picked.kind === 'bridging' ? 'Of which ' + d.bridgeMonths + '+ months' : 'Oldest loan') + '</th><th class="l">Status</th><th>On the map</th></tr></thead><tbody>'
      + picked.owners.slice(0, 60).map(function (b) {
        const o = (opts.owners && opts.owners[b.key]) || {}, sites = opts.sitesFor ? opts.sitesFor(new Set([b.key])) : 0;
        const link = o.company_no ? 'https://find-and-update.company-information.service.gov.uk/company/' + encodeURIComponent(o.company_no) + '/charges' : '';
        return '<tr><td class="l">' + (link ? '<a href="' + link + '" target="_blank" rel="noopener"><b>' + esc(o.name || b.key) + '</b> ↗</a>' : '<b>' + esc(o.name || b.key) + '</b>') + '</td><td class="l">' + esc(o.districts || '') + '</td><td>' + n(o.titles) + '</td><td>' + n(b.loans) + '</td><td>'
          + (picked.kind === 'bridging' ? (b.overdue ? '<b style="color:#b3261e">' + n(b.overdue) + '</b>' : '0') + ' <span class="foot">oldest ' + age(b.oldestMonths) + '</span>' : age(b.oldestMonths)) + '</td><td class="l">' + esc(BAND[o.distress_class] || 'Not graded') + '</td><td>' + (sites ? n(sites) + (sites === 1 ? ' site' : ' sites') : '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>' + (picked.owners.length > 60 ? '<p class="foot">Showing 60 of ' + n(picked.owners.length) + '.</p>' : '')
      + (opts.sitesFor && !opts.sitesFor(new Set(picked.ownerKeys)) ? '<p class="foot" style="margin:6px 0 0"><b>None of these owners has a home on the map now, so the map and list are not filtered.</b> Their homes are outside the areas shown.</p>' : '')
      + '<p class="foot" style="margin:6px 0 0">The owner link opens its charges at Companies House. "On the map" is blank where none of the owner\'s homes is in an area and band shown now.</p>';
    host.innerHTML = '<details class="dm-lenders"' + (open ? ' open' : '') + ' style="margin-top:8px;padding:8px 12px;background:#fff;border:1px solid #e3e7ee;border-radius:8px">'
      + '<summary style="cursor:pointer"><b>Private lenders behind these owners</b> <span class="foot">' + n(d.totals.lenders) + ' lenders · ' + n(d.totals.borrowers) + ' owners · <b>' + n(d.totals.overdue) + '</b> bridging loans ' + d.bridgeMonths + '+ months old'
      + (picked ? ' · <b>showing borrowers of ' + esc(picked.name) + '</b>' : '') + '</span></summary>'
      + '<p class="foot" style="margin:8px 0 6px">Owners with a live loan from a bridging lender, a second-charge lender or a private individual, from the Companies House charges register. Bridging loans usually run about 12 months, so one still registered after that suggests the owner has not refinanced or sold. <b>Show borrowers</b> lists that lender\'s borrowers below and filters the map and the list to them.</p>'
      + borrowers
      + (picked ? '<h4 style="margin:14px 0 4px;font-size:14px">All private lenders</h4>' : '')
      + '<div style="overflow-x:auto"><table class="dm-lender-table" style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr><th class="l">Lender</th><th class="l">Type</th><th>Owners</th><th>Homes held</th><th>Live loans</th><th>' + d.bridgeMonths + '+ months old</th><th>Oldest</th><th>Second charges</th><th>In insolvency</th></tr></thead><tbody>'
      + d.rows.map(row).join('') + '</tbody></table></div>'
      + '<p class="foot" style="margin:8px 0 0">A charge shows that a loan exists, not its size, its term or whether it is in default. A very old bridging charge may be a loan that was repaid without the paperwork being filed. Homes are every title the owner holds, not only the ones the loan is secured on. Only property held in companies is covered.</p></details>';
    host.querySelectorAll('[data-lender]').forEach(function (b) {
      b.onclick = function () {
        const key = b.dataset.lender, r = d.rows.find(function (x) { return x.key === key; });
        state.picked = state.picked === key ? '' : key;
        if (opts.onPick) opts.onPick(state.picked && r ? new Set(r.ownerKeys) : null, state.picked && r ? r.name : '');
        paint();
      };
    });
  }
  const css = document.createElement('style');
  css.textContent = '.dm-lender-table th,.dm-lender-table td{padding:6px 8px;border-bottom:1px solid #eef2f5;text-align:right;vertical-align:top}.dm-lender-table .l{text-align:left}.dm-lender-table th{font-size:11.5px;color:#5b6472;font-weight:600}';
  document.head.appendChild(css);

  // For Ask Deals: load the lender summary without the Leads screen, and pick a lender from outside the panel.
  function ensure() {
    if (state.data) return Promise.resolve(state.data);
    const qall = typeof window.qall === 'function' ? window.qall : (typeof globalThis.qall === 'function' ? globalThis.qall : null);
    let owners = state.opts && state.opts.owners;
    if (!owners) { try { owners = typeof D !== 'undefined' && D && D.ownersByKey ? D.ownersByKey : null; } catch (e) { owners = null; } }
    if (!qall || !window.LendersModel) return Promise.reject(new Error('The loan records are not available on this page.'));
    return load({qall: qall, owners: owners || {}});
  }
  window.LCLenders = {
    ensure: ensure,
    data: function () { return state.data; },
    pick: function (key) {
      const d = state.data, r = d && d.rows.find(function (x) { return x.key === key; });
      if (!r) return false;
      state.picked = key;
      if (state.opts && state.opts.onPick) state.opts.onPick(new Set(r.ownerKeys), r.name);
      paint();
      const host = state.opts && document.querySelector(state.opts.host);
      if (host && host.querySelector('details')) { host.querySelector('details').open = true; host.scrollIntoView({behavior: 'smooth', block: 'start'}); }
      return true;
    },
    mount: function (opts) {
      state.opts = opts;
      if (!window.LendersModel || !opts || !opts.qall) return Promise.resolve(null);
      return load(opts).then(function (d) { paint(); return d; }).catch(function () { const host = document.querySelector(opts.host); if (host) host.innerHTML = ''; return null; });
    },
    repaint: paint,
    picked: function () { return state.picked; }
  };
})();
