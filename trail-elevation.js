/* Sampled USGS 3DEP terrain along a named trail. An estimate of climbing, never a difficulty rating. */
(function (root) {
  'use strict';
  const MAX_POINTS = 40;
  const MIN_VALID_SHARE = 0.8;
  const MIN_STEP_M = 3; // Smaller changes between samples are within terrain-model noise.
  const finite = Number.isFinite;
  const rad = degrees => degrees * Math.PI / 180;
  const wrap = value => ((value + 180) % 360 + 360) % 360 - 180;
  function meters(a, b) {
    const x = rad(b[1] - a[1]), y = rad(wrap(b[0] - a[0]));
    const h = Math.sin(x / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(y / 2) ** 2;
    return 6371008.8 * 2 * Math.atan2(Math.sqrt(Math.max(0, h)), Math.sqrt(Math.max(0, 1 - h)));
  }
  function along(a, b, fraction) {
    return [wrap(a[0] + wrap(b[0] - a[0]) * fraction), a[1] + (b[1] - a[1]) * fraction];
  }
  // Evenly spaced points by distance. Each mapped part is sampled on its own, and
  // climbing is never summed across the gap between parts.
  function samplePaths(paths, maxPoints = MAX_POINTS) {
    if (!Array.isArray(paths) || !paths.length) throw new Error('A trail path is required.');
    const parts = paths.map(path => {
      const cumulative = [0];
      for (let i = 1; i < path.length; i++) cumulative.push(cumulative[i - 1] + meters(path[i - 1], path[i]));
      return {path, cumulative, length: cumulative.at(-1)};
    }).filter(part => part.length > 0);
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    if (!total) throw new Error('The trail has no measurable length.');
    const budget = Math.max(2 * parts.length, maxPoints);
    const samples = [];
    parts.forEach((part, partIndex) => {
      const count = Math.max(2, Math.round(budget * part.length / total));
      let cursor = 1;
      for (let n = 0; n < count; n++) {
        const distance = part.length * n / (count - 1);
        while (cursor < part.path.length - 1 && part.cumulative[cursor] < distance) cursor++;
        const span = part.cumulative[cursor] - part.cumulative[cursor - 1];
        const point = along(part.path[cursor - 1], part.path[cursor], span ? (distance - part.cumulative[cursor - 1]) / span : 0);
        samples.push({id: samples.length, part: partIndex, lng: +point[0].toFixed(7), lat: +point[1].toFixed(7), distance_m: distance});
      }
    });
    const spacing = Math.max(...parts.map(part => part.length / (Math.max(2, Math.round(budget * part.length / total)) - 1)));
    return {samples, totalMeters: total, spacingMeters: spacing};
  }
  // Gain and loss use values 3 m apart or more, so model noise on flat ground adds nothing.
  // Samples far apart understate climbing, so the spacing always accompanies the result.
  function summarize(samples, elevations) {
    const rows = samples.map((sample, i) => ({part: sample.part, value: finite(elevations[i]) ? elevations[i] : null}));
    const known = rows.filter(row => row.value !== null);
    if (!rows.length || known.length / rows.length < MIN_VALID_SHARE) return null;
    let gain = 0, loss = 0;
    let part = null, anchor = null;
    for (const row of rows) {
      if (row.value === null) continue;
      if (row.part !== part) { part = row.part; anchor = row.value; continue; }
      const delta = row.value - anchor;
      if (delta >= MIN_STEP_M) { gain += delta; anchor = row.value; }
      else if (delta <= -MIN_STEP_M) { loss -= delta; anchor = row.value; }
    }
    const values = known.map(row => row.value);
    return {gainM: gain, lossM: loss, minM: Math.min(...values), maxM: Math.max(...values), valid: known.length, total: rows.length};
  }
  async function elevations(samples, {signal, fetchImpl = root.fetch, validate = root.KampTrailRouteElevation?.validateResponse} = {}) {
    if (typeof validate !== 'function') throw new Error('Terrain validation is unavailable.');
    const request = samples.map(({id, lat, lng}) => ({id, lat, lon: lng}));
    if (request.length > 50) throw new Error('Too many terrain samples for one request.');
    const response = await fetchImpl('api/route-elevation.php', {method: 'POST', credentials: 'same-origin', cache: 'no-store',
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify({samples: request}), signal});
    if (!response.ok) throw Object.assign(new Error('Terrain service request failed.'), {status: response.status});
    const data = JSON.parse(await response.text());
    if (!validate(data, request)) throw new Error('Terrain response could not be validated.');
    const byId = new Map(data.samples.map(sample => [sample.id, sample]));
    return {values: request.map(({id}) => byId.get(id)?.status === 'value' ? byId.get(id).elevation_m : null),
      retrievedAt: data.retrieved_at, source: data.source};
  }
  async function estimate(paths, options) {
    const plan = samplePaths(paths);
    const result = await elevations(plan.samples, options);
    return {summary: summarize(plan.samples, result.values), totalMeters: plan.totalMeters, spacingMeters: plan.spacingMeters,
      samples: plan.samples.length, retrievedAt: result.retrievedAt};
  }
  const api = {MAX_POINTS, MIN_STEP_M, samplePaths, summarize, elevations, estimate};
  root.KampTrailTrailElevation = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
