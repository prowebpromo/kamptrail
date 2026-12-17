#!/usr/bin/env python3
"""Cache Recreation.gov campground notices that state a vehicle size limit (2.62.1).

Some campgrounds publish their road and size limits only as a notice on the campground page, which the RIDB bulk
export does not carry. South Campground, Zion (272266) is one: its notice gives the Zion-Mt Carmel Highway limits
that Watchman (232445) gives in its description. This script reads the campground endpoint at build time only
(the app never calls it) and keeps, per facility, only notice sentences that state a vehicle size limit:

  data/sources/ridb-facility-notices.json
  {"version": 1, "source": ..., "facilities": {"<facility id>": {"retrieved_at": ISO, "url": ..., "notices": [sentence, ...]}}}

The build sorts these sentences with the description's (scripts/build_ridb_sites.py restriction_scopes): road limits
become quoted approach restrictions, other size limits the campground-wide caveat. Safeguards as in
fetch_ridb_site_status.py: one request at a time, a pause, 403 stops, 429 backs off twice then stops, a failed run
keeps earlier entries, the file is replaced atomically.
"""
import argparse
import datetime as dt
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_ridb_sites import ROOT, RESTRICTION_TEXT, SIZE_SENTENCE  # noqa: E402
from fetch_ridb_site_status import AGENT, utc_now  # noqa: E402

URL = 'https://www.recreation.gov/api/camps/campgrounds/{}'
OUT = ROOT / 'data' / 'sources' / 'ridb-facility-notices.json'


def fetch(fid, timeout=60):
    request = urllib.request.Request(URL.format(fid), headers={'User-Agent': AGENT, 'Accept': 'application/json'})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode('utf-8'))


def size_sentences(payload):
    camp = payload.get('campground', payload) if isinstance(payload, dict) else {}
    out = []
    for notice in camp.get('notices') or []:
        if not isinstance(notice, dict) or notice.get('active') is False:
            continue
        plain = re.sub(r'\s+', ' ', re.sub(r'&nbsp;|\u00a0', ' ', re.sub(r'<[^>]+>', ' ', str(notice.get('notice_text') or '')))).strip()
        for sentence in re.split(r'(?<!\bMt\.)(?<!\blbs\.)(?<!\bSt\.)(?<!\bNo\.)(?<!\bft\.)(?<=[.!?])\s+(?=[A-Z])', plain):
            if (SIZE_SENTENCE.search(sentence) or RESTRICTION_TEXT.search(sentence)) and sentence[:300] not in out:
                out.append(sentence[:300])
    return out


def run(ids, out, delay, max_age_days, fetcher=fetch, now=None, sleep=time.sleep, clock=utc_now):
    now = now or clock()
    saved = {'version': 1, 'source': 'Recreation.gov campground notices, build-time cache of size-limit sentences', 'facilities': {}}
    if out.exists():
        try:
            prior = json.loads(out.read_text())
            if prior.get('version') == 1 and isinstance(prior.get('facilities'), dict):
                saved = prior
        except ValueError:
            pass
    facilities = dict(saved['facilities'])
    fresh = lambda entry: entry and (now - dt.datetime.fromisoformat(entry['retrieved_at'])).days < max_age_days
    counts = {'targets': len(ids), 'requested': 0, 'stored': 0, 'failed': 0, 'stopped': ''}
    backoff = 0

    def save():
        out.parent.mkdir(parents=True, exist_ok=True)
        tmp = out.with_suffix('.json.tmp')
        tmp.write_text(json.dumps({'version': 1, 'source': saved['source'], 'facilities': dict(sorted(facilities.items()))}, separators=(',', ':')) + '\n')
        tmp.replace(out)

    for i, fid in enumerate(sorted(f for f in ids if not fresh(facilities.get(f)))):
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
        facilities[fid] = {'retrieved_at': received.isoformat(timespec='seconds'), 'url': URL.format(fid), 'notices': size_sentences(payload)}
        counts['stored'] += 1
        if i % 50 == 49:
            save()
        sleep(delay)
    save()
    return counts


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--ids', nargs='*', default=[])
    parser.add_argument('--ids-file')
    parser.add_argument('--out', default=str(OUT))
    parser.add_argument('--delay', type=float, default=1.5)
    parser.add_argument('--max-age-days', type=int, default=90)
    args = parser.parse_args(argv)
    ids = [str(x).split(':')[-1] for x in args.ids]
    if args.ids_file:
        ids += [str(x).split(':')[-1] for x in json.loads(Path(args.ids_file).read_text()) if str(x).startswith('ridb:') or str(x).isdigit()]
    counts = run(sorted(set(ids)), Path(args.out), args.delay, args.max_age_days)
    print(json.dumps(counts))
    return 0 if not counts['stopped'] else 1


if __name__ == '__main__':
    sys.exit(main())
