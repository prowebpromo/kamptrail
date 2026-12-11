/* Live, read-only acceptance for trailhead drive times. Tumalo Falls (Deschutes National Forest) has a listed Forest Service trailhead. */
'use strict';
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {openArea, toggleLayer} = require('./trail-areas-live.cjs');

const site = process.env.SITE || 'https://kamptrail.com/';
const area = {lat: 44.03, lng: -121.56};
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
    const row = {size: size.name, errors, cells: []};
    for (let i = 0; i < 4; i++) {
      await panel.locator('.kt-trail-area-choice').nth(i).click();
      const note = panel.locator('.kt-trail-area-heads');
      await page.waitForFunction(() => !/Checking/.test(document.querySelector('.kt-trail-area-heads')?.textContent || 'Checking'), null, {timeout: 60000});
      const text = (await note.textContent()).trim();
      row.cells.push({cell: i, note: text});
      if (/trailheads in this cell: \d+/.test(text)) {
        await panel.locator('.kt-trail-area-radius').selectOption('25');
        await panel.locator('.kt-trail-area-camp-name').first().waitFor({timeout: 60000});
        const first = panel.locator('.kt-trail-area-nearby li').first();
        await first.getByRole('button', {name: 'Check drive time'}).click();
        await first.locator('.kt-trail-area-drive[data-band]').waitFor({timeout: 45000});
        row.drive = (await first.locator('.kt-trail-area-drive').textContent()).trim();
        row.campName = (await first.locator('.kt-trail-area-camp-name').textContent()).trim();
        assert.match(row.drive, /^To .+ trailhead: \d+ min drive\./);
        break;
      }
    }
    assert.ok(row.drive, 'no cell with a listed trailhead and a nearby campground');
    assert.deepEqual(errors, []);
    report.push(row);
    await context.close();
  }
  await browser.close();
  console.log(JSON.stringify({site, checkedAt: new Date().toISOString(), report}, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
