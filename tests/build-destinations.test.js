'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {build, unaccounted, review} = require('../scripts/build-destinations.js');
const {spawnSync} = require('node:child_process'), os = require('node:os');

const index = {sites: [{id: 'ridb:1', legacy_ids: ['usfs:9']}, {id: 'ridb:2'}]};
const e = (state, extra = {}) => ({state, reason: 'Why', evidence: ['A source'], verified_by: 'Codex', verified_at: '2026-12-17', ...extra});

test('only verified entries are published, and the published file passes the app validator', () => {
  const {file, proposed} = build({version: 1, entries: {'ridb:1': e('disputed'), 'ridb:2': e('map_point', {verified_by: ''})}}, index);
  assert.deepEqual(Object.keys(file.entries), ['ridb:1']);
  assert.deepEqual(proposed, ['ridb:2']);
  assert.match(file.generation, /^[0-9a-f]{16}$/);
});

test('the build stops on an unknown id, a second entry for one listing, a missing reason, evidence or arrival point', () => {
  for (const [entries, message] of [
    [{'ridb:404': e('disputed')}, /not a published listing/],
    [{'ridb:1': e('disputed'), 'usfs:9': e('map_point')}, /already has an entry/],
    [{'ridb:1': e('disputed', {reason: ' '})}, /no reason/],
    [{'ridb:1': e('disputed', {evidence: []})}, /no evidence/],
    [{'ridb:1': e('arrival')}, /validator/],
    [{'ridb:1': e('elsewhere')}, /unknown state/],
  ]) assert.throws(() => build({version: 1, entries}, index), message);
});

test('an entry keyed by a legacy id is accepted for its host', () => {
  const {file} = build({version: 1, entries: {'usfs:9': e('disputed')}}, index);
  assert.deepEqual(Object.keys(file.entries), ['ridb:1']);
  assert.equal(file.entries['ridb:1'].ledger_key, 'usfs:9');
});

// Codex review 2026-12-17: a duplicate or neighbouring listing must not carry a route around a verified restriction.
test('a listing on a restricted pin or within one mile stops the build until it has an entry or a related disposition', () => {
  const near = {sites: [{id: 'ridb:1', name: 'Boat-in', lat: 48, lng: -116.8}, {id: 'osm:node:1', name: 'Same pin', lat: 48, lng: -116.8},
    {id: 'osm:node:2', name: 'Close', lat: 48.01, lng: -116.8}, {id: 'osm:node:3', name: 'Far', lat: 48.05, lng: -116.8}]};
  assert.throws(() => build({version: 1, entries: {'ridb:1': e('map_point')}}, near), /osm:node:1 "Same pin" 0 m[\s\S]*osm:node:2 "Close" 1112 m/);
  const related = {'osm:node:1': {disposition: 'independent', note: 'A separate place.'}, 'osm:node:2': {disposition: 'proposed', note: 'Same campground.'}};
  assert.throws(() => build({version: 1, entries: {'ridb:1': e('map_point', {related})}}, near), /osm:node:2 is marked proposed but has no ledger entry/);
  assert.throws(() => build({version: 1, entries: {'ridb:1': e('map_point', {related: {'osm:node:1': 'a note'}})}}, near), /needs a disposition/);
  const {file, proposed} = build({version: 1, entries: {'ridb:1': e('map_point', {related}),
    'osm:node:2': e('map_point', {verified_by: '', related: {'osm:node:1': {disposition: 'independent', note: 'A separate place.'}}})}}, near);
  assert.deepEqual([Object.keys(file.entries), proposed], [['ridb:1'], ['osm:node:2']]);
  // A confirmed arrival point is not a restriction, so its neighbours need no review.
  assert.doesNotThrow(() => build({version: 1, entries: {'ridb:1': e('arrival', {point: [-116.8, 48]})}}, near));
});

test('every listing near the Codex-verified restrictions of 2026-12-17 has a reviewed disposition', () => {
  const root = path.join(__dirname, '..');
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'docs/destinations/ledger.json'), 'utf8'));
  const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/search-index.json'), 'utf8'));
  assert.deepEqual(unaccounted(ledger, catalogue, 1609), []);
  // The duplicates Codex named are each covered: Bartoo, Kalispell, Jarvies, Fisherman's Group and Stevens Creek.
  for (const id of ['usfs:6773', 'usfs:6772', 'osm:node:13036664414', 'usfs:72189', 'osm:node:2344691858', 'osm:node:4958504258', 'osm:way:369742932'])
    assert.ok(ledger.entries[id], id);
  // Proposals publish nothing until Codex verifies them.
  for (const [id, entry] of Object.entries(ledger.entries)) if (!entry.verified_by) assert.equal(entry.proposed_by, 'Claude', id);
});

test('the proposed ledger in the repository builds against the published catalogue, with nothing published until verified', () => {
  const root = path.join(__dirname, '..');
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'docs/destinations/ledger.json'), 'utf8'));
  const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/search-index.json'), 'utf8'));
  const {file, proposed} = build(ledger, catalogue);
  const published = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/destinations.json'), 'utf8'));
  assert.deepEqual(published, file, 'data/campsites/destinations.json is rebuilt from the ledger');
  assert.equal(proposed.length + Object.keys(file.entries).length, Object.keys(ledger.entries).length);
});

// Codex review 2026-12-17: a proposed entry must not pass for an enforced restriction.
test('a neighbour covered only by a proposal is reported as pending, and is cleared once verified', () => {
  const near = {sites: [{id: 'ridb:1', name: 'Boat-in', lat: 48, lng: -116.8}, {id: 'osm:node:2', name: 'Close', lat: 48.01, lng: -116.8}]};
  const related = {'osm:node:2': {disposition: 'proposed', note: 'Same campground.'}};
  const back = {related: {'ridb:1': {disposition: 'member', note: 'The restricted host.'}}};
  const proposedOnly = {version: 1, entries: {'ridb:1': e('map_point', {related}), 'osm:node:2': e('disputed', {verified_by: '', ...back})}};
  const {pending, proposed} = build(proposedOnly, near);
  assert.deepEqual(proposed, ['osm:node:2']);
  assert.ok(pending.some(p => p.startsWith('osm:node:2: proposed disputed')));
  assert.ok(pending.some(p => p.startsWith('ridb:1: neighbour osm:node:2 is covered only by a proposal')));
  // A proposal never counts as enforced, even when its listing sits inside the radius with no disposition.
  const silent = {version: 1, entries: {'ridb:1': e('map_point'), 'osm:node:2': e('disputed', {verified_by: '', ...back})}};
  assert.ok(review(silent, near, 1609).pending.some(p => p.startsWith('ridb:1: neighbour osm:node:2')));
  const verified = {version: 1, entries: {'ridb:1': e('map_point', {related}), 'osm:node:2': e('disputed', back)}};
  assert.deepEqual(build(verified, near).pending, []);
});

test('the release check fails on a proposal or a stale published file, and passes when both are clean', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-dest-'));
  const near = {sites: [{id: 'ridb:1', name: 'Boat-in', lat: 48, lng: -116.8}, {id: 'osm:node:2', name: 'Close', lat: 48.01, lng: -116.8}]};
  const back = {related: {'ridb:1': {disposition: 'member', note: 'The restricted host.'}}};
  const write = (name, value) => { const f = path.join(dir, name); fs.writeFileSync(f, typeof value === 'string' ? value : JSON.stringify(value)); return f; };
  const index = write('index.json', near), out = path.join(dir, 'destinations.json');
  const run = (ledger, ...flags) => spawnSync(process.execPath, [path.join(__dirname, '../scripts/build-destinations.js'), write('ledger.json', ledger), index, out, ...flags], {encoding: 'utf8'});
  const related = {'osm:node:2': {disposition: 'proposed', note: 'Same campground.'}};
  const pendingLedger = {version: 1, entries: {'ridb:1': e('map_point', {related}), 'osm:node:2': e('disputed', {verified_by: '', ...back})}};
  assert.equal(run(pendingLedger).status, 0, 'a draft build still writes the verified entries');
  const blocked = run(pendingLedger, '--check-release');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /Release blocked/);
  const clean = {version: 1, entries: {'ridb:1': e('map_point', {related}), 'osm:node:2': e('disputed', back)}};
  assert.match(run(clean, '--check-release').stderr, /not the build of the ledger/, 'the published file still holds the earlier build');
  assert.equal(run(clean).status, 0);
  const ok = run(clean, '--check-release');
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Release-ready: 2 verified entries/);
});

test('the release workflow runs the destination release check before building the package', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/publish-hostinger.yml'), 'utf8');
  const check = workflow.indexOf('node scripts/build-destinations.js --check-release'), pack = workflow.indexOf('- run: npm run build\n');
  assert.ok(check > 0 && pack > check);
});
