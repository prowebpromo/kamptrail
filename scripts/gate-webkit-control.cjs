'use strict';
// Separate the WebKit offline switch from a real loss of the loopback origin.
const http = require('node:http');
const fs = require('node:fs');
const {webkit, devices} = require('@playwright/test');

// The origin never returns the cached marker, even during recovery.
const worker = `
self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open('control');
  await cache.put('/', new Response('<body>worker-only</body>', {
    headers:{'Content-Type':'text/html','Cache-Control':'no-store'}
  }));
  await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(caches.match('/'));
});`;

async function probe(browser, mode) {
  const server = http.createServer((req,res) => {
    const sw = req.url === '/sw.js';
    res.writeHead(200, {'Content-Type':sw ? 'application/javascript' : 'text/html','Cache-Control':'no-store'});
    res.end(sw ? worker : '<body>origin-only</body>');
  });
  const start = port => new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(port,'127.0.0.1', () => { server.off('error',reject); resolve(); });
  });
  const stop = () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  const result = {mode, diagnostics:[]};
  const ctx = await browser.newContext({...devices['iPhone 14']});
  let step = 'setup';
  try {
    await start(0);
    const port = server.address().port;
    const origin = 'http://127.0.0.1:' + port + '/';
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('requestfailed', r => result.diagnostics.push([step,'request',r.url(),r.failure()?.errorText]));
    page.on('console', m => {
      if (m.type() === 'error') result.diagnostics.push([step,'console',m.text(),m.location().url]);
    });
    page.on('pageerror', e => result.diagnostics.push([step,'page',e.message]));
    const state = () => page.evaluate(async () => ({
      online:navigator.onLine, body:document.body.innerText,
      controller:navigator.serviceWorker.controller?.state || null,
      cached:!!await caches.match('/')
    }));
    await page.goto(origin);
    await page.evaluate(() => navigator.serviceWorker.register('/sw.js').then(() => true));
    await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
    for (step of ['baseline','disconnected','recovery']) {
      if (step === 'disconnected') {
        if (mode === 'setOffline') await ctx.setOffline(true);
        else await stop();
        result.beforeReload = await state();
      }
      if (step === 'recovery') {
        if (mode === 'setOffline') await ctx.setOffline(false);
        else await start(port);
      }
      try {
        if (step === 'recovery') await page.goto(origin);
        else await page.reload({waitUntil:'domcontentloaded'});
        const after = await state();
        result[step] = {...after, served:after.body === 'worker-only'};
      } catch (e) { result[step] = {served:false, error:e.message}; }
    }
  } catch (e) { result.setupError = step + ': ' + e.message; }
  finally {
    await ctx.close();
    if (server.listening) await stop();
  }
  return result;
}

(async () => {
  const browser = await webkit.launch();
  try {
    const report = {webkit:browser.version(), device:'iPhone 14', cases:[]};
    for (const mode of ['setOffline','stopOrigin']) report.cases.push(await probe(browser,mode));
    fs.mkdirSync('gate-evidence',{recursive:true});
    fs.writeFileSync('gate-evidence/control.json',JSON.stringify(report,null,2));
    console.log('WebKit control', JSON.stringify(report));
    // A failed offline switch is an observation. Failed controls are inconclusive.
    if (report.cases.some(c => c.setupError || !c.baseline?.served || !c.recovery?.served))
      console.warn('Inconclusive WebKit control: check setup, baseline and recovery.');
  } finally { await browser.close(); }
})();
