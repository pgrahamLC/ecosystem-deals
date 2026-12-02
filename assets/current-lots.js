/* Current listings only. Historic rows can stay in the data file.
   S106 stock (Section 106, shared ownership, affordable-housing restrictions, discounted market sale) is never a current lot to buy:
   we only review non-S106 stock. Where S106 homes still appear (Leads, pipeline), they carry an "S106 · not for us" label. */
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

  // Social or shared-ownership landlords. Their homes are usually S106 or affordable tenure, so they are labelled, not underwritten.
  const RP_NAME = /registered provider|housing association|housing trust|housing society|housing co-?operative|shared ownership|\bheylo\b|\balmshouse|community land trust|\bclt\b/i;
  function isRpOwner(o) {
    if (!o) return false;
    if (RP_NAME.test(String(o.name || ''))) return true;
    return /\b68201\b/.test(String(o.sic || '')) && !/\b(68209|68100)\b/.test(String(o.sic || ''));
  }
  // Why an item is S106, in words, or '' when it is not.
  function s106Reason(item) {
    if (!item) return '';
    if (isS106(item)) return 'S106 or shared ownership stated on the listing';
    if (isRpOwner(item.o) || isRpOwner(item.owner)) return 'Owner is a registered provider (social or shared-ownership housing, usually S106)';
    if (item.pre && RP_NAME.test(String(item.pre.name || ''))) return 'Owner is a registered provider (social or shared-ownership housing, usually S106)';
    return '';
  }
  function s106Tag(reason) {
    return reason ? '<span class="s106-tag" title="' + String(reason).replace(/"/g, '&quot;') + '">S106 · not for us</span>' : '';
  }
  if (typeof document !== 'undefined' && document.createElement && document.getElementById && !document.getElementById('s106-css')) {
    const css = document.createElement('style');
    css.id = 's106-css';
    css.textContent = '.s106-tag{display:inline-block;background:#ede7f6;color:#4527a0;border:1px solid #d1c4e9;border-radius:10px;padding:0 8px;font-size:11.5px;font-weight:700;line-height:1.6;white-space:nowrap}';
    document.head.appendChild(css);
  }

  window.lcCurrentLot = { londonDay: londonDay, currentLot: currentLot, isS106: isS106, S106: S106, isRpOwner: isRpOwner, s106Reason: s106Reason, s106Tag: s106Tag };
})();
