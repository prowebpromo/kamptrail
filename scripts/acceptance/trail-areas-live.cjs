/* Live, read-only acceptance on an isolated checkout against the public USGS service. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {execFileSync, spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '../..');
const layerName = 'Trail-first discovery';
const origin = 'http://127.0.0.1:' + (process.env.TRAIL_AREAS_PORT || '8873');
const out = path.resolve(root, process.env.TRAIL_AREAS_OUT || 'test-results/trail-areas');
const appDir = path.resolve(root, process.env.TRAIL_AREAS_APP_DIR || '.');
const places = [
  {key: 'yosemite', name: 'Yosemite Valley, California', lat: 37.738, lng: -119.563, selectedCenter: [-119.575, 37.725]},
  {key: 'moab', name: 'Moab, Utah', lat: 38.575, lng: -109.55, selectedCenter: [-109.575, 38.575]}
];
const sizes = [{width: 390, height: 844}, {width: 1280, height: 900}];
function category(value) {
  const url = new URL(value);
  if (url.hostname === 'partnerships.nationalmap.gov' && /\/USGSTrails\/MapServer\/0(?:\/query)?\/?$/i.test(url.pathname)) return 'usgs';
  if (/\/(?:trail-areas(?:-data)?\.js|trail-area-camps\.js|trail-areas\.css)$/.test(url.pathname)) return 'feature';
  if (/\/data\/campsites\/search-index\.json$/.test(url.pathname)) return 'sharedIndex';
  return null;
}
const activate = (locator, touch) => touch ? locator.tap() : locator.click();

async function openArea(page, url, area, stalePreference = false) {
  await page.addInitScript(({lat, lng, zoom, layerName, stalePreference}) => {
    localStorage.setItem('kt_last_position', JSON.stringify({lat, lng, zoom: zoom || 12}));
    if (stalePreference) localStorage.setItem('kt_layers_v1', JSON.stringify({overlays: {[layerName]: true}}));
  }, {...area, layerName, stalePreference});
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  const toggle = page.getByRole('checkbox', {name: layerName, exact: true, includeHidden: true});
  await toggle.waitFor({state: 'attached'});
  await page.locator('#map').evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
  return toggle;
}
async function picker(page, touch) {
  const opener = page.getByRole('button', {name: 'Map layers', exact: true});
  if (await opener.getAttribute('aria-expanded') !== 'true') await activate(opener, touch);
  return opener;
}
async function toggleLayer(page, toggle, touch) {
  const opener = await picker(page, touch);
  await activate(toggle, touch);
  if (await opener.getAttribute('aria-expanded') === 'true') {
    const map = page.locator('#map');
    if (touch) await map.tap({position: {x: 2, y: 40}});
    else await map.hover({position: {x: 2, y: 40}});
  }
  await page.waitForFunction(() => !document.querySelector('.leaflet-control-layers-expanded'));
}

// CDP provides compressed received bytes even when the cross-origin source omits
// Timing-Allow-Origin. decodedBodyBytes uses the bytes after browser decompression.
async function monitor(context, page) {
  const devtools = await context.newCDPSession(page);
  await devtools.send('Network.enable');
  const byId = new Map();
  let phase = 'off';
  devtools.on('Network.requestWillBeSent', ({requestId, request}) => {
    const group = category(request.url);
    if (group) byId.set(requestId, {group, phase, status: null, receivedBytes: null, decodedBodyBytes: 0});
  });
  devtools.on('Network.responseReceived', ({requestId, response}) => {
    const row = byId.get(requestId);
    if (row) row.status = response.status;
  });
  devtools.on('Network.dataReceived', ({requestId, dataLength}) => {
    const row = byId.get(requestId);
    if (row) row.decodedBodyBytes += dataLength;
  });
  devtools.on('Network.loadingFinished', ({requestId, encodedDataLength}) => {
    const row = byId.get(requestId);
    if (row) row.receivedBytes = encodedDataLength;
  });
  devtools.on('Network.loadingFailed', ({requestId, errorText}) => {
    const row = byId.get(requestId);
    if (row) row.error = errorText;
  });
  return {requests: byId, startPhase: next => { phase = next; }, devtools};
}
// Start at real pointer activation, finish after the requested UI is visible
// and has had two animation-frame opportunities. Browser-side timing avoids
// counting test-runner polling or screenshot time.
async function timeInput(locator, selector, key) {
  await locator.evaluate((el, {selector, key}) => {
    el.addEventListener('click', () => {
      const start = performance.now();
      function observe() {
        const target = document.querySelector(selector);
        if (!target || target.getClientRects().length === 0) return requestAnimationFrame(observe);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          performance.measure(key, {start, end: performance.now()});
        }));
      }
      requestAnimationFrame(observe);
    }, {once: true, capture: true});
  }, {selector, key});
}
async function measuredMs(page, key) {
  await page.waitForFunction(name => performance.getEntriesByName(name).length > 0, key);
  return page.evaluate(name => Math.round(performance.getEntriesByName(name).at(-1).duration), key);
}
function transfer(rows, phase) {
  return ['usgs', 'feature', 'sharedIndex'].map(group => {
    const requests = rows.filter(row => row.phase === phase && row.group === group);
    return {group, requests: requests.length, receivedBytes: requests.reduce((v, r) => v + r.receivedBytes, 0),
      decodedBodyBytes: requests.reduce((v, r) => v + r.decodedBodyBytes, 0)};
  });
}
async function serve() {
  const port = new URL(origin).port;
  const server = spawn(process.execPath, ['scripts/serve.js'], {
    cwd: root, env: {...process.env, KAMPTRAIL_SERVE_DIR: appDir, PORT: port}, stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  server.stdout.on('data', b => { log += b; });
  server.stderr.on('data', b => { log += b; });
  try {
    for (let i = 0; i < 100; i++) {
      if (server.exitCode !== null) throw Error(log);
      if (log.includes('KampTrail: ' + origin + '/') && (await fetch(origin + '/')).ok) return server;
      await delay(100);
    }
    throw Error('Local acceptance server unavailable. ' + log);
  } catch (error) { server.kill(); throw error; }
}
async function snapshot(page, area, width, stage) {
  const filename = area.key + '-' + width + '-' + stage + '.png';
  await page.screenshot({path: path.join(out, filename), animations: 'disabled'});
  return filename;
}
async function observedRows(panel) {
  return panel.locator('.kt-trail-area-choice').evaluateAll(buttons => buttons.map(button => ({
    id: button.dataset.areaId,
    lat: Number(button.dataset.lat), lng: Number(button.dataset.lng),
    label: button.querySelector('.kt-trail-area-label').textContent.trim(),
    segments: button.querySelector('.kt-trail-segments').textContent.trim(),
    miles: button.querySelector('.kt-trail-miles').textContent.trim(),
    agencies: button.querySelector('.kt-trail-agencies').textContent.trim(),
    selected: button.getAttribute('aria-pressed') === 'true'
  })));
}
async function run(browser, area, viewport) {
  const touch = viewport.width === 390;
  const context = await browser.newContext({viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1, serviceWorkers: 'block'});
  const page = await context.newPage();
  const net = await monitor(context, page);
  if (touch) await net.devtools.send('Emulation.setCPUThrottlingRate', {rate: 4});
  const report = {name: area.name, center: [area.lng, area.lat], viewport, cpuSlowdown: touch ? 4 : 1, screenshots: [], passed: false};
  const panel = page.locator('.kt-trail-areas');
  try {
    const toggle = await openArea(page, origin, area);
    assert.equal(await toggle.isChecked(), false);
    assert.equal(await panel.count(), 0);
    report.featureRequestsBeforeEnable = [...net.requests.values()].filter(row => row.group !== 'sharedIndex').length;
    assert.equal(report.featureRequestsBeforeEnable, 0);
    report.screenshots.push(await snapshot(page, area, viewport.width, 'off'));
    await picker(page, touch);
    await timeInput(toggle, '.kt-trail-area-choice', 'compare-areas');
    net.startPhase('compare');
    await toggleLayer(page, toggle, touch);
    const choices = panel.locator('.kt-trail-area-choice');
    await choices.first().waitFor({state: 'visible', timeout: 90000});
    report.activationToVisibleAreasMs = await measuredMs(page, 'compare-areas');
    assert.equal(await choices.count(), 4);
    const campNames = panel.locator('.kt-trail-area-camp-name');
    assert.equal(await campNames.count(), 0);
    report.cells = await observedRows(panel);
    assert.ok(report.cells.every(row => !row.selected && row.id && Number.isFinite(row.lat) && Number.isFinite(row.lng) && row.segments && row.miles && row.agencies));
    report.status = await panel.locator('.kt-trail-area-status').innerText();
    report.difficulty = await panel.locator('.kt-trail-difficulty').innerText();
    assert.match(report.difficulty, /Not rated/i);
    const credit = panel.locator('a.kt-trail-area-credit');
    report.checkedLabel = await panel.locator('.kt-trail-area-date').innerText();
    assert.match(report.checkedLabel, /\d{4}-\d{2}-\d{2}/);
    report.credit = {text: await credit.innerText(), href: await credit.getAttribute('href')};
    assert.match(report.credit.href, /^https:\/\/(www\.usgs\.gov|partnerships\.nationalmap\.gov)\//);
    await choices.first().scrollIntoViewIfNeeded();
    report.screenshots.push(await snapshot(page, area, viewport.width, 'areas'));

    const [lng, lat] = area.selectedCenter;
    const index = report.cells.findIndex(row => row.lng === lng && row.lat === lat);
    assert.ok(index >= 0, 'Chosen cell missing for ' + area.name);
    const chosen = choices.nth(index);
    report.selectedCell = report.cells[index].id;
    assert.match(report.cells[index].segments, /[1-9]\d* mapped segments?\b/i);
    assert.equal([...net.requests.values()].filter(row => row.phase === 'compare' && row.group === 'sharedIndex').length, 0, 'Comparing cells loaded the campground index.');
    await timeInput(chosen, '.kt-trail-area-camp-name', 'select-cell');
    net.startPhase('select');
    await activate(chosen, touch);
    await campNames.first().waitFor({state: 'attached', timeout: 60000});
    report.selectionToCampResultsMs = await measuredMs(page, 'select-cell');
    assert.equal(await chosen.getAttribute('aria-pressed'), 'true');
    report.radiusMiles = Number(await panel.locator('.kt-trail-area-radius').inputValue());
    report.campgroundStatus = await panel.locator('.kt-trail-camp-status').innerText();
    report.displayedCampgrounds = await campNames.count();
    report.firstCampgrounds = await campNames.evaluateAll(links => links.slice(0, 5).map(a => ({name: a.textContent.trim(), hash: a.hash})));
    assert.ok(report.firstCampgrounds.every(camp => camp.name && camp.hash.startsWith('#site=')));
    await campNames.first().scrollIntoViewIfNeeded();
    report.screenshots.push(await snapshot(page, area, viewport.width, 'campgrounds'));
    const rows = [...net.requests.values()];
    assert.ok(rows.some(r => r.phase === 'compare' && r.group === 'usgs') && rows.some(r => r.phase === 'compare' && r.group === 'feature'));
    assert.ok(rows.every(row => row.status === 200 && row.receivedBytes !== null && !row.error), 'Incomplete response data');
    report.network = Object.fromEntries(['off', 'compare', 'select'].map(phase => [phase, transfer(rows, phase)]));
    report.passed = true;
  } catch (error) {
    report.error = error.message;
    report.visiblePanel = await panel.innerText({timeout: 1200}).catch(() => '');
    report.requests = [...net.requests.values()];
    await snapshot(page, area, viewport.width, 'failure').catch(() => {});
  } finally { await context.close(); }
  console.log(JSON.stringify(report));
  return report;
}
async function main() {
  await fs.mkdir(out, {recursive: true});
  const report = {commit: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim(), checkedAt: new Date().toISOString(),
    app: path.relative(root, appDir) || '.', method: 'Native Chrome, fresh context per trial, local static app and public live USGS. Phone is touch-emulated with 4x CPU slowdown. Runner network, no bandwidth throttle. One observation per area and width. Received bytes use CDP encodedDataLength including transport headers. Requests are assigned to the off, comparison or cell-selection phase when they start. Shared campground index bytes are reported separately. The two timings start at the respective checkbox/cell click and end at visible area choices or campground results, plus two animation frames.', trials: []};
  let server, browser;
  try {
    server = await serve();
    browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || undefined});
    report.browser = browser.version();
    for (const area of places) for (const size of sizes) report.trials.push(await run(browser, area, size));
  } catch (error) { report.error = error.message; }
  finally {
    await browser?.close();
    server?.kill();
    report.passed = !report.error && report.trials.length === 4 && report.trials.every(trial => trial.passed);
    await fs.writeFile(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  assert.ok(report.passed, report.error || 'At least one trial failed. See results.json.');
}
module.exports = {category, openArea, picker, toggleLayer, layerName};
if (require.main === module) main().catch(error => { console.error(error.stack); process.exitCode = 1; });
