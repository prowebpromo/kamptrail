/* Read-only acceptance for the checked-out release against the real public sources. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const {version} = require('../../package.json');
const {toggleLayer} = require('./trail-areas-live.cjs');

const origin = process.env.KT_ORIGIN || 'https://kamptrail.com';
const expectSha = process.env.KT_EXPECT_SHA || '';
const out = path.resolve(__dirname, '../..', process.env.KT_OUT || `docs/acceptance/map-usability-${version}-live.json`);
const sizes = [{name: 'desktop', width: 1728, height: 1000, touch: false}, {name: 'phone', width: 390, height: 844, touch: true}];

// 2.66.3 (WO-08 L6): the popup and its Close button each lie wholly inside the map: left, top, right and bottom.
// Boxes are [left, top, right, bottom] in page pixels. A popup clipped on any side fails.
function boxesInside({map, popup, close}) {
  const valid = box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) && box[2] > box[0] && box[3] > box[1];
  if (![map, popup, close].every(valid)) return {ok: false, outside: ['unmeasured']};
  const outside = [];
  for (const [name, box] of [['popup', popup], ['close', close]]) {
    if (box[0] < map[0]) outside.push(name + ' left');
    if (box[1] < map[1]) outside.push(name + ' top');
    if (box[2] > map[2]) outside.push(name + ' right');
    if (box[3] > map[3]) outside.push(name + ' bottom');
  }
  return {ok: outside.length === 0, outside};
}

async function run(browser, size) {
  const context = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const act = locator => size.touch ? locator.tap() : locator.click();
  const row = {size: size.name, viewport: [size.width, size.height]};
  await page.goto(origin + '/', {waitUntil: 'load'});
  row.version = await page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  await page.locator('#explore').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.map && window.KampTrailLayers?.closableLegend, null, {timeout: 60000});

  // Suggestions while typing, then the pin.
  await page.locator('#destination').pressSequentially('gunni', {delay: 40});
  const match = page.locator('#search-results').getByRole('button', {name: 'Gunnison, CO · City'});
  await match.waitFor({timeout: 20000});
  row.suggestionBeforeSearch = true;
  await act(match);
  await page.waitForFunction(() => Math.abs(map.getCenter().lat - 38.5458) < 0.01 && !!KampTrailSearchPin.get());
  row.pin = await page.evaluate(() => ({...KampTrailSearchPin.get(), zoom: map.getZoom(), label: document.querySelector('.kt-search-pin-label')?.textContent}));
  row.sidewaysScroll = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  // 2.59.2: one Expand control, a truthful connection state, and the 13-state rest-area note (it sits in a closed disclosure).
  row.expandButtons = await page.locator('#kt-expand-map').count();
  row.offline = await page.evaluate(() => window.KampTrailNet.offline());
  row.restAreaNote = /587 locations from 13 state/.test(await page.locator('body').evaluate(el => el.textContent));
  row.mapBox = await page.locator('#map').evaluate(el => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });

  // Legends close.
  await act(page.locator('#map .map-key .kt-legend-close'));
  row.feeKeyHidden = await page.locator('#map .map-key').evaluate(el => el.classList.contains('kt-legend-collapsed'));

  // Popup position restore.
  const center = () => page.evaluate(() => [map.getCenter().lat, map.getCenter().lng]);
  const settle = () => page.waitForFunction(() => !map._panAnim?._inProgress && !map._animatingZoom);
  await settle();
  const before = await center();
  await page.evaluate(() => L.popup().setLatLng([map.getBounds().getNorth(), map.getCenter().lng]).setContent('<div style="width:180px;height:200px">Acceptance popup</div>').openOn(map));
  await page.waitForFunction(lat => Math.abs(map.getCenter().lat - lat) > 0.002, before[0]);
  await settle();
  const during = await center();
  await page.evaluate(() => map.closePopup());
  await page.waitForFunction(lat => Math.abs(map.getCenter().lat - lat) < 0.0005, before[0]);
  row.popupRestore = {movedByDegrees: +(during[0] - before[0]).toFixed(4), restored: true};

  // Expanded map.
  await act(page.locator('#kt-expand-map'));
  await page.waitForTimeout(400);
  row.expandedMapBox = await page.locator('#map').evaluate(el => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  row.expandedSearchVisible = await page.locator('#destination').isVisible();

  // Trail-first discovery from the town view, with the real USGS, Forest Service and BLM services.
  const toggle = page.getByRole('checkbox', {name: 'Trail-first discovery', exact: true, includeHidden: true});
  await toggleLayer(page, toggle, size.touch);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').first().waitFor({timeout: 90000});
  await page.waitForFunction(() => !/Checking/.test(document.querySelector('.kt-trail-area-block-heads')?.textContent || 'Checking'), null, {timeout: 60000});
  row.trail = {
    status: await panel.locator('.kt-trail-area-status').innerText(),
    summary: await panel.locator('.kt-trail-summary').innerText(),
    heading: await panel.locator('.kt-trail-area-trails h3').innerText(),
    trailheads: await panel.locator('.kt-trail-area-block-heads').innerText(),
    trailheadMarkers: await page.locator('#map .kt-trailhead-icon').count(),
    zoom: await page.evaluate(() => map.getZoom()),
    detailsOverflow: await panel.locator('details').evaluate(node => getComputedStyle(node).overflowY)
  };
  const first = panel.locator('.kt-trail-area-trail').first();
  row.trail.firstTrail = await first.innerText();
  await first.scrollIntoViewIfNeeded();
  await act(first);
  const popup = page.locator('.leaflet-popup .kt-trail-area-popup');
  await popup.waitFor({timeout: 15000});
  row.trail.popup = (await popup.innerText()).split('\n').slice(0, 3);
  assert.equal(row.trail.popup[0], row.trail.firstTrail);
  // Text in the DOM can be hidden behind a panel. Check real pointer access as well.
  await popup.locator('h2').click({trial:true});
  // 2.59.2: the popup and its Close button sit inside the map. Read on drawn frames: a single
  // read taken straight after Playwright's trial click can return a position that is never drawn.
  await settle();
  const boxes = () => { const box = q => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }; return {map: box('#map'), popup: box('.leaflet-popup-content-wrapper'), close: box('.leaflet-popup-close-button')}; };
  row.trail.popupBox = await page.evaluate(`new Promise(done => { const read = ${boxes}; let last = '', same = 0; (function frame() { const now = JSON.stringify(read()); same = now === last ? same + 1 : 0; last = now; same >= 20 ? done(read()) : requestAnimationFrame(frame); })(); })`);
  { const inside = boxesInside(row.trail.popupBox); row.trail.popupInsideMap = inside.ok; row.trail.popupOutside = inside.outside; }
  assert.ok(row.trail.popupInsideMap, 'Trail popup or its Close button is outside the map (' + row.trail.popupOutside.join(', ') + '): ' + JSON.stringify(row.trail.popupBox));
  await act(page.locator('.leaflet-popup-close-button'));
  await panel.waitFor({state:'visible'});
  const northwest = panel.locator('.kt-trail-area-choice').first();
  await act(northwest);
  const fee = panel.locator('.kt-trail-area-cost');
  await fee.selectOption('free');
  await panel.locator('.kt-trail-area-type').click({trial:true});
  await panel.locator('.kt-trail-area-radius').click({trial:true});
  assert.equal(await fee.inputValue(), 'free');
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  await fee.selectOption('all');
  await act(panel.getByRole('button', {name:'All four cells', exact:true}));
  const picker = panel.locator('.kt-trailhead-select');
  assert.ok(row.trail.trailheadMarkers > 0, 'No agency trailheads returned at Gunnison');
  await picker.selectOption({index:1});
  row.trail.selectedHead = await picker.locator('option:checked').innerText();
  row.trail.origin = await panel.locator('.kt-trail-area-nearby h3').innerText();
  assert.ok(row.trail.origin.includes(row.trail.selectedHead.split(' · ')[0]));
  const busiest = panel.locator('.kt-trail-area-choice').nth(3);
  await busiest.scrollIntoViewIfNeeded();
  await act(busiest);
  await page.waitForFunction(() => /Campgrounds within|No matching campgrounds/.test(document.querySelector('.kt-trail-camp-status')?.textContent || ''), null, {timeout: 60000});
  row.trail.cell = {
    heading: await panel.locator('.kt-trail-area-trails h3').innerText(),
    trailheads: await panel.locator('.kt-trail-area-heads').innerText(),
    camps: await panel.locator('.kt-trail-camp-status').innerText()
  };
  const close = panel.locator('.kt-trail-area-close');
  await close.scrollIntoViewIfNeeded();
  await act(close);
  await page.waitForFunction(() => !document.querySelector('.kt-trail-areas'));
  row.trail.closedLeavesNothing = await page.evaluate(() => !document.querySelector('.kt-trail-areas') && !document.querySelector('.kt-trailhead-icon'));
  row.pageErrors = errors;
  assert.equal(row.version, version);
  assert.equal(row.sidewaysScroll, false);
  assert.equal(row.expandButtons, 1);
  assert.equal(row.offline, false);
  assert.ok(row.restAreaNote, 'Rest-area note is not the 13-state text');
  assert.ok(row.feeKeyHidden && row.expandedSearchVisible);
  assert.ok(row.trail.closedLeavesNothing);
  assert.deepEqual(errors, []);
  await context.close();
  return row;
}

if (require.main === module) (async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const result = {origin, checkedAt: new Date().toISOString(), runs: []};
  try {
    const page = await browser.newPage();
    // A local source checkout has no release.json. The deployed site does.
    try { result.release = JSON.parse(await (await page.goto(origin + '/release.json?t=' + Date.now())).text()); } catch { result.release = null; }
    await page.close();
    if (expectSha) assert.equal(result.release?.source_commit, expectSha);
    for (const size of sizes) result.runs.push(await run(browser, size));
  } finally {
    await browser.close();
    await fs.mkdir(path.dirname(out), {recursive: true});
    await fs.writeFile(out, JSON.stringify(result, null, 2) + '\n');
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exit(1); });

module.exports = {boxesInside};
