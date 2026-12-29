"""Exercise actual workflow commit steps, branch validation and event routing offline."""
import os
from pathlib import Path
import re
import subprocess
import tempfile
import unittest

import yaml

ROOT = Path(__file__).resolve().parents[2]
WF = ROOT / '.github/workflows'


def workflow(name):
    return yaml.safe_load((WF / (name + '.yml')).read_text())


def commit_script(job):
    source = 'refresh-national-clearances' if job == 'publish' else 'fetch-campsite-data'
    return next(s['run'] for s in workflow(source)['jobs'][job]['steps']
                if 'git commit -m' in s.get('run', ''))


CASES = {
    'fetch-data': 'data/campsites/sample.json',
    'agencies': 'data/campsites/agency/sample.json',
    'elevation': 'data/sources/elevation.json',
    'services': 'data/services/sample.json',
    'publish': 'data/clearances/sample.json',
}


class RefreshCandidates(unittest.TestCase):
    def git(self, *args):
        return subprocess.check_output(['git', *args], cwd=self.repo, text=True,
                                       stderr=subprocess.PIPE).strip()

    def prepare(self, tmp, job, branch):
        self.repo = tmp / 'source'
        self.repo.mkdir()
        self.remote = tmp / 'remote.git'
        self.git('init', '--bare', '-b', 'main', str(self.remote))
        self.git('init', '-b', 'main')
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        self.git('remote', 'add', 'origin', str(self.remote))
        self.script = commit_script(job)
        for line in re.findall(r'^\s*git add (.+)$', self.script, re.M):
            for name in line.split():
                if name.startswith('-'):
                    continue
                path = self.repo / name
                if not path.suffix:
                    path /= 'sample.json'
                path.parent.mkdir(exist_ok=True, parents=True)
                path.write_text('{}')
        self.item = self.repo / CASES[job]
        self.assertTrue(self.item.is_file())
        helper = Path('scripts/stage-refresh-candidate.sh')
        (self.repo / helper).parent.mkdir()
        (self.repo / helper).write_bytes((ROOT / helper).read_bytes())
        self.git('add', '.')
        self.git('commit', '-m', 'seed')
        self.base = self.git('rev-parse', 'HEAD')
        self.git('push', 'origin', 'main')
        if branch != 'main':
            self.git('switch', '-c', branch)
            self.git('push', 'origin', branch)
        self.env = dict(os.environ, GITHUB_REF_TYPE='branch', GITHUB_REF_NAME=branch,
                        GITHUB_REF='refs/heads/' + branch, RUNNER_TEMP=str(tmp),
                        GITHUB_STEP_SUMMARY=str(tmp / 'summary'), GITHUB_OUTPUT=str(tmp / 'output'),
                        GITHUB_SERVER_URL='https://github.com', GITHUB_REPOSITORY='example/test')

    def check_base(self, tmp, branch, head, base):
        step = workflow('check-branch-base')['jobs']['base']['steps'][0]
        env = dict(self.env, PR_BRANCH=branch, PR_BASE=base, HEAD_SHA=head,
                   REPO_URL=str(self.remote), MARKER=step['env']['MARKER'])
        with tempfile.TemporaryDirectory(dir=tmp) as cwd:
            return subprocess.run(['bash', '-c', step['run']], cwd=cwd, env=env,
                                  capture_output=True, text=True)

    def exercise(self, tmp, job, mode):
        branch = 'manual/test' if mode == 'manual' else 'main'
        self.prepare(tmp, job, branch)
        if mode != 'noop':
            self.item.write_text('{"updated":true}')
        if mode == 'stale':
            self.git('commit', '--allow-empty', '-m', 'other change')
            self.git('push', 'origin', 'main')
            self.git('reset', '--soft', self.base)
        if mode == 'invalid':
            (self.repo / 'unrelated.js').write_text('unexpected')
            self.git('add', 'unrelated.js')
        if mode == 'cancel':
            self.script = self.script.replace('bash scripts/stage-refresh-candidate.sh', 'exit 130\nbash scripts/stage-refresh-candidate.sh')
        before = self.git('ls-remote', '--heads', 'origin')
        result = subprocess.run(['bash', '-c', self.script], cwd=self.repo, env=self.env,
                                capture_output=True, text=True)
        after = self.git('ls-remote', '--heads', 'origin')
        if mode in ('stale', 'invalid', 'cancel'):
            self.assertNotEqual(result.returncode, 0, result.stdout)
            self.assertEqual(after, before)
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        head = self.git('rev-parse', 'HEAD')
        if job in ('agencies', 'services', 'elevation'):
            self.assertIn('commit_sha=' + head, (tmp / 'output').read_text())
        if mode == 'noop':
            self.assertEqual(head, self.base)
            self.assertEqual(after, before)
            return
        self.assertNotEqual(head, self.base)
        candidate = 'refresh/review-' + head if branch == 'main' else branch
        self.assertEqual(set(after.splitlines()), {self.base + '\trefs/heads/main',
                                                  head + '\trefs/heads/' + candidate})
        if mode == 'valid':
            self.assertIn('compare/main...' + candidate, (tmp / 'summary').read_text())
            check = self.check_base(tmp, candidate, head, self.base)
            self.assertEqual(check.returncode, 0, check.stderr)
            self.assertNotEqual(self.check_base(tmp, candidate, head, head).returncode, 0)
            self.assertNotEqual(self.check_base(tmp, candidate + 'x', head, self.base).returncode, 0)

    def test_real_commit_steps(self):
        for job in CASES:
            for mode in ('valid', 'noop', 'stale', 'invalid', 'cancel', 'manual'):
                with self.subTest(job=job, mode=mode), tempfile.TemporaryDirectory() as tmp:
                    self.exercise(Path(tmp), job, mode)

    def test_only_main_and_fcc_can_automatically_publish(self):
        triggers = workflow('publish-hostinger')[True]
        self.assertEqual(set(triggers), {'workflow_run', 'push', 'workflow_dispatch'})
        self.assertEqual(triggers['push'], {'branches': ['main']})
        self.assertEqual(triggers['workflow_run']['branches'], ['main'])
        self.assertEqual(set(triggers['workflow_run']['workflows']),
                         {workflow('refresh-fcc-mobile')['name'], workflow('refresh-fcc-packed')['name']})
        for name, job, label in [('test', 'regression', 'regression'),
                                 ('check-branch-base', 'base', 'Branch comes from a current copy')]:
            pipeline = workflow(name)
            self.assertIn('pull_request', pipeline[True])
            self.assertIsNone(pipeline[True]['pull_request'])
            self.assertEqual(pipeline['jobs'][job].get('name', job), label)
