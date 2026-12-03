/* Figures first. Every screen leads with the decision and the numbers; method, caveats and help sit behind a
   one-line "How this works" fold. Applied after each screen renders, so the screen modules stay as they are.
   - "Takeaways" prose cards are hidden: the tiles and charts beside them already carry the figures.
   - Long disclaimers at the top of a screen fold into "How this works".
   - Deal model: pick a deal → verdict → 14 hurdles → inputs (folded) → quick single-property model (folded). */
(function () {
  'use strict';
  if (typeof document === 'undefined') return;

  function fold(el, label, open) {
    if (!el || !el.parentNode || el.closest('details.tidy-fold') || el.dataset.tidy) return;
    el.dataset.tidy = '1';
    // A second long note in the same panel joins the fold already there, so a panel never shows two folds of one name.
    const twin = [...el.parentNode.children].find(function (n) { return n.tagName === 'DETAILS' && n.classList.contains('tidy-fold') && n.firstElementChild && n.firstElementChild.textContent === label; });
    if (twin) { twin.appendChild(el); return; }
    const d = document.createElement('details');
    d.className = 'tidy-fold';
    if (open) d.open = true;
    d.innerHTML = '<summary>' + label + '</summary>';
    el.parentNode.insertBefore(d, el);
    d.appendChild(el);
  }

  function hideTakeaways(root) {
    root.querySelectorAll('article.bd-chart, .card').forEach(function (a) {
      const h = a.querySelector(':scope > h2, :scope > h3');
      if (!h || !/^Takeaways$/i.test(h.textContent.trim()) || a.hidden) return;
      a.hidden = true;
      if (a.parentElement) a.parentElement.classList.add('tidy-solo');
    });
  }

  // Deal model: decision before inputs.
  let inputsOpen = null;
  function tidyDeal() {
    const view = document.getElementById('deal_view');
    if (!view) return;
    const gates = document.getElementById('gates_root');
    const head = view.querySelector(':scope > .sheet-head');
    const quick = document.getElementById('quick_model');
    // Moving these drops the cursor out of whatever box is being typed in, so put it back afterwards.
    const typing = document.activeElement;
    // The Acquisition | Development switch (assets/dev-ui.js) keeps itself at the very top, so the model goes just
    // under it. Putting the model first instead made the two scripts swap places for ever, several times a second,
    // which dragged the page down and stopped it scrolling.
    let first = view.firstElementChild;
    while (first && (first.id === 'deal_mode' || first.id === 'dev_body')) first = first.nextElementSibling;
    if (gates && first !== gates) view.insertBefore(gates, first);
    if (head && gates && head.previousElementSibling !== gates) gates.after(head);
    if (typing && typing !== document.activeElement && typing.isConnected && typeof typing.focus === 'function') typing.focus({preventScroll: true});
    if (quick) {
      // Other scripts may move the quick model back; keep one fold and put it back inside each time.
      let d = document.getElementById('tidy_quick');
      if (!d) {
        d = document.createElement('details');
        d.id = 'tidy_quick';
        d.className = 'tidy-fold';
        d.innerHTML = '<summary>Quick model: one property, without a deal file</summary>';
      }
      if (quick.parentElement !== d) d.appendChild(quick);
      const anchor = view.querySelector(':scope > details.sheet-detail');
      if (d.parentElement !== view || (anchor && d.nextElementSibling !== anchor)) { if (anchor) view.insertBefore(d, anchor); else view.appendChild(d); }
    }
    const bd = gates && gates.querySelector(':scope > .bd');
    // The tabbed Model page lays itself out; nothing here should fold or move its parts.
    if (bd && bd.classList.contains('deal-v2')) return;
    if (!bd || bd.dataset.tidied === bd.innerHTML.length + '') return;
    const pickers = bd.querySelectorAll(':scope > .bd-auc');
    const picker = bd.querySelector(':scope > .deal-scn-why') || pickers[pickers.length - 1];
    const verdict = bd.querySelector('#deal-verdict');
    const steps = [...bd.querySelectorAll(':scope > section.deal-step')];
    // The inputs step is the one headed "Inputs". Once folded it is no longer a direct child, so it is never wrapped twice
    // (the hurdles step also holds tick boxes, so "has an input" is not a safe test).
    const headed = function (sec) { const h = sec.querySelector(':scope > h2, :scope > h3'); return h ? h.textContent.trim() : ''; };
    const already = bd.querySelector(':scope > details.tidy-inputs');
    const inputs = already ? null : steps.find(function (sec) { return /^Inputs$/i.test(headed(sec)); });
    const hurdles = steps.find(function (sec) { return sec !== inputs && sec !== verdict && !/^Inputs$/i.test(headed(sec)); });
    bd.querySelectorAll(':scope > p.deal-help, :scope > ol.deal-flow').forEach(function (n) { n.style.display = 'none'; });
    let at = picker || bd.querySelector(':scope > h1');
    [verdict, hurdles].forEach(function (n) { if (n && at) { if (at.nextElementSibling !== n) at.after(n); at = n; } });
    if (inputs) {
      const loaded = !!(window.lcGates && window.lcGates.exampleId && window.lcGates.exampleId());
      const open = inputsOpen == null ? !loaded : inputsOpen;
      const d = document.createElement('details');
      d.className = 'tidy-fold tidy-inputs';
      d.open = open;
      d.innerHTML = '<summary>Inputs: change the price, rent, costs, loan or exit</summary>';
      inputs.before(d);
      d.appendChild(inputs);
      d.querySelector('summary').addEventListener('click', function () { inputsOpen = !d.open; });
    }
    bd.dataset.tidied = bd.innerHTML.length + '';
  }

  // Leading disclaimers and method paragraphs fold away.
  function tidyNotes() {
    const accom = document.querySelector('#accom_view .accuracy-accom');
    if (accom) {
      fold(accom, 'How to read these figures');
      const d = accom.closest('details.tidy-fold'), view = document.getElementById('accom_view');
      if (d && view && view.lastElementChild !== d) view.appendChild(d);
    }
    document.querySelectorAll('h2').forEach(function (h) {
      if (!/^Local OMV \/ LHA: comparable evidence first$/.test(h.textContent.trim())) return;
      const lead = h.nextElementSibling;
      if (lead && lead.classList.contains('lead')) fold(lead, 'How this evidence works');
    });
  }

  // Any explanatory paragraph over ~300 characters inside a screen folds into a one-line "Method and caveats".
  function foldLongText() {
    document.querySelectorAll('[id$="_view"] p, #map_side p').forEach(function (el) {
      if (el.dataset.tidy || el.closest('details, table, .leaflet-popup, .dm-row, #askd-pane, #deal_view .bd-kpis')) return;
      const t = (el.textContent || '').trim();
      if (t.length < 300) return;
      fold(el, 'Method and caveats');
    });
    // One "Method and caveats" per panel: later ones join the first.
    document.querySelectorAll('#map_side, [id$="_view"] .card').forEach(function (panel) {
      const folds = [...panel.querySelectorAll('details.tidy-fold')].filter(function (d) { return d.firstElementChild && d.firstElementChild.textContent === 'Method and caveats'; });
      folds.slice(1).forEach(function (d) { [...d.children].slice(1).forEach(function (n) { folds[0].appendChild(n); }); d.remove(); });
    });
  }

  // A column with no value in any row is noise: hide it (the data is unknown, not zero).
  function hideEmptyColumns() {
    document.querySelectorAll('[id$="_view"] table, #app table').forEach(function (t) {
      // The development cash flow keeps every month, even a quiet one, so its timeline never skips.
      if (t.closest('#dev_body')) return;
      const rows = [...t.querySelectorAll('tbody tr')].filter(function (r) { return r.children.length > 1; });
      if (rows.length < 3) return;
      const sig = rows.length + ':' + t.rows.length + ':' + (t.textContent || '').length;
      if (t.dataset.tidyCols === sig) return;
      const n = Math.max.apply(null, rows.map(function (r) { return r.children.length; }));
      for (let c = 1; c < n; c++) {
        const empty = rows.every(function (r) { const cell = r.children[c]; return !cell || (!cell.querySelector('input, select, button, textarea') && /^\s*[-—–]?\s*$/.test(cell.textContent || '')); });
        [...t.rows].forEach(function (r) { const cell = r.children[c]; if (cell && !(cell.colSpan > 1)) cell.style.display = empty ? 'none' : ''; });
      }
      t.dataset.tidyCols = sig;
    });
  }

  let timer = null;
  // No caveats, method notes or source footnotes on the pages: they are in the Guide. A fold whose title is one of
  // these is hidden, and so are the small grey source lines.
  const NOTE_FOLD = /^(method and caveats|sources and caveats|caveats|method|sources|how this evidence works|why these signals.*|what the colours mean.*|how it works|details)$/i;
  function hideNotes() {
    document.querySelectorAll('details > summary').forEach(function (s) {
      const d = s.parentElement;
      if (d.closest('#dev_body, #askd-pane') || d.dataset.keep) return;
      if (NOTE_FOLD.test((s.textContent || '').replace(/\s+/g, ' ').trim())) d.hidden = true;
    });
    document.querySelectorAll('p.bd-src, .bd-src, .lc-src, p.src, .foot.src').forEach(function (p) { if (!p.closest('#dev_body')) p.hidden = true; });
    // Method sentences that sit in the page rather than in a fold.
    document.querySelectorAll('[id$="_view"] p, #map_side p, [id$="_view"] .sub').forEach(function (p) {
      if (p.closest('#dev_body, #askd-pane, details[open] table')) return;
      if (/^(Medians use|HM Land Registry Price Paid extracts|Observed transactions|All-size evidence|Low and high are|Click a postcode sector|In this evidence file|Agent market views|Where the auctioneer did not print|Official monthly UC|Choose the full property postcode)/.test((p.textContent || '').trim())) p.hidden = true;
    });
    // The yield evidence tables are working notes for analysts (derived and unverified yields); hidden from the pages.
    // The Model is left alone: its NIY tables are the user's own deal figures.
    document.querySelectorAll('[id$="_view"] h2, [id$="_view"] h3').forEach(function (h) {
      if (/\bNIY\b|^Yield evidence|yield by area and asset/i.test(h.textContent || '')) { const box = h.closest('section, article, .card, .cx-card') || h.parentElement; if (box && !box.closest('#dev_body') && !box.closest('.deal-v2')) box.hidden = true; }
    });
  }
  // A couple of project-made labels in plain words. Figures and inputs are never touched.
  // Industry terms (LHA, OMV, NIY, BRMA, LTV, EPC) stay as they are. Only project-made labels are reworded here.
  const PLAIN = [
    [/\bGates screen\b/g, 'Price screen'], [/\bFloor-area cohort\b/g, 'Size of home']
  ];
  function plainWords() {
    document.querySelectorAll('#lc_screen p, #lc_screen li, #lc_screen td, #lc_screen .sub, h1, h2, h3, h4, summary, th, label, .bd-kicker, .bd-tile > span, .kpi small, .tile span, #lc_sub button, .lc-more-menu b, .lc-more-menu span').forEach(function (el) {
      if (el.closest('#dev_body, #askd-pane, input, select, textarea')) return;
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        if (n.parentElement && n.parentElement.closest('select, option, input, textarea')) continue;
        let t = n.textContent, u = t;
        PLAIN.forEach(function (r) { u = u.replace(r[0], r[1]); });
        if (u !== t) n.textContent = u;
      }
    });
  }
  function run() {
    timer = null;
    try { hideNotes(); } catch (e) { /* keep the page */ }
    try { plainWords(); } catch (e) { /* keep the page */ }
    try { hideTakeaways(document); } catch (e) { /* keep the page */ }
    try { tidyDeal(); } catch (e) { if (window.console) console.warn('tidy deal', e && e.message); }
    try { tidyNotes(); } catch (e) { /* keep the page */ }
    try { foldLongText(); } catch (e) { /* keep the page */ }
    try { hideEmptyColumns(); } catch (e) { /* keep the page */ }
  }
  function later() { if (!timer) timer = setTimeout(run, 200); }

  const css = document.createElement('style');
  css.textContent = '.tidy-solo>.bd-chart:not([hidden]){grid-column:1/-1!important}'
    + 'details.tidy-fold{background:#fff;border:1px solid #e3e7ee;border-radius:12px;padding:10px 14px;margin:10px 0}'
    + 'details.tidy-fold>summary{cursor:pointer;font-weight:600;font-size:14px;color:#33414e}'
    + 'details.tidy-fold[open]>summary{margin-bottom:8px}'
    + 'details.tidy-fold>.card,details.tidy-fold>section{margin:0;box-shadow:none;border:0;padding:0}'
    + '[id$="_view"]>main{grid-template-columns:minmax(0,1fr)!important}[id$="_view"]>main>*{min-width:0}'
    + '.g2{grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)}.g2>*,.kpis>*,.two>*{min-width:0}.kpis{grid-template-columns:repeat(auto-fit,minmax(140px,1fr))}#accom_view .card{overflow-x:auto}'
    + '@media(max-width:860px){.g2{grid-template-columns:minmax(0,1fr)}}'
    + '.deal-needs{margin:10px 0;padding:10px 14px;background:#fffaf0;border:1px solid #f0d9a8;border-radius:10px;font-size:13.5px}.deal-needs ul{margin:6px 0;padding-left:18px}.deal-needs li{margin:3px 0}'
    + '.deal-scenarios{flex-wrap:wrap}.deal-scn-k{display:block;width:100%;font-size:12px;color:#5b6472;margin-bottom:2px}.deal-scn-why{margin:6px 0 0;font-size:13.5px;color:#33414e}'
    + '.deal-rents{margin:10px 0;border:1px solid #e3e7ee;border-radius:10px;padding:10px 14px}.deal-rents>summary{cursor:pointer}.deal-rents table{width:100%;border-collapse:collapse;margin-top:8px;font-size:13.5px}.deal-rents th,.deal-rents td{padding:7px 8px;border-bottom:1px solid #eef2f5;text-align:right;vertical-align:top}.deal-rents .l{text-align:left}.deal-rents th{font-size:11.5px;color:#5b6472;font-weight:600}'
    + '.deal-export{flex-wrap:wrap;align-items:center}.deal-export .deal-export-btn{background:#12355b!important;color:#fff!important;border-color:#12355b!important;font-weight:600}.deal-export .deal-export-btn:disabled{opacity:.6}'
    + '.deal-figs{margin:12px 0 4px}#gates_root #deal-verdict .deal-figs{grid-template-columns:repeat(auto-fit,minmax(118px,1fr))!important;gap:10px!important}#gates_root #deal-verdict .deal-figs .bd-tile{grid-column:auto!important;border:1px solid #e3e7ee;padding:10px 12px}.deal-figs .bd-tile b{font-size:20px}';
  document.head.appendChild(css);

  function start() {
    run();
    new MutationObserver(later).observe(document.body, {childList: true, subtree: true});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  window.lcTidy = {run: run};
})();
