const test = require('node:test');
const assert = require('node:assert/strict');
const {SOURCES, query, normalize, load} = require('../ohv-data.js');

const center = [-110, 40];
const [forest, area, motorized, limited, staging] = SOURCES;
const json = payload => new Response(JSON.stringify(payload));
const collection = features => ({type: 'FeatureCollection', features});
const line = (source, id, coordinates = [[-110.01, 40], [-109.99, 40]]) => ({
  type: 'Feature', id, properties: {[source.oid]: id}, geometry: {type: 'LineString', coordinates}
});
const areaPoint = (id, coordinates) => ({
  type: 'Feature', id, properties: {OBJECTID: id, FET_TYPE: 12}, geometry: {type: 'Point', coordinates}
});
const stagingPoint = (id, coordinates) => ({
  type: 'Feature', id, properties: {objectid: id, site_type: 'OHV STAGING AREA'}, geometry: {type: 'Point', coordinates}
});
function fixture(handler) {
  const calls = [];
  const fetcher = async (url, options) => {
    const {origin, pathname, searchParams} = new URL(url);
    const source = SOURCES.find(s => s.url + '/query' === origin + pathname);
    assert.ok(source);
    calls.push({source, options, searchParams});
    return handler(source, searchParams, options);
  };
  return {calls, fetcher};
}

test('queries target the five intended layers and include only required fields', () => {
  assert.equal(SOURCES.length, 5);
  assert.ok(staging.url.endsWith('/EDW_RecInfraRecreationSites_02/MapServer/0'));
  assert.ok(forest.url.endsWith('/EDW_MVUM_01/MapServer/2'));
  assert.ok(area.url.endsWith('/BLM_Natl_Recs_pts/MapServer/7'));
  assert.ok(motorized.url.endsWith('/BLM_Natl_GTLF_Public_Display/MapServer/2'));
  assert.ok(limited.url.endsWith('/BLM_Natl_GTLF_Public_Display/MapServer/3'));
  for (const source of SOURCES) {
    const count = new URL(query(source, center, 2, {count: true}));
    assert.equal(count.origin + count.pathname, source.url + '/query');
    assert.equal(count.searchParams.get('returnCountOnly'), 'true');
    assert.equal(count.searchParams.get('returnGeometry'), 'false');
    assert.equal(count.searchParams.get('geometry'), '-110,40');
    assert.equal(count.searchParams.get('inSR'), '4326');
    assert.equal(count.searchParams.get('outSR'), '4326');
    assert.equal(count.searchParams.get('distance'), '2');
    assert.equal(count.searchParams.get('units'), 'esriSRUnit_StatuteMile');
    const p = new URL(query(source, center, 5, {offset: 10})).searchParams;
    assert.equal(p.get('where'), source === area ? 'FET_TYPE=12' : source === staging ? "site_type='OHV STAGING AREA'" : '1=1');
    assert.equal(p.get('outFields'), source === area ? 'OBJECTID,FET_TYPE' : source === staging ? 'objectid,site_type' : source.oid);
    assert.equal(p.get('resultOffset'), '10');
    assert.equal(p.get('f'), 'geojson');
    assert.equal(p.get('orderByFields'), source.oid + ' ASC');
  }
  assert.throws(() => query(forest, [300, 3], 2));
  assert.throws(() => query(forest, center, 10));
  assert.throws(() => query({...forest, url: 'https://example.com/'}, center, 2));
});

test('normalization measures nearest point on the route and distance to mapped OHV point', () => {
  const crossing = line(forest, 1, [[-110.1, 40], [-109.9, 40]]);
  assert.ok(normalize(forest, center, crossing).miles < 0.00001);
  const multipart = {...crossing, geometry: {type: 'MultiLineString', coordinates: [
    [[-100, 40], [-101, 40]], crossing.geometry.coordinates
  ]}};
  assert.ok(normalize(forest, center, multipart).miles < 0.00001);
  const point = normalize(area, center, areaPoint(2, [-110, 40.01]));
  assert.ok(point.miles > 0.68 && point.miles < 0.70);
  assert.equal(point.id, 2);
  assert.ok(normalize(area, [179.99, 0], areaPoint(3, [-179.99, 0])).miles < 1.4);
  assert.throws(() => normalize(forest, center, areaPoint(2, center)));
  assert.throws(() => normalize(area, center, {...areaPoint(7, center), properties: {OBJECTID: 7, FET_TYPE: 4}}));
  assert.throws(() => normalize(motorized, center, {...line(motorized, 10), id: 11}));
  assert.throws(() => normalize(limited, center, line(limited, 5, [[-180, 100], [-181, 11]])));
});

test('successes, confirmed zeroes and unavailable sources are independently dated', async () => {
  const mock = fixture((source, p) => {
    if (source === limited) return json({error: {message: 'Layer offline'}});
    if (p.has('returnCountOnly')) return json({count: source === area ? 2 : source === forest ? 1 : source === staging ? 1 : 0});
    if (source === staging) return json(collection([stagingPoint(21, [-110, 40.02])]));
    if (source === area) return json(collection([areaPoint(17, [-110, 40.01]), areaPoint(18, [-110, 40.05])]));
    return json(collection([line(forest, 16)]));
  });
  const published = [];
  const results = await load(center, 2, {fetcher: mock.fetcher, onSource: item => published.push(item)});
  assert.deepEqual(results.map(x => x.source.id), SOURCES.map(s => s.id));
  assert.deepEqual(results.map(x => [x.status, x.count]), [['ok', 1], ['ok', 1], ['ok', 0], ['unavailable', null], ['ok', 1]]);
  assert.equal(results[0].nearestMiles, 0);
  assert.ok(results[1].nearestMiles < 0.7);
  assert.equal(results[2].nearestMiles, null);
  assert.equal(results[3].nearestMiles, null);
  assert.deepEqual(new Set(published), new Set(results));
  assert.equal(results[4].source.kind, 'staging');
  assert.ok(results[4].nearestMiles > 1.3 && results[4].nearestMiles < 1.5);
  assert.equal(mock.calls.length, 8);
  for (const r of results) {
    assert.ok(Number.isFinite(Date.parse(r.checkedAt)));
    assert.ok(r.source.credit);
    assert.ok(r.source.url.startsWith('https://'));
  }
  for (const {options} of mock.calls) {
    assert.equal(options.mode, 'cors');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.referrerPolicy, 'no-referrer');
  }
});

test('pagination consumes every page, using source identities and local radius filtering', async () => {
  const mock = fixture((source, p) => {
    if (p.has('returnCountOnly')) return json({count: source === forest ? 201 : 0});
    const offset = Number(p.get('resultOffset'));
    const page = Array.from({length: offset ? 1 : 200}, (_, index) => line(forest, offset + index + 1));
    return json({...collection(page), exceededTransferLimit: !offset});
  });
  const results = await load(center, 5, mock);
  assert.equal(results[0].count, 201);
  const pages = mock.calls.filter(call => !call.searchParams.has('returnCountOnly'));
  assert.deepEqual(pages.map(call => call.searchParams.get('resultOffset')), ['0', '200']);
});

test('invalid, partial, changing or oversized responses never look like zero nearby records', async () => {
  for (const pair of [
    [{}, null], [{count: 2001}, null], [{count: 0, exceededTransferLimit: true}, null],
    [{count: 1}, collection([])], [{count: 1}, collection([line(forest, 1), line(forest, 2)])],
    [{count: 1}, {...collection([line(forest, 1)]), properties: {exceededTransferLimit: true}}],
    [{count: 2}, collection([line(forest, 1), line(forest, 1)])],
    [{count: 1}, collection([line(forest, 1, [])])],
    [{count: 1}, new Response('bad', {status: 503})],
    [{count: 1}, new Response('2'.repeat(3 * 1024 * 1024 + 1))],
    [{count: 1}, new Response('{}', {headers: {'content-length': String(8 * 1024 * 1024)}})]
  ]) {
    const mock = fixture((source, p) => {
      if (source !== forest) return json({count: 0});
      const response = pair[p.has('returnCountOnly') ? 0 : 1];
      return response instanceof Response ? response : json(response);
    });
    const [result] = await load(center, 2, mock);
    assert.deepEqual([result.status, result.count, result.nearestMiles], ['unavailable', null, null]);
  }
});

test('switching off aborts pending fetches without delivering stale results', async () => {
  const controller = new AbortController();
  const mock = fixture((source, p, options) => new Promise((resolve, reject) => {
    options.signal.addEventListener('abort', () => reject(options.signal.reason), {once: true});
  }));
  const seen = [];
  const pending = load(center, 2, {fetcher: mock.fetcher, signal: controller.signal, onSource: row => seen.push(row)});
  assert.equal(mock.calls.length, SOURCES.length);
  controller.abort();
  await assert.rejects(pending, {name: 'AbortError'});
  assert.deepEqual(seen, []);
  await assert.rejects(load(center, 2, {signal: controller.signal, fetcher: mock.fetcher}), {name: 'AbortError'});
  assert.equal(mock.calls.length, SOURCES.length);
});

test('one stalled layer times out after the other sources report their results', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let completed;
  const othersReady = new Promise(resolve => { completed = resolve; });
  const mock = fixture((source, p, {signal}) => {
    if (source !== area) return json({count: 0});
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), {once: true});
    });
  });
  const seen = [];
  const pending = load(center, 2, {fetcher: mock.fetcher, onSource: result => {
    seen.push(result);
    if (seen.length === 4) completed();
  }});
  await othersReady;
  assert.ok(seen.every(row => row.status === 'ok'));
  t.mock.timers.tick(20000);
  const results = await pending;
  assert.deepEqual([results[1].status, results[1].count], ['unavailable', null]);
  assert.equal(seen.length, 5);
});

test('a staging record must carry the OHV staging type and a point', () => {
  assert.equal(normalize(staging, center, stagingPoint(5, [-110, 40.01])).id, 5);
  assert.throws(() => normalize(staging, center, {...stagingPoint(6, center), properties: {objectid: 6, site_type: 'TRAILHEAD'}}));
  assert.throws(() => normalize(staging, center, line(staging, 7)));
});
