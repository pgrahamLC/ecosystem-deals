/* Lead fit: for one distressed lead on the Leads map, the live contracts it could serve and the most we could
   offer that still passes the 14 hurdles. Uses the Acquisitions engine itself (engine/engine-model.js), loaded
   only when a lead is opened. A lead owned by a company has no asking price, so the value is the Land Registry
   median for the postcode district and the offer is the engine's max bid. Not a valuation. */
(function (root) {
  'use strict';
  const V = '20261208';
  const SCRIPTS = [
    ['QuickModel', 'assets/quick-model.js'],
    ['GatesModel', 'assets/gates-model.js'],
    ['PurchaseTax', 'assets/purchase-tax.js'],
    ['MatchModel', 'plan2/match-model.js'],
    ['EngineModel', 'engine/engine-model.js']
  ];
  const FLAT = /\b(flat|apartment|maisonette|studio)s?\b/i;

  // ---------- pure: works in node with the engine loaded ----------
  function supplyOf(lead) {
    const MM = root.MatchModel;
    const addr = String(lead.addr || '');
    const place = MM.placeOf({address: addr, postcode: lead.pc, city: lead.city});
    const homes = Math.max(1, Math.round(+lead.n || 1));
    let form = 'unknown', formWhy = '';
    if (/^\s*land\b|\bland (adjoining|at|to|rear)\b/i.test(addr)) form = 'land';
    else if (lead.commercial) form = 'commercial';
    else if (FLAT.test(addr)) form = 'flat';
    else if (homes > 1 && !/\bhouses\b/i.test(addr)) { form = 'flat'; formWhy = homes + ' homes at one postcode, so flats assumed.'; }
    else if (/\b(bungalow|cottage|terrace|houses)\b/i.test(addr) || (/\bhouse\b/i.test(addr) && !/\b[A-Z][a-z]+ House\b/.test(addr))) form = 'house';
    return {
      id: 'lead:' + (lead.pc || '') + ':' + addr, channel: 'lead', live: true, address: addr || lead.pc || '',
      postcode: lead.pc || '', city: lead.city || '', town: place.town, region: place.region,
      guide: null, form: form, beds: null, units: homes > 1 ? homes : undefined, formWhy: formWhy
    };
  }

  function prepare(data) {
    const MM = root.MatchModel;
    return {
      reqs: MM.buildRequirements(data.frameworks, data.partners, data.presence, data.offers),
      items: (data.frameworks && data.frameworks.items) || [],
      ctx: {gates: data.gates, rents: data.rents, prices: data.prices, assumptions: data.assumptions || {}}
    };
  }

  function compute(lead, P) {
    const E = root.EngineModel, MM = root.MatchModel;
    const site = supplyOf(lead);
    if (site.form === 'land' || site.form === 'commercial') return {site: site, skip: site.form === 'land' ? 'Land: not a home we can let.' : 'Commercial: not underwritten.', contracts: []};
    const contracts = [];
    P.reqs.forEach(function (req, i) {
      const fw = P.items[i] || {};
      const st = E.stageOf(fw);
      if (st.bucket === 'other') return;
      const m = MM.score(req, site);
      if (!m) return;
      contracts.push({name: req.name, buyer: req.buyer, stage: st.label, key: st.key, order: st.order, deadline: st.deadline,
        holders: (req.holders || []).length, townLevel: !!m.townLevel, points: m.points});
    });
    contracts.sort(function (a, b) { return a.order - b.order || (b.townLevel ? 1 : 0) - (a.townLevel ? 1 : 0) || b.points - a.points; });
    const u = E.underwrite(site, P.ctx, null, {});
    if (u.ok) E.addCeiling(u, P.ctx, {});
    const units = (u.mix && u.mix.units) || 1;
    return {
      site: site, contracts: contracts, ok: !!u.ok,
      missing: u.ok ? [] : (u.missing || []),
      value: u.price || null, valueWhy: (u.notes || [])[0] || '',
      verdict: u.ok ? u.verdict.label : 'Not underwritten',
      passesAtValue: !!(u.ok && (u.verdict.key === 'clear' || u.verdict.key === 'pass')),
      maxOffer: u.ok && u.ceiling > 0 ? u.ceiling : null,
      perHome: u.ok && u.ceiling > 0 ? u.ceiling / units : null,
      units: units, rent: u.rent || null, rentWhy: u.incomeWhy || '', mixWhy: (u.mix && u.mix.why) || '', formWhy: site.formWhy
    };
  }

  // Contracts only (no underwriting): cheap enough for every row in the Leads list.
  function contractsFor(lead, P) {
    const E = root.EngineModel, MM = root.MatchModel;
    const site = supplyOf(lead);
    if (site.form === 'land' || site.form === 'commercial') return [];
    const out = [];
    P.reqs.forEach(function (req, i) {
      const st = E.stageOf(P.items[i] || {});
      if (st.bucket === 'other') return;
      const m = MM.score(req, site);
      if (m) out.push({name: req.name, key: st.key, stage: st.label, order: st.order, townLevel: !!m.townLevel, points: m.points, holders: (req.holders || []).length});
    });
    // Contracts we can get into now come first; within that, the best fit (town, type, rent), then partners on it.
    const now = function (x) { return x.key === 'tender' || x.key === 'open' ? 0 : x.key === 'forthcoming' ? 1 : 2; };
    return out.sort(function (a, b) { return now(a) - now(b) || b.points - a.points || (b.townLevel ? 1 : 0) - (a.townLevel ? 1 : 0) || b.holders - a.holders; });
  }
  const CHIP = {tender: ['lf-open', 'Bid now'], open: ['lf-open', 'Join now'], forthcoming: ['lf-soon', 'Opening soon'], live: ['lf-live', 'Live: via a partner']};
  function shortName(n) { return String(n || '').replace(/\s*\([^)]*\)/g, '').replace(/\s+-\s+.*$/, '').slice(0, 46); }

  // ---------- browser ----------
  let ready = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      const s = document.createElement('script');
      s.src = src + '?v=' + V; s.onload = res; s.onerror = function () { rej(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  }
  function getJson(u) { return fetch(u).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }); }
  let scriptsReady = null;
  function loadScripts() {
    if (!scriptsReady) {
      scriptsReady = (async function () { for (const [name, src] of SCRIPTS) if (!root[name]) await loadScript(src); })();
      scriptsReady.catch(function () { scriptsReady = null; });
    }
    return scriptsReady;
  }
  function engine() {
    if (ready) return ready;
    ready = (async function () {
      await loadScripts();
      const v = await Promise.all(['frameworks.json', 'partners.json', 'presence.json', 'provider_offers.json',
        'data/market-entry/gates.json', 'data/rent-scenarios.json', 'prices.json', 'data/contract-coverage.json'].map(getJson));
      if (window.EngineModel && window.EngineModel.applyCoverage) v[0] = window.EngineModel.applyCoverage(v[0], v[7]);
      if (!v[0] || !v[4] || !v[5]) throw new Error('Contract or rent files did not load');
      let assumptions = {};
      try { assumptions = JSON.parse(localStorage.getItem('lc-engine-assumptions') || '{}') || {}; } catch (e) { assumptions = {}; }
      return prepare({frameworks: v[0], partners: v[1], presence: v[2], offers: v[3] || [], gates: v[4], rents: v[5], prices: v[6], assumptions: assumptions});
    })();
    ready.catch(function () { ready = null; });
    return ready;
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function day(d) { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? (+m[3]) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+m[2] - 1] + ' ' + m[1] : String(d || ''); }
  function k(v) { return v == null || !isFinite(v) ? '—' : v >= 1e6 ? '£' + (v / 1e6).toFixed(1) + 'm' : '£' + Math.round(v / 1000) + 'k'; }

  function html(r) {
    if (r.skip) return '<div class="lf-box"><b>Contracts and offer</b><div class="foot">' + esc(r.skip) + '</div></div>';
    const c = r.contracts;
    const list = c.length
      ? '<ul class="lf-list">' + c.slice(0, 4).map(function (x) {
        return '<li><b>' + esc(x.name) + '</b><span class="foot"> · ' + esc(x.stage) + (x.deadline ? ', closes ' + esc(day(x.deadline)) : '') + (x.holders ? ' · ' + x.holders + ' partner' + (x.holders === 1 ? '' : 's') + ' on it' : '') + '</span></li>';
      }).join('') + '</ul>' + (c.length > 4 ? '<div class="foot">' + (c.length - 4) + ' more in Acquisitions → Contracts.</div>' : '')
      : '<div class="foot">No live contract covers this town and home type on file.</div>';
    let offer;
    if (!r.ok) offer = '<div class="foot">Not underwritten: missing ' + esc(r.missing.join(' and ')) + '.</div>';
    else {
      offer = '<div class="lf-offer"><div><span class="foot">Max offer that passes</span><b>' + k(r.maxOffer) + '</b>' + (r.units > 1 ? '<span class="foot">' + k(r.perHome) + ' a home × ' + r.units + '</span>' : '') + '</div>'
        + '<div><span class="foot">Estimated value</span><b>' + k(r.value) + '</b><span class="foot">' + (r.passesAtValue ? 'passes at this value' : 'fails at this value') + '</span></div>'
        + '<div><span class="foot">Rent to us</span><b>' + k(r.rent) + '</b><span class="foot">a year</span></div></div>'
        + '<div class="foot">' + esc([r.rentWhy, r.mixWhy, r.formWhy, r.valueWhy].filter(Boolean).join(' ')) + ' Use the max offer as the ceiling for an approach to the owner, receiver or administrator. Not a valuation.</div>';
    }
    return '<div class="lf-box"><b>Contracts it could serve' + (c.length ? ' (' + c.length + ')' : '') + '</b>' + list + '<b style="display:block;margin-top:8px">What we could pay</b>' + offer
      + '<div style="margin-top:6px"><a href="engine/#contracts" target="_blank" rel="noopener">Open contracts in Acquisitions</a></div></div>';
  }

  // Leads list: one colour-coded chip per row for the best contract, plus how many more fit.
  function chipRows(host, siteAt) {
    if (!host) return;
    engine().then(function (P) {
      host.querySelectorAll('.dm-row[data-i]').forEach(function (row) {
        if (row.querySelector('.lf-chips')) return;
        const s = siteAt(+row.dataset.i);
        if (!s || s.kind === 'epc') return;
        const box = document.createElement('div');
        box.className = 'lf-chips';
        if (s.s106) { box.innerHTML = '<span class="foot">S106: not matched to contracts</span>'; row.appendChild(box); return; }
        const key = 'c|' + (s.pc || '') + '|' + (s.addr || '') + '|' + (s.n || 1);
        const memo = root.LCLeadFit._memo = root.LCLeadFit._memo || {};
        const list = memo[key] || (memo[key] = contractsFor({addr: s.addr, pc: s.pc, city: s.city, n: s.n, commercial: s.auction && s.auction.type === 'Commercial'}, P));
        if (!list.length) { box.innerHTML = '<span class="lf-chip lf-none">No live contract here</span>'; row.appendChild(box); return; }
        const c = list[0], tone = CHIP[c.key] || ['lf-live', c.stage];
        const now = list.filter(function (x) { return x.key === 'tender' || x.key === 'open'; }).length;
        box.innerHTML = '<span class="foot">Could serve:</span> <span class="lf-chip ' + tone[0] + '" title="' + esc(c.name + ' · ' + c.stage) + '">' + esc(tone[1]) + ' · ' + esc(shortName(c.name)) + '</span>'
          + (list.length > 1 ? ' <span class="foot">+' + (list.length - 1) + ' more' + (now > 1 || (now === 1 && !(c.key === 'tender' || c.key === 'open')) ? ' (' + now + ' open now)' : '') + '</span>' : '');
        row.appendChild(box);
      });
    }).catch(function () { /* the list still works without chips */ });
  }

  function fill(el, lead, done) {
    if (!el || !lead) return;
    if (lead.kind === 'epc') { el.innerHTML = ''; return; }
    const key = (lead.pc || '') + '|' + (lead.addr || '') + '|' + (lead.n || 1);
    el.innerHTML = '<div class="lf-box foot">Checking contracts and the price that passes…</div>';
    engine().then(function (P) {
      root.LCLeadFit._memo = root.LCLeadFit._memo || {};
      const r = root.LCLeadFit._memo[key] || (root.LCLeadFit._memo[key] = compute({addr: lead.addr, pc: lead.pc, city: lead.city, n: lead.n, commercial: lead.auction && lead.auction.type === 'Commercial'}, P));
      el.innerHTML = html(r);
      if (done) done();
    }).catch(function (e) { el.innerHTML = '<div class="lf-box foot">Contracts could not be checked: ' + esc(e.message) + '.</div>'; if (done) done(); });
  }

  if (typeof document !== 'undefined' && document.createElement && document.getElementById && !document.getElementById('lf-css')) {
    const css = document.createElement('style');
    css.id = 'lf-css';
    css.textContent = '.lf-box{margin-top:10px;padding:10px 12px;border:1px solid #dde4ea;border-radius:8px;background:#f7f9fb}.lf-list{margin:4px 0 0;padding-left:18px}.lf-list li{margin:2px 0}'
      + '.lf-chips{margin-top:5px;display:flex;flex-wrap:wrap;gap:5px;align-items:center}.lf-chip{display:inline-block;font-size:11.5px;font-weight:600;border-radius:10px;padding:1px 8px;line-height:1.5;border:1px solid transparent}'
      + '.lf-open{background:#e3f1ea;color:#1f6b4f;border-color:#bfe0cf}.lf-soon{background:#fdf2dc;color:#7a4b00;border-color:#f0d9a8}.lf-live{background:#eef1f4;color:#33414e;border-color:#d8dee5}.lf-none{background:#fff;color:#8a97a3;border-color:#e3e7ee}'
      + '.lf-offer{display:flex;gap:14px;flex-wrap:wrap;margin:4px 0}.lf-offer>div{display:flex;flex-direction:column}.lf-offer b{font-size:16px}';
    document.head.appendChild(css);
  }

  root.LCLeadFit = {supplyOf: supplyOf, prepare: prepare, compute: compute, contractsFor: contractsFor, chipRows: chipRows, fill: fill, html: html, loadScripts: loadScripts};
})(typeof globalThis !== 'undefined' ? globalThis : this);
