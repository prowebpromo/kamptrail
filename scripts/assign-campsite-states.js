#!/usr/bin/env node
'use strict';
// One state file per campsite record (2.69.0).
// The fetchers ask OpenStreetMap for a rectangle around each state, and rectangles overlap neighbours, Canada and
// Mexico. This step runs after the state files are merged. It files each record once, in the state whose Census
// boundary holds its point, and leaves out records outside all 50 states.
// One exception: the app withholds a campsite that shares a file with an unclassified record at the same place. A record
// that would be withheld in its own state's file, but is visible from the file it came from, stays in that file.
// Its state label and its place in the counts still come from the boundary.
// Run it after scripts/merge_all_states.js. A state file filled only from its own sources lacks the records a
// neighbour's source holds for it, so a missing record stops this step with every file unchanged.
// Filing keeps one copy of each record. Source records merged only into a copy that is not kept are attached to the kept
// one. Source records merged into a record outside the 50 states, but inside a state themselves, are filed on their own.
// The result is checked again before anything is written.
// Left out records are logged with their id, name and point. No listing id is changed. No network.
const fs = require('node:fs');
const path = require('node:path');
const DataQuality = require('../data-quality.js');
const {loadBoundaries, stateOf} = require('./build-site-states.js');
const {CampsiteMerger} = require('./merge_campsite_data.js');

const root = path.resolve(__dirname, '..');
const LOG = 'data/sources/outside-50-states.json';
const MAX_NEW_OUTSIDE_SHARE = 0.05; // A bad boundary or coordinate file must not empty the catalogue.
const text = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const files = directory => fs.readdirSync(directory).filter(name => /^[A-Z]{2}_merged\.geojson$/.test(name)).sort();

function validateLog(data) {
  if (data?.version !== 1 || !Array.isArray(data.listings)) throw new Error('Invalid outside-50-states log');
  const seen = new Set();
  for (const row of data.listings) {
    if (!row || typeof row.id !== 'string' || !row.id.trim() || seen.has(row.id) || (row.name !== null && typeof row.name !== 'string')
      || !Number.isFinite(row.lat) || !Number.isFinite(row.lng) || !Array.isArray(row.files) || !row.files.length || row.files.some(code => !/^[A-Z]{2}$/.test(code))
      || !/^\d{4}-\d{2}-\d{2}$/.test(row.first_left_out)) throw new Error('Invalid outside-50-states log entry');
    seen.add(row.id);
  }
  return data;
}

// The copies of one record differ mainly in retrieval time. A copy merged with more source records knows more, then
// the copy already in the right state file, then the newest, then the first state in order.
function bestCopy(copies, state) {
  const members = copy => copy.feature.properties.source_ids?.length || 0, taken = copy => String(copy.feature.properties.source_retrieved_at || '');
  return [...copies].sort((a, b) => members(b) - members(a) || (b.state === state) - (a.state === state) || text(taken(b), taken(a)) || text(a.state, b.state))[0];
}

// The kept copy of a record names every source record that any copy of it was merged with, unless another record holds it.
function attachMembers(copies, out) {
  const held = new Set(), at = new Map(), attached = [];
  for (const [state, features] of out) features.forEach((feature, i) => {
    at.set(feature.properties.id, {state, i});
    for (const id of [feature.properties.id, ...(feature.properties.source_ids || [])]) held.add(id);
  });
  for (const [host, list] of copies) {
    if (list.length < 2 || !at.has(host)) continue;
    const {state, i} = at.get(host);
    for (const {feature: {properties: other}} of list) {
      const added = (other.source_ids || []).filter(id => !held.has(id));
      if (!added.length) continue;
      const features = out.get(state), p = features[i].properties, union = key => [...new Set([...(p[key] || []), ...(other[key] || [])])];
      const evidence = (other.member_evidence || []).filter(row => added.includes(row.source_record_id));
      features[i] = {...features[i], properties: {...p, source_ids: [...(p.source_ids || [host]), ...added], sources: union('sources'), data_conflicts: union('data_conflicts'),
        ...(evidence.length ? {member_evidence: [...(p.member_evidence || []), ...evidence]} : {}),
        // A member's private or closed access keeps holding the listing back, as it does in the merge.
        ...(!p.access && !p.access_hold && added.includes(other.access_hold?.source_record_id) ? {access_hold: other.access_hold} : {})}};
      for (const id of added) { held.add(id); attached.push({id, host}); }
    }
  }
  return attached;
}

// A source record inside a state that is still in no file was merged into a record outside the 50 states. It is filed as itself.
function fileAlone(sources, out, bounds) {
  const merger = new CampsiteMerger(), missing = new Map(unfiled(sources, [...out].map(([state, features]) => ({state, features})), bounds).map(row => [row.id, row])), alone = [];
  for (const {state: from, features} of missing.size ? sources : []) for (const original of features) {
    if (!merger.validFeature(original)) continue;
    const row = missing.get(merger.stableId(original));
    if (!row || row.source !== from || !out.has(row.state)) continue;
    missing.delete(row.id);
    const feature = merger.prepare(original), p = feature.properties, source = p.source || (p.facility_id != null ? 'recreation.gov' : 'openstreetmap');
    out.get(row.state).push({...feature, properties: {...p, source, sources: p.sources || [source], state: row.state}});
    alone.push({id: row.id, state: row.state});
  }
  return alone;
}

// collections: [{state, features}]. Returns the same states, each holding only its own records.
// admits(state, features) gives the ids the app would show from that file. Without it nothing is held back.
// sources: the saved source records, to file one whose merged record stands outside the 50 states.
function assign(collections, bounds, previousLog = {version: 1, listings: []}, today = new Date().toISOString().slice(0, 10), admits = null, sources = []) {
  validateLog(previousLog);
  const copies = new Map(), out = new Map(collections.map(row => [row.state, []])), log = new Map(previousLog.listings.map(row => [row.id, row]));
  for (const {state, features} of collections) for (const feature of features) {
    const id = feature?.properties?.id, point = feature?.geometry?.coordinates;
    if (typeof id !== 'string' || !id || !Array.isArray(point) || !point.every(Number.isFinite)) throw new Error(`Record without an id or point in ${state}`);
    if (!copies.has(id)) copies.set(id, []);
    copies.get(id).push({state, feature});
  }
  const changes = {single: 0, reduced: 0, moved: [], held: [], outside: [], attached: [], alone: []}, elsewhere = new Map();
  for (const [id, list] of copies) {
    const from = [...new Set(list.map(copy => copy.state))].sort();
    const at = copy => { const [lng, lat] = copy.feature.geometry.coordinates; return stateOf({states: from, lng, lat}, bounds); };
    // Copies fetched minutes apart can hold different points if the record was edited in between. Use the newest.
    const newest = [...list].sort((a, b) => text(String(b.feature.properties.source_retrieved_at || ''), String(a.feature.properties.source_retrieved_at || '')) || text(a.state, b.state))[0];
    const state = at(newest), [lng, lat] = newest.feature.geometry.coordinates;
    if (!state) {
      changes.outside.push(id);
      const old = log.get(id);
      log.set(id, {id, name: newest.feature.properties.name || null, lat, lng, files: old ? [...new Set([...old.files, ...from])].sort() : from, first_left_out: old?.first_left_out || today});
      continue;
    }
    log.delete(id);
    const same = list.filter(copy => JSON.stringify(copy.feature.geometry.coordinates) === JSON.stringify(newest.feature.geometry.coordinates));
    const {feature} = bestCopy(same, state);
    if (!out.has(state)) throw new Error(`No state file for ${state} (${id})`);
    out.get(state).push(feature.properties.state === state ? feature : {...feature, properties: {...feature.properties, state}});
    if (from.some(code => code !== state)) elsewhere.set(id, {from, state, list: same});
    if (!from.includes(state)) changes.moved.push({id, from, to: state}); else if (from.length > 1) changes.reduced++; else changes.single++;
  }
  if (changes.outside.length > copies.size * MAX_NEW_OUTSIDE_SHARE) throw new Error(`${changes.outside.length} of ${copies.size} records are outside all states; nothing written`);
  if (admits) {
    const original = new Map(collections.map(row => [row.state, row.features])), shown = new Map();
    const visible = (key, state, features) => { if (!shown.has(key)) shown.set(key, admits(state, features)); return shown.get(key); };
    for (const [id, {from, state, list}] of [...elsewhere].sort((a, b) => text(a[0], b[0]))) {
      if (visible('own ' + state, state, out.get(state)).has(id)) continue;
      const host = from.find(code => code !== state && list.some(copy => copy.state === code) && visible('from ' + code, code, original.get(code)).has(id));
      if (!host) continue;
      changes.held.push({id, file: host, state});
      changes.moved = changes.moved.filter(row => row.id !== id);
    }
    for (const {id, file, state} of changes.held) {
      out.set(state, out.get(state).filter(feature => feature.properties.id !== id));
      const {feature} = elsewhere.get(id).list.find(copy => copy.state === file);
      out.get(file).push({...feature, properties: {...feature.properties, state}});
    }
  }
  changes.attached = attachMembers(copies, out);
  changes.alone = fileAlone(sources, out, bounds);
  // Records keep their place in a file they were already in. A record new to a file goes to its end.
  const places = new Map(collections.map(({state, features}) => [state, new Map(features.map((feature, i) => [feature.properties.id, i]))]));
  const order = (state, feature) => places.get(state).get(feature.properties.id) ?? Infinity;
  return {collections: [...out].map(([state, features]) => ({state, features: features.sort((a, b) => (order(state, a) === order(state, b) ? 0 : order(state, a) - order(state, b)) || text(a.properties.id, b.properties.id))})),
    log: {version: 1, note: 'Records a state download box caught outside the 50 states, by Census boundary. Not published.', listings: [...log.values()].sort((a, b) => text(a.id, b.id))}, changes, records: copies.size};
}

// What the app shows from one state file and its agency file, by the same rule the index and the map use.
function shownFrom(directory) {
  const read = name => { const file = path.join(directory, name); return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; };
  const siteDetails = read('ridb-sites.json')?.facilities, amenityDetails = read('ridb-amenities.json');
  return (state, features) => new Set(DataQuality.publicationCandidates([...features, ...(read(`agency/${state}.geojson`)?.features || [])],
    {state, ...(siteDetails ? {siteDetails} : {}), ...(amenityDetails ? {amenityDetails} : {})}).map(feature => feature.properties.id));
}

// Records in the saved source files, inside a state, that no state file holds as itself or as a merged member.
// sources and collections: [{state, features}]
function unfiled(sources, collections, bounds) {
  const merger = new CampsiteMerger(), held = new Set(), missing = new Map();
  for (const {features} of collections) for (const {properties: p} of features) for (const id of [p.id, ...(p.source_ids || [])]) held.add(id);
  for (const {state, features} of sources) for (const feature of features) {
    if (!merger.validFeature(feature)) continue;
    const id = merger.stableId(feature), [lng, lat] = feature.geometry.coordinates;
    if (held.has(id) || missing.has(id)) continue;
    const home = stateOf({states: [state], lng, lat}, bounds);
    if (home) missing.set(id, {id, source: state, state: home});
  }
  return [...missing.values()];
}

// The same saved files the merge reads: Recreation.gov (or its older "(1)" copy) and OpenStreetMap.
function savedSources(directory, states) {
  const read = file => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).features || [] : [], osm = path.join(directory, '../opencampingmap');
  return states.flatMap(state => {
    const own = read(path.join(directory, `${state}.geojson`));
    return [{state, features: own.length ? own : read(path.join(directory, `${state}(1).geojson`))}, {state, features: read(path.join(osm, `${state}.geojson`))}];
  });
}

function run(directory = path.join(root, 'data/campsites'), logFile = path.join(root, LOG), today) {
  const names = files(directory);
  if (names.length !== 50) throw new Error(`Expected 50 saved state files; found ${names.length}. Nothing written.`);
  const saved = new Map(names.map(name => [name.slice(0, 2), JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8'))]));
  for (const [state, data] of saved) if (data?.type !== 'FeatureCollection' || !Array.isArray(data.features)) throw new Error(`Invalid state file: ${state}`);
  const bounds = loadBoundaries(), collections = [...saved].map(([state, data]) => ({state, features: data.features}));
  const sources = savedSources(directory, [...saved.keys()]);
  const complete = (rows, problem, advice = '') => {
    const missing = unfiled(sources, rows, bounds);
    if (missing.length) throw new Error(`${missing.length} saved source records ${problem}, for example ${missing.slice(0, 5).map(row => `${row.id} (${row.source} source, in ${row.state})`).join(', ')}.${advice} Nothing written.`);
  };
  complete(collections, 'are in no state file', ' Run scripts/merge_all_states.js first.');
  const previous = fs.existsSync(logFile) ? JSON.parse(fs.readFileSync(logFile, 'utf8')) : undefined;
  const result = assign(collections, bounds, previous, today, shownFrom(directory), sources);
  complete(result.collections, 'would be dropped by filing');
  const empty = result.collections.filter(row => !row.features.length).map(row => row.state);
  if (empty.length) throw new Error(`No records left for ${empty.join(', ')}; nothing written`);
  const writes = result.collections.map(({state, features}) => [path.join(directory, `${state}_merged.geojson`), JSON.stringify({...saved.get(state), features}, null, 2)]);
  writes.push([logFile, JSON.stringify(result.log, null, 1) + '\n']);
  for (const [file, body] of writes) fs.writeFileSync(file + '.tmp', body);
  for (const [file] of writes) fs.renameSync(file + '.tmp', file);
  return result;
}

if (require.main === module) {
  try {
    const {changes, records} = run();
    console.log(`State files: ${records.toLocaleString('en-US')} records, ${changes.reduced.toLocaleString('en-US')} were in more than one file, ${changes.moved.length} moved to their own state, ${changes.held.length} held in a neighbour's file, ${changes.outside.length.toLocaleString('en-US')} outside the 50 states left out, ${changes.attached.length} source records attached from another copy, ${changes.alone.length} filed on their own.`);
  } catch (error) { console.error('State assignment failed: ' + error.message); process.exitCode = 1; }
}
module.exports = {assign, run, unfiled, shownFrom, bestCopy, validateLog, LOG};
