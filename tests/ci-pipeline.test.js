'use strict';
// The CI pieces that decide what runs where: browser groups, their verification, and the docs-only exemption.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {plan, verify, durations} = require('../scripts/ci/browser-groups.js');
const {isDocumentation, classify, SHIPPED_ROOT_MARKDOWN} = require('../scripts/ci/classify-change.js');

const spec = (file, n, extra = {}) => ({id: `${file}#${n}`, file, line: n, title: `t${n}`, tests: [{expectedStatus: 'passed', results: [], ...extra}]});
const list = files => ({errors: [], suites: Object.entries(files).map(([file, n]) => ({file, specs: Array.from({length: n}, (_, i) => spec(file, i + 1))}))});
const ran = (l, files, status = () => 'passed') => ({errors: [], suites: l.suites.filter(s => files.includes(s.file)).map(s => ({file: s.file,
  specs: s.specs.map(p => ({...p, tests: p.tests.map(t => ({...t, results: [{status: status(p), duration: 1000}]}))}))}))});

test('every listed file lands in exactly one group, balanced by history, and new files are included', () => {
  const l = list({'a.spec.js': 2, 'b.spec.js': 1, 'c.spec.js': 1, 'd.spec.js': 1, 'new.spec.js': 1});
  const p = plan(l, {'a.spec.js': 200, 'b.spec.js': 150, 'c.spec.js': 60, 'd.spec.js': 40, 'gone.spec.js': 999}, 2);
  const all = p.groups.flatMap(g => g.files).sort();
  assert.deepEqual(all, ['a.spec.js', 'b.spec.js', 'c.spec.js', 'd.spec.js', 'new.spec.js']);
  assert.deepEqual(p.new_files, ['new.spec.js']);
  assert.ok(Math.abs(p.groups[0].seconds - p.groups[1].seconds) <= 60, JSON.stringify(p.groups));
  assert.throws(() => plan({errors: [], suites: []}, {}, 4), /listed no browser tests/);
  assert.throws(() => plan({errors: [{message: 'syntax'}], suites: l.suites}, {}, 4), /errors while listing/);
});

test('the real suite splits into four groups with no file lost or doubled', () => {
  const history = JSON.parse(fs.readFileSync(path.join(__dirname, 'browser', 'durations.json'), 'utf8'));
  const files = fs.readdirSync(path.join(__dirname, 'browser')).filter(f => f.endsWith('.spec.js'));
  const p = plan(list(Object.fromEntries(files.map(f => [f, 1]))), history, 4);
  assert.equal(p.groups.length, 4);
  assert.deepEqual(p.groups.flatMap(g => g.files).sort(), files.sort());
  const seconds = p.groups.map(g => g.seconds);
  assert.ok(Math.max(...seconds) - Math.min(...seconds) < 120, seconds.join(','));
});

test('verification passes only when every listed test ran once and passed', () => {
  const l = list({'a.spec.js': 2, 'b.spec.js': 1, 'c.spec.js': 1});
  const p = plan(l, {}, 2), groupRuns = s => p.groups.map(g => ran(l, g.files, s));
  assert.equal(verify(l, p, groupRuns()).ok, true);
  // A missing group, a failure, a runtime skip, a retry and a duplicate group each fail verification.
  assert.match(verify(l, p, groupRuns().slice(1)).problems.join('\n'), /Expected 2 group results|Missing from every group/);
  assert.match(verify(l, p, groupRuns(s => s.line === 2 ? 'failed' : 'passed')).problems.join('\n'), /failed: a\.spec\.js:2/);
  assert.match(verify(l, p, groupRuns(s => s.file === 'c.spec.js' ? 'skipped' : 'passed')).problems.join('\n'), /Skipped at run time/);
  const retried = groupRuns(); retried[0].suites[0].specs[0].tests[0].results.push({status: 'passed', duration: 1});
  assert.match(verify(l, p, retried).problems.join('\n'), /Ran more than once/);
  const doubled = {...p, groups: p.groups.map((g, i) => i === 0 ? {...g, files: [...g.files, p.groups[1].files[0]]} : g)};
  assert.equal(verify(l, doubled, doubled.groups.map(g => ran(l, g.files))).ok, false);
  const stranger = groupRuns(); stranger[0].suites.push({file: 'x.spec.js', specs: [ran(list({'x.spec.js': 1}), ['x.spec.js']).suites[0].specs[0]]});
  assert.match(verify(l, p, stranger).problems.join('\n'), /Not in the list/);
  const errored = groupRuns(); errored[1].errors = [{message: 'worker crashed'}];
  assert.match(verify(l, p, errored).problems.join('\n'), /reports an error/);
});

test('a test declared skipped in the suite may stay skipped', () => {
  const l = list({'a.spec.js': 2});
  l.suites[0].specs[1].tests[0].expectedStatus = 'skipped';
  const p = plan(l, {}, 1);
  const v = verify(l, p, [ran(l, ['a.spec.js'], s => s.line === 2 ? 'skipped' : 'passed')]);
  assert.deepEqual([v.ok, v.passed, v.skipped_as_declared], [true, 1, 1]);
  assert.deepEqual(durations([ran(l, ['a.spec.js'])]), {'a.spec.js': 2});
});

test('only allowlisted documentation is exempt from deployment', () => {
  for (const f of ['docs/RELEASE_2.61.0.md', 'docs/acceptance/x-live.json', 'docs/acceptance/sub/y.csv', 'README.md', 'AGENTS.md'])
    assert.equal(isDocumentation(f), true, f);
  for (const f of ['DATA_SOURCES.md', 'docs/identity/tier2-decisions.json', 'docs/proof.json', 'docs/tourism/decision-ledger-2026-11-15.json',
    'docs/mvp-mobile.png', 'docs/acceptance/run.sh', 'docs/acceptance/page.html', 'scripts/acceptance/identity-merges-live.cjs',
    '.github/workflows/test.yml', 'app.js', 'data/campsites/search-index.json', 'package.json', 'updates.html', 'docs/../app.js', 'docs\\x.md', ''])
    assert.equal(isDocumentation(f), false, f);
  assert.deepEqual(classify([]), {docs_only: false, reason: 'No changed files could be listed'});
  assert.equal(classify(['docs/a.md', 'README.md']).docs_only, true);
  assert.equal(classify(['docs/a.md', 'app.js']).docs_only, false);
});

test('a root markdown file the release package ships is never exempt', () => {
  const build = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-release.js'), 'utf8');
  const shipped = [...build.matchAll(/'([^'/]+\.md)'/g)].map(m => m[1]);
  assert.ok(shipped.length > 0);
  for (const file of shipped) assert.ok(SHIPPED_ROOT_MARKDOWN.has(file) && !isDocumentation(file), file);
});

// 2.66.3 (WO-08 L3): regional mobile checks follow regional and shared planner changes in any later PR.
test('the regional mobile workflows run for any PR touching the area or the shared planner, and check that PR', () => {
  const {checkPreview, expectedPr} = require('../scripts/ci/expected-preview.js');
  const root = path.join(__dirname, '..');
  const shared = ['plan-stay.js', 'excursions.js', 'trip-planner.js', 'routes.js', 'data-quality.js', 'app.js', 'index.html', 'service-worker.js', 'scripts/build-release.js', 'scripts/preview/**'];
  for (const region of ['zion', 'moab', 'gunnison']) {
    const yml = fs.readFileSync(path.join(root, '.github', 'workflows', `${region}-mobile.yml`), 'utf8');
    const paths = [...yml.matchAll(/^ {6}- '([^']+)'$/gm)].map(m => m[1]);
    for (const file of [...shared, `scripts/${region}-access.js`, `scripts/build-${region}-pages.js`, `scripts/${region}-mobile.cjs`, `tests/browser/${region}.spec.js`, `.github/workflows/${region}-mobile.yml`])
      assert.ok(paths.includes(file), `${region}: ${file}`);
    assert.doesNotMatch(yml, /pull_request\.number\s*==/, `${region} has no fixed PR number`);
    assert.match(yml, new RegExp(`- run: node scripts/${region}-mobile\\.cjs\\n {8}env:\\n {10}EXPECTED_PR: \\$\\{\\{ github\\.event\\.pull_request\\.number \\}\\}`), region);
    assert.match(yml, /--pr "\$\{\{ github\.event\.pull_request\.number \}\}"/);
    const script = fs.readFileSync(path.join(root, 'scripts', `${region}-mobile.cjs`), 'utf8');
    assert.doesNotMatch(script, /release\.pr\s*===\s*\d/, `${region} script compares no fixed PR`);
    assert.match(script, /checkPreview\(release,\{version:pkgVersion\}\)/);
  }
  // A subsequent PR passes with its own number and version, and fails against any other.
  const release = {preview: true, pr: 301, version: '2.66.3'};
  assert.equal(checkPreview(release, {env: {EXPECTED_PR: '301'}, version: '2.66.3'}), 301);
  assert.throws(() => checkPreview(release, {env: {EXPECTED_PR: '272'}, version: '2.66.3'}), /names PR 301; this run tests PR 272/);
  assert.throws(() => checkPreview(release, {env: {EXPECTED_PR: '301'}, version: '2.65.0'}), /expected 2\.65\.0/);
  assert.throws(() => checkPreview({...release, preview: false}, {env: {EXPECTED_PR: '301'}, version: '2.66.3'}), /not a preview record/);
  for (const bad of [undefined, '', '0', '01', '3a', '-1', ' 301']) assert.throws(() => expectedPr({EXPECTED_PR: bad}), /EXPECTED_PR/);
});

// PR 332's release, 2026-12-30: browser group 2 failed, passed when re-run, and verification still read the failed
// attempt's file, because both attempts had uploaded a result under one name and the older one was downloaded.
test('a re-run job replaces the files its earlier attempt uploaded', () => {
  for (const name of ['test.yml', 'publish-hostinger.yml']) {
    const yml = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', name), 'utf8');
    const uploads = yml.split(/(?=^ {6}- )/m).filter(step => step.includes('actions/upload-artifact@'));
    assert.ok(uploads.length > 0, name);
    for (const step of uploads) assert.match(step, /^ {10}overwrite: true$/m, `${name}: ${step.match(/name: (.+)/)[1]}`);
  }
});
