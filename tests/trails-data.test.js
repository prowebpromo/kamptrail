const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const trails = require('../trails-data.js');

const center = [-110, 40];
const feature = (id = 1, properties = {}, coordinates = [[-110.01, 40], [-109.99, 40]]) => ({
  type: 'Feature', id,
  geometry: {type: 'LineString', coordinates},
  properties: {objectid: id, name: 'Source trail', permanentidentifier: `00000000-0000-0000-0000-${String(id).padStart(12, '0')}`, sourceoriginator: 'USGS test source', sourcedatadecscription: null, primarytrailmaintainer: 'FS', trailtype: 'Terra Trail', hikerpedestrian: 'Y', sourceeditdate: null, publisheddate: null, ...properties}
});
const collection = features => ({type: 'FeatureCollection', features});
const response = value => new Response(JSON.stringify(value), {headers: {'content-type': 'application/json'}});
function fetchSequence(values) {
  const calls = [];
  return {calls, fetcher: async (url, options) => {
    calls.push({url, options});
    assert.ok(values.length, 'No unexpected request');
    const item = values.shift();
    if (item instanceof Error) throw item;
    return item instanceof Response ? item : response(item);
  }};
}
async function loadFeatures(features, point = center, radius = 5) {
  const request = fetchSequence([{count: features.length}, collection(features)]);
  const result = await trails.load(point, radius, request);
  return {result, calls: request.calls};
}

test('query restricts the public USGS source to explicit terrestrial hiking and selected campground radius', () => {
  const url = new URL(trails.query(center, 5));
  assert.equal(url.origin + url.pathname, `${trails.SERVICE}/query`);
  assert.equal(url.searchParams.get('where'), "trailtype='Terra Trail' AND hikerpedestrian IN ('Y','Yes')");
  assert.equal(url.searchParams.get('geometry'), '-110,40');
  assert.equal(url.searchParams.get('distance'), '5');
  assert.equal(url.searchParams.get('units'), 'esriSRUnit_StatuteMile');
  assert.equal(url.searchParams.get('inSR'), '4326');
  assert.equal(url.searchParams.get('outSR'), '4326');
  assert.equal(url.searchParams.get('geometryType'), 'esriGeometryPoint');
  assert.equal(url.searchParams.get('f'), 'geojson');
  assert.equal(url.searchParams.get('resultRecordCount'), '1000');
  assert.equal(url.searchParams.get('maxAllowableOffset'), '0.00003');
  assert.equal(url.searchParams.get('geometryPrecision'), '5');
  assert.ok(!url.searchParams.get('outFields').includes('difficulty'));
  const count = new URL(trails.query(center, 2, {count: true}));
  assert.equal(count.searchParams.get('returnCountOnly'), 'true');
  assert.equal(count.searchParams.get('returnGeometry'), 'false');
  assert.equal(count.searchParams.get('f'), 'json');
  assert.equal(count.searchParams.get('outFields'), null);
});

for (const [label, maintainer, expectedName] of [['upper-pines', 'NPS', 'Valley Loop Trail'], ['wildwood', 'FS', 'Mount Pemigewasset Trail'], ['sand-flats-group', 'BLM', 'Slickrock']]) {
  test(`actual ${label} campground snapshot loads with individual source hiking flags and no invented rating`, async () => {
    const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/trails', `${label}.geojson`)));
    const meta = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/trails', `${label}-meta.json`)));
    const point = [meta.campground.lng, meta.campground.lat];
    const {result, calls} = await loadFeatures(fixture.features, point);
    assert.equal(result.sourceCount, fixture.features.length);
    assert.deepEqual(result.features, fixture.features);
    assert.ok(Number.isFinite(Date.parse(result.retrievedAt)));
    const expectedBytes = Buffer.byteLength(JSON.stringify({count: fixture.features.length})) + Buffer.byteLength(JSON.stringify(fixture));
    assert.equal(result.bytes, expectedBytes);
    assert.equal(calls.length, 2);
    assert.equal(new URL(calls[0].url).searchParams.get('returnCountOnly'), 'true');
    assert.equal(calls[1].options.credentials, 'omit');
    const visible = trails.filter(result.features, point, 5);
    assert.equal(visible.length, fixture.features.length);
    assert.ok(visible.some(f => f.properties.name === expectedName && f.properties.primarytrailmaintainer === maintainer));
    assert.ok(visible.every(f => !Object.hasOwn(f.properties, 'difficulty')));
    assert.ok(visible.every(f => ['Y', 'Yes'].includes(f.properties.hikerpedestrian)));
    const distances = visible.map(f => trails.distance(point, f));
    assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
    // The smaller radius filters geometric proximity only, never missing difficulty.
    assert.ok(trails.filter(visible, point, 2).every(f => trails.distance(point, f) <= 2));
  });
}

test('hiking filter keeps every unrated explicit-use trail, excludes unknown/negative and snow/water records, and preserves source text', () => {
  const yes = feature(1, {hikerpedestrian: 'Yes', name: '<script>source text</script>'});
  const y = feature(2, {hikerpedestrian: 'Y'});
  const candidates = [yes, y, ...[null, 'Null', 'No', 'N', '', 'yes'].map((v, i) => feature(i + 3, {hikerpedestrian: v})), feature(20, {trailtype: 'Snow Trail'}), feature(21, {trailtype: 'Water Trail'})];
  const before = JSON.stringify(candidates);
  const visible = trails.filter(candidates, center, 5);
  assert.deepEqual(visible, [yes, y]);
  assert.equal(JSON.stringify(candidates), before);
  assert.equal(visible[0].properties.name, '<script>source text</script>');
  assert.ok(visible.every(f => !('difficulty' in f.properties)));
});

test('proximity tests lines crossing the radius even when both endpoints are outside, including dateline crossing', () => {
  const crossing = feature(1, {}, [[-110.2, 40], [-109.8, 40]]);
  const far = feature(2, {}, [[-111, 40], [-110.8, 40]]);
  assert.equal(trails.distance(center, crossing), 0);
  assert.deepEqual(trails.filter([far, crossing], center, 2), [crossing]);
  const dateline = feature(3, {}, [[179.9, 0], [-179.9, 0]]);
  assert.ok(trails.distance([180, 0], dateline) < 1e-8);
  assert.ok(trails.distance([0, 0], dateline) > 10000);
  const multi = feature(4);
  multi.geometry = {type: 'MultiLineString', coordinates: [[[-111, 40], [-110.8, 40]], [[-110.01, 40], [-109.99, 40]]]};
  assert.equal(trails.distance(center, multi), 0);
  assert.equal(trails.distance(center, {geometry: {type: 'LineString', coordinates: [[NaN, 40], [-110, 40]]}}), Infinity);
});

test('zero matching source records skips geometry and never claims nearby trail coverage is complete', async () => {
  const request = fetchSequence([{count: 0}]);
  const result = await trails.load(center, 2, request);
  assert.deepEqual(result.features, []);
  assert.equal(result.sourceCount, 0);
  assert.equal(result.bytes, Buffer.byteLength('{"count":0}'));
  assert.equal(request.calls.length, 1);
  assert.equal(result.coverageComplete, undefined);
});

test('count bounds and malformed count fail before requesting line geometry', async () => {
  for (const value of [{count: 1001}, {count: -1}, {count: 1.2}, {count: '1'}, {}, {error: {code: 500}}, {count: 1, exceededTransferLimit: true}]) {
    const request = fetchSequence([value]);
    await assert.rejects(trails.load(center, 5, request));
    assert.equal(request.calls.length, 1);
  }
});

test('incomplete, changed-count, duplicate, malformed and unexpected source records fail as a whole', async () => {
  const samples = [
    {value: {...collection([feature()]), exceededTransferLimit: true}, count: 1},
    {value: collection([]), count: 1},
    {value: collection([feature(), feature()]), count: 2},
    {value: collection([feature(), feature(2, {permanentidentifier: feature().properties.permanentidentifier})]), count: 2},
    {value: collection([feature(1, {}, [[-110, 91], [-110, 40]])]), count: 1},
    {value: collection([feature(1, {}, [[-110, 40]])]), count: 1},
    {value: collection([feature(1, {hikerpedestrian: null})]), count: 1},
    {value: collection([feature(1, {trailtype: 'Water Trail'})]), count: 1},
    {value: collection([feature(1, {difficulty: 'Easy'})]), count: 1},
    {value: collection([feature(1, {sourceeditdate: 'yesterday'})]), count: 1},
    {value: collection([feature(1, {sourceoriginator: 5})]), count: 1},
    {value: collection([{...feature(), id: 99}]), count: 1},
    {value: {error: {code: 499}}, count: 1}
  ];
  for (const sample of samples) {
    const request = fetchSequence([{count: sample.count}, sample.value]);
    await assert.rejects(trails.load(center, 5, request));
  }
});

test('streaming response bounds reject oversized count and geometry before parsing', async () => {
  for (const isCount of [true, false]) {
    const cap = isCount ? 8192 : 1024 * 1024;
    let canceled = false;
    const stream = new ReadableStream({
      start(controller) {controller.enqueue(new Uint8Array(cap)); controller.enqueue(new Uint8Array(1));},
      cancel() {canceled = true;}
    });
    const request = fetchSequence(isCount ? [new Response(stream)] : [{count: 1}, new Response(stream)]);
    await assert.rejects(trails.load(center, 5, request), error => error.code === 'too-dense');
    assert.equal(canceled, true);
  }
});

test('declared large response, bad UTF-8, invalid JSON and HTTP failures are never usable trails', async () => {
  for (const value of [new Response('{}', {headers: {'content-length': '9000'}}), new Response(new Uint8Array([255])), new Response('not JSON'), new Response('unavailable', {status: 503})]) {
    await assert.rejects(trails.load(center, 5, fetchSequence([value])));
  }
});

test('oversized Content-Length rejects immediately even if stream cancellation never settles', async () => {
  let canceled = false;
  const stream = new ReadableStream({cancel() {canceled = true; return new Promise(() => {});}});
  const request = fetchSequence([new Response(stream, {headers: {'content-length': '9000'}})]);
  await assert.rejects(trails.load(center, 5, request), error => error.code === 'too-dense');
  assert.equal(canceled, true);
});

test('aggregate vertex cap rejects dense geometry without silently clipping source lines', async () => {
  const dense = feature(1, {}, Array.from({length: 60001}, () => [-110, 40]));
  await assert.rejects(loadFeatures([dense]), error => error.code === 'too-dense');
});

test('invalid coordinates or radius are rejected without network traffic', async () => {
  let called = false;
  for (const [point, radius] of [[[NaN, 40], 5], [[181, 40], 5], [[-110, 91], 5], [[-110], 5], [center, '5'], [center, 0], [center, 10]]) {
    assert.throws(() => trails.query(point, radius));
    await assert.rejects(trails.load(point, radius, {fetcher: () => {called = true;}}));
  }
  assert.equal(called, false);
});

test('already aborted and in-flight external cancellation reject even if an injected fetcher ignores the signal', async () => {
  const aborted = new AbortController(); aborted.abort();
  let called = false;
  await assert.rejects(trails.load(center, 5, {signal: aborted.signal, fetcher: () => {called = true;}}), {name: 'AbortError'});
  assert.equal(called, false);
  const controller = new AbortController(); let forwarded;
  const pending = trails.load(center, 5, {signal: controller.signal, fetcher: (_url, options) => {forwarded = options.signal; return new Promise(() => {});}});
  controller.abort();
  await assert.rejects(pending, {name: 'AbortError'});
  assert.equal(forwarded.aborted, true);
});

test('shared timeout rejects a stalled request and aborts the forwarded signal', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let forwarded;
  const pending = trails.load(center, 5, {fetcher: (_url, options) => {forwarded = options.signal; return new Promise(() => {});}});
  t.mock.timers.tick(15000);
  await assert.rejects(pending, {name: 'TimeoutError'});
  assert.equal(forwarded.aborted, true);
});

test('external cancellation also releases a stalled streaming body', async () => {
  const controller = new AbortController(); let canceled = false;
  const stream = new ReadableStream({cancel() {canceled = true;}});
  const pending = trails.load(center, 5, {signal: controller.signal, fetcher: async () => new Response(stream)});
  await new Promise(resolve => setImmediate(resolve));
  controller.abort();
  await assert.rejects(pending, {name: 'AbortError'});
  assert.equal(canceled, true);
});
