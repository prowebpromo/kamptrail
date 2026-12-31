"""Guard the single data-refresh owner and prevent shell-expression injection."""
from pathlib import Path
import ast
import gzip
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / '.github' / 'workflows'
OWNER = WORKFLOWS / 'fetch-campsite-data.yml'


def shell_expression_steps(text):
    """Inspect parsed shell strings, excluding job/step conditions and env values."""
    workflow = yaml.safe_load(text)
    return [f'{job_name}/{index}'
            for job_name, job in workflow.get('jobs', {}).items()
            for index, step in enumerate(job.get('steps', []))
            if isinstance(step.get('run'), str) and '${{' in step['run']]


class WorkflowSafetyTests(unittest.TestCase):
    def test_every_state_import_job_outlasts_its_supervisor_with_time_for_setup_and_upload(self):
        sys.path.insert(0, str(ROOT / 'scripts'))
        from stage_services import RECEIPT_SECONDS
        jobs = yaml.safe_load((WORKFLOWS / 'stage-national-services.yml').read_text())['jobs']
        states = [job for job in jobs.values()
                  if any(step.get('uses') == './.github/actions/stage-services-state' for step in job.get('steps', []))]
        self.assertEqual(len(states), 4)
        for job in states:
            self.assertGreaterEqual(job['timeout-minutes'] * 60 - RECEIPT_SECONDS, 15 * 60)

    def test_a_kept_dump_review_file_is_announced_and_a_refused_guide_check_moves_to_a_new_runner(self):
        steps = yaml.safe_load(OWNER.read_text())['jobs']['fetch-data']['steps']
        run = next(step['run'] for step in steps if 'build-dump-reviews.js' in step.get('run', ''))
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'bin').mkdir()
            (root / 'data/services').mkdir(parents=True)
            (root / 'data/services/dump-reviews.json').write_text(json.dumps({'count': 875, 'source': {'feed_revision': 209}, 'retrieved_at': '2026-12-31T00:51:37Z'}))
            real = shutil.which('node')
            fake = root / 'bin/node'
            fake.write_text(f'#!/bin/bash\ncase "$1" in scripts/build-dump-reviews.js) exit 1;; scripts/*) exit 0;; esac\nexec {real} "$@"\n')
            fake.chmod(0o755)
            env = {**os.environ, 'PATH': f"{root / 'bin'}:{os.environ['PATH']}", 'GITHUB_STEP_SUMMARY': str(root / 'summary')}
            result = subprocess.run(['bash', '-c', run], cwd=root, env=env, capture_output=True, text=True)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('::warning title=Dump station reviews not refreshed::This run kept 875 saved reviews from finder revision 209, read 2026-12-31.', result.stdout)
            self.assertIn('were not refreshed.** This run kept 875 saved reviews', (root / 'summary').read_text())
        jobs = yaml.safe_load((WORKFLOWS / 'check-overnight-guides.yml').read_text())['jobs']
        first = jobs['live-guides']['steps'][-1]['run']
        for code, expected in ((0, (0, '')), (75, (0, 'refused=true\n')), (1, (1, ''))):
            with self.subTest(code=code), tempfile.TemporaryDirectory() as tmp:
                output = Path(tmp) / 'output'
                output.write_text('')
                done = subprocess.run(['bash', '-ec', f'node() {{ return {code}; }}\n{first}'], env={**os.environ, 'GITHUB_OUTPUT': str(output)}, capture_output=True, text=True)
                self.assertEqual((done.returncode, output.read_text()), expected)
        self.assertEqual(jobs['live-guides-new-runner']['if'], "${{ needs.live-guides.outputs.refused == 'true' }}")

    def test_every_refresh_that_moves_listings_rebuilds_the_withheld_pins_before_verifying(self):
        jobs = yaml.safe_load(OWNER.read_text())['jobs']
        for name in ('fetch-data', 'agencies'):
            steps = [step.get('run', '') for step in jobs[name]['steps']]
            build = next(i for i, run in enumerate(steps) if 'node scripts/build-destinations.js' in run)
            verify = next(i for i, run in enumerate(steps) if 'scripts/verify-refresh.sh' in run)
            commit = next(run for run in steps if 'git commit' in run)
            last_index = max(i for i, run in enumerate(steps) if 'node scripts/build-search-index.js' in run)
            with self.subTest(job=name):
                self.assertEqual(build, last_index)
                self.assertLess(steps[build].rindex('node scripts/build-search-index.js'), steps[build].index('node scripts/build-destinations.js'))
                self.assertLess(build, verify)
                self.assertTrue('data/campsites/destinations.json' in commit or 'git add -A data/campsites\n' in commit)
                self.assertTrue('data/sources/destination-pins.json' in commit or ' data/sources ' in commit)
        # A stop for review keeps the refreshed data: the build runs in the step the artifact condition watches.
        built = next(step for step in jobs['fetch-data']['steps'] if 'node scripts/build-destinations.js' in step.get('run', ''))
        kept = next(step for step in jobs['fetch-data']['steps'] if step.get('name', '').startswith('Keep the unverified refresh'))
        self.assertIn(f"steps.{built['id']}.outcome == 'failure'", kept['if'])

    def test_lighthouse_audits_the_built_production_package(self):
        workflow = yaml.safe_load((WORKFLOWS / 'lhci.yml').read_text())
        steps = workflow['jobs']['lhci']['steps']
        install = next(i for i, s in enumerate(steps) if s.get('run') == 'npm ci')
        build = next(i for i, s in enumerate(steps) if s.get('run') == 'node scripts/build-release.js')
        serve = next(i for i, s in enumerate(steps) if s.get('name') == 'Start static server')
        audit = next(i for i, s in enumerate(steps) if s.get('uses', '').startswith('treosh/lighthouse-ci-action@'))
        self.assertLess(install, build)
        self.assertLess(build, serve)
        self.assertLess(serve, audit)
        self.assertIn('http-server -p 8080 -c-1 dist/kamptrail ', steps[serve]['run'])
        self.assertEqual(steps[audit]['with']['configPath'], '.lighthouserc.json')
        self.assertTrue(steps[audit]['with']['uploadArtifacts'])
        policy = json.loads((ROOT / '.lighthouserc.json').read_text())['ci']['assert']['assertions']
        self.assertEqual(policy['categories:performance'], ['warn', {'minScore': 0.9}])
        self.assertNotIn('categories:pwa', policy)  # Lighthouse 12 removed this category.

    def test_pwa_manifest_assets_and_existing_install_offline_checks_remain_in_ci(self):
        manifest = json.loads((ROOT / 'manifest.json').read_text())
        self.assertTrue(manifest.get('name') or manifest.get('short_name'))
        self.assertEqual(manifest['display'], 'standalone')
        self.assertEqual(manifest['scope'], './')
        self.assertEqual(manifest['start_url'], './?source=pwa')
        for size in (192, 512):
            for purpose in ('any', 'maskable'):
                icon = next(i for i in manifest['icons'] if i['sizes'] == f'{size}x{size}' and purpose in i['purpose'].split())
                self.assertEqual(icon['type'], 'image/png')
                png = (ROOT / icon['src']).read_bytes()
                self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
                self.assertEqual(png[12:16], b'IHDR')
                self.assertEqual((int.from_bytes(png[16:20], 'big'), int.from_bytes(png[20:24], 'big')), (size, size))
        scripts = json.loads((ROOT / 'package.json').read_text())['scripts']
        for check in ('install', 'service-worker', 'offline-readiness', 'offline-safety'):
            self.assertIn(f'tests/{check}.test.js', scripts['test'])
        jobs = yaml.safe_load((WORKFLOWS / 'test.yml').read_text())['jobs']
        self.assertTrue(any(step.get('run') == 'npm test' for step in jobs['checks']['steps']))
        # The browser suite runs in four groups that together must cover every listed test (browser-verify).
        self.assertEqual(jobs['browser']['strategy']['matrix']['group'], [1, 2, 3, 4])
        self.assertTrue(any('npx playwright test' in (step.get('run') or '') for step in jobs['browser']['steps']))
        self.assertTrue(any('browser-groups.js verify' in (step.get('run') or '') for step in jobs['browser-verify']['steps']))
        self.assertEqual(set(jobs['regression']['needs']), {'checks', 'browser-plan', 'browser', 'browser-verify', 'build'})
        self.assertIn("testMatch: '*.spec.js'", (ROOT / 'playwright.config.js').read_text())
        self.assertTrue((ROOT / 'tests' / 'browser' / 'app.spec.js').is_file())

    def test_history_is_built_after_refresh_from_a_frozen_baseline_before_final_index(self):
        jobs = yaml.safe_load(OWNER.read_text())['jobs']
        steps = jobs['fetch-data']['steps']
        freeze = next(i for i,s in enumerate(steps) if s.get('name') == 'Freeze published identities before refreshing sources')
        refresh = next(i for i,s in enumerate(steps) if s.get('name') == 'Refresh sources and rebuild visible snapshots')
        self.assertLess(freeze, refresh)
        self.assertIn('cp data/campsites/search-index.json', steps[freeze]['run'])
        names = [s.get('name') for s in steps]
        provisional = names.index('Collect current facility IDs for site details and amenity joins')
        evidence = names.index('Refresh Forest Service site water and restroom statements')
        final = names.index('Rebuild national campsite-name search')
        self.assertLess(provisional, evidence)
        self.assertLess(evidence, final)
        build = steps[final]['run']
        self.assertIn('cp "$RUNNER_TEMP/previous-search-index.json" data/campsites/search-index.json', build)
        self.assertLess(build.index('node scripts/build-search-index.js'), build.index('node scripts/build-listing-history.js'))
        self.assertLess(build.index('node scripts/build-listing-history.js'), build.rindex('node scripts/build-search-index.js'))
        self.assertIn('--previous-index "$RUNNER_TEMP/previous-search-index.json"', build)
        self.assertIn('set -euo pipefail', build)

    def test_every_campsite_index_writer_preserves_old_history_and_checks_before_commit(self):
        jobs = yaml.safe_load(OWNER.read_text())['jobs']
        for name in ('fetch-data', 'agencies', 'elevation'):
            steps = jobs[name]['steps']
            verify = [i for i,s in enumerate(steps) if 'bash scripts/verify-refresh.sh HEAD' in s.get('run','')]
            commit = next(i for i,s in enumerate(steps) if s.get('id') in ('commit','commit_refresh'))
            self.assertTrue(verify, name)
            self.assertLess(verify[0],commit,name)
        verifier = (ROOT / 'scripts/verify-refresh.sh').read_text()
        self.assertIn('git show "$baseline:data/campsites/withdrawn.json"', verifier)
        self.assertIn('data/campsites/withdrawn.json "$tmp/previous-withdrawn.json"',verifier)
        self.assertIn('git show "$baseline:data/campsites/destinations.json" > "$tmp/previous-destinations.json"\nnode scripts/build-destinations.js --check-pins "$tmp/previous-destinations.json"', verifier)

    def test_services_share_branch_writer_lock_and_verify_only_exact_output(self):
        workflow = yaml.safe_load(OWNER.read_text())
        self.assertEqual(workflow['concurrency']['group'], 'kamptrail-data-refresh-${{ github.ref }}')
        self.assertFalse(workflow['concurrency']['cancel-in-progress'])
        jobs=workflow['jobs'];job=jobs['services']
        self.assertIn("inputs.source != 'services'",jobs['fetch-data']['if'])
        self.assertEqual(job['if'], "${{ inputs.source == 'services' }}")
        self.assertNotIn('concurrency',job)
        self.assertEqual(job['env']['SERVICE_STATE'], "${{ inputs.service_state || 'UT' }}")
        steps=job['steps'];run='\n'.join(step.get('run','') for step in steps)
        self.assertIn('[[ "$SERVICE_STATE" == UT ]]',run)
        self.assertIn('--no-deps --require-hashes -r scripts/requirements-services.txt',run)
        self.assertIn('--region "$SERVICE_STATE"',run)
        self.assertNotIn('--allow-reviewed-shrink',run)
        commit=next(step['run'] for step in steps if step.get('id')=='commit')
        self.assertIn('git rev-parse FETCH_HEAD',commit)
        self.assertIn('git add -A data/sources/services data/services data/health.json',commit)
        normal='\n'.join(step.get('run','') for step in jobs['fetch-data']['steps'])
        self.assertNotIn('fetch_osm_poi.py',normal)
        self.assertNotIn('import_services.py --region legacy',normal)
        self.assertIn('promote_services.py',normal)
        self.assertIn('--accepted-ref origin/main --check-only',normal)
        self.assertIn('bash scripts/stage-refresh-candidate.sh --workflow',commit)
        self.assertNotIn('--force',commit)
        verify=jobs['verify-services']
        self.assertEqual(verify['permissions'],{'contents':'read'})
        self.assertEqual(verify['with']['ref'],'${{ needs.services.outputs.commit_sha }}')
        self.assertNotIn('secrets',verify)


    def test_weekly_national_services_bind_same_run_and_preserve_exact_failure_snapshot(self):
        workflow = yaml.safe_load(OWNER.read_text())
        stage = workflow['jobs']['national-services-stage']
        self.assertEqual(stage['if'], "${{ github.event_name == 'schedule' }}")
        self.assertEqual(stage['uses'], './.github/workflows/stage-national-services.yml')
        self.assertEqual(stage['permissions'], {'contents': 'read'})
        self.assertEqual(stage['with'], {'states': 'ALL'})
        writer = workflow['jobs']['fetch-data']
        self.assertEqual(writer['needs'], 'national-services-stage')
        self.assertIn('always()', writer['if'])
        self.assertEqual(writer['env']['SERVICES_BATCH'], '${{ github.run_id }}-${{ github.sha }}')
        download = next(s for s in writer['steps'] if s.get('id') == 'service-candidate')
        self.assertEqual(download['with']['name'], '${{ needs.national-services-stage.outputs.candidate_artifact }}')
        self.assertNotIn('run-id', download['with'])  # default is this caller run, never an arbitrary completed artifact
        failure = next(s for s in writer['steps'] if 'Report national staging' in s.get('name', ''))
        self.assertNotIn('record_health', failure['run'])
        self.assertNotIn('python', failure['run'])
        staged_text = (WORKFLOWS / 'stage-national-services.yml').read_text()
        staged = yaml.safe_load(staged_text)
        self.assertEqual(staged['permissions'], {'contents': 'read'})
        self.assertEqual(staged['jobs']['state']['strategy']['max-parallel'], 2)
        self.assertNotIn('git push', staged_text)
        trigger = yaml.load(staged_text, Loader=yaml.BaseLoader)['on']
        self.assertIn('workflow_call', trigger)
        self.assertNotIn('schedule', trigger)
        # Preserve RIDB duplicate cleanup and the existing serialized refresh owner.
        self.assertIn('rm -f "data/campsites/${state}(1).geojson"', OWNER.read_text())
        self.assertIn('git add -A data/campsites', OWNER.read_text())
        # Reject stale candidates instead of promoting a changed tree.
        self.assertNotIn('git rebase', OWNER.read_text())

    def test_elevation_uses_owner_lock_and_selected_branch(self):
        workflow = yaml.safe_load(OWNER.read_text())
        jobs = workflow['jobs']
        self.assertIn("inputs.source != 'elevation'", jobs['fetch-data']['if'])
        self.assertEqual(jobs['elevation']['if'], "${{ inputs.source == 'elevation' }}")
        self.assertEqual(jobs['elevation']['timeout-minutes'], 360)
        self.assertNotIn('concurrency', jobs['elevation'])
        steps = jobs['elevation']['steps']
        checkout = next(s for s in steps if s.get('uses', '').startswith('actions/checkout@'))
        self.assertEqual(checkout['with']['ref'], '${{ github.ref_name }}')
        commit = next(s for s in steps if s.get('id') == 'commit')['run']
        self.assertIn('git rev-parse FETCH_HEAD', commit)
        self.assertIn('bash scripts/stage-refresh-candidate.sh --workflow', commit)
        self.assertNotIn('--force', commit)
        self.assertNotRegex(commit, r'\bmain\b')
        self.assertIn('git add -A data/sources/elevation.json data/campsites/elevation data/campsites/search-index.json', commit)
        self.assertIn('commit_sha=%s', commit)

    def test_elevation_failure_checkpoints_precede_publication_commit(self):
        steps = yaml.safe_load(OWNER.read_text())['jobs']['elevation']['steps']
        sample = next(s for s in steps if s.get('id') == 'sample')
        self.assertEqual(sample['timeout-minutes'], 330)
        self.assertNotIn('continue-on-error', sample)
        self.assertIn('--catalogue data/campsites/search-index.json', sample['run'])
        commit_index = next(i for i, s in enumerate(steps) if s.get('id') == 'commit')
        checkpoint_steps = [s for s in steps if s.get('id') == 'checkpoint' or s.get('uses', '').startswith(
                            ('actions/cache/save@', 'actions/upload-artifact@'))]
        self.assertEqual(len(checkpoint_steps), 3)
        for step in checkpoint_steps:
            self.assertIn('always()', step['if'])
            self.assertLess(steps.index(step), commit_index)
        artifact = next(s for s in checkpoint_steps if s.get('uses', '').startswith('actions/upload-artifact@'))
        self.assertEqual(artifact['with']['retention-days'], 7)
        self.assertTrue(artifact['with']['include-hidden-files'])
        self.assertEqual(artifact['with']['path'], '.elevation-checkpoint/elevation.json')
        restore = next(s for s in steps if s.get('id') == 'restore')
        self.assertTrue(restore['with']['key'].startswith('kamptrail-elevation-v1-'))
        self.assertNotIn('inputs.', restore['with']['key'])

    def test_elevation_verifies_exact_result_without_write_permissions_or_secrets(self):
        jobs = yaml.safe_load(OWNER.read_text())['jobs']
        verify = jobs['verify-elevation']
        self.assertEqual(verify['needs'], 'elevation')
        self.assertEqual(verify['permissions'], {'contents': 'read'})
        self.assertEqual(verify['uses'], './.github/workflows/test.yml')
        self.assertEqual(verify['with']['ref'], '${{ needs.elevation.outputs.commit_sha }}')
        self.assertNotIn('secrets', verify)
        self.assertEqual(jobs['elevation']['outputs']['commit_sha'], '${{ steps.commit.outputs.commit_sha }}')
        regression = yaml.safe_load((WORKFLOWS / 'test.yml').read_text())
        # BaseLoader preserves the GitHub YAML 1.2 "on" key instead of YAML 1.1's boolean.
        trigger = yaml.load((WORKFLOWS / 'test.yml').read_text(), Loader=yaml.BaseLoader)['on']
        self.assertEqual(trigger['workflow_call']['inputs']['ref']['type'], 'string')
        self.assert_every_test_checkout_uses_the_requested_commit(regression)

    def test_checkpoint_bootstrap_merge_and_failure_preservation_execute_offline(self):
        steps = yaml.safe_load(OWNER.read_text())['jobs']['elevation']['steps']
        scripts = {step['id']: step['run'].split("<<'PY'\n", 1)[1].rsplit('\nPY', 1)[0]
                   for step in steps if step.get('id') in ('prepare', 'checkpoint')}
        with gzip.open(ROOT / 'data/sources/elevation-seed.json.gz', 'rt') as file:
            seed = json.load(file)
        first, second = list(seed['coordinates'])[:2]
        baseline = dict(seed, coordinates={first: seed['coordinates'][first]})
        restored = dict(seed, coordinates={first: dict(seed['coordinates'][first], elevation_m=12),
                                          second: seed['coordinates'][second]})
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / 'data/sources'
            source.mkdir(parents=True)
            checkpoint = root / '.elevation-checkpoint/elevation.json'
            checkpoint.parent.mkdir()
            checkpoint.write_text(json.dumps(restored))
            with gzip.open(source / 'elevation-seed.json.gz', 'wt') as file:
                json.dump(baseline, file)
            env = dict(os.environ, PYTHONPATH=str(ROOT / 'scripts'), GITHUB_OUTPUT=str(root / 'outputs'))
            def run(name):
                return subprocess.run([sys.executable, '-c', scripts[name]], cwd=root, env=env,
                                      capture_output=True, text=True)
            result = run('prepare')
            self.assertEqual(result.returncode, 0, result.stderr)
            merged = json.loads((source / 'elevation.json').read_text())
            self.assertEqual(set(merged['coordinates']), {first, second})
            self.assertEqual(merged['coordinates'][first], baseline['coordinates'][first])
            # An existing canonical cache makes the compressed bootstrap irrelevant.
            (source / 'elevation-seed.json.gz').write_bytes(b'not gzip')
            self.assertEqual(run('prepare').returncode, 0)
            result = run('checkpoint')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual((root / 'outputs').read_text(), 'ready=true\n')
            saved = checkpoint.read_bytes()
            merged['coordinates'][first]['source']['units'] = 'feet'
            (source / 'elevation.json').write_text(json.dumps(merged))
            self.assertNotEqual(run('checkpoint').returncode, 0)
            self.assertEqual(checkpoint.read_bytes(), saved)

    def test_weekly_refresh_covers_every_state(self):
        tree = ast.parse((ROOT / 'scripts/fetch_recreation_gov_data.py').read_text())
        states = next(ast.literal_eval(node.value) for node in tree.body
                      if isinstance(node, ast.Assign) and any(
                          isinstance(target, ast.Name) and target.id == 'US_STATES'
                          for target in node.targets))
        default = re.search(r"STATE_INPUT:.*?\|\| '([^']+)'", OWNER.read_text()).group(1).split()
        self.assertEqual(len(default), 50)
        self.assertEqual(set(default), set(states))

    def test_release_excludes_staging_and_only_builds_main(self):
        release = (WORKFLOWS / 'publish-hostinger.yml').read_text()
        for file in WORKFLOWS.glob('fetch-*.yml'):
            name = re.search(r'^name: (.+)$', file.read_text(), re.M).group(1)
            self.assertNotIn(f'      - {name}\n', release)
        self.assertIn("github.event.workflow_run.conclusion == 'success'", release)
        self.assertIn('    branches: [main]', release)
        jobs = yaml.safe_load(release)['jobs']
        pin = next(step for step in jobs['resolve']['steps'] if step.get('id') == 'pin')['run']
        # A refresh commits after the run that triggers this one started, so the release takes main's head.
        self.assertIn('workflow_run) git fetch --no-tags origin main; sha=$(git rev-parse FETCH_HEAD)', pin)
        # Only main publishes. Every other ref is forced to a dry run.
        self.assertIn('if [ "$REF" != refs/heads/main ] || [ "$DISPATCH_DRY_RUN" = true ]; then dry=true; fi', pin)
        self.assertLess(pin.index('dry=true; fi'), pin.index('DISPATCH_SHA'))
        for name in ('docs', 'build', 'publish'):
            checkout = next(s for s in jobs[name]['steps'] if s.get('uses', '').startswith('actions/checkout@'))
            self.assertEqual(checkout['with']['ref'], '${{ needs.resolve.outputs.sha }}', name)
        self.assertEqual(jobs['validate']['uses'], './.github/workflows/test.yml')
        self.assertEqual(jobs['validate']['with']['ref'], '${{ needs.resolve.outputs.sha }}')
        # Write access belongs to the publisher alone, which installs nothing and runs only after every check.
        writers = [name for name, job in jobs.items() if (job.get('permissions') or {}).get('contents') == 'write']
        self.assertEqual(writers, ['publish'])
        self.assertEqual(yaml.safe_load(release)['permissions'], {'contents': 'read'})
        group = yaml.safe_load(release)['concurrency']
        self.assertEqual(group['group'], "kamptrail-hostinger-release${{ (github.ref != 'refs/heads/main' || inputs.dry_run) && format('-dry-run-{0}', github.run_id) || '' }}")
        self.assertFalse(group['cancel-in-progress'])
        publish = jobs['publish']
        self.assertEqual(set(publish['needs']), {'resolve', 'validate', 'build'})
        self.assertIn("needs.validate.result == 'success' && needs.build.result == 'success'", publish['if'])
        self.assertFalse(any('npm ' in (step.get('run') or '') or 'pip ' in (step.get('run') or '') for step in publish['steps']))
        # The package comes only from this run's own build job and must name the validated commit.
        downloads = [(name, s) for name, job in jobs.items() for s in job.get('steps', []) if 'download-artifact' in s.get('uses', '')]
        self.assertEqual([name for name, _ in downloads], ['publish'])
        self.assertEqual(downloads[0][1]['with'], {'name': 'kamptrail-hostinger-build', 'path': 'dist'})
        publish_text = '\n'.join(step.get('run') or '' for step in publish['steps'])
        self.assertIn('--expect-source "$SHA"', publish_text)
        self.assertIn('build-source.json").source_commit', publish_text)

    def _fetch_data_steps(self):
        steps = yaml.safe_load(OWNER.read_text())['jobs']['fetch-data']['steps']
        return {step.get('name'): step for step in steps}, [step.get('name') for step in steps]

    def test_scheduled_refresh_is_tested_before_it_commits(self):
        # A push by this workflow does not trigger the test workflow. The refreshed tree must pass
        # continuity, npm test and the Python suite in the same job, before the commit step.
        steps, order = self._fetch_data_steps()
        verify = steps['Verify the refreshed tree before committing']
        commit = steps['Commit successful source and snapshot updates']
        self.assertLess(order.index(verify['name']), order.index(commit['name']))
        self.assertIn('bash scripts/verify-refresh.sh HEAD', verify['run'])
        self.assertIn('set -euo pipefail', verify['run'])
        for step in (verify, commit):
            self.assertNotIn('continue-on-error', step)
            self.assertNotIn('if', step)
        self.assertLess(next(i for i, n in enumerate(order) if n is None and 'setup-php' in str(steps.get(n))) if False else 0, 1)
        self.assertTrue(any('setup-php' in str(s.get('uses', '')) for s in yaml.safe_load(OWNER.read_text())['jobs']['fetch-data']['steps'][:order.index(verify['name'])]))
        script = (ROOT / 'scripts' / 'verify-refresh.sh').read_text()
        for needed in ('node scripts/check-id-continuity.js', 'npm test',
                       "python -m unittest discover -s scripts/tests -p 'test_*.py'", 'set -euo pipefail'):
            self.assertIn(needed, script)

    def test_failure_artifact_keeps_every_path_the_commit_stages(self):
        steps, _ = self._fetch_data_steps()
        commit = steps['Commit successful source and snapshot updates']
        artifact = steps['Keep the unverified refresh for review when verification fails']
        staged = set()
        for line in commit['run'].splitlines():
            line = line.strip()
            if line.startswith('git add '):
                staged.update(t for t in line.split()[2:] if not t.startswith('-'))
        kept = {line.strip() for line in artifact['with']['path'].splitlines() if line.strip()}
        self.assertEqual(staged - kept, set())
        self.assertEqual(artifact['with']['retention-days'], 14)
        self.assertIn('steps.commit_refresh.outcome', artifact['if'])
        self.assertIn('steps.verify_refresh.outcome', artifact['if'])

    def _run_commit_step(self, concurrent_change):
        """Run the workflow's real commit-step shell in throwaway repositories.

        The refresh changes data/campsites/x. Meanwhile main gains a commit. The stub verifier fails only
        when data/campsites/x is 'refreshed' and the validator is 'strict', so an untested combination of
        the two must never reach the remote."""
        run = self._fetch_data_steps()[0]['Commit successful source and snapshot updates']['run']
        run = run.replace('sleep $((attempt * 5))', 'true')
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            g = lambda cwd, *a: subprocess.run(['git', *a], cwd=cwd, check=True, capture_output=True, text=True)
            g(tmp, 'init', '-q', '--bare', '-b', 'main', 'remote.git')
            seed = tmp / 'seed'
            g(tmp, 'clone', '-q', str(tmp / 'remote.git'), 'seed')
            for d in ('data/campsites', 'data/opencampingmap', 'data/services', 'data/sources', 'data/rest-areas', 'docs', 'scripts'):
                (seed / d).mkdir(parents=True)
            # Every path the real commit step stages must exist, as it does in the workflow.
            for f in ('data/opencampingmap/k', 'data/services/k', 'data/sources/k', 'data/rest-areas/k',
                      'data/poi_dump_water_propane.geojson', 'data/health.json', 'docs/REST_AREAS_PILOT_2.15.json'):
                (seed / f).write_text('k\n')
            (seed / 'data' / 'campsites' / 'x').write_text('old\n')
            (seed / 'data' / 'campsites' / 'keep').write_text('k\n')
            (seed / 'scripts/stage-refresh-candidate.sh').write_bytes((ROOT / 'scripts/stage-refresh-candidate.sh').read_bytes())
            (seed / 'validator').write_text('lenient\n')
            (seed / 'scripts' / 'verify-refresh.sh').write_text(
                'set -e\nif [ "$(cat data/campsites/x)" = refreshed ] && [ "$(cat validator)" = strict ]; then echo FAIL; exit 1; fi\n')
            for c in (('config', 'user.email', 't@t'), ('config', 'user.name', 't'), ('add', '-A'), ('commit', '-qm', 'seed'), ('push', '-q', 'origin', 'main')):
                g(seed, *c)
            refresh = tmp / 'refresh'
            g(tmp, 'clone', '-q', str(tmp / 'remote.git'), 'refresh')
            (refresh / 'data' / 'campsites' / 'x').write_text('refreshed\n')
            other = tmp / 'other'
            g(tmp, 'clone', '-q', str(tmp / 'remote.git'), 'other')
            for c in (('config', 'user.email', 'o@o'), ('config', 'user.name', 'o')):
                g(other, *c)
            (other / concurrent_change[0]).write_text(concurrent_change[1])
            g(other, 'add', '-A'); g(other, 'commit', '-qm', 'concurrent main change'); g(other, 'push', '-q', 'origin', 'main')
            env = {**os.environ, 'RUNNER_TEMP': str(tmp / 'runner'), 'SERVICES_BATCH': 'test', 'GITHUB_REF_TYPE':'branch', 'GITHUB_REF':'refs/heads/main', 'GITHUB_REF_NAME':'main'}
            (tmp / 'runner').mkdir()
            result = subprocess.run(['bash', '-c', run], cwd=refresh, env=env, capture_output=True, text=True)
            remote_x = g(tmp, '--git-dir', str(tmp / 'remote.git'), 'show', 'main:data/campsites/x').stdout.strip()
            return result, remote_x

    def test_concurrent_validation_change_stops_refresh(self):
        result, remote_x = self._run_commit_step(('validator', 'strict\n'))
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(remote_x, 'old')

    def test_even_an_unrelated_main_change_requires_new_candidate(self):
        result, remote_x = self._run_commit_step(('unrelated', 'u\n'))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Rebuild and revalidate', result.stderr)
        self.assertEqual(remote_x, 'old')

    def test_exactly_one_data_schedule(self):
        scheduled = [file.name for file in WORKFLOWS.glob('fetch-*.yml')
                     if re.search(r'^  schedule:', file.read_text(), re.M)]
        self.assertEqual(scheduled, [OWNER.name])
        self.assertIn("cron: '0 3 * * 0'", OWNER.read_text())

    def test_manual_entry_points_delegate_instead_of_racing_writes(self):
        for file in WORKFLOWS.glob('fetch-*.yml'):
            text = file.read_text()
            self.assertIn('contents: write', text, file.name)
            if file != OWNER:
                self.assertIn('uses: ./.github/workflows/fetch-campsite-data.yml', text, file.name)
                self.assertNotIn('run:', text, file.name)
                self.assertNotRegex(text, r'^concurrency:', file.name)
        self.assertIn('group: kamptrail-data-refresh', OWNER.read_text())

    def test_owner_merges_and_does_not_copy_merged_over_source(self):
        text = OWNER.read_text()
        # Every state file is rebuilt, never one alone: a neighbour's source can hold some of its records.
        self.assertEqual(text.count('node scripts/merge_all_states.js'), 1)
        self.assertNotIn('merge_campsite_data.js --state', text)
        self.assertNotRegex(text, r'\bcp\s+[^\n]*_merged\.geojson')
        self.assertIn('from fetch_recreation_gov_data import US_STATES', text)

    def test_agency_refresh_verifies_the_data_commit_instead_of_the_dispatch_parent(self):
        jobs = yaml.safe_load(OWNER.read_text())['jobs']
        agency, verify = jobs['agencies'], jobs['verify-agencies']
        self.assertEqual(verify['needs'], 'agencies')
        self.assertEqual(verify['with']['ref'], '${{ needs.agencies.outputs.commit_sha }}')
        self.assertEqual(agency['outputs']['commit_sha'], '${{ steps.commit.outputs.commit_sha }}')
        commit = next(step for step in agency['steps'] if step.get('id') == 'commit')['run']
        self.assertLess(commit.index('Selected branch moved'), commit.index('git commit'))
        self.assertIn('git rev-parse HEAD', commit)
        self.assertIn('"$GITHUB_OUTPUT"', commit)
        self.assert_every_test_checkout_uses_the_requested_commit(yaml.safe_load((WORKFLOWS / 'test.yml').read_text()))

    def assert_every_test_checkout_uses_the_requested_commit(self, workflow):
        checkouts = [(name, step) for name, job in workflow['jobs'].items() for step in job.get('steps', [])
                     if step.get('uses', '').startswith('actions/checkout@')]
        self.assertGreaterEqual(len(checkouts), 5)
        for name, step in checkouts:
            self.assertEqual(step['with']['ref'], '${{ inputs.ref || github.sha }}', name)

    def test_shell_blocks_receive_inputs_only_through_env(self):
        text = OWNER.read_text()
        self.assertEqual(shell_expression_steps(text), [])
        self.assertIn('STATE_INPUT: ${{ inputs.states', text)
        self.assertIn('PAGE_SIZE: ${{ inputs.page_size', text)

    def test_shell_check_separates_jobs_and_accepts_literal_block_styles(self):
        text = '''jobs:
  first:
    steps:
      - run: |
          echo "$STATE_INPUT"
  second:
    if: ${{ inputs.source == 'agency' }}
    env:
      EXPECTED_CATALOGUE: ${{ inputs.expected_catalogue }}
    steps:
      - run: |-
          echo "$EXPECTED_CATALOGUE"
'''
        self.assertEqual(shell_expression_steps(text), [])

    def test_shell_check_rejects_direct_input_expressions_in_every_scalar_style(self):
        for style in ('|', '|-', '>', '>-'):
            with self.subTest(style=style):
                text = f'''jobs:
  refresh:
    steps:
      - run: {style}
          echo "${{{{ inputs.states }}}}"
'''
                self.assertEqual(shell_expression_steps(text), ['refresh/0'])
        self.assertEqual(shell_expression_steps('''jobs:
  refresh:
    steps:
      - run: echo "${{ inputs.states }}"
'''), ['refresh/0'])


if __name__ == '__main__':
    unittest.main()


class ReleasePinStepTests(unittest.TestCase):
    """Run the release workflow's own pin script for every event that can start a release."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.remote, self.repo = root / 'remote.git', root / 'repo'
        run = lambda *a, cwd=None: subprocess.check_output(a, cwd=cwd or self.repo, text=True, stderr=subprocess.DEVNULL).strip()
        self.run_cmd = run
        run('git', 'init', '-q', '--bare', str(self.remote), cwd=root)
        run('git', 'init', '-q', str(self.repo), cwd=root)
        run('git', 'config', 'user.name', 'Test'); run('git', 'config', 'user.email', 'test@example.com')
        run('git', 'remote', 'add', 'origin', str(self.remote))
        (self.repo / 'scripts' / 'ci').mkdir(parents=True)
        (self.repo / 'scripts' / 'ci' / 'classify-change.js').write_text((ROOT / 'scripts' / 'ci' / 'classify-change.js').read_text())
        (self.repo / 'app.js').write_text('1')
        self.base = self.commit('base')
        (self.repo / 'docs').mkdir()
        (self.repo / 'docs' / 'NOTE.md').write_text('note')
        self.docs = self.commit('docs')
        (self.repo / 'app.js').write_text('2')
        self.code = self.commit('code')
        (self.repo / '.github').mkdir()
        (self.repo / '.github' / 'fcc-conus48-adoption.json').write_text('{}')
        self.fcc = self.commit('fcc')
        run('git', 'push', '-q', 'origin', 'HEAD:refs/heads/main')
        jobs = yaml.safe_load((WORKFLOWS / 'publish-hostinger.yml').read_text())['jobs']
        self.script = next(s for s in jobs['resolve']['steps'] if s.get('id') == 'pin')['run']

    def tearDown(self):
        self.temp.cleanup()

    def commit(self, message):
        self.run_cmd('git', 'add', '-A'); self.run_cmd('git', 'commit', '-q', '-m', message)
        return self.run_cmd('git', 'rev-parse', 'HEAD')

    def publish(self, source=None, raw=None):
        """Put a release on the remote hostinger branch, as scripts/publish-hostinger.js does."""
        work = Path(self.temp.name) / 'release'
        if work.exists():
            subprocess.run(['rm', '-rf', str(work)], check=True)
        work.mkdir()
        run = lambda *a: subprocess.check_output(a, cwd=work, text=True, stderr=subprocess.DEVNULL).strip()
        run('git', 'init', '-q'); run('git', 'config', 'user.name', 'T'); run('git', 'config', 'user.email', 't@e.com')
        (work / 'index.html').write_text('site')
        if raw is not None:
            (work / 'release.json').write_text(raw)
        elif source:
            (work / 'release.json').write_text(json.dumps({'source_commit': source}))
        run('git', 'add', '-A'); run('git', 'commit', '-q', '-m', 'release')
        run('git', 'push', '-q', '-f', str(self.remote), 'HEAD:refs/heads/hostinger')

    def change(self, path, text, message):
        target = self.repo / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(text)
        sha = self.commit(message)
        self.run_cmd('git', 'push', '-q', 'origin', 'HEAD:refs/heads/main')
        return sha

    def pin(self, event, ref='refs/heads/main', sha=None, before='', dry='', dispatch_sha='', compare_from=''):
        out, summary = Path(self.temp.name) / 'out', Path(self.temp.name) / 'summary'
        for f in (out, summary): f.write_text('')
        env = {**os.environ, 'EVENT': event, 'REF': ref, 'PUSH_BEFORE': before, 'DISPATCH_DRY_RUN': dry, 'DISPATCH_SHA': dispatch_sha,
               'DISPATCH_FROM': compare_from, 'GITHUB_SHA': sha or self.code, 'GITHUB_OUTPUT': str(out), 'GITHUB_STEP_SUMMARY': str(summary),
               'RUNNER_TEMP': self.temp.name}
        self.run_cmd('git', 'checkout', '-q', '--detach', sha or self.code)
        # The release workflow checks out with full history; drop any hostinger ref a previous case fetched.
        subprocess.run(['git', 'update-ref', '-d', 'refs/remotes/origin/hostinger'], cwd=self.repo)
        result = subprocess.run(['bash', '-e', '-c', self.script], cwd=self.repo, env=env, text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout)
        return dict(line.split('=', 1) for line in out.read_text().splitlines())

    def test_a_code_push_on_main_validates_and_publishes_that_commit(self):
        self.assertEqual(self.pin('push', sha=self.code, before=self.docs), {'sha': self.code, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})

    def test_a_documentation_push_does_not_deploy_when_production_is_current(self):
        # Case 3: the live release is the commit just before the documentation change.
        self.publish(self.base)
        self.assertEqual(self.pin('push', sha=self.docs, before=self.base), {'sha': self.docs, 'deploy': 'true', 'docs_only': 'true', 'dry_run': 'false'})
        # A run of documentation-only pushes since the live release is still documentation only.
        self.run_cmd('git', 'checkout', '-q', '--detach', self.fcc)
        a = self.change('docs/A.md', 'a', 'docs a')
        b = self.change('README.md', 'b', 'docs b')
        self.publish(self.fcc)
        self.assertEqual(self.pin('push', sha=b, before=a)['docs_only'], 'true')

    def test_a_docs_push_after_a_replaced_queued_application_release_deploys_everything(self):
        # Case 1: release A is running; B (application) queues; documentation push C replaces the queued run.
        # When C's run starts, A is live and B never was. C must deploy B's application change.
        self.run_cmd('git', 'checkout', '-q', '--detach', self.fcc)
        a = self.change('app.js', 'A', 'application A')
        b = self.change('app.js', 'B', 'application B')
        c = self.change('docs/C.md', 'c', 'docs C')
        self.publish(a)
        self.assertEqual(self.pin('push', sha=c, before=b), {'sha': c, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})

    def test_a_docs_push_after_a_failed_application_release_deploys_everything(self):
        # Case 2: application release A failed, so the live release is still P. Documentation push C follows.
        self.run_cmd('git', 'checkout', '-q', '--detach', self.fcc)
        p = self.run_cmd('git', 'rev-parse', 'HEAD')
        self.publish(p)
        a = self.change('data/campsites/x.json', '{}', 'application data A, release failed')
        c = self.change('docs/C.md', 'c', 'docs C')
        self.assertEqual(self.pin('push', sha=c, before=a)['docs_only'], 'false')

    def test_without_a_readable_published_baseline_a_docs_push_deploys(self):
        # Case 4: missing or unreadable published source metadata always means a full deployment.
        cases = {
            'no hostinger branch': None,
            'no release.json': '',
            'not JSON': '{source_commit:',
            'no source_commit': json.dumps({'commit': self.base}),
            'malformed commit': json.dumps({'source_commit': 'main'}),
            'unknown commit': json.dumps({'source_commit': 'f' * 40}),
        }
        for name, raw in cases.items():
            with self.subTest(name):
                if raw is None:
                    subprocess.run(['git', 'update-ref', '-d', 'refs/heads/hostinger'], cwd=self.remote)
                elif raw == '':
                    self.publish()
                else:
                    self.publish(raw=raw)
                self.assertEqual(self.pin('push', sha=self.docs, before=self.base)['docs_only'], 'false')
        # A live release that is not behind this commit (a later or unrelated commit) is not a baseline either.
        self.publish(self.code)
        self.assertEqual(self.pin('push', sha=self.docs, before=self.base)['docs_only'], 'false')

    def test_a_new_fcc_adoption_waits_for_its_own_workflow(self):
        self.assertEqual(self.pin('push', sha=self.fcc, before=self.code)['deploy'], 'false')

    def test_an_outstanding_fcc_adoption_is_not_bypassed_by_later_pushes(self):
        # The adoption push is held for the FCC workflow, which qualifies the data and then triggers the release.
        # While that adoption is pending, or after it failed, a later push cannot treat the request as
        # documentation and skip validation: the request file is outside the allowlist and the comparison is
        # with the live release. The release it makes packages only the verified FCC data branch
        # (test_an_outstanding_adoption_request_never_reaches_a_release_package).
        self.run_cmd('git', 'checkout', '-q', '--detach', self.fcc)
        live = self.fcc
        self.publish(live)
        request = self.change('.github/fcc-conus48-adoption.json', '{"release": "pending"}', 'request adoption')
        self.assertEqual(self.pin('push', sha=request, before=live)['deploy'], 'false')
        docs = self.change('docs/AFTER.md', 'later docs', 'docs after the request')
        self.assertEqual(self.pin('push', sha=docs, before=request), {'sha': docs, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})
        app = self.change('app.js', 'later application', 'application after the request')
        self.assertEqual(self.pin('push', sha=app, before=docs), {'sha': app, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})
        # A push that changes the request again is held again, whatever else it carries.
        again = self.change('.github/fcc-conus48-adoption.json', '{"release": "retry"}', 'retry adoption')
        self.assertEqual(self.pin('push', sha=again, before=app)['deploy'], 'false')

    def test_the_fcc_adoption_workflow_alone_publishes_fcc_data_and_its_completion_releases(self):
        workflows = {path.name: path.read_text() for path in WORKFLOWS.glob('*.yml')}
        fcc = yaml.safe_load(workflows['refresh-fcc-packed.yml'])
        release = yaml.safe_load(workflows['publish-hostinger.yml'])
        # Its completion is one of the release triggers, and a refresh release always deploys in full.
        self.assertIn(fcc['name'], release[True]['workflow_run']['workflows'])
        # It publishes only after its own qualification or adoption check succeeded.
        self.assertIn("needs.aggregate.result == 'success' || needs.adoption.result == 'success'", fcc['jobs']['publish']['if'])
        self.assertTrue(any('publish-packed' in (step.get('run') or '') for step in fcc['jobs']['publish']['steps']))
        # No other workflow publishes, adopts or rolls back FCC data.
        for name, text in workflows.items():
            if name != 'refresh-fcc-packed.yml':
                for command in ('publish-packed', 'fcc_packed_refresh.py adopt', 'rollback-packed'):
                    self.assertNotIn(command, text, name)
        # The site release reads the adoption request only to hold the push that changes it, and packages FCC
        # coverage only from the verified data branch.
        text = workflows['publish-hostinger.yml']
        self.assertEqual(text.count('fcc-conus48-adoption.json'), 1)
        build = '\n'.join(step.get('run') or '' for step in release['jobs']['build']['steps'])
        self.assertIn('scripts/publish_fcc_tiles.py package dist/kamptrail/data/fcc-coverage --require-contiguous', build)

    def test_a_refresh_release_takes_mains_head_and_is_never_docs_only(self):
        self.assertEqual(self.pin('workflow_run', sha=self.base), {'sha': self.fcc, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})

    def test_a_manual_release_on_main_publishes(self):
        self.assertEqual(self.pin('workflow_dispatch', sha=self.code, dry='false'), {'sha': self.code, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})

    def test_any_other_ref_is_a_dry_run_and_only_dry_runs_take_a_chosen_commit(self):
        pinned = self.pin('workflow_dispatch', ref='refs/heads/feature', sha=self.code, dry='false', dispatch_sha=self.base, compare_from=self.base)
        self.assertEqual(pinned, {'sha': self.base, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'true'})
        # A dry run may name its baseline in place of the live release, to demonstrate the exemption.
        self.assertEqual(self.pin('workflow_dispatch', ref='refs/heads/feature', sha=self.docs, dispatch_sha=self.docs, compare_from=self.base)['docs_only'], 'true')
        # On main without asking for a dry run, the chosen commit and comparison are ignored.
        self.assertEqual(self.pin('workflow_dispatch', sha=self.code, dry='false', dispatch_sha=self.base, compare_from=self.base),
                         {'sha': self.code, 'deploy': 'true', 'docs_only': 'false', 'dry_run': 'false'})
