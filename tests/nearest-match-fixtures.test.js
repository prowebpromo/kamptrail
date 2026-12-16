'use strict';
// Regression fixtures from Codex's Gunnison source comparison (2026-12-16): joining an INFRA site to the nearest
// Recreation Opportunities point picks the wrong facility four times. The exact agency key never does.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {buildLinks, meters} = require('../scripts/build-identity-links.js');
const fixture = require('./fixtures/gunnison-nearest-mismatch.json');

const point = ([lat, lng]) => ({lat, lng});
const site = (id, name, [lat, lng]) => ({id, legacy_ids: [], name, states: ['CO'], lat, lng, m: {f: 'unknown', t: 'established'}});
const record = (id, [lat, lng], name) => [id, {type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id, name}}];

test('the fixture bites: the nearest opportunity point is a different facility four times', () => {
  const wrong = [];
  for (const facility of fixture.facilities) {
    const ranked = fixture.facilities.map(other => ({recareaid: other.recareaid, m: meters(point(facility.infra), point(other.opportunity))})).sort((a, b) => a.m - b.m);
    // The fixture's own offsets reproduce from its coordinates, to within two metres.
    assert.ok(Math.abs(meters(point(facility.infra), point(facility.opportunity)) - facility.own_offset_m) < 2, facility.name);
    if (ranked[0].recareaid !== facility.recareaid) {
      wrong.push([facility.site_cn, ranked[0].recareaid]);
      assert.equal(ranked[0].recareaid, facility.nearest_wrong_recareaid, facility.name);
      assert.ok(Math.abs(ranked[0].m - facility.nearest_wrong_m) < 2, facility.name);
    }
  }
  assert.deepEqual(wrong, [['9390.001191', '33290'], ['9391.001191', '33434'], ['9392.001191', '33536'], ['11598.001191', '33534']]);
});

test('the link builder pairs by the exact agency key, in either read order, and never by the nearest point', () => {
  const listed = fixture.facilities.filter(facility => facility.ridb);
  const data = reverse => {
    const sites = [], records = [], keys = [], infraSites = {};
    for (const facility of fixture.facilities) {
      sites.push(site('usfs:' + facility.recareaid, facility.opportunity_name, facility.opportunity));
      records.push(record('usfs:' + facility.recareaid, facility.opportunity, facility.opportunity_name));
      keys.push([facility.recareaid, facility.site_cn]);
      if (facility.ridb) {
        sites.push(site('ridb:' + facility.ridb, facility.name.toUpperCase(), facility.infra));
        records.push(record('ridb:' + facility.ridb, facility.infra, facility.name.toUpperCase()));
        infraSites[facility.site_cn] = {rec1stop_id: facility.ridb, site_name: facility.name.toUpperCase(), public_site_name: facility.name, type: 'CAMPGROUND', lat: facility.infra[0], lng: facility.infra[1]};
      }
    }
    if (reverse) { sites.reverse(); records.reverse(); keys.reverse(); }
    return {sites, records: new Map(records), infra: {keys: Object.fromEntries(keys), sites: reverse ? Object.fromEntries(Object.entries(infraSites).reverse()) : infraSites}};
  };
  const forward = buildLinks(data(false)), reversed = buildLinks(data(true));
  assert.equal(JSON.stringify(forward), JSON.stringify(reversed));
  const pairs = [...forward.tier1, ...forward.held].map(row => [row.usfs_record, row.ridb_record]).sort();
  assert.deepEqual(pairs, listed.map(facility => ['usfs:' + facility.recareaid, 'ridb:' + facility.ridb]).sort());
  // None of the four nearest-point pairings appears anywhere in the output.
  for (const facility of fixture.facilities) {
    if (!facility.nearest_wrong_recareaid || !facility.ridb) continue;
    assert.ok(!pairs.some(([usfs, ridb]) => usfs === 'usfs:' + facility.nearest_wrong_recareaid && ridb === 'ridb:' + facility.ridb), facility.name);
  }
  // Soap Creek Corral has no Recreation.gov facility. It is linked to nothing, though the developed campground is 143 m away.
  assert.ok(!pairs.some(([usfs]) => usfs === 'usfs:33536'));
  // A key establishes the relationship, not the destination: North Bank and One Mile sit over 500 m from their
  // linked point, so neither link is automatic.
  for (const id of ['usfs:33434', 'usfs:33452']) {
    const link = forward.tier1.find(row => row.usfs_record === id);
    assert.equal(link.automatic, false, id);
    assert.ok(link.not_automatic_reasons.some(text => /^the Forest Service point is \d+(\.\d)? m from the Recreation\.gov point/.test(text)), id);
  }
  // Without the keys nothing is linked, however near the points are.
  const noKeys = data(false); noKeys.infra = {keys: {}, sites: {}};
  assert.deepEqual(buildLinks(noKeys).tier1, []);
});
