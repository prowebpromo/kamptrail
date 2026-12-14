const test = require('node:test');
const assert = require('node:assert/strict');
const {SERVICE, loadAreas} = require('../trail-areas-data.js');

const center = [0.02, 0.02];
const line = (id, points, publisher = 'Agency A') => ({
  type: 'Feature', id, properties: {objectid: id, sourceoriginator: publisher, trailtype: 'Terra Trail', hikerpedestrian: 'Yes'},
  geometry: {type: 'LineString', coordinates: points}
});
const collection = features => ({type: 'FeatureCollection', features});
function source(responses) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    assert.equal(new URL(url).origin + new URL(url).pathname, SERVICE + '/query');
    assert.equal(options.credentials, 'omit');
    calls.push(new URL(url).searchParams);
    assert.ok(responses.length, 'Unexpected USGS request');
    const next = responses.shift();
    return next instanceof Response ? next : new Response(JSON.stringify(next));
  };
  return {calls, fetchImpl};
}
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.0001, `${actual} vs ${expected}`);
}

test('uses a local envelope and explicit hiking flag, then clips miles and counts each source segment once per cell', async () => {
  const multipart = line(2, [], 'Agency B');
  multipart.geometry = {type: 'MultiLineString', coordinates: [
    [[0.02, 0.01], [0.02, 0.02]], [[0.03, 0.01], [0.03, 0.02]]
  ]};
  const data = [{objectIds: [1, 2]}, collection([
    line(1, [[-0.1, 0.025], [0.15, 0.025]]), multipart
  ])];
  const weight = data.reduce((sum, value) => sum + Buffer.byteLength(JSON.stringify(value)), 0);
  const mock = source(data);
  const summary = await loadAreas(center, mock);
  assert.equal(summary.bytes, weight);
  assert.equal(summary.sourceCount, 2);
  assert.ok(Number.isFinite(Date.parse(summary.checkedAt)));
  assert.equal(mock.calls.length, 2);
  assert.equal(mock.calls[0].get('geometry'), '0,0,0.1,0.1');
  assert.equal(mock.calls[0].get('geometryType'), 'esriGeometryEnvelope');
  assert.equal(mock.calls[0].get('returnIdsOnly'), 'true');
  assert.equal(mock.calls[1].get('objectIds'), '1,2');
  for (const request of mock.calls) assert.equal(request.get('where'), "trailtype='Terra Trail' AND hikerpedestrian IN ('Y','Yes')");
  const [southwest, southeast, northwest, northeast] = summary.areas;
  assert.deepEqual(southwest.bounds, [0, 0, 0.05, 0.05]);
  assert.deepEqual(southwest.center, [0.025, 0.025]);
  assert.deepEqual(summary.areas.map(a => a.segmentCount), [2, 1, 0, 0]);
  assert.deepEqual(southwest.agencies, ['Agency A', 'Agency B']);
  assert.deepEqual(southeast.agencies, ['Agency A']);
  assert.deepEqual(northwest.agencies, []);
  assert.equal(northeast.miles, 0);
  close(southeast.miles, 3.45467); // 0.05 degrees near the equator.
  close(southwest.miles, 3.45467 + 1.38187);
});

test('a shared border contributes miles to just one cell, touches contribute none and missing publishers stay unknown', async () => {
  const mock = source([{objectIds: [1, 2, 3]}, collection([
    line(1, [[0.05, 0], [0.05, 0.1]], null),
    line(2, [[0, 0.05], [0.1, 0.05]], 'Agency A'),
    line(3, [[-0.03, -0.03], [0, 0]])
  ])]);
  const {areas} = await loadAreas(center, mock);
  assert.deepEqual(areas.map(a => a.segmentCount), [0, 1, 1, 2]);
  assert.deepEqual(areas[3].agencies, ['Agency A', 'Publisher unspecified']);
  close(areas.reduce((sum, area) => sum + area.miles, 0), 13.81868);
});

test('western US sections use floor, and a path crossing the date line stays local', async () => {
  const mock = source([{objectIds: [1]}, collection([line(1, [[179.99, 0.025], [-179.99, 0.025]])])]);
  const east = await loadAreas([179.99, 0.025], mock);
  assert.equal(mock.calls[0].get('geometry'), '179.9,0,180,0.1');
  close(east.areas[1].miles, 0.69093);
  assert.equal(east.areas[0].miles, 0);
  const western = source([{objectIds: []}]);
  const bounds = await loadAreas([-109.52, 38.57], western);
  assert.equal(western.calls[0].get('geometry'), '-109.6,38.5,-109.5,38.6');
  assert.deepEqual(bounds.areas.map(a => a.segmentCount), [0, 0, 0, 0]);
  assert.equal(western.calls.length, 1);
});

test('object-ID batches stay below the source record limit and a later page cannot double count', async () => {
  const ids = Array.from({length: 129}, (_, i) => i + 1);
  const features = ids.map(id => line(id, [[0.01, 0.02], [0.02, 0.02]]));
  const mock = source([{objectIds: ids}, collection(features.slice(0, 128)), collection(features.slice(128))]);
  const {areas} = await loadAreas(center, mock);
  assert.equal(areas[0].segmentCount, 129);
  assert.deepEqual(areas[0].agencies, ['Agency A']);
  assert.equal(mock.calls[1].get('objectIds').split(',').length, 128);
  assert.equal(mock.calls[2].get('objectIds'), '129');
  await assert.rejects(loadAreas(center, source([
    {objectIds: ids}, collection(features.slice(0, 128)), collection([features[0]])
  ])), /unexpected or duplicate/);
});

test('shows no partial totals for a truncated page, missing record, bad use flag, invalid geometry, or unreadable source', async () => {
  const badUse = line(1, [[0, 0], [0.02, 0.02]]);
  badUse.properties.hikerpedestrian = 'N';
  const failures = [
    [new Response('', {status: 503})],
    [{objectIds: [1, 1]}],
    [{objectIds: [1]}, {...collection([]), exceededTransferLimit: true}],
    [{objectIds: [1]}, collection([])],
    [{objectIds: [1]}, collection([badUse])],
    [{objectIds: [1]}, collection([line(1, [[0, 0], [900, 0]])])],
    [{objectIds: null}, {count: 1}]
  ];
  for (const responses of failures) await assert.rejects(loadAreas(center, source(responses)));
  const zero = await loadAreas(center, source([{objectIds: null}, {count: 0}]));
  assert.equal(zero.sourceCount, 0);
});

test('guards dense searches and cancels an aborted search before issuing a request', async () => {
  const dense = source([{objectIds: Array.from({length: 4097}, (_, i) => i + 1)}]);
  await assert.rejects(loadAreas(center, dense), {code: 'too-dense', message: /record limit/});
  assert.equal(dense.calls.length, 1);
  const large = new Response('[]', {headers: {'content-length': String(7 * 1024 * 1024)}});
  await assert.rejects(loadAreas(center, source([{objectIds: [1]}, large])), {code: 'too-dense', message: /data limit/});
  const long = line(1, Array(200001).fill([0, 0]));
  await assert.rejects(loadAreas(center, source([{objectIds: [1]}, collection([long])])), {code: 'too-dense', message: /geometry limit/});
  const canceled = source([]);
  await assert.rejects(loadAreas(center, {...canceled, signal: AbortSignal.abort()}), {name: 'AbortError'});
  assert.equal(canceled.calls.length, 0);
});

test('counts distinct named trails per cell and overall, and leaves unnamed segments out of the name count', async () => {
  const named = (id, name, points) => {
    const feature = line(id, points);
    feature.properties.name = name;
    return feature;
  };
  const data = [{objectIds: [1, 2, 3, 4, 5]}, collection([
    named(1, 'Ridge Trail', [[0.01, 0.01], [0.04, 0.01]]),
    named(2, ' ridge  trail ', [[0.01, 0.02], [0.04, 0.02]]),
    named(3, 'Lake Loop', [[0.01, 0.03], [0.08, 0.03]]),
    named(4, 'null', [[0.01, 0.04], [0.04, 0.04]]),
    line(5, [[0.01, 0.045], [0.04, 0.045]])
  ])];
  const summary = await loadAreas(center, source(data));
  const [southwest, southeast] = summary.areas;
  assert.equal(southwest.namedTrails, 2);
  assert.equal(southwest.unnamedSegments, 2);
  assert.equal(southeast.namedTrails, 1);
  assert.equal(summary.namedTrails, 2);
  assert.ok(!('names' in southwest));
});

test('rejects an oversized or non-text trail name', async () => {
  const bad = line(1, [[0.01, 0.01], [0.04, 0.01]]);
  bad.properties.name = 'x'.repeat(201);
  await assert.rejects(loadAreas(center, source([{objectIds: [1]}, collection([bad])])), /invalid trail name/);
});

test('wider searches use larger cells centered on the map, and return named and unnamed paths for drawing', async () => {
  const named = line(1, [[-106.99, 38.51], [-106.95, 38.51]]);
  named.properties.name = 'Ridge Loop';
  const data = [{objectIds: [1, 2]}, collection([named, line(2, [[-106.93, 38.52], [-106.92, 38.52]])])];
  const mock = source(data);
  const summary = await loadAreas([-106.93, 38.545], {...mock, size: 4});
  assert.equal(mock.calls[0].get('geometry'), '-107.2,38.4,-106.8,38.8');
  assert.deepEqual(summary.bounds, [-107.2, 38.4, -106.8, 38.8]);
  assert.equal(summary.size, 4);
  assert.deepEqual(summary.areas.map(a => a.bounds), [
    [-107.2, 38.4, -107, 38.6], [-107, 38.4, -106.8, 38.6], [-107.2, 38.6, -107, 38.8], [-107, 38.6, -106.8, 38.8]
  ]);
  assert.equal(new Set(summary.areas.map(a => a.id)).size, 4);
  assert.equal(summary.namedTrails, 1);
  assert.equal(summary.trails.length, 1);
  assert.deepEqual(summary.trails[0].publishers, ['Agency A']);
  assert.equal(summary.trails[0].paths.length, 1);
  assert.equal(summary.unnamedPaths.length, 1);
  await assert.rejects(() => loadAreas([-106.93, 38.545], {...source([]), size: 3}), /Unsupported trail search size/);
});

test('the default search keeps the base cells and reports its block', async () => {
  const summary = await loadAreas(center, source([{objectIds: []}]));
  assert.equal(summary.size, 1);
  assert.deepEqual(summary.bounds, [0, 0, 0.1, 0.1]);
  assert.deepEqual(summary.unnamedPaths, []);
});
