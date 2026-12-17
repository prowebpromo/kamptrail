'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../data-quality.js');
require('../routes.js');
const {nearby} = require('../trail-area-camps.js');

const center = [-109.5, 38.5];
function row(id, lng, lat, type, fee, extra = {}) {
  return {id, name: id, lng, lat, states: ['UT'], m: {t: type, f: fee}, ...extra};
}
// 2.61.0: a row with m.v stands for a row naming its facility (m.c) plus that facility's evidence in ridb-sites.json.
function catalogue(sites) {
  const siteDetails = {}, rows = sites.map((row, i) => {
    if (!Array.isArray(row.m?.v)) return row;
    const {v, ...m} = row.m, c = String(9000 + i);
    siteDetails[c] = {t: 1, r: 1, L: 0, v};
    return {...row, m: {...m, c}};
  });
  return {loadIndex: async () => ({version: 1, filter_version: 1, sites: rows}), siteDetails};
}

test('area campground results use published fee and type independently, including when they disagree with names', async () => {
  const index = catalogue([
    row('free established', ...center, 'established', 'free'),
    row('paid dispersed', ...center, 'dispersed', 'paid'),
    row('free-looking dispersed', ...center, 'dispersed', 'unknown'),
    row('conditional', ...center, 'backcountry', 'conditional'),
    row('parking', ...center, 'parking', 'free'),
    row('campground in name only', ...center, 'other', 'free'),
    row('cabin', ...center, 'lodging', 'paid')
  ]);
  const ids = async filters => (await nearby(center, 5, filters, index)).map(site => site.id);
  assert.deepEqual(await ids({}), ['conditional', 'free established', 'free-looking dispersed', 'paid dispersed']);
  assert.deepEqual(await ids({cost: 'free'}), ['free established']);
  assert.deepEqual(await ids({cost: 'paid', type: 'dispersed'}), ['paid dispersed']);
  assert.deepEqual(await ids({type: 'dispersed'}), ['free-looking dispersed', 'paid dispersed']);
  assert.deepEqual(await ids({cost: 'free', type: 'dispersed'}), []);
});

test('the selected radius includes its exact great-circle boundary and returns nearest sites first', async () => {
  const origin = [179.98, 51];
  const boundary = [-179.98, 51];
  const limit = globalThis.KampTrailRoutes.miles(origin, boundary);
  const index = catalogue([
    row('across meridian', ...boundary, 'established', 'paid', {states: ['AK']}),
    row('outside', -179.979, 51, 'dispersed', 'free'),
    row('at center', ...origin, 'established', 'free')
  ]);
  const sites = await nearby(origin, limit, {}, index);
  assert.deepEqual(sites.map(site => site.id), ['at center', 'across meridian']);
  assert.deepEqual(sites[1], {id: 'across meridian', name: 'across meridian', miles: limit,
    lng: -179.98, lat: 51, cost: 'paid', type: 'established'});
  assert.deepEqual((await nearby(origin, limit - 0.001, {}, index)).map(site => site.id), ['at center']);
});

test('national index failures, obsolete schemas and incomplete records are errors rather than empty lists', async () => {
  const loadIndex = async () => {throw new Error('Source unavailable');};
  await assert.rejects(nearby(center, 2, {}, {loadIndex}), /Source unavailable/);
  await assert.rejects(nearby(center, 2, {}, {loadIndex: async () => ({version: 1, sites: []})}), /filter details/);
  await assert.rejects(nearby(center, 2, {}, catalogue([row('invalid', NaN, 0, 'dispersed', 'free')])), /incomplete/);
  assert.deepEqual(await nearby(center, 2, {}, catalogue([])), []);
});

test('canceling one selection cannot publish its late result or cancel a second index consumer', async () => {
  let complete;
  const shared = new Promise(resolve => {complete = resolve;});
  const loadIndex = () => shared;
  const controller = new AbortController();
  const first = nearby(center, 5, {}, {loadIndex, signal: controller.signal});
  const second = nearby(center, 2, {}, {loadIndex});
  controller.abort();
  await assert.rejects(first, {name: 'AbortError'});
  complete(await catalogue([row('current listing', ...center, 'established', 'paid')]).loadIndex());
  assert.equal((await second)[0].id, 'current listing');
  let calls = 0;
  await assert.rejects(nearby(center, 5, {}, {signal: controller.signal, loadIndex() {calls++;}}), {name: 'AbortError'});
  assert.equal(calls, 0);
});

test('trailheads keep valid Forest Service points inside the cell, dedupe, and reject bad responses', async () => {
  const {trailheads} = require('../trail-area-camps.js');
  const bounds = [-119.6, 37.7, -119.55, 37.75];
  const f = (id, name, lng, lat, type = 'Point') => ({properties: {objectid: id, site_name: name}, geometry: {type, coordinates: [lng, lat]}});
  const reply = body => async url => {
    assert.match(String(url), /site_type%3D%27TRAILHEAD%27/);
    return {ok: true, text: async () => JSON.stringify(body)};
  };
  const heads = await trailheads(bounds, {fetcher: reply({features: [
    f(1, 'VALLEY  LOOP', -119.58, 37.72), f(1, 'DUPLICATE', -119.58, 37.72), f(2, 'ON EAST EDGE', -119.55, 37.72),
    f(3, 'OUTSIDE', -119.5, 37.72), f(4, '', -119.58, 37.72), f(5, 'LINE', -119.58, 37.72, 'LineString'), f(6, 'NORTH', -119.57, 37.74)
  ]})});
  assert.deepEqual(heads.map(h => [h.id, h.name]), [[1, 'Valley Loop'], [6, 'North']]);
  await assert.rejects(trailheads(bounds, {fetcher: reply({error: {code: 500}})}));
  await assert.rejects(trailheads(bounds, {fetcher: async () => ({ok: false})}));
  await assert.rejects(trailheads([1, 2], {fetcher: reply({features: []})}));
});

test('BLM trailheads keep only Trail Head points inside the area, trim names, dedupe, and reject bad responses', async () => {
  const {blmTrailheads} = require('../trail-area-camps.js');
  const bounds = [-107, 38.4, -106.8, 38.6];
  const point = (id, name, subtype, lng, lat) => ({type: 'Feature', properties: {OBJECTID: id, FET_NAME: name, FET_SUBTYPE: subtype},
    geometry: {type: 'Point', coordinates: [lng, lat]}});
  let asked;
  const reply = payload => async url => { asked = new URL(url); return {ok: true, text: async () => JSON.stringify(payload)}; };
  const heads = await blmTrailheads(bounds, {fetcher: reply({features: [
    point(1, ' Hartman Rocks Base Area ', 'Trail Head', -106.94, 38.5),
    point(1, 'Hartman Rocks Base Area', 'Trail Head', -106.94, 38.5),
    point(2, 'Top of Kill Hill', 'Access Point', -106.95, 38.5),
    point(3, 'Outside', 'Trail Head', -105, 38.5),
    point(4, '', 'Trail Head', -106.9, 38.5)
  ]})});
  assert.deepEqual([...heads], [{id: 'blm:1', name: 'Hartman Rocks Base Area', lng: -106.94, lat: 38.5}]);
  assert.equal(heads.truncated, undefined);
  const cut = await blmTrailheads(bounds, {fetcher: reply({exceededTransferLimit: true, features: [point(9, 'Gate', 'Trail Head', -106.9, 38.5)]})});
  assert.equal(cut.truncated, true);
  assert.equal(asked.hostname, 'gis.blm.gov');
  assert.equal(asked.searchParams.get('where'), "FET_SUBTYPE='Trail Head'");
  assert.equal(asked.searchParams.get('geometry'), bounds.join(','));
  await assert.rejects(blmTrailheads(bounds, {fetcher: reply({error: {code: 500}})}));
  await assert.rejects(blmTrailheads(bounds, {fetcher: async () => ({ok: false})}));
  await assert.rejects(blmTrailheads([1, 2], {fetcher: reply({features: []})}));
});

// 2.61.0: Trail-first uses the shared suitability engine. Site class: [count, [rv, trailer, fifth_wheel, motorhome,
// truck_camper, pop_up, camper_van], vehicle_ft, driveway_ft, electric, water, sewer, flags].
const EQ = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van'];
const cls = (count, eq = {}, e = 0) => [count, EQ.map(k => eq[k] ?? -1), 0, 0, e, 0, 0, 0];
const v = classes => ({m: {t: 'established', f: 'paid', v: classes}});

test('rig fit keeps documented fits first, and counts the unknown ones apart', async () => {
  const index = catalogue([
    row('fits', ...center, 'established', 'paid', v([cls(3, {rv: 40}, 30), cls(9, {rv: 20})])),
    row('one fits', ...center, 'established', 'paid', v([cls(1, {rv: 30})])),
    row('too short', ...center, 'established', 'paid', v([cls(9, {rv: 20})])),
    row('length blank', ...center, 'established', 'paid', v([cls(4, {rv: 0})])),
    row('no site details', ...center, 'dispersed', 'free')
  ]);
  const plain = await nearby(center, 5, {}, index);
  assert.equal(plain.length, 5);
  assert.equal(plain.undocumented, 0);
  assert.ok(plain.every(site => !('fitSites' in site)));
  const strict = await nearby(center, 5, {rigLength: 30}, index);
  assert.deepEqual(strict.map(site => [site.id, site.fit, site.fitSites]), [['fits', 'fits', 3], ['one fits', 'fits', 1]]);
  assert.equal(strict.undocumented, 2);
  // Included listings come after the fits and are never counted as fits. A campground whose every site is shorter never appears.
  const loose = await nearby(center, 5, {rigLength: 30, rigIncludeUnknown: true}, index);
  assert.deepEqual(loose.map(site => [site.id, site.fit, site.fitSites]), [['fits', 'fits', 3], ['one fits', 'fits', 1], ['length blank', 'unknown', 0], ['no site details', 'no_data', 0]]);
  // Length and hookup on the same site.
  const hooked = await nearby(center, 5, {rigLength: 30, hookups: ['electric']}, index);
  assert.deepEqual(hooked.map(site => [site.id, site.fitSites]), [['fits', 3]]);
  // Hookups alone now narrow the list too: every surface reads the same criteria.
  assert.deepEqual((await nearby(center, 5, {hookups: ['electric']}, index)).map(site => site.id), ['fits']);
  assert.deepEqual((await nearby(center, 5, {rigLength: 30, rigIncludeUnknown: true, type: 'dispersed'}, index)).map(site => site.id), ['no site details']);
  // The text is the engine's own, the same as on the map and the card.
  const DQ = globalThis.DataQuality, c = DQ.rigCriteria({rigLength: 30});
  assert.equal(strict[0].fitText, DQ.suitabilityText(DQ.suitability({site_classes: [cls(3, {rv: 40}, 30), cls(9, {rv: 20})]}, c), c));
});

test('a fifth wheel is matched on its own limit, and other-equipment matches are listed apart', async () => {
  const index = catalogue([
    row('fifth wheel 38', ...center, 'established', 'paid', v([cls(2, {trailer: 40, fifth_wheel: 38})])),
    row('fifth wheel 30', ...center, 'established', 'paid', v([cls(4, {trailer: 40, fifth_wheel: 30})])),
    row('trailer only', ...center, 'established', 'paid', v([cls(6, {trailer: 40})])),
    row('trailer tagged', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', r: ['trailer']}})
  ]);
  const found = await nearby(center, 5, {rigLength: 35, rigSize: 'fifth_wheel'}, index);
  assert.deepEqual(found.map(site => [site.id, site.fit, site.fitSites]), [['fifth wheel 38', 'fits', 2]]);
  assert.deepEqual(found.alternatives.map(a => a.id), ['trailer only']);
  assert.match(found.alternatives[0].text, /other equipment/);
  // Alternatives are never in the list, even with unknowns included.
  const loose = await nearby(center, 5, {rigLength: 35, rigSize: 'fifth_wheel', rigIncludeUnknown: true}, index);
  assert.ok(!loose.some(site => site.id === 'trailer only' || site.id === 'fifth wheel 30'));
  // Any type plus a length is a documented-length search.
  assert.deepEqual((await nearby(center, 5, {rigLength: 35}, index)).map(site => site.id), ['fifth wheel 30', 'fifth wheel 38', 'trailer only']);
});

test('the smallest accepted rig length is still a length, and never turns undocumented sites into fits', async () => {
  const DQ = globalThis.DataQuality, run = (classes, f) => DQ.suitability({site_classes: classes}, DQ.rigCriteria(f));
  // 0.001 ft is 0.3 mm. Rounded to whole millimetres it was 0, which meant no length asked.
  assert.deepEqual([run([cls(4, {rv: 0})], {rigLength: 0.001}).state, run([cls(4, {rv: 0}), cls(3, {rv: 20})], {rigLength: 0.001}).qualifying], ['unknown', 3]);
  const index = catalogue([
    row('blank', ...center, 'established', 'paid', v([cls(4, {rv: 0})])),
    row('listed', ...center, 'established', 'paid', v([cls(3, {rv: 20})])),
    row('none', ...center, 'dispersed', 'free')
  ]);
  const strict = await nearby(center, 5, {rigLength: 0.001}, index);
  assert.deepEqual(strict.map(site => [site.id, site.fitSites]), [['listed', 3]]);
  assert.equal(strict.undocumented, 2);
  // Zero and negative lengths mean no length was asked.
  assert.equal(DQ.rigCriteria({rigLength: 0}).siteActive, false);
  assert.equal(DQ.rigCriteria({rigLength: -2}).siteActive, false);
});

// 2.60.2: BLM primitive campsite points in the published catalogue.
test('every published BLM primitive campsite appears in Trail-first results with its own fee class, and rig fit never calls one a fit', async () => {
  // No totals are fixed: the catalogue changes with each BLM refresh. The expected rows come from the capture itself.
  const fs = require('node:fs'), path = require('node:path'), read = name => JSON.parse(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'));
  const published = read('data/campsites/search-index.json'), index = {loadIndex: async () => published};
  const held = new Set(read('data/sources/agency-quarantine.json').records.map(row => row.id));
  const miles = globalThis.KampTrailRoutes.miles, gunnison = [-106.943, 38.465];
  const expected = read('data/sources/blm-sites.json').features.filter(f => !held.has(f.properties.id) && miles(gunnison, f.geometry.coordinates) <= 25);
  const points = (await nearby(gunnison, 25, {type: 'dispersed'}, index)).filter(site => site.id.startsWith('blm-site:'));
  assert.deepEqual(points.map(site => site.id).sort(), expected.map(f => f.properties.id).sort());
  const source = new Map(expected.map(f => [f.properties.id, f]));
  for (const site of points) {
    const own = source.get(site.id);
    assert.deepEqual([site.cost, site.type, site.name, site.lng, site.lat], [own.properties.fee_status, 'dispersed', own.properties.name, ...own.geometry.coordinates], site.id);
  }
  for (const cost of ['free', 'paid']) {
    assert.deepEqual((await nearby(gunnison, 25, {type: 'dispersed', cost}, index)).filter(site => site.id.startsWith('blm-site:')).map(site => site.id).sort(),
      expected.filter(f => f.properties.fee_status === cost).map(f => f.properties.id).sort());
  }
  // The layer gives no site length, so rig fit never calls one a fit. They are counted, and labeled when included.
  const strict = await nearby(gunnison, 25, {type: 'dispersed', rigLength: 25}, index);
  assert.equal(strict.filter(site => site.id.startsWith('blm-site:')).length, 0);
  assert.ok(strict.undocumented >= points.length);
  const included = await nearby(gunnison, 25, {type: 'dispersed', rigLength: 25, rigIncludeUnknown: true}, index);
  assert.ok(included.filter(site => site.id.startsWith('blm-site:')).every(site => site.fitSites === 0 && site.fit === 'no_data'));
});

test('access wording kinds from a listing\'s own record reach the Trail-first list, and only those', async () => {
  const index = catalogue([
    row('river camp', ...center, 'dispersed', 'free', {m: {t: 'dispersed', f: 'free', x: ['river']}}),
    row('rough road camp', ...center, 'dispersed', 'free', {m: {t: 'dispersed', f: 'free', x: ['four_wheel_drive']}}),
    row('plain camp', ...center, 'dispersed', 'free'),
    row('malformed', ...center, 'dispersed', 'free', {m: {t: 'dispersed', f: 'free', x: 'river'}})
  ]);
  const sites = await nearby(center, 5, {}, index);
  assert.deepEqual(sites.map(site => [site.id, site.access]), [['malformed', undefined], ['plain camp', undefined], ['river camp', ['river']], ['rough road camp', ['four_wheel_drive']]]);
  // The published catalogue carries the kinds only on BLM points whose own description states them.
  const published = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, '../data/campsites/search-index.json'), 'utf8'));
  const marked = published.sites.filter(site => site.m.x);
  assert.ok(marked.every(site => site.id.startsWith('blm-site:') && Array.isArray(site.m.x) && site.m.x.length));
});
