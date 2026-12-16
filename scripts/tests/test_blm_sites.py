"""BLM primitive campsite capture. Fixture rows are from a bounded read of
BLM_Natl_Recs_pts/MapServer/4 on 2026-12-15."""
import hashlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_blm_recreation_sites as sites

NO_FEE = 'Campsite - Primitive - Non Reservable - No Fee'
HARTMAN_8 = {'attributes': {'OBJECTID': 90449, 'FET_TYPE': 3, 'FET_SUBTYPE': NO_FEE, 'FET_NAME': 'Hartman Dispersed Campsite 8',
                            'ADM_UNIT_CD': 'COS06000', 'ADMIN_ST': 'CO', 'GlobalID': '{FADBA210-33DD-4727-A096-85EE809999E2}',
                            'DESCRIPTION': 'Dispersed camping', 'WEB_LINK': None, 'UNIT_NAME': 'Hartman Rocks SRMA', 'WEB_DISPLAY': 'YES',
                            'Original_GlobalID': '{C7F3E123-E271-4B08-A547-D90D744977BE}', 'LAT': 38.49302671, 'LONG': -106.98181757},
             'geometry': {'x': -106.98182789925299, 'y': 38.49303284926232}}
HARTMAN_9 = {'attributes': {'OBJECTID': 90451, 'FET_TYPE': 3, 'FET_SUBTYPE': NO_FEE, 'FET_NAME': 'Hartman Dispersed Campsite 9',
                            'ADM_UNIT_CD': 'COS06000', 'ADMIN_ST': 'CO', 'GlobalID': '{B1E7FFCE-ED77-437D-AF7D-F2DD2DD1046E}',
                            'DESCRIPTION': 'Dispersed camping', 'WEB_LINK': None, 'UNIT_NAME': 'Hartman Rocks SRMA', 'WEB_DISPLAY': 'YES',
                            'Original_GlobalID': '{E582D7EB-D3C4-43CE-90DA-F12A32DABC24}', 'LAT': 38.49257798, 'LONG': -106.98206594},
             'geometry': {'x': -106.98207627226063, 'y': 38.49258412418404}}


def source(oid, guid, **changes):
    """A valid source feature. Keyword arguments replace attributes; geometry= replaces the point."""
    geometry = changes.pop('geometry', {'x': -110.0 - oid / 1000, 'y': 40.0})
    attributes = {'OBJECTID': oid, 'FET_TYPE': 3, 'FET_SUBTYPE': NO_FEE, 'FET_NAME': f'Site {oid}', 'ADM_UNIT_CD': 'UTW01000',
                  'ADMIN_ST': 'UT', 'GlobalID': guid, 'DESCRIPTION': None, 'WEB_LINK': None, 'UNIT_NAME': 'Example Unit',
                  'WEB_DISPLAY': 'YES', 'Original_GlobalID': None, 'LAT': None, 'LONG': None, **changes}
    return {'attributes': attributes, 'geometry': geometry}


def guid(n):
    return '{%08X-0000-4000-8000-000000000000}' % n


class Service:
    """Answers count and page queries the way the map service does, and records each request."""

    def __init__(self, features, counts=None, transfer=None):
        self.features, self.counts, self.transfer, self.queries = features, list(counts or []), transfer, []

    def __call__(self, url, timeout=None):
        parts = urlsplit(url)
        assert parts.netloc == 'gis.blm.gov' and parts.path.endswith('/BLM_Natl_Recs_pts/MapServer/4/query'), url
        query = {k: v[0] for k, v in parse_qs(parts.query).items()}
        self.queries.append(query)
        if query.get('returnCountOnly') == 'true':
            body = {'count': self.counts.pop(0) if self.counts else len(self.features)}
        else:
            start, size = int(query['resultOffset']), int(query['resultRecordCount'])
            page = self.features[start:start + size]
            body = {'features': page}
            if self.transfer is not None:
                body['exceededTransferLimit'] = self.transfer
        return io.BytesIO(json.dumps(body).encode())


def rows(features):
    return sites.fetch_rows(Service(features))


class BlmPrimitiveCampsites(unittest.TestCase):
    def test_a_point_becomes_a_listing_from_its_own_record_only(self):
        features, quarantined = sites.build(rows([HARTMAN_9, HARTMAN_8]), '2026-12-15')
        self.assertEqual(quarantined, [])
        # Sorted by id, whatever order the service returned.
        self.assertEqual([f['properties']['name'] for f in features], ['Hartman Dispersed Campsite 9', 'Hartman Dispersed Campsite 8'])
        feature = features[1]
        p = feature['properties']
        self.assertEqual(feature['geometry'], {'type': 'Point', 'coordinates': [-106.981828, 38.493033]})
        self.assertEqual(p['id'], 'blm-site:fadba210-33dd-4727-a096-85ee809999e2')
        self.assertEqual(p['source_record_id'], 'fadba210-33dd-4727-a096-85ee809999e2')
        self.assertEqual(p['blm_original_global_id'], 'c7f3e123-e271-4b08-a547-d90d744977be')
        self.assertEqual((p['blm_object_id'], p['unit_name'], p['adm_unit_cd']), (90449, 'Hartman Rocks SRMA', 'COS06000'))
        # The managing office is recorded as such. It is not used as the listing's state.
        self.assertEqual((p['state'], p['blm_admin_state']), (None, 'CO'))
        self.assertEqual((p['type'], p['camping_activity']), ('dispersed', 'BLM primitive campsite'))
        self.assertEqual(p['type_evidence'], {'kind': 'structured_classification', 'field': 'FET_SUBTYPE', 'value': NO_FEE})
        self.assertEqual((p['fee_status'], p['cost'], p['fee_text'], p['fee_source_field'], p['fee_checked']), ('free', 0, NO_FEE, 'FET_SUBTYPE', '2026-12-15'))
        self.assertEqual(p['source_layer'], 'BLM_Natl_Recs_pts/MapServer/4')
        self.assertEqual(p['fee_evidence_records'], [{
            'source': 'Bureau of Land Management', 'source_field': 'FET_SUBTYPE',
            'source_record_id': 'fadba210-33dd-4727-a096-85ee809999e2', 'source_url': 'https://www.blm.gov/camping',
            'retrieved_at': '2026-12-15', 'source_updated_at': None, 'text': NO_FEE,
            'sha256': hashlib.sha256(NO_FEE.encode()).hexdigest()}])
        # The layer has no field for season, stay limit, amenities or rig fit, so none is set. Description text is kept as written.
        self.assertEqual((p['amenities'], p['rig_friendly']), ([], []))
        self.assertFalse({'stay_limit', 'season', 'rv_sigs', 'facility_id'} & set(p))
        # The typed LAT/LONG is within a metre of the drawn point.
        self.assertNotIn('coordinate_conflict', p)

    def test_fee_and_reservability_come_from_the_complete_subtype_text(self):
        cases = {
            'Campsite - Primitive - Non Reservable - No Fee': ('free', 0, None),
            'Campsite - Primitive - Reservable - No Fee': ('free', 0, True),
            'Campsite - Primitive - Non Reservable - Fee': ('paid', None, None),
            'Campsite - Primitive - Reservable - Fee': ('paid', None, True),
        }
        for n, (subtype, expected) in enumerate(cases.items(), 1):
            features, quarantined = sites.build(rows([source(n, guid(n), FET_SUBTYPE=subtype)]), '2026-12-15')
            p = features[0]['properties']
            self.assertEqual((p['fee_status'], p['cost'], p['reservable']), expected, subtype)
            self.assertEqual((p['type'], quarantined), ('dispersed', []))
        # A fee is never read from the name, the description or a nearby row.
        features, _ = sites.build(rows([
            source(1, guid(1), FET_NAME='Free Camp', DESCRIPTION='No fee. Free camping.', FET_SUBTYPE='Campsite - Primitive - Non Reservable - Fee'),
            source(2, guid(2), FET_NAME='Fee Area $20 per night', FET_SUBTYPE=NO_FEE, geometry={'x': -110.001, 'y': 40.0})]), '2026-12-15')
        self.assertEqual([(f['properties']['name'], f['properties']['fee_status'], f['properties']['cost']) for f in features],
                         [('Free Camp', 'paid', None), ('Fee Area $20 per night', 'free', 0)])

    def test_rows_that_cannot_be_trusted_are_quarantined_with_their_identity(self):
        bad = [
            source(1, guid(1), FET_SUBTYPE='Campground'),
            source(2, guid(2), FET_SUBTYPE='Campsite - Primitive'),
            source(3, guid(3), FET_SUBTYPE=None),
            source(4, guid(4), FET_NAME='  <b> </b> '),
            source(5, 'not-a-guid'),
            source(6, None),
            source(7, guid(7), geometry={'x': 0, 'y': 0}),
            source(8, guid(8), geometry={'x': -190, 'y': 40}),
            source(9, guid(9), geometry=None),
            source(10, guid(10), geometry={'x': 'NaN', 'y': 40}),
        ]
        features, quarantined = sites.build(rows(bad + [HARTMAN_8]), '2026-12-15')
        self.assertEqual([f['properties']['name'] for f in features], ['Hartman Dispersed Campsite 8'])
        self.assertEqual([(q['object_id'], q['reason']) for q in quarantined], [
            (1, 'unexpected_subtype'), (2, 'unexpected_subtype'), (3, 'unexpected_subtype'), (4, 'missing_name'),
            (5, 'missing_source_record_id'), (6, 'missing_source_record_id'), (7, 'invalid_coordinates'),
            (8, 'invalid_coordinates'), (9, 'invalid_coordinates'), (10, 'invalid_coordinates')])
        self.assertEqual(quarantined[0], {'layer': 4, 'object_id': 1, 'source_record_id': '00000001-0000-4000-8000-000000000000',
                                          'name': 'Site 1', 'reason': 'unexpected_subtype'})
        self.assertIsNone(quarantined[4]['source_record_id'])

    def test_a_typed_position_far_from_the_drawn_point_is_recorded_not_resolved(self):
        features, quarantined = sites.build(rows([
            # Swan Falls: the typed pair is about 1.5 km from the drawn point.
            source(1, guid(1), LAT=43.26495, LONG=-116.40115, geometry={'x': -116.404822, 'y': 43.278421}),
            # An unfilled 0, 0 pair is blank, not a second position.
            source(2, guid(2), LAT=0.0, LONG=0.0, geometry={'x': -123.797459, 'y': 40.999842}),
            source(3, guid(3), LAT=40.0001, LONG=-110.003, geometry={'x': -110.003, 'y': 40.0}),
        ]), '2026-12-15')
        self.assertEqual(quarantined, [])
        by_oid = {f['properties']['blm_object_id']: f for f in features}
        conflict = by_oid[1]['properties']['coordinate_conflict']
        self.assertEqual((conflict['attribute_lat'], conflict['attribute_lng']), (43.26495, -116.40115))
        self.assertTrue(1400 < conflict['offset_m'] < 1650, conflict)
        # The drawn point stays the geometry.
        self.assertEqual(by_oid[1]['geometry']['coordinates'], [-116.404822, 43.278421])
        self.assertNotIn('coordinate_conflict', by_oid[2]['properties'])
        self.assertNotIn('coordinate_conflict', by_oid[3]['properties'])

    def test_the_managing_office_is_never_used_as_the_state(self):
        # Boundary Dam is in Washington and is managed by the Oregon office.
        features, _ = sites.build(rows([source(1, guid(1), ADMIN_ST='OR', FET_NAME='Boundary Dam', geometry={'x': -117.337434, 'y': 48.953656}),
                                        source(2, guid(2), ADMIN_ST='or '), source(3, guid(3), ADMIN_ST='Oregon'), source(4, guid(4), ADMIN_ST=None)]), '2026-12-15')
        by_oid = {f['properties']['blm_object_id']: f['properties'] for f in features}
        self.assertEqual([(by_oid[n]['state'], by_oid[n]['blm_admin_state']) for n in (1, 2, 3, 4)], [(None, 'OR'), (None, 'OR'), (None, None), (None, None)])

    def test_links_are_kept_only_for_blm_pages(self):
        features, _ = sites.build(rows([
            source(1, guid(1), WEB_LINK='https://www.blm.gov/visit/sand-mountain-recreation-area'),
            source(2, guid(2), WEB_LINK='http://www.blm.gov/visit/x'),
            source(3, guid(3), WEB_LINK='https://example.com/blm.gov/'),
            source(4, guid(4), WEB_LINK='javascript:alert(1)'),
        ]), '2026-12-15')
        urls = {f['properties']['blm_object_id']: f['properties']['source_url'] for f in features}
        self.assertEqual(urls, {1: 'https://www.blm.gov/visit/sand-mountain-recreation-area', 2: 'https://www.blm.gov/camping',
                                3: 'https://www.blm.gov/camping', 4: 'https://www.blm.gov/camping'})
        self.assertEqual(features[0]['properties']['fee_evidence_records'][0]['source_url'], features[0]['properties']['source_url'])

    def test_only_a_well_formed_non_empty_guid_identifies_a_record(self):
        good = 'FADBA210-33DD-4727-A096-85EE809999E2'
        for value in ('{' + good + '}', good, good.lower(), '{' + good.lower() + '}'):
            self.assertEqual(sites.global_id(value), good.lower(), value)
        nil = '00000000-0000-0000-0000-000000000000'
        for value in ('{' + good, good + '}', ' {' + good + '}', '{' + good + '} ', '{' + good + '}\n', '{{' + good + '}}', good + good,
                      good[:-1], good + '0', good.replace('-', ''), good.replace('A', 'G'), '{' + nil + '}', nil, '', '{}', None, 12, 1.5, True,
                      ['{' + good + '}'], b'{FADBA210-33DD-4727-A096-85EE809999E2}'):
            self.assertIsNone(sites.global_id(value), repr(value))
        # A damaged id quarantines the row. A damaged original id is dropped and the row is kept.
        features, quarantined = sites.build(rows([
            source(1, '{' + good), source(2, '{' + nil + '}'), source(3, ' {' + good + '}'),
            source(4, guid(4), Original_GlobalID='{' + nil + '}'), source(5, guid(5), Original_GlobalID=good + '}'),
            source(6, guid(6), Original_GlobalID='{' + good + '}', geometry={'x': -110.5, 'y': 40.0})]), '2026-12-15')
        self.assertEqual([(q['object_id'], q['reason'], q['source_record_id']) for q in quarantined],
                         [(1, 'missing_source_record_id', None), (2, 'missing_source_record_id', None), (3, 'missing_source_record_id', None)])
        originals = {f['properties']['blm_object_id']: f['properties']['blm_original_global_id'] for f in features}
        self.assertEqual(originals, {4: None, 5: None, 6: good.lower()})

    def test_a_repeated_global_id_stops_the_import(self):
        with self.assertRaisesRegex(RuntimeError, 'repeated GlobalID'):
            sites.build(rows([source(1, guid(1)), source(2, guid(1).lower())]), '2026-12-15')
        # Braces and letter case do not make a different record.
        with self.assertRaisesRegex(RuntimeError, 'repeated GlobalID'):
            sites.build(rows([source(1, guid(1)), source(2, guid(1).strip('{}'))]), '2026-12-15')
        # A valid row and a row that would be quarantined cannot share a GlobalID, in either order.
        for bad in (dict(FET_SUBTYPE='Campground'), dict(FET_NAME=''), dict(geometry=None), dict(geometry={'x': 0, 'y': 0})):
            pair = [source(1, guid(1)), source(2, guid(1), **bad)]
            for ordered in (pair, pair[::-1]):
                with self.assertRaisesRegex(RuntimeError, 'repeated GlobalID', msg=str(bad)):
                    sites.build(rows(ordered), '2026-12-15')
        # Two rows that would both be quarantined still may not share one.
        with self.assertRaisesRegex(RuntimeError, 'repeated GlobalID'):
            sites.build(rows([source(1, guid(1), FET_NAME=''), source(2, guid(1), geometry=None)]), '2026-12-15')
        # Rows with no readable id are each quarantined. They are not treated as sharing an id.
        _, quarantined = sites.build(rows([source(1, None), source(2, None), source(3, 'x'), source(4, '{' + '0' * 8 + '-0000-0000-0000-' + '0' * 12 + '}')]), '2026-12-15')
        self.assertEqual([q['reason'] for q in quarantined], ['missing_source_record_id'] * 4)

    def test_pagination_requires_complete_unique_bounded_pages(self):
        many = [source(n, guid(n)) for n in range(1, 2302)]
        service = Service(many)
        fetched = sites.fetch_rows(service)
        self.assertEqual([r['OBJECTID'] for r in fetched], list(range(1, 2302)))
        pages = [q for q in service.queries if q.get('returnCountOnly') != 'true']
        self.assertEqual([(q['resultOffset'], q['resultRecordCount']) for q in pages], [('0', '1000'), ('1000', '1000'), ('2000', '301')])
        self.assertTrue(all(q['outSR'] == '4326' and q['returnGeometry'] == 'true' and q['orderByFields'] == 'OBJECTID' for q in pages))
        self.assertEqual(sum(q.get('returnCountOnly') == 'true' for q in service.queries), 2)

        with self.assertRaisesRegex(RuntimeError, 'count changed'):
            sites.fetch_rows(Service(many[:3], counts=[3, 4]))
        with self.assertRaisesRegex(RuntimeError, 'repeated BLM OBJECTID'):
            sites.fetch_rows(Service([source(1, guid(1)), source(1, guid(2))]))
        with self.assertRaisesRegex(RuntimeError, 'incomplete or oversized page'):
            sites.fetch_rows(Service(many[:2], counts=[5, 5]))
        with self.assertRaisesRegex(RuntimeError, 'transfer limit disagreement'):
            sites.fetch_rows(Service(many[:3], transfer=True))
        with self.assertRaisesRegex(RuntimeError, 'unbounded BLM query count'):
            sites.fetch_rows(Service([], counts=[sites.MAX_ROWS + 1]))
        with self.assertRaisesRegex(RuntimeError, 'service error'):
            sites.fetch_rows(lambda url, timeout=None: io.BytesIO(b'{"error":{"code":500}}'))
        with self.assertRaisesRegex(RuntimeError, 'invalid or truncated JSON'):
            sites.fetch_rows(lambda url, timeout=None: io.BytesIO(b'{"count": 3'))

    def test_the_capture_is_written_whole_and_kept_when_a_fetch_fails_or_shrinks(self):
        with tempfile.TemporaryDirectory() as folder, patch('builtins.print'), patch.object(sites.fee_text, 'retrieval_date', return_value='2026-12-15'):
            out = Path(folder) / 'blm-sites.json'
            ten = [source(n, guid(n)) for n in range(1, 11)]
            sites.main(Service(ten + [source(11, guid(11), FET_SUBTYPE='Campground')]), out)
            saved = json.loads(out.read_text())
            self.assertEqual((saved['type'], saved['source_layer'], saved['retrieved'], saved['source_counts']),
                             ('FeatureCollection', 'BLM_Natl_Recs_pts/MapServer/4', '2026-12-15', {'4': 11}))
            self.assertEqual((len(saved['features']), [q['object_id'] for q in saved['quarantined']]), (10, [11]))
            self.assertEqual([f['properties']['id'] for f in saved['features']], sorted(f['properties']['id'] for f in saved['features']))
            before = out.read_bytes()
            # Same rows in another order give the same bytes.
            sites.main(Service(list(reversed(ten)) + [source(11, guid(11), FET_SUBTYPE='Campground')]), out)
            self.assertEqual(out.read_bytes(), before)
            with self.assertRaisesRegex(RuntimeError, 'down from 10'):
                sites.main(Service(ten[:6]), out)
            with self.assertRaisesRegex(RuntimeError, 'no publishable'):
                sites.main(Service([source(1, guid(1), FET_NAME='')]), out)
            with self.assertRaisesRegex(RuntimeError, 'count changed'):
                sites.main(Service(ten, counts=[10, 9]), out)
            self.assertEqual(out.read_bytes(), before)
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['blm-sites.json'])
            # New rows are accepted when every captured id is still there.
            sites.main(Service(ten + [source(12, guid(12))]), out)
            self.assertEqual(len(json.loads(out.read_text())['features']), 11)
            # A saved capture that cannot be read cannot be compared, so it is not replaced.
            out.write_text('{broken')
            with self.assertRaises(ValueError):
                sites.main(Service(ten), out)
            self.assertEqual(out.read_text(), '{broken')

    def test_a_captured_point_that_disappears_stops_the_refresh_until_it_is_reviewed(self):
        # A retired listing id is never reactivated, so a changed GlobalID or a passing fault must not retire one.
        with tempfile.TemporaryDirectory() as folder, patch('builtins.print'), patch.object(sites.fee_text, 'retrieval_date', return_value='2026-12-15'):
            out, removals = Path(folder) / 'blm-sites.json', Path(folder) / 'removals.json'
            ten = [source(n, guid(n)) for n in range(1, 11)]
            sites.main(Service(ten), out, removals)
            before = out.read_bytes()
            gone = 'blm-site:00000003-0000-4000-8000-000000000000'
            cases = {
                'the row is deleted': ten[:2] + ten[3:],
                'its GlobalID changes': ten[:2] + [source(3, guid(99))] + ten[3:],
                'it is quarantined for its subtype': ten[:2] + [source(3, guid(3), FET_SUBTYPE='Campground')] + ten[3:],
                'it is quarantined for its coordinates': ten[:2] + [source(3, guid(3), geometry=None)] + ten[3:],
                'it is quarantined for its name': ten[:2] + [source(3, guid(3), FET_NAME=' ')] + ten[3:],
            }
            for label, features in cases.items():
                with self.assertRaisesRegex(RuntimeError, '1 captured BLM primitive campsites are missing or no longer valid: ' + gone, msg=label):
                    sites.main(Service(features), out, removals)
                self.assertEqual(out.read_bytes(), before, label)
            # The original row coming back is an ordinary refresh.
            sites.main(Service(ten), out, removals)
            self.assertEqual(out.read_bytes(), before)
            # Only a complete review entry for that id lets it leave.
            entry = {'id': gone, 'reason': 'BLM removed the site', 'reviewed_by': 'owner', 'reviewed_at': '2026-12-20'}
            for bad in ({'version': 2, 'removed': [entry]}, {'version': 1, 'removed': [{**entry, 'reason': ' '}]}, {'version': 1, 'removed': [{**entry, 'id': 'blm-site:3'}]},
                        {'version': 1, 'removed': [{k: v for k, v in entry.items() if k != 'reviewed_by'}]}, {'version': 1, 'removed': {}}, {'version': 1, 'removed': [{**entry, 'id': 'ridb:1'}]},
                        {'version': 1, 'removed': [{**entry, 'reviewed_at': 'pending'}]}):
                removals.write_text(json.dumps(bad))
                with self.assertRaisesRegex(RuntimeError, 'Invalid reviewed removal'):
                    sites.main(Service(cases['the row is deleted']), out, removals)
            removals.write_text(json.dumps({'version': 1, 'removed': [{**entry, 'id': 'blm-site:00000004-0000-4000-8000-000000000000'}]}))
            with self.assertRaisesRegex(RuntimeError, 'missing or no longer valid: ' + gone):
                sites.main(Service(cases['the row is deleted']), out, removals)
            self.assertEqual(out.read_bytes(), before)
            removals.write_text(json.dumps({'version': 1, 'removed': [entry]}))
            sites.main(Service(cases['the row is deleted']), out, removals)
            self.assertEqual(len(json.loads(out.read_text())['features']), 9)

    def test_the_reviewed_removals_file_is_optional_and_strictly_checked(self):
        good = 'blm-site:00000003-0000-4000-8000-000000000000'
        entry = {'id': good, 'reason': 'BLM removed the site', 'reviewed_by': 'owner', 'reviewed_at': '2026-12-20'}
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'removals.json'
            # No file and an empty list both mean nothing is cleared.
            self.assertEqual(sites.reviewed_removals(path), set())
            path.write_text(json.dumps({'version': 1, 'removed': []}))
            self.assertEqual(sites.reviewed_removals(path), set())
            # A populated file is read.
            second = {**entry, 'id': 'blm-site:00000004-0000-4000-8000-000000000000', 'reviewed_at': '2024-02-29'}
            path.write_text(json.dumps({'version': 1, 'removed': [entry, second]}))
            self.assertEqual(sites.reviewed_removals(path), {good, second['id']})
            # A review date is a real calendar date.
            # A review date is a real calendar date. The Node parser reads the same list and must agree on every value.
            # The list holds non-ASCII digits. Name the encoding: Windows does not default to UTF-8.
            dates = json.loads((Path(__file__).parent / 'fixtures' / 'review-dates.json').read_text(encoding='utf-8'))
            for value in dates['rejected']:
                self.assertFalse(sites.review_date(value), repr(value))
                path.write_text(json.dumps({'version': 1, 'removed': [{**entry, 'reviewed_at': value}]}))
                with self.assertRaisesRegex(RuntimeError, 'Invalid reviewed removal', msg=repr(value)):
                    sites.reviewed_removals(path)
            for value in dates['accepted']:
                self.assertTrue(sites.review_date(value), value)
                path.write_text(json.dumps({'version': 1, 'removed': [{**entry, 'reviewed_at': value}]}))
                self.assertEqual(sites.reviewed_removals(path), {good})
        # Whatever the repository's own file holds, it must parse, and every id it clears must be absent from the capture.
        cleared = sites.reviewed_removals()
        captured = {f['properties']['id'] for f in json.loads(sites.OUT.read_text())['features']}
        self.assertEqual(cleared & captured, set())

    def test_the_committed_capture_matches_what_the_fetcher_writes(self):
        saved = json.loads(sites.OUT.read_text())
        self.assertEqual((saved['source_layer'], set(saved['source_counts'])), ('BLM_Natl_Recs_pts/MapServer/4', {'4'}))
        ids = [f['properties']['id'] for f in saved['features']]
        self.assertEqual(ids, sorted(set(ids)))
        self.assertEqual(len(ids) + len(saved['quarantined']), saved['source_counts']['4'])
        for feature in saved['features']:
            p = feature['properties']
            self.assertRegex(p['id'], r'^blm-site:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
            self.assertEqual(p['id'], 'blm-site:' + p['source_record_id'])
            self.assertIn(p['fee_text'], sites.SUBTYPES)
            self.assertEqual((p['fee_status'], bool(p['reservable'])), sites.SUBTYPES[p['fee_text']])
            self.assertEqual(p['type'], 'dispersed')
            self.assertIsNone(p['state'])
            record = p['fee_evidence_records'][0]
            self.assertEqual(record['sha256'], hashlib.sha256(record['text'].encode()).hexdigest())
            lng, lat = feature['geometry']['coordinates']
            self.assertTrue(-180 <= lng <= -60 and 17 <= lat <= 72, p['id'])


    def test_the_suite_passes_when_the_platform_default_encoding_is_not_utf8(self):
        # Windows defaults to a legacy code page. A plain ASCII locale with UTF-8 mode off reproduces that here:
        # reading the shared date list without naming its encoding raises UnicodeDecodeError.
        import os
        import subprocess
        if os.environ.get('KT_ENCODING_CHILD'):
            self.skipTest('already running under the non-UTF-8 locale')
        env = {**os.environ, 'LC_ALL': 'C', 'LANG': 'C', 'PYTHONCOERCECLOCALE': '0', 'PYTHONUTF8': '0', 'KT_ENCODING_CHILD': '1'}
        probe = subprocess.run([sys.executable, '-X', 'utf8=0', '-c', 'import locale; print(locale.getpreferredencoding(False))'],
                               env=env, capture_output=True, text=True)
        if 'utf' in probe.stdout.lower():
            self.skipTest('this platform cannot switch away from UTF-8')
        run = subprocess.run([sys.executable, '-X', 'utf8=0', '-m', 'unittest', 'scripts.tests.test_blm_sites'],
                             cwd=str(sites.ROOT), env=env, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr[-2000:])
        self.assertIn('OK', run.stderr)


if __name__ == '__main__':
    unittest.main()
