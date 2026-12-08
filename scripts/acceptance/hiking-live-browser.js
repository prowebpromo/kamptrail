/* Opt-in external integration check. No request interception, replay, relay or deployment. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawn, execFileSync} = require('node:child_process');
const {chromium} = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'docs/hiking/evidence/direct-browser-2026-12-08');
const ORIGIN = 'http://127.0.0.1:8871';
const HOST = 'partnerships.nationalmap.gov';
const cases = ['upper-pines', 'wildwood', 'sand-flats-group'];
const check = (ok, message) => { if (!ok) throw Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  await fs.mkdir(OUT, {recursive: true});
  const report = {
    schema: 1, startedAt: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: ROOT, encoding: 'utf8'}).trim(),
    appOrigin: ORIGIN, sourceHost: HOST,
    device: 'GitHub runner desktop browser. This is not a physical-phone test.',
    transport: 'Native browser fetch, normal CORS/web security, no routes, mocks, replay, relay or custom fetcher.',
    activationScope: 'Connectivity setup activates the existing public Leaflet layer API. This does not measure pointer, keyboard or physical-phone layer-selector behavior.',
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
    for (const key of cases) {
      const meta = JSON.parse(await fs.readFile(path.join(ROOT, 'tests/fixtures/trails', key + '-meta.json'), 'utf8'));
      const camp = meta.campground;
      const context = await browser.newContext({viewport: {width: 1440, height: 1000}, serviceWorkers: 'block'});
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
            const name = key + '-' + (new URL(response.url()).searchParams.get('returnCountOnly') === 'true' ? 'count' : 'geometry') +
              '-' + new URL(response.url()).searchParams.get('distance') + '.json';
            await fs.writeFile(path.join(OUT, name), body);
          } catch (error) { record.readError = error.message; }
        })());
      });
      try {
        await page.addInitScript(camp => localStorage.setItem('kt_last_position', JSON.stringify({lat: camp.lat, lng: camp.lng, zoom: 14})), camp);
        await page.goto(ORIGIN + '/', {waitUntil: 'domcontentloaded'});
        await page.evaluate(() => window.KampTrailMapLoader.start());
        await page.waitForFunction(() => window.KampTrailTrails && window.KampTrailData, undefined, {timeout: 30000});
        await page.evaluate(async ({states}) => { await KampTrailData.loadStates(states); }, camp);
        await page.waitForFunction(id => !!KampTrailData.getCampsiteById(id), camp.id, {timeout: 30000});
        const actual = await page.evaluate(id => {
          const feature = KampTrailData.getCampsiteById(id);
          return {id: feature.properties.id, name: feature.properties.name, point: feature.geometry.coordinates};
        }, camp.id);
        check(actual.id === camp.id && actual.point[0] === camp.lng && actual.point[1] === camp.lat, 'Actual catalogue identity/coordinates differ from the selected record.');
        check(requests.length === 0, 'USGS requested while trails were off.');
        check(!(await page.evaluate(() => KampTrailTrails.getStatus().enabled)), 'Trails did not default off.');
        phase = 'campground popup selection';
        await page.waitForFunction(() => !map._animatingZoom && !map._panAnim?._inProgress);
        await page.evaluate(id => {
          const site = KampTrailData.getCampsiteById(id), [lng, lat] = site.geometry.coordinates;
          map.closePopup(); map.setView([lat, lng], 14, {animate: false});
          L.popup({maxWidth: 300, maxHeight: 400}).setLatLng([lat, lng]).setContent(KampTrailData.popupHTML(site)).openOn(map);
        }, camp.id);
        await page.waitForFunction(id => KampTrailTrails.getStatus().selectedId === id, camp.id);
        await page.locator('.leaflet-popup').getByRole('button', {name: 'Close popup', exact: true}).click();
        for (const radius of [5, 2]) {
          const startIndex = responses.length, requestIndex = requests.length, start = performance.now();
          phase = radius === 5 ? 'layer activation for source transport' : 'radius change';
          if (radius === 5) {
            // Source transport is the gate here. Selector interaction has separate
            // fixture coverage and remains part of physical-phone acceptance.
            await page.evaluate(() => KampTrailTrails.init(map).addTo(map));
            await page.waitForFunction(() => KampTrailTrails.getStatus().enabled);
            check(await page.getByRole('checkbox', {name: 'Hiking trails near campground', exact: true, includeHidden: true}).isChecked(), 'Layer selector did not reflect the active trail layer.');
          } else {
            const details = page.locator('.kt-trails-control details');
            if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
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
          report.trials.push({key, campground: actual, radius, uiStateReadyMs, offRequestsBeforeEnable: radius === 5 ? requestIndex : null,
            ui: state, requests: requested, responses: records});
          console.log(JSON.stringify({key, radius, uiStateReadyMs, rendered: state.count, requests: requested.length, sourceStatus: records.map(row => row.status), statusText: state.statusText}));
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
          if (radius === 5) await page.screenshot({path: path.join(OUT, key + '-direct-desktop.jpg'), type: 'jpeg', quality: 90, fullPage: false});
        }
        const details = page.locator('.kt-trails-control details');
        if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
        const beforeHide = requests.length;
        await page.getByRole('button', {name: 'Hide trails', exact: true}).click();
        const hidden = await page.evaluate(() => KampTrailTrails.getStatus());
        check(!hidden.enabled && hidden.count === 0 && requests.length === beforeHide, 'Hide did not remove the layer without new source requests.');
        check(errors.length === 0, 'JavaScript page errors: ' + errors.join('; '));
      } catch (error) {
        const observed = await page.evaluate(() => window.KampTrailTrails?.getStatus() ?? null).catch(() => null);
        report.failures.push({key, phase, message: error.message, stack: error.stack, observed, requests, responses, pageErrors: errors});
        console.error(key + ' (' + phase + '): ' + error.message);
        await page.screenshot({path: path.join(OUT, key + '-failure.jpg'), type: 'jpeg', quality: 90}).catch(() => {});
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
    report.passed = report.failures.length === 0 && report.trials.length === 6 && report.existingHttpsOrigin?.passed === true;
    await fs.writeFile(path.join(OUT, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  check(report.passed, 'Direct-browser verification failed. See results.json.');
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
