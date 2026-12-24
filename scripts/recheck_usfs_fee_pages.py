#!/usr/bin/env python3
"""Check approved USFS page snapshots without changing human observation dates."""
import argparse
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
import hashlib
from html.parser import HTMLParser
import json
import math
import os
from pathlib import Path
import re
import time
import uuid
import urllib.error
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
BASELINES = ROOT / 'scripts/fixtures/usfs_fee_page_baselines.json'
CHECKS = ROOT / 'data/sources/usfs-fee-checks.json'
REVIEWS = ROOT / 'scripts/fixtures/usfs_fee_overrides.json'
PILOT = frozenset((35347, 35355, 35645, 35651, 35655, 60306, 60320, 60666, 66336, 67118))
VALID_DAYS = 30
MANUAL_DAYS = 180
LIMIT = 2_000_000
VOID = frozenset('area base br col embed hr img input link meta param source track wbr'.split())
# Findings that contradict or invalidate the reviewed evidence. An outage never clears one.
ADVERSE = frozenset(('changed', 'dependency_changed_or_unavailable', 'unavailable_or_ambiguous'))
OUTAGES = frozenset(('URLError', 'TimeoutError', 'ConnectionError'))
# Fields that say what a fetch returned. Everything else a record may carry is listed in
# check_receipt(); any other field, or any other combination, is refused.
EVIDENCE = frozenset(('observed_page_sha256', 'raw_sha256', 'page_sha256', 'reason', 'http_status'))
ROW_FIELDS = frozenset(('recareaid', 'source_url', 'review_sha256', 'checked_at', 'valid_until', 'status'))
RECEIPT_FIELDS = frozenset(('schema_version', 'policy_version', 'checked_at', 'baseline_sha256', 'records', 'dependencies'))
PAGE_READ = frozenset(('observed_page_sha256', 'raw_sha256', 'page_sha256'))
IGNORED = frozenset(('script', 'style', 'svg', 'template', 'noscript'))


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()


def digest(value):
    return hashlib.sha256(canonical(value)).hexdigest()


def text(value):
    return re.sub(r'\s+', ' ', value).strip()


def utc_now():
    return datetime.now(timezone.utc)


def stamp():
    return utc_now().isoformat(timespec='seconds').replace('+00:00', 'Z')


def instant(value):
    if not isinstance(value, str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z', value):
        raise ValueError('Invalid automated check timestamp')
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def day(value):
    return instant(value).date()


def official_url(url):
    p = urllib.parse.urlsplit(url)
    if p.scheme != 'https' or p.netloc != 'www.fs.usda.gov' or p.query or p.fragment or not p.path.startswith('/r'):
        raise ValueError('Expected an exact official Forest Service page URL')
    return url


class Page(HTMLParser):
    """Snapshot all meaningful main text and links, including notices and context.

    Template header/footer, whitespace, scripts and styles do not renew/change
    evidence. Text or link changes anywhere inside main require human review.
    """
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.parts, self.titles, self.fees, self.links = [], [], [], [], []
        self.mains = self.h1s = self.fee_sections = 0

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == 'main':
            self.mains += 1
        inside = tag == 'main' or any(t == 'main' for t, _ in self.stack)
        if inside and tag == 'h1':
            self.h1s += 1
        if inside and attrs.get('id') == 'rec_acc_fees':
            self.fee_sections += 1
        ignored = tag in IGNORED or any(t in IGNORED for t, _ in self.stack)
        if inside and not ignored and tag == 'a' and attrs.get('href'):
            self.links.append(attrs['href'])
        if tag not in VOID:
            self.stack.append((tag, attrs.get('id')))

    def handle_endtag(self, tag):
        # Real USFS pages are not XHTML; a closing void tag has no stack item.
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                self.stack = self.stack[:i]
                break

    def handle_data(self, value):
        if not any(t == 'main' for t, _ in self.stack) or any(t in IGNORED for t, _ in self.stack):
            return
        self.parts.append(value)
        if any(t == 'h1' for t, _ in self.stack):
            self.titles.append(value)
        if any(i == 'rec_acc_fees' for _, i in self.stack):
            self.fees.append(value)


def snapshot(raw, review=None):
    if not isinstance(raw, bytes) or not 100 <= len(raw) <= LIMIT:
        raise ValueError('Page is empty or outside its size bound')
    parser = Page()
    parser.feed(raw.decode('utf-8', errors='strict'))
    if parser.mains != 1 or parser.h1s != 1:
        raise ValueError('Missing or ambiguous main/title (possibly an error page)')
    content = {'title': text(' '.join(parser.titles)), 'text': text(' '.join(parser.parts)),
               'links': parser.links}
    if len(content['text']) < 200:
        raise ValueError('Main page content is unexpectedly short')
    if review:
        if content['title'].casefold() != text(review.get('observed_name', review['name'])).casefold():
            raise ValueError('Official page identity changed')
        if parser.fee_sections != 1 or text(' '.join(parser.fees)) != text(review['text']):
            raise ValueError('Dedicated fee wording changed or is ambiguous')
        coordinates = []
        for label in ('Longitude', 'Latitude'):
            matches = re.findall(r'\b' + label + r':\s*(-?\d+(?:\.\d+)?)\b', content['text'])
            if len(matches) != 1:
                raise ValueError('Official coordinates missing or ambiguous')
            coordinates.append(float(matches[0]))
        expected = review['identity_coordinates']
        distance = 111195 * math.hypot(coordinates[1] - expected[1],
            (coordinates[0] - expected[0]) * math.cos(math.radians((coordinates[1] + expected[1]) / 2)))
        if distance > 300:
            raise ValueError('Official location moved outside the reviewed identity radius')
    return {**content, 'semantic_sha256': digest(content), 'raw_sha256': hashlib.sha256(raw).hexdigest()}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('Official page redirected; destination requires review')


def fetch(url):
    official_url(url)
    req = urllib.request.Request(url, headers={'User-Agent': 'KampTrail official fee evidence check (+https://kamptrail.com)',
                                               'Cache-Control': 'no-cache'})
    with urllib.request.build_opener(NoRedirect()).open(req, timeout=30) as response:
        if response.status != 200 or response.headers.get_content_type() != 'text/html':
            raise ValueError('Expected a complete HTML page')
        return response.read(LIMIT + 1)


def outage_status(code):
    return type(code) is int and (code in (403, 429) or 500 <= code <= 599)


def failure(error):
    """Classify a failed fetch or parse.

    'unreachable' means the site gave no answer about the page (refusal, server
    error or lost connection). A missing, redirected or ambiguous page is an
    answer, so it is adverse.
    """
    if isinstance(error, urllib.error.HTTPError):
        return {'status': 'unreachable' if outage_status(error.code) else 'unavailable_or_ambiguous',
                'reason': 'HTTPError', 'http_status': error.code}
    for kind in (TimeoutError, ConnectionError, urllib.error.URLError):
        if isinstance(error, kind):
            return {'status': 'unreachable', 'reason': kind.__name__}
    return {'status': 'unavailable_or_ambiguous',
            'reason': (isinstance(error, ValueError) and str(error)[:200]) or type(error).__name__}


def is_digest(value):
    return isinstance(value, str) and re.fullmatch(r'[0-9a-f]{64}', value) is not None


def evidence_kinds(entry, approved, read):
    """What a record's evidence fields prove: match, differs, invalid, outage or nothing.

    approved is the reviewed hash, or None when the record predates the current review
    and a page that was read could be either match or differs.
    """
    fields = entry.keys() & EVIDENCE
    if fields == read:
        hashes = [entry[k] for k in fields]
        seen = {entry[k] for k in fields - {'raw_sha256'}}
        if not all(map(is_digest, hashes)) or len(seen) != 1:
            return set()
        return {'match', 'differs'} if approved is None else {'match'} if seen == {approved} else {'differs'}
    reason, code = entry.get('reason'), entry.get('http_status')
    if not isinstance(reason, str) or not 0 < len(reason) <= 200:
        return set()
    if fields == {'reason', 'http_status'}:
        return {'outage' if outage_status(code) else 'invalid'} if reason == 'HTTPError' and type(code) is int and 100 <= code <= 999 else set()
    if reason == 'HTTPError':
        return set()
    if fields == {'reason'}:
        return {'outage' if reason in OUTAGES else 'invalid'}
    if fields == {'reason', 'observed_page_sha256'} and 'observed_page_sha256' in read and reason not in OUTAGES:
        observed = entry['observed_page_sha256']  # Read, but its identity or fee wording was rejected.
        return {'differs'} if is_digest(observed) and observed != approved else set()
    return set()


def classify(kind, notices=()):
    """The one status rule, used to write receipts and to verify them.

    An adverse notice blocks whatever the page answered, and a notice outage cannot
    confirm the evidence as unchanged.
    """
    if kind == 'differs':
        return 'changed'
    if kind == 'invalid':
        return 'unavailable_or_ambiguous'
    if set(notices) - {'unchanged', 'unreachable'}:
        return 'dependency_changed_or_unavailable'
    return 'unreachable' if kind == 'outage' or 'unreachable' in notices else 'unchanged'


def load_reviews():
    values = json.loads(REVIEWS.read_text())['records']
    selected = [r for r in values if r.get('recareaid') in PILOT]
    reviews = {r['recareaid']: r for r in selected if r.get('review_after')}
    if len(selected) != len(PILOT) or set(reviews) != PILOT:
        raise ValueError('Pilot scope changed; review before adding maintained records')
    return reviews


def dependency_urls(review):
    notice = review.get('notice_review', {}).get('source_url')
    return [notice] if notice else []


def capture_baselines(reviews, getter=fetch):
    result = {'schema_version': 1, 'captured_at': stamp(), 'records': [], 'dependencies': {}}
    for rid, review in sorted(reviews.items()):
        page = snapshot(getter(review['source_url']), review)
        result['records'].append({'recareaid': rid, 'review_sha256': digest(review),
            'source_url': review['source_url'], 'page': page,
            'dependencies': dependency_urls(review)})
        for url in dependency_urls(review):
            if url not in result['dependencies']:
                result['dependencies'][url] = snapshot(getter(url))
    return result


def adverse_finding(row):
    """The unresolved finding a receipt row carries, or None."""
    if row['status'] == 'contradiction_unresolved':
        return row['unresolved']
    if row['status'] in ADVERSE:
        return {k: row[k] for k in ('status', 'checked_at', 'reason', 'http_status', 'observed_page_sha256') if k in row}
    return None


def finding_is_possible(finding, checked_at):
    if finding.keys() - {'status', 'checked_at', 'reason', 'http_status', 'observed_page_sha256'}:
        return False
    if instant(finding['checked_at']) > instant(checked_at):
        return False
    # The finding may predate the current baseline and notices, so allow either reading.
    kinds = evidence_kinds(finding, None, frozenset(('observed_page_sha256',)))
    return finding['status'] in ADVERSE and any(
        finding['status'] == classify(kind, notices) for kind in kinds for notices in ((), ('changed',)))


def row_is_possible(row, prior, notices, checked_at):
    """True only when the checker itself could have written this row."""
    status = row['status']
    if row.keys() - EVIDENCE != ROW_FIELDS | ({'unresolved'} if status == 'contradiction_unresolved' else set()):
        return False
    if row['checked_at'] != checked_at or not is_digest(row['review_sha256']) or not isinstance(row['source_url'], str):
        return False
    # The review record names its notices and fixes its approved page, so the same review
    # digest means the same links and page. An older review could have linked any notice.
    same = row['review_sha256'] == prior['review_sha256']
    if same and row['source_url'] != prior['source_url']:
        return False
    linked = [[notices[u]['status'] for u in prior['dependencies']]] if same else [[], *([n['status']] for n in notices.values())]
    kinds = evidence_kinds(row, prior['page']['semantic_sha256'] if same else None, PAGE_READ)
    derived = {classify(kind, statuses) for kind in kinds for statuses in linked}
    if status == 'unchanged':
        until, checked = row['valid_until'], day(checked_at)
        return ('unchanged' in derived and isinstance(until, str) and date.fromisoformat(until).isoformat() == until and
                checked < date.fromisoformat(until) <= checked + timedelta(days=VALID_DAYS))
    if row['valid_until'] is not None:
        return False
    if status == 'manual_review_due':
        return 'unchanged' in derived
    if status == 'contradiction_unresolved':
        return 'unreachable' in derived and finding_is_possible(row['unresolved'], checked_at)
    return status in derived


def notice_is_possible(entry, approved):
    kinds = evidence_kinds(entry, approved, frozenset(('page_sha256',)))
    return entry.keys() - EVIDENCE == {'status'} and entry['status'] in {classify(kind) for kind in kinds}


def check_receipt(receipt, baseline):
    """Refuse any receipt the checker could not have written, whatever baseline it is pinned to."""
    try:
        expected = {r['recareaid']: r for r in baseline['records']}
        rows, notices = receipt['records'], receipt['dependencies']
        pinned = receipt['baseline_sha256'] == digest(baseline)
        instant(receipt['checked_at'])
        possible = (
            receipt.keys() == RECEIPT_FIELDS and type(receipt['schema_version']) is int and receipt['schema_version'] == 1 and
            type(receipt['policy_version']) is int and receipt['policy_version'] == 1 and is_digest(receipt['baseline_sha256']) and
            set(expected) == PILOT and len(rows) == len(PILOT) and {r['recareaid'] for r in rows} == PILOT and
            all(type(r['recareaid']) is int for r in rows) and
            (not pinned or notices.keys() == baseline['dependencies'].keys()) and
            all(notice_is_possible(n, baseline['dependencies'][u]['semantic_sha256'] if pinned else None)
                for u, n in notices.items()) and
            all(row_is_possible(r, expected[r['recareaid']], notices, receipt['checked_at']) for r in rows))
    except (AttributeError, KeyError, TypeError, ValueError) as error:
        raise ValueError('Invalid or contradictory fee receipt') from error
    if not possible:
        raise ValueError('Invalid or contradictory fee receipt: the checker could not have written it for these reviews')
    return pinned


def load_previous(baseline):
    """Read the last receipt for its adverse findings; it may be pinned to an older baseline."""
    if not CHECKS.exists():
        return None
    previous = json.loads(CHECKS.read_text())
    check_receipt(previous, baseline)
    return previous


def run_checks(reviews, baseline, getter=fetch, checked_at=None, now=None, previous=None):
    started = checked_at or stamp()
    if not instant(baseline['captured_at']) <= instant(started) <= (now or utc_now()):
        raise ValueError('Automated check must follow baseline capture and cannot be in the future')
    if previous and instant(previous['checked_at']) > instant(started):
        raise ValueError('Automated check cannot predate the previous receipt')
    earlier = {r['recareaid']: r for r in previous['records']} if previous else {}

    def attempt(url):
        try:
            return getter(url), None
        except Exception as error:
            return None, error

    def answer(response):
        raw, error = response
        if error is not None:
            raise error
        return raw

    answers = {url: attempt(url) for url in baseline['dependencies']}
    for prior in baseline['records']:
        if digest(reviews[prior['recareaid']]) == prior['review_sha256']:
            answers[prior['source_url']] = attempt(prior['source_url'])
    # Stamp after the last answer, so a run that crosses midnight UTC never dates a finding
    # before it was seen. Validity still counts from the start.
    checked_at = checked_at or max(started, stamp())
    dependencies = {}
    for url, prior in baseline['dependencies'].items():
        try:
            page = snapshot(answer(answers[url]))
            dependencies[url] = {'status': classify('match' if page['semantic_sha256'] == prior['semantic_sha256'] else 'differs'),
                                 'page_sha256': page['semantic_sha256']}
        except Exception as error:
            dependencies[url] = failure(error)
    results = []
    for prior in baseline['records']:
        rid = prior['recareaid']
        review = reviews[rid]
        approved = prior['page']['semantic_sha256']
        row = {'recareaid': rid, 'source_url': review['source_url'], 'review_sha256': digest(review),
               'checked_at': checked_at, 'valid_until': None}
        try:
            if digest(review) != prior['review_sha256'] or review['source_url'] != prior['source_url']:
                raise ValueError('Maintained evidence changed; new baseline needs review')
            raw = answer(answers[review['source_url']])
            observed = snapshot(raw)['semantic_sha256']
            if observed != approved:
                row['observed_page_sha256'] = observed
            page = snapshot(raw, review)
            row.update(observed_page_sha256=observed, raw_sha256=page['raw_sha256'], page_sha256=observed)
            kind = 'match' if observed == approved else 'differs'
        except Exception as error:
            result = failure(error)
            kind = ('differs' if 'observed_page_sha256' in row else
                    'outage' if result.pop('status') == 'unreachable' else 'invalid')
            result.pop('status', None)
            row.update(result)
        row['status'] = classify(kind, [dependencies[u]['status'] for u in prior['dependencies']])
        if row['status'] == 'unreachable':
            finding = adverse_finding(earlier[rid]) if rid in earlier else None
            # Only verified unchanged evidence, or a review and baseline made after the
            # finding, resolves it. A same-day review stays blocked until a clean check.
            if finding and not (date.fromisoformat(review['retrieved_at']) > day(finding['checked_at']) and
                                instant(baseline['captured_at']) > instant(finding['checked_at'])):
                row.update(status='contradiction_unresolved', unresolved=finding)
        cap = date.fromisoformat(review['retrieved_at']) + timedelta(days=MANUAL_DAYS)
        if row['status'] == 'unchanged' and day(checked_at) >= cap:
            row['status'] = 'manual_review_due'
        if row['status'] == 'unchanged':
            row['valid_until'] = min(day(started) + timedelta(days=VALID_DAYS), cap).isoformat()
        results.append(row)
    return {'schema_version': 1, 'policy_version': 1, 'checked_at': checked_at,
            'baseline_sha256': digest(baseline), 'records': results, 'dependencies': dependencies}


@lru_cache(maxsize=1)
def load_checks(now=None):
    if not CHECKS.exists():
        return None
    baseline = json.loads(BASELINES.read_text())
    checks = json.loads(CHECKS.read_text())
    if baseline.get('schema_version') != 1 or not check_receipt(checks, baseline):
        raise ValueError('Invalid fee recheck receipt or baseline pin')
    if not instant(baseline['captured_at']) <= instant(checks['checked_at']) <= (now or utc_now()):
        raise ValueError('Fee receipt predates its approved baseline or is in the future')
    for page in [r['page'] for r in baseline['records']] + list(baseline['dependencies'].values()):
        if page['semantic_sha256'] != digest({k: page[k] for k in ('title', 'text', 'links')}):
            raise ValueError('Baseline snapshot content does not match its semantic hash')
    # A pinned receipt must describe the current review of every record.
    approved = {r['recareaid']: r['review_sha256'] for r in baseline['records']}
    if any(r['review_sha256'] != approved[r['recareaid']] for r in checks['records']):
        raise ValueError('Fee receipt changed its approved evidence identity')
    return {r['recareaid']: r for r in checks['records']}


def validation(review, imported_on):
    """None: normal manual window; False: blocked; True: automated window valid.

    An unreachable page neither renews nor contradicts the evidence, so only the
    dated human review and its own review_after deadline apply.
    """
    checks = load_checks()
    rid = review['recareaid']
    if checks is None or rid not in checks:
        return None
    row = checks[rid]
    if (row['status'] not in ('unchanged', 'unreachable') or row['review_sha256'] != digest(review) or
            not date.fromisoformat(review['retrieved_at']) <= day(row['checked_at']) <= imported_on):
        return False
    if row['status'] == 'unreachable':
        return None
    return imported_on < min(date.fromisoformat(row['valid_until']),
                             date.fromisoformat(review['retrieved_at']) + timedelta(days=MANUAL_DAYS))


def write(path, value):
    """Pin every parent directory before writing; never follow an output symlink."""
    path = path.absolute()
    if path.is_symlink() or any(p.is_symlink() for p in path.parents):
        raise ValueError('Refusing symlink evidence output')
    path.parent.mkdir(parents=True, exist_ok=True)
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    directory = os.open(path.anchor, flags)
    temporary = '.fee-check-' + uuid.uuid4().hex
    try:
        for part in path.parent.parts[1:]:
            next_directory = os.open(part, flags, dir_fd=directory)
            os.close(directory)
            directory = next_directory
        fd = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=directory)
        with os.fdopen(fd, 'w', encoding='utf-8') as handle:
            handle.write(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
        os.replace(temporary, path.name, src_dir_fd=directory, dst_dir_fd=directory)
        current, pinned = os.stat(path.parent, follow_symlinks=False), os.fstat(directory)
        if (current.st_dev, current.st_ino) != (pinned.st_dev, pinned.st_ino):
            raise ValueError('Evidence output parent moved during publication')
    finally:
        try:
            os.unlink(temporary, dir_fd=directory)
        except FileNotFoundError:
            pass
        os.close(directory)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--capture-baselines', action='store_true', help='Capture proposed baselines for human approval; never renews human review dates')
    parser.add_argument('--output', type=Path, help='Defaults to BASELINES for capture and CHECKS for normal checks')
    args = parser.parse_args(argv)
    output = args.output or (BASELINES if args.capture_baselines else CHECKS)
    reviews = load_reviews()
    # Official requests are serial, at least one second apart, with no retries.
    last_request = [0.0]
    def paced_fetch(url):
        time.sleep(max(0, 1 - (time.monotonic() - last_request[0])))
        last_request[0] = time.monotonic()
        return fetch(url)
    if args.capture_baselines:
        write(output, capture_baselines(reviews, paced_fetch))
        print('Proposed baseline captured. Review snapshots before merging; no observation dates changed.')
        return
    baseline = json.loads(BASELINES.read_text())
    results = run_checks(reviews, baseline, paced_fetch, previous=load_previous(baseline))
    write(output, results)
    problems = [r for r in results['records'] if r['status'] != 'unchanged']
    print(f"USFS fee page check: {len(results['records']) - len(problems)} unchanged; {len(problems)} require review")
    for row in problems:
        print(f"::warning::USFS {row['recareaid']}: {row['status']}; maintained override cannot be renewed")
    summary = os.environ.get('GITHUB_STEP_SUMMARY')
    if summary:
        with open(summary, 'a') as handle:
            handle.write(f"### Maintained USFS fee page check\n\nChecked {results['checked_at']}. {len(results['records']) - len(problems)} unchanged; {len(problems)} exceptions. Human review dates retained.\n\n")
            for row in problems:
                handle.write(f"- USFS {row['recareaid']}: **{row['status']}**. Review the official source before renewing.\n")


if __name__ == '__main__':
    main()
