'use strict';
// 2.61.0 performance correction (Codex review, 2026-12-17): one catalogue pass yields the matches, the listings left
// out only for unknown evidence, and the other-equipment group. A listing's verdict is cached for the criteria in use.
// Accuracy is unchanged: every answer equals the per-listing engine computed afresh, on the real catalogue.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DQ = require('../data-quality.js');

const root = path.join(__dirname, '..');
const facilities = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/ridb-sites.json'), 'utf8'));
const routesContext = {DataQuality: DQ, URL, Set, Map, Math, Number, Date, Array, AbortController, setTimeout, clearTimeout};
vm.createContext(routesContext);
vm.runInContext(fs.readFileSync(path.join(root, 'routes.js'), 'utf8'), routesContext);
const R = routesContext.KampTrailRoutes;
const catalogue = () => JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/search-index.json'), 'utf8')).sites
  .map(row => R.indexFeature(row, facilities.facilities));

const EQ = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van'];
const cls = (count, eq = {}, more = {}) => [count, EQ.map(k => eq[k] ?? -1), more.veh || 0, more.drv || 0, more.e || 0, more.w || 0, more.s || 0, more.flags || 0];
const feature = (id, properties) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-106.9, 38.5]}, properties: {id, name: id, type: 'established', fee_status: 'paid', ...properties}});
// A criteria object with no cache key: the engine computes it afresh every time.
const fresh = filters => ({...DQ.rigCriteria(filters)});

// The filter grid: every rig type, lengths around common limits, travel length, each hookup and the include-unknown choice.
const GRID = [];
for (const rigSize of ['all', 'tent', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van', 'rv'])
  for (const rigLength of [0, 20, 35, 45])
    for (const hookups of [[], ['electric'], ['electric', 'water', 'sewer']])
      for (const rigIncludeUnknown of [false, true])
        GRID.push({rigSize, rigLength, hookups, rigIncludeUnknown, ...(rigLength === 35 ? {travelLength: 55} : {})});

// The listing-by-listing answer, from first principles, with nothing cached.
function expected(features, filters) {
  const c = fresh(filters), included = [], unknown = [], alternatives = [];
  const others = DQ.applyFilters(features, {...filters, rigSize: c.type === 'tent' || !DQ.RIG_TYPES.includes(filters.rigSize) ? filters.rigSize : 'all', rigLength: 0, hookups: [], rigIncludeUnknown: false});
  for (const f of others) {
    const p = f.properties;
    if (!c.siteActive) {
      if (c.type === 'all' || c.type === 'tent' || DQ.typeNamed(p, c.type)) included.push(f);
      continue;
    }
    const r = DQ.suitability(p, c);
    if (DQ.suitabilityIncluded(r, c)) included.push(f);
    else if (!c.includeUnknown && DQ.suitabilityIncluded(r, {...c, includeUnknown: true})) unknown.push(f);
    if (Array.isArray(p.site_classes) && r.state === 'alternative') alternatives.push(f);
  }
  return {included, unknown, alternatives};
}
const ids = list => list.map(f => f.properties.id);

test('one pass gives the same matches, unknowns and other-equipment group as the engine, across the full catalogue', () => {
  const features = catalogue();
  assert.ok(features.length > 30000 && features.filter(f => Array.isArray(f.properties.site_classes)).length > 1500);
  let compared = 0;
  for (const filters of GRID) {
    const want = expected(features, filters), got = DQ.filterBuckets(features, filters);
    assert.deepEqual(ids(got.matches), ids(want.included), JSON.stringify(filters));
    assert.deepEqual(ids(got.unknown), ids(want.unknown), JSON.stringify(filters));
    assert.deepEqual(ids(got.alternatives), ids(want.alternatives), JSON.stringify(filters));
    // The long-standing entry points give the same lists as the single pass.
    assert.deepEqual(ids(DQ.applyFilters(features, filters)), ids(got.matches));
    assert.deepEqual(ids(DQ.suitabilityAlternatives(features, filters)), ids(got.alternatives));
    compared++;
  }
  assert.equal(compared, GRID.length);
});

test('a cached verdict is the verdict computed afresh, for every listing and criteria in the grid', () => {
  const features = catalogue().filter(f => Array.isArray(f.properties.site_classes));
  for (const filters of GRID.filter(f => f.rigLength || f.hookups.length)) {
    const cached = DQ.rigCriteria(filters);
    for (const f of features) {
      const first = DQ.suitability(f.properties, cached), again = DQ.suitability(f.properties, cached);
      assert.equal(first, again, 'the second call reuses the first result');
      assert.deepEqual(JSON.parse(JSON.stringify(first)), JSON.parse(JSON.stringify(DQ.suitability(f.properties, fresh(filters)))), `${f.properties.id} ${JSON.stringify(filters)}`);
    }
  }
});

test('the cache follows the criteria, the evidence and the evidence generation', () => {
  const p = {id: 'x', site_classes: [cls(3, {fifth_wheel: 40}, {e: 50})], site_evidence_gen: 'g1'};
  DQ.setSiteEvidenceGeneration('g1');
  try {
    const fifth = DQ.rigCriteria({rigSize: 'fifth_wheel', rigLength: 35});
    assert.equal(DQ.suitability(p, fifth).state, 'fits');
    // Another rig: a new answer, not the cached one.
    assert.equal(DQ.suitability(p, DQ.rigCriteria({rigSize: 'fifth_wheel', rigLength: 45})).state, 'no');
    assert.equal(DQ.suitability(p, DQ.rigCriteria({rigSize: 'trailer', rigLength: 35})).state, 'alternative');
    assert.equal(DQ.suitability(p, DQ.rigCriteria({rigSize: 'fifth_wheel', rigLength: 35, hookups: ['sewer']})).state, 'unknown');
    // New evidence on the same listing replaces the cached answer.
    p.site_classes = [cls(3, {fifth_wheel: 30}, {e: 50})];
    assert.equal(DQ.suitability(p, fifth).state, 'no');
    p.site_limits = {cap: 30};
    assert.deepEqual(DQ.suitability(p, fifth).notes, ['cap_excludes']);
    // Evidence from another generation is unavailable, cached or not.
    DQ.setSiteEvidenceGeneration('g2');
    assert.equal(DQ.suitability(p, fifth).state, 'unavailable');
    DQ.setSiteEvidenceGeneration('g1');
    assert.equal(DQ.suitability(p, fifth).state, 'no');
  } finally { DQ.setSiteEvidenceGeneration(null); }
});

test('a shared result cannot be changed by one caller for another', () => {
  const p = {id: 'y', site_classes: [cls(2, {trailer: 40}, {e: 1})]};
  const c = DQ.rigCriteria({rigSize: 'trailer', rigLength: 35, hookups: ['electric']});
  const r = DQ.suitability(p, c);
  assert.ok(Object.isFrozen(r) && Object.isFrozen(r.counts) && Object.isFrozen(r.notes));
  assert.throws(() => { 'use strict'; r.counts.fits = 99; });
  assert.deepEqual(DQ.suitability(p, c).counts.fits, 2);
});

test('the other-equipment group and the unknown list respect every other filter, as the separate passes did', () => {
  const features = [
    feature('fits', {site_classes: [cls(2, {fifth_wheel: 40})]}),
    feature('other', {site_classes: [cls(4, {trailer: 40})]}),
    feature('other-free', {fee_status: 'free', site_classes: [cls(4, {trailer: 40})]}),
    feature('unknown', {site_classes: [cls(1, {fifth_wheel: 0})]}),
    feature('nodata', {}),
    feature('nodata-free', {fee_status: 'free'}),
  ];
  const fifth = {rigSize: 'fifth_wheel', rigLength: 35};
  const all = DQ.filterBuckets(features, fifth);
  assert.deepEqual([ids(all.matches), ids(all.unknown), ids(all.alternatives)], [['fits'], ['unknown', 'nodata', 'nodata-free'], ['other', 'other-free']]);
  const free = DQ.filterBuckets(features, {...fifth, cost: 'free'});
  assert.deepEqual([ids(free.matches), ids(free.unknown), ids(free.alternatives)], [[], ['nodata-free'], ['other-free']]);
  // With unknowns included they are matches, and nothing is reported as left out.
  const included = DQ.filterBuckets(features, {...fifth, rigIncludeUnknown: true});
  assert.deepEqual([ids(included.matches), ids(included.unknown)], [['fits', 'unknown', 'nodata', 'nodata-free'], []]);
  // No length or hookups: no group, no unknown list.
  const typeOnly = DQ.filterBuckets(features, {rigSize: 'fifth_wheel'});
  assert.deepEqual([ids(typeOnly.matches), typeOnly.unknown.length, typeOnly.alternatives.length], [['fits', 'unknown'], 0, 0]);
});
