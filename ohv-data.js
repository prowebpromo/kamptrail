/* Read-only campground proximity checks against four official ArcGIS layers. */
(function (root) {
  'use strict';

  const BLM = 'https://gis.blm.gov/arcgis/rest/services/';
  const transportation = BLM + 'transportation/BLM_Natl_GTLF_Public_Display/MapServer/';
  const blmCredit = 'Bureau of Land Management, Headquarters';
  const SOURCES = Object.freeze([
    {id: 'usfs-mvum', name: 'Forest Service MVUM trails', kind: 'segment',
      url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer/2',
      credit: 'U.S. Forest Service', oid: 'objectid'},
    {id: 'blm-ohv-area', name: 'BLM designated OHV areas', kind: 'area',
      url: BLM + 'recreation/BLM_Natl_Recs_pts/MapServer/7', credit: blmCredit, oid: 'OBJECTID'},
    {id: 'blm-motorized', name: 'BLM public motorized trails', kind: 'segment',
      url: transportation + '2', credit: blmCredit, oid: 'OBJECTID'},
    {id: 'blm-limited', name: 'BLM limited public motorized trails', kind: 'segment',
      url: transportation + '3', credit: blmCredit, oid: 'OBJECTID'},
    {id: 'usfs-ohv-staging', name: 'Forest Service OHV staging areas', kind: 'staging',
      url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0',
      credit: 'U.S. Forest Service', oid: 'objectid', where: "site_type='OHV STAGING AREA'"}
  ].map(Object.freeze));

  const PAGE_SIZE = 200;
  const MAX_RECORDS = 2000;
  const BYTE_BUDGET = 3 * 1024 * 1024; // Total for one layer in the selected radius.
  const DEADLINE_MS = 20000;

  function validPoint(point) {
    return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
      Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
  }
  function validateLookup(point, radius) {
    if (!validPoint(point)) throw new TypeError('Invalid campground coordinates');
    if (radius !== 2 && radius !== 5) throw new RangeError('Unknown search radius');
  }
  function query(source, point, radius, {count = false, offset = 0} = {}) {
    validateLookup(point, radius);
    if (!SOURCES.includes(source)) throw new TypeError('Unknown OHV source');
    if (!Number.isSafeInteger(offset) || offset < 0) throw new RangeError('Invalid result offset');
    const params = new URLSearchParams({
      f: count ? 'json' : 'geojson', where: source.where || (source.kind === 'area' ? 'FET_TYPE=12' : '1=1'),
      geometry: point.join(','), geometryType: 'esriGeometryPoint', inSR: '4326', outSR: '4326',
      distance: String(radius), units: 'esriSRUnit_StatuteMile', spatialRel: 'esriSpatialRelIntersects',
      returnGeometry: String(!count)
    });
    if (count) {
      params.set('returnCountOnly', 'true');
    } else {
      params.set('outFields', source.kind === 'area' ? source.oid + ',FET_TYPE' : source.kind === 'staging' ? source.oid + ',site_type' : source.oid);
      params.set('orderByFields', source.oid + ' ASC');
      params.set('resultOffset', String(offset));
      params.set('resultRecordCount', String(PAGE_SIZE));
      params.set('returnZ', 'false');
      params.set('returnM', 'false');
    }
    return source.url + '/query?' + params;
  }

  // Trail proximity uses the same point-to-segment calculation as the hiking layer.
  // An OHV-area point represents a mapped location; its boundary is unavailable.
  function distanceMiles(source, point, feature) {
    if (source.kind === 'segment') {
      const trailData = root.KampTrailTrailData ||
        (typeof module !== 'undefined' && module.exports ? require('./trails-data.js') : null);
      return trailData.distance(point, feature);
    }
    const geometry = feature.geometry;
    if (geometry?.type !== 'Point' || !validPoint(geometry.coordinates)) return Infinity;
    const [lng, lat] = geometry.coordinates;
    const rad = Math.PI / 180;
    const h = Math.sin((lat - point[1]) * rad / 2) ** 2 +
      Math.cos(lat * rad) * Math.cos(point[1] * rad) * Math.sin((lng - point[0]) * rad / 2) ** 2;
    return 3958.76 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  function normalize(source, point, feature) {
    const id = feature?.properties?.[source.oid];
    if (feature?.type !== 'Feature' || !Number.isSafeInteger(id) || id < 0 ||
        (feature.id != null && String(feature.id) !== String(id))) {
      throw new Error('Invalid feature identity');
    }
    if (source.kind === 'staging' && feature.properties.site_type !== 'OHV STAGING AREA') {
      throw new Error('Unexpected OHV staging feature type');
    }
    if (source.kind === 'area' && feature.properties.FET_TYPE !== 12) {
      throw new Error('Unexpected OHV area feature type');
    }
    const miles = distanceMiles(source, point, feature);
    if (!Number.isFinite(miles)) throw new Error('Missing or invalid source geometry');
    return {id, miles};
  }

  async function readJson(url, fetcher, signal, budget) {
    const response = await fetcher(url, {
      mode: 'cors', cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal
    });
    if (!response.ok || !response.body) throw new Error('Agency query unavailable');
    if (Number(response.headers.get('content-length')) > budget.remaining) {
      throw new Error('Agency response exceeds the size limit');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8', {fatal: true});
    let text = '';
    try {
      for (;;) {
        const {value, done} = await reader.read();
        if (done) break;
        budget.remaining -= value.byteLength;
        if (budget.remaining < 0) throw new Error('Agency response exceeds the size limit');
        text += decoder.decode(value, {stream: true});
      }
      const payload = JSON.parse(text + decoder.decode());
      if (!payload || payload.error) throw new Error('Agency query unavailable');
      return payload;
    } finally {
      reader.releaseLock();
    }
  }

  async function measure(source, point, radius, fetcher, signal) {
    const budget = {remaining: BYTE_BUDGET};
    const countData = await readJson(query(source, point, radius, {count: true}), fetcher, signal, budget);
    const expected = countData.count;
    if (!Number.isSafeInteger(expected) || expected < 0 || expected > MAX_RECORDS || countData.exceededTransferLimit) {
      throw new Error('Incomplete source count');
    }
    const seen = new Set();
    let count = 0;
    let nearestMiles = null;
    while (seen.size < expected) {
      const page = await readJson(query(source, point, radius, {offset: seen.size}), fetcher, signal, budget);
      if (page.type !== 'FeatureCollection' || !Array.isArray(page.features) || !page.features.length ||
          page.features.length > PAGE_SIZE || seen.size + page.features.length > expected) {
        throw new Error('Incomplete source page');
      }
      for (const feature of page.features) {
        const record = normalize(source, point, feature);
        if (seen.has(record.id)) throw new Error('Duplicate source identity');
        seen.add(record.id);
        if (record.miles <= radius) {
          count++;
          nearestMiles = nearestMiles === null ? record.miles : Math.min(nearestMiles, record.miles);
        }
      }
      if (seen.size === expected && (page.exceededTransferLimit || page.properties?.exceededTransferLimit)) {
        throw new Error('Source count changed during lookup');
      }
    }
    return {count, nearestMiles};
  }

  async function load(point, radius, {fetcher = root.fetch, signal, onSource} = {}) {
    validateLookup(point, radius);
    if (signal?.aborted) throw signal.reason || new DOMException('Lookup canceled', 'AbortError');
    return Promise.all(SOURCES.map(async source => {
      const controller = new AbortController();
      const cancel = () => controller.abort(signal.reason);
      signal?.addEventListener('abort', cancel, {once: true});
      const timer = setTimeout(() => controller.abort(), DEADLINE_MS);
      let result;
      try {
        const values = await measure(source, point, radius, fetcher, controller.signal);
        result = {status: 'ok', ...values};
      } catch (error) {
        if (signal?.aborted) throw error;
        result = {status: 'unavailable', count: null, nearestMiles: null};
      } finally {
        clearTimeout(timer);
        controller.abort();
        signal?.removeEventListener('abort', cancel);
      }
      if (signal?.aborted) throw signal.reason || new DOMException('Lookup canceled', 'AbortError');
      const entry = {source, ...result, checkedAt: new Date().toISOString()};
      onSource?.(entry);
      return entry;
    }));
  }

  const api = {version: '2.55.0', SOURCES, query, normalize, load};
  root.KampTrailOHVData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
