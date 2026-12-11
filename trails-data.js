/* Public-domain USGS trail segments. Source hiking flags are never difficulty ratings. */
(function (root) {
  'use strict';
  const SERVICE = 'https://partnerships.nationalmap.gov/arcgis/rest/services/USGSTrails/MapServer/0';
  const WHERE = "trailtype='Terra Trail' AND hikerpedestrian IN ('Y','Yes')";
  const FIELDS = 'objectid,name,permanentidentifier,sourceoriginator,sourcedatadecscription,primarytrailmaintainer,trailtype,hikerpedestrian,sourceeditdate,publisheddate';
  const LIMIT = Object.freeze({countBytes: 8192, dataBytes: 1024 * 1024, features: 1000, vertices: 60000, timeout: 15000});
  const allowedFields = new Set(FIELDS.split(','));
  const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const pointOK = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90;
  const wrap = value => ((value + 180) % 360 + 360) % 360 - 180;
  function problem(message, code = 'invalid') {
    const error = new Error(message); error.code = code; return error;
  }
  function check(ok, message) { if (!ok) throw problem(message); }
  function argumentsOK(point, radius) {
    check(pointOK(point), 'Trail lookup needs a valid campground location.');
    check(radius === 2 || radius === 5, 'Trail radius must be 2 or 5 miles.');
  }
  function query(point, radius, {count = false} = {}) {
    argumentsOK(point, radius);
    const params = new URLSearchParams({
      f: count ? 'json' : 'geojson', where: WHERE,
      geometry: point.join(','), geometryType: 'esriGeometryPoint',
      inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects',
      distance: String(radius), units: 'esriSRUnit_StatuteMile',
      returnGeometry: count ? 'false' : 'true'
    });
    if (count) params.set('returnCountOnly', 'true');
    else {
      params.set('outFields', FIELDS);
      params.set('resultRecordCount', String(LIMIT.features));
      params.set('orderByFields', 'objectid');
      params.set('geometryPrecision', '5');
      params.set('maxAllowableOffset', '0.00003');
    }
    return `${SERVICE}/query?${params}`;
  }
  function isHiking(feature) {
    const p = feature?.properties;
    return p?.trailtype === 'Terra Trail' && (p.hikerpedestrian === 'Y' || p.hikerpedestrian === 'Yes');
  }
  function lines(geometry) {
    if (geometry?.type === 'LineString') return [geometry.coordinates];
    if (geometry?.type === 'MultiLineString') return geometry.coordinates;
    return null;
  }
  function validLines(geometry) {
    const parts = lines(geometry);
    return Array.isArray(parts) && parts.length > 0 && parts.every(line => Array.isArray(line) && line.length >= 2 && line.every(pointOK));
  }
  // Local equirectangular point-to-segment approximation, in statute miles.
  // Segment longitudes unwrap together, so a line across 180 degrees stays local.
  // This measures proximity to mapped lines, not access, a trailhead, or travel distance.
  function distance(point, feature) {
    check(pointOK(point), 'Trail lookup needs a valid campground location.');
    if (!validLines(feature?.geometry)) return Infinity;
    const latScale = 69.0934, lonScale = latScale * Math.cos(point[1] * Math.PI / 180);
    let nearest = Infinity;
    for (const line of lines(feature.geometry)) {
      for (let i = 1; i < line.length; i++) {
        const a = line[i - 1], b = line[i];
        const ax = wrap(a[0] - point[0]) * lonScale, ay = (a[1] - point[1]) * latScale;
        const bx = ax + wrap(b[0] - a[0]) * lonScale, by = (b[1] - point[1]) * latScale;
        const dx = bx - ax, dy = by - ay, squared = dx * dx + dy * dy;
        const fraction = squared ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / squared)) : 0;
        nearest = Math.min(nearest, Math.hypot(ax + fraction * dx, ay + fraction * dy));
      }
    }
    return nearest;
  }
  function filter(features, point, radius) {
    argumentsOK(point, radius); check(Array.isArray(features), 'Trail records must be a list.');
    return features.filter(isHiking).map(feature => ({feature, miles: distance(point, feature)}))
      .filter(item => item.miles <= radius)
      .sort((a, b) => a.miles - b.miles || String(a.feature.properties.permanentidentifier || '').localeCompare(String(b.feature.properties.permanentidentifier || '')))
      .map(item => item.feature);
  }
  function validate(data, expectedCount) {
    check(object(data) && !data.error && !data.exceededTransferLimit && data.type === 'FeatureCollection' && Array.isArray(data.features), 'Trail source returned incomplete or invalid data.');
    check(data.features.length === expectedCount && data.features.length <= LIMIT.features, 'Trail source count changed. Retry to load a complete view.');
    const ids = new Set(), sourceIds = new Set(); let vertices = 0;
    for (const feature of data.features) {
      const p = feature?.properties;
      check(object(feature) && feature.type === 'Feature' && object(p), 'Trail source returned an invalid feature.');
      check(Number.isSafeInteger(p.objectid) && p.objectid > 0 && typeof p.permanentidentifier === 'string' && p.permanentidentifier.trim().length > 0 && p.permanentidentifier.length <= 100, 'Trail source returned an invalid identity.');
      check(feature.id === undefined || String(feature.id) === String(p.objectid), 'Trail source returned conflicting identities.');
      const sourceId = p.permanentidentifier.toLowerCase().replace(/[{}]/g, '');
      check(!ids.has(p.objectid) && !sourceIds.has(sourceId), 'Trail source returned duplicate identities.');
      ids.add(p.objectid); sourceIds.add(sourceId);
      check(Object.keys(p).every(key => allowedFields.has(key)), 'Trail source returned unexpected attributes.');
      for (const [key, size] of [['name', 120], ['sourceoriginator', 130], ['sourcedatadecscription', 100], ['primarytrailmaintainer', 40]]) {
        check(p[key] === null || typeof p[key] === 'string' && p[key].length <= size, 'Trail source returned invalid descriptive attributes.');
      }
      for (const key of ['sourceeditdate', 'publisheddate']) {
        check(p[key] === null || Number.isSafeInteger(p[key]) && Math.abs(p[key]) <= 8640000000000000, 'Trail source returned invalid source dates.');
      }
      check(isHiking(feature), 'Trail source returned a segment without explicit hiking use.');
      check(validLines(feature.geometry), 'Trail source returned invalid line coordinates.');
      for (const line of lines(feature.geometry)) vertices += line.length;
      if (vertices > LIMIT.vertices) throw problem('Trail geometry is too dense for this view. Use a smaller radius.', 'too-dense');
    }
    return data.features;
  }
  function abortError(signal) {
    if (signal.reason instanceof Error) return signal.reason;
    return new DOMException('Trail request was canceled.', 'AbortError');
  }
  function withAbort(promise, signal) {
    if (signal.aborted) return Promise.reject(abortError(signal));
    return new Promise((resolve, reject) => {
      const abort = () => { clean(); reject(abortError(signal)); };
      const clean = () => signal.removeEventListener('abort', abort);
      signal.addEventListener('abort', abort, {once: true});
      Promise.resolve(promise).then(value => {clean(); resolve(value);}, error => {clean(); reject(error);});
    });
  }
  async function readJSON(url, cap, fetcher, signal) {
    const response = await withAbort(fetcher(url, {signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'}), signal);
    check(response?.ok, 'Trail source is unavailable. Reconnect and retry.');
    const declared = response.headers?.get('content-length');
    if (declared && /^\d+$/.test(declared) && Number(declared) > cap) {
      // A source may never settle cancel(); do not let cancellation stall an error.
      response.body?.cancel?.().catch(() => {});
      throw problem('Trail response is too large for this view. Use a smaller radius.', 'too-dense');
    }
    check(typeof response.body?.getReader === 'function', 'Trail source returned an unreadable response.');
    const reader = response.body.getReader(), chunks = []; let bytes = 0;
    try {
      while (true) {
        const {done, value} = await withAbort(reader.read(), signal);
        if (done) break;
        check(value instanceof Uint8Array, 'Trail source returned an unreadable response.');
        bytes += value.byteLength;
        if (bytes > cap) throw problem('Trail response is too large for this view. Use a smaller radius.', 'too-dense');
        chunks.push(value);
      }
    } catch (error) {
      // Do not wait on a stalled network cancellation before releasing the UI.
      reader.cancel().catch(() => {}); throw error;
    } finally { reader.releaseLock(); }
    const raw = new Uint8Array(bytes); let offset = 0;
    for (const chunk of chunks) {raw.set(chunk, offset); offset += chunk.byteLength;}
    let data;
    try { data = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(raw)); }
    catch { throw problem('Trail source returned invalid JSON.'); }
    check(object(data) && !data.error && !data.exceededTransferLimit, 'Trail source returned incomplete or invalid data.');
    return {data, bytes};
  }
  async function load(point, radius, {signal, fetcher = root.fetch} = {}) {
    argumentsOK(point, radius); check(typeof fetcher === 'function', 'Trail data loading is unavailable.');
    const controller = new AbortController();
    const externalAbort = () => controller.abort(signal.reason);
    if (signal?.aborted) externalAbort();
    else signal?.addEventListener('abort', externalAbort, {once: true});
    const timer = setTimeout(() => controller.abort(new DOMException('Trail request timed out. Retry when connected.', 'TimeoutError')), LIMIT.timeout);
    try {
      if (controller.signal.aborted) throw abortError(controller.signal);
      const counted = await readJSON(query(point, radius, {count: true}), LIMIT.countBytes, fetcher, controller.signal);
      const count = counted.data.count;
      check(Number.isSafeInteger(count) && count >= 0, 'Trail source returned an invalid count.');
      if (count > LIMIT.features) throw problem('Too many trail segments for this view. Use a smaller radius.', 'too-dense');
      if (!count) return {features: [], sourceCount: 0, retrievedAt: new Date().toISOString(), bytes: counted.bytes};
      const geometry = await readJSON(query(point, radius), LIMIT.dataBytes, fetcher, controller.signal);
      const features = validate(geometry.data, count);
      // bytes includes both count and geometry responses; no source date is invented.
      return {features, sourceCount: count, retrievedAt: new Date().toISOString(), bytes: counted.bytes + geometry.bytes};
    } finally {
      clearTimeout(timer); signal?.removeEventListener('abort', externalAbort);
    }
  }
  const api = {version: '2.55.1', SERVICE, WHERE, readJSON, isHiking, query, load, filter, distance};
  root.KampTrailTrailData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
