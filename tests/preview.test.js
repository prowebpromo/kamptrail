'use strict';
// Isolated branch preview (docs/preview/PREVIEW.md): package transforms, artifact checks, stale-build rejection,
// PR-head revalidation, publication with history and rollback, and the trusted/untrusted workflow split.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const P = require('../scripts/preview/policy.js');
const {build, rewriteCachePrefix, patchBootstrap, injectHtml} = require('../scripts/preview/build-preview.js');
const {createManifest, verifyManifest} = require('../scripts/preview/manifest.js');
const {verifyArtifact} = require('../scripts/preview/verify-artifact.js');
const {renderSite} = require('../scripts/preview/render-site.js');
const {evaluate, artifactName} = require('../scripts/preview/revalidate.js');
const {publish} = require('../scripts/preview/publish-preview.js');

const SHA = 'a'.repeat(40), OTHER = 'b'.repeat(40), PR = 77, SITE_ROOT = '/home/u123456789/domains/preview.kamptrail.com';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kt-preview-test-'));
const write = (dir, rel, data) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), {recursive: true}); fs.writeFileSync(path.join(dir, rel), data); };
const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), 'utf8');

// A small production build: the real API folder, .htaccess, service worker and client cache code, plus pages.
function productionFixture(apiRoot = path.join(root, 'api')) {
  const dir = tmp();
  // Parallel release builds atomically replace permission shards. Never enter that generated directory.
  const permissions = path.join(apiRoot, '_data', 'permissions');
  fs.cpSync(apiRoot, path.join(dir, 'api'), {recursive: true, filter: src => src !== permissions});
  write(dir, 'api/_data/permissions/00.json', '{}');
  write(dir, '.htaccess', read(root, 'hosting.htaccess'));
  const page = title => `<!doctype html>\n<html lang="en">\n<head>\n<meta name="robots" content="index">\n<link rel="canonical" href="${P.PREVIEW_ORIGIN}">\n<link rel="manifest" href="manifest.json?v=2.62.1">\n<title>${title}</title></head>\n<body class="x">\n<p>${title}</p>\n</body>\n</html>\n`;
  write(dir, 'index.html', page('KampTrail'));
  write(dir, 'free-camping/utah.html', page('Utah'));
  write(dir, 'service-worker.js', read(root, 'service-worker.js'));
  for (const f of ['data-loader.js', 'routes.js', 'locale.js', 'offline-maps.js', 'clearances.js']) write(dir, f, read(root, f));
  write(dir, 'app.bundle.js', 'const a=()=>`kamptrail:${new URL("./",location.href).href}:mvum-v1`;addEventListener("kamptrail:dataupdated",()=>{});');
  write(dir, 'analytics.bundle.js', read(root, 'analytics-bootstrap.js'));
  for (const f of ['consent-analytics.js', 'consent-controls.js', 'analytics-bootstrap.js', 'analytics-settings.js']) write(dir, f, read(root, f));
  write(dir, 'googled752656373e8ed52.html', 'google-site-verification');
  write(dir, 'sitemap.xml', '<urlset/>');
  write(dir, 'robots.txt', read(root, 'robots.txt'));
  write(dir, 'data/campsites/index.json', '{}');
  return dir;
}

test('preview fixture isolates generated permission shards while copying sibling API files', t => {
  const api = tmp();
  t.after(() => fs.rmSync(api, {recursive: true, force: true}));
  write(api, '_data/permissions/ff.json', '{}');
  write(api, '_data/permissions/00.tmp', 'pending');
  write(api, '_lib/example.php', 'fixture');
  const dir = productionFixture(api);
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  assert.deepEqual(fs.readdirSync(path.join(dir, 'api/_data/permissions')), ['00.json']);
  assert.equal(read(dir, 'api/_lib/example.php'), 'fixture');
});

function builtPreview() {
  const out = tmp();
  const result = build({source: productionFixture(), out, sha: SHA, pr: PR, version: '2.62.1', builtAt: '2026-12-17T00:00:00Z'});
  return {out, site: result.site, manifest: result.manifest};
}
test('preview publisher rotates only replaced shell assets and preserves the outgoing generation', t => {
  const dir = tmp(), remote = path.join(dir, 'preview.git'), site = path.join(dir, 'site');
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  for (const file of ['.htaccess', '.user.ini']) write(site, file, 'rendered');
  const send = () => publish({remote, site, sha: SHA, pr: PR});
  const names = n => ['app.bundle.' + n.repeat(10) + '.js', 'app.' + n.repeat(10) + '.css'];
  const generation = n => {
    for (const file of fs.readdirSync(site)) if (/\.[a-f0-9]{10}\./.test(file)) fs.unlinkSync(path.join(site, file));
    write(site, 'release.json', JSON.stringify({preview: true, source_commit: SHA, pr: PR, built_at: n}));
    for (const file of names(n)) {
      write(site, file, n);
      write(site, file.replace(/\.[a-f0-9]{10}\./, '.'), n);
    }
    write(site, 'index.html', names(n).map(f => '<script src="' + f + '?v=2"></script>').join(''));
    write(site, 'service-worker.js', names(n).map(f => "'" + f + "?v=2'").join(','));
  };
  generation('a');
  const first = send();
  generation('b');
  write(site, names('a')[0], 'changed');
  assert.throws(send, /asset collision/);
  generation('b');
  write(site, 'app.css', 'different');
  assert.throws(send, /missing previous path/);
  generation('b');
  fs.appendFileSync(path.join(site, 'service-worker.js'), names('a')[1]);
  assert.throws(send, /missing previous path/);
  generation('b');
  send();
  assert.equal(send().unchanged, true);
  generation('c');
  const third = send();
  const files = git(remote, 'ls-tree', '--name-only', third.commit).split('\n');
  for (const f of names('a')) assert.ok(!files.includes(f));
  for (const f of [...names('b'), ...names('c')]) assert.ok(files.includes(f));
  const back = publish({remote, rollback: first.commit});
  assert.equal(git(remote, 'rev-parse', back.commit + '^{tree}'), git(remote, 'rev-parse', first.commit + '^{tree}'));
});

// A malicious build can always write a matching manifest. Policy checks must still catch the change.
const remanifest = out => fs.writeFileSync(path.join(out, 'preview-manifest.json'), JSON.stringify(createManifest(path.join(out, 'site'), {sha: SHA, pr: PR, version: '2.62.1'})));

test('preview package: banner, noindex, password block, analytics off, read-only API, preview cache namespace', () => {
  const {out, site} = builtPreview();
  assert.deepEqual(verifyArtifact(out, {sha: SHA, pr: PR}), []);
  const release = JSON.parse(read(site, 'release.json'));
  assert.deepEqual(release, {preview: true, source_commit: SHA, pr: PR, version: '2.62.1', built_at: '2026-12-17T00:00:00Z', cache: 'kt-v138', shell: 'source'});
  for (const page of ['index.html', 'free-camping/utah.html']) {
    const html = read(site, page);
    assert.match(html, /<div id="kt-preview-banner"[^>]*>Preview build, not the live app\. Version 2\.62\.1, commit aaaaaaa, PR #77\.<\/div>/);
    assert.equal((html.match(/<meta name="robots"/g) || []).length, 1);
    assert.ok(html.includes('<meta name="robots" content="noindex, nofollow">'));
    // Behind basic auth the manifest is fetched with credentials (Gemini task 8d).
    if (page === 'index.html') assert.match(html, /<link rel="manifest" crossorigin="use-credentials"/);
  }
  const htaccess = read(site, '.htaccess');
  assert.ok(htaccess.startsWith(P.HTACCESS_BLOCK));
  for (const line of ['AuthType Basic', `AuthUserFile "${P.SITE_ROOT_PLACEHOLDER}/private/.htpasswd"`, 'Require valid-user', 'Header always set X-Robots-Tag "noindex, nofollow"'])
    assert.ok(htaccess.includes(line + '\n'), line);
  assert.ok(htaccess.endsWith(read(root, 'hosting.htaccess')), 'production rules follow the preview block unchanged');
  assert.equal(read(site, '.user.ini'), P.USER_INI);
  assert.equal(read(site, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
  // Analytics: the stub only, and no Google tag anywhere.
  assert.equal(read(site, 'analytics.bundle.js'), P.ANALYTICS_STUB);
  for (const f of P.REMOVED_FILES) assert.equal(fs.existsSync(path.join(site, f)), false, f);
  for (const rel of P.walk(site)) for (const marker of ['G-VQE0H1DNKL', 'googletagmanager']) assert.ok(!read(site, rel).includes(marker), rel);
  // API: read endpoints and proxies only. Every write, moderation and database endpoint is the 404 stub.
  const api = P.walk(site).filter(f => f.startsWith('api/')).sort();
  assert.deepEqual(api, [...P.KEPT_API, ...Object.keys(P.PREVIEW_PHP), ...P.DISABLED_API].sort());
  for (const rel of P.DISABLED_API) assert.equal(read(site, rel), P.phpTemplate('disabled.php'), rel);
  for (const rel of ['api/_lib/routing.php', 'api/_lib/migrations.php', 'api/_lib/community.php', 'api/_lib/notifications.php', 'api/_data/permissions/00.json'])
    assert.equal(fs.existsSync(path.join(site, rel)), false, rel);
  for (const rel of api.filter(f => f.endsWith('.php'))) {
    const php = read(site, rel);
    assert.ok(!/routing\.openstreetmap\.de|mysql:/i.test(php), `${rel} calls no routing provider and names no database`);
    // The preview bootstrap keeps the shared migration helper, but kt_db() returns null, so it can never run.
    if (rel !== 'api/_lib/bootstrap.php') assert.ok(!/INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM/i.test(php), `${rel} writes no data`);
  }
  // Cache namespace: service worker and every client cache name use the preview prefix. Event names are unchanged.
  assert.ok(read(site, 'service-worker.js').includes('const PREFIX = `kamptrail-preview:${self.registration.scope}:`;'));
  for (const rel of P.walk(site).filter(f => /\.(?:js|html)$/.test(f))) assert.ok(!P.PRODUCTION_CACHE_PREFIX.test(read(site, rel)), rel);
  assert.ok(read(site, 'app.bundle.js').includes('`kamptrail-preview:${new URL("./",location.href).href}:mvum-v1`'));
  assert.ok(read(site, 'app.bundle.js').includes('"kamptrail:dataupdated"'));
  assert.ok(read(site, 'locale.js').includes("'kamptrail-preview:'+scope+':locales-v1'"));
});

test('preview bootstrap reads only the preview configuration path and has no database', () => {
  const boot = patchBootstrap(read(root, 'api/_lib/bootstrap.php'));
  assert.ok(boot.includes(P.BOOTSTRAP_CONFIG_PATH) && boot.includes(P.BOOTSTRAP_DB));
  assert.ok(!boot.includes('getenv') && !boot.includes('KAMPTRAIL_CONFIG') && !boot.includes("'/private/kamptrail-config.php'"));
  assert.ok(!/new PDO/.test(boot));
  assert.throws(() => patchBootstrap(boot.replace(P.BOOTSTRAP_CONFIG_PATH, '')), /expected one kt_config_path/);
});

test('a missing head or body tag stops the build', () => {
  assert.throws(() => injectHtml('<p>no page</p>', {source_commit: SHA, version: '1.0.0', pr: 1}), /<head> or <body>/);
});

test('every shipped client cache name moves to the preview namespace, and none writes another origin', () => {
  const files = require(path.join(root, 'scripts/map-modules.json')).concat(['service-worker.js', 'locale.js', 'services.js', 'offline-maps.js', 'data-loader.js', 'clearances.js']);
  let rewritten = 0;
  for (const file of [...new Set(files)]) {
    const text = read(root, file), out = rewriteCachePrefix(text);
    rewritten += (text.match(new RegExp(P.PRODUCTION_CACHE_PREFIX.source, 'g')) || []).length;
    assert.ok(!P.PRODUCTION_CACHE_PREFIX.test(out), file);
    // Production-origin storage: no shipped script names kamptrail.com inside a storage or cache write.
    for (const m of text.matchAll(/kamptrail\.com/g)) {
      const around = text.slice(Math.max(0, m.index - 160), m.index + 160);
      assert.ok(!/localStorage|sessionStorage|indexedDB|caches\.open|document\.cookie|postMessage/.test(around), `${file}: ${around}`);
    }
  }
  assert.ok(rewritten >= 10, `expected the client cache names to be found, got ${rewritten}`);
});

test('artifact manifest: any changed, added, missing or traversing file, or another commit, is rejected', () => {
  const {out, site, manifest} = builtPreview();
  const check = () => verifyArtifact(out, {sha: SHA, pr: PR});
  assert.deepEqual(check(), []);
  assert.match(verifyArtifact(out, {sha: OTHER, pr: PR}).join('\n'), /names a{40}, not the requested b{40}/);
  assert.match(verifyArtifact(out, {sha: SHA, pr: 78}).join('\n'), /PR 77, not 78/);
  fs.appendFileSync(path.join(site, 'index.html'), '<!-- changed -->');
  assert.match(check().join('\n'), /File changed after the build: index\.html/);
  fs.writeFileSync(path.join(out, 'preview-manifest.json'), JSON.stringify(manifest));
  write(site, 'extra.txt', 'x');
  assert.match(verifyManifest(site, manifest, {sha: SHA, pr: PR}).join('\n'), /File not in the manifest: extra\.txt/);
  const bad = {...manifest, entries: [...manifest.entries, {path: '../escape', sha256: 'a'.repeat(64), bytes: 1}]};
  assert.match(verifyManifest(site, bad, {sha: SHA, pr: PR}).join('\n'), /Unsafe manifest path/);
  assert.match(verifyManifest(site, {...manifest, tree_sha256: 'f'.repeat(64)}, {sha: SHA, pr: PR}).join('\n'), /digest does not match/);
  fs.symlinkSync('/etc/passwd', path.join(site, 'link'));
  assert.match(verifyManifest(site, manifest, {sha: SHA, pr: PR}).join('\n'), /Symbolic link/);
});

test('main rejects a pull request build that weakens the password, PHP isolation, API set, analytics or cache namespace', () => {
  const cases = [
    ['password block removed', s => write(s, '.htaccess', read(s, '.htaccess').replace('Require valid-user\n', '')), /does not start with the preview security block/],
    ['access granted later in the root file', s => fs.appendFileSync(path.join(s, '.htaccess'), 'Require all granted\n'), /grants access/],
    ['nested folder opens itself', s => write(s, 'data/.htaccess', 'Require all granted\n'), /data\/\.htaccess:1 grants access/],
    ['nested auth override', s => write(s, 'media/.htaccess', 'Satisfy Any\n'), /changes authentication/],
    ['other files run as PHP', s => write(s, 'media/.htaccess', 'AddHandler application/x-httpd-php .txt\n'), /changes handlers/],
    ['manifest fetched without credentials', s => write(s, 'index.html', read(s, 'index.html').replace(' crossorigin="use-credentials"', '')), /fetches the manifest without credentials/],
    ['open_basedir widened', s => write(s, '.user.ini', 'open_basedir = "/home/"\n'), /\.user\.ini is missing or not/],
    ['nested PHP settings', s => write(s, 'api/.user.ini', 'open_basedir = none\n'), /nested PHP settings/],
    ['extra PHP endpoint', s => write(s, 'api/peek.php', '<?php echo 1;'), /unexpected PHP file api\/peek\.php/],
    ['PHP outside api', s => write(s, 'media/x.phtml', '<?php echo 1;'), /unexpected PHP file media\/x\.phtml/],
    ['production router restored', s => write(s, 'api/route.php', read(root, 'api/route.php')), /api\/route\.php differs from main's preview template/],
    ['write endpoint restored', s => write(s, 'api/submit.php', read(root, 'api/submit.php')), /api\/submit\.php is not the disabled endpoint/],
    ['production bootstrap restored', s => write(s, 'api/_lib/bootstrap.php', read(root, 'api/_lib/bootstrap.php')), /not the preview bootstrap/],
    ['shell command in a kept endpoint', s => fs.appendFileSync(path.join(s, 'api/_lib/forecast.php'), "\nshell_exec('cat x');\n"), /runs shell commands/],
    ['production config named', s => fs.appendFileSync(path.join(s, 'api/_lib/environment.php'), "\n// ../../kamptrail.com/private/kamptrail-config.php\n"), /production configuration file/],
    ['analytics restored', s => write(s, 'analytics.bundle.js', read(root, 'analytics-bootstrap.js')), /analytics/],
    ['production cache namespace', s => fs.appendFileSync(path.join(s, 'routes.js'), '\nconst n=`kamptrail:${scope}:x`;\n'), /production cache namespace/],
    ['banner missing', s => write(s, 'index.html', read(s, 'index.html').replace(/<div id="kt-preview-banner"[^\n]*\n/, '')), /index\.html has no preview banner/],
    ['robots allowed', s => write(s, 'robots.txt', 'User-agent: *\nAllow: /\n'), /robots\.txt/],
    ['secret file shipped', s => write(s, 'kamptrail-config.php', '<?php return [];'), /forbidden file kamptrail-config\.php/],
    ['permission data shipped', s => write(s, 'api/_data/permissions/00.json', '{}'), /unexpected API file|permission data/],
  ];
  for (const [name, tamper, expected] of cases) {
    const {out, site} = builtPreview();
    tamper(site);
    remanifest(out);
    assert.match(verifyArtifact(out, {sha: SHA, pr: PR}).join('\n'), expected, name);
  }
});

test('site root rendering accepts only the preview website folder and leaves no placeholder', () => {
  const {site} = builtPreview();
  for (const bad of ['', '/home/u1/domains/kamptrail.com', '/home/u1/domains/preview.kamptrail.com/public_html', '/home/u1/domains/preview.kamptrail.com/../kamptrail.com', 'relative'])
    assert.throws(() => renderSite(site, bad), /PREVIEW_SITE_ROOT/, bad);
  renderSite(site, SITE_ROOT);
  const htaccess = read(site, '.htaccess');
  assert.ok(htaccess.includes(`AuthUserFile "${SITE_ROOT}/private/.htpasswd"`));
  assert.ok(htaccess.includes(`php_value open_basedir "${SITE_ROOT}/:/tmp/"`));
  assert.equal(read(site, '.user.ini'), `; KampTrail preview: PHP may read and write only inside the preview website folder.\nopen_basedir = "${SITE_ROOT}/:/tmp/"\n`);
  assert.ok(!htaccess.includes(P.SITE_ROOT_PLACEHOLDER));
  assert.throws(() => renderSite(site, SITE_ROOT), /placeholders/, 'rendering twice is refused');
});

// GitHub REST fixtures for revalidation.
function fixtures(over = {}) {
  const pull = {number: PR, state: 'open', merged: false, base: {ref: 'main'}, head: {sha: SHA, repo: {full_name: 'prowebpromo/kamptrail'}}};
  const runs = [
    {id: 10, path: '.github/workflows/test.yml', event: 'pull_request', head_sha: SHA, status: 'completed', conclusion: 'success'},
    {id: 11, path: '.github/workflows/preview-build.yml', event: 'pull_request', head_sha: SHA, status: 'completed', conclusion: 'success'}];
  const checkRuns = [{name: 'regression', status: 'completed', conclusion: 'success'}, {name: 'build-preview', status: 'completed', conclusion: 'success'},
    {name: 'docs', status: 'completed', conclusion: 'skipped'}];
  const artifacts = [{id: 500, name: artifactName(SHA), expired: false, digest: 'sha256:' + 'c'.repeat(64), workflow_run: {id: 11, head_sha: SHA}}];
  return {requested: {pr: PR, sha: SHA}, pull, runs, checkRuns, artifacts, ...over};
}

test('revalidation publishes only the open PR head with passing checks and its own build artifact', () => {
  const ok = evaluate(fixtures());
  assert.deepEqual(ok, {ok: true, reasons: [], buildRunId: 11, artifact: {id: 500, name: artifactName(SHA), digest: 'sha256:' + 'c'.repeat(64)}});
  const f = fixtures(), reject = (over, pattern) => { const r = evaluate({...fixtures(), ...over}); assert.equal(r.ok, false); assert.match(r.reasons.join('\n'), pattern); };
  reject({pull: {...f.pull, head: {...f.pull.head, sha: OTHER}}}, /Stale build: the pull request head is b{40}, not the requested a{40}/);
  reject({pull: {...f.pull, state: 'closed'}}, /is not open/);
  reject({pull: {...f.pull, merged: true}}, /is not open/);
  reject({pull: {...f.pull, base: {ref: 'release'}}}, /does not target main/);
  reject({pull: {...f.pull, head: {...f.pull.head, repo: {full_name: 'someone/kamptrail'}}}}, /fork/);
  reject({pull: {...f.pull, number: 1}}, /was not found/);
  reject({requested: {pr: PR, sha: 'abc'}}, /full commit id/);
  reject({runs: [f.runs[1]]}, /Test KampTrail has not run/);
  reject({runs: [f.runs[0], {...f.runs[1], status: 'in_progress', conclusion: null}]}, /Preview build is still running/);
  reject({runs: [...f.runs, {...f.runs[0], id: 12, conclusion: 'failure'}]}, /Test KampTrail concluded failure/);
  reject({runs: [{...f.runs[0], head_sha: OTHER}, f.runs[1]]}, /Test KampTrail has not run/);
  reject({runs: [{...f.runs[0], event: 'workflow_dispatch'}, f.runs[1]]}, /Test KampTrail has not run/);
  reject({checkRuns: [...f.checkRuns, {name: 'lhci', status: 'completed', conclusion: 'failure'}]}, /Check lhci concluded failure/);
  reject({checkRuns: [...f.checkRuns, {name: 'lhci', status: 'in_progress', conclusion: null}]}, /still in_progress/);
  reject({checkRuns: f.checkRuns.filter(c => c.name !== 'regression')}, /regression check has not passed/);
  reject({artifacts: []}, /Expected one artifact/);
  reject({artifacts: [{...f.artifacts[0], expired: true}]}, /expired/);
  reject({artifacts: [{...f.artifacts[0], workflow_run: {id: 99, head_sha: SHA}}]}, /does not belong to the validated build run/);
  reject({artifacts: [{...f.artifacts[0], name: artifactName(OTHER)}]}, /Expected one artifact/);
  // Second check, immediately before the push: the artifact must be the one validated first.
  reject({expectArtifactId: 499}, /Different artifact: 500 is not the validated 499/);
  assert.equal(evaluate({...fixtures(), expectArtifactId: 500}).ok, true);
});

const IDENT = {GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.invalid'};
function git(cwd, ...args) { return execFileSync('git', args, {cwd, env: {...process.env, ...IDENT}, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim(); }

test('publication keeps history, refuses unrendered or mismatched sites, and rolls back to earlier releases only', () => {
  const remote = path.join(tmp(), 'kamptrail-preview.git');
  execFileSync('git', ['init', '--quiet', '--bare', remote]);
  const boot = publish({remote, bootstrap: true, siteRoot: SITE_ROOT});
  assert.equal(boot.parent, null);
  assert.throws(() => publish({remote, bootstrap: true, siteRoot: SITE_ROOT}), /already exists/);
  const placeholder = JSON.parse(git(remote, 'show', 'hostinger-preview:release.json'));
  assert.deepEqual(placeholder, {preview: true, placeholder: true});
  assert.ok(git(remote, 'show', 'hostinger-preview:.htaccess').includes(`AuthUserFile "${SITE_ROOT}/private/.htpasswd"`));

  const {site} = builtPreview();
  assert.throws(() => publish({remote, site, sha: SHA, pr: PR}), /was not rendered/);
  renderSite(site, SITE_ROOT);
  assert.throws(() => publish({remote, site, sha: OTHER, pr: PR}), /does not name the requested commit/);
  const dry = publish({remote, site, sha: SHA, pr: PR, dryRun: true});
  assert.match(dry.log[0], /Dry run/);
  assert.equal(git(remote, 'rev-parse', 'hostinger-preview'), boot.commit, 'a dry run pushes nothing');
  const first = publish({remote, site, sha: SHA, pr: PR});
  assert.equal(git(remote, 'rev-parse', 'hostinger-preview^'), boot.commit, 'the previous release is the parent');
  assert.equal(publish({remote, site, sha: SHA, pr: PR}).unchanged, true);

  fs.appendFileSync(path.join(site, 'index.html'), '<!-- next -->');
  const second = publish({remote, site, sha: SHA, pr: PR});
  assert.equal(git(remote, 'rev-parse', 'hostinger-preview^'), first.commit);
  const back = publish({remote, rollback: first.commit});
  assert.equal(git(remote, 'rev-parse', 'hostinger-preview^'), second.commit, 'a rollback is a new commit on top');
  assert.equal(git(remote, 'rev-parse', 'hostinger-preview^{tree}'), git(remote, 'rev-parse', `${first.commit}^{tree}`));
  assert.match(git(remote, 'log', '-1', '--format=%s', 'hostinger-preview'), /Roll back KampTrail preview to .* \(source a{40}, PR #77\)/);
  assert.throws(() => publish({remote, rollback: back.commit}), /already the live preview/);
  write(site, 'assets/old.css', 'body{}');
  const expanded = publish({remote, site, sha: SHA, pr: PR});
  fs.renameSync(path.join(site, 'assets/old.css'), path.join(site, 'assets/new.css'));
  const missing = /missing previous path "assets\/old\.css"/;
  assert.throws(() => publish({remote, site, sha: SHA, pr: PR}), missing);
  assert.throws(() => publish({remote, rollback: first.commit}), missing);
  assert.throws(() => publish({remote, rollback: boot.commit, dryRun: true}), /missing previous path/);
  assert.equal(git(remote, 'rev-parse', 'hostinger-preview'), expanded.commit);
  const stray = git(remote, 'commit-tree', git(remote, 'rev-parse', `${first.commit}^{tree}`), '-m', 'not on the branch');
  assert.throws(() => publish({remote, rollback: stray}), /not an earlier release/);
});

test('workflows: the PR build holds no credentials, and the trusted job runs only main and its own scripts', () => {
  const buildYml = read(root, '.github/workflows/preview-build.yml'), pubYml = read(root, '.github/workflows/publish-preview.yml');
  // Untrusted build.
  assert.match(buildYml, /^on:\n  pull_request:\n    branches: \[main\]\n/m);
  assert.match(buildYml, /^permissions:\n  contents: read\n/m);
  assert.ok(!/secrets\.|environment:|cache:|id-token|:\s*write/.test(buildYml), 'no secrets, environment, cache or write permission');
  assert.match(buildYml, /ref: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\n\s+persist-credentials: false/);
  assert.match(buildYml, /name: kamptrail-preview-\$\{\{ github\.event\.pull_request\.head\.sha \}\}/);
  // Trusted publisher.
  assert.match(pubYml, /^on:\n  workflow_dispatch:\n/m);
  assert.ok(!/^\s+(?:push|pull_request|pull_request_target|workflow_run|schedule):/m.test(pubYml), 'manual dispatch only');
  assert.match(pubYml, /if: github\.ref == 'refs\/heads\/main'/);
  assert.match(pubYml, /environment:\n\s+name: preview\n/);
  assert.match(pubYml, /ref: \$\{\{ github\.sha \}\}\n\s+persist-credentials: false/);
  assert.equal((pubYml.match(/actions\/checkout/g) || []).length, 1, 'one checkout, of main');
  assert.ok(!/npm (?:ci|install|run|test)|npx |yarn |pnpm /.test(pubYml), 'installs and runs no project tooling');
  assert.ok(!/contents: write/.test(pubYml));
  assert.deepEqual([...new Set(pubYml.match(/secrets\.\w+/g))], ['secrets.PREVIEW_DEPLOY_KEY']);
  const scripts = [...pubYml.matchAll(/node (\S+)/g)].map(m => m[1]);
  assert.ok(scripts.length >= 6 && scripts.every(s => /^scripts\/preview\/[a-z-]+\.js$/.test(s)), scripts.join(' '));
  // Revalidation twice, the second after the key loads and before the push.
  const at = s => pubYml.indexOf(s);
  assert.equal((pubYml.match(/scripts\/preview\/revalidate\.js/g) || []).length, 2);
  assert.ok(at('--expect-artifact') > at('Load the preview deploy key') && at('--expect-artifact') < at('Publish to hostinger-preview'));
  assert.ok(at('verify-artifact.js') < at('render-site.js') && at('render-site.js') < at('Publish to hostinger-preview'));
  // Production release never touches preview credentials or the preview repository.
  const release = read(root, '.github/workflows/publish-hostinger.yml');
  assert.ok(!/PREVIEW|kamptrail-preview/.test(release));
});

test('the pinned GitHub host key is the one GitHub publishes', () => {
  const [host, type, key] = read(root, 'scripts/preview/github-known-hosts').trim().split(' ');
  assert.equal(host, 'github.com'); assert.equal(type, 'ssh-ed25519');
  const fingerprint = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('base64').replace(/=+$/, '');
  assert.equal(fingerprint, '+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU');
});

test('hosting preserves security headers without sending an unconfigured CSP report policy (#275)', () => {
  const config = read(root, 'hosting.htaccess');
  assert.doesNotMatch(config, /^\s*Header\s+(?:always\s+)?(?:set|append|add|merge|setifempty)\s+Content-Security-Policy-Report-Only\b/im);
  for (const rule of [
    'Strict-Transport-Security "max-age=86400"',
    'X-Content-Type-Options "nosniff"',
    'Referrer-Policy "strict-origin-when-cross-origin"',
    'Permissions-Policy "geolocation=(self), camera=(), microphone=()"',
  ]) assert.ok(config.split(/\r?\n/).includes('Header always set ' + rule), rule);
});
