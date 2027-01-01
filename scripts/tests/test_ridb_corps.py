import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_ridb_corps as corps  # noqa: E402
import build_ridb_sites  # noqa: E402
from fetch_recreation_gov_data import add_listed  # noqa: E402

AGENCY = corps.AGENCY


class Boundaries:
    """Everything east of -100 is in Texas. Anything else is outside the 50 states."""
    def classify_many(self, points):
        return {tuple(p): {'state': 'TX', 'reason': 'inside'} if p[0] > -100 else {'state': None, 'reason': 'outside_states'} for p in points}


def write(folder, name, rows):
    (folder / name).write_text('\n'.join(rows) + '\n')


class RIDBCorpsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = d = Path(self.tmp.name)
        write(d, 'Organizations_API_v1.csv', ['OrgID,OrgName', f'130,{AGENCY}', '131,USDA Forest Service'])
        write(d, 'OrgEntities_API_v1.csv', ['EntityID,EntityType,OrgID', *[f'{i},Campground,130' for i in (1, 2, 3, 4, 5, 6, 8, 9)], '7,Campground,131'])
        write(d, 'Campsites_API_v1.csv', ['CampsiteID,FacilityID,CampsiteType,TypeOfUse,CampsiteLongitude,CampsiteLatitude',
              '11,1,STANDARD,Overnight,0,0', '21,2,STANDARD,Overnight,-97.10,31.10', '22,2,STANDARD,Overnight,-97.11,31.10', '23,2,STANDARD,Overnight,-97.12,31.10',
              '31,3,STANDARD,Overnight,-97.1,31.1', '32,3,STANDARD,Overnight,-97.9,31.1',
              '41,4,PICNIC,Day,-97.1,31.1', '51,5,MANAGEMENT,Overnight,-97.1,31.1', '61,6,STANDARD,Overnight,-97.1,31.1',
              '71,7,STANDARD,Overnight,-97.1,31.1', '81,8,STANDARD,Overnight,-97.1,31.1', '91,9,STANDARD,Overnight,-97.1,31.1'])
        head = 'FacilityID,FacilityName,FacilityDescription,FacilityTypeDescription,FacilityUseFeeDescription,LastUpdatedDate,FacilityLongitude,FacilityLatitude,Enabled'
        self.facilities = [head,
              '1,OWN POINT,,Campground,,2026-01-01,-97,31,true', '2,SITES ONLY,,Campground,,2026-01-01,0,0,true',
              '3,SITES APART,,Campground,,2026-01-01,0,0,true', '4,DAY USE,,Campground,,2026-01-01,-97,31,true',
              '5,STAFF ONLY,,Campground,,2026-01-01,-97,31,true', '6,CLOSED,,Campground,,2026-01-01,-97,31,false',
              '7,FOREST,,Campground,,2026-01-01,-97,31,true', '8,Practice Test Facility,,Campground,,2026-01-01,-97,31,true',
              '9,AT SEA,,Campground,,2026-01-01,-120,31,true']
        write(d, 'Facilities_API_v1.csv', self.facilities)

    def build(self):
        return corps.build(self.dir, Boundaries(), '2026-12-31T00:00:00Z')

    def test_lists_only_enabled_corps_campgrounds_with_their_own_overnight_campsites(self):
        data = self.build()
        self.assertEqual(list(data['facilities']), ['1', '2'])
        self.assertEqual({r['facility_id']: r['reason'] for r in data['left_out']},
                         {'3': 'no_position', '8': 'test_record', '9': 'outside_states'})

    def test_a_missing_position_uses_one_real_campsite_and_says_so(self):
        rows = self.build()['facilities']
        self.assertEqual((rows['1']['coordinates'], rows['1']['position_from']), ([-97.0, 31.0], 'facility'))
        self.assertEqual((rows['2']['coordinates'], rows['2']['position_from']), ([-97.11, 31.1], 'campsite'))

    def test_missing_list_adds_nothing_and_damaged_list_stops(self):
        path = self.dir / 'list.json'
        self.assertEqual(corps.load(path), {})
        data = self.build()
        path.write_text(json.dumps(data))
        self.assertEqual(corps.load(path), data)
        for change in ({'version': 2}, {'agency': 'Other'}, {'facilities': {}}, {'facilities': {'1': {**data['facilities']['1'], 'state': ''}}},
                       {'facilities': {'2': data['facilities']['1']}}):
            with self.subTest(change=change):
                path.write_text(json.dumps({**data, **change}))
                with self.assertRaises(ValueError):
                    corps.load(path)

    def test_a_shrunken_export_keeps_the_saved_list(self):
        path = self.dir / 'list.json'
        data = self.build()
        data['facilities'] = {str(i): {**data['facilities']['1'], 'FacilityID': str(i)} for i in range(1, 11)}
        saved = json.dumps(data)
        path.write_text(saved)
        original = corps.StateBoundaries
        corps.StateBoundaries = Boundaries
        self.addCleanup(setattr, corps, 'StateBoundaries', original)
        with redirect_stderr(io.StringIO()):
            self.assertEqual(corps.main([str(self.dir), '--out', str(path)]), 1)
        self.assertEqual(path.read_text(), saved)
        path.unlink()
        with redirect_stdout(io.StringIO()):
            self.assertEqual(corps.main([str(self.dir), '--out', str(path)]), 0)
        self.assertEqual(set(corps.load(path)['facilities']), {'1', '2'})

    def test_state_file_gains_missing_campgrounds_once_and_marks_only_the_list(self):
        def saved(fid, **extra):
            return {'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [-97, 31]}, 'properties': {'id': f'ridb:{fid}', 'facility_id': str(fid), **extra}}
        collection = {'type': 'FeatureCollection', 'features': [saved(1), saved(7, managing_agency=AGENCY)]}
        data = self.build()
        self.assertEqual(add_listed(collection, 'TX', data), 1)
        self.assertEqual(add_listed(collection, 'TX', data), 0)
        rows = {f['properties']['id']: f['properties'] for f in collection['features']}
        self.assertEqual(list(rows), ['ridb:1', 'ridb:7', 'ridb:2'])
        self.assertEqual([p.get('managing_agency') for p in rows.values()], [AGENCY, None, AGENCY])
        self.assertIn('One campsite', rows['ridb:2']['field_provenance']['position'])
        # No fee is stated, so none is claimed.
        self.assertEqual((rows['ridb:2']['fee_status'], rows['ridb:2']['cost']), ('unknown', None))
        other = {'type': 'FeatureCollection', 'features': []}
        self.assertEqual(add_listed(other, 'OK', data), 0)
        self.assertEqual(add_listed(other, 'TX', {}), 0)
        self.assertEqual(other['features'], [])

    def test_site_details_cover_a_listed_campground_before_it_is_published(self):
        for name, head in (('PermittedEquipment_API_v1.csv', 'CampsiteID,MaxLength,EquipmentName'), ('CampsiteAttributes_API_v1.csv', 'AttributeID,AttributeName,AttributeValue,EntityID,EntityType')):
            write(self.dir, name, [head])
        d = self.dir
        (d / 'index.json').write_text(json.dumps({'sites': [{'id': 'ridb:1'}]}))
        (d / 'corps.json').write_text(json.dumps(self.build()))
        args = [str(d), '--index', str(d / 'index.json'), '--out', str(d / 'sites.json'), '--audit', '', '--corps', str(d / 'corps.json'), '--agencies', str(d / 'none.json')]
        for name in ('status', 'restrictions', 'lengths', 'notices'):
            args += [f'--{name}', '']
        with redirect_stdout(io.StringIO()):
            self.assertEqual(build_ridb_sites.main(args), 0)
        details = json.loads((d / 'sites.json').read_text())['facilities']
        self.assertEqual({k: v['t'] for k, v in details.items()}, {'1': 1, '2': 3})


if __name__ == '__main__':
    unittest.main()
