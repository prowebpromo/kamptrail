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
// Source records and points as reviewed. The weekly refresh changes the live ones.
const frozen = require('./fixtures/identity-merge-records.json'), frozenPoints = require('./fixtures/identity-merge-points.json').points;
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
    // 2.66.2 (WO-08 M9): an unrelated number in the URL never names the recreation area.
    'unrelated actid naming the area': row => { row.evidence.website = 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=99999&actid=33452'; },
    'area number outside a recarea link': row => { row.evidence.website = 'https://www.fs.usda.gov/gmug/33452'; },
    'two recreation areas named': row => { row.evidence.website = 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452;https://www.fs.usda.gov/recarea/gmug/recarea/?recid=99999'; },
    'review tests not passed': row => { row.evidence.five_tests = 'fails test 3'; },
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
  for (const k of ['first', 'second']) if (chain[k] === 'ridb:232156') chain[k] = 'usfs:33452';
  assert.deepEqual(Merges.extendTier2(base, [chain], '2.60.5').added, [], 'the Forest Service listing was absorbed in Tier 1 and cannot host');
});

test('2.66.2: a decision whose evidence names a substituted pair, or that failed review, is rejected before append', () => {
  const [made] = world(), base = {version: 1, note: 'n', merges: [tier1('usfs:33452', 'ridb:232156')]};
  const swapped = structuredClone(made);
  for (const k of ['first', 'second']) if (swapped[k] === 'ridb:232156') swapped[k] = 'ridb:999999';
  assert.throws(() => Merges.extendTier2(base, [swapped], '2.66.2'), /evidence for another pair/);
  const failed = structuredClone(made); failed.five_tests = 'fails test 3'; failed.tests_failed = '3';
  assert.throws(() => Merges.extendTier2(base, [failed], '2.66.2'), /did not pass the five review tests/);
  // The same pair in the other order is the same unordered pair.
  const reordered = structuredClone(made); [reordered.first, reordered.second] = [made.second, made.first];
  assert.equal(Merges.extendTier2(base, [reordered], '2.66.2').added.length, 1);
});

test('2.66.2: every approved Tier 2 pair in the release ledger and decisions still validates against its evidence', () => {
  const ledger = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'campsites', 'identity-merges.json'), 'utf8'));
  assert.equal(Merges.validate(ledger).merges.filter(row => row.tier === 2).length, 95);
  const decisions = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'docs', 'identity', 'tier2-decisions.json'), 'utf8')).decisions.filter(d => d.decision === 'merge');
  assert.equal(decisions.length, 95);
  for (const d of decisions) {
    assert.equal(Merges.pairKey(d.first, d.second), Merges.pairKey(d.evidence.absorbed, d.evidence.host), d.first);
    assert.equal(d.five_tests, 'passes the five tests', d.first);
  }
  // Re-running the decisions over the release ledger adds nothing and rejects nothing.
  assert.deepEqual(Merges.extendTier2(ledger, decisions, '2.66.2').added, []);
});

test('One Mile becomes one listing in any read order, and the host keeps its own facts', () => {
  const real = id => structuredClone(frozen.records[id]);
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
    const one = structuredClone(frozen.records['ridb:232156']);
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
    assert.deepEqual(file.counts, {keep_separate: 349, merge: 95, pending: 729});
    const stevens = file.decisions.find(row => row.first === 'osm:way:369742932' && row.second === 'ridb:234055');
    assert.deepEqual([stevens.decision, stevens.reasons], ['pending', ['no evidence beyond name and distance; an agency source is needed first']]);
    // The queue file shows each recorded decision beside its pair.
    const queue = fs.readFileSync(path.join(root, 'docs/identity/review-queue-2.60.0.csv'), 'utf8');
    assert.ok(queue.split('\n').find(line => line.startsWith('osm:way:369742932,ridb:234055,')).includes('pending: no evidence beyond name and distance'));
  }
});

// Codex's focused review of PR #247 (2026-12-16): two proposed merges are deferred, durably.
const deferral = (first, second, extra = {}) => ({first, second, reason: 'The fee and the facility scope are not reconciled.', evidence: ['https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452'], recorded_by: 'Codex focused review', recorded_on: '2026-12-16', ...extra});

test('a deferred pair is pending whatever the rule says, in either order, and a second run changes nothing', () => {
  for (const [first, second] of [['osm:way:335221812', 'ridb:232156'], ['ridb:232156', 'osm:way:335221812']]) {
    const [made] = world(data => { data.holds.tier2_deferrals = [deferral(first, second, {follow_up: ['Review the fee class.']})]; });
    assert.equal(made.decision, 'pending');
    assert.deepEqual(made.reasons, ['deferred by review on 2026-12-16: The fee and the facility scope are not reconciled.']);
    assert.deepEqual(made.deferral, {recorded_by: 'Codex focused review', recorded_on: '2026-12-16', evidence: ['https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452'], follow_up: ['Review the fee class.']});
    assert.equal(made.evidence, undefined);
    assert.equal(made.superseded, undefined);
  }
  // A merge decided before the review is replaced, and what it said is kept.
  const [before] = world();
  assert.equal(before.decision, 'merge');
  const [after] = world(data => { data.existing = [before]; data.holds.tier2_deferrals = [deferral('osm:way:335221812', 'ridb:232156')]; });
  assert.equal(after.decision, 'pending');
  assert.deepEqual(after.superseded, [{decision: 'merge', reasons: before.reasons, evidence: before.evidence, decided_by: before.decided_by, decided_on: before.decided_on, release: before.release}]);
  const [again] = world(data => { data.existing = [after]; data.holds.tier2_deferrals = [deferral('osm:way:335221812', 'ridb:232156')]; });
  assert.deepEqual(again, after);
  // Without the deferral an earlier decision still stands exactly.
  assert.deepEqual(world(data => { data.existing = [before]; }), [before]);
});

test('a deferral cannot name a pair outside the queue or undo a merge in the ledger', () => {
  assert.throws(() => world(data => { data.holds.tier2_deferrals = [deferral('osm:way:999', 'ridb:232156')]; }), /not in the review queue: osm:way:999 and ridb:232156/);
  assert.throws(() => world(data => { data.holds.tier2_deferrals = [deferral('usfs:33452', 'ridb:232156')]; }), /usfs:33452 and ridb:232156 are merged in the ledger; a deferral cannot undo that/);
});

test('the ledger never takes a deferred pair, even from a stale merge decision', () => {
  const [stale] = world();
  const ledger = {version: 1, merges: [tier1('usfs:33452', 'ridb:232156')]};
  assert.equal(Merges.extendTier2(ledger, [stale], '2.60.5', {version: 1, holds: []}).added.length, 1);
  for (const pair of [['osm:way:335221812', 'ridb:232156'], ['ridb:232156', 'osm:way:335221812']]) {
    const holds = Merges.validateHolds({version: 1, holds: [], tier2_deferrals: [deferral(...pair)]});
    const {ledger: next, added} = Merges.extendTier2(ledger, [stale], '2.60.5', holds);
    assert.deepEqual([added, next.merges.length], [[], 1]);
    // A ledger that already carries the pair is refused.
    const carried = Merges.extendTier2(ledger, [stale], '2.60.5', {version: 1, holds: []}).ledger;
    assert.throws(() => Merges.refuseHeld(carried, holds), /osm:way:335221812 and ridb:232156 are deferred by review/);
  }
  const bad = change => { const row = deferral('osm:way:335221812', 'ridb:232156'); change(row); return () => Merges.validateHolds({version: 1, holds: [], tier2_deferrals: [row]}); };
  assert.throws(bad(row => { row.evidence = []; }), /No evidence for the Tier 2 deferral/);
  assert.throws(bad(row => { row.reason = ' '; }), /Invalid Tier 2 deferral/);
  assert.throws(bad(row => { row.recorded_on = '2026-02-30'; }), /Invalid Tier 2 deferral/);
  assert.throws(bad(row => { row.second = row.first; }), /Invalid Tier 2 deferral/);
  assert.throws(bad(row => { row.follow_up = 'later'; }), /Invalid Tier 2 deferral follow-up/);
  assert.throws(() => Merges.validateHolds({version: 1, holds: [], tier2_deferrals: [deferral('osm:way:335221812', 'ridb:232156'), deferral('ridb:232156', 'osm:way:335221812')]}), /Tier 2 deferral recorded twice/);
});

test('the saved catalogue: Red Tail Rim and Twin Falls are deferred, and the group camps beside four merged parents stay their own listings', () => {
  const holds = Merges.validateHolds(read('identity-review-holds.json')), ledger = read('identity-merges.json');
  const file = JSON.parse(fs.readFileSync(path.join(root, 'docs/identity/tier2-decisions.json'), 'utf8'));
  const sites = read('search-index.json').sites, rows = new Map(sites.map(row => [row.id, row])), resolves = new Map(sites.flatMap(row => [row.id, ...row.legacy_ids].map(id => [id, row.id])));
  assert.deepEqual(holds.tier2_deferrals.map(row => [row.review_id, row.first, row.second]), [['KT087', 'osm:node:3430546635', 'usfs:71304'], ['KT072', 'osm:way:980370706', 'usfs:31682']]);
  for (const row of holds.tier2_deferrals) {
    assert.ok(!ledger.merges.some(entry => Merges.pairKey(entry.absorbed, entry.host) === Merges.pairKey(row.first, row.second)));
    assert.ok(row.follow_up.length && row.evidence.filter(item => item.startsWith('https://')).length >= 3);
    if (!snapshot) continue;
    const decision = file.decisions.find(item => item.first === row.first && item.second === row.second);
    assert.deepEqual([decision.decision, decision.evidence, decision.deferral.recorded_on, decision.superseded.map(item => item.decision)], ['pending', undefined, '2026-12-16', ['merge']]);
    assert.ok(decision.reasons[0].startsWith('deferred by review on 2026-12-16: '));
    // Both ids stay their own listings, with no member.
    for (const id of [row.first, row.second]) assert.deepEqual([rows.has(id), rows.get(id).legacy_ids], [true, []], id);
  }
  if (!snapshot) return;
  // The parent outline joins the parent host. The group camp keeps its own listing, price and booking inventory.
  for (const [element, host, group] of [['osm:way:330968086', 'ridb:232248', 'usfs:11426'], ['osm:relation:12797522', 'ridb:233895', 'usfs:77527'], ['osm:way:1163080802', 'usfs:5626', 'usfs:5627'], ['osm:way:702606109', 'usfs:4216', 'usfs:4217']]) {
    assert.equal(resolves.get(element), host, element);
    assert.ok(!rows.has(element));
    assert.equal(resolves.get(group), group, group);
    assert.ok(!ledger.merges.some(entry => entry.tier === 2 && [entry.absorbed, entry.host].includes(group)), group);
  }
  // Cove Creek Group Camp's OpenStreetMap node is not joined to anything by this release.
  assert.equal(resolves.get('osm:node:6598179957'), 'osm:node:6598179957');
  assert.equal(sites.length, 34668);
});

// 2.66.3 (WO-08 L1): one distance function and radius, compared to the millimetre, rounded only for display.
const northOf = (lat, metres) => lat + metres / (DQ.IDENTITY_EARTH_RADIUS_M * Math.PI / 180);
test('2.66.3: 500.000 m is inside every identity check, 500.001 m and 500.2 m are outside, and 500.2 m is never shown as 500 m', () => {
  const Links = require('../scripts/build-identity-links.js');
  const a = {lat: 38.7272222, lng: -106.7591667};
  const at = metres => ({lat: northOf(a.lat, metres), lng: a.lng});
  for (const [metres, inside] of [[500, true], [500.001, false], [500.2, false]]) {
    const d = DQ.identityMeters(a, at(metres));
    assert.equal(Math.round(d * 1000) / 1000, metres);
    assert.equal(Links.meters(a, at(metres)), d, 'builder and client measure the same distance');
    assert.equal(DQ.withinMeters(d, 500), inside, String(metres));
    // The client's declared-merge check at build time.
    const f = (id, p) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [p.lng, p.lat]}, properties: {id, type: 'established', fee_status: 'unknown'}});
    const faults = DQ.declaredFaults(f('ridb:1', a), f('usfs:2', at(metres)));
    assert.deepEqual(faults, inside ? [] : [`the records are ${metres === 500.2 ? '500.2' : '500.001'} m apart, over the 500 m limit`]);
    // The Tier 2 decision reads the two points, not the queue's rounded distance_m.
    const [made] = world(data => { data.sites[1] = site('osm:way:335221812', 'One Mile Campground', at(metres).lat, at(metres).lng); });
    assert.equal(made.distance_m, Math.round(metres));
    if (inside) assert.equal(made.decision, 'merge');
    else {
      assert.equal(made.decision, 'pending');
      assert.ok(made.reasons.includes(`the two points are ${metres === 500.2 ? '500.2' : '500.001'} m apart, over 500 m; merging would drop the OpenStreetMap point`), made.reasons.join(' | '));
    }
  }
  assert.equal(DQ.overLimitText(500.04, 500), '500.040');
  assert.equal(DQ.overLimitText(2000.4, 2000, 0), '2000.400');
  assert.equal(DQ.overLimitText(2001.2, 2000, 0), '2001');
});

test('2.66.3: recomputing the recorded ledgers with the shared distance changes no Tier 1 or Tier 2 decision', {timeout: 240000}, () => {
  const Links = require('../scripts/build-identity-links.js');
  const records = Links.readRecords(dir);
  const point = id => { const c = records.get(id)?.geometry?.coordinates; return Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1]) ? {lat: c[1], lng: c[0]} : null; };
  // The two functions used before 2.66.3: the builder's and the client's.
  const oldBuilder = (a, b) => { const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2; return 2 * 6371008.8 * Math.asin(Math.sqrt(h)); };
  const oldClient = (a, b) => { const rad = v => v * Math.PI / 180, dLat = rad(b.lat - a.lat), dLon = rad(b.lng - a.lng); const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2; return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h))); };
  const mm = d => Math.round(d * 1000) / 1000;
  const ledger = Merges.validate(read('identity-merges.json'));
  // The distance each decision recorded, from the points it was decided on.
  for (const row of ledger.merges) {
    const [a, b] = [row.host, row.absorbed].map(id => frozenPoints[id]);
    assert.ok(a && b, `add the reviewed points of ${row.absorbed} and ${row.host} to tests/fixtures/identity-merge-points.json`);
    assert.equal(Math.round(DQ.identityMeters({lat: a[1], lng: a[0]}, {lat: b[1], lng: b[0]})), row.evidence.distance_m, row.absorbed + ' recorded distance');
  }
  let measured = 0;
  for (const row of ledger.merges) {
    const a = point(row.host), b = point(row.absorbed);
    if (!a || !b) continue;
    measured++;
    const d = DQ.identityMeters(a, b);
    // Every applied merge is inside the limit with the shared function, as it was with both earlier ones.
    assert.equal(DQ.withinMeters(d, 500), true, row.absorbed + ' into ' + row.host);
    assert.equal(mm(oldBuilder(a, b)) <= 500, true);
    assert.equal(mm(oldClient(a, b)) <= 500, true);
  }
  assert.ok(measured > 0);
  // Tier 2: every recorded decision whose distance test is recomputed from the queue sites keeps its outcome.
  const sites = new Map(read('search-index.json').sites.map(s => [s.id, s]));
  const file = JSON.parse(fs.readFileSync(path.join(root, 'docs/identity/tier2-decisions.json'), 'utf8'));
  for (const row of file.decisions) {
    const a = sites.get(row.first), b = sites.get(row.second);
    if (row.decision === 'merge') { assert.ok(row.distance_m <= 500); continue; }
    if (!a || !b) continue;
    const d = DQ.identityMeters(a, b);
    assert.equal(DQ.withinMeters(d, 500), row.distance_m <= 500 && mm(oldBuilder(a, b)) <= 500, row.first + ' | ' + row.second);
    assert.equal(Math.round(d), Math.round(oldBuilder(a, b)));
  }
});
