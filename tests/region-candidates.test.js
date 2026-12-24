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

const zion = require('../scripts/zion-access.js');
test('Zion overnight rows reconcile to public inventory without reclassifying unknown roles', () => {
  const data = require('../docs/hikes/candidates/zion-inventory.json');
  // The review belongs to one inventory generation, kept here. The weekly refresh publishes newer ones.
  const {summary, audit, sidecars} = require('./fixtures/zion-inventory-source.json');
  assert.equal(require('../data/campsites/ridb-sites.json').generation, require('../data/sources/ridb-site-audit.json').generation);
  assert.equal(summary.generation, audit.generation);
  assert.equal(summary.generation, data.generation);
  for (const id of ['232445','272266']) {
    const entry = data.facilities[id];
    const names = Object.values(entry.classes).flat();
    assert.equal(names.length, new Set(names).size);
    assert.equal(names.length, entry.npsTotal);
    const omitted = audit.rows.filter(r => r.facility_id === id);
    assert.deepEqual(omitted.map(({campsite_id,name,role,reason}) => ({campsite_id,name,role,reason})), entry.excludedFromComparison);
    assert.equal(summary.facilities[id].t - omitted.length, names.length);
    for (const r of omitted) assert.ok(!names.includes(r.name));
    for (const key of ['ridb-site-status','ridb-site-lengths','ridb-facility-notices']) {
      const original = sidecars[key][id];
      assert.equal(entry.sidecars[key].retrieved_at, original.retrieved_at);
      assert.equal(entry.sidecars[key].url, original.url);
    }
  }
});

test('Zion measured highway dimensions are inclusive and independent of campsite fit', () => {
  for (const towing of [false,true]) {
    const limits = {widthIn:94,heightIn:136,weightLb:50000,...towing ?
      {combinedIn:600,hitchToRearAxleIn:312} : {lengthIn:429}};
    const rig = {towing,...limits};
    const trip = {entrance:'east',camp:'watchman',camping:true,rig,siteFits:true};
    assert.deepEqual(zion.approach(trip), []);
    for (const [key,limit] of Object.entries(limits)) {
      const check = value => zion.approach({...trip,rig:{...rig,[key]:value}});
      assert.deepEqual(check(limit + 0.01), [key + '_exceeded']);
      for (const bad of [undefined,null,'0',0,-1,NaN,Infinity]) assert.deepEqual(check(bad), [key + '_unknown']);
    }
  }
  for (const camp of ['south','watchman']) {
    const trip = {camp,entrance:'south',camping:true,crossesHighway:false,rig:{towing:true,combinedIn:620}};
    assert.deepEqual(zion.approach(trip), []);
    assert.ok(zion.approach({...trip,crossesHighway:true}).includes('combinedIn_exceeded'));
    assert.ok(zion.approach({...trip,camping:false}).length);
  }
});
test('Zion north lot applies measured 19 ft boundary to day vehicle and combination', () => {
  for (const towing of [true,false]) {
    const field = towing ? 'combinedIn' : 'lengthIn';
    for (const ft of [18,19,20]) {
      const dayVehicle = {towing,[field]:ft*12,widthIn:95};
      const {issues} = zion.review({hike:'canyon-overlook',dayVehicle});
      assert.equal(issues.includes('north_lot_' + field + '_exceeded'), ft > 19);
      assert.ok(issues.includes('day_highway_widthIn_exceeded'));
    }
  }
  assert.ok(zion.review({hike:'canyon-overlook'}).issues.includes('north_lot_configuration_unknown'));
});
test('Zion calendar, closure and shuttle rules never promote unverified points', () => {
  for (const date of ['2027-07-15','2027-12-26','2026-11-31','']) {
    assert.deepEqual(zion.seasonal(date), {shuttle:'UNKNOWN',south:'UNKNOWN'});
  }
  assert.ok(zion.review({camp:'south',date:'2026-12-19'}).issues.includes('south_closed'));
  assert.ok(zion.review({camp:'south',date:'2027-07-15'}).issues.includes('south_dates_unknown'));
  assert.ok(zion.review({hike:'watchman',date:'2027-07-15'}).issues.includes('trail_closed'));
  for (const [hike,stop] of [['grotto',5],['riverside',9]]) {
    for (const date of ['2026-12-26','2026-12-31']) {
      const r = zion.review({hike,date});
      assert.ok(r.issues.includes('shuttle_only'));
      assert.ok(r.guidance.includes('stop ' + stop));
    }
    assert.ok(zion.review({hike,date:'2027-07-15'}).issues.includes('shuttle_dates_unknown'));
  }
  for (const camp of ['watchman','south']) for (const hike of ['parus','watchman','grotto','riverside','canyon-overlook']) {
    const r = zion.review({hike,camp,point:[37,-113],verified:true,siteFits:true});
    assert.equal(r.point,null);
    assert.equal(r.routable,false);
  }
});

test('Zion off-season shuttles and beyond-Lodge vehicle restrictions are independent', () => {
  for (const towing of [true,false]) for (const ft of [18,19,20]) {
    const dayVehicle = {towing,[towing ? 'combinedIn' : 'lengthIn']:ft*12};
    const trip = {date:'2026-12-19',dayVehicle};
    const r = zion.review({...trip,hike:'riverside'});
    assert.ok(r.issues.includes('private_access_unverified'));
    assert.equal(r.issues.includes('beyond_lodge_authorization_required'),ft > 19);
    assert.equal(zion.review({...trip,hike:'grotto'}).issues.includes('lodge_designated_oversize_spaces_only'),ft > 19);
    assert.equal(zion.review({...trip,hike:'parus'}).issues.includes('visitor_center_large_vehicle_lot_only'),ft > 19);
  }
  assert.ok(zion.review({hike:'riverside'}).issues.includes('day_length_unknown'));
});

test('Zion uses dated winter evidence without inventing either spring reopening', () => {
  for (const [date,shuttle,south] of [
    ['2026-12-25','no_service','closed'], ['2026-12-26','service','closed'],
    ['2026-12-31','service','closed'], ['2027-01-01','service','closed'],
    ['2027-01-02','service','closed'], ['2027-01-03','no_service','closed'],
    ['2027-02-28','no_service','closed'], ['2027-03-01','UNKNOWN','closed'],
    ['2027-03-14','UNKNOWN','closed'], ['2027-03-15','UNKNOWN','UNKNOWN']
  ]) assert.deepEqual(zion.seasonal(date), {shuttle,south}, date);
  for (let d=1; d<=365; d++) {
    const date = new Date(Date.UTC(2027,0,d)).toISOString().slice(0,10);
    const shuttle=d<=2?'service':d<=59?'no_service':'UNKNOWN';
    const south=d<=73?'closed':'UNKNOWN';
    assert.deepEqual(zion.seasonal(date), {shuttle,south}, date);
    assert.ok(zion.review({date,hike:'watchman'}).issues.includes('trail_closed'));
    for (const hike of ['grotto','riverside']) {
      const r = zion.review({date,hike,camp:'south'});
      assert.equal(r.arrival.mode,d<=2?'shuttle_walk':'access_unconfirmed');
      assert.ok(r.issues.includes(d<=73?'south_closed':'south_dates_unknown'));
      assert.ok(r.issues.includes(d<=2?'shuttle_only':d<=59?'private_access_unverified':'shuttle_dates_unknown'));
      if (d<=90) assert.match(r.guidance,d<=2?/8:00 a.m.*4:30 p.m.*5:45 p.m/:/Spring restart date UNKNOWN/);
      assert.equal(r.point,null);
      assert.equal(r.routable,false);
    }
  }
});

test('Zion separates road geometry, pedestrian arrivals and authorization', () => {
  const trip = {camp:'watchman',entrance:'south',camping:true,crossesHighway:false,
    dayVehicle:{towing:false,lengthIn:216},date:'2026-12-26'};
  const check = (hike, overrides={}) => zion.review({...trip,hike,...overrides});
  const p = check('parus');
  assert.deepEqual(p.campJunction,[37.1987233,-112.9860116]);
  assert.deepEqual(p.arrival,{mode:'parking_walk',junction:[37.1990079,-112.9858142]});
  assert.ok(p.issues.includes('walking_connection_unverified'));
  assert.equal(p.point,null);
  assert.equal(p.routable,false);
  assert.deepEqual(check('parus',{camp:'south'}).campJunction,[37.2046815,-112.9833816]);
  for (const dayVehicle of [null,{towing:false,lengthIn:240},{towing:true,combinedIn:229}])
    assert.equal(check('parus',{dayVehicle}).arrival.junction,null);
  assert.deepEqual(check('watchman').arrival,{mode:'closed',junction:null});
  for (const [hike,stop] of [['grotto',5],['riverside',9]])
    assert.deepEqual(check(hike).arrival,{mode:'shuttle_walk',stop,junction:null});
  const canyon = check('canyon-overlook',{point:[37,-113],verified:true});
  assert.deepEqual(canyon.arrival,{mode:'private_vehicle',junction:null});
  assert.match(canyon.guidance,/right turns on entry and exit/);
  assert.equal(canyon.point,null);
  assert.equal(check('parus',{camp:'toString'}).campJunction,null);
});

// Run the Moab staging guards in the existing npm test entry point.
require('./moab-access.test.js');

// Draft-only Gunnison evidence, no app registration.
require('./gunnison-access.test.js');
