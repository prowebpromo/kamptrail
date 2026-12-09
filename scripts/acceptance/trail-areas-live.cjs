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
  {key: 'yosemite', name: 'Yosemite Valley, California', lat: 37.738, lng: -119.563},
  {key: 'moab', name: 'Moab, Utah', lat: 38.575, lng: -109.55}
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
  await page.addInitScript(({lat, lng, layerName, stalePreference}) => {
    localStorage.setItem('kt_last_position', JSON.stringify({lat, lng, zoom: 12}));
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
  let enabled = false;
  devtools.on('Network.requestWillBeSent', ({requestId, request}) => {
    const group = category(request.url);
    if (group) byId.set(requestId, {group, phase: enabled ? 'on' : 'off', status: null, receivedBytes: null, decodedBodyBytes: 0});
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
  return {requests: byId, enable: () => { enabled = true; }, devtools};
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
    // Measure from the actual input event to a rendered list. Includes native
    // source/catalog latency, CPU and Playwright observation overhead.
    await toggle.evaluate(el => el.addEventListener('click', () => performance.mark('trail-areas-input'), {once: true, capture: true}));
    net.enable();
    await toggleLayer(page, toggle, touch);
    const choices = panel.locator('.kt-trail-area-choice');
    await choices.first().waitFor({state: 'visible', timeout: 90000});
    assert.equal(await choices.count(), 4);
    const campNames = panel.locator('.kt-trail-area-camp-name');
    await campNames.first().waitFor({state: 'attached', timeout: 60000});
    report.inputToCampResultsMs = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Math.round(performance.now() - performance.getEntriesByName('trail-areas-input').at(-1).startTime);
    });
    report.cells = await observedRows(panel);
    assert.ok(report.cells.filter(row => row.selected).length === 1 && report.cells.every(row => row.id && Number.isFinite(row.lat) && Number.isFinite(row.lng) && row.segments && row.miles && row.agencies));
    report.status = await panel.locator('.kt-trail-area-status').innerText();
    report.difficulty = await panel.locator('.kt-trail-difficulty').innerText();
    assert.match(report.difficulty, /Not rated/i);
    const credit = panel.locator('a.kt-trail-area-credit');
    report.checkedLabel = await panel.locator('.kt-trail-area-date').innerText();
    assert.match(report.checkedLabel, /\d{4}-\d{2}-\d{2}/);
    assert.match(report.cells.find(row => row.selected).segments, /[1-9]\d* mapped segments/i);
    report.credit = {text: await credit.innerText(), href: await credit.getAttribute('href')};
    assert.match(report.credit.href, /^https:\/\/(www\.usgs\.gov|partnerships\.nationalmap\.gov)\//);
    report.radiusMiles = Number(await panel.locator('.kt-trail-area-radius').inputValue());
    report.campgroundStatus = await panel.locator('.kt-trail-camp-status').innerText();
    report.displayedCampgrounds = await campNames.count();
    report.firstCampgrounds = (await campNames.allTextContents()).slice(0, 5);
    await choices.locator('.kt-trail-area-label').first().scrollIntoViewIfNeeded();
    report.screenshots.push(await snapshot(page, area, viewport.width, 'areas'));
    await campNames.first().scrollIntoViewIfNeeded();
    report.screenshots.push(await snapshot(page, area, viewport.width, 'campgrounds'));
    const rows = [...net.requests.values()].filter(row => row.phase === 'on');
    assert.ok(rows.some(row => row.group === 'usgs') && rows.some(row => row.group === 'feature'));
    assert.ok(rows.every(row => row.status === 200 && row.receivedBytes !== null && !row.error), 'Incomplete response data');
    report.network = ['usgs', 'feature', 'sharedIndex'].map(group => {
      const requests = rows.filter(row => row.group === group);
      return {group, requests: requests.length, receivedBytes: requests.reduce((v, r) => v + r.receivedBytes, 0),
        decodedBodyBytes: requests.reduce((v, r) => v + r.decodedBodyBytes, 0)};
    });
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
    app: path.relative(root, appDir) || '.', method: 'Native Chrome, fresh context per trial, local static app and public live USGS. Phone is touch-emulated with 4x CPU slowdown. Runner network, no bandwidth throttle. One observation per area and width. Received bytes use CDP encodedDataLength including transport headers. The shared search index is counted separately when requested after enabling. Timing starts on checkbox click and ends after the first camp result plus two animation frames.', trials: []};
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
