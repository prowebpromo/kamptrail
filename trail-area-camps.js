/* Nearby public catalogue listings for a selected trail grid cell. */
(function (root) {
  'use strict';

  const campingTypes = new Set(['established', 'dispersed', 'backcountry']);
  const validLocation = (lng, lat) => Number.isFinite(lng) && Math.abs(lng) <= 180 &&
    Number.isFinite(lat) && Math.abs(lat) <= 90;

  // Cancellation releases only this view. Search and other discovery tools share the index request.
  function waitForIndex(loadIndex, signal) {
    signal?.throwIfAborted();
    const pending = loadIndex();
    if (!signal) return pending;
    return new Promise((resolve, reject) => {
      const abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, {once: true});
      if (signal.aborted) abort();
      Promise.resolve(pending).then(resolve, reject)
        .finally(() => signal.removeEventListener('abort', abort));
    });
  }

  async function nearby(center, radiusMiles, filters = {}, {
    signal, loadIndex = () => root.KampTrailData.loadSearchIndex()
  } = {}) {
    if (!Array.isArray(center) || center.length !== 2 || !validLocation(...center) ||
        !Number.isFinite(radiusMiles) || radiusMiles <= 0) {
      throw new Error('Choose a valid area and distance.');
    }
    const index = await waitForIndex(loadIndex, signal);
    signal?.throwIfAborted();
    if (index?.version !== 1 || index.filter_version !== 1 || !Array.isArray(index.sites)) {
      throw new Error('Campground filter details are unavailable in this catalogue.');
    }

    const routes = root.KampTrailRoutes;
    const candidates = [];
    // A degree of latitude exceeds 68 miles. Check that bound before spherical distance.
    const latSpan = radiusMiles / 68;
    for (const row of index.sites) {
      if (!validLocation(row?.lng, row?.lat) || !row.id || !row.name || !row.m?.t) {
        throw new Error('The campground catalogue contains an incomplete listing.');
      }
      if (!campingTypes.has(row.m.t) || Math.abs(row.lat - center[1]) > latSpan) continue;
      const miles = routes.miles(center, [row.lng, row.lat]);
      if (miles <= radiusMiles) {
        const feature = routes.indexFeature(row);
        candidates.push({feature, miles});
      }
    }

    // Use the same normalized properties and predicates as the map's cost and type selectors.
    const matched = new Set(root.DataQuality.applyFilters(candidates.map(item => item.feature),
      {cost: filters.cost, type: filters.type}));
    return candidates.filter(item => matched.has(item.feature)).map(({feature, miles}) => {
      const {id, name, fee_status: cost, type} = feature.properties;
      const [lng, lat] = feature.geometry.coordinates;
      return {id, name, miles, lng, lat, cost, type};
    }).sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }

  root.KampTrailAreaCamps = {nearby};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.KampTrailAreaCamps;
})(typeof window !== 'undefined' ? window : globalThis);
