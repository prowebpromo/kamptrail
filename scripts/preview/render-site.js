#!/usr/bin/env node
'use strict';
// Trusted publish job only, after verify-artifact.js passed: write the owner's preview website folder into the
// password file path and the PHP open_basedir. The folder comes from the `preview` environment, never from PR code.
//
//   node scripts/preview/render-site.js <site-dir> --site-root /home/<account>/domains/preview.kamptrail.com
const fs = require('node:fs'), path = require('node:path');
const P = require('./policy.js');

function renderSite(siteDir, siteRoot) {
  if (!P.SITE_ROOT_PATTERN.test(siteRoot || '')) throw new Error('PREVIEW_SITE_ROOT must be /home/<account>/domains/preview.kamptrail.com');
  const expected = {'.htaccess': P.HTACCESS_BLOCK.split(P.SITE_ROOT_PLACEHOLDER).length - 1, '.user.ini': 1};
  for (const [rel, count] of Object.entries(expected)) {
    const file = path.join(siteDir, rel), text = fs.readFileSync(file, 'utf8');
    if (text.split(P.SITE_ROOT_PLACEHOLDER).length - 1 !== count) throw new Error(`${rel} does not hold the expected site root placeholders`);
    fs.writeFileSync(file, text.split(P.SITE_ROOT_PLACEHOLDER).join(siteRoot));
  }
  for (const rel of P.walk(siteDir)) {
    if (/\.(?:png|jpe?g|webp|ico|pmtiles|pbf|gz)$/i.test(rel)) continue;
    if (fs.readFileSync(path.join(siteDir, rel)).includes(P.SITE_ROOT_PLACEHOLDER)) throw new Error(`Unexpected site root placeholder in ${rel}`);
  }
}

module.exports = {renderSite};

if (require.main === module) {
  const args = process.argv.slice(2), i = args.indexOf('--site-root');
  try { renderSite(args[0], i >= 0 ? args[i + 1] : undefined); console.log('Preview site root written to .htaccess and .user.ini'); }
  catch (e) { console.error(e.message); process.exitCode = 1; }
}
