#!/usr/bin/env node
'use strict';
// Publish the reviewed destination ledger (2.62.0). Reads docs/destinations/ledger.json, where Claude proposes
// entries with evidence and Codex records verification. Only verified entries are published, to
// data/campsites/destinations.json. Every entry must name a published listing id or one of its legacy ids.
// The build stops, writing nothing, on any invalid entry, so a bad review never reaches the app.
//   node scripts/build-destinations.js [ledger] [search-index] [out]
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const DQ = require('../data-quality.js');
const root = path.resolve(__dirname, '..');
const STATES = new Set(['arrival', 'map_point', 'disputed']);

function build(ledger, index) {
  if (!ledger || ledger.version !== 1 || !ledger.entries || typeof ledger.entries !== 'object') throw new Error('Ledger must be version 1 with entries');
  const ids = new Map();
  for (const row of index.sites || []) for (const id of [row.id, ...(row.legacy_ids || [])]) ids.set(id, row.id);
  const published = {}, proposed = [], hosts = new Map();
  for (const [id, e] of Object.entries(ledger.entries).sort(([a], [b]) => a.localeCompare(b))) {
    if (!STATES.has(e?.state)) throw new Error(`${id}: unknown state ${e?.state}`);
    if (typeof e.reason !== 'string' || !e.reason.trim()) throw new Error(`${id}: no reason`);
    if (!Array.isArray(e.evidence) || !e.evidence.length) throw new Error(`${id}: no evidence`);
    const host = ids.get(id);
    if (!host) throw new Error(`${id}: not a published listing or legacy id`);
    if (hosts.has(host)) throw new Error(`${id}: ${host} already has an entry (${hosts.get(host)})`);
    hosts.set(host, id);
    const verified = typeof e.verified_by === 'string' && e.verified_by.trim() && typeof e.verified_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.verified_at);
    if (!verified) { proposed.push(id); continue; }
    const out = {state: e.state, reason: e.reason.trim(), source: e.source || null, verified_by: e.verified_by.trim(), verified_at: e.verified_at};
    if (e.state === 'arrival') out.point = e.point;
    if (host !== id) out.ledger_key = id;
    // Published under the listing's current id, so every surface finds it without the member list.
    published[host] = out;
  }
  const generation = crypto.createHash('sha256').update(JSON.stringify(published)).digest('hex').slice(0, 16);
  const file = {version: 1, generation, entries: published};
  // The app's own validator must accept exactly what is published.
  if (!DQ.setDestinationLedger(file)) throw new Error('The published ledger does not pass the app validator');
  DQ.setDestinationLedger(null);
  return {file, proposed};
}

module.exports = {build};

if (require.main === module) {
  const [ledgerPath = path.join(root, 'docs/destinations/ledger.json'), indexPath = path.join(root, 'data/campsites/search-index.json'),
    outPath = path.join(root, 'data/campsites/destinations.json')] = process.argv.slice(2);
  try {
    const {file, proposed} = build(JSON.parse(fs.readFileSync(ledgerPath, 'utf8')), JSON.parse(fs.readFileSync(indexPath, 'utf8')));
    fs.writeFileSync(outPath + '.tmp', JSON.stringify(file) + '\n');
    fs.renameSync(outPath + '.tmp', outPath);
    console.log(`Published ${Object.keys(file.entries).length} verified entries, generation ${file.generation}. Awaiting verification: ${proposed.length}${proposed.length ? ' (' + proposed.join(', ') + ')' : ''}.`);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
