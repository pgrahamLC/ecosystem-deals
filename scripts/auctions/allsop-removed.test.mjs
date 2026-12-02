import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

// Allsop was switched off in November 2026 because old catalogue lots kept appearing as current.
// It is back on with a freshness rule; this guards the published feed against that problem returning.
test('Allsop is on, and no Allsop lot in the published feed is an upcoming lot with a past auction date', () => {
  const sources = JSON.parse(fs.readFileSync(new URL('./sources.json', import.meta.url), 'utf8'));
  const allsop = sources.sources.find((row) => row.id === 'allsop');
  assert.equal(allsop.enabled, true);
  const file = JSON.parse(fs.readFileSync(new URL('../../data/auctions/lots.json', import.meta.url), 'utf8'));
  const day = String(file.updated_at || '').slice(0, 10);
  const old = file.lots.filter((lot) => /allsop/i.test([lot.source, lot.source_url].join(' ')) && lot.status === 'upcoming' && !lot.stale && (!lot.auction_date || String(lot.auction_date).slice(0, 10) < day));
  assert.deepEqual(old.map((lot) => lot.address), []);
});
