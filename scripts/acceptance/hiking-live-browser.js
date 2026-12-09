/* Opt-in external integration check. No request interception, replay, relay or deployment. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn, execFileSync} = require('node:child_process');
const {chromium} = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'test-results/hiking-live-browser');
const ORIGIN = 'http://127.0.0.1:8871';
const HOST = 'partnerships.nationalmap.gov';
const desktop = {width: 1280, height: 900};
const phone = {width: 390, height: 844};
const cases = [
  {key: 'wildwood', viewport: desktop}, {key: 'wildwood', viewport: phone},
  {key: 'sand-flats-group', viewport: desktop}, {key: 'upper-pines', viewport: desktop}
];
const sourceCredit = 'Data compiled by the U.S. Geological Survey';
const creditURL = 'https://www.usgs.gov/national-digital-trails/how-access-or-view-usgs-trails-dataset';
const check = (ok, message) => { if (!ok) throw Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function browserContext(browser, viewport) {
  const touch = viewport.width === phone.width;
  return browser.newContext({viewport, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, serviceWorkers: 'block'});
}
function activate(page, element, options) {
  return page.viewportSize().width === phone.width ? element.tap(options) : element.click(options);
}

async function openCampground(page, origin, camp, compare) {
  if (compare) {
    await page.addInitScript(() => localStorage.setItem('kt_layers_v1', JSON.stringify({base: 'Topo'})));
  }
  await page.goto(origin + '/#site=' + encodeURIComponent(camp.id), {waitUntil: 'domcontentloaded'});
  const popup = page.locator('.kt-site-popup[data-kt-place-id="' + camp.id + '"]');
  await popup.waitFor({state: 'visible', timeout: 45000});
  await activate(page, page.locator('.leaflet-popup').getByRole('button', {name: 'Close popup', exact: true}));
  await popup.waitFor({state: 'hidden'});
  await frameMap(page);
  if (compare) {
    // Give all comparison images the same camera, including any popup autopan.
    await page.evaluate(camp => { map.setView([camp.lat, camp.lng], 12, {animate: false}); }, camp);
    await page.waitForFunction(() => {
      if (map.getZoom() !== 12 || map._animatingZoom || map._panAnim?._inProgress) return false;
      const tiles = [...document.querySelectorAll('.leaflet-tile-pane img')].filter(tile => tile.src.includes('/USGSTopo/MapServer/tile/12/'));
      return tiles.length > 0 && tiles.every(tile => tile.complete && tile.naturalWidth > 0);
    }, undefined, {timeout: 30000});
  }
}
async function frameMap(page) {
  await page.locator('#map').evaluate(element => element.scrollIntoView({block: 'center', behavior: 'instant'}));
}
async function captureBase(browser, camp) {
  const origin = process.env.HIKING_BASELINE_ORIGIN;
  if (!origin) return null;
  const sha = process.env.HIKING_BASELINE_SHA;
  check(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin) && /^[0-9a-f]{40}$/.test(sha), 'Invalid local comparison checkout.');
  for (const viewport of [desktop, phone]) {
    const context = await browserContext(browser, viewport);
    try {
      const page = await context.newPage();
      await openCampground(page, origin, camp, true);
      check(!await page.locator('.kt-trails-control').count() && !await page.getByRole('checkbox', {name: 'Hiking trails near campground', includeHidden: true}).count(), 'Expected the pre-feature base.');
      await page.screenshot({path: path.join(OUT, 'base-' + viewport.width + '.png')});
    } finally { await context.close(); }
  }
  console.log(JSON.stringify({comparisonBase: sha, campground: camp.name, zoom: 12, basemap: 'Topo', widths: [desktop.width, phone.width]}));
  return sha;
}

async function main() {
  await fs.mkdir(OUT, {recursive: true});
  const report = {
    schema: 1, startedAt: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: ROOT, encoding: 'utf8'}).trim(),
    appOrigin: ORIGIN, sourceHost: HOST,
    device: 'GitHub runner desktop browser. This is not a physical-phone test.',
    transport: 'Native browser fetch, normal CORS/web security, no routes, mocks, replay, relay or custom fetcher.',
    activationScope: 'Public campsite share link, layer-picker checkbox, radius selector and Hide trails button. Mouse input at desktop width and touch input on mobile-profile Chrome; no physical phone is measured.',
    latencyDefinition: 'UI-state-ready latency plus two animation-frame opportunities. Includes automation/polling overhead; not a pure render benchmark or phone measurement.',
    trials: [], failures: []
  };
  const server = spawn(process.execPath, ['scripts/serve.js'], {
    cwd: ROOT, env: {...process.env, PORT: '8871', KAMPTRAIL_SERVE_DIR: ROOT}, stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  server.stdout.on('data', data => { serverLog += data; });
  server.stderr.on('data', data => { serverLog += data; });
  let browser;
  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      if (server.exitCode !== null) throw Error('Local app server stopped: ' + serverLog);
      if (serverLog.includes('KampTrail: ' + ORIGIN + '/')) {
        try { ready = (await fetch(ORIGIN + '/')).ok; } catch {}
      }
      if (ready) break;
      await sleep(100);
    }
    check(ready, 'Local app server did not start.');
    const launch = {headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']};
    if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
    browser = await chromium.launch(launch);
    report.browserVersion = browser.version();
    report.launchArguments = launch.args;
    const wildwood = JSON.parse(await fs.readFile(path.join(ROOT, 'tests/fixtures/trails/wildwood-meta.json'), 'utf8')).campground;
    report.comparisonBase = await captureBase(browser, wildwood);
    for (const {key, viewport} of cases) {
      const meta = JSON.parse(await fs.readFile(path.join(ROOT, 'tests/fixtures/trails', key + '-meta.json'), 'utf8'));
      const camp = meta.campground;
      const context = await browserContext(browser, viewport);
      const page = await context.newPage();
      const requests = [], responses = [], errors = [], jobs = [];
      let phase = 'catalogue preparation';
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => {
        if (new URL(request.url()).hostname === HOST) requests.push({url: request.url(), method: request.method(), resourceType: request.resourceType(), at: Date.now()});
      });
      page.on('requestfailed', request => {
        if (new URL(request.url()).hostname === HOST) responses.push({url: request.url(), failed: request.failure()});
      });
      page.on('response', response => {
        if (new URL(response.url()).hostname !== HOST) return;
        jobs.push((async () => {
          const request = response.request();
          const record = {url: response.url(), status: response.status(), fromServiceWorker: response.fromServiceWorker()};
          responses.push(record);
          try {
            record.requestHeaders = await request.allHeaders();
            record.responseHeaders = await response.allHeaders();
            const body = await response.body();
            await response.finished();
            record.timing = request.timing();
            record.bytes = body.length;
            record.sha256 = crypto.createHash('sha256').update(body).digest('hex');
            const data = JSON.parse(body.toString('utf8'));
            record.count = data.count ?? null;
            record.features = data.features?.length ?? null;
            record.sourceError = data.error ?? null;
            if (data.features) {
              record.vertices = data.features.reduce((total, feature) => total +
                (feature.geometry.type === 'LineString' ? feature.geometry.coordinates.length : feature.geometry.coordinates.reduce((n, line) => n + line.length, 0)), 0);
            }
            // Keep hashes and counts in the run report; never persist source responses.
          } catch (error) { record.readError = error.message; }
        })());
      });
      try {
        await openCampground(page, ORIGIN, camp, key === 'wildwood');
        await page.waitForFunction(id => window.KampTrailTrails?.getStatus().selectedId === id, camp.id);
        const actual = await page.evaluate(id => {
          const feature = KampTrailData.getCampsiteById(id);
          return {id: feature.properties.id, name: feature.properties.name, point: feature.geometry.coordinates};
        }, camp.id);
        check(actual.id === camp.id && actual.point[0] === camp.lng && actual.point[1] === camp.lat, 'Actual catalogue identity/coordinates differ from the selected record.');
        check(requests.length === 0, 'USGS requested while trails were off.');
        check(!(await page.evaluate(() => KampTrailTrails.getStatus().enabled)), 'Trails did not default off.');
        const picker = page.getByRole('button', {name: 'Map layers', exact: true});
        const toggle = page.getByRole('checkbox', {name: 'Hiking trails near campground', exact: true, includeHidden: true});
        const mapCredit = page.locator('.leaflet-control-attribution').getByRole('link', {name: sourceCredit, exact: true});
        check(!await toggle.isChecked() && !await mapCredit.count() && !await page.locator('.kt-trails-control').count(), 'Trail UI present while disabled.');
        const offRequestsBeforeEnable = requests.length;
        if (key === 'wildwood') await page.screenshot({path: path.join(OUT, 'before-' + viewport.width + '.png')});
        for (const radius of [5, 2]) {
          const startIndex = responses.length, requestIndex = requests.length, start = performance.now();
          phase = radius === 5 ? 'layer activation for source transport' : 'radius change';
          if (radius === 5) {
            check(requestIndex === 0, 'Native source requested before enabling the layer.');
            phase = 'open the layer picker';
            await activate(page, picker);
            await toggle.waitFor({state: 'visible'});
            check(await picker.getAttribute('aria-expanded') === 'true', 'Opened layer picker did not announce its state.');
            phase = 'select hiking trails';
            await activate(page, toggle);
            await page.waitForFunction(() => KampTrailTrails.getStatus().enabled);
            check(await toggle.isChecked(), 'Layer selector did not activate the trail layer.');
            phase = 'dismiss the layer picker';
            if (await page.locator('.leaflet-control-layers-expanded').count()) {
              await activate(page, page.locator('#map'), {position: {x: 2, y: 40}});
            }
            await page.waitForFunction(() => !document.querySelector('.leaflet-control-layers-expanded'));
            check(await picker.getAttribute('aria-expanded') === 'false', 'Closed layer picker did not announce its state.');
            const details = page.locator('.kt-trails-control details');
            if (!await details.evaluate(element => element.open)) await activate(page, details.locator('summary'));
          } else {
            const details = page.locator('.kt-trails-control details');
            if (!await details.evaluate(element => element.open)) await activate(page, details.locator('summary'));
            await page.getByLabel('Trail search radius', {exact: true}).selectOption(String(radius));
          }
          phase = 'native source load at ' + radius + ' miles';
          await page.waitForFunction(() => !KampTrailTrails.getStatus().loading, undefined, {timeout: 20000});
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          const state = await page.evaluate(() => {
            let layers = 0; map.eachLayer(layer => {if (layer.ktTrailId) layers++;});
            return {...KampTrailTrails.getStatus(), layers, statusText: document.querySelector('.kt-trails-status')?.textContent,
              userAgent: navigator.userAgent, origin: location.origin};
          });
          const uiStateReadyMs = Math.round(performance.now() - start);
          await Promise.all(jobs);
          const records = responses.slice(startIndex);
          const requested = requests.slice(requestIndex);
          report.trials.push({key, viewport, campground: actual, radius, uiStateReadyMs, offRequestsBeforeEnable: radius === 5 ? requestIndex : null,
            ui: state, requests: requested, responses: records});
          check(state.retrievedAt && state.enabled && state.selectedId === camp.id, 'App did not complete direct source loading: ' + state.statusText);
          check(state.layers === state.count, 'Rendered Leaflet segment count differs from application state.');
          check(requested.length >= 1 && requested.every(row => row.resourceType === 'fetch' && row.method === 'GET'), 'Missing native browser fetch request.');
          check(records.length >= 1 && records.every(row => row.status === 200 && !row.fromServiceWorker && !row.readError && !row.sourceError), 'A source response failed.');
          for (const record of records) {
            const credit = record.responseHeaders['access-control-allow-origin'];
            check(credit === '*' || credit === ORIGIN, 'USGS did not supply an acceptable CORS allow-origin header.');
            check(record.requestHeaders.origin === ORIGIN, 'Request did not carry the app origin.');
          }
          const count = records.find(row => new URL(row.url).searchParams.get('returnCountOnly') === 'true');
          const geometry = records.find(row => new URL(row.url).searchParams.get('returnCountOnly') !== 'true');
          check(count && Number.isSafeInteger(count.count), 'Native count response missing.');
          if (count.count > 0) check(geometry && geometry.features === count.count && geometry.bytes <= 1048576 && geometry.vertices <= 60000, 'Geometry is missing, incomplete or exceeds the production limits.');
          check(state.count <= count.count, 'UI has more records than the source.');
          if (radius === 5) check(state.count > 0, 'No nearby segments found for ' + actual.name + '.');
          const list = page.locator('.kt-trail-list');
          const rows = list.locator('li');
          const ratedRows = await rows.evaluateAll(items => items.map(item => {
            const ratings = item.querySelectorAll('.kt-trail-rating');
            return ratings.length === 1 && ratings[0].textContent === 'Not rated';
          }));
          const panelCredit = page.locator('.kt-trails-credit').getByRole('link', {name: sourceCredit, exact: true});
          state.listed = await rows.count();
          state.notRated = ratedRows.filter(Boolean).length;
          state.mapCredit = await mapCredit.isVisible() && await mapCredit.getAttribute('href') === creditURL;
          state.panelCredit = await panelCredit.isVisible() && await panelCredit.getAttribute('href') === creditURL;
          check(state.listed === Math.min(30, state.count) && state.notRated === state.listed, 'Missing or unexpected trail difficulty.');
          check(state.mapCredit && state.panelCredit, 'Missing visible linked USGS credit.');
          console.log(JSON.stringify({campground: actual.name, viewport, input: viewport.width === phone.width ? 'touch' : 'mouse', radius, rendered: state.count,
            listed: state.listed, notRated: state.notRated, mapCreditVisible: state.mapCredit, panelCreditVisible: state.panelCredit,
            offRequestsBeforeEnable,
            sourceStatus: records.map(row => row.status), uiStateReadyMs}));
          if (key === 'wildwood' && radius === 5) {
            await frameMap(page);
            if (viewport.width === phone.width) {
              await list.evaluate(element => {
                const panel = element.closest('details');
                panel.scrollTop += element.getBoundingClientRect().top - panel.getBoundingClientRect().top - 30;
              });
            }
            await page.screenshot({path: path.join(OUT, 'after-' + viewport.width + '.png')});
          }
        }
        const details = page.locator('.kt-trails-control details');
        if (!await details.evaluate(element => element.open)) await activate(page, details.locator('summary'));
        const beforeHide = requests.length;
        await activate(page, page.getByRole('button', {name: 'Hide trails', exact: true}));
        const hidden = await page.evaluate(() => KampTrailTrails.getStatus());
        check(!hidden.enabled && hidden.count === 0 && requests.length === beforeHide && !await mapCredit.count() && !await page.locator('.kt-trails-control').count(), 'Hide did not remove trails and credit without new source requests.');
        check(errors.length === 0, 'JavaScript page errors: ' + errors.join('; '));
      } catch (error) {
        const observed = await page.evaluate(() => {
          const picker = document.querySelector('.leaflet-control-layers');
          const active = document.activeElement;
          const label = [...(picker?.querySelectorAll('label') ?? [])].find(item => item.textContent.trim() === 'Hiking trails near campground');
          return {trails: window.KampTrailTrails?.getStatus(), checked: label?.querySelector('input')?.checked,
            pickerExpanded: picker?.classList.contains('leaflet-control-layers-expanded'), focus: active?.outerHTML.slice(0, 220),
            popup: document.querySelector('.leaflet-popup')?.className || null, width: innerWidth, height: innerHeight};
        }).catch(() => null);
        report.failures.push({key, viewport, phase, message: error.message, stack: error.stack, observed, requests, responses, pageErrors: errors});
        console.error(JSON.stringify({key, viewport, phase, message: error.message, stack: error.stack, observed, sourceRequests: requests.length}));
        await page.screenshot({path: path.join(OUT, key + '-' + viewport.width + '-failure.png')}).catch(() => {});
      } finally { await Promise.allSettled(jobs); await context.close(); }
    }
    // Public GETs from the existing HTTPS origin. No PR assets are injected or
    // published, and no live application setting or stored record is changed.
    const production = await browser.newContext({serviceWorkers: 'block'});
    try {
      const page = await production.newPage();
      const navigation = await page.goto('https://kamptrail.com/', {waitUntil: 'domcontentloaded', timeout: 30000});
      check(navigation?.ok(), 'Existing HTTPS page could not be read.');
      const {query} = require(path.join(ROOT, 'trails-data.js'));
      const point = [-119.5630245, 37.7357507];
      const evidence = await page.evaluate(async ({countURL, geometryURL}) => {
        if (location.origin !== 'https://kamptrail.com') throw Error('Unexpected live page origin.');
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
        const read = async url => {
          const start = performance.now();
          const response = await fetch(url, {signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer'});
          if (!response.ok || response.type !== 'cors') throw Error('Expected a successful native CORS response.');
          const bytes = await response.arrayBuffer();
          const data = JSON.parse(new TextDecoder().decode(bytes));
          if (data.error || data.exceededTransferLimit) throw Error('Source returned incomplete data.');
          const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(value => value.toString(16).padStart(2, '0')).join('');
          return {url: response.url, status: response.status, type: response.type, bytes: bytes.byteLength,
            sha256: hash, elapsedMs: Math.round(performance.now() - start), count: data.count ?? null, features: data.features?.length ?? null};
        };
        try {
          const count = await read(countURL);
          if (!Number.isSafeInteger(count.count) || count.count <= 0 || count.count > 1000) throw Error('Unexpected source count for HTTPS-origin check.');
          const geometry = await read(geometryURL);
          if (geometry.features !== count.count || geometry.bytes > 1048576) throw Error('HTTPS-origin geometry was incomplete or oversized.');
          return {origin: location.origin, userAgent: navigator.userAgent, count, geometry};
        } finally { clearTimeout(timer); }
      }, {countURL: query(point, 5, {count: true}), geometryURL: query(point, 5)});
      report.existingHttpsOrigin = {passed: true, scope: 'Native public count and geometry GETs from the existing page; prototype remains undeployed.',
        documentURL: page.url(), documentHeaders: await navigation.allHeaders(), ...evidence};
      console.log(JSON.stringify({existingHttpsOrigin: evidence.origin, count: evidence.count.count, geometry: evidence.geometry.features, responseType: evidence.geometry.type}));
    } catch (error) { report.failures.push({phase: 'existing-https-origin', message: error.message}); }
    finally { await production.close(); }
  } catch (error) { report.failures.push({message: error.message, serverLog}); }
  finally {
    await browser?.close(); server.kill();
    report.finishedAt = new Date().toISOString();
    report.passed = report.failures.length === 0 && report.trials.length === cases.length * 2 && report.existingHttpsOrigin?.passed === true;
    await fs.writeFile(path.join(OUT, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  check(report.passed, 'Direct-browser verification failed. See results.json.');
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
