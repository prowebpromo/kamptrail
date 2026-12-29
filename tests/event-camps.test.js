'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const DQ = require('../data-quality.js');
const History = require('../listing-history.js');
const {CampsiteMerger} = require('../scripts/merge_campsite_data.js');
const {buildHistory} = require('../scripts/build-listing-history.js');
const {check} = require('../scripts/check-id-continuity.js');

const camp = (extra = {}, id = 5) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-119.21, 40.78]}, properties: {
  id: 'osm:node:' + id, osm_id: id, osm_type: 'node', name: 'Theme Camp', tourism: 'camp_site', source: 'openstreetmap', state: 'NV',
  source_retrieved_at: '2026-12-27T11:09:38Z', ...extra}});
const published = extra => DQ.normalizeFeature(camp(extra), {state: 'NV'}) !== null;

test('a place whose end date had passed at its source read is not published', () => {
  for (const end_date of ['2026-09-07', '2025-09-04', '2026-11', '2025']) assert.equal(published({end_date}), false, end_date);
});
test('a later, same-day or unreadable end date does not remove a campground by itself', () => {
  for (const end_date of ['2026-12-27', '2027-09-07', '2026-12', '2026', 'soon', '~2010', '2026-13-01', '2026-02-30', '']) assert.equal(published({end_date}), true, end_date);
  assert.equal(published({end_date: '2025-09-04', source_retrieved_at: null}), true, 'an unknown read date proves nothing');
});
test('a later end date with no tents, no RVs and no cabins is an event camp', () => {
  const none = {tents: 'no', caravans: 'no', cabins: 'no'};
  assert.equal(published({...none, end_date: '2027-09-07'}), false);
  assert.equal(published({...none, end_date: '2027-09-07', tents: 'yes'}), true);
  assert.equal(published(none), true, 'without an end date the tags alone remove nothing');
});
test('the two reviewed camps are matched by id and name together', () => {
  assert.equal(published({id: 'osm:node:14025117429', osm_id: 14025117429, name: 'Palinka Lounge'}), false);
  assert.equal(published({id: 'osm:node:14025117429', osm_id: 14025117429, name: 'Another Camp'}), true);
  assert.equal(published({name: 'Palinka Lounge'}), true);
});
test('an absorbed element never lends its end date to the listing that keeps it', () => {
  const merger = new CampsiteMerger();
  const kept = camp({}, 1).properties, absorbed = camp({end_date: '2025-09-04'}, 2).properties;
  assert.equal(Object.hasOwn(merger.mergeProperties(kept, absorbed), 'end_date'), false);
  assert.equal(merger.mergeProperties(absorbed, kept).end_date, '2025-09-04');
});
test('an ended camp is archived with its own date and its id keeps resolving', () => {
  const before = camp(), after = camp({end_date: '2026-09-07'});
  const previousIndex = {sites: [{id: 'osm:node:5', legacy_ids: [], name: 'Theme Camp', lat: 40.78, lng: -119.21, states: ['NV']}]};
  const history = buildHistory({previousIndex, currentIndex: {sites: []}, previousRecords: [{feature: before, state: 'NV'}], currentRecords: [{feature: after, state: 'NV'}],
    scopes: new Set(['osm:NV']), archivedAt: '2026-12-29T00:00:00.000Z'});
  assert.equal(history.listings[0].source_end_date, '2026-09-07');
  assert.equal(history.listings[0].reason, 'no_longer_in_current_catalogue', 'a reason older pages accept');
  assert.equal(check(previousIndex, {sites: []}, history).lost.length, 0);
  for (const bad of ['2026-9-7', '2026-09-07T00:00:00Z', 5]) assert.throws(() => History.validateHistory({version: 1, listings: [{...history.listings[0], source_end_date: bad}]}));
});
test('no published listing has an end date in the past, and every retired camp opens a notice', () => {
  const index = JSON.parse(fs.readFileSync('data/campsites/search-index.json', 'utf8')), live = new Set(index.sites.map(s => s.id));
  const history = History.historyMap(JSON.parse(fs.readFileSync('data/campsites/withdrawn.json', 'utf8')));

  for (const file of fs.readdirSync('data/campsites').filter(f => /^[A-Z]{2}_merged\.geojson$/.test(f)))
    for (const {properties: p} of JSON.parse(fs.readFileSync('data/campsites/' + file, 'utf8')).features)
      if (DQ.temporaryPlace(p, String(p.name || '').trim())) { assert.equal(live.has(p.id), false, p.id); assert.ok(history.has(p.id), p.id); }

});
