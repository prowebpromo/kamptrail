'use strict';
const {test, expect} = require('@playwright/test');
const {build} = require('../../scripts/build-hike-pages.js');
const {decode} = require('../../plan-stay.js');
const profiles = require('../../rig-profile.js');

const path = 'hikes/south-lake-tahoe.html';
const html = build().files.get(path);
for (const [, key] of html.matchAll(/<section id="([a-z-]+)"><h[23]>/g)) {
  test('Tahoe handoff preserves My rig and saved stay: ' + key, async ({page, context}) => {
    test.setTimeout(90000);
    const profile = profiles.create();
    profile.name = 'Existing camper van';
    profile.rig.category = 'camper_van';
    profile.rig.campsiteFitLengthMm = 6000;
    const raw = JSON.stringify(profiles.validate(profile));
    const saved = JSON.stringify({region:'south-lake-tahoe', rig:{type:'camper_van',lengthFt:20}, hikes:[]});
    await context.route(/^https:\/\//, r => r.abort());
    // Serve the release generator's HTML on the same origin as the test app.
    await page.route('**/' + path, r => r.fulfill({contentType:'text/html; charset=utf-8',body:html}));
    await context.addInitScript(({key,raw,saved}) => {
      if (sessionStorage.getItem('rig-seeded')) return;
      localStorage.setItem(key, raw);
      localStorage.setItem('kt_stay_v1', saved);
      sessionStorage.setItem('rig-seeded', 'yes');
    }, {key:profiles.KEY,raw,saved});
    await page.goto('/' + path, {waitUntil:'domcontentloaded'});
    const link = page.locator('#' + key + ' a[href^="/#stay="]');
    const target = decode((await link.getAttribute('href')).slice(1));
    expect(target.hikes).toHaveLength(1);
    await link.click();
    await expect(page.locator('#kt-stay-hikes input:checked')).toHaveCount(1, {timeout:60000});
    await expect(page.locator('#kt-stay-region')).toHaveValue('south-lake-tahoe');
    expect(new URL(page.url()).hash).toBe('');
    expect(await page.evaluate(() => window.KampTrailStay.plan().hikes)).toEqual(target.hikes);
    expect(await page.evaluate(() => window.KampTrailRigProfile.getProfile())).toEqual(profile);
    expect(await page.evaluate(key => [localStorage.getItem(key),localStorage.getItem('kt_stay_v1')], profiles.KEY))
      .toEqual([raw,saved]);
  });
}
