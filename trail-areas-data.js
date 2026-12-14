/* Live USGS National Digital Trails queries. Each search covers four 0.05-degree cells. */
(function (root) {
  'use strict';
  const trails = typeof module !== 'undefined' && module.exports ? require('./trails-data.js') : root.KampTrailTrailData;
  const PAGE_SIZE = 128;
  const MAX_IDS = 4096;
  const MAX_BYTES = 6 * 1024 * 1024;
  const MAX_VERTICES = 200000;
  const TIMEOUT_MS = 60000;
  const EARTH_RADIUS_MILES = 6371008.8 / 1609.344;
  const radians = Math.PI / 180;

  function check(value, message) {
    if (!value) throw new Error(message);
  }
  function denseError(message) {
    const error = new Error(message);
    error.code = 'too-dense';
    return error;
  }
  function validPoint(point) {
    return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
      Math.abs(point[0]) <= 180 && Math.abs(point[1]) <= 90;
  }
  // size 1 gives the base 0.05-degree cells. Sizes 2 and 4 give 0.1 and 0.2-degree cells for a wider map view.
  function gridAt(point, size = 1) {
    check(validPoint(point), 'A valid map center is required.');
    check(size === 1 || size === 2 || size === 4, 'Unsupported trail search size.');
    // Integer indices keep shared boundaries identical, including west of Greenwich.
    const step = 2 * size;
    // Base cells keep their fixed grid. Wider blocks snap to the cell grid nearest the map center, so the view stays covered.
    const origin = value => size === 1 ? Math.floor(value * 20 / step) * step : Math.round((value * 20 - size) / size) * size;
    const x = Math.max(-3600, Math.min(3600 - step, origin(point[0])));
    const y = Math.max(-1800, Math.min(1800 - step, origin(point[1])));
    const cells = [];
    for (let row = y; row < y + step; row += size) {
      for (let col = x; col < x + step; col += size) {
        cells.push({
          id: `grid:${col}:${row}` + (size === 1 ? '' : `:${size}`), bounds: [col / 20, row / 20, (col + size) / 20, (row + size) / 20],
          center: [(col + size / 2) / 20, (row + size / 2) / 20], segmentCount: 0, miles: 0, agencies: new Set(), names: new Set(), unnamedSegments: 0
        });
      }
    }
    return cells;
  }
  function milesBetween(lng1, lat1, lng2, lat2) {
    const sinLat = Math.sin((lat2 - lat1) * radians / 2);
    const sinLng = Math.sin((lng2 - lng1) * radians / 2);
    const a = sinLat * sinLat + Math.cos(lat1 * radians) * Math.cos(lat2 * radians) * sinLng * sinLng;
    return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(a)));
  }
  // Clip each path edge to the rectangle before measuring it. A line exactly on
  // a shared border belongs to the eastern/northern cell. Point contacts add no miles.
  function clippedMiles(start, end, cell) {
    const [west, south, east, north] = cell.bounds;
    const x = start[0] + 360 * Math.round((cell.center[0] - start[0]) / 360);
    const y = start[1];
    let dx = end[0] - start[0];
    if (dx > 180) dx -= 360;
    if (dx < -180) dx += 360;
    const dy = end[1] - y;
    let t0 = 0, t1 = 1;
    if (dx === 0) {
      if (x < west || x >= east) return 0;
    } else {
      const a = (west - x) / dx, b = (east - x) / dx;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (dy === 0) {
      if (y < south || y >= north) return 0;
    } else {
      const a = (south - y) / dy, b = (north - y) / dy;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t1 <= t0) return 0;
    return milesBetween(x + t0 * dx, y + t0 * dy, x + t1 * dx, y + t1 * dy);
  }

  function addFeature(feature, cells, budget) {
    check(feature.type === 'Feature' && trails.isHiking(feature), 'USGS returned a record without explicit hiking use.');
    const source = feature.properties.sourceoriginator;
    check(source === null || (typeof source === 'string' && source.length <= 130), 'USGS returned an invalid source publisher.');
    const rawName = feature.properties.name;
    check(rawName === undefined || rawName === null || (typeof rawName === 'string' && rawName.length <= 200), 'USGS returned an invalid trail name.');
    const trailName = typeof rawName === 'string' ? rawName.trim().replace(/\s+/g, ' ') : '';
    const named = trailName && !/^(null|unnamed|unknown|no name)$/i.test(trailName) ? trailName.toLowerCase() : '';
    const publisher = source?.trim();
    const agency = publisher && !/^null$/i.test(publisher) ? publisher : 'Publisher unspecified';
    const geometry = feature.geometry;
    const parts = geometry?.type === 'LineString' ? [geometry.coordinates] : geometry?.type === 'MultiLineString' ? geometry.coordinates : null;
    check(Array.isArray(parts) && parts.length, 'USGS returned invalid trail geometry.');
    const miles = Array(cells.length).fill(0);
    for (const path of parts) {
      check(Array.isArray(path) && path.length >= 2, 'USGS returned an invalid trail path.');
      budget.vertices += path.length;
      if (budget.vertices > MAX_VERTICES) throw denseError('This search exceeds the trail geometry limit. Move the map and search another area.');
      check(path.every(validPoint), 'USGS returned invalid trail coordinates.');
      for (let n = 1; n < path.length; n++) {
        for (let c = 0; c < cells.length; c++) miles[c] += clippedMiles(path[n - 1], path[n], cells[c]);
      }
    }
    if (named) {
      // Keep each named trail's own mapped paths so a selected cell can sample terrain on request.
      const entry = budget.trails.get(named) || {name: trailName, paths: [], cellMiles: Array(cells.length).fill(0), publishers: new Set()};
      for (const path of parts) entry.paths.push(path);
      for (let c = 0; c < cells.length; c++) entry.cellMiles[c] += miles[c];
      entry.publishers.add(agency);
      budget.trails.set(named, entry);
    } else if (miles.some(value => value > 0)) {
      // Unnamed mapped paths are kept for drawing only. They are never counted as named trails.
      for (const path of parts) budget.unnamed.push(path);
    }
    for (let c = 0; c < cells.length; c++) {
      if (miles[c] === 0) continue;
      cells[c].segmentCount++;
      cells[c].miles += miles[c];
      cells[c].agencies.add(agency);
      if (named) cells[c].names.add(named);
      else cells[c].unnamedSegments++;
    }
  }

  function query(params) {
    return `${trails.SERVICE}/query?${new URLSearchParams({where: trails.WHERE, ...params})}`;
  }
  async function loadAreas(point, {signal, fetchImpl = root.fetch, size = 1} = {}) {
    const cells = gridAt(point, size);
    const envelope = [...cells[0].bounds.slice(0, 2), ...cells[3].bounds.slice(2)].join(',');
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, {once: true});
    const timer = setTimeout(() => controller.abort(new DOMException('USGS trail search timed out. Try again.', 'TimeoutError')), TIMEOUT_MS);
    const budget = {bytes: 0, vertices: 0, trails: new Map(), unnamed: []};
    async function read(params, cap) {
      let result;
      try {
        result = await trails.readJSON(query(params), Math.min(cap, MAX_BYTES - budget.bytes), fetchImpl, controller.signal);
      } catch (error) {
        if (error.code === 'too-dense') throw denseError('This search exceeds the trail data limit. Move the map and search another area.');
        throw error;
      }
      budget.bytes += result.bytes;
      return result.data;
    }
    try {
      controller.signal.throwIfAborted();
      // An envelope bounds the ID query. Object-ID batches avoid offset drift and
      // stay below the service's 2,000-feature response limit on every geometry call.
      const spatial = {f: 'json', geometry: envelope, geometryType: 'esriGeometryEnvelope',
        inSR: '4326', spatialRel: 'esriSpatialRelIntersects', returnGeometry: 'false'};
      const inventory = await read({...spatial, returnIdsOnly: 'true'}, 64 * 1024);
      let ids = inventory.objectIds;
      if (ids === null) {
        const count = await read({...spatial, returnCountOnly: 'true'}, 8192);
        check(count.count === 0, 'USGS returned an incomplete list of trail records. Please retry.');
        ids = [];
      }
      check(Array.isArray(ids) && ids.every(id => Number.isSafeInteger(id) && id > 0) && new Set(ids).size === ids.length,
        'USGS returned invalid or duplicate trail record IDs.');
      if (ids.length > MAX_IDS) throw denseError('This search exceeds the trail record limit. Move the map and search another area.');
      for (let start = 0; start < ids.length; start += PAGE_SIZE) {
        const batch = ids.slice(start, start + PAGE_SIZE);
        const page = await read({f: 'geojson', objectIds: batch.join(','), outSR: '4326', returnGeometry: 'true',
          outFields: 'objectid,name,sourceoriginator,trailtype,hikerpedestrian', geometryPrecision: '6'}, MAX_BYTES);
        check(page.type === 'FeatureCollection' && Array.isArray(page.features) && page.features.length === batch.length,
          'USGS returned an incomplete set of trail records. Please retry.');
        const pending = new Set(batch);
        for (const feature of page.features) {
          const id = feature?.properties?.objectid;
          check(pending.delete(id) && (feature.id === undefined || String(feature.id) === String(id)),
            'USGS returned unexpected or duplicate trail records. Please retry.');
          addFeature(feature, cells, budget);
        }
      }
      // Names are USGS source text. A trail that crosses cells counts once in the combined total.
      const allNames = new Set(cells.flatMap(cell => [...cell.names]));
      return {areas: cells.map(({names, ...cell}) => ({...cell, agencies: [...cell.agencies].sort(), namedTrails: names.size})),
        namedTrails: allNames.size,
        trails: [...budget.trails.values()].filter(trail => trail.cellMiles.some(value => value > 0))
          .map(({publishers, ...trail}) => ({...trail, publishers: [...publishers].sort()})),
        unnamedPaths: budget.unnamed, size,
        bounds: [...cells[0].bounds.slice(0, 2), ...cells[3].bounds.slice(2)],
        checkedAt: new Date().toISOString(), sourceCount: ids.length, bytes: budget.bytes};
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  const api = {SERVICE: trails.SERVICE, loadAreas};
  root.KampTrailAreaData = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
