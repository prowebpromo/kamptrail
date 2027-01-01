"""Ensure the forecast channel cannot publish untrusted or unvalidated artifacts."""
from pathlib import Path
import os
import re
import subprocess
import tempfile
import unittest
import yaml

ROOT = Path(__file__).resolve().parents[2]


class ForecastWorkflowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.text = (ROOT / '.github/workflows/publish-forecasts.yml').read_text()
        cls.workflow = yaml.load(cls.text, Loader=yaml.BaseLoader)

    def test_only_trusted_main_events_and_separate_serialized_data_channel(self):
        self.assertEqual(set(self.workflow['on']), {'schedule', 'workflow_dispatch'})
        self.assertEqual(self.workflow['permissions'], {'contents': 'read'})
        self.assertEqual(self.workflow['concurrency']['cancel-in-progress'], 'false')
        for job in self.workflow['jobs'].values():
            self.assertIn("github.repository == 'prowebpromo/kamptrail'", job['if'])
            self.assertIn("github.ref == 'refs/heads/main'", job['if'])
        self.assertNotRegex(self.text, r'(?i)(git\s+(push|commit)|publish-hostinger|workflow_run|pull_request|id-token:)')

    def test_write_authority_is_isolated_after_readonly_validation(self):
        jobs = self.workflow['jobs']
        self.assertEqual(set(jobs), {'produce', 'publish', 'next'})
        self.assertEqual(jobs['produce']['permissions'], {'contents': 'read'})
        self.assertEqual(jobs['publish']['permissions'], {'contents': 'write'})
        self.assertEqual(jobs['publish']['needs'], 'produce')
        producer_runs = '\n'.join(step.get('run', '') for step in jobs['produce']['steps'])
        self.assertIn('scripts/fetch_forecasts.py', producer_runs)
        self.assertIn('scripts/publish_forecasts.py', producer_runs)
        self.assertIn("python -m unittest discover -s scripts/tests -p 'test_fetch_forecasts.py'", producer_runs)
        self.assertIn("python3 -m unittest discover -s scripts/tests -p 'test_publish_forecasts.py'", producer_runs)
        self.assertLess(producer_runs.index('test_fetch_forecasts.py'), producer_runs.index('python scripts/fetch_forecasts.py'))
        self.assertNotIn('--publish', producer_runs)
        write_steps = [step for step in jobs['publish']['steps'] if '--publish' in step.get('run', '')]
        self.assertEqual(len(write_steps), 1)
        self.assertEqual(write_steps[0]['env'], {'GITHUB_TOKEN': '${{ github.token }}'})
        self.assertNotIn('secrets.', self.text)

    def test_extra_slots_stop_early_and_never_publish_without_a_new_package(self):
        jobs = self.workflow['jobs']
        steps = jobs['produce']['steps']
        gate = next(i for i, step in enumerate(steps) if step.get('id') == 'need')
        self.assertIn('--check-due', steps[gate]['run'])
        # The check compares the live forecast with the catalogue that was just built.
        self.assertIn('build-search-index.js', steps[gate - 1]['run'])
        self.assertEqual(len(steps[gate + 1:]), 4)
        for step in steps[gate + 1:]:
            self.assertEqual(step['if'], "steps.need.outputs.due == 'true'")
        self.assertTrue(jobs['publish']['if'].startswith("needs.produce.outputs.artifact_id != '' && "))

    def run_step(self, step, *, waited=3600, dispatch='exit 0'):
        # Runs the real step text against a stand-in for the GitHub command line.
        with tempfile.TemporaryDirectory() as folder:
            log = Path(folder) / 'log'
            for name, body in {
                'gh': f'echo "$*" >> {log}\ncase "$*" in *dispatches*) {dispatch};; *) date -u -d "-{waited} seconds" +%Y-%m-%dT%H:%M:%SZ;; esac',
                'sleep': f'echo "sleep $*" >> {log}',
            }.items():
                (Path(folder) / name).write_text('#!/bin/bash\n' + body + '\n')
                (Path(folder) / name).chmod(0o755)
            env = {**os.environ, 'PATH': folder + ':' + os.environ['PATH'], 'GITHUB_REPOSITORY': 'prowebpromo/kamptrail', 'GITHUB_RUN_ID': '7'}
            result = subprocess.run(['bash', '-e', '-c', step['run']], env=env, capture_output=True, text=True)
            calls = [line for line in log.read_text().splitlines() if 'dispatches' in line]
            return result.returncode, result.stdout, calls

    def test_each_publication_starts_one_delayed_successor(self):
        after = self.workflow['jobs']['next']
        self.assertEqual(after['needs'], ['produce', 'publish'])
        self.assertTrue(after['if'].startswith("always() && needs.produce.outputs.due != 'false' && "))
        self.assertEqual(after['permissions'], {'actions': 'write'})
        self.assertEqual(self.workflow['jobs']['produce']['outputs']['due'], '${{ steps.need.outputs.due }}')
        text = (ROOT / '.github/workflows/start-next-forecast.yml').read_text()
        waiter = yaml.load(text, Loader=yaml.BaseLoader)
        self.assertEqual(set(waiter['on']), {'workflow_dispatch'})
        self.assertEqual(waiter['permissions'], {})
        # A shared group would hold back publications during the wait.
        self.assertNotEqual(waiter['concurrency']['group'], self.workflow['concurrency']['group'])
        self.assertEqual(waiter['concurrency']['cancel-in-progress'], 'true')
        self.assertEqual(set(waiter['jobs']), {'start'})
        start = waiter['jobs']['start']
        self.assertEqual(start['environment'], 'forecast-refresh')
        self.assertEqual(start['permissions'], {'actions': 'write'})
        self.assertIn("github.ref == 'refs/heads/main'", start['if'])
        self.assertNotIn('secrets.', text)

        (wait_step,), (start_step,) = after['steps'], start['steps']
        code, _, calls = self.run_step(wait_step)
        self.assertEqual((code, len(calls)), (0, 1))
        self.assertIn('start-next-forecast.yml/dispatches -f ref=main', calls[0])
        code, out, calls = self.run_step(wait_step, dispatch='exit 1')
        self.assertEqual((code, len(calls)), (0, 1))
        self.assertIn('::warning::', out)

        code, _, calls = self.run_step(start_step)
        self.assertEqual((code, len(calls)), (0, 1))
        self.assertIn('publish-forecasts.yml/dispatches -f ref=main', calls[0])
        # A missing wait timer must end the chain, not make it run nonstop.
        code, out, calls = self.run_step(start_step, waited=20)
        self.assertEqual((code, calls), (1, []))
        self.assertIn('60-minute wait timer', out)
        code, _, calls = self.run_step(start_step, dispatch='exit 1')
        self.assertEqual((code, len(calls)), (1, 3))

    def test_actions_are_pinned_and_artifacts_are_same_run_only(self):
        jobs = self.workflow['jobs']
        upload = next(step for step in jobs['produce']['steps'] if step.get('uses', '').startswith('actions/upload-artifact@'))
        self.assertEqual(upload['id'], 'forecast_package')
        self.assertEqual(jobs['produce']['outputs']['artifact_id'], '${{ steps.forecast_package.outputs.artifact-id }}')
        for job in self.workflow['jobs'].values():
            for step in job['steps']:
                if 'uses' in step:
                    self.assertRegex(step['uses'], r'@[a-f0-9]{40}$')
                if step.get('uses', '').startswith('actions/checkout@'):
                    self.assertEqual(step['with']['persist-credentials'], 'false')
                    self.assertEqual(step['with']['ref'], '${{ github.sha }}')
                if step.get('uses', '').startswith('actions/download-artifact@'):
                    # Failed-job reruns have a new run_attempt, while their
                    # successful producer still owns the original artifact ID.
                    self.assertEqual(step['with']['artifact-ids'], '${{ needs.produce.outputs.artifact_id }}')
                    self.assertEqual(step['with']['merge-multiple'], 'true')
                    self.assertNotIn('name', step['with'])
                    self.assertNotIn('run_attempt', str(step['with']))
                    self.assertNotIn('run-id', step['with'])
                    self.assertNotIn('github-token', step['with'])
        self.assertIn('environment/forecast-linux-64.lock', self.text)
        self.assertIn('sha256sum --check --status', self.text)
        for block in re.findall(r'        run: \|\n(.*?)(?=\n      - |\Z)', self.text, re.S):
            self.assertNotIn('${{', block)


if __name__ == '__main__':
    unittest.main()
