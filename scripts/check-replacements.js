#!/usr/bin/env node
'use strict';
// 2.71.0: check data/campsites/replacements.json against the published data. Run by build-release.js before anything ships.
// The list is edited by hand, one reviewed row at a time. This script never writes it.
//   node scripts/check-replacements.js
const fs = require('node:fs'), path = require('node:path');
const History = require('../listing-history.js');

function check(data, {index, history, merges}) {
  History.validateReplacements(data);
  const current = new Set(index.sites.flatMap(site => [site.id, ...(site.legacy_ids || [])]));
  const retired = History.historyMap(history), records = new Set(history.listings.map(row => row.id));
  const absorbed = new Map(merges.merges.map(row => [row.absorbed, row.host])), waiting = [];
  for (const row of data.replacements) {
    if (!records.has(row.old_id)) throw new Error(`${row.old_id} is not a historical listing`);
    // identity-merges.json is the older ledger of reviewed identities. The two may not disagree.
    if (absorbed.has(row.old_id) && absorbed.get(row.old_id) !== row.new_id) throw new Error(`${row.old_id} is merged into ${absorbed.get(row.old_id)} in identity-merges.json`);
    // A replacement can retire in a later refresh. The page then shows no link, and the refresh is not stopped.
    if (retired.has(row.new_id)) waiting.push(row.new_id);
    else if (!current.has(row.new_id)) throw new Error(`${row.new_id} is not a listing`);
  }
  return {links: data.replacements.length - waiting.length, waiting};
}

function checkFiles(directory) {
  const read = name => JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'));
  return check(read('replacements.json'), {index: read('search-index.json'), history: read('withdrawn.json'), merges: read('identity-merges.json')});
}

module.exports = {check, checkFiles};
if (require.main === module) {
  const result = checkFiles(path.join(__dirname, '../data/campsites'));
  console.log(`${result.links} reviewed links` + (result.waiting.length ? `, ${result.waiting.length} whose current listing has since retired: ${result.waiting.join(', ')}` : ''));
}
