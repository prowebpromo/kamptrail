"""2.62.1: campsite API lengths narrow the export, and road limits stay apart from campsite fit (Codex, 2026-12-17)."""
import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_ridb_sites  # noqa: E402
import fetch_ridb_facility_notices  # noqa: E402
import fetch_ridb_site_lengths  # noqa: E402
from test_ridb_suitability import NOW, Export  # noqa: E402


def lengths(rows, when='2026-12-17T00:00:00+00:00'):
    return {'version': 1, 'facilities': {'100': {'retrieved_at': when, 'url': 'u', 'sites': rows}}}


class LengthCrossCheck(unittest.TestCase):
    def setUp(self):
        # Watchman's pattern: the export gives a 37 ft vehicle limit and a 37 ft fifth wheel. The campsite API says 25 ft.
        self.export = Export([('1', 'B015', 'STANDARD ELECTRIC'), ('2', 'B016', 'STANDARD ELECTRIC')],
                             equipment=[('1', 'Fifth Wheel', 37), ('2', 'Fifth Wheel', 40)],
                             attributes=[('1', 'Max Vehicle Length', '37'), ('1', 'Driveway Length', '37'), ('2', 'Max Vehicle Length', '40')])

    def tearDown(self):
        self.export.close()

    def build(self, cache):
        conflicts = []
        rec = build_ridb_sites.build(self.export.dir, {'100'}, now=NOW, lengths=cache, conflicts=conflicts)['100']
        return rec, conflicts

    def test_the_stricter_vehicle_limit_is_kept_and_the_disagreement_is_reported(self):
        rec, conflicts = self.build(lengths({'1': [25, 0, [-1, -1, 37, -1, -1, -1, -1]], '2': [40, 0, [-1, -1, 40, -1, -1, -1, -1]]}))
        vehicles = sorted(c[2] for c in rec['v'])
        self.assertEqual(vehicles, [25, 40])
        self.assertEqual([c['campsite_id'] for c in conflicts], ['1'])
        self.assertEqual(conflicts[0]['export']['vehicle_ft'], 37)
        self.assertEqual(conflicts[0]['api']['vehicle_ft'], 25)

    def test_the_api_never_raises_a_length_or_names_new_equipment(self):
        rec, conflicts = self.build(lengths({'1': [60, 60, [60, 60, 60, 60, 60, 60, 60]], '2': [99, 0, [-1, -1, 99, -1, -1, -1, -1]]}))
        for cls in rec['v']:
            self.assertEqual(cls[1][0], -1, 'RV was not named in the export')
            self.assertIn(cls[1][2], (37, 40))
        self.assertEqual(conflicts, [])

    def test_equipment_the_api_does_not_name_becomes_unknown_not_a_fit(self):
        rec, _ = self.build(lengths({'1': [37, 37, [-1, -1, -1, -1, -1, -1, -1]]}))
        site1 = [c for c in rec['v'] if c[2] == 37][0]
        self.assertEqual(site1[1][2], 0)

    def test_stale_or_malformed_caches_change_nothing(self):
        before, _ = self.build(None)
        for cache in (lengths({'1': [25, 0, [-1, -1, 37, -1, -1, -1, -1]]}, when='2026-01-01T00:00:00+00:00'), {'version': 2}, {'version': 1, 'facilities': {'100': {'retrieved_at': 'x'}}}):
            self.assertEqual(self.build(cache)[0]['v'], before['v'])

    def test_the_fetcher_keeps_only_complete_lists_of_overnight_rv_sites(self):
        payload = {'campsites': [
            {'campsite_id': '1', 'facility_id': '100', 'type_of_use': 'Overnight', 'permitted_equipment': [{'equipment_name': 'Fifth Wheel', 'max_length': 37}],
             'attributes': [{'attribute_name': 'Max Vehicle Length', 'attribute_value': '25'}]},
            {'campsite_id': '2', 'facility_id': '100', 'type_of_use': 'Overnight', 'permitted_equipment': [{'equipment_name': 'Tent', 'max_length': 0}], 'attributes': []}]}
        self.assertEqual(fetch_ridb_site_lengths.parse('100', payload, {'1', '2'}), {'1': [25, 0, [-1, -1, 37, -1, -1, -1, -1]]})
        self.assertIsNone(fetch_ridb_site_lengths.parse('100', payload, {'1', '2', '3'}), 'a list missing an exported site is not stored')


class RoadScope(unittest.TestCase):
    ZION = ("Tent-only (F-Loop), non-electric sites (C & D Loop) do not permit vehicles 19 feet and over or in combined length. "
            "Vehicles exceeding 35'-9\" in length, 7'-10\" in width, 11'-4\" in height, or 50,000 lbs. will not be allowed to travel through the park on the Zion Mt. Carmel Highway.")

    def test_a_highway_limit_is_a_road_restriction_and_a_loop_limit_stays_a_campground_caveat(self):
        s = build_ridb_sites.restriction_scopes(self.ZION)
        self.assertEqual(len(s['road']), 1)
        self.assertIn('Zion Mt. Carmel Highway', s['road'][0])
        self.assertEqual(len(s['campground']), 1)
        self.assertIn('C & D Loop', s['campground'][0])

    def test_comparable_wording_elsewhere(self):
        scopes = build_ridb_sites.restriction_scopes
        self.assertEqual(len(scopes("Note: Vehicles over 22' will not be allowed up Highway 198 through Sequoia National Park.")['road']), 1)
        self.assertEqual(len(scopes("Vehicles over 22 feet should use the Kings Canyon National Park Entrance.")['road']), 1)
        # A sentence about sites beside a highway name keeps the campground caveat (Barry's Landing).
        s = scopes("Campgrounds are 27 miles north of Lovell, WY on HWY 37 - 14 RV sites - Most RV sites are small for a 28 ft RV or smaller")
        self.assertEqual((s['road'], len(s['campground'])), ([], 1))
        # Directions with a highway and no limit are not a restriction.
        self.assertEqual(scopes("Take Highway 101 North for 12 miles, then turn left.")['road'], [])

    def test_a_road_limit_alone_gives_a_quoted_approach_restriction_and_no_fit_caveat(self):
        export = Export([('1', 'A001', 'STANDARD NONELECTRIC')], equipment=[('1', 'Fifth Wheel', 40)], attributes=[('1', 'Max Vehicle Length', '40')])
        try:
            notices = {'version': 1, 'facilities': {'100': {'retrieved_at': '2026-12-17T00:00:00+00:00', 'notices': [
                "Beginning June 7, 2026, vehicles exceeding 35'9\" long, 11'4\" tall, and 7'10\" wide will not be allowed to travel through the park on the Zion Mt Carmel Highway."]}}}
            rec = build_ridb_sites.build(export.dir, {'100'}, now=NOW, notices=notices)['100']
            self.assertNotIn('lim', rec)
            self.assertEqual(rec['ar'][0][1], 'Recreation.gov campground notice')
            self.assertIn("35'9\"", rec['ar'][0][0])
            # Without the notice there is no approach restriction.
            self.assertNotIn('ar', build_ridb_sites.build(export.dir, {'100'}, now=NOW)['100'])
        finally:
            export.close()

    def test_the_notice_fetcher_keeps_only_size_limit_sentences(self):
        payload = {'campground': {'notices': [
            {'notice_text': '<p><strong>Photo ID:</strong> Bring a photo ID.</p>', 'active': True},
            {'notice_text': "<p>There are limits. Beginning June 7, 2026, vehicles exceeding 35'9\" long will not be allowed on the Zion Mt Carmel Highway.</p>", 'active': True},
            {'notice_text': '<p>Trailers over 30 feet cannot turn around.</p>', 'active': False}]}}
        self.assertEqual(fetch_ridb_facility_notices.size_sentences(payload), ["Beginning June 7, 2026, vehicles exceeding 35'9\" long will not be allowed on the Zion Mt Carmel Highway."])


if __name__ == '__main__':
    unittest.main()
