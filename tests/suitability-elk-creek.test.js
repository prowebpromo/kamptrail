'use strict';
// Two different campgrounds share the name Elk Creek. Each is identified by its permanent id, location and state,
// and judged from its own site classes (tests/fixtures/elk-creek-facilities.json). Codex review, 2026-12-17.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const DQ = require('../data-quality.js');
const fixture = require('./fixtures/elk-creek-facilities.json');

const byId = Object.fromEntries(fixture.facilities.map(f => [f.id, f]));
const listing = f => ({id: f.id, name: f.name, states: [f.state], site_classes: f.site_classes, ...(f.site_limits ? {site_limits: f.site_limits} : {})});
const judge = (id, filters) => DQ.suitability(listing(byId[id]), DQ.rigCriteria(filters));

test('the two Elk Creek campgrounds are different facilities in different states', () => {
  const [clearwater, gunnison] = [byId['ridb:234505'], byId['ridb:234053']];
  assert.ok(clearwater && gunnison);
  assert.deepEqual([clearwater.facility_id, clearwater.state], ['234505', 'ID']);
  assert.deepEqual([gunnison.facility_id, gunnison.state], ['234053', 'CO']);
  assert.match(clearwater.agency, /Forest Service.*Clearwater/);
  assert.match(gunnison.agency, /National Park Service.*Curecanti/);
  // About 700 km apart: no tolerance could make them one place.
  const km = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
  assert.ok(km(clearwater, gunnison) > 600);
});

test('Elk Creek, Clearwater NF (ridb:234505, ID): 13 sites for any rig at 35 ft with electric, amperage unknown, no fifth-wheel fit', () => {
  const any = judge('ridb:234505', {rigLength: 35, hookups: ['electric']});
  assert.deepEqual([any.state, any.qualifying, any.counts.fits, any.counts.caveat], ['fits', 13, 11, 2]);
  assert.ok(any.notes.includes('amperage_unknown'));
  const fifth = judge('ridb:234505', {rigSize: 'fifth_wheel', rigLength: 35, hookups: ['electric']});
  assert.deepEqual([fifth.state, fifth.qualifying], ['alternative', 0]);
});

test('Elk Creek, Curecanti NRA (ridb:234053, CO, Gunnison pilot): 28 sites for any rig at 35 ft with 50-amp electric, no fifth-wheel fit', () => {
  const any = judge('ridb:234053', {rigLength: 35, hookups: ['electric']});
  assert.deepEqual([any.state, any.qualifying], ['fits', 28]);
  // Every qualifying site lists 50 amps. Four other electric sites list no amperage and do not qualify.
  const c = DQ.rigCriteria({rigLength: 35, hookups: ['electric']});
  const qualifying = byId['ridb:234053'].site_classes.filter(k => DQ.suitability({site_classes: [k]}, c).qualifying > 0);
  assert.equal(qualifying.reduce((n, k) => n + k[0], 0), 28);
  assert.ok(qualifying.every(k => k[4] === 50));
  const fifth = judge('ridb:234053', {rigSize: 'fifth_wheel', rigLength: 35});
  assert.deepEqual([fifth.qualifying, fifth.counts.alternative, fifth.counts.conflict, fifth.counts.unknown], [0, 36, 37, 61]);
  assert.equal(fifth.state, 'alternative');
});

// Notes describe the sites that qualify, when any do (Codex review, 2026-12-17).
test('Elk Creek, Curecanti NRA (ridb:234053): no amperage warning, because every qualifying site lists 50 amps', () => {
  const any = judge('ridb:234053', {rigLength: 35, hookups: ['electric']});
  assert.equal(any.qualifying, 28);
  assert.ok(!any.notes.includes('amperage_unknown') && !any.notes.includes('amperage_mixed'), any.notes.join());
  // A conflict elsewhere in the campground is not a note about the qualifying sites.
  assert.ok(!any.notes.includes('vehicle_shorter'), any.notes.join());
  assert.ok(!/amperage/i.test(DQ.suitabilityText(any, DQ.rigCriteria({rigLength: 35, hookups: ['electric']}))));
});

test('Elk Creek, Clearwater NF (ridb:234505): the qualifying sites keep their own amperage and driveway notes', () => {
  const any = judge('ridb:234505', {rigLength: 35, hookups: ['electric']});
  assert.deepEqual(any.notes, ['amperage_unknown', 'driveway_below_vehicle']);
});
