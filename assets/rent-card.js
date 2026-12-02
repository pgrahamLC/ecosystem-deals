/* Landlord rent card: scheme rent brackets by bedrooms (data/rents/landlord-rent-card.json), and a home-by-home
   rent table for a deal: today's rent, the scheme bracket for that home, and any repositioned screen rent.
   A bracket is a range the operator can pay, not an offer. */
(function (root) {
  'use strict';

  function district(pc) { return (String(pc || '').toUpperCase().match(/^([A-Z]{1,2}\d{1,2})/) || [])[1] || ''; }
  function area(pc) { return district(pc).replace(/\d+$/, ''); }

  // 'in', 'out', or '' when the card does not cover the postcode. check is true for districts only partly outside.
  function boroughOf(card, pc) {
    const p = card && card.postcodes;
    const d = district(pc);
    if (!p || !d) return {side: '', check: false, council: ''};
    if ((p.outOfBoroughAreas || []).indexOf(area(pc)) >= 0) return {side: 'out', check: false, council: ''};
    if (area(pc) !== 'M') return {side: '', check: false, council: ''};
    const groups = p.outOfBoroughDistricts || {};
    const council = Object.keys(groups).find(function (k) { return groups[k].indexOf(d) >= 0; }) || '';
    const part = (p.partDistricts || []).indexOf(d) >= 0;
    return {side: council ? 'out' : 'in', check: part, council: council};
  }

  function scheme(card, id) { return ((card && card.schemes) || []).find(function (s) { return s.id === id; }) || null; }

  // Bracket [lower, upper] per month for a scheme and bedroom count, or null where the scheme has none.
  function bracket(card, schemeId, beds) {
    const s = scheme(card, schemeId);
    const r = s && s.rooms && s.rooms[String(beds)];
    return r ? {lower: r[0], upper: r[1], scheme: s.name} : null;
  }

  // The MCC bracket that applies to a home from its postcode district and bedrooms.
  function bracketFor(card, home) {
    const b = boroughOf(card, home.district || home.postcode);
    if (!b.side) return null;
    const out = bracket(card, b.side === 'in' ? 'mcc-in' : 'mcc-out', home.beds);
    return out ? Object.assign(out, {check: b.check}) : null;
  }

  function position(today, br) {
    if (!br || !(today > 0)) return '';
    if (today < br.lower) return 'below bracket';
    if (today > br.upper) return 'above bracket';
    return 'inside bracket';
  }

  // Rows and yearly totals for a deal's homes. Homes with no bracket keep today's rent in the bracket totals.
  function table(card, homes) {
    const rows = (homes || []).map(function (h) {
      const br = bracketFor(card, h);
      const today = Number(h.todayPcm) || 0;
      const screen = h.screenPcm == null ? null : Number(h.screenPcm);
      return {label: h.label, type: h.type || '', paidBy: h.paidBy || '', today: today, bracket: br, position: position(today, br), screen: screen,
        lower: br ? br.lower : today, upper: br ? br.upper : today};
    });
    const sum = function (k) { return rows.reduce(function (t, r) { return t + (Number(r[k]) || 0); }, 0); };
    const screenAll = rows.every(function (r) { return r.screen != null; });
    return {rows: rows, totals: {todayPa: Math.round(sum('today') * 12), lowerPa: Math.round(sum('lower') * 12), upperPa: Math.round(sum('upper') * 12), screenPa: screenAll ? Math.round(sum('screen') * 12) : null}};
  }

  root.RentCard = Object.freeze({district: district, boroughOf: boroughOf, bracket: bracket, bracketFor: bracketFor, position: position, table: table});
})(typeof globalThis !== 'undefined' ? globalThis : this);
