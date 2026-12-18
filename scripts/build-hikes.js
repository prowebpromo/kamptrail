#!/usr/bin/env node
'use strict';
// 2.63.0: publish reviewed hikes. docs/hikes/ledger.json -> data/hikes/hikes.json.
// Only hikes with status verified and a review publish. Arrivals publish with their state. A pending arrival
// publishes without any point, and unverified candidate or reference points never leave the ledger. A record
// marked as a synthetic test fixture stops the build. --check-release fails when the published file is stale.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const LEDGER = path.join(root, 'docs/hikes/ledger.json'), OUT = path.join(root, 'data/hikes/hikes.json');
const SCOPES = ['campground', 'campground_approach', 'road_segment', 'trailhead_parking', 'hiking_access'];
const KINDS = ['enforceable', 'advisory', 'unknown', 'disputed'];
const MODES = ['walk_from_camp', 'drive_unhitched', 'park_and_shuttle'];
const DISTANCE_TYPES = ['round_trip', 'one_way', 'loop', 'unstated'];
const validPoint = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

function build(ledger) {
  const problems = [];
  const err = m => problems.push(m);
  if (ledger?.version !== 1) err('ledger version must be 1');
  const json = JSON.stringify(ledger);
  if (/synthetic_test_fixture/.test(json)) err('the ledger contains a synthetic test fixture');
  const arrivals = {}, hikes = {};
  for (const [id, a] of Object.entries(ledger.arrivals || {})) {
    if (!/^arrival:[a-z0-9-]+:[a-z0-9-]+$/.test(id)) err(`${id}: bad arrival id`);
    if (!['verified', 'pending', 'disputed'].includes(a.state)) err(`${id}: state ${a.state}`);
    if (a.state === 'verified' && (!validPoint(a.point) || !a.review?.reviewer)) err(`${id}: a verified arrival needs a point and a review`);
    for (const r of a.restrictions || []) {
      if (!SCOPES.includes(r.scope) || !KINDS.includes(r.kind)) err(`${id}: restriction scope ${r.scope} kind ${r.kind}`);
      if (r.kind === 'enforceable' && !(r.evidence || []).length) err(`${id}: an enforceable restriction needs evidence`);
    }
    const out = {name: a.name, kind: a.kind, operator: a.operator, state: a.state,
      point: a.state === 'verified' ? a.point : null, pending_reason: a.state === 'verified' ? undefined : a.pending_reason || '',
      fees: a.fees || [], schedule: a.schedule || [], conditions: a.conditions || [], restrictions: a.restrictions || [], notes: a.notes || [], evidence: a.evidence || []};
    arrivals[id] = JSON.parse(JSON.stringify(out));
  }
  for (const [id, h] of Object.entries(ledger.hikes || {})) {
    if (!/^hike:[a-z0-9-]+:[a-z0-9-]+$/.test(id)) err(`${id}: bad hike id`);
    if (!ledger.regions?.[h.region]) err(`${id}: unknown region ${h.region}`);
    if (!DISTANCE_TYPES.includes(h.distance?.type)) err(`${id}: distance type ${h.distance?.type}`);
    if (!(h.distance?.evidence || []).length) err(`${id}: distance needs evidence`);
    for (const a of h.access || []) {
      if (!MODES.includes(a.mode)) err(`${id}: access mode ${a.mode}`);
      if (a.mode === 'walk_from_camp' && !/^ridb:\d+$|^[a-z]+:/.test(a.campground || '')) err(`${id}: walk_from_camp needs the campground it starts from`);
      if (a.mode !== 'walk_from_camp' && !ledger.arrivals?.[a.arrival]) err(`${id}: access names unknown arrival ${a.arrival}`);
    }
    if (h.status !== 'verified') continue;
    if (!h.review?.reviewer) { err(`${id}: verified without a review`); continue; }
    hikes[id] = JSON.parse(JSON.stringify({name: h.name, agency: h.agency, region: h.region, distance: h.distance, elevation_gain: h.elevation_gain || null,
      elevation_note: h.elevation_note, access: h.access, permits: h.permits || [], evidence: h.evidence || [], review: h.review}));
  }
  const regions = JSON.parse(JSON.stringify(ledger.regions || {}));
  // Seasons and closures are read in the region's own time zone, so every region names one (an IANA zone).
  for (const [id, r] of Object.entries(regions)) {
    try { if (!r.timezone) throw 0; new Intl.DateTimeFormat('en-US', {timeZone: r.timezone}); } catch { err(`${id}: region needs a valid IANA timezone`); }
  }
  const campgrounds = JSON.parse(JSON.stringify(ledger.campgrounds || {}));
  const body = {regions, campgrounds, arrivals, hikes};
  const generation = crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
  return {problems, published: {version: 1, generation, source: 'docs/hikes/ledger.json (reviewed)', ...body}};
}

if (require.main === module) {
  const {problems, published} = build(JSON.parse(fs.readFileSync(LEDGER, 'utf8')));
  if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
  const text = JSON.stringify(published) + '\n';
  if (process.argv.includes('--check-release')) {
    const current = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (current !== text) { console.error('data/hikes/hikes.json is not the build of docs/hikes/ledger.json. Run node scripts/build-hikes.js.'); process.exit(1); }
    console.log(`Hikes release-ready: ${Object.keys(published.hikes).length} hikes, ${Object.keys(published.arrivals).length} arrivals, generation ${published.generation}`);
  } else {
    fs.mkdirSync(path.dirname(OUT), {recursive: true}); fs.writeFileSync(OUT, text);
    console.log(`Wrote ${Object.keys(published.hikes).length} hikes, ${Object.keys(published.arrivals).length} arrivals, generation ${published.generation}`);
  }
}
module.exports = {build};
