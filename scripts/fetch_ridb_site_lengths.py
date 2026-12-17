#!/usr/bin/env python3
"""Cache Recreation.gov campsite length evidence from the campsite API (2.62.1).

The RIDB bulk export is the primary source. For some campgrounds its campsite lengths disagree with the
campsite API: Watchman (232445) exported every "Max Vehicle Length" equal to the driveway length, while the API
lists 25 or 30 ft for 16 sites that permit a fifth wheel of 37 ft or more. A disagreement is evidence of a
possible conflict and must never produce a clean fit, so the build compares both and keeps the stricter value.

This script reads the API at build time only (the app never calls it) for the campgrounds given, or for the
campgrounds listed in --ids-file, and caches, per overnight visitor campsite that permits RV-type equipment:

  data/sources/ridb-site-lengths.json
  {"version": 1, "source": ..., "facilities": {
     "<facility id>": {"retrieved_at": ISO, "url": ...,
                       "sites": {"<campsite id>": [max_vehicle_length_ft, driveway_length_ft,
                                                   [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van]]}}}}

Lengths are feet. 0 means not stated. Equipment entries use the export's meaning: -1 not named, 0 named with no
length, >0 feet. The same safeguards as fetch_ridb_site_status.py: one request at a time with a pause, 403 stops,
429 backs off twice then stops, only complete lists are stored (every campsite the export lists for the
facility must be present), a failed or partial run keeps previous entries, and the file is replaced atomically.
"""
import argparse
import datetime as dt
import json
import sys
import time
import urllib.error
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_ridb_sites import EQUIPMENT, EQUIPMENT_COLUMN, ROOT, number  # noqa: E402
from fetch_ridb_site_status import AGENT, URL, export_rows, fetch, utc_now  # noqa: E402

OUT = ROOT / 'data' / 'sources' / 'ridb-site-lengths.json'


def parse(fid, payload, expected):
    """Length rows for one facility, or None when the response is not a complete list."""
    if not isinstance(payload, dict) or not isinstance(payload.get('campsites'), list):
        return None
    rows, seen = {}, set()
    for site in payload['campsites']:
        if not isinstance(site, dict) or str(site.get('facility_id')) != fid or site.get('campsite_id') in (None, ''):
            return None
        cid = str(site['campsite_id'])
        seen.add(cid)
        if str(site.get('type_of_use') or '').strip().lower() != 'overnight' or site.get('is_deactivated'):
            continue
        eq, rv = [-1] * len(EQUIPMENT), False
        for item in site.get('permitted_equipment') or []:
            if not isinstance(item, dict) or item.get('is_deactivated'):
                continue
            name = str(item.get('equipment_name') or '').strip().lower()
            if name in EQUIPMENT_COLUMN:
                rv = True
                column = EQUIPMENT_COLUMN[name]
                eq[column] = max(eq[column], int(number(item.get('max_length'))))
        if not rv:
            continue
        attrs = {str(a.get('attribute_name')): a.get('attribute_value') for a in site.get('attributes') or [] if isinstance(a, dict)}
        rows[cid] = [int(number(attrs.get('Max Vehicle Length'))), int(number(attrs.get('Driveway Length'))), eq]
    if not expected <= seen:
        return None
    return rows


def run(source, ids, out, delay, max_age_days, fetcher=fetch, now=None, sleep=time.sleep, clock=utc_now):
    now = now or clock()
    export_ids, _ = export_rows(source, set(ids))
    saved = {'version': 1, 'source': 'Recreation.gov campsite API, build-time cache of campsite lengths', 'facilities': {}}
    if out.exists():
        try:
            prior = json.loads(out.read_text())
            if prior.get('version') == 1 and isinstance(prior.get('facilities'), dict):
                saved = prior
        except ValueError:
            pass
    facilities = dict(saved['facilities'])
    fresh = lambda entry: entry and (now - dt.datetime.fromisoformat(entry['retrieved_at'])).days < max_age_days
    todo = sorted(fid for fid in ids if fid in export_ids and not fresh(facilities.get(fid)))
    counts = {'targets': len(ids), 'requested': 0, 'stored': 0, 'incomplete': 0, 'failed': 0, 'stopped': ''}
    backoff = 0

    def save():
        payload = {'version': 1, 'source': saved['source'], 'facilities': dict(sorted(facilities.items()))}
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix('.json.tmp')
        tmp.write_text(json.dumps(payload, separators=(',', ':')) + '\n')
        tmp.replace(out)

    for i, fid in enumerate(todo):
        try:
            payload = fetcher(fid)
            received = clock()
        except urllib.error.HTTPError as error:
            if error.code == 403:
                counts['stopped'] = 'HTTP 403'
                break
            if error.code == 429:
                backoff += 1
                if backoff > 2:
                    counts['stopped'] = 'HTTP 429 after two back-offs'
                    break
                sleep(60 * backoff)
                continue
            counts['failed'] += 1
            sleep(delay)
            continue
        except (urllib.error.URLError, TimeoutError, ValueError):
            counts['failed'] += 1
            sleep(delay)
            continue
        counts['requested'] += 1
        rows = parse(fid, payload, export_ids[fid])
        if rows is None:
            counts['incomplete'] += 1
        else:
            facilities[fid] = {'retrieved_at': received.isoformat(timespec='seconds'), 'url': URL.format(fid), 'sites': rows}
            counts['stored'] += 1
        if i % 50 == 49:
            save()  # a long run keeps what it has if interrupted
        sleep(delay)
    save()
    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('source', help='RIDB full export zip or folder')
    parser.add_argument('--ids', nargs='*', default=[], help='facility ids')
    parser.add_argument('--ids-file', help='JSON list of facility ids or ridb:<id> listing ids')
    parser.add_argument('--out', default=str(OUT))
    parser.add_argument('--delay', type=float, default=1.5)
    parser.add_argument('--max-age-days', type=int, default=90)
    args = parser.parse_args(argv)
    ids = [str(x).split(':')[-1] for x in args.ids]
    if args.ids_file:
        ids += [str(x).split(':')[-1] for x in json.loads(Path(args.ids_file).read_text()) if str(x).startswith('ridb:') or str(x).isdigit()]
    counts = run(args.source, sorted(set(ids)), Path(args.out), args.delay, args.max_age_days)
    print(json.dumps(counts))
    return 0 if not counts['stopped'] else 1


if __name__ == '__main__':
    sys.exit(main())
