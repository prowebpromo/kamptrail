"""Nonvisitor rows in the Recreation.gov export (2.61.0). Fixture rows are copied from the public export of
2026-12-16: Rattin 232774 (site 63770 "4 Host"), Stevens Creek 234055 (10275020 "Scan and Pay"),
Lakeview 232154 (21288 "007"). Carried over from the superseded draft PR #248 and updated to Codex's decision:
a MANAGEMENT row with no host, payment or placeholder name and no management status is role unknown."""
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
        return sites.build(d, set(facilities)), sites.audit_rows(d, set(facilities))


def visitor(rec):
    return sum(c[0] for c in rec['v'] if not c[7] & 32)


def unknown(rec):
    return sum(c[0] for c in rec['v'] if c[7] & 32)


class NonvisitorRows(unittest.TestCase):
    def test_rattin_host_site_is_not_a_30_ft_visitor_site(self):
        rows = ['63767,232774,1,STANDARD NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,', '63768,232774,2,STANDARD NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,',
                '63769,232774,3,STANDARD NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,', '63770,232774,4 Host,MANAGEMENT,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,',
                '63771,232774,5,TENT ONLY NONELECTRIC,Overnight,AREA RATTIN CAMPGROUND,false,0,0,,']
        equipment = ['63767,20,RV', '63767,20,Trailer', '63768,20,RV', '63769,20,Trailer', '63770,30,RV', '63771,0,Tent']
        for order in (rows, rows[::-1]):
            out, audit = build(order, equipment)
            rattin = out['232774']
            self.assertEqual((visitor(rattin), unknown(rattin)), (3, 0))
            self.assertEqual(max(max(c[1]) for c in rattin['v']), 20)
            self.assertEqual([(r['campsite_id'], r['role'], r['reason']) for r in audit], [('63770', 'nonvisitor', 'name')])

    def test_payment_row_with_an_rv_length_is_withheld(self):
        rows = ['2001,234055,A001,STANDARD NONELECTRIC,Overnight,Loop A,false,0,0,,', '2002,234055,A002,STANDARD NONELECTRIC,Overnight,Loop A,false,0,0,,',
                '10275020,234055,Stevens Creek Campground Scan and Pay,MANAGEMENT,Overnight,Stevens Creek Scan and Pay,false,0,0,,']
        out, audit = build(rows, ['2001,35,RV', '2002,40,RV', '10275020,40,RV'])
        self.assertEqual((visitor(out['234055']), unknown(out['234055'])), (2, 0))
        self.assertEqual([r['campsite_id'] for r in audit], ['10275020'])

    def test_an_unnamed_management_row_is_role_unknown_never_visitor(self):
        rows = ['21288,232154,007,MANAGEMENT,Overnight,LAKE,false,0,0,,', '21289,232154,008,STANDARD ELECTRIC,Overnight,LAKE,false,0,0,,', '21290,232154,FCFS 12,MANAGEMENT,Overnight,LAKE,false,0,0,,']
        out, audit = build(rows, ['21288,40,RV', '21289,35,RV', '21290,45,Trailer'])
        self.assertEqual((visitor(out['232154']), unknown(out['232154'])), (1, 2))
        self.assertEqual(sorted((r['campsite_id'], r['role']) for r in audit), [('21288', 'unknown'), ('21290', 'unknown')])

    def test_a_word_alone_never_removes_a_site(self):
        keep = ['Host Loop 4', 'Hostel Flat', 'Ghost Camp 2', 'Fee Site 3', 'Payette 9', 'Hostess Rock']
        # Typed as an ordinary site, a host name is not enough. Typed MANAGEMENT, an ordinary name leaves the role unknown.
        rows = [f'{i},500,{name},STANDARD NONELECTRIC,Overnight,A,false,0,0,,' for i, name in enumerate(['Camp Host', 'Host Site', 'Scan and Pay'], 1)]
        rows += [f'{i},500,{name},MANAGEMENT,Overnight,A,false,0,0,,' for i, name in enumerate(keep, 10)]
        out, _ = build(rows, [f'{i},30,RV' for i in list(range(1, 4)) + list(range(10, 16))])
        self.assertEqual((visitor(out['500']), unknown(out['500'])), (3, 6))
        for name in ('4 Host', 'Camp Host', 'HOST', '001 - Host', 'Host Site', 'Assistant Host Site', 'Camp Hosts', 'B39 HOST', 'Scan and Pay Single',
                     'Scan & Pay Standard', 'ScanPay 3', 'Single S&P', 'Group Large, S&P', 'Pay Station', 'Fee Station', 'Self-Pay', 'Iron Ranger', 'XXX', 'XXX10'):
            self.assertTrue(sites.nonvisitor_name(name), name)
        for name in keep + ['007', 'A12', '', 'Pay Lake 3', 'Feeney 4', 'C17', 'Site #1', 'XXL 4', 'Max 3']:
            self.assertFalse(sites.nonvisitor_name(name), name)

    def test_a_facility_with_only_nonvisitor_rows_has_no_visitor_class(self):
        out, audit = build(['1,500,Camp Host,MANAGEMENT,Overnight,A,false,0,0,,'], ['1,40,RV'])
        self.assertEqual(out['500']['v'], [])
        self.assertEqual([(r['campsite_id'], r['role']) for r in audit], [('1', 'nonvisitor')])


if __name__ == '__main__':
    unittest.main()
