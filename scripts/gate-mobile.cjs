'use strict';
// Run against a locally served preview build. No credentials or upstream routing.
// KT_PREVIEW_DIR=dist/preview/site node scripts/gate-mobile.cjs
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const {chromium, webkit, devices, expect} = require('@playwright/test');
const root = path.resolve(process.env.KT_PREVIEW_DIR || 'dist/preview/site');
const out = path.resolve('gate-evidence');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const release = read('release.json'), evidence = read('data/hikes/hikes.json');
assert.equal(release.preview, true);
assert.equal(release.pr, 269);
const stay = require('../plan-stay.js');
const plan = stay.clean({region:'south-lake-tahoe', primary:'ridb:232769', backup:'ridb:232768',
  rig:{type:'fifth_wheel', lengthFt:35, hookups:[]}, day:{kind:'pickup', lengthFt:18, towing:false},
  hikes:Object.keys(evidence.hikes)});
assert.equal(plan.hikes.length, 5);
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const types = {'.html':'text/html', '.js':'application/javascript', '.css':'text/css',
  '.json':'application/json', '.geojson':'application/json', '.png':'image/png', '.svg':'image/svg+xml',
  '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.woff2':'font/woff2', '.ico':'image/x-icon'};
const routes = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = value => { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(value)); };
  try {
    if (url.pathname === '/api/drive-times.php') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const query = JSON.parse(body);
      routes.push(query);
      return json({ok:true, calculated_at:new Date().toISOString(), origin_gap_m:10,
        results:query.destinations.map(() => ({duration:900, distance:12000, destination_gap_m:10}))});
    }
    if (url.pathname === '/api/route.php') routes.push({unexpected:'single route'});
    if (url.pathname.startsWith('/api/')) return json({ok:false, enabled:false});
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep) || !types[path.extname(file)]) throw Error('Unsupported asset');
    const bytes = await fs.promises.readFile(file);
    res.setHeader('Content-Type', types[path.extname(file)]);
    res.end(bytes);
  } catch { res.writeHead(404); res.end(); }
});
const nav = {waitUntil:'domcontentloaded', timeout:45000};
async function isolate(context) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.fulfill({contentType:'image/png', body:pixel}));
}
async function copy(browser, origin) {
  const sender = await browser.newContext();
  try {
    await isolate(sender);
    const p = await sender.newPage();
    await p.goto(origin + '#' + stay.encode(plan), nav);
    await expect(p.locator('#kt-stay .kt-stay-cell')).toHaveCount(10, {timeout:60000});
    await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', {configurable:true,
      value:{writeText:async url => { window.copied = url; }}}));
    await p.locator('#kt-stay [data-act="copy"]').click();
    const url = await p.evaluate(() => window.copied);
    assert.equal(url, origin + '#' + stay.encode(plan));
    return url;
  } finally { await sender.close(); }
}
async function run(engine, device, id, origin, stopOrigin = false) {
  const dir = path.join(out, id);
  fs.mkdirSync(dir, {recursive:true});
  const report = {release, device, engine:engine.name(), generation:evidence.generation,
    date:new Date().toISOString(), fixtures:'Local preview, copied URL, simulated drive times, no external tiles or live APIs',
    stages:[], errors:[], failures:[]};
  let browser, context, page, video, current;
  const fail = e => report.failures.push({stage:current, reason:String(e.message || e).slice(0,1200)});
  try {
    browser = await engine.launch();
    report.version = browser.version();
    const link = await copy(browser, origin);
    routes.length = 0;
    const profile = devices[device];
    assert(profile, 'Missing device descriptor ' + device);
    context = await browser.newContext({...profile, locale:'en-US', timezoneId:'America/Los_Angeles',
      recordVideo:{dir, size:profile.viewport}});
    await isolate(context);
    page = await context.newPage();
    video = page.video();
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => report.errors.push([current, 'page', e.message]));
    page.on('console', m => { if (m.type() === 'error') report.errors.push([current, 'console', m.text(), m.location().url]); });
    const d = page.locator('#kt-stay'), vik = d.locator('[data-hike$="vikingsholm-trail"]');
    page.on('requestfailed', r => (report.requests ||= []).push([current,r.method(),r.url(),r.failure()?.errorText]));
    await context.tracing.start({screenshots:true, snapshots:true});
    async function verifyCache(item) {
      const snapshot = await page.evaluate(async () => {
        const docs = {};
        for (const path of ['data/hikes/hikes.json','data/campsites/destinations.json']) {
          const r = await caches.match('/'+path, {ignoreSearch:true});
          docs[path] = r?.ok ? await r.json() : null;
        }
        return docs;
      });
      for (const [path,value] of Object.entries(snapshot)) assert.deepEqual(value, read(path), 'Incomplete '+path);
      const h = snapshot['data/hikes/hikes.json'];
      item.hikes = plan.hikes.filter(id => h.hikes[id]);
      item.camps = [plan.primary,plan.backup].filter(id => h.campgrounds[id]?.schedule?.some(r=>r.evidence?.some(e=>e.retrieved)));
      assert.equal(item.camps.length,2);
      assert.equal(item.hikes.length,5);
      item.ledger = snapshot['data/campsites/destinations.json'].generation;
    }
    const shot = name => page.screenshot({path:path.join(dir, name+'.png'), scale:'css'});
    async function stage(name, check) {
      current = name;
      const item = {name};
      report.stages.push(item);
      const initial = report.failures.length;
      try { await check(item); } catch (e) { fail(e); }
      try {
        item.layout = await d.evaluate(dialog => {
          const widths = [document.documentElement, document.body, dialog].map(n => [n.scrollWidth,n.clientWidth]);
          const targets = [...dialog.querySelectorAll('button, select, input, a')].filter(el => el.getClientRects().length);
          const small = targets.flatMap(el => {
            const target = el.type === 'checkbox' ? el.closest('label') || el : el;
            const {width, height} = target.getBoundingClientRect();
            return width < 44 || height < 44 ? [[el.id || el.dataset.act || el.textContent.trim(),width,height]] : [];
          });
          return {widths, targets:targets.length, small};
        }, null, {timeout:2500});
        assert(item.layout.targets > 0);
        assert(item.layout.widths.every(([scroll, client]) => scroll <= client), 'Horizontal overflow');
        assert.deepEqual(item.layout.small, [], 'Touch target below 44 CSS px');
      } catch (e) { fail(e); }
      try { await shot(name); } catch (e) { fail(e); }
      item.passed = initial === report.failures.length && !report.errors.some(e => e[0] === name);
    }
    async function selections(item, expected = plan) {
      await expect(d.locator('.kt-stay-cell')).toHaveCount(10, {timeout:25000});
      item.plan = await page.evaluate(() => KampTrailStay.plan());
      assert.deepEqual(item.plan, expected);
      await expect(d.locator('.is-primary[data-camp="'+plan.primary+'"]')).toBeVisible();
      await expect(d.locator('.is-backup[data-camp="'+plan.backup+'"]')).toBeVisible();
      await expect(d.locator('#kt-stay-hikes input:checked')).toHaveCount(5);
      await expect(d.locator('[name="kt-stay-hookup"]:checked')).toHaveCount(0);
      await expect(d.locator('#kt-stay-rig-type')).toHaveValue('fifth_wheel');
      await expect(d.locator('#kt-stay-rig-length')).toHaveValue('35');
      await expect(d.locator('#kt-stay-day-kind')).toHaveValue('pickup');
      await expect(d.locator('#kt-stay-day-length')).toHaveValue(String(expected.day.lengthFt ?? ''));
      await expect(d.locator('#kt-stay-day-towing')).toBeChecked({checked:expected.day.towing});
    }
    await stage('01-link', async item => {
      await page.goto(link, nav);
      await selections(item);
      assert.equal(new URL(page.url()).hash, '');
      assert.equal(await page.evaluate(() => localStorage.getItem('kt_stay_v1')), null);
      await expect(d.locator('#kt-stay-origin')).toContainText(evidence.generation);
      await expect(d.locator('[data-status="base_closed"]')).toHaveCount(10);
      assert.equal(routes.length, 0);
      await shot('winter-selections');
      await vik.scrollIntoViewIfNeeded();
    });
    await stage('02-save', async item => {
      await d.locator('[data-act="save"]').tap();
      await expect(d.locator('#kt-stay-status')).toContainText('Plan saved');
      await verifyCache(item);
      await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, {timeout:45000});
      item.cached = await page.evaluate(async () => {
        const paths = ['/data/hikes/hikes.json','/data/campsites/destinations.json','/data/campsites/search-index.json','/data/campsites/ridb-sites.json'];
        return Promise.all(paths.map(async p => [p, !!(await caches.match(p, {ignoreSearch:true}))]));
      });
      assert(item.cached.every(([,cached])=>cached));
      item.controller = await page.evaluate(() => navigator.serviceWorker.controller.state);
      assert.equal(item.controller, 'activated');
    });
    await stage('03-offline', async item => {
      // WebKit request interception can affect offline navigations. Leave all requests
      // to the browser and the installed service worker through the offline phase.
      if (stopOrigin) {
        await new Promise(done => { server.close(done); server.closeAllConnections(); });
      } else {
        await context.unrouteAll({behavior:'wait'});
        await context.setOffline(true);
      }
      const response = await page.reload(nav);
      item.reload = {url:response.url(), status:response.status(), online:await page.evaluate(() => navigator.onLine)};
      assert.equal(response.status(),200);
      await verifyCache(item);
      await page.locator('#kt-stay-open').tap();
      assert.equal(item.reload.online, stopOrigin);
      if (stopOrigin) assert.equal(server.listening,false);
      await selections(item);
      await expect(d.locator('[data-status="base_closed"]')).toHaveCount(10);
      await expect(d.locator('[data-hike] h4')).toHaveCount(5);
      for (const id of plan.hikes) {
        const ref = evidence.hikes[id].distance.evidence[0];
        await expect(d.locator('[data-hike="'+id+'"] .kt-fine').filter({hasText:ref.retrieved}).first()).toBeVisible();
      }
      assert.equal(await page.evaluate(() => DataQuality.destinationGeneration()),item.ledger);
      // With the origin stopped, WebKit still reports online. Switch off only
      // after verifying restoration to exercise the offline weather warning.
      if (stopOrigin) await context.setOffline(true);
      const weather = d.locator('.is-primary .kt-stay-weather');
      await weather.locator('button').tap();
      await expect(weather).toContainText('Forecast and alerts UNKNOWN');
      assert.equal(routes.length, 0);
    });
    if (stopOrigin) await new Promise(done => server.listen(Number(new URL(origin).port),'127.0.0.1',done));
    else await isolate(context);
    await context.setOffline(false);
    await stage('04-summer', async item => {
      await page.goto(origin + '?plan-date=2027-07-15' + new URL(link).hash, nav);
      await selections(item, {...plan,tripDate:'2027-07-15'});
      await expect(d.locator('#kt-stay-trip-date')).toHaveValue('2027-07-15');
      await expect(d.locator('#kt-stay-date')).toContainText('2027-07-15');
      await expect(d.locator('[data-status="drive"]')).toHaveCount(9);
      await expect(d.locator('[data-status="walk"]')).toHaveCount(1);
      await expect(d.locator('[data-status="drive"]').last()).toContainText('min', {timeout:20000});
    });
    for (const [name, lengthFt, towing, status, warning] of [
      ['05-17ft',17,false,'within_limit','does not guarantee'],
      ['06-18ft',18,false,'within_limit','does not guarantee'],
      ['07-20ft',20,false,'exceeds','over the 18 ft length limit'],
      ['08-towing',17,true,'prohibited','Trailers are not allowed'],
      ['09-unknown',null,false,'unknown','Add your day vehicle length']
    ]) await stage(name, async item => {
      const tow = d.locator('#kt-stay-day-towing');
      if (await tow.isChecked() !== towing) await d.locator('label:has(#kt-stay-day-towing)').tap();
      await d.locator('#kt-stay-day-length').fill(String(lengthFt ?? ''));
      await selections(item, {...plan,tripDate:'2027-07-15',day:{kind:'pickup',lengthFt,towing}});
      for (const id of [plan.primary,plan.backup]) {
        const cell = vik.locator('[data-campground="'+id+'"]');
        await expect(cell).toHaveAttribute('data-status', towing || lengthFt > 18 ? 'blocked' : 'drive');
        await expect(cell.locator('.kt-stay-vehicle.kt-stay-'+status)).toContainText(warning);
      }
      await vik.locator('.kt-stay-vehicle').first().evaluate(el => el.scrollIntoView({block:'center'}));
      item.warning = await vik.locator('.kt-stay-vehicle').allTextContents();
    });
    report.routes = routes.slice();
  } catch (e) { fail(e); }
  finally {
    try { await context?.tracing.stop({path:path.join(dir,'trace.zip')}); } catch (e) {fail(e);}
    try { await context?.close(); if (video) { await video.saveAs(path.join(dir,'run.webm')); await video.delete(); } }
    catch (e) { fail(e); }
    await browser?.close();
    report.passed = !report.failures.length && !report.errors.length && report.stages.length === 9;
    if (!report.passed) process.exitCode = 1;
    fs.writeFileSync(path.join(dir,'report.json'), JSON.stringify(report,null,2));
    console.log(id, JSON.stringify(report.stages.map(s=>[s.name,s.passed,s.cached,s.layout?.widths])));
    console.log(id, report.passed, report.failures, report.errors.slice(0,50),report.requests?.slice(0,8));
  }
}
server.listen(0,'127.0.0.1', async () => {
  const origin = 'http://127.0.0.1:' + server.address().port + '/';
  try {
    await run(chromium, 'Pixel 7', 'pixel7', origin);
    await run(webkit, 'iPhone 14', 'iphone14', origin);
    await run(webkit, 'iPhone 14', 'iphone14-origin-down', origin, true);
  } finally { server.close(); }
});
