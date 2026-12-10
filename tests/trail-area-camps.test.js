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
