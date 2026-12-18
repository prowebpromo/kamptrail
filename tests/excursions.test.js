'use strict';
// 2.63.0 MVP: day-trip rules (excursions.js). The ledger is the reviewed one. The "validated" fixture is synthetic:
// Since 2026-12-17 every Tahoe arrival is verified. validated() is now a plain copy that tests can alter.
// It is never published (tests/hikes-build.test.js checks that).
const {test} = require('node:test');
const assert = require('node:assert/strict');
const X = require('../excursions.js');
const ledger = require('../docs/hikes/ledger.json');
const FALLEN = 'ridb:232769', NEVADA = 'ridb:232768';
const SUMMER = '2027-07-15T12:00:00Z', WINTER = '2027-01-15T12:00:00Z';
const hikes = Object.entries(ledger.hikes).map(([id, h]) => ({id, ...h}));
const VIK = ledger.arrivals['arrival:ca-parks:vikingsholm-lot'];
const validated = () => structuredClone(ledger.arrivals);
const pickup = len => ({kind: 'pickup', lengthFt: len});
const combo = {kind: 'pickup', towing: true, combinedFt: 55};

test('Vikingsholm: towing combination prohibited, 17 and 18 ft within the limit, 20 ft exceeds, unknown length unknown', () => {
  const r = X.checkVehicle(VIK.restrictions, combo);
  assert.equal(r.status, 'prohibited'); assert.equal(r.blocked, true);
  assert.equal(X.checkVehicle(VIK.restrictions, pickup(17)).status, 'within_limit');
  assert.equal(X.checkVehicle(VIK.restrictions, pickup(18)).status, 'within_limit');
  const twenty = X.checkVehicle(VIK.restrictions, pickup(20));
  assert.deepEqual([twenty.status, twenty.blocked], ['exceeds', true]);
  const unknown = X.checkVehicle(VIK.restrictions, pickup(null));
  assert.deepEqual([unknown.status, unknown.blocked], ['unknown', false]);
  // The disputed 15 ft trailer figure never permits a trailer and is kept for display.
  assert.equal(r.disputed.length, 1);
  // Wording: within never reads as a guarantee. Unknown asks for the length.
  assert.match(X.vehicleText(X.checkVehicle(VIK.restrictions, pickup(17))), /does not guarantee/);
  assert.match(X.vehicleText(unknown), /Add your day vehicle length/);
  assert.match(X.vehicleText(r), /Trailers are not allowed/);
});

test('a missing limit is unknown, never a fit, and does not by itself withhold a drive time', () => {
  const bay = ledger.arrivals['arrival:usfs:bayview-trailhead'];
  const r = X.checkVehicle(bay.restrictions, pickup(22));
  assert.deepEqual([r.status, r.blocked], ['no_published_limit', false]);
  assert.match(X.vehicleText(r), /not a confirmation/);
  const p = X.pairing({campgroundId: NEVADA, hike: hikes.find(h => h.id.endsWith('cascade-falls-trail')), arrivals: ledger.arrivals, vehicle: pickup(null), date: SUMMER});
  assert.deepEqual([p.status, p.routable], ['drive', true]);
});

test('every measure is checked on its own, never inferred from overall length (Zion dimensions)', () => {
  const zion = [{scope: 'road_segment', kind: 'enforceable', measure: 'single_length', max_ft: 35.75},
    {scope: 'road_segment', kind: 'enforceable', measure: 'combined_length', max_ft: 50},
    {scope: 'road_segment', kind: 'enforceable', measure: 'kingpin_rear_axle', max_ft: 26},
    {scope: 'road_segment', kind: 'enforceable', measure: 'width', max_ft: 7.83},
    {scope: 'road_segment', kind: 'enforceable', measure: 'height', max_ft: 11.33},
    {scope: 'road_segment', kind: 'enforceable', measure: 'weight', max: 50000}];
  // A 35 ft fifth wheel with known combined length and nothing else: the unknown measures stay unknown.
  const r = X.checkVehicle(zion, {kind: 'pickup', towing: true, combinedFt: 55});
  assert.equal(r.status, 'exceeds');
  assert.ok(r.reasons.some(x => x.code === 'exceeds' && x.measure === 'combined_length'));
  // The 35 ft 9 in single-vehicle limit is not compared with the 48 ft combination.
  const ok = X.checkVehicle(zion, {kind: 'pickup', towing: true, combinedFt: 48});
  assert.ok(!ok.reasons.some(x => x.code === 'exceeds'));
  assert.equal(ok.status, 'unknown');
  assert.ok(ok.reasons.some(x => x.code === 'measure_unknown' && x.measure === 'kingpin_rear_axle'));
  const full = X.checkVehicle(zion, {kind: 'pickup', towing: true, lengthFt: 20, combinedFt: 48, kingpinToRearAxleFt: 22, widthFt: 7.8, heightFt: 11, weightLb: 22000});
  assert.equal(full.status, 'within_limit');
});

test('advisories never block and never prohibit (Island in the Sky over-25 ft guidance)', () => {
  const r = X.checkVehicle([{scope: 'trailhead_parking', kind: 'advisory', measure: 'single_length', max_ft: 25, text: 'Vehicles over 25 feet can park at four lots.'}], pickup(40));
  assert.deepEqual([r.status, r.blocked, r.advisories.length], ['no_published_limit', false, 1]);
});

test('open-season 17 ft pickup, all five arrivals verified (Codex, 2026-12-17): nine drive pairs and one walk, batched by base', () => {
  const g = X.compare({campgrounds: [{id: FALLEN}, {id: NEVADA}], hikes, arrivals: ledger.arrivals, vehicle: pickup(17), date: SUMMER});
  const all = g.cells.flat(), count = s => all.filter(c => c.status === s).length;
  assert.equal(all.length, 10);
  assert.deepEqual([count('drive'), count('walk'), count('pending')], [9, 1, 0]);
  // Moraine is a walk from Fallen Leaf only. From Nevada Beach it is a drive to the verified overflow lot.
  const moraine = all.filter(c => c.hike.endsWith('moraine-trail'));
  assert.deepEqual(moraine.map(c => [c.campground, c.status]), [[FALLEN, 'walk'], [NEVADA, 'drive']]);
  assert.deepEqual(g.batches.map(b => [b.campground, b.arrivals.length]), [[FALLEN, 4], [NEVADA, 5]]);
  for (const id of g.batches.flatMap(b => b.arrivals)) assert.equal(ledger.arrivals[id].state, 'verified');
  // 20 ft removes both Vikingsholm drive pairs and nothing else.
  const g20 = X.compare({campgrounds: [{id: FALLEN}, {id: NEVADA}], hikes, arrivals: ledger.arrivals, vehicle: pickup(20), date: SUMMER});
  const vik = g20.cells.flat().filter(c => c.hike.endsWith('vikingsholm-trail'));
  assert.deepEqual(vik.map(c => c.status), ['blocked', 'blocked']);
  assert.equal(g20.cells.flat().filter(c => c.status === 'drive').length, 7);
  assert.ok(g20.batches.every(b => !b.arrivals.includes('arrival:ca-parks:vikingsholm-lot')));
  const gt = X.compare({campgrounds: [{id: FALLEN}], hikes, arrivals: ledger.arrivals, vehicle: combo, date: SUMMER});
  assert.ok(!gt.batches[0].arrivals.includes('arrival:ca-parks:vikingsholm-lot'));
  // An unverified arrival is never batched (synthetic fixture: Glen Alpine set back to pending).
  const pend = validated(); Object.assign(pend['arrival:usfs:glen-alpine-trailhead'], {state: 'pending', point: null});
  const gp = X.compare({campgrounds: [{id: FALLEN}, {id: NEVADA}], hikes, arrivals: pend, vehicle: pickup(17), date: SUMMER});
  assert.ok(gp.batches.every(b => !b.arrivals.includes('arrival:usfs:glen-alpine-trailhead')));
  assert.equal(gp.cells.flat().filter(c => c.status === 'pending').length, 2);
});

test('dated winter closures last until the published schedule reopens, with no invented date', () => {
  const t = ledger.arrivals['arrival:usfs:taylor-creek-visitor-center-parking'];
  assert.equal(X.seasonFor(t, '2026-10-20T12:00:00Z').state, 'in_season', 'before the October 25 closure');
  assert.equal(X.seasonFor(t, '2026-10-26T12:00:00Z').state, 'closed_condition');
  assert.equal(X.seasonFor(t, '2027-05-20T12:00:00Z').state, 'closed_condition', 'still closed before June 1');
  assert.equal(X.seasonFor(t, '2027-06-02T12:00:00Z').state, 'in_season');
  const glen = ledger.arrivals['arrival:usfs:glen-alpine-trailhead'];
  assert.equal(X.seasonFor(glen, '2027-01-15T12:00:00Z').state, 'unknown', 'gate dates are on hold: unknown, never assumed open or closed');
  const camp = ledger.campgrounds['ridb:232768'];
  assert.equal(X.seasonFor(camp, '2026-12-17T12:00:00Z').state, 'closed_condition');
  assert.equal(X.seasonFor(camp, '2027-07-15T12:00:00Z').state, 'in_season');
});

test('seasons: out of season closes walk and drive, a dated condition counts only inside its dates', () => {
  const g = X.compare({campgrounds: [{id: FALLEN}], hikes, arrivals: validated(), vehicle: pickup(17), date: WINTER});
  const by = Object.fromEntries(g.cells[0].map(c => [c.hike.split(':').pop(), c.status]));
  assert.equal(by['ltbmu-moraine-trail'], 'closed');
  assert.equal(by['ltbmu-cascade-falls-trail'], 'closed');
  assert.equal(g.batches[0].arrivals.includes('arrival:usfs:bayview-trailhead'), false);
  const a = structuredClone(ledger.arrivals['arrival:usfs:bayview-trailhead']);
  a.conditions = [{from: '2027-01-10', to: '2027-01-20', status: 'open', text: 'Opened early this week.'}];
  assert.equal(X.seasonFor(a, WINTER).state, 'open_condition');
  assert.equal(X.seasonFor(a, '2027-02-15T00:00:00Z').state, 'out_of_season', 'the dated open status does not outlast its dates');
  a.conditions = [{from: '2027-07-01', to: '2027-07-31', status: 'closed', text: 'Lot closed for paving.'}];
  assert.equal(X.seasonFor(a, SUMMER).state, 'closed_condition');
});

test('shuttle access is its own mode and only applies while the shuttle season runs', () => {
  const arrivals = {'arrival:x:vc': {state: 'verified', point: [37.2, -112.99], schedule: [], restrictions: []},
    'arrival:x:th': {state: 'verified', point: [37.25, -112.95], schedule: [], restrictions: []},
    'arrival:x:shuttle': {state: 'verified', point: [37.2, -112.99], schedule: [{from: '03-01', to: '11-30'}], restrictions: []}};
  const hike = {id: 'hike:x:canyon', access: [{mode: 'park_and_shuttle', arrival: 'arrival:x:shuttle'}, {mode: 'drive_unhitched', arrival: 'arrival:x:th'}]};
  assert.equal(X.pairing({campgroundId: 'c', hike, arrivals, vehicle: pickup(17), date: SUMMER}).status, 'shuttle');
  const w = X.pairing({campgroundId: 'c', hike, arrivals, vehicle: pickup(17), date: WINTER});
  assert.deepEqual([w.status, w.arrivalId], ['drive', 'arrival:x:th']);
});

test('vehicle input is cleaned: kinds limited, blanks and negatives are unknown', () => {
  assert.deepEqual(X.vehicle({kind: 'spaceship', lengthFt: '', towing: 'yes'}), {kind: 'other', towing: false, lengthFt: null, combinedFt: null, kingpinToRearAxleFt: null, widthFt: null, heightFt: null, weightLb: null, label: ''});
  assert.equal(X.vehicle({kind: 'pickup', lengthFt: -3}).lengthFt, null);
});

test('Codex review of 2e3d432: a year-specific schedule wins, so the Moraine lot reopens with Fallen Leaf on May 21, 2027', () => {
  const m = ledger.arrivals['arrival:usfs:fallen-leaf-moraine-parking'];
  assert.equal(X.seasonFor(m, '2027-05-16T12:00:00Z').state, 'closed_condition', 'the typical mid-May start no longer reopens it early');
  assert.equal(X.seasonFor(m, '2027-05-20T12:00:00Z').state, 'closed_condition');
  assert.equal(X.seasonFor(m, '2027-05-21T12:00:00Z').state, 'in_season');
  assert.equal(X.seasonFor(m, '2027-10-12T12:00:00Z').state, 'out_of_season', 'the 2027 close date, not mid-October');
  // A year without its own entry falls back to the typical schedule.
  assert.equal(X.scheduleState(m.schedule, '2028-05-16T12:00:00Z').state, 'in_season');
  assert.equal(X.scheduleState(m.schedule, '2027-05-16T12:00:00Z').state, 'out_of_season');
});

test('Codex review of 2e3d432: unknown limits are reported, and each measure keeps its own unit', () => {
  const bay = ledger.arrivals['arrival:usfs:bayview-trailhead'];
  const r = X.checkVehicle(bay.restrictions, pickup(17));
  assert.equal(r.unknowns.length, 1);
  assert.equal(r.unknowns[0].scope, 'trailhead_parking');
  const weight = [{scope: 'road_segment', kind: 'enforceable', measure: 'weight', max: 50000}];
  assert.match(X.vehicleText(X.checkVehicle(weight, {kind: 'pickup', weightLb: 60000})), /60,000 lb\) is over the 50,000 lb weight limit/);
  assert.match(X.vehicleText(X.checkVehicle(weight, {kind: 'pickup'})), /50,000 lb weight limit applies here. Add your vehicle weight/);
  const height = [{scope: 'road_segment', kind: 'enforceable', measure: 'height', max_ft: 11.33}];
  assert.match(X.vehicleText(X.checkVehicle(height, {kind: 'pickup', heightFt: 12})), /12 ft\) is over the 11\.33 ft height limit/);
  assert.match(X.vehicleText(X.checkVehicle(VIK.restrictions, pickup(20))), /20 ft\) is over the 18 ft length limit/);
});

test('a closure between two windows ends at the next published opening', () => {
  const windows = [{from: '09-01', to: '10-31'}, {from: '03-01', to: '04-30'}];
  const closure = [{from: '2027-05-01', ends: 'schedule_reopens'}];
  assert.equal(X.scheduleState(windows, '2027-03-01').state, 'in_season');
  assert.equal(X.scheduleState(windows, '2027-08-31').state, 'out_of_season');
  assert.equal(X.conditionsOn(closure, '2027-08-31', windows).length, 1);
  assert.equal(X.conditionsOn(closure, '2027-09-01', windows).length, 0);
  assert.equal(X.scheduleState(windows, '2027-09-02').state, 'in_season');
  assert.equal(X.conditionsOn(closure, '2031-09-01', [{...windows[0], year: 2031}]).length, 0);
});

test('Codex: a base campground closed for the season is not a routing origin', () => {
  const seasons = ledger.campgrounds;
  const winter = X.compare({campgrounds: [{id: FALLEN}, {id: NEVADA}], hikes, arrivals: ledger.arrivals, vehicle: pickup(17), date: '2026-12-17T17:00:00Z', campgroundSeasons: seasons});
  assert.ok(winter.cells.flat().every(c => c.status === 'base_closed'));
  assert.deepEqual(winter.batches.map(b => b.arrivals.length), [0, 0]);
  const summer = X.compare({campgrounds: [{id: FALLEN}, {id: NEVADA}], hikes, arrivals: ledger.arrivals, vehicle: pickup(17), date: SUMMER, campgroundSeasons: seasons});
  assert.deepEqual(summer.batches.map(b => b.arrivals.length), [4, 5]);
  // A campground without a season record is judged by its hikes only, as before.
  const other = X.compare({campgrounds: [{id: 'ridb:1'}], hikes, arrivals: ledger.arrivals, vehicle: pickup(17), date: SUMMER, campgroundSeasons: seasons});
  assert.equal(other.cells[0].some(c => c.status === 'base_closed'), false);
});

// PR #259 retest P1-1 and P1-2: the published evidence, read on the Tahoe calendar whatever the planner's zone.
const published = require('../data/hikes/hikes.json');
const ZONE = published.regions['south-lake-tahoe'].timezone;
const pubHikes = Object.entries(published.hikes).map(([id, h]) => ({id, ...h}));
function counts(date, tz = ZONE, bases = [FALLEN, NEVADA]) {
  const g = X.compare({campgrounds: bases.map(id => ({id})), hikes: pubHikes, arrivals: published.arrivals, vehicle: pickup(17), date, campgroundSeasons: published.campgrounds, timeZone: tz});
  return g.cells.map(row => ({drive: row.filter(c => c.routable).length, walk: row.filter(c => c.status === 'walk').length, statuses: [...new Set(row.map(c => c.status))].sort().join(',')}));
}
const BOUNDARIES = [
  ['2027-05-20T18:00:00-07:00', [0, 0], 'base_closed'], ['2027-05-20T23:59:59-07:00', [0, 0], 'base_closed'],
  // Opening day: Taylor Creek parking (Lake of the Sky) opens June 1, so it is the one closed pair.
  ['2027-05-21T00:00:00-07:00', [3, 4]], ['2027-07-15T12:00:00-07:00', [4, 5]],
  ['2027-10-11T18:00:00-07:00', [4, 5]], ['2027-10-11T23:59:59-07:00', [4, 5]],
  ['2027-10-12T00:00:00-07:00', [0, 0], 'base_closed'],
  // 2028 has no published season: neither open nor confirmed closed, and nothing is routed.
  ['2028-01-15T12:00:00-08:00', [0, 0], 'base_season_unknown'],
];
test('P1-2: seasons change at Tahoe local midnight, not UTC midnight', () => {
  for (const [at, [fl, nb], only] of BOUNDARIES) {
    const [a, b] = counts(at);
    assert.deepEqual([a.drive, b.drive], [fl, nb], at);
    if (only) assert.deepEqual([a.statuses, b.statuses], [only, only], at);
    else assert.equal(a.walk, 1, `${at}: Moraine is a walk from Fallen Leaf`);
  }
  // A calendar date from the plan is already local and is not shifted.
  assert.deepEqual(counts('2027-05-20').map(x => x.drive), [0, 0]);
  assert.deepEqual(counts('2027-05-21').map(x => x.drive), [3, 4]);
});
test('P1-2: equivalent instants give the same Tahoe decision in Pacific, Eastern and UTC browsers', () => {
  const {execFileSync} = require('node:child_process');
  const script = `const X=require('./excursions.js'),d=require('./data/hikes/hikes.json');const tz=d.regions['south-lake-tahoe'].timezone;
    const at=${JSON.stringify(BOUNDARIES.map(b => b[0]))};
    console.log(JSON.stringify(at.map(a=>X.compare({campgrounds:[{id:'${FALLEN}'},{id:'${NEVADA}'}],hikes:Object.entries(d.hikes).map(([id,h])=>({id,...h})),arrivals:d.arrivals,vehicle:{kind:'pickup',lengthFt:17},date:new Date(a),campgroundSeasons:d.campgrounds,timeZone:tz}).cells.map(r=>r.map(c=>c.status).join()))));`;
  const runs = ['America/Los_Angeles', 'America/New_York', 'UTC'].map(TZ => execFileSync(process.execPath, ['-e', script], {env: {...process.env, TZ}, encoding: 'utf8'}));
  assert.equal(runs[1], runs[0]); assert.equal(runs[2], runs[0]);
});
test('P1-1: William Kent follows its published 2027 season', () => {
  const wk = published.campgrounds['ridb:232874'];
  assert.equal(wk.schedule[0].evidence[0].url, 'https://www.recreation.gov/camping/campgrounds/232874');
  assert.equal(wk.schedule[0].review.reviewer, 'Codex');
  assert.equal(wk.conditions[0].from, '2026-10-12', 'the winter closure history is kept');
  const state = at => X.seasonFor(wk, at, ZONE).state;
  assert.equal(state('2027-01-15T12:00:00-08:00'), 'closed_condition');
  assert.equal(state('2027-05-20T23:59:59-07:00'), 'closed_condition');
  assert.equal(state('2027-05-21T00:00:00-07:00'), 'in_season');
  assert.equal(state('2027-07-15T12:00:00-07:00'), 'in_season');
  assert.equal(state('2027-10-11T23:59:59-07:00'), 'in_season');
  assert.equal(state('2027-10-12T00:00:00-07:00'), 'out_of_season');
  // A summer base: William Kent with Nevada Beach routes in July 2027.
  assert.ok(counts('2027-07-15T12:00:00-07:00', ZONE, ['ridb:232874', NEVADA])[0].drive > 0);
});
test('P1-2: expired seasonal evidence is unknown, never open; records without seasonal evidence are not held back', () => {
  const s = X.seasonFor(published.campgrounds[FALLEN], '2028-07-15T12:00:00-07:00', ZONE);
  assert.equal(s.state, 'season_unknown');
  assert.equal(X.seasonFor({schedule: [{text: 'Open year round.'}]}, '2028-07-15T12:00:00-07:00', ZONE).state, 'unknown');
  // Vikingsholm lot (sunrise to sunset, no dated season) stays routable in July 2027.
  const vik = X.pairing({campgroundId: NEVADA, hike: pubHikes.find(h => h.id.includes('vikingsholm')), arrivals: published.arrivals, vehicle: pickup(17), date: '2027-07-15', timeZone: ZONE});
  assert.equal(vik.routable, true);
});
