'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const {build} = require('../scripts/build-destinations.js');

const index = {sites: [{id: 'ridb:1', legacy_ids: ['usfs:9']}, {id: 'ridb:2'}]};
const e = (state, extra = {}) => ({state, reason: 'Why', evidence: ['A source'], verified_by: 'Codex', verified_at: '2026-12-17', ...extra});

test('only verified entries are published, and the published file passes the app validator', () => {
  const {file, proposed} = build({version: 1, entries: {'ridb:1': e('disputed'), 'ridb:2': e('map_point', {verified_by: ''})}}, index);
  assert.deepEqual(Object.keys(file.entries), ['ridb:1']);
  assert.deepEqual(proposed, ['ridb:2']);
  assert.match(file.generation, /^[0-9a-f]{16}$/);
});

test('the build stops on an unknown id, a second entry for one listing, a missing reason, evidence or arrival point', () => {
  for (const [entries, message] of [
    [{'ridb:404': e('disputed')}, /not a published listing/],
    [{'ridb:1': e('disputed'), 'usfs:9': e('map_point')}, /already has an entry/],
    [{'ridb:1': e('disputed', {reason: ' '})}, /no reason/],
    [{'ridb:1': e('disputed', {evidence: []})}, /no evidence/],
    [{'ridb:1': e('arrival')}, /validator/],
    [{'ridb:1': e('elsewhere')}, /unknown state/],
  ]) assert.throws(() => build({version: 1, entries}, index), message);
});

test('an entry keyed by a legacy id is accepted for its host', () => {
  const {file} = build({version: 1, entries: {'usfs:9': e('disputed')}}, index);
  assert.deepEqual(Object.keys(file.entries), ['ridb:1']);
  assert.equal(file.entries['ridb:1'].ledger_key, 'usfs:9');
});

test('the proposed ledger in the repository builds against the published catalogue, with nothing published until verified', () => {
  const root = path.join(__dirname, '..');
  const ledger = JSON.parse(fs.readFileSync(path.join(root, 'docs/destinations/ledger.json'), 'utf8'));
  const catalogue = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/search-index.json'), 'utf8'));
  const {file, proposed} = build(ledger, catalogue);
  const published = JSON.parse(fs.readFileSync(path.join(root, 'data/campsites/destinations.json'), 'utf8'));
  assert.deepEqual(published, file, 'data/campsites/destinations.json is rebuilt from the ledger');
  assert.equal(proposed.length + Object.keys(file.entries).length, Object.keys(ledger.entries).length);
});
