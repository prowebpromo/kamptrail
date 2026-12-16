'use strict';
// 2.60.5: Tier 2 decisions, their ledger entries, and the publishing corrections from the 2.60.4 review.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const DQ = require('../data-quality.js');
const Merges = require('../scripts/build-identity-merges.js');
const {decide, summary, DECIDER} = require('../scripts/decide-tier2.js');
const {buildLinks} = require('../scripts/build-identity-links.js');
const {publish, buildSearchIndex} = require('../scripts/build-search-index.js');
const root = path.resolve(__dirname, '..'), dir = path.join(root, 'data/campsites');
const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
const snapshot = require('./fixtures/identity-snapshot.json').search_index_sha256 === require('node:crypto').createHash('sha256').update(fs.readFileSync(path.join(dir, 'search-index.json'))).digest('hex');

const site = (id, name, lat, lng, extra = {}) => ({id, legacy_ids: [], name, states: ['CO'], lat, lng, m: {f: 'unknown', t: 'established'}, ...extra});
const record = (id, lat, lng, properties = {}) => [id, {type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id, ...properties}}];
const WEB = 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452';
const tier1 = (absorbed, host) => ({absorbed, host, tier: 1, basis: 'infra_cn', evidence: {usfs_record: absorbed, ridb_record: host, infra_cn: '9391.001191', rec1stop_id: host.slice(5), distance_m: 98, infra_keys_retrieved: '2026-12-15', infra_sites_retrieved: '2026-12-15'},
  approved_by: 'Owner decision', approved_on: '2026-12-14', applied_in: '2.60.4'});
// One Mile after 2.60.4: the agency pair is one listing, and the OpenStreetMap element links to the Forest Service page.
const world = (change = () => {}) => {
  const data = {sites: [site('ridb:232156', 'ONE MILE', 38.7272222, -106.7591667, {legacy_ids: ['usfs:33452'], m: {f: 'paid', t: 'established'}}), site('osm:way:335221812', 'One Mile Campground', 38.7286671, -106.7573112)],
    records: new Map([record('ridb:232156', 38.7272222, -106.7591667), record('usfs:33452', 38.728094, -106.758992), record('osm:way:335221812', 38.7286671, -106.7573112, {operator: 'United States Forest Service', website: WEB})]),
    infra: {keys: {}, sites: {}}, ledger: {version: 1, merges: [tier1('usfs:33452', 'ridb:232156')]}, holds: {version: 1, holds: []}};
  change(data);
  const built = buildLinks(data);
  return decide({queue: built.queue, sites: data.sites, records: data.records, tier1: {tier1: built.tier1, held: built.held}, ledger: data.ledger, holds: data.holds, existing: data.existing || [], today: '2026-12-16', release: '2.60.5'});
};

test('One Mile: the element\'s own Forest Service link, with the five tests, decides a merge', () => {
  const [made] = world();
  assert.deepEqual([made.first, made.second, made.decision, made.decided_by, made.decided_on, made.release], ['osm:way:335221812', 'ridb:232156', 'merge', DECIDER, '2026-12-16', '2.60.5']);
  assert.deepEqual(made.evidence, {osm_record: 'osm:way:335221812', website: WEB, recreation_area: 'usfs:33452', recreation_area_is: 'a Tier 1 ledger member of the host listing', host: 'ridb:232156', absorbed: 'osm:way:335221812',
    distance_m: 227, agencies: ['osm:way:335221812: United States Forest Service', 'usfs:33452: US Forest Service record'], types: ['established', 'established'], fees: ['unknown', 'paid']});
  assert.deepEqual(made.reasons, ['passes the five tests', 'osm:way:335221812 links to the Forest Service page for recreation area 33452, which is a Tier 1 ledger member of the host listing', 'the two points are 227 m apart']);
  // The same link to the head of a Forest Service listing.
  const [head] = world(data => { data.sites[0] = site('usfs:33452', 'One Mile Campground - Gunnison RD', 38.728094, -106.758992); data.ledger.merges = []; });
  assert.deepEqual([head.decision, head.evidence.host, head.evidence.recreation_area_is], ['merge', 'usfs:33452', 'the head of the host listing']);
});

test('a name and a nearby point alone never decide a merge', () => {
  const pending = (change, reason) => { const [made] = world(change); assert.equal(made.decision, 'pending', reason); assert.ok(made.reasons.some(text => text.includes(reason)), JSON.stringify(made.reasons)); assert.equal(made.evidence, undefined); };
  pending(data => { data.records.get('osm:way:335221812').properties.website = ''; }, 'no evidence beyond name and distance');
  pending(data => { data.records.get('osm:way:335221812').properties.website = 'https://example.com/www.fs.usda.gov/recarea/?recid=33452'; }, 'no evidence beyond name and distance');
  // The link names a recreation area that only an earlier name join attached to the host.
  pending(data => { data.ledger.merges = []; }, 'neither the head of the agency listing nor its Tier 1 ledger member');
  pending(data => { data.sites[1].lat = 38.7330; data.records.set(...record('osm:way:335221812', 38.7330, -106.7573112, {operator: 'United States Forest Service', website: WEB})); }, 'over 500 m');
  pending(data => { data.sites.push(site('ridb:999', 'OTHER', 38.7272222, -106.7591667)); }, 'ridb:232156 shares its exact point with ridb:999');
  pending(data => { data.sites[1].legacy_ids = ['osm:node:5']; }, 'carries members from an earlier join');
  pending(data => { data.holds.holds.push({usfs_record: 'usfs:33452', ridb_record: 'ridb:232156'}); }, 'is under a review hold');
  // A listing that hosts a BLM point never reaches the queue, so there is nothing to decide.
  assert.deepEqual(world(data => { data.sites[0].legacy_ids.push('blm-site:fadba210-33dd-4727-a096-85ee809999e2'); }), []);
  // Two OpenStreetMap listings, however alike, are not decided here.
  pending(data => { data.sites[0] = site('osm:way:1', 'One Mile Campground', 38.7272222, -106.7591667, {legacy_ids: ['usfs:33452']}); }, 'not one OpenStreetMap listing against one listing headed by');
  // A failed test keeps the pair separate, with the test named.
  const [typed] = world(data => { data.sites[1].m = {f: 'unknown', t: 'dispersed'}; });
  assert.deepEqual([typed.decision, typed.reasons], ['keep_separate', ['fails test 5 type dispersed against established']]);
  const [agency] = world(data => { data.records.get('osm:way:335221812').properties.operator = 'National Park Service'; });
  assert.deepEqual([agency.decision, agency.reasons], ['keep_separate', ['fails test 3 the records name different agencies or operators']]);
});

test('a recorded decision is never rewritten, and the order of the queue does not matter', () => {
  const first = world();
  // The evidence disappears later. The recorded decision stands as it was made.
  const later = world(data => { data.existing = structuredClone(first); data.records.get('osm:way:335221812').properties.website = ''; });
  assert.deepEqual(later, first);
  // A pair that has left the queue keeps its record.
  const gone = world(data => { data.existing = structuredClone(first); data.sites.pop(); });
  assert.deepEqual(gone, first);
  const many = change => world(data => { data.sites.push(site('osm:node:9', 'Pine Flat', 40, -105), site('osm:node:8', 'Pine Flat Campground', 40.001, -105)); change(data); });
  assert.deepEqual(many(data => { data.sites.reverse(); data.records = new Map([...data.records].reverse()); }), many(() => {}));
  assert.deepEqual(summary(many(() => {})), {merge: 1, pending: 1});
});

test('the ledger accepts a Tier 2 entry only with its evidence bound to the pair', () => {
  const [made] = world(), base = {version: 1, note: 'n', merges: [tier1('usfs:33452', 'ridb:232156')]};
  const {ledger, added} = Merges.extendTier2(base, [made], '2.60.5');
  assert.deepEqual(added.map(row => [row.absorbed, row.host, row.tier, row.approved_by, row.approved_on, row.applied_in]), [['osm:way:335221812', 'ridb:232156', 2, DECIDER, '2026-12-16', '2.60.5']]);
  assert.deepEqual([...Merges.declaredHosts(ledger)], [['osm:way:335221812', 'ridb:232156'], ['usfs:33452', 'ridb:232156']]);
  // The released Tier 1 entry is untouched, and a second run adds nothing.
  assert.equal(Merges.immutable(base, ledger), ledger);
  assert.deepEqual(Merges.extendTier2(ledger, [made], '2.60.6').added, []);
  const entry = added[0], bad = change => { const row = structuredClone(entry); change(row); return {version: 1, merges: [tier1('usfs:33452', 'ridb:232156'), row]}; };
  for (const [label, change] of Object.entries({
    'another element': row => { row.evidence.osm_record = 'osm:way:2'; },
    'recreation area not the host or its Tier 1 member': row => { row.evidence.recreation_area = 'usfs:5'; },
    'website on another host': row => { row.evidence.website = 'https://example.com/?recid=33452'; },
    'website for another recreation area': row => { row.evidence.website = 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=99999'; },
    'beyond 500 m': row => { row.evidence.distance_m = 501; },
    'no reasons': row => { row.reasons = []; },
    'agency listing absorbed': row => { row.absorbed = 'usfs:7'; row.evidence.absorbed = 'usfs:7'; row.evidence.osm_record = 'usfs:7'; },
    'OpenStreetMap host': row => { row.host = 'osm:way:9'; row.evidence.host = 'osm:way:9'; },
    'a BLM point': row => { row.host = 'blm-site:x'; },
    'no approver': row => { row.approved_by = ' '; },
    'unknown basis': row => { row.basis = 'same_name_within_1km'; }
  })) assert.throws(() => Merges.validate(bad(change)), undefined, label);
  // Only a merge decision enters. A held host does not. No chain is written.
  const pendingRow = {...made, decision: 'pending'};
  assert.deepEqual(Merges.extendTier2(base, [pendingRow], '2.60.5').added, []);
  assert.deepEqual(Merges.extendTier2(base, [made], '2.60.5', {version: 1, holds: [{usfs_record: 'usfs:777', ridb_record: 'ridb:232156'}]}).added, []);
  const chain = structuredClone(made); chain.evidence.host = 'usfs:33452'; chain.evidence.recreation_area_is = 'the head of the host listing';
  assert.deepEqual(Merges.extendTier2(base, [chain], '2.60.5').added, [], 'the Forest Service listing was absorbed in Tier 1 and cannot host');
});

test('One Mile becomes one listing in any read order, and the host keeps its own facts', () => {
  const real = id => { for (const file of ['CO_merged.geojson', 'agency/CO.geojson']) { const found = read(file).features.find(f => f.properties.id === id); if (found) return structuredClone(found); } throw new Error('fixture record missing: ' + id); };
  const declared = new Map([['usfs:33452', 'ridb:232156'], ['osm:way:335221812', 'ridb:232156']]);
  const three = [real('ridb:232156'), real('usfs:33452'), real('osm:way:335221812')];
  const outcomes = new Set();
  for (const order of [[0, 1, 2], [2, 1, 0], [1, 2, 0], [2, 0, 1]]) {
    const features = DQ.cleanAndDedupeGeoJSON({type: 'FeatureCollection', features: structuredClone(order.map(i => three[i]))}, {includeUnverified: true, declaredHosts: declared}).features;
    assert.equal(features.length, 1);
    const p = features[0].properties;
    assert.deepEqual([p.id, p.name, features[0].geometry.coordinates, p.declared_members, p.declared_review], ['ridb:232156', 'ONE MILE', [-106.7591667, 38.7272222], ['osm:way:335221812', 'usfs:33452'], undefined]);
    assert.deepEqual([p.open_status ?? null, p.fee_status, p.fee_source_record_id], [null, 'paid', 'usfs:33452']);
    // The element had nothing to say on status or fee, so it leaves no notice. The Forest Service notice stays.
    assert.deepEqual(p.member_notices.map(notice => notice.source_record_id), ['usfs:33452']);
    outcomes.add(JSON.stringify([...p.legacy_ids].sort()));
    const index = buildSearchIndex([{state: 'CO', geojson: {type: 'FeatureCollection', features: structuredClone(order.map(i => three[i]))}}, {state: 'UT', geojson: {type: 'FeatureCollection', features: [structuredClone(three[2])]}}], undefined, null, [], new Set(['ridb:232156']), new Map(declared), {}, null, declared);
    // The element also sits in a neighbouring state file. It lends the agency host no state.
    assert.deepEqual(index.sites.map(row => [row.id, row.legacy_ids, row.states]), [['ridb:232156', ['osm:way:335221812', 'usfs:33452'], ['CO']]]);
  }
  assert.equal(outcomes.size, 1);
  // Moved 600 m, the element lends nothing and the build stops for review.
  const moved = structuredClone(three); moved[2].geometry.coordinates = [-106.7591667, 38.7330];
  assert.throws(() => buildSearchIndex([{state: 'CO', geojson: {type: 'FeatureCollection', features: moved}}], undefined, null, [], new Set(['ridb:232156']), new Map(declared), {}, null, declared), /osm:way:335221812 into ridb:232156 \(the records are 64\d\.\d m apart, over the 500 m limit\)/);
});

// Codex's final review of PR #245, nonblocking item 3.
test('the 500 m limit is inclusive to the millimetre and the message never rounds a failure to 500 m', () => {
  const pair = metres => { const lat = 28, a = {type: 'Feature', geometry: {type: 'Point', coordinates: [-100, lat]}, properties: {id: 'ridb:1', type: 'established', fee_status: 'unknown'}};
    return [a, {type: 'Feature', geometry: {type: 'Point', coordinates: [-100, lat + metres / (6371008.8 * Math.PI / 180)]}, properties: {id: 'usfs:2', type: 'established', fee_status: 'unknown'}}]; };
  assert.deepEqual(DQ.declaredFaults(...pair(500)), [], 'an exact 500 m is inside the limit');
  assert.deepEqual(DQ.declaredFaults(...pair(499.9)), []);
  assert.deepEqual(DQ.declaredFaults(...pair(500.1)), ['the records are 500.1 m apart, over the 500 m limit']);
  assert.deepEqual(DQ.declaredFaults(...pair(500.4)), ['the records are 500.4 m apart, over the 500 m limit']);
  assert.deepEqual(DQ.declaredFaults(...pair(502)), ['the records are 502.0 m apart, over the 500 m limit']);
});

// Codex's final review of PR #245, nonblocking item 2: a failure while replacing files left a new index beside an old host map.
test('publishing replaces all files or none', () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-publish-'));
  try {
    const one = read('CO_merged.geojson').features.find(f => f.properties.id === 'ridb:232156');
    const write = feature => { for (const name of fs.readdirSync(dir).filter(n => /^[A-Z]{2}_merged\.geojson$/.test(n))) fs.writeFileSync(path.join(work, name), JSON.stringify({type: 'FeatureCollection', features: name.startsWith('CO') ? [feature] : []})); };
    const outputs = ['search-index.json', 'identity-hosts.json', 'coordinate-index.json', 'withdrawn.json'];
    const state = () => Object.fromEntries(fs.readdirSync(work).filter(name => !/_merged\.geojson$/.test(name)).sort().map(name => [name, fs.readFileSync(path.join(work, name), 'utf8')]));
    write(one);
    publish(work);
    const good = state();
    assert.deepEqual(Object.keys(good), [...outputs].sort());
    // The record moves, and the rename of each output fails in turn.
    const moved = structuredClone(one); moved.geometry.coordinates = [-106.7, 38.8];
    write(moved);
    for (const failing of outputs) {
      const faulty = {...fs, writeFileSync: fs.writeFileSync, existsSync: fs.existsSync, renameSync(from, to) { if (from.endsWith('.tmp') && path.basename(to) === failing) throw new Error('simulated rename failure'); return fs.renameSync(from, to); }};
      assert.throws(() => publish(work, {fs: faulty}), /Publishing stopped and the previous files were restored: simulated rename failure/, failing);
      assert.deepEqual(state(), good, 'after a failure on ' + failing);
    }
    // A failure while writing the new files touches nothing either.
    const full = {...fs, existsSync: fs.existsSync, renameSync: fs.renameSync, writeFileSync(file, text) { if (String(file).endsWith('coordinate-index.json.tmp')) throw new Error('disk full'); return fs.writeFileSync(file, text); }};
    assert.throws(() => publish(work, {fs: full}), /previous files were restored: disk full/);
    assert.deepEqual(state(), good);
    // With nothing failing the whole set moves together.
    publish(work);
    const next = state();
    assert.deepEqual(Object.keys(next), Object.keys(good));
    assert.ok(next['search-index.json'].includes('-106.7,') && next['coordinate-index.json'] !== good['coordinate-index.json']);
  } finally { fs.rmSync(work, {recursive: true, force: true}); }
});

test('the saved decisions cover the queue, and every merge decision is in the ledger', () => {
  const file = JSON.parse(fs.readFileSync(path.join(root, 'docs/identity/tier2-decisions.json'), 'utf8')), ledger = Merges.validate(read('identity-merges.json'));
  assert.deepEqual(file.counts, summary(file.decisions));
  const applied = new Map(ledger.merges.filter(row => row.tier === 2).map(row => [row.absorbed, row]));
  for (const row of file.decisions) {
    assert.ok(['merge', 'keep_separate', 'pending'].includes(row.decision) && row.reasons.length && row.decided_by === DECIDER && Merges.realDate(row.decided_on));
    assert.ok(!JSON.stringify(row).includes('blm-site:'));
    if (row.decision !== 'merge') { assert.equal(row.evidence, undefined); continue; }
    const entry = applied.get(row.evidence.absorbed);
    assert.ok(entry && entry.host === row.evidence.host, row.first + ' | ' + row.second);
    assert.ok(row.distance_m <= 500 && row.five_tests === 'passes the five tests');
  }
  assert.equal(applied.size, file.decisions.filter(row => row.decision === 'merge').length);
  if (snapshot) {
    assert.deepEqual(file.counts, {keep_separate: 349, merge: 97, pending: 727});
    const stevens = file.decisions.find(row => row.first === 'osm:way:369742932' && row.second === 'ridb:234055');
    assert.deepEqual([stevens.decision, stevens.reasons], ['pending', ['no evidence beyond name and distance; an agency source is needed first']]);
    // The queue file shows each recorded decision beside its pair.
    const queue = fs.readFileSync(path.join(root, 'docs/identity/review-queue-2.60.0.csv'), 'utf8');
    assert.ok(queue.split('\n').find(line => line.startsWith('osm:way:369742932,ridb:234055,')).includes('pending: no evidence beyond name and distance'));
  }
});
