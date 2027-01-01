'use strict';
// 2.74.1, issue #297: BLM's camping layer holds scenic roads and day-use areas. The map lists places to camp.
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const DQ = require('../data-quality.js');
const History = require('../listing-history.js');
const {listingRow} = require('../scripts/build-search-index.js');
const area = (id, name, extra = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-120.8, 44.1]}, properties: {
  id, name, type: 'dispersed', state: 'OR', source: 'Bureau of Land Management', sources: ['Bureau of Land Management'], camping_activity: 'BLM camping area', schema_version: 3,
  fee_status: 'unknown', cost: null, fee_text: null, stay_limit: null, field_provenance: {cost: 'BLM RecAreaFeeDescription'}, ...extra}});
const FREE = {fee_status: 'free', cost: 0, fee_text: 'No fees.', fee_evidence_records: [{source: 'Bureau of Land Management', source_field: 'RecAreaFeeDescription', source_record_id: '16856', text: 'No fees.'}]};
const published = (...args) => DQ.normalizeFeature(area(...args));
const REVIEWED = [['blm-area:624', 'Big Sheep Creek Back Country Byway'], ['blm-area:15183', 'Bradshaw Trail Back Country Byway'], ['blm-area:16856', 'Black Hills Back Country Byway'],
  ['blm-area:10390884', 'Parker Dam Road Back Country Byway'], ['blm-area:621', 'Route 66 Oatman Road Back Country Byway']];

test('a BLM byway is not published, in every spelling BLM uses, and neither is one nobody has reviewed', () => {
  for (const name of ['Lower Crooked River Back Country Byway', 'Pony Express Back Country Byway (BCB)', 'Pony Express National Historic Trail (NHT) Backcountry Byway (BCB), West Access', 'Sutton Mountain Back Country Byway  '])
    assert.equal(published('blm-area:999', name, FREE), null, name);
});
test('the five reviewed roads stay, with the fee unknown and the road wording kept only as evidence', () => {
  for (const [id, name] of REVIEWED) {
    const first = published(id, name, FREE), p = DQ.normalizeFeature(first).properties;
    assert.equal(p.id, id); assert.equal(p.scenic_road, true); assert.equal(p.fee_status, 'unknown'); assert.equal(p.cost, null); assert.equal(p.fee_text, null);
    assert.equal(p.fee_evidence_records[0].text, 'No fees.');
    const row = listingRow(first, DQ, ['OR']); assert.equal(row.m.b, 1); assert.equal(row.m.f, 'unknown');
  }
});
// Codex review of PR 332, 2026-12-31: a rename to "Scenic Byway" brought back the free fee and dropped the warning.
test('a reviewed road keeps its warning and unknown fee whatever BLM calls it', () => {
  for (const [id, reviewed] of REVIEWED) for (const name of [reviewed.replace('Back Country', 'Scenic'), reviewed.replace('Back Country', 'Back-Country'), reviewed.replace('Back Country', 'Backcountry'),
    reviewed.replace(' Back Country Byway', ''), 'Another Back Country Byway']) {
    const first = published(id, name, FREE), again = DQ.normalizeFeature(first);
    for (const {properties: p} of [first, again]) {
      assert.equal(p.name, name); assert.equal(p.scenic_road, true, `${id} ${name}`); assert.equal(p.fee_status, 'unknown', name); assert.equal(p.cost, null); assert.equal(p.fee_text, null);
    }
    const row = listingRow(first, DQ, ['OR']); assert.equal(row.m.b, 1); assert.equal(row.m.f, 'unknown');
  }
});
test('hyphens and dashes in the name do not let an unreviewed byway in', () => {
  for (const name of ['Some Back-Country Byway', 'Some Back Country By-Way', 'Some Backcountry-Byway', 'Some Back\u2011Country Byway', 'Some Back \u2013 Country Byway'])
    assert.equal(published('blm-area:999', name, FREE), null, name);
  for (const id of ['blm-area:6240', 'blm-site:624', 'blm-area:62']) assert.equal('scenic_road' in published(id, 'Big Sheep Creek', FREE).properties, false, 'only the exact record id is reviewed: ' + id);
});
test('a BLM area whose stay limit is day use, or whose description prohibits camping, is not published', () => {
  for (const stay_limit of ['Day Use', 'Day Use ', 'Day Use Only', 'Day use only.']) assert.equal(published('blm-area:5', 'Some Area', {stay_limit}), null, stay_limit);
  for (const name of ['South Fork Walla Walla River ACEC', 'South Fork Walla Walla River']) assert.equal(published('blm-area:15155', name), null, name);
  assert.ok(published('blm-area:5', 'Lakeview', {stay_limit: '14 days in non day-use locations.'}), 'a limit that only mentions day use is not day use');
  assert.equal(published('blm-area:624', REVIEWED[0][1], {stay_limit: 'Day Use'}), null, 'day use outranks the road review');
});
test('other areas, other sources and names that only sound like a road are untouched', () => {
  const plain = published('blm-area:5', 'Fishtrap Recreation Area', {...FREE, stay_limit: '14 days.'}).properties;
  assert.equal(plain.fee_status, 'free'); assert.equal('scenic_road' in plain, false);
  const osm = (type, id, name) => DQ.normalizeFeature({type: 'Feature', geometry: {type: 'Point', coordinates: [-113, 37.2]}, properties: {id: `osm:${type}:${id}`, osm_type: type, osm_id: id, name, tourism: 'camp_site', source: 'openstreetmap', stay_limit: 'Day Use'}});
  assert.ok(osm('way', 920582491, 'Scenic Drive RV Park')); assert.ok(osm('node', 10902336123, 'Zion Scenic Byway Dispersed Camping'));
  assert.ok(osm('node', 7, 'Back Country Byway Camp'), 'the rule reads BLM area records only');
});
test('in the saved catalogue, no BLM area the rule leaves out is listed, and any the site has shown opens a notice', () => {
  const index = JSON.parse(fs.readFileSync('data/campsites/search-index.json', 'utf8')), live = new Map(index.sites.map(s => [s.id, s]));
  const history = History.historyMap(JSON.parse(fs.readFileSync('data/campsites/withdrawn.json', 'utf8')));
  for (const file of fs.readdirSync('data/campsites/agency').filter(f => /^[A-Z]{2}\.geojson$/.test(f)))
    for (const {properties: p} of JSON.parse(fs.readFileSync('data/campsites/agency/' + file, 'utf8')).features)
      if (DQ.notCampingArea(p, p.name.trim())) assert.equal(live.has(p.id), false, p.id);
  for (const id of ['blm-area:10000410', 'blm-area:10003316', 'blm-area:1752', 'blm-area:15155']) assert.ok(history.has(id), id);
  for (const site of live.values()) if (site.m.b) assert.equal(site.m.f, 'unknown', site.id);
});
// 2.76.1: the same problem in the Forest Service feed. Reviewed by record id, because "no camping" there is usually about one trail or lot.
const USFS_DAY_USE = ['usfs:5780', 'usfs:5990', 'usfs:11303', 'usfs:12130', 'usfs:44713', 'usfs:55000', 'usfs:65312', 'usfs:66083', 'usfs:84207'];
const forest = (id, name, extra = {}) => area(id, name, {source: 'US Forest Service', sources: ['US Forest Service'], camping_activity: 'Campground Camping', type: 'established', ...extra});
test('the nine reviewed Forest Service day-use sites are not published, and each opens a notice', () => {
  const live = new Set(JSON.parse(fs.readFileSync('data/campsites/search-index.json', 'utf8')).sites.map(s => s.id));
  const history = History.historyMap(JSON.parse(fs.readFileSync('data/campsites/withdrawn.json', 'utf8')));
  for (const id of USFS_DAY_USE) {
    assert.equal(DQ.normalizeFeature(forest(id, 'Some Campground')), null, id);
    assert.equal(live.has(id), false, id); assert.ok(history.has(id), id);
  }
});
test('a campground that only mentions day use or a closure stays listed', () => {
  assert.ok(DQ.normalizeFeature(forest('usfs:1', 'River Campground', {description: 'The picnic area is day use only. No overnight camping at the trailhead.'})));
  const spruce = JSON.parse(fs.readFileSync('data/campsites/search-index.json', 'utf8')).sites.find(s => s.id === 'usfs:58073');
  assert.equal(spruce.m.o, 'temporarily closed');
});
