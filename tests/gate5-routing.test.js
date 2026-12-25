'use strict';
// Tahoe handoff v2, Gate 5 (Codex, 2026-12-17). At b828b33 these four ids were routable listed points. Each is now
// withheld by id, by legacy alias, and (Preston Valley's shared pin) by saved coordinates. Outbound directions are
// never offered. A positive control proves an ordinary listing is still routable.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const DQ = require('../data-quality.js');
const ledger = JSON.parse(fs.readFileSync('data/campsites/destinations.json', 'utf8'));
const sites = new Map(JSON.parse(fs.readFileSync('data/campsites/search-index.json', 'utf8')).sites.map(s => [s.id, s]));
// Ordinary listings the review named as neighbours and controls. They are not on the ledger, so a refresh may move,
// rename or withdraw them. Their reviewed names and points are kept here. Restricted listings read the live index,
// because the ledger's pins are built from it and the build stops when one is missing.
const REVIEWED = new Map(Object.entries({
  'usfs:11234': {name: 'Long Point Campground', lng: -120.578346, lat: 40.178338},
  'ridb:232914': {name: 'LONG POINT (CA)', lng: -120.5783333, lat: 40.1783333},
  'ridb:232769': {name: 'FALLEN LEAF CAMPGROUND', lng: -120.046995, lat: 38.926376},
  'usfs:10990': {name: 'Mt. Pinos Campground', lng: -119.107234, lat: 34.810005},
}));
const at = (id, extra = {}) => { const s = REVIEWED.get(id) || sites.get(id); return [{id, name: s.name, ...extra}, [s.lng, s.lat]]; };
const FOUR = ['ridb:247316', 'usfs:10982', 'usfs:20610', 'osm:node:2330847223'];

test('the four Gate 5 ids are withheld, with their original identities kept', () => {
  assert.equal(DQ.setDestinationLedger(ledger), true);
  try {
    for (const id of FOUR) {
      const d = DQ.destination(...at(id));
      assert.deepEqual([id, d.state, d.routable], [id, 'disputed', false]);
      const [p, c] = at(id), a = DQ.routingAction(p, c[1], c[0]);
      assert.notEqual(a.kind, 'directions', id);
      assert.doesNotMatch(a.href, /\/dir\/|destination=/, id);
      assert.ok(sites.has(id), 'the listing keeps its id');
    }
  } finally { DQ.setDestinationLedger(null); }
});

test('a stop saved under a legacy id or only as the shared pin is withheld too', () => {
  assert.equal(DQ.setDestinationLedger(ledger), true);
  try {
    const pin = [sites.get('ridb:247316').lng, sites.get('ridb:247316').lat];
    assert.equal(DQ.destination({id: 'usfs:9598', name: 'Preston Valley'}, pin).routable, false, 'Preston Valley legacy id');
    assert.equal(DQ.destination({id: 'usfs:9598'}, [-100, 40]).routable, false, 'legacy id alone, any coordinates');
    assert.equal(DQ.destination({id: 'osm:way:42486334'}, [-119.266715, 37.955946]).routable, false, 'Sawmill legacy id');
    assert.equal(DQ.destination({id: 'spot', name: 'Dropped pin'}, pin).routable, false, 'a saved point at the shared pin');
    assert.equal(DQ.destination({id: 'spot'}, [pin[0] + 0.001, pin[1]]).routable, true, '90 m away is a different place');
    // Related listings the handoff keeps routable stay routable: the Forest Service and Recreation.gov Long Point.
    for (const id of ['usfs:11234', 'ridb:232914']) assert.equal(DQ.destination(...at(id)).routable, true, id);
    // Positive control: an ordinary campground is still routable.
    assert.equal(DQ.destination(...at('ridb:232769')).routable, true);
    assert.deepEqual(DQ.routeEligibility([{properties: {id: 'ridb:232769'}, geometry: {coordinates: at('ridb:232769')[1]}}, {properties: at('ridb:247316')[0], geometry: {coordinates: at('ridb:247316')[1]}}]).blocked.map(b => b.id), ['ridb:247316']);
  } finally { DQ.setDestinationLedger(null); }
});

test('the app validator refuses aliases or pins that point at no entry', () => {
  assert.equal(DQ.setDestinationLedger({...ledger, aliases: {'usfs:1': 'nope'}}), false);
  assert.equal(DQ.setDestinationLedger({...ledger, pins: [{id: 'ridb:247316', point: [999, 0]}]}), false);
  assert.equal(DQ.setDestinationLedger({...ledger, pins: [{id: 'nope', point: [0, 0]}]}), false);
  DQ.setDestinationLedger(null);
});

test('both Chula Vista campsite pins stay blocked after losing the listing ID, without blocking Mount Pinos', () => {
  assert.equal(DQ.setDestinationLedger(ledger), true);
  try {
    for (const [id, state] of [['usfs:10982', 'disputed'], ['osm:way:227076661', 'map_point']]) {
      const [, point] = at(id);
      assert.equal(DQ.destination({id}, [-100, 40]).state, state);
      const saved = DQ.destination({id: 'spot'}, point);
      assert.deepEqual([saved.state, saved.routable, saved.point], [state, false, point]);
      assert.doesNotMatch(DQ.routingAction({}, point[1], point[0]).href, /\/dir\/|destination=/);
    }
    assert.equal(DQ.destination(...at('usfs:10990')).routable, true);
  } finally { DQ.setDestinationLedger(null); }
});
