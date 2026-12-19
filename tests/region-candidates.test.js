'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const script = require.resolve('../scripts/stage-region-candidates.js');
const {stage} = require(script);
const source = {field: 'arrival', scope: 'trailhead_parking', url: 'https://example.invalid/fixture',
  retrieved: '2025-01-01', quote: 'Synthetic source excerpt for testing only.'};
const sample = {key: 'qa-only', region: 'zion', name: 'Synthetic fixture', kind: 'arrival',
  candidate_point: [10, -20], evidence: [source]};
const batch = (...candidates) => ({candidate_version: 1, candidates});

test('three regions, three candidate types: no promotion, routable point or live ledger', () => {
  const input = batch(sample, {...sample, region: 'moab', kind: 'hike', candidate_point: null},
    {...sample, region: 'gunnison', kind: 'campground'});
  const copy = structuredClone(input);
  const staged = stage(input);
  assert.deepEqual(input, copy);
  assert.deepEqual(Object.keys(staged), ['review_queue_version', 'queue']);
  assert.equal(staged.queue.length, 3);
  for (const [i, row] of staged.queue.entries()) {
    assert.match(row.id, /^candidate:/);
    assert.equal(row.status, 'UNKNOWN');
    assert.equal(row.point, null);
    assert.equal(row.routable, false);
    assert.deepEqual(row.unreviewed.evidence, [source]);
    assert.deepEqual(row.unreviewed.candidate_point, input.candidates[i].candidate_point);
    for (const key of ['identity', 'arrival', 'access', 'vehicle_fit', 'fees', 'season', 'road_status', 'parking', 'permits', 'distance'])
      assert.equal(row.findings[key], 'UNKNOWN');
  }
  assert.throws(() => stage(staged));
});

test('reject Tahoe, unsupported versions, duplicate IDs and injected decisions', () => {
  for (const input of [null, batch(), {...batch(sample), candidate_version: 2}, batch(sample, sample),
    {...batch(sample), regions: {}}, {...batch(sample), version: 1}]) assert.throws(() => stage(input));
  for (const extra of [{region: 'south-lake-tahoe'}, {kind: 'hotel'}, {key: 'hike:usfs:frozen'},
    {name: ''}, {status: 'verified'}, {state: 'verified'}, {review: {reviewer: 'test'}},
    {routable: true}, {point: [10, -20]}, {fees: 'free'}, {vehicle_fit: true}, {evidence: []},
    {candidate_point: [91, 0]}, {candidate_point: [1, 200]}, {candidate_point: [null, 2]}])
    assert.throws(() => stage(batch({...sample, ...extra})), /candidates\[0\]/);
});

test('provenance requires a scope, field, source, real retrieval date and excerpt', () => {
  for (const extra of [{field: 'rating'}, {scope: 'all'}, {quote: ' '}, {url: 'file:///etc'},
    {url: 'https://user:password@example.invalid'}, {url: 'not a URL'}, {retrieved: '2025-02-29'},
    {retrieved: '2999-01-01'}, {verified: true}])
    assert.throws(() => stage(batch({...sample, evidence: [{...source, ...extra}]})), /evidence\[0\]/);
});

test('CLI is all-or-nothing, emits only JSON on success and never writes files', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-candidate-'));
  t.after(() => fs.rmdirSync(cwd));
  const run = (input, args = []) => spawnSync(process.execPath, [script, ...args], {cwd, input, encoding: 'utf8'});
  const good = run(JSON.stringify(batch(sample)));
  assert.equal(good.status, 0, good.stderr);
  assert.deepEqual(JSON.parse(good.stdout), stage(batch(sample)));
  for (const bad of [run('{'), run(JSON.stringify(batch(sample, {...sample, status: 'verified'}))),
    run(JSON.stringify(batch(sample)), ['--publish'])]) {
    assert.equal(bad.status, 1);
    assert.equal(bad.stdout, '');
    assert.match(bad.stderr, /Batch rejected/);
  }
  assert.deepEqual(fs.readdirSync(cwd), []);
});

test('Zion field review cannot supply a routing point or a published finding', () => {
  const input = require('../docs/hikes/candidates/zion.json');
  const {queue} = stage(input);
  assert.equal(queue.length, 11);
  for (const row of queue) {
    assert.equal(row.region, 'zion');
    assert.equal(row.routable, false);
    assert.equal(row.point, null);
    assert.equal(row.status, 'UNKNOWN');
    assert.ok(Object.values(row.findings).every(value => value === 'UNKNOWN'));
    for (const e of row.unreviewed.evidence) {
      assert.ok(['www.nps.gov','www.recreation.gov'].includes(new URL(e.url).hostname));
    }
  }
  const source = (kind, key) => queue.find(r => r.id === 'candidate:zion:' + kind + ':' + key).unreviewed;
  for (const key of ['watchman','south']) {
    const camp = source('campground', key);
    assert.ok(camp.candidate_point);
    assert.ok(camp.evidence.some(e => e.scope === 'road_segment' && e.field === 'vehicle_fit'));
  }
  for (const key of ['parus','watchman','grotto','riverside','canyon-overlook']) {
    assert.ok(source('hike', key).evidence.some(e => e.field === 'distance'));
  }
  assert.ok(source('hike','watchman').evidence.some(e => e.quote.includes('closed pending repairs')));
  for (const key of ['zion-lodge','temple-of-sinawava']) {
    assert.ok(source('arrival',key).evidence.some(e => e.quote.includes('closed to private vehicles')));
  }
  assert.ok(source('arrival','canyon-overlook').evidence.some(e => e.scope === 'trailhead_parking' && e.quote.includes('nineteen feet')));
  assert.equal(source('arrival','visitor-center').candidate_point, null);
});
