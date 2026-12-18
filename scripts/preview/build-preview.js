#!/usr/bin/env node
'use strict';
// Turn a production build (npm run build with KAMPTRAIL_PUBLIC_URL=https://preview.kamptrail.com/) into the
// password-protected preview package. Runs in the credential-free pull request build.
//
//   node scripts/preview/build-preview.js --source dist/kamptrail --out dist/preview --sha <40 hex> --pr <number>
//
// Writes <out>/site and <out>/preview-manifest.json. The trusted publish job re-checks everything with main's
// copy of scripts/preview (verify-artifact.js), so nothing here is trusted at deployment.
const fs = require('node:fs'), path = require('node:path');
const P = require('./policy.js');
const {createManifest} = require('./manifest.js');

function injectHtml(html, release) {
  const head = html.match(/<head(?:\s[^>]*)?>/i), body = html.match(/<body(?:\s[^>]*)?>/i);
  if (!head || !body) throw new Error('A page has no <head> or <body> tag');
  let out = html.replace(/[ \t]*<meta\s+name=["']robots["'][^>]*>\s*\n?/gi, '');
  out = out.replace(/<head(?:\s[^>]*)?>/i, m => `${m}\n${P.ROBOTS_META}`);
  // Behind basic auth the browser fetches the web app manifest without credentials unless told to (Gemini task 8d).
  out = out.replace(/<link\s+rel="manifest"(?![^>]*crossorigin)/gi, '<link rel="manifest" crossorigin="use-credentials"');
  return out.replace(/<body(?:\s[^>]*)?>/i, m => `${m}\n${P.bannerFor(release)}`);
}

function rewriteCachePrefix(text) {
  return text.replace(/kamptrail:(?=\$\{|['"`]\s*\+)/g, P.CACHE_PREFIX);
}

function replaceOnce(text, pattern, replacement, what) {
  const matches = text.match(new RegExp(pattern.source, 'g')) || [];
  if (matches.length !== 1) throw new Error(`Preview bootstrap: expected one ${what}, found ${matches.length}. Update scripts/preview/build-preview.js.`);
  return text.replace(pattern, () => replacement);
}

function patchBootstrap(php) {
  let out = replaceOnce(php, /function kt_config_path\(\): string \{[\s\S]*?\n\}/, P.BOOTSTRAP_CONFIG_PATH, 'kt_config_path()');
  out = replaceOnce(out, /function kt_db\(\): \?PDO \{[\s\S]*?\n\}/, P.BOOTSTRAP_DB, 'kt_db()');
  return out;
}

function assembleApi(site) {
  const api = path.join(site, 'api'), kept = new Map();
  for (const rel of P.KEPT_API) {
    const file = path.join(site, rel);
    if (!fs.existsSync(file)) throw new Error(`The production build has no ${rel}`);
    kept.set(rel, fs.readFileSync(file));
  }
  fs.rmSync(api, {recursive: true, force: true});
  const write = (rel, data) => { fs.mkdirSync(path.dirname(path.join(site, rel)), {recursive: true}); fs.writeFileSync(path.join(site, rel), data); };
  for (const [rel, data] of kept) write(rel, rel === 'api/_lib/bootstrap.php' ? patchBootstrap(data.toString('utf8')) : data);
  for (const [rel, name] of Object.entries(P.PREVIEW_PHP)) write(rel, P.phpTemplate(name));
  for (const rel of P.DISABLED_API) write(rel, P.phpTemplate('disabled.php'));
}

function transformSite(site, release) {
  for (const rel of P.REMOVED_FILES) fs.rmSync(path.join(site, rel), {force: true});
  assembleApi(site);
  const htaccess = path.join(site, '.htaccess');
  fs.writeFileSync(htaccess, P.HTACCESS_BLOCK + fs.readFileSync(htaccess, 'utf8'));
  fs.writeFileSync(path.join(site, '.user.ini'), P.USER_INI);
  fs.writeFileSync(path.join(site, 'robots.txt'), P.ROBOTS);
  fs.writeFileSync(path.join(site, 'analytics.bundle.js'), P.ANALYTICS_STUB);
  // Coverage tiles are packaged only by the production publish step, so the preview turns the feature off
  // instead of requesting manifests that are not there.
  const providers = path.join(site, 'provider-config.json');
  if (fs.existsSync(providers)) fs.writeFileSync(providers, JSON.stringify({...JSON.parse(fs.readFileSync(providers, 'utf8')), coverage: false}, null, 2) + '\n');
  for (const rel of P.walk(site)) {
    const file = path.join(site, rel);
    if (rel.endsWith('.html')) fs.writeFileSync(file, rewriteCachePrefix(injectHtml(fs.readFileSync(file, 'utf8'), release)));
    else if (rel.endsWith('.js')) {
      const text = fs.readFileSync(file, 'utf8'), next = rewriteCachePrefix(text);
      if (next !== text) fs.writeFileSync(file, next);
    }
  }
  fs.writeFileSync(path.join(site, 'release.json'), JSON.stringify(release) + '\n');
}

// Prior preview assets from 243cb3b and 6a25705.
// The publisher forbids losing paths. Keep old URLs immutable for cached HTML,
// outside the current HTML and worker shell. Pin the deployed bytes because
// preview cache-prefix rewriting happens after filename fingerprinting.
function retainPreviewAssets(site) {
  const assets = [
    ['app.e97978aa07.css', 'e97978aa071dfb6b65e2c73e79ffce508c3d8e65dee86ad42585f079c7be1278'],
    ['plan-stay.d4b7815fd8.js', 'd4b7815fd87425df9009e8d9119e6a413b9999df71ba7a8f7050b891028d830a'],
    ['app.bundle.ef57644614.js', 'a345b718dc890e7dc29e285230ab0cf29fdfe94d6d91b02fc18ea424883cd47f'],
    ['app.bundle.353d292fe9.js', 'fabf7fa72d9baeb32f8650b96431f116444bf00229fd93de1aa0eb5deab53196'],
    ['plan-stay.623981544a.js', '623981544afe78b0ecd894f0db54744594dfc961fa3eec138d113cad5de21e12']
  ];
  for (const [name, digest] of assets) {
    const bytes = fs.readFileSync(path.join(__dirname, 'retained', name + '.snapshot'));
    if (P.sha256(bytes) !== digest) throw new Error('Changed preview snapshot: ' + name);
    const dest = path.join(site, name);
    if (!fs.existsSync(dest)) fs.writeFileSync(dest, bytes, {flag: 'wx'});
    else if (!fs.lstatSync(dest).isFile() || !bytes.equals(fs.readFileSync(dest))) {
      throw new Error('Preview asset collision: ' + name);
    }
  }
}

function build({source, out, sha, pr, version, builtAt = new Date().toISOString()}) {
  if (!/^[0-9a-f]{40}$/.test(sha || '')) throw new Error('--sha must be a full commit id');
  if (!Number.isSafeInteger(pr) || pr < 1) throw new Error('--pr must be a pull request number');
  for (const f of ['index.html', 'service-worker.js', '.htaccess', 'api/_lib/bootstrap.php']) if (!fs.existsSync(path.join(source, f))) throw new Error(`Not a production build: ${f} is missing in ${source}`);
  const index = fs.readFileSync(path.join(source, 'index.html'), 'utf8');
  if (!index.includes(`<link rel="canonical" href="${P.PREVIEW_ORIGIN}">`)) throw new Error(`Build with KAMPTRAIL_PUBLIC_URL=${P.PREVIEW_ORIGIN} first`);
  const site = path.join(out, 'site');
  fs.rmSync(out, {recursive: true, force: true});
  fs.mkdirSync(out, {recursive: true});
  fs.cpSync(source, site, {recursive: true, verbatimSymlinks: true});
  const stamps = require('../release-stamps.js'), worker = fs.readFileSync(path.join(source, 'service-worker.js'), 'utf8');
  // The cache generation Codex can check against the browser: the worker's cache name and shell digest.
  const release = {preview: true, source_commit: sha, pr, version, built_at: builtAt, cache: stamps.cacheName(worker), shell: stamps.shellDigest(worker)};
  transformSite(site, release);
  retainPreviewAssets(site);
  const problems = P.verifySite(site, {sha, pr});
  if (problems.length) throw new Error('The preview package fails its own checks:\n' + problems.slice(0, 40).join('\n'));
  const manifest = createManifest(site, {sha, pr, version});
  fs.writeFileSync(path.join(out, 'preview-manifest.json'), JSON.stringify(manifest) + '\n');
  return {site, manifest};
}

module.exports = {injectHtml, rewriteCachePrefix, patchBootstrap, assembleApi, transformSite, build};

if (require.main === module) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  try {
    const version = require(path.resolve('package.json')).version;
    const {manifest} = build({source: opt('--source') || 'dist/kamptrail', out: opt('--out') || 'dist/preview', sha: opt('--sha'), pr: Number(opt('--pr')), version});
    console.log(`Preview package: ${manifest.files} files, tree ${manifest.tree_sha256}, commit ${manifest.source_commit}, PR #${manifest.pr}`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
