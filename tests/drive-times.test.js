'use strict';
// 2.62.0 client drive times (docs/DESIGN_2.62.0_DESTINATIONS.md, Codex decisions 2026-12-17).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');

function load({offline = false, providers} = {}) {
  const calls = [];
  const store = new Map();
  const caches = {open: async () => ({
    match: async req => store.has(String(req)) ? new Response(store.get(String(req))) : undefined,
    put: async (req, res) => { store.set(String(req), await res.text()); },
    keys: async () => [...store.keys()], delete: async req => store.delete(String(req)),
  })};
  const ctx = {console, URL, Set, Map, WeakMap, Math, Number, Date, Array, JSON, Object, String, RegExp, Error, Promise, Response, AbortController, setTimeout, clearTimeout,
    location: {href: 'https://kamptrail.com/', hostname: 'kamptrail.com'}, navigator: {onLine: !offline}, caches,
    KampTrailNet: {offline: () => offline}, KampTrailProviders: providers || {routing_provider: {id: 'fossgis-osrm-car'}, drive_times: {gap_warn_m: 400, gap_withhold_m: 1609, table_max_destinations: 25, fallback_max_destinations: 5}}};
  ctx.fetch = async (url, init) => { calls.push({url, body: JSON.parse(init.body)}); return ctx.respond(url, JSON.parse(init.body)); };
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync('data-quality.js', 'utf8'), ctx);
  vm.runInContext(fs.readFileSync('routes.js', 'utf8'), ctx);
  ctx.DataQuality.setDestinationLedger({version: 1, generation: 'g1', entries: {
    'usfs:13388': {state: 'disputed', reason: 'Under review', verified_by: 'Codex', verified_at: '2026-12-17'},
    'ridb:233263': {state: 'map_point', reason: 'Boat-in only', verified_by: 'Codex', verified_at: '2026-12-17'},
  }});
  return {ctx, calls, store, R: ctx.KampTrailRoutes, DQ: ctx.DataQuality};
}
// Fresh results are reused for 24 hours, so the fixture time is relative to now (a fixed date expired on 2026-12-18).
const STAMP = new Date(Date.now() - 3600e3).toISOString();
const place = (id, lng, lat, extra = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id, name: id, ...extra}});
const ok = results => ({ok: true, status: 200, json: async () => ({ok: true, provider: 'FOSSGIS OSRM car routing', origin_gap_m: 10, results, calculated_at: STAMP})});
const base = place('ridb:1', -106.9, 38.5);
const heads = [place('th:1', -107, 38.6, {name: 'Bambi'}), place('th:2', -107.1, 38.7), place('th:3', -107.2, 38.8)];

test('a faster second drive batch still leaves the server its admission interval after a slow first hop', async () => {
  const {ctx, R} = load();
  const starts = [], arrivals = [];
  let now = Date.now();
  ctx.Date = class extends Date { static now() { return now; } };
  ctx.setTimeout = (fn, ms) => {
    if (ms < 20000) { now += ms; fn(); } // Leave the fetch abort timer pending.
    return 1;
  };
  ctx.clearTimeout = () => {};
  ctx.respond = () => {
    starts.push(now);
    now += starts.length === 1 ? 350 : 30; // Synthetic cold and warm proxy hops.
    arrivals.push(now);
    now += 400;
    return ok([{duration: 600, distance: 6000, destination_gap_m: 5}]);
  };
  await R.driveTimes(base, [heads[0]]);
  await R.driveTimes(heads[1], [heads[0]]);
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 1200);
  assert.ok(arrivals[1] - arrivals[0] >= 1100);
});

test('one request for every routable destination, with road and straight-line distance kept apart', async () => {
  const {ctx, calls, R} = load();
  ctx.respond = () => ok([{duration: 1080, distance: 9978, destination_gap_m: 20}, {duration: 1500, distance: 15000, destination_gap_m: 450}, null]);
  const out = await R.driveTimes(base, heads);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'api/drive-times.php');
  assert.deepEqual(calls[0].body, {origin: [-106.9, 38.5], destinations: [[-107, 38.6], [-107.1, 38.7], [-107.2, 38.8]], direction: 'from'});
  const [a, b, c] = out.results;
  assert.deepEqual([a.status, a.duration, a.distance, a.warn], ['ok', 1080, 9978, false]);
  assert.ok(a.straight_miles > 8 && a.straight_miles < 9, String(a.straight_miles));
  assert.deepEqual([b.status, b.warn, b.gap_m], ['ok', true, 450]);
  // No road route is reported as such. A straight-line figure is never turned into a duration.
  assert.deepEqual([c.status, c.duration, c.distance], ['no_route', null, null]);
  assert.equal(out.provider.profile, 'passenger car');
});

test('a road gap over the withholding threshold withholds the time pending review', async () => {
  const {ctx, R} = load();
  ctx.respond = () => ok([{duration: 900, distance: 9000, destination_gap_m: 1700}]);
  const [r] = (await R.driveTimes(base, [heads[0]])).results;
  assert.deepEqual([r.status, r.duration, r.gap_m], ['withheld_gap', null, 1700]);
});

test('disputed, map-only and unchecked places are never sent to the router, as origin or destination', async () => {
  const {ctx, calls, R, DQ} = load();
  ctx.respond = () => ok([{duration: 600, distance: 6000, destination_gap_m: 5}]);
  const disputed = place('usfs:13388', -120.8, 39.99), boat = place('ridb:233263', -116.87, 48.55), river = place('blm-site:1', -108, 38, {access_kinds: ['river']});
  const out = await R.driveTimes(base, [disputed, heads[0], boat, river]);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].body.destinations, [[-107, 38.6]]);
  assert.deepEqual(out.results.map(r => r.status), ['withheld', 'ok', 'withheld', 'withheld']);
  assert.deepEqual(out.results.map(r => r.state), ['disputed', 'listed_point', 'map_point', 'map_point']);
  for (const origin of [disputed, boat, river]) await assert.rejects(R.driveTimes(origin, heads), /not routed/i);
  // Nothing routable: no request at all.
  await R.driveTimes(base, [disputed, boat]);
  assert.equal(calls.length, 1);
  // Before the ledger loads nothing is routed.
  DQ.setDestinationLedger(null);
  await assert.rejects(R.driveTimes(base, heads), /checking/i);
  assert.equal(calls.length, 1);
  // Whole routes refuse an ineligible origin, destination or stop between, before any request.
  DQ.setDestinationLedger({version: 1, generation: 'g1', entries: {'usfs:13388': {state: 'disputed', reason: 'x', verified_by: 'Codex', verified_at: '2026-12-17'}}});
  for (const stops of [[disputed, base], [base, disputed, heads[0]], [base, disputed]])
    await assert.rejects(R.calculate(stops.map(s => s.geometry.coordinates), {places: stops}), /not routed/i);
  assert.equal(calls.length, 1);
});

test('cached results are reused only for the same place, state, ledger generation and provider, and rechecked before display', async () => {
  const {ctx, calls, R, DQ} = load();
  ctx.respond = () => ok([{duration: 600, distance: 6000, destination_gap_m: 5}]);
  await R.driveTimes(base, [heads[0]]);
  const again = await R.driveTimes(base, [heads[0]]);
  assert.equal(calls.length, 1);
  assert.equal(again.results[0].from_cache, true);
  // The destination becomes disputed: the cached time is not shown, and nothing is requested.
  DQ.setDestinationLedger({version: 1, generation: 'g2', entries: {'th:1': {state: 'disputed', reason: 'Moved', verified_by: 'Codex', verified_at: '2026-12-17'}}});
  const withheld = await R.driveTimes(base, [heads[0]]);
  assert.deepEqual([withheld.results[0].status, calls.length], ['withheld', 1]);
  // A new ledger generation, even with the place still listed, is a new calculation.
  DQ.setDestinationLedger({version: 1, generation: 'g3', entries: {}});
  await R.driveTimes(base, [heads[0]]);
  assert.equal(calls.length, 2);
  // Moved coordinates: a new calculation.
  await R.driveTimes(base, [place('th:1', -107.001, 38.6)]);
  assert.equal(calls.length, 3);
  // Another provider: a new calculation.
  ctx.KampTrailProviders = {routing_provider: {id: 'other-router'}, drive_times: {}};
  await R.driveTimes(base, [heads[0]]);
  assert.equal(calls.length, 4);
});

test('offline, a saved time is shown with its date only after eligibility is rechecked', async () => {
  const online = load();
  online.ctx.respond = () => ok([{duration: 600, distance: 6000, destination_gap_m: 5}]);
  await online.R.driveTimes(base, [heads[0], heads[1]].slice(0, 1));
  online.ctx.KampTrailNet = {offline: () => true};
  online.ctx.navigator.onLine = false;
  const saved = await online.R.driveTimes(base, [heads[0], heads[1]]);
  assert.deepEqual(saved.results.map(r => r.status), ['ok', 'offline']);
  assert.equal(saved.results[0].calculated_at, STAMP);
  online.DQ.setDestinationLedger({version: 1, generation: 'g9', entries: {'th:1': {state: 'map_point', reason: 'Trail only', verified_by: 'Codex', verified_at: '2026-12-17'}}});
  assert.equal((await online.R.driveTimes(base, [heads[0]])).results[0].status, 'withheld');
});

test('a stale request is discarded: a newer selection wins and nothing late is returned or saved', async () => {
  const {ctx, R, store} = load();
  let current = 1;
  ctx.respond = async () => { current = 2; return ok([{duration: 600, distance: 6000, destination_gap_m: 5}]); };
  await assert.rejects(R.driveTimes(base, [heads[0]], {valid: () => current === 1}), e => e.invalidated === true);
  assert.equal(store.size, 0);
});

test('without the table service, at most five chosen places are timed one at a time; more are refused', async () => {
  const {ctx, calls, R} = load();
  ctx.respond = url => url === 'api/drive-times.php'
    ? {ok: false, status: 501, json: async () => ({ok: false, table_unavailable: true, message: 'Table unavailable'})}
    : {ok: true, status: 200, json: async () => ({ok: true, route: {geometry: {type: 'LineString', coordinates: [[-106.9, 38.5], [-107, 38.6]]}, legs: [{distance: 7000, duration: 700}], leg_ends: [1], distance: 7000, duration: 700, waypoint_gaps_m: [12, 30], calculated_at: STAMP}})};
  ctx.setTimeout = (fn) => fn();
  const two = await R.driveTimes(base, heads.slice(0, 2));
  assert.deepEqual(two.results.map(r => [r.status, r.duration]), [['ok', 700], ['ok', 700]]);
  assert.equal(calls.filter(c => c.url === 'api/route.php').length, 2);
  const six = [0, 1, 2, 3, 4, 5].map(i => place('th:x' + i, -108 - i / 10, 39.6));
  await assert.rejects(R.driveTimes(base, six), /up to five/i);
  assert.equal(calls.filter(c => c.url === 'api/route.php').length, 2);
});

// Codex review 2026-12-17: an unknown road gap at either end must never bypass the one-mile withholding rule.
test('a result with an unknown origin or destination gap is withheld, from the table, the fallback or the cache', async () => {
  const table = load();
  table.ctx.respond = () => ok([{duration: 600, distance: 6000, destination_gap_m: null}]);
  const [t1] = (await table.R.driveTimes(base, [heads[0]])).results;
  assert.deepEqual([t1.status, t1.duration], ['withheld_gap_unknown', null]);
  const noOrigin = load();
  noOrigin.ctx.respond = () => ({ok: true, status: 200, json: async () => ({ok: true, origin_gap_m: null, results: [{duration: 600, distance: 6000, destination_gap_m: 5}], calculated_at: STAMP})});
  assert.equal((await noOrigin.R.driveTimes(base, [heads[0]])).results[0].status, 'withheld_gap_unknown');

  // Fallback: a route without snapping distances is refreshed once; if still unknown, withheld.
  const fb = load();
  let withGaps = false;
  const route = gaps => ({ok: true, status: 200, json: async () => ({ok: true, route: {geometry: {type: 'LineString', coordinates: [[-106.9, 38.5], [-107, 38.6]]}, legs: [{distance: 7000, duration: 700}], leg_ends: [1], distance: 7000, duration: 700, ...(gaps ? {waypoint_gaps_m: [10, 20]} : {}), calculated_at: STAMP}})});
  fb.ctx.respond = url => url === 'api/drive-times.php' ? {ok: false, status: 501, json: async () => ({ok: false, table_unavailable: true})} : route(withGaps);
  fb.ctx.setTimeout = fn => fn();
  const routeCalls = () => fb.calls.filter(c => c.url === 'api/route.php').length;
  // A fresh route without snapping distances: withheld, and not asked again.
  const [f1] = (await fb.R.driveTimes(base, [heads[1]])).results;
  assert.deepEqual([f1.status, f1.duration, routeCalls()], ['withheld_gap_unknown', null, 1]);
  // The same route, now saved on the device without gaps: calculated once more, and shown once the gaps are known.
  withGaps = true;
  const [f2] = (await fb.R.driveTimes(base, [heads[1]], {refresh: true})).results;
  assert.deepEqual([f2.status, f2.duration, f2.gap_m], ['ok', 700, 20]);
  const before = routeCalls();
  withGaps = false;
  const [f3] = (await fb.R.driveTimes(base, [place('th:9', -107.3, 38.9)])).results;
  assert.equal(f3.status, 'withheld_gap_unknown');
  const [f4] = (await fb.R.driveTimes(base, [place('th:9', -107.3, 38.9)])).results;
  assert.equal(f4.status, 'withheld_gap_unknown');
  assert.equal(routeCalls(), before + 2, 'the saved gapless route was calculated again rather than shown');

  // A result without gaps is not saved, so the next request asks again; offline it is never shown.
  const cached = load();
  cached.ctx.respond = () => ok([{duration: 600, distance: 6000, destination_gap_m: null}]);
  await cached.R.driveTimes(base, [heads[0]]);
  await cached.R.driveTimes(base, [heads[0]]);
  assert.equal(cached.calls.length, 2);
  assert.equal(cached.store.size, 0);
  cached.ctx.KampTrailNet = {offline: () => true};
  assert.equal((await cached.R.driveTimes(base, [heads[0]])).results[0].status, 'offline');
});

test('2.66.3 (WO-08 M1): a whole trip that changes while the ledger loads sends and caches nothing, and places must match the points', async () => {
  const {ctx, calls, store, R, DQ} = load();
  ctx.respond = () => ({ok: true, status: 200, json: async () => ({ok: true, route: {}})});
  const ledger = {version: 1, generation: 'g2', entries: {}};
  let release; const gate = new Promise(r => { release = r; });
  DQ.setDestinationLedger(null);
  ctx.KampTrailData = {ensureDestinations: async () => { await gate; DQ.setDestinationLedger(ledger); }};
  const removed = place('ridb:removed', -107.5, 38.9), kept = place('ridb:kept', -106.9, 38.5);
  let revision = 1;
  const pending = R.calculate([kept, removed].map(s => s.geometry.coordinates), {places: [kept, removed], valid: () => revision === 1});
  revision = 2; // the stop is replaced while the ledger is still loading
  release();
  await assert.rejects(pending, e => e.invalidated === true);
  assert.equal(calls.length, 0);
  assert.equal([...store.keys()].some(k => decodeURIComponent(k).includes('-107.5')), false);
  // Points from one trip and places from another are refused before anything is read or sent.
  const replacement = place('ridb:new', -106.5, 38.2);
  await assert.rejects(R.calculate([kept, removed].map(s => s.geometry.coordinates), {places: [kept, replacement]}), e => e.invalidated === true);
  await assert.rejects(R.calculate([kept, removed].map(s => s.geometry.coordinates), {places: [kept]}), e => e.invalidated === true);
  assert.equal(calls.length, 0);
});
