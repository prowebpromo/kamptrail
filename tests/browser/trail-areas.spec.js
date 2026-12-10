'use strict';
const {test, expect} = require('@playwright/test');
const {bindCampsiteFixture} = require('./helpers/campsite-fixture');
const {category, openArea, toggleLayer} = require('../../scripts/acceptance/trail-areas-live.cjs');

test.use({serviceWorkers: 'block'});
const center = {lng: -119.575, lat: 37.725};
const agency = 'Example public agency';
const point = (id, name, fee, type, lng, lat) => ({
  type: 'Feature', properties: {id, name, fee_status: fee, type}, geometry: {type: 'Point', coordinates: [lng, lat]}
});
const camps = [
  point('osm:node:1', 'Mapped Campground', 'paid', 'established', -119.575, 37.725),
  point('osm:node:2', 'Mapped Dispersed Site', 'free', 'dispersed', -119.573, 37.726),
  point('osm:node:3', 'Distant Campground', 'paid', 'established', -118.0, 38.5)
];
const trail = {type: 'Feature', id: 11, properties: {objectid: 11, name: 'Mapped Ridge Trail', sourceoriginator: agency, trailtype: 'Terra Trail', hikerpedestrian: 'Y'},
  geometry: {type: 'LineString', coordinates: [[-119.576, 37.725], [-119.574, 37.725]]}};

async function openFixture(page, context, failed = false) {
  const requests = [];
  page.on('request', req => {
    const group = category(req.url());
    if (group) requests.push(group);
  });
  // No external I/O in regression tests. Only the live evidence runner contacts USGS.
  await context.route(/^https:\/\//, route => route.abort());
  await page.route('https://partnerships.nationalmap.gov/**', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (failed) return route.fulfill({status: 503, body: 'Unavailable'});
    if (params.get('returnIdsOnly') === 'true') {
      return route.fulfill({json: {objectIdFieldName: 'objectid', objectIds: [11]}});
    }
    if (params.get('objectIds') === '11') {
      return route.fulfill({json: {type: 'FeatureCollection', features: [trail]}});
    }
    return route.fulfill({status: 400, body: 'Unexpected USGS query'});
  });
  await bindCampsiteFixture(page, {states: ['CA'], features: camps});
  await page.route('**/data/campsites/*_merged.geojson', route => route.fulfill({contentType: 'application/json', body: JSON.stringify({type: 'FeatureCollection', features: camps})}));
  const toggle = await openArea(page, '/', center, true);
  return {requests, toggle};
}

test('trail areas stay off despite a saved enabled preference and moving the map loads no discovery data', async ({page, context}) => {
  const {toggle, requests} = await openFixture(page, context);
  await expect(toggle).not.toBeChecked();
  await page.evaluate(() => {
    map.panTo([37.74, -119.568], {animate: false});
    map.fire('moveend');
  });
  await expect(page.locator('.kt-trail-areas')).toHaveCount(0);
  expect(requests.filter(group => group === 'feature' || group === 'usgs')).toEqual([]);
  expect(await page.evaluate(() => typeof window.KampTrailAreaCamps)).toBe('undefined');
});

test('trail areas show mapped segments and nearby camps with fee and dispersed filters', async ({page, context}) => {
  const {toggle, requests} = await openFixture(page, context);
  const indexRequestsBeforeEnable = requests.filter(group => group === 'sharedIndex').length;
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  const options = panel.locator('.kt-trail-area-choice');
  await expect(options).toHaveCount(4);
  await expect(panel.locator('.kt-trail-area-choice[aria-pressed="false"]')).toHaveCount(4);
  await expect(panel.locator('.kt-trail-area-nearby')).toBeHidden();
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveCount(0);
  expect(requests.filter(group => group === 'sharedIndex')).toHaveLength(indexRequestsBeforeEnable);
  const chosen = options.filter({hasText: agency});
  await chosen.click();
  await expect(chosen).toHaveAttribute('aria-pressed', 'true');
  await expect(chosen.locator('.kt-trail-segments')).toHaveText('1 mapped segment');
  await expect(chosen.locator('.kt-trail-miles')).toContainText(/\d/);
  await expect(chosen.locator('.kt-trail-agencies')).toContainText(agency);
  await expect(panel.locator('.kt-trail-difficulty')).toContainText('Not rated');
  await expect(panel.locator('.kt-trail-area-credit')).toHaveAttribute('href', /^https:\/\//);
  const names = panel.locator('.kt-trail-area-camp-name');
  await expect(names).toHaveCount(2);
  await expect(names).toHaveText(['Mapped Campground', 'Mapped Dispersed Site']);
  await panel.locator('.kt-trail-area-cost').selectOption('paid');
  await expect(names).toHaveText(['Mapped Campground']);
  await panel.locator('.kt-trail-area-cost').selectOption('free');
  await panel.locator('.kt-trail-area-type').selectOption('dispersed');
  await expect(names).toHaveText(['Mapped Dispersed Site']);
  expect(requests.filter(group => group === 'usgs')).toHaveLength(2);
  await toggleLayer(page, toggle, false);
  await expect(panel).toHaveCount(0);
});

test('trail areas report a failed source on screen without displaying empty summaries', async ({page, context}) => {
  const {toggle} = await openFixture(page, context, true);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await expect(panel.locator('.kt-trail-area-status')).toContainText(/USGS trail data unavailable/i);
  await expect(panel.locator('.kt-trail-area-choice')).toHaveCount(0);
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveCount(0);
});

test('trail areas count named trails against the hiking days wanted, time a drive on request and offer the Topo map', async ({page, context}) => {
  let routeCalls = 0;
  await page.route('**/api/route.php', route => {
    routeCalls++;
    return route.fulfill({json: {route: {
      calculated_at: new Date().toISOString(), distance: 16093, duration: 1500,
      geometry: {type: 'LineString', coordinates: [[-119.575, 37.725], [-119.573, 37.726]]},
      legs: [{distance: 16093, duration: 1500}], leg_ends: [1]
    }}});
  });
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  const summary = panel.locator('.kt-trail-summary');
  await expect(summary).toContainText('Named trails across these cells: 1');
  await expect(summary).toContainText('fewer than 5 hiking days');
  await panel.locator('.kt-trail-days').selectOption('2');
  await expect(summary).toContainText('fewer than 2 hiking days');
  const chosen = panel.locator('.kt-trail-area-choice').filter({hasText: agency});
  await expect(chosen.locator('.kt-trail-named')).toHaveText('1 named trail');
  await chosen.click();
  await expect(panel.locator('.kt-trail-area-radius option')).toHaveText(['2 miles', '5 miles', '10 miles', '15 miles', '25 miles']);
  const items = panel.locator('.kt-trail-area-nearby li');
  await items.first().getByRole('button', {name: 'Check drive time'}).click();
  await expect(items.first().locator('.kt-trail-area-drive')).toContainText('1 min drive. 30 min or less.');
  expect(routeCalls).toBe(0);
  const second = items.nth(1);
  await second.getByRole('button', {name: 'Check drive time'}).click();
  await expect(second.locator('.kt-trail-area-drive')).toContainText('25 min drive. 30 min or less.');
  await expect(second.locator('.kt-trail-area-drive')).toHaveAttribute('data-band', 'near');
  expect(routeCalls).toBe(1);
  await panel.getByRole('button', {name: 'Show Topo map'}).click();
  expect(await page.evaluate(() => window.KampTrailLayers.getBase())).toBe('Topo');
});

test('trail areas time the drive to the nearest Forest Service trailhead in the cell when one is listed', async ({page, context}) => {
  const routed = [];
  await page.route('**/api/route.php', route => {
    routed.push(JSON.parse(route.request().postData() || '{}'));
    return route.fulfill({json: {route: {
      calculated_at: new Date().toISOString(), distance: 16093, duration: 1500,
      geometry: {type: 'LineString', coordinates: [[-119.575, 37.725], [-119.573, 37.726]]},
      legs: [{distance: 16093, duration: 1500}], leg_ends: [1]
    }}});
  });
  const head = (id, name, lng, lat) => ({type: 'Feature', properties: {objectid: id, site_name: name}, geometry: {type: 'Point', coordinates: [lng, lat]}});
  await page.route('https://apps.fs.usda.gov/**', route => {
    expect(new URL(route.request().url()).searchParams.get('where')).toBe("site_type='TRAILHEAD'");
    return route.fulfill({json: {type: 'FeatureCollection', features: [
      head(1, 'FAR RIDGE TRAILHEAD', -119.59, 37.71), head(2, 'VALLEY LOOP', -119.572, 37.727),
      head(3, 'OUTSIDE CELL', -119.5, 37.9)
    ]}});
  });
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-heads')).toContainText('Forest Service trailheads in this cell: 2');
  const second = panel.locator('.kt-trail-area-nearby li').nth(1);
  await second.getByRole('button', {name: 'Check drive time'}).click();
  await expect(second.locator('.kt-trail-area-drive')).toContainText('To Valley Loop trailhead: 25 min drive. 30 min or less.');
  expect(routed).toHaveLength(1);
  expect(JSON.stringify(routed[0])).toContain('-119.572');
});

test('trail areas estimate climbing for the longest named trails from sampled USGS terrain', async ({page, context}) => {
  let requests = 0;
  await page.route('**/api/route-elevation.php', route => {
    requests++;
    const {samples} = route.request().postDataJSON();
    const now = new Date().toISOString().slice(0, 19) + 'Z';
    return route.fulfill({json: {ok: true, version: 1, retrieved_at: now,
      source: {name: 'USGS 3DEP', url: 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer', units: 'meters', datum: null},
      samples: samples.map(sample => ({id: sample.id, lat: sample.lat, lon: sample.lon, status: 'value',
        elevation_m: 1000 + sample.id * 10, datum: null, source_updated_at: null, retrieved_at: now}))}});
  });
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await expect(panel.locator('.kt-trail-area-climb')).toBeHidden();
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await panel.getByRole('button', {name: 'Estimate climbing for the longest trails'}).click();
  const row = panel.locator('.kt-trail-climb-list li');
  await expect(row).toHaveCount(1);
  await expect(row.locator('strong')).toHaveText('Mapped Ridge Trail');
  await expect(row.locator('.kt-trail-climb-detail')).toContainText(/Climb about [\d,]+ ft, descent about 0 ft/);
  await expect(panel.locator('.kt-trail-climb-status')).toContainText('not a difficulty rating');
  expect(requests).toBe(1);
});
