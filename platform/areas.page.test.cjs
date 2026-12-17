// node --test platform/areas.page.test.cjs
// Opens the platform's Area profiles page in Chromium. Every request to https://site.test/ is answered from the repo
// on disk (page.route); the live Partners register is the repo copy of frameworks.json plus one test framework tagged
// TEES, so the test needs no server and no network. Skips if Playwright's browser is not installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml'};
let chromium;
try { ({chromium} = require('playwright')); } catch (e) { chromium = null; }

async function open(t) {
  let browser;
  try { browser = await chromium.launch(); } catch (e) { t.skip('Chromium not available: ' + e.message.split('\n')[0]); return null; }
  const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    let file = null;
    if (u.hostname === 'site.test') file = path.join(ROOT, decodeURIComponent(u.pathname));
    else if (u.hostname === 'pgraham974.github.io' && /frameworks\.json$/.test(u.pathname)) {
      // The live register, as the weekly sweep publishes it: the repo copy plus one framework tagged TEES.
      const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'frameworks.json'), 'utf8'));
      reg.updated = '2099-01-01';
      reg.items = reg.items.concat([{name: 'Test Teesside temporary accommodation framework', buyer: 'Test council', regions: ['TEES'], route: 'Open framework', status: 'Open'}]);
      return route.fulfill({status: 200, body: JSON.stringify(reg), headers: {'content-type': 'application/json'}});
    }
    else if (u.hostname === 'pgraham974.github.io') file = path.join(ROOT, decodeURIComponent(u.pathname.replace(/^\/ecosystem-partners\//, '')));
    else return route.fulfill({status: 404, body: ''});
    if (file.endsWith('/')) file = path.join(file, 'index.html');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({status: 404, body: ''});
    return route.fulfill({status: 200, body: fs.readFileSync(file), headers: {'content-type': TYPES[path.extname(file)] || 'application/octet-stream'}});
  });
  return {browser, page, errors};
}

test('Area profiles render every section for Teesside with sources and no italic text', {timeout: 180000}, async (t) => {
  if (!chromium) return t.skip('Playwright not installed');
  const o = await open(t);
  if (!o) return;
  const {browser, page, errors} = o;
  try {
    await page.goto('https://site.test/platform/#intel/areas/teesside/prices');
    await page.waitForSelector('.area-name', {timeout: 120000});
    assert.equal(await page.textContent('.area-name'), 'Teesside');
    assert.match(await page.textContent('.kpis'), /£170,000/);
    assert.match(await page.textContent('#app'), /TS1/);
    const sections = ['prices', 'rents', 'yields', 'demand', 'supply', 'contracts', 'outlook', 'gaps'];
    for (const s of sections) {
      await page.evaluate((h) => { location.hash = h; }, '#intel/areas/teesside/' + s);
      await page.waitForSelector('.subtabs a.on[href$="/' + s + '"]');
      if (s === 'outlook') await page.waitForFunction(() => /North East/.test(document.querySelector('#app').textContent), null, {timeout: 30000});
      const cards = await page.$$eval('.area-card', (els) => els.map((e) => ({title: e.querySelector('h2').textContent, src: !!e.querySelector('.src a, .src'), text: e.textContent})));
      assert.ok(cards.length >= 1, s + ' has no cards');
      cards.forEach((c) => assert.ok(c.src, s + ': ' + c.title + ' names no source'));
      const italic = await page.$$eval('#app *', (els) => els.filter((e) => getComputedStyle(e).fontStyle === 'italic' && e.textContent.trim()).map((e) => e.textContent.trim().slice(0, 60)));
      assert.deepEqual(italic, [], s + ' has italic text');
      if (s === 'contracts') {
        const byTitle = (t) => cards.find((c) => c.title === t);
        const fw = byTitle('Frameworks from the weekly sweep');
        assert.match(fw.text, /Test Teesside temporary accommodation framework/);
        // Repo register + contract-coverage additions tagged TEES + the one test framework.
        const isTees = (i) => (i.regions || []).includes('TEES');
        const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'frameworks.json'), 'utf8')).items;
        const added = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/contract-coverage.json'), 'utf8')).add.filter((i) => isTees(i) && !reg.some((r) => r.name.toLowerCase() === i.name.toLowerCase()));
        const tees = reg.filter(isTees).length + added.length + 1;
        assert.match(fw.text, new RegExp(tees + ' tagged TEES'));
        assert.match(byTitle('By council and buyer').text, /Middlesbrough/);
        assert.match(byTitle('By council and buyer').text, /Hartlepool/);
        assert.ok(byTitle('By type of accommodation or service'));
        assert.ok(byTitle('Renewal pipeline'));
        assert.ok(byTitle('Deadlines ahead'));
        assert.match(byTitle('Frameworks by area, all regions').text, /Teesside\s*This area/);
        const kpis = await page.$$eval('.kpis .kpi', (els) => els.length);
        assert.ok(kpis >= 6, 'contracts KPI strip');
      }
      if (s === 'demand') assert.match(cards.map((c) => c.text).join(' '), /Not published/);
      if (process.env.AREA_SHOTS) await page.screenshot({path: path.join(process.env.AREA_SHOTS, s + '.png'), fullPage: true});
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('Every area in the index renders every section without errors', {timeout: 600000}, async (t) => {
  if (!chromium) return t.skip('Playwright not installed');
  const o = await open(t);
  if (!o) return;
  const {browser, page, errors} = o;
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/market/areas/index.json'), 'utf8'));
  try {
    await page.goto('https://site.test/platform/#intel/areas/' + index.areas[0].key + '/prices');
    await page.waitForSelector('.area-name', {timeout: 120000});
    for (const m of index.areas) {
      for (const s of ['prices', 'rents', 'yields', 'demand', 'supply', 'contracts', 'gaps']) {
        await page.evaluate((h) => { location.hash = h; }, '#intel/areas/' + m.key + '/' + s);
        await page.waitForFunction((n) => document.querySelector('.area-name') && document.querySelector('.area-name').textContent === n, m.name, {timeout: 30000});
        await page.waitForSelector('.subtabs a.on[href$="/' + m.key + '/' + s + '"]');
        const cards = await page.$$eval('.area-card', (els) => els.map((e) => ({title: e.querySelector('h2').textContent, src: !!e.querySelector('.src')})));
        assert.ok(cards.length >= 1, m.key + ' ' + s + ' has no cards');
        cards.forEach((c) => assert.ok(c.src, m.key + ' ' + s + ': ' + c.title + ' names no source'));
        assert.doesNotMatch(await page.textContent('#app'), /undefined|NaN|failed its checks/, m.key + ' ' + s);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
