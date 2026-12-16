#!/usr/bin/env node
'use strict';
// Derive data/campsites/identity-hosts.json from the committed search index. The browser uses it to
// elect the same canonical host as the index build, whatever order states load in. The search index is
// read, never written. See docs/DETERMINISTIC_IDENTITY.md.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function identityHosts(indexText, declaredHosts = null) {
  const index = JSON.parse(indexText), hosts = {};
  if (index?.version !== 1 || !Array.isArray(index.sites)) throw new Error('Invalid search index');
  const rows = [...index.sites].filter(s => (s.legacy_ids || []).length).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const s of rows) hosts[s.id] = [...s.legacy_ids];
  if(index.history_sha256!==undefined&&!/^[a-f0-9]{64}$/.test(index.history_sha256))throw new Error('Invalid listing history binding');
  // Declared merges the index applied: the browser joins the same two listings without a name match.
  const merges = {};
  for (const [absorbed, host] of [...(declaredHosts || [])].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) if (hosts[host]?.includes(absorbed)) merges[absorbed] = host;
  return {version: 1, index_sites: index.sites.length, index_sha256: crypto.createHash('sha256').update(indexText, 'utf8').digest('hex'), hosts,
    ...(index.redirects ? {redirects:index.redirects} : {}),
    ...(Object.keys(merges).length ? {merges} : {}),
    ...(index.history_sha256?{history_sha256:index.history_sha256}:{})};
}

if (require.main === module) {
  const directory = path.resolve(__dirname, '../data/campsites');
  const text = fs.readFileSync(path.join(directory, 'search-index.json'), 'utf8');
  const data = identityHosts(text, require('./build-search-index.js').readDeclaredHosts(directory)), output = path.join(directory, 'identity-hosts.json');
  fs.writeFileSync(output + '.tmp', JSON.stringify(data) + '\n');
  fs.renameSync(output + '.tmp', output);
  console.log(`Identity hosts: ${Object.keys(data.hosts).length} multi-record listings, ${fs.statSync(output).size} bytes.`);
}

module.exports = {identityHosts};
