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
SITE_FIELDS = 'objectid,site_cn,rec1stop_id,public_site_name,site_name,site_type'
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


def build_sites(rows, wanted_cns):
    """The Recreation.gov facility each INFRA site names, for the sites a saved recreation area points at.

    Every row must carry the two fields the join needs. Rows for one site that disagree on the facility,
    the name or the type are set aside as conflicting, whatever order they arrive in, and never matched."""
    seen = {}
    for row in rows:
        raw_cn, raw_facility = row.get('site_cn'), row.get('rec1stop_id')
        cn = '' if raw_cn is None else str(raw_cn).strip()
        facility = '' if raw_facility is None else str(raw_facility).strip()
        if not cn:
            raise RuntimeError('An INFRA site row has no site_cn')
        if cn not in wanted_cns:
            continue
        if not re.fullmatch(r'[1-9][0-9]{0,11}', facility):
            raise RuntimeError(f'Unexpected rec1stop_id on INFRA site {cn}')
        name = str(row.get('public_site_name') or row.get('site_name') or '').strip()[:200]
        seen.setdefault(cn, set()).add((facility, name, str(row.get('site_type') or '').strip()[:80]))
    sites, conflicting = {}, {}
    for cn in sorted(seen):
        versions = sorted(seen[cn])
        if len(versions) == 1:
            sites[cn] = dict(zip(('rec1stop_id', 'name', 'type'), versions[0]))
        else:
            conflicting[cn] = [dict(zip(('rec1stop_id', 'name', 'type'), version)) for version in versions]
    return sites, conflicting


def main(opener=urllib.request.urlopen, out=OUT, source=SOURCE, today=None):
    wanted = catalogue_ids(source)
    rows = usfs.fetch_complete(usfs.URL, 'infra_cn IS NOT NULL', FIELDS, opener)
    keys, unusable = build(rows, wanted)
    if not keys:
        raise RuntimeError('The Forest Service returned no INFRA key for any saved recreation area')
    site_rows = usfs.fetch_complete(SITE_URL, 'rec1stop_id IS NOT NULL', SITE_FIELDS, opener)
    sites, conflicting = build_sites(site_rows, set(keys.values()))
    # A capture in which no key reaches a facility is a failed read, not a finding. The saved capture stays.
    if not sites:
        raise RuntimeError('No saved recreation area reached a Recreation.gov facility; the saved capture was kept')
    retrieved = (today or date.today()).isoformat()
    document = {'source': {'name': 'US Forest Service Recreation Opportunities (EDW)', 'query_url': usfs.URL, 'where': 'infra_cn IS NOT NULL',
                           'field': 'infra_cn', 'retrieved': retrieved, 'rows_returned': len(rows),
                           'recreation_areas_saved': len(wanted)},
                'site_source': {'name': 'USDA Forest Service Recreation Site record (INFRA)', 'query_url': SITE_URL, 'where': 'rec1stop_id IS NOT NULL',
                                'fields': ['site_cn', 'rec1stop_id'], 'retrieved': retrieved, 'rows_returned': len(site_rows)},
                'keys': keys, 'unusable': unusable, 'sites': sites, 'conflicting_sites': conflicting}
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
