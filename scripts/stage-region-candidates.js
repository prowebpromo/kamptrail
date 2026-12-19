#!/usr/bin/env node
'use strict';
// Offline only. Read one complete batch from stdin, emit review data to stdout.
// This staging envelope deliberately fails build-hikes.js's published ledger schema.
const fs = require('node:fs');
const regions = ['zion', 'moab', 'gunnison'];
const scopes = ['campground', 'campground_approach', 'road_segment', 'trailhead_parking', 'hiking_access'];
const fields = ['identity', 'arrival', 'access', 'vehicle_fit', 'fees', 'season', 'road_status', 'parking', 'permits', 'distance'];

function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function shape(value, keys, where) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(k => keys.includes(k)), where + ': unexpected field or record type');
}

const text = s => typeof s === 'string' && s.trim() === s && s.length > 0 && !/[\x00-\x1f\x7f]/.test(s);
function evidence(item, where, today) {
  shape(item, ['scope', 'field', 'url', 'retrieved', 'quote'], where);
  const {scope, field, url, retrieved, quote} = item;
  requireValue(scopes.includes(scope) && fields.includes(field), where + ': bad scope or field');
  requireValue(text(quote), where + ': missing source excerpt');
  let source;
  try { source = new URL(url); } catch { /* rejected below */ }
  requireValue(text(url) && /^https:\/\//.test(url) && source?.protocol === 'https:' &&
    !source.username && !source.password, where + ': expected an HTTPS source without credentials');
  requireValue(text(retrieved) && /^\d{4}-\d{2}-\d{2}$/.test(retrieved) &&
    Number.isFinite(Date.parse(retrieved)) && new Date(retrieved).toISOString().slice(0, 10) === retrieved &&
    retrieved <= today, where + ': invalid or future retrieval date');
  return {scope, field, url, retrieved, quote};
}

function stage(batch) {
  shape(batch, ['candidate_version', 'candidates'], 'batch');
  requireValue(batch.candidate_version === 1 && Array.isArray(batch.candidates) && batch.candidates.length,
    'expected candidate_version 1 and a nonempty candidates array');
  const today = new Date().toISOString().slice(0, 10), seen = new Set();
  const queue = batch.candidates.map((row, i) => {
    const where = 'candidates[' + i + ']';
    shape(row, ['region', 'key', 'kind', 'name', 'candidate_point', 'evidence'], where);
    const {region, key, kind, name, candidate_point = null, evidence: sources} = row;
    requireValue(regions.includes(region), where + ': region outside candidate gate');
    requireValue(['hike', 'arrival', 'campground'].includes(kind), where + ': invalid kind');
    requireValue(text(name) && text(key) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key), where + ': bad name or key');
    const id = ['candidate', region, kind, key].join(':');
    requireValue(!seen.has(id), where + ': duplicate ' + id);
    seen.add(id);
    requireValue(candidate_point === null || (Array.isArray(candidate_point) && candidate_point.length === 2 &&
      candidate_point.every(Number.isFinite) && Math.abs(candidate_point[0]) <= 90 && Math.abs(candidate_point[1]) <= 180),
      where + ': candidate_point must be null or [latitude, longitude]');
    requireValue(Array.isArray(sources) && sources.length, where + ': evidence required');
    return {id, region, kind, name, status: 'UNKNOWN', routable: false, point: null,
      findings: Object.fromEntries(fields.map(field => [field, 'UNKNOWN'])),
      unreviewed: {candidate_point, evidence: sources.map((e, j) => evidence(e, where + '.evidence[' + j + ']', today))}};
  });
  return {review_queue_version: 1, queue};
}

module.exports = {stage};
if (require.main === module) {
  try {
    requireValue(process.argv.length === 2, 'use stdin only: node scripts/stage-region-candidates.js < candidates.json');
    const result = stage(JSON.parse(fs.readFileSync(0, 'utf8')));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    console.error('Batch rejected: ' + error.message);
    process.exitCode = 1;
  }
}
