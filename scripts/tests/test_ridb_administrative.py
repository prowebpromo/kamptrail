"""Administrative rows in the Recreation.gov export. Fixture rows are copied from the public export of 2026-12-16:
Rattin 232774 (site 63770 "4 Host"), Stevens Creek 234055 (10275020 "Scan and Pay"), Lakeview 232154 (21288 "007")."""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_ridb_sites as sites  # noqa: E402

HEAD = 'CampsiteID,FacilityID,CampsiteName,CampsiteType,TypeOfUse,Loop,CampsiteAccessible,CampsiteLongitude,CampsiteLatitude,CreatedDate,LastUpdatedDate'


def build(campsites, equipment, facilities=('232774', '234055', '232154', '500')):
    with tempfile.TemporaryDirectory() as tmp:
        d = Path(tmp)
        (d / 'Campsites_API_v1.csv').write_text('\n'.join([HEAD, *campsites]) + '\n')
        (d / 'PermittedEquipment_API_v1.csv').write_text('\n'.join(['CampsiteID,MaxLength,EquipmentName', *equipment]) + '\n')
        (d / 'CampsiteAttributes_API_v1.csv').write_text('AttributeID,AttributeName,AttributeValue,EntityID,EntityType\n')
        (d / 'Facilities_API_v1.csv').write_text('FacilityID,FacilityUseFeeDescription,StayLimit,Reservable\n')
        return sites.build(d, set(facilities))


class AdministrativeRows(unittest.TestCase):
    def test_rattin_host_site_is_not_a_30_ft_visitor_site(self):
        rows = ['63767,232774,1,STANDARD NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,', '63768,232774,2,STANDARD NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,',
                '63769,232774,3,STANDARD NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,', '63770,232774,4 Host,MANAGEMENT,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,',
                '63771,232774,5,TENT ONLY NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,']
        equipment = ['63767,20,RV', '63767,20,Trailer', '63768,20,RV', '63769,20,Trailer', '63770,30,RV', '63771,0,Tent']
        for order in (rows, rows[::-1]):
            rattin = build(order, equipment)['232774']
            # Before: 5 sites, 4 RV sites, longest 30 ft, one 30 ft match. The host site set the maximum.
            self.assertEqual({key: rattin[key] for key in ('t', 'r', 'L', 'g')}, {'t': 4, 'r': 3, 'L': 20, 'g': [[20, 0, 3]]})
            # The raw row is kept, with its length, as evidence.
            self.assertEqual(rattin['ad'], [['63770', '4 Host', 30]])

    def test_payment_row_with_an_rv_length_is_withheld(self):
        rows = ['2001,234055,A001,STANDARD NONELECTRIC,Overnight,Loop A,false,0,0,,', '2002,234055,A002,STANDARD NONELECTRIC,Overnight,Loop A,false,0,0,,',
                '10275020,234055,Stevens Creek Campground Scan and Pay,MANAGEMENT,Overnight,Stevens Creek Scan and Pay,false,0,0,,']
        stevens = build(rows, ['2001,35,RV', '2002,40,RV', '10275020,40,RV'])['234055']
        self.assertEqual((stevens['t'], stevens['r'], stevens['L'], stevens['g']), (2, 2, 40, [[35, 0, 1], [40, 0, 1]]))
        self.assertEqual(stevens['ad'], [['10275020', 'Stevens Creek Campground Scan and Pay', 40]])

    def test_a_first_come_site_typed_management_stays_visitor_inventory(self):
        # Lakeview: the export types 22 of 69 ordinary numbered sites MANAGEMENT. They are campsites.
        rows = ['21288,232154,007,MANAGEMENT,Overnight,LAKE,false,0,0,,', '21289,232154,008,STANDARD ELECTRIC,Overnight,LAKE,false,0,0,,', '21290,232154,FCFS 12,MANAGEMENT,Overnight,LAKE,false,0,0,,']
        lakeview = build(rows, ['21288,40,RV', '21289,35,RV', '21290,45,Trailer'])['232154']
        self.assertEqual((lakeview['t'], lakeview['r'], lakeview['L']), (3, 3, 45))
        self.assertNotIn('ad', lakeview)

    def test_a_word_alone_never_removes_a_site(self):
        keep = ['Host Loop 4', 'Hostel Flat', 'Ghost Camp 2', 'Fee Site 3', 'Payette 9', 'Hostess Rock']
        # Typed as an ordinary site, a host name is not enough. Typed MANAGEMENT, an ordinary name is not enough.
        rows = [f'{i},500,{name},STANDARD NONELECTRIC,Overnight,A,false,0,0,,' for i, name in enumerate(['Camp Host', 'Host Site', 'Scan and Pay'], 1)]
        rows += [f'{i},500,{name},MANAGEMENT,Overnight,A,false,0,0,,' for i, name in enumerate(keep, 10)]
        result = build(rows, [f'{i},30,RV' for i in list(range(1, 4)) + list(range(10, 16))])['500']
        self.assertEqual((result['t'], result['r']), (9, 9), result)
        self.assertNotIn('ad', result)
        for name in ('4 Host', 'Camp Host', 'HOST', '001 - Host', 'Host Site', 'Assistant Host Site', 'Camp Hosts', 'Scan and Pay Single', 'Scan & Pay Standard', 'Pay Station', 'Fee Station', 'Self-Pay', 'Iron Ranger'):
            self.assertTrue(sites.administrative({'CampsiteType': 'management', 'CampsiteName': name}), name)
        for name in keep + ['007', 'A12', '', 'Pay Lake 3', 'Feeney 4']:
            self.assertFalse(sites.administrative({'CampsiteType': 'MANAGEMENT', 'CampsiteName': name}), name)

    def test_a_facility_with_only_administrative_rows_reports_no_visitor_sites(self):
        result = build(['1,500,Camp Host,MANAGEMENT,Overnight,A,false,0,0,,'], ['1,40,RV'])['500']
        self.assertEqual((result['t'], result['r'], result['L'], result.get('g')), (0, 0, 0, None))
        self.assertEqual(result['ad'], [['1', 'Camp Host', 40]])


if __name__ == '__main__':
    unittest.main()
