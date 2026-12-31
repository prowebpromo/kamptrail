#!/usr/bin/env node
'use strict';
// Attach Boondock or Bust's reviewed dump station facts to the exact OpenStreetMap stations KampTrail already serves.
//
//   node scripts/build-dump-reviews.js                 fetch the public finder feed and rebuild data/services/dump-reviews.json
//   node scripts/build-dump-reviews.js --feed <file>   build from a saved copy of the feed
//   ... --allow-shrink                                 accept a file with far fewer reviews, after a person has looked at why
//
// One way: the finder on boondockorbust.com owns these facts. Nothing is written back, and nothing is added to the map.
// Only reviewed records are read. Unreviewed imports in the same feed are ignored. A record counts as reviewed when either:
//   its source is the editorial review label, or
//   the finder's field editor corrected it. That editor keeps the import's source label and snapshot date, so the review shows
//   as an operator link in place of the import's own, plus notes that end with the date the operator's page was read.
//
// A review attaches by identity, never by name or nearness:
//   osm_id        the finder record carries the OSM element's own type and id
//   source_point  both records come from OpenStreetMap, the element is a node, the points are equal to six decimals,
//                and nothing else in the finder's dump records or KampTrail's served stations sits on that point
// Everything else is left out and counted. A refused fetch is tried again. A failed fetch, a bad feed or a sharp drop raises before anything is written.
const fs = require('node:fs');
const path = require('node:path');
const Services = require('../services.js');
const {withRetries} = require('./bob-fetch.js');
const root = path.resolve(__dirname, '..');
const FEED = 'https://boondockorbust.com/wp-json/bobwf/v2/locations';
const FINDER = 'https://boondockorbust.com/rv-water-dump-station-finder/';
const EDITORIAL = 'Boondock or Bust editorial review';
const MAX_FEED = 32 * 1024 * 1024, MIN_FEED_RECORDS = 5000, KEEP_SHARE = 0.8;
// Finder placeholders mean "nothing recorded". They are not evidence.
const PLACEHOLDERS = [/^Price not (?:reported|verified)\.?$/i, /^Source fee field: .*Confirm current price\.?$/i, /^Hours and seasonal access not reported\.?$/i, /^Hours not verified\.?$/i, /^Source-listed dump station\. Water service and visitor eligibility are not established by this record\.?$/i];
const invariant = (ok, message) => { if (!ok) throw new Error(message); };
const clean = (value, max) => {
  const text = String(value ?? '').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
  if (!text || PLACEHOLDERS.some(p => p.test(text))) return '';
  invariant(Buffer.byteLength(text) <= max, `Review text over ${max} bytes: ${text.slice(0, 60)}`);
  return text;
};
const day = value => /^\d{4}-\d\d-\d\d$/.test(value || '') ? value : '';
// "Read 2026-12-29." closes the notes of a review. The later of that date and the snapshot is when the facts were last read.
const readDay = record => day(/\bRead (\d{4}-\d\d-\d\d)\.$/.exec(String(record.notes ?? '').trim())?.[1]);
const IMPORT_HOST = /^https?:\/\/(?:[^/]+\.)?whimtrav\.com(?:[/?#]|$)/i;
const isReviewed = record => record.source === EDITORIAL || (/^WhimTrav \//.test(record.source || '') && !!readDay(record) && /^https:\/\//.test(record.source_url || '') && !IMPORT_HOST.test(record.source_url));
const point = (lng, lat) => `${Number(lng).toFixed(6)},${Number(lat).toFixed(6)}`;

function osmIdentity(record) {
  if (record.original_source !== 'osm') return null;
  const m = /^osm_([wr]?)([1-9]\d*)$/.exec(record.source_record_id || '');
  return m ? `osm:${{'': 'node', w: 'way', r: 'relation'}[m[1]]}:${m[2]}` : null;
}
function meters(a, b) {
  const p = Math.PI / 180, h = Math.sin((b[1] - a[1]) * p / 2) ** 2 + Math.cos(a[1] * p) * Math.cos(b[1] * p) * Math.sin((b[0] - a[0]) * p / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
// Unreviewed dump pins within 100 m of a station reviewed as closed. OpenStreetMap often maps several at one campground.
// The pin gets no status of its own. It only points at the nearest closed station, with the distance between them.
// Worked out here and not in the browser, so the note cannot come and go at the edge of a map view or a search radius.
function besideClosed(records, stations) {
  const closed = Object.keys(records).filter(id => records[id].status === 'closed').map(id => stations.get(id)), beside = {};
  for (const id of [...stations.keys()].sort()) {
    if (records[id]) continue;
    const at = stations.get(id).coordinates;
    const near = closed.map(c => ({id: c.id, meters: meters(at, c.coordinates)})).filter(n => n.meters <= Services.BESIDE_METERS).sort((a, b) => a.meters - b.meters || (a.id < b.id ? -1 : 1))[0];
    if (near) beside[id] = {id: near.id, meters: Math.round(near.meters)};
  }
  return beside;
}
function review(record, match) {
  const out = {match, finder_id: record.id, status: record.status, access: record.access, reviewed: [day(record.snapshot), readDay(record)].sort().pop()};
  for (const [key, max] of [['name', 120], ['price', 240], ['hours', 480], ['notes', 900]]) { const v = clean(record[key], max); if (v && !(key === 'name' && /^dump station$/i.test(v))) out[key] = v; }
  if (record.status === 'closed') {
    if (record.closure_type) out.closure_type = record.closure_type;
    if (day(record.closure_effective_date)) out.closure_effective_date = record.closure_effective_date;
  }
  const url = clean(record.source_url, 2048); if (/^https:\/\//.test(url)) out.source_url = url;
  return out;
}
function build(feed, items) {
  invariant(feed && Array.isArray(feed.records) && feed.records.length >= MIN_FEED_RECORDS && new Set(feed.records.map(r => r.id)).size === feed.records.length, 'Finder feed is missing, short or has duplicate ids');
  const stations = new Map(items.filter(i => i.categories.includes('dump')).map(i => [i.id, i]));
  const byPoint = new Map(), finderAt = new Map();
  for (const i of items) { const k = point(...i.coordinates); byPoint.set(k, [...(byPoint.get(k) || []), i.id]); }
  const reviewed = feed.records.filter(r => isReviewed(r) && Array.isArray(r.services) && r.services.includes('dump') && ['listed', 'closed'].includes(r.status));
  // Uniqueness is judged against every finder dump or OpenStreetMap record, reviewed or not, whatever its source.
  for (const r of feed.records) if (Array.isArray(r.services) && (r.services.includes('dump') || r.original_source === 'osm') && Number.isFinite(r.lat) && Number.isFinite(r.lon)) { const k = point(r.lon, r.lat); finderAt.set(k, (finderAt.get(k) || 0) + 1); }
  const claims = new Map(), counts = {reviewed: reviewed.length, osm_id: 0, source_point: 0, not_served: 0, conflicting: 0};
  for (const r of reviewed) {
    const own = osmIdentity(r); let id = null, match = null;
    if (own) { if (stations.has(own)) { id = own; match = 'osm_id'; } }
    else if (r.original_source === 'osm') {
      const k = point(r.lon, r.lat), here = byPoint.get(k) || [];
      if (here.length === 1 && finderAt.get(k) === 1 && stations.get(here[0])?.osm_type === 'node') { id = here[0]; match = 'source_point'; }
    }
    if (!id) { counts.not_served++; continue; }
    claims.set(id, [...(claims.get(id) || []), review(r, match)]);
  }
  const records = {};
  for (const [id, list] of [...claims].sort((a, b) => a[0] < b[0] ? -1 : 1)) {
    // An element's own id outranks a shared point. Two claims of the same kind say different things about one station: use neither.
    const direct = list.filter(x => x.match === 'osm_id'), use = direct.length ? direct : list;
    if (use.length !== 1) { counts.conflicting += list.length; continue; }
    records[id] = use[0]; counts[use[0].match]++;
  }
  return {records, counts, beside: besideClosed(records, stations)};
}
function servedItems(dir = path.join(root, 'data/services')) {
  const manifest = Services.validateManifest(JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')));
  return manifest.shards.flatMap(s => JSON.parse(fs.readFileSync(path.join(dir, s.url), 'utf8')).items);
}
function wrap(feed, records, retrieved, beside = {}) {
  return Services.validateReviews({version: 1, source: {name: 'Boondock or Bust', url: FINDER, license: 'ODbL-1.0', feed_revision: Number.isSafeInteger(feed.revision) ? feed.revision : null}, retrieved_at: retrieved, count: Object.keys(records).length, beside, records});
}
const encode = data => { const {records, ...head} = data; return JSON.stringify(head).slice(0, -1) + ',"records":{\n' + Object.entries(records).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}}\n'; };

async function fetchFeed(options) {
  // A new time limit for each try.
  const r = await withRetries(() => fetch(FEED, {redirect: 'error', headers: {accept: 'application/json', 'user-agent': 'KampTrail-data-refresh (+https://kamptrail.com/)'}, signal: AbortSignal.timeout(90000)}), options);
  invariant(r.ok && /json/.test(r.headers.get('content-type') || ''), `Finder feed unavailable: HTTP ${r.status}`);
  const text = await r.text(); invariant(Buffer.byteLength(text) <= MAX_FEED, 'Finder feed over its size limit');
  return JSON.parse(text);
}
async function main(argv) {
  const at = argv.indexOf('--feed'), file = path.join(root, 'data/services/dump-reviews.json');
  const feed = at >= 0 ? JSON.parse(fs.readFileSync(argv[at + 1], 'utf8')) : await fetchFeed();
  const {records, counts, beside} = build(feed, servedItems());
  const next = wrap(feed, records, new Date().toISOString().slice(0, 19) + 'Z', beside);
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  invariant(next.count > 0 && (!old || argv.includes('--allow-shrink') || next.count >= old.count * KEEP_SHARE), `Reviews fell from ${old?.count} to ${next.count}; saved file kept`);
  console.log(JSON.stringify({...counts, beside: Object.keys(beside).length}));
  if (old && JSON.stringify([old.records, old.beside]) === JSON.stringify([next.records, next.beside])) { console.log(`dump reviews: ${next.count}, unchanged`); return; }
  const raw = encode(next); invariant(Buffer.byteLength(raw) <= Services.REVIEW_LIMIT, 'Reviews over the client size limit');
  fs.writeFileSync(file + '.tmp', raw); fs.renameSync(file + '.tmp', file);
  console.log(`dump reviews: ${next.count} stations, ${Buffer.byteLength(raw)} bytes`);
}
module.exports = {fetchFeed, build, wrap, encode, osmIdentity, isReviewed, meters, EDITORIAL};
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
