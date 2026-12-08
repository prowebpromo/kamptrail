/* Desktop-only smoke of the local phone-test helper. This is not phone acceptance. */
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const {spawn, execFileSync} = require('node:child_process');
const {chromium} = require('playwright');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'docs/hiking/evidence/direct-browser-2026-12-08');
const URL = 'http://127.0.0.1:8872/__qa__/';
const places = [
  ['upper-pines', 'osm:way:227298735'],
  ['upper-pines', 'osm:way:227298735'], // Repeated placement must wait for the new popup.
  ['wildwood', 'osm:way:360962932'],
  ['sand-flats', 'ridb:266144']
];
const check = (condition, message) => { if (!condition) throw Error(message); };

async function main() {
  await fs.mkdir(OUT, {recursive: true});
  const result = {
    schema: 1, startedAt: new Date().toISOString(),
    commit: execFileSync('git', ['rev-parse', 'HEAD'], {cwd: ROOT, encoding: 'utf8'}).trim(),
    kind: 'Desktop-only automated smoke of the physical-phone helper.',
    physicalPhoneResult: 'Not performed. Physical-phone performance remains pending.',
    sourceTransport: 'No route interception, mocks, relay or browser web-security changes. Trails remain off.',
    preparations: [], pageErrors: [], sourceRequests: [], failures: []
  };
  let serverLog = '', browser, page, deadline;
  const server = spawn(process.execPath, ['scripts/acceptance/hiking-phone-server.js', '--host', '127.0.0.1', '--port', '8872'], {
    cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stdout.on('data', bytes => { serverLog += bytes; });
  server.stderr.on('data', bytes => { serverLog += bytes; });
  const run = async () => {
    const before = Date.now();
    while (!serverLog.includes(URL)) {
      check(server.exitCode === null, 'Phone-helper server exited before readiness: ' + serverLog);
      check(Date.now() - before < 30000, 'Phone-helper server did not print its own readiness URL: ' + serverLog);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    check(server.exitCode === null, 'Phone-helper server stopped after readiness.');
    const launch = {headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage']};
    if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
    browser = await chromium.launch(launch);
    result.browserVersion = browser.version();
    result.launchArguments = launch.args;
    const context = await browser.newContext({viewport: {width: 1440, height: 1000}, serviceWorkers: 'block'});
    context.on('request', request => {
      if (request.url().startsWith('https://partnerships.nationalmap.gov/')) result.sourceRequests.push(request.url());
    });
    page = await context.newPage();
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => result.pageErrors.push(error.message));
    await page.goto(URL, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction(() => !document.getElementById('open').disabled, null, {timeout: 30000});
    check(!await page.locator('#physical').isChecked(), 'Helper marked a physical phone without tester attestation.');
    const initialChecks = await page.locator('#checks select').evaluateAll(elements => elements.map(element => element.value));
    check(initialChecks.length === 7 && initialChecks.every(value => value === 'unrun'), 'Manual checks did not start unrun.');
    await page.getByRole('button', {name: 'Load the built app', exact: true}).click();
    await page.waitForFunction(() => !document.getElementById('prepare').disabled, null, {timeout: 60000});
    for (let index = 0; index < places.length; index++) {
      const [key, id] = places[index];
      const started = performance.now();
      await page.locator('#place').selectOption(key);
      await page.getByRole('button', {name: 'Prepare selected campground', exact: true}).click();
      await page.waitForFunction(expectedId => {
        const status = document.getElementById('status').textContent;
        const w = document.getElementById('app').contentWindow;
        return !document.getElementById('prepare').disabled && status.startsWith('Campground prepared.') &&
          w.KampTrailTrails?.getStatus().selectedId === expectedId;
      }, id, {timeout: 45000});
      if (index === 1) {
        // focusCampsite has a 1.5-second fallback; ensure it cannot reopen a late popup.
        await new Promise(resolve => setTimeout(resolve, 1700));
      }
      const observation = await page.evaluate(() => {
        const w = document.getElementById('app').contentWindow;
        return {
          helperSummary: JSON.parse(document.getElementById('summary').textContent),
          app: w.KampTrailTrails.getStatus(), popupOpen: !!w.map._popup?.isOpen?.(),
          physicalChecked: document.getElementById('physical').checked,
          manualChecks: [...document.querySelectorAll('#checks select')].map(element => ({id: element.id, result: element.value}))
        };
      });
      result.preparations.push({key, id, repeatedPlacement: index === 1, helperElapsedMs: Math.round(performance.now() - started), observation});
      check(observation.app.selectedId === id && !observation.app.enabled && observation.app.count === 0, 'Preparation did not retain the correct campground with trails off.');
      check(!observation.popupOpen, 'A delayed campground popup reopened after the helper reported readiness.');
      check(observation.helperSummary.sourceRequests === 0 && result.sourceRequests.length === 0, 'USGS requested while trails were off.');
      check(!observation.physicalChecked && observation.helperSummary.physicalDevice === 'unverified', 'Desktop smoke invented a physical-phone confirmation.');
      check(observation.manualChecks.every(row => row.result === 'unrun'), 'Desktop helper actions marked a manual check.');
      check(observation.helperSummary.errors.length === 0, 'Helper recorded errors: ' + JSON.stringify(observation.helperSummary.errors));
      console.log(JSON.stringify({desktopHelperSmoke: key, repeated: index === 1, sourceRequests: result.sourceRequests.length, selectedId: observation.app.selectedId}));
    }
    await page.getByRole('button', {name: 'Show JSON to copy', exact: true}).click();
    result.helperReport = JSON.parse(await page.locator('#report').inputValue());
    check(result.helperReport.physicalDevice.status === 'unverified' && result.helperReport.physicalDevice.independentlyVerified === false, 'Export invented a physical-phone pass.');
    check(Object.values(result.helperReport.manualChecks).every(row => row.result === 'unrun'), 'Export invented a manual-check pass.');
    check(result.helperReport.requests.length === 0 && result.helperReport.loads.length === 0, 'Export shows unexpected source activity.');
    check(result.pageErrors.length === 0, 'JavaScript page errors: ' + result.pageErrors.join('; '));
    await page.locator('#summary').scrollIntoViewIfNeeded();
    await page.screenshot({path: path.join(OUT, 'phone-harness-smoke-desktop.jpg'), type: 'jpeg', quality: 90, fullPage: false});
    result.passed = true;
  };
  try {
    await Promise.race([run(), new Promise((_, reject) => {
      deadline = setTimeout(() => reject(Error('Desktop helper smoke exceeded its 210-second limit.')), 210000);
    })]);
  } catch (error) {
    result.passed = false;
    result.failures.push(error.message);
    await page?.screenshot({path: path.join(OUT, 'phone-harness-smoke-failure.jpg'), type: 'jpeg', quality: 90}).catch(() => {});
  } finally {
    clearTimeout(deadline);
    await browser?.close(); server.kill();
    result.finishedAt = new Date().toISOString();
    result.serverLog = serverLog;
    await fs.writeFile(path.join(OUT, 'phone-harness-smoke.json'), JSON.stringify(result, null, 2) + '\n');
  }
  check(result.passed, 'Desktop phone-helper smoke failed. See phone-harness-smoke.json.');
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
