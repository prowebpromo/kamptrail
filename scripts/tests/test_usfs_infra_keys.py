"""Forest Service INFRA key capture. Fixture values are from bounded reads of the two EDW views on 2026-12-15."""
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_usfs_infra_keys as infra


def opportunity(oid, rid, cn):
    return {'attributes': {'objectid': oid, 'recareaid': rid, 'infra_cn': cn}}


def site(oid, cn, facility, name='One Mile Campground'):
    return {'attributes': {'objectid': oid, 'site_cn': cn, 'rec1stop_id': facility, 'public_site_name': name, 'site_name': None, 'site_type': 'CAMPGROUND'}}


class Service:
    """Answers count and page queries for the two views from fixed rows."""
    def __init__(self, opportunities, sites):
        self.rows = {'RecreationOpportunities': opportunities, 'RecInfraRecreationSites': sites}
        self.requests = []

    def __call__(self, url, timeout=None):
        self.requests.append(url)
        rows = next(value for key, value in self.rows.items() if key in url)
        query = parse_qs(urlsplit(url).query)
        if query.get('returnCountOnly') == ['true']:
            body = {'count': len(rows)}
        else:
            start = int(query['resultOffset'][0])
            body = {'features': rows[start:start + int(query['resultRecordCount'][0])], 'exceededTransferLimit': False}
        return Response(body)


class Response:
    def __init__(self, body):
        self.body = json.dumps(body).encode()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def read(self, *_):
        return self.body


class InfraKeys(unittest.TestCase):
    def saved(self, directory, ids):
        path = Path(directory) / 'usfs.json'
        path.write_text(json.dumps({'features': [{'properties': {'id': f'usfs:{rid}'}} for rid in ids]}), encoding='utf-8')
        return path

    def test_one_mile_key_and_facility(self):
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [33452, 500]), Path(directory) / 'keys.json'
            service = Service([opportunity(1, '33452', '9391.001191'), opportunity(2, '500', None), opportunity(3, '900', '1.2')],
                              [site(10, '9391.001191', '232156'), site(11, '1.2', '5')])
            document = infra.main(opener=service, out=out, source=source, today=date(2026, 12, 15))
            self.assertEqual(document['keys'], {'33452': '9391.001191'})
            # A site no saved recreation area points at is not kept.
            self.assertEqual(document['sites'], {'9391.001191': {'rec1stop_id': '232156', 'name': 'One Mile Campground', 'type': 'CAMPGROUND'}})
            self.assertEqual(json.loads(out.read_text(encoding='utf-8')), document)
            self.assertEqual(document['source']['retrieved'], '2026-12-15')
            self.assertTrue(all('apps.fs.usda.gov' in url for url in service.requests))

    def test_damaged_keys_are_listed_and_never_matched(self):
        rows = [{'recareaid': 1, 'infra_cn': '6.13E+09'}, {'recareaid': 2, 'infra_cn': '5062.000961 2065'}, {'recareaid': 3, 'infra_cn': ' 77200-3 '},
                {'recareaid': 4, 'infra_cn': '1485554010602'}, {'recareaid': 5, 'infra_cn': ''}, {'recareaid': 6, 'infra_cn': 'e5023'}]
        keys, unusable = infra.build(rows, {1, 2, 3, 4, 5, 6})
        self.assertEqual(keys, {'3': '77200-3', '4': '1485554010602', '6': 'e5023'})
        self.assertEqual(unusable, {'1': '6.13E+09', '2': '5062.000961 2065'})

    def test_conflicts_stop_the_capture(self):
        with self.assertRaises(RuntimeError):
            infra.build([{'recareaid': 1, 'infra_cn': '1.1'}, {'recareaid': 1, 'infra_cn': '1.2'}], {1})
        with self.assertRaises(RuntimeError):
            infra.build([{'recareaid': 'x', 'infra_cn': '1.1'}], {1})
        with self.assertRaises(RuntimeError):
            infra.build_sites([site(1, '1.1', 'abc')['attributes']], {'1.1'})

    def test_failed_capture_keeps_the_saved_file(self):
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [33452]), Path(directory) / 'keys.json'
            out.write_text('saved', encoding='utf-8')
            with self.assertRaises(RuntimeError):
                infra.main(opener=Service([opportunity(1, '33452', None)], []), out=out, source=source)
            with self.assertRaises(RuntimeError):
                infra.main(opener=Service([opportunity(1, '33452', '1.1'), opportunity(1, '33452', '1.1')], []), out=out, source=source)
            self.assertEqual(out.read_text(encoding='utf-8'), 'saved')

    # Codex round 1, finding 2.
    def test_capture_with_no_facility_match_keeps_the_saved_file(self):
        missing_cn = site(10, None, '232156')
        for sites in ([], [site(10, '8.8', '5')], [missing_cn], [site(10, '9391.001191', '232156'), missing_cn], [site(10, '9391.001191', None)]):
            with tempfile.TemporaryDirectory() as directory:
                source, out = self.saved(directory, [33452]), Path(directory) / 'keys.json'
                out.write_bytes(b'saved capture')
                with self.assertRaises(RuntimeError):
                    infra.main(opener=Service([opportunity(1, '33452', '9391.001191')], sites), out=out, source=source)
                self.assertEqual(out.read_bytes(), b'saved capture')
                self.assertEqual(sorted(p.name for p in Path(directory).iterdir()), ['keys.json', 'usfs.json'])

    def test_valid_match_among_unrelated_rows(self):
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [33452]), Path(directory) / 'keys.json'
            out.write_bytes(b'saved capture')
            document = infra.main(opener=Service([opportunity(1, '33452', '9391.001191')], [site(9, '8.8', '5'), site(10, '9391.001191', '232156'), site(11, '7.7', '6')]),
                                  out=out, source=source, today=date(2026, 12, 15))
            self.assertEqual(document['sites'], {'9391.001191': {'rec1stop_id': '232156', 'name': 'One Mile Campground', 'type': 'CAMPGROUND'}})
            self.assertEqual(document['conflicting_sites'], {})
            self.assertEqual(json.loads(out.read_text(encoding='utf-8')), document)
            self.assertEqual(sorted(p.name for p in Path(directory).iterdir()), ['keys.json', 'usfs.json'])

    def test_conflicting_site_rows_are_set_aside_in_either_order(self):
        a, b = site(1, '1.1', '5', name='A')['attributes'], site(2, '1.1', '5', name='B')['attributes']
        other = site(3, '2.2', '9')['attributes']
        results = [infra.build_sites(rows, {'1.1', '2.2'}) for rows in ([a, b, other], [other, b, a])]
        self.assertEqual(results[0], results[1])
        sites, conflicting = results[0]
        self.assertEqual(list(sites), ['2.2'])
        self.assertEqual([row['name'] for row in conflicting['1.1']], ['A', 'B'])
        # Two facilities, or two types, for one site are conflicts too. An exact repeat is not.
        for second in (site(2, '1.1', '6')['attributes'], {**a, 'site_type': 'GROUP CAMPGROUND'}):
            for rows in ([a, second], [second, a]):
                self.assertEqual(infra.build_sites(rows, {'1.1'})[0], {})
        self.assertEqual(infra.build_sites([a, dict(a)], {'1.1'}), ({'1.1': {'rec1stop_id': '5', 'name': 'A', 'type': 'CAMPGROUND'}}, {}))
        # A capture whose only match is conflicting has no validated match, so the saved file stays.
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [33452]), Path(directory) / 'keys.json'
            out.write_bytes(b'saved capture')
            with self.assertRaises(RuntimeError):
                infra.main(opener=Service([opportunity(1, '33452', '1.1')], [site(1, '1.1', '5', name='A'), site(2, '1.1', '5', name='B')]), out=out, source=source)
            self.assertEqual(out.read_bytes(), b'saved capture')

    def test_saved_capture(self):
        document = json.loads(infra.OUT.read_text(encoding='utf-8'))
        self.assertEqual(document['keys']['33452'], '9391.001191')
        self.assertEqual(document['sites']['9391.001191']['rec1stop_id'], '232156')
        self.assertFalse(set(document['keys']) & set(document['unusable']))
        self.assertTrue(set(document['sites']) <= set(document['keys'].values()))
        self.assertFalse(set(document['sites']) & set(document['conflicting_sites']))


if __name__ == '__main__':
    unittest.main()
