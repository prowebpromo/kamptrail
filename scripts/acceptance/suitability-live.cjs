/* Read-only acceptance for 2.61.0 on the deployed site, desktop and phone. It changes nothing on the server and
   intercepts the router, so no route request leaves the browser.
   - release.json names the expected commit, the page says 2.61.0, the active worker uses the 2.61.0 shell cache.
   - Upgrade: a 2.60.x saved rig, filters and trip load unchanged, and an older shell cache is removed when the
     2.61.0 worker activates.
   - The deployed engine and catalogue give the recorded Gunnison and Elk Creek answers
     (docs/acceptance/suitability-2.61.0-measure.json, tests/suitability-elk-creek.test.js).
     KT_EXPECT_SHA=<sha> node scripts/acceptance/suitability-live.cjs */
'use strict';
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '../..');
const {version} = require('../../package.json');
const origin = process.env.KT_ORIGIN || 'https://kamptrail.com';
const expectSha = process.env.KT_EXPECT_SHA || '';
const measured = JSON.parse(fs.readFileSync(path.join(root, 'docs/acceptance/suitability-2.61.0-measure.json'), 'utf8'));
const shellVersion = /const VERSION = '([^']+)'/.exec(fs.readFileSync(path.join(root, 'service-worker.js'), 'utf8'))[1];
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, p))).digest('hex');
const CATALOGUE = ['data/campsites/search-index.json', 'data/campsites/ridb-sites.json'];

const profile = {format: 'kamptrail-rig-profile', schemaVersion: 1, id: '50c56c9d-7bbc-4d5e-8d4b-84049e903313', name: 'Tow rig', createdAt: '2026-10-30T12:00:00.000Z', updatedAt: '2026-10-30T12:00:00.000Z',
  displayUnits: {length: 'ft', weight: 'lb'}, rig: {category: 'trailer', travelLengthMm: 16764, campsiteFitLengthMm: 10668, heightMm: null, widthMm: null, weightKg: null},
  campsite: {cost: 'all', type: 'all', amenities: [], hookups: ['electric'], includeUnknownLength: false}};
const filters = {cost: 'all', type: 'all', rigSize: 'trailer', amenities: [], rigLength: 30, rigIncludeUnknown: false, hookups: ['electric'], minRating: 0, minReviews: 1};
const trip = [{id: 'ridb:232156', feature: {type: 'Feature', geometry: {type: 'Point', coordinates: [-106.7591667, 38.7272222]}, properties: {id: 'ridb:232156', name: 'ONE MILE', type: 'established', fee_status: 'paid'}}, note: 'base camp', arrive: '', depart: ''}];

async function run(browser, size) {
  const context = await browser.newContext({viewport: {width: size.width, height: size.height}, isMobile: size.touch, hasTouch: size.touch});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  let routeRequests = 0;
  await context.route(/\/api\/(route|drive-times)\.php/, r => { routeRequests++; return r.abort(); });
  await page.addInitScript(([p, f, s]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('kt_rig_profile_v1', JSON.stringify(p)); localStorage.setItem('kt_filters_mvp', JSON.stringify(f)); localStorage.setItem('kt_trip', JSON.stringify(s)); }, [profile, filters, trip]);
  const row = {size: size.name};
  // An upgrading browser still holds the previous release's shell cache. Seed one on the origin before any worker
  // is installed (robots.txt registers none), then load the app: the 2.61.0 worker must remove it on activation.
  await page.goto(origin + '/robots.txt');
  row.seeded = await page.evaluate(async () => {
    const prefix = `kamptrail:${location.origin}/:`;
    await (await caches.open(prefix + 'kt-v115')).put(new Request(location.origin + '/stale-shell-probe'), new Response('old'));
    return (await caches.keys()).map(k => k.split(':').pop());
  });
  await page.goto(origin + '/', {waitUntil: 'domcontentloaded'});
  row.version = await page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  row.release = await page.evaluate(async () => (await fetch('release.json', {cache: 'no-store'})).json());
  await page.evaluate(() => window.KampTrailMapLoader?.start());
  await page.waitForFunction(() => window.KampTrailFilters?.getFilters?.() && window.KampTrailRigProfile && window.KampTrailTrip?.getStops?.().length > 0 && KampTrailFilters.getFilters().rigLength > 0, null, {timeout: 90000});
  // Saved state from 2.60.x.
  row.saved = await page.evaluate(() => {
    const p = KampTrailRigProfile.getProfile(), f = KampTrailFilters.getFilters(), c = KampTrailFilters.rigCriteria();
    return {schema: p.schemaVersion, category: p.rig.category, fit: p.rig.campsiteFitLengthMm, travel: p.rig.travelLengthMm, hookups: p.campsite.hookups,
      rigSize: f.rigSize, rigLength: f.rigLength, filterHookups: f.hookups, stops: KampTrailTrip.getStops().map(s => [s.id, s.note]),
      stored: JSON.parse(localStorage.getItem('kt_rig_profile_v1')).schemaVersion, criteria: [c.source, c.type, c.lengthFt]};
  });
  // Service worker: the active worker and the shell caches left after it activated.
  row.worker = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    for (let i = 0; i < 60 && reg.active?.state !== 'activated'; i++) await new Promise(r => setTimeout(r, 500));
    return {script: (reg.active?.scriptURL || '').replace(reg.scope, ''), state: reg.active?.state,
      shells: (await caches.keys()).filter(k => /:kt-v\d+$/.test(k)).map(k => k.split(':').pop())};
  });
  // Catalogue bytes and the engine's answers on the deployed data.
  row.catalogue = {};
  for (const p of CATALOGUE) row.catalogue[p] = await page.evaluate(async p => {
    const buf = await (await fetch(p, {cache: 'no-store'})).arrayBuffer();
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
  }, p);
  row.engine = await page.evaluate(async () => {
    const index = (await (await fetch('data/campsites/search-index.json')).json()).sites;
    const sites = await (await fetch('data/campsites/ridb-sites.json')).json();
    window.DataQuality.setSiteEvidenceGeneration(sites.evidence === 3 ? sites.generation : null);
    const features = index.map(r => window.KampTrailRoutes.indexFeature(r, sites.facilities));
    const byId = new Map(features.map(f => [f.properties.id, f]));
    const DQ = window.DataQuality;
    const judge = (id, f) => { const r = DQ.suitability(byId.get(id).properties, DQ.rigCriteria(f)); return {state: r.state, qualifying: r.qualifying, counts: r.counts, notes: r.notes, text: DQ.suitabilityText(r, DQ.rigCriteria(f))}; };
    const miles = (a, b) => { const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLng = (b[0] - a[0]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2; return 7917.5 * Math.asin(Math.sqrt(h)); };
    const fifth = DQ.rigCriteria({rigLength: 35, rigSize: 'fifth_wheel'});
    const gunnison = features.filter(f => miles([-106.925, 38.5458], f.geometry.coordinates) <= 50)
      .map(f => ({id: f.properties.id, name: f.properties.name, result: DQ.suitability(f.properties, fifth)}))
      .filter(x => x.result.state !== 'no_data').map(x => ({id: x.id, name: x.name, state: x.result.state, qualifying: x.result.qualifying, counts: x.result.counts, notes: x.result.notes}))
      .sort((a, b) => a.name.localeCompare(b.name));
    return {
      clearwater: {any: judge('ridb:234505', {rigLength: 35, hookups: ['electric']}), fifth: judge('ridb:234505', {rigSize: 'fifth_wheel', rigLength: 35, hookups: ['electric']})},
      curecanti: {any: judge('ridb:234053', {rigLength: 35, hookups: ['electric']}), fifth: judge('ridb:234053', {rigSize: 'fifth_wheel', rigLength: 35})},
      gunnison_fifth_wheel_35: gunnison,
    };
  });
  row.layout = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  row.route_requests = routeRequests;
  row.errors = errors;
  await context.close();
  return row;
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const report = {origin, checked_at: new Date().toISOString(), router: 'intercepted in the browser; no request reached the routing service', runs: []};
  try {
    for (const size of [{name: 'desktop', width: 1440, height: 900, touch: false}, {name: 'phone', width: 390, height: 844, touch: true}]) {
      const row = await run(browser, size);
      report.runs.push(row);
      if (expectSha) assert.equal(row.release.source_commit, expectSha);
      assert.equal(row.version, version);
      assert.deepEqual(row.saved, {schema: 2, category: 'trailer', fit: 10668, travel: 16764, hookups: ['electric'], rigSize: 'trailer', rigLength: 30,
        filterHookups: ['electric'], stops: [['ridb:232156', 'base camp']], stored: 1, criteria: ['filters', 'trailer', 30]});
      assert.equal(row.worker.script, 'service-worker.js');
      assert.deepEqual(row.seeded, ['kt-v115']);
      assert.equal(row.worker.state, 'activated');
      assert.deepEqual(row.worker.shells, [shellVersion], 'the older shell cache is removed on activation');
      for (const p of CATALOGUE) assert.equal(row.catalogue[p], sha(p), p + ' is byte-identical to the repository');
      const e = row.engine;
      assert.deepEqual([e.clearwater.any.state, e.clearwater.any.qualifying, e.clearwater.any.counts.fits, e.clearwater.any.counts.caveat], ['fits', 13, 11, 2]);
      assert.deepEqual(e.clearwater.any.notes, ['amperage_unknown', 'driveway_below_vehicle']);
      assert.deepEqual([e.clearwater.fifth.state, e.clearwater.fifth.qualifying], ['alternative', 0]);
      assert.deepEqual([e.curecanti.any.state, e.curecanti.any.qualifying], ['fits', 28]);
      assert.ok(!e.curecanti.any.notes.some(n => /amperage|vehicle_shorter/.test(n)), e.curecanti.any.notes.join());
      assert.ok(!/amperage/i.test(e.curecanti.any.text));
      assert.deepEqual([e.curecanti.fifth.qualifying, e.curecanti.fifth.counts.alternative, e.curecanti.fifth.counts.conflict, e.curecanti.fifth.counts.unknown], [0, 36, 37, 61]);
      assert.deepEqual(e.gunnison_fifth_wheel_35, measured.gunnison_fifth_wheel_35, 'Gunnison 35 ft fifth wheel matches the recorded measurement');
      assert.ok(row.layout, 'no horizontal overflow');
      assert.equal(row.route_requests, 0);
      assert.deepEqual(row.errors, []);
    }
    report.result = 'PASS';
    report.release = report.runs[0].release;
  } finally {
    await browser.close();
  }
  console.log(JSON.stringify(report, null, 1));
})().catch(error => { console.error(error); process.exit(1); });
