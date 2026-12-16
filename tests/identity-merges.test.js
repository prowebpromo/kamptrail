'use strict';
// 2.60.4: the reviewed merge ledger joins listings an agency's own records state are one place.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const DQ = require('../data-quality.js');
const Merges = require('../scripts/build-identity-merges.js');
const {identityHosts} = require('../scripts/build-identity-hosts.js');
const {check} = require('../scripts/check-id-continuity.js');
const {buildHistory} = require('../scripts/build-listing-history.js');
const {readDeclaredHosts} = require('../scripts/build-search-index.js');
const root = path.resolve(__dirname, '..'), dir = path.join(root, 'data/campsites');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

// Source-shaped records. One Mile as the two agencies publish it: different names, 98 m apart.
const ridb = (id, name, lat, lng, extra = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id: 'ridb:' + id, facility_id: String(id), name, type: 'established', cost: null, source: 'recreation.gov', state: 'CO', ...extra}});
const usfs = (id, name, lat, lng, extra = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id: 'usfs:' + id, name, type: 'established', source: 'US Forest Service', camping_classification: 'campsite', camping_evidence: 'agency_camping_activity', state: 'CO', ...extra}});
const real = id => { for (const file of ['CO_merged.geojson', 'agency/CO.geojson']) { const found = read(file).features.find(f => f.properties.id === id); if (found) return structuredClone(found); } throw new Error('fixture record missing: ' + id); };
const dedupe = (features, declared) => DQ.cleanAndDedupeGeoJSON({type: 'FeatureCollection', features}, {includeUnverified: true, ...(declared ? {declaredHosts: new Map(declared)} : {})}).features;
const shape = features => features.map(f => [f.properties.id, [...(f.properties.legacy_ids || [])].filter(id => id !== f.properties.id).sort()]).sort();
const entry = (absorbed, host, extra = {}) => ({absorbed, host, tier: 1, basis: 'infra_cn', evidence: {infra_cn: '9391.001191'}, approved_by: 'Owner decision', approved_on: '2026-12-14', applied_in: '2.60.4', ...extra});

test('One Mile: the declared merge joins the two agency records in either order', () => {
  const pair = () => [real('ridb:232156'), real('usfs:33452')];
  assert.deepEqual(shape(dedupe(pair())), [['ridb:232156', []], ['usfs:33452', []]], 'name and distance alone do not join them');
  const declared = [['usfs:33452', 'ridb:232156']];
  const forward = dedupe(pair(), declared), reversed = dedupe(pair().reverse(), declared);
  for (const result of [forward, reversed]) {
    assert.deepEqual(shape(result), [['ridb:232156', ['usfs:33452']]]);
    const p = result[0].properties;
    // The host keeps its own name, point and type. The member is recorded as a declared member.
    assert.deepEqual([p.name, result[0].geometry.coordinates, p.type], ['ONE MILE', [-106.7591667, 38.7272222], 'established']);
    assert.deepEqual(p.declared_members, ['usfs:33452']);
    // A fee the host lacked is adopted with its source record named, never as the host's own statement.
    if (p.fee_status !== 'unknown') assert.equal(p.fee_source_record_id, 'usfs:33452');
  }
  assert.deepEqual(JSON.stringify(forward[0].properties), JSON.stringify(reversed[0].properties));
});

test('a declared merge never moves type', () => {
  const a = ridb(1, 'ALPHA', 40, -105, {type: 'established', fee_status: 'paid'}), b = usfs(2, 'Alpha Camp - X RD', 40.001, -105, {type: 'dispersed', fee_status: 'free'});
  for (const order of [[a, b], [b, a]]) {
    const [merged] = dedupe(structuredClone(order), [['usfs:2', 'ridb:1']]);
    assert.equal(merged.properties.id, 'ridb:1');
    // The host's type is what its own record gives it alone. The member's type is not taken.
    const alone = dedupe([structuredClone(a)])[0].properties, memberAlone = dedupe([structuredClone(b)])[0].properties;
    assert.equal(merged.properties.type, alone.type);
    assert.notEqual(memberAlone.type, alone.type);

  }
});

test('a declared merge is skipped unless both listings are present as heads of their own listing', () => {
  const host = () => ridb(1, 'ALPHA', 40, -105), member = () => usfs(2, 'Alpha Camp - X RD', 40.001, -105);
  // The host has not loaded: the member stays its own listing.
  assert.deepEqual(shape(dedupe([member()], [['usfs:2', 'ridb:1']])), [['usfs:2', []]]);
  assert.deepEqual(shape(dedupe([host()], [['usfs:2', 'ridb:1']])), [['ridb:1', []]]);
  // A record with a declared host goes only there. A same-name record 12 m away neither takes it nor is taken by it,
  // whichever arrives first, so a later source record cannot pull a merged listing apart.
  const other = () => usfs(3, 'Alpha Camp - X RD', 40.0011, -105);
  assert.deepEqual(shape(dedupe([other(), member()])), [['usfs:3', ['usfs:2']]], 'without the ledger the two join by name');
  for (const order of [[other(), member(), host()], [member(), other(), host()], [host(), other(), member()], [member(), host(), other()]]) {
    assert.deepEqual(shape(dedupe(order, [['usfs:2', 'ridb:1']])), [['ridb:1', ['usfs:2']], ['usfs:3', []]]);
  }
  // The ledger names the direction. It never elects the absorbed listing as host.
  assert.deepEqual(shape(dedupe([member(), host()], [['usfs:2', 'ridb:1']])), [['ridb:1', ['usfs:2']]]);
});

test('a BLM point is never merged, by the ledger or by the join', () => {
  const point = id => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-105, 40.0005]}, properties: {id: 'blm-site:' + id, name: 'ALPHA', type: 'dispersed', source: 'Bureau of Land Management', source_description: 'Campsite - Primitive - Non Reservable - No Fee', state: 'CO'}});
  const a = 'fadba210-33dd-4727-a096-85ee809999e2';
  for (const declared of [[['blm-site:' + a, 'ridb:1']], [['ridb:1', 'blm-site:' + a]]]) {
    assert.throws(() => Merges.validate({version: 1, merges: [entry(...declared[0])]}), /A BLM point is never merged/);
    const result = dedupe([ridb(1, 'ALPHA', 40, -105), point(a)], declared);
    assert.equal(result.length, 2);
    assert.ok(result.every(f => !(f.properties.legacy_ids || []).some(id => id !== f.properties.id)));
  }
  const ledger = read('identity-merges.json');
  assert.ok(!JSON.stringify(ledger).includes('blm-site:'));
  // Every BLM point in the catalogue is still its own listing with no members.
  const index = read('search-index.json'), points = index.sites.filter(s => s.id.startsWith('blm-site:'));
  assert.ok(points.length > 1000 && points.every(s => s.legacy_ids.length === 0));
  assert.ok(!index.sites.some(s => s.legacy_ids.some(id => id.startsWith('blm-site:'))));
});

test('the ledger refuses duplicates, chains and entries without approval or evidence', () => {
  const ok = {version: 1, merges: [entry('usfs:2', 'ridb:1')]};
  assert.deepEqual([...Merges.declaredHosts(ok)], [['usfs:2', 'ridb:1']]);
  for (const bad of [{version: 2, merges: []}, {version: 1, merges: [entry('usfs:2', 'usfs:2')]}, {version: 1, merges: [entry('usfs:2', 'ridb:1'), entry('usfs:2', 'ridb:9')]},
    {version: 1, merges: [entry('usfs:2', 'ridb:1'), entry('ridb:1', 'ridb:9')]}, {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_by: ''})]},
    {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_on: 'pending'})]}, {version: 1, merges: [entry('usfs:2', 'ridb:1', {evidence: null})]}, {version: 1, merges: [entry('usfs:2', 'ridb:1', {tier: 3})]}]) {
    assert.throws(() => Merges.validate(bad));
  }
});

test('only automatic links enter the ledger, and an existing entry is never rewritten', () => {
  const link = (absorbed, host, automatic) => ({tier: 1, basis: 'infra_cn', usfs_record: absorbed, ridb_record: host, host, absorbed, automatic, evidence: {infra_cn: '1.1', rec1stop_id: host.slice(5), distance_m: 10}});
  const links = {inputs: {infra_keys_retrieved: '2026-12-15', infra_sites_retrieved: '2026-12-15'}, tier1: [link('usfs:5', 'ridb:50', true), link('usfs:6', 'ridb:60', false), link('usfs:7', 'ridb:70', undefined)]};
  const first = Merges.extend(Merges.EMPTY, links, '2.60.4');
  assert.deepEqual(first.added.map(row => row.absorbed), ['usfs:5']);
  const kept = JSON.stringify(first.ledger.merges[0]);
  // A later run with different evidence for the same pair, or a rival link for a used listing, changes nothing.
  links.tier1[0].evidence.distance_m = 999;
  links.tier1.push(link('usfs:8', 'ridb:50', true), link('usfs:5', 'ridb:51', true), link('usfs:9', 'ridb:90', true));
  const second = Merges.extend(first.ledger, links, '2.60.9');
  assert.deepEqual(second.added.map(row => [row.absorbed, row.applied_in]), [['usfs:9', '2.60.9']]);
  assert.equal(JSON.stringify(second.ledger.merges.find(row => row.absorbed === 'usfs:5')), kept);
});

test('the host map carries applied merges and rejects a merge that is not an alias of its host', () => {
  const indexText = JSON.stringify({version: 1, sites: [{id: 'ridb:1', legacy_ids: ['usfs:2'], name: 'A'}, {id: 'ridb:3', legacy_ids: ['osm:node:4'], name: 'B'}, {id: 'usfs:9', legacy_ids: [], name: 'C'}]});
  const data = identityHosts(indexText, new Map([['usfs:2', 'ridb:1'], ['usfs:9', 'ridb:3']]));
  // A ledger entry the index did not apply is not handed to the browser.
  assert.deepEqual(data.merges, {'usfs:2': 'ridb:1'});
  assert.ok(DQ.validIdentityHosts(data));
  assert.deepEqual([...DQ.identityOptions(data).declaredHosts], [['usfs:2', 'ridb:1']]);
  assert.equal(DQ.identityOptions(identityHosts(indexText)).declaredHosts, undefined);
  for (const merges of [[], {'usfs:9': 'ridb:1'}, {'usfs:2': 'ridb:3'}, {'osm:node:4': 'ridb:1'}, {'blm-site:x': 'ridb:1'}, {'usfs:2': 'usfs:404'}]) assert.equal(DQ.validIdentityHosts({...data, merges}), false);
});

test('continuity: a ledger merge is a recorded move, any other move still fails', () => {
  const before = {sites: [{id: 'ridb:1', legacy_ids: []}, {id: 'usfs:2', legacy_ids: ['osm:node:3']}, {id: 'usfs:5', legacy_ids: []}, {id: 'ridb:6', legacy_ids: []}]};
  const after = {sites: [{id: 'ridb:1', legacy_ids: ['usfs:2', 'osm:node:3']}, {id: 'ridb:6', legacy_ids: ['usfs:5']}]};
  const ledger = {version: 1, merges: [entry('usfs:2', 'ridb:1')]};
  const result = check(before, after, null, null, ledger);
  assert.deepEqual(result.merged.map(row => row.id).sort(), ['osm:node:3', 'usfs:2']);
  assert.deepEqual(result.moved, [{id: 'usfs:5', from: 'usfs:5', to: 'ridb:6'}]);
  assert.deepEqual(result.lost, []);
  assert.equal(check(before, after, null, null, null).moved.length, 3);
  // An id that the ledger sends to one host but that arrives at another is still a move.
  const wrong = check(before, {sites: [{id: 'ridb:1', legacy_ids: []}, {id: 'ridb:6', legacy_ids: ['usfs:2', 'osm:node:3', 'usfs:5']}]}, null, null, ledger);
  assert.equal(wrong.merged.length, 0);
  assert.equal(wrong.moved.length, 3);
});

test('history: a listing merged by the ledger is not archived', () => {
  const previousIndex = {sites: [{id: 'ridb:1', legacy_ids: [], name: 'A', lat: 40, lng: -105, states: ['CO']}, {id: 'usfs:2', legacy_ids: [], name: 'A camp', lat: 40, lng: -105, states: ['CO']}]};
  const currentIndex = {sites: [{id: 'ridb:1', legacy_ids: ['usfs:2'], name: 'A', lat: 40, lng: -105, states: ['CO']}]};
  const built = buildHistory({previousIndex, currentIndex, archivedAt: '2026-12-16T00:00:00.000Z', declaredHosts: new Map([['usfs:2', 'ridb:1']])});
  assert.deepEqual(built.listings, []);
  // Without the ledger entry, or when the id did not arrive at the named host, the builder refuses as before.
  assert.throws(() => buildHistory({previousIndex, currentIndex, archivedAt: '2026-12-16T00:00:00.000Z'}));
  assert.throws(() => buildHistory({previousIndex, currentIndex, archivedAt: '2026-12-16T00:00:00.000Z', declaredHosts: new Map([['usfs:2', 'ridb:9']])}));
});

test('the saved ledger, index and host map agree, and each merged group is one facility', () => {
  const ledger = Merges.validate(read('identity-merges.json')), index = read('search-index.json'), hosts = read('identity-hosts.json');
  const rows = new Map(index.sites.map(site => [site.id, site]));
  assert.ok(ledger.merges.length >= 282);
  for (const row of ledger.merges) {
    assert.equal(row.tier, 1);
    assert.match(row.absorbed, /^usfs:[1-9][0-9]*$/); assert.match(row.host, /^ridb:[1-9][0-9]*$/);
    assert.deepEqual([row.evidence.usfs_record, row.evidence.ridb_record], [row.absorbed, row.host]);
    assert.equal('ridb:' + row.evidence.rec1stop_id, row.host);
    assert.ok(row.evidence.infra_cn && row.evidence.distance_m <= 2000);
    const host = rows.get(row.host);
    // Applied where both listings are published. A record that has left its source is simply absent.
    if (!host || !rows.has(row.absorbed) && !host.legacy_ids.includes(row.absorbed)) continue;
    assert.ok(!rows.has(row.absorbed), row.absorbed + ' is still its own listing');
    assert.ok(host.legacy_ids.includes(row.absorbed));
    assert.equal(hosts.merges[row.absorbed], row.host);
    // One Recreation.gov facility per merged group, and no BLM point.
    const members = [host.id, ...host.legacy_ids];
    assert.equal(members.filter(id => id.startsWith('ridb:')).length, 1, host.id);
    assert.ok(!members.some(id => id.startsWith('blm-site:')));
  }
  assert.deepEqual([...readDeclaredHosts(dir)].length, ledger.merges.length);
  const one = rows.get('ridb:232156');
  assert.deepEqual([one.legacy_ids, one.name, one.m.t], [['usfs:33452'], 'ONE MILE', 'established']);
  // The OpenStreetMap element and Stevens Creek are untouched: they wait for a person.
  assert.ok(rows.has('osm:way:335221812') && rows.has('ridb:234055') && rows.has('osm:way:369742932'));
});
