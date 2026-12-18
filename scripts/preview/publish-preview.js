#!/usr/bin/env node
'use strict';
// Push a verified, rendered preview site to the private deployment repository. Each release keeps the previous
// one as its Git parent, so compatible earlier previews can be restored. Never force-pushes: if the branch moved since it
// was read, the push fails and nothing changes.
//
//   publish:   node scripts/preview/publish-preview.js --site <dir> --remote <url> --sha <40 hex> --pr <n> [--dry-run]
//   rollback:  node scripts/preview/publish-preview.js --rollback <release commit> --remote <url> [--dry-run]
//   bootstrap: node scripts/preview/publish-preview.js --bootstrap --site-root <folder> --remote <url> [--dry-run]
// --branch defaults to hostinger-preview. Git uses GIT_SSH_COMMAND from the environment for the deploy key.
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const P = require('./policy.js');
const {renderSite} = require('./render-site.js');

const BOT = {GIT_AUTHOR_NAME: 'github-actions[bot]', GIT_AUTHOR_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com',
  GIT_COMMITTER_NAME: 'github-actions[bot]', GIT_COMMITTER_EMAIL: '41898282+github-actions[bot]@users.noreply.github.com'};

function placeholderSite(dir, siteRoot) {
  fs.mkdirSync(dir, {recursive: true});
  fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n${P.ROBOTS_META}\n<title>KampTrail preview</title></head>\n<body><p>KampTrail preview is not published yet.</p></body></html>\n`);
  fs.writeFileSync(path.join(dir, 'robots.txt'), P.ROBOTS);
  fs.writeFileSync(path.join(dir, '.htaccess'), P.HTACCESS_BLOCK + 'DirectoryIndex index.html\n<IfModule mod_rewrite.c>\nRewriteEngine On\nRewriteRule (^|/)\\.(?!well-known/) - [F,L]\n</IfModule>\n');
  fs.writeFileSync(path.join(dir, '.user.ini'), P.USER_INI);
  fs.writeFileSync(path.join(dir, 'release.json'), JSON.stringify({preview: true, placeholder: true}) + '\n');
  renderSite(dir, siteRoot);
}

// build-release.js fingerprints root scripts and styles before preview rewriting.
// Compare Git blobs with the rewritten plain file, not a digest of the deployed bytes.
function rotateAssets(git, parent, tree, rollback, log) {
  const list = rev => new Map(git(['ls-tree', '-z', rev]).split('\0').flatMap(row => {
    const match = /^100644 blob ([a-f0-9]+)\t([A-Za-z0-9_.-]+)$/.exec(row);
    return match ? [[match[2], match[1]]] : [];
  }));
  const before = list(parent), after = list(tree);
  const fingerprint = /^([A-Za-z0-9][A-Za-z0-9_.-]*)\.([0-9a-f]{10})\.(js|css)$/;
  const missing = git(['diff-tree', '-r', '--no-commit-id', '--no-renames', '--diff-filter=D',
    '--name-only', '-z', parent, tree], {maxBuffer: 32 * 1024 * 1024}).split('\0').filter(Boolean);
  for (const [name, id] of before) {
    if (fingerprint.test(name) && after.has(name) && after.get(name) !== id)
      throw new Error('Preview asset collision: ' + name);
  }
  if (!missing.length) return tree;
  if (!after.has('service-worker.js') || !after.has('index.html'))
    throw new Error('Refusing preview release: missing previous path ' + JSON.stringify(missing[0]));
  const read = (rev, file) => git(['show', rev + ':' + file], {maxBuffer: 16 * 1024 * 1024});
  const html = read(tree, 'index.html'), worker = read(tree, 'service-worker.js');
  const outgoing = read(parent, 'index.html');
  const replacements = new Set();
  for (const [name, id] of after) {
    const match = fingerprint.exec(name);
    if (!match) continue;
    const plain = match[1] + '.' + match[3];
    if (id === after.get(plain) && html.includes('="' + name + '?v=') && worker.includes("'" + name + '?v='))
      replacements.add(plain);
  }
  let retained = false;
  for (const name of missing) {
    const match = fingerprint.exec(name);
    if (!match || !before.has(name) || !replacements.has(match[1] + '.' + match[3]) ||
        html.includes(name) || worker.includes(name))
      throw new Error('Refusing preview release: missing previous path ' + JSON.stringify(name));
    // Carry one outgoing generation from the trusted branch. Rollbacks use the exact target tree.
    if (!rollback && (outgoing.includes('="' + name + '?v=') || before.get('release.json') === after.get('release.json'))) {
      git(['update-index', '--add', '--cacheinfo', '100644', before.get(name), name]);
      retained = true;
      log.push('Retaining outgoing preview asset ' + name);
    } else log.push('Pruning obsolete preview asset ' + name);
  }
  return retained ? git(['write-tree']) : tree;
}

function publish(opts) {
  const {remote, branch = 'hostinger-preview', dryRun = false} = opts;
  if (!remote) throw new Error('--remote is required');
  const ref = `refs/heads/${branch}`, scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'kamptrail-preview-'));
  const gitDir = path.join(scratch, 'repo.git'), env = {...process.env, ...BOT, GIT_INDEX_FILE: path.join(scratch, 'index')};
  const git = (args, extra = {}) => execFileSync('git', ['--git-dir', gitDir, ...args], {env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...extra}).trim();
  const log = [];
  try {
    execFileSync('git', ['init', '--quiet', '--bare', gitDir], {env});
    const remoteHead = spawnSync('git', ['--git-dir', gitDir, 'ls-remote', '--exit-code', remote, ref], {env, encoding: 'utf8'});
    if (![0, 2].includes(remoteHead.status)) throw new Error(`Unable to read ${branch} from the preview repository; nothing was published`);
    let parent = null;
    if (remoteHead.status === 0) { git(['fetch', '--quiet', '--no-tags', remote, `+${ref}:refs/remotes/preview/${branch}`]); parent = git(['rev-parse', `refs/remotes/preview/${branch}`]); }
    let tree, message;
    if (opts.bootstrap) {
      if (parent) throw new Error(`${branch} already exists at ${parent}. Bootstrap runs once, before Hostinger Git is connected`);
      const site = path.join(scratch, 'placeholder');
      placeholderSite(site, opts.siteRoot);
      git(['read-tree', '--empty']); git([`--work-tree=${site}`, 'add', '--all', '--force']); tree = git(['write-tree']);
      message = 'Bootstrap KampTrail preview with a placeholder';
    } else if (opts.rollback) {
      if (!parent) throw new Error(`${branch} does not exist; nothing to roll back`);
      if (!/^[0-9a-f]{40}$/.test(opts.rollback)) throw new Error('--rollback needs a full release commit id');
      let target;
      try { target = git(['rev-parse', '--verify', '--quiet', `${opts.rollback}^{commit}`]); } catch { throw new Error(`${opts.rollback} is not an earlier release on ${branch}`); }
      if (target === parent) throw new Error(`${target} is already the live preview`);
      if (spawnSync('git', ['--git-dir', gitDir, 'merge-base', '--is-ancestor', target, parent], {env}).status !== 0) throw new Error(`${target} is not an earlier release on ${branch}`);
      let record;
      try { record = JSON.parse(git(['show', `${target}:release.json`])); } catch { throw new Error(`${target} has no readable release.json`); }
      if (record.preview !== true) throw new Error(`${target} is not a preview release`);
      tree = git(['rev-parse', `${target}^{tree}`]);
      message = `Roll back KampTrail preview to ${target}` + (record.source_commit ? ` (source ${record.source_commit}, PR #${record.pr})` : ' (placeholder)');
    } else {
      const {site, sha, pr} = opts;
      const release = JSON.parse(fs.readFileSync(path.join(site, 'release.json'), 'utf8'));
      if (release.preview !== true || release.source_commit !== sha || release.pr !== pr) throw new Error('The site release.json does not name the requested commit and pull request');
      for (const rel of ['.htaccess', '.user.ini']) if (fs.readFileSync(path.join(site, rel), 'utf8').includes(P.SITE_ROOT_PLACEHOLDER)) throw new Error(`${rel} was not rendered with the preview site root`);
      git(['read-tree', '--empty']); git([`--work-tree=${site}`, 'add', '--all', '--force']); tree = git(['write-tree']);
      message = `Preview PR #${pr} from ${sha}`;
    }
    if (parent) tree = rotateAssets(git, parent, tree, opts.rollback, log);
    if (parent && tree === git(['rev-parse', `${parent}^{tree}`])) { log.push(`Preview unchanged: ${parent}`); return {commit: parent, unchanged: true, log}; }
    const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', message]);
    if (dryRun) log.push(`Dry run: would push ${commit} to ${branch}. Nothing was pushed.`);
    else { git(['push', '--quiet', remote, `${commit}:${ref}`]); log.push(`Published ${commit} to ${branch}: ${message}`); }
    return {commit, unchanged: false, parent, log};
  } finally { fs.rmSync(scratch, {recursive: true, force: true}); }
}

module.exports = {publish, placeholderSite};

if (require.main === module) {
  const args = process.argv.slice(2), opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  try {
    const result = publish({remote: opt('--remote'), branch: opt('--branch') || 'hostinger-preview', dryRun: args.includes('--dry-run'),
      bootstrap: args.includes('--bootstrap'), siteRoot: opt('--site-root'), rollback: opt('--rollback'),
      site: opt('--site'), sha: opt('--sha'), pr: opt('--pr') === undefined ? undefined : Number(opt('--pr'))});
    for (const line of result.log) console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, result.log.join('\n') + '\n');
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
