const test = require('node:test');
const assert = require('node:assert/strict');
const {select, withinThirtyMinutes, heldRoutes, parkingStop} = require('../trail-drive-times.js');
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
  const [route] = select(upperPines, {maximumDriveMinutes:null, difficulty:'Very challenging'});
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
  for (const route of select(upperPines, {maximumDriveMinutes:null})) {
    const source = evidence.destinations.find(destination => destination.id === (route.accessId || route.id));
    assert.ok(source, route.id);
    assert.equal(route.seconds, source.route.durationSeconds);
    assert.equal(route.roadMeters, source.route.distanceMeters);
    assert.equal(withinThirtyMinutes(route), source.route.eligibilityWhenOpen === 'within-cutoff');
  }
});

test('rural drive budgets include longer options and parking exports as a non-campground stop', () => {
  assert.equal(select(upperPines, {maximumDriveMinutes:60, difficulty:'Very challenging'}).length, 0);
  const [hike] = select(upperPines, {maximumDriveMinutes:90, difficulty:'Very challenging'});
  assert.equal(hike.name, 'Chilnualna Falls');
  const stop = parkingStop(hike);
  assert.equal(stop.properties.type, 'spot');
  assert.deepEqual(stop.geometry.coordinates, [-119.6347466, 37.5481341]);
  const [columbia, falls] = select(upperPines);
  assert.equal(parkingStop(columbia).properties.id, parkingStop(falls).properties.id);
});

test('Horsethief has no reviewed options within 30 minutes and four within 60', () => {
  const camp = 'osm:relation:17579544';
  assert.deepEqual(select(camp), []);
  assert.deepEqual(select(camp, {maximumDriveMinutes:60}).map(hike=>hike.name), ['Grandstaff Canyon','Syncline Loop','Mill Creek North Fork','Corona Arch']);
  assert.deepEqual(select(camp, {maximumDriveMinutes:60,difficulty:'Strenuous'}).map(hike=>hike.name), ['Syncline Loop']);
  const destinations = [
    ...require('../docs/hiking/evidence/drive-time-horsethief.json').destinations,
    ...require('../docs/hiking/evidence/drive-time-moab-additional.json').destinations
  ];
  assert.deepEqual(select(camp, {maximumDriveMinutes:60,difficulty:'Strenuous',includeUnrated:true}).map(hike=>hike.name),
    ['Grandstaff Canyon','Syncline Loop','Mill Creek North Fork']);
  for (const hike of select(camp, {maximumDriveMinutes:60})) {
    const access = destinations.find(destination => destination.id === (hike.accessId || hike.id));
    assert.ok(access, hike.id);
    assert.equal(hike.seconds, access.route.durationSeconds);
    assert.equal(hike.roadMeters, access.route.distanceMeters);
    assert.deepEqual(hike.parkingPoint, access.requestedLocation);
  }
});

test('closed origins cannot qualify or offer a parking stop at any drive budget', () => {
  const redCanyon = 'osm:way:174308605';
  const westDolores = 'ridb:233251';
  for (const campground of [redCanyon, westDolores]) {
    for (const maximumDriveMinutes of [30, 60, 90, null]) {
      assert.deepEqual(select(campground, {maximumDriveMinutes}), []);
    }
  }
  const held = heldRoutes(redCanyon);
  const evidence = require('../docs/hiking/evidence/drive-time-red-canyon.json');
  for (const route of held.filter(route => route.accessId)) {
    const access = evidence.destinations.find(destination => destination.id === route.accessId);
    assert.ok(access);
    assert.equal(route.seconds, access.route.durationSeconds);
    assert.equal(route.roadMeters, access.route.distanceMeters);
  }
  assert.equal(held.find(route=>route.name==='Golden Wall via Buckhorn').seconds, undefined);
  const colorado = heldRoutes(westDolores);
  assert.equal(colorado.length, 4);
  const evidenceColorado = require('../docs/hiking/evidence/drive-time-west-dolores.json');
  const geyser = evidenceColorado.destinations.find(destination => destination.id === colorado[0].accessId);
  assert.equal(geyser.route.currentEligibility, 'withheld-operator-closure');
  assert.equal(colorado[0].seconds, geyser.route.durationSeconds);
});
