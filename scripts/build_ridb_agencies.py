#!/usr/bin/env python3
"""List reviewed campgrounds of other federal agencies that the Recreation.gov state list leaves out.

Input: the public RIDB full export (no API key needed):
  https://ridb.recreation.gov/downloads/RIDBFullExport_V1_CSV.zip
       and data/sources/ridb-agency-reviews.json, the campgrounds a person or agent read one at a time
Output: data/sources/ridb-agencies.json

The Army Corps has its own list (build_ridb_corps.py), which adds every Corps campground. That does not work for the
other agencies: most of their omitted records are campgrounds the map already has from OpenStreetMap or the Forest
Service, so adding each one would show one campground twice. Only a reviewed facility is listed here. A facility
Recreation.gov adds later stays out until someone reviews it. docs/AGENCY_CAMPGROUNDS_2027-01-01.md has the counts.

A reviewed facility is listed while the export has it as an enabled campground with its own overnight campsites.
Before it is first listed, its name must be the reviewed name and its position within 1 km of the reviewed one. After
that it stays, because a published id must keep resolving.
"""
import argparse
import datetime as dt
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_agency_states import StateBoundaries  # noqa: E402
from build_ridb_corps import FIELDS, kilometers, point, site_point  # noqa: E402
from build_ridb_sites import open_table  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data' / 'sources' / 'ridb-agencies.json'
REVIEWS = ROOT / 'data' / 'sources' / 'ridb-agency-reviews.json'
REVIEW_MOVE_KM = 1


def same_name(a, b):
    key = lambda value: re.sub(r'[^a-z0-9]+', ' ', str(value or '').lower()).strip()
    return key(a) == key(b)


def load_reviews(path=REVIEWS):
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    add = data.get('add')
    if data.get('version') != 1 or not isinstance(add, dict) or not add or any(
            not re.fullmatch(r'[1-9][0-9]*', fid) or not r.get('name') or not r.get('agency') or point(*r.get('coordinates', [None, None])) is None
            for fid, r in add.items()):
        raise ValueError('Invalid agency campground reviews')
    return add


def build(source, reviews, listed_before=(), boundaries=None, retrieved_at=None):
    overnight, points = set(), defaultdict(list)
    for row in open_table(source, 'Campsites_API_v1.csv'):
        fid = row['FacilityID']
        if fid not in reviews or row.get('TypeOfUse') != 'Overnight' or 'MANAGEMENT' in (row.get('CampsiteType') or '').upper():
            continue
        overnight.add(fid)
        own = point(row.get('CampsiteLongitude'), row.get('CampsiteLatitude'))
        if own:
            points[fid].append(own)
    rows, left_out = {}, {fid: 'not_in_export' for fid in reviews}
    for row in open_table(source, 'Facilities_API_v1.csv'):
        fid = row['FacilityID']
        if fid not in reviews:
            continue
        if fid in rows:
            raise ValueError(f'Repeated facility ID {fid}')
        name = ' '.join((row.get('FacilityName') or '').split())
        own = point(row.get('FacilityLongitude'), row.get('FacilityLatitude'))
        at = own or site_point(points.get(fid))
        if row.get('FacilityTypeDescription') != 'Campground' or str(row.get('Enabled')).lower() != 'true' or fid not in overnight:
            left_out[fid] = 'not_an_open_campground'
        elif not name or not at:
            left_out[fid] = 'no_position' if name else 'no_name'
        elif fid not in listed_before and not (same_name(name, reviews[fid]['name']) and kilometers(at, reviews[fid]['coordinates']) <= REVIEW_MOVE_KM):
            left_out[fid] = 'changed_since_review'
        else:
            rows[fid] = {**{k: row.get(k) or '' for k in FIELDS}, 'FacilityName': name, 'agency': reviews[fid]['agency'],
                         'coordinates': at, 'position_from': 'facility' if own else 'campsite'}
    placed = (boundaries or StateBoundaries()).classify_many([r['coordinates'] for r in rows.values()])
    listed = {}
    for fid, row in sorted(rows.items(), key=lambda item: int(item[0])):
        where = placed[tuple(row['coordinates'])]
        left_out[fid] = where['reason']
        if where['state']:
            listed[fid] = {**row, 'state': where['state']}
            del left_out[fid]
    return {'version': 1, 'source': 'Recreation.gov RIDB full export',
            'retrieved_at': retrieved_at or dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'facilities': listed,
            'left_out': [{'facility_id': fid, 'name': reviews[fid]['name'], 'reason': why} for fid, why in sorted(left_out.items(), key=lambda item: int(item[0]))]}


def load(path=OUT):
    """The saved list. A missing file adds nothing. A damaged one stops the caller."""
    path = Path(path)
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding='utf-8'))
    rows = data.get('facilities')
    if data.get('version') != 1 or not isinstance(rows, dict) or not rows:
        raise ValueError('Invalid agency campground list')
    if any(r.get('FacilityID') != fid or not r.get('agency') or not re.fullmatch(r'[A-Z]{2}', r.get('state', ''))
           or point(*r.get('coordinates', [None, None])) is None for fid, r in rows.items()):
        raise ValueError('Invalid agency campground row')
    return data


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('source', help='RIDBFullExport_V1_CSV.zip or a folder with its CSV files')
    parser.add_argument('--reviews', default=str(REVIEWS))
    parser.add_argument('--out', default=str(OUT))
    args = parser.parse_args(argv)
    out = Path(args.out)
    before = load(out).get('facilities', {})
    data = build(args.source, load_reviews(args.reviews), before)
    # An unexpectedly small result means a broken export. Keep the saved file.
    if not data['facilities'] or len(data['facilities']) < len(before) * 0.9:
        print(f"Refusing to replace {len(before)} campgrounds with {len(data['facilities'])}; saved list kept.", file=sys.stderr)
        return 1
    tmp = out.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    tmp.replace(out)
    print(f"ridb-agencies.json: {len(data['facilities'])} reviewed campgrounds, {len(data['left_out'])} left out")
    return 0


if __name__ == '__main__':
    sys.exit(main())
