// Gate 10: browser regression evidence only. No live routers, device-transfer or native Share claims.
const {test, expect} = require('@playwright/test');
const Stay = require('../../plan-stay.js');
const hikes = require('../../data/hikes/hikes.json');
const ledger = require('../../data/campsites/destinations.json');
const {serveTahoe} = require('./helpers/frozen-tahoe.js');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
test.setTimeout(90000);

async function intercept(context, fallback = false) {
  const tables = [], routes = [];
  await context.route(/^https:\/\//, r => r.fulfill({contentType: 'image/png', body: pixel}));
  await context.route(/\/api\/(drive-times|route)\.php(?:\?.*)?$/, r => {
    const body = r.request().postDataJSON(), calculated_at = new Date().toISOString();
    if (r.request().url().includes('/drive-times.php')) {
      tables.push(body);
      if (fallback) return r.fulfill({status: 501, json: {ok: false, table_unavailable: true}});
      return r.fulfill({json: {ok: true, calculated_at, origin_gap_m: 12,
        results: body.destinations.map(() => ({duration: 900, distance: 12000, destination_gap_m: 20}))}});
    }
    routes.push(body.points);
    return r.fulfill({json: {ok: true, route: {calculated_at, distance: 7000, duration: 700,
      geometry: {type: 'LineString', coordinates: body.points}, legs: [{distance: 7000, duration: 700}],
      leg_ends: [1], waypoint_gaps_m: [12, 30]}}});
  });
  return {tables, routes};
}

test('restricted records, aliases and saved pins agree across directions, itinerary and mixed fallback', async ({page, context}) => {
  const calls = await intercept(context, true);
  await page.goto('/', {waitUntil: 'domcontentloaded'});
  await page.evaluate(() => window.KampTrailMapLoader?.start());
  await page.waitForFunction(() => window.KampTrailRoutes && window.KampTrailData && window.DataQuality);
  const result = await page.evaluate(async ledger => {
    await KampTrailData.ensureDestinations();
    const sites = new Map((await (await fetch('data/campsites/search-index.json')).json()).sites.map(s => [s.id, s]));
    const feature = (id, coordinates, extra) => ({properties: {id, name: id, ...extra}, geometry: {coordinates}});
    const a = feature('qa:start', [-105, 40]), b = feature('qa:end', [-104, 41]);
    const rows = [];
    for (const id of Object.keys(ledger.entries)) {
      const s = sites.get(id);
      rows.push([id, feature(id, [s.lng, s.lat])]);
    }
    for (const [alias, id] of Object.entries(ledger.aliases)) {
      // Move the alias away from the pin so a coordinate match cannot mask an ID failure.
      rows.push([id, feature(alias, [-100, 40])], [id, feature('qa:' + alias, [-101, 40], {legacy_ids: [alias]})]);
    }
    for (const {id, point} of ledger.pins) rows.push([id, feature('qa:pin:' + id, point)]);
    const blocked = rows.map(([, f]) => f);
    const only = await KampTrailRoutes.driveTimes(a, blocked);
    const mixed = await KampTrailRoutes.driveTimes(a, [b, ...blocked]);
    const failures = [];
    rows.forEach(([id, f], i) => {
      const [lng, lat] = f.geometry.coordinates, entry = ledger.entries[id];
      const action = DataQuality.routingAction(f.properties, lat, lng);
      const trip = DataQuality.routeEligibility([a, f, b]);
      const decisions = [action.destination, trip.blocked[0], only.results[i], mixed.results[i + 1]];
      if (trip.ok || trip.blocked.length !== 1 || /\/dir\/|destination=/.test(action.href) ||
          decisions.some(d => d?.state !== entry.state || d.reason !== entry.reason) ||
          decisions.slice(2).some(d => d.status !== 'withheld' || d.duration !== null)) failures.push(f.properties.id);
    });
    return {generation: DataQuality.destinationGeneration(), failures, count: rows.length,
      allowed: mixed.results[0].status, link: DataQuality.routingAction(b.properties, 41, -104).href};
  }, ledger);
  expect(result.generation).toBe(ledger.generation);
  expect(result.count).toBeGreaterThan(Object.keys(ledger.entries).length);
  expect(result.failures).toEqual([]);
  expect(result.allowed).toBe('ok');
  expect(result.link).toContain('/maps/dir/');
  expect(calls.tables).toEqual([{origin: [-105, 40], destinations: [[-104, 41]], direction: 'from'}]);
  expect(calls.routes).toEqual([[[-105, 40], [-104, 41]]]);
});

test('after a refresh moves the pinned listings, imported GPX stops and dropped pins at the old and new points get no directions', async ({page, context}) => {
  await intercept(context);
  const {build} = require('../../scripts/build-destinations.js');
  const index = structuredClone(require('../../data/campsites/search-index.json')), reviewed = require('../../docs/destinations/ledger.json');
  const ids = [...new Set(ledger.pins.map(pin => pin.id))], points = ledger.pins.map(pin => pin.point);
  for (const row of index.sites) if (ids.includes(row.id)) { row.lat = +(row.lat + 0.0001).toFixed(7); points.push([row.lng, row.lat]); }
  expect(points.length).toBeGreaterThanOrEqual(2 * ids.length);
  const {file} = build(reviewed, index, {previous: ledger, history: require('../../data/sources/destination-pins.json')});
  await context.route('**/data/campsites/destinations.json', r => r.fulfill({json: file}));
  await page.goto('/', {waitUntil: 'domcontentloaded'});
  await page.evaluate(() => window.KampTrailMapLoader?.start());
  await page.waitForFunction(() => window.KampTrailTrip && window.KampTrailData && window.DataQuality);
  await page.evaluate(() => KampTrailData.ensureDestinations());
  expect(await page.evaluate(() => DataQuality.destinationGeneration())).toBe(file.generation);
  const open = [-111.6, 41.7], wpt = ([lng, lat], name) => '<wpt lat="' + lat + '" lon="' + lng + '"><name>' + name + '</name></wpt>';
  const gpx = '<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1" version="1.1">' + points.map((p, i) => wpt(p, 'Blocked ' + i)).join('') + wpt(open, 'Open') + '</gpx>';
  await page.locator('#kt-trip-file').setInputFiles({name: 'trip.gpx', mimeType: 'application/gpx+xml', buffer: Buffer.from(gpx)});
  await expect.poll(() => page.evaluate(() => KampTrailTrip.getStops().length)).toBe(points.length + 1);
  await page.evaluate(points => points.forEach(([lng, lat], i) => KampTrailTrip.addStop('spot:' + lat + ',' + lng, {type: 'Feature',
    geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id: 'spot:' + lat + ',' + lng, type: 'spot', name: 'Dropped ' + i}})), points);
  const stops = await page.evaluate(() => KampTrailTrip.getStops().map(({feature: f}) => { const [lng, lat] = f.geometry.coordinates;
    return {name: f.properties.name, directions: /\/dir\/|destination=/.test(DataQuality.routingAction(f.properties, lat, lng).href), drivable: DataQuality.drivable(f.properties, f.geometry.coordinates)}; }));
  expect(stops).toHaveLength(2 * points.length + 1);
  for (const stop of stops) expect(stop).toEqual({name: stop.name, directions: stop.name === 'Open', drivable: stop.name === 'Open'});
  const rows = page.locator('#kt-trip-list [role="listitem"]');
  await expect(rows).toHaveCount(stops.length);
  await expect(rows.locator('.kt-saved-actions a[href*="/dir/"]')).toHaveCount(1);
  await expect(rows.filter({has: page.getByRole('heading', {name: /Open$/})}).locator('.kt-saved-actions a[href*="/dir/"]')).toHaveCount(1);
  await page.getByRole('button', {name: 'Directions for the whole trip'}).click();
  await expect(page.getByRole('link', {name: 'Open route in Google Maps'})).toHaveCount(0);
  await expect(page.locator('body')).toContainText('No driving route was made. Your saved stops are unchanged.');
});

const FALLEN = 'ridb:232769', NEVADA = 'ridb:232768';
const VIK = 'arrival:ca-parks:vikingsholm-lot';
const MORAINE = 'arrival:usfs:fallen-leaf-moraine-parking';
const cases = [
  [null, false, 'unknown', 'Add your day vehicle length'],
  [17, false, 'within_limit', 'does not guarantee'],
  [18, false, 'within_limit', 'does not guarantee'],
  [20, false, 'exceeds', 'over the 18 ft length limit'],
  [17, true, 'prohibited', 'Trailers are not allowed']
];
for (const [lengthFt, towing, status, warning] of cases) {
  test('linked and saved Tahoe plan: ' + status + ', pickup ' + lengthFt + ' ft, towing ' + towing, async ({page, context}) => {
    const calls = await intercept(context);
    // These cases name two bases, so they read the frozen inventory that lists them.
    await serveTahoe(context);
    await page.clock.setFixedTime(new Date('2027-07-15T17:00:00Z'));
    // Change only the in-memory arrival fixture to isolate missing access from missing length.
    const fixture = structuredClone(hikes);
    fixture.arrivals[MORAINE] = {...fixture.arrivals[MORAINE], state: 'pending', point: null};
    await page.route('**/data/hikes/hikes.json', r => r.fulfill({json: fixture}));
    const day = {kind: 'pickup', lengthFt, towing};
    const hash = Stay.encode({region: 'south-lake-tahoe', rig: {type: 'fifth_wheel', lengthFt: 35, hookups: []},
      day, primary: FALLEN, backup: NEVADA, hikes: Object.keys(hikes.hikes)});
    await page.goto('/#' + hash, {waitUntil: 'domcontentloaded'});
    const d = page.locator('#kt-stay'), blocked = towing || lengthFt > 18;
    for (const view of ['linked', 'saved']) {
      if (view === 'saved') {
        await d.locator('[data-act="save"]').click();
        await expect(d.locator('#kt-stay-status')).toContainText('saved');
        await page.reload({waitUntil: 'domcontentloaded'});
        await page.locator('#kt-stay-open').click();
      }
      await expect(d.locator('.kt-stay-cell')).toHaveCount(10, {timeout: 60000});
      expect(await page.evaluate(() => KampTrailStay.plan().day)).toEqual(day);
      const vik = d.locator('[data-hike$="vikingsholm-trail"]');
      for (const id of [FALLEN, NEVADA]) {
        const cell = vik.locator('[data-campground="' + id + '"]');
        await expect(cell).toHaveAttribute('data-status', blocked ? 'blocked' : 'drive');
        await expect(cell.locator('.kt-stay-vehicle.kt-stay-' + status)).toContainText(warning);
      }
      await expect(d.locator('[data-hike$="moraine-trail"] [data-campground="' + NEVADA + '"]')).toHaveAttribute('data-status', 'pending');
      await expect(d.locator('[data-hike$="moraine-trail"] [data-campground="' + FALLEN + '"]')).toHaveAttribute('data-status', 'walk');
      await expect(d.locator('.kt-stay-cell[data-status="drive"]').last()).toContainText('min', {timeout: 20000});
      await expect(page).not.toHaveURL(/#stay=/);
    }
    const hits = id => {
      const [lat, lng] = hikes.arrivals[id].point;
      return calls.tables.flatMap(b => b.destinations).filter(([x, y]) => Math.abs(x - lng) < 2e-5 && Math.abs(y - lat) < 2e-5);
    };
    expect(calls.tables.slice(0, 2).map(b => b.destinations.length)).toEqual(blocked ? [3, 3] : [4, 4]);
    expect(hits(MORAINE)).toHaveLength(0);
    if (blocked) expect(hits(VIK)).toHaveLength(0);
    else expect(hits(VIK).length).toBeGreaterThanOrEqual(2);
    expect(calls.routes).toEqual([]);
  });
}

