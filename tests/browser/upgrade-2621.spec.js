// 2.62.1: visitors on the live kt-v116 worker (2.61.0 stamps, 2.62.0 code) move to kt-v117. An install that fails
// part way leaves the old shell whole and usable offline. The next attempt completes, removes kt-v116 and serves
// 2.62.1 offline. The old release is reproduced by serving this tree with its 2.62.1 and kt-v117 stamps rewritten.
const {test, expect} = require('@playwright/test');
const http = require('node:http'), fs = require('node:fs/promises'), path = require('node:path');
const root = path.resolve(__dirname, '../..');
const NEW = require('../../package.json').version;
const CACHE = require('node:fs').readFileSync(path.join(root, 'service-worker.js'), 'utf8').match(/const VERSION = '([^']+)'/)[1];
const DIGEST = require('node:fs').readFileSync(path.join(root, 'service-worker.js'), 'utf8').match(/const SHELL_DIGEST = '([^']+)'/)[1];
const types = {'.js': 'application/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json', '.geojson': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png'};

test('kt-v116 to the current worker: an interrupted install keeps the old shell offline, and the retry completes the upgrade', async ({page, context}) => {
  test.setTimeout(180000);
  let phase = 'old';
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      const file = path.join(root, pathname === '/' ? 'index.html' : pathname), ext = path.extname(file);
      if (phase === 'broken' && pathname === '/routes.js') { res.statusCode = 500; res.end(); return; }
      let body = await fs.readFile(file);
      if (phase === 'old' && ['.js', '.html'].includes(ext)) body = Buffer.from(body.toString('utf8').replaceAll(`'${CACHE}'`, `'kt-v116'`).replaceAll(NEW, '2.61.0').replace('`${PREFIX}${VERSION}-${SHELL_DIGEST}`', '`${PREFIX}${VERSION}`'));
      res.setHeader('Content-Type', types[ext] || 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store'); res.end(body);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}`;
  // The app reloads itself when a new worker takes control, so a probe can land mid-navigation and is retried.
  const settle = f => async () => { try { return await f(); } catch { return null; } };
  const shells = settle(() => page.evaluate(async () => (await caches.keys()).filter(k => /:kt-v\d+(?:-[0-9a-z]+)?$/.test(k)).map(k => k.split(':').pop()).sort()));
  const version = settle(() => page.evaluate(() => document.querySelector('meta[name="kamptrail-version"]')?.content));
  const controlled = () => page.evaluate(async () => { await navigator.serviceWorker.ready; if (!navigator.serviceWorker.controller) await new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, {once: true})); });
  try {
    await context.route(/^https:\/\//, r => r.abort());
    await page.goto(url + '/', {waitUntil: 'domcontentloaded'}); await controlled();
    await expect.poll(shells, {timeout: 60000}).toEqual(['kt-v116']);
    await expect.poll(version).toBe('2.61.0');

    // The new worker's install fails on one shell file. kt-v116 stays complete and in control.
    phase = 'broken';
    const failed = await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); try { await reg.update(); } catch {}
      const w = reg.installing; if (w) await new Promise(r => { const done = () => { if (['redundant', 'installed', 'activated'].includes(w.state)) r(); }; w.addEventListener('statechange', done); done(); });
      return {waiting: !!reg.waiting, active: reg.active?.scriptURL || null}; });
    expect(failed.waiting).toBe(false);
    await expect.poll(shells).toContain('kt-v116');
    await context.setOffline(true);
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect.poll(version).toBe('2.61.0');
    await page.waitForFunction(() => !!window.KampTrailMapLoader, null, {timeout: 30000});
    await context.setOffline(false);

    // The retry completes: kt-v117 takes over, kt-v116 is removed, and 2.62.1 opens offline.
    phase = 'new';
    await page.evaluate(async () => { const reg = await navigator.serviceWorker.getRegistration(); await reg.update(); });
    // 2.63.0: the shell cache also carries the asset generation ('source' in an unbuilt tree).
    await expect.poll(shells, {timeout: 90000}).toEqual([CACHE + '-' + DIGEST]);
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect.poll(version, {timeout: 30000}).toBe(NEW);
    await context.setOffline(true);
    await page.reload({waitUntil: 'domcontentloaded'});
    await expect.poll(version).toBe(NEW);
    expect(await page.evaluate(async () => { const r = await fetch('routes.js'); return (await r.text()).includes('driveTimes'); })).toBe(true);
    await context.setOffline(false);
  } finally { server.closeAllConnections(); await new Promise(r => server.close(r)); }
});
