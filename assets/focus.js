/* One headline per screen. Everything else stays, behind a labelled expander. */
(function () {
  'use strict';

  // Executives start on Acquisitions (engine/). Market, Leads, Deal model and Comps are the working screens.
  // Everything else is an analyst tool, each with a one-line purpose.
  const PRIMARY = [
    ['board', 'Market'],
    ['distress', 'Leads'],
    ['deal', 'Deal model'],
    ['comps', 'Comps']
  ];
  const MORE = [
    ['assets', 'Find', 'Lead counts by area, then who has to sell'],
    ['entry', 'Go / No-Go', 'Market-entry checklist and agent register'],
    ['map', 'Map', 'One town at a time, sold prices and lots'],
    ['valuation', 'Local OMV / LHA', 'Sold evidence against the housing allowance'],
    ['accom', 'Demand', 'Temporary accommodation and asylum figures']
  ];
  /* Pipeline, Shortlist, Overview and Rents vs allowance are out of the menu. The views still exist.
     To bring one back, add its pair to MORE: ['pipeline', 'Pipeline'], ['shortlist', 'Shortlist'],
     ['overview', 'Overview'], ['rentgap', 'Rents vs allowance']. */
  const COPY = {
    assets: ['Find', 'Where to look', 'Manchester, Liverpool, Cheshire, Birmingham, Cheltenham, Bristol and Edinburgh. Open an area, then a lead, then a deal.'],
    distress: ['Leads', 'Who has to sell', 'A is a live insolvency. B is a lender or receiver sale. C is a watchlist, not a forced sale.'],
    deal: ['Deal model', 'The decision', 'Rent, operating income, the NIY you are using, the maximum bid, and the return.'],
    comps: ['Comps', 'What sold nearby', 'Land Registry prices for this town. A yield is shown only when the same lot states rent and price.'],
    map: ['Find', 'Map', 'One town at a time. Colour is a screen, not a valuation.'],
    valuation: ['Comps', 'Local sold evidence', 'Cohort medians. Local Housing Allowance here is a benefit cap, not a rent.'],
    accom: ['More', 'Demand', 'Published temporary accommodation and asylum figures. Not a lease.'],
    pipeline: ['More', 'Pipeline', 'Stages kept in this browser.'],
    shortlist: ['More', 'Shortlist', 'Sites you marked, in this browser.'],
    overview: ['More', 'Overview', 'A count of the book, not a recommendation.']
  };

  /* Deep links. Each of these hashes opens one tab, on first load and when the hash changes.
     #board, #auctions and #entry/* are routed by their own modules. Area links such as #Manchester are left alone. */
  const HASH_TABS = { '#deal': 'deal', '#find': 'assets', '#leads': 'distress', '#comps': 'comps', '#map': 'map', '#rents': 'valuation', '#demand': 'accom' };
  const TAB_HASH = { board: '#board', deal: '#deal', assets: '#find', distress: '#leads', comps: '#comps', map: '#map', valuation: '#rents', accom: '#demand' };
  function tabForHash(hash) {
    return Object.prototype.hasOwnProperty.call(HASH_TABS, hash) ? HASH_TABS[hash] : '';
  }
  function ownedHash(hash) {
    return !hash || hash === '#' || hash === '#board' || hash === '#auctions' || hash === '#go-no-go' || hash === '#entry' || hash.indexOf('#entry/') === 0 || !!tabForHash(hash);
  }
  // Keep the address in step with the open tab, so the link can be copied and a later hash change is seen.
  function syncHash(mode) {
    const want = TAB_HASH[mode];
    if (want) {
      if (location.hash !== want && ownedHash(location.hash)) history.replaceState(null, '', want);
    } else if (tabForHash(location.hash) && mode !== 'entry' && mode !== 'board' && mode !== 'auctions') {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function money(n) {
    if (n == null || !isFinite(+n)) return '—';
    return '£' + Math.round(+n).toLocaleString('en-GB');
  }
  function rate(n) {
    if (n == null || !isFinite(+n)) return '—';
    return (Math.abs(n) <= 2 ? n * 100 : n).toFixed(1) + '%';
  }

  /* One menu for the whole site, the same on every page: Home and Buy open the Acquisitions screens (engine/),
     Leads, Model and Market open views here. Market's own screens sit in one small bar under the menu. */
  const MARKET = [['board', 'Overview'], ['comps', 'Sold prices'], ['map', 'Map']];
  const MARKET_MORE = [
    ['assets', 'Find', 'Lead counts by area, then who has to sell'],
    ['entry', 'Go / No-Go', 'Market-entry checklist and agent register'],
    ['valuation', 'Local OMV / LHA', 'Sold evidence against the housing allowance'],
    ['accom', 'Demand', 'Temporary accommodation and asylum figures']
  ];
  const MARKET_GROUP = ['board', 'comps', 'map', 'assets', 'entry', 'valuation', 'accom', 'pipeline', 'shortlist', 'overview', 'auctions'];
  function installNav() {
    const bar = document.querySelector('.mainnav');
    if (!bar || bar.dataset.focus) return;
    const partner = document.querySelector('#nav2 a.mainb');
    const partnerHref = partner ? partner.href : 'https://pgraham974.github.io/ecosystem-partners/';
    bar.dataset.focus = '1';
    // On a wide screen this menu is the left rail, laid out like the IC Platform's (assets/platform-skin.css):
    // the platform's five sections first, then the analyst tools. On a narrow screen only "IC Platform" shows.
    const SECTIONS = [['overview', '01', 'IC Overview'], ['pipeline', '02', 'Deal Pipeline'], ['deal', '03', 'Deal Analysis'], ['intel', '04', 'Market Intelligence'], ['decisions', '05', 'Decisions &amp; Actions']];
    bar.innerHTML = '<a class="mainb lcp-all" href="landing/" style="text-decoration:none"><span class="n">▦</span>All pages</a>'
      + '<span class="lcp-grp">Investment</span>'
      + SECTIONS.map(function (s) { return '<a class="mainb lcp-sec" href="platform/#' + s[0] + '" style="text-decoration:none"><span class="n">' + s[1] + '</span>' + s[2] + '</a>'; }).join('')
      + '<span class="lcp-grp lcp-tools">Analyst tools</span>'
      + '<a class="mainb lcp-home" href="platform/" style="text-decoration:none">IC Platform</a>'
      + '<a class="mainb" href="engine/#start" style="text-decoration:none">Home</a>'
      + '<a class="mainb" href="engine/#buy" style="text-decoration:none">Buy</a>'
      + '<button class="mainb" type="button" data-v="distress">Leads</button>'
      + '<button class="mainb" type="button" data-v="deal">Model</button>'
      + '<button class="mainb" type="button" data-v="board" data-group="market">Market</button>'
      + '<a class="mainb lc-guide" href="guide/" style="text-decoration:none;margin-left:auto;font-weight:500;font-size:14px">Guide</a>';
    const sub = document.createElement('div');
    sub.id = 'lc_sub';
    sub.hidden = true;
    sub.innerHTML = MARKET.map(function (pair) { return '<button type="button" data-v="' + pair[0] + '">' + pair[1] + '</button>'; }).join('')
      + '<div class="lc-more"><button type="button" id="lc_more_btn" aria-expanded="false">More ▾</button><div class="lc-more-menu" hidden>'
      + MARKET_MORE.map(function (row) { return '<button type="button" data-v="' + row[0] + '"><b>' + row[1] + '</b><span>' + row[2] + '</span></button>'; }).join('')
      + '<a href="rates/"><b>Rates and debt</b><span>Gilt yields, Bank Rate and a cost and leverage check</span></a>'
      + '<a href="engine/#checks"><b>Model checks</b><span>How accurate the valuations and bids have been</span></a>'
      + '<a href="' + esc(partnerHref) + '" target="_blank" rel="noopener"><b>Partner site ↗</b><span>Operators, frameworks and contracts</span></a></div></div>';
    bar.parentNode.insertBefore(sub, bar.nextSibling);
    const go = function (e) {
      const btn = e.target.closest('[data-v]');
      if (!btn) return;
      e.preventDefault();
      closeMore();
      window.lcUserNav = true;
      const next = btn.getAttribute('data-v');
      if (next !== 'auctions' && location.hash === '#auctions') history.replaceState(null, '', location.pathname + location.search);
      if (typeof viewMode === 'function') viewMode(next);
    };
    bar.addEventListener('click', go);
    sub.addEventListener('click', function (e) { if (e.target.closest('#lc_more_btn')) return; go(e); });
    const more = document.getElementById('lc_more_btn');
    more.addEventListener('click', function (e) {
      e.stopPropagation();
      const menu = more.nextElementSibling;
      const open = menu.hasAttribute('hidden');
      if (open) menu.removeAttribute('hidden'); else menu.setAttribute('hidden', '');
      more.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.lc-more')) closeMore();
    });
    const old = document.getElementById('subnav');
    if (old) old.hidden = true;
    if (!document.getElementById('lc_nav_css')) {
      const st = document.createElement('style');
      st.id = 'lc_nav_css';
      st.textContent = '#lc_sub{display:flex;gap:4px;align-items:center;padding:6px 24px;background:#fff;border-bottom:1px solid var(--line,#e3e7ec)}#lc_sub[hidden]{display:none}'
        + '#lc_sub>button,#lc_sub .lc-more>button{border:0;background:none;padding:6px 12px;border-radius:999px;cursor:pointer;font:500 13px inherit;color:var(--mut,#5b6472)}'
        + '#lc_sub>button.on,#lc_sub .lc-more>button.on{background:#e8eefb;color:var(--ink,#1a1f2b)}#lc_sub .lc-more{position:relative}';
      document.head.appendChild(st);
    }
  }

  function closeMore() {
    const menu = document.querySelector('.lc-more-menu');
    const btn = document.getElementById('lc_more_btn');
    if (menu) menu.setAttribute('hidden', '');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function markNav(mode) {
    const inMarket = MARKET_GROUP.indexOf(mode) >= 0;
    document.querySelectorAll('.mainnav .mainb[data-v]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-group') === 'market' ? inMarket : b.getAttribute('data-v') === mode);
    });
    const sub = document.getElementById('lc_sub');
    if (sub) {
      sub.hidden = !inMarket;
      sub.querySelectorAll(':scope > button[data-v]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-v') === mode); });
      const moreBtn = document.getElementById('lc_more_btn');
      if (moreBtn) moreBtn.classList.toggle('on', MARKET_MORE.some(function (r) { return r[0] === mode; }));
    }
  }

  function screenHost() {
    let host = document.getElementById('lc_screen');
    if (host) return host;
    host = document.createElement('section');
    host.id = 'lc_screen';
    host.className = 'lc-screen';
    const nav = document.getElementById('nav2');
    if (nav && nav.parentNode) nav.parentNode.insertBefore(host, nav.nextSibling);
    else document.body.insertBefore(host, document.body.firstChild);
    return host;
  }

  function leadCounts() {
    const sites = (window.DM && DM.sites) || [];
    const n = function (kind) { return sites.filter(function (s) { return s.kind === kind; }).length; };
    if (!sites.length) return [];
    return [
      { n: n('d'), l: 'A sites' },
      { n: n('lot'), l: 'B sales' },
      { n: n('pre') + n('s'), l: 'C watchlist' },
      { n: n('sale'), l: 'Ordinary sales' }
    ];
  }

  function findCounts() {
    const sites = (window.DM && DM.sites) || [];
    const towns = [['Manchester', 'Manchester'], ['Liverpool', 'Liverpool'], ['Cheshire', 'Cheshire'], ['Birmingham', 'Birmingham'], ['Cheltenham', 'Cheltenham'], ['City Of Bristol', 'Bristol'], ['Edinburgh', 'Edinburgh']];
    if (!sites.length) return [];
    return towns.map(function (t) {
      return {
        n: sites.filter(function (s) { return cityKey(s.city) === cityKey(t[0]) && (s.kind === 'd' || s.kind === 'lot' || s.kind === 'pre' || s.kind === 's'); }).length,
        l: t[1] + ' A/B'
      };
    });
  }

  function dealCounts() {
    const r = (typeof UW !== 'undefined' && UW.result && !(UW.result.errors && UW.result.errors.length)) ? UW.result : null;
    const niy = (typeof UW !== 'undefined' && UW.state) ? UW.state.entryYield : null;
    const mode = (typeof UW !== 'undefined' && UW.state && UW.state.niyMode === 'average' && !UW.state.niyUserOverride) ? ' area' : '';
    if (!r) return [{ n: '—', l: 'Needs rent and OPEX' }];
    const irr = r.levered && r.levered.irr;
    const mult = r.levered && r.levered.multiple;
    return [
      { n: money(r.annualRent), l: 'Rent' },
      { n: money(r.noi), l: 'NOI' },
      { n: (niy == null ? '—' : Number(niy).toFixed(2) + '%') + mode, l: 'NIY used' },
      { n: money(r.bid), l: 'Max bid' },
      { n: rate(irr), l: 'Levered IRR' },
      { n: (mult == null || !isFinite(+mult) ? '—' : Number(mult).toFixed(2) + '×'), l: 'Multiple' }
    ];
  }

  const PPS = { Manchester: '…', Bristol: '…', Cheltenham: '…', Glasgow: '…', Edinburgh: '…', Liverpool: '…', Cheshire: '…', Birmingham: '…' };
  let dealStep = 0;

  function compact(n) {
    if (n == null || !isFinite(+n)) return '—';
    const sign = n < 0 ? '−' : '';
    const a = Math.abs(n);
    if (a >= 1000000) {
      const m = a / 1000000;
      const text = m >= 10 ? m.toFixed(1) : m.toFixed(1);
      return sign + '£' + text.replace(/\.0$/, '') + 'm';
    }
    if (a >= 10000) return sign + '£' + Math.round(a / 1000) + 'k';
    return sign + '£' + Math.round(a).toLocaleString('en-GB');
  }
  function pct1(n) {
    if (n == null || !isFinite(+n)) return '—';
    const v = Math.abs(n) <= 2 ? n * 100 : n;
    return v.toFixed(1) + '%';
  }

  function cityKey(city) {
    const t = String(city || '');
    if (/edinburgh/i.test(t)) return 'Edinburgh';
    if (/bristol/i.test(t)) return 'Bristol';
    if (/cheltenham|gloucester/i.test(t)) return 'Cheltenham';
    if (/liverpool|birkenhead|wirral|merseyside/i.test(t)) return 'Liverpool';
    if (/cheshire|\bchester\b|crewe|macclesfield|warrington/i.test(t)) return 'Cheshire';
    if (/birmingham|solihull|sutton coldfield/i.test(t)) return 'Birmingham';
    if (/manchester|salford|bolton|stockport|oldham|bury|wigan|trafford/i.test(t)) return 'Manchester';
    return t;
  }

  function moneySqft(n) {
    if (n == null || !isFinite(+n)) return '';
    return '£' + Math.round(+n).toLocaleString('en-GB');
  }
  function saleCount(n) {
    return Number(n).toLocaleString('en-GB');
  }
  function priceHtml(city) {
    const row = PPS[city];
    if (row === '…') return '…';
    const paid = row && row.price_paid;
    if (paid && paid.median_gbp != null && paid.n >= 5 && !(row.all && row.all.median_gbp_per_sqft != null)) {
      return '<b>' + moneySqft(paid.median_gbp) + '</b> median sale ' + esc(paid.year) + ' · n=' + saleCount(paid.n);
    }
    if (!row || row.floor === false) return 'no floor-area data';
    const all = row.all;
    if (!all || all.median_gbp_per_sqft == null || !(all.n >= 5)) return 'no floor-area data';
    let html = '<b>' + moneySqft(all.median_gbp_per_sqft) + '/sq ft</b> · n=' + saleCount(all.n);
    [['houses', 'Houses'], ['flats', 'Flats']].forEach(function (pair) {
      const block = row[pair[0]];
      if (!block || block.median_gbp_per_sqft == null || !(block.n >= 5)) return;
      html += '<span class="ios-city-split">' + pair[1] + ' ' + moneySqft(block.median_gbp_per_sqft) + '/sq ft · n=' + saleCount(block.n) + '</span>';
    });
    return html;
  }

  function loadPrices() {
    const cities = ['Manchester', 'Bristol', 'Cheltenham', 'Glasgow', 'Edinburgh', 'Liverpool', 'Cheshire', 'Birmingham'];
    fetch('comps/home-ppsqft.json').then(function (r) { return r.json(); }).then(function (data) {
      const areas = (data && data.areas) || {};
      cities.forEach(function (city) {
        PPS[city] = Object.prototype.hasOwnProperty.call(areas, city) && areas[city] ? areas[city] : { floor: false };
      });
      if (document.body.classList.contains('ios-find')) paintFind();
    }).catch(function () {
      cities.forEach(function (city) {
        if (PPS[city] === '…') PPS[city] = { missing: true };
      });
      if (document.body.classList.contains('ios-find')) paintFind();
    });
  }

  function leadCount(city) {
    const sites = (window.DM && DM.sites) || [];
    if (!sites.length) return null;
    const want = cityKey(city);
    return sites.filter(function (s) {
      return cityKey(s.city) === want && (s.kind === 'd' || s.kind === 'lot' || s.kind === 'pre' || s.kind === 's');
    }).length;
  }

  function openCity(city) {
    if (window.DM) DM.scope = city;
    viewMode('distress');
    const sel = document.getElementById('dm_scope');
    if (sel) {
      sel.value = city;
      sel.dispatchEvent(new Event('change'));
    }
  }

  function paintFind() {
    const towns = [['Manchester', 'Manchester'], ['Liverpool', 'Liverpool'], ['Cheshire', 'Cheshire'], ['Birmingham', 'Birmingham'], ['City Of Bristol', 'Bristol'], ['Cheltenham', 'Cheltenham'], ['Glasgow', 'Glasgow'], ['Edinburgh', 'Edinburgh']];
    const host = screenHost();
    host.innerHTML = '<div class="bd-top lc-head"><div><p class="lc-kicker">Find</p><h1>Choose an area</h1><p class="lc-purpose">Tap an area to see who has to sell there. Where a floor area is matched, the price is £ per sq ft. Liverpool, Cheshire and Birmingham show the 2025 median recorded sale, because no floor area is matched.</p></div></div><div class="ios-cities">' +
      towns.map(function (t) {
        const n = leadCount(t[0]);
        const label = t[1] === 'Manchester' ? 'Greater Manchester' : t[1];
        const price = PPS[t[1]];
        const priceText = price && price.missing ? '£/sq ft unavailable' : priceHtml(t[1]);
        return '<button type="button" class="ios-city" data-city="' + esc(t[0]) + '"><span class="ios-city-name">' + esc(label) + '</span><span class="ios-city-meta">' + (n == null ? 'A/B/C leads' : n + ' A/B/C lead' + (n === 1 ? '' : 's')) + '</span><span class="ios-city-yield">' + priceText + '</span></button>';
      }).join('') + '</div><button type="button" class="ios-text" id="lc_details">' + (document.body.classList.contains('ios-details') ? 'Hide details' : 'Details') + '</button>';
    host.querySelectorAll('.ios-city').forEach(function (btn) {
      btn.onclick = function () { openCity(btn.getAttribute('data-city')); };
    });
    document.getElementById('lc_details').onclick = function () {
      document.body.classList.toggle('ios-details');
      this.textContent = document.body.classList.contains('ios-details') ? 'Hide details' : 'Details';
    };
    document.body.classList.add('ios-find');
    document.body.classList.remove('ios-deal');
    markNav('assets');
  }

  function paintScreen(mode) {
    screenHost().hidden = mode === 'auctions';
    if (mode === 'auctions') { document.body.classList.remove('ios-find', 'ios-deal'); markNav(mode); return; }
    if (mode === 'board') {
      document.body.classList.remove('ios-find', 'ios-deal');
      markNav('board');
      const host = screenHost();
      host.hidden = false;
      if (window.lcBoard) window.lcBoard.paint(host);
      else host.innerHTML = '<p class="lc-kicker">Board</p><h1>The board is loading.</h1>';
      return;
    }
    if (mode === 'assets') return paintFind();
    if (mode === 'rentgap') {
      document.body.classList.remove('ios-find', 'ios-deal');
      markNav(mode);
      const host = screenHost();
      if (window.lcRentGap) window.lcRentGap.paint(host);
      else host.innerHTML = '<p class="lc-kicker">More</p><h1>LHA vs market rent</h1><p>The rent comparison has not loaded.</p>';
      return;
    }
    document.body.classList.remove('ios-find');
    if (mode === 'deal') {
      document.body.classList.add('ios-deal');
      paintDealChrome();
      markNav(mode);
      return;
    }
    document.body.classList.remove('ios-deal');
    // Leads has its own header with the band counts; a second title here would repeat it.
    if (mode === 'distress') { screenHost().hidden = true; markNav(mode); return; }
    const copy = COPY[mode] || ['More', 'More', 'The rest of the book. Nothing here is a recommendation.'];
    const stats = mode === 'distress' || mode === 'sales' ? leadCounts() : [];
    const host = screenHost();
    host.innerHTML = '<div class="bd-top lc-head"><div><p class="lc-kicker">' + esc(copy[0]) + '</p><h1>' + esc(copy[1]) + '</h1><p class="lc-purpose">' + esc(copy[2]) + '</p></div></div>' +
      (stats.length ? '<div class="lc-stats">' + stats.map(function (s) {
        return '<div><b>' + esc(s.n) + '</b><span>' + esc(s.l) + '</span></div>';
      }).join('') + '</div>' : '');
    markNav(mode);
  }

  function fold(el, label) {
    if (!el || el.closest('details.lc-fold')) return;
    const details = document.createElement('details');
    details.className = 'lc-fold';
    const summary = document.createElement('summary');
    summary.textContent = label;
    details.appendChild(summary);
    el.parentNode.insertBefore(details, el);
    details.appendChild(el);
  }

  function clipLong(root) {
    if (!root) return;
    root.querySelectorAll('p, .foot').forEach(function (p) {
      if (p.dataset.clipped || p.closest('.lc-decision, .lc-screen, details, table, .lc-stats, .ios-buy')) return;
      if (p.querySelector('button, input, select, table')) return;
      const plain = p.textContent.replace(/\s+/g, ' ').trim();
      if (plain.length < 170) return;
      const full = p.innerHTML;
      // Cut at the end of the first sentence when it is short enough, otherwise at a word with an ellipsis.
      const first = (plain.match(/^.{40,160}?[.!?](?=\s|$)/) || [])[0];
      const short = first || plain.slice(0, 140).replace(/\s+\S*$/, '') + '…';
      p.textContent = short + ' ';
      const details = document.createElement('details');
      details.className = 'lc-inline';
      details.innerHTML = '<summary>More</summary><div>' + full + '</div>';
      p.appendChild(details);
      p.dataset.clipped = '1';
    });
  }

  function foldStatic() {
    const aside = document.querySelector('aside.card');
    if (aside && !aside.dataset.moved) {
      // One place for caveats: the footer's "Sources and caveats". A second Caveats fold on every page was noise.
      const foot = document.querySelector('footer.lc-note details.lc-inline');
      if (foot) {
        const box = document.createElement('div');
        box.className = 'lc-caveats';
        while (aside.firstChild) box.appendChild(aside.firstChild);
        foot.appendChild(box);
        aside.dataset.moved = '1';
        aside.hidden = true;
      } else {
        fold(aside, 'Caveats');
        const fbox = aside.closest('details.lc-fold');
        if (fbox && fbox.parentNode && fbox.parentNode.lastElementChild !== fbox) fbox.parentNode.appendChild(fbox);
      }
    }
    const legend = document.querySelector('.legend');
    if (legend) fold(legend, 'Method');
    const demand = document.getElementById('f_demand');
    if (demand) fold(demand, 'Evidence');
    const table = document.getElementById('tfun');
    if (table) fold(table.closest('.scroll') || table, 'Full table');
    const chart = document.getElementById('f_chart');
    if (chart && chart.childElementCount) fold(chart, 'Evidence');
  }

  function foldComps() {
    const table = document.getElementById('comp_table');
    if (table && table.childElementCount) fold(table, 'Full table');
    fold(document.getElementById('comp_sales'), 'Full table');
    const yields = document.getElementById('comp_area_yields');
    if (yields && yields.closest('details.lc-fold')) yields.closest('details.lc-fold').open = true;
    fold(document.getElementById('comp_rents'), 'Sources');
    fold(document.getElementById('comp_yields'), 'Evidence');
    const lead = document.querySelector('#comps_view .lead');
    if (lead) clipLong(lead.parentNode);
  }

  function foldLeads() {
    // The map stays on screen. Leaflet must be told when its box changes size, or it draws for the wrong size and vanishes on zoom.
    const map = document.getElementById('dm_map');
    if (map && !map.dataset.sized && window.ResizeObserver) {
      map.dataset.sized = '1';
      new ResizeObserver(function () { if (window.DM && DM.map && DM.map.invalidateSize) DM.map.invalidateSize(); }).observe(map);
    }
    // The explanations go under the map, so the map is on the first screen.
    const tail = document.getElementById('dm_buy');
    if (tail) document.querySelectorAll('#distress_view details.dm-key').forEach(function (d) { if (!d.dataset.moved) { d.dataset.moved = '1'; tail.parentNode.insertBefore(d, tail.nextSibling); } });
    const intro = document.querySelector('#distress_view .ctl .foot');
    if (intro && intro.parentElement) clipLong(intro.parentElement);
  }

  function foldNiy() {
    const box = document.getElementById('niy_box');
    if (!box || box.querySelector(':scope > details.ios-disc')) return;
    const keep = new Set();
    const heading = box.querySelector('h3');
    const radios = box.querySelector('.ctl');
    const select = box.querySelector('select');
    if (heading) keep.add(heading);
    if (radios) keep.add(radios);
    if (select && select.closest('label')) keep.add(select.closest('label'));
    const extra = [...box.children].filter(function (child) { return !keep.has(child) && child.tagName !== 'DETAILS'; });
    if (!extra.length) return;
    const details = document.createElement('details');
    details.className = 'ios-disc';
    details.innerHTML = '<summary>Evidence</summary>';
    extra.forEach(function (child) { details.appendChild(child); });
    box.appendChild(details);
  }

  function relabel(root) {
    const map = {
      'Asset / scheme name': 'Name',
      'City': 'Town',
      'Postcode / sector': 'Postcode',
      'Rent-paying legal tenant': 'Who pays the rent',
      'Rent evidence': 'How sure is the rent',
      'Listing / quote source URL': 'Link',
      'Purchase price £ (0 = NIY bid)': 'Price, if you already know it',
      'Target entry NIY %': 'Yield you want, %',
      'OPEX margin % of rent': 'Running costs, % of rent',
      'Debt LTV % of purchase price': 'Loan, % of the price',
      'Interest rate % (interest only)': 'Interest rate, %',
      'Exit NOI yield % (assumption, not evidence)': 'Exit yield, %',
      'Rented-unit income basis': 'How the rent is entered',
      'BRMA for LHA benchmark': 'Benefit area',
      'Capex £ per unit, one-off': 'Works per home, £',
      'Additional scheme-level works £': 'Other works, £',
      'Annual rent £ / unit': 'Rent per year',
      'LHA category': 'Bed size',
      'Tenure': 'Type'
    };
    root.querySelectorAll('small, th, h2, h3').forEach(function (el) {
      const key = el.textContent.trim();
      if (map[key]) el.textContent = map[key];
    });
    const niy = root.querySelector('#niy_box h3');
    if (niy) niy.textContent = 'Yield you want to buy at';
    const rr = document.getElementById('rr_card');
    const h = rr && rr.querySelector('h2');
    if (h) h.textContent = 'Rent roll';
  }

  function cardWith(selector) {
    const el = document.querySelector(selector);
    return el ? el.closest('.card') || el : null;
  }

  function showStep(index) {
    const steps = document.querySelectorAll('#deal_body .ios-step');
    if (!steps.length) return;
    dealStep = Math.max(0, Math.min(steps.length - 1, index));
    steps.forEach(function (step, i) { step.hidden = i !== dealStep; });
    document.querySelectorAll('.ios-progress button').forEach(function (btn, i) {
      btn.classList.toggle('on', i === dealStep);
      btn.classList.toggle('done', i < dealStep);
    });
    const dealView = document.getElementById('deal_view');
    if (dealView && !dealView.classList.contains('hidden')) paintDealChrome();
    if (dealStep === 3) refreshResult();
    if (dealStep === 4 && window.lcReverse) {
      const node = document.getElementById('reverse_irr');
      if (node) window.lcReverse.mount(node);
    }
    window.scrollTo(0, 0);
  }

  function paintDealChrome() {
    const names = ['Property', 'Rent roll', 'Assumptions', 'Your bid', 'Required rent'];
    const host = screenHost();
    host.innerHTML = '<div class="ios-progress" role="tablist">' + names.map(function (name, i) {
      return '<button type="button" data-step="' + i + '"' + (i === dealStep ? ' class="on"' : '') + '>' + (i + 1) + ' ' + name + '</button>';
    }).join('') + '</div>';
    host.querySelectorAll('button').forEach(function (btn) {
      btn.onclick = function () { showStep(Number(btn.getAttribute('data-step'))); };
    });
  }

  function yearlyCash(result) {
    const state = UW.state || {};
    const start = Number(state.completionMonth) || 0;
    const exit = start + (Number(state.holdYears) || 0) * 12;
    const years = [];
    (result.schedule || []).forEach(function (row) {
      if (row.m <= start || row.m > exit) return;
      const index = Math.floor((row.m - start - 1) / 12);
      if (!years[index]) years[index] = { noi: 0, debt: 0, net: 0 };
      years[index].noi += Number(row.noi) || 0;
      years[index].debt += -(Number(row.interest) || 0);
      years[index].net += (Number(row.noi) || 0) + (Number(row.interest) || 0);
    });
    return years.filter(Boolean);
  }

  function chartSvg(years) {
    const width = 640, height = 280, padL = 56, padB = 36, padT = 16, padR = 12;
    const max = Math.max(1, ...years.map(function (y) { return Math.max(y.noi, y.debt, y.net, 0); }));
    const innerW = width - padL - padR;
    const innerH = height - padT - padB;
    const group = innerW / Math.max(years.length, 1);
    const bar = Math.min(18, group / 4);
    let ticks = '';
    for (let i = 0; i <= 4; i++) {
      const value = max * (i / 4);
      const y = padT + innerH - (value / max) * innerH;
      ticks += '<line x1="' + padL + '" y1="' + y + '" x2="' + (width - padR) + '" y2="' + y + '" stroke="#e1e7ec"/>';
      ticks += '<text x="' + (padL - 8) + '" y="' + (y + 4) + '" text-anchor="end" fill="#5c6b78" font-size="11">' + (value / 1000000).toFixed(1) + '</text>';
    }
    const series = [
      ['noi', '#021726', 'NOI'],
      ['debt', '#9DC8ED', 'Debt service'],
      ['net', '#8aa0b0', 'Net cash']
    ];
    let bars = '';
    years.forEach(function (year, i) {
      const x0 = padL + i * group + group / 2 - bar * 1.6;
      series.forEach(function (s, k) {
        const h = Math.max(0, (year[s[0]] / max) * innerH);
        const x = x0 + k * (bar + 3);
        const y = padT + innerH - h;
        bars += '<rect x="' + x + '" y="' + y + '" width="' + bar + '" height="' + h + '" fill="' + s[1] + '" rx="2"/>';
      });
      bars += '<text x="' + (padL + i * group + group / 2) + '" y="' + (height - 12) + '" text-anchor="middle" fill="#5c6b78" font-size="12">Year ' + (i + 1) + '</text>';
    });
    const legend = series.map(function (s, i) {
      return '<rect x="' + (padL + i * 150) + '" y="4" width="10" height="10" fill="' + s[1] + '"/><text x="' + (padL + 16 + i * 150) + '" y="13" fill="#021726" font-size="12">' + s[2] + '</text>';
    }).join('');
    return '<svg viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="Cash flow over the hold, £ million">' + legend + ticks + bars +
      '<text x="14" y="' + (height / 2) + '" transform="rotate(-90 14 ' + (height / 2) + ')" fill="#5c6b78" font-size="11">£ million</text></svg>';
  }

  function sensitivityTable(result) {
    const entry = Number(UW.state.entryYield);
    const exit = Number(UW.state.exitYield);
    if (!isFinite(entry) || !isFinite(exit)) return '<p>Set a yield to see the grid.</p>';
    const rows = [entry - 1, entry, entry + 1];
    const cols = [exit - 0.5, exit, exit + 0.5];
    let html = '<p class="lc-purpose">Maximum bid. Down the side is the yield you buy at. Across is the exit yield.</p><table class="ios-grid"><thead><tr><th>Buy at</th>' + cols.map(function (c) {
      return '<th>' + c.toFixed(1) + '%</th>';
    }).join('') + '</tr></thead><tbody>';
    rows.forEach(function (row) {
      html += '<tr><th>' + row.toFixed(2) + '%</th>';
      cols.forEach(function (col) {
        const copy = Object.assign({}, UW.state, { entryYield: row, exitYield: col, rows: (UW.state.rows || []).map(function (r) { return Object.assign({}, r); }) });
        let bid = null;
        try {
          const out = UW.compute(copy);
          if (!(out.errors && out.errors.length)) bid = out.bid;
        } catch (e) {}
        const here = Math.abs(row - entry) < 0.001 && Math.abs(col - exit) < 0.001;
        html += '<td' + (here ? ' class="here"' : '') + '>' + compact(bid) + '</td>';
      });
      html += '</tr>';
    });
    return html + '</tbody></table>';
  }

  function refreshResult() {
    const host = document.getElementById('ios_result');
    if (!host || typeof UW === 'undefined') return;
    const result = UW.result;
    const ok = result && !(result.errors && result.errors.length);
    if (!ok) {
      host.innerHTML = '<p class="lc-purpose">' + esc((result && result.errors && result.errors[0]) || 'Add the rent and the running costs to see a bid.') + '</p>';
      return;
    }
    const years = yearlyCash(result);
    const mult = result.levered && result.levered.multiple;
    host.innerHTML = '<p class="ios-kicker">Your bid</p><p class="ios-hero">' + compact(result.bid) + '</p>' +
      '<div class="ios-support"><div><b>' + pct1(result.levered && result.levered.irr) + '</b><span>Levered return</span></div><div><b>' + (mult == null ? '—' : Number(mult).toFixed(2) + '×') + '</b><span>Multiple</span></div><div><b>' + compact(result.noi) + '</b><span>NOI</span></div><div><b>' + compact(result.annualRent) + '</b><span>Rent</span></div></div>' +
      '<h2 class="ios-h">Cash flow over the hold</h2>' + (years.length ? chartSvg(years) : '<p>No operating years yet.</p>') +
      '<details class="ios-disc"><summary>Bid if the yields move</summary>' + sensitivityTable(result) + '<p class="lc-purpose">Each cell is the maximum bid. The highlighted cell is the yield you entered.</p></details>' +
      '<details class="ios-disc"><summary>Where the return comes from</summary><div class="ios-returns"><div><span>Money you put in</span><b>' + compact(result.levered && result.levered.equity) + '</b></div><div><span>Profit</span><b>' + compact(result.levered && result.levered.profit) + '</b></div><div><span>Multiple</span><b>' + (mult == null ? '—' : Number(mult).toFixed(2) + '×') + '</b></div></div></details>';
  }

  function layoutDeal(body) {
    const property = cardWith('#uw_name');
    const units = cardWith('#uw_units');
    const price = cardWith('#uw_opexMargin');
    const capex = cardWith('#uw_capex');
    const timing = body.querySelector('details') ? body.querySelector('details').closest('.card') : null;
    const calc = cardWith('#uw_calculate');
    const results = document.getElementById('uw_results');
    const saved = document.getElementById('uw_saved');
    const tools = body.querySelector('.ctl');
    const rr = document.getElementById('rr_card');
    const advanced = document.createElement('details');
    advanced.className = 'ios-disc';
    advanced.innerHTML = '<summary>Advanced</summary>';
    const income = units && units.querySelector('.dlgrid');
    const lha = document.getElementById('uw_lha_reference');
    if (income) advanced.appendChild(income);
    if (lha) advanced.appendChild(lha);
    if (capex) advanced.appendChild(capex);
    if (timing && timing !== property) advanced.appendChild(timing);

    function pane(index, title, helper) {
      const step = document.createElement('section');
      step.className = 'ios-step';
      step.dataset.step = String(index);
      step.innerHTML = '<h1>' + title + '</h1><p class="lc-purpose">' + helper + '</p><div class="ios-step-body"></div><div class="ios-nav"></div>';
      return step;
    }
    const steps = [
      pane(0, 'Property', 'Name the building and the town.'),
      pane(1, 'Rent roll', 'Upload the schedule, or type the rent.'),
      pane(2, 'Assumptions', 'The yield you want to buy at, costs, loan and interest.'),
      pane(3, 'Your bid', 'What you could pay, and what it earns.'),
      pane(4, 'Required rent', 'The rent this deal needs, and the sale price its rent needs, for the return you set.')
    ];
    const bodies = steps.map(function (step) { return step.querySelector('.ios-step-body'); });
    if (property) bodies[0].appendChild(property);
    if (rr) bodies[1].appendChild(rr);
    if (units) bodies[1].appendChild(units);
    if (advanced.childElementCount > 1) bodies[1].appendChild(advanced);
    if (price) bodies[2].appendChild(price);
    const result = document.createElement('div');
    result.id = 'ios_result';
    bodies[3].appendChild(result);
    const notes = document.createElement('details');
    notes.className = 'ios-disc';
    notes.innerHTML = '<summary>Cash flow and notes</summary>';
    if (results) notes.appendChild(results);
    bodies[3].appendChild(notes);
    if (tools) bodies[3].appendChild(tools);
    if (saved) bodies[3].appendChild(saved);
    if (calc) { calc.classList.add('ios-hide'); bodies[3].appendChild(calc); }
    const reverse = document.createElement('div');
    reverse.id = 'reverse_irr';
    bodies[4].appendChild(reverse);
    if (window.lcReverse) window.lcReverse.mount(reverse);

    const wrap = document.createElement('div');
    wrap.className = 'ios-steps';
    steps.forEach(function (step, i) {
      const nav = step.querySelector('.ios-nav');
      if (i > 0) nav.innerHTML += '<button type="button" class="ios-text" data-back>Back</button>';
      if (i < steps.length - 1) nav.innerHTML += '<button type="button" class="btn ios-next" data-next>' + (i === 3 ? 'Required rent' : i === 2 ? 'See your bid' : 'Next') + '</button>';
      wrap.appendChild(step);
    });
    body.appendChild(wrap);
    wrap.addEventListener('click', function (e) {
      if (e.target.closest('[data-next]')) showStep(dealStep + 1);
      if (e.target.closest('[data-back]')) showStep(dealStep - 1);
    });
    relabel(body);
    foldNiy();
    if (window.lcRentScenarios) window.lcRentScenarios.mount();
    showStep(dealStep);
  }

  function parkExtras() {
    const rent = document.querySelector('.ios-step[data-step="1"] .ios-step-body');
    const assume = document.querySelector('.ios-step[data-step="2"] .ios-step-body');
    const rr = document.getElementById('rr_card');
    if (rr && rent && !rent.contains(rr)) rent.insertBefore(rr, rent.firstChild);
    const box = document.getElementById('niy_box');
    if (box && assume && !assume.contains(box)) assume.insertBefore(box, assume.firstChild);
  }

  function shapeDeal() {
    const body = document.getElementById('deal_body');
    if (!body) return;
    if (!body.querySelector('.ios-steps')) layoutDeal(body);
    else {
      relabel(body);
      parkExtras();
      foldNiy();
      refreshResult();
      if (window.lcRentScenarios) window.lcRentScenarios.mount();
      const reverse = document.getElementById('reverse_irr');
      if (reverse && window.lcReverse) window.lcReverse.mount(reverse);
    }
    const dealView = document.getElementById('deal_view');
    if (dealView && !dealView.classList.contains('hidden')) {
      document.body.classList.add('ios-deal');
      document.body.classList.remove('ios-find');
      paintDealChrome();
    }
  }

  function tidy(mode) {
    installNav();
    foldStatic();
    paintScreen(mode);
    if (mode === 'comps') foldComps();
    if (mode === 'distress') foldLeads();
    if (mode === 'deal') shapeDeal();
    if (mode === 'assets') foldStatic();
    if (mode !== 'auctions' && mode !== 'board' && window.lcBoard) window.lcBoard.fold(document.getElementById(mode + '_view'));
    if (mode !== 'auctions') clipLong(document.getElementById(mode + '_view'));
  }

  function hook(name, after) {
    const prev = window[name];
    if (typeof prev !== 'function' || prev._focus) return;
    const wrapped = function () {
      const out = prev.apply(this, arguments);
      const run = function () { try { after(); } catch (e) { console.log('focus', e); } };
      if (out && typeof out.then === 'function') return out.then(function (v) { run(); return v; });
      run();
      return out;
    };
    wrapped._focus = true;
    window[name] = wrapped;
  }

  installNav();
  if (typeof viewMode === 'function' && !viewMode._focus) {
    const prev = viewMode;
    const wrapped = function (mode) {
      if (mode === 'sales') mode = 'distress';
      const out = prev.call(this, mode);
      if (mode === 'auctions' && location.hash !== '#auctions') history.replaceState(null, '', '#auctions');
      syncHash(mode);
      const run = function () { tidy(mode); };
      if (out && typeof out.then === 'function') return out.then(function (v) { run(); return v; });
      setTimeout(run, 0);
      return out;
    };
    wrapped._focus = true;
    viewMode = wrapped;
  }
  if (typeof navGo === 'function' && !navGo._focus) {
    const prevGo = navGo;
    const wrappedGo = function (g) {
      if (g === 'find') return viewMode('assets');
      return prevGo(g);
    };
    wrappedGo._focus = true;
    navGo = wrappedGo;
  }
  hook('uwUpdate', shapeDeal);
  hook('uwStart', function () { setTimeout(shapeDeal, 0); });
  hook('dmStart', function () {
    setTimeout(function () {
      const view = document.getElementById('distress_view');
      if (view && !view.classList.contains('hidden')) {
        foldLeads();
        paintScreen('distress');
      } else if (document.body.classList.contains('ios-find')) paintFind();
    }, 0);
  });

  loadPrices();
  const watch = new MutationObserver(function () {
    if (!document.body.classList.contains('ios-deal')) return;
    const box = document.getElementById('niy_box');
    if (box && !box.querySelector(':scope > details.ios-disc')) foldNiy();
  });
  const dealBody = document.getElementById('deal_body');
  if (dealBody) watch.observe(dealBody, { childList: true, subtree: true });
    setTimeout(function () {
    if (window.lcUserNav) return;
    if (!(window.DM && DM.sites && DM.sites.length) && typeof dmStart === 'function') {
      try { dmStart(); } catch (e) {}
      const view = document.getElementById('distress_view');
      const find = document.getElementById('assets_view');
      if (view) view.classList.add('hidden');
      if (find) find.classList.remove('hidden');
    }
    const opening = tabForHash(location.hash) || (location.hash === '#auctions' || window.lcAuctionsActive ? 'auctions' : (location.hash.indexOf('#entry') === 0 ? 'entry' : 'board'));
    // A tab named in the address waits for the scripts after this one, so it opens with the same layout a click gives.
    if (tabForHash(location.hash) && document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { if (tabForHash(location.hash)) viewMode(tabForHash(location.hash)); });
      return;
    }
    viewMode(opening);
  }, 0);
  window.addEventListener('hashchange', function () {
    const tab = tabForHash(location.hash);
    if (!tab) return;
    window.lcUserNav = true;
    closeMore();
    viewMode(tab);
  });
  let tries = 0;
  const waitSites = setInterval(function () {
    tries += 1;
    const ready = window.DM && DM.sites && DM.sites.length;
    if (!ready && tries < 25) return;
    clearInterval(waitSites);
    const title = document.querySelector('#lc_screen h1');
    if (!title) return;
    if (title.textContent === 'Where to look') paintScreen('assets');
    if (title.textContent === 'Who has to sell') paintScreen('distress');
  }, 400);
})();
