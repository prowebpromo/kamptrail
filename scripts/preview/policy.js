'use strict';
// The preview package's security invariants. The trusted publish job runs main's copy of this file against an
// artifact built from pull request code, so a pull request cannot relax them for its own deployment.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const PHP_DIR = path.join(__dirname, 'php');
const SITE_ROOT_PLACEHOLDER = '__PREVIEW_SITE_ROOT__';
// Hostinger keeps each website in /home/<account>/domains/<domain>/ with public_html/ inside it.
const SITE_ROOT_PATTERN = /^\/home\/[a-z0-9_]{1,32}\/domains\/preview\.kamptrail\.com$/;
const PREVIEW_ORIGIN = 'https://preview.kamptrail.com/';
const CACHE_PREFIX = 'kamptrail-preview:';
// A production cache name built at run time: `kamptrail:${scope}...` or 'kamptrail:'+scope.
const PRODUCTION_CACHE_PREFIX = /kamptrail:(?:\$\{|['"`]\s*\+)/;
const ROBOTS = 'User-agent: *\nDisallow: /\n';
const ANALYTICS_STUB = '/* KampTrail preview: analytics disabled. Preview builds ship no measurement code. */\n';
const ANALYTICS_MARKERS = ['G-VQE0H1DNKL', 'googletagmanager.com', 'google-analytics.com', 'gtag('];

const HTACCESS_BLOCK = [
  '# BEGIN KampTrail preview security. Managed by scripts/preview. Do not edit.',
  'AuthType Basic',
  'AuthName "KampTrail preview"',
  `AuthUserFile "${SITE_ROOT_PLACEHOLDER}/private/.htpasswd"`,
  'Require valid-user',
  '<IfModule mod_headers.c>',
  'Header always set X-Robots-Tag "noindex, nofollow"',
  '</IfModule>',
  '<IfModule LiteSpeed>',
  `php_value open_basedir "${SITE_ROOT_PLACEHOLDER}/:/tmp/"`,
  '</IfModule>',
  '# END KampTrail preview security',
  ''].join('\n');
const USER_INI = `; KampTrail preview: PHP may read and write only inside the preview website folder.\nopen_basedir = "${SITE_ROOT_PLACEHOLDER}/:/tmp/"\n`;

// Read-only endpoints that keep their production code, and the preview's own files from scripts/preview/php.
const KEPT_API = ['api/stay-elevation.php','api/_lib/stay-elevation.php','api/stay-fire.php','api/_lib/stay-fire.php','api/.htaccess', 'api/_lib/.htaccess', 'api/environment.php', 'api/_lib/environment.php', 'api/forecast.php',
  'api/_lib/forecast.php','api/stay-weather.php','api/_lib/stay-weather.php', 'api/route-elevation.php', 'api/_lib/route-elevation.php', 'api/_lib/bootstrap.php'];
const PREVIEW_PHP = {'api/route.php': 'route.php', 'api/drive-times.php': 'drive-times.php', 'api/health.php': 'health.php',
  'api/_lib/preview-proxy.php': '_lib/preview-proxy.php'};
// Every endpoint that writes, moderates, holds credentials or needs the database answers 404 in preview.
const DISABLED_API = ['api/stay-nps.php','api/submit.php', 'api/status.php', 'api/admin.php', 'api/fcc-setup.php', 'api/community.php',
  'api/community-discovery.php', 'api/photo.php', 'api/permissions.php', 'api/clearance-reports.php'];
// Analytics modules ship individually beside the bundle in production. Preview ships none of them.
const REMOVED_FILES = ['googled752656373e8ed52.html', 'sitemap.xml', 'consent-analytics.js', 'consent-controls.js',
  'analytics-bootstrap.js', 'analytics-settings.js'];

// Preview bootstrap: one fixed configuration path beside the preview website, no override, no database.
const BOOTSTRAP_CONFIG_PATH = `function kt_config_path(): string {
    // KampTrail preview: only the preview website's own private folder. No environment override.
    return dirname(__DIR__, 3) . '/private/kamptrail-preview-config.php';
}`;
const BOOTSTRAP_DB = `function kt_db(): ?PDO {
    // KampTrail preview: no database.
    return null;
}`;

const FORBIDDEN_PHP = [
  [/routing\.openstreetmap\.de/i, 'calls the routing provider directly'],
  [/kamptrail-config\.php/, 'names the production configuration file'],
  [/domains\/kamptrail\.com|\/kamptrail\.com\/private/i, 'names the production website folder'],
  [/(?<![A-Za-z0-9_$>:])(?:exec|shell_exec|system|passthru|proc_open|popen|pcntl_exec)\s*\(/i, 'runs shell commands'],
  [/\bini_set\s*\(\s*['"]open_basedir|\bini_restore\s*\(/i, 'changes open_basedir'],
  [/\bputenv\s*\(|\bdl\s*\(/i, 'changes the PHP environment'],
  [/['"]mysql:|\bmysqli\b|\bpg_connect\b/i, 'opens a database connection'],
  [/\beval\s*\(|\bcreate_function\s*\(/i, 'evaluates code'],
  [/\bgetenv\s*\(\s*['"]KAMPTRAIL_CONFIG/, 'reads a configuration override'],
];
const PHP_EXTENSIONS = /\.(?:php\d?|phtml|phar|pht|phps|inc)$/i;

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
const phpTemplate = name => fs.readFileSync(path.join(PHP_DIR, name), 'utf8');

function walk(dir) {
  const out = [];
  (function visit(rel) {
    for (const entry of fs.readdirSync(path.join(dir, rel), {withFileTypes: true})) {
      const child = rel ? rel + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink()) throw new Error(`Symbolic link in preview package: ${child}`);
      if (entry.isDirectory()) visit(child);
      else if (entry.isFile()) out.push(child);
      else throw new Error(`Unexpected file type in preview package: ${child}`);
    }
  })('');
  return out.sort();
}

function bannerFor(release) {
  const sha = String(release.source_commit).slice(0, 7);
  return `<div id="kt-preview-banner" role="note" data-commit="${release.source_commit}" style="position:fixed;z-index:2147483647;left:0;right:0;bottom:0;padding:3px 8px;background:#7a1f1f;color:#fff;font:12px/1.4 system-ui,sans-serif;text-align:center;pointer-events:none;opacity:.92">Preview build, not the live app. Version ${release.version}, commit ${sha}, PR #${release.pr}.</div>`;
}
const ROBOTS_META = '<meta name="robots" content="noindex, nofollow">';

// Strip the managed block from the root .htaccess. Returns null when the file does not start with it.
function htaccessBody(text) { return text.startsWith(HTACCESS_BLOCK) ? text.slice(HTACCESS_BLOCK.length) : null; }

// Directives that could open the site without the password, run other file types as PHP, or proxy elsewhere.
function htaccessProblems(rel, text) {
  const problems = [];
  for (const [n, line] of text.split('\n').entries()) {
    const l = line.trim();
    if (!l || l.startsWith('#')) continue;
    if (/^Require\b/i.test(l) && !/^Require\s+all\s+denied$/i.test(l)) problems.push(`${rel}:${n + 1} grants access (${l})`);
    if (/^(?:Auth\w*|Satisfy|Allow|Order|Deny)\b/i.test(l)) problems.push(`${rel}:${n + 1} changes authentication (${l})`);
    if (/^php_flag\s+display_errors\s+off$/i.test(l)) continue;
    if (/^(?:php_\w+|SetHandler|AddHandler|Action|AddType\s+\S*php|ForceType|<RequireAny|<RequireNone|<If\b)/i.test(l)) problems.push(`${rel}:${n + 1} changes handlers or PHP settings (${l})`);
    if (/^Rewrite\w*\b.*\[[^\]]*\bP\b/i.test(l) || /^ProxyPass/i.test(l)) problems.push(`${rel}:${n + 1} proxies requests (${l})`);
    if (/^Header\b.*X-Robots-Tag/i.test(l)) problems.push(`${rel}:${n + 1} changes X-Robots-Tag (${l})`);
  }
  return problems;
}

/**
 * Check a built preview site (before the trusted job renders the site root). Returns a list of problems.
 * @param {string} dir site directory
 * @param {{sha:string, pr:number}} expect
 */
function verifySite(dir, expect) {
  const problems = [], add = p => problems.push(p);
  let files;
  try { files = walk(dir); } catch (e) { return [e.message]; }
  const has = new Set(files), read = rel => fs.readFileSync(path.join(dir, rel), 'utf8');
  // Release record.
  let release = null;
  try { release = JSON.parse(read('release.json')); } catch { add('release.json is missing or not JSON'); }
  if (release) {
    if (release.preview !== true) add('release.json does not mark a preview');
    if (release.source_commit !== expect.sha) add(`release.json names ${release.source_commit}, not the requested ${expect.sha}`);
    if (release.pr !== expect.pr) add(`release.json names PR ${release.pr}, not ${expect.pr}`);
    if (typeof release.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(release.version)) add('release.json has no valid version');
  }
  // Never shipped.
  for (const rel of files) {
    const parts = rel.split('/'), base = parts[parts.length - 1];
    if (['.git', '.github', 'node_modules', 'scripts', 'private'].includes(parts[0]) || ['.env', 'package.json', '.htpasswd', 'php.ini'].includes(base)) add(`forbidden file ${rel}`);
    if (base === '.user.ini' && rel !== '.user.ini') add(`nested PHP settings ${rel}`);
    if (/\.sql$|config\.php$/i.test(base)) add(`forbidden file ${rel}`);
    if (rel.startsWith('api/_data/')) add(`permission data ships in preview: ${rel}`);
  }
  for (const rel of REMOVED_FILES) if (has.has(rel)) add(`${rel} must not ship in preview`);
  // Password, noindex and PHP isolation.
  if (!has.has('.htaccess')) add('root .htaccess is missing');
  else {
    const body = htaccessBody(read('.htaccess'));
    if (body === null) add('root .htaccess does not start with the preview security block');
    else problems.push(...htaccessProblems('.htaccess', body));
  }
  if (!has.has('.user.ini') || read('.user.ini') !== USER_INI) add('.user.ini is missing or not the preview open_basedir setting');
  for (const rel of files) if (rel !== '.htaccess' && path.posix.basename(rel) === '.htaccess') problems.push(...htaccessProblems(rel, read(rel)));
  if (!has.has('robots.txt') || read('robots.txt') !== ROBOTS) add('robots.txt must disallow everything');
  // PHP: exactly the allowed set.
  const expectedPhp = new Set([...KEPT_API, ...Object.keys(PREVIEW_PHP), ...DISABLED_API].filter(f => PHP_EXTENSIONS.test(f)));
  const allowedApi = new Set([...KEPT_API, ...Object.keys(PREVIEW_PHP), ...DISABLED_API]);
  for (const rel of files) {
    if (rel.startsWith('api/') && !allowedApi.has(rel)) add(`unexpected API file ${rel}`);
    if (PHP_EXTENSIONS.test(rel) && !expectedPhp.has(rel)) add(`unexpected PHP file ${rel}`);
  }
  for (const rel of expectedPhp) if (!has.has(rel)) add(`missing ${rel}`);
  const disabled = phpTemplate('disabled.php');
  for (const rel of DISABLED_API) if (has.has(rel) && read(rel) !== disabled) add(`${rel} is not the disabled endpoint`);
  for (const [rel, name] of Object.entries(PREVIEW_PHP)) if (has.has(rel) && read(rel) !== phpTemplate(name)) add(`${rel} differs from main's preview template`);
  if (has.has('api/_lib/bootstrap.php')) {
    const boot = read('api/_lib/bootstrap.php');
    if (!boot.includes(BOOTSTRAP_CONFIG_PATH) || !boot.includes(BOOTSTRAP_DB)) add('bootstrap.php is not the preview bootstrap');
    if ((boot.match(/function kt_config_path\b/g) || []).length !== 1 || (boot.match(/function kt_db\b/g) || []).length !== 1) add('bootstrap.php defines its configuration functions more than once');
    if (/getenv\s*\(/.test(boot)) add('bootstrap.php reads the environment');
  }
  for (const rel of files) if (PHP_EXTENSIONS.test(rel) && has.has(rel)) {
    const text = read(rel);
    for (const [pattern, why] of FORBIDDEN_PHP) if (pattern.test(text)) add(`${rel} ${why}`);
    if (/<\?(?!php\b)/.test(text.replace(/<\?xml/g, ''))) add(`${rel} uses a short open tag`);
  }
  // Analytics off, banner and noindex on every page, preview cache namespace.
  if (!has.has('analytics.bundle.js') || read('analytics.bundle.js') !== ANALYTICS_STUB) add('analytics.bundle.js is not the disabled stub');
  for (const rel of files) {
    if (!/\.(?:js|html|json|css|txt|xml|md)$/i.test(rel) || rel.startsWith('data/')) continue;
    const text = read(rel);
    for (const marker of ANALYTICS_MARKERS) if (text.includes(marker)) add(`${rel} contains analytics code (${marker})`);
    if (/\.(?:js|html)$/i.test(rel) && PRODUCTION_CACHE_PREFIX.test(text)) add(`${rel} uses the production cache namespace`);
    if (/\.html$/i.test(rel) && release) {
      if (!text.includes(ROBOTS_META)) add(`${rel} has no robots noindex meta tag`);
      if (!text.includes(bannerFor(release))) add(`${rel} has no preview banner`);
      if (/<link\s+rel="manifest"(?![^>]*crossorigin="use-credentials")/i.test(text)) add(`${rel} fetches the manifest without credentials`);
    }
  }
  if (has.has('service-worker.js') && !read('service-worker.js').includes(`const PREFIX = \`${CACHE_PREFIX}\${self.registration.scope}:\`;`)) add('service-worker.js does not use the preview cache prefix');
  if (!has.has('index.html')) add('index.html is missing');
  return problems;
}

module.exports = {PHP_DIR, SITE_ROOT_PLACEHOLDER, SITE_ROOT_PATTERN, PREVIEW_ORIGIN, CACHE_PREFIX, PRODUCTION_CACHE_PREFIX, ROBOTS,
  ANALYTICS_STUB, ANALYTICS_MARKERS, HTACCESS_BLOCK, USER_INI, KEPT_API, PREVIEW_PHP, DISABLED_API, REMOVED_FILES,
  BOOTSTRAP_CONFIG_PATH, BOOTSTRAP_DB, FORBIDDEN_PHP, PHP_EXTENSIONS, ROBOTS_META,
  sha256, walk, bannerFor, htaccessBody, htaccessProblems, verifySite, phpTemplate};
