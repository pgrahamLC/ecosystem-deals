/* Private lenders behind the owners on Leads. Pure functions over the charges already held in the database
   (Companies House charges register): group the loans from bridging lenders, second-charge lenders and private
   individuals by lender, and count borrowers, loan age and how many borrowers are already in insolvency.
   A charge shows that a loan exists. It does not show the amount, the term or whether it is in default, so
   loan age is a proxy: bridging loans usually run about 12 months. */
(function (root) {
  'use strict';
  const BRIDGE_MONTHS = 12;

  // One name for a lender's numbered and regional companies: "Hope Capital 2 Limited" and "Hope Capital 3 Limited".
  function familyOf(name) {
    let t = String(name || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    t = t.replace(/\([^)]*\)/g, ' ').replace(/\b(limited|ltd|plc|llp|lp)\b\.?/gi, ' ').replace(/\b(spv|no\.?)\s*\d+\b/gi, ' ').replace(/\b\d{1,2}\b/g, ' ');
    t = t.replace(/\b(cf|sh|ne|nw|se|sw)\b$/i, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/\b(Cf|Sh|Ne|Nw|Se|Sw)$/, '').trim();
    return t.split(' ').map(function (w) { return w.length > 3 || /^[A-Z]{2,3}$/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w; }).join(' ');
  }
  function monthsBetween(from, to) {
    const a = String(from || '').match(/^(\d{4})-(\d{2})-(\d{2})/), b = String(to || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!a || !b) return null;
    return (+b[1] - +a[1]) * 12 + (+b[2] - +a[2]) - (+b[3] < +a[3] ? 1 : 0);
  }
  function kindOf(flags) {
    const f = String(flags || '');
    if (/private individual/i.test(f)) return 'private';
    if (/bridging/i.test(f)) return 'bridging';
    if (/second-charge/i.test(f)) return 'second';
    return '';
  }
  function insolvent(owner) { return !!owner && (owner.distress_class === 'distressed' || !!owner.receiver || !!owner.insolvency_filings); }

  // charges: rows from property_charges. owners: owner_key -> owner row. today: yyyy-mm-dd.
  function summarise(charges, owners, today) {
    const groups = {};
    (charges || []).forEach(function (c) {
      if (c.status && !/outstanding|part/i.test(c.status)) return;
      const kind = kindOf(c.flags);
      if (!kind) return;
      // Named individuals are counted together, not listed one by one.
      const key = kind === 'private' ? 'private' : familyOf(c.lender);
      if (!key) return;
      const g = groups[key] || (groups[key] = {key: key, name: kind === 'private' ? 'Private individuals' : key, kind: kind, loans: 0, bridging: 0, overdue: 0, second: 0, oldest: null, owners: {}, lenders: {}});
      const age = monthsBetween(c.created_on, today);
      g.loans += 1;
      g.lenders[String(c.lender || '')] = 1;
      if (kind === 'bridging') { g.bridging += 1; if (age != null && age >= BRIDGE_MONTHS) g.overdue += 1; if (age != null && (g.oldest == null || age > g.oldest)) g.oldest = age; }
      if (/second-charge/i.test(String(c.flags || ''))) g.second += 1;
      if (kind === 'bridging' && g.kind !== 'bridging') g.kind = 'bridging';
      const ow = g.owners[c.owner_key] || (g.owners[c.owner_key] = {key: c.owner_key, loans: 0, overdue: 0, oldestMonths: null});
      ow.loans += 1;
      if (kind === 'bridging' && age != null && age >= BRIDGE_MONTHS) ow.overdue += 1;
      if (age != null && (ow.oldestMonths == null || age > ow.oldestMonths)) ow.oldestMonths = age;
    });
    const rows = Object.keys(groups).map(function (key) {
      const g = groups[key], keys = Object.keys(g.owners);
      const known = keys.map(function (k) { return owners && owners[k]; }).filter(Boolean);
      return {key: g.key, name: g.name, kind: g.kind, loans: g.loans, bridging: g.bridging, overdue: g.overdue, second: g.second, oldestMonths: g.oldest,
        borrowers: keys.length, ownerKeys: keys,
        owners: keys.map(function (k) { return g.owners[k]; }).sort(function (a, b) { return (b.overdue - a.overdue) || (b.loans - a.loans) || String(a.key).localeCompare(String(b.key)); }),
        homes: known.reduce(function (t, o) { return t + (Number(o.titles) || 0); }, 0),
        insolvent: known.filter(insolvent).length, lenderCount: Object.keys(g.lenders).length};
    });
    rows.sort(function (a, b) { return (b.overdue - a.overdue) || (b.insolvent - a.insolvent) || (b.borrowers - a.borrowers) || a.name.localeCompare(b.name); });
    const all = {}; rows.forEach(function (r) { r.ownerKeys.forEach(function (k) { all[k] = 1; }); });
    return {rows: rows, totals: {lenders: rows.filter(function (r) { return r.kind !== 'private'; }).length, borrowers: Object.keys(all).length,
      loans: rows.reduce(function (t, r) { return t + r.loans; }, 0), overdue: rows.reduce(function (t, r) { return t + r.overdue; }, 0)}, bridgeMonths: BRIDGE_MONTHS};
  }

  const api = {familyOf: familyOf, monthsBetween: monthsBetween, kindOf: kindOf, summarise: summarise, BRIDGE_MONTHS: BRIDGE_MONTHS};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.LendersModel = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
