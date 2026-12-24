#!/usr/bin/env node
'use strict';

// Which state each published listing is in, for search results (2.67.0).
// A listing's state files are download boxes, so the file a record came from is not its state. The state
// here comes from Census state boundaries. Only listings whose state differs from their nearest listed
// city's state are written, because the browser can repeat the nearest-city step itself.
// No network, no geocoding. A listing outside every state boundary is listed under "outside".
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const DataQuality = require('../data-quality.js');

const root = path.resolve(__dirname, '..');
let BOUNDS = null, PLACES = null;

function loadBoundaries(dir = path.join(root, 'data/reference/us-state-boundaries')) {
  const out = {};
  for (const file of fs.readdirSync(dir).filter(name => /^[A-Z]{2}\.geojson\.gz$/.test(name)).sort()) {
    const fc = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, file))).toString('utf8'));
    const polys = [];
    for (const f of fc.features) {
      const g = f.geometry;
      const list = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const rings of list) {
        let minX = 180, minY = 90, maxX = -180, maxY = -90;
        for (const [x, y] of rings[0]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        polys.push({rings, box: [minX, minY, maxX, maxY]});
      }
    }
    out[file.slice(0, 2)] = polys;
  }
  return out;
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inState(polys, x, y) {
  for (const p of polys) {
    const b = p.box;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
    if (!inRing(x, y, p.rings[0])) continue;
    let hole = false;
    for (let k = 1; k < p.rings.length; k++) if (inRing(x, y, p.rings[k])) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}
// The state whose boundary contains the point, trying the listing's own state files first. '' when none does.
function stateOf(site, bounds) {
  for (const code of site.states || []) if (bounds[code] && inState(bounds[code], site.lng, site.lat)) return code;
  for (const code of Object.keys(bounds)) if (!(site.states || []).includes(code) && inState(bounds[code], site.lng, site.lat)) return code;
  return '';
}
// The catalogue these states were read from: the hash of the index's own source file hashes.
const catalogueOf = index => crypto.createHash('sha256').update(JSON.stringify(index.source_sha256 || {}), 'utf8').digest('hex');

// options.partial is for fixtures with a few states. The release build requires all 50 boxes.
function buildSiteStates(index, places, bounds, options) {
  const exceptions = {}, boxes = {};
  let outside = 0;
  // One box per state, from its boundary. A listing outside the box is not in the state, so the browser can
  // rule a state out without searching the city list.
  for (const code of Object.keys(bounds).sort()) {
    const box = [180, 90, -180, -90];
    for (const p of bounds[code]) { box[0] = Math.min(box[0], p.box[0]); box[1] = Math.min(box[1], p.box[1]); box[2] = Math.max(box[2], p.box[2]); box[3] = Math.max(box[3], p.box[3]); }
    boxes[code] = box;
  }
  for (const site of index.sites) {
    const state = stateOf(site, bounds), near = DataQuality.nearestPlace(places, site.lat, site.lng);
    if (!state) outside++;
    if (near && near.place.state === state) continue;
    // Every id the listing has been published under, so a listing shown under a member's id resolves too.
    (exceptions[state || 'outside'] ||= []).push(site.id, ...(site.legacy_ids || []));
  }
  const sorted = Object.fromEntries(Object.keys(exceptions).sort().map(key => [key, [...new Set(exceptions[key])].sort()]));
  const data = {version: 1, source: 'U.S. Census Bureau state boundaries; nearest city from data/places-us.json', catalogue: catalogueOf(index), count: index.sites.length, outside, boxes, exceptions: sorted};
  if (!DataQuality.validSiteStates(data, options)) throw new Error('Site state file failed its own validation');
  return data;
}
function fromRepository(index) {
  BOUNDS ||= loadBoundaries();
  PLACES ||= JSON.parse(fs.readFileSync(path.join(root, 'data/places-us.json'), 'utf8')).places;
  return buildSiteStates(index, PLACES, BOUNDS);
}

if (require.main === module) {
  const file = path.join(root, 'data/campsites/search-index.json'), output = path.join(root, 'data/campsites/site-states.json');
  try {
    const data = fromRepository(JSON.parse(fs.readFileSync(file, 'utf8')));
    fs.writeFileSync(output, JSON.stringify(data) + '\n');
    const listed = Object.values(data.exceptions).reduce((n, ids) => n + ids.length, 0);
    console.log(`Site states: ${data.count.toLocaleString('en-US')} listings, ${listed.toLocaleString('en-US')} ids listed as exceptions, ${data.outside.toLocaleString('en-US')} outside every state boundary (${fs.statSync(output).size.toLocaleString('en-US')} bytes).`);
  } catch (error) {
    console.error(`Site state build failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {loadBoundaries, stateOf, buildSiteStates, fromRepository, catalogueOf};
