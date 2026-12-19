// PR #259 P0-1 evidence: a browser that ran the previous preview (KT_OLD_PACKAGE, a release build of b369deb, the
// engine without closed-base handling) with a saved summer plan and saved drive times opens the new release build
// (dist/kamptrail) in winter. Opt-in: KT_OLD_PACKAGE=/path/to/old/dist/kamptrail npx playwright test upgrade-preview
// Both routing endpoints are intercepted; nothing reaches a live router.
const {test, expect} = require('@playwright/test');
const {cacheName, shellDigest} = require('../../scripts/release-stamps');
const http = require('node:http'), fs = require('node:fs/promises'), path = require('node:path');
const OLD = process.env.KT_OLD_PACKAGE, NEW = process.env.KT_NEW_PACKAGE || path.resolve(__dirname, '../../dist/kamptrail');
const FALLEN = 'ridb:232769', NEVADA = 'ridb:232768';
const types = {'.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp'};
test.skip(!OLD, 'set KT_OLD_PACKAGE to a release build of the previous preview');

test('previous preview with saved summer times, then the new release in winter: ten closed-base cells, nothing sent', async ({page, context}) => {
  test.setTimeout(300000);
  // A previous preview can also have a valid kt-v122 digest. Only the new build proves takeover.
  const worker = await fs.readFile(path.join(NEW, 'service-worker.js'), 'utf8');
  const targetShell = `${cacheName(worker)}-${shellDigest(worker)}`;
  expect(targetShell).toMatch(/^kt-v122-[0-9a-f]{12}$/);
  let dir = OLD;
  const server = http.createServer(async (req, res) => {
    try { const p = new URL(req.url, 'http://x').pathname, file = path.join(dir, p.endsWith('/') ? p + 'index.html' : p);
      const body = await fs.readFile(file); res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream'); res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/`;
  const drive = [], route = [];
  await context.route(/^https:\/\//, r => r.abort());
  await context.route('**/api/route.php', r => { route.push(r.request().url()); return r.fulfill({status: 500, body: '{}'}); });
  await context.route('**/api/drive-times.php', r => { const b = JSON.parse(r.request().postData()); drive.push(b);
    return r.fulfill({contentType: 'application/json', body: JSON.stringify({ok: true, origin_gap_m: 10, calculated_at: new Date().toISOString(), results: b.destinations.map((d, i) => ({duration: 660 + i * 300, distance: 10000 + i * 3000, destination_gap_m: 15}))})}); });
  const d = page.locator('#kt-stay');
  try {
    // Previous preview, 15 July 2027: plan, drive times saved by the old engine, plan saved.
    await page.clock.setFixedTime(new Date('2027-07-15T19:00:00Z'));
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    await page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, {once: true})); });
    await page.locator('#kt-stay-open').click();
    await expect(d.locator(`[data-camp="${FALLEN}"]`)).toBeVisible({timeout: 90000});
    await d.locator('#kt-stay-rig-length').fill('35'); await d.locator('#kt-stay-rig-length').dispatchEvent('change');
    await d.locator('#kt-stay-day-length').fill('17');
    await d.locator(`[data-camp="${FALLEN}"] [data-act="primary"]`).click();
    await d.locator(`[data-camp="${NEVADA}"] [data-act="backup"]`).click();
    for (const box of await d.locator('#kt-stay-hikes input').all()) await box.check();
    await expect(d.locator('.kt-stay-cell[data-status="drive"]').last()).toContainText('min', {timeout: 30000});
    await d.locator('[data-act="save"]').click();
    const oldShell = await page.evaluate(async () => (await caches.keys()).filter(k => /:kt-v\d+/.test(k)));
    console.log('previous preview: shell', oldShell.join(), '| drive-time batches', drive.length);
    expect(oldShell).toHaveLength(1);
    expect(oldShell[0].split(':').pop()).not.toBe(targetShell);
    expect(drive.length).toBeGreaterThan(0);

    // New release, 15 January 2027. The planner is opened at once, while the previous worker still controls the page.
    dir = NEW; const before = drive.length;
    await page.clock.setFixedTime(new Date('2027-01-15T19:00:00Z'));
    await page.goto(url, {waitUntil: 'domcontentloaded'});
    const scripts = await page.evaluate(() => [...document.scripts].map(s => s.getAttribute('src') || s.dataset.src).filter(s => /plan-stay|excursions|app\.bundle/.test(s || '')));
    console.log('new page requests', scripts.join(', '));
    await page.locator('#kt-stay-open').click();
    await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10, {timeout: 90000});
    await page.waitForTimeout(3000);
    await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10);
    await expect(d.locator('#kt-stay-compare')).not.toContainText('min ·');
    // The new worker takes over and the previous shell is removed; the page may reload itself once.
    await expect.poll(async () => { try { return await page.evaluate(async () => (await caches.keys()).filter(k => /:kt-v\d+/.test(k)).map(k => k.split(':').pop())); } catch { return null; } }, {timeout: 120000})
      .toEqual([targetShell]);
    console.log('upgraded preview: shell', targetShell);
    for (const step of ['reload', 'offline']) {
      if (step === 'offline') await context.setOffline(true);
      await page.reload({waitUntil: 'domcontentloaded'});
      await page.locator('#kt-stay-open').click();
      await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10, {timeout: 90000});
      await expect(d.locator('#kt-stay-compare')).not.toContainText('min ·');
    }
    await context.setOffline(false);
    console.log('after upgrade: drive-time batches', drive.length - before, '| route.php', route.length);
    expect(drive.length - before).toBe(0);
    expect(route.length).toBe(0);
  } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
});
