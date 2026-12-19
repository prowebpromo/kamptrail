'use strict';
// PR #259 retest P0-1. Candidates 0817ab3 and 4a669e3 shipped byte-identical workers (kt-v118), so browsers kept the
// older worker, and its cache-first, query-ignoring lookup kept serving the older plan-stay.js. These tests run the
// worker that is on the preview now (fixture: 4a669e3) and the current one against the same package.
const {test} = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs');
const SCOPE = 'https://example.test/kamptrail/', PREFIX = 'kamptrail:' + SCOPE + ':';
function run(source, stores, fetcher) {
  const handlers = {};
  const caches = {async open(name) { if (!stores.has(name)) stores.set(name, new Map()); const s = stores.get(name);
      return {async match(req, opts = {}) { const url = typeof req === 'string' ? new URL(req, SCOPE).href : req.url;
          if (s.has(url)) return s.get(url).clone();
          if (opts.ignoreSearch) for (const [k, v] of s) if (k.split('?')[0] === url.split('?')[0]) return v.clone();
          return undefined; },
        async put(req, res) { s.set(typeof req === 'string' ? new URL(req, SCOPE).href : req.url, res.clone()); },
        async delete(req) { return s.delete(typeof req === 'string' ? new URL(req, SCOPE).href : req.url); },
        async keys() { return [...s.keys()].map(url => ({url})); }, async add(req) { s.set(req.url, await fetcher(req)); }}; },
    async keys() { return [...stores.keys()]; }, async delete(name) { return stores.delete(name); }};
  const self = {registration: {scope: SCOPE}, location: {origin: 'https://example.test'}, addEventListener: (e, h) => { handlers[e] = h; }, skipWaiting: async () => {}, clients: {claim: async () => {}}};
  const ctx = {URL, Response, Request, AbortSignal, Date, setTimeout: (f) => setImmediate(f), caches, fetch: fetcher, self, console};
  vm.createContext(ctx); vm.runInContext(source, ctx);
  return handlers;
}
const get = async (h, url) => { let r; h.fetch({request: new Request(url), respondWith: p => { r = p; }, waitUntil() {}}); return r ? (await r).text() : null; };
const stamp = (src, digest) => src.replace("const SHELL_DIGEST = 'source';", `const SHELL_DIGEST = '${digest}';`);

test('the worker now on the preview serves its cached plan-stay.js for a same-version URL (the defect)', async () => {
  const stores = new Map(), old = run(fs.readFileSync('tests/fixtures/service-worker-4a669e3.js', 'utf8'), stores, async () => new Response('NEW ENGINE'));
  (await old.caches?.open?.(PREFIX + 'kt-v118')); // not exposed; seed through the store directly
  stores.set(PREFIX + 'kt-v118', new Map([[SCOPE + 'plan-stay.js', new Response('OLD ENGINE')]]));
  assert.equal(await get(old, SCOPE + 'plan-stay.js?v=2.63.0'), 'OLD ENGINE');
  // A content-addressed name cannot match the old entry, so even this worker fetches the current file.
  assert.equal(await get(old, SCOPE + 'plan-stay.d5620d1847.js?v=2.63.0'), 'NEW ENGINE');
});

test('the current worker: exact URL first, a changed query is fetched, offline falls back within its own shell only', async () => {
  let online = true;
  const stores = new Map(), src = stamp(fs.readFileSync('service-worker.js', 'utf8'), 'aaaaaaaaaaaa');
  const w = run(src, stores, async req => { if (!online) throw new Error('offline'); return new Response('NET ' + new URL(req.url).search); });
  stores.set(PREFIX + 'kt-v122-aaaaaaaaaaaa', new Map([[SCOPE + 'plan-stay.js?v=2.63.0', new Response('SHELL 2.63.0')]]));
  stores.set(PREFIX + 'kt-v122-bbbbbbbbbbbb', new Map([[SCOPE + 'plan-stay.js?v=9.9.9', new Response('OTHER GENERATION')]]));
  assert.equal(await get(w, SCOPE + 'plan-stay.js?v=2.63.0'), 'SHELL 2.63.0');
  assert.equal(await get(w, SCOPE + 'plan-stay.js?v=2.63.1'), 'NET ?v=2.63.1');
  online = false;
  assert.equal(await get(w, SCOPE + 'plan-stay.js?v=2.64.0'), 'SHELL 2.63.0', 'offline: the same path from this generation only');
});

test('a new asset generation retires the previous shell and keeps visited data, saved tiles and drive times', async () => {
  const stores = new Map();
  for (const name of ['kt-v118', 'kt-v118-aaaaaaaaaaaa', 'locales-v1', 'data-v1', 'tiles-v1', 'routes-v1']) stores.set(PREFIX + name, new Map());
  stores.set('kamptrail:' + SCOPE + ':drive-times-v1:osrm', new Map());
  const w = run(stamp(fs.readFileSync('service-worker.js', 'utf8'), 'cccccccccccc'), stores, async () => new Response('x'));
  let done; w.install({waitUntil: p => { done = p; }}); await done;
  w.activate({waitUntil: p => { done = p; }}); await done;
  const left = [...stores.keys()].map(k => k.replace(PREFIX, '').replace('kamptrail:' + SCOPE + ':', ''));
  for (const gone of ['kt-v118', 'kt-v118-aaaaaaaaaaaa', 'locales-v1']) assert.ok(!left.includes(gone), gone + ' retired');
  for (const kept of ['kt-v122-cccccccccccc', 'data-v1', 'tiles-v1', 'routes-v1', 'drive-times-v1:osrm']) assert.ok(left.includes(kept), kept + ' kept');
});

test('an interrupted upgrade leaves the previous generation in place, and the next attempt completes', async () => {
  const stores = new Map([[PREFIX + 'kt-v118-aaaaaaaaaaaa', new Map([[SCOPE + 'index.html', new Response('previous')]])]]);
  let fail = true;
  const src = stamp(fs.readFileSync('service-worker.js', 'utf8'), 'dddddddddddd');
  const w = run(src, stores, async req => { if (fail && req.url.endsWith('app.js')) throw new Error('network dropped'); return new Response('ok'); });
  let p; w.install({waitUntil: x => { p = x; }});
  await assert.rejects(p);
  assert.ok(stores.has(PREFIX + 'kt-v118-aaaaaaaaaaaa'), 'the working shell stays');
  assert.ok(!stores.has(PREFIX + 'kt-v122-dddddddddddd') || stores.get(PREFIX + 'kt-v122-dddddddddddd').size === 0, 'no half-built shell is kept');
  fail = false;
  const again = run(src, stores, async () => new Response('ok'));
  again.install({waitUntil: x => { p = x; }}); await p;
  assert.ok(stores.get(PREFIX + 'kt-v122-dddddddddddd').size > 50);
});
