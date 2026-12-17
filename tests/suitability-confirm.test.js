'use strict';
// 2.62.1: a site whose own equipment length fits but whose driveway is shorter than the rig is a possible
// physical-access conflict. It is counted apart, as needing confirmation, and never in the documented-match count.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const DQ = require('../data-quality.js');
const lakeFork = require('./fixtures/lake-fork-234054.json');
const cls = (n, eq, veh = 0, drv = 0) => [n, eq, veh, drv, 0, 0, 0, 0];
const trailer = len => [-1, len, -1, -1, -1, -1, -1];

test('Lake Fork, 30 ft travel trailer: 64 documented matches, 4 short driveways apart (Codex reconciliation)', () => {
  const c = DQ.rigCriteria({rigLength: 30, rigSize: 'trailer'});
  const r = DQ.suitability({site_classes: lakeFork.site_classes}, c);
  assert.deepEqual([r.state, r.qualifying, r.counts.fits, r.counts.caveat, r.counts.confirm], ['fits', 64, 64, 0, 4]);
  assert.equal(r.counts.no, 5, 'tent-only sites');
  assert.ok(!r.notes.includes('driveway_short'), 'the qualifying sites carry no driveway note');
  assert.equal(DQ.suitabilityText(r, c), '64 sites list 30 ft or more for a travel trailer. 4 more sites need confirmation: their driveways are shorter than your rig.');
});

test('a campground whose only length matches have short driveways needs confirmation and is not a match', () => {
  const c = DQ.rigCriteria({rigLength: 30, rigSize: 'trailer'});
  const p = {site_classes: [cls(3, trailer(30), 0, 28), cls(1, trailer(30), 0, 29)]};
  const r = DQ.suitability(p, c);
  assert.deepEqual([r.state, r.qualifying, r.counts.confirm], ['confirm', 0, 4]);
  assert.equal(DQ.suitabilityText(r, c), '4 sites list 30 ft or more for a travel trailer, but their driveways are shorter than your rig. Confirm with the campground.');
  const one = DQ.suitability({site_classes: [cls(1, trailer(30), 0, 28)]}, c);
  assert.equal(DQ.suitabilityText(one, c), '1 site lists 30 ft or more for a travel trailer, but its driveway is shorter than your rig. Confirm with the campground.');
  // Not listed by default. Listed, labelled, only when the camper includes unknown evidence.
  const feature = {properties: p};
  assert.deepEqual(DQ.applyFilters([feature], {rigLength: 30, rigSize: 'trailer'}), []);
  assert.deepEqual(DQ.filterBuckets([feature], {rigLength: 30, rigSize: 'trailer'}).unknown, [feature]);
  assert.deepEqual(DQ.applyFilters([feature], {rigLength: 30, rigSize: 'trailer', rigIncludeUnknown: true}), [feature]);
});

test('a driveway shorter than the listed vehicle, but long enough for the rig, stays a caveat in the count', () => {
  const c = DQ.rigCriteria({rigLength: 30, rigSize: 'trailer'});
  const r = DQ.suitability({site_classes: [cls(2, trailer(40), 40, 35)]}, c);
  assert.deepEqual([r.state, r.qualifying, r.counts.confirm, r.notes], ['caveat', 2, 0, ['driveway_below_vehicle']]);
});

test('approach restrictions are attached for display and never change campsite suitability', () => {
  const table = {'1': {t: 1, r: 1, L: 40, v: [cls(1, [-1, -1, 40, -1, -1, -1, -1], 40, 40)], ar: [["Vehicles exceeding 35'9\" long will not be allowed on the Zion Mt Carmel Highway.", 'Recreation.gov campground notice']]}};
  const plain = {'1': {...table['1'], ar: undefined}};
  const f = s => DQ.attachSiteDetails({properties: {facility_id: '1'}}, s).properties;
  const withRoad = f(table), without = f(plain);
  assert.deepEqual(withRoad.approach_restrictions, [{text: "Vehicles exceeding 35'9\" long will not be allowed on the Zion Mt Carmel Highway.", source: 'Recreation.gov campground notice'}]);
  assert.equal(without.approach_restrictions, undefined);
  const c = DQ.rigCriteria({rigLength: 35, rigSize: 'fifth_wheel'});
  assert.deepEqual(DQ.suitability(withRoad, c), DQ.suitability(without, c));
  assert.equal(DQ.suitability(withRoad, c).state, 'fits');
  // Malformed entries are dropped.
  assert.equal(f({'1': {...table['1'], ar: [[42, 'x'], ['', 'y'], ['x'.repeat(301), 'z']]}}).approach_restrictions, undefined);
});
