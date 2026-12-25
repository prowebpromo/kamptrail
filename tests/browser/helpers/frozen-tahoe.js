'use strict';
// The South Lake Tahoe inventory of 2026-12-24 as the five files the planner reads. Its rows and site lists share one
// evidence generation: the app refuses a site list from another generation. The app also hides withdrawn listings and
// checks that these files name one history, so the frozen index brings its own.
const fs = require('node:fs'), path = require('node:path'), {createHash} = require('node:crypto');
const {frozen} = require('../../helpers/lake-tahoe.js');
const digest = raw => createHash('sha256').update(raw).digest('hex');
const live = file => JSON.parse(fs.readFileSync(path.join(__dirname, '../../../data/campsites', file), 'utf8'));
const FILES = (() => {
  const {sites, version, evidence, generation, facilities} = frozen;
  const history = JSON.stringify({version: 1, listings: []}) + '\n', history_sha256 = digest(history);
  const search = JSON.stringify({...live('search-index.json'), sites, history_sha256});
  return {'withdrawn.json': history, 'search-index.json': search, 'index.json': JSON.stringify({...live('index.json'), history_sha256}),
    'identity-hosts.json': JSON.stringify({...live('identity-hosts.json'), index_sites: sites.length, index_sha256: digest(search), history_sha256}),
    'ridb-sites.json': JSON.stringify({version, evidence, generation, facilities})};
})();
// Returns a function that stops serving them, so an offline test reads only what the service worker cached.
async function serveTahoe(context) {
  const routes = Object.entries(FILES).map(([file, body]) => ['**/data/campsites/' + file, r => r.fulfill({contentType: 'application/json', body})]);
  for (const [url, handler] of routes) await context.route(url, handler);
  return async () => { for (const [url, handler] of routes) await context.unroute(url, handler); };
}
module.exports = {FILES, serveTahoe};
