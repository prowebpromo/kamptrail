/* Live, read-only acceptance for the trail planning additions (hiking days, radii, drive time, Topo button). */
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {openArea, toggleLayer} = require('./trail-areas-live.cjs');

const site = process.env.SITE || 'https://kamptrail.com/';
const area = {lat: 37.738, lng: -119.563};
const sizes = [{name: 'phone', width: 390, height: 844, touch: true}, {name: 'desktop', width: 1280, height: 900, touch: false}];

(async () => {
  const browser = await chromium.launch();
  const report = [];
  for (const size of sizes) {
    const context = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: size.touch, isMobile: size.touch});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const toggle = await openArea(page, site, area);
    await toggleLayer(page, toggle, size.touch);
    const panel = page.locator('.kt-trail-areas');
    await panel.locator('.kt-trail-area-choice').first().waitFor({timeout: 90000});
    const row = {size: size.name, errors};
    row.summary = (await panel.locator('.kt-trail-summary').textContent()).trim();
    assert.match(row.summary, /^Named trails across these cells: \d+\./);
    row.daysOptions = await panel.locator('.kt-trail-days option').allTextContents();
    assert.deepEqual(row.daysOptions, ['2', '3', '4', '5', '6', '7']);
    row.cells = await panel.locator('.kt-trail-named').allTextContents();
    assert.equal(row.cells.length, 4);
    await panel.locator('.kt-trail-area-choice').first().click();
    row.radii = await panel.locator('.kt-trail-area-radius option').allTextContents();
    assert.deepEqual(row.radii, ['2 miles', '5 miles', '10 miles', '15 miles', '25 miles']);
    await panel.locator('.kt-trail-area-radius').selectOption('25');
    await panel.locator('.kt-trail-area-camp-name').first().waitFor({timeout: 60000});
    row.campCount = await panel.locator('.kt-trail-area-camp-name').count();
    // 2.62.0: one request times the listed campgrounds; read the first that got a time.
    await panel.locator('.kt-trail-area-drive-all').click();
    const first = panel.locator('.kt-trail-area-nearby li').filter({has: page.locator('.kt-trail-area-drive[data-band]')}).first();
    await first.waitFor({timeout: 45000});
    row.drive = (await first.locator('.kt-trail-area-drive').textContent()).trim();
    assert.match(row.drive, /^\d+ min, [\d.]+ road mi \([\d.]+ mi straight line\)\./);
    assert.ok(await panel.locator('.kt-trail-area-drive-credit a', {hasText: 'Fix the map'}).count());
    await panel.getByRole('button', {name: 'Show Topo map'}).click();
    row.base = await page.evaluate(() => window.KampTrailLayers.getBase());
    assert.equal(row.base, 'Topo');
    assert.deepEqual(errors, []);
    report.push(row);
    await context.close();
  }
  await browser.close();
  console.log(JSON.stringify({site, checkedAt: new Date().toISOString(), report}, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
