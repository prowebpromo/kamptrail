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
const DISPOSITIONS = new Set(['proposed', 'independent', 'investigation', 'member']);
const metres = (a, b) => {
  const r = Math.PI / 180, h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lng - a.lng) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};
// The neighbour radius is the drive-time withholding distance, so no other listing can carry a route to a restricted place.
function neighbourRadius() {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'provider-config.json'), 'utf8')).drive_times.gap_withhold_m; } catch { return 1609; }
}

// A listing with the same name within this distance may be the same place mapped elsewhere (Wood Camp, 2.7 km).
const SAME_NAME_M = 10000;
const NAME_NOISE = /\b(campgrounds?|camps?|campsites?|camping|group|sites?|boat|in|the|and|other|family|rustic|area|ut|co|ca|id|wa|mn)\b/g;
const nameKey = n => String(n || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(NAME_NOISE, ' ').replace(/\s+/g, ' ').trim();

// Every other listing on a restricted entry's exact pin or within the radius must be accounted for:
// its own ledger entry, or a related disposition on the restricted entry. Unreviewed neighbours stop the build.
function unaccounted(ledger, index, radius) {
  const rows = index.sites || [], byId = new Map(rows.map(r => [r.id, r])), host = new Map();
  for (const r of rows) for (const id of [r.id, ...(r.legacy_ids || [])]) host.set(id, r.id);
  const covered = new Set(Object.keys(ledger.entries).map(id => host.get(id)));
  const missing = [];
  for (const [id, e] of Object.entries(ledger.entries)) {
    if (e.state === 'arrival') continue;
    const h = byId.get(host.get(id)); if (!h || !Number.isFinite(h.lat) || !Number.isFinite(h.lng)) continue;
    const related = e.related || {};
    for (const [rid, d] of Object.entries(related)) {
      if (!d || !DISPOSITIONS.has(d.disposition) || typeof d.note !== 'string' || !d.note.trim()) throw new Error(`${id}: related ${rid} needs a disposition (${[...DISPOSITIONS].join(', ')}) and a note`);
      if (d.disposition === 'proposed' && !covered.has(host.get(rid))) throw new Error(`${id}: related ${rid} is marked proposed but has no ledger entry`);
    }
    const noted = new Set(Object.keys(related).map(rid => host.get(rid)));
    for (const r of rows) {
      if (r.id === h.id || covered.has(r.id) || noted.has(r.id) || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
      const d = metres(h, r), key = nameKey(h.name);
      if ((r.lat === h.lat && r.lng === h.lng) || d <= radius || (key && d <= SAME_NAME_M && nameKey(r.name) === key)) missing.push(`${id}: ${r.id} "${r.name}" ${Math.round(metres(h, r))} m`);
    }
  }
  return missing;
}

function build(ledger, index, {radius = neighbourRadius()} = {}) {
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
  const missing = unaccounted(ledger, index, radius);
  if (missing.length) throw new Error(`Listings near a restricted destination need review before publishing:\n  ${missing.join('\n  ')}`);
  const generation = crypto.createHash('sha256').update(JSON.stringify(published)).digest('hex').slice(0, 16);
  const file = {version: 1, generation, entries: published};
  // The app's own validator must accept exactly what is published.
  if (!DQ.setDestinationLedger(file)) throw new Error('The published ledger does not pass the app validator');
  DQ.setDestinationLedger(null);
  return {file, proposed};
}

module.exports = {build, unaccounted};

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
