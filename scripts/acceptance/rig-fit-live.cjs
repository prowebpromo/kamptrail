/* Read-only acceptance for rig fit in Trail-first discovery, against the deployed catalogue and the real USGS service. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const {version} = require('../../package.json');
const {openArea, toggleLayer} = require('./trail-areas-live.cjs');

const origin = process.env.KT_ORIGIN || 'https://kamptrail.com';
const expectSha = process.env.KT_EXPECT_SHA || '';
const out = path.resolve(__dirname, '../..', process.env.KT_OUT || `docs/acceptance/rig-fit-${version}-live.json`);
const sizes = [{name: 'desktop', width: 1728, height: 1000, touch: false}, {name: 'phone', width: 390, height: 844, touch: true}];
// Yosemite Valley. Lower Pines Campground lists sites of 30 ft and longer on Recreation.gov.
const area = {lat: 37.7395, lng: -119.5650, zoom: 13};
const profile = (lengthMm, category = 'all', unit = 'ft') => ({format: 'kamptrail-rig-profile', schemaVersion: 1, id: '50c56c9d-7bbc-4d5e-8d4b-84049e903313', name: 'Acceptance rig',
  createdAt: '2026-12-15T12:00:00.000Z', updatedAt: '2026-12-15T12:00:00.000Z', displayUnits: {length: unit, weight: 'lb'},
  rig: {category, travelLengthMm: null, campsiteFitLengthMm: lengthMm, heightMm: null, widthMm: null, weightKg: null},
  campsite: {cost: 'all', type: 'all', amenities: [], hookups: [], includeUnknownLength: false}});

async function open(browser, size, rig) {
  const context = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (rig) await page.addInitScript(value => localStorage.setItem('kt_rig_profile_v1', JSON.stringify(value)), rig);
  // Record the centre and radius the panel really searches from, without changing the search.
  await page.addInitScript(() => { window.__ktNearby = []; const timer = setInterval(() => { const api = window.KampTrailAreaCamps; if (!api || api.__recorded) return; const nearby = api.nearby; api.nearby = function (center, miles, options, extra) { window.__ktNearby.push({center: [...center], miles, options: {...options}}); return nearby.call(this, center, miles, options, extra); }; api.__recorded = true; clearInterval(timer); }, 20); });
  const toggle = await openArea(page, origin + '/', area);
  await page.waitForFunction(() => window.map && window.KampTrailLayers?.closableLegend, null, {timeout: 60000});
  await toggleLayer(page, toggle, size.touch);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').first().waitFor({timeout: 90000});
  const act = locator => size.touch ? locator.tap() : locator.click();
  const cell = panel.locator('.kt-trail-area-choice').first();
  await cell.scrollIntoViewIfNeeded();
  await act(cell);
  await panel.locator('.kt-trail-area-radius').selectOption('25');
  const settled = () => page.waitForFunction(() => /Campgrounds within|No matching campgrounds/.test(document.querySelector('.kt-trail-camp-status')?.textContent || ''), null, {timeout: 60000});
  await settled();
  // The list shows 20 at a time. Open all of it before reading.
  const read = async () => {
    const more = panel.locator('.kt-trail-area-more');
    for (let i = 0; i < 30 && await more.isVisible(); i++) { await more.scrollIntoViewIfNeeded(); await act(more); }
    return snapshot();
  };
  const snapshot = async () => ({
    status: await panel.locator('.kt-trail-camp-status').innerText(),
    names: await panel.locator('.kt-trail-area-camp-name').allInnerTexts(),
    fit: await panel.locator('.kt-trail-area-fit').allInnerTexts(),
    tip: await panel.locator('.kt-trail-area-rig-tip').isVisible() ? await panel.locator('.kt-trail-area-rig-tip p').innerText() : '',
    note: await panel.locator('.kt-trail-area-rig-type-note').isVisible() ? await panel.locator('.kt-trail-area-rig-type-note').innerText() : '',
    overflow: await panel.evaluate(el => el.scrollWidth > el.clientWidth) || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  });
  return {context, page, panel, act, settled, read, errors};
}

async function run(browser, size) {
  const row = {size: size.name, viewport: [size.width, size.height]};

  // No rig length anywhere: no rig control, plain list.
  let s = await open(browser, size, null);
  row.version = await s.page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  row.noRig = {controlHidden: await s.panel.locator('.kt-trail-area-rig-box').isHidden(), ...(await s.read())};
  // The expected total is counted here from the served index, at the centre and radius the panel used. It is
  // never a number carried over from an earlier release or from another centre.
  const search = (await s.page.evaluate(() => window.__ktNearby)).at(-1);
  assert.ok(search && search.miles === 25 && !search.options.rigLength, 'The panel search was not recorded');
  const index = JSON.parse(await (await fetch(origin + '/data/campsites/search-index.json?t=' + Date.now())).text());
  const miles = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 2 * 3958.7613 * Math.asin(Math.sqrt(h)); };
  const within = index.sites.filter(site => miles(search.center, [site.lng, site.lat]) <= search.miles);
  row.noRig.search = {center: search.center, miles: search.miles, type: search.options.type, cost: search.options.cost, counted_from_index: within.length};
  assert.equal(row.noRig.names.length, within.length, 'The panel lists a different number of campgrounds than the index holds within the radius');
  assert.equal(row.version, version);
  assert.ok(row.noRig.controlHidden && row.noRig.names.length > 0 && row.noRig.fit.length === 0);
  assert.deepEqual(s.errors, []);
  await s.context.close();

  // A saved 30 ft rig: on by default, documented fits only, undocumented listings counted and then labeled.
  s = await open(browser, size, profile(9144));
  const fit = s.panel.getByLabel('Fit my rig (30 ft site length)');
  assert.ok(await fit.isChecked(), 'Rig fit is not on by default');
  row.thirtyFeet = await s.read();
  assert.ok(row.thirtyFeet.names.includes('Lower Pines Campground'), 'Lower Pines Campground is not listed as a 30 ft fit');
  // 2.61.0 ends the engine's fit sentence with a period and may add a note about the qualifying sites
  // (tests/browser/trail-areas.spec.js, tests/suitability-notes.test.js).
  assert.ok(row.thirtyFeet.fit.length === row.thirtyFeet.names.length && row.thirtyFeet.fit.every(text => /^\d+ sites? lists? 30 ft or more\.( [^.]+\.)*$/.test(text)), 'A strict row is not a documented fit: ' + JSON.stringify(row.thirtyFeet.fit.slice(0, 8)));
  assert.ok(row.thirtyFeet.names.length < row.noRig.names.length);
  assert.match(row.thirtyFeet.tip, /^\d+ more here ha(s|ve) unknown or disputed evidence for this rig\./);
  const include = s.panel.locator('.kt-trail-area-rig-tip').getByRole('button', {name: 'Include them, labeled'});
  await include.scrollIntoViewIfNeeded();
  await s.act(include);
  await s.page.waitForFunction(() => document.querySelector('.kt-trail-area-rig-unknown').checked && document.querySelector('.kt-trail-area-rig-tip').hidden && /Campgrounds within/.test(document.querySelector('.kt-trail-camp-status').textContent), null, {timeout: 30000});
  row.included = await s.read();
  assert.ok(row.included.fit.some(text => /^No documented .*for this search.$|^No campsite details from Recreation.gov.$/.test(text)), JSON.stringify([...new Set(row.included.fit)].slice(0, 12)));
  assert.equal(row.included.fit.filter(text => /^\d+ sites? lists? .+ or more\./.test(text)).length, row.thirtyFeet.fit.length, 'Including unknown lengths changed the number of fits');
  assert.equal(row.included.overflow, false);
  assert.deepEqual(s.errors, []);
  await s.context.close();

  // A 22 ft rig is stored as 6,706 mm. It reads 22 ft and matches by whole millimetres.
  s = await open(browser, size, profile(6706));
  assert.ok(await s.panel.getByLabel('Fit my rig (22 ft site length)').isChecked());
  row.twentyTwoFeet = await s.read();
  assert.ok(row.twentyTwoFeet.fit.every(text => /^\d+ sites? lists? 22 ft or more\.( [^.]+\.)*$/.test(text)) && row.twentyTwoFeet.names.length >= row.thirtyFeet.names.length, JSON.stringify({bad: row.twentyTwoFeet.fit.filter(t => !/^\d+ sites? lists? 22 ft or more\.( [^.]+\.)*$/.test(t)).slice(0, 6), n22: row.twentyTwoFeet.names.length, n30: row.thirtyFeet.names.length}));
  await s.context.close();

  // 2.61.0: a fifth wheel is matched on its own listed limit. Every row it keeps says so, and none is a
  // campground that lists the length only for other equipment (tests/browser/trail-areas.spec.js).
  s = await open(browser, size, {...profile(9144, 'fifth_wheel'), schemaVersion: 2}); // fifth wheel is a schema 2 category
  assert.ok(await s.panel.getByLabel('Fit my rig (Fifth wheel, 30 ft site length)').isChecked());
  row.fifthWheel = await s.read();
  assert.ok(row.fifthWheel.fit.length === row.fifthWheel.names.length && row.fifthWheel.fit.every(text => /^\d+ sites? lists? 30 ft or more for a fifth wheel\.( [^.]+\.)*$/.test(text)),
    'A fifth-wheel row is not a fifth-wheel fit: ' + JSON.stringify(row.fifthWheel.fit.slice(0, 8)));
  assert.ok(row.fifthWheel.names.length <= row.thirtyFeet.names.length);
  assert.equal(row.fifthWheel.overflow, false);
  assert.deepEqual(s.errors, []);
  await s.context.close();

  // The same length shown in metres.
  s = await open(browser, size, profile(9144, 'all', 'm'));
  assert.ok(await s.panel.getByLabel('Fit my rig (9.144 m site length)').isChecked());
  row.metres = await s.read();
  assert.deepEqual(row.metres.names, row.thirtyFeet.names);
  assert.ok(row.metres.fit.every(text => /9\.144 m or more\.( [^.]+\.)*$/.test(text)));
  assert.deepEqual(s.errors, []);
  await s.context.close();
  return row;
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const result = {origin, checkedAt: new Date().toISOString(), runs: []};
  try {
    const page = await browser.newPage();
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
