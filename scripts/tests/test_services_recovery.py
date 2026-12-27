import errno
import io
import json
from pathlib import Path
import ssl
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch
import urllib.error

SCRIPTS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCRIPTS))
import import_services as services
import stage_services as staging
from aggregate_services import aggregate
from plan_services_recovery import pending_states
from services_regions import REGISTRY_PATH, URLS


def failure_proof(stage, region='UT', batch='test'):
    receipt = {'version': 1, 'region': region, 'batch': batch,
               'registry_sha256': staging.digest(REGISTRY_PATH), 'failed_at': services.utc_now(),
               'error': 'exhausted startup connection refused', 'failure_kind': 'startup_transport',
               'importer_exit': 75, 'last_good_retained': True}
    path = stage / f'{region}-failure.json'
    path.write_text(json.dumps(receipt))
    return path, receipt


def checkpoint(stage, region='RI', batch='test'):
    directory = stage / region
    directory.mkdir()
    source = {'kind': 'geofabrik', 'url': URLS[region],
              'extract_timestamp': '2025-01-01T00:00:00Z', 'retrieved_at': '2025-03-01T00:00:00Z',
              'sha256': 'a' * 64, 'license': 'ODbL-1.0', 'categories': list(services.CATEGORIES)}
    row = {'id': 'osm:node:1', 'osm_type': 'node', 'osm_id': '1', 'osm_version': 1,
           'edited_at': '2025-01-01T00:00:00Z', 'coordinates': [-71.4, 41.8],
           'name': 'Station', 'categories': ['fuel'], 'tags': {'amenity': 'fuel'},
           'states': [region], 'source_region': region}
    (directory / 'source.json').write_text(json.dumps({'version': 2, 'region': region, 'source': source, 'items': [row]}))
    (directory / 'report.json').write_text(json.dumps({'source': source, 'statistics': {
        'accepted': 1, 'parser_version': '4.3.2', 'sha256': source['sha256'], 'url': source['url'],
        'resolved_url': source['url'].replace('latest', '250101'),
        'retrieved_at': source['retrieved_at'], 'bytes': 100, 'quarantined': 0}, 'quarantine': []}))
    (directory / 'receipt.json').write_text(json.dumps({'version': 1, 'region': region,
        'batch': batch, 'registry_sha256': staging.digest(REGISTRY_PATH), 'accepted': 1,
        'hashes': {name: staging.digest(directory / name) for name in ('source.json', 'report.json')}}))
    return directory


class ServicesRecoveryTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix='services-recovery-')
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.stage = self.root / 'stage'
        self.stage.mkdir()
        # The fixtures predate accepted production extracts; use an empty baseline.
        baseline = patch('plan_services_recovery.ROOT', self.root / 'checkout')
        baseline.start()
        self.addCleanup(baseline.stop)

    def test_exhausted_startup_whitelist_has_distinct_type_and_original_cause(self):
        reasons = [TimeoutError('status timeout')]
        reasons += [OSError(code, 'transport failure') for code in (
            errno.ENETDOWN, errno.ENETUNREACH, errno.EHOSTUNREACH,
            errno.ECONNRESET, errno.ECONNABORTED, errno.ECONNREFUSED, errno.ETIMEDOUT)]
        for reason in reasons:
            for failure in (reason, urllib.error.URLError(reason)):
                with self.subTest(reason=str(failure)):
                    opener = Mock()
                    opener.open.side_effect = failure
                    with patch('urllib.request.build_opener', return_value=opener), \
                            patch('import_services.time.monotonic', return_value=100), \
                            patch('import_services.time.sleep') as sleep:
                        with self.assertRaises(services.StartupTransportFailure) as caught:
                            services._open_download(urllib.request.Request(URLS['RI']), 'RI', 1900)
                    self.assertIs(caught.exception.__cause__, failure)
                    self.assertEqual(opener.open.call_count, 3)
                    self.assertEqual([call.args[0] for call in sleep.call_args_list], [1, 3])

    def test_final_startup_timeout_cannot_reclassify_exhausted_download_budget(self):
        clock = [100]
        opener = Mock()
        def opened(request, timeout):
            if opener.open.call_count == 3:
                clock[0] = 1900
            raise TimeoutError('startup timeout')
        opener.open.side_effect = opened
        with patch('urllib.request.build_opener', return_value=opener), \
                patch('import_services.time.monotonic', side_effect=lambda: clock[0]), \
                patch('import_services.time.sleep'):
            with self.assertRaisesRegex(ValueError, 'budget exceeded'):
                services._open_download(urllib.request.Request(URLS['RI']), 'RI', 1900)
        self.assertEqual(opener.open.call_count, 3)

    def test_only_typed_importer_failure_maps_to_exit_75(self):
        with patch('import_services.main', side_effect=services.StartupTransportFailure('startup')), \
                patch('sys.stderr', new_callable=io.StringIO):
            self.assertEqual(services.cli(), 75)
        for failure in (ValueError('schema'), TimeoutError('body'), ssl.SSLError('TLS'),
                        urllib.error.HTTPError(URLS['RI'], 503, 'status', {}, None)):
            with self.subTest(failure=str(failure)), patch('import_services.main', side_effect=failure):
                with self.assertRaises(type(failure)):
                    services.cli()
            if isinstance(failure, urllib.error.HTTPError):
                failure.close()
        with patch('stage_services.main', side_effect=staging.StartupImportFailure(75, ['import'])), \
                patch('sys.stderr', new_callable=io.StringIO):
            self.assertEqual(staging.cli(), 75)
        for failure in (subprocess.CalledProcessError(1, ['import']),
                        subprocess.CalledProcessError(75, ['proof-validator']), ValueError('proof')):
            with patch('stage_services.main', side_effect=failure):
                with self.assertRaises(type(failure)):
                    staging.cli()

    def test_a_query_string_on_the_right_file_is_deferred_and_never_followed(self):
        import urllib.request
        from services_regions import URLS
        base = 'https://download.geofabrik.de/north-america/us/virginia/virginia-latest.osm.pbf'
        def redirect(url):
            return services.FixedRedirect('VA').redirect_request(urllib.request.Request(URLS['VA']), None, 307, '', {}, url)
        self.assertEqual(redirect(base).full_url, base)
        for query, named in (('?token=s3cret&t=1', 'parameters: t, token'), ('?s3cret', 'parameters: (unnamed)'), ('?', 'parameters: (empty)'),
                             ('?a\nb\x1b[31m=s3cret', 'parameters: a?b??31m'), ('?' + '&'.join(f'k{i:02}=s3cret' for i in range(50)), 'k07')):
            with self.assertRaises(services.StartupTransportFailure) as caught:
                redirect(base + query)
            self.assertIn(named, str(caught.exception))
            self.assertNotIn('s3cret', str(caught.exception))
            self.assertTrue(str(caught.exception).isprintable())
            self.assertLess(len(str(caught.exception)), 500)
        # Anything but the requested file on the fixed host stays a permanent refusal, with or without a query.
        for bad in (base.replace('virginia', 'utah'), base.replace('https:', 'http:'), base.replace('download.', 'other.'),
                    base.replace('https://', 'https://user@'), base.replace('.de/', '.de:8443/'), base.replace('/virginia/', '\\virginia/'), base + '%3Ft=1'):
            for url in (bad, bad + '?t=1', base + '?t=1#x'):
                with self.assertRaises(ValueError):
                    redirect(url)

    def through_urllib(self, location, code=307, region='VA'):
        """The real opener and redirect handling with only the network replaced. Returns every address requested."""
        import email.message
        import io
        import time
        import urllib.request
        import urllib.response
        from services_regions import URLS
        asked = []
        def answer(handler, request):
            asked.append(request.full_url)
            headers = email.message.Message()
            first = len(asked) == 1
            if first and location is not None:
                headers['Location'] = location
            response = urllib.response.addinfourl(io.BytesIO(b'' if first else b'pbf'), headers, request.full_url, code if first else 200)
            response.msg = 'canned'
            return response
        error = None
        with patch.object(urllib.request.HTTPSHandler, 'https_open', answer), patch.object(urllib.request.HTTPHandler, 'http_open', answer), \
             patch('import_services.time.sleep', side_effect=AssertionError('no retry inside one run')):
            try:
                services._open_download(urllib.request.Request(URLS[region]), region, time.monotonic() + 60).close()
            except Exception as exc:  # Every type is asserted by the caller.
                error = exc
        return asked, error

    def test_redirects_are_judged_as_sent_before_urllib_cleans_them(self):
        from services_regions import URLS
        start = URLS['VA']
        base = 'https://download.geofabrik.de/north-america/us/virginia/virginia-latest.osm.pbf'
        dated = base.replace('latest', '261225')
        path = base.removeprefix('https://download.geofabrik.de')
        for code in (301, 302, 303, 307, 308):
            for sent, want in ((base, base), (dated, dated), (path, base), ('//download.geofabrik.de' + path, base), ('virginia/virginia-latest.osm.pbf', base)):
                with self.subTest(code=code, followed=sent):
                    self.assertEqual(self.through_urllib(sent, code), ([start, want], None))
            for sent, named in ((base + '?', '(empty)'), (path + '?', '(empty)'), (base + '?token=s3cret', 'token'), (base + '?s3cret', '(unnamed)'), (dated + '?t=s3cret', 't')):
                with self.subTest(code=code, deferred=sent):
                    asked, error = self.through_urllib(sent, code)
                    self.assertEqual(asked, [start], 'the redirect is never requested')
                    self.assertIs(type(error), services.StartupTransportFailure)
                    self.assertTrue(str(error).endswith('parameters: ' + named), error)
                    self.assertNotIn('s3cret', str(error))
            for sent in (base + '?t=1#', base + '?#', base + '#', base + '#s3cret', base + '?t=1#s3cret', base + ';', base + ';?', base + '\t', ' ' + base, base + '%3F',
                         base.replace('/virginia/', '/vir\tginia/'), base.replace('/us/', '/us/utah/../'), base.replace('virginia', 'utah'), base.replace('virginia', 'utah') + '?',
                         base.replace('https:', 'http:'), base.replace('https:', 'http:') + '?', base.replace('download.', 'other.') + '?t=1', base.replace('https://', 'https://user@'),
                         base.replace('.de/', '.de:443/'), base.replace('/virginia/', '\\virginia/'), base + '\xe9', 'file:///etc/passwd', ''):
                with self.subTest(code=code, refused=sent):
                    asked, error = self.through_urllib(sent, code)
                    self.assertEqual(asked, [start], 'the redirect is never requested')
                    self.assertIs(type(error), ValueError)
                    self.assertNotIn('s3cret', str(error))
                    self.assertTrue(str(error).isprintable())

    def test_a_redirect_without_an_address_stays_an_http_error(self):
        import urllib.error
        asked, error = self.through_urllib(None)
        self.assertEqual(len(asked), 1)
        self.assertIsInstance(error, urllib.error.HTTPError)

    def test_importer_exit_75_produces_bound_retryable_receipt_and_retains_baseline(self):
        checkout = self.root / 'checkout'
        accepted = checkout / 'data/sources/services/UT.json'
        accepted.parent.mkdir(parents=True)
        accepted.write_bytes(b'last-good')
        with patch('stage_services.ROOT', checkout), \
                patch('stage_services.run_import', side_effect=staging.StartupImportFailure(75, ['import'])):
            with self.assertRaises(subprocess.CalledProcessError):
                staging.stage_one('UT', self.stage, self.root / 'raw', 'test')
        self.assertEqual(accepted.read_bytes(), b'last-good')
        self.assertFalse((self.stage / 'UT').exists())
        self.assertEqual(pending_states(self.stage, 'test', ['UT']), ['UT'])
        receipt = json.loads((self.stage / 'UT-failure.json').read_bytes())
        self.assertEqual(receipt['failure_kind'], 'startup_transport')
        self.assertTrue(receipt['last_good_retained'])
        self.assertEqual(receipt['registry_sha256'], staging.digest(REGISTRY_PATH))

    def test_deterministic_stage_failure_is_never_recovered(self):
        for error in (ValueError('parse budget'), subprocess.CalledProcessError(1, ['import']),
                      subprocess.CalledProcessError(75, ['proof-validator'])):
            with self.subTest(error=str(error)), patch('stage_services.run_import', side_effect=error):
                with self.assertRaises(type(error)):
                    staging.stage_one('UT', self.stage, self.root / 'raw', 'test')
                with self.assertRaisesRegex(ValueError, 'not a bound'):
                    pending_states(self.stage, 'test', ['UT'])

    def test_only_supervised_importer_exit_75_has_deferred_type(self):
        with self.assertRaises(staging.StartupImportFailure) as caught:
            staging.run_import([sys.executable, '-c', 'raise SystemExit(75)'])
        self.assertEqual(caught.exception.returncode, 75)
        with self.assertRaises(subprocess.CalledProcessError) as caught:
            staging.run_import([sys.executable, '-c', 'raise SystemExit(1)'])
        self.assertNotIsInstance(caught.exception, staging.StartupImportFailure)

    def test_only_failed_state_is_selected_and_successful_proofs_are_unchanged(self):
        completed = checkpoint(self.stage)
        before = {path: path.read_bytes() for path in completed.iterdir()}
        failed, _ = failure_proof(self.stage)
        self.assertEqual(pending_states(self.stage, 'test', ['RI', 'UT']), ['UT'])
        # A successful recovery artifact replaces this state's failure artifact.
        failed.unlink()
        checkpoint(self.stage, 'UT')
        self.assertEqual(pending_states(self.stage, 'test', ['RI', 'UT']), [])
        for path, content in before.items():
            self.assertEqual(path.read_bytes(), content)

    def test_missing_unknown_conflicting_or_corrupt_proof_fails_closed(self):
        with self.assertRaisesRegex(ValueError, 'missing'):
            pending_states(self.stage, 'test', ['UT'])
        unknown = self.stage / 'XX-failure.json'
        unknown.write_text('{}')
        with self.assertRaisesRegex(ValueError, 'unrequested'):
            pending_states(self.stage, 'test', ['UT'])
        unknown.unlink()
        failed, _ = failure_proof(self.stage)
        completed = checkpoint(self.stage, 'UT')
        with self.assertRaisesRegex(ValueError, 'conflicting'):
            pending_states(self.stage, 'test', ['UT'])
        failed.unlink()
        (completed / 'source.json').write_text('{}')
        with self.assertRaisesRegex(ValueError, 'hash-mismatched'):
            pending_states(self.stage, 'test', ['UT'])

    def test_failure_receipt_requires_exact_identity_schema_and_type(self):
        path, good = failure_proof(self.stage)
        mutations = {'version': 2, 'region': 'RI', 'batch': 'different-run-or-sha',
                     'registry_sha256': '0' * 64, 'failure_kind': 'import_or_validation',
                     'importer_exit': 1, 'failed_at': '2099-01-01T00:00:00Z',
                     'last_good_retained': 'true', 'error': ''}
        for key, value in mutations.items():
            with self.subTest(field=key):
                path.write_text(json.dumps({**good, key: value}))
                with self.assertRaises(ValueError):
                    pending_states(self.stage, 'test', ['UT'])
        for bad in ({**good, 'unexpected': True}, {key: value for key, value in good.items() if key != 'batch'}):
            path.write_text(json.dumps(bad))
            with self.assertRaises(ValueError):
                pending_states(self.stage, 'test', ['UT'])

    def test_three_exhausted_recovery_rounds_cannot_create_national_candidate(self):
        completed = checkpoint(self.stage)
        before = {path: path.read_bytes() for path in completed.iterdir()}
        for attempt in range(4):  # Initial attempt and exactly three recovery rounds.
            failure_proof(self.stage)
            self.assertEqual(pending_states(self.stage, 'test', ['RI', 'UT']), ['UT'])
        destination = self.root / 'candidate'
        destination.mkdir()
        (destination / 'index.json').write_bytes(b'last-good')
        with self.assertRaises(FileNotFoundError):
            aggregate(self.stage, destination, 'test')
        self.assertEqual((destination / 'index.json').read_bytes(), b'last-good')
        self.assertFalse((destination / 'aggregate-receipt.json').exists())
        for path, content in before.items():
            self.assertEqual(path.read_bytes(), content)


if __name__ == '__main__':
    unittest.main()
