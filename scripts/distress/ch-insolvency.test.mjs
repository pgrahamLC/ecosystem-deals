import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFilings, parseFilings, summarise, worthKeeping, newEvents, makeClient, run, chNumber, noKey, authHeader } from './ch-insolvency.mjs';

const profile = (over) => Object.assign({ company_name: 'ACME HOMES LTD', company_status: 'active', has_insolvency_history: false,
  accounts: { overdue: false, next_due: '2027-03-31' }, confirmation_statement: { overdue: false } }, over || {});

test('company numbers: padded for the API, unpadded as a key', () => {
  assert.equal(chNumber('471429'), '00471429');
  assert.equal(chNumber('SC123456'), 'SC123456');
  assert.equal(noKey('00471429'), '471429');
  assert.equal(authHeader('abc'), 'Basic ' + Buffer.from('abc:').toString('base64'));
});

test('filings are written newest first in the form the site reads', () => {
  const s = formatFilings([
    { date: '2026-10-01', type: 'AM01', description: 'liquidation-in-administration-appointment-of-administrator' },
    { date: '2026-11-20', type: 'AM02', description: 'liquidation in administration statement of affairs' }
  ]);
  assert.equal(s, '2026-11-20 AM02 liquidation-in-administration-statement-of-affairs | 2026-10-01 AM01 liquidation-in-administration-appointment-of-administrator');
  assert.deepEqual(parseFilings(s).map((f) => f.code), ['AM02', 'AM01']);
});

test('only companies with something to report are kept', () => {
  assert.equal(worthKeeping(summarise(profile(), [])), false);
  assert.equal(worthKeeping(summarise(profile({ accounts: { overdue: true } }), [])), true);
  assert.equal(worthKeeping(summarise(profile({ company_status: 'receivership' }), [])), true);
  assert.equal(worthKeeping(summarise(profile(), [{ date: '2026-11-01', type: 'RM01', description: 'x' }])), true);
});

test('new events: only alert codes not seen last week', () => {
  const prev = { '123': { name: 'A LTD', filings: '2026-10-01 AM01 appointment' } };
  const next = { '123': { name: 'A LTD', filings: '2026-11-25 AM10 progress | 2026-10-01 AM01 appointment' },
    '456': { name: 'B LTD', filings: '2026-11-27 RM01 receiver' } };
  const ev = newEvents(prev, next, '2026-12-01');
  assert.deepEqual(ev.map((e) => e.code), ['RM01']);
  assert.equal(ev[0].event, 'Receiver appointed by a lender');
  assert.match(ev[0].link, /company\/00000456\/filing-history$/);
});

test('first run: alert events from the last 30 days count as new', () => {
  const next = { '1': { name: 'A', filings: '2026-11-20 LIQ02 x | 2025-01-01 AM01 y' } };
  assert.deepEqual(newEvents(null, next, '2026-12-01', 30).map((e) => e.code), ['LIQ02']);
});

function fakeCH(db) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    const u = new URL(url);
    const m = u.pathname.match(/^\/company\/([^/]+)(\/filing-history)?$/);
    const rec = m && db[m[1]];
    if (!rec) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => (m[2] ? { items: rec.items || [] } : rec.profile) };
  };
  return { fetchImpl, calls };
}

test('run: checks each company, keeps the flagged ones, lists new events', async () => {
  const { fetchImpl, calls } = fakeCH({
    '00000001': { profile: profile({ company_name: 'CLEAN LTD' }) },
    '00000002': { profile: profile({ company_name: 'RECEIVED LTD', has_insolvency_history: true }), items: [{ date: '2026-11-28', type: 'RM01', description: 'appointment-of-receiver-or-manager' }] }
  });
  const get = makeClient({ key: 'k', fetchImpl, gapMs: 0, wait: async () => {} });
  const out = await run({ get, companies: ['00000001', '00000002', '00000003'], prev: null, today: '2026-12-01' });
  assert.deepEqual(Object.keys(out.companies), ['2']);
  assert.equal(out.totals.checked, 3);
  assert.equal(out.totals.missing, 1);
  assert.equal(out.newEvents.length, 1);
  assert.equal(out.newEvents[0].name, 'RECEIVED LTD');
  assert.ok(calls.some((c) => /category=insolvency,liquidation,gazette/.test(c)));
});

test('run: a bad key stops the run instead of writing an empty file', async () => {
  const fetchImpl = async () => ({ ok: false, status: 401, json: async () => ({}) });
  const get = makeClient({ key: 'bad', fetchImpl, gapMs: 0, wait: async () => {} });
  await assert.rejects(run({ get, companies: ['1'], prev: null, today: '2026-12-01' }), /refused the API key/);
});

test('site merge: new filings join the old ones, status updates, unknown owners get graded', async () => {
  await import('../../assets/ch-insolvency.js');
  const M = globalThis.LCInsolvency;
  const owners = [
    { company_no: '00000002', insolvency_filings: '2020-01-01 GAZ1 old', ch_status: 'active', distress_class: 'unknown' },
    { company_no: '9', insolvency_filings: '', ch_status: 'active', distress_class: 'clean' }
  ];
  const r = M.merge(owners, { updated: '2026-12-01', companies: { '2': { status: 'receivership', filings: '2026-11-28 RM01 receiver | 2020-01-01 GAZ1 old' } } });
  assert.deepEqual(r, { matched: 1, changed: 1 });
  assert.equal(owners[0].insolvency_filings, '2026-11-28 RM01 receiver | 2020-01-01 GAZ1 old');
  assert.equal(owners[0].ch_status, 'receivership');
  assert.equal(owners[0].distress_class, 'checked');
  assert.equal(owners[1].ch_checked, undefined);
});

test('practitioners on live cases are kept, ceased ones dropped, and grouped by office as introducers', async () => {
  const { practitionersOf, introducers } = await import('./ch-insolvency.mjs');
  const ins = { cases: [{ type: 'in-administration', practitioners: [
    { name: 'A Person', role: 'practitioner', appointed_on: '2026-10-01', address: { address_line_1: '1 Office Street', locality: 'Manchester', postal_code: 'm2 1aa' } },
    { name: 'Old Person', role: 'practitioner', appointed_on: '2024-01-01', ceased_on: '2025-01-01', address: { postal_code: 'X1 1XX' } }] }] };
  const people = practitionersOf(ins);
  assert.equal(people.length, 1);
  assert.deepEqual([people[0].postcode, people[0].case_type, people[0].role], ['M2 1AA', 'in administration', 'practitioner']);
  assert.deepEqual(practitionersOf(null), []);
  const list = introducers({ '1': { name: 'ONE LTD', status: 'administration', practitioners: people }, '2': { name: 'TWO LTD', status: 'liquidation', practitioners: [Object.assign({}, people[0], { name: 'B Person' })] }, '3': { name: 'THREE LTD' } });
  assert.equal(list.length, 1);
  assert.equal(list[0].companies.length, 2);
  assert.deepEqual(list[0].practitioners, ['A Person', 'B Person']);
});

test('the insolvency endpoint is only called for companies in a process', async () => {
  const { check } = await import('./ch-insolvency.mjs');
  const calls = [];
  const get = async (p) => { calls.push(p); if (/insolvency$/.test(p)) return { cases: [] }; if (/filing-history/.test(p)) return { items: [] }; return /00000001$/.test(p) ? { company_name: 'A', company_status: 'active' } : { company_name: 'B', company_status: 'administration' }; };
  await check(get, '1');
  assert.ok(!calls.some((p) => /insolvency$/.test(p)));
  await check(get, '2');
  assert.ok(calls.some((p) => /00000002\/insolvency$/.test(p)));
});
