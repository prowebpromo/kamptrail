#!/usr/bin/env python3
"""Fetch BLM primitive campsite points with the fee class BLM publishes for each point.

Source: BLM National Recreation Sites points map service (public)
https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer
  layer 4  Campsite - Primitive   (FET_SUBTYPE, FET_NAME, UNIT_NAME, ADM_UNIT_CD, GlobalID)

Every value comes from the point's own record. Camping, type and fee come from its own
FET_SUBTYPE. Nothing is taken from a nearby record. The layer has no field for season, stay
limit, amenities or site length, so none is set. Some DESCRIPTION text mentions access limits,
amenities, prices or seasons. It is stored as written in source_description and is not parsed here.

Writes data/sources/blm-sites.json. A failed, changing or shrunken fetch raises before writing.
This file is a source capture only. Nothing reads it into the published catalogue yet.
"""
import hashlib
import json
import math
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fee_text  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
SERVICE = 'https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer'
LAYER = 4
SOURCE_LAYER = 'BLM_Natl_Recs_pts/MapServer/4'
OUT = ROOT / 'data' / 'sources' / 'blm-sites.json'
REMOVALS = ROOT / 'data' / 'sources' / 'blm-sites-reviewed-removals.json'
SOURCE = 'Bureau of Land Management'
DEFAULT_URL = 'https://www.blm.gov/camping'
PAGE_SIZE = 1000
MAX_ROWS = 30000
MAX_PAGES = 100
MAX_RESPONSE_BYTES = 16 * 1024 * 1024
# Attribute LAT/LONG is typed in by hand and can disagree with the point BLM drew.
COORDINATE_TOLERANCE_M = 50

# The complete subtype text decides fee and reservability. Any other text is quarantined.
SUBTYPES = {
    'Campsite - Primitive - Non Reservable - No Fee': ('free', False),
    'Campsite - Primitive - Reservable - No Fee': ('free', True),
    'Campsite - Primitive - Non Reservable - Fee': ('paid', False),
    'Campsite - Primitive - Reservable - Fee': ('paid', True),
}
# A GUID with both braces or with neither. One brace alone is a damaged value.
GLOBAL_ID = re.compile(r'(?:\{([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12})\}|([0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}))')
NIL_GUID = '00000000-0000-0000-0000-000000000000'
STATE = re.compile(r'[A-Z]{2}')


def request_json(parameters, opener):
    query = urllib.parse.urlencode({'where': '1=1', 'f': 'json', **parameters})
    for attempt in range(3):
        try:
            with opener(f'{SERVICE}/{LAYER}/query?{query}', timeout=120) as response:
                payload = response.read(MAX_RESPONSE_BYTES + 1)
            break
        except (OSError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(5)
    if len(payload) > MAX_RESPONSE_BYTES:
        raise RuntimeError('BLM response exceeds the bounded read limit')
    try:
        data = json.loads(payload)
    except (ValueError, UnicodeError) as exc:
        raise RuntimeError('BLM returned invalid or truncated JSON') from exc
    if not isinstance(data, dict) or 'error' in data:
        raise RuntimeError('BLM returned a service error or malformed response')
    return data


def fetch_rows(opener=urllib.request.urlopen):
    """Require complete, bounded, uniquely identified pages.

    Counts before and after are consistency checks, not a transactional snapshot.
    Fail rather than publish a changing or truncated response.
    """
    def count():
        n = request_json({'returnCountOnly': 'true'}, opener).get('count')
        if type(n) is not int or not 0 <= n <= MAX_ROWS:
            raise RuntimeError('Invalid or unbounded BLM query count')
        return n

    expected = count()
    rows, seen, pages = [], set(), 0
    while len(rows) < expected:
        pages += 1
        if pages > MAX_PAGES:
            raise RuntimeError('BLM pagination exceeds the page limit')
        requested = min(PAGE_SIZE, expected - len(rows))
        data = request_json({'outFields': '*', 'returnGeometry': 'true', 'outSR': '4326', 'orderByFields': 'OBJECTID',
                             'resultOffset': len(rows), 'resultRecordCount': requested}, opener)
        page = data.get('features')
        if not isinstance(page, list) or not page or len(page) > requested:
            raise RuntimeError('BLM returned an incomplete or oversized page')
        transfer = data.get('exceededTransferLimit')
        if transfer is not None and type(transfer) is not bool:
            raise RuntimeError('BLM returned an invalid transfer-limit flag')
        for feature in page:
            attributes = feature.get('attributes') if isinstance(feature, dict) else None
            if not isinstance(attributes, dict):
                raise RuntimeError('Malformed BLM feature')
            oid = attributes.get('OBJECTID')
            if type(oid) is not int or oid < 0 or oid in seen:
                raise RuntimeError('Missing or repeated BLM OBJECTID during pagination')
            seen.add(oid)
            geometry = feature.get('geometry')
            rows.append({**attributes, '_geometry': geometry if isinstance(geometry, dict) else None})
        if len(rows) == expected and transfer is True:
            raise RuntimeError('BLM count/transfer limit disagreement')
        if len(rows) < expected and transfer is False:
            raise RuntimeError('BLM ended pagination before the expected count')
    if count() != expected:
        raise RuntimeError('BLM count changed during pagination; retry the whole import')
    return rows


def global_id(value):
    """Lowercase GUID without braces, or None when the value cannot identify a record.

    Rejected: anything that is not text, text with other characters around the GUID, a GUID with
    only one brace, and the all-zero GUID, which databases use as an empty value and which
    every unfilled row would share.
    """
    if not isinstance(value, str):
        return None
    match = GLOBAL_ID.fullmatch(value)
    if not match:
        return None
    key = (match.group(1) or match.group(2)).lower()
    return None if key == NIL_GUID else key


def point(row):
    """The WGS84 point BLM drew. Attribute LAT/LONG is only compared with it."""
    geometry = row.get('_geometry') or {}
    lng, lat = geometry.get('x'), geometry.get('y')
    if type(lng) not in (int, float) or type(lat) not in (int, float) or isinstance(lng, bool) or isinstance(lat, bool):
        return None
    if not (math.isfinite(lng) and math.isfinite(lat)) or not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
        return None
    return lng, lat


def attribute_offset_m(row, lng, lat):
    """Metres between the drawn point and the typed LAT/LONG, or None when no usable pair is typed."""
    a_lat, a_lng = row.get('LAT'), row.get('LONG')
    if any(type(v) not in (int, float) or isinstance(v, bool) or not math.isfinite(v) for v in (a_lat, a_lng)):
        return None
    if a_lat == 0 and a_lng == 0:
        # An unfilled pair, not a second position.
        return None
    north = (a_lat - lat) * 111_320
    east = (a_lng - lng) * 111_320 * math.cos(math.radians(lat))
    return math.hypot(north, east)


def quarantined_record(row, reason):
    """Identify a rejected source row without silently dropping its identity."""
    return {'layer': LAYER, 'object_id': row.get('OBJECTID'), 'source_record_id': global_id(row.get('GlobalID')),
            'name': fee_text.clean(row.get('FET_NAME'))[:160] or None, 'reason': reason}


def rejection(row):
    """Why a row cannot become a record, or None."""
    if global_id(row.get('GlobalID')) is None:
        return 'missing_source_record_id'
    if not fee_text.clean(row.get('FET_NAME')):
        return 'missing_name'
    if row.get('FET_SUBTYPE') not in SUBTYPES:
        return 'unexpected_subtype'
    if point(row) is None:
        return 'invalid_coordinates'
    return None


def to_feature(row, retrieved):
    if rejection(row):
        return None
    key = global_id(row['GlobalID'])
    lng, lat = point(row)
    subtype = row['FET_SUBTYPE']
    status, reservable = SUBTYPES[subtype]
    link = row.get('WEB_LINK')
    url = link.strip() if isinstance(link, str) and re.match(r'https://(?:www\.)?blm\.gov/', link.strip()) else DEFAULT_URL
    state = (row.get('ADMIN_ST') or '').strip().upper()
    evidence = {'source': SOURCE, 'source_field': 'FET_SUBTYPE', 'source_record_id': key, 'source_url': url,
                'retrieved_at': retrieved, 'source_updated_at': None, 'text': subtype,
                'sha256': hashlib.sha256(subtype.encode('utf-8')).hexdigest()}
    props = {
        'id': f'blm-site:{key}',
        'name': fee_text.clean(row['FET_NAME'])[:160],
        'type': 'dispersed',
        'type_evidence': {'kind': 'structured_classification', 'field': 'FET_SUBTYPE', 'value': subtype},
        # ADMIN_ST is the BLM office that manages the point, not where it is. Oregon's office also
        # manages Washington, so "OR" appears on Washington points. The state is left for the
        # publishing step, which places each point inside a state boundary.
        'state': None,
        'blm_admin_state': state if STATE.fullmatch(state) else None,
        'source': SOURCE,
        'sources': [SOURCE],
        'source_url': url,
        'source_layer': SOURCE_LAYER,
        'source_record_id': key,
        'blm_object_id': row['OBJECTID'],
        'blm_original_global_id': global_id(row.get('Original_GlobalID')),
        'unit_name': fee_text.clean(row.get('UNIT_NAME'))[:160] or None,
        'adm_unit_cd': fee_text.clean(row.get('ADM_UNIT_CD'))[:16] or None,
        'source_description': fee_text.clean(row.get('DESCRIPTION'))[:255] or None,
        'camping_activity': 'BLM primitive campsite',
        'fee_status': status,
        # The layer says Fee or No Fee. It gives no amount.
        'cost': 0 if status == 'free' else None,
        'fee_text': subtype,
        'fee_source': SOURCE,
        'fee_source_field': 'FET_SUBTYPE',
        'fee_checked': retrieved,
        'fee_evidence_records': [evidence],
        'reservable': reservable or None,
        'schema_version': 3,
        'field_provenance': {'cost': 'BLM FET_SUBTYPE', 'type': 'BLM FET_SUBTYPE'},
        'amenities': [],
        'rig_friendly': [],
    }
    offset = attribute_offset_m(row, lng, lat)
    if offset is not None and offset > COORDINATE_TOLERANCE_M:
        # Kept in the capture with both positions. A later publishing step decides what to do with it.
        props['coordinate_conflict'] = {'attribute_lat': row['LAT'], 'attribute_lng': row['LONG'], 'offset_m': round(offset)}
    return {'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [round(lng, 6), round(lat, 6)]}, 'properties': props}


def build(rows, retrieved):
    """Features sorted by id, and the rows that were rejected. Repeated identities are an error."""
    # A GlobalID identifies one row. Check every row that carries a readable id before any row is
    # set aside, so a repeat is caught even when one of the two rows would be quarantined.
    seen = set()
    for row in rows:
        key = global_id(row.get('GlobalID'))
        if key is None:
            continue
        if key in seen:
            raise RuntimeError('BLM returned a repeated GlobalID; saved data kept')
        seen.add(key)
    features, quarantined = [], []
    for row in rows:
        reason = rejection(row)
        if reason:
            quarantined.append(quarantined_record(row, reason))
            continue
        features.append(to_feature(row, retrieved))
    features.sort(key=lambda f: f['properties']['id'])
    quarantined.sort(key=lambda q: (q['object_id'] is None, q['object_id'] or 0))
    return features, quarantined


def review_date(value):
    """True for a real calendar date written YYYY-MM-DD, in the years 2000 to 2999.

    Words such as "pending" are not a review date. The year range is the same in
    scripts/build-listing-history.js, so both parsers accept and reject the same values.
    """
    if not isinstance(value, str) or not re.fullmatch(r'2[0-9]{3}-[0-9]{2}-[0-9]{2}', value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def reviewed_removals(path=None):
    """Ids an owner review has cleared to leave the capture. Anything else that disappears stops the refresh."""
    path = path or REMOVALS
    if not path.exists():
        return set()
    data = json.loads(path.read_text())
    rows = data.get('removed') if isinstance(data, dict) and data.get('version') == 1 else None
    if not isinstance(rows, list):
        raise RuntimeError('Invalid reviewed removals file')
    ids = set()
    for row in rows:
        if (not isinstance(row, dict) or not isinstance(row.get('id'), str) or not row['id'].startswith('blm-site:')
                or global_id(row['id'][len('blm-site:'):]) != row['id'][len('blm-site:'):]
                or not all(isinstance(row.get(k), str) and row[k].strip() for k in ('reason', 'reviewed_by', 'reviewed_at'))
                or not review_date(row['reviewed_at'])):
            raise RuntimeError('Invalid reviewed removal entry')
        ids.add(row['id'])
    return ids


def missing_ids(previous, features, removals):
    """Ids in the saved capture that the new capture no longer holds as records, and that no review cleared.

    A changed GlobalID, a row that is now quarantined and a deleted row all look the same here. Each
    would retire a published listing for good, because a retired id is never reactivated. None may
    pass without a review.
    """
    current = {f['properties']['id'] for f in features}
    return sorted(i for i in previous if i not in current and i not in removals)


def main(opener=urllib.request.urlopen, out=None, removals=None):
    out = out or OUT
    retrieved = fee_text.retrieval_date()
    rows = fetch_rows(opener)
    features, quarantined = build(rows, retrieved)
    if not features:
        raise RuntimeError('BLM returned no publishable primitive campsites; saved data kept')
    previous = []
    if out.exists():
        # An unreadable saved capture cannot be compared, so it cannot be replaced either.
        saved = json.loads(out.read_text())
        previous = [f['properties']['id'] for f in saved.get('features', [])]
    if previous and len(features) < len(previous) * 0.7:
        raise RuntimeError(f'BLM returned {len(features)} primitive campsites, down from {len(previous)}. Saved data kept.')
    gone = missing_ids(previous, features, reviewed_removals(removals))
    if gone:
        raise RuntimeError(f'{len(gone)} captured BLM primitive campsites are missing or no longer valid: '
                           f'{", ".join(gone[:5])}{" and more" if len(gone) > 5 else ""}. Saved data kept. '
                           'Review each one and list it in data/sources/blm-sites-reviewed-removals.json before the next refresh.')
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix('.json.tmp')
    tmp.write_text(json.dumps({'type': 'FeatureCollection', 'source': 'BLM National Recreation Sites points',
                               'source_layer': SOURCE_LAYER, 'retrieved': retrieved,
                               'source_counts': {str(LAYER): len(rows)},
                               'quarantined': quarantined, 'features': features}, separators=(',', ':')))
    tmp.replace(out)
    counts = {}
    for f in features:
        counts[f['properties']['fee_status']] = counts.get(f['properties']['fee_status'], 0) + 1
    conflicts = sum('coordinate_conflict' in f['properties'] for f in features)
    print(f'blm-sites.json: {len(features)} primitive campsites, fee status {counts}, '
          f'{len(quarantined)} quarantined, {conflicts} with a coordinate conflict')


if __name__ == '__main__':
    main()
