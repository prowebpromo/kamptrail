'use strict';
// Publishes frozen source records as a complete small catalogue, with the real build, in a temporary folder.
// Tests that expect exact facts about a named campsite use it, because the weekly refresh may move, rename, reprice
// or withdraw that campsite in the live files.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {publish} = require('../../scripts/build-search-index.js');
const live = path.resolve(__dirname, '../../data/campsites');

// data: {sites, merged: {ST: [features]}, agency: {ST: [features]}, sidecars: {file: content}}. sites are the reviewed
// index rows. They tell the build which id each listing was published under.
function publishFrozen(data) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-frozen-'));
  process.on('exit', () => fs.rmSync(folder, {recursive: true, force: true}));
  fs.mkdirSync(path.join(folder, 'agency'));
  const write = (name, value) => fs.writeFileSync(path.join(folder, name), JSON.stringify(value));
  const states = fs.readdirSync(live).filter(name => /^[A-Z]{2}_merged\.geojson$/.test(name)).map(name => name.slice(0, 2));
  for (const code of states) write(code + '_merged.geojson', {type: 'FeatureCollection', features: data.merged[code] || []});
  for (const [code, features] of Object.entries(data.agency)) write('agency/' + code + '.geojson', {type: 'FeatureCollection', features});
  write('agency/index.json', {version: 1, states: Object.keys(data.agency)});
  for (const [name, value] of Object.entries(data.sidecars)) write(name, value);
  if (data.ledger) write('identity-merges.json', data.ledger);
  write('index.json', {generated: '2026-12-24T00:00:00.000Z', total_sites: 0, states: states.map(state => ({state, count: 0})), version: '3.0'});
  write('search-index.json', {sites: data.sites});
  const log = console.log; console.log = () => {};
  try { publish(folder); } finally { console.log = log; }
  if (!fs.existsSync(path.join(folder, 'withdrawn.json'))) write('withdrawn.json', {version: 1, listings: []});
  const index = JSON.parse(fs.readFileSync(path.join(folder, 'search-index.json'), 'utf8'));
  return {folder, reviewed: data.sites, index, byId: new Map(index.sites.map(s => [s.id, s]))};
}
module.exports = {publishFrozen};
