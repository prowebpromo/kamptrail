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
  const index = catalogue([
    row('fits', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[40, 1, 3], [20, 0, 9]]}}),
    row('one fits', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[30, 0, 1]]}}),
    row('too short', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[20, 0, 9]]}}),
    row('length blank', ...center, 'established', 'paid', {m: {t: 'established', f: 'paid', g: [[0, 0, 4]]}}),
    row('no site details', ...center, 'dispersed', 'free')
  ]);
  const plain = await nearby(center, 5, {}, index);
  assert.equal(plain.length, 5);
  assert.equal(plain.undocumented, 0);
  assert.ok(plain.every(site => !('fitSites' in site)));

  const strict = await nearby(center, 5, {rigLength: 30}, index);
  assert.deepEqual(strict.map(site => [site.id, site.fitSites]), [['fits', 3], ['one fits', 1]]);
  assert.equal(strict.undocumented, 2);

  // Included listings are returned but never counted as a fit.
  const loose = await nearby(center, 5, {rigLength: 30, rigIncludeUnknown: true}, index);
  assert.deepEqual(loose.map(site => [site.id, site.fitSites]),
    [['fits', 3], ['length blank', 0], ['no site details', 0], ['one fits', 1]]);
  assert.equal(loose.undocumented, 0);

  // Length and hookup must be on the same site. Listings with no site details cannot prove a hookup.
  const hooked = await nearby(center, 5, {rigLength: 30, hookups: ['electric'], rigIncludeUnknown: true}, index);
  assert.deepEqual(hooked.map(site => [site.id, site.fitSites]), [['fits', 3]]);
  // Hookups alone, with no rig length, do not narrow this list.
  assert.equal((await nearby(center, 5, {hookups: ['electric']}, index)).length, 5);
  // Fee and type still apply with rig fit on.
  assert.deepEqual((await nearby(center, 5, {rigLength: 30, rigIncludeUnknown: true, type: 'dispersed'}, index)).map(site => site.id), ['no site details']);
});
