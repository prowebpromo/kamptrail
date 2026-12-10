'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');
const {category, openArea, toggleLayer, layerName} = require('./trail-areas-live.cjs');
const filters = require('./production-area-filters.cjs');
const legacy = require('./production-legacy-smoke.cjs');
const checkFilters = filters.checkFilters || filters;
const checkLegacy = legacy.checkLegacy || legacy;

const site = 'https://kamptrail.com';
const expected = process.env.RELEASE_SHA;
const out = path.resolve('test-results/production-trail-first');
const areas = [
  {key: 'yosemite', name: 'Yosemite Valley', lat: 37.738, lng: -119.563, cell: [-119.575, 37.725]},
  {key: 'moab', name: 'Moab', lat: 38.575, lng: -109.55, cell: [-109.575, 38.575]},
  {key: 'white-mountains', name: 'White Mountain National Forest, NH', lat: 44.033088, lng: -71.811313, cell: [-71.825, 44.025]}
];
const viewports = [{width: 390,height: 844},{width: 1280,height: 900}];

async function manifest() {
  const res = await fetch(site + '/release.json?verify=' + Date.now(), {
    cache: 'no-store', signal: AbortSignal.timeout(15000)
  });
  assert.equal(res.status, 200, 'Public release manifest');
  return (await res.json()).source_commit;
}
async function awaitRelease() {
  let last;
  for (let attempt = 0; attempt < 18; attempt++) {
    try { last = await manifest(); } catch (err) { last = err.message; }
    if (last === expected) return last;
    console.log('Waiting for live release manifest', last);
    await delay(10000);
  }
  throw Error('Expected production ' + expected + ', observed ' + last);
}
async function checkArea(browser, viewport, area) {
  const phone = viewport.width === 390;
  const context = await browser.newContext({viewport, hasTouch: phone, isMobile: phone, deviceScaleFactor: 1, serviceWorkers: 'allow'});
  const page = await context.newPage();
  const label = area.key + '-' + viewport.width;
  const report = {area: area.name, viewport, origin: site, cellCenter: area.cell};
  const counters = {};
  const bad = [];
  let phase = 'off';
  context.on('request', req => {
    const group = category(req.url());
    if (group) counters[phase + '.' + group] = (counters[phase + '.' + group] || 0) + 1;
  });
  context.on('response', res => {
    if (category(res.url()) && res.status() >= 400) bad.push([new URL(res.url()).pathname, res.status()]);
  });
  const panel = page.locator('.kt-trail-areas');
  await context.tracing.start({screenshots: true, snapshots: true});
  try {
    const toggle = await openArea(page, site + '/', area, false);
    assert.equal(new URL(page.url()).origin, site);
    // Let the real service worker install on a fresh visit so default-off includes its shell requests.
    report.serviceWorker = await page.evaluate(async () => {
      if (!navigator.serviceWorker) return 'unavailable';
      return Promise.race([navigator.serviceWorker.ready.then(() => 'ready'), new Promise(resolve => setTimeout(() => resolve('registration pending'), 15000))]);
    });
    assert.equal(await toggle.isChecked(), false);
    assert.equal(await panel.count(), 0);
    report.off = {feature: counters['off.feature'] || 0, usgs: counters['off.usgs'] || 0, sharedIndex: counters['off.sharedIndex'] || 0};
    assert.equal(report.off.feature + report.off.usgs, 0);
    const shoot = suffix => page.screenshot({path:path.join(out,label+'-'+suffix+'.png'), animations:'disabled'});
    await shoot('off');
    phase = 'compare';
    await toggleLayer(page, toggle, phone);
    const choices = panel.locator('.kt-trail-area-choice');
    await choices.first().waitFor({state:'visible',timeout:90000});
    report.cells = await choices.evaluateAll(nodes => nodes.map(node => ({
      id: node.dataset.areaId, checked: node.getAttribute('aria-pressed'), label: node.querySelector('.kt-trail-area-label').textContent,
      segments: node.querySelector('.kt-trail-segments').textContent, miles: node.querySelector('.kt-trail-miles').textContent,
      publishers: node.querySelector('.kt-trail-agencies').textContent
    })));
    assert.equal(report.cells.length,4);
    assert.equal(new Set(report.cells.map(row=>row.id)).size,4);
    for (const cell of report.cells) {
      assert.equal(cell.checked,'false');
      assert.match(cell.segments,/^\d+ mapped segments?$/);
      assert.match(cell.miles,/^\d+(\.\d+)? mapped mi$/);
      assert.match(cell.publishers,/^Publishers: \S/);
    }
    assert.equal(await panel.locator('.kt-trail-area-nearby').isVisible(),false);
    report.difficulty = await panel.locator('.kt-trail-difficulty').innerText();
    report.checkedAt = await panel.locator('.kt-trail-area-date').innerText();
    assert.equal(report.difficulty,'Difficulty: Not rated');
    assert.match(report.checkedAt,/\d{4}-\d{2}-\d{2}/);
    assert.match(await panel.locator('.kt-trail-area-credit').innerText(),/U.S. Geological Survey/);
    assert.ok(counters['compare.usgs'] > 0);
    assert.equal(counters['compare.sharedIndex'] || 0, 0);
    await shoot('areas');
    phase = 'selected';
    const chosen = panel.locator('.kt-trail-area-choice[data-lng="' + area.cell[0] + '"][data-lat="' + area.cell[1] + '"]');
    assert.equal(await chosen.count(),1);
    if (phone) await chosen.tap(); else await chosen.click();
    await panel.locator('.kt-trail-area-camp-name').first().waitFor({state:'attached',timeout:90000});
    assert.equal(await chosen.getAttribute('aria-pressed'),'true');
    report.selected = await chosen.locator('.kt-trail-area-label').innerText();
    report.filters = await checkFilters(page,{center:area.cell,panel,phone});
    if (area.key === 'white-mountains') {
      assert.ok(report.filters.every(row => row.free > 0 && row.freeDispersed > 0), 'Expected positive free and dispersed campground listings at every radius');
    }
    assert.equal(counters['selected.usgs'] || 0,0);
    const first = panel.locator('.kt-trail-area-camp-name').first();
    await first.scrollIntoViewIfNeeded();
    report.firstCamp = {name:await first.innerText(),link:await first.getAttribute('href')};
    await shoot('campgrounds');
    await toggleLayer(page,toggle,phone);
    assert.equal(await panel.count(),0);
    assert.equal(await toggle.isChecked(),false);
    assert.deepEqual(bad,[]);
    report.passed = true;
  } catch (error) {
    report.error = error.stack;
    report.panel = await panel.innerText({timeout:1300}).catch(() => '');
    await page.screenshot({path:path.join(out,label+'-failure.png')}).catch(() => {});
  } finally {
    report.requests = counters;
    await context.tracing.stop(report.passed ? {} : {path:path.join(out,label+'-trace.zip')}).catch(() => {});
    await context.close();
  }
  return report;
}
async function main() {
  assert.match(expected || '',/^[0-9a-f]{40}$/);
  await fs.mkdir(out,{recursive:true});
  const report = {expected, site, startedAt:new Date().toISOString(), areas:[], legacy:[]};
  let browser;
  try {
    report.startManifest = await awaitRelease();
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined,headless:true});
    report.browser = browser.version();
    for (const viewport of viewports) {
      for (const area of areas) {
        const row = await checkArea(browser,viewport,area);
        report.areas.push(row); console.log('TRAIL_AREA ' + JSON.stringify(row));
      }
      try {
        const result = await checkLegacy(browser,viewport,out);
        assert.notEqual(result?.passed,false,JSON.stringify(result));
        report.legacy.push({viewport,result,passed:true});
      } catch (error) { report.legacy.push({viewport,error:error.stack,passed:false}); }
      console.log('LEGACY ' + JSON.stringify(report.legacy.at(-1)));
    }
    report.endManifest = await manifest();
    assert.equal(report.endManifest,expected,'Public release changed during the checks');
    assert.ok(report.areas.every(r=>r.passed) && report.legacy.every(r=>r.passed),'See the production results and traces');
    report.passed = true;
  } finally {
    await browser?.close();
    await fs.writeFile(path.join(out,'production-results.json'),JSON.stringify(report,null,2)+'\n');
  }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
