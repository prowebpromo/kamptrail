'use strict';
// SHA-256 manifest of a preview package. The build writes it. The trusted publish job checks every file against it.
const fs = require('node:fs'), path = require('node:path');
const {sha256, walk} = require('./policy.js');

const MAX_FILES = 20000, MAX_BYTES = 2 * 1024 ** 3;

function treeDigest(files) {
  return sha256(files.map(f => `${f.path}\0${f.sha256}\0${f.bytes}\n`).join(''));
}

function createManifest(siteDir, {sha, pr, version}) {
  const files = walk(siteDir).map(rel => {
    const data = fs.readFileSync(path.join(siteDir, rel));
    return {path: rel, sha256: sha256(data), bytes: data.length};
  });
  return {format: 1, source_commit: sha, pr, version, files: files.length, tree_sha256: treeDigest(files), entries: files};
}

// Returns a list of problems. An empty list means the directory is exactly what the manifest describes.
function verifyManifest(siteDir, manifest, {sha, pr}) {
  const problems = [];
  if (!manifest || manifest.format !== 1 || !Array.isArray(manifest.entries)) return ['The manifest is missing or malformed'];
  if (manifest.source_commit !== sha) problems.push(`The manifest names ${manifest.source_commit}, not the requested ${sha}`);
  if (manifest.pr !== pr) problems.push(`The manifest names PR ${manifest.pr}, not ${pr}`);
  if (manifest.entries.length > MAX_FILES) return [...problems, 'The manifest lists too many files'];
  const seen = new Set();
  let total = 0;
  for (const e of manifest.entries) {
    if (!e || typeof e.path !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256 || '') || !Number.isSafeInteger(e.bytes) || e.bytes < 0) return [...problems, 'A manifest entry is malformed'];
    if (e.path.startsWith('/') || e.path.includes('\\') || e.path.split('/').some(p => p === '' || p === '.' || p === '..')) return [...problems, `Unsafe manifest path ${e.path}`];
    if (seen.has(e.path)) return [...problems, `Duplicate manifest path ${e.path}`];
    seen.add(e.path); total += e.bytes;
  }
  if (total > MAX_BYTES) return [...problems, 'The package is larger than the preview bound'];
  if (manifest.files !== manifest.entries.length || manifest.tree_sha256 !== treeDigest(manifest.entries)) problems.push('The manifest digest does not match its entries');
  let actual;
  try { actual = walk(siteDir); } catch (e) { return [...problems, e.message]; }
  const actualSet = new Set(actual);
  for (const rel of actual) if (!seen.has(rel)) problems.push(`File not in the manifest: ${rel}`);
  for (const e of manifest.entries) {
    if (!actualSet.has(e.path)) { problems.push(`File missing from the package: ${e.path}`); continue; }
    const data = fs.readFileSync(path.join(siteDir, e.path));
    if (data.length !== e.bytes || sha256(data) !== e.sha256) problems.push(`File changed after the build: ${e.path}`);
  }
  return problems;
}

module.exports = {createManifest, verifyManifest, treeDigest, MAX_FILES, MAX_BYTES};
