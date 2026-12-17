#!/usr/bin/env node
'use strict';
// Trusted publish job: check the downloaded preview artifact before anything is published.
// Runs main's copy of scripts/preview. Treats the artifact as untrusted data and executes nothing from it.
//
//   node scripts/preview/verify-artifact.js <artifact-dir> --sha <40 hex> --pr <number>
// <artifact-dir> holds site/ and preview-manifest.json. Exit 1 with every problem listed on failure.
const fs = require('node:fs'), path = require('node:path');
const {verifySite} = require('./policy.js');
const {verifyManifest} = require('./manifest.js');

function verifyArtifact(dir, {sha, pr}) {
  if (!/^[0-9a-f]{40}$/.test(sha || '')) return ['The requested commit is not a full commit id'];
  if (!Number.isSafeInteger(pr) || pr < 1) return ['The requested pull request number is invalid'];
  const entries = fs.readdirSync(dir).sort();
  if (entries.join(',') !== 'preview-manifest.json,site') return [`Unexpected artifact layout: ${entries.join(', ')}`];
  const manifestFile = path.join(dir, 'preview-manifest.json');
  if (fs.lstatSync(manifestFile).isSymbolicLink() || fs.statSync(manifestFile).size > 8 * 1024 * 1024) return ['The manifest is not a plain file of reasonable size'];
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')); } catch { return ['The manifest is not JSON']; }
  const site = path.join(dir, 'site');
  const problems = verifyManifest(site, manifest, {sha, pr});
  if (problems.length) return problems;
  return verifySite(site, {sha, pr});
}

module.exports = {verifyArtifact};

if (require.main === module) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  let problems;
  try { problems = verifyArtifact(args[0], {sha: opt('--sha'), pr: Number(opt('--pr'))}); } catch (e) { problems = [e.message]; }
  if (problems.length) { console.error('Preview artifact rejected:\n' + problems.slice(0, 60).join('\n')); process.exitCode = 1; }
  else console.log('Preview artifact verified: manifest, commit, PR, password block, noindex, analytics off, API set and cache namespace.');
}
