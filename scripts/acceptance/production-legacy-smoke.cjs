/* Production QA module. Caller checks release.json before invoking this function. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const origin = 'https://kamptrail.com';
const camp = {id: 'ridb:266144', name: 'Sand Flats Recreation Area Group Campsites'};
const greenfield = {id: 'indot:0db7d09b-31eb-439c-b8bc-f6322669b016', name: 'Greenfield Rest Area Westbound', lat: 39.826439, lng: -85.701562,
  facility: 'https://www.in.gov/indot/resources/maps/welcome-centers-and-rest-areas/greenfield-rest-area-westbound'};
const sources = ['blm-limited', 'blm-motorized', 'blm-ohv-area', 'usfs-mvum'];
const activate = (target, touch) => touch ? target.tap() : target.click();
const checked = (page, name) => page.getByRole('checkbox', {name, exact: true, includeHidden: true});

async function enable(page, name, touch) {
  const opener = page.getByRole('button', {name: 'Map layers', exact: true});
  if (await opener.getAttribute('aria-expanded') !== 'true') await activate(opener, touch);
  const toggle = checked(page, name);
  assert.equal(await toggle.isChecked(), false, name + ' unexpectedly enabled');
  await activate(toggle, touch);
  assert.equal(await toggle.isChecked(), true);
  if (await opener.getAttribute('aria-expanded') === 'true') {
    const map = page.locator('#map');
    if (touch) await map.tap({position: {x: 2, y: 40}});
    else await map.hover({position: {x: 2, y: 40}});
  }
  await page.waitForFunction(() => !document.querySelector('.leaflet-control-layers-expanded'));
}
async function expand(panel, value, touch) {
  const details = panel.locator('details').first();
  if (await details.evaluate(el => el.open) !== value) await activate(details.locator(':scope > summary'), touch);
}
async function closePopup(page, popup, touch) {
  const wrapper = page.locator('.leaflet-popup').filter({has: popup});
  await activate(wrapper.getByRole('button', {name: 'Close popup', exact: true}), touch);
  await popup.waitFor({state: 'hidden'});
}
async function checkLegacy(browser, viewport, outDir) {
  await fs.mkdir(outDir, {recursive: true});
  const touch = viewport.width === 390;
  const context = await browser.newContext({viewport, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, serviceWorkers: 'allow'});
  let page = await context.newPage();
  page.setDefaultTimeout(35000);
  const report = {viewport, origin, checkedAt: new Date().toISOString(), screenshots: [], passed: false};
  let stage = 'campground selection', tracing = false;
  async function screenshot(key) {
    const filename = 'production-legacy-' + viewport.width + '-' + key + '.png';
    await page.screenshot({path: path.join(outDir, filename), animations: 'disabled', timeout: 15000});
    report.screenshots.push(filename);
    return filename;
  }
  try {
    await context.tracing.start({screenshots: true, snapshots: true, sources: false});
    tracing = true;
    await page.goto(origin + '/#site=' + encodeURIComponent(camp.id), {waitUntil: 'domcontentloaded'});
    const campPopup = page.locator('.kt-site-popup[data-kt-place-id="' + camp.id + '"]');
    await campPopup.getByRole('heading', {name: camp.name, exact: true}).waitFor({state:'visible', timeout:60000});
    await closePopup(page, campPopup, touch);
    await page.locator('#map').evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
    await page.waitForFunction(id => window.KampTrailOHV?.getStatus().selectedId === id && window.KampTrailTrails?.getStatus().selectedId === id, camp.id);
    stage = 'OHV sources';
    await enable(page, 'Near OHV use', touch);
    const ohv = page.locator('.kt-ohv-control');
    await expand(ohv, true, touch);
    await page.waitForFunction(() => {
      const st = KampTrailOHV.getStatus();
      return st.enabled && !st.loading && st.results.length === 4;
    }, undefined, {timeout: 90000});
    const state = await page.evaluate(() => KampTrailOHV.getStatus());
    assert.equal(state.selectedId, camp.id);
    assert.equal(state.radius, 2);
    assert.deepEqual(state.results.map(r => r.source.id).sort(), sources);
    const rows = [];
    for (const r of state.results) {
      const item = ohv.locator('[data-source="' + r.source.id + '"]');
      const label = await item.innerText();
      assert.equal(r.status, 'ok', label);
      assert.ok(Number.isInteger(r.count) && r.count >= 0);
      assert.ok(label.includes(r.source.credit) && label.includes(r.checkedAt.slice(0, 10)));
      assert.equal(await item.getByRole('link', {name: r.source.name, exact: true}).getAttribute('href'), r.source.url);
      rows.push({source: r.source.id, kind: r.source.kind, count: r.count, nearestMiles: r.nearestMiles, url: r.source.url});
    }
    const segments = rows.filter(r => r.kind === 'segment').reduce((n, r) => n + r.count, 0);
    const nearestMiles = Math.min(...rows.filter(r => r.count > 0).map(r => r.nearestMiles));
    const summary = await ohv.getByRole('status').innerText();
    assert.ok(segments > 0 && nearestMiles > 0 && nearestMiles <= state.radius);
    assert.match(summary, /within 2 miles/i);
    assert.ok(summary.includes(String(segments)) && summary.includes(nearestMiles.toFixed(1)), summary);
    report.ohv = {camp, radius: state.radius, segments, nearestMiles, summary, sources: rows};
    await screenshot('ohv');
    await expand(ohv, false, touch);

    stage = 'hiking trail popup';
    await enable(page, 'Hiking trails near campground', touch);
    const trailPanel = page.locator('.kt-trails-control');
    await expand(trailPanel, true, touch);
    await page.waitForFunction(() => {
      const st = KampTrailTrails.getStatus();
      return st.enabled && !st.loading && st.count > 0;
    }, undefined, {timeout: 90000});
    const hikes = await page.evaluate(() => KampTrailTrails.getStatus());
    assert.equal(hikes.selectedId, camp.id);
    await activate(trailPanel.locator('.kt-trail-list button').first(), touch);
    const hikingPopup = page.locator('.kt-trail-popup');
    await hikingPopup.waitFor({state: 'visible'});
    const text = await hikingPopup.innerText();
    const record = await hikingPopup.getByRole('link', {name: 'USGS source record'}).getAttribute('href');
    assert.match(text, /Difficulty:\s*Not rated/);
    assert.match(record, /^https:\/\/partnerships\.nationalmap\.gov\/arcgis\/rest\/services\/USGSTrails\/MapServer\/0\//i);
    assert.match(await page.locator('.leaflet-control-attribution').innerText(), /U\.S\. Geological Survey/);
    assert.ok(await page.evaluate(() => KampTrailOHV.getStatus().enabled));
    report.hiking = {segments: hikes.count, radius: hikes.radius, name: await hikingPopup.locator('h1,h2,h3,strong').first().innerText(), text, record};
    await screenshot('hiking');

    // Fresh navigation isolates the official marker from the previous campground's
    // popup camera animation. Match the source's stable facility id before clicking.
    stage = 'Greenfield official rest area';
    page = await context.newPage();
    page.setDefaultTimeout(35000);
    await page.goto(origin + '/#explore', {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => window.KampTrailMapLoader.start());
    await page.waitForFunction(() => window.KampTrailRestAreas && window.map?.setView);
    await page.evaluate(site => {
      map.closePopup();
      map.stop();
      map.setView([site.lat, site.lng], 13, {animate: false});
      document.querySelector('#map').scrollIntoView({block:'center', behavior:'instant'});
    }, greenfield);
    await enable(page, 'Official rest areas', touch);
    await page.waitForFunction(id => {
      let found = false;
      map.eachLayer(marker => { if (marker.ktRestAreaId === id && marker.getElement()?.isConnected) found = true; });
      return found;
    }, greenfield.id, {timeout: 90000});
    await activate(page.getByTitle(greenfield.name, {exact: true}), touch);
    const rest = page.locator('.kt-rest-popup[data-rest-area-id="' + greenfield.id + '"]');
    await rest.waitFor({state: 'visible'});
    const restText = await rest.innerText();
    assert.ok(restText.includes(greenfield.name) && restText.includes('Indiana'));
    const facility = await rest.getByRole('link', {name: /Facility page checked/}).getAttribute('href');
    assert.equal(facility.replace(/\/$/, ''), greenfield.facility);
    report.restArea = {id: await rest.getAttribute('data-rest-area-id'), name: greenfield.name, facility, text: restText};
    await screenshot('greenfield');
    report.passed = true;
    return report;
  } catch (error) {
    report.error = {stage, message: error.message};
    await screenshot('failure').catch(() => {});
    report.trace = 'production-legacy-' + viewport.width + '-failure.zip';
    if (tracing) {
      await context.tracing.stop({path: path.join(outDir, report.trace)}).catch(() => {});
      tracing = false;
    }
    const failure = new Error(stage + ' (' + viewport.width + ' px): ' + error.message);
    failure.report = report;
    throw failure;
  } finally {
    if (tracing) await context.tracing.stop().catch(() => {});
    await fs.writeFile(path.join(outDir, 'production-legacy-' + viewport.width + '.json'), JSON.stringify(report, null, 2) + '\n');
    await context.close();
  }
}
module.exports = {checkLegacy};
