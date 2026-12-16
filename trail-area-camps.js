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

    // Use the same normalized properties and predicates as the map's cost, type and rig selectors.
    const rigLength = +filters.rigLength > 0 ? +filters.rigLength : 0;
    const hookups = Array.isArray(filters.hookups) ? filters.hookups : [];
    const applied = {cost: filters.cost, type: filters.type};
    if (rigLength) {
      Object.assign(applied, {rigLength, hookups, rigIncludeUnknown: filters.rigIncludeUnknown === true});
      if (filters.rigSize && filters.rigSize !== 'all') applied.rigSize = filters.rigSize;
    }
    const DQ = root.DataQuality;
    const features = candidates.map(item => item.feature);
    const matched = new Set(DQ.applyFilters(features, applied));
    const sites = candidates.filter(item => matched.has(item.feature)).map(({feature, miles}) => {
      const {id, name, fee_status: cost, type} = feature.properties;
      const [lng, lat] = feature.geometry.coordinates;
      const site = {id, name, miles, lng, lat, cost, type};
      // Access wording kinds from the listing's own agency record. Callers do not offer a drive time for these.
      if (feature.properties.access_kinds?.length) site.access = feature.properties.access_kinds;
      if (rigLength) {
        // Sites whose own record lists the length. An undocumented length never counts as a fit.
        site.fitSites = DQ.matchingSites(feature.properties, rigLength, hookups, false);
        // A campground with shorter documented sites and others with no length is not the same as one with no lengths.
        // Counted among the sites that report every required hookup.
        const gaps = DQ.siteLengthGaps(feature.properties, rigLength, hookups);
        site.shorterSites = gaps.shorter;
        site.unknownSites = gaps.unknown;
      }
      return site;
    }).sort((a, b) => a.miles - b.miles || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    // Counts for on-screen notes. Kept off the enumerable list so the result still compares as a plain array of sites.
    const note = (name, value) => Object.defineProperty(sites, name, {value});
    // Listings left out only because a site length is missing, and how many of those also list shorter sites.
    const left = rigLength && !applied.rigIncludeUnknown
      ? DQ.applyFilters(features, {...applied, rigIncludeUnknown: true}).filter(feature => !matched.has(feature)) : [];
    note('undocumented', left.length);
    note('undocumentedWithShorter', left.filter(feature => DQ.siteLengthGaps(feature.properties, rigLength, hookups).shorter > 0).length);
    // Rig type and site length come from different sources. Callers explain an empty overlap and offer length alone.
    const typed = rigLength && applied.rigSize;
    // The preview counts documented matches only, so it reads the same whether or not unknown lengths are included.
    note('lengthOnly', typed ? DQ.applyFilters(features, {...applied, rigSize: 'all', rigIncludeUnknown: false}).length : 0);
    note('typedWithLength', typed ? index.sites.reduce((n, row) => n + (Array.isArray(row.m?.r) && row.m.r.length &&
      Array.isArray(row.m.g) && row.m.g.some(sig => sig[0] > 0) ? 1 : 0), 0) : 0);
    return sites;
  }

  const TRAILHEAD_URL = 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0/query';
  const MAX_TRAILHEADS = 50;
  const MAX_TRAILHEAD_BYTES = 1024 * 1024;

  // Forest Service trailhead points inside one grid cell. Other agencies publish no comparable layer here.
  async function trailheads(bounds, {signal, fetcher = root.fetch} = {}) {
    if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) {
      throw new Error('Choose a valid area.');
    }
    const [west, south, east, north] = bounds;
    const params = new URLSearchParams({
      f: 'geojson', where: "site_type='TRAILHEAD'", geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope',
      inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'objectid,site_name',
      returnGeometry: 'true', orderByFields: 'objectid ASC', resultRecordCount: String(MAX_TRAILHEADS)
    });
    const response = await fetcher(TRAILHEAD_URL + '?' + params, {signal, headers: {Accept: 'application/json'}});
    if (!response.ok) throw new Error('Trailhead data unavailable');
    const text = await response.text();
    if (text.length > MAX_TRAILHEAD_BYTES) throw new Error('Trailhead data unavailable');
    const payload = JSON.parse(text);
    if (!payload || payload.error || !Array.isArray(payload.features)) throw new Error('Trailhead data unavailable');
    const seen = new Set();
    const heads = [];
    for (const feature of payload.features) {
      const [lng, lat] = feature?.geometry?.type === 'Point' ? feature.geometry.coordinates || [] : [];
      const id = feature?.properties?.objectid;
      const name = String(feature?.properties?.site_name ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
        .replace(/(^|[\s(-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
      if (!validLocation(lng, lat) || lng < west || lng >= east || lat < south || lat >= north ||
          !name || name.length > 80 || seen.has(id)) continue;
      seen.add(id);
      heads.push({id, name, lng, lat});
    }
    // The service cut the list at its record limit. Callers say so on screen.
    if (payload.exceededTransferLimit === true || payload.properties?.exceededTransferLimit === true || payload.features.length >= MAX_TRAILHEADS) heads.truncated = true;
    return heads;
  }

  const BLM_TRAILHEAD_URL = 'https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/14/query';

  // BLM recreation points whose subtype is "Trail Head". Access points and other subtypes are left out.
  async function blmTrailheads(bounds, {signal, fetcher = root.fetch} = {}) {
    if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) {
      throw new Error('Choose a valid area.');
    }
    const [west, south, east, north] = bounds;
    const params = new URLSearchParams({
      f: 'geojson', where: "FET_SUBTYPE='Trail Head'", geometry: bounds.join(','), geometryType: 'esriGeometryEnvelope',
      inSR: '4326', outSR: '4326', spatialRel: 'esriSpatialRelIntersects', outFields: 'OBJECTID,FET_NAME,FET_SUBTYPE',
      returnGeometry: 'true', orderByFields: 'OBJECTID ASC', resultRecordCount: String(MAX_TRAILHEADS)
    });
    const response = await fetcher(BLM_TRAILHEAD_URL + '?' + params, {signal, headers: {Accept: 'application/json'}});
    if (!response.ok) throw new Error('Trailhead data unavailable');
    const text = await response.text();
    if (text.length > MAX_TRAILHEAD_BYTES) throw new Error('Trailhead data unavailable');
    const payload = JSON.parse(text);
    if (!payload || payload.error || !Array.isArray(payload.features)) throw new Error('Trailhead data unavailable');
    const seen = new Set();
    const heads = [];
    for (const feature of payload.features) {
      const [lng, lat] = feature?.geometry?.type === 'Point' ? feature.geometry.coordinates || [] : [];
      const id = feature?.properties?.OBJECTID;
      const name = String(feature?.properties?.FET_NAME ?? '').trim().replace(/\s+/g, ' ');
      if (feature?.properties?.FET_SUBTYPE !== 'Trail Head' || !validLocation(lng, lat) || lng < west || lng >= east ||
          lat < south || lat >= north || !name || name.length > 80 || seen.has(id)) continue;
      seen.add(id);
      heads.push({id: 'blm:' + id, name, lng, lat});
    }
    // The service cut the list at its record limit. Callers say so on screen.
    if (payload.exceededTransferLimit === true || payload.properties?.exceededTransferLimit === true || payload.features.length >= MAX_TRAILHEADS) heads.truncated = true;
    return heads;
  }

  root.KampTrailAreaCamps = {nearby, trailheads, blmTrailheads};
  if (typeof module !== 'undefined' && module.exports) module.exports = root.KampTrailAreaCamps;
})(typeof window !== 'undefined' ? window : globalThis);
