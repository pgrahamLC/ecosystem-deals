/* Merges the weekly Companies House insolvency check (data/distress/insolvency.json, written by
   scripts/distress/ch-insolvency.mjs) into the owner records the Leads view grades.
   Filings are added, never removed: an older filing in the database stays, a new one from this week joins it. */
(function (root) {
  'use strict';
  function noKey(n) { return String(n || '').trim().replace(/^0+/, '').toUpperCase(); }
  function split(s) { return String(s || '').split(' | ').map(function (x) { return x.trim(); }).filter(Boolean); }
  function keyOf(line) { const m = line.match(/^(\d{4}-\d{2}-\d{2})\s+(\S+)/); return m ? m[1] + ' ' + m[2] : line; }

  function mergeFilings(oldS, newS) {
    const seen = {}, out = [];
    split(newS).concat(split(oldS)).forEach(function (l) { const k = keyOf(l); if (!seen[k]) { seen[k] = 1; out.push(l); } });
    return out.sort(function (a, b) { return b.slice(0, 10).localeCompare(a.slice(0, 10)); }).join(' | ');
  }

  // Returns {matched, changed}. changed counts owners whose filings or status moved.
  function merge(owners, file) {
    const cos = (file && file.companies) || {};
    let matched = 0, changed = 0;
    (owners || []).forEach(function (o) {
      const rec = o && o.company_no ? cos[noKey(o.company_no)] : null;
      if (!rec) return;
      matched++;
      const before = (o.insolvency_filings || '') + '|' + (o.ch_status || '');
      o.insolvency_filings = mergeFilings(o.insolvency_filings, rec.filings);
      if (rec.status) o.ch_status = rec.status;
      if (rec.accountsOverdue) { o.accounts_overdue = true; if (rec.accountsDue) o.accounts_next_due = rec.accountsDue; }
      // An owner never graded before is graded now that there is a record to grade.
      if (!o.distress_class || o.distress_class === 'unknown') o.distress_class = 'checked';
      o.ch_checked = file.updated || '';
      if (before !== (o.insolvency_filings || '') + '|' + (o.ch_status || '')) changed++;
    });
    return {matched: matched, changed: changed};
  }

  root.LCInsolvency = Object.freeze({merge: merge, mergeFilings: mergeFilings, noKey: noKey});
})(typeof globalThis !== 'undefined' ? globalThis : this);
