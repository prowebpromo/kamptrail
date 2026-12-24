import hashlib
from datetime import date
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build_usfs_site_amenities as usfs  # noqa: E402

W, T = usfs.classify_water, usfs.classify_toilet


def row(cn, rid, water=None, toilet=None, **extra):
    base = {'site_cn': cn, 'public_site_name': f'Site {cn}', 'site_name': f'SITE {cn}', 'site_type': 'CAMPGROUND', 'rec1stop_id': rid,
            'water_availability': water, 'restroom_availability': toilet, 'open_season': None, 'season_description': None,
            'infra_last_update': 1786027825000, 'edw_last_modify': 1786068267000}
    base.update(extra)
    return base


class WaterClasses(unittest.TestCase):
    def test_drinking_water_needs_explicit_drinking_or_potable_wording(self):
        for text in ('Yes, drinking water is available from faucets', 'Yes, drinking water is available from a hand pump',
                     'Potable Water', 'Drinking Water', 'Drinking water is provided by a well with a hand pump',
                     'Potable water available. No water-hookups.', 'Yes drinking water is generally available'):
            self.assertEqual(W(text)[0], 'drinking_water', text)

    def test_hand_pump_qualifier_only_when_text_says_so(self):
        self.assertEqual(W('Yes, drinking water is available from a hand pump'), ('drinking_water', ['hand_pump']))
        self.assertEqual(W('Drinking water, Handpump'), ('drinking_water', ['hand_pump']))
        self.assertEqual(W('Yes, drinking water is available from faucets'), ('drinking_water', []))

    def test_seasonal_qualifier_only_when_the_water_text_says_season(self):
        self.assertEqual(W('Drinking water available seasonally.'), ('drinking_water', ['seasonal']))
        self.assertEqual(W('Potable water available during peak season'), ('drinking_water', ['seasonal']))
        self.assertEqual(W('Drinking Water available June 1st-Sept. 30'), ('drinking_water', []))

    def test_no_drinking_water(self):
        for text in ('No drinking water is available', 'No, drinking water is not provided', 'Not for drinking', 'No potable water',
                     'Non-Potable Water', 'Water can be treated or filtered from nearby water sources', 'No Drinking Water',
                     'Potable water not available.'):
            self.assertEqual(W(text)[0], 'no_drinking_water', text)

    def test_no_water(self):
        for text in ('No', 'no', 'No water is available', 'No water available', 'No water is available.', 'NO WATER',
                     'No water available. Bring drinking water.'):
            self.assertEqual(W(text)[0], 'no_water', text)

    def test_ambiguous_blank_and_null_text_stays_unknown(self):
        for text in ('Yes', 'AVAILABLE', 'None', 'NONE', 'NOT AVAILABLE', 'Hand pump', 'Water available', 'Pressurized water system',
                     'Drinking', 'Portable water', '', '   ', None, 'null', 'NULL', 'Concessions Only',
                     'Water available from stream near site.  Treat all water before using.'):
            self.assertEqual(W(text), ('unknown', []), repr(text))

    def test_mixed_partial_and_temporary_statements_stay_unknown(self):
        for text in ('No; drinking water is available at nearby campgrounds', 'Drinking Water, hand pump at nearby campground',
                     'Potable Water at Sites 6 and 13, available through 9/15', 'Potable Water Currently Unavailable',
                     'Potable Water is currently off for the winter season', 'No, the handpump has been discontinued.',
                     'Potable with periods of non-potable. We advise visitors to bring their own drinking water.',
                     'Outdoor Handpump in the summer months. No water is available in the winter.', 'Water pump; no water hook ups',
                     'No, drinking water is not available. The water system is Non-functioning for the Summer and Fall 2026 camping season.'):
            self.assertEqual(W(text)[0], 'unknown', text)


    def test_shut_off_and_turned_off_are_outages(self):
        for text in ('Potable water shut off after Labor Day', 'Drinking water available. Water is shut off October-May.',
                     'Drinking water is turned off for the season'):
            self.assertEqual(W(text), ('unknown', []), text)


class ToiletClasses(unittest.TestCase):
    def test_negated_or_closed_toilets_are_not_a_type(self):
        for text in ('Flush toilets not available', 'Not flush', 'Vault toilets closed for season', 'No vault toilets',
                     'Vault toilet temporarily closed', 'Flush toilets shut off'):
            self.assertEqual(T(text), ('unknown', []), text)
        self.assertEqual(T('pit toilet, not ADA accessible'), ('vault_or_pit', []))

    def test_flush(self):
        for text in ('Flush toilet(s)', 'Flush', 'Flush Toilets', 'Indoor flush toilet.', '2 builidings with flushing toilets and wash basins.'):
            self.assertEqual(T(text)[0], 'flush', text)

    def test_vault_or_pit(self):
        for text in ('Vault toilet(s)', 'Vault', 'PIT TOILET', 'Outhouse', 'COMPOSTING TOILET', 'Pit', 'Composting toilet(s)', 'Vault Toilet (3)'):
            self.assertEqual(T(text)[0], 'vault_or_pit', text)

    def test_no_toilet(self):
        for text in ('No restroom available', 'no toilets', 'No', 'No '):
            self.assertEqual(T(text), ('no_toilet', []), text)

    def test_nearby_only(self):
        self.assertEqual(T('Restrooms available nearby'), ('nearby_only', []))
        self.assertEqual(T('Vault Toilet (1) - Campground\nVault Toilet (1) - at nearby Trailhead')[0], 'unknown')

    def test_accessible_qualifier_only_when_stated(self):
        self.assertEqual(T('Accessible Vault Toilet'), ('vault_or_pit', ['accessible']))
        self.assertEqual(T('2 accessible outhouses '), ('vault_or_pit', ['accessible']))
        self.assertEqual(T('pit toilet, not ADA accessible'), ('vault_or_pit', []))
        self.assertEqual(T('Vault toilet(s)'), ('vault_or_pit', []))

    def test_ambiguous_mixed_and_unrelated_text_stays_unknown(self):
        for text in ('Yes', 'yes', 'Toilet (2)', 'Restrooms Available.', 'Portable toilet(s)', 'Flush & Vault', 'Flush toilet(s) and vault toilet(s)',
                     'Non-flushable', 'Accessible Toilet', 'Reservations can be made at Recreation.gov.', '', None, 'null',
                     'Beaver, Bass, & Hardwood loops have flush toilets & showers. Rustic loop has vault toilets only.'):
            self.assertEqual(T(text), ('unknown', []), repr(text))


class JoinAndConflicts(unittest.TestCase):
    def test_exact_id_join_only(self):
        rows = [row('1', '100', 'Potable Water', 'Vault toilet'), row('2', '1000', 'Potable Water'), row('3', ' 100', 'Potable Water'),
                row('4', '0100', 'Potable Water'), row('5', None, 'Potable Water')]
        facilities, stats = usfs.build(usfs.used_rows(rows), {'100'})
        self.assertEqual(list(facilities), ['100'])
        self.assertEqual(stats['matched_facilities'], 1)
        record = facilities['100']['records'][0]
        self.assertEqual(record['water'], {'text': 'Potable Water', 'class': 'drinking_water'})
        self.assertEqual(record['toilet']['class'], 'vault_or_pit')

    def test_exact_text_is_kept_and_blank_or_null_is_dropped(self):
        rows = [row('1', '100', ' Potable water, ask host ', 'null'), row('2', '200', None, '   '), row('3', '300', 'Water available', None)]
        facilities, stats = usfs.build(usfs.used_rows(rows), {'100', '200', '300'})
        self.assertEqual(facilities['100']['records'][0]['water'], {'text': 'Potable water, ask host', 'class': 'drinking_water'})
        self.assertNotIn('toilet', facilities['100']['records'][0])
        self.assertEqual(facilities['300']['records'][0]['water'], {'text': 'Water available', 'class': 'unknown'})
        self.assertNotIn('200', facilities, 'a match with no statement shows nothing')
        self.assertEqual((stats['matched_facilities'], stats['facilities_with_statements']), (3, 2))

    def test_off_topic_unclassified_text_is_missing_but_explicit_answers_stay(self):
        rows = [row('1', '100', 'Yes', 'Reservations can be made at Recreation.gov.'), row('2', '200', 'No', 'Flush'),
                row('3', '300', 'Hand pump', 'Yes'), row('4', '400', 'Water available', 'Restrooms Available.')]
        facilities, _ = usfs.build(usfs.used_rows(rows), {'100', '200', '300', '400'})
        self.assertNotIn('100', facilities)
        self.assertNotIn('300', facilities)
        self.assertEqual(facilities['200']['records'][0]['water']['class'], 'no_water')
        self.assertEqual(facilities['200']['records'][0]['toilet']['class'], 'flush')
        self.assertEqual(facilities['400']['records'][0]['toilet']['text'], 'Restrooms Available.')

    def test_over_limit_text_is_truncated_with_an_ellipsis(self):
        long = 'Potable water ' + 'x' * 700
        record = usfs.build(usfs.used_rows([row('1', '100', long, 'Vault toilet', season_description='s' * 700, public_site_name='n' * 200)]), {'100'})[0]['100']['records'][0]
        self.assertEqual(len(record['water']['text']), 600)
        self.assertTrue(record['water']['text'].endswith('\u2026'))
        self.assertEqual(record['water']['class'], 'drinking_water')
        self.assertEqual(len(record['season']['description']), 600)
        self.assertEqual(len(record['name']), 160)

    def test_too_many_records_or_facilities_fail_the_build(self):
        many = [row(str(n), '100', 'Potable water') for n in range(26)]
        with self.assertRaises(ValueError):
            usfs.build(usfs.used_rows(many), {'100'})
        usfs.build(usfs.used_rows(many[:25]), {'100'})
        saved = usfs.LIMITS['facilities']
        usfs.LIMITS['facilities'] = 2
        try:
            with self.assertRaises(ValueError):
                usfs.build(usfs.used_rows([row(str(n), str(n), 'Potable water') for n in range(1, 4)]), {'1', '2', '3'})
        finally:
            usfs.LIMITS['facilities'] = saved

    def test_season_text_is_context_and_never_a_water_class(self):
        rows = [row('1', '100', 'Water available', 'Vault', open_season='May - Sep', season_description='Closed in winter')]
        record = usfs.build(usfs.used_rows(rows), {'100'})[0]['100']['records'][0]
        self.assertEqual(record['season'], {'open_season': 'May - Sep', 'description': 'Closed in winter'})
        self.assertEqual(record['water']['class'], 'unknown')
        self.assertNotIn('qualifiers', record['water'])

    def test_dates_come_from_the_record_fields(self):
        record = usfs.build(usfs.used_rows([row('1', '100', 'Water available', infra_last_update=0, edw_last_modify=None)]), {'100'})[0]['100']['records'][0]
        self.assertEqual((record['updated'], record['edw_modified']), ('1970-01-01', None))

    def test_disagreeing_classes_are_a_conflict_and_unknown_does_not_count(self):
        rows = [row('1', '100', 'Potable Water', 'Vault toilet'), row('2', '100', 'No water is available', 'Vault toilet'),
                row('3', '200', 'Potable Water', 'Yes'), row('4', '200', 'Yes', 'Flush toilet')]
        facilities, _ = usfs.build(usfs.used_rows(rows), {'100', '200'})
        self.assertEqual(facilities['100']['conflicts'], ['water'])
        self.assertEqual(facilities['200']['conflicts'], [])

    def test_digest_is_canonical_and_ignores_input_order_and_extra_fields(self):
        a, b = row('1', '100', 'Yes'), row('2', None, 'x')
        first = usfs.used_rows([a, b, row('3', '300')])
        second = usfs.used_rows([{**row('3', '300'), '_lon': 1.5}, b, a])
        self.assertEqual(usfs.rows_digest(first), usfs.rows_digest(first))
        self.assertEqual([r['site_cn'] for r in first], ['1', '3'])
        self.assertEqual(set(first[0]), set(usfs.FIELDS))
        self.assertEqual(first, [{k: v for k, v in r.items() if k in usfs.FIELDS} for r in second])
        self.assertEqual(len(usfs.rows_digest(first)), 64)
        canonical = json.dumps(first, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
        self.assertEqual(usfs.rows_digest(first), hashlib.sha256(canonical.encode()).hexdigest())


class MainGuards(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        self.index = self.dir / 'index.json'
        self.index.write_text(json.dumps({'sites': [{'id': f'ridb:{n}'} for n in range(1, 401)]}))
        self.out = self.dir / 'out.json'
        self.snapshot = self.dir / 'snap.json'
        self._ranges = (usfs.ROWS_RANGE, usfs.MATCH_RANGE)
        usfs.ROWS_RANGE, usfs.MATCH_RANGE = (5, 100000), (3, 1000)

    def tearDown(self):
        usfs.ROWS_RANGE, usfs.MATCH_RANGE = self._ranges
        self.tmp.cleanup()

    def run_build(self, rows, retrieved='2026-10-31'):
        self.snapshot.write_text(json.dumps({'site': {'rows': rows}}))
        return usfs.main(['--snapshot', str(self.snapshot), '--retrieved', retrieved, '--index', str(self.index), '--out', str(self.out)])

    def rows(self, matched, extra=10):
        return [row(str(n), str(n), 'Potable Water', 'Vault toilet') for n in range(1, matched + 1)] + [row(f'x{n}', f'9{n}000') for n in range(extra)]

    def test_builds_and_records_source_and_counts(self):
        self.assertEqual(self.run_build(self.rows(50)), 0)
        data = json.loads(self.out.read_text())
        self.assertEqual(data['version'], 1)
        self.assertEqual(data['source']['retrieved'], '2026-10-31')
        self.assertEqual(data['source']['license'], 'CC BY 4.0')
        self.assertEqual((data['source']['matched_facilities'], data['source']['rows_used']), (50, 60))
        self.assertEqual(len(data['source']['rows_sha256']), 64)
        self.assertEqual(len(data['facilities']), 50)

    def test_sharp_drop_keeps_the_saved_file(self):
        self.assertEqual(self.run_build(self.rows(100)), 0)
        saved = self.out.read_text()
        self.assertEqual(self.run_build(self.rows(40)), 1)
        self.assertEqual(self.out.read_text(), saved)
        self.assertEqual(self.run_build(self.rows(90)), 0, 'a small change is accepted')

    def test_over_limit_facility_keeps_the_saved_file(self):
        self.assertEqual(self.run_build(self.rows(50)), 0)
        saved = self.out.read_text()
        over = self.rows(50) + [row(f'z{n}', '7', 'Potable water') for n in range(26)]
        self.assertEqual(self.run_build(over), 1)
        self.assertEqual(self.out.read_text(), saved)

    def test_built_file_passes_the_client_validator(self):
        import shutil
        import subprocess
        node = shutil.which('node')
        if not node:
            self.skipTest('node is not installed')
        rows = self.rows(50)
        rows[0]['water_availability'] = 'Potable water ' + 'x' * 700
        self.assertEqual(self.run_build(rows), 0)
        root = Path(__file__).resolve().parents[2]
        script = "const q=require('./data-quality.js');process.exit(q.validUSFSSiteAmenities(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')))?0:1)"
        self.assertEqual(subprocess.run([node, '-e', script, str(self.out)], cwd=root).returncode, 0)

    def test_out_of_range_counts_keep_the_saved_file(self):
        self.assertEqual(self.run_build(self.rows(50)), 0)
        saved = self.out.read_text()
        self.assertEqual(self.run_build(self.rows(1, extra=10)), 1)
        self.assertEqual(self.run_build([row('1', '1')]), 1)
        self.assertEqual(self.out.read_text(), saved)

    def test_snapshot_requires_a_retrieval_date(self):
        self.snapshot.write_text(json.dumps({'site': {'rows': self.rows(50)}}))
        with self.assertRaises(SystemExit):
            usfs.main(['--snapshot', str(self.snapshot), '--index', str(self.index), '--out', str(self.out)])
        self.assertFalse(self.out.exists())


def retained_facilities(outcome, retrieved, withdrawn):
    """Withdrawn Recreation.gov ids a saved file may still name.

    A refresh whose layer query fails keeps the saved file, so it can name a facility withdrawn on or after the day the
    file was retrieved. A fresh file joins only current facilities, and nothing withdrawn earlier belongs in either."""
    if outcome == 'fresh':
        return set()
    return {i.split(':')[1] for row in withdrawn if row['archived_at'][:10] >= retrieved
            for i in [row['id'], *row['legacy_ids']] if i.startswith('ridb:')}


class RetainedFacilities(unittest.TestCase):
    WITHDRAWN = [{'id': 'ridb:232284', 'legacy_ids': [], 'archived_at': '2026-11-15T15:45:39.981Z'},
                 {'id': 'osm:way:1', 'legacy_ids': ['ridb:231849', 'usfs:7'], 'archived_at': '2026-12-06T14:30:20.775Z'}]

    def test_a_fresh_file_may_name_no_withdrawn_facility(self):
        self.assertEqual(retained_facilities('fresh', '2026-11-29', self.WITHDRAWN), set())

    def test_a_retained_file_may_name_only_facilities_withdrawn_since_it_was_retrieved(self):
        for outcome in ('failed', 'skipped'):
            self.assertEqual(retained_facilities(outcome, '2026-11-29', self.WITHDRAWN), {'231849'})
        self.assertEqual(retained_facilities('failed', '2026-12-13', self.WITHDRAWN), set())


class CommittedFile(unittest.TestCase):
    def test_committed_file_matches_the_snapshot_record_counts(self):
        root = Path(__file__).resolve().parents[2]
        data = json.loads((root / 'data/campsites/usfs-site-amenities.json').read_text())
        source = data['source']
        health = json.loads((root / 'data/health.json').read_text())['sources']['usfs_sites']['scopes']['US']
        success = health['last_success']
        self.assertEqual(date.fromisoformat(source['retrieved']).isoformat(), source['retrieved'])
        if source['basis'] == 'layer_query':
            self.assertEqual(source['retrieved'], success[:10], 'live query retains its own successful retrieval day')
        else:
            self.assertLessEqual(source['retrieved'], success[:10], 'a saved snapshot keeps its original date')
        wanted = usfs.catalogue_facilities(root / 'data/campsites/search-index.json')
        withdrawn = json.loads((root / 'data/campsites/withdrawn.json').read_text())['listings']
        wanted |= retained_facilities(health['outcome'], source['retrieved'], withdrawn)
        self.assertTrue(set(data['facilities']).issubset(wanted), 'statements join only exact current Recreation.gov identities')
        self.assertLessEqual(usfs.MATCH_RANGE[0], source['matched_facilities'])
        self.assertLessEqual(source['matched_facilities'], min(usfs.MATCH_RANGE[1], len(wanted)))
        self.assertLessEqual(len(data['facilities']), source['matched_facilities'])
        self.assertLessEqual(usfs.ROWS_RANGE[0], source['rows_used'])
        self.assertLessEqual(source['rows_used'], usfs.ROWS_RANGE[1])
        self.assertEqual(len(data['facilities']), data['source']['facilities_with_statements'])
        self.assertEqual(sum(len(f['records']) for f in data['facilities'].values()), data['source']['records'])


if __name__ == '__main__':
    unittest.main()
