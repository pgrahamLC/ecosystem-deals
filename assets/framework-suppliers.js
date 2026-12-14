/* Who is on each framework. Pure functions over frameworks.json (the weekly framework sweep register).
   Names come only from each framework's `suppliers` list as recorded; nothing is added. Lines that are notes
   rather than names (unverified lists, "None yet", "full list on FTS", "50+ others") are kept as gaps, not names.
   Works in the browser (window.FrameworkSuppliers) and in node (require). Tested in assets/framework-suppliers.test.cjs. */
(function (root, factory) {
  const M = factory();
  if (typeof module === 'object' && module.exports) module.exports = M;
  root.FrameworkSuppliers = M;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  // Short forms the register uses for the same firm on different frameworks.
  const ALIAS = {ach: 'ashleycommunityhousing', ccp: 'caringforcommunitiesandpeople'};

  function keyOf(name) {
    const k = String(name || '').toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/&/g, ' and ')
      .replace(/\b(ltd|limited|plc)\b\.?/g, ' ')
      .replace(/[^a-z0-9]+/g, '');
    return ALIAS[k] || k;
  }
  // Split on commas that are not inside brackets.
  function splitNames(s) {
    const out = [];
    let depth = 0, cur = '';
    for (const ch of s) {
      if (ch === '(') depth++;
      if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && !depth) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out.map(function (x) { return x.trim(); }).filter(Boolean);
  }

  // One framework -> {names: [{name, key, note, area}], gaps: [text], state: 'listed' | 'partial' | 'none'}
  function parse(fw) {
    const names = [], gaps = [];
    (fw && Array.isArray(fw.suppliers) ? fw.suppliers : []).forEach(function (raw) {
      const s = String(raw == null ? '' : raw).trim();
      if (!s) return;
      if (/^(n\/a|none( yet)?|not applicable|tbc|unknown)\.?$/i.test(s) || /^(not yet|award not|no award|awardees? not|none awarded|no suppliers?|discontinued|cancelled)/i.test(s)) { gaps.push('No suppliers awarded or not applicable'); return; }
      if (/unverified|not verified/i.test(s)) { gaps.push(s); return; }
      if (/^\(.*\)$/.test(s) || /^\d+\+?\s*others?$/i.test(s) || /full list/i.test(s)) { gaps.push(s.replace(/^\(|\)$/g, '')); return; }
      let area = '', rest = s;
      const pre = /^([A-Z][A-Za-z ]{2,30}):\s+(.+)$/.exec(s);
      if (pre) { area = pre[1]; rest = pre[2]; }
      (pre ? splitNames(rest) : [rest]).forEach(function (part) {
        let note = '';
        if (/\(withdrew\)/i.test(part)) { gaps.push(part); return; }
        const v = /\((verify[^)]*)\)/i.exec(part);
        if (v) { note = v[1]; part = part.replace(v[0], '').trim(); }
        const key = keyOf(part);
        if (!key) return;
        names.push({name: part, key: key, note: note, area: area});
      });
    });
    const state = names.length ? (gaps.length ? 'partial' : 'listed') : 'none';
    return {names: names, gaps: gaps, state: state};
  }

  // All suppliers across the register. Each: {key, name, count, regions, frameworks: [{index, name, buyer, regions, note, area}]}
  // filter(fw) optionally limits which frameworks count (e.g. one region).
  function suppliers(register, filter) {
    const m = {};
    ((register && register.items) || []).forEach(function (fw, index) {
      if (filter && !filter(fw)) return;
      const seen = {};
      parse(fw).names.forEach(function (n) {
        if (seen[n.key]) return;
        seen[n.key] = true;
        const g = m[n.key] || (m[n.key] = {key: n.key, name: n.name, variants: {}, count: 0, regions: [], frameworks: []});
        g.variants[n.name] = true;
        if (n.name.length > g.name.length) g.name = n.name;
        g.count++;
        (fw.regions || []).forEach(function (r) { if (g.regions.indexOf(r) < 0) g.regions.push(r); });
        g.frameworks.push({index: index, name: fw.name, buyer: fw.buyer, regions: fw.regions || [], note: n.note, area: n.area});
      });
    });
    return Object.keys(m).map(function (k) { const g = m[k]; g.variants = Object.keys(g.variants); return g; })
      .sort(function (a, b) { return b.count - a.count || a.name.localeCompare(b.name); });
  }

  return {parse: parse, suppliers: suppliers, keyOf: keyOf};
});
