/* The platform register: what people decide and record (stages, owners, decisions, actions, verifications,
   relationships). Kept in this browser and exportable as JSON so it can be shared and versioned. Every change is
   written to an append-only audit trail with who, when, what it was and what it became.
   Roles control which editing tools are shown. They are a workflow aid on a static site, not a security control. */
(function (root) {
  'use strict';
  const KEY = 'lc-platform-register-v1';
  const ROLES = {
    viewer: {label: 'Viewer', edit: false, decide: false, admin: false},
    analyst: {label: 'Analyst', edit: true, decide: false, admin: false},
    ic: {label: 'IC member', edit: true, decide: true, admin: false},
    admin: {label: 'Administrator', edit: true, decide: true, admin: true}
  };
  function blank() { return {schema: 1, created: new Date().toISOString(), user: {name: '', role: 'analyst'}, deals: {}, actions: {}, signals: {}, relationships: [], review: null, audit: []}; }
  let R = blank();
  try { const raw = root.localStorage && root.localStorage.getItem(KEY); if (raw) R = Object.assign(blank(), JSON.parse(raw)); } catch (e) { R = blank(); }
  const listeners = [];
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(R)); } catch (e) { /* storage full or blocked */ } listeners.forEach(function (f) { f(); }); }
  function who() { return (R.user.name || 'Unnamed user') + ' (' + ROLES[R.user.role].label + ')'; }
  function same(a, b) { return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b); }
  function log(entity, field, from, to, note) {
    R.audit.push({ts: new Date().toISOString(), by: who(), entity: entity, field: field, from: from == null ? null : from, to: to == null ? null : to, note: note || ''});
    if (R.audit.length > 5000) R.audit = R.audit.slice(-5000);
  }
  const api = {
    ROLES: ROLES,
    get: function () { return R; },
    role: function () { return ROLES[R.user.role] || ROLES.viewer; },
    setUser: function (u) { const before = Object.assign({}, R.user); R.user = Object.assign({}, R.user, u); if (!same(before, R.user)) { log('user', 'profile', before.role, R.user.role); save(); } },
    deal: function (id) { return R.deals[id] || {}; },
    // Set one field on a deal. path is a dot path inside the deal entry, e.g. "stage" or "readiness.funding".
    setDeal: function (id, path, value, note) {
      const d = R.deals[id] = R.deals[id] || {};
      const parts = path.split('.');
      let o = d;
      for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] = o[parts[i]] || {};
      const k = parts[parts.length - 1], before = o[k];
      if (same(before, value)) return;
      if (value === '' || value == null) delete o[k]; else o[k] = value;
      log('deal:' + id, path, before, value, note);
      save();
    },
    pushDeal: function (id, listName, item) {
      const d = R.deals[id] = R.deals[id] || {};
      (d[listName] = d[listName] || []).push(Object.assign({ts: new Date().toISOString(), by: who()}, item));
      log('deal:' + id, listName, null, item, 'added');
      save();
    },
    action: function (id) { return R.actions[id] || {}; },
    setAction: function (id, field, value) {
      const a = R.actions[id] = R.actions[id] || {};
      if (same(a[field], value)) return;
      log('action:' + id, field, a[field], value);
      if (value === '' || value == null) delete a[field]; else a[field] = value;
      save();
    },
    addAction: function (item) {
      const id = 'A' + Date.now().toString(36);
      R.actions[id] = Object.assign({custom: true, created: new Date().toISOString()}, item);
      log('action:' + id, 'created', null, item.title);
      save();
      return id;
    },
    signal: function (id) { return R.signals[id] || {}; },
    setSignal: function (id, field, value) {
      const s = R.signals[id] = R.signals[id] || {};
      if (same(s[field], value)) return;
      log('signal:' + id, field, s[field], value);
      s[field] = value; s.at = new Date().toISOString(); s.by = who();
      save();
    },
    addRelationship: function (item) { const r = Object.assign({id: 'R' + Date.now().toString(36), created: new Date().toISOString()}, item); R.relationships.push(r); log('relationship:' + r.id, 'created', null, r.organisation); save(); },
    setRelationship: function (id, field, value) { const r = R.relationships.find(function (x) { return x.id === id; }); if (!r || same(r[field], value)) return; log('relationship:' + id, field, r[field], value); r[field] = value; save(); },
    markReview: function (snapshot) { R.review = {date: new Date().toISOString(), by: who(), snapshot: snapshot, previous: R.review ? {date: R.review.date, snapshot: R.review.snapshot} : null}; log('review', 'completed', null, Object.keys(snapshot).length + ' deals'); save(); },
    exportJson: function () { return JSON.stringify(R, null, 2); },
    importJson: function (text) { const next = JSON.parse(text); if (!next || next.schema !== 1) throw new Error('Not a platform register file'); const n = (next.audit || []).length; R = Object.assign(blank(), next); log('register', 'imported', null, n + ' audit entries'); save(); },
    onChange: function (f) { listeners.push(f); },
    who: who
  };
  root.PlatformStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
