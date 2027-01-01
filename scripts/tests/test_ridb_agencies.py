import io
import json
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_ridb_agencies as agencies  # noqa: E402
from fetch_recreation_gov_data import add_listed  # noqa: E402

FOREST, PARK, CORPS = 'USDA Forest Service', 'National Park Service', 'US Army Corps of Engineers'
HEAD = 'FacilityID,FacilityName,FacilityDescription,FacilityTypeDescription,FacilityUseFeeDescription,LastUpdatedDate,FacilityLongitude,FacilityLatitude,Enabled'


class Boundaries:
    """Everything east of -100 is in Texas. Anything else is outside the 50 states."""
    def classify_many(self, points):
        return {tuple(p): {'state': 'TX', 'reason': 'inside'} if p[0] > -100 else {'state': None, 'reason': 'outside_states'} for p in points}


def review(name, lng=-97, lat=31, agency=FOREST):
    return {'name': name, 'agency': agency, 'coordinates': [lng, lat]}


class RIDBAgencyTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.write('Campsites_API_v1.csv', ['CampsiteID,FacilityID,CampsiteType,TypeOfUse,CampsiteLongitude,CampsiteLatitude',
                   *[f'{i}1,{i},STANDARD,Overnight,-97.1,31.1' for i in (1, 2, 4, 5, 6, 9)], '31,3,STANDARD,Day,-97,31', '71,7,MANAGEMENT,Overnight,-97,31'])
        self.facilities(['1,Pine  Lake,,Campground,$20 per night,2026-01-01,-97,31,true', '2,SITES ONLY,,Campground,,2026-01-01,0,0,true',
                         '3,DAY USE,,Campground,,2026-01-01,-97,31,true', '4,CLOSED,,Campground,,2026-01-01,-97,31,false',
                         '5,New Name,,Campground,,2026-01-01,-97,31,true', '6,MOVED,,Campground,,2026-01-01,-97,31.5,true',
                         '7,STAFF,,Campground,,2026-01-01,-97,31,true', '9,NOT REVIEWED,,Campground,,2026-01-01,-97,31,true'])
        self.reviews = {'1': review('PINE LAKE'), '2': review('Sites Only', -97.1, 31.1, PARK), '3': review('Day Use'), '4': review('Closed'),
                        '5': review('Old Name'), '6': review('Moved'), '7': review('Staff'), '8': review('Gone')}

    def write(self, name, rows):
        (self.dir / name).write_text('\n'.join(rows) + '\n')

    def facilities(self, rows):
        self.write('Facilities_API_v1.csv', [HEAD, *rows])

    def build(self, before=()):
        return agencies.build(self.dir, self.reviews, before, Boundaries(), '2027-01-01T00:00:00Z')

    def test_only_reviewed_open_campgrounds_that_still_match_their_review_are_listed(self):
        data = self.build()
        self.assertEqual({k: (r['agency'], r['position_from']) for k, r in data['facilities'].items()}, {'1': (FOREST, 'facility'), '2': (PARK, 'campsite')})
        self.assertEqual({r['facility_id']: r['reason'] for r in data['left_out']},
                         {'3': 'not_an_open_campground', '4': 'not_an_open_campground', '5': 'changed_since_review', '6': 'changed_since_review',
                          '7': 'not_an_open_campground', '8': 'not_in_export'})

    def test_a_listed_campground_stays_after_a_new_name_or_point(self):
        self.assertEqual(list(self.build({'5', '6'})['facilities']), ['1', '2', '5', '6'])

    def test_a_point_outside_the_states_is_left_out(self):
        self.facilities(['1,PINE LAKE,,Campground,,2026-01-01,-120,31,true'])
        self.reviews = {'1': review('Pine Lake', -120)}
        self.assertEqual(self.build()['left_out'], [{'facility_id': '1', 'name': 'Pine Lake', 'reason': 'outside_states'}])

    def test_missing_list_adds_nothing_and_damaged_files_stop(self):
        path = self.dir / 'list.json'
        self.assertEqual(agencies.load(path), {})
        data = self.build()
        path.write_text(json.dumps(data))
        self.assertEqual(agencies.load(path), data)
        row = data['facilities']['1']
        for change in ({'version': 2}, {'facilities': {}}, {'facilities': {'1': {**row, 'agency': ''}}}, {'facilities': {'1': {**row, 'state': ''}}}, {'facilities': {'2': row}}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                path.write_text(json.dumps({**data, **change}))
                agencies.load(path)
        for add in ({}, {'x': review('A')}, {'1': {'name': 'A', 'agency': FOREST}}):
            with self.subTest(add=add), self.assertRaises(ValueError):
                path.write_text(json.dumps({'version': 1, 'add': add}))
                agencies.load_reviews(path)

    def test_a_shrunken_export_keeps_the_saved_list(self):
        path, reviews = self.dir / 'list.json', self.dir / 'reviews.json'
        reviews.write_text(json.dumps({'version': 1, 'add': self.reviews}))
        data = self.build()
        data['facilities'] = {str(i): {**data['facilities']['1'], 'FacilityID': str(i)} for i in range(11, 21)}
        saved = json.dumps(data)
        path.write_text(saved)
        original = agencies.StateBoundaries
        agencies.StateBoundaries = Boundaries
        self.addCleanup(setattr, agencies, 'StateBoundaries', original)
        args = [str(self.dir), '--reviews', str(reviews), '--out', str(path)]
        with redirect_stderr(io.StringIO()):
            self.assertEqual(agencies.main(args), 1)
        self.assertEqual(path.read_text(), saved)
        path.unlink()
        with redirect_stdout(io.StringIO()):
            self.assertEqual(agencies.main(args), 0)
        self.assertEqual(set(agencies.load(path)['facilities']), {'1', '2'})

    def test_both_lists_fill_a_state_file_and_each_campground_carries_its_own_agency(self):
        corps = {'agency': CORPS, 'retrieved_at': '2027-01-01T00:00:00Z', 'facilities': {'50': {
            'FacilityID': '50', 'FacilityName': 'COVE', 'FacilityTypeDescription': 'Campground', 'state': 'TX', 'coordinates': [-97, 32], 'position_from': 'facility'}}}
        collection = {'type': 'FeatureCollection', 'features': []}
        self.assertEqual(add_listed(collection, 'TX', corps, self.build()), 3)
        self.assertEqual(add_listed(collection, 'TX', corps, self.build()), 0)
        rows = {f['properties']['id']: f['properties'] for f in collection['features']}
        self.assertEqual({k: p['managing_agency'] for k, p in rows.items()}, {'ridb:50': CORPS, 'ridb:1': FOREST, 'ridb:2': PARK})
        self.assertEqual((rows['ridb:1']['cost'], rows['ridb:1']['fee_status'], rows['ridb:2']['fee_status']), (20, 'paid', 'unknown'))
        self.assertIn('One campsite', rows['ridb:2']['field_provenance']['position'])
        # A missing list does not stop the other.
        other = {'type': 'FeatureCollection', 'features': []}
        self.assertEqual(add_listed(other, 'TX', {}, self.build()), 2)


if __name__ == '__main__':
    unittest.main()
