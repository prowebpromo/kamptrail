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
// Frozen copies: the weekly refresh moves dates and wording on the live records, which are not what these tests are about.
const records = require('./fixtures/identity-merge-records.json').records;
const real = id => { const found = records[id]; if (!found) throw new Error('fixture record missing: ' + id); return structuredClone(found); };
const dedupe = (features, declared) => DQ.cleanAndDedupeGeoJSON({type: 'FeatureCollection', features}, {includeUnverified: true, ...(declared ? {declaredHosts: new Map(declared)} : {})}).features;
const shape = features => features.map(f => [f.properties.id, [...(f.properties.legacy_ids || [])].filter(id => id !== f.properties.id).sort()]).sort();
const entry = (absorbed, host, extra = {}) => ({absorbed, host, tier: 1, basis: 'infra_cn',
  evidence: {usfs_record: absorbed, ridb_record: host, infra_cn: '9391.001191', rec1stop_id: String(host).slice(5), distance_m: 98, infra_keys_retrieved: '2026-12-15', infra_sites_retrieved: '2026-12-15'},
  approved_by: 'Owner decision', approved_on: '2026-12-14', applied_in: '2.60.4', ...extra});
// Expectations that name particular listings hold for one catalogue snapshot. A refreshed catalogue skips them.
const snapshot = require('./fixtures/identity-snapshot.json').search_index_sha256 === require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(dir, 'search-index.json'))).digest('hex');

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

test('the ledger refuses duplicates, chains and entries without approval, release or bound evidence', () => {
  const ok = {version: 1, merges: [entry('usfs:2', 'ridb:1')]};
  assert.deepEqual([...Merges.declaredHosts(ok)], [['usfs:2', 'ridb:1']]);
  const evidence = change => ({evidence: {...entry('usfs:2', 'ridb:1').evidence, ...change}});
  const bad = {
    'wrong version': {version: 2, merges: []},
    'self merge': {version: 1, merges: [entry('usfs:2', 'usfs:2')]},
    'absorbed twice': {version: 1, merges: [entry('usfs:2', 'ridb:1'), entry('usfs:2', 'ridb:9')]},
    'chain': {version: 1, merges: [entry('usfs:2', 'ridb:1'), entry('ridb:1', 'ridb:9')]},
    'empty approver': {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_by: ''})]},
    'whitespace approver': {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_by: '   '})]},
    'punctuation approver': {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_by: '--'})]},
    'word for a date': {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_on: 'pending'})]},
    'February 30': {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_on: '2026-02-30'})]},
    'no release': {version: 1, merges: [entry('usfs:2', 'ridb:1', {applied_in: undefined})]},
    'release not a version': {version: 1, merges: [entry('usfs:2', 'ridb:1', {applied_in: 'next'})]},
    'null evidence': {version: 1, merges: [entry('usfs:2', 'ridb:1', {evidence: null})]},
    'empty evidence': {version: 1, merges: [entry('usfs:2', 'ridb:1', {evidence: {}})]},
    'unknown tier': {version: 1, merges: [entry('usfs:2', 'ridb:1', {tier: 3})]},
    'tier 2 before its evidence is defined': {version: 1, merges: [entry('usfs:2', 'ridb:1', {tier: 2})]},
    'host not the evidence facility': {version: 1, merges: [{...entry('usfs:2', 'ridb:1'), host: 'ridb:234055'}]},
    'evidence names another recreation area': {version: 1, merges: [entry('usfs:2', 'ridb:1', evidence({usfs_record: 'usfs:3'}))]},
    'evidence facility differs': {version: 1, merges: [entry('usfs:2', 'ridb:1', evidence({rec1stop_id: '9'}))]},
    'no key': {version: 1, merges: [entry('usfs:2', 'ridb:1', evidence({infra_cn: ''}))]},
    'beyond the guard': {version: 1, merges: [entry('usfs:2', 'ridb:1', evidence({distance_m: 2001}))]},
    'no distance': {version: 1, merges: [entry('usfs:2', 'ridb:1', evidence({distance_m: null}))]},
    'no retrieval date': {version: 1, merges: [entry('usfs:2', 'ridb:1', evidence({infra_keys_retrieved: '2026-13-01'}))]},
    'osm absorbed in tier 1': {version: 1, merges: [entry('osm:node:2', 'ridb:1')]},
    'unknown basis': {version: 1, merges: [entry('usfs:2', 'ridb:1', {basis: 'name'})]}
  };
  for (const [label, ledger] of Object.entries(bad)) assert.throws(() => Merges.validate(ledger), undefined, label);
});

test('a released ledger entry cannot be changed or removed', () => {
  const released = {version: 1, merges: [entry('usfs:2', 'ridb:1')]};
  const grown = {version: 1, merges: [entry('usfs:2', 'ridb:1'), entry('usfs:5', 'ridb:4')]};
  assert.equal(Merges.immutable(released, grown), grown);
  assert.throws(() => Merges.immutable(released, {version: 1, merges: [entry('usfs:5', 'ridb:4')]}), /changed or removed: usfs:2/);
  assert.throws(() => Merges.immutable(released, {version: 1, merges: [entry('usfs:2', 'ridb:1', {approved_on: '2026-12-15'})]}), /changed or removed: usfs:2/);
  const moved = entry('usfs:2', 'ridb:7');
  assert.throws(() => Merges.immutable(released, {version: 1, merges: [moved]}), /changed or removed: usfs:2/);
});

test('review holds are durable: a held pair never enters the ledger, however the links are rebuilt', () => {
  const holds = Merges.validateHolds({version: 1, holds: [{usfs_record: 'usfs:5', ridb_record: 'ridb:50', reason: 'Two sites share the key', evidence: ['INFRA 1.1 and 1.2'], recorded_by: 'Reviewer', recorded_on: '2026-12-16'}], host_retirements: []});
  const link = (absorbed, host) => ({tier: 1, basis: 'infra_cn', usfs_record: absorbed, ridb_record: host, host, absorbed, automatic: true, evidence: {infra_cn: '1.1', rec1stop_id: host.slice(5), distance_m: 10}});
  const links = {inputs: {infra_keys_retrieved: '2026-12-15', infra_sites_retrieved: '2026-12-15'}, tier1: [link('usfs:5', 'ridb:50'), link('usfs:6', 'ridb:60')]};
  for (const order of [links.tier1, [...links.tier1].reverse()]) {
    const result = Merges.extend(Merges.EMPTY, {...links, tier1: order}, '2.60.4', holds);
    assert.deepEqual(result.ledger.merges.map(row => row.absorbed), ['usfs:6']);
    // A second run adds nothing and never brings the held pair back.
    assert.deepEqual(Merges.extend(result.ledger, {...links, tier1: order}, '2.60.5', holds).added, []);
  }
  assert.throws(() => Merges.refuseHeld({version: 1, merges: [entry('usfs:5', 'ridb:50')]}, holds), /under a review hold/);
  for (const bad of [{version: 1}, {version: 1, holds: [{usfs_record: 'usfs:5', ridb_record: 'ridb:50', reason: '  ', evidence: ['x'], recorded_by: 'Reviewer', recorded_on: '2026-12-16'}]},
    {version: 1, holds: [{usfs_record: 'usfs:5', ridb_record: 'ridb:50', reason: 'Because', evidence: [], recorded_by: 'Reviewer', recorded_on: '2026-12-16'}]},
    {version: 1, holds: [{usfs_record: 'usfs:5', ridb_record: 'ridb:50', reason: 'Because', evidence: ['x'], recorded_by: 'Reviewer', recorded_on: '2026-02-30'}]},
    {version: 1, holds: [], host_retirements: [{host: 'ridb:1', reason: 'Closed for good', approved_by: '', approved_on: '2026-12-16'}]}]) assert.throws(() => Merges.validateHolds(bad));
  // The saved file is valid and holds the two pairs the round 1 review named. Neither is in the ledger or merged.
  const saved = Merges.validateHolds(read('identity-review-holds.json')), ledger = read('identity-merges.json');
  const held = saved.holds.map(row => row.usfs_record + '|' + row.ridb_record);
  for (const pair of ['usfs:5032|ridb:232016', 'usfs:73971|ridb:251909', 'usfs:12795|ridb:233805', 'usfs:12776|ridb:233804', 'usfs:6773|ridb:233263', 'usfs:20274|ridb:273816', 'usfs:60831|ridb:232774', 'usfs:65218|ridb:232367']) assert.ok(held.includes(pair), pair);
  Merges.refuseHeld(ledger, saved);
  // The five pairs in the four shared-point groups stay out of the ledger and stay separate listings.
  const applied = new Set(ledger.merges.flatMap(row => [row.absorbed, row.host]));
  for (const id of ['usfs:12601', 'ridb:231872', 'usfs:26241', 'ridb:232295', 'usfs:26279', 'ridb:232057', 'usfs:11218', 'ridb:232267', 'usfs:6425', 'ridb:232762']) assert.ok(!applied.has(id), id);
  if (snapshot) { const ids = new Set(read('search-index.json').sites.map(site => site.id)); for (const id of ['usfs:5032', 'ridb:232016', 'usfs:73971', 'ridb:251909']) assert.ok(ids.has(id), id + ' stays its own listing'); }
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
  assert.ok(ledger.merges.length >= 1);
  for (const row of ledger.merges) {
    if (row.tier === 1) {
      assert.match(row.absorbed, /^usfs:[1-9][0-9]*$/); assert.match(row.host, /^ridb:[1-9][0-9]*$/);
      assert.deepEqual([row.evidence.usfs_record, row.evidence.ridb_record], [row.absorbed, row.host]);
      assert.equal('ridb:' + row.evidence.rec1stop_id, row.host);
      assert.ok(row.evidence.infra_cn);
    } else {
      // Tier 2: an OpenStreetMap listing into an agency listing, on the element's own Forest Service link.
      assert.equal(row.tier, 2);
      assert.match(row.absorbed, /^osm:(node|way|relation):\d+$/); assert.match(row.host, /^(ridb|usfs):[1-9][0-9]*$/);
      assert.equal(row.evidence.osm_record, row.absorbed);
      assert.ok(row.evidence.recreation_area === row.host || ledger.merges.some(other => other.tier === 1 && other.absorbed === row.evidence.recreation_area && other.host === row.host));
      assert.match(row.evidence.website, /fs\.usda\.gov\//);
      assert.ok(row.evidence.website.includes(row.evidence.recreation_area.slice(5)));
      assert.equal(row.evidence.five_tests, 'passes the five tests');
      assert.match(row.approved_by, /^Claude, under the owner decision of 2026-12-14/);
    }
    assert.ok(row.evidence.distance_m <= 500, row.absorbed + ' was applied beyond the 500 m limit');
    const host = rows.get(row.host);
    // Applied where both listings are published. A record that has left its source is simply absent.
    if (!host || !rows.has(row.absorbed) && !host.legacy_ids.includes(row.absorbed)) continue;
    assert.ok(!rows.has(row.absorbed), row.absorbed + ' is still its own listing');
    assert.ok(host.legacy_ids.includes(row.absorbed));
    assert.equal(hosts.merges[row.absorbed], row.host);
    // One Recreation.gov facility per merged group, and no BLM point.
    const members = [host.id, ...host.legacy_ids];
    assert.ok(members.filter(id => id.startsWith('ridb:')).length <= 1, host.id);
    if (row.tier === 1) assert.equal(members.filter(id => id.startsWith('ridb:')).length, 1, host.id);
    assert.ok(!members.some(id => id.startsWith('blm-site:')));
  }
  assert.deepEqual([...readDeclaredHosts(dir)].length, ledger.merges.length);
  if (snapshot) {
    const one = rows.get('ridb:232156');
    // One Mile is one card: the Forest Service record by Tier 1 (2.60.4), the OpenStreetMap element by Tier 2 (2.60.5).
    assert.deepEqual([one.legacy_ids, one.name, one.m.t, one.m.o, one.states], [['osm:way:335221812', 'usfs:33452'], 'ONE MILE', 'established', undefined, ['CO']]);
    assert.ok(!rows.has('osm:way:335221812'));
    // Stevens Creek has no evidence beyond name and distance and stays two listings.
    assert.ok(rows.has('ridb:234055') && rows.has('osm:way:369742932'));
    assert.deepEqual([ledger.merges.filter(row => row.tier === 1).length, ledger.merges.filter(row => row.tier === 2).length], [128, 95]);
    // A border element lends no state: Au Train Lake stays in Michigan only.
    assert.deepEqual(rows.get('usfs:13283').states, ['MI']);
  }
  // The old link resolves through the host map exactly as the browser reads it, apart from the listing rows.
  const options = DQ.identityOptions(hosts);
  for (const row of ledger.merges) if (hosts.merges[row.absorbed]) assert.equal(options.previousHosts.get(row.absorbed), row.host);
});

// ---- Codex round 1 on PR #245. Each case below failed on head 9010856.
const {buildSearchIndex} = require('../scripts/build-search-index.js');
const ONE = ['ridb:232156', 'usfs:33452'];
const declaredOne = new Map([[ONE[1], ONE[0]]]);
// The real builder on copies of the two One Mile source rows, as a refresh would run it.
const build = (features, history = null) => buildSearchIndex([{state: 'CO', geojson: {type: 'FeatureCollection', features: structuredClone(features)}}], undefined, null, [], new Set([ONE[0]]), new Map([[ONE[1], ONE[0]]]), {}, history, declaredOne);
const rowsOf = index => index.sites.map(site => [site.id, site.legacy_ids, site.m.f, site.m.o ?? null]);
const hostOf = (features, declared = declaredOne) => DQ.cleanAndDedupeGeoJSON({type: 'FeatureCollection', features: structuredClone(features)}, {includeUnverified: true, declaredHosts: declared}).features;

test('finding 2: opening status, season and restrictions stay with the dated member record', () => {
  const host = real(ONE[0]), member = real(ONE[1]);
  assert.equal(host.properties.open_status ?? null, null, 'fixture: the Recreation.gov row has no status of its own');
  assert.deepEqual([member.properties.open_status, member.properties.retrieved_at], ['closed', '2026-11-29']);
  for (const order of [[host, member], [member, host]]) {
    const [merged] = hostOf(order), p = merged.properties;
    // The host's own status stands, here none. The compact index row carries no status from the member.
    assert.deepEqual([p.open_status ?? null, p.season ?? null, p.restrictions ?? null], [null, null, null]);
    assert.deepEqual(p.member_notices, [{source_record_id: 'usfs:33452', source: 'US Forest Service', source_url: 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452', retrieved_at: '2026-11-29', source_updated_at: null,
      open_status: 'closed', season: 'May 23 to Oct. 7 (weather dependent)', restrictions: 'Off-Highway Vehicle use not allowed in the campground.',
      fee_status: 'paid', fee_text: '$26 per night per camping unit; $10 per night electric fee; $10 per firewood bundle.', fee_checked: '2026-11-29'}]);
  }
  assert.deepEqual(rowsOf(build([host, member])), [['ridb:232156', ['usfs:33452'], 'paid', null]]);
  assert.deepEqual(rowsOf(build([member, host])), rowsOf(build([host, member])));

  // A host closure is never hidden or replaced by a member that says open, in either order.
  const closedHost = structuredClone(host), openMember = structuredClone(member);
  Object.assign(closedHost.properties, {open_status: 'temporarily closed', season: 'Closed for repairs'});
  Object.assign(openMember.properties, {open_status: 'open', season: 'Year round'});
  for (const order of [[closedHost, openMember], [openMember, closedHost]]) {
    const p = hostOf(order)[0].properties;
    assert.deepEqual([p.open_status, p.season], ['temporarily closed', 'Closed for repairs']);
    assert.deepEqual([p.member_notices[0].open_status, p.member_notices[0].season], ['open', 'Year round']);
    assert.equal(rowsOf(build(order))[0][3], 'temporarily closed');
  }
  // A failed lookup is not an operating status (Walupt Lake carried "unreachable").
  const unreachable = structuredClone(member);
  unreachable.properties.open_status = 'unreachable';
  assert.equal('open_status' in hostOf([host, unreachable])[0].properties.member_notices[0], false);
  // Without a declared merge nothing carries a member notice.
  assert.ok(hostOf([host, member], new Map()).every(f => !f.properties.member_notices));
});

test('finding 3: a known host fee survives any donor, and an unknown one is filled with its source', () => {
  const host = real(ONE[0]), member = real(ONE[1]);
  // Unknown host fee: the member's class is taken and named as the member's, with its wording and date.
  const filled = hostOf([host, member])[0].properties;
  assert.deepEqual([filled.fee_status, filled.fee_source_record_id, filled.fee_source, filled.fee_checked, filled.fee_text],
    ['paid', 'usfs:33452', 'US Forest Service', '2026-11-29', '$26 per night per camping unit; $10 per night electric fee; $10 per firewood bundle.']);
  for (const fee of ['free', 'paid']) {
    const known = structuredClone(host), donor = structuredClone(member);
    Object.assign(known.properties, {schema_version: 3, fee_status: fee, fee_text: fee === 'free' ? 'Free camping' : 'Camping fee $10', cost: fee === 'free' ? 0 : 10});
    Object.assign(donor.properties, {fee_status: 'conditional', fee_text: 'Free camping except during peak season', cost: null});
    const alone = rowsOf(build([known]))[0][2];
    assert.equal(alone, fee, 'fixture: the host fee is known on its own');
    for (const order of [[known, donor], [donor, known]]) {
      assert.deepEqual(rowsOf(build(order)), [['ridb:232156', ['usfs:33452'], fee, null]]);
      const p = hostOf(order)[0].properties;
      assert.deepEqual([p.fee_status, p.fee_text, p.fee_source_record_id ?? 'ridb:232156'], [fee, fee === 'free' ? 'Free camping' : 'Camping fee $10', 'ridb:232156']);
      // The donor's wording is kept as that record's statement.
      assert.equal(p.member_notices[0].fee_text, 'Free camping except during peak season');
    }
  }
});

test('finding 3: a donor that moved or now conflicts lends nothing, and the build stops for review', () => {
  const host = real(ONE[0]), moved = real(ONE[1]);
  moved.geometry.coordinates = [-110, 40];
  Object.assign(moved.properties, {fee_status: 'free', fee_text: 'Free camping', open_status: 'Open', cost: 0});
  for (const order of [[host, moved], [moved, host]]) {
    assert.throws(() => build(order), /Declared merge needs review before publication: usfs:33452 into ridb:232156 \(the records are 31246[67]\.\d m apart, over the 500 m limit\)/);
    // The browser applies the same guard: the ids stay together, so the old link still resolves, and no fact is taken.
    const features = hostOf(order);
    assert.deepEqual(shape(features), [['ridb:232156', ['usfs:33452']]]);
    const p = features[0].properties;
    assert.deepEqual([p.fee_status, p.open_status ?? null, features[0].geometry.coordinates], ['unknown', null, [-106.7591667, 38.7272222]]);
    assert.deepEqual(p.declared_review.map(row => [row.source_record_id, row.reasons.map(text => text.replace(/\d+\.\d m/, 'N m'))]), [['usfs:33452', ['the records are N m apart, over the 500 m limit']]]);
  }
  const check2 = (change, reason) => {
    const a = DQ.normalizeFeature(real(ONE[0]), {state: 'CO'}), b = DQ.normalizeFeature(real(ONE[1]), {state: 'CO'});
    change(a, b);
    assert.deepEqual(DQ.declaredFaults(a, b).map(text => text.replace(/\d+\.\d m/, 'N m')), reason);
  };
  check2(() => {}, []);
  check2((a, b) => { b.geometry.coordinates = [0, 0]; }, ['a record has no valid point']);
  check2((a, b) => { b.geometry.coordinates = [-106.7591667, 38.7460]; }, ['the records are N m apart, over the 500 m limit']);
  check2((a, b) => { b.geometry = null; }, ['a record has no valid point']);
  check2((a, b) => { b.properties.type = 'dispersed'; }, ['type established against dispersed']);
  check2((a, b) => { a.properties.fee_status = 'free'; b.properties.fee_status = 'paid'; }, ['fee free against paid']);
  check2((a, b) => { a.properties.fee_status = 'paid'; b.properties.fee_status = 'conditional'; }, []);
});

test('finding 4: a ledger host that leaves while its member is published is never archived without a review', () => {
  const host = real(ONE[0]), member = real(ONE[1]);
  const merged = build([host, member]), old = [host, member].map(feature => ({state: 'CO', feature}));
  const args = {previousIndex: merged, previousRecords: old, scopes: new Set(['ridb:CO', 'usfs:US']), archivedAt: '2026-12-16T04:00:00Z', declaredHosts: declaredOne};
  // The host disappears from a successful Recreation.gov refresh. The member is still published.
  const withoutHost = build([member]);
  assert.throws(() => buildHistory({...args, currentIndex: withoutHost, currentRecords: [old[1]]}), /Ledger host left the catalogue while its member is still published; review before archiving: ridb:232156 \(member usfs:33452\)/);
  // Continuity also refuses that refresh: the host id is lost and the member moved the wrong way.
  const report = check(merged, withoutHost, null, null, {version: 1, merges: [entry(ONE[1], ONE[0])]});
  assert.deepEqual([report.lost.map(row => row.id), report.moved.map(row => row.id), report.merged], [['ridb:232156'], ['usfs:33452'], []]);
  // Nothing was archived, so when the host reappears the pair is whole again.
  assert.deepEqual(rowsOf(build([host, member])), [['ridb:232156', ['usfs:33452'], 'paid', null]]);
  // An approved retirement lets the archive proceed. Archived ids are never reactivated afterwards.
  const history = buildHistory({...args, currentIndex: withoutHost, currentRecords: [old[1]], hostRetirements: new Set(['ridb:232156'])});
  assert.deepEqual(history.listings.map(row => [row.id, row.legacy_ids]), [['ridb:232156', ['usfs:33452']]]);
  assert.deepEqual(rowsOf(build([host, member], history)), []);
  // The other direction: only the member disappears. The host stays, and the old id still redirects to it.
  const withoutMember = build([host]);
  assert.deepEqual(rowsOf(withoutMember), [['ridb:232156', [], 'unknown', null]]);
  assert.deepEqual(withoutMember.redirects, {'usfs:33452': 'ridb:232156'});
  assert.deepEqual(buildHistory({...args, currentIndex: withoutMember, currentRecords: [old[0]]}).listings, []);
  const after = check(merged, withoutMember, null, null, {version: 1, merges: [entry(ONE[1], ONE[0])]});
  assert.deepEqual([after.lost, after.moved], [[], []]);
  // The member comes back: it rejoins its host.
  assert.deepEqual(rowsOf(build([host, member])), rowsOf(merged));
});

// ---- Codex focused review of ac6f046: the 500 m and shared-point safeguards must hold on every rebuild, for
// pairs already in the ledger. Cascade and Chalk Lake are two merged pairs 1.2 km apart in the real catalogue.
const {buildFromDirectory, publish} = require('../scripts/build-search-index.js');
const CASCADE = ['ridb:231866', 'usfs:12640'], CHALK = ['ridb:231867', 'usfs:12645'];
const twoPairs = new Map([[CASCADE[1], CASCADE[0]], [CHALK[1], CHALK[0]]]);
const buildTwo = features => buildSearchIndex([{state: 'CO', geojson: {type: 'FeatureCollection', features: structuredClone(features)}}], undefined, null, [], new Set([CASCADE[0], CHALK[0]]), new Map(twoPairs), {}, null, twoPairs);
const dedupeTwo = features => DQ.cleanAndDedupeGeoJSON({type: 'FeatureCollection', features: structuredClone(features)}, {includeUnverified: true, declaredHosts: twoPairs}).features;
const four = () => [real(CASCADE[0]), real(CASCADE[1]), real(CHALK[0]), real(CHALK[1])];
const orders = rows => [rows, [...rows].reverse()];
const at = (feature, [lng, lat]) => { feature.geometry.coordinates = [lng, lat]; return feature; };
const north = (feature, metres) => at(feature, [feature.geometry.coordinates[0], feature.geometry.coordinates[1] + metres / 111194.9]);

test('refresh: a ledger host that lands on another listing stops the build, in either order', () => {
  const good = rowsOf(buildTwo(four()));
  assert.deepEqual(good.map(row => [row[0], row[1]]), [['ridb:231866', ['usfs:12640']], ['ridb:231867', ['usfs:12645']]]);
  assert.deepEqual(rowsOf(buildTwo(four().reverse())), good);
  // A refresh moves the Cascade host onto the Chalk Lake host's coordinate. Ids alone would still look right.
  const moved = four();
  at(moved[0], moved[2].geometry.coordinates);
  for (const rows of orders(moved)) {
    assert.throws(() => buildTwo(rows), /Declared merge needs review before publication: .*ridb:231866 shares its exact point with ridb:231867/);
    // The browser guard: ids stay with their hosts, so old links resolve, and no member fact is lent.
    const features = dedupeTwo(rows), cascade = features.find(f => f.properties.id === CASCADE[0]).properties, chalk = features.find(f => f.properties.id === CHALK[0]).properties;
    assert.deepEqual(shape(features), [['ridb:231866', ['usfs:12640']], ['ridb:231867', ['usfs:12645']]]);
    assert.ok(cascade.declared_review[0].reasons.includes('ridb:231866 shares its exact point with ridb:231867'));
    assert.ok(chalk.declared_review[0].reasons.includes('ridb:231867 shares its exact point with ridb:231866'));
    for (const p of [cascade, chalk]) assert.deepEqual([p.fee_status, p.fee_source_record_id ?? null, p.open_status ?? null], ['unknown', null, null], 'the host keeps only its own facts');
  }
});

test('refresh: a newly shared member point, or an unrelated listing placed on the host, needs review', () => {
  // The Cascade member lands exactly on the Chalk Lake member, an unrelated record. Its host is placed 60 m away,
  // so the distance test passes and only the shared member point is in play.
  const memberShared = four();
  at(memberShared[1], memberShared[3].geometry.coordinates);
  at(memberShared[0], memberShared[3].geometry.coordinates); north(memberShared[0], 60);
  for (const rows of orders(memberShared)) assert.throws(() => buildTwo(rows), /usfs:12640 shares its exact point with usfs:12645/);
  // A third, unrelated campground appears exactly on the Cascade host. The pair itself has not moved.
  const third = real('usfs:33452');
  at(third, real(CASCADE[0]).geometry.coordinates);
  for (const rows of orders([...four(), third])) assert.throws(() => buildTwo(rows), /usfs:12640 into ridb:231866 \(ridb:231866 shares its exact point with usfs:33452\)/);
  // The same third campground 30 m away is no reason to stop.
  const near = north(structuredClone(third), 30);
  for (const rows of orders([...four(), near])) assert.equal(buildTwo(rows).sites.length, 3);
});

test('refresh: the other record of the same listing is not a third party', () => {
  // The member sits exactly on its own host: that is the pair, not an independent listing.
  const onHost = four();
  at(onHost[1], onHost[0].geometry.coordinates);
  for (const rows of orders(onHost)) assert.deepEqual(rowsOf(buildTwo(rows)).map(row => [row[0], row[1]]), [['ridb:231866', ['usfs:12640']], ['ridb:231867', ['usfs:12645']]]);
  // The same record read from a second state file is one record, not a neighbour.
  const twice = [...four(), real(CASCADE[0])];
  for (const rows of orders(twice)) assert.equal(buildTwo(rows).sites.length, 2);
  // A record that is already a member of the host listing through a name join is an alias too.
  const alias = real(CASCADE[1]);
  alias.properties.id = 'usfs:999001';
  alias.properties.name = real(CASCADE[0]).properties.name;
  at(alias, real(CASCADE[0]).geometry.coordinates);
  const joined = dedupeTwo([...four(), alias]);
  const host = joined.find(f => f.properties.id === CASCADE[0]);
  assert.ok(host.properties.legacy_ids.includes('usfs:999001'), 'fixture: the same-name record joins the host by name');
  assert.equal(host.properties.declared_review, undefined, 'an alias of the host on the host point raised a review');
  assert.deepEqual(host.properties.declared_members, ['usfs:12640']);
});

test('refresh: 500 m is accepted and just over needs review, in either order', () => {
  const separation = rows => Math.round(DQ.declaredFaults(DQ.normalizeFeature(structuredClone(rows[0]), {state: 'CO'}), DQ.normalizeFeature(structuredClone(rows[1]), {state: 'CO'})).length);
  const placed = metres => { const rows = four(); at(rows[1], rows[0].geometry.coordinates); north(rows[1], metres); return rows; };
  for (const rows of orders(placed(499))) assert.equal(buildTwo(rows).sites.length, 2);
  assert.equal(separation(placed(499)), 0);
  for (const rows of orders(placed(502))) assert.throws(() => buildTwo(rows), /usfs:12640 into ridb:231866 \(the records are 50[0-9]\.\d m apart, over the 500 m limit\)/);
  // Codex's two single-change cases: +0.0085 degrees of latitude on the host alone (about 945 m) is now refused.
  const shifted = four();
  at(shifted[0], [shifted[0].geometry.coordinates[0], shifted[0].geometry.coordinates[1] + 0.0085]);
  for (const rows of orders(shifted)) assert.throws(() => buildTwo(rows), /usfs:12640 into ridb:231866 \(the records are \d{3,4}\.\d m apart, over the 500 m limit\)/);
  // No pair in the saved ledger is near the limit by accident: every one is inside it today.
  for (const row of Merges.validate(read('identity-merges.json')).merges) assert.ok(row.evidence.distance_m <= 500);
  assert.throws(() => Merges.validate({version: 1, merges: [entry('usfs:2', 'ridb:1', {evidence: {...entry('usfs:2', 'ridb:1').evidence, distance_m: 501}})]}), /500 m automatic limit/);
});

test('refresh: the ordinary rebuild rejects a moved host and leaves the published files untouched', {timeout: 240000}, () => {
  if (!snapshot) return;
  const files = ['search-index.json', 'identity-hosts.json', 'index.json', 'coordinate-index.json', 'withdrawn.json', 'identity-merges.json'];
  const digest = () => files.map(name => require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(dir, name))).digest('hex'));
  const before = digest(), index = read('search-index.json'), chalk = index.sites.find(site => site.id === CHALK[0]);
  let changed = 0;
  // The normal rebuild path on the whole catalogue, with one host coordinate changed in memory. No new ledger.
  const features = rows => { for (const f of rows) if (f.properties.id === CASCADE[0]) { changed++; f.geometry.coordinates = [chalk.lng, chalk.lat]; } return rows; };
  assert.throws(() => publish(dir, {features}), /Declared merge needs review before publication: .*shares its exact point with/);
  assert.ok(changed >= 1);
  assert.deepEqual(digest(), before, 'a rejected refresh changed a published file');
  assert.deepEqual(fs.readdirSync(dir).filter(name => name.endsWith('.tmp')), []);
  // The same path with nothing moved is exactly the saved catalogue.
  const again = buildFromDirectory(dir);
  assert.equal(JSON.stringify(again) + '\n', fs.readFileSync(path.join(dir, 'search-index.json'), 'utf8'));
});
