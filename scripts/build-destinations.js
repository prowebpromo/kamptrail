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

const validPoint = pt => Array.isArray(pt) && pt.length === 2 && pt.every(Number.isFinite) && Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90;
const isVerified = e => typeof e?.verified_by === 'string' && !!e.verified_by.trim() && typeof e.verified_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(e.verified_at);

// Every other listing on a restricted entry's exact pin or within the radius must be accounted for:
// its own ledger entry, or a related disposition on the restricted entry. Unreviewed neighbours stop the build.
// A proposed (unverified) entry accounts for a listing in review, but it is not enforced: the listing stays
// routable. Those are returned in pending, and a production release refuses to ship while any remain.
function review(ledger, index, radius) {
  const rows = index.sites || [], byId = new Map(rows.map(r => [r.id, r])), host = new Map();
  for (const r of rows) for (const id of [r.id, ...(r.legacy_ids || [])]) host.set(id, r.id);
  const covered = new Set(Object.keys(ledger.entries).map(id => host.get(id)));
  const enforced = new Set(Object.entries(ledger.entries).filter(([, e]) => isVerified(e)).map(([id]) => host.get(id)));
  const missing = [], pending = new Set();
  for (const [id, e] of Object.entries(ledger.entries)) if (!isVerified(e)) pending.add(`${id}: proposed ${e.state}, not verified, so the listing is still routed`);
  for (const [id, e] of Object.entries(ledger.entries)) {
    if (e.state === 'arrival') continue;
    const h = byId.get(host.get(id)); if (!h || !Number.isFinite(h.lat) || !Number.isFinite(h.lng)) continue;
    const related = e.related || {};
    for (const [rid, d] of Object.entries(related)) {
      if (!d || !DISPOSITIONS.has(d.disposition) || typeof d.note !== 'string' || !d.note.trim()) throw new Error(`${id}: related ${rid} needs a disposition (${[...DISPOSITIONS].join(', ')}) and a note`);
      if (d.disposition === 'proposed' && !covered.has(host.get(rid))) throw new Error(`${id}: related ${rid} is marked proposed but has no ledger entry`);
      if (d.disposition === 'proposed' && !enforced.has(host.get(rid))) pending.add(`${id}: neighbour ${rid} is covered only by a proposal and is still routed`);
    }
    const noted = new Set(Object.keys(related).map(rid => host.get(rid)));
    for (const r of rows) {
      if (r.id === h.id || noted.has(r.id) || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) continue;
      const d = metres(h, r), key = nameKey(h.name);
      if (!((r.lat === h.lat && r.lng === h.lng) || d <= radius || (key && d <= SAME_NAME_M && nameKey(r.name) === key))) continue;
      if (!covered.has(r.id)) missing.push(`${id}: ${r.id} "${r.name}" ${Math.round(d)} m`);
      else if (!enforced.has(r.id)) pending.add(`${id}: neighbour ${r.id} is covered only by a proposal and is still routed`);
    }
  }
  return {missing, pending: [...pending].sort()};
}
const unaccounted = (ledger, index, radius) => review(ledger, index, radius).missing;

// previous: the destinations file now published. A blocked pin protects stops saved only as coordinates, so a point
// that was ever blocked stays blocked when a source moves the listing. Three sets are published together: the points
// reviewed in the ledger (blocked_points), every point the published file already blocks, and the listing's current
// point. Only a ledger review that ends the listing's block_pin releases them.
function build(ledger, index, {radius = neighbourRadius(), previous = null} = {}) {
  if (!ledger || ledger.version !== 1 || !ledger.entries || typeof ledger.entries !== 'object') throw new Error('Ledger must be version 1 with entries');
  const ids = new Map();
  for (const row of index.sites || []) for (const id of [row.id, ...(row.legacy_ids || [])]) ids.set(id, row.id);
  if (previous && !(previous.version === 1 && Array.isArray(previous.pins ?? []))) throw new Error('The published destinations file is not readable, so its blocked pins cannot be kept');
  const kept = new Map();
  for (const pin of previous?.pins ?? []) {
    if (!validPoint(pin?.point)) throw new Error(`The published destinations file has an invalid blocked pin for ${pin?.id}`);
    const host = ids.get(pin.id);
    if (!host) throw new Error(`${pin.id}: its blocked pin would be released because the listing is no longer published. Review it first`);
    kept.set(host, [...(kept.get(host) || []), pin.point]);
  }
  const published = {}, proposed = [], hosts = new Map(), aliases = {}, pins = [];
  const rows = new Map((index.sites || []).map(r => [r.id, r]));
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
    // 2.62.1 (Gate 5): a stop saved under a legacy id resolves to the same entry. A Codex-directed shared pin is
    // blocked by its coordinates too, so a stop saved only as that point is withheld.
    const row = rows.get(host);
    for (const alias of [id, ...(row?.legacy_ids || [])]) if (alias !== host) aliases[alias] = host;
    if (e.block_pin === true) {
      if (!Array.isArray(e.blocked_points) || !e.blocked_points.length || !e.blocked_points.every(validPoint)) throw new Error(`${id}: block_pin needs the reviewed blocked_points ([lng, lat])`);
      const points = new Map([...e.blocked_points, ...(kept.get(host) || []), [row.lng, row.lat]].map(point => [point.join(), point]));
      for (const point of points.values()) pins.push({id: host, point});
    }
  }
  const {missing, pending} = review(ledger, index, radius);
  if (missing.length) throw new Error(`Listings near a restricted destination need review before publishing:\n  ${missing.join('\n  ')}`);
  const extra = {...(Object.keys(aliases).length ? {aliases: Object.fromEntries(Object.entries(aliases).sort())} : {}), ...(pins.length ? {pins} : {})};
  const generation = crypto.createHash('sha256').update(JSON.stringify({published, ...extra})).digest('hex').slice(0, 16);
  const file = {version: 1, generation, entries: published, ...extra};
  // The app's own validator must accept exactly what is published.
  if (!DQ.setDestinationLedger(file)) throw new Error('The published ledger does not pass the app validator');
  DQ.setDestinationLedger(null);
  return {file, proposed, pending};
}

module.exports = {build, unaccounted, review};

// --check-release: write nothing. Fail when the committed destinations.json is not exactly what the ledger builds,
// or when any restriction is only proposed (its listing would still be routed in production).
if (require.main === module) {
  const args = process.argv.slice(2), check = args.includes('--check-release');
  const [ledgerPath = path.join(root, 'docs/destinations/ledger.json'), indexPath = path.join(root, 'data/campsites/search-index.json'),
    outPath = path.join(root, 'data/campsites/destinations.json')] = args.filter(a => !a.startsWith('--'));
  try {
    const previous = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : null;
    const {file, proposed, pending} = build(JSON.parse(fs.readFileSync(ledgerPath, 'utf8')), JSON.parse(fs.readFileSync(indexPath, 'utf8')), {previous});
    const summary = `${Object.keys(file.entries).length} verified entries, generation ${file.generation}. Awaiting verification: ${proposed.length}${proposed.length ? ' (' + proposed.join(', ') + ')' : ''}.`;
    if (pending.length) console.log(`Not release-ready. Proposed restrictions not yet enforced:\n  ${pending.join('\n  ')}`);
    if (check) {
      const committed = fs.readFileSync(outPath, 'utf8');
      if (committed !== JSON.stringify(file) + '\n') throw new Error('data/campsites/destinations.json is not the build of the ledger. Run node scripts/build-destinations.js.');
      if (pending.length) throw new Error('Release blocked: verify or withdraw the proposed restrictions above.');
      console.log(`Release-ready: ${summary}`);
    } else {
      fs.writeFileSync(outPath + '.tmp', JSON.stringify(file) + '\n');
      fs.renameSync(outPath + '.tmp', outPath);
      console.log(`Published ${summary}`);
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
