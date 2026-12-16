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
function catalogue(sites) {
  return {loadIndex: async () => ({version: 1, filter_version: 1, sites})};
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

test('rig fit keeps only campgrounds whose own site records list the length, and reports the undocumented ones', async () => {
  // Site signatures are [length ft, hookup bits, site count]. Length 0 means the record lists no length.
  const g = sigs => ({m: {t: 'established', f: 'paid', g: sigs}});
  const index = catalogue([
    row('fits', ...center, 'established', 'paid', g([[40, 1, 3], [20, 0, 9]])),
    row('one fits', ...center, 'established', 'paid', g([[30, 0, 1]])),
    row('too short', ...center, 'established', 'paid', g([[20, 0, 9]])),
    row('length blank', ...center, 'established', 'paid', g([[0, 0, 4]])),
    row('shorter and blank', ...center, 'established', 'paid', g([[20, 0, 5], [0, 0, 3]])),
    row('no site details', ...center, 'dispersed', 'free')
  ]);
  const plain = await nearby(center, 5, {}, index);
  assert.equal(plain.length, 6);
  assert.deepEqual([plain.undocumented, plain.undocumentedWithShorter, plain.lengthOnly, plain.typedWithLength], [0, 0, 0, 0]);
  assert.ok(plain.every(site => !('fitSites' in site)));

  const strict = await nearby(center, 5, {rigLength: 30}, index);
  assert.deepEqual(strict.map(site => [site.id, site.fitSites]), [['fits', 3], ['one fits', 1]]);
  // Three are left out for a missing length. One of them also lists shorter sites, which is a different case.
  assert.deepEqual([strict.undocumented, strict.undocumentedWithShorter], [3, 1]);

  // Included listings are returned but never counted as a fit, and each says why it has no fit.
  const loose = await nearby(center, 5, {rigLength: 30, rigIncludeUnknown: true}, index);
  assert.deepEqual(loose.map(site => [site.id, site.fitSites, site.shorterSites, site.unknownSites]), [
    ['fits', 3, 9, 0], ['length blank', 0, 0, 4], ['no site details', 0, 0, 0], ['one fits', 1, 0, 0], ['shorter and blank', 0, 5, 3]]);
  assert.equal(loose.undocumented, 0);
  // A campground whose every documented site is shorter never appears, with or without unknown lengths included.
  assert.ok(!loose.some(site => site.id === 'too short'));

  // Length and hookup must be on the same site. Listings with no site details cannot prove a hookup.
  const hooked = await nearby(center, 5, {rigLength: 30, hookups: ['electric'], rigIncludeUnknown: true}, index);
  assert.deepEqual(hooked.map(site => [site.id, site.fitSites]), [['fits', 3]]);
  // Hookups alone, with no rig length, do not narrow this list.
  assert.equal((await nearby(center, 5, {hookups: ['electric']}, index)).length, 6);
  // Fee and type still apply with rig fit on.
  assert.deepEqual((await nearby(center, 5, {rigLength: 30, rigIncludeUnknown: true, type: 'dispersed'}, index)).map(site => site.id), ['no site details']);
});

test('rig type and site length are never combined by inference, and the length-only count is reported', async () => {
  // Rig types (m.r) come from map tags and site lengths (m.g) from reservation records. No listing here has both.
  const index = catalogue([
    row('long sites', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[40, 0, 2]]}}),
    row('trailer tagged', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', r: ['trailer']}}),
    row('untagged', ...center, 'established', 'paid')
  ]);
  const both = await nearby(center, 5, {rigLength: 30, rigSize: 'trailer'}, index);
  assert.deepEqual(both.map(site => site.id), []);
  assert.deepEqual([both.typedWithLength, both.lengthOnly, both.undocumented], [0, 1, 1]);
  // Unknown lengths included: the trailer-tagged listing appears, labeled as no fit. The long-site listing does not gain a trailer claim.
  const loose = await nearby(center, 5, {rigLength: 30, rigSize: 'trailer', rigIncludeUnknown: true}, index);
  assert.deepEqual(loose.map(site => [site.id, site.fitSites]), [['trailer tagged', 0]]);
  // The length-only search is the caller dropping rig type. It returns length matches and nothing about trailers.
  const lengthOnly = await nearby(center, 5, {rigLength: 30, rigSize: 'all'}, index);
  assert.deepEqual(lengthOnly.map(site => [site.id, site.fitSites]), [['long sites', 2]]);
  assert.deepEqual([lengthOnly.typedWithLength, lengthOnly.lengthOnly], [0, 0]);
  // When a catalogue does report both on one listing, the overlap is counted, not assumed to be zero.
  const overlap = catalogue([row('both', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[40, 0, 2]], r: ['trailer']}})]);
  const found = await nearby(center, 5, {rigLength: 30, rigSize: 'trailer'}, overlap);
  assert.deepEqual([found.map(site => site.id), found.typedWithLength], [['both'], 1]);
});

// Independent review of 2.60.0, round 2.
const HELLGATE = [[0,0,1],[0,1,2],[20,0,3],[25,0,3],[28,0,1],[30,0,6],[32,0,5],[33,0,3],[35,0,8],[37,0,2],[38,0,1],[40,0,11],[41,0,1],[45,0,2],[46,0,1],[47,0,1],[49,0,1],[50,0,3],[55,0,2],[60,0,3],[80,0,2],[85,0,3],[95,0,1],[100,0,1],[104,0,1],[110,0,1],[115,0,1],[120,0,1]];

test('length gaps count only the sites that report the required hookups (Hellgate Campground, ridb:249999)', async () => {
  // Hellgate's only electric sites list no length. Its 20, 25 and 28 ft sites have no hookups, so they
  // are not the reason an electric search finds no fit, and 61 sites list 30 ft or more without electric.
  const DQ = globalThis.DataQuality, p = {rv_sigs: HELLGATE};
  assert.deepEqual(DQ.siteLengthGaps(p, 30), {shorter: 7, unknown: 3});
  assert.deepEqual(DQ.siteLengthGaps(p, 30, ['electric']), {shorter: 0, unknown: 2});
  assert.deepEqual(DQ.siteLengthGaps(p, 30, ['electric', 'water']), {shorter: 0, unknown: 0});
  const index = catalogue([row('ridb:249999', ...center, 'established', 'unknown', {name: 'Hellgate Campground', m: {t: 'established', f: 'unknown', g: HELLGATE}})]);
  const plain = await nearby(center, 5, {rigLength: 30}, index);
  assert.deepEqual(plain.map(site => [site.fitSites, site.shorterSites, site.unknownSites]), [[61, 7, 3]]);
  const strict = await nearby(center, 5, {rigLength: 30, hookups: ['electric']}, index);
  assert.deepEqual([strict.length, strict.undocumented, strict.undocumentedWithShorter], [0, 1, 0]);
  const loose = await nearby(center, 5, {rigLength: 30, hookups: ['electric'], rigIncludeUnknown: true}, index);
  assert.deepEqual(loose.map(site => [site.id, site.fitSites, site.shorterSites, site.unknownSites]), [['ridb:249999', 0, 0, 2]]);
  // A shorter site that does report the hookup is counted.
  assert.deepEqual(DQ.siteLengthGaps({rv_sigs: [[20, 1, 4], [20, 0, 9], [0, 1, 2], [0, 0, 5]]}, 30, ['electric']), {shorter: 4, unknown: 2});
});

test('the length-only preview counts documented matches and ignores the unknown-length toggle', async () => {
  // Two Yosemite campgrounds list sites of 30 ft or more. The others have no length or only a rig-type tag.
  const index = catalogue([
    row('ridb:232450', ...center, 'established', 'paid', {name: 'Lower Pines Campground', m: {t: 'established', f: 'paid', g: [[18,0,4],[24,0,29],[27,0,14],[30,0,2],[35,0,20],[40,0,6]]}}),
    row('ridb:232453', ...center, 'established', 'paid', {name: 'Bridalveil Creek Campground', m: {t: 'established', f: 'paid', g: [[15,0,34],[18,0,4],[20,0,9],[21,0,2],[22,0,14],[23,0,3],[24,0,6],[25,0,3],[30,0,2],[35,0,2]]}}),
    row('trailer tagged', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', r: ['trailer']}}),
    row('blank length', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[0, 0, 6]]}}),
    row('untagged', ...center, 'established', 'paid')
  ]);
  for (const rigIncludeUnknown of [false, true]) {
    const result = await nearby(center, 5, {rigLength: 30, rigSize: 'trailer', rigIncludeUnknown}, index);
    assert.equal(result.lengthOnly, 2, 'unknown lengths included: ' + rigIncludeUnknown);
    assert.equal(result.typedWithLength, 0);
  }
  assert.equal((await nearby(center, 5, {rigLength: 30, rigSize: 'all'}, index)).length, 2);
});

test('the smallest accepted rig length is still a length, and never turns undocumented sites into fits', async () => {
  const DQ = globalThis.DataQuality;
  // 0.001 ft is 0.3 mm. Rounded to whole millimetres it was 0, which meant no length asked.
  assert.equal(DQ.matchingSites({rv_sigs: [[0, 0, 4]]}, 0.001, [], false), 0);
  assert.equal(DQ.matchingSites({rv_sigs: [[0, 0, 4], [20, 0, 3]]}, 0.001, [], false), 3);
  assert.equal(DQ.matchingSites({rv_sigs: [[0, 0, 4], [20, 0, 3]]}, 0.001, [], true), 7);
  assert.deepEqual(DQ.siteLengthGaps({rv_sigs: [[0, 0, 4], [20, 0, 3]]}, 0.001), {shorter: 0, unknown: 4});
  const index = catalogue([
    row('blank', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[0, 0, 4]]}}),
    row('listed', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[20, 0, 3]]}}),
    row('none', ...center, 'dispersed', 'free')
  ]);
  const strict = await nearby(center, 5, {rigLength: 0.001}, index);
  assert.deepEqual(strict.map(site => [site.id, site.fitSites]), [['listed', 3]]);
  assert.equal(strict.undocumented, 2);
  const loose = await nearby(center, 5, {rigLength: 0.001, rigIncludeUnknown: true}, index);
  assert.deepEqual(loose.map(site => [site.id, site.fitSites]), [['blank', 0], ['listed', 3], ['none', 0]]);
  // Zero and negative lengths still mean no length was asked.
  assert.equal(DQ.matchingSites({rv_sigs: [[0, 0, 4]]}, 0, [], false), 4);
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
  assert.ok(included.filter(site => site.id.startsWith('blm-site:')).every(site => site.fitSites === 0));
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
