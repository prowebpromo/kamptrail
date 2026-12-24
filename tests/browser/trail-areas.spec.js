'use strict';
const {test, expect} = require('@playwright/test');
const {bindCampsiteFixture} = require('./helpers/campsite-fixture');
const {category, openArea, toggleLayer} = require('../../scripts/acceptance/trail-areas-live.cjs');

test.use({serviceWorkers: 'block'});
// Zoom 13 keeps the map view inside the base 0.05-degree cells at the test viewport.
const center = {lng: -119.575, lat: 37.725, zoom: 13};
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

// 2.62.0: Trail-first drive times come from one table request per list (api/drive-times.php).
function tableRoute(page, calls, {duration = 1500, distance = 16093, gaps = {}, status = 200} = {}) {
  return page.route('**/api/drive-times.php', route => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (status !== 200) return route.fulfill({status, json: {ok: false, table_unavailable: true}});
    return route.fulfill({json: {ok: true, origin_gap_m: 5, calculated_at: new Date().toISOString(),
      results: body.destinations.map(d => ({duration, distance, destination_gap_m: Object.hasOwn(gaps, d.join(',')) ? gaps[d.join(',')] : 12}))}});
  });
}

async function openFixture(page, context, failed = false, features = camps, search = null) {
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
  await bindCampsiteFixture(page, {states: ['CA'], features, search});
  await page.route('**/data/campsites/*_merged.geojson', route => route.fulfill({contentType: 'application/json', body: JSON.stringify({type: 'FeatureCollection', features})}));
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

test('trail areas count named trails against the hiking days wanted, time drives in one request and offer the Topo map', async ({page, context}) => {
  let routeCalls = 0;
  await page.route('**/api/route.php', route => { routeCalls++; return route.abort(); });
  const tables = [];
  await tableRoute(page, tables);
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  const summary = panel.locator('.kt-trail-summary');
  await expect(summary).toContainText('Different named trails in this search: 1');
  await expect(summary).toContainText('fewer than 5 hiking days');
  await panel.locator('.kt-trail-days').selectOption('2');
  await expect(summary).toContainText('fewer than 2 hiking days');
  const chosen = panel.locator('.kt-trail-area-choice').filter({hasText: agency});
  await expect(chosen.locator('.kt-trail-named')).toHaveText('1 named trail');
  await chosen.click();
  await expect(panel.locator('.kt-trail-area-radius option')).toHaveText(['2 miles', '5 miles', '10 miles', '15 miles', '25 miles']);
  // The destination is named once, above the list, with the passenger-car and listed-location wording.
  await expect(panel.locator('.kt-trail-area-drive-target')).toHaveText('Drive times go to the center of this cell. No listed trailhead is used.');
  await expect(panel.locator('.kt-trail-area-drive-note')).toContainText('Passenger-car estimates to each campground’s listed location, which is not a verified entrance.');
  await expect(panel.locator('.kt-trail-area-shown')).toHaveText('Showing 2 of 2');
  await expect(panel.locator('.kt-trail-area-drive-check:visible')).toHaveCount(0);
  await panel.getByRole('button', {name: 'Check drive times for 2 campgrounds'}).click();
  const items = panel.locator('.kt-trail-area-nearby li');
  await expect(items.first().locator('.kt-trail-area-drive')).toHaveText('1 min, 0.0 road mi (0.0 mi straight line). 30 min or less.');
  const second = items.nth(1);
  await expect(second.locator('.kt-trail-area-drive')).toHaveText('25 min, 10.0 road mi (0.1 mi straight line). 30 min or less.');
  await expect(second.locator('.kt-trail-area-drive')).toHaveAttribute('data-band', 'near');
  await expect(second).not.toContainText('trailhead');
  // One request for the list. The campground at the destination needs none.
  expect(tables).toEqual([{origin: [-119.575, 37.725], destinations: [[-119.573, 37.726]], direction: 'to'}]);
  expect(routeCalls).toBe(0);
  await expect(panel.getByRole('button', {name: /Check drive time/})).toHaveCount(0);
  const credit = panel.locator('.kt-trail-area-drive-credit');
  await expect(credit).toContainText('OpenStreetMap');
  await expect(credit.getByRole('link', {name: 'Fix the map'})).toHaveAttribute('href', 'https://www.openstreetmap.org/fixthemap');
  await panel.getByRole('button', {name: 'Show Topo map'}).click();
  expect(await page.evaluate(() => window.KampTrailLayers.getBase())).toBe('Topo');
});

test('trail areas time every drive to the listed trailhead nearest the cell center, named once', async ({page, context}) => {
  const tables = [];
  await tableRoute(page, tables);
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
  await expect(panel.locator('.kt-trail-area-heads')).toContainText('Trailheads listed in this cell: 2. Drive times go to the one nearest the cell center.');
  await expect(panel.locator('.kt-trail-area-drive-target')).toHaveText('Drive times go to Valley Loop trailhead.');
  await panel.getByRole('button', {name: 'Check drive times for 2 campgrounds'}).click();
  const rows = panel.locator('.kt-trail-area-nearby li');
  await expect(rows.nth(1).locator('.kt-trail-area-drive')).toHaveText('25 min, 10.0 road mi (0.1 mi straight line). 30 min or less.');
  expect(tables).toHaveLength(1);
  expect(tables[0]).toEqual({origin: [-119.572, 37.727], destinations: [[-119.575, 37.725], [-119.573, 37.726]], direction: 'to'});
});

// Codex review 2026-12-17: the road-gap rules, shown on the Trail-first list.
test('a large road gap is named, a gap over one mile or an unknown gap withholds the time, and nothing is shown as a fit', async ({page, context}) => {
  const sites = [point('osm:node:11', 'Near Road Camp', 'free', 'dispersed', -119.574, 37.7255), point('osm:node:12', 'Far From Road Camp', 'free', 'dispersed', -119.573, 37.726),
    point('osm:node:13', 'Unknown Gap Camp', 'free', 'dispersed', -119.572, 37.7262)];
  const tables = [];
  await tableRoute(page, tables, {gaps: {'-119.574,37.7255': 700, '-119.573,37.726': 2000, '-119.572,37.7262': null}});
  const {toggle} = await openFixture(page, context, false, sites);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await panel.getByRole('button', {name: 'Check drive times for 3 campgrounds'}).click();
  const row = name => panel.locator('.kt-trail-area-camps li').filter({hasText: name}).locator('.kt-trail-area-drive');
  await expect(row('Near Road Camp')).toHaveText('25 min, 10.0 road mi (0.1 mi straight line). 30 min or less. The listed location is 0.4 mi from the nearest road the router knows.');
  await expect(row('Far From Road Camp')).toHaveText('The listed location is more than a mile from the nearest road the router knows. No drive time is shown until it is reviewed.');
  await expect(row('Unknown Gap Camp')).toHaveText('The router did not report how far the listed location is from a road. No drive time is shown.');
  for (const name of ['Far From Road Camp', 'Unknown Gap Camp']) await expect(row(name)).not.toHaveAttribute('data-band', /./);
  expect(tables).toHaveLength(1);
  // The longest wording, the disclosure and the credit wrap inside the panel on a phone.
  await page.setViewportSize({width: 390, height: 844});
  await expect(panel.locator('.kt-trail-area-drive-credit')).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('without the table service, more than five campgrounds are never routed in sequence; each is checked on request', async ({page, context}) => {
  const sites = Array.from({length: 6}, (_, i) => point(`osm:node:2${i}`, `Camp ${i + 1}`, 'free', 'dispersed', -119.574 + i * 0.0003, 37.7255));
  const tables = [], routed = [];
  await tableRoute(page, tables, {status: 501});
  await page.route('**/api/route.php', route => {
    const {points} = route.request().postDataJSON();
    routed.push(points);
    return route.fulfill({json: {route: {calculated_at: new Date().toISOString(), distance: 2600, duration: 600, waypoint_gaps_m: [8, 9],
      geometry: {type: 'LineString', coordinates: points}, legs: [{distance: 2600, duration: 600}], leg_ends: [1]}}});
  });
  const {toggle} = await openFixture(page, context, false, sites);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await panel.getByRole('button', {name: 'Check drive times for 6 campgrounds'}).click();
  await expect(panel.locator('.kt-trail-area-drive-status')).toHaveText('Drive times for many campgrounds at once are unavailable right now. Check up to five, one at a time.');
  expect(routed).toHaveLength(0);
  await expect(panel.locator('.kt-trail-area-drive-all')).toBeHidden();
  const rows = panel.locator('.kt-trail-area-camps li');
  await expect(rows.getByRole('button', {name: 'Check drive time'})).toHaveCount(6);
  await rows.nth(2).getByRole('button', {name: 'Check drive time'}).click();
  await expect(rows.nth(2).locator('.kt-trail-area-drive')).toContainText('10 min, 1.6 road mi');
  expect(routed).toHaveLength(1);
  await expect(rows.nth(2).getByRole('button', {name: 'Check drive time'})).toBeHidden();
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

test('trail areas draw named trails, list them, mark listed trailheads and close without leaving a bar on the map', async ({page, context}) => {
  const head = (id, name, lng, lat) => ({type: 'Feature', properties: {objectid: id, site_name: name}, geometry: {type: 'Point', coordinates: [lng, lat]}});
  await page.route('https://apps.fs.usda.gov/**', route => route.fulfill({json: {type: 'FeatureCollection', features: [head(2, 'VALLEY LOOP', -119.572, 37.727)]}}));
  await page.route('https://gis.blm.gov/**', route => {
    expect(new URL(route.request().url()).searchParams.get('where')).toBe("FET_SUBTYPE='Trail Head'");
    return route.fulfill({json: {type: 'FeatureCollection', features: [
      {type: 'Feature', properties: {OBJECTID: 7, FET_NAME: ' Base Area ', FET_SUBTYPE: 'Trail Head'}, geometry: {type: 'Point', coordinates: [-119.571, 37.728]}},
      {type: 'Feature', properties: {OBJECTID: 8, FET_NAME: 'Side Gate', FET_SUBTYPE: 'Access Point'}, geometry: {type: 'Point', coordinates: [-119.571, 37.729]}}
    ]}});
  });
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await expect(panel.locator('.kt-trail-area-trails h3')).toHaveText('Named trails in the searched area: 1');
  await expect(panel.locator('.kt-trail-area-block-heads')).toContainText('Trailheads listed in the searched area: 2');
  await expect(page.locator('#map .kt-trailhead-icon')).toHaveCount(2);
  // One scroll area: the panel scrolls, the disclosure inside it does not.
  expect(await panel.locator('details').evaluate(node => getComputedStyle(node).overflowY)).toBe('visible');
  // Cells are outlines only, so trails and the map stay readable.
  expect(await page.evaluate(() => {
    let fills = [];
    map.eachLayer(layer => { if (layer instanceof L.Rectangle) fills.push(layer.options.fillOpacity); });
    return fills;
  })).toEqual([0, 0, 0, 0]);
  await panel.locator('.kt-trail-area-trail').click();
  const popup = page.locator('.leaflet-popup .kt-trail-area-popup');
  await expect(popup.locator('h2')).toHaveText('Mapped Ridge Trail');
  await expect(popup).toContainText('mapped mi inside the searched area');
  await expect(popup).toContainText(agency);
  await page.evaluate(() => map.closePopup());
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-trails h3')).toContainText(/Named trails in the \w+ cell: 1/);
  await panel.getByRole('button', {name: 'Close trail-first discovery'}).click();
  await expect(panel).toHaveCount(0);
  await expect(page.locator('#map .kt-trailhead-icon')).toHaveCount(0);
  await expect(toggle).not.toBeChecked();
});

test('a trail search from a zoomed-out town view moves in and covers a wider block instead of stopping', async ({page, context}) => {
  const {toggle} = await openFixture(page, context);
  await page.evaluate(() => map.setView([37.725, -119.575], 8, {animate: false}));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await expect(panel.locator('.kt-trail-area-choice')).toHaveCount(4);
  await expect(panel.locator('.kt-trail-area-status')).toContainText('Searched area: the four outlined cells');
  expect(await page.evaluate(() => map.getZoom())).toBeGreaterThanOrEqual(10);
});

for (const width of [960, 390]) {
  test('trail popups can be read and closed at ' + width + 'px without another panel intercepting the click', async ({page, context}) => {
    await page.setViewportSize({width, height:844});
    const {toggle} = await openFixture(page, context);
    await toggleLayer(page, toggle, false);
    const panel = page.locator('.kt-trail-areas');
    await panel.locator('.kt-trail-area-trail').click();
    const popup = page.locator('.leaflet-popup');
    await expect(popup.locator('h2')).toHaveText('Mapped Ridge Trail');
    await popup.locator('h2').click({trial:true, timeout:4000});
    await popup.locator('.leaflet-popup-close-button').click({timeout:4000});
    await expect(panel).toBeVisible();
    await panel.locator('.kt-trail-area-choice').filter({hasText:agency}).click();
    await panel.locator('.kt-trail-area-cost').selectOption('free');
    await panel.locator('.kt-trail-area-type').selectOption('dispersed');
    await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Mapped Dispersed Site']);
    await panel.locator('.kt-trail-area-radius').click({trial:true, timeout:4000});
    expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await panel.locator('.kt-trail-area-close').click();
    await expect(panel).toHaveCount(0);
  });
}

test('Gunnison search stays put on repeat and follows a new map view after panning', async ({page, context}) => {
  await page.setViewportSize({width:1728,height:1000});
  const {toggle} = await openFixture(page, context);
  await page.locator('#kt-expand-map').click();
  await page.locator('#destination').fill('gunni');
  await page.getByRole('button', {name:'Gunnison, CO · City'}).click();
  await page.waitForFunction(() => map.getZoom() === 10 && !map._animatingZoom && !map._panAnim?._inProgress);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  const cells = panel.locator('.kt-trail-area-choice');
  const read = async () => {
    await expect(cells).toHaveCount(4);
    return cells.evaluateAll(nodes => nodes.map(n => n.dataset.areaId));
  };
  const initial = await read();
  await panel.locator('.kt-trail-area-search').click();
  expect(await read()).toEqual(initial);
  await page.evaluate(() => map.panBy([600,0], {animate:false}));
  await panel.locator('.kt-trail-area-search').click();
  expect(await read()).not.toEqual(initial);
});

test('trailhead marker and chooser center the radius on a listed point and route from camp to that point', async ({page, context}) => {
  const tables = [];
  await tableRoute(page, tables, {duration: 600, distance: 2600});
  const head = (id, name, lng, lat) => ({type:'Feature', properties:{OBJECTID:id, FET_NAME:name, FET_SUBTYPE:'Trail Head'},
    geometry:{type:'Point', coordinates:[lng, lat]}});
  await page.route('https://gis.blm.gov/**', route => route.fulfill({json:{features:[
    head(8, 'Ridge West', -119.590, 37.710), head(9, 'Valley East', -119.572, 37.727)
  ]}}));
  await page.route('https://apps.fs.usda.gov/**', route => route.fulfill({json:{features:[]}}));
  const edge = point('osm:node:4', 'West Edge Camp', 'free', 'dispersed', -119.614, 37.706);
  const {toggle} = await openFixture(page, context, false, [...camps, edge]);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  const cell = panel.locator('.kt-trail-area-choice').filter({hasText:agency});
  await expect(cell).toContainText('Listed trailheads: 2');
  await cell.click();
  await panel.locator('.kt-trail-area-radius').selectOption('2');
  const names = panel.locator('.kt-trail-area-camp-name');
  await expect(names).toHaveCount(2);
  await panel.locator('summary').click();
  await page.locator('#map .kt-trailhead-icon[title="Trailhead: Ridge West"]').click();
  await page.getByRole('button',{name:'Find camps here'}).click();
  await expect(panel.locator('.kt-trail-area-nearby h3')).toContainText('Ridge West');
  await expect(names).toContainText(['West Edge Camp']);
  const camp = panel.locator('.kt-trail-area-camps li').filter({hasText:'Mapped Dispersed Site'});
  await expect(panel.locator('.kt-trail-area-drive-target')).toHaveText('Drive times go to Ridge West trailhead.');
  await panel.locator('.kt-trail-area-drive-all').click();
  await expect(camp.locator('.kt-trail-area-drive')).toContainText('10 min, 1.6 road mi');
  // Selecting from the list should recover an offscreen point after moving the map.
  await page.evaluate(() => map.panBy([-1200,0], {animate:false}));
  await panel.locator('.kt-trailhead-select').selectOption({label:'Valley East · BLM'});
  await expect(page.locator('#map .kt-chosen-head')).toHaveAttribute('title', 'Trailhead: Valley East');
  expect(await page.evaluate(() => {
    const icon = document.querySelector('.kt-chosen-head').getBoundingClientRect();
    const mapRect = document.querySelector('#map').getBoundingClientRect();
    const panel = document.querySelector('.kt-trail-areas').getBoundingClientRect();
    return icon.left >= mapRect.left && icon.right < panel.left && icon.top >= mapRect.top && icon.bottom <= mapRect.bottom;
  })).toBe(true);
  await expect(names).toHaveCount(2);
  await expect(panel.locator('.kt-trail-area-nearby h3')).toContainText('Valley East');
  // A new destination discards the times calculated for the old one.
  await expect(panel.locator('.kt-trail-area-drive-target')).toHaveText('Drive times go to Valley East trailhead.');
  await expect(camp.locator('.kt-trail-area-drive')).toHaveText('');
  await panel.locator('.kt-trail-area-drive-all').click();
  await expect(camp.locator('.kt-trail-area-drive')).toContainText('10 min, 1.6 road mi');
  expect(tables.map(x => x.origin)).toEqual([[-119.59, 37.71], [-119.572, 37.727]]);
  for (const x of tables) expect(x.destinations).toContainEqual([-119.573, 37.726]);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await panel.getByText('All four cells').click();
  await expect(panel.locator('.kt-trail-area-nearby')).toBeHidden();
  await expect(panel.locator('.kt-trail-area-trails h3')).toContainText('searched area');
});

test('2.67.0: a listed trailhead can be saved as a stop, shows a heart, and reopens with its agency and no campsite wording', async ({page, context}) => {
  const head = (id, name, lng, lat) => ({type:'Feature', properties:{OBJECTID:id, FET_NAME:name, FET_SUBTYPE:'Trail Head'},
    geometry:{type:'Point', coordinates:[lng, lat]}});
  await page.route('https://gis.blm.gov/**', route => route.fulfill({json:{features:[head(8, 'Ridge West', -119.590, 37.710)]}}));
  await page.route('https://apps.fs.usda.gov/**', route => route.fulfill({json:{features:[]}}));
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const marker = page.locator('#map .kt-trailhead-icon[title="Trailhead: Ridge West"]');
  await marker.click();
  const popup = page.locator('.kt-trail-area-popup');
  await expect(popup.getByRole('button', {name:'Find camps here'})).toBeVisible();
  await popup.getByRole('button', {name:'Save trailhead'}).click();
  const drawer = page.locator('#kt-trip-drawer');
  await expect(drawer.locator('.kt-saved-stop h3')).toHaveText('1. Trailhead: Ridge West');
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('kt_trip')));
  expect(stored).toHaveLength(1);
  expect(stored[0].id).toBe('spot:37.71000,-119.59000');
  expect(stored[0].feature.geometry.coordinates).toEqual([-119.59, 37.71]);
  expect(stored[0].feature.properties).toMatchObject({type:'spot', trailhead:true, trailhead_name:'Ridge West', trailhead_agency:'BLM', fee_status:'unknown'});
  // Saving it twice keeps one stop.
  await page.locator('#kt-trip-close').click();
  await marker.click();
  await popup.getByRole('button', {name:'Save trailhead'}).click();
  await expect(drawer.locator('.kt-saved-stop')).toHaveCount(1);
  // The saved file formats accept it unchanged.
  const formats = await page.evaluate(() => ({backup:KampTrailTrip.parseBackup(KampTrailTrip.buildBackup()).length, gpx:KampTrailTrip.toGPX().includes('Trailhead: Ridge West')}));
  expect(formats).toEqual({backup:1, gpx:true});
  await page.locator('#kt-trip-close').click();
  const heart = page.locator('#map .kt-saved-heart');
  await expect(heart).toHaveCount(1);
  await expect(heart).toHaveAttribute('title', 'Saved trailhead: Ridge West');
  // The TH marker stays selectable under the heart badge.
  await marker.click();
  await expect(popup.getByRole('button', {name:'Find camps here'})).toBeVisible();
  await page.evaluate(() => document.querySelector('#map .leaflet-popup-close-button')?.click());
  await heart.click();
  const saved = page.locator('#map .leaflet-popup-content').filter({hasText:'Trailhead: Ridge West'});
  await expect(saved).toContainText('Saved trailhead, listed by BLM. Confirm parking, access and closures with the land manager.');
  await expect(saved).not.toContainText('campsite access');
});

test('an unavailable trailhead source does not turn a partial search into a claim of no trailheads', async ({page, context}) => {
  await page.route('https://gis.blm.gov/**', route => route.fulfill({json:{features:[]}}));
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').first().click();
  await expect(panel.locator('.kt-trail-area-heads')).toContainText('list may be incomplete');
  await expect(panel.locator('.kt-trailhead-select')).toBeHidden();
});

test('a click a few pixels off a trail line still selects that trail', async ({page, context}) => {
  const {toggle} = await openFixture(page, context);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await expect(panel.locator('.kt-trail-area-trails h3')).toHaveText('Named trails in the searched area: 1');
  // Keep the panel off the line under test.
  await panel.locator('summary').click();
  // Zoom in so the short fixture trail is longer than the campground markers sitting on it.
  await page.evaluate(() => map.setView([37.725, -119.575], 16, {animate: false}));
  // The fixture trail runs east to west. Pick a spot along it where 6 px south is bare map,
  // not a fixture campground marker. That is a clear miss of the 4 px line itself.
  const point = await page.evaluate(() => {
    const box = document.getElementById('map').getBoundingClientRect();
    for (let lng = -119.576; lng <= -119.574; lng += 0.0001) {
      const at = map.latLngToContainerPoint([37.725, lng]), x = box.left + at.x, y = box.top + at.y;
      if (document.elementFromPoint(x, y + 6)?.tagName === 'CANVAS') return {x, y};
    }
    return null;
  });
  expect(point).not.toBeNull();
  await page.mouse.click(point.x, point.y + 6);
  await expect(page.locator('.leaflet-popup .kt-trail-area-popup h2')).toHaveText('Mapped Ridge Trail');
});

test('a visible unnamed segment wins the click over a named trail hit area and over a selected cell', async ({page, context}) => {
  // An unnamed segment runs 5 px-scale south of the named fixture trail, inside its hit area.
  const unnamed = {type: 'Feature', id: 12, properties: {objectid: 12, name: '', sourceoriginator: agency, trailtype: 'Terra Trail', hikerpedestrian: 'Y'},
    geometry: {type: 'LineString', coordinates: [[-119.576, 37.72494], [-119.574, 37.72494]]}};
  const {toggle} = await openFixture(page, context);
  // Registered after the fixture's own handler, so this one answers the trail query.
  await page.route('https://partnerships.nationalmap.gov/**', route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('returnIdsOnly') === 'true') return route.fulfill({json: {objectIds: [11, 12]}});
    return route.fulfill({json: {type: 'FeatureCollection', features: [trail, unnamed]}});
  });
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await expect(panel.locator('.kt-trail-area-trails h3')).toHaveText('Named trails in the searched area: 1');
  await page.evaluate(() => map.setView([37.725, -119.575], 17, {animate: false}));
  const spot = () => page.evaluate(() => {
    const box = document.getElementById('map').getBoundingClientRect();
    for (let lng = -119.5759; lng <= -119.5741; lng += 0.00005) {
      const at = map.latLngToContainerPoint([37.72494, lng]), x = box.left + at.x, y = box.top + at.y;
      if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return {x, y, gap: Math.abs(at.y - map.latLngToContainerPoint([37.725, lng]).y)};
    }
    return null;
  });
  const point = await spot();
  expect(point).not.toBeNull();
  // The unnamed line sits inside the named trail's hit area, and off its drawn 4 px line.
  expect(point.gap).toBeGreaterThan(3);
  expect(point.gap).toBeLessThan(9);
  await panel.locator('summary').click();
  await page.mouse.click(point.x, point.y);
  const heading = page.locator('.leaflet-popup .kt-trail-area-popup h2');
  await expect(heading).toHaveText('Unnamed trail segment');
  await page.evaluate(() => map.closePopup());
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  // The named line itself still opens the named trail.
  await page.mouse.click(point.x, point.y - point.gap);
  await expect(heading).toHaveText('Mapped Ridge Trail');
  await page.evaluate(() => map.closePopup());
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  // With a cell selected, both visible lines still win over the cell outline area.
  await panel.locator('summary').click();
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-choice[aria-pressed=true]')).toHaveCount(1);
  const chosen = await panel.locator('.kt-trail-area-choice[aria-pressed=true]').getAttribute('data-area-id');
  await panel.locator('summary').click();
  await page.evaluate(() => map.setView([37.725, -119.575], 17, {animate: false}));
  const again = await spot();
  await page.mouse.click(again.x, again.y);
  await expect(heading).toHaveText('Unnamed trail segment');
  expect(await panel.locator('.kt-trail-area-choice[aria-pressed=true]').getAttribute('data-area-id')).toBe(chosen);
});

// 2.61.0: an extra {v: classes} becomes an index row naming a facility (m.c) plus that facility's evidence in
// a fixture ridb-sites.json. Class: [count, [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van],
// vehicle_ft, driveway_ft, electric, water, sewer, flags].
const cls = (count, rv, e = 0, eq = null) => [count, eq || [rv, -1, -1, -1, -1, -1, -1], 0, 0, e, 0, 0, 0];
const indexOf = (features, extra) => {
  const facilities = {};
  const out = {version: 1, filter_version: 1, sites: features.map((f, i) => {
    const {v, ...rest} = extra[i] || {}, m = {f: f.properties.fee_status, t: f.properties.type, ...rest};
    if (v) { const c = String(5000 + i); facilities[c] = {t: v.reduce((n, x) => n + x[0], 0), r: v.reduce((n, x) => n + x[0], 0), L: 0, v}; Object.assign(m, {c, k: 'fixture-gen'}); }
    return {id: f.properties.id, name: f.properties.name, legacy_ids: [], states: ['CA'], lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], m};
  })};
  return Object.defineProperty(out, 'ridbSites', {value: {version: 2, evidence: 3, generation: 'fixture-gen', facilities}});
};
const rigCamps = [
  point('ridb:1', 'Long Sites Campground', 'paid', 'established', -119.575, 37.725),
  point('ridb:2', 'Blank Length Campground', 'paid', 'established', -119.574, 37.7255),
  point('ridb:3', 'Mixed Lengths Campground', 'paid', 'established', -119.5735, 37.7258),
  point('osm:node:2', 'Mapped Dispersed Site', 'free', 'dispersed', -119.573, 37.726)
];
const rigSearch = indexOf(rigCamps, [{v: [cls(2, 40), cls(5, 20)]}, {v: [cls(3, 0)]}, {v: [cls(4, 20), cls(3, 0)]}]);
const rigProfile = (lengthMm, category = 'all', unit = 'ft', hookups = []) => ({format: 'kamptrail-rig-profile', schemaVersion: 2, id: '50c56c9d-7bbc-4d5e-8d4b-84049e903313', name: 'Test rig',
  createdAt: '2026-10-30T12:00:00.000Z', updatedAt: '2026-10-30T12:00:00.000Z', displayUnits: {length: unit, weight: 'lb'},
  rig: {category, travelLengthMm: null, campsiteFitLengthMm: lengthMm, heightMm: null, widthMm: null, weightKg: null},
  campsite: {cost: 'all', type: 'all', amenities: [], hookups, includeUnknownLength: false}});
const saveRig = (page, profile) => page.addInitScript(value => localStorage.setItem('kt_rig_profile_v1', JSON.stringify(value)), profile);
const unknownText = 'No documented length or hookups for this search.', noDetails = 'No campsite details from Recreation.gov.';
const leftOut = '3 more here have unknown or disputed evidence for this rig.';

test('with no rig length saved or filtered, Trail-first discovery shows no rig control and lists every camp', async ({page, context}) => {
  const {toggle} = await openFixture(page, context, false, rigCamps, rigSearch);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveCount(4);
  await expect(panel.locator('.kt-trail-area-rig-box')).toBeHidden();
  await expect(panel.locator('.kt-trail-area-fit')).toHaveCount(0);
  await expect(panel.locator('.kt-trail-area-rig-tip')).toBeHidden();
});

test('a saved rig length filters Trail-first camps by default, counts the undocumented ones and labels them when included', async ({page, context}) => {
  await saveRig(page, rigProfile(9144));
  const {toggle} = await openFixture(page, context, false, rigCamps, rigSearch);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  const names = panel.locator('.kt-trail-area-camp-name'), fit = panel.locator('.kt-trail-area-rig'), unknown = panel.locator('.kt-trail-area-rig-unknown');
  // On by default because a length is saved. Only the campground whose own sites list 30 ft or more stays.
  await expect(panel.getByLabel('Fit my rig (30 ft site length)')).toBeChecked();
  await expect(names).toHaveText(['Long Sites Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more.']);
  await expect(panel.locator('.kt-trail-camp-status')).toHaveText('Campgrounds within 5 mi: 1');
  await expect(unknown).not.toBeChecked();
  const tip = panel.locator('.kt-trail-area-rig-tip');
  await expect(tip.locator('p')).toHaveText(leftOut);
  // Including them shows them labeled. An undocumented length is never shown as a fit, and a campground
  // with shorter documented sites is not described as having no documented length.
  await tip.getByRole('button', {name: 'Include them, labeled'}).click();
  await expect(names).toHaveText(['Long Sites Campground', 'Blank Length Campground', 'Mixed Lengths Campground', 'Mapped Dispersed Site']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more.', unknownText, unknownText, noDetails]);
  await expect(unknown).toBeChecked();
  await expect(tip).toBeHidden();
  // The long sentence takes its own line and wraps inside the row.
  const long = panel.locator('.kt-trail-area-fit').nth(2);
  expect(await long.evaluate(el => { const style = getComputedStyle(el); return [style.flexGrow, style.flexShrink, style.flexBasis, style.minWidth, style.overflowWrap]; })).toEqual(['1', '1', '100%', '0px', 'anywhere']);
  expect(await long.evaluate(el => { const row = el.closest('li'), a = el.getBoundingClientRect(), b = row.getBoundingClientRect(); return a.left >= b.left - 1 && a.right <= b.right + 1 && row.scrollWidth <= row.clientWidth; })).toBe(true);
  // The fee and type selectors still apply.
  await panel.locator('.kt-trail-area-type').selectOption('dispersed');
  await expect(names).toHaveText(['Mapped Dispersed Site']);
  await panel.locator('.kt-trail-area-type').selectOption('all');
  // Turning rig fit off returns the plain list with no fit wording.
  await fit.uncheck();
  await expect(names).toHaveCount(4);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveCount(0);
  await expect(unknown).toBeHidden();
  // A longer length set in Filters takes over without reopening the panel, and switches rig fit back on.
  await page.evaluate(() => KampTrailFilters.applyProfile({...KampTrailRigProfile.getProfile(), rig: {...KampTrailRigProfile.getProfile().rig, campsiteFitLengthMm: 13716}}));
  await expect(panel.getByLabel('Fit my rig (45 ft site length)')).toBeChecked();
  await expect(names).toHaveCount(0);
  await expect(panel.locator('.kt-trail-camp-status')).toHaveText('No matching campgrounds within 5 mi.');
  await expect(tip.locator('p')).toHaveText(leftOut);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

// Independent review of 2.60.0, four findings.
test('a profile length saved in whole feet matches a site listed at exactly that length', async ({page, context}) => {
  // 22 ft is stored as 6,706 mm, which is 22.0013 ft. Compared in feet it missed an exact 22 ft site.
  const exact = [point('ridb:22', 'Exact Length Campground', 'paid', 'established', -119.575, 37.725),
    point('ridb:21', 'One Foot Short Campground', 'paid', 'established', -119.574, 37.7255)];
  await saveRig(page, rigProfile(6706));
  const {toggle} = await openFixture(page, context, false, exact, indexOf(exact, [{v: [cls(1, 22)]}, {v: [cls(6, 21)]}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.getByLabel('Fit my rig (22 ft site length)')).toBeChecked();
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Exact Length Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['1 site lists 22 ft or more.']);
  await expect(panel.locator('.kt-trail-area-rig-tip')).toBeHidden();
});

test('a fifth wheel is matched on its own listed limit, and campgrounds that list the length only for other equipment are named apart', async ({page, context}) => {
  const typed = [point('ridb:1', 'Trailer Sites Campground', 'paid', 'established', -119.575, 37.725),
    point('ridb:2', 'Fifth Wheel Campground', 'paid', 'established', -119.574, 37.7255),
    point('osm:node:9', 'Trailer Tagged Campground', 'paid', 'established', -119.5735, 37.7258)];
  await saveRig(page, rigProfile(9144, 'fifth_wheel'));
  const {toggle} = await openFixture(page, context, false, typed, indexOf(typed, [{v: [cls(2, 0, 0, [-1, 40, -1, -1, -1, -1, -1])]}, {v: [cls(3, 0, 0, [-1, 40, 38, -1, -1, -1, -1])]}, {r: ['trailer']}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  const names = panel.locator('.kt-trail-area-camp-name');
  await expect(panel.getByLabel('Fit my rig (Fifth wheel, 30 ft site length)')).toBeChecked();
  await expect(names).toHaveText(['Fifth Wheel Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['3 sites list 30 ft or more for a fifth wheel.']);
  await expect(panel.locator('.kt-trail-area-rig-tip p')).toHaveText('1 more here has unknown or disputed evidence for this rig. 1 other campground lists 30 ft for other equipment. Fifth wheel limits unknown.');
  // Including unknowns never lists the other-equipment campground as a match, and never claims a fit for the tagged one.
  await panel.locator('.kt-trail-area-rig-unknown').check();
  await expect(names).toHaveText(['Fifth Wheel Campground', 'Trailer Tagged Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['3 sites list 30 ft or more for a fifth wheel.', noDetails]);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('changing the rig profile display unit redraws the rig label and every result row', async ({page, context}) => {
  await saveRig(page, rigProfile(9144));
  const {toggle} = await openFixture(page, context, false, rigCamps, rigSearch);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await panel.locator('.kt-trail-area-rig-tip').getByRole('button', {name: 'Include them, labeled'}).click();
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more.', unknownText, unknownText, noDetails]);
  // Same length, shown in metres. The visitor's own choices on the panel stay as they were.
  await page.getByRole('button', {name: 'My rig', exact: true}).click();
  await page.locator('#kt-rig-length-unit').selectOption('m');
  await page.getByRole('button', {name: 'Save profile', exact: true}).click();
  await expect(page.locator('#kt-rig-status')).toContainText('Saved on this device');
  await page.getByRole('button', {name: 'Close rig profile', exact: true}).click();
  expect(await page.evaluate(() => KampTrailRigProfile.getProfile().rig.campsiteFitLengthMm)).toBe(9144);
  await expect(panel.getByLabel('Fit my rig (9.144 m site length)')).toBeChecked();
  await expect(panel.locator('.kt-trail-area-rig-unknown')).toBeChecked();
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 9.144 m or more.', unknownText, unknownText, noDetails]);
  await expect(panel).not.toContainText('30 ft');
});

// Independent review of 2.60.0, round 2.
test('with a required hookup, the fit wording counts only sites reporting that hookup (Hellgate Campground)', async ({page, context}) => {
  // Hellgate's two electric sites list no length. Its shorter sites have no hookups and are not the reason.
  const sigs = [[0,0,1],[0,1,2],[20,0,3],[25,0,3],[28,0,1],[30,0,6],[32,0,5],[33,0,3],[35,0,8],[37,0,2],[38,0,1],[40,0,11],[41,0,1],[45,0,2],[46,0,1],[47,0,1],[49,0,1],[50,0,3],[55,0,2],[60,0,3],[80,0,2],[85,0,3],[95,0,1],[100,0,1],[104,0,1],[110,0,1],[115,0,1],[120,0,1]].map(([len, bits, n]) => cls(n, len, bits & 1 ? 30 : 0));
  const camp = [point('ridb:249999', 'Hellgate Campground', 'unknown', 'established', -119.575, 37.725),
    point('ridb:5', 'Powered Sites Campground', 'paid', 'established', -119.574, 37.7255)];
  await saveRig(page, rigProfile(9144, 'all', 'ft', ['electric']));
  const {toggle} = await openFixture(page, context, false, camp, indexOf(camp, [{v: sigs}, {v: [cls(4, 35, 30), cls(2, 20, 30), cls(9, 45, -1)]}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-rig-also')).toHaveText('Also required from your rig settings: Electric.');
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Powered Sites Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['4 sites list 30 ft or more with electric, on the same site. Electric amperage is not listed.'.replace(' Electric amperage is not listed.', '')]);
  await expect(panel.locator('.kt-trail-area-rig-tip p')).toHaveText('1 more here has unknown or disputed evidence for this rig.');
  await panel.locator('.kt-trail-area-rig-unknown').check();
  // Documented fits come first.
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Powered Sites Campground', 'Hellgate Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['4 sites list 30 ft or more with electric, on the same site.', unknownText]);
});

test('the smallest rig length Filters accepts does not turn listings with no documented length into fits', async ({page, context}) => {
  const {toggle} = await openFixture(page, context, false, rigCamps, rigSearch);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveCount(4);
  await page.locator('#filters').click();
  await page.locator('#f-length').fill('0.001');
  await page.locator('#f-length').press('Tab');
  expect(await page.evaluate(() => KampTrailFilters.getFilters().rigLength)).toBe(0.001);
  await expect(panel.getByLabel('Fit my rig (0.001 ft site length)')).toBeChecked();
  // Only campgrounds with a listed site length remain. The two without one are counted, not shown as fits.
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Long Sites Campground', 'Mixed Lengths Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['7 sites list 0.001 ft or more.', '4 sites list 0.001 ft or more.']);
  await expect(panel.locator('.kt-trail-area-rig-tip p')).toHaveText('2 more here have unknown or disputed evidence for this rig.');
});

// 2.60.2 independent review: no drive time to a campsite BLM describes as reached by river or on foot.
test('Trail-first discovery offers no drive time to a river-access campsite and names four-wheel drive where BLM does', async ({page, context}) => {
  const access = [point('blm-site:00000001-0000-4000-8000-000000000000', 'River Camp', 'free', 'dispersed', -119.575, 37.725),
    point('blm-site:00000002-0000-4000-8000-000000000000', 'Rough Road Camp', 'free', 'dispersed', -119.574, 37.7255),
    point('osm:node:2', 'Mapped Dispersed Site', 'free', 'dispersed', -119.573, 37.726)];
  const {toggle} = await openFixture(page, context, false, access, indexOf(access, [{x: ['river']}, {x: ['four_wheel_drive']}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  const rows = panel.locator('.kt-trail-area-camps li');
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['River Camp', 'Rough Road Camp', 'Mapped Dispersed Site']);
  await expect(rows.nth(0).locator('.kt-trail-area-drive')).toHaveText('BLM describes arrival by river or on foot. No drive time is offered. Open the listing for BLM’s wording.');
  await expect(rows.nth(1)).toContainText('BLM names four-wheel drive for this site.');
  await expect(rows.nth(2)).not.toContainText('BLM');
  // The river-access site is not counted, sent or timed.
  const tables = [];
  await tableRoute(page, tables);
  await panel.getByRole('button', {name: 'Check drive times for 2 campgrounds'}).click();
  await expect(rows.nth(2).locator('.kt-trail-area-drive')).toContainText('25 min');
  expect(tables).toHaveLength(1);
  expect(tables[0].destinations).not.toContainEqual([-119.575, 37.725]);
  await expect(rows.nth(0).locator('.kt-trail-area-drive')).toHaveText('BLM describes arrival by river or on foot. No drive time is offered. Open the listing for BLM’s wording.');
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
