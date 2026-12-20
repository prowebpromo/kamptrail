"""2.61.0: per-site evidence classes for the shared suitability engine. Written before the builder change.

A class is [count, [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van], vehicle_ft,
driveway_ft, electric, water, sewer, flags], grouped from identical visitor sites. See tests/suitability.test.js.
"""
import datetime as dt
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_ridb_sites  # noqa: E402

HEAD = 'CampsiteID,FacilityID,CampsiteName,CampsiteType,TypeOfUse,Loop,CampsiteAccessible,CampsiteLongitude,CampsiteLatitude,CreatedDate,LastUpdatedDate'
NOW = dt.datetime(2026, 12, 16, tzinfo=dt.timezone.utc)


def write(folder, name, rows):
    (folder / name).write_text('\n'.join(rows) + '\n')


class Export:
    """A tiny export: rows of (campsite id, name, type), equipment rows and attributes, all for facility 100."""

    def __init__(self, sites, equipment=(), attributes=(), facility_text=''):
        self.tmp = tempfile.TemporaryDirectory()
        d = self.dir = Path(self.tmp.name)
        write(d, 'Campsites_API_v1.csv', [HEAD] + [f'{cid},100,{name},{kind},Overnight,A,false,0,0,,' for cid, name, kind in sites])
        write(d, 'PermittedEquipment_API_v1.csv', ['CampsiteID,MaxLength,EquipmentName'] + [f'{cid},{length},{name}' for cid, name, length in equipment])
        write(d, 'CampsiteAttributes_API_v1.csv', ['AttributeID,AttributeName,AttributeValue,EntityID,EntityType'] +
              [f'{i},{name},{value},{cid},Campsite' for i, (cid, name, value) in enumerate(attributes)])
        write(d, 'Facilities_API_v1.csv', ['FacilityID,FacilityUseFeeDescription,StayLimit,Reservable,FacilityDescription,FacilityDirections',
                                           f'100,,,false,"{facility_text}",'])

    def build(self, status=None, restrictions=None):
        return build_ridb_sites.build(self.dir, {'100'}, status=status, restrictions=restrictions, now=NOW)['100']

    def close(self):
        self.tmp.cleanup()


def cache(rows, when='2026-12-10T00:00:00+00:00'):
    return {'version': 1, 'facilities': {'100': {'retrieved_at': when, 'url': 'u', 'sites': rows}}}


EQ = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van']


def eq(**kw):
    return [kw.get(k, -1) for k in EQ]


class SuitabilityEvidenceTests(unittest.TestCase):
    def run_export(self, *args, status=None, restrictions=None, **kw):
        export = Export(*args, **kw)
        try:
            return export.build(status=status, restrictions=restrictions)
        finally:
            export.close()

    def test_each_equipment_type_keeps_its_own_limit(self):
        f = self.run_export([('1', '001', 'STANDARD NONELECTRIC')],
                            [('1', 'Trailer', '40'), ('1', 'FIFTH WHEEL', '30'), ('1', 'Tent', '40'), ('1', 'PICKUP CAMPER', '0')])
        self.assertEqual(f['v'], [[1, eq(trailer=40, fifth_wheel=30, truck_camper=0), 0, 0, -1, 0, 0, 0]])

    def test_vehicle_and_driveway_lengths_stay_apart(self):
        f = self.run_export([('5', '005', 'STANDARD ELECTRIC'), ('6', '006', 'STANDARD ELECTRIC')],
                            [('5', 'RV', '40'), ('5', 'Trailer', '40'), ('6', 'RV', '40'), ('6', 'Trailer', '40')],
                            [('5', 'Max Vehicle Length', '40'), ('5', 'Driveway Length', '35'), ('6', 'Max Vehicle Length', '40'), ('6', 'Driveway Length', '40')])
        # Elk Creek: typed STANDARD ELECTRIC with no hookup attribute is electric with unknown amperage.
        self.assertEqual(f['v'], [[1, eq(rv=40, trailer=40), 40, 35, 1, 0, 0, 0], [1, eq(rv=40, trailer=40), 40, 40, 1, 0, 0, 0]])

    def test_hookups_need_explicit_positive_values(self):
        sites = [(str(i), f'{i:03}', 'STANDARD') for i in range(1, 10)]
        rv = [(str(i), 'RV', '30') for i in range(1, 10)]
        attrs = [('1', 'Electricity Hookup', '0'), ('2', 'Full Hookup', 'False'), ('3', 'Full Hookup', '0'), ('4', 'Full Hookup', 'None'),
                 ('5', 'Full Hookup', '50'), ('6', 'Electricity Hookup', '20/30/50'), ('7', 'Water Hookup', 'No'), ('8', 'Electricity Hookup', 'N/A'),
                 ('9', 'Water Hookup', 'Yes'), ('9', 'Sewer Hookup', 'Sewer Hookup')]
        f = self.run_export(sites, rv, attrs)
        by = {tuple(c[4:7]): c[0] for c in f['v']}
        # 1 to 4 and 8 prove nothing. 5: full hookup at 50 A. 6: electric only. 7: explicit no water. 9: water and sewer.
        self.assertEqual(by, {(0, 0, 0): 5, (50, 1, 1): 1, (50, 0, 0): 1, (0, -1, 0): 1, (0, 1, 1): 1})

    def test_amperage_needs_recognized_syntax_and_value(self):
        # WO-08 M8: voltage, unfamiliar numbers and out-of-list values prove nothing. The Full Hookup label is
        # electric, water and sewer with unknown amperage. A contradiction stays a conflict.
        cases = [('Electricity Hookup', '110 volts'), ('Full Hookup', '110 volts'), ('Full Hookup', '2 pedestals'),
                 ('Electricity Hookup', '40'), ('Electricity Hookup', '50 amp 110 volt'), ('Full Hookup', 'Full Hookup'),
                 ('Full Hookup', '30 amp'), ('Electricity Hookup', '30A/50A'), ('Electricity Hookup', '15 amps')]
        sites = [(str(i), f'{i:03}', 'STANDARD') for i in range(1, len(cases) + 2)]
        rv = [(str(i), 'RV', '30') for i in range(1, len(cases) + 2)]
        attrs = [(str(i), name, value) for i, (name, value) in enumerate(cases, 1)]
        n = len(cases) + 1
        attrs += [(str(n), 'Electricity Hookup', '50'), (str(n), 'Electricity Hookup', 'No')]
        f = self.run_export(sites, rv, attrs)
        got = sorted(tuple(c[4:7]) + (c[0],) for c in f['v'])
        self.assertEqual(got, sorted([(0, 0, 0, 5), (1, 1, 1, 1), (30, 1, 1, 1), (50, 0, 0, 1), (15, 0, 0, 1), (-2, 0, 0, 1)]))

    def test_amps_parser_accepts_only_listed_amperages(self):
        for value, want in [('50', 50), ('30 amp', 30), ('20/30/50', 50), ('100', 100), ('110', None), ('110 volts', None),
                            ('200', None), ('30/40', None), ('0', None), ('Full Hookup', None), ('', None), (None, None)]:
            self.assertEqual(build_ridb_sites.amps(value), want, value)

    def test_site_type_and_attribute_that_disagree_conflict(self):
        f = self.run_export([('1', '001', 'STANDARD NONELECTRIC'), ('2', '002', 'STANDARD NONELECTRIC'), ('3', '003', 'RV ELECTRIC')],
                            [('1', 'RV', '30'), ('2', 'RV', '30'), ('3', 'RV', '30')],
                            [('1', 'Electricity Hookup', '50'), ('3', 'Electricity Hookup', '30')])
        self.assertEqual(sorted(c[4] for c in f['v']), [-2, -1, 30])

    def test_management_rows_leave_visitor_inventory(self):
        sites = [('1', 'B39 HOST', 'MANAGEMENT'), ('2', 'ScanPay 3', 'MANAGEMENT'), ('3', 'XXX1', 'MANAGEMENT'), ('4', 'Single S&P', 'MANAGEMENT'),
                 ('5', 'C17', 'MANAGEMENT'), ('6', 'Site #1', 'MANAGEMENT'), ('7', '042', 'MANAGEMENT'), ('8', '010', 'STANDARD NONELECTRIC')]
        equipment = [(str(i), 'RV', '40') for i in range(1, 9)]
        status = cache({'5': ['MANAGEMENT', 'Not Reservable Management', 'Site-Specific', 'C17'],
                        '6': ['MANAGEMENT', 'Not Reservable', 'Site-Specific', 'Site #1'],
                        '7': ['MANAGEMENT', 'Not Available', 'Site-Specific', '042']})
        f = self.run_export(sites, equipment, status=status)
        # Named host, payment and placeholder rows and the cached management row are not sites.
        # Site #1 and 042 are role unknown. The first-come visitor site counts.
        self.assertEqual(sorted((c[0], c[7]) for c in f['v']), [(1, 0), (2, 32)])
        export = Export(sites, equipment)
        try:
            audit = build_ridb_sites.audit_rows(export.dir, {'100'}, status=status, now=NOW)
        finally:
            export.close()
        self.assertEqual(sorted((r['campsite_id'], r['role']) for r in audit), [
            ('1', 'nonvisitor'), ('2', 'nonvisitor'), ('3', 'nonvisitor'), ('4', 'nonvisitor'), ('5', 'nonvisitor'), ('6', 'unknown'), ('7', 'unknown')])

    def test_status_cache_is_matched_on_facility_site_and_type_and_expires(self):
        sites = [('5', 'C17', 'MANAGEMENT'), ('8', '010', 'STANDARD')]
        equipment = [('5', 'RV', '40'), ('8', 'RV', '40')]
        stale = cache({'5': ['MANAGEMENT', 'Not Reservable Management', 'Site-Specific', 'C17']}, when='2026-06-01T00:00:00+00:00')
        self.assertEqual(sorted((c[0], c[7]) for c in self.run_export(sites, equipment, status=stale)['v']), [(1, 0), (1, 32)])
        # A cached row for a site the export types differently is not used for it.
        moved = cache({'8': ['MANAGEMENT', 'Not Reservable Management', 'Site-Specific', '010']})
        self.assertEqual(sorted((c[0], c[7]) for c in self.run_export(sites, equipment, status=moved)['v']), [(1, 0), (1, 32)])
        other = {'version': 1, 'facilities': {'999': cache({'5': ['MANAGEMENT', 'Not Reservable Management', '', '']})['facilities']['100']}}
        self.assertEqual(sorted((c[0], c[7]) for c in self.run_export(sites, equipment, status=other)['v']), [(1, 0), (1, 32)])

    def test_access_scope_and_zero_lengths(self):
        sites = [('1', '001', 'TENT ONLY NONELECTRIC'), ('2', '002', 'WALK TO'), ('3', '003', 'BOAT IN'), ('4', '004', 'HIKE TO'),
                 ('5', '005', 'GROUP STANDARD NONELECTRIC'), ('6', '006', 'STANDARD NONELECTRIC')]
        equipment = [(str(i), 'RV', '40') for i in range(1, 6)] + [('6', 'FIFTH WHEEL', '0')]
        f = self.run_export(sites, equipment)
        self.assertEqual(sorted(c[7] for c in f['v']), [0, 1, 2, 4, 8, 16])
        self.assertIn([1, eq(fifth_wheel=0), 0, 0, -1, 0, 0, 0], f['v'])

    def test_sites_with_no_rv_equipment_are_not_rv_inventory(self):
        f = self.run_export([('1', '001', 'STANDARD NONELECTRIC'), ('2', '002', 'STANDARD NONELECTRIC')], [('1', 'Tent', '40'), ('2', 'CAR', '20')])
        self.assertEqual(f['v'], [])

    def test_reviewed_restrictions_attach_and_unreviewed_text_only_warns(self):
        restrictions = {'version': 1, 'facilities': {'100': {'cap_ft': 30, 'combined': True, 'kind': 'length_cap',
                                                            'quote': 'Max RV length 30 ft including tow vehicle', 'url': 'https://example.test', 'recorded_on': '2026-12-16', 'recorded_by': 'Codex'}}}
        f = self.run_export([('1', '001', 'STANDARD')], [('1', 'RV', '40')], restrictions=restrictions)
        self.assertEqual(f['lim'], {'cap': 30, 'combined': 1})
        warn = self.run_export([('1', '001', 'STANDARD')], [('1', 'RV', '40')], facility_text='Trailers over 26 feet will have difficulty turning around.')
        self.assertEqual(warn['lim'], {'warn': 1})
        plain = self.run_export([('1', '001', 'STANDARD')], [('1', 'RV', '40')], facility_text='Fishing nearby.')
        self.assertNotIn('lim', plain)

    def test_old_fields_stay_for_one_release(self):
        f = self.run_export([('1', '001', 'STANDARD ELECTRIC'), ('2', 'HOST', 'MANAGEMENT')], [('1', 'RV', '40'), ('2', 'RV', '40')],
                            [('1', 'Electricity Hookup', '50')])
        self.assertEqual((f["t"], f["r"], f["L"], f["g"]), (2, 2, 40, [[40, 0, 1], [40, 1, 1]]))

    def test_generation_binds_the_evidence_and_is_stable(self):
        a = build_ridb_sites.generation({'100': {'v': [[1, eq(rv=40), 0, 0, 0, 0, 0, 0]]}})
        b = build_ridb_sites.generation({'100': {'v': [[1, eq(rv=40), 0, 0, 0, 0, 0, 0]], 't': 9}})
        c = build_ridb_sites.generation({'100': {'v': [[1, eq(rv=41), 0, 0, 0, 0, 0, 0]]}})
        self.assertEqual(a, b)
        self.assertNotEqual(a, c)
        self.assertRegex(a, r'^[0-9a-f]{16}$')


if __name__ == '__main__':
    unittest.main()
