'use strict';
// 2.61.0: one suitability engine for every surface. Written before the engine (design note, Codex review of
// 2026-12-16). Each case is a site class as ridb-sites.json carries it:
//   [count, [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van], vehicle_ft, driveway_ft, electric, water, sewer, flags]
// Equipment: -1 not named, 0 named with no length, >0 feet. Electric: -2 conflict, -1 explicit no, 0 not stated,
// 1 yes with amperage unknown, >1 amperage. Water and sewer: -2, -1, 0, 1. Flags: 1 walk-in, 2 boat-in,
// 4 hike-in, 8 tent-only, 16 group, 32 role unknown.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const DQ = require('../data-quality.js');

const EQ = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van'];
const site = (count, eq = {}, more = {}) => [count, EQ.map(k => eq[k] ?? -1), more.veh || 0, more.drv || 0, more.e || 0, more.w || 0, more.s || 0, more.flags || 0];
const camp = (classes, limits = null, extra = {}) => ({facility_id: 1, site_classes: classes, ...(limits ? {site_limits: limits} : {}), ...extra});
const criteria = (filters) => DQ.rigCriteria(filters);
const run = (p, filters) => DQ.suitability(p, criteria(filters));
const FW35 = {rigSize: 'fifth_wheel', rigLength: 35};

test('a fifth wheel is judged by its own limit, never by a trailer or RV limit', () => {
  // Trailer 40 and fifth wheel 30 on the same site: a 35 ft fifth wheel does not fit.
  const shorter = run(camp([site(4, {trailer: 40, fifth_wheel: 30})]), FW35);
  assert.equal(shorter.state, 'no');
  assert.equal(shorter.qualifying, 0);
  // Trailer 40 and no fifth-wheel entry: an alternative for other equipment, not a fit and not "length fits".
  const other = run(camp([site(6, {trailer: 40, rv: 45})]), FW35);
  assert.equal(other.state, 'alternative');
  assert.equal(other.qualifying, 0);
  assert.equal(other.counts.alternative, 6);
  assert.equal(DQ.suitabilityIncluded(other, criteria(FW35)), false);
  assert.equal(DQ.suitabilityIncluded(other, criteria({...FW35, rigIncludeUnknown: true})), false);
  assert.ok(!/length fits/i.test(DQ.suitabilityText(other, criteria(FW35))));
  // A fifth-wheel entry with a length decides it.
  const fits = run(camp([site(2, {trailer: 40, fifth_wheel: 38})]), FW35);
  assert.deepEqual([fits.state, fits.qualifying], ['fits', 2]);
  assert.equal(DQ.suitabilityIncluded(fits, criteria(FW35)), true);
});

test('every constraint is met by the same site, and a known exclusion is never hidden by an unknown', () => {
  const electric = {...FW35, hookups: ['electric']};
  // A trailer-only 40 ft site with no electric cannot be a fifth-wheel alternative when electric is required.
  assert.equal(run(camp([site(3, {trailer: 40}, {e: -1})]), electric).state, 'no');
  // Length on one site, electric on another: no site qualifies.
  const split = run(camp([site(1, {fifth_wheel: 40}, {e: -1}), site(1, {fifth_wheel: 20}, {e: 30})]), electric);
  assert.deepEqual([split.state, split.qualifying], ['no', 0]);
  // A different clean site still qualifies the campground, and the counts stay apart.
  const mixed = run(camp([site(1, {fifth_wheel: 40}, {e: -1}), site(2, {fifth_wheel: 40}, {e: 50})]), electric);
  assert.deepEqual([mixed.state, mixed.qualifying, mixed.counts.no], ['fits', 2, 1]);
  // Unknown fifth-wheel limit under a reviewed 30 ft cap: the cap excludes it.
  assert.equal(run(camp([site(5, {trailer: 40})], {cap: 30}), FW35).state, 'no');
});

test('limits resolve before a clean answer: caps, combined length, vehicle and driveway', () => {
  // A reviewed 30 ft cap excludes a 35 ft rig even where a site lists 45 ft, and the discrepancy is named.
  const capped = run(camp([site(2, {fifth_wheel: 45})], {cap: 30}), FW35);
  assert.equal(capped.state, 'no');
  assert.ok(capped.notes.includes('site_exceeds_cap'));
  // Combined rule: a 35 ft trailer in a 55 ft combination cannot use a 45 ft combined maximum.
  const combined = {cap: 0, combined: true};
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 45})], combined), {...FW35, travelLength: 55}).state, 'no');
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 60})], combined), {...FW35, travelLength: 55}).state, 'fits');
  // Without the combination length the answer needs verification. Never a clean fit.
  const verify = run(camp([site(1, {fifth_wheel: 40}, {veh: 60})], combined), FW35);
  assert.equal(verify.state, 'caveat');
  assert.ok(verify.notes.includes('verify_combined'));
  // No combined rule: a vehicle maximum shorter than the rig conflicts with the equipment limit (Soldier Creek A65, 34/37).
  const a65 = run(camp([site(1, {fifth_wheel: 37}, {veh: 34})]), FW35);
  assert.equal(a65.state, 'conflict');
  // The other direction is not a conflict (A24, 66/65; B35, 35/60).
  assert.equal(run(camp([site(1, {fifth_wheel: 65}, {veh: 66})]), FW35).state, 'fits');
  assert.equal(run(camp([site(1, {fifth_wheel: 60}, {veh: 35})]), FW35).state, 'fits');
  // Unreviewed restriction text warns. It never becomes a cap.
  const warned = run(camp([site(1, {fifth_wheel: 40})], {warn: true}), FW35);
  assert.deepEqual([warned.state, warned.notes.includes('restriction_text')], ['caveat', true]);
});

// Elk Creek (Clearwater NF), ridb:234505, Idaho: the 13-site electric and length case. Not the Gunnison pilot's
// Elk Creek (ridb:234053, Colorado). Both are pinned by id in tests/suitability-elk-creek.test.js.
test('Elk Creek, Clearwater NF (ridb:234505, ID): 13 length-and-electric candidates with unknown amperage, and no fifth-wheel fits', () => {
  const elk = camp([site(11, {rv: 40, trailer: 40, tent: 40}, {veh: 40, drv: 40, e: 1}), site(2, {rv: 40, trailer: 40}, {veh: 40, drv: 35, e: 1})]);
  const any = run(elk, {rigLength: 35, hookups: ['electric']});
  assert.deepEqual([any.state, any.qualifying, any.counts.fits, any.counts.caveat], ['fits', 13, 11, 2]);
  assert.ok(any.notes.includes('driveway_below_vehicle'));
  assert.ok(any.notes.includes('amperage_unknown'));
  // Any type plus a length is a documented-length search. It approves no equipment type.
  assert.ok(!/fifth/i.test(DQ.suitabilityText(any, criteria({rigLength: 35, hookups: ['electric']}))));
  const fifth = run(elk, {...FW35, hookups: ['electric']});
  assert.deepEqual([fifth.state, fifth.qualifying, fifth.counts.alternative], ['alternative', 0, 13]);
});

test('hookups count only on explicit evidence, and unknown stays apart from an explicit no', () => {
  const e = value => run(camp([site(1, {fifth_wheel: 40}, {e: value})]), {...FW35, hookups: ['electric']}).state;
  assert.deepEqual([e(-1), e(-2), e(0), e(1), e(30)], ['no', 'conflict', 'unknown', 'fits', 'fits']);
  const w = value => run(camp([site(1, {fifth_wheel: 40}, {w: value})]), {...FW35, hookups: ['water']}).state;
  assert.deepEqual([w(-1), w(-2), w(0), w(1)], ['no', 'conflict', 'unknown', 'fits']);
  // Hookups only, no length: the site must still be RV inventory.
  assert.equal(run(camp([site(1, {}, {e: 50})]), {hookups: ['electric']}).state, 'no_data');
  assert.equal(run(camp([site(1, {rv: 0}, {e: 50})]), {hookups: ['electric']}).state, 'fits');
  // A named equipment entry with no length is an unknown length, not a fit.
  assert.equal(run(camp([site(1, {fifth_wheel: 0})]), FW35).state, 'unknown');
});

test('access, tent-only, group scope and unknown roles never count as individual RV sites', () => {
  for (const flags of [1, 2, 4, 8]) assert.equal(run(camp([site(3, {rv: 40}, {flags})]), {rigLength: 35}).state, 'no', String(flags));
  const group = run(camp([site(2, {fifth_wheel: 99}, {flags: 16})]), FW35);
  assert.deepEqual([group.state, group.qualifying, group.group], ['no_data', 0, 2]);
  const role = run(camp([site(4, {fifth_wheel: 40}, {flags: 32})]), FW35);
  assert.deepEqual([role.state, role.qualifying, role.roleUnknown], ['no_data', 0, 4]);
  // A visitor site beside them is counted on its own.
  const both = run(camp([site(4, {fifth_wheel: 40}, {flags: 32}), site(1, {fifth_wheel: 40})]), FW35);
  assert.deepEqual([both.state, both.qualifying, both.roleUnknown], ['fits', 1, 4]);
});

test('equipment columns: motorhome reads its own entry, then generic RV. Other types read only their own', () => {
  assert.equal(run(camp([site(1, {rv: 40})]), {rigSize: 'motorhome', rigLength: 35}).state, 'fits');
  assert.equal(run(camp([site(1, {rv: 40, motorhome: 30})]), {rigSize: 'motorhome', rigLength: 35}).state, 'no');
  assert.equal(run(camp([site(1, {rv: 40})]), {rigSize: 'trailer', rigLength: 35}).state, 'alternative');
  assert.equal(run(camp([site(1, {truck_camper: 25})]), {rigSize: 'truck_camper', rigLength: 22}).state, 'fits');
  // Any type uses the longest RV-type entry.
  assert.equal(run(camp([site(1, {pop_up: 20, trailer: 36})]), {rigLength: 35}).state, 'fits');
});

test('the campground answer is its best class, with every count kept', () => {
  const r = run(camp([site(2, {fifth_wheel: 30}), site(1, {fifth_wheel: 40}, {veh: 40, drv: 38}), site(3, {trailer: 40})]), FW35);
  assert.equal(r.state, 'caveat');
  assert.deepEqual(r.counts, {fits: 0, caveat: 1, confirm: 0, alternative: 3, conflict: 0, unknown: 0, no: 2});
  // 2.62.1: a driveway shorter than the rig is not a match. It needs confirmation and ranks below a caveat.
  const short = run(camp([site(2, {fifth_wheel: 30}), site(1, {fifth_wheel: 40}, {drv: 32}), site(3, {trailer: 40})]), FW35);
  assert.equal(short.state, 'confirm');
  assert.deepEqual(short.counts, {fits: 0, caveat: 0, confirm: 1, alternative: 3, conflict: 0, unknown: 0, no: 2});
});

test('no site data, old data and a mismatched evidence generation are never a fit', () => {
  assert.equal(run({facility_id: 1}, FW35).state, 'no_data');
  assert.equal(run({}, FW35).state, 'no_data');
  // Old ridb-sites data carries only the length signature. It cannot answer a typed query.
  assert.equal(run({facility_id: 1, rv_sigs: [[40, 0, 3]]}, FW35).state, 'unavailable');
  // A listing built from one generation is not judged against another.
  DQ.setSiteEvidenceGeneration('a1');
  try {
    assert.equal(run(camp([site(1, {fifth_wheel: 40})], null, {site_evidence_gen: 'b2'}), FW35).state, 'unavailable');
    assert.equal(run(camp([site(1, {fifth_wheel: 40})], null, {site_evidence_gen: 'a1'}), FW35).state, 'fits');
  } finally { DQ.setSiteEvidenceGeneration(null); }
  for (const state of ['no_data', 'unavailable']) {
    const r = {state, counts: {fits: 0, caveat: 0, alternative: 0, conflict: 0, unknown: 0, no: 0}, qualifying: 0, notes: []};
    assert.equal(DQ.suitabilityIncluded(r, criteria(FW35)), false);
    assert.equal(DQ.suitabilityIncluded(r, criteria({...FW35, rigIncludeUnknown: true})), true);
  }
});

test('one criteria object from filters: types, legacy values, travel length and the include-unknown choice', () => {
  assert.deepEqual(DQ.rigCriteria({rigSize: 'fifth_wheel', rigLength: 35, travelLength: 55, hookups: ['electric', 'bogus'], rigIncludeUnknown: true}),
    {type: 'fifth_wheel', lengthFt: 35, travelFt: 55, hookups: ['electric'], includeUnknown: true, siteActive: true});
  // A saved generic trailer stays a generic trailer. It is never promoted to a subtype.
  assert.equal(DQ.rigCriteria({rigSize: 'trailer'}).type, 'trailer');
  assert.equal(DQ.rigCriteria({rigSize: 'nonsense', rigLength: -3}).type, 'all');
  assert.equal(DQ.rigCriteria({rigSize: 'nonsense', rigLength: -3}).siteActive, false);
  assert.equal(DQ.rigCriteria({hookups: ['water']}).siteActive, true);
  assert.deepEqual(DQ.RIG_TYPES, ['all', 'tent', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van']);
});

test('applyFilters uses the engine: fits and caveats listed, alternatives and unknowns kept apart', () => {
  const f = (id, p) => ({properties: {id, type: 'established', fee_status: 'paid', ...p}});
  const rows = [
    f('fit', camp([site(1, {fifth_wheel: 40})])),
    f('caveat', camp([site(1, {fifth_wheel: 40}, {veh: 40, drv: 36})])),
    f('confirm', camp([site(1, {fifth_wheel: 40}, {drv: 30})])),
    f('alt', camp([site(1, {trailer: 40})])),
    f('unknown', camp([site(1, {fifth_wheel: 0})])),
    f('conflict', camp([site(1, {fifth_wheel: 37}, {veh: 34})])),
    f('none', {}),
  ];
  const ids = filters => DQ.applyFilters(rows, filters).map(r => r.properties.id);
  assert.deepEqual(ids(FW35), ['fit', 'caveat']);
  assert.deepEqual(ids({...FW35, rigIncludeUnknown: true}), ['fit', 'caveat', 'confirm', 'unknown', 'conflict', 'none']);
  assert.deepEqual(DQ.suitabilityAlternatives(rows, FW35).map(r => r.properties.id), ['alt']);
  // Type only, no length: the equipment must be named on a visitor site.
  assert.deepEqual(ids({rigSize: 'fifth_wheel'}), ['fit', 'caveat', 'confirm', 'unknown', 'conflict']);
});

test('one label function: the same result reads the same everywhere', () => {
  const c = criteria({...FW35, hookups: ['electric']});
  const r = run(camp([site(2, {fifth_wheel: 40}, {e: 50})]), {...FW35, hookups: ['electric']});
  assert.equal(DQ.suitabilityText(r, c), DQ.suitabilityText(structuredClone(r), structuredClone(c)));
  assert.match(DQ.suitabilityText(r, c), /2 sites/);
  assert.match(DQ.suitabilityText(run({}, FW35), criteria(FW35)), /No campsite details/);
});

test('no other file computes a rig fit', () => {
  const fs = require('node:fs'), path = require('node:path');
  const root = path.resolve(__dirname, '..');
  for (const name of ['app.js', 'data-loader.js', 'routes.js', 'trail-area-camps.js', 'trail-areas.js', 'trip-planner.js', 'filters.js']) {
    const text = fs.readFileSync(path.join(root, name), 'utf8');
    assert.ok(!/matchingSites|sitesFitting|siteLengthGaps|rv_sigs/.test(text), name);
  }
  const dq = fs.readFileSync(path.join(root, 'data-quality.js'), 'utf8');
  assert.ok(!/function matchingSites|function siteLengthGaps/.test(dq));
});

// Codex review of #250 (2026-12-16): the rig alone over a combined limit is excluded, even with no travel length.
test('a rig longer than a combined limit is excluded without a travel length', () => {
  const combined = {combined: true};
  // Vehicle maximum 32 ft including the tow vehicle, a 35 ft fifth wheel, no travel length saved.
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 32})], combined), FW35).state, 'no');
  // A reviewed combined cap shorter than the rig alone.
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 60})], {cap: 30, combined: true}), FW35).state, 'no');
  // The rig fits under the limit alone, and the travel length is unknown: verify, never a clean fit.
  const verify = run(camp([site(1, {fifth_wheel: 40}, {veh: 45})], combined), FW35);
  assert.deepEqual([verify.state, verify.notes.includes('verify_combined')], ['caveat', true]);
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 45})], {cap: 45, combined: true}), FW35).state, 'caveat');
  // With the travel length known, it decides.
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 45})], combined), {...FW35, travelLength: 50}).state, 'no');
  assert.equal(run(camp([site(1, {fifth_wheel: 40}, {veh: 60})], combined), {...FW35, travelLength: 55}).state, 'fits');
});

test('empty length and hookup filters give a count without implying a fit', () => {
  const c = criteria({rigSize: 'fifth_wheel', rigLength: 0, hookups: []});
  for (const n of [1, 2]) {
    const r = DQ.suitability(camp([site(n, {fifth_wheel: 0})]), c);
    assert.equal(DQ.suitabilityText(r, c), n === 1 ? '1 site listed.' : '2 sites listed.');
  }
});
