/* Opt-in browser acceptance against the public agency services. No request interception. */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {execFileSync, spawn} = require('node:child_process');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

const root = path.resolve(__dirname, '../..');
const out = path.join(root, 'test-results/ohv-live-browser');
const pins = [
  {file: 'sand-flats-group-campground.json', expectation: 'positive', key: 'sand-flats'},
  {file: 'upper-pines-campground.json', expectation: 'zero', key: 'upper-pines'}
];
const viewports = [{width: 1280, height: 900}, {width: 390, height: 844}];
const sourcePath = /\/(?:EDW_MVUM_01\/MapServer\/2|BLM_Natl_Recs_pts\/MapServer\/7|BLM_Natl_GTLF_Public_Display\/MapServer\/[23])\/query$/i;
const sourceKey = value => {
  const url = new URL(value);
  return sourcePath.test(url.pathname) && ['apps.fs.usda.gov', 'gis.blm.gov'].includes(url.hostname) ?
    url.origin + url.pathname.replace(/\/query$/i, '') : null;
};
const origin = process.env.KT_SMOKE_ORIGIN || 'https://kamptrail.com';
assert.ok(origin === 'https://kamptrail.com' || origin === 'http://127.0.0.1:8872');
const choose = (target, phone) => phone ? target.tap() : target.click();

async function serveLocal() {
  const port = new URL(origin).port;
  const server = spawn(process.execPath, ['scripts/serve.js'], {
    cwd: root, env: {...process.env, PORT: port, KAMPTRAIL_SERVE_DIR: root}, stdio: ['ignore', 'pipe', 'pipe']
  });
  let log = '';
  server.stdout.on('data', chunk => { log += chunk; });
  server.stderr.on('data', chunk => { log += chunk; });
  try {
    for (let attempt = 0; attempt < 80; attempt++) {
      if (server.exitCode !== null) throw Error('Local app server exited: ' + log);
      if (log.includes('KampTrail: ' + origin + '/') && (await fetch(origin + '/')).ok) return server;
      await delay(100);
    }
    throw Error('Could not start an isolated local app server. ' + log);
  } catch (error) { server.kill(); throw error; }
}

async function openCampground(page, appOrigin, camp, phone) {
  await page.goto(appOrigin + '/#site=' + encodeURIComponent(camp.id), {waitUntil: 'domcontentloaded'});
  const popup = page.locator('.leaflet-popup').filter({has: page.locator('.kt-site-popup[data-kt-place-id="' + camp.id + '"]')});
  const heading = popup.getByRole('heading', {name: camp.name, exact: true});
  await heading.waitFor({state: 'visible', timeout: 45000});
  assert.equal(await popup.locator('.kt-ohv-popup').count(), 0, 'OHV block visible before opt-in.');
  await choose(popup.getByRole('button', {name: 'Close popup', exact: true}), phone);
  await popup.waitFor({state: 'hidden'});
  await page.locator('#map').evaluate(el => el.scrollIntoView({block: 'center', behavior: 'instant'}));
}

async function browserPage(browser, viewport) {
  const phone = viewport.width === 390;
  const context = await browser.newContext({viewport, isMobile: phone, hasTouch: phone, deviceScaleFactor: 1, serviceWorkers: 'allow'});
  return {context, phone, page: await context.newPage()};
}

async function screenshot(page, filename) {
  // Give the selected basemap a chance to draw. A tile outage is recorded
  // independently of the OHV result and must not turn a source check into zero.
  function tileState() {
    const bounds = document.querySelector('#map')?.getBoundingClientRect();
    if (!bounds) return {total: 0, loaded: 0, pending: 0};
    const tiles = [...document.querySelectorAll('#map img.leaflet-tile')].filter(tile => {
      const r = tile.getBoundingClientRect();
      return r.right > bounds.left && r.left < bounds.right && r.bottom > bounds.top && r.top < bounds.bottom;
    });
    return {total: tiles.length, loaded: tiles.filter(tile => tile.complete && tile.naturalWidth > 0).length,
      pending: tiles.filter(tile => !tile.complete).length};
  }
  const deadline = Date.now() + 8000;
  let tiles = await page.evaluate(tileState);
  while (Date.now() < deadline && (!tiles.total || tiles.pending)) {
    await delay(150);
    tiles = await page.evaluate(tileState);
  }
  await page.screenshot({path: path.join(out, filename), animations: 'disabled'});
  return tiles;
}

async function captureBaseline(browser, camp) {
  const baseline = process.env.OHV_BASELINE_ORIGIN;
  if (!baseline) return null;
  assert.match(baseline, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.match(process.env.OHV_BASELINE_SHA || '', /^[0-9a-f]{40}$/);
  for (const viewport of viewports) {
    const {context, page, phone} = await browserPage(browser, viewport);
    try {
      await openCampground(page, baseline, camp, phone);
      assert.equal(await page.getByRole('checkbox', {name: 'Near OHV use', exact: true, includeHidden: true}).count(), 0);
      await screenshot(page, 'base-' + viewport.width + '.png');
    } finally { await context.close(); }
  }
  return process.env.OHV_BASELINE_SHA;
}

async function runCase(browser, trial, camp, viewport) {
  const {context, page, phone} = await browserPage(browser, viewport);
  const requests = [], responses = [], reads = [];
  const base = trial.expectation === 'positive';
  const report = {campground: {id: camp.id, name: camp.name, lat: camp.lat, lng: camp.lng}, viewport, radiusMiles: 2,
    expected: trial.expectation, requests, responses, screenshots: [], screenshotTiles: {}, passed: false};
  page.on('request', req => {
    const source = sourceKey(req.url());
    if (source) requests.push({source, method: req.method(), resourceType: req.resourceType()});
  });
  page.on('requestfailed', req => {
    const source = sourceKey(req.url());
    if (source) responses.push({source, error: req.failure()?.errorText || 'Request failed'});
  });
  page.on('response', res => {
    const source = sourceKey(res.url());
    if (!source) return;
    reads.push((async () => {
      const [originSent, allowOrigin] = await Promise.all([res.request().headerValue('origin'), res.headerValue('access-control-allow-origin')]);
      responses.push({source, status: res.status(), originSent, allowOrigin, fromWorker: res.fromServiceWorker()});
    })());
  });
  try {
    await openCampground(page, origin, camp, phone);
    await page.waitForFunction(id => window.KampTrailOHV?.getStatus().selectedId === id, camp.id);
    const toggle = page.getByRole('checkbox', {name: 'Near OHV use', exact: true, includeHidden: true});
    const panel = page.locator('.kt-ohv-control');
    assert.equal(await toggle.isChecked(), false, 'OHV layer must start unchecked.');
    assert.equal(await panel.count(), 0, 'OHV UI visible while switched off.');
    report.requestsBeforeEnable = requests.length;
    assert.equal(requests.length, 0, 'OHV request before opt-in.');
    if (base) {
      const before = 'before-' + viewport.width + '.png';
      report.screenshotTiles[before] = await screenshot(page, before);
      report.screenshots.push(before);
    }
    const opener = page.getByRole('button', {name: 'Map layers', exact: true});
    if (await opener.getAttribute('aria-expanded') !== 'true') await choose(opener, phone);
    await choose(toggle, phone);
    assert.equal(await toggle.isChecked(), true);
    if (await opener.getAttribute('aria-expanded') === 'true') {
      const map = page.locator('#map');
      // Use a single input away from controls on touch, and pointer exit on desktop.
      if (phone) await map.tap({position: {x: 2, y: 40}});
      else await map.hover({position: {x: 2, y: 40}});
    }
    await page.waitForFunction(() => !document.querySelector('.leaflet-control-layers-expanded'));
    assert.equal(await opener.getAttribute('aria-expanded'), 'false');
    report.input = phone ? 'touch-only mobile-profile Chrome' : 'desktop mouse';
    const details = panel.locator('details');
    if (!await details.evaluate(el => el.open)) await choose(details.locator('summary'), phone);
    const radius = panel.getByRole('combobox', {name: 'OHV search radius', exact: true});
    assert.equal(await radius.inputValue(), '2');
    await page.waitForFunction(() => {
      const status = KampTrailOHV.getStatus();
      return status.enabled && !status.loading && status.results.length === 4;
    }, undefined, {timeout: 90000});
    const state = await page.evaluate(() => KampTrailOHV.getStatus());
    report.summary = await panel.getByRole('status').innerText();
    report.sources = [];
    for (const result of state.results) {
      const row = panel.locator('[data-source="' + result.source.id + '"]');
      const visibleText = await row.innerText();
      const link = row.getByRole('link', {name: result.source.name, exact: true});
      assert.equal(await link.getAttribute('href'), result.source.url);
      assert.equal(await link.isVisible(), true);
      assert.ok(visibleText.includes(result.source.credit), 'Missing credit for ' + result.source.id);
      assert.ok(visibleText.includes(result.checkedAt.slice(0, 10)), 'Missing check date for ' + result.source.id);
      report.sources.push({source: result.source.id, status: result.status, count: result.count, nearestMiles: result.nearestMiles,
        checkedAt: result.checkedAt, credit: result.source.credit, url: result.source.url, visibleText});
    }
    await Promise.all(reads);
    if (base) {
      const after = 'after-' + viewport.width + '.png';
      report.screenshotTiles[after] = await screenshot(page, after);
      report.screenshots.push(after);
    }
    assert.ok(requests.every(r => r.method === 'GET' && r.resourceType === 'fetch'), 'Expected native browser GETs.');
    assert.equal(new Set(responses.map(r => r.source)).size, 4, 'Missing agency responses.');
    assert.ok(responses.every(r => r.status === 200 && !r.fromWorker && r.originSent === origin &&
      (r.allowOrigin === '*' || r.allowOrigin === origin)), 'Missing successful cross-origin response. See results.json.');
    assert.ok(report.sources.every(r => r.status === 'ok' && Number.isInteger(r.count)), 'Incomplete source coverage. See results.json.');
    const total = report.sources.reduce((sum, r) => sum + r.count, 0);
    if (base) assert.ok(total > 0 && report.sources.some(r => r.count > 0 && r.nearestMiles >= 0 && r.nearestMiles <= 2), 'No mapped result at positive case.');
    else assert.ok(total === 0 && report.sources.every(r => r.nearestMiles === null), 'Expected all four live sources to return zero.');
    assert.doesNotMatch(await panel.innerText(), /OHV[ -]free|safe from OHV noise/i);
    const requestCount = requests.length;
    const expandList = page.getByRole('button', {name: 'Campsite list', exact: true});
    if (await expandList.getAttribute('aria-expanded') === 'false') await choose(expandList, phone);
    const card = page.getByRole('article').filter({has: page.getByRole('heading', {name: camp.name, exact: true})});
    await choose(card.getByRole('button', {name: 'View on map', exact: true}), phone);
    const popup = page.locator('.kt-site-popup[data-kt-place-id="' + camp.id + '"] .kt-ohv-popup');
    await popup.waitFor({state: 'visible'});
    assert.equal(await popup.getByRole('status').innerText(), report.summary);
    await choose(popup.locator('summary'), phone);
    assert.equal(await popup.locator('[data-source][data-status="ok"]').count(), 4);
    report.popup = {summary: await popup.getByRole('status').innerText(), sources: await popup.locator('[data-source]').count()};
    assert.equal(requests.length, requestCount, 'Reopening the current campground issued another agency query.');
    if (base) {
      const popupImage = 'campground-popup-' + viewport.width + '.png';
      report.screenshotTiles[popupImage] = await screenshot(page, popupImage);
      report.screenshots.push(popupImage);
    }
    await choose(page.locator('.leaflet-popup').filter({has:popup}).getByRole('button', {name:'Close popup', exact:true}), phone);
    await popup.waitFor({state:'hidden'});
    await radius.selectOption('5');
    await page.waitForFunction(() => {
      const state = KampTrailOHV.getStatus();
      return state.enabled && state.radius === 5 && !state.loading && state.results.length === 4;
    }, undefined, {timeout:90000});
    const five = await page.evaluate(() => KampTrailOHV.getStatus());
    const fullSummary = await panel.getByRole('status').innerText();
    const rows = [];
    for (const result of five.results) {
      const row = panel.locator('[data-source="' + result.source.id + '"]');
      const visibleText = await row.innerText();
      assert.equal(result.status, 'ok', result.source.name + ': ' + visibleText);
      assert.equal(await row.getByRole('link', {name:result.source.name,exact:true}).getAttribute('href'), result.source.url);
      assert.ok(visibleText.includes(result.checkedAt.slice(0,10)) && visibleText.includes(result.source.credit));
      const smaller = report.sources.find(s => s.source === result.source.id);
      assert.ok(result.count >= smaller.count);
      rows.push({source:result.source.id,kind:result.source.kind,count:result.count,nearestMiles:result.nearestMiles,checkedAt:result.checkedAt,credit:result.source.credit});
    }
    assert.match(fullSummary,/within 5 miles/i);
    report.fiveMiles = {summary:fullSummary,sources:rows};
    await Promise.all(reads);
    assert.ok(responses.every(r => r.status === 200 && r.originSent === origin && (r.allowOrigin === '*' || r.allowOrigin === origin)));
    if (base) await screenshot(page,'five-miles-'+viewport.width+'.png');
    report.passed = true;
  } catch (error) {
    report.error = error.message;
    try { report.visiblePanel = await page.locator('.kt-ohv-control').innerText({timeout: 1000}); } catch {}
    await screenshot(page, 'failure-' + trial.key + '-' + viewport.width + '.png').catch(() => {});
  } finally {
    await Promise.allSettled(reads);
    await context.close();
  }
  console.log(JSON.stringify({site: camp.name, width: viewport.width, passed: report.passed, summary: report.summary, error: report.error}));
  return report;
}

async function checkOtherLayers(browser, report) {
  const context = await browser.newContext({viewport:{width:1280,height:900}});
  const page = await context.newPage();
  const toggle = async name => {
    const opener = page.getByRole('button',{name:'Map layers',exact:true});
    if(await opener.getAttribute('aria-expanded') !== 'true') await opener.click();
    const box = page.getByRole('checkbox',{name,exact:true});
    await box.click();
    assert.ok(await box.isChecked());
    if (await opener.getAttribute('aria-expanded')==='true') await page.locator('#map').hover({position:{x:2,y:40}});
    await page.waitForFunction(()=>!document.querySelector('.leaflet-control-layers-expanded'));
  };
  try {
    const camp = JSON.parse(await fs.readFile(path.join(root,'tests/fixtures/trails/sand-flats-group-campground.json'),'utf8'));
    await openCampground(page,origin,camp,false);
    const hiking = page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true,includeHidden:true});
    assert.equal(await hiking.isChecked(),false);
    await toggle('Near OHV use');
    await page.waitForFunction(()=>KampTrailOHV.getStatus().results.length===4 && !KampTrailOHV.getStatus().loading,undefined,{timeout:90000});
    const ohvDetails = page.locator('.kt-ohv-control details');
    if(await ohvDetails.evaluate(e=>e.open)) await ohvDetails.locator('summary').click();
    await toggle('Hiking trails near campground');
    await page.waitForFunction(()=>KampTrailTrails.getStatus().count>0 && !KampTrailTrails.getStatus().loading,undefined,{timeout:90000});
    const hikingState = await page.evaluate(()=>KampTrailTrails.getStatus());
    const trailPanel = page.locator('.kt-trails-control');
    if(!await trailPanel.locator('details').evaluate(e=>e.open)) await trailPanel.locator('details > summary').click();
    await trailPanel.locator('.kt-trail-list button').first().click();
    const trailPopup = page.locator('.kt-trail-popup');
    await trailPopup.waitFor();
    const trailText = await trailPopup.innerText();
    assert.match(trailText,/Difficulty:\s*Not rated/);
    assert.match(await page.locator('.leaflet-control-attribution').innerText(),/U\.S\. Geological Survey/);
    const trailRecord = await trailPopup.getByRole('link',{name:'USGS source record'}).getAttribute('href');
    assert.match(trailRecord,/^https:\/\/partnerships\.nationalmap\.gov\//);
    const trailName = await trailPopup.locator('h1,h2,h3,strong').first().innerText();
    report.hiking = {campground:camp.name,segments:hikingState.count,radius:hikingState.radius,trailName,trailText,record:trailRecord,ohvEnabled:await page.evaluate(()=>KampTrailOHV.getStatus().enabled)};
    assert.ok(report.hiking.ohvEnabled);
    await screenshot(page,'published-hiking.png');
    await page.locator('.leaflet-popup').filter({has:trailPopup}).getByRole('button',{name:'Close popup',exact:true}).click();
    await trailPopup.waitFor({state:'hidden'});
    if(await trailPanel.locator('details').evaluate(e=>e.open)) await trailPanel.locator('details > summary').click();
    const site={id:'indot:0db7d09b-31eb-439c-b8bc-f6322669b016',name:'Greenfield Rest Area Westbound',lat:39.826439,lng:-85.701562};
    await page.evaluate(site=>map.setView([site.lat,site.lng],13,{animate:false}),site);
    await toggle('Official rest areas');
    await page.waitForFunction(id=>{
      let found=false; map.eachLayer(marker=>{if(marker.ktRestAreaId===id && marker.getElement()?.isConnected)found=true;}); return found;
    },site.id,{timeout:90000});
    const count=await page.locator('.kt-rest-control').getByRole('status').innerText();
    await page.getByTitle(site.name,{exact:true}).click();
    const rest=page.locator('.kt-rest-popup[data-rest-area-id="'+site.id+'"]');
    await rest.waitFor();
    const restText=await rest.innerText();
    assert.ok(restText.includes(site.name));
    assert.ok(restText.includes('Indiana'));
    report.restArea={...site,count,heading:site.name,popup:restText,facilityLink:await rest.getByRole('link',{name:/Facility page checked/}).getAttribute('href')};
    await screenshot(page,'published-rest-area.png');
  } finally {await context.close();}
}

async function main() {
  await fs.mkdir(out, {recursive: true});
  const commit = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: root, encoding: 'utf8'}).trim();
  const report = {commit, startedAt: new Date().toISOString(), appOrigin: origin, transport: 'Native browser CORS requests to official sources', trials: []};
  let server, browser;
  try {
    if (origin === 'https://kamptrail.com') {
      const release = await fetch(origin + '/release.json?verify=' + Date.now(), {cache:'no-store'});
      assert.equal(release.status, 200);
      report.release = await release.json();
      assert.equal(report.release.source_commit, commit, 'Production release SHA does not match checked out merge.');
    } else {
      server = await serveLocal();
    }
    browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM_PATH || undefined});
    report.browser = browser.version();
    for (const pin of pins) {
      const camp = JSON.parse(await fs.readFile(path.join(root, 'tests/fixtures/trails', pin.file), 'utf8'));
      if (pin.expectation === 'positive') report.baseCommit = await captureBaseline(browser, camp);
      for (const viewport of viewports) report.trials.push(await runCase(browser, pin, camp, viewport));
    }

    await checkOtherLayers(browser, report);
  } catch (error) { report.error = error.stack; }
  finally {
    await browser?.close();
    server?.kill();
    report.finishedAt = new Date().toISOString();
    report.passed = !report.error && !!report.hiking && !!report.restArea && report.trials.length === pins.length * viewports.length && report.trials.every(row => row.passed);
    await fs.writeFile(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log('OHV browser evidence: ' + out);
  console.log('PRODUCTION_EVIDENCE', JSON.stringify({passed:report.passed,release:report.release,trials:report.trials.map(t=>({name:t.campground.name,width:t.viewport.width,requestsBefore:t.requestsBeforeEnable,defaultTwo:t.summary,five:t.fiveMiles?.summary,sources:t.sources?.map(s=>[s.source,s.credit,s.checkedAt.slice(0,10)]),error:t.error})),hiking:report.hiking,rest:report.restArea,error:report.error}));
  assert.ok(report.passed, report.error || 'See trial results and screenshots for failed checks.');
}

main().catch(error => { console.error(error.stack); process.exitCode = 1; });
