'use strict';

const {test, expect} = require('@playwright/test');
const {bindCampsiteFixture} = require('./helpers/campsite-fixture');
const sandFlats = require('../fixtures/trails/sand-flats-group-campground.json');
const upperPines = require('../fixtures/trails/upper-pines-campground.json');

test.use({serviceWorkers: 'block'});

const sourcePath = /\/(?:EDW_MVUM_01\/MapServer\/2|BLM_Natl_Recs_pts\/MapServer\/7|BLM_Natl_GTLF_Public_Display\/MapServer\/[23]|EDW_RecInfraRecreationSites_02\/MapServer\/0)\/query(?:\?|$)/i;
const areaPath = '/BLM_Natl_Recs_pts/MapServer/7/query';
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const checkbox = page => page.getByRole('checkbox', {name: 'Near OHV use', exact: true, includeHidden: true});
const panel = page => page.locator('.kt-ohv-control');
const rows = page => panel(page).locator('[data-source]');

async function prepare(page, context, camp, onRequest) {
  const calls = [];
  const camps = [sandFlats, upperPines].map(record => ({
    type: 'Feature',
    geometry: {type: 'Point', coordinates: [record.lng, record.lat]},
    properties: {id: record.id, name: record.name, state: record.states[0], type: 'established', schema_version: 3}
  }));
  await bindCampsiteFixture(page, {states: ['UT', 'CA'], features: camps});
  await page.route('**/data/campsites/*_merged.geojson', r => r.fulfill({json: {type: 'FeatureCollection', features: camps}}));
  await page.route('**/data/campsites/ridb-sites.json', r => r.fulfill({json: {version: 1, facilities: {}}}));
  await context.route(/^https:\/\//, r => r.fulfill({contentType: 'image/png', body: pixel}));
  await page.route(sourcePath, async route => {
    const url = new URL(route.request().url());
    calls.push(url);
    if (onRequest && await onRequest(route, url)) return;
    const staging = url.pathname.includes('/EDW_RecInfraRecreationSites_02/');
    const hasPoint = (url.pathname.endsWith(areaPath) || staging) && camp.id === sandFlats.id;
    const countOnly = url.searchParams.get('returnCountOnly') === 'true';
    if (countOnly) return route.fulfill({json: {count: hasPoint ? 1 : 0}});
    if (staging) return route.fulfill({json: {type: 'FeatureCollection', features: hasPoint ? [{
      type: 'Feature', properties: {objectid: 202, site_type: 'OHV STAGING AREA'},
      geometry: {type: 'Point', coordinates: [camp.lng + 0.01, camp.lat]}
    }] : []}});
    // Deliberately synthetic OHV feature, offset from the campground pin.
    const features = hasPoint ? [{
      type: 'Feature', properties: {OBJECTID: 101, FET_TYPE: 12},
      geometry: {type: 'Point', coordinates: [camp.lng + 0.006, camp.lat]}
    }] : [];
    return route.fulfill({json: {type: 'FeatureCollection', features}});
  });
  await page.addInitScript(() => localStorage.setItem('kt_layers_v1', JSON.stringify({overlays: {'Near OHV use': true}})));
  await page.goto('/#site=' + encodeURIComponent(camp.id));
  const popup = page.locator('.leaflet-popup').filter({has: page.locator('.kt-site-popup[data-kt-place-id="' + camp.id + '"]')});
  await expect(popup.getByRole('heading', {name: camp.name, exact: true})).toBeVisible();
  await expect(popup.locator('.kt-ohv-popup')).toHaveCount(0);
  await popup.getByRole('button', {name: 'Close popup', exact: true}).click();
  await expect(popup).toHaveCount(0);
  return calls;
}

async function enable(page) {
  const picker = page.getByRole('button', {name: 'Map layers', exact: true});
  await page.locator('#map').evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
  await page.locator('.leaflet-control-layers').hover();
  await expect(picker).toHaveAttribute('aria-expanded', 'true');
  await expect(checkbox(page)).toBeVisible();
  // Leaflet suppresses input in the task that expands the layer picker.
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 0)));
  await checkbox(page).check();
  await expect(checkbox(page)).toBeChecked();
  await page.locator('#map').hover({position: {x: 2, y: 40}});
  await expect(picker).toHaveAttribute('aria-expanded', 'false');
  const details = panel(page).locator('details');
  if (!await details.evaluate(el => el.open)) await details.locator('summary').click();
}

async function checkDisabled(page, calls) {
  await expect(checkbox(page)).not.toBeChecked();
  await expect(panel(page)).toHaveCount(0);
  expect(calls).toHaveLength(0);
}

async function checkSources(page) {
  await expect(rows(page)).toHaveCount(5);
  const results = await page.evaluate(() => KampTrailOHV.getStatus().results);
  expect(results).toHaveLength(5);
  for (const result of results) {
    const row = panel(page).locator('[data-source="' + result.source.id + '"]');
    await expect(row).toHaveAttribute('data-status', result.status);
    await expect(row.getByRole('link', {name: result.source.name, exact: true})).toHaveAttribute('href', result.source.url);
    await expect(row).toContainText(result.source.credit);
    await expect(row).toContainText(result.checkedAt.slice(0, 10));
  }
  return results;
}

for (const camp of [sandFlats, upperPines]) {
  test('opt-in OHV results at ' + camp.name + ' use only mapped records', async ({page, context}) => {
    const calls = await prepare(page, context, camp);
    await checkDisabled(page, calls);
    await enable(page);
    await expect(panel(page).getByRole('combobox', {name: 'OHV search radius'})).toHaveValue('2');
    const results = await checkSources(page);
    expect(calls.filter(url => url.searchParams.get('returnCountOnly') === 'true')).toHaveLength(5);
    expect(results.every(result => result.status === 'ok')).toBe(true);
    const area = results.find(result => result.source.id === 'blm-ohv-area');
    if (camp.id === sandFlats.id) {
      expect(area.count).toBe(1);
      expect(area.nearestMiles).toBeGreaterThan(0);
      expect(area.nearestMiles).toBeLessThan(1);
      await expect(panel(page).locator('[data-source="blm-ohv-area"]')).toContainText(/nearest/i);
    } else {
      expect(results.every(result => result.count === 0 && result.nearestMiles === null)).toBe(true);
      await expect(panel(page).getByRole('status')).toContainText('No designated routes or OHV area points mapped within 2 miles');
    }
    await expect(panel(page).getByRole('status')).toContainText(camp.id === sandFlats.id
      ? 'OHV staging area: yes. The Forest Service lists one' : 'OHV staging area: none listed by the Forest Service within 2 miles');
    await expect(panel(page)).toContainText(/unmapped/i);
    await expect(panel(page)).not.toContainText(/OHV[ -]free|safe from OHV noise/i);
    await panel(page).getByRole('combobox', {name: 'OHV search radius'}).selectOption('5');
    await expect.poll(() => calls.filter(url => url.searchParams.get('distance') === '5' && url.searchParams.get('returnCountOnly') === 'true').length).toBe(5);
    await expect(rows(page)).toHaveCount(5);
    const checked = calls.length;
    const summary = await panel(page).getByRole('status').innerText();
    const card = page.getByRole('article').filter({has: page.getByRole('heading', {name: camp.name, exact: true})});
    await card.getByRole('button', {name: 'View on map', exact: true}).click();
    const popup = page.locator('.kt-site-popup[data-kt-place-id="' + camp.id + '"] .kt-ohv-popup');
    await expect(popup.getByRole('status')).toHaveText(summary);
    await popup.locator('summary').click();
    await expect(popup.locator('[data-source][data-status="ok"]')).toHaveCount(5);
    expect(calls).toHaveLength(checked);
  });
}

test('an unavailable trail source is shown alongside a successful OHV area result', async ({page, context}) => {
  await prepare(page, context, sandFlats, async (route, url) => {
    if (!url.pathname.includes('/EDW_MVUM_01/')) return false;
    await route.fulfill({status: 503, body: 'Unavailable'});
    return true;
  });
  await enable(page);
  const results = await checkSources(page);
  expect(results.find(r => r.source.id === 'usfs-mvum')).toMatchObject({status: 'unavailable', count: null, nearestMiles: null});
  await expect(panel(page).locator('[data-source="usfs-mvum"]')).toContainText(/unavailable/i);
  expect(results.find(r => r.source.id === 'blm-ohv-area')).toMatchObject({status: 'ok', count: 1});
});

test('a delayed agency response cannot restore a disabled layer', async ({page, context}) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let held = false;
  try {
    const calls = await prepare(page, context, sandFlats, async (route, url) => {
      if (!url.pathname.endsWith(areaPath) || url.searchParams.get('returnCountOnly') !== 'true') return false;
      held = true;
      await gate;
      try { await route.fulfill({json: {count: 1}}); } catch (error) {
        if (!/abort|closed|cancel|handled/i.test(error.message)) throw error;
      }
      return true;
    });
    await enable(page);
    await expect.poll(() => held).toBe(true);
    await panel(page).getByRole('button', {name: 'Hide OHV information'}).click();
    await expect(panel(page)).toHaveCount(0);
    release();
    await expect.poll(() => page.evaluate(() => KampTrailOHV.getStatus())).toMatchObject({enabled: false, loading: false, results: []});
    expect(calls.filter(url => url.pathname.endsWith(areaPath) && url.searchParams.get('returnCountOnly') !== 'true')).toHaveLength(0);
  } finally { release(); }
});
