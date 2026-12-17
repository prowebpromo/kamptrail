#!/usr/bin/env node
'use strict';
// 2.61.0 browser benchmark: full-catalogue rig filtering and the other-equipment group, on desktop and on a
// throttled phone profile (CPU 4x slower, 390x844). Old code and data from the released base run in their own page.
// Usage: node scripts/acceptance/suitability-bench.cjs <old-code-dir> <old-index> <old-ridb-sites> [first-2.61.0-code-dir]
// Every timed pass uses a different rig length from the pass before (35 and 36 ft in turn), so no pass reuses a
// verdict cached by the previous one. This is the cost of the first pass after a filter change.
// Needs scripts/serve.js running on port 8765 (the Playwright web server does this).
const fs = require('node:fs'), path = require('node:path');
const {chromium} = require('playwright');
const [oldDir, oldIndex, oldSites, firstDir] = process.argv.slice(2);
const root = path.resolve(__dirname, '..', '..');
const BASE = 'http://127.0.0.1:8765/';
const files = {new: {code: root, index: path.join(root, 'data/campsites/search-index.json'), sites: path.join(root, 'data/campsites/ridb-sites.json')},
  old: {code: oldDir, index: oldIndex, sites: oldSites}};
if (firstDir) files.first = {code: firstDir, index: files.new.index, sites: files.new.sites};
async function run(browser, which, profile) {
  const context = await browser.newContext(profile === 'phone' ? {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true} : {viewport: {width: 1728, height: 1000}});
  const page = await context.newPage();
  const f = files[which];
  await page.route('**/bench/*', r => {
    const name = r.request().url().split('/bench/')[1];
    const file = {'data-quality.js': path.join(f.code, 'data-quality.js'), 'routes.js': path.join(f.code, 'routes.js'), 'index.json': f.index, 'sites.json': f.sites}[name];
    if (!file) return r.fulfill({body: '<!doctype html><title>bench</title>', contentType: 'text/html'});
    return r.fulfill({body: fs.readFileSync(file), contentType: name.endsWith('.js') ? 'text/javascript' : 'application/json'});
  });
  await page.goto(BASE + 'bench/blank');
  for (const s of ['data-quality.js', 'routes.js']) await page.addScriptTag({url: BASE + 'bench/' + s});
  if (profile === 'phone') { const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', {rate: 4}); }
  const out = await page.evaluate(async (which) => {
    const [index, sites] = await Promise.all(['index.json', 'sites.json'].map(n => fetch('/bench/' + n).then(r => r.json())));
    const table = sites.facilities;
    if (which !== 'old') { window.KampTrailData = {getSiteDetails: () => table}; DataQuality.setSiteEvidenceGeneration(sites.evidence === 3 ? sites.generation : null); }
    const features = index.sites.map(row => KampTrailRoutes.indexFeature(row, table));
    const time = fn => { const runs = []; for (let i = 0; i < 30; i++) { const len = i % 2 ? 35 : 36, t0 = performance.now(); fn(len); runs.push(performance.now() - t0); } runs.sort((a, b) => a - b); return Number(((runs[14] + runs[15]) / 2).toFixed(1)); };
    const any = len => ({rigLength: len, hookups: ['electric']}), fifth = len => ({rigLength: len, rigSize: 'fifth_wheel', hookups: ['electric']}), group = len => ({rigLength: len, rigSize: 'fifth_wheel'});
    const DQ = DataQuality;
    const r = {listings: features.length,
      filter_any_35_electric_ms: time(len => DQ.applyFilters(features, any(len))),
      filter_unknown_included_ms: time(len => DQ.applyFilters(features, {...any(len), rigIncludeUnknown: true}))};
    if (which !== 'old') {
      r.filter_fifth_wheel_35_electric_ms = time(len => DQ.applyFilters(features, fifth(len)));
      r.other_equipment_group_ms = time(len => DQ.suitabilityAlternatives(features, group(len)));
    }
    // What the list does on a filter change: the matches, the count of listings hidden for unknown evidence and,
    // from 2.61.0, the other-equipment group. The released base has no group. The first 2.61.0 head ran three passes.
    r.list_render_ms = which === 'old' ? time(len => { DQ.applyFilters(features, group(len)); DQ.applyFilters(features, {...group(len), rigIncludeUnknown: true}); })
      : which === 'first' ? time(len => { DQ.applyFilters(features, group(len)); DQ.applyFilters(features, {...group(len), rigIncludeUnknown: true}); DQ.suitabilityAlternatives(features, group(len)); })
      : time(len => { DQ.applyFilters(features, group(len)); DQ.filterBuckets(features, group(len)); });
    return r;
  }, which);
  await context.close();
  return out;
}
(async () => {
  const browser = await chromium.launch();
  const report = {measured_at: new Date().toISOString(), method: 'median of 30 passes over the full published catalogue in Chromium, each pass with a different rig length from the one before (no cached verdicts); phone = 390x844, CPU throttled 4x', results: {}};
  for (const profile of ['desktop', 'phone']) for (const which of Object.keys(files)) report.results[profile + '_' + which] = await run(browser, which, profile);
  await browser.close();
  console.log(JSON.stringify(report, null, 1));
})();
