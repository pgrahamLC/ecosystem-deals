import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const book = JSON.parse(fs.readFileSync('data/rent-scenarios.json', 'utf8'));
const window = {};
vm.runInNewContext(fs.readFileSync('assets/rent-gap.js', 'utf8'), {
  window, document: { getElementById: () => null, querySelector: () => null },
  fetch: () => Promise.reject(new Error('offline')), Promise, console
});
const table = window.lcRentGap.build(book);
// Open-market rents move every month with the ONS release, so the expected figures are read from the stored book.
const omr = (area, beds) => book.omr.areas[area].monthly[beds];

test('published bedroom pairs are ranked and shared or 4-bed is not given a gap', () => {
  assert.equal(table.ranked.some(row => row.beds === 'shared' || row.beds === '4'), false);
  assert.ok(table.ranked.length > 9);
  const liverpool = table.ranked.find(row => row.area === 'Liverpool' && row.beds === '2');
  const wirral = table.ranked.find(row => row.area === 'Wirral' && row.beds === '1');
  const birmingham = table.ranked.find(row => row.area === 'Birmingham' && row.beds === '3');
  const warrington = table.ranked.find(row => row.area === 'Warrington' && row.beds === '2');
  assert.equal(liverpool.omr, omr('Liverpool', '2'));
  assert.equal(liverpool.lha, 595);
  assert.equal(liverpool.gap, omr('Liverpool', '2') - 595);
  assert.equal(wirral.omr, omr('Wirral', '1'));
  assert.equal(wirral.lha, 425);
  assert.equal(birmingham.omr, omr('Birmingham', '3'));
  assert.equal(birmingham.lha, 825);
  assert.equal(warrington.gap, omr('Warrington', '2') - 590);
  assert.equal(table.ranked.some(row => row.area === 'Cheshire East' || row.area === 'Cheshire West and Chester' || row.area === 'Sefton'), false);
  assert.equal(table.missing.some(row => row.area === 'Cheshire East' && row.beds === '2'), true);
});

test('Manchester and Bristol gaps use the stored rents', () => {
  const manchester = table.ranked.find(row => row.area === 'Manchester' && row.beds === '3');
  const bristol = table.ranked.find(row => row.area === 'Bristol' && row.beds === '2');
  assert.equal(manchester.omr, omr('Manchester', '3'));
  assert.equal(manchester.lha, 950);
  assert.equal(manchester.gap, omr('Manchester', '3') - 950);
  assert.ok(Math.abs(manchester.pct - (omr('Manchester', '3') - 950) / omr('Manchester', '3')) < 1e-12);
  assert.equal(bristol.omr, omr('Bristol', '2'));
  assert.equal(bristol.lha, 1095);
  assert.equal(bristol.gap, omr('Bristol', '2') - 1095);
  const gaps = table.ranked.map(row => row.gap);
  assert.deepEqual(gaps, gaps.slice().sort((a, b) => b - a));
});

test('a lead uses a stated bedroom and does not invent one', () => {
  window.lcRentGap.load = () => {};
  const ready = window.lcRentGap;
  // forLead needs the loaded table; attach it by rebuilding through the public build and a local assignment.
  const ctx = vm.createContext({
    window, document: { getElementById: () => null },
    fetch: () => Promise.resolve({ json: () => Promise.resolve(book) }), Promise, console, dmDraw: undefined, DM: undefined
  });
  vm.runInContext(fs.readFileSync('assets/rent-gap.js', 'utf8'), ctx);
  return ctx.window.lcRentGap.load().then(function () {
    const lead = ctx.window.lcRentGap.forLead({ city: 'City Of Bristol', pc: 'BS1 4ST', addr: '14 Highridge Road', auction: { type: '2 Bedroom Flat' } });
    assert.equal(lead.gap, omr('Bristol', '2') - 1095);
    assert.equal(ctx.window.lcRentGap.forLead({ city: 'Glasgow', addr: '2 bedroom flat' }).gap, omr('Glasgow', '2') - 850);
    assert.equal(ctx.window.lcRentGap.forLead({ city: 'Edinburgh', addr: 'Flat 2', auction: { type: '2 Bedroom Flat' } }).gap, omr('Edinburgh', '2') - 970);
    assert.equal(ctx.window.lcRentGap.forLead({ city: 'Liverpool', pc: 'CH42 4DF', addr: '2 bedroom flat, Birkenhead' }).gap, omr('Wirral', '2') - 525);
    assert.equal(ctx.window.lcRentGap.forLead({ city: 'Birmingham', pc: 'B15 2HG', addr: '3 bedroom house' }).gap, omr('Birmingham', '3') - 825);
    assert.equal(ctx.window.lcRentGap.areaOf({ city: 'Cheshire' }), 'Cheshire');
    assert.equal(ctx.window.lcRentGap.forLead({ city: 'Manchester', addr: '20 Amberley Walk, Chadderton, Oldham', auction: { type: '3 Bedroom House' } }).gap, null);
    assert.equal(ctx.window.lcRentGap.forLead({ city: 'Edinburgh', addr: 'Studio flat' }).label, 'Rent gap: bedrooms not stated');
    assert.equal(ready.bedsFrom('studio'), '');
  });
});
