"""Forecast publication is transactional even with missing/corrupt remote assets."""
import copy
from datetime import datetime, timezone
import gzip
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import publish_forecasts as p

NOW = 1793275200
COMMIT = 'a' * 40


def stamp(value):
    return datetime.fromtimestamp(value, timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def fixture(now=NOW, sid='a' * 24):
    record = {'coordinate_key': '37.0000000,-120.0000000', 'region': 'conus',
              'status': 'known', 'grid_lat': 37, 'grid_lng': -120,
              'grid_distance_m': 100, 'temperatures_c': [0, None, -5]}
    identity = [['site-one', record['coordinate_key'], ['CA']]]
    m = {'version': 1, 'snapshot_id': sid, 'catalogue_sha256': p.digest(p.encode_json(identity)),
         'generated_at': stamp(now), 'expires_at': stamp(now + 7200),
         'source': {'name': 'NOAA/NWS NDFD', 'files': [
             {'region': region, 'url': f'{p.SOURCE_ROOT}AR.{region}/VP.001-003/ds.temp.bin',
              'last_modified': stamp(now - 3600), 'etag': 'noaa-etag', 'bytes': 123,
              'sha256': 'b' * 64} for region in sorted(p.REGIONS)]},
         'regions': {region: {'times': [stamp(now + h * 3600) for h in range(3)],
                             'grid_sha256': 'c' * 64, 'max_step_seconds': 3600,
                             'reference_times': [stamp(now - 7200), stamp(now - 3600)]}
                     for region in p.REGIONS}, 'states': {},
         'coverage': {'total': 1, 'grid_known': 1, 'unknown': 0}}
    files = {}
    for state in sorted(p.STATES):
        raw = p.encode_json({'version': 1, 'snapshot_id': sid, 'state': state,
                             'generated_at': m['generated_at'], 'expires_at': m['expires_at'],
                             'records': {'site-one': record} if state == 'CA' else {}})
        blob = gzip.compress(raw, mtime=0)
        name = f'forecast-v1-{sid}-{state}.json.gz'
        m['states'][state] = {'asset': name, 'sha256': p.digest(blob), 'json_sha256': p.digest(raw),
                              'bytes': len(blob), 'json_bytes': len(raw), 'count': int(state == 'CA')}
        files[name] = blob
    return m, p.encode_json(m), files


class FakeGitHub:
    def __init__(self):
        self.release = {'id': 7, 'tag_name': p.TAG, 'prerelease': True, 'draft': False, 'immutable': False}
        self.repository = {'id': p.REPOSITORY_ID, 'full_name': p.REPOSITORY, 'private': False}
        self.entries, self.bodies, self.log = {}, {}, []
        self.next_id, self.now, self.reads = 1, NOW, 0
        self.fail_upload = self.race = None
        self.clock = lambda: self.now
        self.delays = []
        self.sleep = self.delays.append

    def api(self, method, suffix, body=None, allowed=(200,)):
        self.log.append((method, suffix, body))
        if suffix == '':
            return 200, self.repository
        if method == 'GET' and suffix == '/releases/tags/' + p.TAG:
            return (200, copy.deepcopy(self.release)) if self.release else (404, None)
        if method == 'POST' and suffix == '/releases':
            self.release = {'id': 7, 'immutable': False, **body}
            return 201, copy.deepcopy(self.release)
        if suffix == '/releases/7':
            if method == 'PATCH':
                self.release.update(body)
            return 200, copy.deepcopy(self.release)
        raise AssertionError((method, suffix))

    def assets(self, release_id):
        self.reads += 1
        if self.reads == 2 and self.race:
            self.race(self)
        return copy.deepcopy(self.entries)

    def public(self, name, limit):
        if name not in self.bodies:
            raise p.PublishError('public_asset_unavailable')
        value = self.bodies[name]
        p.require(len(value) <= limit, 'too_large')
        return value

    def asset_bytes(self, asset, limit, *, draft=False):
        if not draft and asset.get('name') in p.POINTERS:
            p.require(self.entries.get(asset['name'], {}).get('id') == asset['id'], 'public_asset_unavailable_404')
            raw = self.bodies[asset['name']]
            p.require(len(raw) <= limit, 'too_large')
            return raw
        return self.public(asset['name'], limit)

    def upload(self, release_id, name, raw):
        self.log.append(('UPLOAD', name))
        if name == self.fail_upload:
            raise p.PublishError('simulated_upload_failure')
        p.require(name not in self.entries, 'already_exists')
        entry = {'id': self.next_id, 'name': name, 'size': len(raw), 'state': 'uploaded',
                 'created_at': stamp(self.now), 'digest': 'sha256:' + p.digest(raw)}
        self.next_id += 1
        self.entries[name], self.bodies[name] = entry, raw
        return entry

    def delete(self, asset_id):
        name = next(name for name, entry in self.entries.items() if entry['id'] == asset_id)
        self.log.append(('DELETE', name))
        del self.entries[name]
        del self.bodies[name]

    def seed(self, package, pointers=p.POINTERS):
        manifest, raw, files = package
        for name, value in {**files, f'forecast-v1-{manifest["snapshot_id"]}-manifest.json': raw,
                            **{name: raw for name in pointers}}.items():
            self.upload(7, name, value)
        self.log.clear()


class ManifestTests(unittest.TestCase):
    def setUp(self):
        self.m, self.raw, self.files = fixture()

    def test_full_package_load_binds_coordinate_identity(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = root / 'output'
            output.mkdir()
            (output / 'manifest.json').write_bytes(self.raw)
            for name, blob in self.files.items():
                (output / name).write_bytes(blob)
            index = root / 'coordinate-index.json'
            index.write_bytes(p.encode_json({'version': 1, 'sha256': self.m['catalogue_sha256'], 'count': 1}))
            self.assertEqual(p.load_package(output, index, NOW)[0], self.m)
            index.write_bytes(p.encode_json({'version': 1, 'sha256': 'f' * 64, 'count': 1}))
            with self.assertRaisesRegex(p.PublishError, 'catalogue_mismatch'):
                p.load_package(output, index, NOW)

    def test_manifest_rejects_hostile_or_incompatible_schema(self):
        mutations = [lambda m: m.update(extra=True),
                     lambda m: m['states'].pop('AK'),
                     lambda m: m['source']['files'][0].pop('sha256'),
                     lambda m: m['source']['files'][0].update(sha256='F' * 64),
                     lambda m: m['source']['files'][0].update(url='https://evil.test/input'),
                     lambda m: m['source']['files'][0].update(last_modified=stamp(NOW-7201)),
                     lambda m: m.update(generated_at=stamp(NOW).replace('Z', '.1Z')),
                     lambda m: m['regions']['conus'].update(reference_times=[]),
                     lambda m: m['regions']['conus'].update(reference_times=[stamp(NOW), stamp(NOW)]),
                     lambda m: m['regions']['conus'].update(reference_times=[stamp(NOW+7201)]),
                     lambda m: m['regions']['conus'].update(times=[stamp(NOW), stamp(NOW+10801)]),
                     lambda m: m['states']['CA'].update(asset='../CA.json.gz'),
                     lambda m: m['coverage'].update(total=True)]
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                m = copy.deepcopy(self.m)
                mutate(m)
                with self.assertRaises(p.PublishError):
                    p.validate_manifest(p.encode_json(m), NOW)
        with self.assertRaisesRegex(p.PublishError, 'stale'):
            p.validate_manifest(self.raw, NOW+7200)
        self.assertEqual(p.validate_manifest(self.raw, NOW+7200, allow_expired=True), self.m)

    def test_forecast_start_after_publication_does_not_renew_source_freshness(self):
        m = copy.deepcopy(self.m)
        m['regions']['conus']['reference_times'] = [stamp(NOW + 600)]
        m['regions']['conus']['times'] = [stamp(NOW + h * 3600) for h in (1, 2, 3)]
        raw = p.encode_json(m)
        self.assertEqual(p.validate_manifest(raw, NOW), m)
        with self.assertRaisesRegex(p.PublishError, 'stale'):
            p.validate_manifest(raw, NOW + 7200)
        m['source']['files'][0]['last_modified'] = stamp(NOW + 301)
        with self.assertRaises(p.PublishError):
            p.validate_manifest(p.encode_json(m), NOW)

    def test_duplicate_keys_and_invalid_dates_fail(self):
        with self.assertRaisesRegex(p.PublishError, 'duplicate_json_key'):
            p.decode_json(b'{"version":1,"version":2}')
        for date in ('2026-02-30T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01T00:00:00+00:00'):
            with self.assertRaises(p.PublishError):
                p.timestamp(date)

    def test_state_retains_samples_and_rejects_mutations_after_rehash(self):
        name = self.m['states']['CA']['asset']
        data = p.validate_state(self.files[name], 'CA', self.m)
        self.assertEqual(data['records']['site-one']['temperatures_c'], [0, None, -5])
        mutations = [lambda r: r.update(grid_distance_m=5001),
                     lambda r: r.update(coordinate_key='037.0000000,-120.0000000'),
                     lambda r: r.update(coordinate_key='-0.0000000,-120.0000000'),
                     lambda r: r.update(temperatures_c=[0]),
                     lambda r: r.update(temperatures_c=[0, '3', -5]),
                     lambda r: r.update(extra=True)]
        for mutate in mutations:
            with self.subTest(mutation=mutate):
                modified = copy.deepcopy(data)
                mutate(modified['records']['site-one'])
                raw = p.encode_json(modified)
                blob = gzip.compress(raw, mtime=0)
                m = copy.deepcopy(self.m)
                m['states']['CA'].update(bytes=len(blob), sha256=p.digest(blob), json_bytes=len(raw), json_sha256=p.digest(raw))
                with self.assertRaises(p.PublishError):
                    p.validate_state(blob, 'CA', m)

    def test_bombs_trailing_stream_and_digest_mismatches_fail(self):
        for blob in (gzip.compress(b'x' * (p.MAX_RAW + 1)), gzip.compress(b'{}') + b'extra', b'bad gzip'):
            with self.assertRaises(p.PublishError):
                p.decompress(blob)
        name = self.m['states']['CA']['asset']
        with self.assertRaisesRegex(p.PublishError, 'asset_hash_mismatch'):
            p.validate_state(self.files[name] + b'x', 'CA', self.m)


class PublicationTests(unittest.TestCase):
    def setUp(self):
        self.api = FakeGitHub()
        self.old = fixture(NOW-1800, 'a'*24)
        self.new = fixture(NOW, 'b'*24)
        self.api.seed(self.old)

    def publish(self, package=None):
        return p.publish(self.api, *(package or self.new), NOW, COMMIT)

    def test_complete_generation_precedes_pointer_replacement_and_other_survives(self):
        result = self.publish()
        self.assertEqual(result['status'], 'published')
        self.assertEqual(self.api.bodies['current-a.json'], self.new[1])
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])
        change = self.api.log.index(('DELETE', 'current-a.json'))
        self.assertEqual(sum(item[0] == 'UPLOAD' for item in self.api.log[:change]), 51)
        self.assertFalse(any(item == ('DELETE', 'current-b.json') for item in self.api.log))

    def test_partial_generation_failure_never_touches_pointers(self):
        self.api.fail_upload = self.new[0]['states']['CA']['asset']
        with self.assertRaisesRegex(p.PublishError, 'simulated'):
            self.publish()
        self.assertTrue(all(self.api.bodies[name] == self.old[1] for name in p.POINTERS))
        self.assertFalse(any(item[0] == 'DELETE' for item in self.api.log))

    def test_delayed_public_files_are_verified_once_more_before_pointer_changes(self):
        state = self.new[0]['states']['MN']['asset']
        manifest = f'forecast-v1-{self.new[0]["snapshot_id"]}-manifest.json'
        reads = {state: 0, manifest: 0}
        original = self.api.public

        def public(name, limit):
            if name in reads:
                reads[name] += 1
                self.assertTrue(all(self.api.bodies[slot] == self.old[1] for slot in p.POINTERS))
                if reads[name] == 1:
                    raise p.PublishError('public_asset_unavailable_404')
                self.assertIn(manifest, self.api.entries)
            return original(name, limit)

        self.api.public = public
        self.assertEqual(self.publish()['status'], 'published')
        self.assertEqual(reads, {state: 2, manifest: 2})
        self.assertEqual(self.api.delays, [30])
        for name in reads:
            self.assertEqual(self.api.log.count(('UPLOAD', name)), 1)

    def test_failed_public_readback_preserves_both_pointer_ids(self):
        for outcome in ('missing', 'corrupt', 'forbidden', 'expired'):
            with self.subTest(outcome=outcome):
                api = self.api = FakeGitHub()
                api.seed(self.old)
                name = self.new[0]['states']['MN']['asset']
                original = api.public
                pointer_ids = [api.entries[slot]['id'] for slot in p.POINTERS]
                reads = []

                def public(asset_name, limit):
                    if asset_name != name:
                        return original(asset_name, limit)
                    reads.append(asset_name)
                    if outcome == 'forbidden':
                        raise p.PublishError('public_asset_unavailable_403')
                    if outcome == 'corrupt' and len(reads) == 2:
                        return b'x' * len(self.new[2][name])
                    raise p.PublishError('public_asset_unavailable_404')

                api.public = public
                if outcome == 'expired':
                    api.sleep = lambda delay: setattr(api, 'now', NOW + 7200)
                reasons = {'missing': 'public_asset_unavailable_404', 'corrupt': 'public_asset_verification_failed',
                           'forbidden': 'public_asset_unavailable_403', 'expired': 'stale_forecast'}
                with self.assertRaisesRegex(p.PublishError, reasons[outcome]):
                    self.publish()
                self.assertEqual(len(reads), 2 if outcome in ('missing', 'corrupt') else 1)
                self.assertEqual([api.entries[slot]['id'] for slot in p.POINTERS], pointer_ids)
                self.assertEqual(api.log.count(('UPLOAD', name)), 1)
                if outcome == 'forbidden':
                    self.assertEqual(api.delays, [])

    def test_pointer_upload_failure_leaves_other_valid_and_can_resume(self):
        self.api.fail_upload = 'current-a.json'
        with self.assertRaisesRegex(p.PublishError, 'simulated'):
            self.publish()
        self.assertNotIn('current-a.json', self.api.bodies)
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])
        self.api.fail_upload = None
        self.assertEqual(self.publish()['status'], 'published')

    def test_only_invalid_pointer_is_repaired(self):
        self.api.bodies['current-a.json'] = b'invalid'
        self.api.entries['current-a.json']['size'] = 7
        self.publish()
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])
        self.assertEqual(self.api.bodies['current-a.json'], self.new[1])

    def delayed_pointer(self, *, count, body=None):
        original = self.api.public
        reads = []
        def public(name, limit):
            if name == 'current-a.json' and self.api.bodies.get(name) == self.new[1]:
                reads.append(name)
                if len(reads) <= count:
                    return self.old[1] if body is None else body
            return original(name, limit)
        self.api.public = public
        return reads

    def test_fixed_pointer_visibility_delay_requires_exact_new_bytes_without_more_mutations(self):
        reads = self.delayed_pointer(count=2)
        self.assertEqual(self.publish()['status'], 'published')
        self.assertGreaterEqual(len(reads), 3)
        self.assertEqual(self.api.delays, [2, 4])
        self.assertEqual(self.api.log.count(('UPLOAD', 'current-a.json')), 1)
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_verified_public_asset_id_succeeds_but_does_not_claim_fixed_url_propagation(self):
        reads = self.delayed_pointer(count=100)
        result = self.publish()
        self.assertEqual(result['status'], 'published')
        self.assertEqual(result['pointer_verification'], 'public_asset_id')
        self.assertEqual(result['pointer_url_status'], 'previous')
        self.assertEqual(result['pointer_asset_id'], self.api.entries['current-a.json']['id'])
        # Four bounded propagation reads and one final independent slot read.
        self.assertEqual(len(reads), 5)
        self.assertEqual(self.api.delays, [2, 4, 8])
        self.assertEqual(self.api.log.count(('UPLOAD', 'current-a.json')), 1)
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])
        self.assertTrue(all(name in self.api.bodies for name in self.old[2]))
        self.assertEqual([item for item in self.api.log if item[0] == 'DELETE'], [('DELETE', 'current-a.json')])

    def test_bad_public_asset_id_bytes_fail_even_when_fixed_url_has_expected_bytes(self):
        original = self.api.asset_bytes
        def asset_bytes(asset, limit, *, draft=False):
            if asset['name'] == 'current-a.json' and self.api.bodies.get(asset['name']) == self.new[1]:
                return self.old[1]
            return original(asset, limit, draft=draft)
        self.api.asset_bytes = asset_bytes
        with self.assertRaisesRegex(p.PublishError, 'public_asset_verification_failed'):
            self.publish()
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_empty_public_id_quota_can_confirm_exact_public_filename_and_digest(self):
        original = self.api.asset_bytes
        def asset_bytes(asset, limit, *, draft=False):
            if asset.get('name') in p.POINTERS:
                raise p.PublishError('rate_limited')
            return original(asset, limit, draft=draft)
        self.api.asset_bytes = asset_bytes
        result = self.publish()
        self.assertEqual(result['pointer_verification'], 'public_filename_and_asset_digest')
        self.assertEqual(result['pointer_url_status'], 'current')
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_unreadable_existing_slot_aborts_before_cleanup_even_when_pointer_is_expired(self):
        expired = fixture(NOW - 50000, 'd' * 24)
        self.api.delete(self.api.entries['current-b.json']['id'])
        self.api.seed(expired, pointers=('current-b.json',))
        original = self.api.asset_bytes
        # The ordinary URL still returns the old other slot. Its digest does
        # not match listed metadata, so the unique asset-ID read is needed.
        public = self.api.public
        self.api.public = lambda name, limit: self.old[1] if name == 'current-b.json' else public(name, limit)
        def asset_bytes(asset, limit, *, draft=False):
            if asset.get('name') == 'current-b.json':
                raise p.PublishError('rate_limited')
            return original(asset, limit, draft=draft)
        self.api.asset_bytes = asset_bytes
        with self.assertRaisesRegex(p.PublishError, 'rate_limited'):
            self.publish()
        self.assertFalse(any(item[0] in ('DELETE', 'UPLOAD') for item in self.api.log))
        self.assertTrue(all(name in self.api.entries for name in expired[2]))

    def test_rate_limit_cannot_confirm_a_stale_filename_or_missing_digest(self):
        for missing_digest in (False, True):
            with self.subTest(missing_digest=missing_digest):
                api = self.api = FakeGitHub()
                api.seed(self.old)
                original = api.asset_bytes
                def asset_bytes(asset, limit, *, draft=False):
                    if asset.get('name') == 'current-a.json' and api.bodies[asset['name']] == self.new[1]:
                        raise p.PublishError('github_rate_limited')
                    return original(asset, limit, draft=draft)
                api.asset_bytes = asset_bytes
                if missing_digest:
                    upload = api.upload
                    def upload_no_digest(release_id, name, data):
                        asset = upload(release_id, name, data)
                        asset.pop('digest', None)
                        return asset
                    api.upload = upload_no_digest
                else:
                    self.delayed_pointer(count=100)
                with self.assertRaisesRegex(p.PublishError, 'rate_limited'):
                    self.publish()
                self.assertEqual(api.bodies['current-b.json'], self.old[1])
                self.assertEqual(api.log.count(('UPLOAD', 'current-a.json')), 1)

    def test_rate_limited_upload_is_confirmed_when_its_filename_updates_late(self):
        original = self.api.asset_bytes

        def asset_bytes(asset, limit, *, draft=False):
            if asset.get('name') == 'current-a.json' and self.api.bodies[asset['name']] == self.new[1]:
                raise p.PublishError('rate_limited')
            return original(asset, limit, draft=draft)
        self.api.asset_bytes = asset_bytes
        self.delayed_pointer(count=5)
        result = self.publish()
        self.assertEqual((result['status'], result['pointer_url_status']), ('published', 'current'))
        self.assertEqual(result['pointer_verification'], 'public_filename_and_asset_digest')
        self.assertEqual(self.api.delays, [2, 4, 8, 30, 60])
        self.assertEqual(self.api.log.count(('UPLOAD', 'current-a.json')), 1)

    def test_final_asset_identity_change_fails_after_public_byte_verification(self):
        original = self.api.assets
        def assets(release_id):
            result = original(release_id)
            if self.api.reads == 3:
                result['current-a.json']['id'] += 10000
            return result
        self.api.assets = assets
        with self.assertRaisesRegex(p.PublishError, 'concurrent_publication'):
            self.publish()
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_expiry_during_final_identity_read_cannot_be_reported_as_published(self):
        original = self.api.assets
        def assets(release_id):
            result = original(release_id)
            if self.api.reads == 3:
                self.api.now = NOW + 7201
            return result
        self.api.assets = assets
        with self.assertRaisesRegex(p.PublishError, 'stale_forecast'):
            self.publish()
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def missing_pointer(self, count, *, by):
        # The replaced slot is uploaded, but public downloads still answer 404 after their short retries.
        original, reads = getattr(self.api, by), []
        def read(target, limit, **options):
            name = target if by == 'public' else target.get('name')
            if name == 'current-a.json' and self.api.bodies.get(name) == self.new[1]:
                reads.append(name)
                if len(reads) <= count:
                    raise p.PublishError('public_asset_unavailable_404')
            return original(target, limit, **options)
        setattr(self.api, by, read)
        return reads

    def test_replaced_pointer_that_is_not_public_yet_is_read_again_without_more_mutations(self):
        for by in ('public', 'asset_bytes'):
            for count, delays in ((1, [30]), (2, [30, 60])):
                with self.subTest(by=by, count=count):
                    self.setUp()
                    self.missing_pointer(count, by=by)
                    self.assertEqual(self.publish()['status'], 'published')
                    self.assertEqual(self.api.delays, delays)
                    self.assertEqual(self.api.log.count(('UPLOAD', 'current-a.json')), 1)
                    self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_replaced_pointer_that_stays_missing_or_expires_while_waiting_still_fails(self):
        for by in ('public', 'asset_bytes'):
            with self.subTest(by=by):
                self.setUp()
                reads = self.missing_pointer(100, by=by)
                with self.assertRaisesRegex(p.PublishError, 'public_asset_unavailable_404'):
                    self.publish()
                self.assertEqual(len(reads), 3)
                self.assertEqual(self.api.delays, [30, 60])
                self.assertEqual(self.api.bodies['current-b.json'], self.old[1])
        self.setUp()
        reads = self.missing_pointer(100, by='public')
        self.api.sleep = lambda delay: setattr(self.api, 'now', NOW + 7201)
        with self.assertRaisesRegex(p.PublishError, 'stale_forecast'):
            self.publish()
        self.assertEqual(len(reads), 1)

    def test_a_new_publication_is_due_unless_a_live_pointer_has_enough_time_left(self):
        with tempfile.TemporaryDirectory() as directory:
            index = Path(directory) / 'coordinate-index.json'
            def catalogue(sha):
                index.write_bytes(p.encode_json({'version': 1, 'sha256': sha, 'count': 1}))
            expires = p.timestamp(self.old[0]['expires_at'])
            catalogue(self.old[0]['catalogue_sha256'])
            self.assertFalse(p.publication_due(self.api, index, expires - p.REFRESH_BEFORE - 1))
            self.assertTrue(p.publication_due(self.api, index, expires - p.REFRESH_BEFORE))
            self.assertTrue(p.publication_due(self.api, index, expires + 1))
            # One missing slot does not hide the other. Without any slot, a forecast is due.
            now = expires - p.REFRESH_BEFORE - 1
            self.api.bodies.pop('current-a.json')
            self.assertFalse(p.publication_due(self.api, index, now))
            self.api.bodies.pop('current-b.json')
            self.assertTrue(p.publication_due(self.api, index, now))
            # A forecast for other campsite coordinates is not served, however new it is.
            self.setUp()
            catalogue('0' * 64)
            self.assertTrue(p.publication_due(self.api, index, now))
            index.unlink()
            self.assertTrue(p.publication_due(self.api, index, now))
        self.assertEqual(self.api.log, [])

    def test_unexpected_pointer_bytes_do_not_receive_a_visibility_retry(self):
        reads = self.delayed_pointer(count=100, body=b'unexpected')
        with self.assertRaisesRegex(p.PublishError, 'pointer_unexpected_bytes'):
            self.publish()
        self.assertEqual(len(reads), 1)
        self.assertEqual(self.api.delays, [])
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_generation_expiry_during_pointer_wait_stops_before_a_second_read(self):
        reads = self.delayed_pointer(count=100)
        def expire(delay):
            self.api.now = NOW + 7201
        self.api.sleep = expire
        with self.assertRaisesRegex(p.PublishError, 'stale'):
            self.publish()
        self.assertEqual(len(reads), 1)
        self.assertEqual(self.api.bodies['current-b.json'], self.old[1])

    def test_concurrent_pointer_change_prevents_destructive_step(self):
        def race(api):
            api.entries['current-a.json']['id'] += 10000
        self.api.race = race
        with self.assertRaisesRegex(p.PublishError, 'concurrent_publication'):
            self.publish()
        self.assertFalse(any(item[0] == 'DELETE' for item in self.api.log))

    def test_same_snapshot_is_idempotent_and_rollback_fails(self):
        self.assertEqual(self.publish(self.old)['status'], 'unchanged')
        self.assertFalse(any(item[0] in ('UPLOAD', 'DELETE') for item in self.api.log))
        with self.assertRaisesRegex(p.PublishError, 'forecast_rollback'):
            self.publish(fixture(NOW-2000, 'c'*24))

    def test_idempotent_rerun_verifies_and_repairs_missing_generation_asset(self):
        name = self.old[0]['states']['CA']['asset']
        self.api.delete(self.api.entries[name]['id'])
        self.api.log.clear()
        self.assertEqual(self.publish(self.old)['status'], 'unchanged')
        self.assertEqual(self.api.bodies[name], self.old[2][name])
        self.assertFalse(any(item[0] == 'DELETE' for item in self.api.log))

    def test_published_generation_cannot_be_overwritten(self):
        name = self.old[0]['states']['CA']['asset']
        self.api.bodies[name] = b'x' * len(self.api.bodies[name])
        with self.assertRaisesRegex(p.PublishError, 'immutable_asset_conflict'):
            self.publish(self.old)
        self.assertFalse(any(item[0] in ('UPLOAD', 'DELETE') for item in self.api.log))

    def test_conflicting_pointer_generation_is_rejected(self):
        altered = fixture(NOW-1800, 'c'*24)
        self.api.bodies['current-a.json'] = altered[1]
        self.api.entries['current-a.json']['size'] = len(altered[1])
        with self.assertRaisesRegex(p.PublishError, 'pointer_conflict'):
            self.publish()
        self.assertFalse(any(item[0] in ('UPLOAD', 'DELETE') for item in self.api.log))

    def test_immutable_private_or_wrong_repo_fail_before_writes(self):
        for key, value in [('immutable', True), ('immutable', None), ('prerelease', False)]:
            with self.subTest(key=key, value=value):
                self.api.release[key] = value
                with self.assertRaises(p.PublishError):
                    self.publish()
                self.assertFalse(any(item[0] in ('UPLOAD', 'DELETE', 'POST', 'PATCH') for item in self.api.log))
                self.api.release = {'id': 7, 'tag_name': p.TAG, 'prerelease': True, 'draft': False, 'immutable': False}
        self.api.repository['private'] = True
        with self.assertRaisesRegex(p.PublishError, 'repository_mismatch'):
            self.publish()

    def test_expiry_during_upload_never_changes_pointer(self):
        self.api.clock = lambda: NOW + 7201
        with self.assertRaisesRegex(p.PublishError, 'stale'):
            self.publish()
        self.assertTrue(all(self.api.bodies[name] == self.old[1] for name in p.POINTERS))

    def test_cleanup_protects_both_pointers_and_honors_expiry_grace(self):
        retired = fixture(NOW-9000, 'c'*24)
        self.api.seed(retired, pointers=())
        pointers = p.read_pointers(self.api, self.api.entries, NOW)
        assets = copy.deepcopy(self.api.entries)
        self.assertEqual(p.cleanup(self.api, assets, pointers, NOW-1), 0)
        self.assertEqual(p.cleanup(self.api, assets, pointers, NOW+1), 51)
        self.assertTrue(all(self.api.bodies[name] == self.old[1] for name in p.POINTERS))
        deletions = [item[1] for item in self.api.log if item[0] == 'DELETE']
        self.assertTrue(deletions[-1].endswith('-manifest.json'))

    def test_github_outage_during_cleanup_keeps_the_publication_and_the_next_run_finishes(self):
        for reason in p.CLEANUP_LATER:
            with self.subTest(reason=reason):
                api = FakeGitHub()
                api.seed(fixture(NOW-21600, 'd' * 24), pointers=())
                api.seed(fixture(NOW-3600, 'b' * 24))
                delete, calls = api.delete, []

                def flaky(asset_id):
                    name = next(name for name, entry in api.entries.items() if entry['id'] == asset_id)
                    if name in p.POINTERS:
                        return delete(asset_id)
                    calls.append(name)
                    if len(calls) % 4 == 0:
                        raise p.PublishError(reason)
                    delete(asset_id)
                api.delete = flaky
                m, raw, files = fixture()
                result = p.publish(api, m, raw, files, NOW, COMMIT)
                self.assertEqual((result['status'], result['deleted_assets']), ('published', 6))
                self.assertEqual(api.bodies[result['pointer']], raw)
                # One failed attempt per sweep, before and after the pointer change.
                self.assertEqual(len(calls), 8)
                self.assertIn('forecast-v1-' + 'd' * 24 + '-manifest.json', api.entries)
                api.delete = delete
                self.assertEqual(p.publish(api, m, raw, files, NOW, COMMIT)['deleted_assets'], 45)
                self.assertNotIn('d' * 24, p.generation_groups(api.entries))

    def test_other_cleanup_errors_still_stop_the_run(self):
        self.api.seed(fixture(NOW-21600, 'd' * 24), pointers=())

        def refuse(asset_id):
            raise p.PublishError('github_api_failed')
        self.api.delete = refuse
        with self.assertRaisesRegex(p.PublishError, 'github_api_failed'):
            self.publish()

    def test_bootstrap_completes_draft_before_publication(self):
        self.api = FakeGitHub()
        self.api.release = None
        self.assertEqual(self.publish()['pointer'], 'both')
        create = next(item for item in self.api.log if item[0] == 'POST')
        self.assertTrue(create[2]['draft'])
        self.assertEqual(create[2]['make_latest'], 'false')
        patch = next(i for i, item in enumerate(self.api.log) if item[0] == 'PATCH')
        self.assertEqual(sum(item[0] == 'UPLOAD' for item in self.api.log[:patch]), 53)


class Response(io.BytesIO):
    def __init__(self, code, body=b'', headers=None):
        super().__init__(body)
        self.code, self.headers = code, headers or {}


class Opener:
    def __init__(self, responses):
        self.responses, self.requests = iter(responses), []

    def open(self, request, timeout):
        self.requests.append(request)
        return next(self.responses)


class TransportTests(unittest.TestCase):
    def test_public_pointer_id_download_is_anonymous_and_does_not_use_a_reused_filename(self):
        opener = Opener([Response(302, headers={'Location': 'https://release-assets.githubusercontent.com/new?signature=x'}), Response(200, b'good')])
        api = p.GitHub('test-token', opener=opener)
        self.assertEqual(api.asset_bytes({'id': 123, 'name': 'current-a.json'}, 100), b'good')
        self.assertEqual(opener.requests[0].full_url, f'https://api.github.com{p.API_ROOT}/releases/assets/123')
        self.assertTrue(all('Authorization' not in request.headers for request in opener.requests))
        self.assertTrue(all(request.get_header('Cache-control') == 'no-cache' for request in opener.requests))

    def test_forbidden_public_pointer_id_does_not_retry_or_fall_back_to_credentials(self):
        opener = Opener([Response(403)])
        with self.assertRaisesRegex(p.PublishError, 'public_asset_unavailable_403'):
            p.GitHub('test-token', opener=opener).asset_bytes({'id': 123, 'name': 'current-a.json'}, 100)
        self.assertEqual(len(opener.requests), 1)
        self.assertNotIn('Authorization', opener.requests[0].headers)

    def test_mutable_pointer_and_public_redirect_revalidate_cached_bytes(self):
        class CachedOpener:
            def __init__(self):
                self.requests = []
            def open(self, request, timeout):
                self.requests.append(request)
                revalidate = request.get_header('Cache-control') == 'no-cache'
                if request.full_url == p.PUBLIC_ROOT + 'current-a.json':
                    asset = 'new' if revalidate else 'previous'
                    return Response(302, headers={'Location':'https://release-assets.githubusercontent.com/' + asset})
                return Response(200, b'new-pointer' if revalidate and request.full_url.endswith('/new') else b'previous-pointer')
        opener = CachedOpener()
        result = p.GitHub('test-token', opener=opener).public('current-a.json', 100)
        self.assertEqual(result, b'new-pointer')
        self.assertEqual(len(opener.requests), 2)
        self.assertTrue(all('Authorization' not in request.headers for request in opener.requests))

    def test_public_asset_visibility_retry_is_bounded_and_never_sends_authorization(self):
        opener = Opener([Response(404, b'x' * 200), Response(404), Response(302, headers={'Location': 'https://release-assets.githubusercontent.com/a?signature=x'}), Response(200, b'good')])
        delays = []
        api = p.GitHub('test-token', opener=opener, sleep=delays.append)
        self.assertEqual(api.public('forecast-v1-' + 'a' * 24 + '-CA.json.gz', 100), b'good')
        self.assertEqual(delays, [1, 2])
        self.assertEqual(len(opener.requests), 4)
        self.assertTrue(all('Authorization' not in request.headers for request in opener.requests))

    def test_persistent_missing_asset_stops_after_four_requests(self):
        opener = Opener([Response(404) for _ in range(4)])
        delays = []
        with self.assertRaisesRegex(p.PublishError, 'public_asset_unavailable_404'):
            p.GitHub('test-token', opener=opener, sleep=delays.append).public('current-a.json', 100)
        self.assertEqual(delays, [1, 2, 4])
        self.assertEqual(len(opener.requests), 4)

    def test_visibility_retry_does_not_retry_forbidden_or_missing_authenticated_draft(self):
        for status, draft in [(403, False), (404, True)]:
            with self.subTest(status=status, draft=draft):
                opener = Opener([Response(status)])
                delays = []
                api = p.GitHub('test-token', opener=opener, sleep=delays.append)
                with self.assertRaisesRegex(p.PublishError, f'public_asset_unavailable_{status}'):
                    api.asset_bytes({'id': 1}, 100, draft=True) if draft else api.public('current-a.json', 100)
                self.assertEqual(len(opener.requests), 1)
                self.assertEqual(delays, [])

    def test_visibility_retry_honors_bounded_retry_after(self):
        opener = Opener([Response(404, headers={'Retry-After': '3'}), Response(200, b'good')])
        delays = []
        self.assertEqual(p.GitHub('test-token', opener=opener, sleep=delays.append).public('current-a.json', 100), b'good')
        self.assertEqual(delays, [3])

    def test_public_redirect_never_receives_authorization(self):
        opener = Opener([Response(302, headers={'Location': 'https://release-assets.githubusercontent.com/a?signature=x'}), Response(200, b'good')])
        api = p.GitHub('test-token', opener=opener)
        self.assertEqual(api.public('current-a.json', 100), b'good')
        self.assertTrue(all('Authorization' not in request.headers for request in opener.requests))

    def test_draft_authorization_does_not_follow_redirect(self):
        opener = Opener([Response(302, headers={'Location': 'https://release-assets.githubusercontent.com/a?signature=x'}), Response(200, b'good')])
        api = p.GitHub('test-token', opener=opener)
        self.assertEqual(api.asset_bytes({'id': 1}, 100, draft=True), b'good')
        self.assertIn('Authorization', opener.requests[0].headers)
        self.assertNotIn('Authorization', opener.requests[1].headers)

    def test_hostile_redirect_fails_before_second_request(self):
        for url in ('http://release-assets.githubusercontent.com/x', 'https://evil.test/x', 'https://github.com.evil/x', 'https://a:b@release-assets.githubusercontent.com/x', 'https://127.0.0.1/x'):
            with self.subTest(url=url):
                opener = Opener([Response(302, headers={'Location': url})])
                with self.assertRaises(p.PublishError):
                    p.GitHub('test-token', opener=opener).public('current-a.json', 100)
                self.assertEqual(len(opener.requests), 1)

    def test_bounded_retry_and_response_size(self):
        opener = Opener([Response(429, headers={'Retry-After': '2'}), Response(200, b'good')])
        delays = []
        self.assertEqual(p.GitHub('test-token', opener=opener, sleep=delays.append).public('current-a.json', 100), b'good')
        self.assertEqual(delays, [2])
        opener = Opener([Response(429, headers={'Retry-After': '99999'})])
        with self.assertRaisesRegex(p.PublishError, 'rate_limited'):
            p.GitHub('test-token', opener=opener, sleep=delays.append).public('current-a.json', 100)
        opener = Opener([Response(200, b'x'*101)])
        with self.assertRaisesRegex(p.PublishError, 'remote_response_too_large'):
            p.GitHub('test-token', opener=opener).public('current-a.json', 100)


if __name__ == '__main__':
    unittest.main()
