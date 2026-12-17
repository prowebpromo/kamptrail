#!/usr/bin/env node
'use strict';
// Decide whether a push to main changes only documentation that never reaches the production package.
// Only a short allowlist qualifies. Anything else, and anything uncertain, means a full validation and
// deployment. Scripts, data, configuration, workflows and application files never qualify, and neither do
// docs files that a builder or the release package reads.
//
// The comparison is against the commit the live release was built from, not the previous push. A queued
// application release can be replaced by a later push, and a failed one publishes nothing, so everything since
// the live release must be documentation (Codex review, 2026-12-17).
//
//   node scripts/ci/classify-change.js --published <hostinger-ref> <after-sha>
//       Reads release.json on the release branch. A missing, unreadable or malformed record, a commit not in
//       this repository's history, or a live release that is not an ancestor of <after-sha> means a full deployment.
//   node scripts/ci/classify-change.js --base <base-sha> <after-sha>     (dry runs only: a chosen baseline)
// Prints docs_only=true|false, baseline=<sha or none> and a reason line. Exit 0 either way, 2 on a usage error.
const {execFileSync} = require('node:child_process');

// Root markdown files that the release package copies. They are site content, not documentation.
const SHIPPED_ROOT_MARKDOWN = new Set(['DATA_SOURCES.md']);
const DOCS_ACCEPTANCE_EXT = /\.(?:md|json|csv|txt)$/;

function isDocumentation(file) {
  if (typeof file !== 'string' || !file || file.includes('\\') || file.split('/').includes('..')) return false;
  if (!file.includes('/')) return file.endsWith('.md') && !SHIPPED_ROOT_MARKDOWN.has(file);
  if (file.startsWith('docs/acceptance/')) return DOCS_ACCEPTANCE_EXT.test(file);
  if (file.startsWith('docs/')) return file.endsWith('.md');
  return false;
}

function classify(files) {
  if (!Array.isArray(files) || !files.length) return {docs_only: false, reason: 'No changed files could be listed'};
  const other = files.filter(f => !isDocumentation(f));
  return other.length ? {docs_only: false, reason: `${other.length} changed file(s) outside the documentation allowlist, first: ${other[0]}`}
    : {docs_only: true, reason: `${files.length} documentation file(s) changed`};
}

const SHA = /^[0-9a-f]{40}$/;
const git = args => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});

function changedFiles(base, after) {
  if (!SHA.test(base || '') || !SHA.test(after || '') || /^0+$/.test(base)) return null;
  try {
    git(['cat-file', '-e', `${base}^{commit}`]);
    // A baseline that is not behind this commit (a rewrite, a later or unrelated commit) is not a plain step forward.
    git(['merge-base', '--is-ancestor', base, after]);
    // --no-renames lists both sides of a rename, so moving a script into docs/ is not documentation.
    return git(['diff', '--name-only', '--no-renames', base, after]).split('\n').filter(Boolean);
  } catch { return null; }
}

// The commit the live release was built from, or null with the reason it cannot be established.
function publishedSource(ref) {
  let raw;
  try { raw = git(['show', `${ref}:release.json`]); } catch { return {source: null, reason: 'The live release record could not be read'}; }
  let record;
  try { record = JSON.parse(raw); } catch { return {source: null, reason: 'The live release record is not valid JSON'}; }
  const source = record && typeof record === 'object' ? record.source_commit : null;
  if (typeof source !== 'string' || !SHA.test(source)) return {source: null, reason: 'The live release record names no commit'};
  return {source, reason: ''};
}

function classifySince(base, after, label) {
  const files = changedFiles(base, after);
  if (!files) return {docs_only: false, baseline: base || 'none', reason: `The change could not be compared with ${label}`};
  if (!files.length) return {docs_only: false, baseline: base, reason: `No files changed since ${label}`};
  return {...classify(files), baseline: base};
}

module.exports = {isDocumentation, classify, SHIPPED_ROOT_MARKDOWN, publishedSource, classifySince};

if (require.main === module) {
  const [mode, ref, after] = process.argv.slice(2);
  if (!['--published', '--base'].includes(mode) || !ref || !after) {
    console.error('Usage: classify-change.js --published <release-ref> <after-sha> | --base <base-sha> <after-sha>');
    process.exit(2);
  }
  let result;
  if (mode === '--base') result = classifySince(ref, after, 'the chosen baseline');
  else {
    const live = publishedSource(ref);
    result = live.source ? classifySince(live.source, after, `the live release (${live.source.slice(0, 7)})`)
      : {docs_only: false, baseline: 'none', reason: live.reason};
  }
  console.log(`docs_only=${result.docs_only}`);
  console.log(`baseline=${result.baseline}`);
  console.log(`reason=${result.reason}`);
}
