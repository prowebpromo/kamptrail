'use strict';
// Which notes a campground answer carries (Codex review, 2026-12-17).
// With matches: site notes come only from the qualifying site classes. Campground-wide restrictions stay.
// With no match: the explanations of the exclusion stay, and amperage, which never excludes, is not mentioned.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const DQ = require('../data-quality.js');

const EQ = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van'];
const site = (count, eq = {}, more = {}) => [count, EQ.map(k => eq[k] ?? -1), more.veh || 0, more.drv || 0, more.e || 0, more.w || 0, more.s || 0, more.flags || 0];
const camp = (classes, limits) => ({site_classes: classes, ...(limits ? {site_limits: limits} : {})});
const run = (p, filters) => DQ.suitability(p, DQ.rigCriteria(filters));
const ELECTRIC = {rigLength: 35, hookups: ['electric']};

test('mixed known and unknown amperage among the qualifying sites is said as such', () => {
  const r = run(camp([site(4, {rv: 40}, {e: 30}), site(2, {rv: 40}, {e: 1})]), ELECTRIC);
  assert.deepEqual([r.state, r.qualifying, r.notes], ['fits', 6, ['amperage_mixed']]);
  assert.match(DQ.suitabilityText(r, DQ.rigCriteria(ELECTRIC)), /Some of these sites list electric amperage and some do not\./);
  // All qualifying sites without amperage: not listed. All with amperage: nothing to say.
  assert.deepEqual(run(camp([site(2, {rv: 40}, {e: 1})]), ELECTRIC).notes, ['amperage_unknown']);
  assert.deepEqual(run(camp([site(2, {rv: 40}, {e: 50})]), ELECTRIC).notes, []);
  // Amperage of a site that does not qualify (too short) is not a note about the ones that do.
  assert.deepEqual(run(camp([site(2, {rv: 40}, {e: 50}), site(3, {rv: 20}, {e: 1})]), ELECTRIC).notes, []);
  // Without an electric requirement no amperage note is made at all.
  assert.deepEqual(run(camp([site(2, {rv: 40}, {e: 1})]), {rigLength: 35}).notes, []);
});

test('warnings from sites that do not qualify are left out when other sites match', () => {
  const p = camp([
    site(5, {rv: 40}, {e: 50}),                       // qualifies
    site(2, {rv: 40}, {e: 50, flags: 1}),             // walk-in
    site(1, {rv: 40}, {veh: 30, e: 50}),              // vehicle shorter than equipment: conflict
    site(1, {rv: 40}, {e: 1, veh: 40, drv: 38}),             // amperage unknown, driveway below the vehicle limit: a caveat
    site(1, {rv: 40}, {e: 50, drv: 20}),              // driveway shorter than the rig: needs confirmation (2.62.1)
  ]);
  const r = run(p, ELECTRIC);
  assert.equal(r.qualifying, 6);
  assert.equal(r.counts.confirm, 1);
  assert.ok(!r.notes.includes('access') && !r.notes.includes('vehicle_shorter'), r.notes.join());
  // The caveat site qualifies, so its own notes stay, and amperage is mixed across the qualifying sites.
  // The short driveway is not a match, so its note is not one of the match's notes.
  assert.deepEqual(r.notes, ['amperage_mixed', 'driveway_below_vehicle']);
});

test('campground-wide restrictions stay with the answer whether or not sites match', () => {
  // A reviewed cap below a site's figure: the note about the cap stays when other sites match.
  const capped = run(camp([site(3, {rv: 40}), site(1, {rv: 45})], {cap: 40}), {rigLength: 35});
  assert.equal(capped.qualifying, 4);
  assert.ok(capped.notes.includes('site_exceeds_cap'), capped.notes.join());
  // Combined length with no travel length given: a caveat on every qualifying site.
  const combined = run(camp([site(3, {trailer: 40}, {veh: 60})], {combined: true}), {rigSize: 'trailer', rigLength: 35});
  assert.deepEqual([combined.state, combined.notes], ['caveat', ['verify_combined']]);
  // Published restriction wording with no reviewed limit.
  const warned = run(camp([site(3, {rv: 40})], {warn: true}), {rigLength: 35});
  assert.deepEqual([warned.state, warned.notes], ['caveat', ['restriction_text']]);
});

test('with no match, the reasons for the exclusion stay and amperage is not mentioned', () => {
  const capOut = run(camp([site(3, {rv: 40}, {e: 1})], {cap: 30}), ELECTRIC);
  assert.equal(capOut.state, 'no');
  assert.deepEqual(capOut.notes, ['cap_excludes', 'site_exceeds_cap']);
  const conflict = run(camp([site(2, {rv: 40}, {veh: 30, e: 1})]), ELECTRIC);
  assert.deepEqual([conflict.state, conflict.notes], ['conflict', ['vehicle_shorter']]);
  const access = run(camp([site(2, {rv: 40}, {e: 50, flags: 2})]), ELECTRIC);
  assert.deepEqual([access.state, access.notes], ['no', ['access']]);
});

test('the counts and states do not depend on the notes', () => {
  const p = camp([site(5, {rv: 40}, {e: 50}), site(2, {rv: 40}, {e: 1, flags: 1}), site(1, {rv: 40}, {veh: 30})]);
  const r = run(p, ELECTRIC);
  assert.deepEqual(r.counts, {fits: 5, caveat: 0, confirm: 0, alternative: 0, conflict: 1, unknown: 0, no: 2});
  assert.equal(r.state, 'fits');
});
