const test = require('node:test');
const assert = require('node:assert/strict');
const {samplePaths, summarize, elevations, estimate} = require('../trail-elevation.js');

const line = [[-119.6, 37.7], [-119.58, 37.7], [-119.56, 37.71]];

test('samples a trail evenly by distance, keeps its ends and stays within one terrain request', () => {
  const plan = samplePaths([line]);
  assert.equal(plan.samples.length, 40);
  assert.deepEqual([plan.samples[0].lng, plan.samples[0].lat], [-119.6, 37.7]);
  assert.deepEqual([plan.samples.at(-1).lng, plan.samples.at(-1).lat], [-119.56, 37.71]);
  assert.ok(plan.totalMeters > 3000 && plan.totalMeters < 5000);
  assert.ok(Math.abs(plan.spacingMeters - plan.totalMeters / 39) < 1);
  assert.deepEqual(plan.samples.map(s => s.id), plan.samples.map((_, i) => i));
});

test('samples each mapped part on its own and never joins the gap between parts', () => {
  const plan = samplePaths([line, [[-119.5, 37.8], [-119.49, 37.8]]]);
  assert.deepEqual([...new Set(plan.samples.map(s => s.part))], [0, 1]);
  const values = plan.samples.map(s => s.part === 0 ? 1000 : 2000);
  const result = summarize(plan.samples, values);
  assert.equal(result.gainM, 0);
  assert.equal(result.lossM, 0);
  assert.equal(result.minM, 1000);
  assert.equal(result.maxM, 2000);
});

test('rejects empty and zero-length paths', () => {
  assert.throws(() => samplePaths([]), /trail path/);
  assert.throws(() => samplePaths([[[0, 0], [0, 0]]]), /measurable/);
});

test('sums gain and loss only for steps of 3 m or more and ignores unknown values', () => {
  const samples = [0, 1, 2, 3, 4, 5, 6].map(id => ({id, part: 0}));
  const result = summarize(samples, [100, 101, 110, null, 104, 104.5, 90]);
  assert.equal(result.gainM, 10);
  assert.equal(result.lossM, 6 + 14);
  assert.equal(result.minM, 90);
  assert.equal(result.maxM, 110);
  assert.equal(result.valid, 6);
});

test('returns no summary when too many samples lack terrain values', () => {
  const samples = [0, 1, 2, 3, 4].map(id => ({id, part: 0}));
  assert.equal(summarize(samples, [100, null, null, 120, null]), null);
});

function service(fn) {
  return async (url, options) => {
    assert.equal(url, 'api/route-elevation.php');
    assert.equal(options.method, 'POST');
    assert.equal(options.credentials, 'same-origin');
    return fn(JSON.parse(options.body));
  };
}
const accept = () => true;

test('posts only sampled coordinates and matches values by id, not order', async () => {
  let body;
  const fetchImpl = service(request => {
    body = request;
    const samples = request.samples.map(s => ({id: s.id, lat: s.lat, lon: s.lon, status: 'value', elevation_m: 1000 + s.id}));
    return new Response(JSON.stringify({ok: true, retrieved_at: '2026-12-10T00:00:00Z', source: {}, samples: samples.reverse()}));
  });
  const plan = samplePaths([line]);
  const result = await elevations(plan.samples, {fetchImpl, validate: accept});
  assert.deepEqual(Object.keys(body), ['samples']);
  assert.deepEqual(Object.keys(body.samples[0]).sort(), ['id', 'lat', 'lon']);
  assert.equal(result.values[0], 1000);
  assert.equal(result.values[39], 1039);
});

test('treats no-data samples as unknown, never zero, and surfaces service errors with their status', async () => {
  const noData = service(request => new Response(JSON.stringify({ok: true, retrieved_at: 'x', source: {},
    samples: request.samples.map(s => ({id: s.id, lat: s.lat, lon: s.lon, status: 'no_data', elevation_m: null}))})));
  const plan = samplePaths([line]);
  const result = await elevations(plan.samples, {fetchImpl: noData, validate: accept});
  assert.ok(result.values.every(v => v === null));
  assert.equal(summarize(plan.samples, result.values), null);
  const busy = service(() => new Response('{}', {status: 429}));
  await assert.rejects(elevations(plan.samples, {fetchImpl: busy, validate: accept}), error => error.status === 429);
  const invalid = service(() => new Response('{}'));
  await assert.rejects(elevations(plan.samples, {fetchImpl: invalid, validate: () => false}), /could not be validated/);
});

test('estimate returns the climb with its sample spacing', async () => {
  const fetchImpl = service(request => new Response(JSON.stringify({ok: true, retrieved_at: '2026-12-10T00:00:00Z', source: {},
    samples: request.samples.map(s => ({id: s.id, lat: s.lat, lon: s.lon, status: 'value', elevation_m: 1000 + s.id * 10}))})));
  const result = await estimate([line], {fetchImpl, validate: accept});
  assert.equal(result.samples, 40);
  assert.equal(Math.round(result.summary.gainM), 390);
  assert.equal(result.summary.lossM, 0);
  assert.ok(result.spacingMeters > 90 && result.spacingMeters < 130);
});

test('a trail with many mapped parts stays within one terrain request and keeps its longest parts', () => {
  const parts = Array.from({length: 60}, (_, i) => [[-119.6 + i * 0.001, 37.7], [-119.6 + i * 0.001 + 0.0005 + (i === 7 ? 0.05 : 0), 37.7]]);
  const plan = samplePaths(parts);
  assert.ok(plan.samples.length <= 50);
  assert.equal(plan.partsTotal, 60);
  assert.equal(plan.partsUsed, 25);
  assert.ok(plan.samples.some(s => s.part === 7));
  assert.deepEqual(plan.samples.map(s => s.id), plan.samples.map((_, i) => i));
  assert.ok(plan.samples.every((s, i) => i === 0 || s.part >= plan.samples[i - 1].part));
});
