const test = require('node:test');
const assert = require('node:assert/strict');
const {select, withinThirtyMinutes} = require('../trail-drive-times.js');
const upperPines = 'osm:way:227298735';

test('uses unrounded drive seconds and requires confirmed public road access', () => {
  const publicAccess = seconds => ({seconds, roadAccess:'public'});
  assert.equal(withinThirtyMinutes(publicAccess(1800)), true);
  for (const seconds of [1801, 0, -1, null, NaN, Infinity, '1800']) {
    assert.equal(withinThirtyMinutes(publicAccess(seconds)), false);
  }
  assert.equal(withinThirtyMinutes({seconds:1210, roadAccess:'closed'}), false);
  assert.equal(withinThirtyMinutes({seconds:1210}), false);
});

test('filters the reviewed Upper Pines parking pairs and distinguishes empty coverage', () => {
  assert.deepEqual(select(upperPines).map(route => route.name), ['Columbia Rock', 'Top of Yosemite Falls', 'Bridalveil Fall Trail']);
  assert.deepEqual(select(upperPines, {difficulty:'Very challenging'}), []);
  const [route] = select(upperPines, {withinThirty:false, difficulty:'Very challenging'});
  assert.equal(route.name, 'Chilnualna Falls');
  assert.equal(route.hikeMiles, 8.2);
  assert.equal(route.elevationGainFeet, 2400);
  assert.equal(select(upperPines, {difficulty:'Moderate'})[0].elevationGainFeet, 1000);
  assert.equal(route.seconds, 3749.2);
  assert.equal(select('other-campground'), null);
  route.seconds = 1;
  assert.equal(select(upperPines).length, 3);
});

test('the local map snapshots match the retained road evidence', () => {
  const evidence = require('../docs/hiking/evidence/drive-time-pilot.json');
  for (const route of select(upperPines, {withinThirty:false})) {
    const source = evidence.destinations.find(destination => destination.id === (route.accessId || route.id));
    assert.ok(source, route.id);
    assert.equal(route.seconds, source.route.durationSeconds);
    assert.equal(route.roadMeters, source.route.distanceMeters);
    assert.equal(withinThirtyMinutes(route), source.route.eligibilityWhenOpen === 'within-cutoff');
  }
});
