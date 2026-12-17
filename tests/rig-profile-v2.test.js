'use strict';
// 2.61.0: My Rig names the equipment type, and the filters carry the travel combination length.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const P = require('../rig-profile.js');

const v1 = (category = 'trailer') => ({format: 'kamptrail-rig-profile', schemaVersion: 1, id: '50c56c9d-7bbc-4d5e-8d4b-84049e903313', name: 'Tow rig',
  createdAt: '2026-10-30T12:00:00.000Z', updatedAt: '2026-10-30T12:00:00.000Z', displayUnits: {length: 'ft', weight: 'lb'},
  rig: {category, travelLengthMm: 16764, campsiteFitLengthMm: 10668, heightMm: null, widthMm: null, weightKg: null},
  campsite: {cost: 'all', type: 'all', amenities: [], hookups: ['electric'], includeUnknownLength: false}});

test('schema 2 offers every equipment type, fifth wheel included', () => {
  const p = P.create();
  assert.equal(p.schemaVersion, 2);
  for (const category of ['all', 'tent', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van']) {
    const q = structuredClone(p); q.rig.category = category;
    assert.equal(P.validate(q).rig.category, category);
  }
  const bad = structuredClone(p); bad.rig.category = 'rv';
  assert.throws(() => P.validate(bad));
});

test('a schema 1 profile or import is upgraded without promoting a generic trailer to a subtype', () => {
  for (const category of ['all', 'tent', 'trailer']) {
    const up = P.parse(JSON.stringify(v1(category)));
    assert.equal(up.schemaVersion, 2);
    assert.equal(up.rig.category, category);
    assert.equal(up.rig.travelLengthMm, 16764);
  }
  const disk = new Map([['kt_rig_profile_v1', JSON.stringify(v1())]]);
  const store = P.createStore({getItem: k => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v), removeItem: k => disk.delete(k)});
  assert.equal(store.get()?.rig.category, 'trailer');
});

test('filters from a profile carry type, fit length, travel length and hookups', () => {
  const p = P.parse(JSON.stringify(v1('trailer')));
  p.rig.category = 'fifth_wheel';
  const f = P.toFilters(p);
  assert.equal(f.rigSize, 'fifth_wheel');
  assert.equal(f.rigLength, 35);
  assert.equal(f.travelLength, 55);
  assert.deepEqual(f.hookups, ['electric']);
  const none = structuredClone(p); none.rig.travelLengthMm = null;
  assert.equal(P.toFilters(none).travelLength, 0);
});

// Codex review of #250 (2026-12-16): an equipment type chosen in Filters never inherits another type's saved wording,
// and wording from the saved profile is labelled with an action to apply it.
test('the resolved rig: filters first, the saved profile only when compatible, and labelled when used', () => {
  const fs = require('node:fs'), vm = require('node:vm'), DQ = require('../data-quality.js');
  const context = {DataQuality: DQ, document: {getElementById: () => null, createElement: () => ({})}, localStorage: {getItem: () => null, setItem() {}, removeItem() {}},
    CustomEvent: class {}, KampTrailRigProfile: P, dispatchEvent: () => {}, KampTrailData: {updateFilters: () => {}}};
  context.window = context; vm.createContext(context); vm.runInContext(fs.readFileSync('filters.js', 'utf8'), context);
  const F = context.KampTrailFilters;
  const saved = P.parse(JSON.stringify(v1('trailer'))); saved.rig.category = 'fifth_wheel';
  const base = {rigSize: 'all', rigLength: 0, hookups: [], rigIncludeUnknown: false};
  // No rig in Filters: the saved profile drives the wording, and says so.
  const fromProfile = F.rigCriteria(base, saved);
  assert.deepEqual([fromProfile.source, fromProfile.type, fromProfile.lengthFt], ['profile', 'fifth_wheel', 35]);
  const r = DQ.suitability({site_classes: [[2, [-1, -1, 40, -1, -1, -1, -1], 0, 0, 1, 0, 0, 0]]}, fromProfile);
  assert.match(F.rigFitText(r, fromProfile), /^Based on My rig: 2 sites list 35 ft or more for a fifth wheel/);
  // A different type chosen alone in Filters: no profile wording at all.
  for (const rigSize of ['trailer', 'motorhome', 'tent']) {
    const own = F.rigCriteria({...base, rigSize}, saved);
    assert.deepEqual([own.source, own.type, own.lengthFt, own.siteActive], ['none', rigSize, 0, false], rigSize);
  }
  // The same type chosen alone: the profile's length and hookups apply to it.
  assert.equal(F.rigCriteria({...base, rigSize: 'fifth_wheel'}, saved).source, 'profile');
  // A length or hookup in Filters always wins, and is not labelled.
  const own = F.rigCriteria({...base, rigLength: 30}, saved);
  assert.deepEqual([own.source, own.type, own.lengthFt], ['filters', 'all', 30]);
  assert.ok(!/My rig/.test(F.rigFitText(DQ.suitability({site_classes: [[1, [40, -1, -1, -1, -1, -1, -1], 0, 0, 0, 0, 0, 0]]}, own), own)));
  // No profile: nothing to inherit.
  assert.equal(F.rigCriteria({...base, rigSize: 'fifth_wheel'}, null).source, 'none');
});
