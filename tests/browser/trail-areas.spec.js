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
  await expect(summary).toContainText('Different named trails in this search: 1');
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
  await expect(panel.locator('.kt-trail-area-heads')).toContainText('Trailheads listed in this cell: 2');
  const second = panel.locator('.kt-trail-area-nearby li').nth(1);
  await second.getByRole('button', {name: 'Check drive time'}).click();
  await expect(second.locator('.kt-trail-area-drive')).toContainText('To Valley Loop trailhead: 25 min drive. 30 min or less.');
  expect(routed).toHaveLength(1);
  expect(routed[0].points).toEqual([[-119.573, 37.726], [-119.572, 37.727]]);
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
  const routed = [];
  await page.route('**/api/route.php', route => {
    const {points} = route.request().postDataJSON();
    routed.push(points);
    return route.fulfill({json:{route:{
      calculated_at:new Date().toISOString(), distance:2600, duration:600,
      geometry:{type:'LineString', coordinates:points}, legs:[{distance:2600, duration:600}], leg_ends:[1]
    }}});
  });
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
  await camp.getByText('Check drive time').click();
  await expect(camp.locator('.kt-trail-area-drive')).toContainText('Ridge West');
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
  await camp.getByText('Check drive time').click();
  await expect(camp.locator('.kt-trail-area-drive')).toContainText('Valley East');
  expect(routed).toEqual([
    [[-119.573,37.726],[-119.590,37.710]],
    [[-119.573,37.726],[-119.572,37.727]]
  ]);
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await panel.getByText('All four cells').click();
  await expect(panel.locator('.kt-trail-area-nearby')).toBeHidden();
  await expect(panel.locator('.kt-trail-area-trails h3')).toContainText('searched area');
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

// Site signatures in the index are [length ft, hookup bits, site count]. Length 0 means none is listed.
const indexOf = (features, extra) => ({version: 1, filter_version: 1, sites: features.map((f, i) => ({id: f.properties.id, name: f.properties.name, legacy_ids: [], states: ['CA'],
  lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], m: {f: f.properties.fee_status, t: f.properties.type, ...(extra[i] || {})}}))});
const rigCamps = [
  point('ridb:1', 'Long Sites Campground', 'paid', 'established', -119.575, 37.725),
  point('ridb:2', 'Blank Length Campground', 'paid', 'established', -119.574, 37.7255),
  point('ridb:3', 'Mixed Lengths Campground', 'paid', 'established', -119.5735, 37.7258),
  point('osm:node:2', 'Mapped Dispersed Site', 'free', 'dispersed', -119.573, 37.726)
];
const rigSearch = indexOf(rigCamps, [{g: [[40, 0, 2], [20, 0, 5]]}, {g: [[0, 0, 3]]}, {g: [[20, 0, 4], [0, 0, 3]]}]);
const rigProfile = (lengthMm, category = 'all', unit = 'ft', hookups = []) => ({format: 'kamptrail-rig-profile', schemaVersion: 1, id: '50c56c9d-7bbc-4d5e-8d4b-84049e903313', name: 'Test rig',
  createdAt: '2026-10-30T12:00:00.000Z', updatedAt: '2026-10-30T12:00:00.000Z', displayUnits: {length: unit, weight: 'lb'},
  rig: {category, travelLengthMm: null, campsiteFitLengthMm: lengthMm, heightMm: null, widthMm: null, weightKg: null},
  campsite: {cost: 'all', type: 'all', amenities: [], hookups, includeUnknownLength: false}});
const saveRig = (page, profile) => page.addInitScript(value => localStorage.setItem('kt_rig_profile_v1', JSON.stringify(value)), profile);
const mixedText = 'No site lists 30 ft or more. Sites listing less: 4. Sites with no length listed: 3.';
const leftOut = '2 more here have no documented RV length. 1 more here lists only shorter sites and sites with no length.';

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
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more']);
  await expect(panel.locator('.kt-trail-camp-status')).toHaveText('Campgrounds within 5 mi: 1');
  await expect(unknown).not.toBeChecked();
  // No rig type is set, so the length-only option and its note are not offered.
  await expect(panel.locator('.kt-trail-area-rig-length-only')).toBeHidden();
  await expect(panel.locator('.kt-trail-area-rig-type-note')).toBeHidden();
  const tip = panel.locator('.kt-trail-area-rig-tip');
  await expect(tip.locator('p')).toHaveText(leftOut);
  // Including them shows them labeled. An undocumented length is never shown as a fit, and a campground
  // with shorter documented sites is not described as having no documented length.
  await tip.getByRole('button', {name: 'Include them, labeled'}).click();
  await expect(names).toHaveText(['Long Sites Campground', 'Blank Length Campground', 'Mixed Lengths Campground', 'Mapped Dispersed Site']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more', 'RV length not documented', mixedText, 'RV length not documented']);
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
  const {toggle} = await openFixture(page, context, false, exact, indexOf(exact, [{g: [[22, 0, 1]]}, {g: [[21, 0, 6]]}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.getByLabel('Fit my rig (22 ft site length)')).toBeChecked();
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Exact Length Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['1 site lists 22 ft or more']);
  await expect(panel.locator('.kt-trail-area-rig-tip')).toBeHidden();
});

test('rig type with a rig length explains why nothing matches and offers a length-only search that claims nothing about rig type', async ({page, context}) => {
  const typed = [point('ridb:1', 'Long Sites Campground', 'paid', 'established', -119.575, 37.725),
    point('osm:node:9', 'Trailer Tagged Campground', 'paid', 'established', -119.574, 37.7255)];
  await saveRig(page, rigProfile(9144, 'trailer'));
  const {toggle} = await openFixture(page, context, false, typed, indexOf(typed, [{g: [[40, 0, 2]]}, {r: ['trailer']}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  const names = panel.locator('.kt-trail-area-camp-name'), note = panel.locator('.kt-trail-area-rig-type-note'), only = panel.locator('.kt-trail-area-rig-length-only');
  await expect(names).toHaveCount(0);
  await expect(panel.locator('.kt-trail-area-rig-also')).toHaveText('Also required from your rig settings: Trailers and caravans.');
  await expect(note).toHaveText('Site lengths and rig types come from different sources, and no listing in this catalogue reports both. Length and rig type (Trailers and caravans) together cannot match a documented length. 1 listing here matches by site length alone.');
  // Optional and off until chosen.
  await expect(only).not.toBeChecked();
  await panel.getByLabel('Search by site length only').check();
  await expect(names).toHaveText(['Long Sites Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more']);
  await expect(note).toHaveText('Site length only. Rig type (Trailers and caravans) is not checked, and a listed site length does not show that this rig type is allowed. Confirm with the operator.');
  await expect(panel.locator('.kt-trail-area-rig-also')).toBeHidden();
  // Back to both: the trailer-tagged listing appears only when unknown lengths are included, labeled as no documented length.
  await only.uncheck();
  await panel.locator('.kt-trail-area-rig-unknown').check();
  await expect(names).toHaveText(['Trailer Tagged Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['RV length not documented']);
  // The length-only preview counts documented matches, so including unknown lengths does not change it.
  await expect(note).toContainText('1 listing here matches by site length alone.');
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('changing the rig profile display unit redraws the rig label and every result row', async ({page, context}) => {
  await saveRig(page, rigProfile(9144));
  const {toggle} = await openFixture(page, context, false, rigCamps, rigSearch);
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await panel.locator('.kt-trail-area-rig-tip').getByRole('button', {name: 'Include them, labeled'}).click();
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 30 ft or more', 'RV length not documented', mixedText, 'RV length not documented']);
  // Same length, shown in metres. The visitor's own choices on the panel stay as they were.
  await page.getByRole('button', {name: 'My rig', exact: true}).click();
  await page.locator('#kt-rig-length-unit').selectOption('m');
  await page.getByRole('button', {name: 'Save profile', exact: true}).click();
  await expect(page.locator('#kt-rig-status')).toContainText('Saved on this device');
  await page.getByRole('button', {name: 'Close rig profile', exact: true}).click();
  expect(await page.evaluate(() => KampTrailRigProfile.getProfile().rig.campsiteFitLengthMm)).toBe(9144);
  await expect(panel.getByLabel('Fit my rig (9.144 m site length)')).toBeChecked();
  await expect(panel.locator('.kt-trail-area-rig-unknown')).toBeChecked();
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['2 sites list 9.144 m or more', 'RV length not documented',
    'No site lists 9.144 m or more. Sites listing less: 4. Sites with no length listed: 3.', 'RV length not documented']);
  await expect(panel).not.toContainText('30 ft');
});

// Independent review of 2.60.0, round 2.
test('with a required hookup, the fit wording counts only sites reporting that hookup (Hellgate Campground)', async ({page, context}) => {
  // Hellgate's two electric sites list no length. Its shorter sites have no hookups and are not the reason.
  const sigs = [[0,0,1],[0,1,2],[20,0,3],[25,0,3],[28,0,1],[30,0,6],[32,0,5],[33,0,3],[35,0,8],[37,0,2],[38,0,1],[40,0,11],[41,0,1],[45,0,2],[46,0,1],[47,0,1],[49,0,1],[50,0,3],[55,0,2],[60,0,3],[80,0,2],[85,0,3],[95,0,1],[100,0,1],[104,0,1],[110,0,1],[115,0,1],[120,0,1]];
  const camp = [point('ridb:249999', 'Hellgate Campground', 'unknown', 'established', -119.575, 37.725),
    point('ridb:5', 'Powered Sites Campground', 'paid', 'established', -119.574, 37.7255)];
  await saveRig(page, rigProfile(9144, 'all', 'ft', ['electric']));
  const {toggle} = await openFixture(page, context, false, camp, indexOf(camp, [{g: sigs}, {g: [[35, 1, 4], [20, 1, 2], [45, 0, 9]]}]));
  await toggleLayer(page, toggle, false);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').filter({hasText: agency}).click();
  await expect(panel.locator('.kt-trail-area-rig-also')).toHaveText('Also required from your rig settings: Electric.');
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Powered Sites Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['4 sites with Electric list 30 ft or more']);
  await expect(panel.locator('.kt-trail-area-rig-tip p')).toHaveText('1 more here has no documented RV length.');
  await panel.locator('.kt-trail-area-rig-unknown').check();
  await expect(panel.locator('.kt-trail-area-camp-name')).toHaveText(['Hellgate Campground', 'Powered Sites Campground']);
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['No site with Electric lists a length. Sites with Electric and no length listed: 2.', '4 sites with Electric list 30 ft or more']);
  await expect(panel).not.toContainText('Sites listing less: 7');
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
  await expect(panel.locator('.kt-trail-area-fit')).toHaveText(['7 sites list 0.001 ft or more', '4 sites list 0.001 ft or more']);
  await expect(panel.locator('.kt-trail-area-rig-tip p')).toHaveText('2 more here have no documented RV length.');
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
  await expect(rows.nth(0).getByRole('button', {name: 'Check drive time'})).toHaveCount(0);
  await expect(rows.nth(0).locator('.kt-trail-area-drive')).toHaveText('BLM describes arrival by river or on foot. No drive time is offered. Open the listing for BLM’s wording.');
  await expect(rows.nth(1).getByRole('button', {name: 'Check drive time'})).toHaveCount(1);
  await expect(rows.nth(1)).toContainText('BLM names four-wheel drive for this site.');
  await expect(rows.nth(2).getByRole('button', {name: 'Check drive time'})).toHaveCount(1);
  await expect(rows.nth(2)).not.toContainText('BLM');
  expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});
