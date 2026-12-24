'use strict';
// The geographic anomaly report is read-only and finds the cases reviewed by hand on 2026-12-17.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const {main} = require('../scripts/geo-anomaly-report.js');
const root = path.join(__dirname, '..');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, p))).digest('hex');

const frozen = require('./fixtures/geo-anomaly-inputs.json').files;
const temporary = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kt-geo-'));

test('the report flags the known cases', () => {
  // The wording, points and names reviewed by hand. The live records can change every week.
  const base = temporary();
  for (const [name, content] of Object.entries(frozen)) {
    fs.mkdirSync(path.dirname(path.join(base, name)), {recursive: true});
    fs.writeFileSync(path.join(base, name), JSON.stringify(content));
  }
  const r = main(temporary(), base);
  const access = id => r.access_language.find(x => x.host === id || x.id === id);
  assert.equal(access('usfs:20610').kind, 'hike_or_walk', 'Sawmill: walk more than a quarter mile');
  assert.equal(access('usfs:41728').kind, 'seasonal_road', 'Cabin Flat: hike-in only during the road closure');
  assert.equal(access('usfs:10982').kind, 'name_only', 'Chula Vista: only the name says walk-in');
  // Restricted listings are labelled, never left looking unreviewed.
  assert.equal(access('osm:node:8866470068').restriction, 'map_point');
  assert.ok(r.shared_pin.some(g => g.listings.some(l => l.id === 'ridb:251835') && g.listings.some(l => l.id === 'ridb:255118')), 'PIN-38 Onion Creek');
  assert.equal(r.area_vs_site.find(x => x.id === 'usfs:9835').metres, 2710, 'Wood Camp');
  // Both Long Point records are disputed. The queue is for unprotected twins only, and it still reports those.
  assert.ok(r.restricted_twin.length > 0, 'unresolved twins are still reported');
  for (const id of ['usfs:11236', 'osm:node:2330847223']) assert.equal(r.restricted_twin.some(x => x.id === id), false, id);
  for (const id of ['usfs:11234', 'ridb:232914']) assert.ok(r.restricted_twin.some(x => x.id === id), id);
});

test('the report on the current catalogue changes no catalogue, ledger or source file and labels every restriction', () => {
  const watched = ['data/campsites/search-index.json', 'docs/destinations/ledger.json', 'data/campsites/destinations.json', 'data/sources/usfs.json', 'data/sources/usfs-infra-keys.json'];
  const before = watched.map(hash);
  const dir = temporary();
  const r = main(dir);
  assert.deepEqual(watched.map(hash), before);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['candidates.csv', 'report.json']);
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/destinations.json'), 'utf8')).entries;
  for (const id of ['usfs:11236', 'osm:node:2330847223']) assert.equal(ledger[id].state, 'disputed');
  for (const check of ['access_language', 'shared_pin', 'same_name_far', 'area_vs_site', 'restricted_twin']) assert.equal(r.counts[check], r[check].length);
  for (const row of r.access_language) assert.equal(row.restriction, ledger[row.host]?.state || '', row.host);
  for (const row of r.area_vs_site) assert.ok(row.metres > 500);
  for (const pair of r.restricted_twin) {
    assert.ok(ledger[pair.restricted]);
    assert.equal(ledger[pair.id], undefined);
  }
});
