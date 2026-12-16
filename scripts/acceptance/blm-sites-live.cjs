/* Read-only acceptance for the BLM primitive campsites in the deployed catalogue.
   The road router is intercepted in the browser: this script never asks the routing service for a route. */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const {version} = require('../../package.json');
const {openArea, toggleLayer} = require('./trail-areas-live.cjs');

const root = path.resolve(__dirname, '../..');
const origin = process.env.KT_ORIGIN || 'https://kamptrail.com';
const expectSha = process.env.KT_EXPECT_SHA || '';
// The commit whose published index every earlier listing must still match, byte for byte.
const baseline = process.env.KT_BASELINE || '';
const out = path.resolve(root, process.env.KT_OUT || `docs/acceptance/blm-sites-${version}-live.json`);
const sizes = [{name: 'desktop', width: 1728, height: 1000, touch: false}, {name: 'phone', width: 390, height: 844, touch: true}];
const GUNNISON = [-106.943, 38.465];
const HARTMAN_8 = 'blm-site:fadba210-33dd-4727-a096-85ee809999e2', HARTMAN_9 = 'blm-site:b1e7ffce-ed77-437d-af7d-f2dd2dd1046e';
const DOLORES_6 = 'blm-site:06fca027-ee72-462a-988d-c01818643738', BUCKHORN_20 = 'blm-site:b605bafe-8c7c-4007-8d9a-cb9680a5b918';
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

async function catalogue() {
  const text = await (await fetch(origin + '/data/campsites/search-index.json?t=' + Date.now())).text();
  const live = JSON.parse(text), local = await fs.readFile(path.join(root, 'data/campsites/search-index.json'), 'utf8');
  const points = live.sites.filter(site => site.id.startsWith('blm-site:'));
  const result = {sha256: sha256(text), matches_repository: sha256(text) === sha256(local), listings: live.sites.length, blm_points: points.length,
    blm_aliases: live.sites.filter(site => site.legacy_ids.some(id => id.startsWith('blm-site:'))).length,
    fee: Object.fromEntries(['free', 'paid'].map(fee => [fee, points.filter(site => site.m.f === fee).length])),
    not_dispersed: points.filter(site => site.m.t !== 'dispersed').length, with_access_wording: points.filter(site => site.m.x).length};
  assert.ok(result.matches_repository, 'The live index differs from the repository index');
  assert.equal(result.blm_aliases, 0);
  assert.equal(result.not_dispersed, 0);
  assert.equal(new Set(points.map(site => site.id)).size, points.length);
  const held = new Set(JSON.parse(await fs.readFile(path.join(root, 'data/sources/agency-quarantine.json'), 'utf8')).records.map(row => row.id));
  const captured = JSON.parse(await fs.readFile(path.join(root, 'data/sources/blm-sites.json'), 'utf8')).features;
  assert.deepEqual(points.map(site => site.id).sort(), captured.map(f => f.properties.id).filter(id => !held.has(id)).sort());
  result.captured = captured.length; result.held = captured.filter(f => held.has(f.properties.id)).length;
  if (baseline) {
    const before = JSON.parse(execFileSync('git', ['show', `${baseline}:data/campsites/search-index.json`], {cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024}));
    const now = new Map(live.sites.map(site => [site.id, JSON.stringify(site)]));
    result.earlier = {baseline, listings: before.sites.length, missing: 0, changed: 0};
    for (const site of before.sites) { if (!now.has(site.id)) result.earlier.missing++; else if (now.get(site.id) !== JSON.stringify(site)) result.earlier.changed++; }
    assert.deepEqual([result.earlier.missing, result.earlier.changed], [0, 0]);
    assert.equal(live.sites.length, before.sites.length + points.length);
  }
  return {result, live};
}

async function context(browser, size) {
  const ctx = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block'});
  const page = await ctx.newPage(), errors = [], routed = [];
  page.on('pageerror', error => errors.push(error.message));
  // Every routing request is answered here with a straight line, and counted.
  await page.route('**/api/route.php', async request => {
    const points = request.request().postDataJSON().points; routed.push(points);
    await request.fulfill({contentType: 'application/json', body: JSON.stringify({ok: true, route: {distance: 1000, duration: 120, calculated_at: new Date().toISOString(),
      geometry: {type: 'LineString', coordinates: points}, legs: points.slice(1).map(() => ({distance: 1000 / (points.length - 1), duration: 120 / (points.length - 1)})), leg_ends: points.slice(1).map((_, i) => i + 1)}})});
  });
  return {ctx, page, errors, routed, act: locator => size.touch ? locator.tap() : locator.click()};
}
async function listing(page, id) {
  await page.goto(origin + '/#site=' + id, {waitUntil: 'load'});
  const popup = page.locator('.leaflet-popup .kt-site-popup');
  await popup.waitFor({timeout: 90000});
  await page.waitForFunction(() => !map._panAnim?._inProgress);
  const link = popup.locator('[data-kt-routing]');
  return {popup, text: (await popup.innerText()).split('\n').map(line => line.trim()).filter(Boolean), routing: await link.getAttribute('data-kt-routing'), href: await link.getAttribute('href'), label: (await link.innerText()).trim(),
    overflow: await popup.evaluate(el => el.scrollWidth > el.clientWidth)};
}

async function run(browser, size, live) {
  const row = {size: size.name, viewport: [size.width, size.height]};
  let s = await context(browser, size);

  // Hartman Rocks: one numbered site, read in its popup.
  let shown = await listing(s.page, HARTMAN_8);
  row.version = await s.page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  assert.equal(row.version, version);
  row.hartman = {lines: shown.text.slice(0, 6), routing: shown.routing, label: shown.label, overflow: shown.overflow};
  assert.equal(shown.text[0], 'Hartman Dispersed Campsite 8');
  assert.ok(shown.text.includes('Cost: Free (source reported)') && shown.text.includes('Type: dispersed'));
  assert.ok(shown.text.some(line => /^Bureau of Land Management, imported \d{4}-\d{2}-\d{2}: “Campsite - Primitive - Non Reservable - No Fee”$/.test(line)));
  assert.ok(shown.text.some(line => line.includes('BLM description') && line.includes('“Dispersed camping”')));
  assert.deepEqual([shown.routing, shown.label, shown.overflow], ['directions', 'Directions', false]);
  assert.ok(shown.href.startsWith('https://www.google.com/maps/dir/?api=1&destination=38.493033,-106.981828'));

  // Gunnison coverage, through the app's own Trail-first lookup against the live index.
  // The lookup module loads with the Trail-first layer. Load the deployed file itself for this check.
  if (!await s.page.evaluate(() => !!window.KampTrailAreaCamps)) await s.page.addScriptTag({url: origin + '/trail-area-camps.js'});
  row.gunnison = await s.page.evaluate(async center => {
    const points = (await KampTrailAreaCamps.nearby(center, 25, {type: 'dispersed'})).filter(site => site.id.startsWith('blm-site:'));
    const strict = await KampTrailAreaCamps.nearby(center, 25, {type: 'dispersed', rigLength: 25});
    const included = await KampTrailAreaCamps.nearby(center, 25, {type: 'dispersed', rigLength: 25, rigIncludeUnknown: true});
    return {blm_points: points.length, free: points.filter(site => site.cost === 'free').length, hartman: points.filter(site => /^Hartman Dispersed Campsite \d+$/.test(site.name)).length,
      separate_points: new Set(points.map(site => site.lng + ',' + site.lat)).size,
      rig_fit: {strict_blm: strict.filter(site => site.id.startsWith('blm-site:')).length, undocumented: strict.undocumented,
        included_blm: included.filter(site => site.id.startsWith('blm-site:')).length, included_called_fit: included.filter(site => site.id.startsWith('blm-site:') && site.fitSites > 0).length}};
  }, GUNNISON);
  const miles = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 2 * 3958.7613 * Math.asin(Math.sqrt(h)); };
  const expected = live.sites.filter(site => site.id.startsWith('blm-site:') && miles(GUNNISON, [site.lng, site.lat]) <= 25);
  assert.equal(row.gunnison.blm_points, expected.length);
  assert.ok(row.gunnison.blm_points >= 60 && row.gunnison.hartman >= 35, 'Plan acceptance: at least 60 points and 35 Hartman sites');
  assert.equal(row.gunnison.free, row.gunnison.blm_points);
  assert.equal(row.gunnison.separate_points, row.gunnison.blm_points);
  // Rig fit: no site length in the layer, so none is a fit. They are counted, then labeled when included.
  assert.deepEqual([row.gunnison.rig_fit.strict_blm, row.gunnison.rig_fit.included_blm, row.gunnison.rig_fit.included_called_fit], [0, row.gunnison.blm_points, 0]);
  assert.ok(row.gunnison.rig_fit.undocumented >= row.gunnison.blm_points);
  assert.deepEqual(s.errors, []);
  await s.ctx.close();

  // The same coverage in the Trail-first panel at Hartman Rocks, with the real USGS trail service.
  s = await context(browser, size);
  const toggle = await openArea(s.page, origin + '/', {lat: 38.4925, lng: -106.9805, zoom: 13});
  await s.page.waitForFunction(() => window.map && window.KampTrailLayers?.closableLegend, null, {timeout: 60000});
  await toggleLayer(s.page, toggle, size.touch);
  const panel = s.page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').first().waitFor({timeout: 90000});
  const cell = panel.locator('.kt-trail-area-choice').first();
  await cell.scrollIntoViewIfNeeded(); await s.act(cell);
  await panel.locator('.kt-trail-area-type').selectOption('dispersed');
  await s.page.waitForFunction(() => /Campgrounds within|No matching campgrounds/.test(document.querySelector('.kt-trail-camp-status')?.textContent || ''), null, {timeout: 60000});
  const more = panel.locator('.kt-trail-area-more');
  for (let i = 0; i < 20 && await more.isVisible(); i++) { await more.scrollIntoViewIfNeeded(); await s.act(more); }
  const names = await panel.locator('.kt-trail-area-camp-name').allInnerTexts();
  row.trail_first = {status: await panel.locator('.kt-trail-camp-status').innerText(), hartman_rows: names.filter(name => /^Hartman Dispersed Campsite \d+$/.test(name)).length, rows: names.length,
    overflow: await panel.evaluate(el => el.scrollWidth > el.clientWidth)};
  assert.ok(row.trail_first.hartman_rows >= 20, 'Hartman sites listed in the panel: ' + row.trail_first.hartman_rows);
  assert.equal(new Set(names.filter(name => /^Hartman Dispersed Campsite \d+$/.test(name))).size, row.trail_first.hartman_rows);
  assert.equal(row.trail_first.overflow, false);
  assert.deepEqual(s.errors, []);
  await s.ctx.close();

  // Restricted routing: a river-access site and a four-wheel-drive site.
  s = await context(browser, size);
  shown = await listing(s.page, DOLORES_6);
  row.river = {lines: shown.text.slice(0, 3), routing: shown.routing, label: shown.label, href: shown.href, overflow: shown.overflow};
  assert.equal(shown.text[0], 'Dolores River Camp 6');
  assert.ok(/^Access, in BLM’s words: “.*River Access Only.*” \(Bureau of Land Management, imported \d{4}-\d{2}-\d{2}\)$/.test(shown.text[1]), shown.text[1]);
  assert.deepEqual([shown.routing, shown.label, shown.overflow], ['map_point', 'Map point (no driving route)', false]);
  assert.ok(shown.href.startsWith('https://www.google.com/maps/search/?api=1&query=38.48118,-108.880527'));
  assert.ok(!(await shown.popup.innerHTML()).includes('maps/dir/') && !shown.text.join(' ').includes('Access not verified'));
  // The access wording sits above the action buttons.
  assert.ok(await shown.popup.evaluate(el => el.querySelector('.kt-access-restriction').getBoundingClientRect().top < el.querySelector('.kt-popup-actions').getBoundingClientRect().top));
  // Save with the popup's own Save stop button. The popup can redraw as late lookups arrive, so wait for it to rest first.
  const saveStop = async (popup, count) => {
    await s.page.waitForTimeout(1500);
    for (let attempt = 0; attempt < 3; attempt++) {
      await s.act(popup.locator('[data-kt-action="trip"]'));
      try { await s.page.waitForFunction(n => KampTrailTrip.getStops().length === n, count, {timeout: 6000}); return; } catch {}
    }
    throw new Error('Save stop did not add stop ' + count);
  };
  await saveStop(shown.popup, 1);
  for (const id of [HARTMAN_8, HARTMAN_9]) {
    await s.page.evaluate(() => { document.querySelector('#kt-trip-close')?.click(); map.closePopup(); });
    await s.page.waitForFunction(() => !document.querySelector('.leaflet-popup'));
    const next = await listing(s.page, id);
    await saveStop(next.popup, id === HARTMAN_8 ? 2 : 3);
  }
  const drawer = s.page.locator('#kt-trip-drawer');
  if (!await drawer.isVisible()) await s.act(s.page.getByRole('button', {name: /^Saved stops \(\d+\)$/}));
  await drawer.waitFor();
  const status = s.page.locator('#kt-trip-route-status');
  row.restricted_trip = {status: await status.innerText()};
  assert.ok(/^No driving route was made\. BLM describes arrival by river or on foot at: Dolores River Camp 6\./.test(row.restricted_trip.status), row.restricted_trip.status);
  const press = name => s.act(s.page.getByRole('button', {name, exact: true}));
  await press('Calculate road route');
  await press('Directions for the whole trip');
  await s.page.waitForTimeout(1500);
  row.restricted_trip.router_requests = s.routed.length;
  row.restricted_trip.whole_trip_links = await s.page.locator('#kt-trip-legs a').count();
  row.restricted_trip.route_lines = await s.page.locator('path.kt-road-route').count();
  row.restricted_trip.stops = await s.page.evaluate(() => KampTrailTrip.getStops().map(stop => stop.feature.properties.name));
  assert.deepEqual([row.restricted_trip.router_requests, row.restricted_trip.whole_trip_links, row.restricted_trip.route_lines], [0, 0, 0]);
  assert.deepEqual(row.restricted_trip.stops, ['Dolores River Camp 6', 'Hartman Dispersed Campsite 8', 'Hartman Dispersed Campsite 9']);
  // The visitor removes the restricted stop. The two Hartman sites route.
  const remove = s.page.getByRole('button', {name: 'Remove Dolores River Camp 6', exact: true});
  await remove.scrollIntoViewIfNeeded(); await s.act(remove);
  await press('Calculate road route');
  await s.page.waitForFunction(() => /driving/.test(document.querySelector('#kt-trip-summary')?.textContent || ''), null, {timeout: 30000});
  await press('Directions for the whole trip');
  row.after_removal = {router_requests: s.routed.length, sent: s.routed.at(-1), whole_trip_links: await s.page.locator('#kt-trip-legs a').count(), route_lines: await s.page.locator('path.kt-road-route').count()};
  assert.deepEqual(s.routed, [[[-106.981828, 38.493033], [-106.982076, 38.492584]]]);
  assert.deepEqual([row.after_removal.whole_trip_links, row.after_removal.route_lines], [1, 1]);
  assert.ok(!JSON.stringify(s.routed).includes('-108.880527'));
  assert.deepEqual(s.errors, []);
  await s.ctx.close();

  s = await context(browser, size);
  shown = await listing(s.page, BUCKHORN_20);
  row.four_wheel_drive = {lines: shown.text.slice(0, 3), routing: shown.routing, label: shown.label, overflow: shown.overflow};
  assert.ok(/^Access, in BLM’s words: “.*4X4 is highly recommended.*”/.test(shown.text[1]), shown.text[1]);
  assert.deepEqual([shown.routing, shown.label, shown.overflow], ['directions_four_wheel_drive', 'Directions (BLM names 4WD)', false]);
  assert.deepEqual(s.errors, []);
  row.pageErrors = s.errors;
  await s.ctx.close();
  return row;
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const result = {origin, checkedAt: new Date().toISOString(), router: 'intercepted in the browser; no request reached the routing service', runs: []};
  try {
    const page = await browser.newPage();
    try { result.release = JSON.parse(await (await page.goto(origin + '/release.json?t=' + Date.now())).text()); } catch { result.release = null; }
    await page.close();
    if (expectSha) assert.equal(result.release?.source_commit, expectSha);
    const {result: integrity, live} = await catalogue();
    result.catalogue = integrity;
    for (const size of sizes) result.runs.push(await run(browser, size, live));
  } finally {
    await browser.close();
    await fs.mkdir(path.dirname(out), {recursive: true});
    await fs.writeFile(out, JSON.stringify(result, null, 2) + '\n');
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
