import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_usfs_recreation as usfs


class OpenStatusTest(unittest.TestCase):
    BAN = 'DAY USE ONLY -- NO CAMPING -- Due to hazard trees 2 sites along the Entiat River.'

    def status(self, status, description):
        return usfs.agency_open_status({'openstatus': status, 'recareadescription': description})

    def test_a_description_that_opens_with_a_camping_ban_fills_a_blank_status(self):
        for blank in (None, '', 'none', 'None'):
            self.assertEqual(self.status(blank, self.BAN), 'temporarily closed')

    def test_a_stated_status_and_other_wording_are_kept(self):
        self.assertEqual(self.status('Open', self.BAN), 'open')
        self.assertEqual(self.status('closed', self.BAN), 'closed')
        self.assertEqual(self.status('none', 'The picnic area is day use only. No camping there.'), 'none')
        self.assertIsNone(self.status(None, None))


if __name__ == '__main__':
    unittest.main()
