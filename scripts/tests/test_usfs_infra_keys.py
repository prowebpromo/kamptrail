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


def site(oid, cn, facility, name='One Mile Campground', lat=38.7272, lng=-106.7592, kind='CAMPGROUND', internal=None):
    return {'attributes': {'objectid': oid, 'site_cn': cn, 'rec1stop_id': facility, 'public_site_name': name, 'site_name': internal, 'site_type': kind, 'latitude': lat, 'longitude': lng}}


ONE_MILE = {'rec1stop_id': '232156', 'site_name': '', 'public_site_name': 'One Mile Campground', 'type': 'CAMPGROUND', 'lat': 38.7272, 'lng': -106.7592, 'name': 'One Mile Campground'}


class Service:
    """Answers count and page queries for the two views from fixed rows."""
    def __init__(self, opportunities, sites):
        self.rows = {'RecreationOpportunities': opportunities, 'RecInfraRecreationSites': sites}
        self.wheres = []
        self.requests = []

    def __call__(self, url, timeout=None):
        self.requests.append(url)
        rows = next(value for key, value in self.rows.items() if key in url)
        query = parse_qs(urlsplit(url).query)
        self.wheres.append(query['where'][0])
        if 'RecInfraRecreationSites' in url:
            # The service answers each of the two site queries with its own rows.
            linked = 'rec1stop_id' in query['where'][0]
            rows = [row for row in rows if (row['attributes'].get('rec1stop_id') is not None if linked else 'CAMP' in (row['attributes'].get('site_type') or ''))]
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
            self.assertEqual(document['sites'], {'9391.001191': ONE_MILE})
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
            self.assertEqual(document['sites'], {'9391.001191': ONE_MILE})
            self.assertEqual(document['conflicting_sites'], {})
            self.assertEqual(json.loads(out.read_text(encoding='utf-8')), document)
            self.assertEqual(sorted(p.name for p in Path(directory).iterdir()), ['keys.json', 'usfs.json'])

    def test_conflicting_site_rows_are_set_aside_in_either_order(self):
        a, b = site(1, '1.1', '5', name='A')['attributes'], site(2, '1.1', '5', name='B')['attributes']
        other = site(3, '2.2', '9', lat=40.0, lng=-105.0)['attributes']
        results = [infra.build_sites(rows, {'1.1', '2.2'}) for rows in ([a, b, other], [other, b, a])]
        self.assertEqual(results[0], results[1])
        sites, conflicting, _ = results[0]
        self.assertEqual(list(sites), ['2.2'])
        self.assertEqual([row['public_site_name'] for row in conflicting['1.1']], ['A', 'B'])
        # Two facilities, two types or two points for one site are conflicts too. An exact repeat is not.
        for second in (site(2, '1.1', '6', name='A')['attributes'], {**a, 'site_type': 'GROUP CAMPGROUND'}, {**a, 'latitude': 39.0}):
            for rows in ([a, second], [second, a]):
                self.assertEqual(infra.build_sites(rows, {'1.1'})[0], {})
        self.assertEqual(list(infra.build_sites([a, dict(a)], {'1.1'})[0]), ['1.1'])
        # A capture whose only match is conflicting has no validated match, so the saved file stays.
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [33452]), Path(directory) / 'keys.json'
            out.write_bytes(b'saved capture')
            with self.assertRaises(RuntimeError):
                infra.main(opener=Service([opportunity(1, '33452', '1.1')], [site(1, '1.1', '5', name='A'), site(2, '1.1', '5', name='B')]), out=out, source=source)
            self.assertEqual(out.read_bytes(), b'saved capture')

    # WO-08 M10: an object id read twice must be the same site both times, or the refresh stops.
    def test_divergent_duplicate_object_ids_abort_before_replacing_the_capture(self):
        row = site(10, '9391.001191', '232156', kind='CAMPGROUND')
        self.assertEqual(infra.merge_reads([row['attributes']], [dict(row['attributes'])]), [row['attributes']])
        for change in ({'site_cn': '9391.009999'}, {'public_site_name': 'Renamed Camp'}, {'latitude': 39.5}, {'rec1stop_id': '999999'}):
            changed = {**row['attributes'], **change}
            for reads in (([row['attributes']], [changed]), ([changed], [row['attributes']])):
                with self.assertRaises(RuntimeError):
                    infra.merge_reads(*reads)
        # End to end: the camping read returns a changed facility for the same object id. The saved bytes stay.
        class Diverging(Service):
            def __call__(self, url, timeout=None):
                camping = 'RecInfraRecreationSites' in url and 'rec1stop_id' not in parse_qs(urlsplit(url).query)['where'][0]
                saved = self.rows['RecInfraRecreationSites']
                if camping:
                    self.rows['RecInfraRecreationSites'] = [{'attributes': {**r['attributes'], 'public_site_name': 'Changed'}} for r in saved]
                try:
                    return super().__call__(url, timeout)
                finally:
                    self.rows['RecInfraRecreationSites'] = saved
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [33452]), Path(directory) / 'keys.json'
            out.write_bytes(b'saved capture')
            with self.assertRaises(RuntimeError):
                infra.main(opener=Diverging([opportunity(1, '33452', '9391.001191')], [row]), out=out, source=source)
            self.assertEqual(out.read_bytes(), b'saved capture')
            # Identical duplicates across both reads are one site.
            document = infra.main(opener=Service([opportunity(1, '33452', '9391.001191')], [row]), out=out, source=source, today=date(2026, 12, 20))
            self.assertEqual(list(document['sites']), ['9391.001191'])

    # Codex round 1 on PR #245, finding 1: a site without a facility id beside the linked one is evidence.
    def test_a_neighbouring_camping_site_without_a_facility_is_captured(self):
        antelope = site(1, '5271.002731', '232016', name='Antelope (Boise National Forest, ID)', internal='ANTELOPE CAMPGROUND', lat=44.33622, lng=-116.18847)
        shady = site(2, '45262010602', None, name='Shady Pines Campground', internal='SHADY PINES CAMPGROUND', lat=44.3375, lng=-116.18857)
        far = site(3, '7.7', None, name='Far Camp', lat=45.0, lng=-116.0)
        trailhead = site(4, '8.8', None, name='Shady Pines Trailhead', lat=44.3375, lng=-116.1886, kind='TRAILHEAD')
        no_point = site(5, '9.9', None, name='Shady Pines Campground', lat=0, lng=0)
        with tempfile.TemporaryDirectory() as directory:
            source, out = self.saved(directory, [5032]), Path(directory) / 'keys.json'
            for rows in ([antelope, shady, far, trailhead, no_point], [no_point, trailhead, far, shady, antelope]):
                service = Service([opportunity(1, '5032', '5271.002731')], [dict(row, attributes=dict(row['attributes'], objectid=i)) for i, row in enumerate(rows, 1)])
                document = infra.main(opener=service, out=out, source=source, today=date(2026, 12, 16))
                self.assertEqual(document['sites']['5271.002731']['site_name'], 'ANTELOPE CAMPGROUND')
                self.assertEqual(document['nearby_camping_sites'], {'5271.002731': [{'site_cn': '45262010602', 'rec1stop_id': '', 'site_name': 'SHADY PINES CAMPGROUND',
                                 'public_site_name': 'Shady Pines Campground', 'type': 'CAMPGROUND', 'lat': 44.3375, 'lng': -116.18857, 'distance_m': 143}]})
                # Both reads ran: sites that name a facility, and camping sites with or without one.
                self.assertEqual(sorted(set(where for where in service.wheres if 'infra_cn' not in where)), ['rec1stop_id IS NOT NULL', "site_type LIKE '%CAMP%'"])

    def test_site_points(self):
        for lat, lng in ((0, 0), (91, 10), (10, 181), (None, 5), ('44.3', '-116.2'), (float('nan'), 1.0), (True, 1.0)):
            self.assertIsNone(infra.site_point({'latitude': lat, 'longitude': lng}))
        self.assertEqual(infra.site_point({'latitude': 44.3375001, 'longitude': -116.1885699}), (44.3375, -116.18857))

    def test_saved_capture(self):
        document = json.loads(infra.OUT.read_text(encoding='utf-8'))
        self.assertEqual(document['keys']['33452'], '9391.001191')
        self.assertEqual(document['sites']['9391.001191']['rec1stop_id'], '232156')
        shady = [row for row in document['nearby_camping_sites'].get('5271.002731', []) if row['site_cn'] == '45262010602']
        if document['site_source']['retrieved'] == '2026-12-16':
            self.assertEqual([(row['public_site_name'], row['rec1stop_id'], row['distance_m']) for row in shady], [('Shady Pines Campground', '', 143)])
        self.assertFalse(set(document['keys']) & set(document['unusable']))
        self.assertTrue(set(document['sites']) <= set(document['keys'].values()))
        self.assertFalse(set(document['sites']) & set(document['conflicting_sites']))


if __name__ == '__main__':
    unittest.main()
