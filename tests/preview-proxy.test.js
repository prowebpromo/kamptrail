'use strict';
// Preview PHP (docs/preview/PREVIEW.md): routing forwarded to production with an identical response contract,
// nothing sensitive forwarded, no provider call, and no access to the production configuration.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const {spawn, spawnSync, execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const {assembleApi} = require('../scripts/preview/build-preview.js');

const capable = spawnSync('php', ['-r', 'exit(extension_loaded("pdo_sqlite")?0:1);']).status === 0;
if (process.env.KT_REQUIRE_PHP === '1' && !capable) throw new Error('Preview proxy tests require PHP PDO SQLite.');

// Hostinger layout: /home/<account>/domains/<domain>/{public_html,private}.
function layout() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-preview-php-'));
  const preview = path.join(home, 'domains', 'preview.kamptrail.com'), site = path.join(preview, 'public_html');
  const production = path.join(home, 'domains', 'kamptrail.com', 'private');
  fs.mkdirSync(site, {recursive: true}); fs.mkdirSync(path.join(preview, 'private'), {recursive: true}); fs.mkdirSync(production, {recursive: true});
  // The parallel release build rotates these shards. Preview never ships them.
  const generated = path.join(root, 'api', '_data', 'permissions');
  fs.cpSync(path.join(root, 'api'), path.join(site, 'api'), {recursive: true, filter: src => src !== generated});
  assert.equal(fs.existsSync(path.join(site, 'api/_data/permissions')), false);
  assembleApi(site);
  fs.writeFileSync(path.join(site, 'release.json'), JSON.stringify({preview: true, source_commit: 'a'.repeat(40), pr: 7, version: '2.62.1'}));
  const config = path.join(production, 'kamptrail-config.php');
  fs.writeFileSync(config, `<?php return ['db'=>['dsn'=>${JSON.stringify('sqlite:' + path.join(production, 'live.sqlite'))},'user'=>'root','pass'=>'test-only'],'ip_salt'=>'production-secret'];`, {mode: 0o600});
  return {home, preview, site, config, productionDir: path.dirname(production)};
}

function serve(port, docroot, env, ini = []) {
  const proc = spawn('php', [...ini.flatMap(v => ['-d', v]), '-S', `127.0.0.1:${port}`, '-t', docroot], {env: {...process.env, ...env}, stdio: 'ignore'});
  return {proc, base: `http://127.0.0.1:${port}`};
}
async function up(base, probe = '/api/health.php') {
  for (let i = 0; i < 80; i++) { try { await fetch(base + probe); return; } catch { await new Promise(r => setTimeout(r, 100)); } }
  throw new Error('PHP server did not start: ' + base);
}
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));

test('preview routing forwards to production and returns exactly what production returns', {skip: !capable}, async () => {
  const L = layout();
  let mode = 'ok'; const provider = [];
  const osrm = http.createServer((req, res) => {
    provider.push(req.url); res.setHeader('Content-Type', 'application/json');
    if (mode === 'bad') return res.end('{');
    if (mode === 'none') return res.end(JSON.stringify({code: 'NoRoute'}));
    if (req.url.startsWith('/table/')) {
      if (mode === 'notable') { res.statusCode = 400; return res.end(JSON.stringify({code: 'NotImplemented'})); }
      const n = req.url.split('?')[0].split('/').pop().split(';').length, wp = d => ({location: [0, 0], name: '', distance: d});
      return res.end(JSON.stringify({code: 'Ok', durations: [[0, ...Array(n - 1).fill(600)]], distances: [[0, ...Array(n - 1).fill(9000)]], sources: [wp(5)], destinations: [wp(5), ...Array(n - 1).fill(wp(20))]}));
    }
    res.end(JSON.stringify({code: 'Ok', routes: [{geometry: {type: 'LineString', coordinates: [[-105, 40], [-104.5, 40.5], [-104, 41]]}, distance: 200000, duration: 7200,
      legs: [{distance: 200000, duration: 7200, annotation: {distance: [1, 2]}}]}], waypoints: [{distance: 3}, {distance: 4}]}));
  });
  const osrmPort = await listen(osrm);
  const prodDsn = 'sqlite:' + path.join(L.home, 'prod.sqlite'), prodConfig = path.join(L.home, 'prod-config.php');
  fs.writeFileSync(prodConfig, `<?php return ['db'=>['dsn'=>${JSON.stringify(prodDsn)}],'ip_salt'=>'test-only'];`, {mode: 0o600});
  const sql = s => execFileSync('php', ['-r', `$p=new PDO(${JSON.stringify(prodDsn)});${s}`], {encoding: 'utf8'});
  const prod = serve(18941, root, {KAMPTRAIL_CONFIG: prodConfig, KAMPTRAIL_TEST_ROUTER: `http://127.0.0.1:${osrmPort}/`});
  // The preview server is handed the production configuration path. It must ignore it.
  const prev = serve(18942, L.site, {KAMPTRAIL_CONFIG: prodConfig, KAMPTRAIL_PREVIEW_TEST_UPSTREAM: `${prod.base}/api/`, KAMPTRAIL_TEST_ROUTER: `http://127.0.0.1:${osrmPort}/`});
  const reset = () => sql("$p->exec('UPDATE routing_state SET last_started_ms=0');");
  const call = (base, file, {method = 'POST', body, origin} = {}) => fetch(`${base}/api/${file}`, {method, headers: {'Content-Type': 'application/json', ...(origin ? {Origin: origin} : {})}, body: method === 'POST' ? body : undefined});
  const norm = async r => { const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; } if (j?.route) delete j.route.calculated_at; if (j && typeof j === 'object') delete j.calculated_at; return {status: r.status, retry: r.headers.get('retry-after'), type: r.headers.get('content-type'), body: j}; };
  const same = async (file, opts, label, migrated = true) => {
    if (migrated) reset();
    const direct = await norm(await call(prod.base, file, opts));
    if (migrated) reset();
    const viaPreview = await norm(await call(prev.base, file, opts));
    assert.deepEqual(viaPreview, direct, label);
    return direct;
  };
  try {
    await up(prod.base); await up(prev.base);
    const route = JSON.stringify({points: [[-105, 40], [-104, 41]]}), table = JSON.stringify({origin: [-106.9, 38.5], destinations: [[-107, 38.6], [-107.1, 38.7]]});
    // Production without its routing tables says so, and the preview passes that through.
    assert.equal((await same('route.php', {body: route}, 'not migrated', false)).status, 503);
    sql(`require ${JSON.stringify(path.join(root, 'api/_lib/bootstrap.php'))};kt_migrate($p);`);
    const before = provider.length;
    assert.equal((await same('route.php', {method: 'GET'}, 'method')).status, 405);
    assert.equal((await same('route.php', {body: route, origin: 'https://wrong.example'}, 'origin')).status, 403);
    assert.equal((await same('drive-times.php', {body: table, origin: 'https://wrong.example'}, 'origin')).status, 403);
    assert.equal((await same('route.php', {body: '{'}, 'invalid json')).status, 400);
    assert.equal((await same('route.php', {body: JSON.stringify({points: [[0, 0]]})}, 'too few stops')).status, 422);
    assert.equal((await same('drive-times.php', {body: JSON.stringify({origin: [-106.9, 38.5], destinations: [[-107, 38.6]], direction: 'sideways'})}, 'direction')).status, 422);
    assert.equal(provider.length, before, 'invalid requests never reach the provider');
    const ok = await same('route.php', {body: route}, 'route');
    assert.equal(ok.status, 200); assert.equal(ok.body.route.distance, 200000); assert.deepEqual(ok.body.route.waypoint_gaps_m, [3, 4]);
    const times = await same('drive-times.php', {body: table}, 'drive times');
    assert.equal(times.status, 200); assert.equal(times.body.results.length, 2);
    for (const [m, status] of [['none', 422], ['bad', 502]]) { mode = m; assert.equal((await same('route.php', {body: route}, m)).status, status); }
    mode = 'notable'; assert.equal((await same('drive-times.php', {body: table}, 'no table service')).status, 501);
    mode = 'ok';
    // One limiter for both: a preview request right after a production request is refused by production's spacing.
    reset();
    assert.equal((await call(prod.base, 'route.php', {body: route})).status, 200);
    const busy = await norm(await call(prev.base, 'route.php', {body: route}));
    assert.equal(busy.status, 429); assert.equal(busy.retry, '2'); assert.match(busy.body.message, /busy/);
    const calls = provider.length;
    reset(); await call(prev.base, 'route.php', {body: route});
    assert.equal(provider.length, calls + 1, 'one provider request, made by production');
  } finally { prod.proc.kill(); prev.proc.kill(); await new Promise(r => osrm.close(r)); fs.rmSync(L.home, {recursive: true, force: true}); }
});

test('the proxy forwards only the request fields, never credentials, and fails closed on odd upstream answers', {skip: !capable}, async () => {
  const L = layout();
  let mode = 'ok'; const seen = [];
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      seen.push({method: req.method, url: req.url, headers: req.headers, body});
      if (mode === 'redirect') { res.statusCode = 302; res.setHeader('Location', '/api/elsewhere.php'); return res.end(); }
      if (mode === 'html') { res.setHeader('Content-Type', 'text/html'); return res.end('<html>'); }
      res.setHeader('Content-Type', 'application/json');
      if (mode === 'error') { res.statusCode = 500; return res.end('{"ok":false}'); }
      if (mode === 'shape') return res.end('{"route":1}');
      if (mode === 'busy') { res.statusCode = 429; res.setHeader('Retry-After', '2'); return res.end('{"ok":false,"message":"busy"}'); }
      res.end('{"ok":true,"route":{"distance":1}}');
    });
  });
  const port = await listen(upstream);
  const prev = serve(18943, L.site, {KAMPTRAIL_PREVIEW_TEST_UPSTREAM: `http://127.0.0.1:${port}/api/`});
  const post = (file, body) => fetch(`${prev.base}/api/${file}`, {method: 'POST', headers: {'Content-Type': 'application/json', Authorization: 'Basic cHJldmlldzpzZWNyZXQ=', Cookie: 'kt_mod=abc', Origin: prev.base}, body: JSON.stringify(body)});
  try {
    await up(prev.base);
    let r = await post('route.php', {points: [[1, 2], [3, 4]], secret: 'x', owner_token: 'y'});
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), {ok: true, route: {distance: 1}});
    const first = seen[0];
    assert.equal(first.method, 'POST'); assert.equal(first.url, '/api/route.php');
    assert.equal(first.body, '{"points":[[1,2],[3,4]]}');
    for (const h of ['authorization', 'cookie', 'origin', 'referer', 'x-forwarded-for']) assert.equal(first.headers[h], undefined, h);
    assert.match(first.headers['user-agent'], /KampTrail preview proxy/);
    await post('drive-times.php', {origin: [1, 2], destinations: [[3, 4]], direction: 'to', extra: true});
    assert.equal(seen[1].url, '/api/drive-times.php'); assert.equal(seen[1].body, '{"origin":[1,2],"destinations":[[3,4]],"direction":"to"}');
    for (const m of ['redirect', 'html', 'error', 'shape']) {
      mode = m; const count = seen.length;
      r = await post('route.php', {points: [[1, 2], [3, 4]]});
      assert.equal(r.status, 502, m); assert.match((await r.json()).message, /Road routing is unavailable/);
      assert.equal(seen.length, count + 1, `${m}: no redirect followed`);
    }
    mode = 'busy'; r = await post('route.php', {points: [[1, 2], [3, 4]]});
    assert.equal(r.status, 429); assert.equal(r.headers.get('retry-after'), '2');
    const before = seen.length;
    r = await fetch(`${prev.base}/api/route.php`, {method: 'POST', headers: {Origin: 'https://evil.example'}, body: '{}'});
    assert.equal(r.status, 403); assert.equal(seen.length, before, 'a foreign page cannot use the preview as a relay');
  } finally { prev.proc.kill(); await new Promise(r => upstream.close(r)); fs.rmSync(L.home, {recursive: true, force: true}); }
});

test('preview PHP cannot read the production configuration, and disabled endpoints answer 404', {skip: !capable}, async () => {
  const L = layout();
  // 1. The bootstrap ignores KAMPTRAIL_CONFIG and names only the preview folder's own file. No database.
  const probe = `require ${JSON.stringify(path.join(L.site, 'api/_lib/bootstrap.php'))};echo json_encode([kt_config_path(),kt_config(),kt_db()]);`;
  const [configPath, config, db] = JSON.parse(execFileSync('php', ['-r', probe], {env: {...process.env, KAMPTRAIL_CONFIG: L.config}, encoding: 'utf8'}));
  assert.equal(configPath, path.join(L.preview, 'private', 'kamptrail-preview-config.php'));
  assert.equal(config, null); assert.equal(db, null);
  // 2. With the preview open_basedir, PHP cannot open the production file at all, even by full path.
  const basedir = `open_basedir=${L.preview}/`;
  const blocked = execFileSync('php', ['-d', basedir, '-r', `var_export(@file_get_contents(${JSON.stringify(L.config)}));var_export(@is_dir(${JSON.stringify(L.productionDir)}));`], {encoding: 'utf8'});
  assert.equal(blocked, 'falsefalse');
  assert.match(execFileSync('php', ['-r', `echo @file_get_contents(${JSON.stringify(L.config)});`], {encoding: 'utf8'}), /production-secret/, 'control: readable without the setting');
  // 3. The live health check reports it: 503 without the setting, 200 with it.
  const open = serve(18944, L.site, {}), closed = serve(18945, L.site, {}, [basedir]);
  try {
    await up(open.base); await up(closed.base);
    let h = await fetch(`${open.base}/api/health.php`);
    assert.equal(h.status, 503);
    assert.deepEqual(await h.json(), {ok: false, preview: true, source_commit: 'a'.repeat(40), pr: 7, version: '2.62.1', database: 'none', routing: 'forwarded_to_production', open_basedir: 'missing', production_site_visible: true, config_path: 'preview'});
    h = await fetch(`${closed.base}/api/health.php`);
    assert.equal(h.status, 200);
    const body = await h.json();
    assert.equal(body.ok, true); assert.equal(body.open_basedir, 'set'); assert.equal(body.production_site_visible, false);
    assert.ok(!JSON.stringify(body).includes(L.home), 'no paths in the response');
    for (const file of ['submit.php', 'status.php?token=' + 'a'.repeat(32), 'admin.php', 'community.php', 'community-discovery.php', 'photo.php?id=1', 'permissions.php', 'clearance-reports.php?bbox=0,0,1,1', 'fcc-setup.php']) {
      for (const method of ['GET', 'POST']) {
        const r = await fetch(`${closed.base}/api/${file}`, {method, body: method === 'POST' ? '{}' : undefined});
        assert.equal(r.status, 404, `${method} ${file}`);
        assert.equal((await r.json()).error, 'preview_disabled');
      }
    }
  } finally { open.proc.kill(); closed.proc.kill(); fs.rmSync(L.home, {recursive: true, force: true}); }
});
