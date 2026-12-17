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
