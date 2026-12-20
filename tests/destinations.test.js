'use strict';
// 2.62.0: one destination rule for every place the app can route to (docs/DESIGN_2.62.0_DESTINATIONS.md,
// Codex decisions 2026-12-17). Written before the code.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const DQ = require('../data-quality.js');

const ledger = (entries, generation = 'g1') => ({version: 1, generation, entries});
const entry = (state, extra = {}) => ({state, reason: 'Recorded reason', source: 'https://example.gov/record', verified_by: 'Codex', verified_at: '2026-12-17', ...extra});
const listing = (id, extra = {}) => ({id, name: id, ...extra});

test('without a loaded ledger nothing is routable, so a disputed place is never routed by accident', () => {
  DQ.setDestinationLedger(null);
  const d = DQ.destination(listing('ridb:1'), [-106.9, 38.5]);
  assert.equal(d.state, 'unchecked');
  assert.equal(d.routable, false);
  assert.equal(DQ.drivable(listing('ridb:1')), false);
});

test('an unreviewed listing is a listed point: routable, labelled unverified', () => {
  DQ.setDestinationLedger(ledger({}));
  const d = DQ.destination(listing('ridb:1'), [-106.9, 38.5]);
  assert.deepEqual([d.state, d.routable, d.verified, d.point], ['listed_point', true, false, [-106.9, 38.5]]);
  assert.equal(DQ.drivable(listing('ridb:1')), true);
});

test('BLM wording for arrival by river or on foot makes a map point, as before', () => {
  DQ.setDestinationLedger(ledger({}));
  const d = DQ.destination(listing('blm-site:1', {access_kinds: ['river']}), [-106.9, 38.5]);
  assert.deepEqual([d.state, d.routable], ['map_point', false]);
  assert.equal(DQ.routingAction(listing('blm-site:1', {access_kinds: ['river']}), 38.5, -106.9).kind, 'map_point');
  // Four-wheel-drive wording stays routable with its note.
  const fourWd = DQ.destination(listing('blm-site:2', {access_kinds: ['four_wheel_drive']}), [-106.9, 38.5]);
  assert.deepEqual([fourWd.state, fourWd.routable], ['listed_point', true]);
});

test('ledger states: disputed and map points withhold routing; a reviewed arrival routes to its own point', () => {
  DQ.setDestinationLedger(ledger({
    'usfs:13388': entry('disputed', {reason: 'Agency references 15.3 km apart'}),
    'ridb:233263': entry('map_point', {reason: 'Boat-in only'}),
    'ridb:234055': entry('arrival', {point: [-107.0931, 38.4902], reason: 'Reviewed arrival on the access road'}),
  }));
  const disputed = DQ.destination(listing('usfs:13388'), [-120.8, 39.99]);
  assert.deepEqual([disputed.state, disputed.routable, disputed.reason], ['disputed', false, 'Agency references 15.3 km apart']);
  assert.equal(DQ.routingAction(listing('usfs:13388'), 39.99, -120.8).kind, 'location_under_review');
  assert.equal(DQ.drivable(listing('ridb:233263')), false);
  const arrival = DQ.destination(listing('ridb:234055'), [-107.0969, 38.4911]);
  assert.deepEqual([arrival.state, arrival.routable, arrival.verified, arrival.point], ['arrival', true, true, [-107.0931, 38.4902]]);
  assert.match(DQ.routingAction(listing('ridb:234055'), 38.4911, -107.0969).href, /destination=38\.4902,-107\.0931/);
});

test('an entry follows a merge: a ledger id that is now a member of a host applies to the host', () => {
  DQ.setDestinationLedger(ledger({'usfs:9835': entry('disputed')}));
  assert.equal(DQ.destination(listing('ridb:247012', {legacy_ids: ['usfs:9835']}), [-111.65, 41.77]).state, 'disputed');
});

test('an unverified or malformed ledger is refused whole, and refusal leaves nothing routable', () => {
  for (const bad of [
    ledger({'x:1': {...entry('disputed'), verified_by: ''}}),
    ledger({'x:1': entry('elsewhere')}),
    ledger({'x:1': entry('arrival')}),                                   // arrival needs its point
    ledger({'x:1': entry('arrival', {point: [200, 38]})}),
    {version: 2, generation: 'g', entries: {}},
    {version: 1, entries: {}},
  ]) {
    assert.equal(DQ.setDestinationLedger(bad), false, JSON.stringify(bad));
    assert.equal(DQ.destination(listing('ridb:1'), [-106.9, 38.5]).state, 'unchecked');
  }
});

test('the ledger generation is exposed for cache keys and changes with the ledger', () => {
  DQ.setDestinationLedger(ledger({}, 'first'));
  assert.equal(DQ.destinationGeneration(), 'first');
  DQ.setDestinationLedger(ledger({}, 'second'));
  assert.equal(DQ.destinationGeneration(), 'second');
});

test('a route is allowed only when every place on it is routable, origin and intermediate stops included', () => {
  DQ.setDestinationLedger(ledger({'usfs:13388': entry('disputed')}));
  const ok = {properties: listing('ridb:1'), geometry: {coordinates: [-106.9, 38.5]}};
  const bad = {properties: listing('usfs:13388'), geometry: {coordinates: [-120.8, 39.99]}};
  assert.equal(DQ.routeEligibility([ok, ok]).ok, true);
  for (const places of [[bad, ok], [ok, bad, ok], [ok, bad]]) {
    const e = DQ.routeEligibility(places);
    assert.equal(e.ok, false);
    assert.deepEqual(e.blocked.map(b => b.id), ['usfs:13388']);
  }
});

test('every Codex-verified restriction of 2026-12-17 holds on the published catalogue', () => {
  const fs = require('node:fs'), path = require('node:path');
  const root = path.join(__dirname, '..');
  const published = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/destinations.json'), 'utf8'));
  const sites = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/search-index.json'), 'utf8')).sites;
  const expected = {
    // First 11 (review relayed 08:52 ET).
    disputed: ['usfs:36913', 'usfs:66330', 'usfs:13388', 'ridb:247012', 'ridb:234055',
      // 6 of the 23 approved at dde2bed, then the three Onion Creek entries Codex directed.
      'osm:way:225260682', 'osm:node:2344691858', 'osm:way:369742932', 'usfs:13394', 'usfs:11236', 'osm:way:1073135441',
      'ridb:255308', 'ridb:251835', 'ridb:255118',
      // Approved at e165c61, and Cabin Flat withheld at Codex's direction.
      'osm:way:778020775', 'osm:node:11006503589', 'usfs:41728', 'osm:node:4225912097',
      // Codex, Tahoe handoff v2, Gate 5: the four routing gaps.
      'ridb:247316', 'usfs:10982', 'usfs:20610', 'osm:node:2330847223'],
    map_point: ['ridb:233263', 'ridb:233264', 'ridb:231906', 'ridb:233995', 'ridb:233996', 'ridb:233993',
      // 17 of the 23 approved at dde2bed.
      'usfs:6773', 'usfs:6772', 'usfs:72187', 'usfs:72189', 'osm:node:4958504258',
      'osm:node:13036664412', 'osm:node:13036664414', 'osm:node:5724167562', 'osm:node:13036664408', 'osm:node:5724167558', 'osm:node:5724167560',
      'osm:node:13036664411', 'osm:node:13036664413', 'osm:node:5724167561', 'osm:node:13036664410', 'osm:node:5724167568', 'osm:node:13036664409',
      // 8 approved from Gemini's audit, published under their current hosts.
      'osm:node:8866470068', 'usfs:6488', 'osm:node:6936039497', 'osm:node:6936039420', 'osm:node:6936039419', 'osm:node:8903530476', 'osm:way:1414640761', 'usfs:39602',
      // Approved at e165c61, then Gemini's second audit.
      'osm:node:8866395140', 'osm:node:12015917669', 'usfs:72261', 'usfs:14839', 'osm:node:3608364006', 'osm:way:227076661'],
  };
  assert.deepEqual([expected.disputed.length, expected.map_point.length], [22, 37]);
  assert.equal(DQ.setDestinationLedger(published), true);
  try {
    assert.equal(Object.keys(published.entries).length, expected.disputed.length + expected.map_point.length);
    for (const [state, ids] of Object.entries(expected)) for (const id of ids) {
      const e = published.entries[id];
      assert.ok(e && e.state === state && e.verified_by === 'Codex' && e.verified_at === '2026-12-17' && e.source, id);
      const row = sites.find(s => s.id === id);
      assert.ok(row, `${id} is a published listing`);
      const p = {id: row.id, legacy_ids: row.legacy_ids || []}, at = [row.lng, row.lat];
      const d = DQ.destination(p, at);
      assert.deepEqual([d.state, d.routable], [state, false], id);
      // No coordinate change: the map link points at the listing's own published coordinates.
      assert.deepEqual(d.point, at, id);
      const link = DQ.routingAction(p, row.lat, row.lng);
      assert.equal(link.kind, state === 'disputed' ? 'location_under_review' : 'map_point', id);
      assert.doesNotMatch(link.href, /maps\/dir\//, id);
      assert.equal(DQ.routeEligibility([{properties: {id: 'ridb:1'}, geometry: {coordinates: [-106.9, 38.5]}}, {properties: p, geometry: {coordinates: at}}]).ok, false, id);
    }
    // Boat-only and boat-or-trail access keep different wording.
    for (const id of ['osm:node:8866470068', 'usfs:6488', 'osm:node:6936039497', 'osm:node:6936039420', 'osm:node:6936039419']) assert.match(published.entries[id].reason, /^Boat-in only\./, id);
    for (const id of ['osm:node:8903530476', 'osm:way:1414640761', 'usfs:39602']) assert.match(published.entries[id].reason, /^Boat or (walk-in|trail)\./, id);
    // A Forest Service id merged into an OpenStreetMap host is restricted through the host.
    assert.equal(published.entries['osm:node:8866470068'].ledger_key, 'usfs:6478');
    // Wood Camp's merged member id leads to the same restriction.
    // 2.62.1 (Gate 5): a stop saved under the bare member id is withheld too, by alias, anywhere.
    assert.equal(DQ.destination({id: 'usfs:9835'}, [-111.654881, 41.773639]).state, 'disputed', 'a saved member id resolves to its host entry');
    assert.equal(DQ.destination({id: 'usfs:9835'}, [-100, 40]).state, 'disputed');
    assert.equal(DQ.destination({id: 'ridb:247012', legacy_ids: ['usfs:9835']}, [-111.654881, 41.773639]).state, 'disputed');
  } finally { DQ.setDestinationLedger(null); }
});

test('2.66.1: a stop at a blocked shared pin under a new id is not drivable when its coordinates are passed', () => {
  const pin = [-111.654881, 41.773639];
  DQ.setDestinationLedger({version: 1, generation: 'g-pin', entries: {'ridb:247316': entry('disputed', {reason: 'Shared pin under review'})}, pins: [{id: 'ridb:247316', point: pin}]});
  const gpx = {id: 'gpx:41.77364,-111.65488', name: 'Imported', type: 'imported'};
  assert.equal(DQ.drivable(gpx, pin), false, 'at the pin');
  assert.equal(DQ.drivable(gpx, [pin[0] + 0.00001, pin[1], 1500]), false, 'inside tolerance, elevation ignored');
  assert.equal(DQ.drivable(gpx, [pin[0] + 0.001, pin[1]]), true, 'clear of the pin');
  assert.equal(DQ.routeEligibility([{properties: gpx, geometry: {coordinates: pin}}]).ok, false);
  // Callers without coordinates keep the listed-record rule.
  assert.equal(DQ.drivable(listing('ridb:247316')), false);
  assert.equal(DQ.drivable(gpx), true);
});
