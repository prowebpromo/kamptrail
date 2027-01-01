#!/usr/bin/env python3
"""List Army Corps of Engineers campgrounds from the public Recreation.gov export.

Input: the public RIDB full export (no API key needed):
  https://ridb.recreation.gov/downloads/RIDBFullExport_V1_CSV.zip
Output: data/sources/ridb-corps.json

Why: scripts/fetch_recreation_gov_data.py asks the RIDB API for one state at a time. On December 31, 2026 every
facility that list had returned carried an address of type "Default". Most Corps campgrounds it left out carry only a
"Mailing" or "Physical" address, or none. The export holds them all, so this file names every Corps campground and
the state fetch adds the ones its own list left out.

A facility is listed when Recreation.gov names the Corps as its organization, it is enabled, its type is Campground
and it has at least one overnight campsite that is not a management row. Picnic shelters and day use areas stay out.
State comes from the Census boundary that holds the point, never from the address.
"""
import argparse
import datetime as dt
import json
import math
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_agency_states import StateBoundaries  # noqa: E402
from build_ridb_sites import open_table  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data' / 'sources' / 'ridb-corps.json'
AGENCY = 'US Army Corps of Engineers'
# Recreation.gov keeps a practice campground among the live records.
TEST_RECORD = re.compile(r'\btest facility\b', re.I)
FIELDS = ('FacilityID', 'FacilityName', 'FacilityDescription', 'FacilityTypeDescription', 'FacilityUseFeeDescription', 'LastUpdatedDate')
MAX_SITE_SPREAD_KM = 5


def point(longitude, latitude):
    try:
        lng, lat = float(longitude), float(latitude)
    except (TypeError, ValueError):
        return None
    return [lng, lat] if lng and lat and math.isfinite(lng) and math.isfinite(lat) and abs(lng) <= 180 and abs(lat) <= 90 else None


def kilometers(a, b):
    return 111.32 * math.hypot(a[1] - b[1], (a[0] - b[0]) * math.cos(math.radians(a[1])))


def site_point(points):
    """One real campsite's own position, nearest the middle of the campground. None when the sites disagree."""
    if not points:
        return None
    middle = [sorted(p[i] for p in points)[len(points) // 2] for i in (0, 1)]
    if any(kilometers(p, middle) > MAX_SITE_SPREAD_KM for p in points):
        return None
    return min(points, key=lambda p: (kilometers(p, middle), p))


def build(source, boundaries=None, retrieved_at=None):
    agencies = {r['OrgID'] for r in open_table(source, 'Organizations_API_v1.csv') if r.get('OrgName') == AGENCY}
    if len(agencies) != 1:
        raise ValueError('Expected one Army Corps of Engineers organization in the export')
    owned = {r['EntityID'] for r in open_table(source, 'OrgEntities_API_v1.csv') if r['OrgID'] in agencies and r['EntityType'] == 'Campground'}
    overnight, site_points = set(), {}
    for row in open_table(source, 'Campsites_API_v1.csv'):
        fid = row['FacilityID']
        if fid not in owned or row.get('TypeOfUse') != 'Overnight' or 'MANAGEMENT' in (row.get('CampsiteType') or '').upper():
            continue
        overnight.add(fid)
        own = point(row.get('CampsiteLongitude'), row.get('CampsiteLatitude'))
        if own:
            site_points.setdefault(fid, []).append(own)
    rows, left_out = {}, []
    for row in open_table(source, 'Facilities_API_v1.csv'):
        fid = row['FacilityID']
        if fid not in overnight or row.get('FacilityTypeDescription') != 'Campground' or str(row.get('Enabled')).lower() != 'true':
            continue
        if not re.fullmatch(r'[1-9][0-9]*', fid) or fid in rows:
            raise ValueError(f'Invalid or repeated facility ID {fid}')
        name = ' '.join((row.get('FacilityName') or '').split())
        if not name or TEST_RECORD.search(name):
            left_out.append({'facility_id': fid, 'name': name, 'reason': 'test_record' if name else 'no_name'})
            continue
        own = point(row.get('FacilityLongitude'), row.get('FacilityLatitude'))
        where = 'facility' if own else 'campsite'
        own = own or site_point(site_points.get(fid))
        if not own:
            left_out.append({'facility_id': fid, 'name': name, 'reason': 'no_position'})
            continue
        rows[fid] = {**{k: row.get(k) or '' for k in FIELDS}, 'FacilityName': name, 'coordinates': own, 'position_from': where}
    placed = (boundaries or StateBoundaries()).classify_many([r['coordinates'] for r in rows.values()])
    listed = {}
    for fid, row in sorted(rows.items(), key=lambda item: int(item[0])):
        where = placed[tuple(row['coordinates'])]
        if not where['state']:
            left_out.append({'facility_id': fid, 'name': row['FacilityName'], 'reason': where['reason']})
            continue
        listed[fid] = {**row, 'state': where['state']}
    return {'version': 1, 'source': 'Recreation.gov RIDB full export', 'agency': AGENCY,
            'retrieved_at': retrieved_at or dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
            'facilities': listed, 'left_out': sorted(left_out, key=lambda r: int(r['facility_id']))}


def load(path=OUT):
    """The saved list. A missing file adds nothing. A damaged one stops the caller."""
    path = Path(path)
    if not path.exists():
        return {}
    data = json.loads(path.read_text(encoding='utf-8'))
    rows = data.get('facilities')
    if data.get('version') != 1 or data.get('agency') != AGENCY or not isinstance(rows, dict) or not rows:
        raise ValueError('Invalid Army Corps campground list')
    if any(r.get('FacilityID') != fid or not re.fullmatch(r'[A-Z]{2}', r.get('state', '')) or point(*r.get('coordinates', [None, None])) is None for fid, r in rows.items()):
        raise ValueError('Invalid Army Corps campground row')
    return data


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('source', help='RIDBFullExport_V1_CSV.zip or a folder with its CSV files')
    parser.add_argument('--out', default=str(OUT))
    args = parser.parse_args(argv)
    out = Path(args.out)
    data = build(args.source)
    previous = len(load(out).get('facilities', {}))
    # An unexpectedly small result means a broken export. Keep the saved file.
    if not data['facilities'] or len(data['facilities']) < previous * 0.9:
        print(f"Refusing to replace {previous} campgrounds with {len(data['facilities'])}; saved list kept.", file=sys.stderr)
        return 1
    tmp = out.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    tmp.replace(out)
    print(f"ridb-corps.json: {len(data['facilities'])} Army Corps campgrounds, {len(data['left_out'])} left out")
    return 0


if __name__ == '__main__':
    sys.exit(main())
