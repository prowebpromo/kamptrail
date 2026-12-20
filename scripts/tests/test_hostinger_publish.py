"""Exercise publication against a local bare remote, including rollback history."""
from pathlib import Path
import json
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'publish-hostinger.js'



# 2.62.1: a package carries an app version, matching asset stamps and a worker cache name. A changed build carries a
# new version (scripts/release-stamps.js), so the fixtures stamp each build.
def stamp(out, version, body=''):
    out.mkdir(parents=True, exist_ok=True)
    (out / 'index.html').write_text(f'<meta name="kamptrail-version" content="{version}"><a href="x">v{version}</a>{body}')
    # A built worker carries its asset generation (SHELL_DIGEST) as stamped by scripts/build-release.js.
    (out / 'service-worker.js').write_text(f"const VERSION = 'kt-{version}';\nconst SHELL_DIGEST = '{version.replace('.', '').ljust(12, '0')[:12]}';")
    (out / 'locale.js').write_text(f"const FR_VERSION = '{version}';")

class HostingerPublishTests(unittest.TestCase):
    def test_built_branch_is_repeatable_and_retains_previous_release(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            remote, repo = root / 'remote.git', root / 'source'
            def git(*args, cwd=repo):
                return subprocess.check_output(['git', *args], cwd=cwd, text=True, stderr=subprocess.DEVNULL).strip()
            git('init', '--bare', str(remote), cwd=root)
            git('init', str(repo), cwd=root)
            git('config', 'user.name', 'Test')
            git('config', 'user.email', 'test@example.com')
            git('remote', 'add', 'origin', str(remote))
            (repo / 'source.txt').write_text('source must stay out of the release')
            git('add', '.')
            git('commit', '-m', 'source')
            source = git('rev-parse', 'HEAD')
            out = root / 'build'
            for name in ['data/campsites/index.json', 'data/campsites/agency/index.json']:
                target = out / name
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text('first')
            stamp(out, '1.0.0', 'first')
            def publish():
                return subprocess.run(['node', str(SCRIPT), str(out)], cwd=repo, text=True, capture_output=True)
            first = publish()
            self.assertEqual(first.returncode, 0, first.stderr)
            release = git('rev-parse', 'refs/heads/hostinger', cwd=remote)
            self.assertEqual(json.loads(git('show', f'{release}:release.json', cwd=remote))['source_commit'], source)
            self.assertNotIn('source.txt', git('ls-tree', '--name-only', release, cwd=remote))
            self.assertEqual(publish().returncode, 0)
            self.assertEqual(git('rev-parse', 'refs/heads/hostinger', cwd=remote), release)
            # Changed app files without a new version are refused, then the stamped build publishes.
            (out / 'index.html').write_text((out / 'index.html').read_text().replace('first', 'second'))
            refused = publish()
            self.assertNotEqual(refused.returncode, 0)
            self.assertIn('app version is still 1.0.0', refused.stderr)
            stamp(out, '1.0.1', 'second')
            self.assertEqual(publish().returncode, 0)
            self.assertEqual(git('rev-parse', 'refs/heads/hostinger^', cwd=remote), release)
            self.assertIn('second', git('show', 'hostinger:index.html', cwd=remote))
            self.assertEqual(json.loads(git('show', 'hostinger:release.json', cwd=remote))['version'], '1.0.1')
            (out / '.env').write_text('must never publish')
            self.assertNotEqual(publish().returncode, 0)
            self.assertNotIn('.env', git('ls-tree', '--name-only', 'hostinger', cwd=remote))


class HostingerPublishGuardTests(unittest.TestCase):
    """An older commit never replaces a newer release. Dry runs push nothing. The validated commit is enforced."""

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.remote, self.repo, self.out = root / 'remote.git', root / 'source', root / 'build'
        self.git('init', '--bare', str(self.remote), cwd=root)
        self.git('init', str(self.repo), cwd=root)
        self.git('config', 'user.name', 'Test')
        self.git('config', 'user.email', 'test@example.com')
        self.git('remote', 'add', 'origin', str(self.remote))
        for name in ['data/campsites/index.json', 'data/campsites/agency/index.json']:
            target = self.out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text('build')
        stamp(self.out, '1.0.0', 'build')
        self.commits = []
        for n in range(3):
            (self.repo / 'source.txt').write_text(f'source {n}')
            self.git('add', '.')
            self.git('commit', '-m', f'source {n}')
            self.commits.append(self.git('rev-parse', 'HEAD'))
        self.git('push', 'origin', 'HEAD:refs/heads/main')

    def tearDown(self):
        self.temp.cleanup()

    def git(self, *args, cwd=None):
        return subprocess.check_output(['git', *args], cwd=cwd or self.repo, text=True, stderr=subprocess.DEVNULL).strip()

    def publish(self, commit, *flags, content=None):
        self.git('checkout', '-q', '--detach', commit)
        n = self.commits.index(commit) if commit in self.commits else 9
        stamp(self.out, f'1.0.{n}', content or f'build of {commit}')
        return subprocess.run(['node', str(SCRIPT), str(self.out), *flags], cwd=self.repo, text=True, capture_output=True)

    def live_source(self):
        return json.loads(self.git('show', 'refs/heads/hostinger:release.json', cwd=self.remote))['source_commit']

    def test_an_older_commit_cannot_replace_a_newer_release(self):
        old, middle, new = self.commits
        self.assertEqual(self.publish(new).returncode, 0)
        release = self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote)
        for stale in (old, middle):
            result = self.publish(stale)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('older than the published release', result.stderr)
        self.assertEqual(self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote), release)
        self.assertEqual(self.live_source(), new)

    def test_a_descendant_replaces_the_release_and_keeps_history(self):
        old, _, new = self.commits
        self.assertEqual(self.publish(old).returncode, 0)
        first = self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote)
        self.assertEqual(self.publish(new).returncode, 0)
        self.assertEqual(self.live_source(), new)
        self.assertEqual(self.git('rev-parse', 'refs/heads/hostinger^', cwd=self.remote), first)

    def test_a_commit_off_the_published_history_is_refused(self):
        self.assertEqual(self.publish(self.commits[1]).returncode, 0)
        self.git('checkout', '-q', '--detach', self.commits[0])
        (self.repo / 'other.txt').write_text('side branch')
        self.git('add', '.')
        self.git('commit', '-m', 'side')
        side = self.git('rev-parse', 'HEAD')
        result = self.publish(side)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('does not descend from the published release', result.stderr)
        self.assertEqual(self.live_source(), self.commits[1])

    def test_dry_run_checks_everything_and_pushes_nothing(self):
        old, _, new = self.commits
        self.assertEqual(self.publish(old).returncode, 0)
        release = self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote)
        dry = self.publish(new, '--dry-run')
        self.assertEqual(dry.returncode, 0, dry.stderr)
        self.assertIn('Dry run: would publish', dry.stdout)
        self.assertEqual(self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote), release)
        self.assertEqual(self.publish(old, '--dry-run').returncode, 0)  # same commit: allowed, unchanged
        # 2.62.1: the same commit rebuilt with different app files but the same version is refused.
        other = self.publish(self.commits[0], '--dry-run', content='other')
        self.assertNotEqual(other.returncode, 0)
        self.assertIn('app version is still', other.stderr)

    def test_dry_run_still_refuses_an_older_commit(self):
        _, _, new = self.commits
        self.assertEqual(self.publish(new).returncode, 0)
        result = self.publish(self.commits[0], '--dry-run')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('older than the published release', result.stderr)

    def replace_live_release_json(self, content):
        """Commit a changed (or removed, for None) release.json on top of the live release branch."""
        clone = Path(self.temp.name) / 'tamper'
        if not clone.exists():
            self.git('clone', '-q', str(self.remote), str(clone), cwd=Path(self.temp.name))
            self.git('config', 'user.name', 'Test', cwd=clone)
            self.git('config', 'user.email', 'test@example.com', cwd=clone)
        self.git('fetch', '-q', 'origin', 'hostinger', cwd=clone)
        self.git('checkout', '-q', '-B', 'hostinger', 'FETCH_HEAD', cwd=clone)
        target = clone / 'release.json'
        if content is None:
            target.unlink()
        else:
            target.write_text(content)
        self.git('add', '--all', cwd=clone)
        self.git('commit', '-q', '-m', 'tampered release record', cwd=clone)
        self.git('push', '-q', 'origin', 'hostinger:refs/heads/hostinger', cwd=clone)
        return self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote)

    # 2.66.2 (WO-08 M12): an existing release with no identifiable source commit is never replaced.
    def test_an_existing_release_without_a_full_source_commit_is_never_replaced(self):
        old, _, new = self.commits
        self.assertEqual(self.publish(old).returncode, 0)
        cases = {'missing file': None, 'unreadable file': '{not json', 'missing field': json.dumps({'version': '1.0.0'}),
                 'null field': json.dumps({'source_commit': None}), 'short sha': json.dumps({'source_commit': old[:12]}),
                 'uppercase sha': json.dumps({'source_commit': old.upper()}), 'not a string': json.dumps({'source_commit': 12345}),
                 'trailing text': json.dumps({'source_commit': old + 'x'})}
        for label, content in cases.items():
            live = self.replace_live_release_json(content)
            for flags in ((), ('--dry-run',)):
                result = self.publish(new, *flags)
                self.assertNotEqual(result.returncode, 0, label)
                self.assertIn('publication stopped', result.stderr, label)
                self.assertNotIn('Dry run: would publish', result.stdout, label)
                self.assertEqual(self.git('rev-parse', 'refs/heads/hostinger', cwd=self.remote), live, label)
        # A valid record again lets the descendant publish.
        self.replace_live_release_json(json.dumps({'source_commit': old, 'version': '1.0.0'}))
        self.assertEqual(self.publish(new).returncode, 0)
        self.assertEqual(self.live_source(), new)

    def test_only_the_validated_commit_is_published(self):
        old, _, new = self.commits
        result = self.publish(new, '--expect-source', old)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('is not the validated commit', result.stderr)
        self.assertNotEqual(subprocess.run(['git', 'rev-parse', '--verify', '-q', 'refs/heads/hostinger'], cwd=self.remote).returncode, 0)
        self.assertEqual(self.publish(new, '--expect-source', new).returncode, 0)
        self.assertEqual(self.live_source(), new)


if __name__ == '__main__':
    unittest.main()
