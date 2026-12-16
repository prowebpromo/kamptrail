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
