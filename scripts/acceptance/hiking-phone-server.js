#!/usr/bin/env node
'use strict';

// Private-LAN, read-only host for the built package. No API execution, proxy or upload.
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs/promises');
const {createReadStream} = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {execFileSync} = require('node:child_process');
const {createHash} = require('node:crypto');
const repo = path.resolve(__dirname, '../..');
const packageRoot = path.join(repo, 'dist/kamptrail');
const types = {'.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json', '.geojson':'application/geo+json', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.svg':'image/svg+xml', '.ico':'image/x-icon', '.woff2':'font/woff2', '.ttf':'font/ttf', '.pmtiles':'application/vnd.pmtiles', '.txt':'text/plain; charset=utf-8', '.xml':'application/xml', '.webmanifest':'application/manifest+json', '.wasm':'application/wasm'};
const digest = data => createHash('sha256').update(data).digest('hex');
function privateIPv4(value) {
  if (typeof value !== 'string' || !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return false;
  const p = value.split('.').map(Number);
  if (p.some((n, i) => n > 255 || String(n) !== value.split('.')[i])) return false;
  return p[0] === 10 || p[0] === 172 && p[1] >= 16 && p[1] <= 31 || p[0] === 192 && p[1] === 168;
}
function addresses(interfaces = os.networkInterfaces()) {
  return [...new Set(Object.values(interfaces).flat().filter(x => x && !x.internal && (x.family === 'IPv4' || x.family === 4) && privateIPv4(x.address)).map(x => x.address))];
}
function hostFor(requested, available = addresses()) {
  if (requested === '127.0.0.1') return requested;
  if (requested) {
    if (!privateIPv4(requested) || !available.includes(requested)) throw Error('--host must be an RFC1918 IPv4 address assigned to this computer, or 127.0.0.1 for a local smoke check.');
    return requested;
  }
  if (available.length !== 1) throw Error(available.length ? 'Multiple private LAN addresses found: ' + available.join(', ') + '. Run again with --host and the address on the phone\'s Wi-Fi network.' : 'No private IPv4 LAN address found. Connect the computer to the same private Wi-Fi/LAN as the phone.');
  return available[0];
}
function args(argv) {
  const result = {port:8827, check:false};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--check') result.check = true;
    else if (argv[i] === '--cert' || argv[i] === '--key') {
      const option = argv[i].slice(2);
      const value = argv[++i];
      if (!value || value.startsWith('--')) throw Error('--' + option + ' requires a file path.');
      result[option] = value;
    }
    else if (argv[i] === '--host') { result.host = argv[++i]; if (!result.host || result.host.startsWith('--')) throw Error('--host requires an explicit address.'); }
    else if (argv[i] === '--port') result.port = Number(argv[++i]);
    else throw Error('Supported options: --host, --port, --check, --cert, --key');
  }
  if (!Number.isInteger(result.port) || result.port < 1 || result.port > 65535) throw Error('Port must be an integer from 1 to 65535.');
  if (Boolean(result.cert) !== Boolean(result.key)) throw Error('HTTPS requires both --cert and --key.');
  return result;
}
function safePath(target) {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//')) return null;
  let decoded;
  try { decoded = decodeURIComponent(target.split('?')[0]); } catch { return null; }
  if (/[\\\0%]/.test(decoded) || decoded.split('/').some(p => p.startsWith('.') || p === '..')) return null;
  if (decoded.toLowerCase().startsWith('/api/') || decoded.toLowerCase() === '/api') return null;
  if (decoded.endsWith('/')) decoded += 'index.html';
  return decoded;
}
async function metadata() {
  const root = await fs.realpath(packageRoot).catch(() => { throw Error('Built package missing. Run npm ci and npm run build first.'); });
  if (root !== packageRoot) throw Error('The built package root must not be a symlink.');
  const modules = JSON.parse(await fs.readFile(path.join(repo, 'scripts/map-modules.json'), 'utf8'));
  const joined = (await Promise.all(modules.map(file => fs.readFile(path.join(repo, file), 'utf8')))).join('\n;\n');
  const expected = await require('esbuild').transform(joined, {minify:true, target:'es2020', legalComments:'inline'});
  const bundle = await fs.readFile(path.join(root, 'app.bundle.js'));
  if (!bundle.equals(Buffer.from(expected.code))) throw Error('Built map bundle differs from the checkout. Run npm run build again.');
  for (const file of ['trails-data.js', 'trails.js', 'app.css', 'map-loader.js']) {
    if (!(await fs.readFile(path.join(root, file))).equals(await fs.readFile(path.join(repo, file)))) throw Error('Stale built asset: ' + file + '. Run npm run build again.');
  }
  await fs.access(path.join(root, 'index.html'));
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], {cwd:repo, encoding:'utf8'}).trim();
  const dirty = !!execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {cwd:repo, encoding:'utf8'}).trim();
  return {root, report:{schema:1, checkoutRevision:revision, trackedCheckoutModified:dirty, packageMapBundleSHA256:digest(bundle), packageMapBundleMatchesCheckout:true, packageIndexSHA256:digest(await fs.readFile(path.join(root, 'index.html'))), appVersion:JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8')).version, servedAt:new Date().toISOString(), mode:'private-LAN static package; no API execution, source proxy, report upload, merge or deployment'}};
}
function handler({root, report}, host, port) {
  const qaFiles = new Map([['/__qa__/index.html', path.join(__dirname, 'hiking-phone.html')], ['/__qa__/hiking-phone.js', path.join(__dirname, 'hiking-phone.js')]]);
  return async (req, res) => {
    const reply = (code, body) => { res.writeHead(code, {'Content-Type':'text/plain; charset=utf-8'}); res.end(body); };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const peer = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    if (peer !== '127.0.0.1' && !privateIPv4(peer)) return reply(403, 'Private LAN clients only.');
    if (req.headers.host !== host + ':' + port) return reply(403, 'Unexpected host. Use the URL printed by the test server.');
    if (!['GET', 'HEAD'].includes(req.method)) { res.setHeader('Allow', 'GET, HEAD'); return reply(405, 'Read-only test server.'); }
    const pathname = safePath(req.url);
    if (!pathname) return reply(404, 'Not found.');
    if (pathname === '/__qa__/meta.json') {
      res.writeHead(200, {'Content-Type':'application/json'});
      return res.end(req.method === 'HEAD' ? undefined : JSON.stringify(report));
    }
    try {
      let file;
      if (qaFiles.has(pathname)) {
        file = qaFiles.get(pathname);
        if (await fs.realpath(file) !== file) return reply(404, 'Not found.');
      }
      else {
        if (pathname.startsWith('/__qa__/') || !Object.hasOwn(types, path.extname(pathname).toLowerCase())) return reply(404, 'Not found.');
        file = path.resolve(root, '.' + pathname);
        const real = await fs.realpath(file);
        if (!real.startsWith(root + path.sep) || real !== file) return reply(404, 'Not found.');
      }
      const stat = await fs.stat(file);
      if (!stat.isFile()) return reply(404, 'Not found.');
      let start = 0, end = stat.size - 1, status = 200;
      if (req.headers.range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range);
        if (!match || Number(match[1]) >= stat.size || match[2] && Number(match[2]) < Number(match[1])) { res.setHeader('Content-Range', 'bytes */' + stat.size); return reply(416, 'Invalid range.'); }
        start = Number(match[1]); end = match[2] ? Math.min(Number(match[2]), end) : end; status = 206;
        res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + stat.size);
      }
      res.writeHead(status, {'Content-Type':types[path.extname(file).toLowerCase()], 'Content-Length':Math.max(0, end - start + 1), 'Accept-Ranges':'bytes'});
      if (req.method === 'HEAD' || !stat.size) return res.end();
      const stream = createReadStream(file, {start, end});
      stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
    } catch { return reply(404, 'Not found.'); }
  };
}
async function main() {
  const options = args(process.argv.slice(2));
  const host = hostFor(options.host), data = await metadata();
  const tls = options.cert ? {cert: await fs.readFile(options.cert), key: await fs.readFile(options.key)} : null;
  const url = (tls ? 'https://' : 'http://') + host + ':' + options.port + '/__qa__/';
  if (options.check) { console.log(JSON.stringify({url, ...data.report}, null, 2)); return; }
  const serve = handler(data, host, options.port);
  const server = tls ? https.createServer(tls, serve) : http.createServer(serve);
  server.requestTimeout = 30000; server.headersTimeout = 10000;
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(options.port, host, () => {
    console.log('Open this exact URL on the phone on the same private Wi-Fi/LAN:\n' + url);
    console.log('Checkout: ' + data.report.checkoutRevision + (data.report.trackedCheckoutModified ? ' (tracked changes present)' : ' (tracked checkout clean)'));
    console.log('Ctrl+C stops the read-only server. No firewall, router, hosting or account settings were changed.');
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
}
module.exports = {privateIPv4, addresses, hostFor, args, safePath, metadata, handler};
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
