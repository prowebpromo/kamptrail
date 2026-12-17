#!/usr/bin/env node
'use strict';
// 2.62.0 pilot checks for Gunnison and Moab (docs/DESIGN_2.62.0_DESTINATIONS.md, section 5).
// Runs this branch's client (scripts/serve.js) with the real catalogue and published destination ledger,
// the live Forest Service and BLM trailhead layers, and the live FOSSGIS table service.
// api/drive-times.php is answered here: the request goes to FOSSGIS from Node, with the server's own query
// builder and normaliser (api/_lib/routing.php) run through PHP, so the client reads exactly what the server returns.
// One table request per base, at least 1.5 s apart. No background requests. Results are printed as JSON.
//   NODE_USE_ENV_PROXY=1 node scripts/acceptance/drive-times-pilot.cjs > docs/acceptance/drive-times-2.62.0-pilot.json
const {chromium} = require('playwright');
const {spawn, execFileSync} = require('node:child_process');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '../..');
const PORT = Number(process.env.PILOT_PORT || 8791);
const FOSSGIS = 'https://routing.openstreetmap.de/routed-car/table/v1/driving/';
const UA = 'KampTrail pilot check (+https://github.com/prowebpromo/kamptrail)';
const php = code => execFileSync('php', ['-r', `require '${root}/api/_lib/routing.php'; ${code}`], {encoding: 'utf8'});
let last = 0;

async function table(body) {
  const points = [body.origin, ...body.destinations];
  const query = php(`echo kr_table_query(${points.length}, ${body.direction === 'to' ? 'true' : 'false'});`);
  const wait = last + 1500 - Date.now();
  if (wait > 0) await new Promise(r => setTimeout(r, wait));
  last = Date.now();
  const raw = await (await fetch(FOSSGIS + points.map(p => p.join(',')).join(';') + query, {headers: {'User-Agent': UA}})).text();
  const out = execFileSync('php', ['-r', `require '${root}/api/_lib/routing.php'; $d=json_decode(stream_get_contents(STDIN),true);
    echo json_encode(['ok'=>true,'provider'=>'FOSSGIS OSRM car routing']+kr_table_normalize($d, ${points.length}, ${body.direction === 'to' ? 'true' : 'false'}));`],
  {input: raw, encoding: 'utf8'});
  return JSON.parse(out);
}

const PILOTS = [
  {name: 'Gunnison', bounds: [-107.25, 38.4, -106.6, 38.95], base: 'ridb:232156', backup: 'usfs:33434',
    review: ['ridb:234055', 'osm:way:369742932']},
  {name: 'Moab', bounds: [-109.75, 38.45, -109.2, 38.85], base: 'ridb:10040993', backup: 'ridb:251841',
    review: ['ridb:255118', 'ridb:251835', 'ridb:255308', 'osm:way:778020775', 'ridb:255307', 'osm:way:778020774']},
];

(async () => {
  const server = spawn('node', ['scripts/serve.js'], {cwd: root, env: {...process.env, PORT: String(PORT)}, stdio: 'ignore'});
  await new Promise(r => setTimeout(r, 1500));
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const report = [];
  try {
    const context = await browser.newContext({serviceWorkers: 'block'});
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const calls = [];
    let routeCalls = 0;
    await page.route('**/api/route.php', r => { routeCalls++; return r.abort(); });
    await page.route('**/api/drive-times.php', async r => {
      const body = r.request().postDataJSON();
      calls.push(body);
      try { await r.fulfill({json: await table(body)}); } catch (e) { await r.fulfill({status: 502, json: {ok: false, message: String(e.message)}}); }
    });
    await page.addInitScript(() => localStorage.setItem('kt_last_position', JSON.stringify({lat: 38.55, lng: -106.93, zoom: 11})));
    await page.goto(`http://127.0.0.1:${PORT}/`, {waitUntil: 'domcontentloaded'});
    // The map and its modules load when the map comes into view.
    await page.locator('#map').evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
    await page.waitForFunction(() => window.KampTrailRoutes?.driveTimes && window.KampTrailData?.ensureDestinations, null, {timeout: 60000});
    await page.evaluate(() => window.KampTrailData.ensureDestinations());
    if (!await page.evaluate(() => !!window.KampTrailAreaCamps)) await page.addScriptTag({url: 'trail-area-camps.js'});
    for (const pilot of PILOTS) {
      const row = await page.evaluate(async ({pilot}) => {
        const index = (await (await fetch('data/campsites/search-index.json')).json()).sites;
        const byId = new Map(index.map(s => [s.id, s]));
        const feature = s => ({properties: {id: s.id, name: s.name, access_kinds: s.m?.x || s.access || undefined}, geometry: {coordinates: [s.lng, s.lat]}});
        const DQ = window.DataQuality;
        const state = s => { const d = DQ.destination(feature(s).properties, [s.lng, s.lat]); return {id: s.id, name: s.name, state: d.state, routable: d.routable, reason: d.reason || null, point: [s.lng, s.lat]}; };
        const areas = await window.KampTrailAreaCamps.trailheads(pilot.bounds).catch(() => []);
        const blm = await window.KampTrailAreaCamps.blmTrailheads?.(pilot.bounds).catch(() => []) || [];
        const all = [...areas.map(h => ({...h, agency: 'Forest Service'})), ...blm.map(h => ({...h, agency: 'BLM'}))];
        const out = {pilot: pilot.name, trailheads_listed: all.length, bases: []};
        for (const id of [pilot.base, pilot.backup]) {
          const s = byId.get(id);
          if (!s) { out.bases.push({id, missing: true}); continue; }
          const five = all.map(h => ({...h, miles: window.KampTrailRoutes.miles([s.lng, s.lat], [h.lng, h.lat])}))
            .sort((a, b) => a.miles - b.miles).slice(0, 5);
          const answer = await window.KampTrailRoutes.driveTimes(feature(s),
            five.map(h => ({properties: {id: 'th:' + h.agency + ':' + h.id, name: h.name}, geometry: {coordinates: [h.lng, h.lat]}})), {direction: 'from', refresh: true});
          out.bases.push({...state(s), calculation: answer.id, results: answer.results.map(r => ({name: r.name, status: r.status,
            minutes: r.duration == null ? null : Math.max(1, Math.round(r.duration / 60)), road_miles: r.distance == null ? null : Math.round(r.distance / 160.9344) / 10,
            straight_miles: r.straight_miles, gap_m: r.gap_m == null ? null : Math.round(r.gap_m), warn: r.warn}))});
        }
        // Places under review are refused before any request, as origin and as destination.
        out.review = pilot.review.map(id => byId.get(id)).filter(Boolean).map(state);
        out.refused = [];
        for (const s of pilot.review.map(id => byId.get(id)).filter(Boolean)) {
          if (state(s).routable) continue;
          try { await window.KampTrailRoutes.driveTimes(feature(s), [feature(byId.get(pilot.base))]); out.refused.push({id: s.id, as: 'origin', refused: false}); }
          catch (e) { out.refused.push({id: s.id, as: 'origin', refused: true}); }
          const r = await window.KampTrailRoutes.driveTimes(feature(byId.get(pilot.base)), [feature(s)]);
          out.refused.push({id: s.id, as: 'destination', status: r.results[0].status});
        }
        // BLM sites within 25 miles, read the way Trail-first reads them: those BLM describes as reached by river
        // or on foot get no time and are never sent.
        const baseSite = byId.get(pilot.base);
        const near = await window.KampTrailAreaCamps.nearby([baseSite.lng, baseSite.lat], 25, {});
        const blmSites = near.filter(c => c.id.startsWith('blm-site:'));
        const campFeature = c => ({properties: {id: c.id, name: c.name, access_kinds: c.access}, geometry: {coordinates: [c.lng, c.lat]}});
        const noVehicle = blmSites.filter(c => !DQ.drivable(campFeature(c).properties));
        out.blm_within_25_mi = blmSites.length;
        out.blm_no_vehicle = noVehicle.map(c => ({id: c.id, name: c.name, access: c.access}));
        if (noVehicle.length) {
          const r = await window.KampTrailRoutes.driveTimes(feature(baseSite), noVehicle.slice(0, 3).map(campFeature), {direction: 'from'});
          out.blm_no_vehicle_statuses = r.results.map(x => x.status);
        }
        // Audit case: Hartman Dispersed Campsite 16 to Bambi's Trailhead, when both are listed.
        const hartman = near.find(c => /^Hartman Dispersed Campsite 16$/i.test(c.name));
        const bambi = all.find(h => /bambi/i.test(h.name));
        if (pilot.name === 'Gunnison') {
          out.hartman_to_bambi = {hartman: hartman ? hartman.id : null, bambi: bambi ? bambi.name + ' (' + bambi.agency + ')' : null};
          if (hartman && bambi) {
            const r = await window.KampTrailRoutes.driveTimes(campFeature(hartman), [{properties: {id: 'th:bambi', name: bambi.name}, geometry: {coordinates: [bambi.lng, bambi.lat]}}], {direction: 'from', refresh: true});
            const x = r.results[0];
            out.hartman_to_bambi.result = {status: x.status, minutes: x.duration == null ? null : Math.max(1, Math.round(x.duration / 60)),
              road_miles: x.distance == null ? null : Math.round(x.distance / 160.9344) / 10, straight_miles: x.straight_miles, gap_m: x.gap_m == null ? null : Math.round(x.gap_m)};
          }
        }
        return out;
      }, {pilot});
      row.table_requests = calls.length;
      report.push(row);
    }
    // Gunnison fixtures: the four nearest-match facilities keep their own listings and states.
    const fixture = require(path.join(root, 'tests/fixtures/gunnison-nearest-mismatch.json'));
    const fixtures = await page.evaluate(async ids => {
      const index = (await (await fetch('data/campsites/search-index.json')).json()).sites;
      return ids.map(id => { const s = index.find(x => x.id === id || (x.legacy_ids || []).includes(id));
        return s ? {id, host: s.id, name: s.name, state: window.DataQuality.destination({id: s.id}, [s.lng, s.lat]).state} : {id, host: null}; });
    }, fixture.facilities.flatMap(f => [f.ridb && 'ridb:' + f.ridb, 'usfs:' + f.recareaid].filter(Boolean)));
    // The BLM river-access case from 2.60.4 acceptance: Dolores River Camp 6 gets no time and no request.
    const before = calls.length;
    const river = await page.evaluate(async () => {
      const near = await window.KampTrailAreaCamps.nearby([-108.880527, 38.48118], 1, {});
      const c = near.find(x => x.name === 'Dolores River Camp 6');
      if (!c) return {found: false};
      const f = {properties: {id: c.id, name: c.name, access_kinds: c.access}, geometry: {coordinates: [c.lng, c.lat]}};
      const r = await window.KampTrailRoutes.driveTimes({properties: {id: null, name: 'Test origin'}, geometry: {coordinates: [-108.9, 38.5]}}, [f]);
      return {found: true, id: c.id, access: c.access, state: window.DataQuality.destination(f.properties, f.geometry.coordinates).state, status: r.results[0].status};
    });
    river.requests = calls.length - before;
    assert.ok(river.found && river.state === 'map_point' && river.status === 'withheld' && river.requests === 0, JSON.stringify(river));
    assert.equal(routeCalls, 0, 'no single-route request while the table service answers');
    // No request ever carried a refused place, as origin or destination.
    const refusedPoints = report.flatMap(p => p.review.filter(r => !r.routable).map(r => r.point.map(v => +v.toFixed(5)).join(',')));
    const sent = calls.flatMap(c => [c.origin, ...c.destinations]).map(pt => pt.join(','));
    const leaked = refusedPoints.filter(pt => sent.includes(pt));
    assert.deepEqual(leaked, [], 'a refused place was sent to the router');
    assert.deepEqual(errors, []);
    for (const p of report) {
      for (const b of p.bases) assert.ok(b.missing || b.results.every(r => r.status !== 'pending'), `${p.pilot} ${b.id}`);
      for (const s of p.blm_no_vehicle_statuses || []) assert.equal(s, 'withheld', p.pilot);
      for (const r of p.refused) assert.ok(r.as === 'origin' ? r.refused : r.status === 'withheld', `${p.pilot} ${r.id} ${r.as}`);
    }
    console.log(JSON.stringify({checked_at: new Date().toISOString(), provider: FOSSGIS, table_requests: calls.length, route_requests: routeCalls, report, gunnison_fixtures: fixtures, blm_river_case: river, refused_points_sent: 0}, null, 1));
    await context.close();
  } finally {
    await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exit(1); });
