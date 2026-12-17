"""Build-time Recreation.gov campsite status cache: provenance and safeguards (2.61.0, Codex review 2026-12-17).

Each stored facility carries the time its own response arrived, labelled "response". Entries written before this
change carry the run's start time, labelled "run_start", because no per-facility time was recorded then.
"""
import csv
import datetime as dt
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import fetch_ridb_site_status as status  # noqa: E402

START = dt.datetime(2026, 12, 17, 12, 0, 0, tzinfo=dt.timezone.utc)


class Clock:
    """A clock that moves forward a fixed step every time it is read."""
    def __init__(self, start=START, step=dt.timedelta(seconds=7)):
        self.now, self.step = start, step

    def __call__(self):
        self.now += self.step
        return self.now


def payload(fid, sites):
    return {'campsites': [{'facility_id': fid, 'campsite_id': cid, 'campsite_type': kind, 'campsite_status': state,
                           'campsite_reserve_type': 'Site-Specific', 'campsite_name': name} for cid, kind, state, name in sites]}


class StatusCacheTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.source, self.index, self.out = root / 'export', root / 'index.json', root / 'status.json'
        self.source.mkdir()
        with open(self.source / 'Campsites_API_v1.csv', 'w', newline='') as handle:
            writer = csv.writer(handle)
            writer.writerow(['CampsiteID', 'FacilityID', 'CampsiteType', 'TypeOfUse'])
            for fid in ('101', '102', '103'):
                writer.writerow([f'{fid}1', fid, 'STANDARD NONELECTRIC', 'Overnight'])
                writer.writerow([f'{fid}2', fid, 'MANAGEMENT', 'Overnight'])
        self.index.write_text(json.dumps({'sites': [{'id': 'ridb:101'}, {'id': 'ridb:102'}, {'id': 'x', 'legacy_ids': ['ridb:103']}]}))
        self.responses = {fid: payload(fid, [(f'{fid}1', 'STANDARD NONELECTRIC', 'Open', 'A1'), (f'{fid}2', 'MANAGEMENT', 'Not Reservable Management', 'Host')])
                          for fid in ('101', '102', '103')}

    def tearDown(self):
        self.temp.cleanup()

    def fetcher(self, fid):
        answer = self.responses[fid]
        if isinstance(answer, Exception):
            raise answer
        return answer

    def run_cache(self, clock=None, **kw):
        return status.run(self.source, self.index, self.out, delay=0, max_age_days=90, fetcher=self.fetcher, now=START,
                          sleep=lambda s: None, clock=clock or Clock(), **kw)

    def entries(self):
        return json.loads(self.out.read_text())['facilities']

    def test_each_facility_records_when_its_own_response_arrived(self):
        clock = Clock()
        counts = self.run_cache(clock=clock)
        self.assertEqual(counts['stored'], 3)
        saved = self.entries()
        times = [dt.datetime.fromisoformat(saved[f]['retrieved_at']) for f in ('101', '102', '103')]
        self.assertTrue(all(t > START for t in times))
        self.assertEqual(len(set(times)), 3)
        self.assertEqual(times, sorted(times))
        self.assertTrue(all(saved[f]['retrieved_at_basis'] == 'response' for f in saved))
        self.assertEqual(saved['101']['sites'], {'1012': ['MANAGEMENT', 'Not Reservable Management', 'Site-Specific', 'Host']})

    def test_entries_from_earlier_runs_keep_their_run_start_time_with_that_label(self):
        old = START - dt.timedelta(days=3)
        self.out.write_text(json.dumps({'version': 1, 'source': 's', 'facilities': {
            '101': {'retrieved_at': old.isoformat(timespec='seconds'), 'url': 'u', 'sites': {}},
            '102': {'retrieved_at': old.isoformat(timespec='seconds'), 'url': 'u', 'sites': {}}}}))
        counts = self.run_cache()
        self.assertEqual(counts['stored'], 1)  # only 103 was due
        saved = self.entries()
        for fid in ('101', '102'):
            self.assertEqual(saved[fid]['retrieved_at'], old.isoformat(timespec='seconds'))
            self.assertEqual(saved[fid]['retrieved_at_basis'], 'run_start')
        self.assertEqual(saved['103']['retrieved_at_basis'], 'response')

    def test_an_incomplete_list_keeps_the_previous_entry_untouched(self):
        old = START - dt.timedelta(days=200)
        prior = {'retrieved_at': old.isoformat(timespec='seconds'), 'retrieved_at_basis': 'response', 'url': 'u', 'sites': {'1012': ['MANAGEMENT', 'Open', '', 'x']}}
        self.out.write_text(json.dumps({'version': 1, 'source': 's', 'facilities': {'101': prior}}))
        self.responses['101'] = payload('101', [('1012', 'MANAGEMENT', 'Open', 'x')])  # export campsite 1011 missing
        counts = self.run_cache()
        self.assertEqual(counts['incomplete'], 1)
        self.assertEqual(self.entries()['101'], prior)

    def test_a_refusal_stops_the_run_and_keeps_what_was_stored(self):
        self.responses['102'] = urllib.error.HTTPError('u', 403, 'Forbidden', {}, None)
        counts = self.run_cache()
        self.assertEqual(counts['stopped'], 'HTTP 403')
        self.assertEqual(sorted(self.entries()), ['101'])

    def test_the_builder_reads_both_labels(self):
        import build_ridb_sites as build
        self.run_cache()
        saved = json.loads(self.out.read_text())
        saved['facilities']['101']['retrieved_at_basis'] = 'run_start'
        fresh = build.fresh_status(saved, START + dt.timedelta(days=1))
        self.assertEqual(sorted(fresh), ['101', '102', '103'])


if __name__ == '__main__':
    unittest.main()
