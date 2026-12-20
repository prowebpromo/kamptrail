#!/usr/bin/env python3
"""Capture the Forest Service's own INFRA key for each recreation area already in data/sources/usfs.json.

The Recreation Opportunities view carries ``infra_cn``: the control number of the INFRA recreation site
the page describes. The Recreation Sites view carries the same number as ``site_cn`` beside
``rec1stop_id``, the Recreation.gov facility. Together the two published fields state, in the agency's
own records, that a Forest Service page and a Recreation.gov facility are one place.

This file is evidence for scripts/build-identity-links.js. It is not published and changes no listing.
Complete the query before replacing the saved capture.
"""
import json
import math
import os
import re
import sys
import urllib.request
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import fetch_usfs_recreation as usfs  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'data' / 'sources' / 'usfs-infra-keys.json'
SOURCE = ROOT / 'data' / 'sources' / 'usfs.json'
FIELDS = 'objectid,recareaid,infra_cn'
SITE_URL = 'https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0/query'
SITE_FIELDS = 'objectid,site_cn,rec1stop_id,public_site_name,site_name,site_type,latitude,longitude'
NEARBY_METERS = 5000
SITE_WHERE = ('rec1stop_id IS NOT NULL', "site_type LIKE '%CAMP%'")
# The agency writes the key in several forms (9391.001191, 1485554010602, 77200-3). It is compared exactly, never parsed.
CN = re.compile(r'[0-9A-Za-z][0-9A-Za-z._-]{0,39}')


def catalogue_ids(path=SOURCE):
    data = json.loads(Path(path).read_text(encoding='utf-8'))
    ids = set()
    for feature in data['features']:
        match = re.fullmatch(r'usfs:([1-9][0-9]{0,9})', str(feature['properties'].get('id')))
        if not match:
            raise RuntimeError('Unexpected id in the saved Forest Service records')
        ids.add(int(match.group(1)))
    return ids


def build(rows, wanted):
    """One key per recreation area. A blank key is left out. A value that is not one plain key, such as
    spreadsheet notation (6.13E+09) or two numbers in one field, is listed as unusable and never matched."""
    keys, unusable = {}, {}
    for row in rows:
        rid = usfs.record_id(row.get('recareaid'))
        if rid not in wanted:
            continue
        raw = row.get('infra_cn')
        cn = '' if raw is None else str(raw).strip()
        if not cn:
            continue
        if not CN.fullmatch(cn) or re.fullmatch(r'[0-9.]+[Ee][+-]?[0-9]+', cn):
            if len(cn) > 80:
                raise RuntimeError(f'Oversized infra_cn for recareaid {rid}')
            unusable[rid] = cn
            continue
        if keys.setdefault(rid, cn) != cn:
            raise RuntimeError(f'Two different infra_cn values for recareaid {rid}')
    if set(keys) & set(unusable):
        raise RuntimeError('A recreation area has both a usable and an unusable infra_cn')
    return {str(rid): keys[rid] for rid in sorted(keys)}, {str(rid): unusable[rid] for rid in sorted(unusable)}


def site_point(row):
    """The site's own published point, or None. Zero, out-of-range and non-numeric values are not points."""
    lat, lng = row.get('latitude'), row.get('longitude')
    if type(lat) not in (int, float) or type(lng) not in (int, float) or isinstance(lat, bool) or isinstance(lng, bool):
        return None
    if not (math.isfinite(lat) and math.isfinite(lng)) or not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
        return None
    return (round(lat, 6), round(lng, 6))


def meters(a, b):
    r = math.pi / 180
    h = math.sin((b[0] - a[0]) * r / 2) ** 2 + math.cos(a[0] * r) * math.cos(b[0] * r) * math.sin((b[1] - a[1]) * r / 2) ** 2
    return 2 * 6371008.8 * math.asin(math.sqrt(h))


def site_entry(row):
    facility = '' if row.get('rec1stop_id') is None else str(row.get('rec1stop_id')).strip()
    point = site_point(row)
    return (facility, str(row.get('site_name') or '').strip()[:200], str(row.get('public_site_name') or '').strip()[:200],
            str(row.get('site_type') or '').strip()[:80], point[0] if point else None, point[1] if point else None)


ENTRY_KEYS = ('rec1stop_id', 'site_name', 'public_site_name', 'type', 'lat', 'lng')


def build_sites(rows, wanted_cns):
    """The Recreation.gov facility each INFRA site names, for the sites a saved recreation area points at,
    and every other camping site the agency maps within 5 km of one of them.

    The whole inventory is read, with or without a facility id, because a second site beside the linked one
    is evidence too: Shady Pines (45262010602, no facility id) sits 143 m from Antelope (5271.002731).
    Every row must carry site_cn. Rows for one site that disagree on the facility, either name, the type or the
    point are set aside as conflicting, whatever order they arrive in, and never matched."""
    seen = {}
    for row in rows:
        raw_cn = row.get('site_cn')
        cn = '' if raw_cn is None else str(raw_cn).strip()
        if not cn:
            raise RuntimeError('An INFRA site row has no site_cn')
        entry = site_entry(row)
        if entry[0] and not re.fullmatch(r'[1-9][0-9]{0,11}', entry[0]):
            if cn in wanted_cns:
                raise RuntimeError(f'Unexpected rec1stop_id on INFRA site {cn}')
            entry = ('',) + entry[1:]
        seen.setdefault(cn, set()).add(entry)
    sites, conflicting = {}, {}
    for cn in sorted(wanted_cns & set(seen)):
        versions = sorted(seen[cn], key=lambda v: tuple('' if x is None else str(x) for x in v))
        if len(versions) > 1:
            conflicting[cn] = [dict(zip(ENTRY_KEYS, version)) for version in versions]
        elif versions[0][0]:
            entry = dict(zip(ENTRY_KEYS, versions[0]))
            entry['name'] = entry['public_site_name'] or entry['site_name']
            sites[cn] = entry
    # Other camping sites near each linked site. A site with conflicting rows still counts as a neighbour.
    camping = [(cn, version) for cn in sorted(seen) for version in sorted(seen[cn], key=lambda v: tuple('' if x is None else str(x) for x in v))
               if 'CAMP' in version[3].upper() and version[4] is not None]
    cells = {}
    for cn, version in camping:
        cells.setdefault((int(version[4] * 10), int(version[5] * 10)), []).append((cn, version))
    nearby = {}
    for cn, site in sites.items():
        if site['lat'] is None:
            continue
        here, found = (site['lat'], site['lng']), []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for other, version in cells.get((int(here[0] * 10) + dx, int(here[1] * 10) + dy), []):
                    distance = meters(here, (version[4], version[5]))
                    if other != cn and distance <= NEARBY_METERS:
                        found.append({'site_cn': other, **dict(zip(ENTRY_KEYS, version)), 'distance_m': round(distance)})
        if found:
            nearby[cn] = sorted(found, key=lambda r: (r['distance_m'], r['site_cn'], r['site_name'], r['public_site_name']))
    return sites, conflicting, nearby


def merge_reads(*reads):
    """One row per object id across the overlapping site reads (WO-08 M10). An object id seen more than once must
    carry the same site key and the same normalized site entry every time. A divergent duplicate means the service
    changed between or within reads, so the refresh stops before the saved capture is replaced."""
    by_object = {}
    for read in reads:
        for row in read:
            oid = row.get('objectid')
            if oid in by_object:
                first = by_object[oid]
                if (str(first.get('site_cn') or '').strip(), site_entry(first)) != (str(row.get('site_cn') or '').strip(), site_entry(row)):
                    raise RuntimeError(f'INFRA object {oid} differs between overlapping reads; the saved capture was kept')
            else:
                by_object[oid] = row
    return [by_object[oid] for oid in sorted(by_object)]


def main(opener=urllib.request.urlopen, out=OUT, source=SOURCE, today=None):
    wanted = catalogue_ids(source)
    rows = usfs.fetch_complete(usfs.URL, 'infra_cn IS NOT NULL', FIELDS, opener)
    keys, unusable = build(rows, wanted)
    if not keys:
        raise RuntimeError('The Forest Service returned no INFRA key for any saved recreation area')
    # Two complete reads: every site that names a facility, and every camping site with or without one.
    linked = usfs.fetch_complete(SITE_URL, SITE_WHERE[0], SITE_FIELDS, opener)
    camping = usfs.fetch_complete(SITE_URL, SITE_WHERE[1], SITE_FIELDS, opener)
    site_rows = merge_reads(linked, camping)
    sites, conflicting, nearby = build_sites(site_rows, set(keys.values()))
    # A capture in which no key reaches a facility is a failed read, not a finding. The saved capture stays.
    if not sites:
        raise RuntimeError('No saved recreation area reached a Recreation.gov facility; the saved capture was kept')
    retrieved = (today or date.today()).isoformat()
    document = {'source': {'name': 'US Forest Service Recreation Opportunities (EDW)', 'query_url': usfs.URL, 'where': 'infra_cn IS NOT NULL',
                           'field': 'infra_cn', 'retrieved': retrieved, 'rows_returned': len(rows),
                           'recreation_areas_saved': len(wanted)},
                'site_source': {'name': 'USDA Forest Service Recreation Site record (INFRA)', 'query_url': SITE_URL, 'where': list(SITE_WHERE),
                                'fields': ['site_cn', 'rec1stop_id', 'site_name', 'public_site_name', 'site_type', 'latitude', 'longitude'], 'nearby_meters': NEARBY_METERS, 'retrieved': retrieved, 'rows_returned': len(site_rows)},
                'keys': keys, 'unusable': unusable, 'sites': sites, 'conflicting_sites': conflicting, 'nearby_camping_sites': nearby}
    # Written whole beside the saved file, then swapped in, so a failure at any point leaves the saved bytes.
    out = Path(out)
    temporary = out.with_name(out.name + '.tmp')
    try:
        temporary.write_text(json.dumps(document, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
        os.replace(temporary, out)
    finally:
        temporary.unlink(missing_ok=True)
    return document


if __name__ == '__main__':
    result = main()
    print(f"{len(result['keys'])} INFRA keys for {result['source']['recreation_areas_saved']} saved recreation areas, "
          f"{len(result['sites'])} of them naming a Recreation.gov facility")
