#!/usr/bin/env python3
"""Cache Recreation.gov campsite status for campgrounds with MANAGEMENT rows (2.61.0).

The RIDB bulk export is the primary source. It types some rows MANAGEMENT but has no
status column, so it cannot tell a host or payment row from a visitor site. The campsite
API says "Not Reservable Management" for those. This script reads that API at build time
only, for catalogue campgrounds whose export has at least one MANAGEMENT row, and caches:

  data/sources/ridb-site-status.json
  {"version": 1, "source": ..., "facilities": {
     "<facility id>": {"retrieved_at": ISO, "retrieved_at_basis": "response" | "run_start", "url": ...,
                       "sites": {"<campsite id>": [type, status, reserve_type, name]}}}}

Provenance: "response" means retrieved_at is when that facility's own response arrived. "run_start" marks entries
written before 2026-12-17, which recorded only the time their run began. Their request was made later in that run.

Only rows the API types MANAGEMENT are stored. A row is matched on facility id and campsite
id together, and on the type as well: when the export and the cached type differ, the build
ignores the cached row.

Safeguards
- One request at a time, a pause between requests. 429 backs off twice, then stops.
  403 stops at once. Nothing is retried in a tight loop.
- A response is used only when it is a complete list for that facility: every campsite the
  export lists for the facility must be in it. Otherwise the previous entry is kept.
- A failed or partial run keeps every previous entry. The file is replaced atomically.
- The app never calls the API. Entries older than --max-age-days are ignored by the build.
"""
import argparse
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_ridb_sites import ROOT, catalogue_facilities, open_table  # noqa: E402

URL = 'https://www.recreation.gov/api/camps/campgrounds/{}/campsites'
OUT = ROOT / 'data' / 'sources' / 'ridb-site-status.json'
AGENT = 'KampTrail data build (https://kamptrail.com; contact via GitHub prowebpromo/kamptrail)'


def export_rows(source, wanted):
    """Campsite ids per catalogue facility, and the facilities that have a MANAGEMENT row."""
    ids, managed = defaultdict(set), set()
    for row in open_table(source, 'Campsites_API_v1.csv'):
        fid = row.get('FacilityID')
        if fid not in wanted or str(row.get('TypeOfUse', '')).strip().lower() != 'overnight':
            continue
        ids[fid].add(str(row.get('CampsiteID')))
        if str(row.get('CampsiteType', '')).strip().upper() == 'MANAGEMENT':
            managed.add(fid)
    return ids, managed


def parse(fid, payload, expected):
    """Stored rows for one facility, or None when the response is not a complete list."""
    if not isinstance(payload, dict) or not isinstance(payload.get('campsites'), list):
        return None
    rows, seen = {}, set()
    for site in payload['campsites']:
        if not isinstance(site, dict) or str(site.get('facility_id')) != fid or site.get('campsite_id') in (None, ''):
            return None
        cid = str(site['campsite_id'])
        seen.add(cid)
        kind = str(site.get('campsite_type') or '').strip().upper()
        if kind == 'MANAGEMENT':
            rows[cid] = [kind, str(site.get('campsite_status') or ''), str(site.get('campsite_reserve_type') or ''), str(site.get('campsite_name') or '')[:60]]
    if not expected <= seen:
        return None
    return rows


def fetch(fid, timeout=60):
    request = urllib.request.Request(URL.format(fid), headers={'User-Agent': AGENT, 'Accept': 'application/json'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


def utc_now():
    return dt.datetime.now(dt.timezone.utc)


def run(source, index, out, delay, max_age_days, limit=None, fetcher=fetch, now=None, sleep=time.sleep, clock=utc_now):
    # now: the run's start, used only to decide which entries are due. clock: read when each response arrives.
    now = now or clock()
    wanted = catalogue_facilities(index)
    ids, managed = export_rows(source, wanted)
    saved = {'version': 1, 'source': 'Recreation.gov campsite API, build-time cache', 'facilities': {}}
    if out.exists():
        try:
            prior = json.loads(out.read_text())
            if prior.get('version') == 1 and isinstance(prior.get('facilities'), dict):
                saved = prior
        except ValueError:
            pass
    facilities = dict(saved['facilities'])
    # Entries from before per-facility timing carry the run's start time. Say so rather than imply more precision.
    for fid, entry in list(facilities.items()):
        if isinstance(entry, dict) and 'retrieved_at_basis' not in entry:
            facilities[fid] = {**entry, 'retrieved_at_basis': 'run_start'}
    fresh = lambda entry: entry and (now - dt.datetime.fromisoformat(entry['retrieved_at'])).days < max_age_days
    todo = sorted(fid for fid in managed if not fresh(facilities.get(fid)))
    if limit:
        todo = todo[:limit]
    counts = {'targets': len(managed), 'requested': 0, 'stored': 0, 'incomplete': 0, 'failed': 0, 'stopped': ''}
    backoff = 0
    for fid in todo:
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
        rows = parse(fid, payload, ids[fid])
        if rows is None:
            counts['incomplete'] += 1
        else:
            facilities[fid] = {'retrieved_at': received.isoformat(timespec='seconds'), 'retrieved_at_basis': 'response', 'url': URL.format(fid), 'sites': rows}
            counts['stored'] += 1
        sleep(delay)
    payload = {'version': 1, 'source': saved['source'], 'facilities': dict(sorted(facilities.items()))}
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix('.json.tmp')
    tmp.write_text(json.dumps(payload, separators=(',', ':'), sort_keys=False) + '\n')
    tmp.replace(out)
    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('source', help='RIDBFullExport_V1_CSV.zip or a folder with its CSV files')
    parser.add_argument('--index', default=str(ROOT / 'data' / 'campsites' / 'search-index.json'))
    parser.add_argument('--out', default=str(OUT))
    parser.add_argument('--delay', type=float, default=1.0)
    parser.add_argument('--max-age-days', type=int, default=90)
    parser.add_argument('--limit', type=int, default=None)
    args = parser.parse_args(argv)
    counts = run(args.source, args.index, Path(args.out), args.delay, args.max_age_days, args.limit)
    print(json.dumps(counts))
    return 0


if __name__ == '__main__':
    sys.exit(main())
