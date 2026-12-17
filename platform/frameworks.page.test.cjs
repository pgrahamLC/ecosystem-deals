// node --test platform/frameworks.page.test.cjs
// Opens Market Intelligence > Frameworks in Chromium with the repo copy of frameworks.json served as the live register.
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
      // The live register, as the weekly sweep publishes it: the repo copy as is.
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

test('Contracts and tenders tab lists every region, who is on each framework, and drills down', {timeout: 180000}, async (t) => {
  if (!chromium) return t.skip('Playwright not installed');
  const o = await open(t);
  if (!o) return;
  const {browser, page, errors} = o;
  const text = () => page.textContent('#app');
  const italic = () => page.$$eval('#app *', (els) => els.filter((e) => getComputedStyle(e).fontStyle === 'italic' && e.textContent.trim()).map((e) => e.textContent.trim().slice(0, 60)));
  try {
    await page.goto('https://site.test/platform/#intel/contracts');
    await page.waitForSelector('.area-name', {timeout: 120000});
    assert.equal(await page.textContent('nav.tabs a.on'), 'Contracts and tenders');
    await page.waitForFunction(() => /Who is winning contract awards/.test(document.querySelector('#app').textContent) && !/Loading the tender notices/.test(document.querySelector('#app').textContent));
    const all = await text();
    ['Greater Manchester', 'Bristol', 'Gloucestershire', 'Suppliers on the most frameworks', 'Top suppliers', 'Ashley Community Housing', 'Lease terms: what is published', 'Lease terms by framework', 'Not stated', 'Rent indexation', 'Coventry Cyrenians'].forEach((s) => assert.match(all, new RegExp(s)));
    const lm = await page.$$eval('table.lm tbody tr', (rows) => rows.length);
    assert.ok(lm > 20, 'lease matrix has a row per contract');
    await page.click('[data-ff-term="indexation"]');
    await page.waitForSelector('[data-ff-term="indexation"].sel');
    if (fs.existsSync(path.join(ROOT, 'data/tenders/history.json'))) {
      assert.match(await text(), /history\.json/);
      await page.click('[data-ff-period="y1"]');
      await page.waitForSelector('[data-ff-period="y1"].on');
      await page.click('[data-ff-period="all"]');
      await page.waitForSelector('[data-ff-period="all"].on');
    }
    await page.click('[data-ff-by="value"]');
    await page.waitForSelector('[data-ff-by="value"].on');
    await page.click('[data-ff-win]:nth-child(2)');
    await page.waitForSelector('[data-ff-win].sel:nth-child(2)');
    assert.match(await text(), /CPI uplift/);
    assert.deepEqual(await italic(), []);
    if (process.env.AREA_SHOTS) await page.screenshot({path: path.join(process.env.AREA_SHOTS, 'fw-overview.png'), fullPage: true});
    // Filter to one area.
    await page.selectOption('[data-ff="region"]', 'GLOS');
    await page.waitForFunction(() => /Gloucestershire/.test(document.querySelector('.area-top .sub').textContent));
    const fwCard = await page.$$eval('.area-card', (els) => els.find((e) => /Frameworks and who is on them/.test(e.querySelector('h2').textContent)).textContent);
    assert.doesNotMatch(fwCard, /Emergency Accommodation \(EA\) Open Framework/);
    assert.match(fwCard, /Community and Accommodation Based Support/);
    // Drill into a supplier, then into one of its frameworks.
    await page.selectOption('[data-ff="region"]', '');
    await page.click('[data-ff-sup="ashleycommunityhousing"]');
    await page.waitForSelector('[data-ff-sup="ashleycommunityhousing"].sel');
    await page.click('a:visible[href="#intel/contracts/supplier/ashleycommunityhousing"]');
    await page.waitForFunction(() => /Frameworks it is on/.test(document.querySelector('#app').textContent));
    assert.match(await page.textContent('.area-name'), /Ashley Community Housing/);
    assert.match(await text(), /Recorded as/);
    if (process.env.AREA_SHOTS) await page.screenshot({path: path.join(process.env.AREA_SHOTS, 'fw-supplier.png'), fullPage: true});
    await page.click('.area-card a[href^="#intel/contracts/fw/"]');
    await page.waitForFunction(() => /Who is on it/.test(document.querySelector('#app').textContent));
    assert.match(await text(), /Ashley Community Housing/);
    assert.match(await text(), /Rent indexation/);
    assert.deepEqual(await italic(), []);
    if (process.env.AREA_SHOTS) await page.screenshot({path: path.join(process.env.AREA_SHOTS, 'fw-framework.png'), fullPage: true});
    // A framework with no names says so rather than inventing any.
    await page.evaluate(() => { location.hash = '#intel/contracts/fw/2'; });
    await page.waitForFunction(() => /Who is on it/.test(document.querySelector('#app').textContent));
    assert.match(await text(), /No supplier names are recorded for this framework/);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});

test('the old #intel/frameworks link still opens Contracts and tenders', {timeout: 180000}, async (t) => {
  if (!chromium) return t.skip('Playwright not installed');
  const o = await open(t);
  if (!o) return;
  try {
    await o.page.goto('https://site.test/platform/#intel/frameworks');
    await o.page.waitForSelector('.area-name', {timeout: 120000});
    assert.equal(await o.page.textContent('nav.tabs a.on'), 'Contracts and tenders');
  } finally { await o.browser.close(); }
});
