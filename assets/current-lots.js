/* Current listings only. Historic rows can stay in the data file.
   S106 stock (Section 106, shared ownership, affordable-housing restrictions, discounted market sale) is never shown: we only review non-S106 stock. */
(function () {
  'use strict';

  const S106 = /\bs\.?\s?106\b|section\s*106|shared[\s-]+ownership|affordable[\s-]+housing\s+(?:restriction|obligation|tenure|covenant)|discount(?:ed)?\s+market\s+(?:sale|value)/i;
  const S106_FIELDS = ['title', 'address', 'lot_type', 'property_type', 'residential_subtype', 'type', 'units', 'notes', 'description', 'page_text', 'verification_note', 'grade_evidence', 'sale_tag_evidence', 'why', 'addr'];

  function isS106(item) {
    if (!item) return false;
    if (item.s106 === true) return true;
    const parts = [];
    S106_FIELDS.forEach(function (key) { if (typeof item[key] === 'string') parts.push(item[key]); });
    ['l', 'b', 'p', 'auction'].forEach(function (key) { if (item[key] && typeof item[key] === 'object') { if (item[key].s106 === true) parts.push('s106'); S106_FIELDS.forEach(function (f) { if (typeof item[key][f] === 'string') parts.push(item[key][f]); }); } });
    return S106.test(parts.join(' '));
  }

  function londonDay(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date || new Date());
  }

  function currentLot(lot, today) {
    if (!lot || lot.stale === true) return false;
    if (isS106(lot)) return false;
    const status = String(lot.status || '').toLowerCase();
    const words = String(lot.sale_status || lot.status || '').toLowerCase();
    if (/\b(sold|unsold|withdrawn|passed)\b/.test(words) || /past auction/.test(words)) return false;
    const day = String(lot.auction_date || '').slice(0, 10);
    const now = today || londonDay();
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && day < now) return false;
    if (status) return status === 'upcoming' || status === 'available';
    return true;
  }

  window.lcCurrentLot = { londonDay: londonDay, currentLot: currentLot, isS106: isS106, S106: S106 };
})();
