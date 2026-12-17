'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {build} = require('../scripts/build-hikes.js');
const ledger = require('../docs/hikes/ledger.json');

test('the published hikes file is the build of the reviewed ledger', () => {
  const {problems, published} = build(ledger);
  assert.deepEqual(problems, []);
  assert.equal(fs.readFileSync('data/hikes/hikes.json', 'utf8'), JSON.stringify(published) + '\n');
  assert.equal(Object.keys(published.hikes).length, 5);
});

test('pending arrivals publish no point, and candidate or reference points never leave the ledger', () => {
  const {published} = build(ledger);
  for (const a of Object.values(published.arrivals)) if (a.state !== 'verified') assert.equal(a.point, null);
  const text = JSON.stringify(published);
  // The building point and the raw USFS trailhead point are references, not arrivals, and never publish.
  for (const leak of ['candidates', 'reference_points', '38.93563493', '38.87711338']) assert.ok(!text.includes(leak), leak);
});

test('a synthetic test fixture, an unreviewed verification, or an unscoped restriction stops the build', () => {
  const l = structuredClone(ledger);
  l.arrivals['arrival:usfs:glen-alpine-trailhead'].synthetic_test_fixture = true;
  assert.ok(build(l).problems.some(p => /synthetic/.test(p)));
  const m = structuredClone(ledger); delete m.arrivals['arrival:ca-parks:vikingsholm-lot'].review;
  assert.ok(build(m).problems.some(p => /needs a point and a review/.test(p)));
  const n = structuredClone(ledger); n.arrivals['arrival:ca-parks:vikingsholm-lot'].restrictions[0].scope = 'somewhere';
  assert.ok(build(n).problems.some(p => /scope somewhere/.test(p)));
  const o = structuredClone(ledger); o.hikes['hike:usfs:ltbmu-cascade-falls-trail'].distance.type = 'roundtrip';
  assert.ok(build(o).problems.some(p => /distance type/.test(p)));
});

test('a proposed hike stays out of the published file', () => {
  const l = structuredClone(ledger);
  l.hikes['hike:usfs:ltbmu-mount-tallac'] = {name: 'Mount Tallac', region: 'south-lake-tahoe', status: 'proposed', distance: {value: 5, unit: 'mi', type: 'one_way', evidence: [{url: 'u', quote: 'q'}]}, access: []};
  assert.equal(build(l).published.hikes['hike:usfs:ltbmu-mount-tallac'], undefined);
});

test('agency distance wording is kept, never converted', () => {
  const {published} = build(ledger);
  const d = id => published.hikes[id].distance;
  assert.deepEqual([d('hike:usfs:ltbmu-lake-of-the-sky-trail').text, d('hike:usfs:ltbmu-lake-of-the-sky-trail').type], ['⅜ mi to the lake', 'unstated']);
  assert.deepEqual([d('hike:usfs:ltbmu-glen-alpine-to-grass-lake').text, d('hike:usfs:ltbmu-glen-alpine-to-grass-lake').type], ['3 mi to Grass Lake', 'unstated']);
  assert.equal(d('hike:usfs:ltbmu-moraine-trail').type, 'loop');
});
