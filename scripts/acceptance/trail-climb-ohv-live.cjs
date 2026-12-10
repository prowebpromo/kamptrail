/* Live, read-only acceptance: climbing estimate in the trail-first panel and the Forest Service OHV staging source. */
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
    // Pre-release check only: serve the local module and the local panel against the live data services.
    for (const file of (process.env.LOCAL_FILES || '').split(',').filter(Boolean)) {
      await page.route('**/' + file, route => route.fulfill({contentType: 'application/javascript', body: require('node:fs').readFileSync(file, 'utf8')}));
    }
    const toggle = await openArea(page, site, area);
    await toggleLayer(page, toggle, size.touch);
    const panel = page.locator('.kt-trail-areas');
    await panel.locator('.kt-trail-area-choice').first().waitFor({timeout: 90000});
    await panel.locator('.kt-trail-area-choice').nth(2).click();
    const row = {size: size.name, errors};
    await panel.getByRole('button', {name: 'Estimate climbing for the longest trails'}).click();
    await panel.locator('.kt-trail-climb-status').filter({hasText: 'not a difficulty rating'}).waitFor({timeout: 120000});
    row.climb = await panel.locator('.kt-trail-climb-list li').allTextContents();
    assert.ok(row.climb.length >= 1);
    if (process.env.DEBUG_CLIMB) console.error(row.climb);
    assert.ok(row.climb.some(text => /Climb about [\d,]+ ft, descent about [\d,]+ ft, high point [\d,]+ ft/.test(text)), 'no climb estimate returned');
    // Real browser CORS check of the staging layer, at East Fork OHV Staging (Utah).
    row.staging = await page.evaluate(async () => {
      const data = window.KampTrailOHVData;
      const rows = await data.load([-112.202285, 37.699867], 2);
      const staging = rows.find(item => item.source.id === 'usfs-ohv-staging');
      return {status: staging.status, count: staging.count, nearestMiles: staging.nearestMiles, all: rows.map(item => [item.source.id, item.status, item.count])};
    });
    assert.equal(row.staging.status, 'ok');
    assert.ok(row.staging.count >= 1);
    assert.deepEqual(errors, []);
    report.push(row);
    await context.close();
  }
  await browser.close();
  console.log(JSON.stringify({site, checkedAt: new Date().toISOString(), report}, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
