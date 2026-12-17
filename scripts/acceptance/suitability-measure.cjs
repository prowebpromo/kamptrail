#!/usr/bin/env node
'use strict';
// 2.61.0 before-and-after measurement of rig matching (docs/DESIGN_2.61.0_SUITABILITY.md, "Measured and reported").
// Usage: node scripts/acceptance/suitability-measure.cjs <old-code-dir> <old-index> <old-ridb-sites> [new-index] [new-ridb-sites]
// The old directory holds data-quality.js and routes.js from the released base. Counts published listings, not raw facilities.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), zlib = require('node:zlib');
const root = path.resolve(__dirname, '..', '..');
const [oldDir, oldIndexPath, oldSitesPath, newIndexPath = path.join(root, 'data/campsites/search-index.json'), newSitesPath = path.join(root, 'data/campsites/ridb-sites.json')] = process.argv.slice(2);
function load(dir) {
  const ctx = {URL, Set, Map, Math, Number, Date, Array, JSON, Object, String, RegExp, Error, AbortController, setTimeout, clearTimeout, console};
  ctx.globalThis = ctx; vm.createContext(ctx);
  for (const f of ['data-quality.js', 'routes.js']) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, {filename: f});
  return ctx;
}
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const before = load(oldDir), after = load(root);
const oldIndex = read(oldIndexPath).sites, newIndex = read(newIndexPath).sites, newSites = read(newSitesPath);
after.KampTrailData = {getSiteDetails: () => newSites.facilities};
after.DataQuality.setSiteEvidenceGeneration(newSites.evidence === 3 ? newSites.generation : null);
const miles = (a, b) => { const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLng = (b[0] - a[0]) * r; const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2; return 7917.5 * Math.asin(Math.sqrt(h)); };
const GUNNISON = [-106.925, 38.5458], PILOT_MILES = 50;
const scope = (rows, pilot) => pilot ? rows.filter(r => miles(GUNNISON, [r.lng, r.lat]) <= PILOT_MILES) : rows;
const time = fn => { const t0 = process.hrtime.bigint(); const out = fn(); return [out, Number(process.hrtime.bigint() - t0) / 1e6]; };
const searches = [
  ['35 ft, any rig', {rigLength: 35}],
  ['35 ft, any rig, electric', {rigLength: 35, hookups: ['electric']}],
  ['35 ft travel trailer', {rigLength: 35, rigSize: 'trailer'}],
  ['35 ft fifth wheel', {rigLength: 35, rigSize: 'fifth_wheel'}],
  ['35 ft fifth wheel, electric', {rigLength: 35, rigSize: 'fifth_wheel', hookups: ['electric']}],
];
const report = {measured_at: new Date().toISOString(), pilot: {name: 'Gunnison, CO', center: GUNNISON, miles: PILOT_MILES}, searches: [], size: {}, time_ms: {}};
const oldFeatures = oldIndex.map(r => before.KampTrailRoutes.indexFeature(r));
const newFeatures = newIndex.map(r => after.KampTrailRoutes.indexFeature(r, newSites.facilities));
for (const [label, filters] of searches) {
  for (const pilot of [false, true]) {
    const oldRows = scope(oldIndex, pilot), newRows = new Set(scope(newIndex, pilot).map(r => r.id));
    const oldIds = new Set(oldRows.map(r => r.id));
    const oldMatch = oldFeatures.filter(f => oldIds.has(f.properties.id));
    const newScope = newFeatures.filter(f => newRows.has(f.properties.id));
    const was = before.DataQuality.applyFilters(oldMatch, filters).length;
    const c = after.DataQuality.rigCriteria(filters), states = {};
    for (const f of newScope) { const s = after.DataQuality.suitability(f.properties, c).state; states[s] = (states[s] || 0) + 1; }
    const now = after.DataQuality.applyFilters(newScope, filters).length;
    report.searches.push({search: label, scope: pilot ? 'Gunnison pilot' : 'national', listings_before: was, listings_after: now, by_state_after: states});
  }
}
const fifth = after.DataQuality.rigCriteria({rigLength: 35, rigSize: 'fifth_wheel'});
report.gunnison_fifth_wheel_35 = newFeatures.filter(f => miles(GUNNISON, f.geometry.coordinates) <= PILOT_MILES)
  .map(f => ({id: f.properties.id, name: f.properties.name, result: after.DataQuality.suitability(f.properties, fifth)}))
  .filter(x => x.result.state !== 'no_data').map(x => ({id: x.id, name: x.name, state: x.result.state, qualifying: x.result.qualifying, counts: x.result.counts, notes: x.result.notes}))
  .sort((a, b) => a.name.localeCompare(b.name));
for (const [name, p] of [['old index', oldIndexPath], ['new index', newIndexPath], ['old ridb-sites', oldSitesPath], ['new ridb-sites', newSitesPath]]) {
  const raw = fs.readFileSync(p); report.size[name] = {bytes: raw.length, gzip9: zlib.gzipSync(raw, {level: 9}).length};
}
for (const [name, ctx, features] of [['before', before, oldFeatures], ['after', after, newFeatures]]) {
  const runs = [];
  // Each pass uses a different rig length from the one before (35 and 36 ft in turn), so no verdict is reused.
  for (let i = 0; i < 41; i++) runs.push(time(() => ctx.DataQuality.applyFilters(features, {rigLength: i % 2 ? 35 : 36, rigSize: name === 'after' ? 'fifth_wheel' : 'all', hookups: ['electric']}))[1]);
  runs.sort((a, b) => a - b); report.time_ms[name] = {median_full_catalogue_filter: Number(runs[20].toFixed(1)), listings: features.length, passes: 41, uncached: true};
}
console.log(JSON.stringify(report, null, 1));
