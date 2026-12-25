'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {build, unaccounted, review, historyOf, releasedPins} = require('../scripts/build-destinations.js');
const {spawnSync} = require('node:child_process'), os = require('node:os'), crypto = require('node:crypto');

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
  const published = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/destinations.json'), 'utf8'));
  // The published file is an input too: it holds the blocked pins of earlier refreshes.
  const recorded = JSON.parse(fs.readFileSync(path.join(root, 'data/sources/destination-pins.json'), 'utf8'));
  const {file, history, proposed} = build(ledger, catalogue, {previous: published, history: recorded});
  assert.deepEqual(published, file, 'data/campsites/destinations.json is rebuilt from the ledger');
  assert.deepEqual(recorded, history, 'data/sources/destination-pins.json records the same blocked pins');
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

// Codex review 2026-12-24: the weekly refresh rebuilds this file, and a source that moves a restricted listing by a few
// metres must not release the points people already saved as dropped pins or GPX waypoints.
const DQ = require('../data-quality.js');
const repository = () => { const read = file => JSON.parse(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
  return {ledger: read('docs/destinations/ledger.json'), index: read('data/campsites/search-index.json'), published: read('data/campsites/destinations.json'), history: read('data/sources/destination-pins.json')}; };
const move = (index, id, dLat, dLng = 0) => ({...index, sites: index.sites.map(row => row.id === id ? {...row, lat: row.lat + dLat, lng: row.lng + dLng} : row)});
const pointOf = (index, id) => { const row = index.sites.find(r => r.id === id); return [row.lng, row.lat]; };
const directions = point => ({pin: DQ.drivable({id: 'spot:1', type: 'spot'}, point), gpx: DQ.drivable({id: 'gpx:1', type: 'imported'}, point),
  link: /\/dir\/|destination=/.test(DQ.routingAction({id: 'gpx:1', type: 'imported'}, point[1], point[0]).href),
  trip: DQ.routeEligibility([[-105, 40], point, [-104, 41]].map(coordinates => ({properties: {id: 'gpx:' + coordinates}, geometry: {coordinates}}))).ok});
const BLOCKED = {pin: false, gpx: false, link: false, trip: false}, OPEN = {pin: true, gpx: true, link: true, trip: true};

test('every reviewed blocked pin is recorded in the ledger itself and published', () => {
  const {ledger, published} = repository();
  const pinned = Object.entries(ledger.entries).filter(([, entry]) => entry.block_pin);
  assert.deepEqual(pinned.map(([id]) => id).sort(), ['osm:way:227076661', 'ridb:247316', 'usfs:10982']);
  for (const [id, entry] of pinned) for (const point of entry.blocked_points)
    assert.ok(published.pins.some(pin => pin.id === id && String(pin.point) === String(point)), id);
});

for (const id of ['ridb:247316', 'usfs:10982', 'osm:way:227076661']) test(`${id}: the original, intermediate and current points all stay blocked when its source moves it twice`, () => {
  const {ledger, index, published, history} = repository();
  // 0.0001 degrees of latitude is about 11 m, well outside the 2 m match. The second move is longitude.
  const first = move(index, id, 0.0001), second = move(first, id, 0, 0.0002);
  const one = build(ledger, first, {previous: published, history}), two = build(ledger, second, {previous: one.file, history: one.history});
  assert.deepEqual([one.pending, two.pending], [[], []]);
  const reviewed = ledger.entries[id].blocked_points[0], points = [reviewed, pointOf(index, id), pointOf(first, id), pointOf(second, id)];
  try {
    assert.equal(DQ.setDestinationLedger(two.file), true);
    for (const point of points) assert.deepEqual(directions(point), BLOCKED, String(point));
    assert.equal(DQ.drivable({id}, pointOf(second, id)), false, 'the listing itself');
    assert.deepEqual(directions([reviewed[0] + 0.01, reviewed[1]]), OPEN, 'a place 900 m away is not blocked');
    // Even with no published file to read, the reviewed point is kept.
    assert.equal(DQ.setDestinationLedger(build(ledger, second).file), true);
    assert.deepEqual([directions(reviewed), directions(pointOf(second, id))], [BLOCKED, BLOCKED]);
  } finally { DQ.setDestinationLedger(null); }
  assert.deepEqual(build(ledger, second, {previous: two.file, history: two.history}).file, two.file, 'a rebuild with no movement changes nothing');
});

// A published file and its history that agree, as one earlier build wrote them.
const written = (pins, entries = {}) => ({previous: {version: 1, generation: generation({entries, pins}), entries, pins}, history: historyOf(pins)});
const generation = ({entries, aliases, pins}) => crypto.createHash('sha256').update(JSON.stringify({published: entries, ...(aliases ? {aliases} : {}), ...(pins ? {pins} : {})})).digest('hex').slice(0, 16);
test('a blocked pin is released only by a verified ledger entry that says so', () => {
  const at = {sites: [{id: 'ridb:1', legacy_ids: ['usfs:9'], name: 'Pinned', lat: 48, lng: -116.8}]};
  const old = {id: 'ridb:1', point: [-116.8, 47.9]}, pinned = {block_pin: true, blocked_points: [[-116.8, 48]]};
  const pins = (extra, before = [old], entries = {'usfs:9': e('disputed', extra)}) => build({version: 1, entries}, at, written(before)).file.pins;
  assert.deepEqual(pins(pinned), [{id: 'ridb:1', point: [-116.8, 48]}, old]);
  assert.equal(pins({block_pin: false}), undefined, 'the reviewer ended the pin block');
  // Losing the field, the review or the whole entry is not a release.
  assert.throws(() => pins({}), /would be released/);
  assert.throws(() => pins({block_pin: false, verified_by: ''}), /would be released/);
  assert.throws(() => pins({}, [old], {}), /would be released/);
  // The published host can become a member of another listing. Its pins follow it.
  assert.deepEqual(pins(pinned, [{id: 'usfs:9', point: [-116.8, 47.9]}])[1], old);
  assert.throws(() => pins(pinned, [{id: 'ridb:gone', point: [-116.8, 47.9]}]), /blocked pin would be released/);
  assert.throws(() => pins({block_pin: true}), /needs the reviewed blocked_points/);
});

const PINNED = ['ridb:247316', 'usfs:10982', 'osm:way:227076661'];
// A published directory on disk, refreshed through the command line.
function publishedDirectory() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-dest-')), root = path.join(__dirname, '..'), files = repository();
  const at = name => path.join(dir, name), save = (name, value) => fs.writeFileSync(at(name), JSON.stringify(value) + '\n'), text = name => fs.readFileSync(at(name), 'utf8');
  save('ledger.json', files.ledger); save('index.json', files.index); save('destinations.json', files.published); save('destination-pins.json', files.history);
  const run = (...flags) => spawnSync(process.execPath, [path.join(root, 'scripts/build-destinations.js'), at('ledger.json'), at('index.json'), at('destinations.json'), ...flags], {encoding: 'utf8'});
  return {...files, dir, at, save, text, run, clean: () => fs.rmSync(dir, {recursive: true, force: true})};
}

test('two refreshes in a row through the command line keep every earlier pin and still pass the release check', () => {
  const d = publishedDirectory();
  let current = d.index; const seen = d.published.pins.map(pin => String(pin.point));
  for (const step of [0.0001, 0.0003]) {
    for (const id of PINNED) { current = move(current, id, step); seen.push(String(pointOf(current, id))); }
    d.save('index.json', current);
    assert.match(d.run('--check-release').stderr, /not the build of the ledger/);
    d.save('before.json', JSON.parse(d.text('destinations.json')));
    const built = d.run(); assert.equal(built.status, 0, built.stderr);
    const check = d.run('--check-release'); assert.equal(check.status, 0, check.stderr);
    const kept = d.run('--check-pins', d.at('before.json')); assert.equal(kept.status, 0, kept.stderr);
  }
  const pins = JSON.parse(d.text('destinations.json')).pins;
  assert.deepEqual(pins.map(pin => String(pin.point)).sort(), [...new Set(seen)].sort());
  assert.deepEqual(JSON.parse(d.text('destination-pins.json')).pins, pins);
  assert.deepEqual(fs.readdirSync(d.dir).filter(name => name.endsWith('.tmp')), []);
  d.clean();
});

// Codex round 3 of PR 292: each of these files once rebuilt with the intermediate pin gone, and passed the release check.
test('a damaged or incomplete published file or history stops the build and the release check, and is left as found', () => {
  const d = publishedDirectory(), id = 'ridb:247316', first = move(d.index, id, 0.0001), second = move(first, id, 0.0002);
  d.save('index.json', first); assert.equal(d.run().status, 0);
  d.save('index.json', second);
  const middle = pin => String(pin.point) === String(pointOf(first, id));
  const good = {file: JSON.parse(d.text('destinations.json')), history: JSON.parse(d.text('destination-pins.json'))};
  assert.equal(good.file.pins.filter(middle).length, 1);
  const fewer = good.file.pins.filter(pin => !middle(pin)), signed = file => ({...file, generation: generation(file)});
  const {pins, ...noPins} = good.file, {generation: g, ...unsigned} = good.file;
  const published = {
    'the intermediate pin removed': {...good.file, pins: fewer}, 'the intermediate pin removed and the generation made to match': signed({...good.file, pins: fewer}),
    'pins: null': {...good.file, pins: null}, 'pins: null and a matching generation': signed({...good.file, pins: null}), 'pins: []': {...good.file, pins: []}, 'pins absent': noPins, 'pins absent and a matching generation': signed(noPins),
    'JSON null': null, 'only version: 1': {version: 1}, 'an empty array': [], 'another version': {...good.file, version: 2}, 'no generation': unsigned, 'entries: null': signed({...good.file, entries: null}),
    'a changed coordinate': {...good.file, pins: good.file.pins.map(pin => middle(pin) ? {...pin, point: [0, 0]} : pin)}, 'an invalid point': signed({...good.file, pins: [...good.file.pins, {id, point: [999, 0]}]}),
    'an extra pin the history lacks': signed({...good.file, pins: [...good.file.pins, {id, point: [-111, 41]}]}), 'a pin listed twice': signed({...good.file, pins: [...good.file.pins, good.file.pins[0]]}),
    'an altered entry': {...good.file, entries: {}}, 'text that is not JSON': 'not json', 'an empty file': '', 'no file': undefined};
  const history = {
    'the intermediate pin removed': {...good.history, pins: fewer}, 'the intermediate pin removed and the hash made to match': historyOf(fewer),
    'pins: null': {...good.history, pins: null}, 'JSON null': null, 'only version: 1': {version: 1}, 'text that is not JSON': 'not json', 'no file': undefined};
  const place = (name, value) => value === undefined ? fs.rmSync(d.at(name), {force: true}) : typeof value === 'string' ? fs.writeFileSync(d.at(name), value) : d.save(name, value);
  const state = () => ['destinations.json', 'destination-pins.json'].map(name => fs.existsSync(d.at(name)) ? d.text(name) : null);
  const refused = why => {
    const before = state();
    for (const flags of [[], ['--check-release']]) {
      const result = d.run(...flags);
      assert.equal(result.status, 1, `${why} ${flags}: ${result.stdout}`); assert.ok(result.stderr.trim(), why);
      assert.deepEqual(state(), before, `${why}: the files are left as found`);
      assert.deepEqual(fs.readdirSync(d.dir).filter(name => name.endsWith('.tmp')), [], why);
    }
  };
  for (const [why, value] of Object.entries(published)) { place('destination-pins.json', good.history); place('destinations.json', value); refused('published file with ' + why); }
  for (const [why, value] of Object.entries(history)) { place('destinations.json', good.file); place('destination-pins.json', value); refused('history with ' + why); }
  place('destinations.json', undefined); place('destination-pins.json', undefined); refused('both files missing');
  // The same files undamaged build, and keep the intermediate point.
  place('destinations.json', good.file); place('destination-pins.json', good.history);
  assert.equal(d.run().status, 0); assert.ok(JSON.parse(d.text('destinations.json')).pins.some(middle));
  // Both files losing the pin together is caught against the commit the refresh started from.
  d.save('before.json', good.file); assert.equal(d.run('--check-pins', d.at('before.json')).status, 0);
  const lost = JSON.parse(d.text('destinations.json')); lost.pins = lost.pins.filter(pin => !middle(pin));
  d.save('destinations.json', signed(lost)); d.save('destination-pins.json', historyOf(lost.pins));
  const caught = d.run('--check-pins', d.at('before.json')); assert.equal(caught.status, 1); assert.match(caught.stderr, /released without a review/);
  const ended = {...d.ledger, entries: {...d.ledger.entries, [id]: {...d.ledger.entries[id], block_pin: false}}};
  assert.deepEqual(releasedPins(ended, second, good.file, signed(lost)), [], 'a verified release is accepted');
  d.save('before.json', {...good.file, pins: fewer}); assert.match(d.run('--check-pins', d.at('before.json')).stderr, /earlier destinations file does not match/);
  d.clean();
});
