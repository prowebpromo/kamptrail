#!/usr/bin/env node
'use strict';
// Decide whether a push to main changes only documentation that never reaches the production package.
// Only a short allowlist qualifies. Anything else, and anything uncertain, means a full validation and
// deployment. Scripts, data, configuration, workflows and application files never qualify, and neither do
// docs files that a builder or the release package reads.
//
//   node scripts/ci/classify-change.js <before-sha> <after-sha>
// Prints docs_only=true|false and a reason line. Exit 0 either way, non-zero only on a usage error.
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

function changedFiles(before, after) {
  const sha = /^[0-9a-f]{40}$/;
  if (!sha.test(before || '') || !sha.test(after || '') || /^0+$/.test(before)) return null;
  const git = args => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  try {
    // A force push or a history rewrite is not a plain step forward: classify as uncertain.
    git(['merge-base', '--is-ancestor', before, after]);
    // --no-renames lists both sides of a rename, so moving a script into docs/ is not documentation.
    return git(['diff', '--name-only', '--no-renames', before, after]).split('\n').filter(Boolean);
  } catch { return null; }
}

module.exports = {isDocumentation, classify, SHIPPED_ROOT_MARKDOWN};

if (require.main === module) {
  const [before, after] = process.argv.slice(2);
  if (!after) { console.error('Usage: classify-change.js <before-sha> <after-sha>'); process.exit(2); }
  const files = changedFiles(before, after);
  const result = files ? classify(files) : {docs_only: false, reason: 'The change could not be compared with the previous main commit'};
  console.log(`docs_only=${result.docs_only}`);
  console.log(`reason=${result.reason}`);
}
